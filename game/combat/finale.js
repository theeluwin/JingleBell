/** 마지막 발악의 레이저, 송곳, 공명 연쇄를 순서대로 처리한다. */
import { CONFIG as C } from '../data.js';
import { clamp, wrapAngle, sampleProjectile } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { NOTE_SCORE_RULES } from '../note-score.js';
import { polar } from './geometry.js';
import { FINALE_RULES } from './finale-rules.js';

export function beginFinale(game) {
  const s = game.state,
    now = s.time,
    angle = s.angle,
    needsRelease = s.actionHeld || s.guard.held;
  // Save just the last visible poses. Nothing beyond the wave is still a
  // collider, collectible or scheduled reply, even on the first frame.
  const { hazards: previous, elementalTrails, projectiles, bitSources, pickups } = game.getView();
  const remnants = { time: now, hazards: previous, elementalTrails, projectiles, bitSources, pickups };
  game._stopTune('finale');
  game._cancelHazardTelegraphs('finale');
  s.shockUntil = 0;
  s.effects = [];
  s.elementalTrails = [];
  s.hazardGhosts = [];
  s.projectileGhosts = [];
  s.pickupGhosts = [];
  s.hitFlashUntil = now;
  s.bitBurst = 0;
  s.encounter = null;
  s.projectiles = [];
  s.bitProjectiles = [];
  s.bitSources = [];
  s.returns = [];
  s.pickups = [];
  s.pickupKind = null;
  s.pickupAt = Infinity;
  s.nextBitAt = Infinity;
  s.nextPatternAt = Infinity;
  s.jumpStartedAt = null;
  s.shortcut = null;
  s.hideIntent = false;
  s.hideProgress = 0;
  s.moveIntent = 0;
  s.moving = false;
  s.stunUntil = 0;
  s.moveUntil = now;
  s.plantUntil = now;
  s.strain = 0;
  s.breakUntil = 0;
  s.tuningPressure = 0;
  s.itemPowerUntil = 0;
  s.hitStopRemaining = 0;
  s.guard.eligible = false;
  s.guard.activeUntil = -1e9;
  s.guard.readyAt = now;
  s.echoUntil = 0;
  s.needsResumeHold = false;
  s.needsResumeHide = false;
  s.finale = {
    startedAt: now,
    stage: 'sweep',
    remnants,
    stageStartedAt: now,
    stageDuration: FINALE_RULES.sweepDuration,
    nextAt: now + FINALE_RULES.sweepDuration,
    attempt: 0,
    round: 0,
    parries: 0,
    needsRelease,
    invulnerable: true,
    parriedAt: null,
    resolved: false,
  };
  const hazards = [];
  // Coprime pulse and arm counts sample 52 distinct headings in one turn.
  // A player running with the sweep can stay between two adjacent beams.
  for (let i = 0; i < FINALE_RULES.laserCount; i++)
    hazards.push(
      game._makeHazard('laser', now + FINALE_RULES.laserFirstAt + i * FINALE_RULES.laserInterval, {
        mode: 'pulse',
        tellDuration: i ? 260 : 700,
        duration: FINALE_RULES.laserDuration,
        arms: FINALE_RULES.laserArms,
        beamHalfWidth: 0.039,
        innerRadius: 0.1,
        outerRadius: 1.27,
        lockLead: 220,
        trackDuringCharge: false,
        fixedAimAngle: wrapAngle(angle + i * FINALE_RULES.laserAngleStep),
        sequenceIndex: i,
        finale: true,
      })
    );
  for (let i = 0; i < 2; i++)
    hazards.push(
      game._makeHazard('spikes', now + FINALE_RULES.spikeContacts[i], {
        mode: 'thrust',
        tellDuration: FINALE_RULES.spikeTell,
        duration: C.crystalDuration,
        arms: 8,
        baseRadius: 1.5,
        thrustDuration: 0,
        retractDuration: 0,
        lockLead: 430,
        trackDuringCharge: false,
        fixedAimAngle: (i * Math.PI) / 8,
        finale: true,
      })
    );
  s.encounter = {
    id: 'crown_finale',
    name: '마지막 울림',
    kind: 'finale',
    cue: { shape: 'crown', marks: 2 },
    startedAt: now,
    scoreStartedAt: now + FINALE_RULES.sweepDuration,
    scorePreviewUntil: now + FINALE_RULES.laserFirstAt,
    scoreTimeEnd: now + FINALE_RULES.chargeAt,
    stage: 'attack',
    mirror: 1,
    aimAngle: angle,
    groups: [],
    hazards,
    resonators: [],
    rest: 0,
    firstContactAt: now + FINALE_RULES.laserFirstAt,
    attackEndAt: 1e12,
    endAt: 1e12 + 1,
  };
  game._emit('finaleStart', {
    duration: FINALE_RULES.chargeAt,
    sweepDuration: FINALE_RULES.sweepDuration,
    angle,
  });
}

