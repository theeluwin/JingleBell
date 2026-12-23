import re
import shutil
import subprocess
import wave
from pathlib import Path
from urllib.parse import quote

from design import identifier, keys, numeric, read, require


def filename(value, extensions):
    # Single local filenames only. Keep the same paths on Linux, macOS and Windows.
    require(
        isinstance(value, str)
        and re.fullmatch(r"[\w-][\w .()-]*", value)
        and Path(value).suffix in extensions
        and ".." not in value,
        f"expected a local filename ending in {', '.join(extensions)}: {value!r}",
    )
    return value


AUDIO = (".mp3", ".ogg", ".wav")


def check_header(path):
    with path.open("rb") as stream:
        header = stream.read(12)
    signatures = {
        ".wav": header.startswith(b"RIFF") and header[8:] == b"WAVE",
        ".mp3": header.startswith(b"ID3")
        or (len(header) > 1 and header[0] == 255 and header[1] & 224 == 224),
        ".ogg": header.startswith(b"OggS"),
    }
    require(len(header) == 12 and signatures[path.suffix], f"invalid {path.suffix} header: {path}")


def audio_duration(path):
    # ffprobe is optional. Never fetch a remote URL from a media container.
    probe = shutil.which("ffprobe")
    if probe:
        result = subprocess.run(
            [
                probe,
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-select_streams",
                "a:0",
                "-show_entries",
                "stream=duration",
                "-of",
                "csv=p=0",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=20,
            errors="replace",
        )
        require(result.returncode == 0 and result.stdout.strip(), f"unreadable audio: {path}")
        value = result.stdout.strip().splitlines()[0].split(",")[0]
        if value != "N/A":
            return float(value)
    if path.suffix == ".wav":
        try:
            with wave.open(str(path), "rb") as pcm:
                return pcm.getnframes() / pcm.getframerate()
        except (wave.Error, EOFError, ZeroDivisionError):
            # Non-PCM formats may be supported by the browser.
            return None
    return None


def audio_source(root, name, rule):
    filename(name, AUDIO)
    path = root / "resources/music" / name
    require(
        path.is_file() and not any(p.is_symlink() for p in (path, path.parent, path.parent.parent)),
        f"missing or linked audio: {name}",
    )
    check_header(path)
    try:
        duration = audio_duration(path)
    except subprocess.TimeoutExpired as exc:
        raise ValueError(f"audio inspection timed out: {name}") from exc
    if duration is not None:
        numeric(duration, "audio duration", minimum=0.000001)
        require(
            max(rule["loopStart"], rule["startOffset"]) < duration
            and (rule["loopEnd"] is None or rule["loopEnd"] <= duration + 0.01),
            f"loop or offset beyond {name} ({duration:.6f} seconds)",
        )
    return "./audio/" + quote(name)


def validate_balance(balance):
    keys(balance, "bpm beatsPerBar ramps", "bpm beatsPerBar ramps")
    for key in ("bpm", "beatsPerBar"):
        numeric(balance[key], key, minimum=1)
    require(isinstance(balance["ramps"], list), "expected a list of gain ramps")
    previous = 0
    for ramp in balance["ramps"]:
        require(isinstance(ramp, list) and len(ramp) == 4, "expected [first, last, start_gain, end_gain]")
        first, last, start_gain, end_gain = ramp
        numeric(first, "first bar")
        if last is not None:
            numeric(last, "last bar")
        numeric(start_gain, "start gain")
        numeric(end_gain, "end gain")
        previous_end = float("inf") if last is None else last
        require(previous <= first < previous_end, "overlapping or reversed balance ramps")
        previous = previous_end


def track(rule, root):
    required = "title composer sources gain"
    keys(
        rule, required + " loopStart loopEnd startOffset attack waitForOpening showCredit balance", required
    )
    for name in ("title", "composer"):
        text = rule[name]
        require(
            isinstance(text, str) and text.strip() and text.isprintable(),
            f"{name} must be one nonempty line",
        )
    for name, default in [("loopStart", 0), ("startOffset", 0), ("attack", 0.003), ("gain", 0)]:
        numeric(rule.setdefault(name, default), name)
    if rule.setdefault("loopEnd", None) is not None:
        numeric(rule["loopEnd"], "loopEnd")
        require(
            max(rule["loopStart"], rule["startOffset"]) < rule["loopEnd"],
            "loopEnd must follow loopStart and startOffset",
        )
    for name in ("waitForOpening", "showCredit"):
        require(type(rule.setdefault(name, False)) is bool, f"{name} must be boolean")
    if rule.setdefault("balance", None) is not None:
        validate_balance(rule["balance"])

    sources = rule["sources"]
    require(isinstance(sources, list) and sources, "at least one source is required")
    rule["sources"] = [audio_source(root, name, rule) for name in sources]
    require(len(set(sources)) == len(sources), "duplicate music source")
    return rule


def compile_resources(root, campaign):
    src = root / "resources"
    spec = read(src / "music.yml")
    keys(spec, "menu playback", "menu playback")
    menu = identifier(spec["menu"])
    playback = spec["playback"]
    fields = "fadeOut fadeIn entryFadeOut decodeSampleRate"
    keys(playback, fields, fields)
    for key in fields.split()[:3]:
        numeric(playback[key], key)
    numeric(playback["decodeSampleRate"], "decodeSampleRate", minimum=8000, integer=True)
    require(playback["decodeSampleRate"] <= 96000, "decodeSampleRate exceeds 96000 Hz")

    used = {menu}
    for stage in campaign["stages"]:
        used.add(identifier(stage.setdefault("music", menu)))
    tracks = {}
    for name in sorted(used, key=lambda key: (key != menu, key)):
        path = src / "tracks" / (identifier(name) + ".yml")
        require(path.is_file(), f"unknown music track: {name}")
        try:
            tracks[name] = track(read(path), root)
        except ValueError as exc:
            raise ValueError(f"{path}: {exc}") from exc
    sources = {item for rule in tracks.values() for item in rule["sources"]}
    require(len({s.casefold() for s in sources}) == len(sources), "audio filename case collision")
    return dict(spec, tracks=tracks)
