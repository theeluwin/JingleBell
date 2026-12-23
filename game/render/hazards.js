/** 공간 공격을 종류별로 그린다. 눈덩이는 굽쇠 앞뒤로 나눠 그려서 가려지는 순서를 유지한다. */
import { drawGlacier } from '../glacier.js';
import { ROLLING_BODY_RULES } from '../motion.js';
import { C, TAU, circle, clamp, ellipse, polygon, rgba, smoothstep, star, stroke } from '../paint.js';
import { drawElectricField } from '../static-field.js';
import { christmasStar, groundNote } from './symbols.js';
import { angularDistance, hazardBodies, hazardMaterialView, playerBodies } from './view.js';
import { assemblingFrost, frostWheel, gatheringSnow, snowball } from './winter.js';

export function drawHazard(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    current = hazardBodies(v);
  // The outgoing storm passes from live recoil to a visual-only record.
  // Keep that older layer behind the next warning on both sides of the handoff.
  const trails = v.elementalTrails?.filter((h) => !current.some((x) => x.id === h.id));
  const hazards = trails?.length ? trails.concat(current) : current;
  for (const hz of hazards) {
    if (
      ![
        'ring',
        'area',
        'orbit',
        'veil',
        'pizza',
        'bridge',
        'echo',
        'laser',
        'spikes',
        'electric',
      ].includes(hz.kind)
    )
      continue;
    const material = hazardMaterialView(v, hz),
      active = hz.phase === 'active',
      recoil = hz.phase === 'recoil',
      flash = clamp(hz.flash),
      elapsed = Math.max(0, material.time - (hz.contactAt || material.time));
    if (hz.kind === 'electric') {
      drawElectricField(renderer, hz, material.time);
      continue;
    }
    if (hz.kind === 'echo') {
      renderer.drawEcho(material, hz);
      continue;
    }
    if (hz.kind === 'laser') {
      renderer.drawLaser(material, hz);
      continue;
    }
    if (hz.kind === 'spikes') {
      renderer.drawSpikes(material, hz);
      continue;
    }
    if (hz.kind === 'bridge') {
      const ends = hz.endpoints || [];
      if (ends.length < 2) continue;
      const radius = hz.radius ?? 0.975,
        points = ends.map((a) => [Math.cos(a) * r * radius, Math.sin(a) * r * radius]),
        alpha = (active || recoil ? 1 : 0.35 + flash * 0.35) * (hz.visualAlpha ?? (recoil ? 0.2 : 1));
      c.save();
      c.globalAlpha = alpha;
      stroke(c, points, rgba(C.green, 0.16), r * 0.06);
      stroke(c, points, C.green, 2.1);
      c.setLineDash([r * 0.04, r * 0.035]);
      stroke(c, points, C.white, 1.2);
      c.setLineDash([]);
      for (let i = 0; i < 2; i++) {
        const [x, y] = points[i],
          s = r * 0.051;
        circle(c, x, y, s, C.white, C.green, 2.4);
        c.save();
        c.translate(x, y);
        c.rotate(ends[i] + Math.PI);
        stroke(
          c,
          [
            [-s * 0.48, -s * 0.48],
            [s * 0.12, 0],
            [-s * 0.48, s * 0.48],
          ],
          C.green,
          2.6
        );
        stroke(
          c,
          [
            [s * 0.12, -s * 0.48],
            [s * 0.65, 0],
            [s * 0.12, s * 0.48],
          ],
          C.green,
          1.7
        );
        c.restore();
      }
      c.restore();
      continue;
    }
    if (hz.kind === 'pizza') {
      drawGlacier(renderer, hz, material.time);
      continue;
    }
    if (hz.kind === 'veil') {
      renderer.drawVeil(material, hz, false);
      continue;
    }
    if (hz.kind === 'orbit') {
      const angle = Number.isFinite(hz.currentAngle) ? hz.currentAngle : hz.angle || 0,
        rad = hz.centerRadius ?? hz.radius ?? ROLLING_BODY_RULES.frostCenter,
        body = clamp(hz.bodyRadius ?? ROLLING_BODY_RULES.frostRadius, 0.01, 0.2),
        size = r * body;
      c.save();
      c.rotate(angle);
      const x = r * rad;
      c.globalAlpha = hz.visualAlpha ?? (recoil ? 0.22 : 1);
      circle(c, x + r * 0.005, r * 0.006, size * 0.94, rgba(C.ink, active ? 0.15 : 0.06));
      const base = hz.baseDirection || hz.direction || 1,
        travelAngle = hz.travelAngle ?? (active ? (elapsed / 1000) * (hz.direction || base) : 0),
        spin = renderer.reducedMotion ? 0 : travelAngle * (rad / body - 1);
      // The inner contact is stationary: world spin = +R/b times centre travel.
      // Subtract this radial frame's own rotation; integrated travel stays continuous at reversal.
      if (!active && !recoil) assemblingFrost(c, x, 0, size, clamp(hz.progress), renderer.reducedMotion);
      else {
        c.save();
        c.translate(x, 0);
        c.rotate(spin);
        if (
          !renderer.layers.layer(
            'wheel',
            body,
            renderer,
            body + 0.01,
            (ctx) => frostWheel(ctx, 0, 0, size),
            256
          )
        )
          frostWheel(c, 0, 0, size);
        c.restore();
      }
      if (hz.turning && !hz.cancelledGhost) {
        const strength = 0.42 + 0.46 * Math.sin(Math.PI * clamp(hz.turnProgress));
        for (const side of [-1, 1])
          stroke(
            c,
            [
              [x - size * 0.6, side * size * 0.7],
              [x - size * 0.85, side * size * 0.88],
            ],
            rgba('#e8faff', strength),
            1.6
          );
      }
      if (active && !hz.cancelledGhost && !renderer.reducedMotion)
        for (let i = 1; i <= 3; i++) {
          const a = -(hz.direction || 1) * i * 0.07,
            rr = r * rad;
          ellipse(
            c,
            Math.cos(a) * rr,
            Math.sin(a) * rr,
            r * 0.008,
            r * 0.004,
            rgba(i % 2 ? '#865763' : '#e7cfd2', (1 - i / 4) * 0.55)
          );
        }
      c.restore();
      continue;
    }
    renderer.drawElementalWave(material, hz);
  }
}

