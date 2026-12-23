import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../game/data.js';
import { wrapAngle } from '../../game/motion.js';
import { scoreColumns } from '../../game/note-score.js';
import { approx, setWorldMove, toTime } from '../helpers.mjs';
import { round } from './round.mjs';

function catchNote(game, group) {
  toTime(game, group.contactAt - game.state.tuning.parryWindow / 2, 100);
  assert.ok(game.pressAction());
  game.releaseAction();
  toTime(game, group.contactAt + 1, 50);
  const shot = game.state.returns.find((r) => r.groupId === group.id);
  assert.ok(shot && !shot.landed);
  return shot;
}

function moveTo(game, angle) {
  const offset = wrapAngle(angle - game.state.angle);
  setWorldMove(game, offset);
  game.update((1000 * Math.abs(offset)) / CONFIG.moveSpeed);
  game.setMove(0);
}

test('an invitation is reachable on foot and stays where it was announced', () => {
  const { game, state, score } = round('gatekeeper', 'pair');
  const gold = score.groups.find((g) => g.target === 'invite');
  toTime(game, gold.lockAt, 100);
  const target = gold.aimAngle;
  const rays = state.projectiles.filter((p) => p.groupId === gold.id);
  assert.ok(
    rays.every(
      (p) =>
        2 * CONFIG.normalRadius * Math.abs(Math.sin((p.angle - state.angle) / 2)) >
        CONFIG.normalHitRadius + p.radius + CONFIG.parryLateralReach
    )
  );
  moveTo(game, target);
  catchNote(game, gold);
  assert.equal(gold.aimAngle, target);
});

test('a rally needs a real return for every reply; a full break waits for the last impact', () => {
  const { game, state, score } = round('crown', 'crown_audience');
  const root = score.groups.find((g) => g.rally);
  const { rounds, gaps } = root.rally;
  assert.ok(rounds > 1);
  toTime(game, root.launchAt, 250);
  state.strain = game._breakThreshold() - 1;
  state.lastStrainAt = state.time;
  let note = root;
  for (let i = 1; i <= rounds; i++) {
    const shot = catchNote(game, note);
    assert.equal(score.groups.filter((g) => g.rally).length, i);
    assert.equal(state.stats.breaks, 0);
    toTime(game, shot.hitAt, 50);
    if (i < rounds) {
      note = score.groups.find((g) => g.rallyRound === i + 1);
      assert.equal(note.target, 'reply');
      assert.ok(note.parryable);
      approx(note.contactAt - shot.returnAt, gaps[i - 1]);
    }
  }
  assert.equal(state.stats.breaks, 1);
  assert.equal(state.stats.rallyReturns, rounds - 1);
  assert.equal(state.encounter, null);
});

function iceRoute(move) {
  const { game, state, score } = round('crown', null, 2);
  // Ignore health loss in the opening barrage. Damage events still count.
  game.setPractice(true);
  const ice = score.hazards.find((h) => h.kind === 'pizza');
  const gold = score.groups.find((g) => g.frostMissile);
  const printed = scoreColumns(score, 0).map((c) => c.at);
  assert.ok(printed.includes(gold.seekerSlot.launchAt));
  toTime(game, gold.launchAt, 250);
  moveTo(game, gold.aimAngle);
  const shot = catchNote(game, gold);
  assert.equal(ice.brokenSlices.length, 0);
  toTime(game, shot.hitAt, 50);
  assert.equal(ice.brokenSlices.length, 1);
  const seeker = score.groups.find((g) => g.frostFailureFor === gold.id);
  assert.ok(seeker.launched && !seeker.cleared);
  approx(seeker.launchAt, gold.seekerSlot.launchAt);
  assert.deepEqual(
    scoreColumns(score, state.time).map((c) => c.at),
    printed
  );
  const damage = state.stats.damageTaken;
  if (move) setWorldMove(game, ice.direction);
  toTime(game, seeker.contactAt + CONFIG.reactionLateGrace, 20);
  return state.stats.damageTaken - damage;
}

test('breaking the ice opens a route; the pursuing note still hits a stationary player', () => {
  assert.equal(iceRoute(false), 1);
  assert.equal(iceRoute(true), 0);
});
