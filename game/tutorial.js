import { CONFIG as C, TUTORIAL_BOSS } from './data.js';
import { noteRadius, wrapAngle, travelProgress } from './motion.js';

// Four complete green disks teach separate skills. Only the last one
// deposits its colour and advances the real boss phase.
const GREEN = ['tune', 'dodge', 'resonance', 'opening'];
const TARGET = {
  tune: TUTORIAL_BOSS.phaseTargets[0],
  dodge: 60,
  resonance: 38,
  opening: 120,
  final: TUTORIAL_BOSS.phaseTargets[1],
};
const RESET_HOLD = 260,
  RESET_DRAIN = 950;
const TAP_HALF = 0.11;
const BLACK_TRAVEL = [1850, 1550, 1250];
const LANES = [[0], [0, -Math.PI / 2], [0, (2 * Math.PI) / 3, (-2 * Math.PI) / 3]];
const GOLD = [
  [
    { offset: 0, cue: 720, travel: 1900 },
    { offset: -0.52, cue: 390, travel: 1650 },
    { offset: 0.86, cue: 510, travel: 1650 },
  ],
  [
    { offset: 0.5, cue: 520, travel: 1650 },
    { offset: -0.78, cue: 450, travel: 1600 },
    { offset: 0.44, cue: 450, travel: 1550 },
  ],
];
const GOAL = TUTORIAL_BOSS.breakThreshold;
const FINAL_REST = 1150,
  FINAL_INTRO = 18;
export const SOLO_INTRO_MS = 2200;

export function createTutorial(state) {
  if (state.bossId !== 'tutorial' || state.patternId) return null;
  return {
    unit: 'tune',
    step: 'tune',
    enteredAt: 0,
    readyAt: 0,
    attempt: null,
    targetAngle: null,
    retry: null,
    dodges: 0,
    round: 0,
    catches: 0,
    failures: 0,
    reminderSince: 0,
    openedAt: null,
    waitingForTune: false,
  };
}
export const tutorialTarget = (s) => TARGET[s.lesson.unit];
export const tutorialBuildsStrain = (s) =>
  !s.lesson || s.lesson.unit === 'opening' || s.lesson.unit === 'final';

// The ordinary input rules apply throughout the fight. An incoming phrase
// leaves less room to tune, but every connected beam still fills the disk.
// This keeps each exercise long enough to see even with Space held down.
export function tutorialTuneRate(l) {
  switch (l.step) {
    case 'dodge':
      return 0.68;
    case 'gold_move':
    case 'gold_tap':
      return 0.28;
    default:
      return 1;
  }
}

// In the green exercise only, hold the countdown at its start, leaving the
// entrance pose, effects, movement, audio and every input on their own clocks.
// Called before the beam update so warmup cannot spend the first tick.
export function holdOpening(s, dt) {
  const l = s.lesson;
  if (!l.waitingForTune) return;
  s.breakStartedAt += dt;
  s.breakUntil += dt;
  if (s.echoUntil > s.time - dt) s.echoUntil += dt;
}

// The pose still reaches the bowed position during the wait, then joins
// the normal recovery curve. The HUD clock uses the actual remaining time.
export function tutorialBreakPose(s, progress) {
  const l = s.lesson;
  if (l?.unit !== 'opening' || l.openedAt == null) return progress;
  return Math.max(progress, Math.min(0.1, (s.time - l.openedAt) / (s.breakUntil - s.breakStartedAt)));
}

function step(game, name, { delay = 0, angle = null } = {}) {
  const s = game.state,
    l = s.lesson;
  s.encounter = null;
  s.projectiles = s.projectiles.filter((p) => p.returned);
  if (name === 'tune' || name === 'resume_tune' || name === 'break_tune') l.reminderSince = s.time;
  l.step = name;
  l.enteredAt = s.time;
  l.readyAt = s.time + delay;
  l.attempt = null;
  l.targetAngle = angle;
  game._emit('tutorialStep', { unit: l.unit, step: name, round: l.round });
}

