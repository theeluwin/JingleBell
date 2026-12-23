import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../game/data.js';
import {
  advanceSeekingTrack,
  createSeekingTrack,
  playerGeometry,
  projectileTouchesPlayer,
  sampleProjectile,
  wrapAngle,
} from '../../game/motion.js';
import { approx, toTime } from '../helpers.mjs';
import { round } from './round.mjs';

test('the two voices of the twins bend in opposite directions on the same beat', () => {
  const { state, score } = round('weaver', 'sweep');
  const pair = score.groups.find((g) => g.pairCurve);
  const [left, right] = state.projectiles.filter((p) => p.groupId === pair.id);
  assert.equal(left.contactAt, right.contactAt);
  assert.ok(left.curve * right.curve < 0);
  const halfway = (pair.launchAt + pair.contactAt) / 2;
  const a = sampleProjectile(left, halfway);
  const b = sampleProjectile(right, halfway);
  approx(wrapAngle(a.angle - pair.aimAngle), wrapAngle(pair.aimAngle - b.angle));
  approx(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
});

test('the arc telegraph matches the contact sector; its fading tail is harmless', () => {
  const { game, state } = round('prism', 'iris');
  const wave = state.projectiles.find((p) => p.visual === 'soundArc');
  toTime(game, wave.launchAt, 50);
  const warning = game.events.find((e) => e.type === 'arcTell' && e.groupId === wave.groupId);
  const pose = sampleProjectile(wave, wave.contactAt);
  const body = playerGeometry(state);
  assert.ok(warning.time < wave.launchAt);
  approx(warning.halfAngle, pose.arc.halfAngle);
  approx(wrapAngle(warning.angle - pose.arc.centerAngle), 0);
  assert.ok(projectileTouchesPlayer(wave, wave.contactAt, warning.angle, body));
  assert.ok(!projectileTouchesPlayer(wave, wave.contactAt, warning.angle + Math.PI, body));
  assert.ok(pose.dangerEndAt < wave.endAt);
  const tail = (pose.dangerEndAt + wave.endAt) / 2;
  assert.ok(!projectileTouchesPlayer(wave, tail, warning.angle, body));
});

test('a seeker turns towards the fork, then commits to a straight exit', () => {
  const { state } = round('ribbon', 'ribbon_volley');
  const shot = state.projectiles.find((p) => p.style === 'homing');
  const track = createSeekingTrack(shot);
  shot.homingTrack = track;
  const target = { angle: shot.angle + 0.3, radius: CONFIG.normalRadius };
  advanceSeekingTrack(track, target, shot.contactAt);
  const turn = wrapAngle(track.heading - shot.angle);
  assert.ok(track.locked && turn > 0);
  assert.ok(turn <= (track.turnRate * (track.lockedAt - shot.launchAt)) / 1000);
  const first = sampleProjectile(shot, shot.contactAt);
  const dt = 200;
  advanceSeekingTrack(track, { ...target, angle: shot.angle - 1 }, shot.contactAt + dt);
  const next = sampleProjectile(shot, shot.contactAt + dt);
  approx(next.heading, first.heading);
  approx(next.x - first.x, Math.cos(first.heading) * track.speed * dt);
  approx(next.y - first.y, Math.sin(first.heading) * track.speed * dt);
});
