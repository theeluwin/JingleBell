/** 현을 따라 움직이는 음표, 캔디와 시간에 따른 이동률 */
import { CONFIG } from '../data.js';
import { clamp, wrapAngle } from './geometry.js';
import { ARC_RETIRE_RULES } from './rules.js';

// The last bell can send a straight chord through the disk. Its first ring
// contact is still authored by angle/time, but its line misses the centre and
// meets the ring again. All preview, collision and lifetime geometry uses this
// one construction; the second invitation is not a retargeted projectile.
function chordGeometry(p) {
  const angle = p.angle ?? p.aimAngle ?? 0,
    radius = p.radius ?? (p.parryable ? 0.031 : CONFIG.bulletRadius);
  const r = CONFIG.normalRadius + CONFIG.normalHitRadius + radius,
    inner = CONFIG.normalRadius - CONFIG.normalHitRadius - radius;
  // The line must actually enter the standing player's inner contact circle.
  // Otherwise a near-tangent chord would not have a separate second approach.
  const maxSkew = Math.asin(Math.max(0, (inner - 0.012) / r)),
    skew = clamp(p.chordSkew ?? 0.84, -maxSkew, maxSkew);
  const c = Math.cos(angle),
    s = Math.sin(angle),
    cs = Math.cos(skew),
    sn = Math.sin(skew);
  const direction = { x: -c * cs - s * sn, y: -s * cs + c * sn },
    entry = { x: r * c, y: r * s, angle: wrapAngle(angle) };
  const closestRadius = Math.abs(r * sn),
    sourceRadius = Math.max(r + 0.05, p.sourceRadius ?? 1.42);
  const lead = Math.sqrt(Math.max(0, sourceRadius ** 2 - closestRadius ** 2)) - r * cs;
  const travel = Math.max(1, p.contactAt - p.launchAt),
    speed = lead / travel,
    mid = r * cs;
  const source = { x: entry.x - direction.x * lead, y: entry.y - direction.y * lead };
  source.angle = Math.atan2(source.y, source.x);
  const along = (distance) => {
    const q = { x: entry.x + direction.x * distance, y: entry.y + direction.y * distance };
    q.angle = Math.atan2(q.y, q.x);
    return q;
  };
  const innerHalf = Math.sqrt(Math.max(0, inner ** 2 - closestRadius ** 2)),
    second = mid + innerHalf,
    outerLength = 2 * mid,
    ringHalf = Math.sqrt(Math.max(0, CONFIG.normalRadius ** 2 - closestRadius ** 2));
  // The outgoing collision begins at the INNER contact circle. Waiting until
  // the outer circle would make the displayed second parry time too late.
  const exit = along(second),
    exitAt = p.contactAt + second / speed,
    outerExit = along(outerLength),
    outerExitAt = p.contactAt + outerLength / speed;
  const innerEntry = along(mid - innerHalf),
    innerEntryAt = p.contactAt + (mid - innerHalf) / speed;
  const ringEntry = along(mid - ringHalf),
    ringExit = along(mid + ringHalf),
    ringEntryAt = p.contactAt + (mid - ringHalf) / speed,
    ringExitAt = p.contactAt + (mid + ringHalf) / speed;
  const closestAt = p.contactAt + mid / speed,
    endAt = outerExitAt + travel + 120;
  return {
    source,
    entry,
    exit,
    outerExit,
    ringEntry,
    ringExit,
    innerEntry,
    direction,
    speed,
    closestRadius,
    closestAt,
    contactRadius: r,
    innerContactRadius: inner,
    exitAt,
    secondContactAt: exitAt,
    secondContactPoint: exit,
    outerExitAt,
    ringEntryAt,
    ringExitAt,
    innerEntryAt,
    endAt,
  };
}

