/** 공명 반환, 빈틈 개방, 연속 반발의 보상을 처리한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { clamp, sampleProjectile, sampleHazard } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { retain, activeReturn, onStage } from './lifetime.js';
import { polar } from './geometry.js';
import { LOCAL_PARRY_FOLLOW_THROUGH } from './limits.js';
import { FINALE_RULES } from './finale-rules.js';

export function resonanceReward(game, amount) {
  const s = game.state;
  s.echoUntil = s.time + C.echoDuration;
  s.lastResonanceAt = s.time;
  s.chain = Math.min(8, s.chain + 1);
  s.stats.maxChain = Math.max(s.stats.maxChain, s.chain);
  if (s.actionHeld && ['intent', 'warmup'].includes(s.channel?.stage)) {
    const c = s.channel;
    c.boost = true;
    c.startedAt = s.time;
    c.visualStartedAt = Math.max(s.time, c.intentUntil);
    c.connectAt = Math.max(s.time, c.intentUntil) + C.echoWarmup;
    c.reservedUntil = s.echoUntil;
    if (c.stage === 'warmup')
      game._emit('tuneStart', { angle: s.angle, boost: true, itemPower: s.time < s.itemPowerUntil });
  }
  game._gain(amount * (getBoss(s.bossId).resonanceScale ?? 1) * game._parryRewardScale(), 'resonance');
}

export function breakThreshold(game) {
  return getBoss(game.state.bossId).breakThreshold ?? 3;
}

export function cancelHazardTelegraphs(game, reason) {
  const s = game.state;
  s.shockUntil = 0;
  // A released material can dissipate through a break, but never restart its
  // old attack later. These records are display-only and own no contact state.
  for (const h of s.elementalTrails) {
    h.dangerEndAt = Math.min(h.dangerEndAt, s.time);
    h.visualEndAt = Math.min(h.visualEndAt, s.time + 360);
  }
  for (const h of s.encounter?.hazards || []) {
    if (
      h.announced &&
      h.checked &&
      !h.cancelled &&
      s.time <= h.endAt &&
      !['area', 'ring'].includes(h.kind) &&
      !(h.finished && h.kind === 'spikes')
    )
      s.hazardGhosts.push({
        ...game._hazardView(h),
        visualOnly: true,
        cancelledGhost: true,
        retiredAt: s.time,
      });
    if (!h.announced || h.checked || h.cancelled) continue;
    const q = sampleHazard(h, s.time),
      point = polar(q.centerRadius, q.currentAngle);
    h.cancelled = true;
    h.finished = true;
    game._emit('hazardCancel', {
      kind: h.kind,
      hazardId: h.id,
      reason,
      duration: 360,
      angle: q.currentAngle,
      x: point.x,
      y: point.y,
      bodyRadius: q.bodyRadius,
      innerRadius: q.innerRadius,
      outerRadius: q.outerRadius,
      sectors: q.sectors,
      direction: q.direction,
    });
  }
}

export function tryBreak(game, impact) {
  const s = game.state,
    e = s.encounter;
  if (
    s.status !== 'playing' ||
    s.finale ||
    s.phaseTransitionUntil ||
    !e ||
    s.time < s.breakUntil ||
    s.strain < game._breakThreshold()
  )
    return false;
  // A rally is a causal conversation. Finish its pending reply before taking
  // the earned opening; an optional first ball is not an active conversation.
  if (e.groups.some((g) => g.rallyRound > 1 && g.result === 'pending')) return false;
  // A final rally guard has only sent its last answer back. Finish that
  // actual return even if an earlier answer already filled the strain.
  if (s.returns.some((r) => r.rally && !r.landed && r.phase === s.phase && r.strainGain > 0))
    return false;
  const boss = getBoss(s.bossId),
    quality = boss.pressureBreak ? clamp(s.tuningPressure) : 1,
    phaseDuration = boss.phaseBreakDurations?.[s.phase - 1],
    minimum = phaseDuration?.min ?? boss.breakMinDuration ?? C.unpreparedBreak,
    maximum = phaseDuration?.max ?? boss.breakMaxDuration ?? C.preparedBreak,
    duration = boss.pressureBreak
      ? minimum + (maximum - minimum) * quality
      : (phaseDuration?.min ?? boss.breakDuration ?? C.breakDuration);
  s.breakQuality = quality;
  s.breakMultiplier = boss.pressureBreak
    ? 1 + ((boss.breakMultiplier ?? 1.8) - 1) * quality
    : (boss.breakMultiplier ?? 1.8);
  s.tuningPressure = 0;
  s.stats.breakQualityTotal += quality;
  if (quality >= 0.6) s.stats.preparedBreaks++;
  s.strain = 0;
  s.breakStartedAt = s.time;
  s.breakUntil = s.time + duration;
  s.stats.breaks++;
  s.stats.openings++;
  game._cancelHazardTelegraphs('break');
  game._fadeLiveProjectiles();
  s.encounter = null;
  s.projectiles = s.projectiles.filter((p) => p.returned);
  s.bitProjectiles = [];
  s.bitSources = [];
  s.bitBurst = 0;
  s.nextBitAt = s.breakUntil + 700;
  s.nextPatternAt = s.breakUntil + 250;
  s.echoUntil = Math.max(s.echoUntil, s.breakUntil + 300);
  s.idle = 0;
  s.hitFlashUntil = s.time + 180;
  // A delayed opening after an unanswered rally has no new impact point.
  game._emit('bossBreak', {
    duration,
    quality,
    pressureDriven: !!boss.pressureBreak,
    angle: impact?.angle ?? s.angle,
    x: impact?.x ?? 0,
    y: impact?.y ?? 0,
    parryInputAt: impact?.parryInputAt,
  });
  game._feedback('빈틈이 생겼어요 · 길게 눌러 조율', 'gold', duration);
  return true;
}

export function scheduleRally(
  game,
  g,
  angle = game.state.angle,
  bodyId = 'primary',
  parriedAt = game.state.time
) {
  const s = game.state,
    e = s.encounter,
    round = g.rallyRound || 1;
  if (!e || !g.rally || g.rallyScheduled || round >= g.rally.rounds) return false;
  g.rallyScheduled = true;
  const gap = Math.max(400, g.rally.gaps[round - 1] ?? 700),
    next = {
      ...g,
      id: ++game.objectId,
      index: e.groups.length,
      rallyRound: round + 1,
      rallyScheduled: false,
      parriedCount: 0,
      hadHit: false,
      cleared: false,
      offset: 0,
      curve: 0,
      pairCurve: 0,
      style: 'homing',
      homingTrack: null,
      homingTargetBodyId: bodyId,
      layout: 'radial',
      count: 1,
      spokeCount: 1,
      spread: 0,
      previewAtLock: false,
      aimPreviewAt: s.time,
      targetPreviewAt: s.time,
      scoreCueAt: s.time,
      noteTellSent: false,
      gapIndex: undefined,
      hazardId: undefined,
      hazardAt: undefined,
      frostRecovery: false,
      recoveryDecided: false,
      originCue: 'inside',
      incoming: false,
      sourceRadius: undefined,
      target: 'reply',
      lockAt: s.time,
      launchAt: parriedAt + 300,
      contactAt: parriedAt + gap,
      travel: gap - 300,
      aimAngle: angle,
      locked: true,
      intercept: false,
      result: 'pending',
      launched: false,
      pendingContact: null,
    };
  e.groups.push(next);
  game._spawnProjectiles(next);
  game._addEchoHazards(e, next);
  game._refreshEncounterEnd(e);
  return true;
}

export function advanceReturns(game, oldTime) {
  const s = game.state;
  for (const r of s.returns) {
    const p = s.projectiles.find((p) => p.id === r.projectileId);
    if (!r.landed && s.time >= r.hitAt) {
      r.landed = true;
      if (p) p.returnCommitted = true;
      s.hitFlashUntil = s.time + (r.rallyFinal ? 180 : 140);
      if (r.rallyFinal || r.finalNote) s.hitStopRemaining = Math.max(s.hitStopRemaining, C.hitStopFinal);
      const impact = {
        x: Math.cos(r.angle) * 0.16,
        y: Math.sin(r.angle) * 0.16,
        angle: r.angle,
        boost: true,
        source: 'resonance',
        groupId: r.groupId,
        parryInputAt: r.parryInputAt,
        rally: r.rally,
        rallyRound: r.rallyRound,
        rallyRounds: r.rallyRounds,
        rallyFinal: r.rallyFinal,
        finalNote: r.finalNote,
        finaleOrb: r.finaleOrb,
      };
      game._emit('bossHit', impact);
      if (r.finaleOrb && s.finale && s.status === 'playing' && r.phase === s.phase) {
        const f = s.finale;
        f.parries = r.rallyRound;
        if (r.rallyFinal) {
          f.parriedAt = s.time;
          game._emit('finaleParry', {
            angle: r.replyAngle,
            late: r.late,
            attempt: f.attempt,
            round: r.rallyRound,
            rounds: FINALE_RULES.noteRounds,
          });
        }
      }
      // Contact only reflects the physical note. Every success consequence is
      // committed by this actual boss hit, once, in its original live phase.
      if (r.phase === s.phase && s.status === 'playing' && !s.phaseTransitionUntil && !s.finale) {
        const e = s.encounter,
          g = e?.groups.find((g) => g.id === r.groupId);
        if (g) {
          g.returnedHits = (g.returnedHits || 0) + 1;
          if (g.frostMissile) game._settleFrostQuestion(e, g, 'returned');
          for (const h of e.hazards)
            if (!r.frostHit && h.kind === 'pizza' && !h.cancelled && game._fractureFrost(h, r))
              r.frostHit = true;
          for (const h of e.hazards)
            if (
              h.kind === 'echo' &&
              h.sourceGroupId === g.id &&
              h.sourceProjectileId === r.projectileId &&
              !h.cancelled
            ) {
              h.cancelled = true;
              h.finished = true;
              if (h.announced) game._emit('echoCancel', { angle: h.aimAngle });
            }
          game._scheduleRally(g, r.replyAngle, r.replyBodyId, r.returnAt);
        }
        if (r.rewardEligible) {
          game._feedback(
            r.late ? '늦은 공명 · 지금 강하게 조율' : '공명 성공 · 빠르게 조율을 다시 연결',
            'good',
            1100
          );
          game._resonanceReward(r.rewardGain);
          if (s.finale) return;
        }
      }
      if (
        r.strainGain > 0 &&
        r.phase === s.phase &&
        s.status === 'playing' &&
        !s.phaseTransitionUntil &&
        !s.finale &&
        s.time >= s.breakUntil
      ) {
        s.strain = Math.min(game._breakThreshold(), s.strain + r.strainGain);
        s.lastStrainAt = s.time;
        game._tryBreak(impact);
      }
    }
  }
  if (s.returns.length) retain(s.returns, s.time, activeReturn);
  if (s.projectiles.length) retain(s.projectiles, s.time, onStage);
}

export function reflect(game, g, p, point, late = false, body = playerBodies(game.state)[0]) {
  const s = game.state;
  if (p.removed || p.returned) return;
  g.result = 'parried';
  g.parriedCount = (g.parriedCount || 0) + 1;
  const pos = sampleProjectile(p, p.pendingAt ?? s.time);
  p.pendingAt = null;
  p.pendingContact = null;
  p.returned = true;
  p.returnAt = s.time;
  p.returnX = pos.x;
  p.returnY = pos.y;
  game._syncPendingContact(g);
  const intercept = !!g.intercept,
    sharedInput = s.guard.rewarded;
  if (!s.guard.usedBodies.includes(body.id)) {
    s.guard.usedBodies.push(body.id);
    s.guard.caughtAt[body.id] = s.time;
  }
  s.guard.rewarded = true;
  if (playerBodies(s).every((q) => s.guard.usedBodies.includes(q.id)))
    s.guard.activeUntil = Math.min(s.guard.activeUntil, s.time + LOCAL_PARRY_FOLLOW_THROUGH);
  s.guard.readyAt = s.time + C.parrySuccessRecovery;
  if (!sharedInput) {
    s.stats.parries++;
    if (late) s.stats.lateParries++;
    if (intercept) s.stats.intercepts++;
  }
  s.hitStopRemaining = Math.max(
    s.hitStopRemaining,
    getBoss(s.bossId).bellType === 'twin' ? C.hitStopTwin : C.hitStopParry
  );
  // Projectile finalNote is the round sphere shape; effect finalNote means
  // the terminal third parry only. This keeps earlier rallies from playing
  // the finishing sound/impact or stopping the clear-time clock prematurely.
  const rallyFinal = !!g.rally && (g.rallyRound || 1) >= g.rally.rounds,
    impact = {
      parryInputAt: s.guard.pressedAt,
      rally: !!g.rally,
      rallyRound: g.rallyRound || 0,
      rallyRounds: g.rally?.rounds || 0,
      rallyFinal,
      finaleOrb: !!p.finalNote,
      finalNote: !!p.finalNote && rallyFinal,
    };
  const returnDuration = p.finalNote ? FINALE_RULES.returnDurations[(g.rallyRound || 1) - 1] : 245;
  p.returnDuration = returnDuration;
  s.returns.push({
    hitAt: s.time + returnDuration,
    returnAt: s.time,
    angle: Math.atan2(p.returnY, p.returnX),
    projectileId: p.id,
    groupId: g.id,
    phase: s.phase,
    strainGain: !sharedInput && !p.finalNote ? game._strainGain() : 0,
    rewardEligible: !sharedInput && !p.finalNote,
    rewardGain: g.resonanceGain ?? (intercept ? C.interceptGain : C.parryGain),
    replyAngle: body.angle,
    replyBodyId: body.id,
    late,
    ...impact,
    nodeHit: false,
    landed: false,
  });
  game._emit('parry', {
    ...point,
    angle: body.angle,
    playerAngle: body.angle,
    playerIndex: body.index,
    groupId: g.id,
    projectileId: p.id,
    intercept,
    late,
    sharedInput,
    ...impact,
  });
  if (p.finalNote) {
    const f = s.finale;
    f.stage = 'return';
    f.stageStartedAt = s.time;
    f.stageDuration = returnDuration;
    f.returnAt = s.time + returnDuration;
    f.nextAt = f.returnAt;
    f.needsRelease = s.actionHeld || s.guard.held;
    return;
  }
  if (!sharedInput) game._feedback('공명 · 음표가 종으로 돌아갑니다', 'good', returnDuration);
}
