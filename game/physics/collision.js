/** 점과 구간에 대한 투사체 충돌 검사 */
import { sampleProjectile, pointAt } from './projectile.js';
import { polar, segmentDistanceSquared, polygonTouchesOrigin, clamp } from './geometry.js';
import { arcBeatContact, arcDistanceSquared, arcProfile, arcSetback } from './arcs.js';
import { ARC_RETIRE_RULES } from './rules.js';
import { arcTravelProgress } from './paths.js';
import { CONFIG } from '../data.js';

// Legacy capsules remain available to geometry fixtures; campaign sound waves
// use the tapered arc shared with rendering.
function projectileTouchesPlayer(p, time, angle, pg) {
  const q = sampleProjectile(p, time);
  if (!q.active) return false;
  const player = polar(pg.radius, angle),
    reach = q.radius + pg.hitRadius;
  if (q.arc) {
    if (p.visual === 'soundArc' && time === p.contactAt && arcBeatContact(p, player, pg.hitRadius))
      return true;
    return arcDistanceSquared(q.arc, player.x, player.y) <= pg.hitRadius ** 2 + 1e-10;
  }
  return (
    segmentDistanceSquared(q.bodyA.x, q.bodyA.y, q.bodyB.x, q.bodyB.y, player.x, player.y) <=
    reach * reach + 1e-10
  );
}

function arcBoundary(arc, player, count, out) {
  const p = arcProfile(arc, count),
    center = arc.radialDistance ?? (arc.innerRadius + arc.outerRadius) / 2,
    half = (arc.outerRadius - arc.innerRadius) / 2,
    setback = arcSetback(arc, center),
    c = Math.cos(arc.centerAngle),
    s = Math.sin(arc.centerAngle);
  for (let i = 0; i < p.size; i++) {
    const r = Math.max(0, center - setback * p.tip[i] + half * p.w[i]),
      x = r * p.c[i],
      y = r * p.s[i];
    out[2 * i] = x * c - y * s - player.x;
    out[2 * i + 1] = x * s + y * c - player.y;
  }
  return out;
}

function projectileArcAt(p, time) {
  const q = pointAt(p, time),
    r = Math.hypot(q.x, q.y);
  return {
    centerAngle: Math.atan2(q.y, q.x),
    radialDistance: r,
    innerRadius: Math.max(0, r - p.radius),
    outerRadius: r + p.radius,
    halfAngle: Math.min(Math.PI, p.arcHalfAngle),
    tapered: p.visual === 'soundArc',
  };
}

const arcSweepScratch = {
  a: new Float64Array(0),
  b: new Float64Array(0),
  quad: [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ],
};

function sweptArcTouchesPlayer(p, fromTime, time, oldPlayer, newPlayer, playerRadius) {
  // The simulation supplies <=5ms steps. Subdivide longer oracle/test queries
  // too, then sweep corresponding boundary edges rather than just the centre.
  const steps = Math.max(1, Math.ceil(Math.abs(time - fromTime) / 5)),
    count =
      p.visual === 'soundArc'
        ? Math.max(24, Math.ceil(Math.min(Math.PI, p.arcHalfAngle) / 0.015) * 2)
        : Math.max(2, Math.ceil((2 * Math.min(Math.PI, p.arcHalfAngle)) / 0.025));
  const length = (count + 1) * 4;
  if (arcSweepScratch.a.length < length) {
    arcSweepScratch.a = new Float64Array(length);
    arcSweepScratch.b = new Float64Array(length);
  }
  let a = projectileArcAt(p, fromTime),
    player = oldPlayer,
    boundary = arcBoundary(a, player, count, arcSweepScratch.a),
    nextBuffer = arcSweepScratch.b;
  if (arcDistanceSquared(a, player.x, player.y) <= playerRadius ** 2 + 1e-10) return true;
  for (let step = 1; step <= steps; step++) {
    const progress = step / steps,
      b = projectileArcAt(p, fromTime + (time - fromTime) * progress);
    const nextPlayer = {
        x: oldPlayer.x + (newPlayer.x - oldPlayer.x) * progress,
        y: oldPlayer.y + (newPlayer.y - oldPlayer.y) * progress,
      },
      next = arcBoundary(b, nextPlayer, count, nextBuffer);
    if (arcDistanceSquared(b, nextPlayer.x, nextPlayer.y) <= playerRadius ** 2 + 1e-10) return true;
    // The chord approximation has a bounded radial error (<.0002R for these
    // authored arcs). Inflate only by that error, never by the note half-width.
    const error =
        Math.max(a.outerRadius, b.outerRadius) *
        (1 - Math.cos(Math.min(Math.PI, p.arcHalfAngle) / count)),
      reach = playerRadius + error;
    const quad = arcSweepScratch.quad;
    for (let i = 0; i < length; i += 2) {
      const j = (i + 2) % length;
      quad[0].x = boundary[i];
      quad[0].y = boundary[i + 1];
      quad[1].x = boundary[j];
      quad[1].y = boundary[j + 1];
      quad[2].x = next[j];
      quad[2].y = next[j + 1];
      quad[3].x = next[i];
      quad[3].y = next[i + 1];
      if (polygonTouchesOrigin(quad, reach)) return true;
    }
    a = b;
    player = nextPlayer;
    nextBuffer = boundary;
    boundary = next;
  }
  return false;
}

