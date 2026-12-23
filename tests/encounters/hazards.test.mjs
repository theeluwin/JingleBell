import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../game/data.js';
import { conflictsWithSummon } from '../../game/combat/telegraphs.js';
import { toTime, until } from '../helpers.mjs';
import { round } from './round.mjs';

for (const [kind, response] of [
  ['orbit', 'jump'],
  ['veil', 'hide'],
]) {
  test(`${kind}: ${response} works during the response window; waiting costs a hit`, () => {
    for (const respond of [true, false]) {
      const { game, state, score } = round('chime', kind);
      const hazard = score.hazard;
      toTime(game, hazard.contactAt, 50);
      until(game, () => hazard.pendingResponses?.primary, hazard.duration, 5);
      assert.ok(hazard.pendingResponses?.primary, kind);
      if (respond) assert.ok(response === 'jump' ? game.jump() : game.setHide(true));
      game.update(CONFIG.reactionLateGrace + 10);
      assert.equal(state.stats.damageTaken, respond ? 0 : 1);
      assert.equal(state.stats[response + 's'], respond ? 1 : 0);
    }
  });
}

test('a moving summon excludes incompatible responses, not ordinary notes', () => {
  assert.ok(conflictsWithSummon('orbit', 'area'));
  assert.ok(conflictsWithSummon('veil', 'ring'));
  assert.ok(conflictsWithSummon('pizza', 'homing'));
  for (const kind of ['orbit', 'veil', 'pizza']) {
    assert.ok(conflictsWithSummon(kind, 'rally'));
    assert.equal(conflictsWithSummon(kind, 'notes'), false);
  }
});

for (const kind of ['laser', 'spikes']) {
  test(`${kind}: the locked aim hits a stationary player and leaves an escape route`, () => {
    for (const move of [true, false]) {
      const { game, state, score } = round('crown', kind);
      const hazard = score.hazard;
      assert.ok(hazard.cueAt < hazard.lockAt && hazard.lockAt < hazard.contactAt);
      toTime(game, hazard.lockAt, 50);
      assert.ok(hazard.announced && hazard.aimLocked);
      const locked = hazard.aimAngle;
      if (move) {
        const halfway = Math.PI / hazard.arms;
        game.setMove(1);
        game.update(Math.min((halfway * 1000) / CONFIG.moveSpeed, hazard.contactAt - hazard.lockAt));
        game.setMove(0);
      }
      toTime(game, hazard.endAt, 50);
      assert.equal(hazard.aimAngle, locked);
      assert.equal(state.stats.damageTaken, move ? 0 : 1);
    }
  });
}

test('electricity spends only the touched ray and briefly stops movement without damage', () => {
  const { game, state } = round('cowbell');
  const field = game._makeHazard('electric', CONFIG.fieldTell);
  state.time = field.contactAt;
  game._advanceField(field);
  const rays = field.fieldAngles;
  assert.equal(rays.length, field.arms);
  state.angle = rays[0];
  game._advanceField(field);
  assert.deepEqual(field.fieldAngles, rays.slice(1));
  assert.equal(state.shockUntil - state.time, CONFIG.fieldShockDuration);
  game._advanceField(field);
  assert.equal(game.events.filter((e) => e.type === 'electricShock').length, 1);
  assert.equal(state.stats.damageTaken, 0);
  const contact = state.angle;
  state.encounter = null;
  state.nextPatternAt = Infinity;
  game.setMove(1);
  game.update(CONFIG.fieldShockDuration);
  assert.equal(state.angle, contact);
  game.update(5);
  assert.notEqual(state.angle, contact);
});
