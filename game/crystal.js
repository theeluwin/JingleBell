// Geometry remains in motion.js. The crystal freezes in place from its
// outer bevel towards the rail. The completed cap stays put at release.
import { crystalLancePolygon, CRYSTAL_LANCE_RULES } from './motion.js';
import { C, clamp, smoothstep, rgba, polygon, stroke, starPath } from './paint.js';
import { drawSpikeFlakes } from './glacier.js';

// A strike adds just the region between the two front profiles. Their
// shared heel and bevel stay blue. Clip diagonal lines once in unit space,
// then reuse these short spans for every arm, radius and frame of the cast.
let warningCache;
function extensionProfile(stop, base, width, tip) {
  const cached = warningCache;
  if (
    cached &&
    cached.stop === stop &&
    cached.base === base &&
    cached.width === width &&
    cached.tip === tip
  )
    return cached;
  const out = crystalLancePolygon(stop, base, width),
    seed = crystalLancePolygon(tip, base, width, 0, stop);
  const boundary = [
    ...out.slice(0, 6),
    ...seed.slice(0, 5).reverse(),
    ...seed.slice(9, 13).reverse(),
    ...out.slice(8, 13),
  ];
  const slope = 0.56,
    pitch = 0.059,
    spans = [];
  const levels = boundary.map((p) => p.y - slope * (p.x - stop));
  const low = Math.min(...levels),
    high = Math.max(...levels);
  for (let v = (Math.ceil(low / pitch - 0.5) + 0.5) * pitch; v < high; v += pitch) {
    const xs = [];
    for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
      // Half-open intervals count a shared vertex only once.
      if (levels[i] > v === levels[j] > v) continue;
      const t = (v - levels[i]) / (levels[j] - levels[i]);
      xs.push(boundary[i].x + t * (boundary[j].x - boundary[i].x));
    }
    xs.sort((a, b) => a - b);
    for (const x of xs) spans.push(x, v + slope * (x - stop));
  }
  return (warningCache = { stop, base, width, tip, boundary, spans });
}

function traceBevel(c, r, boundary) {
  c.moveTo(r * boundary[0].x, r * boundary[0].y);
  for (let i = 1; i < boundary.length; i++) c.lineTo(r * boundary[i].x, r * boundary[i].y);
  c.closePath();
}
function traceHatch(c, r, spans) {
  for (let i = 0; i < spans.length; i += 4) {
    c.moveTo(r * spans[i], r * spans[i + 1]);
    c.lineTo(r * spans[i + 2], r * spans[i + 3]);
  }
}

export function drawLanceWarning(
  c,
  r,
  half,
  progress,
  stop = CRYSTAL_LANCE_RULES.stopRadius,
  base = 1.5,
  width = CRYSTAL_LANCE_RULES.halfWidth,
  tip = 1.12
) {
  const shape = extensionProfile(stop, base, width, tip),
    q = smoothstep(progress);
  c.fillStyle = rgba(C.red, 0.053 + 0.034 * q);
  c.strokeStyle = rgba('#bd4f50', 0.15 + 0.083 * q);
  const thickness = Math.max(1, r * 0.0085);
  // The projected surface doesn't change while the camera pulls back.
  // Reuse the same two unit paths on every arm throughout the tell.
  if (typeof Path2D === 'function' && typeof c.scale === 'function') {
    if (!shape.profile) {
      shape.profile = new Path2D();
      traceBevel(shape.profile, 1, shape.boundary);
      shape.hatch = new Path2D();
      traceHatch(shape.hatch, 1, shape.spans);
    }
    c.save();
    c.scale(r, r);
    c.fill(shape.profile);
    c.lineWidth = thickness / r;
    c.stroke(shape.hatch);
    c.restore();
  } else {
    c.beginPath();
    traceBevel(c, r, shape.boundary);
    c.fill();
    c.beginPath();
    traceHatch(c, r, shape.spans);
    c.lineWidth = thickness;
    c.stroke();
  }
  // During assembly the hatched footprint moves with the diamond. Only
  // commit the exact standing-fork clearance mark once the aim is fixed.
  if (!(half > 0)) return;
  c.beginPath();
  c.arc(0, 0, r * 1.063, -half, half);
  c.strokeStyle = rgba('#bd4f50', 0.38 + 0.24 * q);
  c.lineWidth = Math.max(1, r * 0.008);
  c.stroke();
}

// A small nucleus at the back branches towards the tip. Its irregular
// outline clips the finished facets and their seams together, so the
// bevel never has to break apart or change size while the cast forms.
const edgeCuts = [
  [0.46, -1.05],
  [0.26, -0.78],
  [0.32, -0.64],
  [0.1, -0.44],
  [0.19, -0.29],
  [0, 0],
  [0.14, 0.15],
  [0.07, 0.35],
  [0.31, 0.61],
  [0.2, 0.73],
  [0.42, 1.05],
];
function frostFront(local, q) {
  const tip = local[0][0],
    back = local[6][0],
    width = local[8][1],
    length = back - tip;
  const x = back - length * (0.16 + 1.06 * q);
  const mask = edgeCuts.map(([dx, y]) => [x + length * dx * (1.18 - 0.66 * q), width * y]);
  mask.push([back + 0.5 * length, 1.05 * width], [back + 0.5 * length, -1.05 * width]);
  return mask;
}