function projectileSweepTouchesPlayer(
  p,
  fromTime,
  time,
  oldPlayer,
  newPlayer,
  playerRadius,
  fromPoint,
  toPoint
) {
  // A fading half-front must release the opposite half before the next one
  // arrives. Clip both motion and the player's segment to the physical tail;
  // the last 100ms of its visible fade is harmless, including coarse queries.
  if (p.visual === 'soundArc') {
    if (p.removed || p.returned || p.spentArc) return false;
    const start = Math.max(fromTime, p.launchAt),
      end = Math.min(time, p.endAt ?? Infinity, p.contactAt + ARC_RETIRE_RULES.dangerTail);
    if (end <= start || fromTime >= p.contactAt + ARC_RETIRE_RULES.dangerTail) return false;
    // The entire sweep is inside the largest reached disk and its two
    // sector half-planes. Reject separated player segments before building
    // the full moving polygon. The margin exceeds its chord error.
    if (
      !p.incoming &&
      !p.curve &&
      p.arcHalfAngle <= Math.PI / 2 &&
      ['straight', 'brake', 'return'].includes(p.style)
    ) {
      const reach = playerRadius + 0.0004;
      if (end < p.contactAt) {
        const finish = (end - p.launchAt) / (p.contactAt - p.launchAt);
        // A return may already have passed its first local peak.
        const q = Math.max(p.style === 'return' ? 0.67 : 0, arcTravelProgress(p.style, finish));
        const limit =
          0.18 + (CONFIG.normalRadius - CONFIG.normalHitRadius - p.radius - 0.18) * q + p.radius + reach;
        if (
          segmentDistanceSquared(oldPlayer.x, oldPlayer.y, newPlayer.x, newPlayer.y, 0, 0) >
          limit * limit
        )
          return false;
      }
      const left = p.angle - p.arcHalfAngle,
        lc = Math.cos(left),
        ls = Math.sin(left);
      if (lc * oldPlayer.y - ls * oldPlayer.x < -reach && lc * newPlayer.y - ls * newPlayer.x < -reach)
        return false;
      const right = p.angle + p.arcHalfAngle,
        rc = Math.cos(right),
        rs = Math.sin(right);
      if (rc * oldPlayer.y - rs * oldPlayer.x > reach && rc * newPlayer.y - rs * newPlayer.x > reach)
        return false;
    }
    const duration = Math.max(1e-9, time - fromTime),
      at = (t) => {
        const q = clamp((t - fromTime) / duration);
        return {
          x: oldPlayer.x + (newPlayer.x - oldPlayer.x) * q,
          y: oldPlayer.y + (newPlayer.y - oldPlayer.y) * q,
        };
      };
    if (start <= p.contactAt && p.contactAt <= end && arcBeatContact(p, at(p.contactAt), playerRadius))
      return true;
    return sweptArcTouchesPlayer(p, start, end, at(start), at(end), playerRadius);
  }
  if (p.arcHalfAngle > 0)
    return sweptArcTouchesPlayer(p, fromTime, time, oldPlayer, newPlayer, playerRadius);
  const reach = p.radius + playerRadius;
  if (!(p.halfWidth > 0)) {
    const a = fromPoint ?? pointAt(p, fromTime),
      b = toPoint ?? pointAt(p, time);
    return (
      segmentDistanceSquared(
        a.x - oldPlayer.x,
        a.y - oldPlayer.y,
        b.x - newPlayer.x,
        b.y - newPlayer.y,
        0,
        0
      ) <=
      reach * reach + 1e-10
    );
  }
  const a = sampleProjectile(p, fromTime),
    b = sampleProjectile(p, time);
  const vertices = [
    { x: a.bodyA.x - oldPlayer.x, y: a.bodyA.y - oldPlayer.y },
    { x: a.bodyB.x - oldPlayer.x, y: a.bodyB.y - oldPlayer.y },
    { x: b.bodyB.x - newPlayer.x, y: b.bodyB.y - newPlayer.y },
    { x: b.bodyA.x - newPlayer.x, y: b.bodyA.y - newPlayer.y },
  ];
  // Each game step is at most 5ms. The swept capsule is this endpoint quad
  // dilated by the note/player radius; its side edges catch a fast front that
  // crossed between observations, and the interior catches broad overlaps.
  return polygonTouchesOrigin(vertices, reach);
}
export { projectileTouchesPlayer, projectileSweepTouchesPlayer };
