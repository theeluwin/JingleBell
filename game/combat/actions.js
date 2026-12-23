/** 공명, 점프, 숨기 입력의 허용 상태와 회복 시간을 관리한다. */
import { CONFIG as C } from '../data.js';
import { wrapAngle, sampleHazard } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { LOCAL_PARRY_FOLLOW_THROUGH } from './limits.js';

export function pressureHeld(game) {
  return game.state.encounter?.hazards?.find((h) => h.holding) || null;
}

export function standingForParry(game) {
  const s = game.state;
  return (
    s.time >= s.stunUntil &&
    !s.phaseTransitionUntil &&
    s.hideProgress < 0.001 &&
    !s.hideIntent &&
    (!s.finale || (s.finale.stage === 'note' && !s.finale.needsRelease))
  );
}

export function canParry(game, body = null) {
  const s = game.state,
    g = s.guard;
  if (!g.eligible || s.time > g.activeUntil + 1e-7 || !game._standingForParry()) return false;
  const available = (q) =>
    !g.usedBodies.includes(q.id) ||
    s.time <= (g.caughtAt?.[q.id] ?? -1e9) + LOCAL_PARRY_FOLLOW_THROUGH + 1e-7;
  return body ? available(body) : playerBodies(s).some(available);
}

export function pressParry(game) {
  const s = game.state,
    g = s.guard;
  if (s.status !== 'playing' || s.phaseTransitionUntil || s.lesson?.step === 'intro' || g.held)
    return false;
  if (s.needsResumeHold) {
    s.needsResumeHold = false;
    g.held = true;
    game._feedback('울림이 끝날 때까지 그대로 유지', 'gold', 900);
    return true;
  }
  g.held = true;
  game._stopTune('resonance');
  if (s.needsResumeHide || !game._standingForParry() || s.time < g.readyAt) return false;
  g.eligible = true;
  g.usedBodies = [];
  g.caughtAt = {};
  g.rewarded = false;
  g.pressedAt = s.time;
  g.activeUntil = s.time + s.tuning.parryWindow;
  g.readyAt = s.time + s.tuning.parryRecovery;
  s.plantUntil = Math.max(s.plantUntil, s.time + C.parryPlant);
  game._emit('parryAttempt', { angle: s.angle, players: playerBodies(s) });
  game._tryLateParry();
  return true;
}

export function releaseParry(game) {
  const s = game.state;
  s.guard.held = false;
  if (s.finale && !s.actionHeld) s.finale.needsRelease = false;
}

export function jump(game) {
  const s = game.state;
  if (
    s.status !== 'playing' ||
    s.phaseTransitionUntil ||
    s.time < s.stunUntil ||
    s.needsResumeHold ||
    s.needsResumeHide ||
    s.jumpStartedAt !== null ||
    s.hideProgress > 0.001 ||
    s.hideIntent ||
    game._pressureHeld()
  )
    return false;
  game._stopTune('jump');
  s.jumpStartedAt = s.time;
  const bridge = s.encounter?.hazards.find(
    (h) =>
      !h.cancelled &&
      h.kind === 'bridge' &&
      s.time >= h.contactAt &&
      s.time < h.endAt &&
      sampleHazard(h, s.time).endpoints.some((a) => Math.abs(wrapAngle(a - s.angle)) < 0.18)
  );
  if (bridge) {
    const ends = sampleHazard(bridge, s.time).endpoints,
      index = Math.abs(wrapAngle(ends[0] - s.angle)) < 0.18 ? 0 : 1;
    s.shortcut = { fromAngle: s.angle, toAngle: ends[1 - index], startedAt: s.time };
    s.stats.shortcuts++;
    game._emit('shortcut', {
      angle: s.angle,
      fromAngle: s.angle,
      toAngle: ends[1 - index],
      duration: C.jumpDuration,
    });
  }
  game._emit('jump', { angle: s.angle, shortcut: !!s.shortcut });
  return true;
}

export function canHide(game) {
  const s = game.state;
  return (
    s.status === 'playing' &&
    !s.phaseTransitionUntil &&
    s.time >= s.stunUntil &&
    !s.needsResumeHold &&
    s.jumpStartedAt === null &&
    !game._pressureHeld()
  );
}

export function setHide(game, value) {
  const s = game.state;
  value = !!value;
  if (!value) {
    if (s.hideIntent) s.hideReleasedAt = s.time;
    s.hideIntent = false;
    return true;
  }
  if (!game._canHide()) return false;
  s.needsResumeHide = false;
  s.hideIntent = true;
  game._stopTune('hide');
  s.guard.activeUntil = -1e9;
  s.guard.eligible = false;
  game._emit('hide', { angle: s.angle });
  return true;
}
