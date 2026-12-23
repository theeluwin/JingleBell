import test from 'node:test';
import assert from 'node:assert/strict';
import { BOSSES } from '../../game/data.js';
import { FINALE_RULES as score } from '../../game/engine.js';
import { wrapAngle } from '../../game/motion.js';
import { started, advance, until, toTime, approx } from '../helpers.mjs';

// Enter through the normal phase-completion path without replaying the earlier fights.
function finale(speed = 1) {
  const game = started({ bossId: 'crown', speed, seed: 1 });
  game.state.phase = BOSSES.crown.policy.finalePhase;
  game.pressAction();
  game._gain(game._phaseTarget(), 'tune');
  return game;
}

function parry(game) {
  const { finale, tuning } = game.getView();
  toTime(game, finale.contactAt - tuning.parryWindow / 2, 20);
  assert.ok(game.pressAction());
  game.releaseAction();
  return until(game, (v) => v.finale.stage === 'return', 1000, 10);
}

test('the last disk starts a protected sweep and cancels ordinary play', () => {
  const game = finale();
  const v = game.getView();
  assert.equal(v.status, 'playing');
  assert.equal(v.finale.stage, 'sweep');
  assert.ok(v.finale.invulnerable && v.finale.needsRelease);
  assert.equal(v.beam.active, false);
  assert.equal(v.hazards.length + v.projectiles.length + v.pickups.length, 0);
  game.pause();
  assert.deepEqual(advance(game, score.sweepDuration).finale, v.finale);
  game.resume();
  game.releaseAction();
  const windup = toTime(game, score.sweepDuration);
  assert.equal(windup.finale.stage, 'windup');
  assert.equal(windup.finale.remnants, null);
  assert.equal(windup.finale.needsRelease, false);
});

test('the laser turn visits distinct headings and the second thrust fills the first gaps', () => {
  for (const speed of [1, 0.7]) {
    const game = finale(speed);
    const at = (time) => toTime(game, time, 32);
    const headings = new Set();
    for (let i = 0; i < score.laserCount; i++) {
      const shot = at(score.laserFirstAt + i * score.laserInterval);
      const beam = shot.hazards.find((h) => h.kind === 'laser' && h.phase === 'active');
      assert.equal(beam.angles.length, score.laserArms);
      for (const angle of beam.angles)
        headings.add([Math.cos(angle), Math.sin(angle)].map((n) => Math.round(n * 1e6)).join());
    }
    assert.equal(headings.size, score.laserCount * score.laserArms);
    const [first, second] = score.spikeContacts.map(
      (t) => at(t).hazards.find((h) => h.kind === 'spikes' && h.phase === 'active').angles
    );
    assert.equal(first.length, second.length);
    for (const a of second) {
      const nearest = Math.min(...first.map((b) => Math.abs(wrapAngle(a - b))));
      approx(nearest, Math.PI / first.length);
    }
    const charge = at(score.chargeAt);
    assert.equal(charge.finale.stage, 'charge');
    assert.equal(charge.stats.damageTaken, 0);
  }
});

test('a held attack or a missed reply restarts only the orb exchange', () => {
  for (const missed of [1, 2, 3]) {
    const game = finale();
    const note = toTime(game, score.chargeAt + score.noteCharge, 32);
    if (missed > 1) game.releaseAction();
    for (let round = 1; round < missed; round++) {
      parry(game);
      until(game, (v) => v.finale.stage === 'note', 1000, 20);
    }
    const retry = until(game, (v) => v.finale.attempt > note.finale.attempt, 3000, 20);
    assert.equal(retry.finale.stage, 'charge');
    assert.equal(retry.finale.parries, 0);
    assert.equal(retry.player.life, note.player.life);
    assert.equal(retry.stats.phaseClears, 0);
    assert.equal(game.events.filter((e) => e.type === 'finaleStart').length, 1);
    assert.equal(game.events.find((e) => e.type === 'finaleMiss').round, missed);
  }
});

test('three accelerating volleys finish only when the last return reaches the bell', () => {
  const game = finale();
  game.releaseAction();
  const first = toTime(game, score.chargeAt + score.noteCharge, 32);
  let previousFlight = Infinity;
  for (const round of [1, 2, 3]) {
    const { finale, projectiles, noteScore } = game.getView();
    assert.equal(finale.round, round);
    assert.equal(noteScore.timeEnd, first.noteScore.timeEnd);
    const orb = projectiles.find((p) => p.finalNote && !p.returned);
    assert.equal(orb.rallyRound, round);
    const flight = finale.contactAt - game.state.time;
    assert.ok(flight > 0 && flight < previousFlight);
    previousFlight = flight;

    const returning = parry(game);
    assert.equal(returning.finale.parries, round - 1);
    assert.equal(returning.stats.parries, round);
    const arrival = game.state.finale.returnAt;
    const before = toTime(game, arrival - 1, 20);
    assert.equal(before.finale.stage, 'return');
    assert.equal(before.stats.phaseClears, 0);
    const hit = toTime(game, arrival);
    assert.equal(hit.status, round === 3 ? 'finishing' : 'playing');
    assert.ok(hit.stats.elapsedMs > returning.stats.elapsedMs);
  }
  const { stats, boss } = game.getView();
  const end = advance(game, boss.completionDuration, 20);
  assert.equal(end.status, 'won');
  assert.equal(end.stats.elapsedMs, stats.elapsedMs);
  assert.equal(end.stats.phaseClears, 1);
  assert.equal(game.events.filter((e) => e.type === 'win').length, 1);
});