export function chargeFinalNote(game) {
  const s = game.state,
    f = s.finale;
  f.stage = 'charge';
  f.stageStartedAt = s.time;
  f.stageDuration = FINALE_RULES.noteCharge;
  f.nextAt = s.time + FINALE_RULES.noteCharge;
  f.attempt++;
  f.round = 0;
  f.parries = 0;
  f.parriedAt = null;
  f.returnAt = null;
  f.contactAt = null;
  f.noteId = null;
  s.encounter.groups = [];
  s.projectiles = s.projectiles.filter((p) => p.returned);
  s.encounter.hazards = [];
  Object.assign(s.encounter, {
    scoreStartedAt: s.time,
    scorePreviewUntil: f.nextAt,
    scoreTimeEnd: f.nextAt + NOTE_SCORE_RULES.strikeTail,
    scoreExtras: [
      {
        rounds: FINALE_RULES.noteRounds,
        round: 1,
        id: `final:${f.attempt}:1`,
        scoreKind: 'final',
        cueAt: s.time,
        launchAt: f.nextAt,
        contactAt: f.nextAt + FINALE_RULES.noteTravel,
      },
    ],
  });
  s.guard.eligible = false;
  s.guard.activeUntil = -1e9;
  game._emit('finaleCharge', { duration: FINALE_RULES.noteCharge, attempt: f.attempt, angle: s.angle });
}

export function launchFinalNote(game, round = 1) {
  const s = game.state,
    f = s.finale,
    travel = FINALE_RULES.noteTravels[round - 1];
  f.stage = 'note';
  f.round = round;
  f.stageStartedAt = s.time;
  f.stageDuration = travel;
  f.contactAt = s.time + travel;
  f.returnAt = null;
  const g = {
    id: ++game.objectId,
    index: s.encounter.groups.length,
    style: round > 1 ? 'homing' : 'straight',
    visual: 'finalNote',
    finalNote: true,
    tailless: true,
    layout: 'radial',
    count: 1,
    spread: 0,
    offset: 0,
    curve: 0,
    aimAngle: s.angle,
    lockAt: s.time,
    locked: true,
    launchAt: s.time,
    contactAt: f.contactAt,
    travel,
    radius: 0.12,
    parryable: true,
    intercept: false,
    result: 'pending',
    launched: true,
    rally: { rounds: FINALE_RULES.noteRounds, gaps: [] },
    rallyRound: round,
  };
  s.encounter.groups.push(g);
  game._spawnProjectiles(g);
  f.noteId = s.projectiles.find((p) => p.groupId === g.id)?.id;
  f.nextAt = g.endAt;
  if (round === 1) game._emit('finaleLaunch', { duration: travel, attempt: f.attempt, angle: s.angle });
  else {
    // A red reply exists only after the previous reflected sphere physically
    // reaches the bell. Reuse continuous reply pursuit and the reverse cue.
    s.encounter.scoreExtras[0].round = round;
    s.stats.rallyReturns++;
    s.hitStopRemaining = Math.max(s.hitStopRemaining, C.hitStopReply);
    game._emit('bossReturn', {
      angle: s.angle,
      groupId: g.id,
      round,
      rounds: FINALE_RULES.noteRounds,
      finaleOrb: true,
    });
  }
}

