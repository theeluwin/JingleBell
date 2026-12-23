/** 페이즈 전환과 클리어를 처리한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { nextTutorialPhase, tutorialCanFinish } from '../tutorial.js';

export function finishPhase(game) {
  const s = game.state;
  if (s.phaseTransitionUntil || s.status !== 'playing' || !tutorialCanFinish(s)) return;
  if (getBoss(s.bossId).policy.finalePhase === s.phase && !s.finale?.resolved) {
    if (!s.finale) game._beginFinale();
    return;
  }
  const phase = s.phase,
    final = phase === (getBoss(s.bossId).phaseCount || C.phaseCount);
  s.stats.phaseClears++;
  game._stopTune('phase');
  game._cancelHazardTelegraphs('phase');
  game._fadeLiveProjectiles();
  if (final) game._fadePickups();
  s.encounter = null;
  s.projectiles = s.projectiles.filter((p) => p.returned);
  s.bitProjectiles = [];
  s.bitSources = [];
  s.nextBitAt = 0;
  s.echoUntil = 0;
  s.guard.eligible = false;
  s.guard.activeUntil = -1e9;
  s.guard.readyAt = s.time;
  s.jumpStartedAt = null;
  s.jumpEndedAt = -Infinity;
  s.hideReleasedAt = -Infinity;
  s.shortcut = null;
  s.hideProgress = 0;
  s.hideIntent = false;
  s.moving = false;
  s.stunUntil = 0;
  s.strain = 0;
  s.breakUntil = 0;
  s.hitStopRemaining = 0;
  s.itemPowerUntil = 0;
  s.pickupKind = null;
  s.pickupAt = Infinity;
  const horizon = getBoss(s.bossId).bits?.phase === phase + 1,
    duration = final ? C.completionDuration : horizon ? (C.crownTransition ?? 2600) : C.phaseTransition;
  s.phaseTransitionDuration = duration;
  game._emit('phaseComplete', { phase, final, horizon, x: 0, y: 0, duration });
  if (final) {
    s.pickups = [];
    s.pickupKind = null;
    s.pickupAt = Infinity;
    s.status = 'finishing';
    s.completionStartedAt = s.time;
    s.completionUntil = s.time + C.completionDuration;
    s.moveIntent = 0;
    s.actionHeld = false;
    s.tuneHeld = false;
    s.guard.held = false;
    s.needsResumeHold = false;
    s.needsResumeHide = false;
    game._feedback('조율 완료', 'good', 1e9);
  } else {
    s.phaseTransitionUntil = s.time + duration;
    game._feedback(
      horizon ? '고리 너머의 종들이 답합니다' : '울림이 맞았습니다 · 잔향이 서리로 남습니다',
      'special',
      duration
    );
  }
}

export function advanceCompletion(game, dt) {
  const s = game.state,
    oldTime = s.time;
  s.time = Math.min(s.completionUntil, s.time + dt);
  game._advanceReturns(oldTime);
  if (s.time >= s.completionUntil) {
    s.status = 'won';
    game._emit('win', { bossId: s.bossId });
  }
}

export function beginNextPhase(game) {
  const s = game.state;
  s.tuningPressure = 0;
  s.breakQuality = 0;
  s.phase++;
  s.phaseCycle = 0;
  s.normalSelections = 0;
  s.normalSinceSpecial = 0;
  s.specialCycleIndex = 0;
  s.normalBag = [];
  s.influence = 0;
  s.settled = 0;
  s.idle = 0;
  s.phaseTransitionUntil = 0;
  s.nextPatternAt = s.time + 950;
  s.guard.eligible = false;
  s.guard.activeUntil = -1e9;
  s.pickupSpawned = { clear: 0, power: 0 };
  s.pickupOrder = [];
  game._planPickup(true);
  nextTutorialPhase(game);
  game._emit('phaseStart', { phase: s.phase });
  if (getBoss(s.bossId).policy.bonusHealPhase === s.phase) game._crownOpeningHeal();
  game._feedback(`${s.phase}번째 울림 · 다시 조율을 연결하세요`, 'special', 1600);
}
