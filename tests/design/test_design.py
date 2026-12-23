"""Run authoring checks on an isolated campaign, without saving generated files."""

import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from models import compile_models
from sound import resolve_bells

from design import combat, compile_design, frames, pattern, read
from resources import compile_resources, track


class DesignTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def save(self, path, data):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf8")

    def test_duplicate_yaml_keys_report_the_offending_line(self):
        path = self.root / "score.yml"
        path.write_text("events:\n  - at: 2f\n    at: 3f\n", encoding="utf8")
        with self.assertRaisesRegex(ValueError, "line 3: duplicate at"):
            read(path)

    def test_fractional_frames_and_ms_can_mix(self):
        result = frames({"travel": "4.5f", "beats": ["60f", 45, "1f"]})
        self.assertEqual(result["travel"], 75)
        self.assertEqual(result["beats"], [1000, 45, 1000 / 60])

    def test_recovery_must_cover_early_and_late_windows(self):
        config = read(ROOT / "design/combat.yml")
        config["parry"].update(parryWindow="10f", lateParryWindow="3f", parryRecovery="21f")
        self.assertEqual(combat(frames(config))["parryWindow"], 10000 / 60)
        config["parry"]["parryRecovery"] = 300
        with self.assertRaisesRegex(ValueError, "parryRecovery"):
            combat(frames(config))

    def test_a_boss_and_score_can_be_added_entirely_in_yaml(self):
        shutil.copytree(ROOT / "design", self.root / "design")
        campaign = read(self.root / "design/campaign.yml")
        boss = read(ROOT / "examples/aurora.yml")
        score = read(ROOT / "examples/north.yml")
        boss["id"] = "guest"
        score["id"] = "guest_score"
        for phase in boss["phases"]:
            phase["pool"][0] = score["id"]
            if "opener" in phase:
                phase["opener"] = score["id"]
        campaign["stages"].insert(-1, boss["id"])
        self.save("design/campaign.yml", campaign)
        self.save("design/bosses/guest.yml", boss)
        self.save("design/patterns/guest/guest_score.yml", score)
        models = compile_models(self.root)["models"]
        result = compile_design(self.root, models)
        added = result["stages"][-2]
        self.assertEqual(added["id"], "guest")
        self.assertEqual(added["phaseOpeners"], ["guest_score"] * 2)
        self.assertEqual(added["phaseModes"], ["sequence", "full"])
        notes = result["patterns"]["guest_score"]
        self.assertEqual([n["at"] for n in notes["hits"]], [2000, 2750, 215000 / 60])
        self.assertEqual(notes["embedded"][0]["duration"], 150)
        for field, value, message in [
            ("bellType", "no_such_model", "unknown model"),
            ("phases", [{"pool": ["no_such_pattern"]}], "unknown score"),
        ]:
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, message):
                self.save("design/bosses/guest.yml", {**boss, field: value})
                compile_design(self.root, models)

    def test_invalid_note_and_hazard_combinations_are_rejected(self):
        config = combat(read(ROOT / "design/combat.yml"))
        attacks = read(ROOT / "design/attacks.yml")
        for change, message in [
            ({"travel": 2500}, "negative launch"),
            ({"hazard": "laser"}, "choose one"),
            ({"note": "nonesuch"}, "nonesuch"),
            ({"note": "iceGold", "hazardAt": 300}, "missing ice"),
        ]:
            score = read(ROOT / "examples/north.yml")
            score["events"][0].update(change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, message):
                pattern(score, attacks, config)

    def test_aliases_may_chain_but_cannot_form_cycles(self):
        voices = resolve_bells({"a": {}, "b": "a", "c": "b"})
        self.assertIs(voices["c"], voices["a"])
        with self.assertRaisesRegex(ValueError, "circular"):
            resolve_bells({"a": "b", "b": "a"})

    def test_music_uses_only_active_tracks_and_defaults_to_full_loops(self):
        self.save("resources/music.yml", read(ROOT / "resources/music.yml") | {"menu": "main"})
        self.save("resources/tracks/draft.yml", {})
        original = next(
            p for p in (ROOT / "resources/music").iterdir() if p.suffix in {".mp3", ".ogg", ".wav"}
        )
        name = "new track" + original.suffix
        self.save("resources/tracks/main.yml", dict(title="New", composer="Me", gain=0.2, sources=[name]))
        folder = self.root / "resources/music"
        folder.mkdir()
        shutil.copy(original, folder / name)
        with patch("resources.audio_duration", return_value=30):
            output = compile_resources(self.root, {"stages": [{}]})
            self.assertEqual(list(output["tracks"]), ["main"])
            self.assertEqual(output["tracks"]["main"]["sources"], ["./audio/new%20track" + original.suffix])
            self.assertIsNone(output["tracks"]["main"]["loopEnd"])
            with self.assertRaisesRegex(ValueError, "unknown music"):
                compile_resources(self.root, {"stages": [{"music": "missing"}]})

    def test_music_rejects_path_escapes_reversed_loops_and_missing_media(self):
        spec = dict(title="Test", composer="Me", gain=0.1, sources=["missing.ogg"])
        for change, error in [
            ({"sources": ["../escape.ogg"]}, "local filename"),
            ({"loopStart": 4, "loopEnd": 3}, "loopEnd"),
            ({}, "missing or linked"),
        ]:
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, error):
                track(spec | change, self.root)