function encounter(game, id, g) {
  const s = game.state;
  const e = {
    id,
    name: '고양이 방울',
    kind: 'normal',
    tell: '',
    cue: { shape: 'paired', marks: 1, accent: '#e8ae24' },
    mirror: 1,
    startedAt: s.time,
    aimAngle: s.angle,
    stage: 'tell',
    groups: [g],
    hazards: [],
    resonators: [],
    firstContactAt: g.contactAt,
    attackEndAt: g.endAt,
    endAt: g.endAt + 300,
    rest: 300,
  };
  s.encounter = e;
  s.stats.seen[id] = (s.stats.seen[id] || 0) + 1;
  game._emit('tell', { patternId: id, shape: 'paired', kind: 'normal', marks: 1, cue: e.cue });
  return e;
}
function group(
  game,
  { gold = false, count = 1, angle = game.state.angle, travel = 1600, delay = 300 } = {}
) {
  const s = game.state,
    g = {
      id: ++game.objectId,
      index: 0,
      parryable: gold,
      offset: 0,
      curve: 0,
      style: 'straight',
      layout: 'radial',
      count,
      spread: 0,
      target: 'tutorial',
      radius: gold ? 0.031 : C.bulletRadius,
      lockAt: s.time,
      launchAt: s.time + delay,
      contactAt: s.time + delay + travel,
      travel,
      aimAngle: angle,
      locked: true,
      intercept: gold,
      result: 'pending',
      launched: false,
    };
  if (!gold) g.laneOffsets = LANES[count - 1];
  game._spawnProjectiles(g);
  return g;
}
function note(game, options) {
  const g = group(game, options),
    e = encounter(game, options.id || 'tutorial_gold', g);
  return { e, g };
}

export function nextTutorialPhase(game) {
  const l = game.state.lesson;
  if (!l) return;
  beginUnit(game, 'final');
  l.introRemaining = SOLO_INTRO_MS;
}
// Only the banner clock advances. A press can be held through this short
// count-in, but cannot spend the guard window or advance the score.
export function consumeIntro(game, available) {
  const l = game.state.lesson,
    spent = Math.min(available, l.introRemaining);
  l.introRemaining -= spent;
  if (l.introRemaining <= 1e-7) step(game, 'tune');
  return spent;
}
function roundEnd(l) {
  return (TARGET[l.unit] * (l.round + 1)) / 2;
}

function resolved(s) {
  // Respect a return already in flight and the actual recovery animation.
  return s.time >= s.breakUntil && !s.returns.length;
}
export function tutorialCanFinish(s) {
  const l = s.lesson;
  return !l || (tutorialBuildsStrain(s) && l.round === 1 && resolved(s));
}

function beginUnit(game, unit, round = 0) {
  const s = game.state,
    l = s.lesson;
  Object.assign(l, {
    unit,
    round,
    catches: 0,
    dodges: 0,
    volleys: 0,
    openedAt: null,
    waitingForTune: false,
    retry: null,
    reminderSince: s.time,
  });
  s.strain = 0;
  s.chain = 0;
  s.echoUntil = 0;
  s.breakUntil = 0;
  s.idle = 0;
  if (!round) {
    s.influence = 0;
    s.settled = 0;
  }
  // Preserve overflow gained during recovery while still leaving a fresh
  // lead-in for the second set of black notes.
  l.roundStart = s.influence;
  if (unit === 'resonance' || unit === 'opening') offerGold(game, 300);
  else if (unit === 'final' && !round) step(game, 'intro');
  else step(game, unit === 'dodge' ? 'dodge' : 'tune');
}

function completeDisk(game) {
  const s = game.state,
    l = s.lesson;
  s.echoUntil = 0;
  l.coreAtReset = s.settled;
  step(game, 'reset');
  game._emit('tutorialSuccess', { step: 'reset', unit: l.unit });
}
function drain(game) {
  const s = game.state,
    l = s.lesson;
  const t = Math.max(0, Math.min(1, (s.time - l.enteredAt - RESET_HOLD) / RESET_DRAIN));
  const remain = 1 - t * t * (3 - 2 * t);
  s.influence = tutorialTarget(s) * remain;
  s.settled = l.coreAtReset * remain;
  if (t >= 1) beginUnit(game, GREEN[GREEN.indexOf(l.unit) + 1]);
}

