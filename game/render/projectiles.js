/** 음표의 궤적과 머리, 꼬리, 외부 탄과 마지막 구체를 엔진에서 전달한 위치에 그린다. */
import { arcContour } from '../motion.js';
import { C, circle, polygon, rgba, smoothstep, star, stroke } from '../paint.js';
import { annularSectorPath } from './symbols.js';

// The flags describe the route: one straight, two bending, three homing.
// A successful player return still travels straight back to the bell.
const bendingNote = (p) =>
  !p.returned &&
  !['chord', 'bit', 'homing'].includes(p.style) &&
  (Math.abs(p.curve || 0) > 1e-6 ||
    p.style === 'boomerang' ||
    (p.style === 'orbit' && Math.abs(p.orbitSpeed ?? 0.9) > 1e-6));

// Visual sizes are independent of the engine's collision radius. Broad waves
// and lasers still paint their exact damage geometry; only small actors grow.
const noteSize = (p, r) => Math.max(3.8, (p.radius || 0.02) * r * 1.44);

function noteDiamond(c, x, y, color) {
  c.beginPath();
  c.moveTo(x, 0);
  c.lineTo(0, -y);
  c.lineTo(-x, 0);
  c.lineTo(0, y);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

// Three world samples are the common case. Reuse their two colours and
// write the path directly to avoid per-note coordinate and colour arrays.
const trailInk = new Map(
  [C.ink, C.curve, C.electric].map((color) => [
    color,
    [null, rgba(color, 0.08 + 0.25 / 3), rgba(color, 0.08 + 0.5 / 3)],
  ])
);

const returnInk = [rgba(C.green, 0.36), rgba(C.white, 0.86)];

const homingInk = [rgba(C.red, 0.11), rgba(C.red, 0.47)],
  replyInk = [rgba(C.red, 0.18), rgba(C.red, 0.84)];

function paintNoteTrail(c, p, r, trail, homing, returned, reply, accent, gold) {
  if (homing || returned) {
    const ink = returned
      ? returnInk
      : accent !== C.red
        ? [rgba(accent, reply ? 0.18 : 0.11), rgba(accent, reply ? 0.84 : 0.47)]
        : reply
          ? replyInk
          : homingInk;
    const weight = returned ? Math.max(2, (p.radius || 0.02) * r) : noteSize(p, r);
    c.beginPath();
    c.moveTo(trail[0].x * r, trail[0].y * r);
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i],
        b = trail[i + 1] ?? p;
      if (homing) c.quadraticCurveTo(a.x * r, a.y * r, (a.x * r + b.x * r) / 2, (a.y * r + b.y * r) / 2);
      else c.lineTo(a.x * r, a.y * r);
    }
    c.lineTo(p.x * r, p.y * r);
    c.strokeStyle = ink[0];
    c.lineWidth = weight * (returned ? 1.3 : reply ? 1.6 : 1.05);
    c.stroke();
    c.strokeStyle = ink[1];
    c.lineWidth = returned
      ? Math.max(1.2, weight * 0.35)
      : Math.max(1.3, weight * (reply ? 0.42 : 0.25));
    c.stroke();
    return;
  }
  const inks = trail.length === 3 ? trailInk.get(accent) : null;
  c.lineWidth = Math.max(1.3, (p.radius || 0.02) * r * (gold ? 0.8 : 0.7));
  for (let i = 1; i < trail.length; i++) {
    c.beginPath();
    c.moveTo(trail[i - 1].x * r, trail[i - 1].y * r);
    c.lineTo(trail[i].x * r, trail[i].y * r);
    c.strokeStyle = inks?.[i] ?? rgba(accent, 0.08 + (0.25 * i) / trail.length);
    c.stroke();
  }
}

const finalNoteHead = (c, size, reply = false) => {
  // A plain white energy sphere. Its fixed circular body matches the physical
  // radius; only the coloured light outside that body may pulse.
  // A local falloff keeps the closing parries free of full-canvas blur.
  c.save();
  const tint = reply ? '#d94e55' : '#efbb32';
  const glow = c.createRadialGradient?.(0, 0, size, 0, 0, size * 1.84);
  if (glow?.addColorStop) {
    glow.addColorStop(0, rgba(tint, 0.54));
    glow.addColorStop(0.37, rgba(tint, 0.22));
    glow.addColorStop(0.74, rgba(tint, 0.044));
    glow.addColorStop(1, rgba(tint, 0));
    circle(c, 0, 0, size * 1.84, glow);
  }
  circle(c, 0, 0, size, C.white, reply ? '#c64049' : '#e7b333', Math.max(2.3, size * 0.15));
  circle(c, 0, 0, size * 0.94, null, reply ? '#ffd1d4' : '#fff2b6', Math.max(1, size * 0.045));
  c.restore();
};

