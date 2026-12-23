/** 페이즈의 다음 악보를 뽑고 서로 충돌하지 않는 악절을 조합한다. */
import { CONFIG as C, PATTERNS, getBoss } from '../data.js';
import { wrapAngle } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import {
  PHRASE_RULES,
  composePhrase,
  pulseScore,
  withBurstFinish,
  joinGlacierPractice,
} from '../phrases.js';
import { catalogFor, readPattern } from './catalog.js';
import { projectileOffsets } from './geometry.js';
import { summoned, conflictsWithSummon } from './telegraphs.js';

export function drawBag(game, pool, key = 'normalBag') {
  const s = game.state;
  if (!s[key].length) {
    s[key] = pool.slice();
    for (let i = s[key].length - 1; i > 0; i--) {
      const j = Math.floor(game._random() * (i + 1));
      [s[key][i], s[key][j]] = [s[key][j], s[key][i]];
    }
    if (s[key].length > 1 && s[key].at(-1) === s.lastPatternId)
      [s[key][0], s[key][s[key].length - 1]] = [s[key].at(-1), s[key][0]];
  }
  return s[key].pop();
}

export function invitationAngle(game, g) {
  const s = game.state,
    lanes = projectileOffsets(g),
    bodies = playerBodies(s),
    sign = Math.sign(g.offset) || 1;
  // The visible invitation is sampled once, before any movement towards it.
  // Every copy leaves a real lateral journey, rather than a free centre catch.
  let bestOffset = g.offset,
    bestDistance = -1;
  for (let i = 0; i < 256; i++) {
    const offset = g.offset + (sign * i * Math.PI * 2) / 256;
    let distance = Infinity;
    for (const a of lanes)
      for (const body of bodies)
        distance = Math.min(distance, Math.abs(wrapAngle(s.angle + offset + a - body.angle)));
    if (distance > bestDistance) {
      bestDistance = distance;
      bestOffset = offset;
    }
    if (distance >= 0.38 - 1e-7) return wrapAngle(s.angle + offset);
  }
  return wrapAngle(s.angle + bestOffset);
}

export function nextPattern(game) {
  const s = game.state,
    b = getBoss(s.bossId),
    pool = b.ownPhaseNormals?.[s.phase - 1] || b.phaseNormals?.[s.phase - 1] || b.normals;
  if (s.patternId) return s.patternId;
  if (b.phaseModes[s.phase - 1] === 'sequence') return pool[s.phaseCycle % pool.length];
  if (s.phaseCycle === 0 && (s.phase === 1 || b.phaseOpeners))
    return b.phaseOpeners?.[s.phase - 1] || b.opener;
  if (s.phaseCycle === 1 && b.phaseSeconds?.[s.phase - 1]) return b.phaseSeconds[s.phase - 1];
  const specialAfter =
    s.specialCycleIndex === 0 ? (b.specialFirstAfter ?? b.specialEvery) : b.specialEvery;
  if (b.specialEvery && b.specialCycle?.length && s.normalSinceSpecial >= specialAfter)
    return b.specialCycle[s.specialCycleIndex % b.specialCycle.length];
  // Bells share a mechanic vocabulary, never another bell's complete phrase.
  return game._drawBag(pool);
}