function dodge(game) {
  const s = game.state,
    l = s.lesson,
    final = l.unit === 'final';
  const index = final ? l.volleys + 1 : l.dodges;
  l.attempt ??= note(game, {
    count: index + 1,
    travel: BLACK_TRAVEL[index],
    delay: index === 0 ? 750 : 400,
    id: 'tutorial_dodge',
  });
  const g = l.attempt.g;
  if (g.hadHit) {
    l.failures++;
    // Rehearse a missed lane on the green disk. The solo phrase keeps
    // its order even if the player stands still through both volleys.
    if (!final) {
      l.retry = 'black';
      step(game, 'dodge', { delay: 750 });
      return;
    }
  } else if (g.result === 'dodged') l.dodges++;
  else return;
  l.volleys++;
  l.retry = null;
  if (index < BLACK_TRAVEL.length - 1) step(game, 'dodge', { delay: 650 });
  else if (final) step(game, 'rest', { delay: FINAL_REST });
  else step(game, 'resume_tune');
}

function offerGold(game, delay, angle = null) {
  const s = game.state,
    l = s.lesson;
  const next = GOLD[l.round][l.catches];
  const target = angle ?? wrapAngle(s.angle + next.offset);
  // Keep the same circle from placement through flight and reflection.
  // The next straight flight is already known before it is launched.
  l.previewFlight = {
    parryable: true,
    style: 'straight',
    travel: next.travel,
    launchAt: 0,
    contactAt: next.travel,
  };
  step(game, 'gold_move', { angle: target, delay });
}

function aimGold(game) {
  const s = game.state,
    l = s.lesson;
  const { cue, travel } = GOLD[l.round][l.catches];
  // The first circle is already anchored at the player's original
  // position. Give extra travel time on the first offset invitation.
  const angle = l.targetAngle;
  if (
    l.unit === 'resonance' &&
    l.catches === 1 &&
    !l.retry &&
    s.time < l.readyAt + 1400 &&
    Math.abs(wrapAngle(angle - s.angle)) > TAP_HALF
  )
    return;
  step(game, 'gold_tap', { angle });
  l.attempt = note(game, { gold: true, angle, travel, delay: cue });
}

function receiveGold(game) {
  const s = game.state,
    l = s.lesson,
    g = l.attempt.g;
  if (g.result === 'parried') {
    if (!g.returnedHits) return;
    l.catches++;
    l.retry = null;
    if (l.catches < GOAL) {
      offerGold(game, 430);
      return;
    }
    if (l.unit === 'resonance') {
      step(game, 'resume_tune');
      return;
    }
    l.openedAt = s.breakStartedAt;
    l.waitingForTune = l.unit === 'opening' && s.channel?.stage !== 'channel';
    step(game, 'break_tune');
  } else if (g.hadHit || g.result === 'missed') {
    l.failures++;
    l.retry = 'gold';
    offerGold(game, 640, l.targetAngle);
  }
}

export function advanceTutorial(game) {
  const s = game.state,
    l = s.lesson;
  if (!l || s.status !== 'playing' || s.phaseTransitionUntil) return;
  if (l.step === 'reset') {
    drain(game);
    return;
  }
  if (s.channel?.stage === 'channel') {
    l.reminderSince = s.time;
    l.waitingForTune = false;
  }
  // Every live step can finish by filling the disk, including a rest or
  // retry. Tuning through a missed note is slower but always a valid route.
  const duet = tutorialBuildsStrain(s);
  const end = duet ? roundEnd(l) : tutorialTarget(s);
  if (s.influence >= end - 1e-8 && resolved(s)) {
    if (!duet) completeDisk(game);
    else if (l.round) game._finishPhase();
    else beginUnit(game, l.unit, 1);
    return;
  }
  if (s.time < l.readyAt) return;
  switch (l.step) {
    case 'tune':
      if (l.unit === 'final' && s.influence >= l.roundStart + FINAL_INTRO - 1e-8) {
        step(game, 'dodge');
        dodge(game);
      }
      break;
    case 'dodge':
      dodge(game);
      break;
    case 'rest':
      offerGold(game, 0);
      break;
    case 'gold_move':
      aimGold(game);
      break;
    case 'gold_tap':
      receiveGold(game);
      break;
    case 'break_tune':
      if (s.time >= s.breakUntil) step(game, 'resume_tune');
      break;
  }
}

