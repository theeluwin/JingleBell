import { started } from '../helpers.mjs';

// Isolate one mechanic without mutating the campaign or its shared patterns.
export function arena(options = {}) {
  const game = started({ seed: 17, ...options });
  game.state.nextPatternAt = Infinity;
  return game;
}

// One short exercise with the same scheduling, collisions and returns as a fight.
export function exercise({ notes = [], hazards = [], ...options } = {}) {
  const game = arena(options);
  const groups = notes.map((note, i) =>
    game._makeNoteGroup(
      {
        at: 1000,
        travel: 800,
        target: 'snapshot',
        style: 'straight',
        layout: 'fan',
        offset: 0,
        curve: 0,
        count: 1,
        parryable: true,
        ...note,
      },
      i,
      0,
      1
    )
  );
  for (const group of groups) game._spawnProjectiles(group);
  const encounter = {
    id: 'exercise',
    kind: 'normal',
    startedAt: 0,
    rest: 1000,
    groups,
    hazards: hazards.map((h) => game._makeHazard(h.kind, h.at, h)),
  };
  game._refreshEncounterEnd(encounter);
  game.state.encounter = encounter;
  return game;
}