export function drawProjectiles(renderer, v, space) {
  const c = renderer.ctx,
    r = renderer.r;
  for (let layer = 0; layer < 2; layer++) {
    const list = layer ? v.projectiles : v.projectileGhosts;
    if (!list?.length) continue;
    for (const p of list) {
      if ((p.space || 'world') !== space || p.alpha <= 0) continue;
      const returned = !!p.returned,
        gold = !!p.parryable,
        reply = gold && !returned && p.rally && (p.rallyRound || 1) > 1,
        homing = !returned && (p.style === 'homing' || p.homing || reply),
        col = returned ? C.green : reply ? C.red : gold ? C.gold : C.ink,
        trail = p.trail || [];
      c.save();
      c.globalAlpha = p.alpha ?? 1;
      if ((p.arc || p.visual === 'soundArc') && !returned) {
        const arc = p.arc || {},
          angle = arc.centerAngle ?? p.angle ?? Math.atan2(p.y, p.x),
          distance = arc.radialDistance ?? Math.hypot(p.x, p.y),
          half = arc.halfAngle ?? p.arcHalfAngle ?? 0.18,
          inner = Math.max(0.001, arc.innerRadius ?? distance - (p.radius || 0.025)),
          outer = Math.max(inner + 0.001, arc.outerRadius ?? distance + (p.radius || 0.025));
        c.rotate(angle);
        // Only the curved front and its decorative dot reach the ring.
        if (arc.tapered) {
          const radialHalf = (outer - inner) / 2,
            count = Math.max(
              24,
              Math.ceil(half * Math.sqrt(r / 0.18)) * 2,
              Math.ceil((radialHalf * r * 0.4) ** (1 / 0.7)) * 4
            );
          const contour = arcContour(
            {
              ...arc,
              halfAngle: half,
              radialDistance: distance,
              innerRadius: inner,
              outerRadius: outer,
            },
            count,
            r,
            (renderer.arcFront ??= [])
          );
          const dot = inner - 0.092,
            decor = smoothstep((inner - 0.22) / 0.2),
            dotRadius = Math.min(0.024, dot * half * 0.16);
          if (decor > 0)
            circle(
              c,
              r * dot,
              0,
              r * dotRadius,
              rgba(C.ink, 0.85 * decor),
              rgba(C.white, 0.78 * decor),
              Math.max(0.85, r * 0.005)
            );
          polygon(c, contour, C.ink, rgba(C.white, 0.72), 1.15);
        } else {
          annularSectorPath(c, r * inner, r * outer, half);
          c.strokeStyle = C.white;
          c.lineWidth = 3.0;
          c.stroke();
          c.fillStyle = C.ink;
          c.fill();
        }
        c.restore();
        continue;
      }
      if ((p.halfWidth || 0) > 0 && !returned) {
        const a = p.bodyA,
          b = p.bodyB,
          angle = p.angle ?? Math.atan2(p.y, p.x),
          tx = -Math.sin(angle),
          ty = Math.cos(angle),
          half = p.halfWidth,
          body = [
            a || { x: p.x - tx * half, y: p.y - ty * half },
            b || { x: p.x + tx * half, y: p.y + ty * half },
          ],
          radius = Math.max(1.2, (p.radius || 0.025) * r);
        for (let i = 0; i < trail.length; i++) {
          const q = trail[i],
            age = (i + 1) / trail.length,
            ta = Math.atan2(q.y, q.x),
            dx = -Math.sin(ta) * half,
            dy = Math.cos(ta) * half;
          stroke(
            c,
            [
              [(q.x - dx) * r, (q.y - dy) * r],
              [(q.x + dx) * r, (q.y + dy) * r],
            ],
            rgba(C.ink, 0.025 + 0.045 * age),
            radius * 1.4
          );
        }
        const points = body.map((q) => [q.x * r, q.y * r]);
        stroke(c, points, C.white, radius * 2 + 2.6);
        stroke(c, points, C.ink, radius * 2);
        // A broad note-head carries the whole collision capsule; only the slender
        // stems are decorative, like the stems on ordinary point notes.
        c.translate(p.x * r, p.y * r);
        c.rotate(angle - Math.PI / 2);
        for (const side of [-1, 1]) {
          const x = side * half * r * 0.86;
          stroke(
            c,
            [
              [x, 0],
              [x, -radius * 3.2],
            ],
            C.ink,
            Math.max(1.2, radius * 0.3)
          );
        }
        stroke(
          c,
          [
            [-half * r * 0.86, -radius * 3.2],
            [half * r * 0.86, -radius * 3.2],
          ],
          C.ink,
          Math.max(1.4, radius * 0.46)
        );
        stroke(
          c,
          [
            [-half * r * 0.77, -radius * 0.21],
            [half * r * 0.77, -radius * 0.21],
          ],
          rgba(C.white, 0.7),
          Math.max(1, radius * 0.24)
        );
        c.restore();
        continue;
      }
      // Gold describes the head's parry rule. The stem, flag and wake
      // describe its path independently, even on a gold note.
      const electric = p.visual === 'electric' && !returned,
        doubled = !homing && bendingNote(p),
        accent = electric ? C.electric : returned ? C.green : homing ? C.red : doubled ? C.curve : C.ink;
      if (
        !p.finalNote &&
        !p.tailless &&
        p.visual !== 'finalNote' &&
        p.visual !== 'candy' &&
        p.style !== 'bit'
      ) {
        if (trail.length) paintNoteTrail(c, p, r, trail, homing, returned, reply, accent, gold);
      }
      const previous = trail[trail.length - 1],
        tangent =
          !Number.isFinite(p.heading) &&
          !returned &&
          previous &&
          Math.hypot(p.x - previous.x, p.y - previous.y) > 0.00001
            ? Math.atan2(p.y - previous.y, p.x - previous.x)
            : null,
        heading = Number.isFinite(p.heading)
          ? p.heading
          : returned
            ? Math.atan2(-p.y, -p.x)
            : (tangent ?? (p.angle ?? Math.atan2(p.y, p.x)) + (p.incoming ? Math.PI : 0));
      c.translate(p.x * r, p.y * r);
      c.rotate(heading - Math.PI / 2);
      const size = noteSize(p, r);
      if (p.finalNote || p.tailless || p.visual === 'finalNote') {
        const giant = r * (p.radius || 0.12),
          pulse = renderer.reducedMotion ? 1 : 0.95 + 0.05 * Math.sin(v.time / 85);
        const tint = reply ? C.red : C.gold;
        circle(c, 0, 0, giant * 1.65 * pulse, rgba(tint, reply ? 0.18 : 0.14));
        circle(c, 0, 0, giant * 1.36 * pulse, null, rgba(tint, 0.38), 2.0);
        finalNoteHead(c, giant, reply);
        if (p.pending) circle(c, 0, 0, giant * 1.93, null, reply ? '#a63340' : C.goldDark, 2.7);
        c.restore();
        continue;
      }
      if (gold && !returned) circle(c, 0, 0, size * 1.9, rgba(C.gold, 0.1));
      if (reply) {
        const echo = renderer.reducedMotion ? 0 : Math.sin(v.time / 78) * 0.055;
        for (const shell of [1.82, 2.45]) {
          c.beginPath();
          c.arc(0, 0, size * (shell + echo), -Math.PI * 0.14, Math.PI * 1.14);
          c.strokeStyle = C.white;
          c.lineWidth = 4.2;
          c.stroke();
          c.strokeStyle = C.red;
          c.lineWidth = 2.35;
          c.stroke();
        }
      }
      if (p.visual === 'candy') {
        // A narrow striped cane leads with its tapered stem; no circular bead or
        // note-head is attached to the nose. The hook stays at the trailing end.
        const outline = returned ? C.green : gold ? C.goldDark : C.ink;
        c.beginPath();
        c.moveTo(0, size * 0.32);
        c.lineTo(0, -size * 3.1);
        c.bezierCurveTo(0, -size * 4.15, size * 1.9, -size * 4.15, size * 1.9, -size * 3.08);
        c.strokeStyle = C.white;
        c.lineWidth = size * 0.66 + 2.5;
        c.stroke();
        c.strokeStyle = outline;
        c.lineWidth = size * 0.66 + 1.1;
        c.stroke();
        c.strokeStyle = C.white;
        c.lineWidth = size * 0.66;
        c.stroke();
        for (const y of [0.02, -0.7, -1.45, -2.25, -3.05])
          stroke(
            c,
            [
              [-size * 0.22, size * (y - 0.15)],
              [size * 0.22, size * (y + 0.15)],
            ],
            returned ? C.green : C.red,
            size * 0.3
          );
        stroke(
          c,
          [
            [size * 0.41, -size * 3.75],
            [size * 0.69, -size * 3.5],
          ],
          returned ? C.green : C.red,
          size * 0.28
        );
        stroke(
          c,
          [
            [size * 1.48, -size * 3.72],
            [size * 1.31, -size * 3.44],
          ],
          returned ? C.green : C.red,
          size * 0.28
        );
        c.restore();
        continue;
      }
      // The native path backend can draw these few strokes directly. Sampling
      // a translucent texture at a different angle for every small note was
      // more expensive in dense volleys, even when the glyph cache was warm.
      const body = { time: v.time, gold, returned, homing, doubled, reply, electric, col, accent };
      if (renderer.supportsPaths || reply || electric) renderer.drawNoteBody(c, size, body);
      else {
        const style = (gold ? 1 : 0) + (returned ? 2 : 0) + (homing ? 4 : doubled ? 8 : 0);
        if (
          !renderer.layers.glyph(c, renderer.dpr, size, style, (ctx, unit) =>
            renderer.drawNoteBody(ctx, unit, body)
          )
        )
          renderer.drawNoteBody(c, size, body);
      }
      if (p.pending) {
        circle(c, 0, 0, size * 2.1, null, C.goldDark, 1.7);
        star(c, 0, -size * 2.7, size * 0.55, C.goldDark);
      }
      c.restore();
    }
  }
}