// Match the engine's tangential parry ellipse. Invert the straight note's
// radial motion at its first intersection with the stationary guard.
function firstCatch(g, delta) {
  if (Math.abs(delta) < 1e-8) return g.contactAt;
  const cs = Math.cos(delta),
    sn = Math.sin(delta),
    r = C.normalHitRadius + noteRadius(g),
    t = r + C.parryLateralReach;
  const a = (cs * cs) / (r * r) + (sn * sn) / (t * t),
    b = (-2 * C.normalRadius * cs) / (r * r),
    c = (C.normalRadius * C.normalRadius) / (r * r) - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const radius = (-b - Math.sqrt(disc)) / (2 * a),
    q = (radius - 0.18) / (C.normalRadius - r - 0.18);
  const u = q >= 1 ? 1 + (q - 1) / 1.9 : (-0.75 + Math.sqrt(0.5625 + q)) / 0.5;
  return g.launchAt + u * g.travel;
}

// Convert the earliest valid tap to the head position on this particular
// flight. The highlighted patch moves with the lane, never with the camera.
function approachRadius(s, g) {
  const at = g.contactAt - s.tuning.parryWindow + 10;
  const progress = travelProgress(g.style, (at - g.launchAt) / g.travel);
  return 0.18 + (C.normalRadius - C.normalHitRadius - noteRadius(g) - 0.18) * progress;
}

function inRange(s, g, delta) {
  return (
    Math.abs(delta) <= TAP_HALF &&
    s.time >= firstCatch(g, delta) - s.tuning.parryWindow + 10 &&
    s.time <= g.contactAt + s.tuning.lateParryWindow
  );
}

// One card per disk. The last line stays in the same location during
// retries. The timing cue only changes its emphasis, never its wording.
function card(visual, prompt, touchPrompt = prompt) {
  return { visual, prompt, touchPrompt };
}
const COPY = {
  tune: card(
    'tune',
    '조율로 울림을 고리까지 채우세요\n스페이스바를 꾹 누르세요',
    '조율로 울림을 고리까지 채우세요\n가운데 버튼을 꾹 누르세요'
  ),
  dodge: card(
    'avoid',
    'A · D 또는 ← →로 이동\n검은 음표를 피하세요\n피한 뒤엔 꾹 눌러 조율하세요',
    '좌우 버튼으로 이동\n검은 음표를 피하세요\n피한 뒤엔 꾹 눌러 조율하세요'
  ),
  resonance: card(
    'gold',
    '좌우로 이동해 노란 원에 서세요\n황금 음표가 들어오면 Space를 짧게\n공명 뒤엔 꾹 눌러 조율하세요',
    '좌우로 이동해 노란 원에 서세요\n황금 음표가 들어오면 가운데 버튼을 짧게\n공명 뒤엔 꾹 눌러 조율하세요'
  ),
  opening: card(
    'break',
    '공명을 이어 가면 빈틈이 열려요\n빈틈엔 조율이 두 배 빨라요\n꾹 눌러 울림을 채우세요'
  ),
  intro: card('intro', '그럼 직접 해 볼까요?'),
  final: card(
    'final',
    '검은 음표는 좌우로 피하세요\n황금 음표는 짧게 눌러 공명하세요\nSpace를 꾹 눌러 조율하세요',
    '검은 음표는 좌우로 피하세요\n황금 음표는 짧게 눌러 공명하세요\n가운데 버튼을 꾹 눌러 조율하세요'
  ),
};

// Mark only the short stretch in which the stationary fork would be hit.
// The target lane remains fixed after moving. These marks never collide.
function blackLanes(s, l) {
  const g = l.step === 'dodge' ? l.attempt?.g : null;
  if (!g) return null;
  if (g.result !== 'pending' || s.time > g.contactAt + 150) return null;
  const width = Math.asin((C.normalHitRadius + noteRadius(g)) / C.normalRadius);
  const threatened = g.laneOffsets.some((a) => Math.abs(wrapAngle(s.angle - g.aimAngle - a)) <= width);
  return { first: g.aimAngle, count: g.count, width, offsets: g.laneOffsets, threatened };
}

