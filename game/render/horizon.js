/** 왕관종에서 고리 밖에 보이는 배경과 외부 캔디의 발사 지점, 퇴장 효과를 그린다. */
import { bellFinishProfile } from '../bells.js';
import {
  C,
  TAU,
  circle,
  clamp,
  curvedStroke,
  polygon,
  rgba,
  smoothstep,
  star,
  stroke,
} from '../paint.js';
import { christmasStar } from './symbols.js';
import { effectAge } from './view.js';

export function horizonStrength(renderer, v) {
  const b = v.boss || {};
  return b.outsideAwakened || (b.bellType === 'crown' && b.phase >= 3)
    ? 1
    : b.horizonOpening || (b.bellType === 'crown' && b.transitioning && b.nextPhase === 3)
      ? smoothstep(((b.transitionProgress || 0) - 0.18) / 0.64)
      : 0;
}

export function drawHorizon(renderer, v, baked) {
  const c = renderer.ctx,
    r = renderer.r,
    b = v.boss || {},
    open = renderer.horizonStrength(v) * (1 - bellFinishProfile(b).completion * 0.7),
    opening = !!b.horizonOpening || (b.bellType === 'crown' && b.transitioning && b.nextPhase === 3),
    q = clamp(b.transitionProgress),
    reveal = opening ? Math.sin(Math.PI * clamp((q - 0.23) / 0.53)) : 0;
  if (open <= 0) return;
  c.save();
  c.globalAlpha = Math.max(open, reveal * 0.94);
  if (!baked || !renderer.drawFixedTrim(v)) renderer.drawHorizonTrim(v, open, reveal);
  if (!v.targets?.length && !v.aims?.length && !v.projectiles?.length && !v.effects?.length) {
    c.restore();
    return;
  }
  const sources = new Map(),
    sourceOf = (item, angle) => {
      const p = item?.chord?.source;
      return p && Number.isFinite(p.x) && Number.isFinite(p.y)
        ? { angle: Math.atan2(p.y, p.x), radius: Math.hypot(p.x, p.y) }
        : { angle, radius: item?.sourceRadius ?? 1.4 };
    };
  for (const target of v.targets || []) {
    if (
      target.style === 'bit' ||
      target.bit ||
      !target.incoming ||
      target.active ||
      !Number.isFinite(target.angle)
    )
      continue;
    const source = sourceOf(target, target.angle),
      key = Math.round(source.angle * 120);
    sources.set(key, { ...source, charge: 0.25, gold: true, age: -1 });
  }
  for (const a of v.aims || []) {
    if (a.style === 'bit' || a.bit || !a.incoming || !a.locked || !Number.isFinite(a.angle)) continue;
    const source = sourceOf(a, a.angle),
      key = Math.round(source.angle * 120);
    sources.set(key, { ...source, charge: 0.25 + 0.75 * clamp(a.progress), gold: a.parryable, age: -1 });
  }
  for (const p of v.projectiles || []) {
    if (
      p.style === 'bit' ||
      p.bit ||
      !p.incoming ||
      p.returned ||
      !Number.isFinite(p.targetAngle) ||
      v.time - p.launchAt > 470
    )
      continue;
    const source = sourceOf(p, p.targetAngle),
      key = Math.round(source.angle * 120),
      old = sources.get(key);
    sources.set(key, {
      ...source,
      charge: 1,
      gold: p.parryable,
      age: Math.max(0, v.time - p.launchAt),
      ...(old?.age >= 0 ? old : {}),
    });
  }
  for (const e of v.effects || []) {
    const age = effectAge(v, e);
    if (e.type !== 'launch' || !e.incoming || age < 0 || age > 470) continue;
    const p = (v.projectiles || []).find((p) => p.groupId === e.groupId);
    if (p?.returned || (v.effects || []).some((f) => f.type === 'parry' && f.groupId === e.groupId))
      continue;
    const source = sourceOf(p || e, e.angle),
      key = Math.round(source.angle * 120);
    if (!sources.has(key)) sources.set(key, { ...source, charge: 1, gold: e.parryable, age });
  }
  for (const source of sources.values()) {
    const after = source.age >= 0,
      decay = after ? 1 - clamp((source.age - 150) / 320) : 1,
      recoil = after ? Math.exp(-source.age / 95) : 0,
      rad =
        (source.neutral ? 1.13 + 0.27 * open : (source.radius ?? 1.4)) +
        (renderer.reducedMotion ? 0 : recoil * 0.014),
      size = r * (0.032 + 0.009 * source.charge),
      alpha = (0.28 + 0.72 * source.charge) * decay;
    if (alpha <= 0) continue;
    c.save();
    c.rotate(source.angle);
    c.translate(r * rad, 0);
    c.globalAlpha = alpha * Math.max(open, reveal * 0.8);
    const swing = renderer.reducedMotion
      ? 0
      : after
        ? Math.sin(source.age / 32) * recoil * 0.16
        : Math.sin(v.time / 38) * source.charge * 0.022;
    c.rotate(swing);
    polygon(
      c,
      [
        [size * 0.52, -size * 0.6],
        [size * 0.92, -size * 0.42],
        [size * 0.92, size * 0.42],
        [size * 0.52, size * 0.6],
        [-size * 0.72, size * 0.77],
        [-size * 0.92, size * 0.61],
        [-size * 0.92, -size * 0.61],
        [-size * 0.72, -size * 0.77],
      ],
      '#e2e9e9',
      '#647778',
      1.3
    );
    stroke(
      c,
      [
        [size * 0.51, -size * 0.35],
        [-size * 0.7, -size * 0.46],
      ],
      C.white,
      1.3
    );
    stroke(
      c,
      [
        [-size * 0.81, -size * 0.62],
        [-size * 0.81, size * 0.62],
      ],
      source.neutral ? '#78978a' : source.gold ? C.goldDark : C.ink,
      1.9
    );
    circle(c, -size * 0.95, 0, size * 0.22, source.neutral ? C.white : source.gold ? C.gold : C.ink);
    star(c, size * 0.45, 0, size * 0.29, source.gold ? '#e0bc62' : C.white, '#647778');
    if (after && source.age < 230) {
      const t = source.age / 230;
      for (const side of [-1, 1])
        stroke(
          c,
          [
            [-size * (1.12 + t), side * size * 0.6],
            [-size * (1.35 + t), side * size * 0.81],
          ],
          rgba(source.gold ? C.goldDark : C.ink, (1 - t) * 0.75),
          1.4
        );
    }
    c.restore();
  }
  c.restore();
}

