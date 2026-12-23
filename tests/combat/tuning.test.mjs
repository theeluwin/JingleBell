import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG as C } from '../../game/data.js';
import { approx, toTime } from '../helpers.mjs';
import { arena } from './arena.mjs';

test('holding strikes immediately, waits for intent and warms up before earning progress', () => {
  const game = arena();
  const s = game.state;
  game.update(C.tuneWarmup);
  assert.equal(s.influence, 0);
  assert.ok(game.pressAction());
  assert.equal(game.pressAction(), false);
  assert.equal(s.guard.pressedAt, s.time);
  game.update(1);
  const beam = s.channel;
  approx(beam.intentUntil, s.guard.pressedAt + C.actionHoldDelay);
  approx(beam.connectAt, beam.startedAt + C.tuneWarmup);
  if (beam.connectAt > beam.intentUntil) {
    toTime(game, beam.intentUntil);
    assert.equal(beam.stage, 'warmup');
  }
  // Even a short authored warmup cannot overlap the initial parry.
  const ready = Math.max(beam.connectAt, beam.intentUntil, s.guard.activeUntil);
  if (s.time < ready - 1) toTime(game, ready - 1);
  assert.equal(s.influence, 0);
  toTime(game, ready);
  if (ready === s.guard.activeUntil) game.update(1);
  assert.equal(beam.stage, 'channel');
  assert.equal(s.stats.tuneConnections, 1);
  approx(s.influence, C.tuneKick * game._baseTuneScale());
  const initial = s.influence;
  game.update(C.tuneRamp);
  const ramp = s.influence - initial;
  game.update(C.tuneRamp);
  assert.ok(s.influence - initial - ramp > ramp);
  assert.equal(s.stats.tuneConnections, 1);
});

test('release during warmup spends the guard but grants no progress', () => {
  const game = arena();
  game.pressAction();
  game.update(Math.min(C.actionHoldDelay, C.tuneWarmup) / 2);
  game.releaseAction();
  assert.equal(game.state.channel, null);
  assert.equal(game.pressParry(), false);
  game.releaseParry();
  toTime(game, C.parryRecovery);
  assert.equal(game.state.influence, 0);
  assert.ok(game.pressParry());
});

test('movement interrupts the beam, respects recovery, then permits a fresh warmup', () => {
  const game = arena();
  const s = game.state;
  game.pressAction();
  game.update(Math.max(C.tuneWarmup, C.actionHoldDelay, C.parryWindow) + 10);
  const { angle, influence } = s;
  assert.ok(influence > 0);
  game.setMove(1);
  assert.equal(s.channel, null);
  if (C.moveLock > 1) {
    game.update(C.moveLock - 1);
    assert.equal(s.angle, angle);
  }
  game.update(10);
  assert.notEqual(s.angle, angle);
  assert.equal(s.influence, influence);
  game.setMove(0);
  game.update(1);
  assert.notEqual(s.channel.stage, 'channel');
  toTime(game, s.channel.connectAt);
  assert.equal(s.stats.tuneConnections, 2);
});

test('hurt and idle recovery cannot erase the settled part of tuning', () => {
  const game = arena();
  const s = game.state;
  game._gain(2, 'tune');
  game._gain(3, 'resonance');
  approx(s.settled, 2 * C.settleRatio);
  game.update(C.decayDelay);
  approx(s.influence, 5);
  game.update(100);
  assert.ok(s.influence < 5);
  game._hurt('note');
  game.update(C.decayDelay + 5000);
  approx(s.influence, s.settled);
});
