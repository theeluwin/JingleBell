import { BOSSES, PATTERNS, CAMPAIGN, CONFIG } from './data.js';
import { NOTE_SCORE_RULES } from './note-score.js';

// A cell owns a small, reusable gesture. Physics still belongs to the complete
// encounter: moving hazards and notes must survive a change of score measure.
export const PHRASE_RULES = Object.freeze({
  ...CAMPAIGN.composition,
  joinLead: NOTE_SCORE_RULES.previewDuration,
  joinTail: NOTE_SCORE_RULES.strikeTail,
});
// Scores are plain data. Use the inexpensive shallow copy on scalar-only
// rows and retain deep ownership for the few nested arrays/objects (rallies,
// tone lists and ice replies). Do not cross the serialization boundary for
// every individual note while composing a new measure.
function clone(row) {
  const copy = { ...row };
  for (const k in copy)
    if (copy[k] !== null && typeof copy[k] === 'object') copy[k] = structuredClone(copy[k]);
  return copy;
}
const actionAt = (item) => (item.type === 'hit' ? item.event.at - item.event.travel : item.event.at);
const startAt = (item, boss) => {
  const e = item.event;
  if (item.type === 'hazard')
    return e.at - (e.tellDuration ?? e.windup ?? boss.specialTiming[e.kind]?.[0] ?? 1000);
  const lead = e.visual === 'soundArc' || e.parryable ? CONFIG.targetLead : NOTE_SCORE_RULES.cueLead;
  return actionAt(item) - lead;
};
const kindsOf = (items) => [
  ...new Set(
    items.map((item) =>
      item.type === 'hazard'
        ? item.event.kind
        : item.event.rally
          ? 'rally'
          : item.event.style === 'homing'
            ? 'homing'
            : item.event.visual === 'soundArc'
              ? 'arc'
              : 'notes'
    )
  ),
];
const isSignature = (boss, mechanics) => {
  const wanted = boss.policy.signatures;
  return wanted.some((kind) => mechanics.includes(kind));
};