export function drawEcho(renderer, v, hz) {
  const c = renderer.ctx,
    r = renderer.r,
    active = hz.phase === 'active',
    recoil = hz.phase === 'recoil',
    flash = clamp(hz.flash),
    angle = hz.currentAngle ?? hz.angle ?? 0,
    radius = hz.radius ?? 1,
    half = hz.radialHalfWidth ?? 0.065,
    width = hz.angularHalfWidth ?? 0.18,
    elapsed = Math.max(0, v.time - hz.contactAt),
    q = clamp(elapsed / Math.max(1, hz.endAt - hz.contactAt)),
    fade = hz.visualAlpha ?? (recoil ? 0.2 : 1),
    lift = active && !renderer.reducedMotion ? Math.sin(q * Math.PI) * r * 0.045 : 0,
    jitter =
      !active && !recoil && !renderer.reducedMotion ? Math.sin(v.time / 17) * flash * r * 0.007 : 0;
  c.save();
  c.rotate(angle);
  c.globalAlpha = fade;
  for (let i = -2; i <= 2; i++) {
    const a = (i / 2) * width * 0.72,
      rr = r * (radius + Math.sin(i * 2.1) * half * 0.12);
    ellipse(
      c,
      Math.cos(a) * rr,
      Math.sin(a) * rr,
      r * half * 0.77,
      r * width * 0.34,
      rgba(active ? C.red : C.ink, active ? 0.12 : 0.1)
    );
  }
  if (!hz.cancelledGhost)
    for (const side of [-1, 1]) {
      const a = side * width * 0.83,
        x = Math.cos(a) * r * radius,
        y = Math.sin(a) * r * radius;
      stroke(
        c,
        [
          [x - r * 0.023, y - side * r * 0.012],
          [x + r * 0.014, y],
          [x - r * 0.008, y + side * r * 0.016],
        ],
        rgba(C.ink, 0.38 + flash * 0.35),
        1.4
      );
    }
  if (active && !hz.cancelledGhost) {
    for (let i = 0; i < 2; i++) {
      const t = clamp(q + i * 0.28);
      ellipse(
        c,
        r * radius - r * 0.01 * t,
        0,
        r * half * (0.48 + 0.5 * t),
        r * width * (0.44 + 0.45 * t),
        null,
        rgba(C.red, (1 - t) * 0.82),
        2.5 - i * 0.5
      );
    }
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [r * (radius + 0.018), side * r * 0.082],
          [r * (radius - 0.02) - lift, side * r * 0.065],
          [r * (radius - 0.045) - lift, side * r * 0.075],
        ],
        rgba(C.red, 0.8 * (1 - q)),
        2.1
      );
  }
  groundNote(c, r * radius - lift, jitter, r * 0.028, active ? '#9d4547' : C.ink);
  if (flash > 0.03 && !active)
    groundNote(c, r * radius + r * 0.004, jitter, r * 0.028, rgba(C.white, flash * 0.45));
  c.restore();
}

