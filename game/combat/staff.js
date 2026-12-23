/** 실행이 확정된 공격과 예비 캔디를 표시용 악보에 배치한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { NOTE_SCORE_RULES, isScoreGroup } from '../note-score.js';

// Commit conditional timings before opening the first bar. Only positions
// are reserved here. A candy source still samples the camera and player
// when it actually appears and locks, not when this schedule is built.
export function reserveScore(game, e, carried, seekers) {
  const s = game.state;
  for (const g of e.groups)
    if (g.frostMissile) {
      const h = e.hazards.find((h) => h.id === g.hazardId);
      if (!h?.frostQuestions || s.phase !== getBoss(s.bossId).policy.frostMissilePhase) continue;
      const tell = Math.max(NOTE_SCORE_RULES.previewDuration, g.frostMissile.tellDuration ?? 650);
      const cueAt = Math.max(h.cueAt, g.launchAt + (g.frostMissile.launchDelay ?? 300) - tell);
      g.seekerCueAt = cueAt;
      g.seekerSlot = {
        id: 'seek:' + g.id,
        scoreKind: 'note',
        style: 'homing',
        cueAt,
        launchAt: cueAt + tell,
        contactAt: cueAt + tell + (g.frostMissile.travel ?? 1150),
      };
      e.scoreExtras.push(g.seekerSlot);
    }
  if (!game._bitsAwake()) return;
  const config = getBoss(s.bossId).bits;
  const windows = { ...e, hazards: [...e.hazards, ...carried], groups: [...e.groups, ...seekers] };
  let from = Math.max(s.time, s.nextBitAt || s.time + C.candyDelay),
    burst = s.bitBurst;
  for (const q of s.bitSources)
    if (!q.fired && !q.cancelled && ++burst === config.burstSize) {
      from = Math.max(from, q.startedAt + config.interval + config.burstRest);
      burst = 0;
    }
  e.candyPlan = [];
  while (from < e.endAt) {
    const launchAt = from + config.warning,
      contactAt = launchAt + config.travel;
    if (!game._bitWindowClear(from, contactAt, windows)) {
      from += 100;
      continue;
    }
    const slot = { id: ++game.objectId, scoreKind: 'candy', startedAt: from, launchAt, contactAt };
    e.candyPlan.push(slot);
    if (launchAt < e.endAt) e.scoreExtras.push(slot);
    from += config.interval;
    if (++burst === config.burstSize) {
      burst = 0;
      from += config.burstRest;
    }
  }
}

export function prepareScore(game, e) {
  if (getBoss(game.state.bossId).tutorial) return;
  const scored = e.groups.some(isScoreGroup) || e.hazards.some((h) => !h.cancelled && h.kind !== 'echo'),
    arcs = e.groups.filter((g) => g.visual === 'soundArc'),
    firstAction = Math.min(...e.groups.map((g) => g.launchAt), ...e.hazards.map((h) => h.contactAt));
  // A phrase gets one short reading lead, not a pause between every attack.
  // Move the entire committed schedule, including isolation reservations.
  const delta = Math.max(
    0,
    scored ? NOTE_SCORE_RULES.previewDuration - (firstAction - e.startedAt) : 0,
    ...arcs.map((g) => C.targetLead - (g.launchAt - e.startedAt))
  );
  e.scoreLeadIn = delta;
  e.actionStartedAt = e.startedAt + delta;
  e.scorePreviewUntil = scored ? firstAction + delta : e.startedAt;
  if (delta) {
    const ids = new Set(e.groups.map((g) => g.id));
    for (const g of e.groups) {
      const earlyNote = g.scoreCueAt === e.startedAt && !g.rally,
        earlyAim = g.aimPreviewAt === e.startedAt && !g.rally,
        earlyTarget = g.targetPreviewAt === e.startedAt && !g.rally,
        earlyArc = g.arcCueAt === e.startedAt;
      for (const key of [
        'lockAt',
        'launchAt',
        'contactAt',
        'endAt',
        'aimPreviewAt',
        'targetPreviewAt',
        'scoreCueAt',
        'arcCueAt',
      ])
        if (Number.isFinite(g[key])) g[key] += delta;
      // A formerly clamped first cue should retain its own launch-relative
      // timing, rather than sounding every early note at the same instant.
      if (earlyNote)
        g.scoreCueAt = Math.max(
          e.startedAt,
          g.previewAtLock ? g.lockAt : g.launchAt - NOTE_SCORE_RULES.cueLead
        );
      if (earlyAim)
        g.aimPreviewAt = Math.max(e.startedAt, g.previewAtLock ? g.lockAt : g.launchAt - C.aimLead);
      if (earlyTarget)
        g.targetPreviewAt = Math.max(
          e.startedAt,
          g.previewAtLock ? g.lockAt : g.launchAt - C.targetLead
        );
      if (earlyArc) g.arcCueAt = Math.max(e.startedAt, g.launchAt - C.targetLead);
    }
    for (const p of game.state.projectiles)
      if (ids.has(p.groupId)) for (const key of ['launchAt', 'contactAt', 'endAt']) p[key] += delta;
    for (const h of e.hazards)
      for (const key of ['cueAt', 'lockAt', 'contactAt', 'endAt', 'dangerEndAt'])
        if (Number.isFinite(h[key])) h[key] += delta;
    for (const w of e.soloWindows || []) {
      w.start += delta;
      w.end += delta;
    }
    game._refreshEncounterEnd(e);
  }
  // End the campaign score with the last written action and its response,
  // never the lifetime of a rolling body or the worst-case path of a seeker.
  // The protection window for replies never extends a printed measure.
  const lastBeat = e.shortScore
    ? Math.max(
        ...e.groups.map((g) => g.contactAt),
        ...e.hazards.map((h) => h.contactAt),
        ...e.scoreExtras.map((q) => q.launchAt)
      ) + NOTE_SCORE_RULES.strikeTail
    : e.attackEndAt;
  e.scoreTimeEnd = lastBeat;
  for (const g of e.groups) g.scoreShown = true;
  for (const h of e.hazards) if (!h.cancelled && h.kind !== 'echo') h.scoreShown = true;
}
