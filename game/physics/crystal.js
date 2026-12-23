import physics from '../generated/physics.js';
/** 송곳의 외곽선과 충돌 영역 */
import { CONFIG } from '../data.js';
import { clamp, polygonTouchesCircle } from './geometry.js';

// The blade profile describes the ice. The tell below also allows for the
// width of the standing fork when projecting the danger onto the rail.
const CRYSTAL_LANCE_RULES = Object.freeze({
  stopRadius: CONFIG.crystalStopRadius,
  halfWidth: CONFIG.crystalHalfWidth,
  ...physics.crystal,
});

const frontCuts = [0, 0.25, 0.5, 0.75, 1].map((u) => [
  u,
  u / (1 + CRYSTAL_LANCE_RULES.concavity * (1 - u)),
]);

function crystalProfile(baseRadius, baseHalfWidth, stop) {
  // The rear bevel is cut once at full extension. Shortening the point
  // must never rescale its width or move its four outer vertices.
  const heel =
    baseRadius - Math.min(CRYSTAL_LANCE_RULES.backLength, Math.max(0, baseRadius - stop) * 0.22);
  const rail = clamp((CONFIG.normalRadius - stop) / Math.max(0.001, heel - stop), 0.5, 0.75);
  // The original knee was midway, with the last 26% of the width in the rear half.
  const weight = CRYSTAL_LANCE_RULES.kneeScale,
    railWidth =
      baseHalfWidth * CRYSTAL_LANCE_RULES.widthScale * (weight + (1 - weight) * (2 * rail - 1));
  return { heel, rail, railWidth };
}

function crystalLancePolygon(tipRadius, baseRadius, baseHalfWidth, angle = 0, stop = tipRadius) {
  const { heel, rail, railWidth } = crystalProfile(baseRadius, baseHalfWidth, stop);
  const heelWidth = railWidth / rail,
    length = (heel - tipRadius) * rail;
  const c = Math.cos(angle),
    s = Math.sin(angle),
    points = new Array(14);
  function pair(i, x, y) {
    points[i] = { x: c * x + s * y, y: s * x - c * y };
    points[13 - i] = { x: c * x - s * y, y: s * x + c * y };
  }
  for (let i = 0; i < frontCuts.length; i++)
    pair(i, tipRadius + length * frontCuts[i][0], railWidth * frontCuts[i][1]);
  pair(5, heel, heelWidth);
  pair(6, baseRadius, heelWidth * 0.67);
  return points;
}

// Find the edge of the fork's collision interval, not just the visible edge
// of the ice. Sample the same polygon and disk as crystalContact. The mesh
// is symmetric, so one bisection per distinct profile covers every arm.
const crystalAngles = new Map();

function crystalDangerAngle(base, half, stop) {
  const key = base + ':' + half + ':' + stop;
  const cached = crystalAngles.get(key);
  if (cached !== undefined) return cached;
  const hull = crystalLancePolygon(stop, base, half);
  let inside = 0,
    outside = Math.PI / 2;
  for (let i = 0; i < 34; i++) {
    const a = (inside + outside) * 0.5;
    if (
      polygonTouchesCircle(
        hull,
        CONFIG.normalRadius * Math.cos(a),
        CONFIG.normalRadius * Math.sin(a),
        CONFIG.normalHitRadius
      )
    )
      inside = a;
    else outside = a;
  }
  if (crystalAngles.size >= 16) crystalAngles.delete(crystalAngles.keys().next().value);
  crystalAngles.set(key, outside);
  return outside;
}

// The casting mesh is stationary in its local frame. Ice builds over its
// existing facets and only the front extends at contact.
function crystalSeedPolygon(
  tipRadius,
  baseRadius,
  baseHalfWidth,
  angle = 0,
  stop = CONFIG.crystalStopRadius
) {
  return crystalLancePolygon(tipRadius, baseRadius, baseHalfWidth, angle, stop);
}

function placeCrystal(points, angle) {
  if (angle === 0) return points;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return points.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

const crystalExpired = (h, time) =>
  time >= (h.endAt ?? h.contactAt + (h.duration ?? CONFIG.crystalDuration));

// Every active arm is a rigid copy of the same mirror-symmetric triangle.
// Fold the player into the closest arm's local frame, then apply the same
// polygon test there. A single private mesh covers both body queries and
// every tick of the hold; public views never expose this cache.
const crystalContactCache = new WeakMap();

function crystalContact(h, time, angle, pg) {
  if (crystalExpired(h, time)) return false;
  const age = time - h.contactAt;
  const stop = Math.max(CONFIG.crystalStopRadius, h.tipEndRadius ?? 0);
  const tip = age < 0 ? (h.tipStartRadius ?? 1.12) : stop;
  if (pg.radius < tip && (tip - pg.radius) ** 2 > pg.hitRadius ** 2 + 1e-10) return false;
  const origin =
    h.frozenAt != null && time >= h.frozenAt ? h.frozenAngle : h.aimAngle + (h.startOffset ?? 0);
  const step = (Math.PI * 2) / (h.arms || 1),
    delta = angle - origin,
    local = delta - step * Math.round(delta / step);
  const x = Math.cos(local) * pg.radius;
  if (x < tip && (tip - x) ** 2 > pg.hitRadius ** 2 + 1e-10) return false;
  const base = h.baseRadius ?? 1.5,
    half = h.baseHalfWidth ?? CONFIG.crystalHalfWidth;
  let cached = crystalContactCache.get(h);
  if (
    !cached ||
    cached.tip !== tip ||
    cached.base !== base ||
    cached.half !== half ||
    cached.stop !== stop
  ) {
    cached = { tip, base, half, stop, polygon: crystalLancePolygon(tip, base, half, 0, stop) };
    crystalContactCache.set(h, cached);
  }
  return polygonTouchesCircle(cached.polygon, x, Math.sin(local) * pg.radius, pg.hitRadius);
}
export {
  CRYSTAL_LANCE_RULES,
  crystalLancePolygon,
  crystalSeedPolygon,
  crystalExpired,
  placeCrystal,
  crystalDangerAngle,
  crystalContact,
};
