import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG as C, PICKUP_RULES as items } from '../../game/data.js';
import { wrapAngle } from '../../game/motion.js';
import { approx, setWorldMove } from '../helpers.mjs';
import { arena, exercise } from './arena.mjs';

test('both stars spawn apart, survive transition and occupy slots in the next phase', () => {
  const game = arena();
  const s = game.state;
  assert.ok(s.pickupAt >= items.firstDelay && s.pickupAt <= items.firstDelay + items.delayRange);
  game.update(s.pickupAt);
  assert.equal(s.pickups.length, 1);
  const delay = s.pickupAt - s.time;
  assert.ok(delay >= items.nextDelay && delay <= items.nextDelay + items.nextDelayRange);
  game.update(delay);
  const saved = structuredClone(s.pickups);
  assert.deepEqual(saved.map((p) => p.kind).sort(), ['clear', 'power']);
  assert.ok(Math.abs(wrapAngle(saved[1].angle - saved[0].angle)) >= items.minimumSeparation);
  assert.equal(s.pickupKind, null);

  game._gain(game._phaseTarget(), 'resonance');
  game.update(C.phaseTransition);
  s.nextPatternAt = Infinity;
  game.update(s.pickupAt - s.time);
  assert.deepEqual(s.pickups, saved);
  assert.equal(s.pickups.length, items.maxOnRing);
  s.angle = saved[0].angle;
  game.update(10);
  assert.equal(s.stats.pickupsSpawned, saved.length + 1);
  assert.equal(s.pickups.length, items.maxOnRing);
});

test('rail pickup crosses the angular seam while airborne and heals only missing life', () => {
  const game = arena();
  const s = game.state;
  s.angle = Math.PI - 1.5 * items.angularReach;
  s.life -= 1;
  game._spawnPickup('clear', -Math.PI + items.angularReach);
  game.jump();
  setWorldMove(game, 1);
  game.update((items.angularReach * 3000) / C.moveSpeed);
  assert.equal(s.pickups.length, 0);
  assert.equal(s.life, C.life);
  assert.equal(s.stats.healedLife, 1);
  assert.equal(s.stats.clearItems, 1);
});

test('a blue star clears visible threats at full life, preserving future and exterior attacks', () => {
  const game = exercise({
    notes: [{ at: 1000, parryable: false }, { at: 4000 }],
    hazards: [
      { kind: 'ring', at: 1000, tellDuration: 500 },
      { kind: 'spikes', at: 1200, tellDuration: 500 },
    ],
  });
  const s = game.state;
  const [ring, spikes] = s.encounter.hazards;
  game.update(999);
  game._spawnPickup('clear', s.angle);
  game.update(1);
  assert.equal(s.stats.clearedProjectiles, 1);
  assert.equal(s.stats.clearedHazards, 1);
  assert.ok(ring.cancelled);
  assert.ok(spikes.announced && !spikes.cancelled);
  assert.equal(s.life, C.life);
  assert.equal(s.stats.healedLife, 0);
  assert.equal(s.encounter.groups[1].result, 'pending');
  game.update(spikes.contactAt - s.time);
  assert.equal(s.stats.damageTaken, 1);
});

test('the power timer starts on collection and multiplies only tuning', () => {
  const game = arena();
  const s = game.state;
  game.update(100);
  game._spawnPickup('power', s.angle);
  game.update(1);
  approx(s.itemPowerUntil - s.time, items.powerDuration);
  game._gain(1, 'resonance');
  approx(s.influence, 1);
  game._gain(1, 'tune');
  approx(s.influence, 1 + items.powerMultiplier);
  game.update(items.powerDuration);
  assert.equal(s.itemPowerUntil, 0);
  const after = s.influence;
  game._gain(1, 'tune');
  approx(s.influence - after, 1);
});

test('collecting a power star spends it even when the phase ends early', () => {
  const game = arena();
  const s = game.state;
  game._spawnPickup('power', s.angle);
  game.update(1);
  assert.ok(s.itemPowerUntil > s.time);
  game._gain(game._phaseTarget(), 'tune');
  game.update(C.phaseTransition);
  assert.equal(s.phase, 2);
  assert.equal(s.itemPowerUntil, 0);
  assert.equal(s.pickups.length, 0);
});
