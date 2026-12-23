/** 현재 울림과 정착량을 반지름과 투명도로 변환하고 페이즈가 바뀔 때 바탕에 합성한다. */
import { bellFinishProfile } from '../bells.js';
import { C, TAU, clamp, phaseEdge, phaseSurface, rgba, smoothstep, star, starPath } from '../paint.js';

// Fixed angular bases avoid rebuilding trigonometric tables during overlapping
// clouds. Only their pose and small radial deformation change.
const CLOUD_CIRCLE = Array.from({ length: 65 }, (_, i) => {
  const a = (i * TAU) / 64;
  return [
    Math.cos(a),
    Math.sin(a),
    Math.sin(a * 7),
    Math.cos(a * 7),
    Math.sin(a * 13),
    Math.cos(a * 13),
  ];
});

// Lift the first visible edge out from behind the bell. Both radii use
// the same monotone map so a banked core doesn't slide when the outer
// layer grows. Join the original scale with unit slope at 60% progress.
export function cloudRadius(x) {
  if (x >= 0.6) return x;
  const weight = 1 - x / 0.6;
  return x + (0.32 * x * weight * weight) / (x + 0.04);
}

// The settled disk inherits the exact opacity of the four feathered
// layers. Keep their combined transmittance constant as they dissolve.
const INFLUENCE_FACETS = [0, 1].map((band) =>
  Array.from({ length: 5 }, (_, i) => {
    const a = ((i * 2 + band) * TAU) / 10;
    return [
      Math.cos(a) * 0.98,
      Math.sin(a) * 0.98,
      Math.cos(a + 0.34) * 0.67,
      Math.sin(a + 0.34) * 0.67,
    ];
  })
);

const CLOUD_SHELLS = [
  [1, 0.14],
  [0.45, 0.3],
  [-0.1, 0.54],
  [-0.46, 0.88],
];

export const cloudTransmission = (amount) =>
  CLOUD_SHELLS.reduce((t, [, alpha]) => t * (1 - alpha * amount), 1);

export const CLOUD_TRANSMISSION = cloudTransmission(1);

export const cloudFade = (b) =>
  b.transitioning
    ? smoothstep(((b.transitionProgress || 0) - 0.12) / 0.76)
    : bellFinishProfile(b).completion;

export function smoothInfluence(renderer, v) {
  const b = v.boss || {},
    time = Number.isFinite(v.time) ? v.time : 0,
    key = `${b.id || v.bossId || 'bell'}:${b.phase || 1}`,
    outer = clamp(b.influenceRadius ?? 0, 0, 1),
    core = clamp(b.coreRadius ?? 0, 0, outer),
    prev = renderer.influenceState;
  if (
    !prev ||
    prev.key !== key ||
    time < prev.time ||
    (b.lessonReset && outer < prev.outer) ||
    v.status === 'ready' ||
    prev.status === 'ready'
  )
    renderer.influenceState = { key, time, status: v.status, outer, core };
  else {
    const a = 1 - Math.exp(-(time - prev.time) / 120);
    prev.outer += (outer - prev.outer) * a;
    prev.core += (core - prev.core) * a;
    if (outer === 0 || Math.abs(prev.outer - outer) < 0.0001) prev.outer = outer;
    if (core === 0 || Math.abs(prev.core - core) < 0.0001) prev.core = core;
    prev.time = time;
    prev.status = v.status;
  }
  return renderer.influenceState;
}

