"""Validate scene.yml before either the Canvas or pixel renderer can consume it."""

from pathlib import Path

from models import color, fields, number, palette, require, sequence, vector

from design import read


def validate_group(data, path, *, scalar="", positive="", fraction="", colors="", other="", counts=None):
    """Check the exact keys of a scene record and enforce numeric domains."""
    counts = counts or {}
    fields(data, path, " ".join((scalar, positive, fraction, colors, other, *counts)))
    for key in scalar.split():
        require(number(data[key]), f"{path}.{key}", "expected a finite number")
    for key in positive.split():
        require(number(data[key]) and data[key] > 0, f"{path}.{key}", "expected a positive number")
    for key in fraction.split():
        require(number(data[key]) and 0 <= data[key] <= 1, f"{path}.{key}", "expected a value in [0, 1]")
    for key in colors.split():
        color(data[key], f"{path}.{key}")
    for key, (lo, hi) in counts.items():
        require(
            type(data[key]) is int and lo <= data[key] <= hi,
            f"{path}.{key}",
            f"expected an integer in [{lo}, {hi}]",
        )


def validate_tree(tree):
    fields(tree, "tree", "trunk levels foliage envelope garland balls stars colors storyColors")
    validate_group(
        tree["trunk"], "tree.trunk", scalar="base top", positive="radius", counts={"sides": (3, 256)}
    )
    require(tree["trunk"]["base"] < tree["trunk"]["top"], "tree.trunk", "base must be below top")
    previous = -float("inf")
    for level, path in sequence(tree["levels"], "tree.levels"):
        validate_group(level, path, scalar="base top", positive="r")
        require(previous < level["base"] < level["top"], path, "bases must ascend and be below their tops")
        previous = level["base"]

    foliage = tree["foliage"]
    validate_group(
        foliage,
        "tree.foliage",
        scalar="alternateYaw stepYaw apexOffset waistYaw waistJitter shortDrop longDrop undersideLift",
        positive="waistRadius shortRadius longRadius",
        fraction="waistHeight",
        counts={"segments": (3, 256), "snowEvery": (1, 256)},
    )
    require(0 < foliage["waistHeight"] < 1, "tree.foliage.waistHeight", "expected 0 < height < 1")
    validate_group(
        tree["envelope"], "tree.envelope", scalar="top offset", positive="height radius exponent minimum"
    )
    validate_group(
        tree["garland"],
        "tree.garland",
        scalar="turns yaw base rise sag",
        colors="wireColor",
        positive="wireWidth minWirePx",
        counts={"segments": (1, 4096), "lampEvery": (1, 4096), "redEvery": (1, 4096)},
    )
    validate_group(
        tree["balls"],
        "tree.balls",
        scalar="base rise stepYaw offset",
        positive="radius stemHeight stemRadius",
        other="colors",
        fraction="radiusJitter",
        counts={"count": (0, 256), "segments": (3, 64), "rings": (2, 32), "stemSides": (3, 64)},
    )
    validate_group(
        tree["stars"],
        "tree.stars",
        scalar="base stepY stepYaw yaw offset depth",
        positive="radius",
        fraction="inset",
        counts={"count": (0, 256)},
    )

    colors = tree["colors"]
    palette(colors, "tree.colors")
    for name in "pine pineLight pineDark pineTip underside bark gold goldLight redLight snow".split():
        require(name in colors, "tree.colors", f"missing {name}")
    for name, path in sequence(tree["balls"]["colors"], "tree.balls.colors"):
        require(isinstance(name, str) and name in colors, path, f"unknown color {name}")
    palette(tree["storyColors"], "tree.storyColors")
    for name in tree["storyColors"]:
        require(name in colors, "tree.storyColors", f"unknown color {name}")


