import assert from 'node:assert/strict';
import { started } from '../helpers.mjs';

// Start on a downbeat. Keep item collisions out of tests about attack geometry.
export function round(bossId, patternId = null, phase = 1, seed = 17) {
  const game = started({ bossId, patternId, seed, practice: !!patternId });
  const state = game.state;
  assert.equal(state.patternId, patternId, `${bossId} cannot select ${patternId}`);
  state.phase = phase;
  state.pickupAt = Infinity;
  game._beginPattern();
  return { game, state, score: state.encounter };
}
