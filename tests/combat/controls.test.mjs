import test from 'node:test';
import assert from 'node:assert/strict';
import { BattleInput, InputGate } from '../../game/input-gate.js';
import { CAMERA_HALF_WINDOW, updateCameraAngle } from '../../game/camera.js';
import { CONFIG as C } from '../../game/data.js';
import { playerGeometry, wrapAngle } from '../../game/motion.js';
import { approx } from '../helpers.mjs';
import { arena } from './arena.mjs';

test('a held key cannot activate the next screen, even via a synthetic click', () => {
  const gate = new InputGate();
  assert.ok(gate.keyDown('Space'));
  gate.boundary();
  assert.equal(gate.keyDown('Space', { repeat: true }), false);
  assert.equal(gate.keyUp('Space'), false);
  assert.equal(gate.allowClick(), false);
  assert.ok(gate.keyDown('Enter'));
  assert.ok(gate.allowClick());
});

test('touch release belongs to its original screen, independently for each finger', () => {
  const gate = new InputGate();
  gate.pointerDown(1);
  gate.boundary();
  gate.pointerDown(2);
  assert.equal(gate.pointerUp(1), false);
  assert.ok(gate.pointerUp(2));
  assert.ok(gate.allowClick({ pointerId: 2, detail: 1 }));
  assert.equal(gate.allowClick({ pointerId: 1, detail: 1 }), false);
  gate.pointerDown(1);
  assert.ok(gate.pointerUp(1));
});

test('a tap within one capped frame strikes once at the input time', () => {
  const input = new BattleInput();
  const game = arena();
  input.push('action', true, 150);
  input.push('action', false, 155);
  input.advance(game, 200, 40, 100);
  const attempts = game.events.filter((e) => e.type === 'parryAttempt');
  assert.deepEqual(
    attempts.map((e) => e.time),
    [20]
  );
  assert.equal(game.state.time, 40);
  assert.equal(game.state.stats.elapsedMs, 100);
  assert.equal(game.state.actionHeld, false);
  assert.equal(game.state.channel, null);
  assert.equal(input.pending, false);
});

test('the movement axis can reverse and wraps through the angular seam', () => {
  for (const reverseMovement of [false, true]) {
    const game = arena({ tuning: { reverseMovement, cameraWindow: false } });
    const sign = reverseMovement ? -1 : 1;
    const start = sign * (Math.PI - C.moveSpeed / 20);
    game.state.angle = start;
    game.setMove(1);
    game.update(100);
    approx(game.state.angle, wrapAngle(start + (sign * C.moveSpeed) / 10));
    approx(wrapAngle(game.state.angle + game.state.cameraAngle), Math.PI / 2);
    game.setMove(0);
    const stopped = game.state.angle;
    game.update(100);
    approx(game.state.angle, stopped);
  }
});

test('camera dead zone follows only the excess and stays put on reversal', () => {
  const bottom = Math.PI / 2;
  const width = CAMERA_HALF_WINDOW;
  const camera = updateCameraAngle(bottom + 1.5 * width, 0, width);
  approx(camera, -0.5 * width);
  approx(updateCameraAngle(bottom + width, camera, width), camera);
});

test('jump and hide exclude each other and alter the actual contact radius', () => {
  const game = arena();
  assert.ok(game.jump());
  assert.equal(game.jump(), false);
  assert.equal(game.setHide(true), false);
  game.update(C.jumpDuration / 2);
  approx(playerGeometry(game.state).radius, C.normalRadius - C.jumpDepth);
  game.update(C.jumpDuration / 2);
  assert.ok(game.setHide(true));
  assert.equal(game.jump(), false);
  game.update(C.hideDuration);
  approx(playerGeometry(game.state).radius, C.hiddenRadius);
  approx(playerGeometry(game.state).hitRadius, C.hiddenHitRadius);
  game.setHide(false);
  game.update(C.hideDuration);
  approx(playerGeometry(game.state).radius, C.normalRadius);
});
