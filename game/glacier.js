// The damage polygon and the painted facets share a blade profile. All
// blades of an intact rotating wheel keep the same relative orientations.
import { glacierBladePolygon } from './motion.js';
import { clamp, smoothstep, rgba, polygon, stroke } from './paint.js';

// Shared by the live fracture painter and the rotating path cache.
function bevelGeometry(face, inner, outer) {
  const span = outer - inner,
    crest = [inner + span * 0.67, 0],
    rim = [inner + span * 0.88, 0];
  const ridges = [face[1], face[6]].map(([x, y]) => [x - span * 0.055, y * 0.72]);
  const cap = [face[0], ridges[0], crest, ridges[1]];
  const wings = ridges.map((ridge, i) => {
    const wing = face[i ? 6 : 1],
      corner = face[i ? 5 : 2],
      lip = face[i ? 4 : 3];
    return {
      side: [face[0], wing, corner, ridge],
      bevel: [ridge, corner, lip, rim, crest],
      edge: [face[0], ridge, corner, lip],
      sign: i ? 1 : -1,
    };
  });
  return { cap, wings, tip: [face[3], face[4], rim], spine: [face[0], rim] };
}

// Batch the non-overlapping faces by material. Every bevel vertex is
// inside the convex damage polygon, so intact crystals do not need a
// screen-sized clip. Broken sectors still use the live painter.
function prismPaths(blades, inner, outer, width) {
  const [base, cap, sides, bevels, tips, edges, spines] = Array.from({ length: 7 }, () => new Path2D());
  const origin = blades[0].angle;
  const face = glacierBladePolygon(inner, outer, width).map((p) => [p.x, p.y]);
  const geom = bevelGeometry(face, inner, outer);
  for (const blade of blades) {
    const theta = blade.angle - origin,
      c = Math.cos(theta),
      s = Math.sin(theta);
    const path = (target, points, closed = true) => {
      for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i],
          u = c * x - s * y,
          v = s * x + c * y;
        if (i === 0) target.moveTo(u, v);
        else target.lineTo(u, v);
      }
      if (closed) target.closePath();
    };
    path(base, face);
    path(cap, geom.cap);
    for (const wing of geom.wings) {
      path(sides, wing.side);
      path(bevels, wing.bevel);
      path(edges, wing.edge, false);
    }
    path(tips, geom.tip);
    path(spines, geom.spine, false);
  }
  return { base, cap, sides, bevels, tips, edges, spines };
}
function paintPrisms(renderer, blades, alpha, inner, outer, width) {
  const { ctx: c, r } = renderer;
  let m = renderer.prisms;
  if (!m || m.count !== blades.length || m.inner !== inner || m.outer !== outer || m.width !== width) {
    m = renderer.prisms = {
      count: blades.length,
      inner,
      outer,
      width,
      ...prismPaths(blades, inner, outer, width),
    };
  }
  c.save();
  c.globalAlpha = alpha;
  c.rotate(blades[0].angle);
  c.scale(r, r);
  c.fillStyle = 'rgba(185,220,232,.84)';
  c.fill(m.base);
  c.strokeStyle = 'rgba(114,159,181,.78)';
  c.lineWidth = Math.max(0.9 / r, 0.0055);
  c.stroke(m.base);
  c.fillStyle = 'rgba(237,249,254,.55)';
  c.fill(m.cap);
  c.fillStyle = 'rgba(118,168,198,.43)';
  c.fill(m.sides);
  c.fillStyle = 'rgba(135,186,207,.45)';
  c.fill(m.bevels);
  c.strokeStyle = 'rgba(241,251,255,.86)';
  c.lineWidth = Math.max(1 / r, 0.006);
  c.stroke(m.edges);
  c.fillStyle = 'rgba(113,158,188,.48)';
  c.fill(m.tips);
  c.strokeStyle = 'rgba(243,253,255,.86)';
  c.lineWidth = Math.max(1 / r, 0.005);
  c.stroke(m.spines);
  c.restore();
}