export function drawPhrase(game, pool, key) {
  const s = game.state,
    allowed = new Set(pool.map((p) => p.key));
  let bag = s.phraseBags[key]?.filter((k) => allowed.has(k)) || [];
  if (!bag.length) {
    bag = [...allowed];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(game._random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  if (bag.length > 1 && bag.at(-1) === s.lastPhraseKey)
    [bag[0], bag[bag.length - 1]] = [bag.at(-1), bag[0]];
  const chosen = bag.pop();
  s.phraseBags[key] = bag;
  s.lastPhraseKey = chosen;
  return pool.find((p) => p.key === chosen);
}

export function crownVariation(game, phrase) {
  const s = game.state,
    score = withBurstFinish(phrase, s.nextBurstFinish);
  // Pick one rolling body before checking posture conflicts and writing
  // the staff. Fixed snowballs paired with a blizzard stay snowballs.
  if (s.nextCrownRoll === 'orbit' || !score.embedded?.some((h) => h.crownRoll)) return score;
  const resolved = {
    ...score,
    embedded: score.embedded.map((h) => (h.crownRoll ? { ...h, kind: 'veil' } : h)),
  };
  if (score.mechanics) resolved.mechanics = score.mechanics.map((k) => (k === 'orbit' ? 'veil' : k));
  return resolved;
}

// Select an ordinary call and answer before committing a field. The
// boundary splits the player's sector, never a required ice route.
export function fieldPhrase(game, pool, preferred) {
  const s = game.state;
  const notes = pool.filter((p) => p.hits.length >= 2 && p.mechanics.every((k) => k === 'notes'));
  const options = notes.filter((p) => p.sourceId === preferred);
  if (!notes.length) return null;
  const first = game._drawPhrase(options.length ? options : notes, 'field:' + s.phase + ':lead');
  const cadence = (part) => part.hits.some((h) => h.crystalCadence);
  const partners = notes.filter((p) => p.sourceId !== first.sourceId && !(cadence(first) && cadence(p)));
  if (!partners.length) return null;
  const second = game._drawPhrase(partners, 'field:' + s.phase + ':answer');
  // Introduce three lines first, then vary the difficulty on the reprise.
  // Later phases open with the four-way division.
  const phases = getBoss(s.bossId).policy.field.arms,
    fieldArms = phases[s.phase - 1] ?? phases.at(-1);
  const arms = fieldArms[s.fieldUses % fieldArms.length];
  // Align the warning with an existing release when possible. No extra
  // bar is padded to the lifetime of the field.
  const at = first.hits.map((h) => h.at - h.travel).find((t) => t >= C.fieldTell && t <= 1250) ?? 950;
  const mark = { kind: 'electric', at, tellDuration: C.fieldTell, duration: C.fieldDuration, arms };
  const charged = {
    ...first,
    signature: true,
    mechanics: ['notes', 'electric'],
    embedded: [mark],
    lastAction: Math.max(at, first.lastAction),
  };
  // The boundary now lasts several volleys. Use a complete answer when
  // two short cells would leave the player waiting alone inside the field.
  // All these notes are committed before score pagination.
  const parts = [charged, second],
    optionsForScore = { id: first.sourceId, name: '전기', rest: PATTERNS[first.sourceId].rest };
  let def = composePhrase(parts, optionsForScore);
  const finish = at + C.fieldDuration;
  if (finish - def.hits.at(-1).at > 2450) {
    const fresh = notes.filter(
      (p) => p.key !== second.key && p.key !== first.key && !(parts.some(cadence) && cadence(p))
    );
    const invitations = fresh.filter((p) => p.hits.some((h) => h.parryable));
    const endings = invitations.length ? invitations : fresh;
    if (endings.length) parts.push(game._drawPhrase(endings, 'field:' + s.phase + ':close'));
    def = composePhrase(parts, optionsForScore);
  }
  // Share the available rests between cells, preserving the interval
  // inside each volley and leaving the last beat free for repositioning.
  const rest = Math.min(1050, Math.floor((finish - 620 - def.hits.at(-1).at) / (parts.length - 1)));
  if (rest > 0) def = composePhrase(parts, { ...optionsForScore, joinRest: rest });
  return { ...def, shortScore: true };
}

export function phraseDefinition(game, id, carried = [], seekers = []) {
  const s = game.state,
    b = getBoss(s.bossId),
    original = b.policy.alternateCasts ? game._crownVariation(PATTERNS[id]) : PATTERNS[id];
  if (s.patternId && original.joinIceTail) return joinGlacierPractice(original);
  if (s.patternId || b.tutorial || original.kind !== 'normal' || b.phaseModes[s.phase - 1] !== 'mix')
    return original;
  // This entrance keeps the complete 4→8 overture and its ice question.
  // The independent mixed tail stays in the catalog for later short cells;
  // it cannot impose a long empty wait after four successful ice returns.
  if (b.policy.iceOpeningPhase === s.phase && s.phaseCycle === 0) {
    const ice = original.embedded.find((h) => h.kind === 'pizza'),
      until = ice.at + ice.duration;
    return {
      ...original,
      hits: original.hits.filter((h) => h.at <= until),
      embedded: original.embedded.filter((h) => h.at <= until),
      shortScore: true,
    };
  }
  const catalogKey = `${b.id}:${s.phase}`;
  const catalog = catalogFor(b.id, s.phase);
  while (catalog.source) readPattern(catalog);
  const pool = catalog.cells
    .filter((p) => !s.lastHadLaserBurst || !p.structure.includes('laserBurst'))
    .map((p) => (b.policy.alternateCasts ? game._crownVariation(p) : p));
  if (b.policy.pulse) {
    const score = pulseScore(pool, id, s.phase, s.phaseCycle, b.policy.pulse, (cells, role) =>
      game._drawPhrase(cells, `${catalogKey}:${role}:${id}`)
    );
    if (score) {
      s.lastPhraseKey = score.parts.at(-1).key;
      return { ...score, shortScore: true };
    }
  }
  const lanceDebut = s.lastSpikesPhase !== s.phase;
  const fieldPolicy = b.policy.field;
  if (fieldPolicy) {
    if (s.fieldPhase !== s.phase) {
      s.fieldPhase = s.phase;
      s.fieldUses = 0;
      s.lastFieldCycle = -Infinity;
    }
    // Let the Crystal Bell play its lances before the long field, and
    // space out the reprise. A carried summon only postpones the draw.
    const next = s.phaseCycle + 1;
    const waitingForSpikes = lanceDebut && next <= fieldPolicy.waitForLances;
    if (
      !waitingForSpikes &&
      next >= fieldPolicy.firstCycle &&
      s.fieldUses < fieldPolicy.maxUses &&
      next - s.lastFieldCycle >= fieldPolicy.cycleGap &&
      !carried.length &&
      !seekers.length
    ) {
      const field = game._fieldPhrase(pool, id);
      if (field) return field;
    }
  }
  let source = pool.filter((p) => p.sourceId === id);
  // Prefer an existing lance cell after two Crystal draws without one.
  // The Crown only needs this preference until its first lance per phase.
  const lances = b.policy.lances;
  const wantSpikes =
    lances &&
    !seekers.length &&
    s.phaseCycle >= lances.after &&
    (lanceDebut || (lances.repeatAfter > 0 && s.cycle - s.lastCrystalSpikeCycle >= lances.repeatAfter));
  const hasSpikes = (part) => part.mechanics.includes('spikes');
  // Never replace a glacier with its own loose attacks. A fresh Crystal
  // phrase after a spike otherwise draws from the other available calls.
  const recentSpike = b.policy.separateCadence && s.lastCrystalSpikeCycle === s.cycle;
  if (recentSpike) {
    const alternate = source.filter((p) => !hasSpikes(p));
    if (alternate.length) source = alternate;
  }
  const preferLead = wantSpikes && source.some(hasSpikes);
  if (preferLead) source = source.filter(hasSpikes);
  // If the other source only has the forbidden growing flourish as its
  // signature, use a short single-beam cell here instead of losing the
  // crown's identity or repeating that same five-shot evasion immediately.
  if (
    s.lastHadLaserBurst &&
    !pool.some((p) => p.sourceId !== id && p.signature) &&
    source.some((p) => p.signature)
  )
    source = source.filter((p) => p.signature);
  if (!source.length) return original;
  const active = carried.filter((h) => h.endAt > s.time);
  if (active.length || seekers.length) {
    // Start with a short compatible call. If every cell in the draw needs
    // the field to be clear, exchange it for a ready source instead of
    // holding an empty bar until the previous summon expires.
    // An ice answer can leave both a seeker and a field on the
    // board. One ordinary voice is still free while they finish moving.
    const fits = (p) =>
      seekers.length
        ? p.mechanics.every((k) => k === 'notes')
        : active.every((h) => !p.mechanics.some((k) => conflictsWithSummon(h.kind, k)));
    const available = source.filter(fits);
    if (available.length) source = available;
    else {
      const alternate =
        pool.find((p) => fits(p) && p.sourceId === id) ??
        pool.find((p) => fits(p) && s.normalBag.includes(p.sourceId)) ??
        pool.find(fits);
      if (alternate) {
        const slot = s.normalBag.indexOf(alternate.sourceId);
        if (slot >= 0) s.normalBag[slot] = id;
        id = alternate.sourceId;
        source = pool.filter((p) => p.sourceId === id && fits(p));
      }
    }
    const quick = source.filter((p) => p.firstAction <= 800);
    if (quick.length) source = quick;
  }
  const lead = (choices) =>
    s.phaseCycle === 0
      ? choices[0]
      : game._drawPhrase(choices, `${catalogKey}:lead:${choices[0].sourceId}`);
  let first = lead(source);
  // Draw normally before applying the gap. Filtering a whole bag early
  // would discard even an unselected glacier for the rest of its shuffle.
  if (first.structure.includes('ice') && s.cycle - s.lastGlacierCycle < PHRASE_RULES.glacierGap) {
    const nonIce = (p) => !p.structure.includes('ice');
    let options = source.filter(nonIce);
    if (!options.length) {
      // The Crystal Bell's first glacier has no independent non-ice cell.
      const alternate =
        pool.find((p) => nonIce(p) && p.sourceId !== s.lastPatternId) ?? pool.find(nonIce);
      if (alternate) options = pool.filter((p) => p.sourceId === alternate.sourceId && nonIce(p));
    }
    if (options.length) {
      first = lead(options);
      id = first.sourceId;
    }
  }
  const parts = [first];
  // Ice owns a continuing field; a rally already owns its lead and answer.
  // Neither is stretched again merely to fill an arbitrary score length.
  if (!first.structural) {
    let partners = pool.filter((p) => p.sourceId !== first.sourceId && !p.structure.includes('ice'));
    if (!partners.length)
      partners = pool.filter((p) => p.key !== first.key && !p.structure.includes('ice'));
    // A second homing volley would have to wait for every old seeker to
    // leave. Prefer another response instead of padding a short combination.
    if (first.mechanics.includes('homing')) {
      const varied = partners.filter((p) => !p.mechanics.includes('homing'));
      if (varied.length) partners = varied;
    }
    const lingering = first.mechanics.filter(summoned);
    if (lingering.length || first.mechanics.includes('homing')) {
      const compatible = partners.filter(
        (p) =>
          !p.mechanics.includes('rally') &&
          !lingering.some((k) => p.mechanics.some((next) => conflictsWithSummon(k, next)))
      );
      if (compatible.length) partners = compatible;
    }
    if (b.policy.limitPartners) {
      // A wheel plus a laser after homing would be a fourth family while
      // the previous seeker is still reserved. Likewise a second wheel can
      // stall the whole reply for the remainder of a carried glacier.
      // Choose a compatible answer before publishing either bar.
      const chasing = first.mechanics.includes('homing');
      const fields = active.filter(
        (h) => h.endAt + C.soloClearance > s.time + first.lastAction + PHRASE_RULES.joinTail
      );
      if (chasing || fields.length) {
        const ready = partners.filter(
          (p) =>
            !p.mechanics.some(
              (k) => (chasing && summoned(k)) || fields.some((h) => conflictsWithSummon(h.kind, k))
            )
        );
        if (ready.length) partners = ready;
      }
    }
    if (b.policy.separateCadence) {
      // A full five-note cadence is a Crystal signature too. It offers two
      // answers without chaining another spike or duplicating the cadence.
      const cadence = (p) => p.structure.includes('crystalCadence');
      partners = partners.filter(
        (p) => !((recentSpike || hasSpikes(first)) && hasSpikes(p)) && !(cadence(first) && cadence(p))
      );
    }
    if (seekers.length) {
      // The lead uses notes only. Beside a seeker there is room for one
      // more family, unless the previous field is still present too. Pick a
      // playable answer now instead of delaying it for a worst-case exit.
      const available = partners.filter((p) => {
        if (active.length) return p.mechanics.every((k) => k === 'notes');
        const extra = p.mechanics.filter((k) => k !== 'notes' && k !== 'arc');
        return (
          extra.length <= 1 && extra.every((k) => k !== 'homing' && !conflictsWithSummon('homing', k))
        );
      });
      if (available.length) partners = available;
    }
    const signatures = partners.filter((p) => p.signature);
    if (!first.signature && signatures.length) partners = signatures;
    // A rolling snowball can rule out the only laser reply (a frost
    // wheel). Let that snowball continue into the next draw, without
    // forcing two opposing controls or filling time with unrelated notes.
    else if (b.policy.limitPartners && !first.signature && (lingering.length || preferLead))
      partners = [];
    if (wantSpikes && (first.signature || b.policy.separateCadence) && partners.some(hasSpikes))
      partners = partners.filter(hasSpikes);
    if (partners.length)
      parts.push(
        game._drawPhrase(
          partners,
          `${catalogKey}:answer:${first.sourceId}:${first.signature ? 'any' : 'signature'}`
        )
      );
  }
  s.lastPhraseKey = parts.at(-1).key;
  return {
    ...composePhrase(parts, { id, name: PATTERNS[id].name, rest: PATTERNS[id].rest }),
    shortScore: true,
  };
}
