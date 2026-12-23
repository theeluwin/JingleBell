import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGE_LIST } from '../../game/data.js';
import {
  clearStage,
  formatClearTime,
  isStageUnlocked,
  nextAvailableStage,
  normalizeProgress,
  selectRecordMode,
  totalBestTime,
} from '../../game/progress.js';

const ids = STAGE_LIST.map((stage) => stage.id);
const [first, second] = ids;

test('only a contiguous clear unlocks the next stage and a full run has a total', () => {
  let save = normalizeProgress(null, ids);
  assert.deepEqual(clearStage(save, second, ids), save);
  let total = 0;
  for (const [index, id] of ids.entries()) {
    assert.equal(nextAvailableStage(save, ids), id);
    assert.equal(totalBestTime(save, ids), null);
    const elapsedMs = 30000 + index;
    save = clearStage(save, id, ids, { elapsedMs });
    total += elapsedMs;
  }
  assert.deepEqual(save.cleared, ids);
  assert.equal(totalBestTime(save, ids), total);
  assert.equal(nextAvailableStage(save, ids), ids.at(-1));
  assert.equal(formatClearTime(61999), '01:01.99');
});

test('practice, assisted runs and pattern drills cannot unlock or record times', () => {
  const fresh = normalizeProgress(null, ids);
  for (const option of [
    { practice: true },
    { speed: 0.7 },
    { patternId: 'exercise' },
    { debugUnlock: true },
    { fromDebug: true },
  ]) {
    assert.deepEqual(clearStage(fresh, first, ids, { ...option, elapsedMs: 10 }), fresh);
  }
});

test('custom tuning allows progression but only faster eligible runs set records', () => {
  const custom = clearStage(null, first, ids, { elapsedMs: 10, recordEligible: false });
  assert.ok(isStageUnlocked(custom, second, ids));
  assert.deepEqual(custom.bestTimesMs, {});
  const save = [600, 350, 400].reduce(
    (p, elapsedMs) => clearStage(p, first, ids, { elapsedMs }),
    custom
  );
  assert.equal(save.bestTimesMs[first], 350);
});

test('switching contact layouts shares unlocks but separates the personal bests', () => {
  const single = clearStage(null, first, ids, { elapsedMs: 10 });
  const trio = selectRecordMode(single, ids, 'trio');
  assert.deepEqual(trio.bestTimesMs, {});
  assert.ok(isStageUnlocked(trio, second, ids));
  const played = clearStage(trio, first, ids, { elapsedMs: 20 });
  const reloaded = JSON.parse(JSON.stringify(played));
  assert.equal(selectRecordMode(reloaded, ids, 'single').bestTimesMs[first], 10);
  assert.equal(selectRecordMode(reloaded, ids, 'trio').bestTimesMs[first], 20);
});

test('existing saves retain unlocks without inventing times or trusting invalid fields', () => {
  const raw = {
    cleared: [second, 'unknown', second],
    bestTimesMs: { [first]: -1, [second]: 250, [ids[2]]: 500, unknown: 2 },
  };
  const save = normalizeProgress(raw, ids);
  assert.deepEqual(save.cleared, [first, second]);
  assert.deepEqual(save.bestTimesMs, { [second]: 250 });
  assert.deepEqual(normalizeProgress(save, ids), save);
  assert.deepEqual(raw.cleared, [second, 'unknown', second]);
});