export function drawGlacier(renderer, hz, time) {
  const { ctx: c, r } = renderer;
  const active = hz.phase === 'active',
    recoil = hz.phase === 'recoil';
  const inner = hz.innerRadius ?? 0.18,
    outer = hz.outerRadius ?? 1.075,
    width = hz.angularHalfWidth ?? 0.46,
    charge = clamp(hz.progress);
  const blades =
    hz.bladePolygons ||
    (hz.sectors?.length ? hz.sectors : [hz.currentAngle ?? hz.angle ?? 0]).map((angle) => ({
      angle,
      polygon: glacierBladePolygon(inner, outer, width, 1, angle),
    }));
  const alpha =
    (active || recoil ? 1 : 0.24 + 0.76 * smoothstep(charge)) * (hz.visualAlpha ?? (recoil ? 0.2 : 1));
  const offset = (inner + outer) / 2;
  const bound = Math.max(offset - inner, Math.sin(width) * outer) + 0.04;
  const canCache =
    typeof Path2D !== 'function' && active && alpha === 1 && !hz.frozen && renderer.layers.enabled;
  const key = canCache ? inner + ':' + outer + ':' + width : '';
  const batch =
    (active || recoil || !renderer.reducedMotion) &&
    !hz.frozen &&
    typeof Path2D === 'function' &&
    hz.originalSlices === blades.length &&
    blades.length >= 3 &&
    blades.every((b, i) => b.sliceIndex === i);
  if (batch) paintPrisms(renderer, blades, alpha, inner, outer, width);
  else
    for (const blade of blades) {
      const angle = blade.angle ?? 0;
      c.save();
      c.rotate(angle);
      c.globalAlpha = alpha;
      if (canCache) {
        c.translate(offset * r, 0);
        const ready = renderer.layers.layer(
          'ice',
          key,
          renderer,
          bound,
          (ctx) => {
            ctx.translate(-offset * r, 0);
            paintBlade(ctx, r, hz, blade, inner, outer);
          },
          768
        );
        if (ready) {
          c.restore();
          continue;
        }
        c.translate(-offset * r, 0);
      }
      paintBlade(c, r, hz, blade, inner, outer, renderer.reducedMotion && !active && !recoil);
      c.restore();
    }
  // The glacier first appears during the tell. Keep the spray outside the
  // cached slab so it cannot reappear when the material starts rotating.
  if (hz.phase === 'tell' && !hz.frozen && blades.length) {
    const wing = blades[0].polygon[6],
      radius = Math.hypot(wing.x, wing.y);
    drawIceFlakes(
      renderer,
      hz,
      time - hz.cueAt,
      blades,
      inner,
      radius * Math.cos(width),
      radius * Math.sin(width),
      false
    );
  }
}

export function drawSpikeFlakes(renderer, hz, time) {
  if (hz.phase !== 'active' || !hz.lanceLocal || !hz.angles?.length || time >= hz.endAt) return;
  const mesh = hz.lanceLocal;
  // Start at the newly exposed edges between the inward point and the rail.
  drawIceFlakes(renderer, hz, time - hz.contactAt, hz.angles, mesh[0].x, mesh[4].x, mesh[9].y, true);
}