// Exterior bits use one immutable source/target frame. Campaign candy is in
// world space and stops at its visible target just inside the rail. Legacy
// ray fixtures may omit stopAtTarget and retain the full two-crossing line.
function bitGeometry(p) {
  const source = { x: p.sourceX ?? 0, y: p.sourceY ?? -1.42 },
    target = { x: p.targetX ?? 0, y: p.targetY ?? 0 };
  const dx = target.x - source.x,
    dy = target.y - source.y,
    length = Math.hypot(dx, dy),
    fallback = Math.hypot(source.x, source.y) || 1;
  const direction =
    length > 1e-9
      ? { x: dx / length, y: dy / length }
      : { x: -source.x / fallback, y: -source.y / fallback };
  const projection = source.x * direction.x + source.y * direction.y,
    closestRadius = Math.abs(source.x * direction.y - source.y * direction.x);
  const radius = p.radius ?? CONFIG.bulletRadius,
    contactRadius = CONFIG.normalRadius + CONFIG.normalHitRadius + radius,
    innerContactRadius = Math.max(0.001, CONFIG.normalRadius - CONFIG.normalHitRadius - radius);
  const crossing = (r) => {
    const d = r * r - closestRadius * closestRadius;
    if (d < 0) return null;
    const root = Math.sqrt(Math.max(0, d));
    return { near: -projection - root, far: -projection + root };
  };
  const outer = crossing(contactRadius),
    inner = crossing(innerContactRadius),
    ring = crossing(CONFIG.normalRadius);
  const valid = Boolean(outer && outer.near > 1e-8 && outer.far > outer.near && length > 1e-9),
    travel = Math.max(1, p.contactAt - p.launchAt);
  const first = valid ? outer.near : 0,
    speed = valid ? (p.stopAtTarget ? length : first) / travel : 0;
  const at = (distance) => {
    const q = { x: source.x + direction.x * distance, y: source.y + direction.y * distance };
    q.angle = Math.atan2(q.y, q.x);
    return q;
  };
  const time = (distance) => (speed > 0 ? p.launchAt + distance / speed : p.launchAt);
  const entry = at(first),
    innerEntry = at(inner?.near ?? first),
    exit = at(inner?.far ?? outer?.far ?? first),
    outerExit = at(outer?.far ?? first);
  const ringEntry = at(ring?.near ?? first),
    ringExit = at(ring?.far ?? first),
    closestAt = time(Math.max(0, -projection));
  const innerEntryAt = time(inner?.near ?? first),
    exitAt = time(inner?.far ?? outer?.far ?? first),
    outerExitAt = time(outer?.far ?? first),
    ringEntryAt = time(ring?.near ?? first),
    ringExitAt = time(ring?.far ?? first);
  const endAt = valid
    ? p.stopAtTarget
      ? p.contactAt
      : outerExitAt + Math.max(120, travel * 0.8)
    : p.launchAt;
  return {
    valid,
    space: p.space || 'world',
    stopsAtTarget: !!p.stopAtTarget,
    source: { ...source, angle: Math.atan2(source.y, source.x) },
    target,
    direction,
    speed,
    entry,
    innerEntry,
    exit,
    outerExit,
    ringEntry,
    ringExit,
    closestRadius,
    closestAt,
    contactRadius,
    innerContactRadius,
    innerEntryAt,
    exitAt,
    secondContactAt: exitAt,
    secondContactPoint: exit,
    outerExitAt,
    ringEntryAt,
    ringExitAt,
    endAt,
  };
}

function travelProgress(style, p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1 + (p - 1) * 1.9;
  if (style === 'brake') {
    if (p < 0.39) return 0.66 * (p / 0.39);
    if (p < 0.65) return 0.66;
    return 0.66 + 0.34 * ((p - 0.65) / 0.35) ** 2;
  }
  if (style === 'return') {
    if (p < 0.32) return 0.67 * (p / 0.32);
    if (p < 0.59) return 0.67 - 0.2 * ((p - 0.32) / 0.27);
    return 0.47 + 0.53 * ((p - 0.59) / 0.41) ** 1.75;
  }
  return p * p * 0.25 + p * 0.75;
}

// Keep the authored beats. All three approaches share the same slope at
// contact, including the last leg out of a pause or a reversal.
const arcContactSpeed = 0.68;

function arcFinalLeg(p, start, amount) {
  const y = (1 - p) / (1 - start),
    w = (arcContactSpeed * (1 - start)) / amount;
  // Start at rest and reach peak speed early in this leg.
  return 1 - amount * y * (w + (y * (5 - 4 * w - (2 - w) * y * y * y)) / 3);
}

function arcTravelProgress(style, p, travel = 1400) {
  if (p <= 0) return 0;
  if (p >= 1) {
    // Integrate (1 - t³)² from contact to rest. No radius correction at the rim.
    const span = ARC_RETIRE_RULES.visualTail / Math.max(1, travel),
      t = clamp((p - 1) / span),
      cube = t * t * t;
    return 1 + arcContactSpeed * span * t * (1 - cube * 0.5 + (cube * cube) / 7);
  }
  if (style === 'brake' || style === 'return') {
    const brake = style === 'brake',
      leg = brake ? 0.39 : 0.32,
      peak = brake ? 0.66 : 0.67;
    if (p < leg) {
      const x = p / leg;
      return peak * x * (1.65 - x * (0.3 + 0.35 * x));
    }
    if (brake) return p < 0.65 ? peak : arcFinalLeg(p, 0.65, 0.34);
    if (p < 0.59) {
      const x = (p - 0.32) / 0.27;
      return peak - 0.2 * x * x * (3 - 2 * x);
    }
    return arcFinalLeg(p, 0.59, 0.53);
  }
  // Integrate a descending speed from 1.87 to .68 times the mean.
  const y = 1 - p;
  return 1 - y * (arcContactSpeed + y * (0.045 + 0.275 * y * y));
}
export { chordGeometry, bitGeometry, travelProgress, arcTravelProgress };