// Loose ice drifts in along different quadratic curves. Coordinates are
// fractions of the standby gem's length and half-width. Each flake lands
// inside the growing frost, then melts into a brief point of light.
// [origin, bend, landing, size, start, end, orientation, tumble]
const drift = [
  [0.6, -1.49, 0.99, -0.82, 0.79, -0.25, 0.13, -0.08, 0.35, 0.7, -1.9],
  [0.2, 1.3, 0.23, 0.3, 0.71, 0.15, 0.16, -0.05, 0.49, 2.7, 2.6],
  [0.1, -0.66, 0.61, -1.22, 0.54, -0.29, 0.12, -0.12, 0.65, 1.4, 2.0],
  [0.85, 1.1, 0.63, 1.28, 0.62, 0.34, 0.09, -0.14, 0.4, 0.1, -2.7],
  [0.21, -1.29, 0.1, -0.57, 0.44, -0.07, 0.07, 0.04, 0.7, 0.4, 3.7],
  [0.06, 0.39, 0.5, 1.02, 0.36, 0.13, 0.11, -0.07, 0.82, 2.1, -2.0],
  [0.51, 1.51, 0.04, 0.87, 0.28, 0.08, 0.09, 0.15, 0.87, 1.3, 3.0],
  [0.26, -1.23, 0.73, -0.37, 0.21, -0.04, 0.15, 0.17, 0.94, 0.5, -2.4],
  [0.17, 0.85, 0.02, 0.39, 0.14, 0.01, 0.06, 0.28, 0.95, 2.8, -3.6],
];

// Scratch vertices reused by every arm. Two paths cover the blue sides
// and their frosted highlights, with a third for the glints. The pose is
// sampled from the cast clock alone, including pause and cancelled tells.
const facets = new Float64Array(drift.length * 6);
function gatherIce(c, local, q, seed) {
  const tip = local[0][0],
    length = local[6][0] - tip,
    width = local[8][1];
  const mirror = seed & 1 ? -1 : 1;
  let n = 0;
  c.beginPath();
  for (let i = 0; i < drift.length; i++) {
    const [ox, oy, bx, by, tx, ty, size, start, end, angle, spin] = drift[i];
    // Stagger neighbouring casts without introducing a different lock time.
    const lag = (((seed * (i + 3)) % 7) - 3) * 0.008;
    const t = (q - start - lag) / (end - start);
    if (t <= 0 || t >= 1) continue;
    const u = 1 - t;
    const x = tip + length * (u * u * ox + 2 * u * t * bx + t * t * tx);
    const y = mirror * width * (u * u * oy + 2 * u * t * by + t * t * ty);
    const a = angle + spin * t + 0.25 * (seed % 5);
    const s = length * size * smoothstep(t * 5) * smoothstep(u * 4);
    const dx = s * Math.cos(a),
      dy = s * Math.sin(a);
    // The tiniest splinters only show one face. On the larger ones the
    // split face narrows and widens as it tumbles into the light.
    c.moveTo(x + dx, y + dy);
    if (size < 0.1) {
      c.lineTo(x - dx * 0.46 - dy * 0.53, y - dy * 0.46 + dx * 0.53);
      c.lineTo(x - dx * 0.93 + dy * 0.34, y - dy * 0.93 - dx * 0.34);
      continue;
    }
    const fold = 0.45 + 0.24 * Math.sin(2 * a);
    c.lineTo(x - dy * fold, y + dx * fold);
    c.lineTo(x - dx * 0.82, y - dy * 0.82);
    c.lineTo(x + dy * (1 - fold), y - dx * (1 - fold));
    facets[n++] = x;
    facets[n++] = y;
    facets[n++] = dx;
    facets[n++] = dy;
    facets[n++] = fold;
    facets[n++] = size * smoothstep(1 - Math.abs(t - 0.83) / 0.17);
  }
  c.fillStyle = 'rgba(80,151,196,.83)';
  c.fill();
  if (!n) return;
  c.beginPath();
  let brightest = 0;
  for (let i = 0; i < n; i += 6) {
    const x = facets[i],
      y = facets[i + 1],
      dx = facets[i + 2],
      dy = facets[i + 3],
      fold = facets[i + 4];
    c.moveTo(x + dx, y + dy);
    c.lineTo(x - dy * fold, y + dx * fold);
    c.lineTo(x - dx * 0.82, y - dy * 0.82);
    brightest = Math.max(brightest, facets[i + 5]);
  }
  c.fillStyle = 'rgba(204,243,255,.94)';
  c.fill();
  if (brightest > 0.005) {
    c.beginPath();
    for (let i = 0; i < n; i += 6)
      if (facets[i + 5] > 0.005) starPath(c, facets[i], facets[i + 1], length * facets[i + 5] * 0.77);
    c.fillStyle = '#ffffff';
    c.fill();
    c.strokeStyle = 'rgba(88,162,193,.52)';
    c.lineWidth = Math.max(0.5, length * 0.008);
    c.stroke();
  }
}

