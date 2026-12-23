/** 공격 묶음의 경계와 이전 악절에서 이어지는 동작을 정렬한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { NOTE_SCORE_RULES } from '../note-score.js';
import { summoned, posture, conflictsWithSummon } from './telegraphs.js';

export function shiftPhraseParts(game, e, fromIndex, delta) {
  if (delta <= 0) return;
  const groups = e.groups.filter((g) => (g.partIndex ?? 0) >= fromIndex),
    ids = new Set(groups.map((g) => g.id));
  for (const g of groups)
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
  for (const p of game.state.projectiles)
    if (ids.has(p.groupId)) for (const key of ['launchAt', 'contactAt', 'endAt']) p[key] += delta;
  for (const h of e.hazards.filter((h) => (h.partIndex ?? 0) >= fromIndex))
    for (const key of ['cueAt', 'lockAt', 'contactAt', 'endAt', 'dangerEndAt'])
      if (Number.isFinite(h[key])) h[key] += delta;
  for (const w of e.soloWindows || [])
    if (ids.has(w.groupId)) {
      w.start += delta;
      w.end += delta;
    }
}

export function alignPhraseParts(game, e) {
  if (!e.composed) return;
  const action = (g) => g.launchAt,
    groupCue = (g) =>
      Math.min(
        g.scoreCueAt ?? g.launchAt,
        g.arcCueAt ?? Infinity,
        g.parryable ? (g.targetPreviewAt ?? Infinity) : Infinity
      ),
    response = (h) => posture(h.kind);
  for (let index = 1; index < e.parts.length; index++) {
    const before = e.groups.filter((g) => g.partIndex < index),
      priorHazards = e.hazards.filter((h) => h.partIndex < index),
      groups = e.groups.filter((g) => g.partIndex === index),
      hazards = e.hazards.filter((h) => h.partIndex === index);
    const previousAction = Math.max(
        ...before.map(action),
        ...priorHazards.filter((h) => h.kind !== 'echo').map((h) => h.contactAt)
      ),
      firstAction = () =>
        Math.min(
          ...groups.map(action),
          ...hazards.filter((h) => h.kind !== 'echo').map((h) => h.contactAt)
        ),
      firstCue = () =>
        Math.min(
          firstAction() - NOTE_SCORE_RULES.previewDuration,
          ...groups.map(groupCue),
          ...hazards.map((h) => h.cueAt)
        );
    let delay = Math.max(0, previousAction + NOTE_SCORE_RULES.strikeTail - firstCue());
    // Opposite body actions can follow each other, but never require a jump
    // and a hide at the same instant just because two cells were combined.
    for (const h of hazards)
      for (const p of priorHazards)
        if (
          response(h) &&
          response(p) &&
          response(h) !== response(p) &&
          h.contactAt + delay < p.dangerEndAt + 160 &&
          h.dangerEndAt + delay > p.contactAt - 160
        )
          delay = Math.max(delay, p.dangerEndAt + 160 - h.contactAt);
    for (const w of e.soloWindows || [])
      if (before.some((g) => g.id === w.groupId)) {
        delay = Math.max(delay, w.end + C.soloClearance - firstCue());
      }
    game._shiftPhraseParts(e, index, delay);
    const windows = (gs, hs) => [
      ...gs.map((g) => ({
        kind: g.rally ? 'rally' : g.style === 'homing' ? 'homing' : 'notes',
        start: g.launchAt,
        end: g.endAt,
      })),
      ...hs.map((h) => ({ kind: h.kind, start: h.contactAt, end: h.endAt })),
    ];
    const past = windows(before, priorHazards);
    // Keep the original cell intact. If its join creates a fourth family,
    // translate that complete cell until the preceding family has retired.
    for (let attempt = 0; attempt < 64; attempt++) {
      const next = windows(groups, hazards),
        points = [...past, ...next].map((w) => w.start).sort((a, b) => a - b);
      let shift = 0;
      for (const time of points) {
        const left = past.filter((w) => w.start <= time && time < w.end),
          right = next.filter((w) => w.start <= time && time < w.end);
        if (left.length && right.length && new Set([...left, ...right].map((w) => w.kind)).size > 3) {
          shift =
            Math.min(...left.map((w) => w.end)) +
            C.soloClearance -
            Math.min(...right.map((w) => w.start));
          break;
        }
      }
      if (shift <= 0) break;
      game._shiftPhraseParts(e, index, shift);
    }
  }
  game._refreshEncounterEnd(e);
}

export function honorExteriorPromises(game, e, carried = [], seekers = []) {
  const s = game.state,
    bits = getBoss(s.bossId).bits;
  const exterior = bits?.continuous
    ? [
        ...s.bitProjectiles
          .filter((p) => !p.removed)
          .map((p) => ({ kind: 'candy', start: p.launchAt, end: p.endAt })),
        ...s.bitSources
          .filter((q) => !q.cancelled && !q.fired)
          .map((q) => ({ kind: 'candy', start: q.startedAt, end: q.launchAt + bits.travel })),
      ]
    : [];
  for (const h of carried) exterior.push({ kind: h.kind, start: h.cueAt, end: h.endAt });
  for (const g of seekers) exterior.push({ kind: 'homing', start: g.launchAt, end: g.endAt });
  if (!exterior.length) return;
  // A candy promised on the previous score may finish during the tell,
  // but leave its quadrant clear by the time the electricity takes hold.
  const division = e.hazards.find((h) => h.kind === 'electric' && h.arms === 4);
  if (division && game._bitsAwake()) {
    let clearAt = division.contactAt;
    for (const promise of exterior)
      if (promise.kind === 'candy') clearAt = Math.max(clearAt, promise.end);
    if (clearAt > division.contactAt) game._shiftPhraseParts(e, 0, clearAt - division.contactAt);
  }
  // Only new, unannounced material may move. A carried summon cannot
  // overlap a protected exchange, an opposite action or a duplicate summon.
  for (const h of exterior.filter((q) => q.kind !== 'candy'))
    for (let index = 0; index < (e.parts?.length ?? 1); index++) {
      const inPart = (g) => (g.partIndex ?? 0) === index;
      const firstConflict = Math.min(
        ...e.soloWindows
          .filter((w) => e.groups.some((g) => inPart(g) && g.id === w.groupId))
          .map((w) => w.start),
        ...e.hazards
          .filter((q) => inPart(q) && conflictsWithSummon(h.kind, q.kind))
          .map((q) => (summoned(q.kind) ? q.cueAt : q.contactAt)),
        ...e.groups
          .filter(
            (g) => inPart(g) && (h.kind === 'pizza' || h.kind === 'homing') && g.style === 'homing'
          )
          .map((g) => g.scoreCueAt)
      );
      game._shiftPhraseParts(e, index, h.end + C.soloClearance - firstConflict);
    }
  // Count both the announced exterior shots and the moving field when
  // admitting a new family, including during a visible hazard windup.
  for (let attempt = 0; attempt < 16; attempt++) {
    const windows = [
      ...e.groups.map((g) => ({
        kind: g.rally ? 'rally' : g.style === 'homing' ? 'homing' : 'notes',
        start: g.launchAt,
        end: g.endAt,
        part: g.partIndex ?? 0,
      })),
      ...e.hazards.map((h) => ({ kind: h.kind, start: h.cueAt, end: h.endAt, part: h.partIndex ?? 0 })),
    ];
    let delta = 0,
      index = 0;
    for (const time of [...windows, ...exterior].map((w) => w.start).sort((a, b) => a - b)) {
      const prior = exterior.filter((w) => w.start <= time && time < w.end),
        active = windows.filter((w) => w.start <= time && time < w.end);
      if (prior.length && new Set([...active, ...prior].map((w) => w.kind)).size > 3) {
        index = Math.max(...active.map((w) => w.part));
        delta =
          Math.min(...prior.map((w) => w.end)) +
          C.soloClearance -
          Math.min(...active.filter((w) => w.part === index).map((w) => w.start));
        break;
      }
    }
    if (delta <= 0) break;
    game._shiftPhraseParts(e, index, delta);
  }
  game._refreshEncounterEnd(e);
}
