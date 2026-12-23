// Public catalog for both browser code and Node simulations.
// Author edits live under design/. The compiler resolves and validates references.
import design from './generated/campaign.js';

export const CAMPAIGN = design.campaign;
export const CONFIG = Object.freeze(design.config);
export const PICKUP_RULES = Object.freeze(design.items);
export const PATTERNS = design.patterns;
export const PATTERN_LIST = Object.values(PATTERNS);
export const STAGE_LIST = design.stages;
export const [TUTORIAL_BOSS, ...BOSS_LIST] = STAGE_LIST;
export const BOSSES = Object.fromEntries(BOSS_LIST.map((b) => [b.id, b]));
export const FIRST_BOSS = BOSS_LIST[0];
export const getBoss = (id) =>
  id === TUTORIAL_BOSS.id ? TUTORIAL_BOSS : Object.hasOwn(BOSSES, id) ? BOSSES[id] : undefined;
export const patternsForBoss = (id) => (getBoss(id) || FIRST_BOSS).patterns.map((key) => PATTERNS[key]);
export const SEQUENCE = FIRST_BOSS.normals;
export const DEFAULT_TUNING = Object.freeze({
  ...CAMPAIGN.controls,
  dualRods: CAMPAIGN.controls.playerLayout === 'opposite',
  parryWindow: CONFIG.parryWindow,
  lateParryWindow: CONFIG.lateParryWindow,
  parryRecovery: CONFIG.parryRecovery,
  hurtStun: CONFIG.hurtStun,
  moveLock: CONFIG.moveLock,
  tuneWarmup: CONFIG.tuneWarmup,
});
export const TUNING_LIMITS = Object.freeze({
  parryWindow: [100, 300, 5],
  lateParryWindow: [0, 120, 5],
  parryRecovery: [320, 650, 5],
  hurtStun: [0, 220, 5],
  moveLock: [0, 220, 5],
  tuneWarmup: [300, 1100, 10],
});
export function normalizeTuning(value = {}) {
  value = value && typeof value === 'object' ? value : {};
  const out = { ...DEFAULT_TUNING };
  for (const key of ['reverseMovement', 'autoTune', 'cameraWindow'])
    if (typeof value[key] === 'boolean') out[key] = value[key];
  // Explicit modern layouts win. The boolean is retained only for old debug
  // fixtures / integrations; multi-contact layouts remain comparison options.
  if (['single', 'opposite', 'trio'].includes(value.playerLayout)) out.playerLayout = value.playerLayout;
  else if (typeof value.dualRods === 'boolean')
    out.playerLayout = value.dualRods ? 'opposite' : 'single';
  out.dualRods = out.playerLayout === 'opposite';
  for (const [key, [min, max, step]] of Object.entries(TUNING_LIMITS)) {
    if (value[key] === DEFAULT_TUNING[key]) continue;
    const n = Number(value[key]);
    if (Number.isFinite(n) && value[key] !== null && value[key] !== '')
      out[key] = Math.round(Math.max(min, Math.min(max, n)) / step) * step;
  }
  out.parryRecovery = Math.max(out.parryRecovery, out.parryWindow + out.lateParryWindow + 90);
  return out;
}

// Backwards-compatible experimental fixture. No campaign note is substituted.
export const ELECTRIC_NOTES_ENABLED = false;
export function electricVariant(ordinary, enabled = ELECTRIC_NOTES_ENABLED) {
  if (!enabled) return ordinary;
  return {
    at: ordinary.at,
    travel: 2200,
    style: 'homing',
    curve: 0,
    spread: 0,
    count: 1,
    originCue: 'inside',
    parryable: false,
    target: 'track',
    layout: 'radial',
    homingTurnRate: 2.7,
    homingStopDistance: 0.34,
    homingLifetime: 1700,
    visual: 'electric',
    routeDirections: 1,
    offset: 0,
    authoredOffset: 0,
  };
}
