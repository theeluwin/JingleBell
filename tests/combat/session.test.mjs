import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG as C, FIRST_BOSS } from '../../game/data.js';
import { GameEngine } from '../../game/engine.js';
import { approx } from '../helpers.mjs';
import { arena } from './arena.mjs';

test('ready and paused sessions spend no time or inputs, even on a long frame', () => {
  const game = new GameEngine({ seed: 3 });
  game.update(2000);
  assert.equal(game.state.time, 0);
  assert.equal(game.pressAction(), false);
  game.start();
  game.pressAction();
  game.update(20);
  game.pause();
  game.update(2000);
  assert.equal(game.state.time, 20);
  assert.equal(game.state.actionHeld, false);
  assert.equal(game.state.guard.eligible, false);
  assert.equal(game.state.channel, null);
  game.resume();
  game.update(10);
  assert.equal(game.state.stats.elapsedMs, 30);
});

test('resuming in cover keeps the stage frozen until hide is pressed again', () => {
  const game = arena();
  game.setHide(true);
  game.update(C.hideDuration);
  game.pause();
  game.resume();
  game.update(500);
  approx(game.state.time, C.hideDuration);
  assert.ok(game.setHide(true));
  game.update(10);
  approx(game.state.time, C.hideDuration + 10);
  assert.equal(game.state.hideProgress, 1);
});

test('slow practice preserves life, counts mistakes and cannot clear a looped pattern', () => {
  const game = arena({ practice: true, speed: 0.7, patternId: FIRST_BOSS.patterns[0] });
  game.update(100);
  const s = game.state;
  approx(s.time, 70);
  approx(s.stats.elapsedMs, 100);
  game._hurt('note');
  assert.equal(s.stats.misses, 1);
  assert.equal(s.life, C.life);
  game._gain(game._phaseTarget(), 'tune');
  assert.ok(s.influence < game._phaseTarget());
  assert.equal(s.phaseTransitionUntil, 0);
  assert.equal(s.pickupKind, null);
});

test('a fatal hit ends the attempt once and retry restores the initial seeded state', () => {
  const game = new GameEngine({ seed: 3 });
  game.start();
  const initial = game.getView();
  game.pressAction();
  game.update(50);
  game.state.life = 1;
  game._hurt('note');
  game._hurt('second note');
  game.update(1000);
  assert.equal(game.state.status, 'lost');
  assert.equal(game.state.time, 50);
  assert.equal(game.events.filter((e) => e.type === 'lose').length, 1);
  game.restart();
  assert.deepEqual(game.getView(), initial);
});

test('each full disk advances one phase and the final animation costs no record time', () => {
  const game = arena();
  const s = game.state;
  game.update(100);
  for (let phase = 1; phase <= FIRST_BOSS.phaseCount; phase++) {
    assert.equal(s.phase, phase);
    assert.equal(s.influence, 0);
    game._gain(game._phaseTarget(), 'tune');
    assert.equal(s.stats.phaseClears, phase);
    assert.equal(game.pressAction(), false);
    assert.equal(game._hurt('late hit'), false);
    if (phase < FIRST_BOSS.phaseCount) game.update(C.phaseTransition);
  }
  assert.equal(s.status, 'finishing');
  const clearTime = s.stats.elapsedMs;
  game.update(C.completionDuration);
  assert.equal(s.status, 'won');
  assert.equal(s.stats.elapsedMs, clearTime);
  assert.equal(game.events.filter((e) => e.type === 'win').length, 1);
});