export function drawVeil(renderer, v, hz, foreground) {
  const c = renderer.ctx,
    r = renderer.r,
    active = hz.phase === 'active',
    recoil = hz.phase === 'recoil',
    angle = Number.isFinite(hz.currentAngle) ? hz.currentAngle : hz.angle || 0,
    inner = hz.innerRadius ?? ROLLING_BODY_RULES.snowInner,
    outer = Math.min(ROLLING_BODY_RULES.snowOuter, hz.outerRadius ?? ROLLING_BODY_RULES.snowOuter),
    width = hz.angularHalfWidth ?? 0.18,
    span = outer - inner,
    base = hz.baseDirection || hz.direction || 1,
    glow = hz.turning ? 0.12 + 0.12 * Math.sin(Math.PI * clamp(hz.turnProgress)) : 0;
  const centerRadius = hz.centerRadius ?? (inner + outer) / 2,
    bodyRadius = Math.min(hz.bodyRadius ?? span / 2, outer - centerRadius),
    center = r * centerRadius,
    size = r * bodyRadius;
  c.save();
  c.rotate(angle);
  c.globalAlpha = hz.visualAlpha ?? (recoil ? 0.18 : 1);
  if (!foreground) {
    c.beginPath();
    c.arc(0, 0, r * outer, 0, TAU);
    c.clip();
    ellipse(
      c,
      center + r * 0.012,
      r * 0.009,
      size * 0.99,
      size * 0.96,
      rgba('#527781', active ? 0.18 : 0.06)
    );
    c.restore();
    return;
  }
  if (!active && !recoil) {
    gatheringSnow(c, center, 0, size, clamp(hz.progress), renderer.reducedMotion);
    c.restore();
    return;
  }
  // Clipping belongs to the released rolling body. The gathering snow has
  // room to spiral inward; none is damaging before contactAt.
  c.beginPath();
  c.arc(0, 0, r * outer, 0, TAU);
  c.clip();
  const roll = renderer.reducedMotion
    ? 0
    : ((hz.travelAngle ?? angle - (hz.angle || 0)) * centerRadius) / Math.max(0.02, bodyRadius);
  snowball(c, center, 0, size, roll, glow);
  if (active && !hz.cancelledGhost && !renderer.reducedMotion)
    for (let i = 1; i <= 3; i++) {
      const drift = hz.turning ? 0 : (hz.direction || base) * i * 0.037;
      circle(
        c,
        center - r * 0.014 * i,
        -drift * r,
        r * (0.007 + (i % 2) * 0.003),
        rgba(C.white, 0.65 - i * 0.13),
        '#c4dcdf',
        0.5
      );
    }
  if (hz.turning && !hz.cancelledGhost) {
    for (const sign of [-1, 1]) {
      const yy = sign * r * width * 0.57;
      stroke(
        c,
        [
          [center - r * span * 0.34, yy],
          [center - r * span * 0.13, yy],
        ],
        rgba(C.white, 0.82),
        1.8
      );
    }
  }
  c.restore();
}

export function drawVeilFront(renderer, v) {
  for (const hz of hazardBodies(v))
    if (hz.kind === 'veil') renderer.drawVeil(hazardMaterialView(v, hz), hz, true);
}

