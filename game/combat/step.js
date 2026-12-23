/** 물리 한 스텝의 실행 순서. 입력과 이동 후 아이템, 반사, 공격, 조율을 처리한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { clamp, wrapAngle, playerGeometry } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { advanceTutorial, holdOpening } from '../tutorial.js';
import { isSeeker } from '../note-score.js';
import { retain, activeEffect, activeTrail, fadingGhost, fadingHazard } from './lifetime.js';
import { summoned } from './telegraphs.js';

export function tick(game, dt) {
  const s = game.state,
    oldTime = s.time,
    oldBodies = playerBodies(s),
    oldCameraAngle = game._cameraAngle();
  s.time += dt;
  s.stats.time += dt;
  if (s.effects.length) retain(s.effects, s.time, activeEffect);
  if (s.elementalTrails.length) retain(s.elementalTrails, s.time, activeTrail);
  if (s.projectileGhosts.length) retain(s.projectileGhosts, s.time, fadingGhost);
  if (s.pickupGhosts.length) retain(s.pickupGhosts, s.time, fadingGhost);
  if (s.hazardGhosts.length) retain(s.hazardGhosts, s.time, fadingHazard);
  if (s.phaseTransitionUntil) {
    if (Number.isFinite(s.pickupAt)) s.pickupAt += dt;
    game._advanceReturns(oldTime);
    if (s.time >= s.phaseTransitionUntil) {
      game._beginNextPhase();
      if (s.lesson) return;
    } else return;
  }
  if (s.shortcut) s.angle = playerGeometry(s).angle;
  if (s.jumpStartedAt !== null && s.time >= s.jumpStartedAt + C.jumpDuration) {
    s.jumpEndedAt = s.jumpStartedAt + C.jumpDuration;
    s.jumpStartedAt = null;
    s.shortcut = null;
    game._emit('land', { angle: s.angle });
  }
  const target = s.hideIntent ? 1 : 0;
  s.hideProgress = clamp(s.hideProgress + (target ? dt : -dt) / C.hideDuration);
  if ((target && s.hideProgress > 1 - 0.000001) || (!target && s.hideProgress < 0.000001))
    s.hideProgress = target;
  const canMove =
    oldTime >= s.shockUntil &&
    s.time >= s.stunUntil &&
    !s.shortcut &&
    !game._pressureHeld() &&
    s.time >= s.moveUntil &&
    s.time >= s.plantUntil;
  s.moving = !!s.moveIntent && canMove;
  if (s.moving) {
    const direction = s.moveIntent * (s.tuning.reverseMovement ? -1 : 1);
    s.angle = wrapAngle(s.angle + (direction * C.moveSpeed * dt) / 1000);
  }
  s.cameraAngle = game._cameraAngle();
  game._advancePickups(oldTime, oldBodies);
  game._advanceReturns(oldTime);
  if (s.finale) {
    game._advanceFinale(oldTime, oldBodies);
    return;
  }
  if (
    !s.lesson &&
    !s.encounter &&
    s.time >= s.nextPatternAt &&
    s.time >= s.breakUntil &&
    !getBoss(s.bossId).passivePhases?.includes(s.phase)
  )
    game._beginPattern();
  const e = s.encounter;
  if (e) {
    game._advanceEncounter(e, oldBodies);
    if (s.status !== 'playing' || s.phaseTransitionUntil) return;
    game._advancePendingContacts();
    if (s.status !== 'playing' || s.phaseTransitionUntil) return;
    game._advanceProjectiles(oldTime, oldBodies);
    if (s.status !== 'playing' || s.phaseTransitionUntil) return;
    if (s.encounter === e && s.time >= e.endAt) {
      // Transfer the same moving body, including its turn, fractures and any
      // late response. Never give it a blank frame or replay the summoning cue.
      const carried = e.shortScore
        ? e.hazards.filter((h) => summoned(h.kind) && !h.cancelled && s.time < h.endAt + C.soloClearance)
        : [];
      const seekers = e.shortScore ? e.groups.filter(isSeeker) : [];
      s.encounter = null;
      // Take the same downbeat even when the last seeker hit or left early.
      if (carried.length || seekers.length)
        game._beginPattern(
          carried,
          seekers.filter((g) => g.launched && !g.cleared && !g.retired && s.time < g.endAt)
        );
      else s.nextPatternAt = s.time + 100;
    }
  }
  game._advanceBits(oldTime, oldBodies, oldCameraAngle);
  if (s.status !== 'playing' || s.phaseTransitionUntil) return;
  const forced = game._forcedWindow();
  if (forced && s.echoUntil > oldTime) s.echoUntil += dt;
  if (forced && s.strain) s.lastStrainAt += dt;
  if (forced) s.lastOutsideTuneAt += dt;
  else if (s.tuningPressure > 0 && s.time - s.lastOutsideTuneAt > C.pressureGrace)
    s.tuningPressure = Math.max(0, s.tuningPressure - (C.pressureDecay * dt) / 1000);
  if (!s.lesson && s.strain) {
    const grace = getBoss(s.bossId).breakDecayDelay ?? C.breakDecayDelay;
    if (s.time - s.lastStrainAt > grace) {
      s.strain = Math.max(0, s.strain - 1);
      s.lastStrainAt = s.time - (grace - 1800);
    }
  }
  if (s.lesson?.waitingForTune) holdOpening(s, dt);
  game._advanceTune(dt, oldTime);
  if (s.status !== 'playing' || s.phaseTransitionUntil || s.finale) return;
  if (!forced && s.channel?.stage !== 'channel') {
    s.idle += dt;
    if (s.idle > C.decayDelay) {
      const b = getBoss(s.bossId),
        decay = b.decay * (1 + ((b.decayPressure || 0) * s.influence) / game._phaseTarget());
      s.influence = Math.max(
        s.settled,
        s.influence - (decay * Math.min(dt, s.idle - C.decayDelay)) / 1000
      );
    }
  }
  if (s.chain && s.time - Math.max(s.lastProgressAt, s.lastResonanceAt) > 4500) s.chain = 0;
  advanceTutorial(game);
}
