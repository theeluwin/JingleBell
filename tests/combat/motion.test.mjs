import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG as C } from '../../game/data.js';
import {
  NOTE_SIZE_RULES,
  noteRadius,
  playerGeometry,
  projectileSweepTouchesPlayer,
  projectileTouchesPlayer,
  sampleProjectile,
} from '../../game/motion.js';
import { approx } from '../helpers.mjs';
import { exercise } from './arena.mjs';

test('a faster note stays small without escaping the configured size limits', () => {
  const { referenceTravel, minRadius, maxRadius } = NOTE_SIZE_RULES;
  const fast = noteRadius({ travel: referenceTravel / 2 });
  const slow = noteRadius({ travel: referenceTravel * 2 });
  assert.ok(minRadius <= fast && fast < slow && slow <= maxRadius);
});

test('radial paths meet the visible fork exactly on their contact beat', () => {
  for (const style of ['straight', 'curve', 'split', 'brake', 'return', 'boomerang', 'orbit']) {
    const game = exercise({ notes: [{ style, curve: style === 'curve' ? 0.6 : 0 }] });
    const [p] = game.state.projectiles;
    const body = playerGeometry(game.state);
    const sample = sampleProjectile(p, p.contactAt);
    approx(Math.hypot(sample.x, sample.y) + p.radius, body.radius - body.hitRadius);
    assert.equal(sampleProjectile(p, p.launchAt - 1).active, false);
    assert.ok(projectileTouchesPlayer(p, p.contactAt, p.angle, body), style);
    assert.equal(projectileTouchesPlayer(p, p.contactAt, p.angle + Math.PI, body), false);
  }
});

test('a swept note hits a crossing player even when both endpoints are clear', () => {
  const game = exercise({ notes: [{ fixedAimAngle: 0 }] });
  const [p] = game.state.projectiles;
  const body = playerGeometry(game.state);
  const start = p.contactAt + 20;
  const end = start + 5;
  const x = C.normalRadius * Math.cos(0.2);
  const y = C.normalRadius * Math.sin(0.2);
  assert.equal(projectileTouchesPlayer(p, start, -0.2, body), false);
  assert.equal(projectileTouchesPlayer(p, end, 0.2, body), false);
  assert.ok(projectileSweepTouchesPlayer(p, start, end, { x, y: -y }, { x, y }, body.hitRadius));
});

test('a reflected note begins at its real contact point and travels harmlessly inward', () => {
  const game = exercise({ notes: [{ style: 'curve', curve: 0.6 }] });
  const [p] = game.state.projectiles;
  const hit = sampleProjectile(p, p.contactAt);
  game.update(p.contactAt - 1);
  game.pressAction();
  game.update(1);
  assert.ok(p.returned);
  const start = sampleProjectile(p, p.returnAt);
  approx(start.x, hit.x);
  approx(start.y, hit.y);
  assert.equal(start.active, false);
  const end = sampleProjectile(p, p.returnAt + p.returnDuration);
  approx(Math.hypot(end.x, end.y), 0);
});