function protectedUnits(items, boss) {
  const ranges = [];
  const reserve = (members, reason) => {
    const positions = members.map((item) => items.indexOf(item)).filter((i) => i >= 0);
    if (positions.length)
      ranges.push({
        start: Math.min(...positions),
        end: Math.max(...positions),
        reasons: new Set([reason]),
      });
  };
  // A live glacier and all of its invitations remain one structural cell.
  // Prelude notes and other mechanics already written over the field stay
  // beside it, including the conditional replacement invitation.
  for (const ice of items.filter((item) => item.type === 'hazard' && item.event.kind === 'pizza')) {
    const cue = startAt(ice, boss),
      end = ice.event.at + (ice.event.duration ?? boss.specialTiming.pizza?.[1] ?? 14000);
    reserve(
      items.filter(
        (item) =>
          item === ice ||
          (item.type === 'hit' &&
            item.event.target === 'hazardGap' &&
            item.event.hazardAt === ice.event.at) ||
          (item.event.at >= cue && item.event.at <= end)
      ),
      'ice'
    );
  }
  const cadence = items.filter((item) => item.event.crystalCadence);
  if (cadence.length) reserve(cadence, 'crystalCadence');
  const rallies = items.filter((item) => item.type === 'hit' && item.event.rally);
  for (const root of rallies) {
    const previous =
      rallies.filter((item) => item.event.at < root.event.at).at(-1)?.event.at ?? -Infinity;
    reserve(
      [
        root,
        ...items.filter(
          (item) =>
            item.type === 'hit' &&
            item.event.rallyLead &&
            item.event.at > previous &&
            item.event.at < root.event.at
        ),
      ],
      'rally'
    );
  }
  // A second-phase paired spell is a variation of one cast, not a random
  // singleton that can be selected without its companion.
  for (const kind of ['orbit', 'veil']) {
    const spells = items.filter((item) => item.type === 'hazard' && item.event.kind === kind);
    for (let i = 1; i < spells.length; i++)
      if (spells[i].event.at - spells[i - 1].event.at <= 400)
        reserve([spells[i - 1], spells[i]], 'pairedSpell');
  }
  // Two different spells written on one beat are one deliberate cast. Keep
  // them together when short cells are selected or joined with another call.
  const casts = items.filter((item) => item.type === 'hazard');
  for (let i = 1; i < casts.length; i++)
    if (casts[i].event.at === casts[i - 1].event.at) reserve([casts[i - 1], casts[i]], 'pairedSpell');
  // The score marks a note at launch, although its authored 'at' is contact.
  // Keep the note with its spell even if another contact falls in between.
  for (const note of items.filter((item) => item.event.castWith)) {
    const spell = casts.find(
      (item) =>
        item.event.kind === note.event.castWith && Math.abs(actionAt(item) - actionAt(note)) < 1e-7
    );
    if (!spell) throw new Error(`Missing ${note.event.castWith} on note launch at ${actionAt(note)}`);
    reserve([spell, note], 'pairedSpell');
  }
  // Four fast releases, paired half-plane fronts, and the crown's complete
  // growing laser flourish must not be cut into unrelated random gestures.
  let burst = [];
  const flushGun = () => {
    if (burst.length > 1) reserve(burst, 'machinegun');
    burst = [];
  };
  for (const item of items) {
    if (item.type === 'hit' && item.event.attackRole === 'machinegun') {
      if (burst.length && item.event.at - burst.at(-1).event.at > 300) flushGun();
      burst.push(item);
    } else flushGun();
  }
  flushGun();
  const halfArcs = items.filter(
    (item) =>
      item.type === 'hit' &&
      item.event.visual === 'soundArc' &&
      item.event.arcHalfAngle >= Math.PI / 2 - 1e-8
  );
  for (let i = 0; i < halfArcs.length; i += 2) reserve(halfArcs.slice(i, i + 2), 'halfArc');
  const lasers = items.filter(
    (item) =>
      item.type === 'hazard' && item.event.kind === 'laser' && Number.isFinite(item.event.burstIndex)
  );
  if (lasers.length)
    reserve([...lasers, ...casts.filter((item) => item.event.withLaserBurst)], 'laserBurst');
  ranges.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const range of ranges) {
    const tail = merged.at(-1);
    if (tail && range.start <= tail.end) {
      tail.end = Math.max(tail.end, range.end);
      for (const reason of range.reasons) tail.reasons.add(reason);
    } else merged.push({ ...range, reasons: new Set(range.reasons) });
  }
  const units = [];
  for (let i = 0; i < items.length; ) {
    const range = merged.find((r) => r.start === i),
      end = range?.end ?? i;
    units.push({ items: items.slice(i, end + 1), reasons: range ? [...range.reasons] : [] });
    i = end + 1;
  }
  return units;
}

function cellsFor(pattern, boss, phase) {
  const items = [
    ...pattern.hits.map((event, index) => ({ type: 'hit', sourceIndex: index, event })),
    ...(pattern.embedded || []).map((event, index) => ({ type: 'hazard', sourceIndex: index, event })),
  ]
    .filter((item) => phase >= (item.event.minPhase ?? 1))
    .sort((a, b) => a.event.at - b.event.at || (a.type === 'hit' ? -1 : 1));
  const cells = [];
  let pending = [];
  const flush = () => {
    if (pending.length) {
      cells.push({ items: pending, reasons: [] });
      pending = [];
    }
  };
  for (const unit of protectedUnits(items, boss)) {
    const structural = unit.reasons.some((reason) => reason === 'ice' || reason === 'rally'),
      separate =
        structural ||
        unit.items.length >= PHRASE_RULES.targetBeats ||
        unit.reasons.includes('halfArc') ||
        unit.reasons.includes('laserBurst');
    if (separate) {
      flush();
      cells.push(unit);
      continue;
    }
    if (pending.length + unit.items.length > PHRASE_RULES.maxOrdinaryBeats) flush();
    pending.push(...unit.items);
    const last = pending.at(-1),
      cadence = last.type === 'hazard' || last.event.parryable;
    if (
      pending.length >= PHRASE_RULES.maxOrdinaryBeats ||
      (pending.length >= PHRASE_RULES.targetBeats && cadence)
    )
      flush();
  }
  if (
    pending.length === 1 &&
    cells.length &&
    !cells.at(-1).reasons.length &&
    cells.at(-1).items.length < PHRASE_RULES.maxOrdinaryBeats
  )
    cells.at(-1).items.push(...pending);
  else flush();
  return cells.map(({ items, reasons }, index) => {
    const sourceOffset = Math.min(...items.map((item) => startAt(item, boss))),
      mechanics = kindsOf(items),
      hits = [],
      embedded = [];
    for (const item of items) {
      const event = {
        ...clone(item.event),
        at: item.event.at - sourceOffset,
        sourceIndex: item.sourceIndex,
      };
      if (Number.isFinite(event.hazardAt)) event.hazardAt -= sourceOffset;
      (item.type === 'hit' ? hits : embedded).push(event);
    }
    return {
      key: `${pattern.id}:${index}`,
      sourceId: pattern.id,
      sourceOffset,
      name: `${pattern.name} · ${index + 1}`,
      cue: clone(pattern.cue),
      hits,
      embedded,
      rest: pattern.rest,
      structural: reasons.some((reason) => reason === 'ice' || reason === 'rally'),
      structure: reasons,
      signature: reasons.includes('crystalCadence') || isSignature(boss, mechanics),
      mechanics,
      horizon: !!pattern.horizon,
      startAt: 0,
      firstAction: Math.min(...items.map(actionAt)) - sourceOffset,
      lastAction: Math.max(...items.map(actionAt)) - sourceOffset,
    };
  });
}