// The fully open exterior is eight rotated copies of the same two
// ornaments. Store their paths together by paint, not as a full screen
// of transparent pixels. Keep the original vector animation on reveal.
export function drawFixedTrim(renderer, v) {
  if (typeof Path2D !== 'function') return false;
  const c = renderer.ctx,
    r = renderer.r,
    extent = v.arenaExtent ?? 1.58;
  let cache = renderer.trimPaths;
  if (!cache || cache.extent !== extent) {
    const stem = new Path2D(),
      needles = new Path2D(),
      berries = [new Path2D(), new Path2D(), new Path2D()];
    const stars = new Path2D(),
      faces = [new Path2D(), new Path2D()],
      glints = new Path2D();
    const sprig = Math.min(1.4, extent - 0.12),
      ring = Math.min(1.48, extent - 0.06);
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + ((i + 0.5) * TAU) / 8,
        x = Math.cos(a),
        y = Math.sin(a);
      const at = (u, v) => [x * sprig - 0.145 * (y * u + x * v), y * sprig + 0.145 * (x * u - y * v)];
      stem.moveTo(...at(-0.95, 0.16));
      stem.quadraticCurveTo(...at(0, -0.1), ...at(0.48, 0.01));
      stem.lineTo(...at(0.96, 0.12));
      for (let j = 0; j < 7; j++) {
        const u = -0.78 + j * 0.26,
          v = -0.08 + Math.abs(u) * 0.18,
          d = 0.35 - (0.12 * Math.abs(j - 3)) / 3;
        needles.moveTo(...at(u + 0.19, v - d));
        needles.lineTo(...at(u, v));
        needles.lineTo(...at(u + 0.19, v + d));
      }
      for (const [index, p] of [
        [-0.1, 0.15],
        [0.08, 0.21],
        [0.15, 0.03],
      ].entries()) {
        const [px, py] = at(...p),
          d = 0.145 * 0.105;
        berries[index].moveTo(px + d, py);
        berries[index].arc(px, py, d, 0, TAU);
      }
      const b = -Math.PI / 2 + (i * TAU) / 8,
        sx = Math.cos(b) * ring,
        sy = Math.sin(b) * ring;
      for (let j = 0; j < 16; j++) {
        const angle = b + (j * Math.PI) / 8,
          d = 0.034 * (j % 2 ? 0.31 : j % 4 ? 0.68 : 1);
        const u = sx + Math.cos(angle) * d,
          w = sy + Math.sin(angle) * d;
        if (j) stars.lineTo(u, w);
        else stars.moveTo(u, w);
        const face = faces[(j >> 1) % 2];
        if (j % 2) {
          face.lineTo(u, w);
          face.closePath();
        } else {
          face.moveTo(sx, sy);
          face.lineTo(u, w);
        }
      }
      stars.closePath();
      for (let j = 0; j < 8; j++) {
        const angle = b + (j * Math.PI) / 4,
          d = 0.034 * 0.25 * (j % 2 ? 0.3 : 1);
        const u = sx + Math.cos(angle) * d,
          w = sy + Math.sin(angle) * d;
        if (j) glints.lineTo(u, w);
        else glints.moveTo(u, w);
      }
      glints.closePath();
    }
    renderer.trimPaths = cache = { extent, stem, needles, berries, stars, faces, glints };
  }
  c.save();
  c.scale(r, r);
  c.globalAlpha = 0.34;
  c.strokeStyle = '#4e7766';
  c.lineWidth = 1.4 / r;
  c.stroke(cache.stem);
  c.strokeStyle = '#628a73';
  c.lineWidth = 1.05 / r;
  c.stroke(cache.needles);
  c.fillStyle = '#b96360';
  for (const path of cache.berries) c.fill(path);
  c.globalAlpha = 0.4;
  c.fillStyle = '#fff1cf';
  c.fill(cache.stars);
  c.strokeStyle = '#a78949';
  c.lineWidth = 1 / r;
  c.stroke(cache.stars);
  c.fillStyle = C.white;
  c.fill(cache.faces[0]);
  c.fillStyle = '#efcfa0';
  c.fill(cache.faces[1]);
  c.fillStyle = '#d7b66b';
  c.fill(cache.glints);
  c.restore();
  return true;
}

