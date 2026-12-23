/** 악보를 조준, 발사와 접촉 시각이 있는 실제 공격으로 변환한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { ROLLING_BODY_RULES, wrapAngle } from '../motion.js';
import { prepareScoreBars } from '../note-score.js';
import { ELECTRIC_REACH, ELECTRIC_HALF_WIDTH } from '../static-field.js';

export function makeHazard(game, kind, contactAt, details = {}, mirror = 1) {
  if (kind === 'electric') {
    const arms = details.arms === 4 ? 4 : 3;
    details = {
      tellDuration: C.fieldTell,
      duration: C.fieldDuration,
      ...details,
      arms,
      angularSpeed: 0,
      startOffset: Math.PI / arms,
      innerRadius: 0,
      outerRadius: ELECTRIC_REACH,
      beamHalfWidth: ELECTRIC_HALF_WIDTH,
    };
  }
  const s = game.state,
    [defaultTell, defaultDuration] = getBoss(s.bossId).specialTiming[kind] || [1000, 3000],
    tellDuration = details.tellDuration ?? details.windup ?? defaultTell,
    duration = details.duration ?? defaultDuration,
    direction = (details.direction || 1) * mirror,
    slices = details.slices === 4 ? 4 : 3,
    anchorOffset = (details.anchorOffset || 0) * mirror;
  // Standalone practice uses the same phase profile as authored spells.
  // Explicit flat counts (the eight-arm finale) remain independent.
  const phaseArms =
    kind === 'spikes' && (details.phaseArms || details.arms == null)
      ? (getBoss(s.bossId).crystalArms ?? details.phaseArms ?? C.crystalArms)
      : details.phaseArms;
  return {
    id: ++game.objectId,
    kind,
    partIndex: details.partIndex,
    partKey: details.partKey,
    finale: !!details.finale,
    sequenceIndex: details.sequenceIndex ?? 0,
    burstIndex: details.burstIndex,
    frostQuestions: !!details.frostQuestions,
    fixedAimAngle: details.fixedAimAngle,
    baseRadius: details.baseRadius ?? 1.5,
    baseHalfWidth: details.baseHalfWidth ?? C.crystalHalfWidth,
    tipStartRadius: details.tipStartRadius ?? 1.12,
    tipEndRadius: details.tipEndRadius ?? C.crystalStopRadius,
    thrustDuration: 0,
    retractDuration: 0,
    cueAt: contactAt - tellDuration,
    contactAt,
    endAt: contactAt + duration,
    dangerEndAt: contactAt + (kind === 'ring' ? Math.min(duration, C.ringDangerDuration) : duration),
    tellDuration,
    duration,
    anchorOffset: (details.anchorOffset || 0) * mirror,
    aimAngle: wrapAngle(
      s.angle +
        (kind === 'bridge' ? (details.offset || 0) * mirror : (details.anchorOffset || 0) * mirror)
    ),
    direction,
    slices,
    // Ordinary rolling bodies begin a fixed distance before the cue-time
    // player. Cancelling the authored anchor prevents a far-side spawn from
    // reversing without ever crossing that player. Tutorial offsets are exact.
    startOffset:
      details.startOffset !== undefined
        ? details.startOffset * mirror
        : kind === 'pizza'
          ? -Math.PI / slices
          : ['bridge', 'echo', 'laser', 'spikes'].includes(kind)
            ? 0
            : -anchorOffset - direction * (details.approachDistance ?? 0.78),
    angularSpeed:
      details.angularSpeed ??
      (kind === 'echo' ? 0 : kind === 'pizza' ? 0.3 : kind === 'laser' ? 0.38 : 1.15),
    radius:
      details.radius ??
      (kind === 'bridge' ? C.normalRadius : kind === 'orbit' ? ROLLING_BODY_RULES.frostCenter : 1),
    bodyRadius: kind === 'orbit' ? (details.bodyRadius ?? ROLLING_BODY_RULES.frostRadius) : undefined,
    radialHalfWidth: details.radialHalfWidth ?? (['echo', 'spikes'].includes(kind) ? 0.065 : 0.045),
    innerRadius:
      details.innerRadius ??
      (kind === 'pizza'
        ? 0.18
        : kind === 'laser'
          ? 0.2
          : kind === 'spikes'
            ? 0.935
            : kind === 'veil'
              ? 0.655
              : 0.7),
    outerRadius:
      details.outerRadius ??
      (kind === 'pizza' ? 1.075 : kind === 'laser' ? 1.16 : kind === 'spikes' ? 1.065 : 0.945),
    angularHalfWidth:
      details.angularHalfWidth ??
      (kind === 'pizza' ? Math.PI / 8 : kind === 'orbit' ? 0.105 : kind === 'spikes' ? 0.12 : 0.18),
    arms: Math.max(1, Math.min(8, phaseArms?.[s.phase - 1] ?? details.arms ?? 1)),
    beamHalfWidth: details.beamHalfWidth ?? 0.03,
    mode: details.mode ?? (kind === 'spikes' ? 'thrust' : kind === 'laser' ? 'pulse' : null),
    trackDuringCharge: ['laser', 'spikes'].includes(kind) && details.trackDuringCharge !== false,
    lockAt: ['laser', 'spikes'].includes(kind)
      ? contactAt - Math.max(200, details.lockLead ?? (kind === 'spikes' ? 650 : 300))
      : null,
    aimLocked: !['laser', 'spikes'].includes(kind),
    lockSent: false,
    trackedAngle: null,
    trackedAt: null,
    trackedVelocity: 0,
    reverseAt:
      getBoss(s.bossId).policy.reverseHazards && Number.isFinite(details.reverseAt)
        ? Math.max(0, details.reverseAt)
        : null,
    reverseTell: details.reverseTell ?? 300,
    reversePause: details.reversePause ?? 140,
    reverseSpeedScale: details.reverseSpeedScale ?? 1.12,
    turnCueSent: false,
    turnSent: false,
    brokenSlices: [],
    frozenAt: null,
    frozenAngle: null,
    lastFractureAt: null,
    announced: false,
    flashIndex: 0,
    holding: false,
    failed: false,
    checked: false,
    dodged: false,
    finished: false,
    hit: false,
    pendingUntil: 0,
    wasTouching: false,
    responded: false,
  };
}

export function addEchoHazards(game, e, g) {
  if (!Number.isFinite(g.echoAfter) || g.echoAfter <= 0) return;
  for (const p of game.state.projectiles.filter((p) => p.groupId === g.id)) {
    const h = game._makeHazard(
      'echo',
      g.contactAt + g.echoAfter,
      { tellDuration: g.echoAfter, duration: 110, partIndex: g.partIndex, partKey: g.partKey },
      e.mirror
    );
    // Let the generous late parry settle before announcing its residue. A
    // successful contact must not play a spurious new danger cue in the same frame.
    const grace = g.parryable ? Math.min(g.echoAfter / 3, game.state.tuning.lateParryWindow + 5) : 0;
    h.cueAt += grace;
    h.tellDuration -= grace;
    h.sourceGroupId = g.id;
    h.sourceProjectileId = p.id;
    h.sourceOffset = p.offset;
    h.aimAngle = p.angle;
    e.hazards.push(h);
  }
}

export function makeNoteGroup(game, h, index, startedAt, mirror) {
  const s = game.state,
    dynamic = ['track', 'invite', 'route'].includes(h.target),
    lead = ['invite', 'route'].includes(h.target) ? C.inviteLock : C.trackLock,
    initialAngle = Number.isFinite(h.fixedAimAngle)
      ? wrapAngle(h.fixedAimAngle)
      : wrapAngle(s.angle + h.offset * mirror);
  return {
    ...h,
    offset: h.offset * mirror,
    curve: h.curve * mirror,
    pairCurve: h.pairCurve || 0,
    chordSkew: (h.chordSkew ?? 0.84) * mirror,
    orbitSpeed: (h.orbitSpeed ?? 0.9) * mirror,
    turnDirection: (h.turnDirection || Math.sign(h.curve) || 1) * mirror,
    id: ++game.objectId,
    index,
    rallyRound: h.rally ? 1 : 0,
    lockAt: dynamic ? Math.max(startedAt, startedAt + h.at - h.travel - lead) : startedAt,
    launchAt: startedAt + h.at - h.travel,
    contactAt: startedAt + h.at,
    routeAngle: initialAngle,
    aimAngle: initialAngle,
    locked: !dynamic,
    intercept: !!h.parryable && Math.abs(h.offset) > 0.24,
    result: 'pending',
    launched: false,
  };
}

export function beginPattern(game, carried = [], seekers = []) {
  const s = game.state;
  if (s.status !== 'playing' || s.time < s.breakUntil) return;
  const def = game._phraseDefinition(game._nextPattern(), carried, seekers),
    id = def.id,
    boss = getBoss(s.bossId);
  const continuing = seekers.length
    ? s.projectiles.filter((p) => !p.removed && !p.returned && seekers.some((g) => g.id === p.groupId))
    : [];
  s.cycle++;
  s.phaseCycle++;
  s.lastPatternId = id;
  s.projectiles = s.projectiles.filter((p) => p.returned && s.time < p.returnAt + 400);
  if (s.patternId) {
    s.influence = 0;
    s.settled = 0;
    s.idle = 0;
    s.echoUntil = 0;
    s.strain = 0;
    s.tuningPressure = 0;
    game._stopTune('practice');
  }
  if (def.kind === 'normal') {
    s.normalSinceSpecial++;
    s.normalSelections++;
  } else {
    s.normalSinceSpecial = 0;
    s.specialCycleIndex++;
  }
  s.stats.seen[id] = (s.stats.seen[id] || 0) + 1;
  const mirror = game._random() < 0.5 ? -1 : 1,
    e = {
      ...def,
      mirror,
      startedAt: s.time,
      aimAngle: s.angle,
      stage: 'tell',
      groups: [],
      hazards: [],
      resonators: [],
      scoreExtras: s.bitSources.filter((q) => !q.cancelled && (!q.fired || s.time - q.fireAt < 400)),
      opening: false,
      openingAnnounced: false,
    };
  if (def.kind === 'normal') {
    e.groups = def.hits.map((h, i) => game._makeNoteGroup(h, i, s.time, mirror));
    for (const g of e.groups) game._spawnProjectiles(g);
    e.hazards = (def.embedded || [])
      .filter((h) => s.phase >= (h.minPhase ?? 1))
      .map((h) => game._makeHazard(h.kind, s.time + h.at, h, mirror));
    let previousLaser = null;
    for (const h of e.hazards
      .filter((h) => h.kind === 'laser')
      .sort((a, b) => a.contactAt - b.contactAt)) {
      h.sequenceIndex =
        previousLaser && h.contactAt - previousLaser.contactAt <= 1800
          ? previousLaser.sequenceIndex + 1
          : 0;
      previousLaser = h;
    }
    for (const g of e.groups)
      if (g.target === 'hazardGap') {
        const h = e.hazards.find(
          (h) => h.kind === 'pizza' && Math.abs(h.contactAt - (e.startedAt + g.hazardAt)) < 1e-7
        );
        if (!h) throw new Error(`Missing rotating gap for ${id}`);
        g.hazardId = h.id;
        g.lockAt = h.cueAt;
        g.locked = false;
        g.intercept = true;
        for (const p of s.projectiles) if (p.groupId === g.id) p.intercept = true;
      }
    for (const g of e.groups) game._addEchoHazards(e, g);
  } else {
    const [tell] = boss.specialTiming[def.kind] || [1000],
      details = def.kind === 'pizza' ? { ...def, ...boss.policy.practiceIce } : def;
    e.hazards = [game._makeHazard(def.kind, s.time + 200 + tell, details, mirror)];
  }
  game._scheduleFairEncounter(e);
  game._alignPhraseParts(e);
  game._honorExteriorPromises(e, carried, seekers);
  game._prepareScore(e);
  if (e.shortScore) {
    game._reserveScore(e, carried, seekers);
    prepareScoreBars(e);
  }
  e.firstContactAt = Math.min(...e.groups.map((g) => g.contactAt), ...e.hazards.map((h) => h.contactAt));
  // Count only a new cast. An already moving field keeps its original
  // cycle through bar changes, and phase transitions keep the same gap.
  if (e.hazards.some((h) => h.kind === 'pizza')) s.lastGlacierCycle = s.cycle;
  if (e.hazards.some((h) => h.kind === 'electric')) {
    s.fieldUses++;
    s.lastFieldCycle = s.phaseCycle;
  }
  for (const h of carried) e.hazards.push({ ...h, carried: true });
  for (const g of seekers) e.groups.push({ ...g, carried: true });
  s.projectiles.push(...continuing);
  e.hazard = e.hazards.length === 1 ? e.hazards[0] : null;
  // Use a seeded first ending, then alternate only after committing a
  // burst. Unrelated calls and the four-arm finale never advance this pair.
  const finish = def.embedded?.find((h) => h.burstFinish);
  if (finish) s.nextBurstFinish = finish.kind === 'area' ? 'ring' : 'area';
  // Advance only on a committed cast. A carried summon or an unselected
  // candidate cannot change the next 4–8 accompaniment.
  if (def.embedded?.some((h) => h.crownRoll))
    s.nextCrownRoll = s.nextCrownRoll === 'orbit' ? 'veil' : 'orbit';
  if (e.hazards.some((h) => h.kind === 'spikes')) {
    s.lastSpikesPhase = s.phase;
    if (boss.policy.lances?.repeatAfter > 0) s.lastCrystalSpikeCycle = s.cycle;
  }
  s.encounter = e;
  s.lastHadLaserBurst = e.hazards.some((h) => Number.isFinite(h.burstIndex));
  game._emit('tell', {
    patternId: id,
    shape: def.cue.shape,
    kind: def.kind,
    marks: def.cue.marks,
    cue: def.cue,
  });
  game._feedback(def.name, 'info', 1000);
}