export function drawCrystalLances(renderer, v, hz) {
  if (hz.phase === 'recoil' || hz.polygons?.length === 0) return;
  const { ctx: c, r, reducedMotion } = renderer;
  const active = hz.phase === 'active',
    aiming = !active && !hz.cancelledGhost && !hz.visualOnly;
  const locked = aiming && hz.locked,
    fade = hz.visualAlpha ?? 1;
  const angles = (hz.angles?.length ? hz.angles : [hz.currentAngle ?? hz.angle ?? 0]).filter(
    Number.isFinite
  );
  const stop = hz.tipEndRadius ?? CRYSTAL_LANCE_RULES.stopRadius;
  const standbyTip = hz.tipStartRadius ?? 1.12,
    tip = hz.tipRadius ?? (active ? stop : standbyTip);
  const base = hz.baseRadius ?? 1.5,
    half = hz.baseHalfWidth ?? CRYSTAL_LANCE_RULES.halfWidth;
  const mesh = hz.lanceLocal ?? crystalLancePolygon(tip, base, half, 0, stop);
  const local = mesh.map((p) => [p.x * r, p.y * r]);
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const point = local[0],
    fore = mix(local[4], local[9], 0.5),
    shoulder = mix(local[5], local[8], 0.5),
    rear = mix(local[6], local[7], 0.5);
  const inset = mix(point, rear, Math.min(0.12, 0.018 / Math.max(0.001, base - tip)));
  const faces = [
    [[...local.slice(0, 7), rear, fore], '#c6e8f6'],
    [[point, fore, rear, ...local.slice(7, 13)], '#568fbe'],
    [local.slice(5, 9), '#a4d9ee'],
  ];
  const lines = [[[point, fore, rear], '#eefaff', Math.max(0.85, r * 0.005)]];
  const elapsed = Math.max(0, v.time - (hz.contactAt ?? v.time));
  const burst =
    active && !hz.visualOnly && !hz.cancelledGhost && !reducedMotion
      ? Math.exp(-elapsed / 165) * clamp((standbyTip - tip) / 0.1)
      : 0;
  const lockProgress = clamp(hz.lockProgress ?? 0);
  const glow = reducedMotion ? 0.45 : smoothstep(lockProgress);
  for (const i of [5, 8]) {
    const ridge = mix(shoulder, local[i], 0.66);
    faces.push([[inset, ridge, rear], i === 5 ? '#e8fbff' : '#8cc5e4']);
    if (burst > 0.035) {
      faces.push([[inset, ridge, shoulder], rgba('#235ca4', 0.32 * burst)]);
      lines.push([[inset, ridge], rgba('#498bd1', 0.94 * burst), Math.max(0.8, r * 0.006)]);
    }
    if (locked)
      lines.push([[mix(inset, ridge, 0.25), ridge], rgba('#d8e7f2', 0.72 + 0.28 * glow), 1.15]);
  }
  // A cancelled tell fades in its last frozen pose, never as a full gem.
  const formation = !active && !hz.locked && !reducedMotion ? clamp(hz.lanceFormation ?? 1) : 1;
  const forming = formation < 0.98;
  const forecast = aiming && Number.isFinite(hz.lanceDangerHalfAngle);
  const forecastAlpha = fade * (0.3 + 0.7 * formation);
  const front = forming ? frostFront(local, formation) : null;
  let seed = hz.id | 0;
  for (const angle of angles) {
    c.save();
    c.rotate(angle);
    c.lineCap = 'butt';
    c.lineJoin = 'bevel';
    c.globalAlpha = fade;
    if (forecast) {
      c.globalAlpha = forecastAlpha;
      drawLanceWarning(c, r, locked ? hz.lanceDangerHalfAngle : 0, glow, stop, base, half, standbyTip);
      c.globalAlpha = fade;
    }
    if (front) {
      c.save();
      polygon(c, front);
      c.clip();
    }
    polygon(c, local, '#8dbbd5', '#346f9c', 1.45);
    for (const face of faces) polygon(c, face[0], face[1]);
    for (const line of lines) stroke(c, line[0], line[1], line[2]);
    if (front) {
      c.restore();
      gatherIce(c, local, formation, seed++);
    }
    c.restore();
  }
  drawSpikeFlakes(renderer, hz, v.time);
}
