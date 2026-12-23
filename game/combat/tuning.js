/** 조율 연결과 유지, 빈틈 예측 및 진행량 계산을 담당한다. */
import { CONFIG as C, PICKUP_RULES, getBoss } from '../data.js';
import { clamp } from '../motion.js';
import { tutorialTarget, tutorialBuildsStrain, tutorialTuneRate } from '../tutorial.js';

export function stopTune(game, reason) {
  const s = game.state;
  if (s.channel) {
    const connected = s.channel.stage === 'channel';
    s.channel = null;
    game._emit('tuneStop', { reason, connected, angle: s.angle });
  }
}

export function canTune(game) {
  const s = game.state;
  return (
    s.status === 'playing' &&
    !s.finale &&
    !s.phaseTransitionUntil &&
    (s.tuneHeld || (!s.lesson && s.tuning.autoTune)) &&
    !s.moveIntent &&
    !s.moving &&
    (!s.guard.held || s.actionHeld) &&
    (s.actionHeld || s.time >= s.guard.activeUntil) &&
    s.time >= s.stunUntil &&
    s.jumpStartedAt === null &&
    s.hideProgress < 0.001 &&
    !s.hideIntent &&
    !game._pressureHeld()
  );
}

export function channelIntensity(game, c = game.state.channel) {
  if (!c || c.stage !== 'channel') return 0;
  const s = game.state;
  return Math.max(
    c.boost && s.time < c.boostUntil ? 0.65 : 0,
    clamp((s.time - c.connectedAt) / C.tuneRamp)
  );
}

export function phaseTarget(game) {
  const s = game.state,
    b = getBoss(s.bossId);
  if (s.lesson) return tutorialTarget(s);
  return b.phaseTargets?.[s.phase - 1] ?? b.target;
}

export function parryRewardScale(game) {
  return clamp(getBoss(game.state.bossId).parryRewardScale ?? 1, 0, 1);
}

// Echo strength and the number of successful returns needed for a break
// are independent. Use the same unit for committed and projected returns.
export function strainGain(game) {
  const s = game.state;
  if (!tutorialBuildsStrain(s)) return 0;
  return getBoss(s.bossId).phaseStrainGain?.[s.phase - 1] ?? game._parryRewardScale();
}

export function breakForecast(game) {
  const s = game.state,
    active =
      (s.status === 'playing' || s.status === 'paused') &&
      !s.phaseTransitionUntil &&
      !s.finale &&
      s.time >= s.breakUntil,
    reward = game._strainGain();
  if (!active || reward <= 0)
    return { breakNear: false, breakCommitted: false, breakParriesRemaining: 0 };
  // A parried note already owns its eventual credit. Twins share that credit,
  // and old-phase returns never count towards the new bell's white pulse.
  const pending = s.returns.filter((r) => !r.landed && r.phase === s.phase && r.strainGain > 0),
    projected = s.strain + pending.reduce((n, r) => n + r.strainGain, 0);
  const required = Math.max(0, Math.ceil((game._breakThreshold() - projected - 1e-9) / reward)),
    replies = new Map();
  for (const g of s.encounter?.groups || [])
    if (!g.cleared && g.result === 'pending' && g.rallyRound > 1)
      replies.set(
        g.rallyRootId ?? g.id,
        Math.max(replies.get(g.rallyRootId ?? g.id) || 0, g.rally.rounds - g.rallyRound + 1)
      );
  // The next reply does not physically exist until this return lands, but
  // its remaining obligations already belong in the near-break forecast.
  for (const r of pending)
    if (r.rally && r.rallyRound < r.rallyRounds) {
      const g = s.encounter?.groups.find((g) => g.id === r.groupId),
        id = g?.rallyRootId ?? r.groupId;
      replies.set(id, Math.max(replies.get(id) || 0, r.rallyRounds - r.rallyRound));
    }
  const remaining = Math.max(
    required,
    [...replies.values()].reduce((n, value) => n + value, 0)
  );
  return {
    breakNear: remaining === 1,
    breakCommitted: remaining === 0 && pending.length > 0,
    breakParriesRemaining: remaining,
  };
}

export function echoMultiplier(game) {
  return 1 + (C.echoBoost - 1) * game._parryRewardScale();
}

export function baseTuneScale(game) {
  const s = game.state,
    b = getBoss(s.bossId);
  return b.phaseTuneScales?.[s.phase - 1] ?? b.tuneScale ?? 1;
}

export function tuneMultiplier(game) {
  const s = game.state,
    b = getBoss(s.bossId),
    base = game._baseTuneScale();
  return s.time < s.breakUntil ? (b.breakTuneScale ?? base) * s.breakMultiplier : base;
}

