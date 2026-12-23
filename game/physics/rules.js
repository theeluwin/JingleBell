/** 렌더링과 충돌이 같은 위험 범위를 사용한다. */
import physics from '../generated/physics.js';
export const NOTE_SIZE_RULES = Object.freeze(physics.notes);
export const ARC_RETIRE_RULES = Object.freeze(physics.arc);
const { frostTrack, frostRadius, snowInner, snowOuter } = physics.rolling;
export const ROLLING_BODY_RULES = Object.freeze({
  frostCenter: frostTrack + frostRadius,
  frostRadius,
  snowInner,
  snowOuter,
});
