"""Validate sound.yml. Web Audio time is in seconds, even for attack cues."""

from pathlib import Path

import yaml

from design import Loader, identifier, keys, numeric, require


def numbers(row, fields):
    keys(row, fields, fields)
    for name, value in row.items():
        numeric(value, name, minimum=-1 if name == "pan" else 0)
        if name == "pan":
            require(value <= 1, "pan exceeds 1")
        if name.endswith("Hz") or name in ("hz", "pitch", "rate", "tail", "tailScale", "endRatio"):
            require(value > 0, f"{name} must be positive")


def partials(voice):
    ratios = voice["ratios"]
    require(isinstance(ratios, list) and len(ratios) >= 1, "empty partials")
    for name in ("ratios", "weights", "decays"):
        if name not in voice:
            continue
        values = voice[name]
        require(isinstance(values, list) and len(values) == len(ratios), f"{name} must match ratios")
        for value in values:
            numeric(value, name, minimum=0 if name == "weights" else 0.0001)


def instrument(voice, stage):
    common = "base ratios weights tail attack"
    extra = " extras launchTail catchGain catchDuck" if stage else ""
    keys(voice, common + " bus decays" + extra, common + (" launchTail" if stage else ""))
    partials(voice)
    for key in ("base", "tail", "attack"):
        numeric(voice[key], key, minimum=0.0001)
    for key in ("launchTail", "catchGain", "catchDuck"):
        if key in voice:
            numeric(voice[key], key)
    if stage:
        require(voice["launchTail"] > 0, "launchTail must be positive")
    require(voice.get("bus", "bell") in ("main", "bell"), "invalid output bus")
    require(isinstance(voice.get("extras", []), list), "extras must be a list")
    for part in voice.get("extras", []):
        keys(
            part,
            "ratio weight tail shortTail tailScale wave attack delay pan paired fullOnly",
            "ratio weight attack",
        )
        require(("tail" in part) != ("tailScale" in part), "choose tail or tailScale")
        require("shortTail" not in part or "tail" in part, "shortTail requires tail")
        require(part.get("wave", "sine") in ("sine", "triangle", "square", "sawtooth"), "unknown wave")
        for key in ("paired", "fullOnly"):
            require(type(part.get(key, False)) is bool, f"{key} must be boolean")
        for key, value in part.items():
            if key not in ("wave", "paired", "fullOnly"):
                numeric(value, key, minimum=-1 if key == "pan" else 0)
                if key == "pan":
                    require(value <= 1, "pan exceeds 1")
                if key in ("ratio", "tail", "tailScale", "shortTail"):
                    require(value > 0, f"{key} must be positive")


def resolve_bells(bells):
    """A new visual model can point at a pre-existing instrument."""
    require(isinstance(bells, dict), "expected bells mapping")
    resolved = {}
    for model, voice in bells.items():
        visited = {model}
        while isinstance(voice, str):
            require(voice in bells, f"bells.{model}: unknown instrument {voice}")
            require(voice not in visited, f"bells.{model}: circular instrument alias {voice}")
            visited.add(voice)
            voice = bells[voice]
        resolved[model] = voice
    return resolved


def validate(data):
    fields = (
        "mix bells materials notePitch goldPitch "
        "launch contact sustain electric laser warning glacier item victory"
    )
    keys(data, fields, fields)
    data["bells"] = resolve_bells(data["bells"])
    mix = data["mix"]
    keys(mix, "master compressor duck", "master compressor duck")
    numeric(mix["master"], "master")
    numbers(mix["duck"], "bell tune pressure")
    limits = dict(threshold=(-100, 0), knee=(0, 40), ratio=(1, 20), attack=(0, 1), release=(0, 1))
    names = " ".join(limits)
    keys(mix["compressor"], names, names)
    for key, (low, high) in limits.items():
        value = mix["compressor"][key]
        numeric(value, key, minimum=low)
        require(value <= high, f"compressor.{key} exceeds {high}")
    for category in ("bells", "materials"):
        require(isinstance(data[category], dict), f"expected {category} mapping")
        for name, voice in data[category].items():
            identifier(name)
            try:
                instrument(voice, category == "bells")
            except (KeyError, TypeError, ValueError) as exc:
                raise ValueError(f"{category}.{name}: {exc}") from exc
    require("jingle" in data["bells"], "missing default jingle voice")
    for name in "arc area ring orbit veil pizza echo bridge candy pressure reply shatter soft".split():
        require(name in data["materials"], f"missing material {name}")
    numeric(data["goldPitch"], "goldPitch", minimum=0.0001)
    keys(data["notePitch"], "straight split curve brake return boomerang orbit homing", "straight")
    for k, v in data["notePitch"].items():
        numeric(v, "notePitch." + k, minimum=0.0001)
    numbers(data["launch"], "normal gold preview")
    numbers(data["laser"], "warningHz lockHz fireHz endRatio semitones")
    keys(data["sustain"], "tune pressure power boost", "tune pressure power boost")
    numeric(data["sustain"]["boost"], "boost")
    for name in ("tune", "pressure", "power"):
        levels = data["sustain"][name]
        require(isinstance(levels, list) and len(levels) == 3, f"sustain.{name} needs three gains")
        for level in levels:
            numeric(level, name)
    keys(data["electric"], "warning field shock", "warning field shock")
    for row in data["electric"].values():
        numbers(row, "rate gain")
    contact = data["contact"]
    schema = {
        "attempt": "gain pitch tail",
        "catch": "hz gain tail duck",
        "finalCatch": "tail scale duck",
        "return": "gain hz chimeGain tail",
        "hurt": "hz gain tail duck",
        "break": "gain pitch tailScale",
    }
    names = " ".join(schema) + " clean rough"
    keys(contact, names, names)
    for name, fields in schema.items():
        numbers(contact[name], fields)
    for name in ("clean", "rough"):
        keys(contact[name], "ratios weights", "ratios weights")
        partials(contact[name])
    for name, count, fields in [
        ("warning", 3, "gain pitch tail"),
        ("glacier", 4, "gain hz tail pan"),
        ("item", None, "gain hz tail pan delay"),
        ("victory", None, "gain hz tail pan delay"),
    ]:
        notes = data[name]
        require(isinstance(notes, list) and notes, f"{name} needs notes")
        require(count is None or len(notes) == count, f"{name} needs {count} notes")
        for note in notes:
            numbers(note, fields)


def compile_sound(root: Path) -> dict:
    path = root / "design" / "sound.yml"
    try:
        data = yaml.load(path.read_text(encoding="utf-8"), Loader=Loader)
        validate(data)
        return data
    except (yaml.YAMLError, ValueError, TypeError, KeyError, RecursionError) as error:
        raise ValueError(f"{path}: {error}") from error