// A gap between black notes has no lane. Keep a single explicit target so
// the UI always passes a boolean force to DOMTokenList.toggle, even on retry.
export function lessonButtonTarget(lesson, moveIntent = 0) {
  if (!lesson || lesson.cue === 'watch') return null;
  if (lesson.control === 'action') return 'action';
  if (lesson.control !== 'move') return null;
  if (lesson.step === 'dodge') return lesson.blackLanes?.threatened === true ? 'both' : null;
  const direction = lesson.cue === 'stop' ? moveIntent : lesson.direction;
  return direction < 0 ? 'left' : direction > 0 ? 'right' : null;
}

// Draw attention to the last line only during a safe tuning opportunity.
function remindTune(s, l) {
  if (
    s.status !== 'playing' ||
    s.channel?.stage === 'channel' ||
    s.tuneHeld ||
    s.hideIntent ||
    s.jumpStartedAt !== null ||
    s.moving ||
    l.step === 'intro' ||
    l.step === 'reset'
  )
    return false;
  const idle = s.time - l.reminderSince;
  if (l.step === 'break_tune') return idle >= 350;
  if (l.step === 'resume_tune' || (l.unit === 'final' && l.step === 'tune')) return idle >= 950;
  return false;
}

export function tutorialView(game) {
  const s = game.state,
    l = s.lesson;
  if (!l || s.status === 'finishing' || s.status === 'won' || s.phaseTransitionUntil) return null;
  const g = l.step === 'gold_tap' ? l.attempt.g : null;
  const delta = l.targetAngle == null ? Infinity : wrapAngle(s.angle - l.targetAngle);
  const gold = l.targetAngle != null,
    aligned = Math.abs(delta) <= TAP_HALF;
  const message = l.step === 'intro' ? 'intro' : l.unit,
    reflected = g?.result === 'parried';
  const held = s.actionHeld || s.guard.held;
  const needsRelease = !!(
    held &&
    gold &&
    !reflected &&
    (!g || s.time - s.guard.pressedAt >= C.actionHoldDelay)
  );
  const timingNow = !!(
    g &&
    g.result === 'pending' &&
    aligned &&
    !held &&
    game._standingForParry() &&
    s.time >= s.guard.readyAt &&
    inRange(s, g, delta)
  );
  const direction =
    gold && !aligned && !reflected ? Math.sign(delta) * (s.tuning.reverseMovement ? 1 : -1) : 0;
  const cue = needsRelease
    ? 'release'
    : l.step === 'reset' || l.step === 'rest' || l.step === 'intro' || reflected
      ? 'watch'
      : l.step === 'dodge' || direction
        ? 'move'
        : gold
          ? 'tap'
          : 'hold';
  const control = cue === 'move' ? 'move' : 'action';
  const goal =
    l.unit !== 'opening'
      ? null
      : gold
        ? 'parry'
        : l.step === 'break_tune' && s.time < s.breakUntil
          ? 'break'
          : null;
  const circleStart = gold ? approachRadius(s, g ?? l.previewFlight) : null;
  const chapter = l.unit === 'final' ? l.round : GREEN.indexOf(l.unit);
  return {
    unit: l.unit,
    round: l.round,
    chapter,
    chapters: l.unit === 'final' ? 2 : GREEN.length,
    phase: s.phase,
    step: l.step,
    checkpoint: null,
    coaching: false,
    coachElapsed: 0,
    remindTune: remindTune(s, l),
    waitingForTune: l.waitingForTune,
    message,
    ...COPY[message],
    control,
    cue,
    direction,
    goal,
    needsRelease,
    retry: l.retry,
    landed: l.catches,
    required: GOAL,
    rangeStart: g && g.result === 'pending' ? circleStart : null,
    circleStart,
    targetAngle: l.targetAngle,
    targetKind: gold ? 'gold' : null,
    targetHalfWidth: TAP_HALF,
    aligned,
    timingNow,
    blackLanes: blackLanes(s, l),
    reflected,
    contactAt: g?.contactAt ?? null,
    success: reflected,
    failures: l.failures,
  };
}
