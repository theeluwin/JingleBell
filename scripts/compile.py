"""Compile the YAML sources used by the game and tests."""

import json
import os
import sys
from pathlib import Path

try:
    from models import compile_models
    from scene import compile_scene
    from sound import compile_sound

    from design import compile_design, keys, numeric, read, require
    from resources import compile_resources
except ModuleNotFoundError as error:
    if error.name == "yaml":
        sys.exit("Run from the project root: uv run --locked python scripts/compile.py")
    raise

ROOT = Path(__file__).resolve().parent.parent
HEADER = "// Generated from {source}/.\nexport default "


def physics(root):
    spec = read(root / "design/physics.yml")
    required = {
        "notes": "referenceTravel exponent minScale maxScale minRadius maxRadius",
        "arc": "dangerTail fadeStart visualTail",
        "rolling": "frostTrack frostRadius snowInner snowOuter",
        "crystal": "widthScale kneeScale backLength concavity",
        "electric": "reach halfWidth",
        "reply": "turnRate turnBudget lockFraction",
    }
    names = " ".join(required)
    keys(spec, names, names)
    for group, fields in required.items():
        keys(spec[group], fields, fields)
        for name, value in spec[group].items():
            numeric(value, group + "." + name)
    notes = spec["notes"]
    require(0 < notes["minRadius"] <= notes["maxRadius"], "invalid note radii")
    require(
        0 < notes["minScale"] <= notes["maxScale"] and notes["referenceTravel"] > 0, "invalid note scaling"
    )
    require(spec["arc"]["visualTail"] >= spec["arc"]["dangerTail"], "invisible arc damage")
    return spec


def artifacts(root):
    models = compile_models(root)
    campaign = compile_design(root, models["models"])
    sound = compile_sound(root)
    for stage in campaign["stages"]:
        sound["bells"].setdefault(stage["bellType"], sound["bells"]["jingle"])
    resources = compile_resources(root, campaign)
    tables = dict(
        campaign=campaign,
        models=models,
        sound=sound,
        resources=resources,
        scene=compile_scene(root),
        physics=physics(root),
    )
    files = {}
    for name, data in tables.items():
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        header = HEADER.format(source="resources" if name == "resources" else "design")
        files[name + ".js"] = header + body + ";\n"
    files["CREDITS.txt"] = "".join(
        f"{track['title']} · {track['composer']}\n" for track in resources["tracks"].values()
    )
    return files


def main():
    files = artifacts(ROOT)  # Validate all inputs before writing.
    output = ROOT / "game/generated"
    output.mkdir(exist_ok=True)
    for name, text in files.items():
        path = output / name
        if path.exists() and path.read_text(encoding="utf8") == text:
            continue
        temp = path.with_suffix(".tmp")
        temp.write_bytes(text.encode())
        os.replace(temp, path)


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, TypeError, IndexError, OSError) as problem:
        sys.exit("Design error: " + str(problem))
