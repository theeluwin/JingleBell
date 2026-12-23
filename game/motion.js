/** 운동과 충돌 연산의 공개 API. 렌더러와 엔진이 같은 함수를 사용한다. */
export {
  clamp,
  wrapAngle,
  worldToView,
  polygonTouchesCircle,
  segmentDistanceSquared,
} from './physics/geometry.js';
export { NOTE_SIZE_RULES, ARC_RETIRE_RULES, ROLLING_BODY_RULES } from './physics/rules.js';
export { noteRadius, projectileEndAt } from './physics/notes.js';
export {
  advanceChaseAngle,
  HOMING_DEFAULTS,
  createHomingTrack,
  homingAngleAt,
  advanceReplyTrack,
  createSeekingTrack,
  advanceSeekingTrack,
  seekingPointAt,
} from './physics/homing.js';
export { chordGeometry, bitGeometry, travelProgress, arcTravelProgress } from './physics/paths.js';
export {
  radialFlightClear,
  sampleProjectile,
  pointAt as projectilePoint,
} from './physics/projectile.js';
export { arcRadiiAt, arcContour, arcDistanceSquared } from './physics/arcs.js';
export { projectileTouchesPlayer, projectileSweepTouchesPlayer } from './physics/collision.js';
export { playerGeometry } from './physics/player.js';
export { CRYSTAL_LANCE_RULES, crystalLancePolygon, crystalSeedPolygon } from './physics/crystal.js';
export { glacierBladePolygon } from './physics/glacier.js';
export { sampleHazard, hazardTouchesPlayer } from './physics/hazards.js';
