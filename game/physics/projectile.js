/** 시각별 위치 및 꼬리 샘플과 충돌 후보 선별 */
import { travelProgress, bitGeometry, chordGeometry, arcTravelProgress } from './paths.js';
import { CONFIG } from '../data.js';
import { clamp, polar } from './geometry.js';
import { seekingPointAt, homingAngleAt, HOMING_DEFAULTS } from './homing.js';
import { projectileEndAt } from './notes.js';
import { ARC_RETIRE_RULES } from './rules.js';

// The player and a non-arc projectile each sweep one straight segment
// over a physics tick. Before contact, a radial lane's swept disk cannot
// reach any player segment wholly outside its furthest endpoint. A return
// note has an earlier peak. Allow that peak and the entire parry ellipse.
// Unknown motion styles deliberately use the exact sweep instead.
function radialFlightClear(p, time, innerEdge) {
  if (
    time >= p.contactAt ||
    p.incoming ||
    p.halfWidth > 0 ||
    p.arcHalfAngle > 0 ||
    p.visual === 'soundArc'
  )
    return false;
  switch (p.style) {
    case 'straight':
    case 'brake':
    case 'return':
    case 'split':
    case 'boomerang':
    case 'orbit':
    case 'curve':
      break;
    default:
      return false;
  }
  const progress = travelProgress(p.style, (time - p.launchAt) / (p.contactAt - p.launchAt));
  const limit = p.style === 'return' ? Math.max(0.67, progress) : progress;
  const center = 0.18 + (CONFIG.normalRadius - (CONFIG.normalHitRadius + p.radius) - 0.18) * limit;
  return center + p.radius + (p.parryable ? CONFIG.parryLateralReach : 0) + 1e-6 < innerEdge;
}

// For physics only. The lock fixes this ray for its entire flight. Keep
// a private copy separate from the mutable geometry given to renderers.
// Rebuild even for edited replay fixtures that reuse their projectile object.
const bitRays = new WeakMap();

function bitRay(p) {
  const saved = bitRays.get(p);
  if (
    saved &&
    saved.sourceX === p.sourceX &&
    saved.sourceY === p.sourceY &&
    saved.targetX === p.targetX &&
    saved.targetY === p.targetY &&
    saved.launchAt === p.launchAt &&
    saved.contactAt === p.contactAt &&
    saved.radius === p.radius &&
    saved.stopAtTarget === p.stopAtTarget
  )
    return saved;
  const { source, direction, speed, target } = bitGeometry(p);
  const reach = p.stopAtTarget ? Math.hypot(target.x - source.x, target.y - source.y) : Infinity;
  const ray = {
    source,
    direction,
    speed,
    reach,
    sourceX: p.sourceX,
    sourceY: p.sourceY,
    targetX: p.targetX,
    targetY: p.targetY,
    launchAt: p.launchAt,
    contactAt: p.contactAt,
    radius: p.radius,
    stopAtTarget: p.stopAtTarget,
  };
  bitRays.set(p, ray);
  return ray;
}

function pointAt(p, time, bit = null, axis = null) {
  if (p.returned) {
    const t = clamp((time - p.returnAt) / (p.returnDuration ?? 245));
    return { x: p.returnX * (1 - t) ** 1.7, y: p.returnY * (1 - t) ** 1.7 };
  }
  if (p.style === 'homing' && p.homingTrack?.kind === 'seeking') return seekingPointAt(p, time);
  if (p.style === 'chord') {
    const q = chordGeometry(p),
      distance = Math.max(0, time - p.launchAt) * q.speed;
    return { x: q.source.x + q.direction.x * distance, y: q.source.y + q.direction.y * distance };
  }
  if (p.style === 'bit') {
    const q = bit ?? bitRay(p);
    const reach =
      q.reach ??
      (p.stopAtTarget ? Math.hypot(q.target.x - q.source.x, q.target.y - q.source.y) : Infinity);
    const distance = Math.min(Math.max(0, time - p.launchAt) * q.speed, reach);
    return { x: q.source.x + q.direction.x * distance, y: q.source.y + q.direction.y * distance };
  }
  const u = (time - p.launchAt) / (p.contactAt - p.launchAt),
    q =
      p.visual === 'soundArc'
        ? arcTravelProgress(p.style, u, p.contactAt - p.launchAt)
        : travelProgress(p.style, u);
  const contactRadius =
    CONFIG.normalRadius + (p.incoming ? 1 : -1) * (CONFIG.normalHitRadius + p.radius);
  // An orbital chord does not disappear after its first possible contact. It
  // settles next to the rail and traverses real world angles until answered.
  if (p.style === 'orbit' && time >= p.contactAt) {
    const t = (time - p.contactAt) / 1000,
      settle = clamp((time - p.contactAt) / 140);
    return polar(contactRadius + (0.94 - contactRadius) * settle, p.angle + (p.orbitSpeed ?? 0.9) * t);
  }
  const sourceRadius = p.incoming ? (p.sourceRadius ?? 1.42) : 0.18;
  const r = sourceRadius + (contactRadius - sourceRadius) * q;
  if (axis) return { x: r * axis.x, y: r * axis.y };
  // A split note first shares one stem, then separates into its authored lanes.
  // The final lane is previewed before launch; it never retargets in flight.
  const split =
    p.style === 'split' ? (p.splitOffset ?? p.offset ?? 0) * (1 - clamp((u - 0.44) / 0.27)) : 0;
  const v = clamp(u),
    back =
      p.style === 'boomerang'
        ? (p.turnDirection || Math.sign(p.curve) || 1) * Math.PI * (1 - v * v * (3 - 2 * v))
        : 0;
  const a =
    p.style === 'homing'
      ? homingAngleAt(p, time)
      : p.angle - split + back + (p.curve || 0) * Math.sin(Math.PI * v);
  return polar(r, a);
}