export function drawInfluence(renderer, v) {
  const b = v.boss || {},
    smoothed = renderer.smoothInfluence(v),
    outer = cloudRadius(smoothed.outer);
  if (outer <= 0) {
    renderer.cloudPose = null;
    return;
  }
  const c = renderer.ctx,
    r = renderer.r,
    phase = b.phase || 1,
    core = cloudRadius(Math.min(smoothed.outer, smoothed.core)),
    deposit = cloudFade(b);
  const clock = renderer.reducedMotion ? 0 : (v.time || 0) / 1000,
    detail = clamp(outer / 0.2);
  const edge = phaseEdge(phase),
    ripple = Math.min(outer * 0.2, 0.012 + outer * 0.012);
  // Cache only the soft surface. Specks are drawn on the live clock. A
  // deposit, sudden change, time rewind or a large growth step goes direct.
  const pose = renderer.cloudPose;
  const drift = pose
    ? r *
      (Math.max(Math.abs(outer - pose.outer), Math.abs(core - pose.core)) +
        Math.abs(clock - pose.clock) * Math.max(pose.ripple, ripple) * 1.1)
    : Infinity;
  const cacheable =
    renderer.reuseSurfaces() &&
    renderer.layers.enabled &&
    outer > 0.24 &&
    !deposit &&
    !b.transitioning &&
    !b.completing &&
    !b.completed;
  let baked = false;
  if (cacheable) {
    const reuse = pose && phase === pose.phase && clock >= pose.clock && drift < 0.5;
    // A growing surface uploads a texture only once the motion settles.
    // Quantise the padded crop, never the drawn shape or influence value.
    if (!reuse)
      renderer.cloudPose = {
        phase,
        outer,
        core,
        clock,
        ripple,
        extent: Math.min(0.96, Math.ceil((outer + 0.018 + ripple + 0.012) * 8) / 8),
      };
    if (!pose || clock < pose.clock || phase !== pose.phase || reuse) {
      baked = renderer.layers.layer(
        'cloud',
        renderer.cloudPose,
        renderer,
        renderer.cloudPose.extent,
        (ctx) => {
          renderer.paintCloud(ctx, r, outer, core, ripple, clock, detail, phaseSurface(phase), edge);
        },
        1024
      );
    }
  } else renderer.cloudPose = null;
  c.save();
  c.globalAlpha = 1 - deposit;
  if (!baked) renderer.paintCloud(c, r, outer, core, ripple, clock, detail, phaseSurface(phase), edge);
  if (outer + 0.105 + ripple > 0.946) {
    c.beginPath();
    c.arc(0, 0, r * 0.946, 0, TAU);
    c.clip();
  }
  const count = 9 + Math.floor(outer * 20);
  for (let group = 0; group < 2; group++) {
    c.beginPath();
    for (let i = group; i < count; i += group ? 1 : 3) {
      if (group && i % 3 === 0) continue;
      const a = i * 2.399963 + Math.sin(clock * 0.42 + i) * 0.02,
        rad = r * outer * (0.22 + 0.69 * (((i * 17) % 29) / 29));
      const x = Math.cos(a) * rad,
        y = Math.sin(a) * rad + Math.sin(clock * 1.6 + i) * r * 0.006 * detail,
        size = Math.max(1.5, r * (0.008 + (i % 3) * 0.003)) * detail;
      if (group) {
        c.moveTo(x + size, y);
        c.lineTo(x, y - size);
        c.lineTo(x - size, y);
        c.lineTo(x, y + size);
        c.closePath();
      } else starPath(c, x, y, size);
    }
    c.fillStyle = group ? rgba(C.white, 0.7) : rgba(edge, 0.72);
    c.fill();
  }
  for (let i = 0; i < 7; i++) {
    const t = (renderer.reducedMotion ? 0 : v.time || 0) + i * 310,
      q = (t % 2480) / 720;
    if (q <= 0 || q >= 1) continue;
    const a = i * 2.4 + Math.floor(t / 2480) * 0.71,
      rr = r * (outer + detail * (0.015 + 0.06 * q)),
      x = Math.cos(a) * rr,
      y = Math.sin(a) * rr,
      sz = Math.max(1.3, r * 0.014) * (1 - q * 0.3) * detail;
    star(c, x, y, sz, rgba(i % 2 ? edge : C.white, 0.53 * Math.sin(q * Math.PI)));
  }
  c.restore();
}

export function paintCloud(renderer, c, r, outer, core, ripple, clock, detail, fill, edge) {
  c.save();
  if (outer + 0.018 + ripple > 0.946) {
    c.beginPath();
    c.arc(0, 0, r * 0.946, 0, TAU);
    c.clip();
  }
  // The outer influence stays soft, while the permanent inner gain has a
  // legible organic seam. Both reuse one angular basis and a small wave buffer.
  const waves = renderer.cloudWaves || (renderer.cloudWaves = new Float64Array(CLOUD_CIRCLE.length)),
    s7 = Math.sin(clock * 1.1),
    c7 = Math.cos(clock * 1.1),
    s13 = Math.sin(clock * 0.8),
    c13 = Math.cos(clock * 0.8);
  for (let i = 0; i < CLOUD_CIRCLE.length; i++) {
    const p = CLOUD_CIRCLE[i];
    waves[i] = (p[2] * c7 + p[3] * s7) * 0.66 + (p[4] * c13 - p[5] * s13) * 0.34;
  }
  const cloud = (radius, amount) => {
    c.beginPath();
    for (let i = 0; i < CLOUD_CIRCLE.length; i++) {
      const p = CLOUD_CIRCLE[i],
        rad = r * Math.max(0, radius + waves[i] * amount);
      i ? c.lineTo(p[0] * rad, p[1] * rad) : c.moveTo(p[0] * rad, p[1] * rad);
    }
    c.closePath();
  };
  const feather = Math.min(0.018, outer * 0.2);
  for (const [offset, alpha] of CLOUD_SHELLS) {
    cloud(outer + feather * offset, ripple);
    c.fillStyle = rgba(fill, alpha);
    c.fill();
  }
  // Inscribe the decorative facets inside even the deepest trough of
  // the 64-sided shell. This avoids a full-size animated clipping mask.
  const tip =
    (r * Math.min(outer * 0.98, (outer - feather * 0.46 - ripple) * Math.cos(Math.PI / 64))) / 0.98;
  const size = r * outer;
  for (let band = 0; band < 2; band++) {
    c.beginPath();
    for (const p of INFLUENCE_FACETS[band]) {
      c.moveTo(0, 0);
      c.lineTo(tip * p[0], tip * p[1]);
      c.lineTo(size * p[2], size * p[3]);
      c.closePath();
    }
    c.fillStyle = band ? rgba(C.white, 0.12) : rgba(edge, 0.035);
    c.fill();
  }
  if (core > 0) {
    const wobble = Math.min(core * 0.12, 0.007);
    cloud(core + 0.005 * detail, wobble);
    c.fillStyle = rgba(edge, 0.026);
    c.fill();
    cloud(core, wobble);
    c.fillStyle = rgba(edge, 0.05 + 0.016 * detail);
    c.fill();
    c.strokeStyle = rgba(edge, 0.2 * detail);
    c.lineWidth = Math.max(0.75, r * 0.005);
    c.stroke();
  }
  c.restore();
}
