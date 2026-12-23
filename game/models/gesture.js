// Visual motion is sampled from the game clock. Reduced motion attenuates
// a gesture but never changes when a note is released or a hazard hits.
import design from '../generated/models.js';
import { clamp } from './geometry.js';

// A phrase has a stable visual signature as well as a stable contact sequence.
// Shared by the mesh preparation and the small notation around the bell.
export function phraseCueProfile(encounter = {}) {
  const known = design.cues[encounter.id] || {},
    cue = encounter.cue || {},
    explicit = Object.hasOwn(cue, 'emblem');
  return {
    shape: cue.shape || known.shape || encounter.id || 'fork',
    emblem: explicit ? cue.emblem : (known.emblem ?? null),
    notes: cue.notes ?? (explicit ? null : known.notes) ?? null,
    motion: cue.motion ?? (explicit ? null : known.motion) ?? null,
    tilt: cue.tilt ?? (explicit ? 0 : known.tilt) ?? 0,
    pace: cue.pace ?? (explicit ? 95 : known.pace) ?? 95,
  };
}

function swingOf(motion, elapsed, beat) {
  switch (motion) {
    case 'swing':
      return beat * 0.16;
    case 'volley':
      return beat * 0.2;
    case 'double':
      return Math.sin(elapsed / 45) * 0.065;
    case 'alternate':
      return beat * 0.075;
    case 'fall':
      return Math.sin(elapsed / 145) * 0.045;
    case 'crown':
      return Math.sin(elapsed / 210) * 0.06;
    case 'choice':
      return 0;
    default:
      return beat * 0.025;
  }
}

function twistOf(motion, elapsed) {
  switch (motion) {
    case 'orbit':
      return Math.sin(elapsed / 145) * 0.2;
    case 'cross':
      return -Math.sin(elapsed / 105) * 0.23;
    case 'lean':
      return 0.14;
    case 'fall':
      return 0.17;
    case 'bridge':
      return -0.14;
    default:
      return 0;
  }
}

export function phasePose(boss) {
  const transition = !!boss?.transitioning,
    completing = !!boss?.completing;
  const tp = clamp(boss?.transitionProgress),
    cq = clamp(boss?.completionProgress);
  const fold = transition
      ? Math.sin((clamp(tp / 0.24) * Math.PI) / 2) * (1 - clamp((tp - 0.24) / 0.14))
      : completing
        ? Math.sin((clamp(cq / 0.15) * Math.PI) / 2) * (1 - clamp((cq - 0.15) / 0.11)) * 0.65
        : 0,
    leap = transition
      ? Math.sin(clamp((tp - 0.22) / 0.46) * Math.PI)
      : completing
        ? Math.sin(clamp((cq - 0.13) / 0.42) * Math.PI) * 0.8
        : 0,
    landing =
      transition && tp > 0.65
        ? Math.sin((tp - 0.65) * Math.PI * 11) * Math.exp(-(tp - 0.65) * 9) * clamp((1 - tp) / 0.12)
        : completing && cq > 0.55
          ? Math.sin((cq - 0.55) * Math.PI * 12) *
            Math.exp(-(cq - 0.55) * 11) *
            clamp((0.83 - cq) / 0.12)
          : 0;

  return { transition, completing, completionProgress: cq, fold, leap, landing };
}

export function sampleGesture(v, time, done, reduced, transition, completing) {
  const pressure = clamp(v.boss?.tuningPressure);
  const normalPrep =
      v.encounter?.kind === 'normal' && time < v.encounter.firstContactAt - 300 && !v.boss?.breaking,
    tell =
      (v.hazards || []).some((h) => h.phase === 'tell' && h.kind !== 'echo') ||
      (v.hazard?.kind !== 'echo' && v.hazard?.phase === 'tell') ||
      normalPrep;
  const hazards = v.hazards?.length ? v.hazards : v.hazard ? [v.hazard] : [],
    hazard = hazards.find((h) => h.phase === 'tell' && h.kind !== 'echo'),
    anticipation = hazard
      ? clamp(1 - (hazard.contactAt - time) / Math.max(1, hazard.tellDuration || 700))
      : 0,
    laser = hazards.find((h) => h.kind === 'laser' && h.phase === 'active'),
    laserLoad = laser ? clamp((time - laser.contactAt) / 110) * clamp((laser.endAt - time) / 160) : 0;
  const cue = phraseCueProfile(v.encounter || {}),
    elapsed = v.encounter?.elapsed || 0,
    prep = normalPrep
      ? clamp(elapsed / 110) * clamp((v.encounter.firstContactAt - time - 300) / 140)
      : 0,
    beat = Math.sin(elapsed / cue.pace),
    prepMotion = reduced ? 0.25 : 1;
  const chargeDuration = Math.max(0, v.encounter?.cue?.chargeDuration || 0),
    chargePrep =
      chargeDuration > 0 && elapsed < chargeDuration && !v.boss?.breaking && !transition && !completing
        ? clamp(elapsed / chargeDuration) ** 2
        : 0;

  const prepSwing = (cue.tilt + swingOf(cue.motion, elapsed, beat)) * prep * prepMotion;
  const prepTwist = twistOf(cue.motion, elapsed) * prep * prepMotion;
  const { twistShapes, twistPatterns, heldPatterns } = design.gesture;
  const id = v.encounter?.id;
  const twisty = twistShapes.includes(cue.shape) || twistPatterns.includes(id);
  const held = cue.motion === 'held' || heldPatterns.includes(id);
  const idle = Math.sin(time / (done ? 1450 : 790)) * (reduced ? 0.013 : done ? 0.032 : 0.052),
    tremble =
      (!tell && !completing ? Math.sin(time / 31) * pressure * (reduced ? 0.002 : 0.013) : 0) +
      (tell ? Math.sin(time / (held ? 35 : 22)) * (reduced ? 0.007 : 0.029 + anticipation * 0.044) : 0) +
      laserLoad * Math.sin(time / 19) * (reduced ? 0.003 : 0.014) +
      chargePrep * Math.sin(time / 15) * (reduced ? 0.003 : 0.025),
    windup =
      -chargePrep * (reduced ? 0.025 : 0.18) -
      anticipation ** 3 * (reduced ? 0.035 : hazard?.kind === 'laser' ? 0.38 : 0.29) -
      laserLoad * (reduced ? 0.02 : 0.08);
  return {
    cue,
    tell,
    twisty,
    idle,
    tremble,
    windup,
    anticipation,
    prep,
    chargePrep,
    prepSwing,
    prepTwist,
  };
}