export function advanceFinale(game, oldTime, oldBodies) {
  const s = game.state,
    f = s.finale;
  if (!f || f.resolved) return;
  if (f.stage === 'sweep') {
    if (s.time < f.nextAt) return;
    f.remnants = null;
    f.stage = 'windup';
    f.stageStartedAt = s.time;
    f.stageDuration = FINALE_RULES.windupDuration;
    f.nextAt = f.startedAt + FINALE_RULES.laserFirstAt;
    game._emit('finaleWindup', { duration: f.stageDuration, angle: s.encounter.aimAngle });
  }
  // Run the usual tell and lock during the final 700 ms of the gathering.
  if (f.stage === 'windup' && s.time >= f.nextAt) {
    f.stage = 'lasers';
    f.stageStartedAt = s.time;
    f.stageDuration = FINALE_RULES.laserStageDuration - FINALE_RULES.laserFirstAt;
    f.nextAt = f.startedAt + FINALE_RULES.laserStageDuration;
  }
  if (f.stage === 'return') {
    if (s.time < f.returnAt) return;
    if (f.round === FINALE_RULES.noteRounds) {
      f.resolved = true;
      game._finishPhase();
      return;
    }
    game._launchFinalNote(f.round + 1);
  }
  if (f.stage === 'lasers' && s.time >= f.nextAt) {
    f.stage = 'spikes';
    f.stageStartedAt = s.time;
    f.stageDuration = FINALE_RULES.chargeAt - FINALE_RULES.laserStageDuration;
    f.nextAt = f.startedAt + FINALE_RULES.chargeAt;
  }
  if (f.stage === 'spikes' && s.time >= f.nextAt) game._chargeFinalNote();
  if (f.stage === 'charge' && s.time >= f.nextAt) game._launchFinalNote();
  game._advanceEncounter(s.encounter, oldBodies);
  game._advancePendingContacts();
  game._advanceProjectiles(oldTime, oldBodies);
  if (f.stage === 'note') {
    const p = s.projectiles.find((p) => p.id === f.noteId);
    if (!p || p.removed || s.time >= f.nextAt) {
      // Once the late window expires, scatter this orb at its last live pose.
      // Its normal retirement ghost would otherwise leave an intact sphere.
      const i = s.projectileGhosts.findLastIndex((g) => g.id === f.noteId);
      const ghost = i >= 0 ? s.projectileGhosts.splice(i, 1)[0] : null;
      const group = s.encounter.groups.find((g) => g.id === (p?.groupId ?? ghost?.groupId)),
        hitShield = !!group?.hadHit;
      const body = playerBodies(s)[group?.hitBodyIndex ?? 0],
        shield = polar(body.radius, body.angle);
      const orb = ghost ?? (p ? sampleProjectile(p, s.time) : polar(body.radius - 0.18, body.angle));
      game._emit('finaleMiss', {
        attempt: f.attempt,
        round: f.round,
        angle: body.angle,
        playerIndex: body.index,
        hitShield,
        x: orb.x,
        y: orb.y,
        shieldX: shield.x,
        shieldY: shield.y,
      });
      game._chargeFinalNote();
    }
  }
}

export function finaleView(game) {
  const s = game.state,
    f = s.finale;
  if (!f || f.resolved) return null;
  const elapsed = s.time - f.stageStartedAt;
  return {
    startedAt: f.startedAt,
    stage: f.stage,
    remnants: f.remnants,
    stageProgress: clamp(elapsed / Math.max(1, f.stageDuration)),
    progress: clamp(
      (s.time - f.startedAt) /
        (FINALE_RULES.chargeAt +
          FINALE_RULES.noteCharge +
          FINALE_RULES.noteTravels.reduce((a, b) => a + b, 0) +
          FINALE_RULES.returnDurations.reduce((a, b) => a + b, 0))
    ),
    chargeProgress:
      f.stage === 'charge' ? clamp(elapsed / FINALE_RULES.noteCharge) : f.stage === 'note' ? 1 : 0,
    returnProgress: f.stage === 'return' ? clamp(elapsed / Math.max(1, f.stageDuration)) : 0,
    attempt: f.attempt,
    round: f.round,
    rounds: FINALE_RULES.noteRounds,
    parries: f.parries,
    contactAt: f.contactAt,
    invulnerable: true,
    needsRelease: f.needsRelease,
  };
}
