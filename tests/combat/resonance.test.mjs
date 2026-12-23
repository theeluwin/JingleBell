import test from 'node:test';
import assert from 'node:assert/strict';
import { BOSS_LIST, CONFIG as C } from '../../game/data.js';
import { approx, toTime } from '../helpers.mjs';
import { exercise } from './arena.mjs';

const beat = 1000;

for (const [label, offset, success] of [
  ['one millisecond early', -C.parryWindow - 1, false],
  ['first valid instant', -C.parryWindow, true],
  ['end of late grace', C.lateParryWindow, C.lateParryWindow > 0],
  ['one millisecond late', C.lateParryWindow + 1, false],
]) {
  test(`gold contact, ${label}`, () => {
    const game = exercise({ notes: [{ at: beat }] });
    const s = game.state;
    toTime(game, beat + offset);
    game.pressAction();
    game.releaseAction();
    game.update(C.parryWindow + C.lateParryWindow + 10);
    assert.equal(s.stats.parries, Number(success));
    assert.equal(s.stats.lateParries, Number(success && offset >= 0));
    assert.equal(s.stats.damageTaken, Number(!success));
  });
}

test('a black note ignores an active parry and cancels the held attack', () => {
  const game = exercise({ notes: [{ at: beat, parryable: false }] });
  toTime(game, beat - C.parryWindow / 2);
  game.pressAction();
  toTime(game, beat);
  const s = game.state;
  assert.equal(s.life, C.life - 1);
  assert.equal(s.channel, null);
  assert.equal(s.echoUntil, 0);
  assert.equal(s.stats.parries, 0);
});

test('parrying one spoke leaves distant notes in the same volley active', () => {
  const game = exercise({ notes: [{ at: beat, layout: 'radial', count: 4 }] });
  toTime(game, beat - 1);
  game.pressAction();
  game.update(1);
  const notes = game.state.projectiles;
  assert.equal(notes.filter((p) => p.returned).length, 1);
  assert.equal(notes.filter((p) => !p.returned && !p.removed).length, 3);
});

test('one gesture can return two simultaneous notes but earns one credit', () => {
  const game = exercise({ notes: [{ at: beat, count: 2, spread: 0 }] });
  const s = game.state;
  toTime(game, beat - 1);
  game.pressAction();
  toTime(game, beat);
  assert.equal(s.returns.length, 2);
  assert.equal(s.stats.parries, 1);
  approx(s.guard.readyAt, beat + C.parrySuccessRecovery);
  assert.equal(s.strain, 0);
  toTime(game, s.returns[0].hitAt);
  approx(s.strain, game._strainGain());
  assert.equal(s.chain, 1);
  assert.ok(s.channel.boost);
  approx(s.channel.connectAt, Math.max(s.time, s.channel.intentUntil) + C.echoWarmup);
  toTime(game, s.channel.connectAt);
  assert.equal(s.stats.tuneConnections, 1);
  assert.equal(s.echoUntil, 0);
});

test('the last return announces the opening in flight and interrupts the next attack on arrival', () => {
  const game = exercise({ notes: [{ at: beat }, { at: beat + 500, parryable: false }] });
  const s = game.state;
  s.strain = game._breakThreshold() - game._strainGain();
  assert.ok(game.getView().boss.breakNear);
  toTime(game, beat - 1);
  game.pressAction();
  game.releaseAction();
  toTime(game, beat);
  const { hitAt } = s.returns[0];
  const forecast = toTime(game, hitAt - 1).boss;
  assert.ok(forecast.breakCommitted);
  assert.equal(forecast.breaking, false);
  const opening = toTime(game, hitAt).boss;
  assert.ok(opening.breaking);
  assert.equal(s.encounter, null);
  assert.equal(s.strain, 0);
  toTime(game, s.breakUntil);
  assert.equal(s.stats.breaks, 1);
  assert.equal(s.life, C.life);
  assert.equal(game.getView().boss.breaking, false);
});

test('tuning before a pressure break improves its duration and multiplier', () => {
  const bossId = BOSS_LIST.find((b) => b.pressureBreak).id;
  function opening(prepared) {
    const game = exercise({ bossId, notes: [{ at: C.tuneWarmup + C.pressureBuildMs + 1000 }] });
    if (prepared) game.pressAction();
    game.update(C.tuneWarmup + C.pressureBuildMs + 10);
    game.releaseAction();
    game.state.strain = game._breakThreshold();
    assert.ok(game._tryBreak());
    return game.getView().boss;
  }
  const base = opening(false);
  const tuned = opening(true);
  assert.ok(tuned.breakRemaining > base.breakRemaining);
  assert.ok(tuned.openingMultiplier > base.openingMultiplier);
});

test('a note on its way back cannot give credit to a completed phase', () => {
  const game = exercise({ notes: [{ at: beat }] });
  toTime(game, beat - 1);
  game.pressAction();
  game.update(1);
  game.releaseAction();
  const s = game.state;
  assert.equal(s.returns.length, 1);
  game._gain(game._phaseTarget(), 'tune');
  toTime(game, s.phaseTransitionUntil);
  assert.equal(s.phase, 2);
  assert.equal(s.stats.parries, 1);
  assert.equal(s.strain, 0);
  assert.equal(s.influence, 0);
  assert.equal(s.echoUntil, 0);
});
