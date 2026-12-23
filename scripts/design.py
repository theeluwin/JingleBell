"""Validate the authored campaign and expand reusable attack presets."""

import math
import re
import sys
from pathlib import Path

import yaml


# A duplicated time or attack can silently delete a complete pattern in a
# normal YAML mapping. Detect duplicates before expanding any defaults.
class Loader(getattr(yaml, "CSafeLoader", yaml.SafeLoader)):
    def construct_mapping(self, node, deep=False):
        result = {}
        for k, v in node.value:
            key = self.construct_object(k, deep=True)
            require(isinstance(key, str), f"line {k.start_mark.line + 1}: expected text key")
            require(key not in result, f"line {k.start_mark.line + 1}: duplicate {key}")
            result[key] = self.construct_object(v, deep=True)
        return result


def require(condition, message):
    if not condition:
        raise ValueError(message)


def numeric(value, label, *, minimum=0, integer=False):
    require(
        type(value) in (float, int)
        and abs(value) <= sys.float_info.max
        and value >= minimum
        and (not integer or int(value) == value),
        f"{label}: invalid number {value!r}",
    )


def keys(row, allowed, required=""):
    require(isinstance(row, dict), "expected a mapping")
    extra = set(row) - set(allowed.split())
    missing = set(required.split()) - row.keys()
    require(not extra, f"unknown keys {sorted(extra)}")
    require(not missing, f"missing keys {sorted(missing)}")


def identifier(value):
    require(
        isinstance(value, str)
        and re.fullmatch("[a-z][a-z0-9_]*", value)
        and value not in ("constructor", "prototype"),
        f"invalid identifier {value!r}",
    )
    return value


def frames(value):
    """One authoring frame is 1/60 s. The simulation clock stays continuous."""
    if isinstance(value, list):
        return [frames(v) for v in value]
    if isinstance(value, dict):
        return {k: frames(v) for k, v in value.items()}
    if isinstance(value, str) and re.fullmatch(r"\d+(?:\.\d+)?f", value):
        ms = float(value[:-1]) * 1000 / 60
        require(math.isfinite(ms), "frame count is out of range")
        return int(ms) if ms.is_integer() else ms
    if isinstance(value, float):
        require(math.isfinite(value), "NaN and infinity are not supported")
    return value


def read(path):
    try:
        value = frames(yaml.load(path.read_text(encoding="utf-8"), Loader=Loader))
        require(isinstance(value, dict), "expected a mapping")
        return value
    except (ValueError, yaml.YAMLError, RecursionError) as error:
        raise ValueError(f"{path}: {error}") from error


NOTE = """at travel style curve spread count originCue parryable target layout offset
authoredOffset attackRole optional spokeCount voice weight pairCurve aimOffset radius
halfWidth arcHalfAngle visual routeDirections homingTurnRate homingStopDistance
homingLifetime orbitDuration orbitSpeed hazardAt gapIndex frostRecovery castWith
crystalCadence fixedAimAngle rally frostMissile gapHalfWidth"""
SPELL = """at duration angularSpeed direction anchorOffset minPhase slices angularHalfWidth
mode tellDuration lockLead arms phaseArms startOffset baseRadius baseHalfWidth tipStartRadius
tipEndRadius thrustDuration retractDuration reverseAt reverseTell reversePause reverseSpeedScale
beamHalfWidth innerRadius outerRadius crownRoll approachDistance withLaserBurst burstIndex
burstFinish frostQuestions"""
PATTERN = "id name kind tell cue rest directionCycle horizon joinIceTail keepBurst events"
MECHANICS = "ring area orbit veil pizza laser spikes bridge electric".split()


def numbers(row, names, **limits):
    """Check optional fields without supplying defaults to the simulation."""
    for name in names.split():
        if name in row:
            numeric(row[name], name, **limits)


def flags(row, names):
    for name in names.split():
        if name in row:
            require(type(row[name]) is bool, f"{name} must be boolean")


def series(value, name):
    require(isinstance(value, list) and value, f"{name} must be a nonempty list")
    return value


