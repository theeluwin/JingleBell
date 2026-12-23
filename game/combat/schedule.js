/** 접촉 구간을 보호하고 상충하는 공격의 시작 시각을 조정한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { NOTE_SCORE_RULES, isSeeker, isScoredNote } from '../note-score.js';
import { summoned } from './telegraphs.js';

export function encounterRest(game, e) {
  const b = getBoss(game.state.bossId);
  return Math.max(e.rest * b.restFactor, b.quietDuration || 0);
}

export function refreshEncounterEnd(game, e) {
  const s = game.state,
    late = s.tuning.lateParryWindow;
  // Continuous exterior candy survives ordinary measure changes on its own
  // clock. It must not indefinitely postpone the end of the boss's phrase.
  const bits = getBoss(s.bossId).bits,
    exteriorEnds = bits?.continuous
      ? []
      : [
          ...s.bitProjectiles.filter((p) => !p.removed).map((p) => p.endAt),
          ...s.bitSources
            .filter((q) => !q.cancelled && !q.fired)
            .map((q) => q.launchAt + (bits?.travel ?? 580)),
        ];
  // In the campaign a summon spends one beat of the bell's time. Its
  // physical lifetime is independent. A practice loop still plays it in full.
  const castEnds = e.hazards
    .filter((h) => !h.cancelled && !h.carried)
    .map((h) =>
      e.shortScore && summoned(h.kind)
        ? h.contactAt + NOTE_SCORE_RULES.strikeTail
        : h.endAt + C.soloClearance
    );
  // Close a seeker's measure at its written approach beat. The longer
  // steering + exit deadline only protects slots, paths and collisions.
  // Frost answers already share a beat with a full gold invitation.
  const noteEnds = e.groups
    .filter((g) => !g.cleared && !g.carried)
    .map((g) =>
      e.shortScore && isSeeker(g)
        ? (g.frostFailureFor ? g.launchAt : g.contactAt) + NOTE_SCORE_RULES.strikeTail
        : g.endAt + (g.parryable ? late : 0)
    );
  e.attackEndAt = Math.max(e.startedAt, ...noteEnds, ...castEnds, ...exteriorEnds);
  e.endAt = e.attackEndAt + game._encounterRest(e);
}

export function scheduleFairEncounter(game, e) {
  const s = game.state,
    clearance = C.soloClearance,
    late = s.tuning.lateParryWindow + 5;
  // A moving ice field and the notes that break it are one scheduling unit.
  // Every other group remains an authored unit. Delays shift later units too,
  // so a committed invitation or flight is never changed during play.
  const blocks = [],
    assigned = new Set();
  for (const h of e.hazards.filter((h) => h.kind === 'pizza')) {
    const groups = e.groups.filter((g) => g.hazardId === h.id),
      ids = new Set(groups.map((g) => g.id));
    const hazards = [h, ...e.hazards.filter((q) => ids.has(q.sourceGroupId))];
    groups.forEach((g) => assigned.add(g));
    hazards.forEach((q) => assigned.add(q));
    blocks.push({ groups, hazards });
  }
  for (const h of e.hazards.filter((h) => h.kind !== 'echo'))
    if (!assigned.has(h)) {
      const simultaneous = e.hazards.filter(
        (q) => !assigned.has(q) && q.kind !== 'echo' && Math.abs(q.contactAt - h.contactAt) < 1e-7
      );
      const groups = e.groups.filter(
        (g) =>
          !assigned.has(g) &&
          simultaneous.some((q) => q.kind === g.castWith) &&
          Math.abs(g.launchAt - h.contactAt) < 1e-7
      );
      if (simultaneous.length > 1 || groups.length) {
        for (const q of [...simultaneous, ...groups]) assigned.add(q);
        blocks.push({ groups, hazards: simultaneous });
      }
    }
  for (const g of e.groups)
    if (!assigned.has(g)) {
      const hazards = e.hazards.filter((h) => h.sourceGroupId === g.id);
      hazards.forEach((h) => assigned.add(h));
      blocks.push({ groups: [g], hazards });
    }
  for (const h of e.hazards) if (!assigned.has(h)) blocks.push({ groups: [], hazards: [h] });
  for (const g of e.groups) {
    g.aimPreviewAt = Math.max(e.startedAt, g.previewAtLock ? g.lockAt : g.launchAt - C.aimLead);
    g.targetPreviewAt = Math.max(e.startedAt, g.previewAtLock ? g.lockAt : g.launchAt - C.targetLead);
    g.scoreCueAt = Math.max(
      e.startedAt,
      g.previewAtLock ? g.lockAt : g.launchAt - NOTE_SCORE_RULES.cueLead
    );
    if (g.visual === 'soundArc') g.arcCueAt = Math.max(e.startedAt, g.launchAt - C.targetLead);
  }
  const start = (b) =>
    Math.min(
      ...b.groups.map((g) =>
        Math.min(
          g.parryable ? Math.min(g.aimPreviewAt, g.targetPreviewAt) : g.aimPreviewAt,
          isScoredNote(g) ? g.scoreCueAt : Infinity,
          g.arcCueAt ?? Infinity
        )
      ),
      ...b.hazards.map((h) => h.cueAt)
    );
  const end = (b) =>
    Math.max(
      ...b.groups.map((g) => g.endAt + (g.parryable ? late : 0)),
      ...b.hazards.map((h) => h.endAt + clearance)
    );
  const shift = (b, delta) => {
    if (delta <= 0) return;
    const ids = new Set(b.groups.map((g) => g.id));
    for (const g of b.groups)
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
    for (const p of s.projectiles)
      if (ids.has(p.groupId)) for (const key of ['launchAt', 'contactAt', 'endAt']) p[key] += delta;
    for (const h of b.hazards)
      for (const key of ['cueAt', 'lockAt', 'contactAt', 'endAt', 'dangerEndAt'])
        if (Number.isFinite(h[key])) h[key] += delta;
  };
  // The first grand bell round teaches each action separately, including
  // its warning. Keep the intended contact order even for a long arc windup.
  const introductory = getBoss(s.bossId).policy.separateArcsInPhase === s.phase;
  const order = (b) => (introductory ? (b.groups[0] ?? b.hazards[0]).contactAt : start(b));
  blocks.sort((a, b) => order(a) - order(b));
  let arcUntil = -Infinity,
    discUntil = -Infinity;
  const priorHoming = [],
    priorIce = [],
    beamEnds = { laser: -Infinity, spikes: -Infinity };
  let offset = 0,
    soloUntil = -Infinity,
    busyUntil = Math.max(
      e.startedAt,
      ...s.bitProjectiles.filter((p) => !p.removed).map((p) => p.endAt),
      ...s.bitSources
        .filter((q) => !q.cancelled && !q.fired)
        .map((q) => q.launchAt + (getBoss(s.bossId).bits?.travel ?? 580))
    ),
    protectedBusyUntil = busyUntil;
  e.soloWindows = [];
  for (const block of blocks) {
    shift(block, offset);
    const rally = block.groups.find((g) => g.rally),
      homing = block.groups.filter((g) => g.style === 'homing' && !g.rally),
      ice = block.hazards.filter((h) => h.kind === 'pizza'),
      mixed = !!rally?.mixedRally;
    const protectionStart = mixed ? rally.contactAt - 260 : start(block);
    // Only the square bell's explicitly authored ordinary lead may share the
    // first gold flight. Its complete exit precedes the tight answer window;
    // special mechanics and every generated reply keep their clear interval.
    let delay = Math.max(
      0,
      soloUntil - start(block),
      rally
        ? mixed
          ? Math.max(busyUntil - protectionStart, protectedBusyUntil + clearance - protectionStart)
          : busyUntil + clearance - protectionStart
        : 0
    );
    if (introductory) {
      for (const g of block.groups)
        if (g.visual === 'soundArc') delay = Math.max(delay, discUntil - g.arcCueAt);
      for (const h of block.hazards) if (h.kind === 'area') delay = Math.max(delay, arcUntil - h.cueAt);
    }
    if (mixed) for (const p of priorHoming) delay = Math.max(delay, p.end + clearance - rally.launchAt);
    for (const h of block.hazards)
      if (h.kind === 'laser' || h.kind === 'spikes')
        delay = Math.max(delay, beamEnds[h.kind === 'laser' ? 'spikes' : 'laser'] + clearance - h.cueAt);
    // Ice already owns the player's lateral route. A seeking wave must have
    // finished its full straight exit before ice appears, and vice versa.
    for (const h of ice)
      for (const p of priorHoming) delay = Math.max(delay, p.end + clearance - h.cueAt);
    if (homing.length)
      for (const h of priorIce) delay = Math.max(delay, h.end + clearance - start(block));
    // Reserve physical lifetimes, including homing notes fired in another
    // direction. Later groups wait for slots; existing notes keep their path.
    let retry = true;
    while (retry) {
      retry = false;
      for (const g of homing) {
        const launch = g.launchAt + delay,
          finish = g.endAt + delay;
        const points = [
          launch,
          ...priorHoming.filter((p) => p.start > launch && p.start < finish).map((p) => p.start),
        ];
        for (const time of points) {
          const active = priorHoming.filter((p) => p.start <= time && p.end > time);
          if (active.reduce((n, p) => n + p.count, 0) + g.count > C.maxHomingNotes) {
            delay += Math.min(...active.map((p) => p.end)) - launch;
            retry = true;
            break;
          }
        }
        if (retry) break;
      }
    }
    shift(block, delay);
    offset += delay;
    if (introductory) {
      for (const g of block.groups)
        if (g.visual === 'soundArc') arcUntil = Math.max(arcUntil, g.endAt + C.hideDuration);
      for (const h of block.hazards)
        if (h.kind === 'area') discUntil = Math.max(discUntil, h.endAt + C.hideDuration);
    }
    for (const g of homing) priorHoming.push({ start: g.launchAt, end: g.endAt, count: g.count });
    for (const h of ice) priorIce.push({ start: h.cueAt, end: h.endAt });
    for (const h of block.hazards)
      if (h.kind === 'laser' || h.kind === 'spikes')
        beamEnds[h.kind] = Math.max(beamEnds[h.kind], h.endAt);
    busyUntil = Math.max(busyUntil, end(block));
    const ordinaryLead =
      !block.hazards.length &&
      block.groups.length &&
      block.groups.every(
        (g) =>
          g.rallyLead &&
          !g.rally &&
          !g.parryable &&
          g.visual !== 'soundArc' &&
          ['straight', 'brake'].includes(g.style)
      );
    if (!ordinaryLead) protectedBusyUntil = Math.max(protectedBusyUntil, end(block));
    if (rally) {
      // Replies are still created only by real parries. This conservative slot
      // permits even a late catch at the end of each flight without a second
      // attack entering the conversation. An unanswered last call does not
      // extend the encounter: only its actual groups define the natural rest.
      const remaining = Array.from(
        { length: Math.max(0, rally.rally.rounds - 1) },
        (_, i) => Math.max(400, rally.rally.gaps?.[i] ?? 700) + 550 + late
      ).reduce((n, gap) => n + gap, 0);
      const reservedEnd = rally.endAt + late + remaining;
      rally.rallyRootId = rally.id;
      e.soloWindows.push({
        groupId: rally.id,
        start: mixed ? rally.contactAt - 260 : start(block),
        end: reservedEnd,
        mixed,
      });
      soloUntil = reservedEnd + clearance;
      busyUntil = Math.max(busyUntil, reservedEnd);
      protectedBusyUntil = Math.max(protectedBusyUntil, reservedEnd);
    }
  }
  game._refreshEncounterEnd(e);
}
