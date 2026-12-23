import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG as C } from '../../game/data.js';
import { toTime } from '../helpers.mjs';
import { arena, exercise } from './arena.mjs';

for (const [kind, correct] of [
  ['ring', 'jump'],
  ['area', 'hide'],
]) {
  test(`${kind} accepts only ${correct} through the response deadline`, () => {
    for (const action of ['jump', 'hide', 'none']) {
      const at = 900;
      const game = exercise({
        hazards: [{ kind, at, tellDuration: 300, duration: C.reactionLateGrace + 80 }],
      });
      toTime(game, at + C.reactionLateGrace);
      assert.equal(game.state.stats.damageTaken, 0);
      if (action === 'jump') game.jump();
      if (action === 'hide') game.setHide(true);
      game.update(C.jumpDuration + C.hideDuration);
      assert.equal(game.state.stats.damageTaken, Number(action !== correct), action);
      assert.equal(game.state.stats[correct + 's'], Number(action === correct), action);
    }
  });
}

test('hitstop spends wall time, then hit protection lasts exactly the configured interval', () => {
  const game = arena();
  const s = game.state;
  assert.ok(game._hurt('note'));
  assert.equal(game._hurt('simultaneous'), false);
  game.update(C.hitStopHurt);
  assert.equal(s.time, 0);
  assert.equal(s.stats.elapsedMs, C.hitStopHurt);
  toTime(game, C.hurtGrace - 1);
  assert.equal(game._hurt('overlap'), false);
  game.update(1);
  assert.ok(game._hurt('new contact'));
  assert.equal(s.stats.damageTaken, 2);
  assert.equal(s.life, C.life - 2);
});

test('a hazard touching during protection cannot deal delayed damage after it expires', () => {
  const at = C.hurtGrace - 1;
  const game = exercise({ hazards: [{ at, kind: 'ring', tellDuration: at, duration: 250 }] });
  game._hurt('note');
  toTime(game, at + C.reactionLateGrace + 300);
  assert.equal(game.state.stats.damageTaken, 1);
  assert.equal(game.state.stats.jumps, 0);
});
