import physics from '../generated/physics.js';
/** 유도탄과 반발 음표의 회전 적분 및 이력 조회 */
import { wrapAngle, clamp } from './geometry.js';
import { CONFIG } from '../data.js';

// Tracking is a bounded angular motion, never a teleport to the player's
// newest position. Both the simulation and path oracle use this integration.
function advanceChaseAngle(angle, target, dt, speed = 1) {
  const delta = wrapAngle(target - angle),
    step = (Math.max(0, dt) * Math.max(0, speed)) / 1000;
  return wrapAngle(angle + clamp(delta, -step, step));
}

// Boss replies use angle history. Ordinary red notes use world coordinates.
const HOMING_DEFAULTS = Object.freeze(physics.reply);

function createHomingTrack(g, angle = g.aimAngle) {
  const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);
  const turnRate = clamp(finite(g.homingTurnRate, HOMING_DEFAULTS.turnRate), 0, 1.1),
    turnBudget = clamp(finite(g.homingTurnBudget, HOMING_DEFAULTS.turnBudget), 0, 0.45),
    lockFraction = clamp(finite(g.homingLockFraction, HOMING_DEFAULTS.lockFraction), 0, 0.7);
  return {
    angle: wrapAngle(angle),
    time: g.launchAt,
    turnRate,
    turnBudget,
    turnUsed: 0,
    lockFraction,
    lockAt: g.launchAt + (g.contactAt - g.launchAt) * lockFraction,
    locked: false,
    samples: [{ time: g.launchAt, angle: wrapAngle(angle) }],
  };
}

// Collision, display, historical trails and forecast sampling all read the
// same recorded world trajectory. The unsimulated future holds its last
// heading; it never invents a last-frame aim at the moving player.
function homingAngleAt(p, time) {
  if (p.homingTrack?.kind === 'seeking') {
    const q = seekingPointAt(p, time);
    return Math.atan2(q.y, q.x);
  }
  const track = p.homingTrack,
    samples = track?.samples;
  if (!samples?.length) return p.angle;
  if (time <= samples[0].time) return wrapAngle(samples[0].angle + (p.offset || 0));
  let lo = 0,
    hi = samples.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (samples[mid].time <= time) lo = mid;
    else hi = mid - 1;
  }
  const a = samples[lo],
    b = samples[lo + 1],
    mix = b ? clamp((time - a.time) / (b.time - a.time)) : 0;
  return wrapAngle(a.angle + (b ? wrapAngle(b.angle - a.angle) * mix : 0) + (p.offset || 0));
}

// Timed boss replies keep their authored radial arrival while continuing
// angular pursuit. Bounded acceleration makes the actual flight tangent
// continuous when the target starts, stops or reverses.
function advanceReplyTrack(track, target, time, targetFrom = target) {
  const from = track.time,
    total = Math.max(0, time - from);
  if (!total) return;
  const targetDelta = wrapAngle(target - targetFrom),
    targetVelocity = (targetDelta * 1000) / total;
  track.angularVelocity ??= 0;
  while (track.time < time - 1e-8) {
    const dt = Math.min(1, time - track.time),
      mix = clamp((track.time + dt / 2 - from) / total),
      aim = targetFrom + targetDelta * mix,
      error = wrapAngle(aim - track.angle),
      desired = clamp(targetVelocity + 20 * error, -track.turnRate, track.turnRate),
      before = track.angularVelocity;
    track.angularVelocity += clamp(desired - before, (-30 * dt) / 1000, (30 * dt) / 1000);
    const change = ((before + track.angularVelocity) * 0.5 * dt) / 1000;
    track.angle = wrapAngle(track.angle + change);
    track.turnUsed += Math.abs(change);
    track.time += dt;
    track.samples.push({ time: track.time, angle: track.angle, angularVelocity: track.angularVelocity });
  }
}