def arm_counts(values, name):
    for n in series(values, name):
        numeric(n, name, minimum=1, integer=True)
        require(n <= 8, f"{name} cannot exceed 8")


def check_note(h, config):
    keys(h, NOTE, "at travel style count target layout offset curve parryable")
    numeric(h["travel"], "travel", minimum=0.001)
    numeric(h["count"], "count", minimum=1, integer=True)
    require(h["travel"] <= h["at"], "travel exceeds at (negative launch)")
    flags(h, "parryable optional frostRecovery crystalCadence")
    check_text(h, "style layout target originCue attackRole visual castWith")
    if "voice" in h:
        require(
            h["voice"] == "both" or type(h["voice"]) is int and h["voice"] in (0, 1),
            "voice must be 0, 1, or both",
        )
    numbers(
        h, "offset curve authoredOffset pairCurve aimOffset orbitSpeed fixedAimAngle", minimum=-math.inf
    )
    numbers(h, "spokeCount routeDirections", minimum=1, integer=True)
    numbers(h, "gapIndex", integer=True)
    numbers(h, "spread weight halfWidth arcHalfAngle homingTurnRate homingStopDistance hazardAt")
    numbers(h, "radius orbitDuration homingLifetime", minimum=0.001)
    if "frostMissile" in h:
        missile = h["frostMissile"]
        keys(missile, "launchDelay travel tellDuration homingStopDistance homingLifetime")
        numbers(missile, "launchDelay homingStopDistance")
        numbers(missile, "travel tellDuration homingLifetime", minimum=0.001)
        require(h["target"] == "hazardGap", "frostMissile requires an ice target")
    if h["layout"] == "gap":
        require("gapHalfWidth" in h, "gap requires gapHalfWidth")
        # The lane at angle 0 is removed. Odd counts have no lane at π.
        max_angle = math.tau * (h["count"] // 2) / h["count"]
        numeric(h["gapHalfWidth"], "gapHalfWidth", minimum=0.001)
        require(h["gapHalfWidth"] <= max_angle, "gap removes every projectile")
    else:
        require("gapHalfWidth" not in h, "gapHalfWidth requires gap layout")
    if h["target"] == "hazardGap":
        require("hazardAt" in h, "hazardGap requires hazardAt")
    require(
        h["style"] in "straight brake return curve boomerang split orbit homing".split(),
        f"unknown style {h['style']}",
    )
    require(h["layout"] in ("radial", "spokes", "gap"), "invalid layout")
    require(h["target"] in ("track", "invite", "fixed", "hazardGap", "route"), "invalid target")
    if h["target"] == "fixed":
        require("fixedAimAngle" in h, "fixed requires fixedAimAngle")
    if h["style"] == "homing" and "rally" not in h:
        require(h["count"] <= config["maxHomingNotes"], "homing count exceeds maxHomingNotes")
    if "rally" in h:
        r = h["rally"]
        keys(r, "rounds gaps", "rounds gaps")
        numeric(r["rounds"], "rally rounds", minimum=2, integer=True)
        series(r["gaps"], "rally gaps")
        require(h["parryable"] and len(r["gaps"]) + 1 == r["rounds"], "invalid rally")
        for gap in r["gaps"]:
            numeric(gap, "rally gap", minimum=400)


def check_spell(h):
    keys(h, SPELL)
    check_text(h, "mode")
    flags(h, "crownRoll withLaserBurst burstFinish frostQuestions")
    numbers(h, "duration tellDuration", minimum=0.001)
    # The crystal materializes instantly. Only its warning and lifetime are timed.
    for field in ("thrustDuration", "retractDuration"):
        require(h.get(field, 0) == 0, f"{field} is fixed at 0. Use tellDuration or duration.")
    numbers(h, "minPhase", minimum=1, integer=True)
    numbers(h, "burstIndex", integer=True)
    numbers(h, "anchorOffset startOffset angularSpeed", minimum=-math.inf)
    numbers(
        h,
        "at angularHalfWidth lockLead baseRadius baseHalfWidth tipStartRadius "
        "tipEndRadius thrustDuration retractDuration reverseAt reverseTell reversePause "
        "reverseSpeedScale beamHalfWidth innerRadius outerRadius approachDistance",
    )
    if "direction" in h:
        require(type(h["direction"]) is int and h["direction"] in (-1, 1), "direction must be -1 or 1")
    if "slices" in h:
        require(h["slices"] in (3, 4), "ice supports 3 or 4 slices")
    if "arms" in h:
        arm_counts([h["arms"]], "arms")
    if "phaseArms" in h:
        arm_counts(h["phaseArms"], "phaseArms")
    if "innerRadius" in h and "outerRadius" in h:
        require(h["innerRadius"] < h["outerRadius"], "innerRadius must be below outerRadius")


def check_score(hits, spells):
    """Validate relationships again after the phase has removed unavailable hazards."""
    require(hits or spells, "empty score")
    for h in hits:
        if "castWith" in h:
            launch = h["at"] - h["travel"]
            require(
                any(s["kind"] == h["castWith"] and abs(s["at"] - launch) < 1e-7 for s in spells),
                f"missing simultaneous cast at {launch}",
            )
        if h["target"] == "hazardGap":
            require(
                any(s["kind"] == "pizza" and abs(s["at"] - h["hazardAt"]) < 1e-7 for s in spells),
                f"missing ice at {h['hazardAt']}",
            )


def check_text(row, fields):
    for key in fields.split():
        if key in row:
            require(isinstance(row[key], str), f"{key} must be text")


def check_cue(cue):
    keys(
        cue,
        "shape marks rays accent emblem motion tones beatGap family weight chargeDuration",
        "shape marks",
    )
    check_text(cue, "shape accent emblem motion family")
    require(cue["shape"], "missing cue shape")
    numbers(cue, "marks rays", minimum=1, integer=True)
    numbers(cue, "beatGap weight chargeDuration")
    if "tones" in cue:
        for tone in series(cue["tones"], "tones"):
            numeric(tone, "tone", minimum=0.001)


def pattern(row, attacks, config):
    common = "id name kind tell cue rest"
    keys(row, PATTERN if row["kind"] == "normal" else common + " " + SPELL, common)
    identifier(row["id"])
    numeric(row["rest"], "rest")
    check_text(row, "name tell")
    check_cue(row["cue"])
    flags(row, "horizon joinIceTail keepBurst")
    if "directionCycle" in row:
        for n in series(row["directionCycle"], "directionCycle"):
            numeric(n, "directionCycle", integer=True, minimum=1)
    if row["kind"] != "normal":
        require(row["kind"] in MECHANICS, "unknown special")
        check_spell({k: v for k, v in row.items() if k not in common.split()})
        return row
    hits, spells = [], []
    for i, event in enumerate(series(row.pop("events"), "events"), 1):
        try:
            numeric(event["at"], "at")
            require(("note" in event) != ("hazard" in event), "choose one note or hazard")
            if "note" in event:
                h = {**attacks["notes"][event.pop("note")], **event}
                check_note(h, config)
                hits.append(h)
            else:
                kind = event.pop("hazard")
                require(kind in MECHANICS, f"unknown hazard {kind}")
                h = {**attacks["hazards"].get(kind, {}), **event}
                check_spell(h)
                spells.append(dict(kind=kind, **h))
        except (ValueError, KeyError, TypeError) as error:
            raise ValueError(f"event {i}: {error}") from error
    check_score(hits, spells)
    return dict(
        row, hits=sorted(hits, key=lambda h: h["at"]), embedded=sorted(spells, key=lambda h: h["at"])
    )


BOSS = """id name description bellType target phases practice accent difficulty restFactor
decay decayPressure resonanceScale tuneScale breakThreshold breakMultiplier pressureBreak
specials specialCycle specialEvery specialFirstAfter timing crystalArms quietDuration
breakDuration phaseBreakDurations bits phaseStrainGain breakDecayDelay parryRewardScale
breakMinDuration breakMaxDuration tutorial passivePhases phaseTargets phaseTuneScales
breakTuneScale music cards illustration policy"""
POLICY = """signatures pulse separateArcsInPhase wideArena field reverseHazards lances
practiceIce separateCadence alternateCasts limitPartners iceOpeningPhase frostMissilePhase
bonusHealPhase finalePhase"""


def check_pulse(pulse):
    profile = "opening first second burstFlight burstBeat"
    keys(pulse, profile, profile)
    numbers(pulse, "burstFlight burstBeat", minimum=0.001)
    for key in ("opening", "first", "second"):
        part = pulse[key]
        fields = "rays flight beat toGold invite afterGold"
        try:
            keys(part, fields, fields)
            numeric(part["rays"], "rays", minimum=1, integer=True)
            numbers(part, "flight beat toGold invite afterGold", minimum=0.001)
        except ValueError as error:
            raise ValueError(f"{key}: {error}") from error


def check_phase_values(row, count):
    for name in ("phaseStrainGain", "phaseBreakDurations", "phaseTargets", "phaseTuneScales"):
        if name not in row:
            continue
        values = series(row[name], name)
        require(len(values) == count, f"expected one {name} per phase")
        for index, value in enumerate(values, 1):
            if name == "phaseBreakDurations":
                if value is None:  # Inherit the global break duration for this phase.
                    continue
                keys(value, "min max", "min max")
                numbers(value, "min max", minimum=0.001)
                require(value["min"] <= value["max"], f"phase {index}: min exceeds max")
            else:
                numeric(value, f"{name}[{index}]", minimum=0.001 if name == "phaseTargets" else 0)
    if "passivePhases" in row:
        require(isinstance(row["passivePhases"], list), "passivePhases must be a list")
        for phase in row["passivePhases"]:
            numeric(phase, "passivePhases", minimum=1, integer=True)
            require(phase <= count, "passivePhases exceeds phase count")
    policy = row["policy"]
    for key in (
        "iceOpeningPhase",
        "bonusHealPhase",
        "finalePhase",
        "frostMissilePhase",
        "separateArcsInPhase",
    ):
        if key in policy:
            numeric(policy[key], key, minimum=1, integer=True)
            require(policy[key] <= count, f"invalid {key}")


def check_phase_score(patterns, pid, index, pulse):
    require(pid in patterns and patterns[pid]["kind"] == "normal", f"unknown score {pid!r}")
    pattern = patterns[pid]
    spells = [h for h in pattern["embedded"] if h.get("minPhase", 1) <= index]
    try:
        check_score(pattern["hits"], spells)
        if pulse:
            require(not spells, "pulse requires note-only patterns")
    except ValueError as error:
        raise ValueError(f"phase {index}, {pid}: {error}") from error


def boss(row, patterns, common, models, stage):
    keys(row, BOSS, "id name bellType target phases breakThreshold breakMultiplier")
    for k in ("target", "breakThreshold", "breakMultiplier"):
        numeric(row[k], k, minimum=0.001)
    phases = series(row.pop("phases"), "phases")
    check_text(row, "name description accent illustration")
    flags(row, "pressureBreak tutorial")
    numbers(row, "difficulty specialEvery specialFirstAfter", integer=True)
    numbers(
        row,
        "restFactor decay decayPressure resonanceScale tuneScale quietDuration "
        "breakDecayDelay parryRewardScale breakTuneScale",
    )
    numbers(row, "breakDuration breakMinDuration breakMaxDuration", minimum=0.001)
    if "breakMinDuration" in row and "breakMaxDuration" in row:
        require(
            row["breakMinDuration"] <= row["breakMaxDuration"], "breakMinDuration exceeds breakMaxDuration"
        )
    if "crystalArms" in row:
        arm_counts(row["crystalArms"], "crystalArms")
    for key in ("cards", "specials", "specialCycle", "practice"):
        if key in row:
            require(
                isinstance(row[key], list) and all(isinstance(x, str) for x in row[key]),
                f"{key} must be a list of strings",
            )
    row.setdefault("difficulty", stage)
    row.setdefault("decay", 0)
    row.setdefault("decayPressure", 0)
    row.setdefault("tuneScale", 1)
    row.setdefault("restFactor", 1)
    row.setdefault("specialEvery", 0)
    row.setdefault("specialCycle", [])
    row.setdefault("specials", [])
    if "music" in row:
        identifier(row["music"])
    require(row["bellType"] in models, f"unknown model {row['bellType']}")
    policy = row.setdefault("policy", {})
    keys(policy, POLICY)
    policy.setdefault("signatures", ["notes"])
    check_phase_values(row, len(phases))
    flags(policy, "wideArena reverseHazards separateCadence alternateCasts limitPartners")
    for signature in series(policy["signatures"], "signatures"):
        require(
            signature in MECHANICS + ["notes", "arc", "homing", "rally"], f"unknown signature {signature!r}"
        )
    if "pulse" in policy:
        try:
            check_pulse(policy["pulse"])
        except ValueError as error:
            raise ValueError(f"policy.pulse: {error}") from error
    if "practiceIce" in policy:
        check_spell(policy["practiceIce"])
    if "field" in policy:
        field = policy["field"]
        keys(
            field,
            "firstCycle cycleGap maxUses waitForLances arms",
            "firstCycle cycleGap maxUses waitForLances arms",
        )
        for key in ("firstCycle", "cycleGap", "maxUses", "waitForLances"):
            numeric(field[key], key, integer=True)
        for profile in series(field["arms"], "field.arms"):
            for arm in series(profile, "field.arms phase"):
                require(arm in (3, 4), "invalid electric arms")
        row.update(fieldFirstCycle=field["firstCycle"], fieldCycleGap=field["cycleGap"])
    if "lances" in policy:
        keys(policy["lances"], "after repeatAfter", "after repeatAfter")
        numbers(policy["lances"], "after repeatAfter", integer=True)
    if "bits" in row:
        bits = row["bits"]
        keys(
            bits,
            "phase interval burstSize burstRest travel warning lockLead continuous origins parryable",
            "phase interval burstSize burstRest travel warning lockLead",
        )
        numbers(bits, "phase burstSize", minimum=1, integer=True)
        numbers(bits, "interval travel warning lockLead", minimum=0.001)
        numeric(bits["burstRest"], "burstRest")
        require(bits["phase"] <= len(phases), "bits.phase exceeds phase count")
        flags(bits, "continuous parryable")
        require(bits["lockLead"] <= bits["warning"], "lockLead exceeds warning")
    for index, p in enumerate(phases, 1):
        keys(p, "mode opener second pool", "pool")
        require(p["pool"] and isinstance(p["pool"], list), "empty phase pool")
        require(p.setdefault("mode", "full") in ("mix", "full", "sequence"), "unknown phase mode")
        p.setdefault("opener", p["pool"][0])
        for k in ("opener", "second"):
            if k in p:
                require(p[k] in p["pool"], f"{k} must be in pool")
        for pid in p["pool"]:
            check_phase_score(patterns, pid, index, p["mode"] == "mix" and "pulse" in policy)
    if "iceOpeningPhase" in policy:
        phase = phases[policy["iceOpeningPhase"] - 1]
        require(
            any(
                h["kind"] == "pizza"
                and h.get("duration")
                and h.get("minPhase", 1) <= policy["iceOpeningPhase"]
                for h in patterns[phase["opener"]]["embedded"]
            ),
            "ice opening requires an ice hazard with duration",
        )
    normals = list(dict.fromkeys(row.pop("practice", []) + [k for p in phases for k in p["pool"]]))
    for pid in normals:
        require(pid in patterns and patterns[pid]["kind"] == "normal", f"unknown score {pid!r}")
    for pid in row["specials"] + row["specialCycle"]:
        require(pid in patterns and patterns[pid]["kind"] != "normal", f"unknown special {pid!r}")
    times = {**common, **row.pop("timing", {})}
    for kind, pair in times.items():
        require(kind in MECHANICS and isinstance(pair, list) and len(pair) == 2, f"invalid timing {kind}")
        for ms in pair:
            numeric(ms, kind, minimum=0.001)
    row.update(
        phaseCount=len(phases),
        normals=normals,
        opener=phases[0]["opener"],
        phaseOpeners=[p["opener"] for p in phases],
        phaseModes=[p["mode"] for p in phases],
        phaseNormals=[p["pool"] for p in phases],
        specialTiming=times,
        patterns=normals + row["specials"],
    )
    if any("second" in p for p in phases):
        row["phaseSeconds"] = [p.get("second") for p in phases]
    if stage:
        row.update(
            ownNormals=normals,
            ownPhaseNormals=row["phaseNormals"],
            inheritedNormals=[],
            mechanics=["notes", "resonance"]
            + (["homing"] if row["difficulty"] >= 4 else [])
            + row["specials"],
        )
    return row


# Every combat key is read by name. An unnoticed typo otherwise reaches arithmetic
# as undefined, poisoning the battle clock or influence with NaN.
COMBAT = {
    "movement": "life ringRadius normalRadius normalHitRadius hiddenRadius hiddenHitRadius "
    "bulletRadius moveSpeed",
    "parry": "parryWindow lateParryWindow parryRecovery parrySuccessRecovery parryPlant "
    "parryLateralReach followThrough",
    "defense": "jumpDuration jumpDepth jumpLiftPower ringDangerDuration hideDuration "
    "hurtGrace hurtStun shockDuration reactionEarlyGrace reactionLateGrace",
    "tuning": "actionHoldDelay tuneWarmup echoWarmup tuneRamp tuneLow tuneHigh tuneKick "
    "moveLock echoDuration echoBoostDuration echoBoost parryGain interceptGain "
    "pressureGain decayDelay settleRatio settleCap",
    "phases": "phaseTransition phaseCount completionDuration crownTransition",
    "breaks": "breakDuration breakDecayDelay pressureBuildMs pressureGrace pressureDecay "
    "unpreparedBreak preparedBreak",
    "freeze": "hitStopParry hitStopTwin hitStopReply hitStopFinal hitStopHurt",
    "hazards": "orbitNoteDuration fieldTell fieldDuration fieldShockDuration crystalStopRadius "
    "crystalHalfWidth crystalArms crystalDuration crystalFade maxHomingNotes soloClearance",
    "telegraph": "aimLead targetLead trackLock inviteLock firstPatternDelay candyDelay launchCue "
    "pagePreview strikeTail",
}


def combat(groups):
    sections = " ".join(COMBAT)
    keys(groups, sections, sections)
    config = {}
    for section, fields in COMBAT.items():
        values = groups[section]
        try:
            keys(values, fields, fields)
            for key, value in values.items():
                if key == "crystalArms":
                    arm_counts(value, key)
                else:
                    numeric(value, key)
                config[key] = value
        except ValueError as error:
            raise ValueError(f"{section}: {error}") from error
    numbers(config, "life maxHomingNotes phaseCount", integer=True, minimum=1)
    numbers(
        config,
        "ringRadius normalRadius normalHitRadius hiddenRadius hiddenHitRadius "
        "bulletRadius moveSpeed jumpDuration hideDuration tuneRamp crystalDuration "
        "crystalFade fieldDuration aimLead targetLead pagePreview pressureBuildMs "
        "phaseTransition crownTransition completionDuration",
        minimum=0.001,
    )
    require(
        config["parryRecovery"] >= config["parryWindow"] + config["lateParryWindow"] + 90,
        "parryRecovery must include both windows and 90 ms recovery",
    )
    return config


def check_items(items):
    fields = (
        "powerDuration powerMultiplier angularReach firstDelay delayRange nextDelay "
        "nextDelayRange maxPerKind maxOnRing minimumSeparation nearOffset offsetRange "
        "fallbackOffsets bonusOffsets heal"
    )
    keys(items, fields, fields)
    numbers(items, "powerDuration powerMultiplier angularReach", minimum=0.001)
    numbers(items, "maxPerKind maxOnRing heal", minimum=1, integer=True)
    numbers(
        items, "firstDelay delayRange nextDelay nextDelayRange minimumSeparation nearOffset offsetRange"
    )
    for key in ("fallbackOffsets", "bonusOffsets"):
        for offset in series(items[key], key):
            numeric(offset, key)
    require(
        items["angularReach"] <= math.pi and items["minimumSeparation"] <= math.pi,
        "angularReach and minimumSeparation cannot exceed π radians",
    )


def compile_design(root: Path, models):
    src = root / "design"
    campaign = read(src / "campaign.yml")
    keys(
        campaign,
        "stages composition cameraHalfWindow controls treeScale",
        "stages composition cameraHalfWindow controls treeScale",
    )
    numeric(campaign["cameraHalfWindow"], "cameraHalfWindow", minimum=0.001)
    for scale in series(campaign["treeScale"], "treeScale"):
        numeric(scale, "treeScale", minimum=0.001)
    keys(
        campaign["composition"],
        "targetBeats maxOrdinaryBeats glacierGap",
        "targetBeats maxOrdinaryBeats glacierGap",
    )
    for k, v in campaign["composition"].items():
        numeric(v, k, minimum=1, integer=True)
    controls = campaign["controls"]
    keys(
        controls,
        "reverseMovement autoTune cameraWindow playerLayout",
        "reverseMovement autoTune cameraWindow playerLayout",
    )
    require(controls["playerLayout"] in ("single", "opposite", "trio"), "invalid player layout")
    flags(controls, "reverseMovement autoTune cameraWindow")
    stages = series(campaign["stages"], "stages")
    for stage in stages:
        identifier(stage)
    require(
        len(stages) >= 2 and stages[0] == "tutorial" and len(stages) == len(set(stages)),
        "campaign requires tutorial followed by distinct stage IDs",
    )
    try:
        config = combat(read(src / "combat.yml"))
    except ValueError as error:
        raise ValueError(f"combat.yml: {error}") from error
    presets = read(src / "attacks.yml")
    keys(presets, "notes hazards", "notes hazards")
    require(
        all(isinstance(presets[k], dict) for k in ("notes", "hazards")),
        "attacks.yml: notes and hazards must be mappings",
    )
    for name, preset in presets["notes"].items():
        try:
            keys(preset, NOTE)
        except ValueError as error:
            raise ValueError(f"attacks.yml: notes.{name}: {error}") from error
    for name, preset in presets["hazards"].items():
        try:
            require(name in MECHANICS, f"unknown hazard {name!r}")
            check_spell(preset)
        except ValueError as error:
            raise ValueError(f"attacks.yml: hazards.{name}: {error}") from error
    patterns = {}
    for file in sorted((src / "patterns").rglob("*.yml")):
        try:
            p = pattern(read(file), presets, config)
            require(p["id"] == file.stem, "filename must match id")
            require(p["id"] not in patterns, "duplicated pattern")
            patterns[p["id"]] = p
        except (ValueError, KeyError, TypeError) as exc:
            raise ValueError(f"{file}: {exc}") from exc
    timings = read(src / "hazards.yml")
    bosses = []
    for index, stage in enumerate(stages):
        path = src / "bosses" / (identifier(stage) + ".yml")
        try:
            b = boss(read(path), patterns, timings, models, index)
            require(b["id"] == stage, "filename must match id")
            require(bool(b.get("tutorial")) == (index == 0), "tutorial slot mismatch")
            bosses.append(b)
        except (ValueError, KeyError, TypeError) as exc:
            raise ValueError(f"{path}: {exc}") from exc
    items = read(src / "items.yml")
    try:
        check_items(items)
    except ValueError as error:
        raise ValueError(f"items.yml: {error}") from error
    return dict(config=config, items=items, patterns=patterns, stages=bosses, campaign=campaign)
