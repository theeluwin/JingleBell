/** 회전 빙하 조각의 다각형과 충돌 영역 */
import { polar, wrapAngle, polygonTouchesCircle } from './geometry.js';
import { ROLLING_BODY_RULES } from './rules.js';

// The beveled triangular slab has no leading edge. The same seven vertices
// define its collision boundary and the facets shown by the renderer.
const glacierProfiles = new Map();

function glacierProfile(inner, outer, halfWidth) {
  const key = `${inner}:${outer}:${halfWidth}`;
  let local = glacierProfiles.get(key);
  if (!local) {
    const wing = inner + (outer - inner) * 0.93;
    local = [
      { x: inner, y: 0 },
      polar(wing, -halfWidth),
      polar(outer, -0.82 * halfWidth),
      polar(outer, -0.3 * halfWidth),
      polar(outer, 0.3 * halfWidth),
      polar(outer, 0.82 * halfWidth),
      polar(wing, halfWidth),
    ];
    if (glacierProfiles.size >= 24) glacierProfiles.delete(glacierProfiles.keys().next().value);
    glacierProfiles.set(key, local);
  }
  return local;
}

function glacierBladePolygon(inner, outer, halfWidth, _direction = 1, angle = 0) {
  const local = glacierProfile(inner, outer, halfWidth);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return local.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

// The blades share a rigid mesh. Inverse-rotate the fork into that mesh
// rather than building up to four transformed polygons per 5 ms substep.
function glacierContact(h, time, playerAngle, pg) {
  const inner = h.innerRadius ?? 0.7,
    outer = h.outerRadius ?? ROLLING_BODY_RULES.snowOuter;
  const profile = glacierProfile(inner, outer, h.angularHalfWidth ?? 0.18);
  const direction = h.direction || 1,
    distance = Math.max(0, Math.min(h.duration, time - h.contactAt)) / 1000;
  const aim =
    h.frozenAt != null && time >= h.frozenAt
      ? h.frozenAngle
      : wrapAngle(
          h.aimAngle +
            (h.startOffset ?? -direction * 1.12) +
            direction * (h.angularSpeed ?? 1.15) * distance
        );
  const slices = h.slices || 3;
  for (let i = 0; i < slices; i++) {
    if (h.brokenSlices?.includes(i)) continue;
    const angle = playerAngle - wrapAngle(aim + (i * Math.PI * 2) / slices);
    if (
      polygonTouchesCircle(
        profile,
        pg.radius * Math.cos(angle),
        pg.radius * Math.sin(angle),
        pg.hitRadius
      )
    )
      return true;
  }
  return false;
}
export { glacierBladePolygon, glacierContact };