export function drawHorizonTrim(renderer, v, open, reveal) {
  const c = renderer.ctx,
    r = renderer.r;
  // Eight paired evergreen sprigs give the revealed horizon a Christmas
  // frame. Their eightfold symmetry leaves every active candy source legible.
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + ((i + 0.5) * TAU) / 8,
      rad = Math.min(1.34 + 0.06 * open, (v.arenaExtent ?? 1.58) - 0.12),
      size = r * 0.145;
    c.save();
    c.rotate(a);
    c.translate(r * rad, 0);
    c.rotate(Math.PI / 2);
    c.globalAlpha = open * (0.34 + 0.08 * reveal);
    curvedStroke(
      c,
      [
        [-size * 0.95, size * 0.16],
        [0, -size * 0.1],
        [size * 0.96, size * 0.12],
      ],
      '#4e7766',
      1.4
    );
    c.beginPath();
    for (let j = 0; j < 7; j++) {
      const x = (-0.78 + j * 0.26) * size,
        y = -size * 0.08 + Math.abs(x) * 0.18,
        tip = size * (0.35 - (0.12 * Math.abs(j - 3)) / 3);
      c.moveTo(x + size * 0.19, y - tip);
      c.lineTo(x, y);
      c.lineTo(x + size * 0.19, y + tip);
    }
    c.strokeStyle = '#628a73';
    c.lineWidth = 1.05;
    c.stroke();
    for (const [x, y] of [
      [-0.1, 0.15],
      [0.08, 0.21],
      [0.15, 0.03],
    ])
      circle(c, x * size, y * size, size * 0.105, '#b96360');
    c.restore();
  }
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 8,
      rad = Math.min(1.48, (v.arenaExtent ?? 1.58) - 0.06),
      size = r * 0.034;
    c.save();
    c.rotate(a);
    c.translate(r * rad, 0);
    c.globalAlpha = open * (0.4 + 0.1 * reveal);
    christmasStar(c, 0, 0, size);
    c.restore();
  }
}

