import assert from 'node:assert/strict';
import { GameEngine } from '../game/engine.js';

export function started(options = {}) {
  const game = new GameEngine(options);
  game.start();
  return game;
}

export function setWorldMove(game, direction) {
  game.setMove(Math.sign(direction) * (game.state.tuning?.reverseMovement ? -1 : 1));
}

export function advance(game, milliseconds, step = 4) {
  let remaining = milliseconds;
  while (remaining > 1e-8) {
    const dt = Math.min(step, remaining);
    game.update(dt);
    remaining -= dt;
  }
  return game.getView();
}

export function until(game, predicate, budget = 12000, step = 4) {
  let view = game.getView();
  for (let elapsed = 0; ; elapsed = Math.min(elapsed + step, budget)) {
    if (predicate(view)) return view;
    if (elapsed === budget || view.status === 'lost' || view.status === 'won') break;
    game.update(Math.min(step, budget - elapsed));
    view = game.getView();
  }
  assert.fail(
    `Condition not reached within ${budget}ms; status=${view.status}, pattern=${view.encounter?.id}, time=${view.time}`
  );
}

export function approx(actual, expected, tolerance = 1e-7) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} differs from ${expected} by more than ${tolerance}`
  );
}

export function toTime(game, target, step = 4) {
  const start = game.getView().time,
    missing = target - start;
  assert.ok(missing >= -1e-7, `Cannot go backwards from ${start} to ${target}`);
  // Hitstop and practice speed separate game time from wall time.
  let wall = 0;
  while (game.getView().time < target - 1e-7) {
    const dt = Math.min(step, (target - game.getView().time) / (game.state.speed || 1));
    game.update(dt);
    wall += dt;
    assert.ok(
      wall <= Math.max(2000, missing / Math.max(0.1, game.state.speed || 1) + 10000),
      `Frozen clock cannot reach ${target}`
    );
  }
  return game.getView();
}