// Resolve the post-laser action before positioning other gestures or
// preparing the staff. Never mutate the shared practice or campaign score.
export function withBurstFinish(phrase, kind) {
  const wave = phrase.embedded?.find((h) => h.burstFinish);
  if (!wave || wave.kind === kind) return phrase;
  const resolved = {
    ...phrase,
    embedded: phrase.embedded.map((h) => (h === wave ? { ...h, kind } : h)),
  };
  if (phrase.mechanics) resolved.mechanics = phrase.mechanics.map((k) => (k === wave.kind ? kind : k));
  return resolved;
}

// In full-score practice the independent Crown tail used to wait for
// all eleven seconds of ice, even if every slice had already shattered.
// Preserve the source catalog and all relative timing inside the tail.
export function joinGlacierPractice(phrase) {
  const ice = phrase.embedded.find((h) => h.frostQuestions);
  if (!ice) return phrase;
  const lastAnswer = Math.max(...phrase.hits.filter((h) => h.hazardAt === ice.at).map((h) => h.at));
  const cutoff = ice.at + ice.duration;
  const firstTail = Math.min(...phrase.hits.filter((h) => h.at >= cutoff).map((h) => h.at - h.travel));
  const shift = firstTail - (lastAnswer + 900);
  if (!Number.isFinite(shift) || shift <= 0) return phrase;
  const join = (h) => (h.at < cutoff ? h : { ...h, at: h.at - shift });
  return { ...phrase, hits: phrase.hits.map(join), embedded: phrase.embedded.map(join) };
}

export function* phraseBatches(bossId, phase = 1) {
  const boss = BOSSES[bossId];
  if (!boss) return [];
  const current = Math.max(1, Math.min(boss.phaseCount, Math.trunc(phase) || 1)),
    pool = boss.ownPhaseNormals?.[current - 1] ?? boss.phaseNormals?.[current - 1] ?? boss.normals;
  for (const id of new Set(pool))
    if (PATTERNS[id]?.kind === 'normal') yield cellsFor(PATTERNS[id], boss, current);
}
export function phraseLibrary(bossId, phase = 1) {
  return Array.from(phraseBatches(bossId, phase)).flat();
}

// Pinecone bridges the isolated tutorial and the ensemble attacks. Apply its
// pulse to fresh campaign cells only, before targeting or writing the score.
// Gaps are measured between contacts, not releases. In the opening the next
// gold locks after the last dodge (220ms before release, 700ms for an invite).
const burst = (h) => h.attackRole === 'machinegun';
const hasBurst = (part) => part.hits.some(burst);
function pineCell(part, pulse, profile) {
  let at = 0;
  const hits = part.hits.map((hit, i) => {
    const previous = part.hits[i - 1],
      travel = burst(hit) ? profile.burstFlight : Math.max(hit.travel, pulse.flight);
    if (!previous) at = part.firstAction + travel;
    else if (previous.parryable) at += pulse.afterGold;
    else if (hit.parryable) at += hit.target === 'invite' ? pulse.invite : pulse.toGold;
    else at += burst(hit) && burst(previous) ? profile.burstBeat : pulse.beat;
    return { ...hit, travel, at, count: Math.min(hit.count, pulse.rays) };
  });
  return {
    ...part,
    hits,
    lastAction: at - hits.at(-1).travel,
    cue: { ...part.cue, rays: hits[0].count },
  };
}

