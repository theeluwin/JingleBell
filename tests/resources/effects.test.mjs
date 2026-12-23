import assert from 'node:assert/strict';
import test from 'node:test';
import { STAGE_LIST } from '../../game/data.js';
import { GameAudio } from '../../game/audio.js';
import sound from '../../game/generated/sound.js';

function recorder() {
  const audio = new GameAudio();
  const tones = [];
  audio.tone = (hz, duration, options) => tones.push({ hz, duration, ...options });
  return { audio, tones };
}

test('each bell loads its own voice and only prepares effects needed by the stage', () => {
  for (const { id, bellType, policy } of STAGE_LIST) {
    assert.ok(Object.hasOwn(sound.bells, bellType));
    const { audio } = recorder();
    let warmed = false;
    audio.warmCurrent = () => {
      warmed = true;
    };
    audio.event({ type: 'start', bossId: id, bellType });
    assert.equal(audio.bellType, bellType);
    assert.equal(warmed, !!policy.field);
  }
});

test('one catch sounds once per input, independently of its impact on the bell', () => {
  const { audio, tones } = recorder();
  const hit = { type: 'parry', parryInputAt: 700, time: 705 };
  audio.event(hit);
  const n = tones.length;
  assert.ok(n > 0);
  audio.event({ ...hit, time: 725 });
  assert.equal(tones.length, n);
  audio.event({ ...hit, type: 'bossHit', source: 'resonance', time: 960 });
  assert.ok(tones.length > n);
  assert.equal(audio.music.enabled, true);
});

test('a laser warning, lock and shot use the same sequence index', () => {
  const laser = sound.laser;
  for (const sequenceIndex of [0, 1, 7]) {
    const scale = 2 ** ((sequenceIndex * laser.semitones) / 12);
    for (const [type, hz] of [
      ['specialTell', laser.warningHz],
      ['laserLock', laser.lockHz],
      ['hazardStart', laser.fireHz],
    ]) {
      const { audio, tones } = recorder();
      audio.event({ kind: 'laser', type, sequenceIndex });
      assert.equal(tones[0].hz, hz * scale);
    }
  }
});

test('the two item cues mirror each other in stereo', () => {
  function sides(kind) {
    const { audio, tones } = recorder();
    audio.event({ type: 'itemSpawn', kind });
    return tones.filter((_, i) => i % 2 === 0).map((voice) => voice.pan);
  }
  const left = sides('clear');
  assert.deepEqual(
    left,
    sound.item.map((item) => item.pan)
  );
  assert.deepEqual(
    sides('power'),
    left.map((pan) => -pan)
  );
});
