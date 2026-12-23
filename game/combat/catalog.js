/** 악절 카탈로그를 지연 생성하고 준비된 악절을 재사용한다. */
import { getBoss } from '../data.js';
import { phraseBatches } from '../phrases.js';

// Only authored cells may be prepared while reading the boss card. Selection,
// mirroring, hazards and cue times still use the live state at the downbeat.
// An early start drains the same iterator, never a partial catalog or a
// second copy. The queue is bounded by the finite boss × phase table.
const phraseCatalogs = new Map();

function catalogFor(boss, phase) {
  const key = `${boss}:${phase}`;
  if (!phraseCatalogs.has(key))
    phraseCatalogs.set(key, { source: phraseBatches(boss, phase), cells: [], queued: false });
  return phraseCatalogs.get(key);
}

function readPattern(catalog) {
  const next = catalog.source.next();
  if (next.done) catalog.source = null;
  else catalog.cells.push(...next.value);
}

function prepareCatalog(id) {
  const boss = getBoss(id);
  if (!boss || boss.tutorial || typeof requestIdleCallback !== 'function') return;
  let phase = 1;
  const schedule = () => {
    while (phase <= boss.phaseCount) {
      const catalog = catalogFor(id, phase);
      if (!catalog.source) {
        phase++;
        continue;
      }
      if (catalog.queued) return;
      catalog.queued = true;
      requestIdleCallback((deadline) => {
        catalog.queued = false;
        // If the compositor has no slack, leave the remainder for a later
        // card or normal foreground start. Never spin on zero-budget callbacks.
        if (catalog.source && deadline.timeRemaining() < 3) return;
        if (catalog.source) readPattern(catalog);
        schedule();
      });
      return;
    }
  };
  schedule();
}

export { catalogFor, readPattern, prepareCatalog };