export function drawLaser(renderer, v, hz) {
  const c = renderer.ctx,
    r = renderer.r,
    active = hz.phase === 'active',
    recoil = hz.phase === 'recoil',
    locked = !!hz.locked,
    flash = clamp(hz.flash),
    charge = clamp(hz.progress),
    angles = (hz.angles?.length ? hz.angles : [hz.currentAngle ?? hz.angle ?? 0]).filter(
      Number.isFinite
    ),
    inner = hz.innerRadius ?? 0.2,
    outer = hz.outerRadius ?? 1.16,
    half = Math.max(0.005, hz.beamHalfWidth ?? 0.03) * r,
    elapsed = Math.max(0, v.time - (hz.contactAt ?? v.time)),
    fade = hz.visualAlpha ?? (recoil ? 0.13 * clamp(1 - (v.time - (hz.endAt ?? v.time)) / 150) : 1),
    compact = angles.length >= 4,
    pop = smoothstep(charge / 0.28);
  for (const angle of angles) {
    const attention = Math.max(
      0,
      1 - Math.min(...playerBodies(v).map((p) => angularDistance(angle, p.angle ?? Math.PI / 2))) / 0.7
    );
    c.save();
    c.rotate(angle);
    const from = r * inner,
      to = r * outer,
      source = r * Math.max(inner, 0.37 + 0.13 * pop),
      points = [
        [from, 0],
        [to, 0],
      ],
      size = Math.max(compact ? 6.5 : 8, r * (compact ? 0.044 : 0.056));
    if (!active && !recoil) {
      // Each source physically projects outside the bell before its beam fires.
      // A hollow lane shows exact width; solid chevrons communicate direction.
      // Contrast is present from the first charge frame, even away from the
      // player. Lock adds solid, local accents without widening the warning.
      if (!hz.cancelledGhost) {
        const lineAlpha = locked ? 1 : 0.72 + 0.1 * charge + 0.08 * attention;
        c.setLineDash(locked ? [] : [r * 0.03, r * 0.016]);
        stroke(c, points, rgba(C.red, lineAlpha), locked ? 1.2 : 1.0);
        c.setLineDash([]);
        for (const side of [-1, 1])
          stroke(
            c,
            [
              [source + size * 0.52, side * half],
              [to, side * half],
            ],
            rgba(C.red, (locked ? 0.55 : 0.28) + attention * 0.1),
            0.85
          );
        for (const at of compact ? [0.82] : [0.72, 0.88]) {
          const x = r * at,
            wide = half + r * 0.007;
          stroke(
            c,
            [
              [x - r * 0.029, -wide],
              [x, 0],
              [x - r * 0.029, wide],
            ],
            rgba(C.red, locked ? 1 : 0.82 + attention * 0.1),
            locked ? 1.35 : 1.05
          );
        }
      }
      const starSize = size * (0.72 + 0.28 * pop) * (locked ? 1.08 : 1),
        gathering = size * (1.7 - 0.6 * charge),
        count = compact ? 1 : 2;
      c.globalAlpha = fade;
      ellipse(c, source + r * 0.007, r * 0.018, starSize * 0.7, starSize * 0.29, rgba(C.ink, 0.12));
      for (let i = 0; i < count; i++) {
        const a = (i * TAU) / count + Math.PI / 4,
          rr = gathering;
        polygon(
          c,
          [
            [source + Math.cos(a) * rr, Math.sin(a) * rr],
            [source + Math.cos(a + 0.12) * rr * 0.77, Math.sin(a + 0.12) * rr * 0.77],
            [source + Math.cos(a - 0.12) * rr * 0.77, Math.sin(a - 0.12) * rr * 0.77],
          ],
          rgba(C.red, 0.55 + 0.4 * charge)
        );
      }
      christmasStar(c, source, 0, starSize, charge);
      circle(c, source, 0, starSize * 0.28, locked ? C.red : '#c26955', C.white, 1.1);
      if (!hz.cancelledGhost) {
        c.globalAlpha = 1;
        const rimAngle = Math.atan2(half + r * 0.009, r * 1.02);
        c.beginPath();
        c.arc(0, 0, r * 1.02, -rimAngle, rimAngle);
        c.strokeStyle = rgba(C.red, locked ? 1 : 0.9 + 0.1 * flash);
        c.lineWidth = locked ? 1.4 : 1.15;
        c.stroke();
        if (locked) {
          for (const side of [-1, 1])
            stroke(
              c,
              [
                [r * 0.978, side * (half + r * 0.013)],
                [r * 1.06, side * (half + r * 0.013)],
              ],
              C.red,
              1.35
            );
          stroke(
            c,
            [
              [source - starSize * 0.34, 0],
              [source + starSize * 0.34, 0],
            ],
            C.white,
            1.5
          );
        }
      }
      c.restore();
      continue;
    }
    c.globalAlpha = fade;
    const burst = active ? Math.exp(-elapsed / 70) : 0;
    // The red body follows the exact engine width. Only its faint narrow
    // halo extends outside; the preparation remains an unfilled thin lane.
    stroke(c, points, rgba('#c23b46', 0.065 + 0.065 * burst), half * 2.36);
    stroke(c, points, '#b83d49', half * 2);
    stroke(c, points, '#ed5a5c', half * 1.52);
    stroke(c, points, '#ffc0ad', half * 1.02);
    stroke(c, points, '#fff6ee', Math.max(1, half * 0.43));
    christmasStar(c, source, 0, size * (1 + 0.35 * burst), 1);
    if (active && !hz.cancelledGhost) {
      const count = compact ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.75) / (count + 0.3),
          x = source + (to - source) * t;
        star(c, x, 0, r * (0.013 + 0.006 * burst), rgba('#ffe7d9', 0.65 + 0.3 * burst));
      }
      star(c, to, 0, size * (0.48 + 0.28 * burst), rgba('#d84a50', 0.7 + 0.24 * burst));
      star(c, to, 0, size * (0.21 + 0.18 * burst), '#fff6ee');
      if (burst > 0.12)
        for (const side of [-1, 1])
          stroke(
            c,
            [
              [r * 1.02, side * half * 1.4],
              [r * 1.02 - r * 0.026, side * half * (2.1 + burst)],
            ],
            rgba('#d84a50', burst * 0.65),
            1.7
          );
    }
    c.restore();
  }
}

export function drawFrostCore(renderer, v) {
  // The glacier sectors have no decorative core collar. Return-hit fracture
  // remains an engine rule and is shown directly on the affected ice slabs.
}
