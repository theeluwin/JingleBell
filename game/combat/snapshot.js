/** 시뮬레이션에서 화면과 음향에 필요한 현재 프레임을 만든다. */
import { CONFIG as C, PICKUP_RULES, PATTERNS, getBoss } from '../data.js';
import {
  ROLLING_BODY_RULES,
  clamp,
  wrapAngle,
  sampleProjectile,
  projectilePoint,
  sampleHazard,
  playerGeometry,
  chordGeometry,
  noteRadius,
} from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { tutorialView, tutorialBreakPose } from '../tutorial.js';
import { noteScore } from '../note-score.js';
import { projectileLanes, projectileOffsets } from './geometry.js';
import { hiddenAim, aimAt, targetAt, arcAt } from './telegraphs.js';
import { CRYSTAL_RELEASE_ALPHA } from './limits.js';

export function hazardView(game, h, now = game.state.time) {
  // Keep the rigid lance and its base together and clearly visible while dangerous.
  const release =
    h.kind === 'spikes'
      ? now >= h.endAt
        ? 0
        : CRYSTAL_RELEASE_ALPHA + (1 - CRYSTAL_RELEASE_ALPHA) * clamp((h.endAt - now) / C.crystalFade)
      : clamp((h.endAt + 160 - now) / 160);
  return {
    id: h.id,
    kind: h.kind,
    cueAt: h.cueAt,
    visualAlpha: clamp((now - h.cueAt) / 100) * release,
    visualOnly: now > h.endAt,
    finale: !!h.finale,
    sequenceIndex: h.sequenceIndex,
    mode: h.mode,
    locked: !!h.aimLocked,
    lockAt: h.lockAt,
    lockProgress: ['laser', 'spikes'].includes(h.kind)
      ? clamp((now - h.lockAt) / (h.contactAt - h.lockAt))
      : 0,
    phase: now < h.contactAt ? 'tell' : now <= h.endAt ? 'active' : 'recoil',
    flash: Math.max(
      0,
      1 - Math.abs(now - h.cueAt - h.tellDuration * 0.23) / 80,
      1 - Math.abs(now - h.cueAt - h.tellDuration * 0.55) / 80
    ),
    progress: clamp((now - h.cueAt) / h.tellDuration),
    angle: h.aimAngle,
    width: 0.075,
    holdProgress: clamp((now - h.contactAt) / h.duration),
    contactAt: h.contactAt,
    endAt: h.endAt,
    dangerEndAt: h.dangerEndAt,
    visualEndAt: h.visualEndAt,
    held: h.holding,
    pending: !!h.pendingUntil,
    tellDuration: h.tellDuration,
    frozen: h.frozenAt != null,
    frozenAt: h.frozenAt,
    frozenAngle: h.frozenAngle,
    fractureProgress: h.lastFractureAt == null ? 0 : clamp((now - h.lastFractureAt) / 600),
    coreRadius: h.kind === 'pizza' ? 0.48 : 0,
    coreHalfWidth: h.kind === 'pizza' ? 0.025 : 0,
    ...sampleHazard(h, now),
  };
}