// A single clock drives the burst. Positions come from the current pose and
// elapsed game time, so hitstop, pause and a skipped frame need no emitters.
// Batch the entire volley into one path for shards and one for powdered snow.
function drawIceFlakes(renderer, hz, age, arms, tip, edgeX, edgeY, spike) {
  const q = age / (spike ? 280 : 650);
  if (!(q >= 0 && q < 1) || renderer.reducedMotion || hz.cancelledGhost || hz.visualOnly) return;
  const { ctx: c, r, camera = 0 } = renderer;
  const gx = Math.sin(camera),
    gy = Math.cos(camera);
  c.save();
  c.globalAlpha = (hz.visualAlpha ?? 1) * (1 - smoothstep((q - 0.23) / 0.77));
  c.lineJoin = 'round';
  for (let dust = 0; dust < 2; dust++) {
    const count = spike || !dust ? 4 : 3;
    c.beginPath();
    for (let j = 0; j < arms.length; j++) {
      const arm = arms[j],
        angle = spike ? arm : arm.angle;
      const ca = Math.cos(angle),
        sa = Math.sin(angle);
      const seed = (hz.id | 0) + (arm.index ?? j) * 7 + dust * 9;
      for (let i = 0; i < count; i++) {
        const k = (seed + 5 * i) % 17,
          side = (i + seed) % 2 ? 1 : -1;
        const along = 0.23 + ((spike ? 0.7 : 0.51) * k) / 16,
          scatter = ((k * 7) % 17) / 16;
        // Follow the direction of formation, then peel off both edges.
        const lag = spike ? 0.1 * (1 - along) : 0.22 * along;
        const t = (q - lag + 0.065) / (1 - lag + 0.065);
        if (t <= 0) continue;
        const drift = t * (1.6 - 0.6 * t);
        const x = tip + (edgeX - tip) * along + (spike ? -0.12 : 0.054) * drift;
        const y = side * (edgeY * along + (0.1 + 0.13 * scatter) * drift);
        // Inverse camera rotation keeps gravity pointing down on the screen.
        const drop = (spike ? 0.09 : 0.14) * t * (1.75 * t - 1);
        const px = r * (ca * x - sa * y + gx * drop),
          py = r * (sa * x + ca * y + gy * drop);
        const size =
          r * (dust ? 0.009 : 0.02) * (0.72 + 0.48 * scatter) * clamp(t * 18) * (1 - 0.46 * t);
        if (dust) {
          c.moveTo(px - size, py);
          c.lineTo(px, py - size * 1.25);
          c.lineTo(px + size, py);
          c.lineTo(px, py + size * 1.25);
        } else {
          const spin = k * 2.4 + side * t * (2 + scatter),
            dx = size * Math.cos(spin),
            dy = size * Math.sin(spin);
          c.moveTo(px + dx * 1.3, py + dy * 1.3);
          c.lineTo(px - dx * 0.65 - dy * 0.75, py - dy * 0.65 + dx * 0.75);
          c.lineTo(px - dx + dy * 0.44, py - dy - dx * 0.44);
        }
        c.closePath();
      }
    }
    c.fillStyle = dust ? 'rgba(255,255,255,.96)' : 'rgba(203,237,251,.96)';
    c.strokeStyle = dust ? 'rgba(113,169,197,.48)' : 'rgba(76,137,172,.78)';
    c.lineWidth = dust ? 0.6 : 0.85;
    c.fill();
    c.stroke();
  }
  c.restore();
}

function paintBlade(c, r, hz, blade, inner, outer, stillCue = false) {
  const angle = blade.angle ?? 0,
    co = Math.cos(angle),
    si = Math.sin(angle),
    face = blade.polygon.map((p) => [(co * p.x + si * p.y) * r, (-si * p.x + co * p.y) * r]);
  const geom = bevelGeometry(face, r * inner, r * outer);
  // Two matching shoulders, a low triangular crown and a beveled end.
  // The two shoulders stay symmetric in both directions of rotation.
  polygon(c, face, rgba('#b9dce8', 0.84), rgba('#729fb5', 0.78), Math.max(0.9, r * 0.0055));
  c.save();
  polygon(c, face);
  c.clip();
  polygon(c, geom.cap, rgba('#edf9fe', 0.55));
  for (const wing of geom.wings) {
    const side = wing.sign;
    polygon(c, wing.side, rgba('#76a8c6', 0.43));
    polygon(c, wing.bevel, rgba('#87bacf', 0.45));
    stroke(c, wing.edge, rgba('#f1fbff', 0.86), Math.max(1, r * 0.006));
    if (hz.frozen) {
      const fracture = clamp(hz.fractureProgress);
      stroke(
        c,
        [
          [r * 0.4, side * r * 0.008],
          [r * 0.59, side * r * 0.04],
          [r * 0.73, side * r * 0.022],
          [r * 0.88, side * r * 0.094],
          [r * (outer - 0.018), side * r * 0.08],
        ],
        rgba('#447b92', 0.74 * (1 - fracture * 0.3)),
        1.8
      );
    }
  }
  polygon(c, geom.tip, rgba('#719ebc', 0.48));
  stroke(c, geom.spine, rgba('#f3fdff', 0.86), Math.max(1, r * 0.005));
  // Reduced motion keeps three stationary crystals instead of the spray.
  if (stillCue)
    for (const side of [-1, 0, 1]) {
      const a = side * (hz.angularHalfWidth ?? 0.46) * 0.35,
        rr = r * (inner + (outer - inner) * (side ? 0.61 : 0.45)),
        x = Math.cos(a) * rr,
        y = Math.sin(a) * rr,
        size = r * (side ? 0.01 : 0.014);
      polygon(
        c,
        [
          [x - size, y],
          [x, y - size * 0.62],
          [x + size, y],
          [x, y + size * 0.62],
        ],
        side ? '#e0f0f5' : '#8bb9cd',
        rgba('#6a9eaf', 0.65),
        0.65
      );
    }
  c.restore();
}