export function drawBitSources(renderer, v, space) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const source of v.bitSources || []) {
    if (
      (source.space || 'world') !== space ||
      source.visible === false ||
      !Number.isFinite(source.x) ||
      !Number.isFinite(source.y)
    )
      continue;
    const charge = clamp(source.charge),
      age = Number.isFinite(source.fireAge) ? source.fireAge : -1,
      after = age >= 0,
      recoil = after ? Math.exp(-age / 95) : 0,
      fade = after ? 1 - clamp((age - 170) / 340) : 0.3 + 0.7 * charge;
    if (fade <= 0) continue;
    const size = r * (0.043 + 0.006 * charge),
      angle =
        source.heading ?? Math.atan2((source.targetY ?? 0) - source.y, (source.targetX ?? 0) - source.x),
      kick = renderer.reducedMotion ? 0 : r * 0.025 * recoil;
    if (!after && Number.isFinite(source.targetX) && Number.isFinite(source.targetY)) {
      const x = source.targetX * r,
        y = source.targetY * r,
        rr = r * (0.065 - 0.018 * charge);
      circle(c, x, y, rr, null, rgba(C.red, 0.24 + 0.55 * charge), source.locked ? 2.2 : 1.3);
      if (source.locked) {
        stroke(
          c,
          [
            [x - r * 0.022, y - r * 0.01],
            [x + r * 0.022, y + r * 0.01],
          ],
          rgba(C.red, 0.7),
          2.0
        );
        circle(c, x, y, rr + r * 0.016, null, rgba(C.red, 0.18), 1);
      }
    }
    c.save();
    c.translate(source.x * r, source.y * r);
    c.rotate(angle);
    c.translate(-kick, 0);
    c.globalAlpha = fade;
    // Suspended peppermint bits charge at their own position. Their small
    // silver fins and red muzzle never resemble a gold resonance opportunity.
    for (const side of [-1, 1])
      polygon(
        c,
        [
          [-size * 0.33, side * size * 0.55],
          [-size * 1.35, side * size * 0.83],
          [-size * 0.93, side * size * 0.17],
        ],
        '#d8e3e3',
        '#607477',
        1.25
      );
    circle(c, 0, 0, size + 1.2, C.white);
    circle(c, 0, 0, size, C.white, C.ink, 1.7);
    c.save();
    c.rotate(renderer.reducedMotion ? 0 : charge * 1.8 + recoil * 0.35);
    for (let i = 0; i < 4; i++) {
      c.save();
      c.rotate((i * TAU) / 4);
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, size * 0.82, -0.1, 0.56);
      c.closePath();
      c.fillStyle = C.red;
      c.fill();
      c.restore();
    }
    c.restore();
    circle(c, 0, 0, size * 0.2, C.white, C.ink, 0.9);
    if (!after && charge > 0) {
      c.beginPath();
      c.arc(0, 0, size * 1.38, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * charge);
      c.strokeStyle = rgba(C.red, 0.42 + 0.54 * charge);
      c.lineWidth = 1.6 + charge * 0.9;
      c.stroke();
      circle(c, size * 1.09, 0, size * (0.11 + 0.14 * charge), C.white, C.red, 1.3);
    }
    if (after && age < 240) {
      const q = age / 240,
        reach = size * (1.22 + 1.3 * q);
      for (const side of [-1, 1])
        stroke(
          c,
          [
            [reach, side * size * 0.16],
            [reach + size * 0.46, side * size * (0.39 + 0.34 * q)],
          ],
          rgba(C.red, 1 - q),
          2.3 * (1 - q) + 0.7
        );
      star(c, size * 1.32, 0, size * 0.65 * (1 - q), C.white, C.red);
    }
    c.restore();
  }
}

export function drawBitEndings(renderer, v, space) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const e of v.effects || []) {
    if (e.type !== 'bitEnd' || (e.space || 'world') !== space) continue;
    const age = effectAge(v, e),
      q = age / 340;
    if (q < 0 || q >= 1) continue;
    const fade = (1 - q) ** 1.4,
      travel = renderer.reducedMotion ? q * 0.12 : 1 - (1 - q) ** 2,
      x = (e.x || 0) * r,
      y = (e.y || 0) * r,
      size = Math.max(2, r * (e.radius || 0.043));
    c.save();
    c.translate(x, y);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8 + (e.angle || 0),
        rr = size * (0.35 + 2.3 * travel),
        s = size * (i % 2 ? 0.24 : 0.34) * fade;
      c.save();
      c.translate(Math.cos(a) * rr, Math.sin(a) * rr);
      c.rotate(a + travel * 1.3);
      polygon(
        c,
        [
          [-s, -s * 0.45],
          [s * 0.7, -s * 0.75],
          [s * 0.4, s],
        ],
        i % 3 === 0 ? C.red : '#f4f7ef',
        i % 3 === 0 ? C.white : '#a9bbb4',
        0.7
      );
      c.restore();
    }
    if (age < 70) star(c, 0, 0, size * (1 - age / 80), C.white, C.red);
    c.restore();
  }
}
