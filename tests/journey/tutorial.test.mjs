import test from 'node:test';
import assert from 'node:assert/strict';
import { TUTORIAL_BOSS } from '../../game/data.js';
import { SOLO_INTRO_MS, lessonButtonTarget } from '../../game/tutorial.js';
import { started, until, advance } from '../helpers.mjs';

const lesson = (reverseMovement = false) =>
  started({ bossId: TUTORIAL_BOSS.id, seed: 1, tuning: { reverseMovement } });
const wait = (game, condition) => until(game, condition, 45000, 20);
const unit = (game, name) => wait(game, (v) => v.tutorial?.unit === name);

// Follow only the displayed controls. A successful tap is not a hit on the bell yet.
function reflect(game, hold = false) {
  const { tutorial, stats } = wait(game, (v) => v.tutorial?.targetKind === 'gold');
  if (!tutorial.aligned) {
    assert.equal(Math.abs(tutorial.direction), 1);
    game.setMove(tutorial.direction);
    wait(game, (v) => v.tutorial.aligned);
    game.setMove(0);
  }
  const cue = wait(game, (v) => v.tutorial.timingNow);
  assert.equal(cue.tutorial.targetAngle, tutorial.targetAngle);
  assert.equal(lessonButtonTarget(cue.tutorial), 'action');
  assert.ok(game.pressAction());
  if (!hold) game.releaseAction();
  const returning = wait(game, (v) => v.tutorial.reflected);
  assert.equal(returning.stats.parries, stats.parries + 1);
  assert.equal(returning.tutorial.landed, tutorial.landed);
  const arrival = wait(game, (v) => !v.tutorial.reflected);
  assert.equal(arrival.tutorial.landed, tutorial.landed + 1);
  return arrival;
}

function completePhrase(game, holdLast = false) {
  const { tutorial } = wait(game, (v) => v.tutorial?.targetKind === 'gold');
  for (let i = 1; i < tutorial.required; i++) reflect(game);
  return reflect(game, holdLast);
}

test('holding alone can finish the tutorial without awarding unperformed actions', () => {
  const game = lesson();
  const chapters = new Set();
  game.pressAction();
  const end = until(
    game,
    (v) => {
      if (v.tutorial) chapters.add(v.tutorial.unit);
      return v.status === 'won';
    },
    180000,
    100
  );
  assert.deepEqual([...chapters], ['tune', 'dodge', 'resonance', 'opening', 'final']);
  assert.equal(end.stats.phaseClears, end.boss.phaseCount);
  for (const key of ['damageTaken', 'dodged', 'parries', 'breaks']) assert.equal(end.stats[key], 0, key);
  assert.equal(end.tutorial, null);
});

test('misses retry the same lesson, keeping the card and the target in place', () => {
  const game = lesson();
  game.pressAction();
  const black = unit(game, 'dodge');
  game.releaseAction();
  const retry = wait(game, (v) => v.tutorial.retry === 'black' && v.tutorial.blackLanes);
  assert.equal(retry.tutorial.prompt, black.tutorial.prompt);
  assert.equal(retry.tutorial.blackLanes.count, 1);
  assert.equal(retry.stats.dodged, 0);
  game.pressAction();
  const gold = unit(game, 'resonance');
  assert.ok(gold.tutorial.needsRelease);
  game.releaseAction();
  const missed = wait(game, (v) => v.tutorial.retry === 'gold');
  assert.equal(missed.tutorial.targetAngle, gold.tutorial.targetAngle);
  assert.equal(missed.tutorial.touchPrompt, gold.tutorial.touchPrompt);
  assert.equal(missed.stats.damageTaken, 0);
  assert.equal(reflect(game).tutorial.retry, null);
});

test('black lanes stay fixed after the player leaves danger, then tuning resumes', () => {
  const game = lesson();
  game.pressAction();
  for (const count of [1, 2, 3]) {
    const { tutorial } = wait(game, (v) => v.tutorial?.blackLanes?.threatened);
    assert.equal(tutorial.blackLanes.count, count);
    assert.equal(lessonButtonTarget(tutorial), 'both');
    game.setMove(1);
    const safe = wait(game, (v) => v.tutorial.blackLanes?.threatened === false);
    game.setMove(0);
    assert.equal(safe.tutorial.blackLanes.first, tutorial.blackLanes.first);
    assert.equal(lessonButtonTarget(safe.tutorial), null);
    assert.ok(wait(game, (v) => v.stats.dodged === count).player.actionHeld);
  }
  const resumed = wait(game, (v) => v.beam.active);
  assert.equal(resumed.tutorial.step, 'resume_tune');
  assert.equal(resumed.stats.damageTaken, 0);
});

test('gold cues work with reversed controls; chaining only breaks the bell in the next lesson', () => {
  const game = lesson(true);
  game.pressAction();
  unit(game, 'resonance');
  game.releaseAction();
  const caught = completePhrase(game);
  assert.equal(caught.stats.breaks, 0);
  assert.equal(caught.tutorial.step, 'resume_tune');
  const reminder = wait(game, (v) => v.tutorial.remindTune);
  assert.equal(reminder.tutorial.prompt, caught.tutorial.prompt);
  assert.equal(reminder.tutorial.touchPrompt, caught.tutorial.touchPrompt);
  game.pressAction();
  unit(game, 'opening');
  game.releaseAction();
  const open = completePhrase(game, true);
  assert.equal(open.stats.breaks, 1);
  const tuned = wait(game, (v) => v.beam.active);
  assert.ok(tuned.boss.breaking);
  assert.ok(tuned.boss.openingMultiplier > 1);
  assert.equal(tuned.tutorial.remindTune, false);
});

test('practice preserves the opening until the beam connects; solo starts the clock immediately', () => {
  const game = lesson();
  game.pressAction();
  unit(game, 'opening');
  game.releaseAction();
  const open = completePhrase(game);
  assert.ok(open.tutorial.waitingForTune);
  const idle = advance(game, open.boss.breakRemaining + 500, 20);
  assert.equal(idle.boss.breakRemaining, open.boss.breakRemaining);
  assert.ok(idle.tutorial.remindTune);
  game.pressAction();
  const beam = wait(game, (v) => v.beam.active);
  assert.equal(beam.tutorial.waitingForTune, false);
  const during = advance(game, beam.boss.breakRemaining / 2, 20);
  assert.ok(during.boss.breakRemaining < beam.boss.breakRemaining);
  assert.ok(during.boss.progress > beam.boss.progress);
  const intro = wait(game, (v) => v.tutorial?.step === 'intro');
  assert.equal(advance(game, SOLO_INTRO_MS / 2, 20).time, intro.time);
  wait(game, (v) => v.tutorial?.step === 'dodge');
  game.releaseAction();
  const solo = completePhrase(game);
  assert.equal(solo.tutorial.unit, 'final');
  assert.ok(solo.boss.breaking);
  assert.equal(solo.tutorial.waitingForTune, false);
  assert.equal(advance(game, solo.boss.breakRemaining + 100, 20).boss.breaking, false);
});