export function drawNoteBody(
  renderer,
  c,
  size,
  { time, gold, returned, homing, doubled, reply, electric, col, accent }
) {
  // Only the head collides. Double flags mean a fixed curve and triple
  // flags mean bounded homing, including the boss's parryable reply.
  const flags = homing ? 3 : doubled ? 2 : 1,
    stem = homing ? 3.8 : doubled ? 2.9 : 2.3,
    multiple = flags > 1;
  c.beginPath();
  c.moveTo(size * 0.7, 0);
  c.lineTo(size * 0.7, -size * stem);
  c.strokeStyle = accent;
  c.lineWidth = multiple ? Math.max(1.55, size * 0.31) : Math.max(1.3, size * 0.25);
  c.stroke();
  c.lineWidth = multiple ? Math.max(1.5, size * 0.29) : Math.max(1.25, size * 0.24);
  for (let i = 0; i < flags; i++) {
    const top = stem - i * (homing ? 1.15 : 1.25);
    c.beginPath();
    c.moveTo(size * 0.7, -size * top);
    c.quadraticCurveTo(
      size * (multiple ? 1.9 : 1.82),
      -size * (top - (multiple ? 0.34 : 0.36)),
      size * (multiple ? 1.38 : 1.3),
      -size * (top - (multiple ? 0.96 : 1.18))
    );
    c.stroke();
  }
  if (gold || returned) {
    noteDiamond(c, size * 1.05, size, col);
    c.strokeStyle = C.white;
    c.lineWidth = 3.3;
    c.stroke();
    c.fill();
    c.strokeStyle = reply ? '#a3363f' : C.ink;
    c.lineWidth = 1.65;
    c.stroke();
    const core = size * (reply ? 0.29 : 0.5);
    noteDiamond(c, core, core, reply ? C.gold : C.white);
    if (reply) star(c, 0, 0, size * 0.13, C.white);
  } else if (electric) {
    renderer.drawSparks(time, 0, 0, size);
    circle(c, 0, 0, size + 1.35, C.white);
    circle(c, 0, 0, size, C.electric);
    c.beginPath();
    c.moveTo(size * 0.42, -size * 0.83);
    c.lineTo(-size * 0.59, size * 0.11);
    c.lineTo(0, size * 0.11);
    c.lineTo(-size * 0.38, size * 0.84);
    c.lineTo(size * 0.62, -size * 0.14);
    c.lineTo(0, -size * 0.14);
    c.closePath();
    c.fillStyle = C.white;
    c.fill();
  } else {
    circle(c, 0, 0, size + 1.35, C.white);
    circle(c, 0, 0, size, C.ink);
    c.beginPath();
    c.moveTo(-size * 0.32, -size * 0.35);
    c.lineTo(size * 0.34, size * 0.28);
    c.strokeStyle = C.white;
    c.lineWidth = Math.max(1.25, size * 0.24);
    c.stroke();
  }
}