// Ordinary red notes each steer their own world-space velocity. They
// retain that velocity once near the player, so neither their position nor
// their tangent snaps when steering ends.
function createSeekingTrack(p) {
  const angle = p.angle,
    travel = Math.max(1, p.contactAt - p.launchAt),
    contactRadius = CONFIG.normalRadius - CONFIG.normalHitRadius - p.radius;
  return {
    kind: 'seeking',
    time: p.launchAt,
    x: 0.18 * Math.cos(angle),
    y: 0.18 * Math.sin(angle),
    heading: angle,
    speed: (contactRadius - 0.18) / travel,
    turnRate: Math.max(0.1, Math.min(4.2, p.homingTurnRate ?? 3.2)),
    stopDistance: Math.max(0.24, Math.min(0.6, p.homingStopDistance ?? 0.5)),
    lockAt: p.launchAt + (p.homingLifetime ?? 3100),
    locked: false,
    samples: [
      { time: p.launchAt, x: 0.18 * Math.cos(angle), y: 0.18 * Math.sin(angle), heading: angle },
    ],
  };
}

function advanceSeekingTrack(track, target, time, targetFrom = target) {
  const from = track.time,
    total = Math.max(0, time - from);
  if (!total) return;
  // The interpolation endpoints stay fixed for this physics step. Once
  // locked, keep the same integration and history but stop aiming at the player.
  const polarTarget = Number.isFinite(target.angle) && Number.isFinite(targetFrom.angle);
  const targetDelta = polarTarget && !track.locked ? wrapAngle(target.angle - targetFrom.angle) : 0;
  while (track.time < time - 1e-8) {
    const dt = Math.min(1, time - track.time),
      before = track.heading;
    let delta = 0;
    if (!track.locked) {
      const mix = clamp((track.time + dt / 2 - from) / total);
      const a = polarTarget ? targetFrom.angle + targetDelta * mix : 0;
      const r = polarTarget ? targetFrom.radius + (target.radius - targetFrom.radius) * mix : 0;
      const dx =
        (polarTarget ? r * Math.cos(a) : targetFrom.x + (target.x - targetFrom.x) * mix) - track.x;
      const dy =
        (polarTarget ? r * Math.sin(a) : targetFrom.y + (target.y - targetFrom.y) * mix) - track.y;
      if (Math.hypot(dx, dy) <= track.stopDistance || track.time >= track.lockAt) {
        track.locked = true;
        track.lockedAt = track.time;
      } else
        delta = clamp(
          wrapAngle(Math.atan2(dy, dx) - before),
          (-track.turnRate * dt) / 1000,
          (track.turnRate * dt) / 1000
        );
    }
    track.heading = wrapAngle(before + delta);
    // Integrate the circular arc of this bounded constant angular step exactly.
    const distance = track.speed * dt,
      half = delta / 2,
      scale = Math.abs(half) > 1e-9 ? Math.sin(half) / half : 1;
    track.x += distance * scale * Math.cos(before + half);
    track.y += distance * scale * Math.sin(before + half);
    track.time += dt;
    track.samples.push({ time: track.time, x: track.x, y: track.y, heading: track.heading });
  }
}

function seekingPointAt(p, time) {
  const t = p.homingTrack,
    a = t.samples;
  if (time <= a[0].time) return { x: a[0].x, y: a[0].y, heading: a[0].heading };
  // The current physics endpoint and most visible heads query the newest
  // sample. Older trail and replay queries still use the full history.
  const last = a[a.length - 1];
  if (time === last.time) return { x: last.x, y: last.y, heading: last.heading };
  let lo = 0,
    hi = a.length - 1;
  while (lo < hi) {
    const m = Math.ceil((lo + hi) / 2);
    if (a[m].time <= time) lo = m;
    else hi = m - 1;
  }
  const x = a[lo],
    y = a[lo + 1];
  if (y) {
    const u = clamp((time - x.time) / (y.time - x.time));
    return {
      x: x.x + (y.x - x.x) * u,
      y: x.y + (y.y - x.y) * u,
      heading: wrapAngle(x.heading + wrapAngle(y.heading - x.heading) * u),
    };
  }
  const dt = Math.max(0, time - x.time);
  return {
    x: x.x + Math.cos(x.heading) * t.speed * dt,
    y: x.y + Math.sin(x.heading) * t.speed * dt,
    heading: x.heading,
  };
}
export {
  advanceChaseAngle,
  HOMING_DEFAULTS,
  createHomingTrack,
  homingAngleAt,
  advanceReplyTrack,
  createSeekingTrack,
  advanceSeekingTrack,
  seekingPointAt,
};