export function advanceTune(game, dt, oldTime) {
  const s = game.state;
  if (!game._canTune()) {
    game._stopTune('interrupted');
    return;
  }
  if (!s.channel) {
    const boost = s.echoUntil > s.time,
      intentUntil = s.actionHeld ? Math.max(s.time, s.actionPressedAt + C.actionHoldDelay) : s.time;
    s.channel = {
      stage: s.time < intentUntil ? 'intent' : 'warmup',
      startedAt: s.time,
      visualStartedAt: intentUntil,
      intentUntil,
      connectAt: boost ? Math.max(s.time, intentUntil) + C.echoWarmup : s.time + s.tuning.tuneWarmup,
      boost,
      reservedUntil: s.echoUntil,
    };
    if (s.channel.stage === 'warmup')
      game._emit('tuneStart', { angle: s.angle, boost, itemPower: s.time < s.itemPowerUntil });
  }
  const c = s.channel;
  if (c.stage === 'intent') {
    if (s.time < c.intentUntil) return;
    c.stage = 'warmup';
    c.visualStartedAt = s.time;
    game._emit('tuneStart', { angle: s.angle, boost: c.boost, itemPower: s.time < s.itemPowerUntil });
  }
  if (c.stage === 'warmup') {
    s.stats.warmupMs += dt;
    // Initial resonance and warmup share the gesture, never an active beam.
    if (s.time < c.connectAt || (s.guard.eligible && s.time <= s.guard.activeUntil + 1e-7)) return;
    c.stage = 'channel';
    c.connectedAt = s.time;
    c.boostUntil = c.boost ? s.time + C.echoBoostDuration : 0;
    if (c.boost) s.echoUntil = 0;
    s.stats.tuneConnections++;
    s.moveUntil = Math.max(s.moveUntil, s.time + s.tuning.moveLock);
    const itemPower = s.time < s.itemPowerUntil;
    game._emit('tuneConnected', { angle: s.angle, boost: c.boost, itemPower });
    game._emit('bossHit', {
      x: Math.cos(s.angle) * 0.16,
      y: Math.sin(s.angle) * 0.16,
      angle: s.angle,
      boost: c.boost,
      source: 'tune',
      itemPower,
    });
    game._gain(C.tuneKick * (c.boost ? game._echoMultiplier() : 1) * game._tuneMultiplier(), 'tune');
    if (s.channel !== c || s.status !== 'playing') return;
  }
  const activeDt = Math.max(0, s.time - Math.max(oldTime, c.connectedAt)),
    intensity = game._channelIntensity(c),
    boost = c.boost && s.time < c.boostUntil;
  s.moveUntil = Math.max(s.moveUntil, s.time + s.tuning.moveLock);
  s.stats.tuningMs += activeDt;
  if (activeDt) {
    const b = getBoss(s.bossId),
      base = game._baseTuneScale(),
      openingDt = Math.max(0, Math.min(s.time, s.breakUntil) - Math.max(oldTime, c.connectedAt)),
      outsideDt = activeDt - openingDt;
    s.stats.openingTuningMs += openingDt;
    s.stats.outsideTuningMs += outsideDt;
    if (outsideDt && b.pressureBreak) {
      s.tuningPressure = clamp(s.tuningPressure + outsideDt / C.pressureBuildMs);
      s.lastOutsideTuneAt = s.time;
    }
    const weightedMs = base * outsideDt + (b.breakTuneScale ?? base) * s.breakMultiplier * openingDt;
    game._gain(
      ((C.tuneLow + (C.tuneHigh - C.tuneLow) * intensity) *
        (boost ? game._echoMultiplier() : 1) *
        weightedMs) /
        1000,
      'tune'
    );
  }
}

export function forcedWindow(game) {
  const s = game.state;
  return !!s.encounter?.hazards?.some(
    (h) =>
      !h.cancelled &&
      ['ring', 'area', 'pressure', 'spikes'].includes(h.kind) &&
      s.time >= h.contactAt - 200 &&
      s.time <=
        h.endAt + (h.kind === 'ring' ? 210 : h.kind === 'area' ? C.hideDuration : C.parrySuccessRecovery)
  );
}

export function gain(game, amount, source) {
  const s = game.state;
  if (s.status !== 'playing' || s.finale || s.phaseTransitionUntil || amount <= 0) return;
  const itemPower = source === 'tune' && s.time < s.itemPowerUntil;
  if (itemPower) amount *= PICKUP_RULES.powerMultiplier;
  if (s.lesson && source === 'tune') {
    if (s.lesson.step === 'reset') return;
    amount *= tutorialTuneRate(s.lesson);
  }
  const target = game._phaseTarget(),
    max = s.patternId ? target * 0.95 : target,
    actual = Math.max(0, Math.min(amount, max - s.influence));
  // Each accepted unit of tuning adds durable progress. The floor can reach
  // the phase target; decay never erases earlier work or grants progress.
  s.influence += actual;
  if (source === 'tune') {
    s.settled = Math.min(target * C.settleCap, s.settled + actual * C.settleRatio);
    s.stats.tunedUnits += actual;
    if (itemPower) s.stats.itemPowerUnits += actual;
  } else s.stats.resonanceUnits += actual;
  s.idle = 0;
  s.lastProgressAt = s.time;
  if (s.influence >= target - 1e-8 && !s.patternId) game._finishPhase();
}
