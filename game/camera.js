import { CAMPAIGN } from './data.js';
const TAU = Math.PI * 2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const CAMERA_HALF_WINDOW = CAMPAIGN.cameraHalfWindow;

// The player may move inside a fixed bottom arc. Only the excess beyond its
// boundary rotates the world; stopping or reversing never recenters the camera.
export function updateCameraAngle(playerAngle, previousCamera, halfWindow = 0) {
  const player = Number.isFinite(playerAngle) ? playerAngle : Math.PI / 2;
  const camera = Number.isFinite(previousCamera) ? previousCamera : Math.PI / 2 - player;
  const width = Math.max(0, Math.min(TAU / 4, Number.isFinite(halfWindow) ? halfWindow : 0));
  const offset = wrap(player + camera - Math.PI / 2),
    bounded = Math.max(-width, Math.min(width, offset));
  return wrap(camera - (offset - bounded));
}

export function worldToCamera(x, y, cameraAngle) {
  const c = Math.cos(cameraAngle),
    s = Math.sin(cameraAngle);
  return { x: x * c - y * s, y: x * s + y * c };
}