def validate_light(light):
    validate_group(light, "light", fraction="ambient diffuse", other="direction lamp shadow")
    vector(light["direction"], 3, "light.direction")
    require(any(light["direction"]), "light.direction", "cannot use a zero vector")
    lamp = light["lamp"]
    validate_group(
        lamp,
        "light.lamp",
        positive="radius minPx glowScale coreScale msPerRadian",
        fraction="alpha amplitude reducedAlpha bakedAlpha",
        other="glowRGB",
    )
    palette({"glowRGB": lamp["glowRGB"]}, "light.lamp")
    require(
        lamp["alpha"] + lamp["amplitude"] <= 1
        and lamp["bakedAlpha"] <= min(lamp["reducedAlpha"], lamp["alpha"] - lamp["amplitude"]),
        "light.lamp",
        "pulse and reduced alpha must stay between bakedAlpha and 1",
    )
    require(
        lamp["coreScale"] <= lamp["glowScale"] and lamp["minPx"] * lamp["glowScale"] >= 1,
        "light.lamp",
        "glow must cover the entire lamp",
    )
    validate_group(
        light["shadow"],
        "light.shadow",
        positive="radius",
        colors="center edge",
        fraction="centerAlpha edgeAlpha",
    )


def validate_camera(camera):
    fields(camera, "camera", "projection overview tip story branch motion")
    validate_group(
        camera["projection"],
        "camera.projection",
        positive="focalHeight focalWidth",
        fraction="centerX centerY",
    )
    for key in ("overview", "tip", "story"):
        is_story = key == "story"
        validate_group(
            camera[key],
            f"camera.{key}",
            positive="distance msPerRadian" if is_story else "distance",
            scalar="targetY targetR lift angle sway" if is_story else "targetY targetR lift",
        )
        require(
            camera[key]["distance"] > camera[key]["targetR"],
            f"camera.{key}",
            "distance must exceed targetR",
        )
    branch = camera["branch"]
    validate_group(
        branch,
        "camera.branch",
        positive="distance",
        fraction="follow radialFollow",
        scalar="distanceDrop targetY minY offsetY lift",
    )
    require(
        branch["distance"] > branch["distanceDrop"], "camera.branch", "distanceDrop would reach the tree"
    )
    motion = camera["motion"]
    validate_group(motion, "camera.motion", positive="rotationMs riseMs minMs maxMs revealMs", scalar="arc")
    require(motion["minMs"] <= motion["maxMs"], "camera.motion", "minMs cannot exceed maxMs")


def compile_scene(root: Path):
    scene = read(root / "design" / "scene.yml")
    fields(scene, "scene", "palette phases tree layout light ornaments camera")
    validate_group(
        scene["palette"],
        "palette",
        colors="bg field ink muted silver ring green health healthDark healthSide healthLight "
        "mint gold goldDark curve red rose electric brown hurt white",
    )
    for phase, path in sequence(scene["phases"], "phases"):
        validate_group(phase, path, colors="surface edge")
    validate_tree(scene["tree"])
    layout = scene["layout"]
    validate_group(
        layout,
        "layout",
        scalar="startYaw stepYaw bellYaw hangBelow radialOffset nestDepth",
        positive="defaultScale",
        other="tip",
    )
    validate_group(layout["tip"], "layout.tip", scalar="y r", positive="defaultScale")
    require(layout["tip"]["r"] >= 0, "layout.tip.r", "expected a nonnegative radius")
    require(
        layout["tip"]["y"] > scene["tree"]["levels"][-1]["base"] - layout["hangBelow"],
        "layout.tip.y",
        "tip must be above the highest branch ornament",
    )
    validate_light(scene["light"])
    ornaments = scene["ornaments"]
    validate_group(
        ornaments,
        "ornaments",
        colors="metalOutline lockFill lockOutline",
        fraction="lockAlpha",
        other="polished glass selectedGlass",
    )
    require(
        isinstance(ornaments["polished"], list) and all(isinstance(x, str) for x in ornaments["polished"]),
        "ornaments.polished",
        "expected a list of material names",
    )
    for key in ("glass", "selectedGlass"):
        validate_group(
            ornaments[key],
            f"ornaments.{key}",
            colors="body outline seam pixelSeam",
            fraction="alpha faceAlpha seamAlpha",
            counts={"pixelSeamAlpha": (0, 255), "pixelOutlineAlpha": (0, 255)},
        )
    validate_camera(scene["camera"])
    return scene