export function pulseScore(pool, id, phase, cycle, profile, draw) {
  const opening = phase === 1 && cycle === 0,
    pulse = opening ? profile.opening : phase === 1 ? profile.first : profile.second;
  // Two plain calls teach the rhythm before brakes/returns. The faster second
  // phase can play one burst, after a first exchange without rapid fire.
  const available = pool.filter(
    (p) =>
      ((phase === 2 && cycle > 0) || !hasBurst(p)) &&
      (cycle >= (phase === 1 ? 2 : 1) || p.hits.every((h) => h.style === 'straight'))
  );
  const leads = available.filter((p) => p.sourceId === id);
  if (!leads.length) return null;
  const first = cycle === 0 ? leads[0] : draw(leads, 'lead');
  // Always end on a chance to resonate and tune. A black-only burst is
  // answered promptly, before the previous earned resonance can decay.
  const answers = available.filter(
    (p) =>
      p.sourceId !== id &&
      p.hits.at(-1).parryable &&
      !(hasBurst(first) && hasBurst(p)) &&
      (first.hits.some((h) => h.parryable) || p.hits.findIndex((h) => h.parryable) <= 1)
  );
  // Repeat black-black-gold once, changing only where the answer lands.
  if (!answers.length) return null;
  const repeat =
    opening &&
    answers.find(
      (p) =>
        p.hits.length === 3 &&
        p.hits[2].target === 'invite' &&
        p.hits.slice(0, 2).every((h) => !h.parryable)
    );
  const second = repeat || draw(answers, 'answer');
  const a = pineCell(first, pulse, profile),
    b = pineCell(second, pulse, profile);
  // Preserve the contact gap across the staff change even when flight times differ.
  const join = PHRASE_RULES.joinTail + Math.max(PHRASE_RULES.joinLead, b.firstAction);
  const joinRest = Math.max(0, a.hits.at(-1).travel + pulse.afterGold - b.hits[0].travel - join);
  return composePhrase([a, b], { id, name: PATTERNS[id].name, rest: PATTERNS[id].rest, joinRest });
}

export function composePhrase(parts, { id = 'composed', name, rest, joinRest = 0 } = {}) {
  if (!Array.isArray(parts) || !parts.length)
    throw new Error('A composed phrase needs at least one cell.');
  const hits = [],
    embedded = [],
    measures = [];
  for (const [index, part] of parts.entries()) {
    if (
      !Number.isFinite(part.startAt) ||
      !Number.isFinite(part.firstAction) ||
      !Number.isFinite(part.lastAction)
    )
      throw new Error('A phrase cell needs finite local timing.');
    const previous = measures.at(-1),
      offset = previous
        ? Math.max(
            previous.lastAction + PHRASE_RULES.joinTail + PHRASE_RULES.joinLead - part.firstAction,
            previous.lastAction + PHRASE_RULES.joinTail - part.startAt
          ) + joinRest
        : -part.startAt;
    for (const event of part.hits) {
      const next = { ...clone(event), at: event.at + offset, partIndex: index, partKey: part.key };
      if (Number.isFinite(next.hazardAt)) next.hazardAt += offset;
      hits.push(next);
    }
    for (const event of part.embedded)
      embedded.push({ ...clone(event), at: event.at + offset, partIndex: index, partKey: part.key });
    measures.push({
      index,
      key: part.key,
      sourceId: part.sourceId,
      sourceOffset: part.sourceOffset,
      offset,
      startAt: part.startAt + offset,
      firstAction: part.firstAction + offset,
      lastAction: part.lastAction + offset,
      structural: !!part.structural,
      signature: !!part.signature,
      mechanics: [...part.mechanics],
      cue: clone(part.cue),
    });
  }
  return {
    id,
    name: name ?? parts.map((p) => p.name).join(' / '),
    kind: 'normal',
    tell: '짧은 악절이 차례로 이어집니다',
    cue: clone(parts[0].cue),
    hits: hits.sort((a, b) => a.at - b.at),
    embedded: embedded.sort((a, b) => a.at - b.at),
    rest: rest ?? parts.at(-1).rest ?? 500,
    horizon: parts.some((p) => p.horizon),
    parts: measures,
    composed: true,
  };
}
