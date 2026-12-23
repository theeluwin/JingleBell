const validTime = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const STAGE_SCHEMA_VERSION = 2;
const RECORD_MODES = ['single', 'opposite', 'trio'];
export function normalizeProgress(raw, ids) {
  const source = Array.isArray(raw) ? { cleared: raw } : raw && typeof raw === 'object' ? raw : {};
  const saved = new Set(Array.isArray(source.cleared) ? source.cleared : []);
  // Preserve unlocks from saves without a tutorial stage.
  if (
    source.schemaVersion !== STAGE_SCHEMA_VERSION &&
    ids[0] === 'tutorial' &&
    (source.tutorialCompleted === true || ids.slice(1).some((id) => saved.has(id)))
  )
    saved.add('tutorial');
  const cleared = ids.filter((id) => saved.has(id)),
    bestTimesMs = {};
  const times =
    source.bestTimesMs && typeof source.bestTimesMs === 'object' && !Array.isArray(source.bestTimesMs)
      ? source.bestTimesMs
      : {};
  for (const id of cleared) if (validTime(times[id])) bestTimesMs[id] = times[id];
  const normalized = {
    schemaVersion: STAGE_SCHEMA_VERSION,
    cleared,
    storySeen: source.storySeen === true,
    bestTimesMs,
  };
  if (RECORD_MODES.includes(source.recordMode)) {
    const recordSets = {};
    for (const mode of RECORD_MODES) {
      const saved = source.recordSets?.[mode];
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) continue;
      recordSets[mode] = {};
      for (const id of cleared) if (validTime(saved[id])) recordSets[mode][id] = saved[id];
    }
    recordSets[source.recordMode] = { ...bestTimesMs };
    return { ...normalized, recordMode: source.recordMode, recordSets };
  }
  return normalized;
}
// Keep times separate for each control layout.
export function selectRecordMode(progress, ids, mode = 'single') {
  const p = normalizeProgress(progress, ids),
    next = RECORD_MODES.includes(mode) ? mode : 'single',
    previous = p.recordMode || 'single';
  const recordSets = { ...p.recordSets, [previous]: { ...p.bestTimesMs } };
  return normalizeProgress(
    { ...p, recordMode: next, recordSets, bestTimesMs: { ...recordSets[next] } },
    ids
  );
}
export function unlockedStageIndex(progress, ids) {
  const p = normalizeProgress(progress, ids);
  let i = 0;
  while (i < ids.length && p.cleared.includes(ids[i])) i++;
  return Math.min(i, Math.max(0, ids.length - 1));
}
export function isStageUnlocked(progress, id, ids) {
  const i = ids.indexOf(id);
  return i >= 0 && i <= unlockedStageIndex(progress, ids);
}
export function clearStage(
  progress,
  id,
  ids,
  {
    practice = false,
    debugUnlock = false,
    patternId = null,
    fromDebug = false,
    speed = 1,
    elapsedMs = null,
    recordEligible = true,
  } = {}
) {
  const p = normalizeProgress(progress, ids);
  if (practice || debugUnlock || patternId || fromDebug || speed !== 1 || !isStageUnlocked(p, id, ids))
    return p;
  const bestTimesMs = { ...p.bestTimesMs };
  if (recordEligible && validTime(elapsedMs))
    bestTimesMs[id] = Math.min(bestTimesMs[id] ?? Infinity, elapsedMs);
  return normalizeProgress({ ...p, cleared: [...p.cleared, id], bestTimesMs }, ids);
}
export function totalBestTime(progress, ids) {
  const p = normalizeProgress(progress, ids);
  return ids.length && ids.every((id) => p.cleared.includes(id) && validTime(p.bestTimesMs[id]))
    ? ids.reduce((sum, id) => sum + p.bestTimesMs[id], 0)
    : null;
}
export function formatClearTime(elapsedMs) {
  if (!validTime(elapsedMs)) return '';
  const centiseconds = Math.floor(elapsedMs / 10),
    minutes = Math.floor(centiseconds / 6000),
    seconds = Math.floor(centiseconds / 100) % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds % 100).padStart(2, '0')}`;
}
export function markStorySeen(progress, ids) {
  return { ...normalizeProgress(progress, ids), storySeen: true };
}
export function nextAvailableStage(progress, ids) {
  return ids[unlockedStageIndex(progress, ids)] ?? null;
}
