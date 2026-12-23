/** 음파의 곡면과 부채꼴 경계 */
import { clamp, wrapAngle, segmentDistanceSquared } from './geometry.js';
import { CONFIG } from '../data.js';

// Keep the arch similar from launch to disappearance. Narrower sound
// fronts bend more: 17%, 9.5% and 2% setback for 60°, 120° and 180°.
function arcDepth(halfAngle) {
  const span = clamp((halfAngle * 6) / Math.PI, 0, 3);
  return Math.min(0.17 * span, 0.17 - 0.075 * (span - 1));
}

function arcSetback(arc, center) {
  return arc.tapered ? center * arcDepth(arc.halfAngle) : 0;
}

// On the contact beat, the full warned angle can strike a fork seated
// at the rim, including the narrow tips on either side. This is a single
// timing check, never a lingering collider. Jumping through the front and
// stepping into it after the beat are resolved against the moving mesh.
function arcBeatContact(p, player, radius) {
  const r = Math.hypot(player.x, player.y);
  if (r + radius < CONFIG.normalRadius || r - radius > CONFIG.hiddenRadius) return false;
  const outside = Math.abs(wrapAngle(Math.atan2(player.y, player.x) - p.angle)) - p.arcHalfAngle;
  return outside <= 0 || (outside < Math.PI / 2 && r * Math.sin(outside) <= radius);
}

const tipWeight = (u) => u * u * (0.64 + 0.36 * u * u);

const arcTaper = (u) => Math.max(0, 1 - u * u) ** 0.7;

function arcRadiiAt(arc, u) {
  const center = arc.radialDistance ?? (arc.innerRadius + arc.outerRadius) / 2,
    half = (arc.outerRadius - arc.innerRadius) / 2;
  const v = clamp(u, -1, 1),
    axis = center - arcSetback(arc, center) * tipWeight(v),
    thickness = half * (arc.tapered ? arcTaper(v) : 1);
  return { innerRadius: Math.max(0, axis - thickness), outerRadius: axis + thickness };
}

// Legacy annular arcs use an exact flat-end distance. Pointed sound arcs
// use the shared profile sampled to an even polygon (including its peak).
// Player radius is applied separately; neither shape gains capsule wings.
const arcProfiles = new Map();

function arcProfile(arc, count) {
  const key = `${arc.halfAngle}:${arc.tapered ? 1 : 0}:${count}`;
  let profile = arcProfiles.get(key);
  if (profile) return profile;
  const size = (count + 1) * 2,
    c = new Float64Array(size),
    s = new Float64Array(size),
    w = new Float64Array(size),
    tip = new Float64Array(size);
  for (let i = 0; i <= count; i++) {
    const u = (2 * i) / count - 1,
      a = arc.halfAngle * u,
      t = arc.tapered ? arcTaper(u) : 1,
      j = size - 1 - i;
    c[i] = c[j] = Math.cos(a);
    s[i] = s[j] = Math.sin(a);
    w[i] = t;
    w[j] = -t;
    tip[i] = tip[j] = tipWeight(u);
  }
  profile = { size, c, s, w, tip };
  if (arcProfiles.size >= 32) arcProfiles.delete(arcProfiles.keys().next().value);
  arcProfiles.set(key, profile);
  return profile;
}

// Drawing uses a screen-size sample count. A zero-width warning draws only
// one side of the very same arch. Keep the cached basis internal.
function arcContour(arc, count, scale = 1, buffer = null) {
  const p = arcProfile(arc, count),
    center = arc.radialDistance,
    half = (arc.outerRadius - arc.innerRadius) / 2,
    setback = arcSetback(arc, center);
  // Only the renderer passes reusable local storage. Keep the public
  // default independent so earlier snapshots can never move.
  const points = buffer ?? [];
  points.length = half === 0 ? count + 1 : p.size;
  for (let i = 0; i < points.length; i++) {
    const r = Math.max(0, center - setback * p.tip[i] + half * p.w[i]) * scale;
    const point = (points[i] ??= [0, 0]);
    point[0] = r * p.c[i];
    point[1] = r * p.s[i];
  }
  return points;
}

function arcDistanceSquared(arc, x, y) {
  if (arc.tapered) {
    // Rotate the player once into the cached local mesh instead of rebuilding
    // hundreds of trig samples and vertex objects for every simulation step.
    const p = arcProfile(arc, Math.max(24, Math.ceil(arc.halfAngle / 0.015) * 2)),
      center = arc.radialDistance ?? (arc.innerRadius + arc.outerRadius) / 2,
      half = (arc.outerRadius - arc.innerRadius) / 2,
      setback = arcSetback(arc, center),
      c = Math.cos(arc.centerAngle),
      s = Math.sin(arc.centerAngle),
      px = x * c + y * s,
      py = y * c - x * s,
      last = p.size - 1,
      radial = Math.max(0, center - setback * p.tip[last] + half * p.w[last]);
    let ax = radial * p.c[last] - px,
      ay = radial * p.s[last] - py,
      distance = Infinity,
      inside = false;
    for (let i = 0; i < p.size; i++) {
      const r = Math.max(0, center - setback * p.tip[i] + half * p.w[i]),
        bx = r * p.c[i] - px,
        by = r * p.s[i] - py;
      distance = Math.min(distance, segmentDistanceSquared(ax, ay, bx, by, 0, 0));
      if (ay > 0 !== by > 0 && 0 < ((bx - ax) * -ay) / (by - ay) + ax) inside = !inside;
      ax = bx;
      ay = by;
    }
    return inside || distance <= 1e-10 ? 0 : distance;
  }
  const radius = Math.hypot(x, y),
    delta = wrapAngle(Math.atan2(y, x) - arc.centerAngle),
    clipped = clamp(delta, -arc.halfAngle, arc.halfAngle),
    difference = delta - clipped;
  const radial = clamp(radius * Math.cos(difference), arc.innerRadius, arc.outerRadius);
  return Math.max(0, radius * radius + radial * radial - 2 * radius * radial * Math.cos(difference));
}
export { arcRadiiAt, arcContour, arcDistanceSquared, arcBeatContact, arcProfile, arcSetback };
