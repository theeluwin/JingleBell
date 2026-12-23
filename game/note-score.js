import { CONFIG, PATTERNS } from './data.js';
// One mark per launch time and attack family. The score is a visual clock,
// not a pitch map, a count of physical rays, or a prediction of player contact.
export const NOTE_SCORE_RULES = Object.freeze({
  previewDuration: CONFIG.pagePreview,
  cueLead: CONFIG.launchCue,
  strikeTail: CONFIG.strikeTail,
  voices: 1,
});
const clamp = (n) => Math.max(0, Math.min(1, n));
const omit = new Set(['chord', 'bit']);
export function isScoreGroup(g) {
  return (
    !!g &&
    !g.carried &&
    (!g.cleared || g.scoreShown) &&
    !g.finalNote &&
    g.style !== 'bit' &&
    (!g.frostRecovery || g.recoveryDecided || g.scoreShown)
  );
}
export function isScoredNote(g) {
  return isScoreGroup(g) && g.visual !== 'soundArc' && !omit.has(g.style);
}
export function noteCueAt(g, startedAt = 0) {
  return (
    g.scoreCueAt ??
    Math.max(startedAt, g.previewAtLock ? g.lockAt : g.launchAt - NOTE_SCORE_RULES.cueLead)
  );
}
const statusAt = (now, at, cueAt, cancelled = false) =>
  cancelled
    ? 'cancelled'
    : now > at + NOTE_SCORE_RULES.strikeTail
      ? 'spent'
      : now >= at
        ? 'strike'
        : now >= cueAt
          ? 'cue'
          : 'upcoming';
// Three voices sit on the bottom line, seven on the top. Two and one
// retain distinct positions below the staff. This is a visual scale only.
export const staffStepForCount = (count) =>
  count <= 3 ? Math.max(-2, count - 3) : Math.min(8, 2 * (count - 3));