export function getView(game) {
  const s = game.state,
    now = s.time,
    g = s.guard,
    pg = playerGeometry(s),
    e = s.encounter,
    c = s.channel,
    b = getBoss(s.bossId),
    held = game._pressureHeld();
  const mode =
    now < s.stunUntil
      ? 'stunned'
      : held
        ? 'pressure'
        : s.jumpStartedAt !== null
          ? 'jump'
          : s.hideProgress >= 1
            ? 'hidden'
            : s.hideProgress > 0
              ? s.hideIntent
                ? 'retracting'
                : 'rising'
              : 'standing';
  const hazards = (e?.hazards || [])
      .filter(
        (h) =>
          !h.cancelled &&
          h.announced &&
          h.fieldAngles?.length !== 0 &&
          now < h.endAt + (h.kind === 'spikes' ? 0 : 250)
      )
      .map((h) => game._hazardView(h)),
    hazard = hazards.find((h) => h.phase !== 'recoil') || hazards[0] || null;
  const elementalTrails = s.elementalTrails
    .filter((h) => now >= h.dangerEndAt && now < h.visualEndAt)
    .map((h) => ({ ...h, phase: 'afterglow', visualOnly: true }));
  // A group can have both an aim and a live parry target. Scan it once,
  // emitting only the currently visible previews in authored lane order.
  const arcTells = [],
    aims = [],
    targets = [];
  if (e)
    for (const h of e.groups) {
      if (h.cleared) continue;
      const arc = h.visual === 'soundArc',
        cueAt = arcAt(h);
      if (arc && now >= cueAt && now < h.launchAt) {
        const base = h.locked ? h.aimAngle : wrapAngle(s.angle + h.offset),
          lanes = projectileLanes(h);
        for (let i = 0; i < lanes.length; i++) {
          const angle = wrapAngle(base + lanes[i].offset);
          // Charging starts just outside the bell. The live shot starts at .18.
          arcTells.push({
            id: `arc:${h.id}:${i}`,
            groupId: h.id,
            angle,
            halfAngle: h.arcHalfAngle,
            sourceRadius: 0.18,
            radius: 0.46,
            innerRadius: 0.46 - (h.radius || C.bulletRadius),
            outerRadius: 0.46 + (h.radius || C.bulletRadius),
            progress: clamp((now - cueAt) / Math.max(1, h.launchAt - cueAt)),
            locked: h.locked,
            cueAt,
            launchAt: h.launchAt,
            contactAt: h.contactAt,
            weight: h.weight ?? 1,
            parryable: !!h.parryable,
          });
        }
      }
      if (hiddenAim(h)) continue;
      if (!arc && now < h.launchAt && now >= aimAt(h)) {
        const base = h.locked ? h.aimAngle : wrapAngle(s.angle + h.offset);
        const lanes =
          h.layout === 'radial' || h.layout === 'spokes' || h.style === 'split'
            ? projectileOffsets(h)
            : [0];
        for (let i = 0; i < lanes.length; i++) {
          const angle = wrapAngle(base + lanes[i]);
          aims.push({
            id: `${h.id}:${i}`,
            style: h.style,
            homing: h.style === 'homing',
            visual: h.visual,
            halfWidth: h.halfWidth || 0,
            arcHalfAngle: h.arcHalfAngle || 0,
            angle,
            chord: h.style === 'chord' ? chordGeometry({ ...h, angle, radius: noteRadius(h) }) : null,
            locked: h.locked,
            full: false,
            parryable: h.parryable,
            incoming: !!h.incoming,
            sourceRadius: h.sourceRadius,
            rally: !!h.rally,
            rallyRound: h.rallyRound,
            gapHalfWidth: h.gapHalfWidth || 0,
            progress: clamp((now - (h.launchAt - C.aimLead)) / C.aimLead),
          });
        }
      }
      if (!(h.parryable && now < h.endAt && now >= targetAt(h))) continue;
      for (const p of s.projectiles) {
        if (p.groupId !== h.id || p.removed || p.returned) continue;
        const chord = p.style === 'chord' ? chordGeometry(p) : null;
        if (chord && now > chord.outerExitAt) continue;
        const position =
          chord || h.style === 'homing' || (h.style === 'orbit' && now >= h.contactAt)
            ? projectilePoint(p, p.pendingAt ?? now)
            : null;
        const inFlightAngle = position ? Math.atan2(position.y, position.x) : p.angle;
        const angle = chord
          ? now < p.contactAt
            ? chord.entry.angle
            : now < chord.innerEntryAt
              ? inFlightAngle
              : now < chord.exitAt
                ? chord.exit.angle
                : inFlightAngle
          : inFlightAngle;
        targets.push({
          id: p.id,
          groupId: h.id,
          angle,
          chord,
          style: p.style,
          homing: p.style === 'homing',
          visual: p.visual,
          active: h.launched,
          intercept: h.intercept,
          incoming: !!h.incoming,
          sourceRadius: h.sourceRadius,
          rally: !!h.rally,
          rallyRound: h.rallyRound,
        });
      }
    }
  // A long score already owns future lanes. Do not synthesize their
  // poses before launch or after retirement. Keep the pending-contact
  // pose frozen and the moving target angle independent of that freeze.
  const projectiles = [];
  for (const list of [s.projectiles, s.bitProjectiles])
    for (const p of list) {
      const pending = p.pendingAt != null && !p.returned,
        at = pending ? p.pendingAt : now;
      if (!p.returned && (p.removed || at < p.launchAt || at >= p.endAt)) continue;
      const pose = sampleProjectile(p, at);
      if (!(pose.alpha > 0 || pose.active)) continue;
      let targetAngle = p.angle;
      if (p.style === 'homing') {
        if (pending) {
          const current = projectilePoint(p, now);
          targetAngle = Math.atan2(current.y, current.x);
        } else targetAngle = pose.angle;
      }
      projectiles.push({
        id: p.id,
        groupId: p.groupId,
        space: p.space || 'world',
        tailless: !!p.tailless,
        finalNote: !!p.finalNote,
        layout: p.layout,
        style: p.style,
        curve: p.curve || 0,
        visual: p.visual,
        chord: p.style === 'chord' ? chordGeometry(p) : null,
        returned: p.returned,
        parryable: p.parryable,
        intercept: p.intercept,
        incoming: !!p.incoming,
        sourceRadius: p.sourceRadius,
        launchAt: p.launchAt,
        contactAt: p.contactAt,
        orbitSpeed: p.orbitSpeed,
        orbitDuration: p.orbitDuration,
        rally: !!p.rally,
        rallyRound: p.rallyRound,
        rallyRounds: p.rallyRounds,
        targetAngle,
        pending,
        ...pose,
      });
    }
  const resonators = (e?.resonators || [])
    .filter((n) => now >= n.availableAt && now < n.endAt && (!n.broken || now - n.hitAt < 420))
    .map((n) => {
      const h = e.hazards.find((h) => h.id === n.hazardId),
        pose = hazards.find((q) => q.id === h.id) ?? sampleHazard(h, now);
      const angle = wrapAngle(pose.currentAngle + (n.sliceIndex * Math.PI * 2) / h.slices);
      return {
        id: n.id,
        x: n.x,
        y: n.y,
        radius: n.radius,
        angle: n.angle,
        hazardId: n.hazardId,
        sliceIndex: n.sliceIndex,
        linkX: Math.cos(angle) * 0.32,
        linkY: Math.sin(angle) * 0.32,
        active: !n.broken,
        broken: n.broken,
        hitProgress: n.broken ? clamp((now - n.hitAt) / 420) : 0,
      };
    });
  const progress = clamp(s.influence / game._phaseTarget()),
    settled = clamp(s.settled / game._phaseTarget()),
    intensity = game._channelIntensity(c),
    boost = !!(c?.stage === 'channel' && c.boost && now < c.boostUntil),
    warmup =
      c?.stage === 'warmup'
        ? clamp((now - c.visualStartedAt) / Math.max(1, c.connectAt - c.visualStartedAt))
        : 0;
  const transitionDuration = s.phaseTransitionDuration || C.phaseTransition,
    transitionProgress = s.phaseTransitionUntil
      ? clamp(1 - (s.phaseTransitionUntil - now) / transitionDuration)
      : 0,
    breaking = now < s.breakUntil,
    breakRemaining = Math.max(0, s.breakUntil - now);
  const outsidePractice =
    !!s.patternId &&
    (PATTERNS[s.patternId]?.horizon || PATTERNS[s.patternId]?.hits?.some((h) => h.incoming));
  // Constant framing for stages with wheels, including the instant before a summon.
  const homeExtent = b.policy.wideArena
    ? Math.max(1.195, ROLLING_BODY_RULES.frostCenter + ROLLING_BODY_RULES.frostRadius + 0.035)
    : 1.195;
  const horizonOpening = b.bits?.phase === s.phase + 1 && !!s.phaseTransitionUntil,
    openingProgress = clamp((transitionProgress - 0.18) / 0.64),
    outsideAwakened = outsidePractice || (!!b.bits && s.phase >= b.bits.phase),
    arenaZoom = outsideAwakened
      ? 1
      : horizonOpening
        ? openingProgress * openingProgress * (3 - 2 * openingProgress)
        : 0;
  const player = {
    angle: s.angle,
    radius: pg.radius,
    hitRadius: pg.hitRadius,
    moveIntent: s.moveIntent,
    moving: s.moving,
    shockRemaining: clamp((s.shockUntil - now) / s.shockDuration),
    moveLocked: now < s.shockUntil || now < s.stunUntil || now < s.moveUntil || now < s.plantUntil,
    life: s.life,
    maxLife: C.life,
    mode,
    stunRemaining: clamp((s.stunUntil - now) / Math.max(1, s.tuning.hurtStun)),
    latePending: !!(
      s.projectiles.some((p) => !p.removed && !p.returned && p.pendingContact) ||
      e?.hazards.some((h) => h.pendingUntil)
    ),
    jumpProgress: pg.jumpProgress,
    shortcut: !!s.shortcut,
    shortcutProgress: pg.shortcutProgress || 0,
    hideProgress: s.hideProgress,
    parryActive: game._canParry(),
    parryHeld: g.held,
    parryReady:
      now >= g.readyAt && !g.held && ['standing', 'jump'].includes(mode) && game._standingForParry(),
    parryCooldown: clamp((g.readyAt - now) / s.tuning.parryRecovery),
    holdProgress: held ? clamp((now - held.contactAt) / held.duration) : 0,
    needsResumeHold: s.needsResumeHold,
    needsResumeHide: s.needsResumeHide,
    actionHeld: s.actionHeld,
    tuneHeld: s.tuneHeld,
    tune: {
      stage: c?.stage || 'idle',
      progress: c?.stage === 'warmup' ? warmup : intensity,
      intensity,
      boost: boost || !!(c?.stage === 'warmup' && c.boost),
    },
    echo: s.echoUntil > now,
    echoRemaining: clamp((s.echoUntil - now) / C.echoDuration),
    chain: s.chain,
    shot: null,
  };
  return {
    status: s.status,
    time: now,
    practice: s.practice,
    speed: s.speed,
    patternId: s.patternId,
    bossId: s.bossId,
    seed: s.seed,
    tuning: { ...s.tuning },
    cameraAngle: game._cameraAngle(),
    arenaExtent: homeExtent + arenaZoom * (1.5 - homeExtent),
    hitStop: s.hitStopRemaining > 0,
    tutorial: tutorialView(game),
    finale: game._finaleView(),
    boss: {
      id: b.id,
      finale: game._finaleView(),
      tutorial: !!b.tutorial,
      pressureBreak: !!b.pressureBreak,
      tuningPressure: s.tuningPressure,
      breakQuality: s.breakQuality,
      target: game._phaseTarget(),
      completing: s.status === 'finishing',
      completed: s.status === 'won',
      completionProgress:
        s.status === 'won'
          ? 1
          : s.status === 'finishing'
            ? clamp((now - s.completionStartedAt) / C.completionDuration)
            : 0,
      completionDuration: C.completionDuration,
      name: b.name,
      description: b.description,
      difficulty: b.difficulty,
      bellType: b.bellType,
      phase: s.phase,
      nextPhase: s.phaseTransitionUntil ? s.phase + 1 : s.phase,
      phaseCount: b.phaseCount || C.phaseCount,
      breaking,
      breakProgress: breaking
        ? tutorialBreakPose(s, clamp((now - s.breakStartedAt) / (s.breakUntil - s.breakStartedAt)))
        : 0,
      breakRemaining,
      breakStrain: s.strain,
      breakThreshold: game._breakThreshold(),
      breakReady: s.strain >= game._breakThreshold(),
      ...game._breakForecast(),
      opening: breaking,
      openingProgressRemaining: breaking ? breakRemaining / (s.breakUntil - s.breakStartedAt) : 0,
      openingMultiplier: breaking ? s.breakMultiplier : 1,
      progress,
      settled,
      lessonReset: s.lesson?.step === 'reset',
      influenceRadius: progress,
      coreRadius: settled,
      decaying:
        s.influence > s.settled &&
        s.idle > C.decayDelay &&
        c?.stage !== 'channel' &&
        !game._forcedWindow() &&
        !s.phaseTransitionUntil,
      transitioning: !!s.phaseTransitionUntil,
      transitionDuration,
      transitionProgress,
      horizonOpening,
      outsideAwakened,
      hitFlash: clamp((s.hitFlashUntil - now) / 120),
    },
    player: {
      ...player,
      itemPower: {
        active: s.itemPowerUntil > now,
        remaining: Math.max(0, s.itemPowerUntil - now),
        duration: PICKUP_RULES.powerDuration,
        progress: clamp((s.itemPowerUntil - now) / PICKUP_RULES.powerDuration),
        multiplier: PICKUP_RULES.powerMultiplier,
      },
    },
    players: playerBodies(s).map((body) => ({
      ...player,
      ...body,
      itemPower: {
        active: s.itemPowerUntil > now,
        remaining: Math.max(0, s.itemPowerUntil - now),
        duration: PICKUP_RULES.powerDuration,
        progress: clamp((s.itemPowerUntil - now) / PICKUP_RULES.powerDuration),
        multiplier: PICKUP_RULES.powerMultiplier,
      },
      parryActive: game._canParry(body),
    })),
    pickups: s.pickups.map((item) => ({ ...item, age: Math.max(0, now - item.spawnedAt) })),
    pickupGhosts: s.pickupGhosts
      .filter((item) => now - item.retiredAt < 120)
      .map((item) => ({
        ...item,
        age: Math.max(0, now - item.spawnedAt),
        alpha: clamp((item.retiredAt - item.spawnedAt) / 300) * clamp(1 - (now - item.retiredAt) / 120),
      })),
    bitSources: s.bitSources.map((q) => ({
      id: q.id,
      space: q.space || 'world',
      x: q.x,
      y: q.y,
      side: q.side,
      targetX: q.targetX,
      targetY: q.targetY,
      locked: !!q.lockedPath,
      charge: clamp((now - q.startedAt) / q.warning),
      fireAge: q.fired ? now - q.fireAt : null,
      visible: !q.cancelled,
    })),

    beam: {
      active: c?.stage === 'channel',
      angle: s.angle,
      intensity,
      boost: boost || !!(c?.stage === 'warmup' && c.boost),
      warmup,
    },
    encounter: e
      ? {
          id: e.id,
          name: e.name,
          kind: e.kind,
          mirror: e.mirror,
          elapsed: now - e.startedAt,
          tell: e.tell,
          cue: e.cue,
          aimAngle: e.aimAngle,
          startedAt: e.startedAt,
          firstContactAt: e.firstContactAt,
          stage: e.stage,
          restProgress: clamp((now - e.attackEndAt) / (e.endAt - e.attackEndAt)),
        }
      : null,
    noteScore: noteScore(s.finale?.stage === 'sweep' ? null : e, now, {
      breakStartedAt: s.breakStartedAt,
      breakUntil: s.breakUntil,
    }),
    elementalTrails,
    arcTells,
    aims,
    targets,
    projectiles,
    projectileGhosts: s.projectileGhosts
      .filter((p) => now - p.retiredAt < 120)
      .map((p) => ({ ...p, alpha: p.alpha * clamp(1 - (now - p.retiredAt) / 120) })),
    hazardGhosts: s.hazardGhosts
      .filter((h) => now - h.retiredAt < 160)
      .map((h) => ({ ...h, visualAlpha: h.visualAlpha * clamp(1 - (now - h.retiredAt) / 160) })),
    resonators,
    shots: [],
    hazard,
    hazards,
    effects: s.effects.slice(),
    feedback: { ...s.feedback },
    stats: { ...s.stats, seen: { ...s.stats.seen } },
    lastFailure: s.lastFailure,
  };
}