const TRAIL_DELAYS = [110, 75, 40];

function sampleProjectile(p, time) {
  const bit = p.style === 'bit' ? bitGeometry(p) : undefined;
  const endAt =
      p.endAt ??
      (bit ? bit.endAt : p.style === 'chord' ? chordGeometry(p).endAt : projectileEndAt(p, p.radius)),
    soundArc = p.visual === 'soundArc',
    dangerEndAt = soundArc ? Math.min(endAt, p.contactAt + ARC_RETIRE_RULES.dangerTail) : endAt;
  const visible = time >= p.launchAt && !p.removed && (p.returned || time < endAt);
  // A straight lane and its three trail samples share the same axis.
  const axis = p.style === 'straight' && !p.curve && !p.returned ? polar(1, p.angle + 0) : null;
  const point = pointAt(p, time, bit, axis);
  const remaining = soundArc
      ? clamp((endAt - time) / Math.max(1, endAt - p.contactAt - ARC_RETIRE_RULES.fadeStart))
      : 1,
    fade = remaining * remaining * (3 - 2 * remaining);
  const alpha = p.returned
    ? clamp(1 - (time - p.returnAt - 250) / 150)
    : visible
      ? clamp((time - p.launchAt) / 80) * fade
      : 0;
  const trail =
    visible && p.visual !== 'candy' && p.style !== 'bit' && !p.tailless && !p.finalNote && !soundArc
      ? TRAIL_DELAYS.map((d) =>
          pointAt(p, Math.max(p.returned ? p.returnAt : p.launchAt, time - d), bit, axis)
        )
      : [];
  const before = pointAt(p, Math.max(p.returned ? p.returnAt : p.launchAt, time - 8), bit, axis);
  const angle = Math.atan2(point.y, point.x),
    dx = point.x - before.x,
    dy = point.y - before.y;
  const heading =
    p.style === 'homing' && !p.returned && p.homingTrack?.kind === 'seeking'
      ? point.heading
      : Math.hypot(dx, dy) > 1e-8
        ? Math.atan2(dy, dx)
        : angle + (p.incoming || p.returned ? Math.PI : 0);
  // Both directions remain physical until the authored contact tail expires.
  // An incoming note can still reach an inward-jumping player after crossing R.
  const halfWidth = Math.max(0, p.halfWidth || 0),
    tx = -Math.sin(angle) * halfWidth,
    ty = Math.cos(angle) * halfWidth;
  const bodyA = { x: point.x - tx, y: point.y - ty },
    bodyB = { x: point.x + tx, y: point.y + ty };
  const radialDistance = Math.hypot(point.x, point.y),
    arc =
      p.arcHalfAngle > 0
        ? {
            centerAngle: angle,
            radialDistance,
            innerRadius: Math.max(0, radialDistance - p.radius),
            outerRadius: radialDistance + p.radius,
            halfAngle: Math.min(Math.PI, p.arcHalfAngle),
            tapered: p.visual === 'soundArc',
          }
        : undefined;
  const homing = p.style === 'homing' && !p.returned,
    track = p.homingTrack;
  return {
    x: point.x,
    y: point.y,
    angle,
    heading,
    radius: p.radius,
    halfWidth,
    bodyA,
    bodyB,
    arc,
    bit,
    homing,
    homingLocked: homing && !!track?.locked && time >= (track.lockedAt ?? track.lockAt),
    homingStopDistance: track?.stopDistance,
    tailless: !!p.tailless,
    finalNote: !!p.finalNote,
    homingTurnRate: homing ? (track?.turnRate ?? p.homingTurnRate ?? HOMING_DEFAULTS.turnRate) : 0,
    homingTurnBudget: homing
      ? (track?.turnBudget ?? p.homingTurnBudget ?? HOMING_DEFAULTS.turnBudget)
      : 0,
    homingTurnUsed: homing ? track?.turnUsed || 0 : 0,
    homingLockFraction: homing
      ? (track?.lockFraction ?? p.homingLockFraction ?? HOMING_DEFAULTS.lockFraction)
      : 0,
    active: visible && !p.returned && !p.spentArc && time < dangerEndAt,
    alpha: visible ? alpha : 0,
    trail,
    endAt,
    dangerEndAt,
  };
}
export { radialFlightClear, sampleProjectile, pointAt };