function representative(groups, count) {
  const g =
    groups.find((g) => g.parryable) ||
    groups.find((g) => g.style === 'homing') ||
    groups.find((g) => g.curve || g.pairCurve) ||
    groups[0];
  return {
    kind: 'note',
    ...(g.rally ? { rounds: g.rally.rounds } : {}),
    style: g.style || 'straight',
    curved: groups.some((q) => Math.abs(q.curve || 0) > 1e-7 || Math.abs(q.pairCurve || 0) > 1e-7),
    visual: g.visual || 'note',
    parryable: groups.some((q) => q.parryable),
    count,
    staffStep: staffStepForCount(count),
    index: 0,
    groupId: g.id,
  };
}
export function noteColumns(encounter, now) {
  if (!encounter) return [];
  const bundles = new Map();
  for (const g of encounter.groups || []) {
    if (!isScoredNote(g)) continue;
    const key = Math.round(g.launchAt * 1000),
      column = bundles.get(key) || {
        id: `notes:${key}`,
        groupIds: [],
        groups: [],
        cueAt: Infinity,
        launchAt: g.launchAt,
        contactAt: Infinity,
        count: 0,
      };
    column.groupIds.push(g.id);
    column.groups.push(g);
    column.cueAt = Math.min(column.cueAt, noteCueAt(g, encounter.startedAt));
    column.contactAt = Math.min(column.contactAt, g.contactAt);
    column.count += g.scoreCount ?? Math.max(1, g.count || 1);
    bundles.set(key, column);
  }
  return [...bundles.values()]
    .sort((a, b) => a.launchAt - b.launchAt)
    .map((column) => {
      const { id, groupIds, groups, cueAt, launchAt, contactAt, count } = column;
      const voice = representative(groups, count),
        cancelled = groups.every((g) => g.cleared && !g.launched);
      return {
        id,
        groupIds,
        cueAt,
        launchAt,
        contactAt,
        count,
        at: launchAt,
        voices: [voice],
        symbols: [voice],
        status: statusAt(now, launchAt, cueAt, cancelled),
        progress: clamp((now - cueAt) / Math.max(1, launchAt - cueAt)),
      };
    });
}
export function scoreColumns(encounter, now) {
  if (!encounter) return [];
  // All entries are owned by this frame. Merge them in place without
  // cloning symbol lists or retaining previous views across page changes.
  // An input-dependent return is one multi-strike figure. The seeker
  // already has a written slot. Both still receive separate audio cues.
  const written = encounter.shortScore
    ? {
        startedAt: encounter.startedAt,
        groups: encounter.groups.filter((g) => !(g.rallyRound > 1 || g.writtenSeeker)),
      }
    : encounter;
  const entries = noteColumns(written, now);
  for (const entry of entries) {
    entry.hazardIds = [];
    entry.extraIds = [];
  }
  for (const g of encounter.groups || []) {
    if (!isScoreGroup(g) || isScoredNote(g)) continue;
    const kind = g.visual === 'soundArc' ? 'arc' : g.style === 'chord' ? 'chord' : 'note',
      cueAt = g.arcCueAt ?? noteCueAt(g, encounter.startedAt),
      symbol = { kind, style: g.style, parryable: !!g.parryable };
    entries.push({
      id: `group:${g.id}`,
      at: g.launchAt,
      launchAt: g.launchAt,
      cueAt,
      contactAt: g.contactAt,
      groupIds: [g.id],
      hazardIds: [],
      extraIds: [],
      count: g.scoreCount ?? g.count ?? 1,
      voices: [],
      symbols: [symbol],
      status: statusAt(now, g.launchAt, cueAt, g.cleared && now < g.launchAt),
    });
  }
  for (const h of encounter.hazards || []) {
    // Echo residue is conditional on the source not being returned. It joins
    // the visible measure only when the hazard actually announces itself.
    if (h.carried) continue; // Its summon beat was on the previous staff.
    if ((h.kind === 'echo' && !h.announced && !h.scoreShown) || (h.cancelled && !h.scoreShown)) continue;
    entries.push({
      id: `hazard:${h.id}`,
      at: h.contactAt,
      launchAt: h.contactAt,
      cueAt: h.cueAt,
      contactAt: h.contactAt,
      groupIds: [],
      hazardIds: [h.id],
      extraIds: [],
      count: 1,
      voices: [],
      symbols: [{ kind: h.kind }],
      status: statusAt(now, h.contactAt, h.cueAt, !!h.cancelled),
    });
  }
  for (const q of encounter.scoreExtras || []) {
    const cueAt = q.cueAt ?? q.startedAt ?? q.launchAt;
    const symbol = { kind: q.scoreKind || 'candy', parryable: q.scoreKind === 'final' };
    if (q.rounds) {
      symbol.rounds = q.rounds;
      symbol.round = q.round;
    }
    if (q.style) {
      symbol.style = q.style;
      symbol.count = 1;
      symbol.staffStep = -2;
    }
    entries.push({
      id: `extra:${q.id}`,
      at: q.launchAt,
      launchAt: q.launchAt,
      cueAt,
      contactAt: q.contactAt ?? q.launchAt,
      groupIds: q.groupId ? [q.groupId] : [],
      hazardIds: [],
      extraIds: [q.id],
      count: 1,
      voices: [],
      symbols: [symbol],
      status: statusAt(now, q.launchAt, cueAt, !!q.cancelled),
    });
  }
  const bundles = new Map();
  for (const entry of entries) {
    const key = Math.round(entry.at * 1000),
      column = bundles.get(key);
    if (!column) {
      entry.id = `beat:${key}`;
      bundles.set(key, entry);
      continue;
    }
    column.cueAt = Math.min(column.cueAt, entry.cueAt);
    column.contactAt = Math.min(column.contactAt, entry.contactAt);
    column.count += entry.count;
    column.status = statusAt(
      now,
      column.at,
      column.cueAt,
      column.status === 'cancelled' && entry.status === 'cancelled'
    );
    column.groupIds.push(...entry.groupIds);
    column.hazardIds.push(...entry.hazardIds);
    column.extraIds.push(...entry.extraIds);
    for (const symbol of entry.symbols)
      if (!column.symbols.some((s) => s.kind === symbol.kind)) column.symbols.push(symbol);
    if (!column.voices.length && entry.voices.length) column.voices = entry.voices;
  }
  const columns = [...bundles.values()].sort((a, b) => a.at - b.at);
  for (const c of columns) c.progress = clamp((now - c.cueAt) / Math.max(1, c.at - c.cueAt));
  return columns;
}
// The same printed page can stay on screen for hundreds of frames. Keep
// the already grouped and sorted score outside the serializable combat state.
// A copied replay or a fixture with no prepared layout uses the live path.
const printedPages = new WeakMap();
function onPage(c, bar) {
  if (!bar) return true;
  if (
    c.extraIds.length &&
    !c.hazardIds.length &&
    !c.groupIds.length &&
    (c.at < bar.timeStart || c.at >= bar.timeEnd)
  )
    return false;
  return c.at >= bar.fromAt && c.at < bar.toAt;
}
function saveLayout(encounter, columns) {
  const extras = encounter.scoreExtras || [];
  const layout = {
    groups: encounter.groups.slice(),
    hazards: encounter.hazards.slice(),
    extras: extras.map((q) => ({ source: q, cueAt: q.cueAt ?? q.startedAt ?? q.launchAt })),
  };
  for (const bar of encounter.scoreBars)
    printedPages.set(bar, { layout, columns: columns.filter((c) => onPage(c, bar)) });
}
function originalLayout(e, layout) {
  // Authored positions are fixed when the measure is committed. Appended
  // groups, collected stars, an echo becoming visible, and a reserved slot
  // acquiring a physical note must all be reflected in the next view.
  const { groups, hazards, extras } = layout;
  if (
    groups.length > e.groups.length ||
    hazards.length > e.hazards.length ||
    extras.length !== (e.scoreExtras?.length || 0)
  )
    return false;
  for (let i = 0; i < e.groups.length; i++) {
    const g = e.groups[i];
    if (g.carried) continue;
    if (groups[i] !== g || g.cleared) return false;
  }
  for (let i = 0; i < e.hazards.length; i++) {
    const h = e.hazards[i];
    if (h.carried) continue;
    if (hazards[i] !== h || h.cancelled || (h.kind === 'echo' && h.announced)) return false;
  }
  for (let i = 0; i < extras.length; i++) {
    const q = e.scoreExtras[i];
    if (
      q !== extras[i].source ||
      q.groupId ||
      q.cancelled ||
      q.rounds ||
      (q.cueAt ?? q.startedAt ?? q.launchAt) !== extras[i].cueAt
    )
      return false;
  }
  return true;
}
function pageColumns(e, now, bar) {
  const page = printedPages.get(bar);
  if (!page || !originalLayout(e, page.layout))
    return scoreColumns(e, now).filter((c) => onPage(c, bar));
  // Keep snapshots independently mutable, including a note's shared
  // voice/symbol identity. Only timing changes within a pristine layout.
  return page.columns.map((c) => {
    const symbols = c.symbols.map((s) => ({ ...s }));
    return {
      ...c,
      groupIds: c.groupIds.slice(),
      hazardIds: c.hazardIds.slice(),
      extraIds: c.extraIds.slice(),
      symbols,
      voices: c.voices.length ? [symbols[0]] : [],
      status: statusAt(now, c.at, c.cueAt),
      progress: clamp((now - c.cueAt) / Math.max(1, c.at - c.cueAt)),
    };
  });
}
// Freeze each page at commitment. The last printed attack determines
// the width of the staff, even while projectiles remain in flight.
export function prepareScoreBars(encounter) {
  // A previously fired candy belongs to the preceding page. In a campaign,
  // future exterior shots and seekers need the same page lead as the notes:
  // otherwise a page cut can hide almost their entire warning.
  const all = scoreColumns(encounter, encounter.startedAt),
    marks = all.filter(
      (c) =>
        c.groupIds.length ||
        c.hazardIds.length ||
        c.at < (encounter.shortScore ? encounter.endAt : encounter.scoreTimeEnd)
    );
  const columns = marks.filter(
    (c) =>
      c.groupIds.length || c.hazardIds.length || (encounter.shortScore && c.at >= encounter.startedAt)
  );
  if (!columns.length) {
    encounter.scoreBars = [];
    return [];
  }
  const groups = new Map(encounter.groups.map((g) => [g.id, g])),
    hazards = new Map(encounter.hazards.map((h) => [h.id, h]));
  const partOf = (c) => groups.get(c.groupIds[0])?.partIndex ?? hazards.get(c.hazardIds[0])?.partIndex;
  const rallyParts = new Set(encounter.groups.filter((g) => g.rally).map((g) => g.partIndex));
  const isBurst = (c) =>
    c.hazardIds.some((id) => {
      const h = hazards.get(id);
      return h?.kind === 'laser' && (h.sequenceIndex > 0 || PATTERNS[encounter.id]?.keepBurst);
    });
  const cuts = [{ index: 0, start: encounter.scoreStartedAt ?? encounter.startedAt }];
  let first = 0;
  for (let i = 1; i < columns.length; i++) {
    const previous = columns[i - 1],
      next = columns[i],
      previousPart = partOf(previous),
      nextPart = partOf(next),
      newPart = Number.isFinite(nextPart) && previousPart !== nextPart;
    if (rallyParts.has(previousPart) && previousPart === nextPart) continue;
    if (isBurst(previous) && isBurst(next) && previousPart === nextPart) continue;
    if (!newPart && i - first < 3) continue;
    const start = Math.min(
      next.cueAt,
      next.at - NOTE_SCORE_RULES.previewDuration,
      ...columns.slice(i).map((c) => c.cueAt)
    );
    if (start < previous.at + NOTE_SCORE_RULES.strikeTail - 1e-7) continue;
    cuts.push({ index: i, start });
    first = i;
  }
  encounter.scoreBars = cuts.map((cut, index) => {
    const next = cuts[index + 1],
      firstColumn = columns[cut.index];
    const fromAt = index ? cut.start : -Infinity,
      toAt = next?.start ?? Infinity;
    const last = marks.findLast((c) => c.at >= fromAt && c.at < toAt);
    const timeEnd = Math.min(toAt, last.at + NOTE_SCORE_RULES.strikeTail);
    return {
      index,
      partIndex: partOf(firstColumn),
      timeStart: cut.start,
      timeEnd,
      previewUntil: firstColumn.at,
      fromAt,
      toAt,
    };
  });
  if (encounter.shortScore) saveLayout(encounter, all);
  return encounter.scoreBars;
}
// A red seeker has its own physical clock. A reflected reply, though also
// homing, belongs to the protected rally until the exchange is resolved.
export const isSeeker = (g) => g.style === 'homing' && !g.rally;
export function hasLingeringSummon(encounter, now) {
  return (
    (encounter.hazards || []).some(
      (h) => !h.cancelled && now < h.endAt && ['pizza', 'veil', 'orbit'].includes(h.kind)
    ) ||
    (encounter.groups || []).some(
      (g) => isSeeker(g) && !g.cleared && !g.retired && now >= g.launchAt && now < g.endAt
    )
  );
}
export function noteScore(encounter, now, { breakStartedAt = 0, breakUntil = 0 } = {}) {
  if (!encounter) {
    const breaking = now < breakUntil;
    return {
      persistent: true,
      columns: [],
      mode: breaking ? 'break' : 'idle',
      preview: false,
      timeStart: breakStartedAt,
      timeEnd: breakUntil,
      cursor: breaking ? 1 : 0,
      complete: breaking,
      restActive: breaking,
      restProgress: breaking
        ? clamp((now - breakStartedAt) / Math.max(1, breakUntil - breakStartedAt))
        : 0,
    };
  }
  const bar = encounter.scoreBars?.findLast((b) => now >= b.timeStart) ?? encounter.scoreBars?.[0],
    timeStart = bar?.timeStart ?? encounter.scoreStartedAt ?? encounter.startedAt,
    timeEnd =
      bar?.timeEnd ??
      encounter.scoreTimeEnd ??
      Math.max(encounter.attackEndAt ?? timeStart, ...(encounter.soloWindows || []).map((w) => w.end)),
    finale = encounter.kind === 'finale',
    complete = !finale && now >= encounter.attackEndAt,
    restActive = complete && now < encounter.endAt && !hasLingeringSummon(encounter, now),
    previewUntil = bar?.previewUntil ?? encounter.scorePreviewUntil ?? timeStart;
  const columns = pageColumns(encounter, now, bar);
  return {
    persistent: true,
    barIndex: bar?.index ?? 0,
    barCount: encounter.scoreBars?.length ?? 1,
    mode: finale ? 'finale' : restActive ? 'rest' : 'phrase',
    preview: now < previewUntil,
    previewUntil,
    timeStart,
    timeEnd,
    cursor:
      complete && !encounter.shortScore
        ? 1
        : clamp((now - timeStart) / Math.max(1, timeEnd - timeStart)),
    complete,
    restActive,
    restProgress: restActive
      ? clamp((now - encounter.attackEndAt) / Math.max(1, encounter.endAt - encounter.attackEndAt))
      : 0,
    columns,
  };
}
