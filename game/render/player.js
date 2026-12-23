/** 굽쇠의 자세, 접점과 조율 빔, 감전 및 체력 기호를 그린다. */
import { bellFinishProfile } from '../bells.js';
import {
  C,
  TAU,
  circle,
  clamp,
  ellipse,
  mixColor,
  polygon,
  rgba,
  smoothstep,
  star,
  stroke,
} from '../paint.js';
import { drawElectricShock } from '../static-field.js';
import { angularDistance, effectAge, playerBodies } from './view.js';

const ringSurfaceColor = () => mixColor(C.bg, C.ring, 0.72);

const flatForkSymbol = (c, size, { outline = C.ink, vibration = 0, flex = 0 } = {}) => {
  // Both tines flex about the same rigid neck. The socket and the physical
  // centre stay in place while the tips close and spring apart.
  const s = size,
    wide = 0.53 + vibration / s,
    narrow = 0.27 + vibration / s,
    outer = wide + flex,
    inner = narrow + flex;
  const points = [
    [-outer, -1.38],
    [-inner, -1.38],
    [-narrow, -0.06],
    [-0.16, 0.12],
    [0.16, 0.12],
    [narrow, -0.06],
    [inner, -1.38],
    [outer, -1.38],
    [wide, 0.04],
    [0.35, 0.33],
    [0.13, 0.42],
    [0.13, 0.84],
    [-0.13, 0.84],
    [-0.13, 0.42],
    [-0.35, 0.33],
    [-wide, 0.04],
  ].map(([x, y]) => [x * s, y * s]);
  c.save();
  c.lineJoin = 'round';
  polygon(c, points, outline);
  c.restore();
};

// A 24-unit engraved sharp. All four contours wind in the same direction,
// so one nonzero fill joins the thin shafts to the rising crossbars.
function traceLifeSharp(path) {
  path.moveTo(-5.2, -8.8);
  path.lineTo(-2.4, -9.7);
  path.lineTo(-2.4, 11.1);
  path.lineTo(-5.2, 12);
  path.closePath();
  path.moveTo(2.4, -11.1);
  path.lineTo(5.2, -12);
  path.lineTo(5.2, 8.8);
  path.lineTo(2.4, 9.7);
  path.closePath();
  path.moveTo(-8.2, -2.9);
  path.lineTo(8.2, -8.5);
  path.lineTo(8.2, -4.5);
  path.lineTo(-8.2, 1.1);
  path.closePath();
  path.moveTo(-8.2, 4.5);
  path.lineTo(8.2, -1.1);
  path.lineTo(8.2, 2.9);
  path.lineTo(-8.2, 8.5);
  path.closePath();
}

const lifeSharp = typeof Path2D === 'function' ? new Path2D() : null;

if (lifeSharp) traceLifeSharp(lifeSharp);

function drawLifeSharp(c, angle, radius, height, ink) {
  c.save();
  c.translate(Math.cos(angle) * radius, Math.sin(angle) * radius);
  c.rotate(angle - Math.PI / 2);
  c.scale(height / 24, height / 24);
  // White behind the whole shape keeps the small counter open over fire.
  c.lineJoin = 'round';
  c.lineWidth = 4.8;
  c.strokeStyle = C.white;
  c.fillStyle = ink;
  if (lifeSharp) {
    c.stroke(lifeSharp);
    c.fill(lifeSharp);
  } else {
    c.beginPath();
    traceLifeSharp(c);
    c.stroke();
    c.fill();
  }
  c.restore();
}

export function drawTuneBeam(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    b = v.beam;
  if (!b || v.player?.tune?.stage === 'intent') return;
  const active = !!b.active,
    warm = clamp(b.warmup),
    power = clamp(b.intensity),
    itemPower = !!v.player?.itemPower?.active,
    col = itemPower ? C.green : b.boost ? C.gold : C.green;
  if (!active && warm <= 0) return;
  if (!active) {
    // Powered warmup gathers an unmistakable red/green corona toward the bell.
    // It starts after held intent, never during a short resonance tap.
    const count = itemPower ? 6 : 3;
    for (let i = 0; i < count; i++) {
      const rad = r * (0.25 + (0.46 + (i % 3) * 0.1) * (1 - warm)),
        a = (renderer.reducedMotion ? 0 : v.time / (itemPower ? 650 : 1700)) + (i * TAU) / count;
      c.beginPath();
      c.arc(0, 0, rad, a, a + (itemPower ? 0.74 : 1.25));
      c.strokeStyle = rgba(
        itemPower ? (i % 2 ? C.red : C.green) : col,
        (itemPower ? 0.45 : 0.2) + warm * (itemPower ? 0.45 : 0.45)
      );
      c.lineWidth = itemPower ? 2.5 + warm * 2.6 : 1.5 + warm * 1.5;
      c.stroke();
      if (itemPower) {
        const end = a + 0.74;
        star(
          c,
          Math.cos(end) * rad,
          Math.sin(end) * rad,
          r * (0.02 + 0.012 * warm),
          i % 2 ? C.red : C.green,
          C.white
        );
      }
    }
    circle(
      c,
      0,
      0,
      r * (0.29 + 0.055 * (1 - warm)),
      null,
      rgba(
        itemPower ? C.goldDark : b.boost ? C.goldDark : C.green,
        itemPower ? 0.42 + warm * 0.35 : 0.13 + warm * 0.26
      ),
      itemPower ? 3.3 : 2.2
    );
    if (itemPower) {
      const sweep = renderer.reducedMotion ? 0 : v.time / 420;
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 + sweep,
          rr = r * (0.27 + 0.035 * (1 - warm));
        star(
          c,
          Math.cos(a) * rr,
          Math.sin(a) * rr,
          r * 0.016,
          rgba(i % 2 ? C.green : C.red, 0.55 + warm * 0.4)
        );
      }
    }
  } else
    for (let i = 0; i < 2; i++) {
      const q = (v.time / 1200 + i * 0.5) % 1;
      circle(c, 0, 0, r * (0.24 + 0.63 * (1 - q)), null, rgba(col, 0.07 + 0.08 * power), 1.5);
    }
  const beams = v.beams?.length
      ? v.beams
      : playerBodies(v).map((p) => ({ ...b, angle: p.angle ?? b.angle })),
    filament = beams.length === 3 ? 0.66 : 1;
  for (const beam of beams) {
    c.save();
    c.rotate(beam.angle ?? v.player?.angle ?? Math.PI / 2);
    if (!active) {
      const front = r * (0.9 - 0.67 * warm);
      if (itemPower) {
        stroke(
          c,
          [
            [r * 0.915, 0],
            [front, 0],
          ],
          rgba(C.green, 0.15),
          r * 0.064
        );
        for (const side of [-1, 1]) {
          const points = [];
          for (let i = 0; i <= 28; i++) {
            const q = i / 28,
              x = r * 0.915 + (front - r * 0.915) * q,
              amplitude = r * 0.02 * Math.sin(q * Math.PI),
              y =
                Math.sin(
                  q * TAU * 1.7 - (renderer.reducedMotion ? 0 : v.time / 75) + (side * Math.PI) / 2
                ) * amplitude;
            points.push([x, y]);
          }
          stroke(c, points, side < 0 ? C.green : C.red, Math.max(2.1, r * 0.013));
        }
        stroke(
          c,
          [
            [r * 0.915, 0],
            [front, 0],
          ],
          C.white,
          Math.max(1.8, r * 0.01)
        );
        star(c, front, 0, r * (0.03 + 0.015 * warm), C.white, C.red);
        star(c, front, 0, r * 0.017, C.gold);
      } else {
        stroke(
          c,
          [
            [r * 0.915, 0],
            [front, 0],
          ],
          rgba(col, 0.34 + warm * 0.3),
          2.4
        );
        circle(c, front, 0, r * (b.boost ? 0.016 : 0.01), col);
      }
      for (const side of [-1, 1])
        stroke(
          c,
          [
            [r * 0.92, side * r * (itemPower ? 0.043 : 0.027)],
            [r * 0.86, side * r * 0.012],
          ],
          rgba(itemPower ? (side < 0 ? C.green : C.red) : col, 0.5 + warm * 0.35),
          itemPower ? 3.4 : 2
        );
      c.restore();
      continue;
    }
    const start = r * 0.915,
      end = r * 0.21;
    if (itemPower) {
      // Two festive strands braid around a bright core. The same narrow route
      // still points from the instrument to the bell; this is not a new hazard.
      stroke(
        c,
        [
          [end, 0],
          [start, 0],
        ],
        rgba(C.green, 0.18 * filament),
        r * 0.086 * filament
      );
      stroke(
        c,
        [
          [end, 0],
          [start, 0],
        ],
        rgba(C.white, 0.96),
        r * 0.038 * filament
      );
      for (const strand of [-1, 1]) {
        const points = [];
        for (let i = 0; i <= 48; i++) {
          const q = i / 48,
            x = end + (start - end) * q,
            envelope = Math.sin(q * Math.PI),
            phase = q * TAU * 2.5 - (renderer.reducedMotion ? 0 : v.time / 66),
            y = Math.sin(phase + (strand * Math.PI) / 2) * r * 0.026 * envelope;
          points.push([x, y]);
        }
        stroke(c, points, strand < 0 ? C.green : C.red, Math.max(2.6, r * 0.014) * filament);
      }
      stroke(
        c,
        [
          [end, 0],
          [start, 0],
        ],
        C.white,
        Math.max(2.0, r * 0.011) * filament
      );
      for (let i = 0; i < 4; i++) {
        const q = renderer.reducedMotion ? (i + 0.5) / 4 : (v.time / 520 + i / 4) % 1,
          x = start - (start - end) * q,
          size = r * (i % 2 ? 0.014 : 0.02);
        star(
          c,
          x,
          Math.sin(q * Math.PI) * r * 0.011,
          size,
          i % 2 ? C.white : '#fff1bc',
          i % 2 ? C.green : C.red
        );
      }
      const burst = renderer.reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(v.time / 70);
      star(c, end, 0, r * 0.067 * burst, C.white, C.green);
      star(c, end, 0, r * 0.036 * burst, C.red);
      circle(c, end, 0, r * 0.013, C.gold);
      c.restore();
      continue;
    }
    stroke(
      c,
      [
        [end, 0],
        [start, 0],
      ],
      rgba(col, (0.13 + 0.12 * power) * filament),
      r * (b.boost ? 0.041 : 0.024) * filament
    );
    for (let strand = -1; strand <= 1; strand++) {
      const points = [];
      for (let i = 0; i <= 40; i++) {
        const q = i / 40,
          x = end + (start - end) * q,
          envelope = Math.sin(q * Math.PI),
          y =
            (Math.sin(q * 26 - v.time / 48 + strand * 1.8) * r * 0.005 + strand * r * 0.003) * envelope;
        points.push([x, y]);
      }
      stroke(
        c,
        points,
        strand === 0 ? C.ink : rgba(col, (0.52 + power * 0.35) * filament),
        Math.max(1, (strand === 0 ? (b.boost ? 2.6 : 1.8) : 1.4) * filament)
      );
    }
    const q = (v.time % 430) / 430,
      x = start - (start - end) * q;
    circle(c, x, 0, Math.max(1.7, r * 0.009), b.boost ? C.gold : C.white, C.ink, 0.7);
    circle(c, r * 0.21, 0, r * (0.02 + power * 0.015), rgba(col, 0.28));
    c.restore();
  }
}

// Legacy plum electric notes retain their original two short filaments.
// Change their shape in discrete steps without pulsing the screen brightness.
export function drawSparks(renderer, time, x, y, size, remaining) {
  const step = renderer.reducedMotion ? 0 : Math.floor(time / 64);
  const c = renderer.ctx;
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.globalAlpha *= clamp(remaining * 4);
  c.lineJoin = 'round';
  c.beginPath();
  for (let side = -1; side <= 1; side += 2) {
    const knot = Math.sin(step * 2.2 + side) * 0.28;
    c.moveTo(side * 1.14, -1.15 + knot);
    c.lineTo(side * (1.96 + knot), -0.12);
    c.lineTo(side * 1.32, knot);
    c.lineTo(side * (1.81 - knot), 1.12);
    c.lineTo(side * 0.92, 0.73 + knot);
  }
  c.strokeStyle = C.white;
  c.lineWidth = 0.46;
  c.stroke();
  c.strokeStyle = C.electric;
  c.lineWidth = 0.24;
  c.stroke();
  c.restore();
}

export function drawPlayerShock(renderer, v, p, x, y) {
  const source = v.effects?.findLast((e) => e.type === 'electricShock' || e.type === 'shock');
  if (source?.type === 'shock')
    renderer.drawSparks(v.time, x, y, Math.max(6, renderer.r * 0.064), p.shockRemaining);
  else drawElectricShock(renderer, x, y, v.time - (source?.time ?? 0), p.shockRemaining, p.hideProgress);
}

export function drawPlayerVitals(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    p = v.player || {},
    max = Math.max(1, Math.round(p.maxLife || 6)),
    life = clamp(p.life ?? max, 0, max);
  const angle = (p.angle ?? Math.PI / 2) + renderer.camera,
    finish = bellFinishProfile(v.boss).completion;
  // Tie tangential spacing to the glyph size, including at the smallest
  // arena zoom. Keep the white edge inside short landscape viewports.
  const height = Math.min(clamp(r * 0.079, 12.7, 18.8), r * 0.158),
    edge = renderer.h - renderer.cy - 0.5;
  const rad = Math.min(r * 1.153, edge - height * 0.62),
    spacing = (height * 1.1) / rad,
    first = angle - ((max - 1) * spacing) / 2;
  c.save();
  c.translate(renderer.cx, renderer.cy);
  c.globalAlpha = 1 - finish * 0.55;
  for (let i = 0; i < max; i++)
    drawLifeSharp(c, first + i * spacing, rad, height, i < life ? C.health : '#c0cddd');
  // Count backwards from the most recent loss to its matching empty slot.
  const effects = v.effects || [];
  for (let i = effects.length - 1, index = life; i >= 0; i--) {
    const e = effects[i];
    if (e.type === 'hurt' && e.damage !== false && index < max) {
      const q = effectAge(v, e) / 500;
      if (q < 0 || q >= 1) continue;
      const h = height * (1 - q * 0.4),
        rr = Math.min(edge - h * 0.62, rad + r * 0.035 * q * (renderer.reducedMotion ? 0.15 : 1));
      c.save();
      c.globalAlpha *= (1 - q) ** 1.4;
      drawLifeSharp(c, first + index * spacing, rr, h, C.hurt);
      c.restore();
      index++;
    } else if (e.type === 'heal' && e.amount > 0) {
      const q = effectAge(v, e) / 900;
      if (q < 0 || q >= 1) continue;
      const a = first + clamp((e.life ?? life) - 1, 0, max - 1) * spacing,
        fade = (1 - q) ** 1.3;
      const rr = Math.min(
        edge - height * 0.62,
        rad + (renderer.reducedMotion ? 0 : r * 0.055 * (1 - q))
      );
      c.save();
      c.globalAlpha *= fade;
      drawLifeSharp(c, a, rr, height, C.health);
      star(c, Math.cos(a) * rr, Math.sin(a) * rr, r * 0.021 * fade, C.white, C.health);
      c.restore();
    }
  }
  c.restore();
}

export function drawPlayer(renderer, v) {
  const players = playerBodies(v);
  if (players.length === 3) {
    renderer.drawTuningFrame(v, players);
    for (const p of players) renderer.drawContactTip(v, p);
  } else for (const p of players) renderer.drawPlayerBody(v, p);
}

export function drawTuningFrame(renderer, v, players) {
  const c = renderer.ctx,
    r = renderer.r,
    p = players[0],
    angle = (p.angle ?? Math.PI / 2) + renderer.camera - Math.PI / 2,
    frame = r * 1.092;
  c.save();
  c.translate(renderer.cx, renderer.cy);
  c.rotate(angle);
  c.lineCap = 'round';
  // A quiet brass U sits outside the arena. Its unbroken frame establishes
  // one instrument, while the three black-edged tips alone enter the field.
  c.beginPath();
  c.arc(0, 0, frame, 0, Math.PI);
  c.strokeStyle = rgba(C.white, 0.92);
  c.lineWidth = 5;
  c.stroke();
  c.strokeStyle = '#e7ddc9';
  c.lineWidth = 3.5;
  c.stroke();
  c.strokeStyle = rgba('#ad9873', 0.7);
  c.lineWidth = 1.1;
  c.stroke();
  for (const body of players) {
    const a = (body.angle ?? Math.PI / 2) - (p.angle ?? Math.PI / 2) + Math.PI / 2,
      hide = clamp(body.hideProgress),
      lift = clamp((0.975 - (body.radius ?? 0.975)) / 0.23),
      tip = Math.max(r * 0.74, (body.radius ?? 0.975) * r + (body.hitRadius ?? 0.06) * r * 0.68),
      bend = r * 0.037 * lift;
    c.save();
    c.rotate(a - Math.PI / 2);
    const hinge = (frame + tip) * 0.5;
    stroke(
      c,
      [
        [0, frame],
        [bend, hinge],
        [0, tip],
      ],
      rgba(C.white, 0.95),
      4.6
    );
    stroke(
      c,
      [
        [0, frame],
        [bend, hinge],
        [0, tip],
      ],
      '#c2b28e',
      2.3
    );
    if (lift > 0.03) circle(c, bend, hinge, Math.max(1.5, r * 0.008), '#e7ddc9', '#ae9b78', 0.8);
    // Small attachment plates read as hardware, not extra collision bodies.
    stroke(
      c,
      [
        [-r * 0.019, frame],
        [r * 0.019, frame],
      ],
      '#b29c75',
      2.7
    );
    if (hide > 0.1)
      stroke(
        c,
        [
          [-r * 0.02, r * 1.025],
          [r * 0.02, r * 1.025],
        ],
        rgba(C.silver, hide),
        3
      );
    c.restore();
  }
  c.restore();
}

export function drawContactTip(renderer, v, p) {
  const c = renderer.ctx,
    r = renderer.r,
    x = renderer.cx,
    y = renderer.cy + (p.radius ?? 0.975) * r,
    hit = (p.hitRadius ?? 0.06) * r,
    hide = clamp(p.hideProgress),
    active = !!p.parryActive,
    stunned = p.mode === 'stunned',
    stun = clamp(p.stunRemaining),
    pending = !!p.latePending,
    t = p.tune || {},
    channel = t.stage === 'channel',
    warm = t.stage === 'warmup',
    gold = pending || active || (t.boost && (channel || warm)),
    col = stunned ? C.hurt : gold ? C.goldDark : C.ink;
  c.save();
  c.translate(renderer.cx, renderer.cy);
  c.rotate((p.angle ?? Math.PI / 2) + renderer.camera - Math.PI / 2);
  c.translate(-renderer.cx, -renderer.cy);
  const slotY = renderer.cy + r * 1.025,
    slotW = r * 0.062,
    slotH = r * 0.018;
  if (p.mode === 'jump' && !p.shortcut) {
    stroke(
      c,
      [
        [x - r * 0.036, slotY],
        [x + r * 0.036, slotY],
      ],
      rgba(C.green, 0.58),
      2.4
    );
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * r * 0.041, y + r * 0.015],
          [x + side * r * 0.037, y + r * 0.051],
        ],
        rgba(C.green, 0.3),
        1.4
      );
  }
  if (hide > 0) {
    ellipse(c, x, slotY, slotW * hide, slotH * hide, rgba(C.ink, 0.87 * hide));
    ellipse(
      c,
      x,
      slotY - r * 0.004,
      slotW * 0.73 * hide,
      slotH * 0.5 * hide,
      rgba('#101b1c', 0.48 * hide)
    );
  }
  const guide = renderer.tutorialGuide;
  if (
    guide?.aligned &&
    !guide.manual &&
    angularDistance(p.angle ?? Math.PI / 2, guide.angle) < 0.12 &&
    !active &&
    !pending &&
    !channel &&
    !warm
  )
    circle(c, x, y, hit * (1.25 + 0.14 * guide.glow), rgba(C.gold, 0.09 + 0.14 * guide.glow));
  c.save();
  if (hide > 0) {
    c.beginPath();
    c.rect(x - r * 0.16, renderer.cy - r * 1.2, r * 0.32, r * (2.248 - 0.023 * hide));
    c.clip();
  }
  if (active || pending || p.echo)
    circle(c, x, y, hit * (pending ? 2 : 1.75), rgba(C.gold, (pending ? 0.23 : 0.12) * (1 - hide)));
  c.save();
  c.translate(x, y);
  if (stunned) c.rotate(Math.sin((1 - stun) * Math.PI * 3) * 0.16 * stun);
  c.globalAlpha = 1 - hide * 0.86;
  const vibration =
    (channel || warm) && !renderer.reducedMotion
      ? Math.sin(v.time / 19) * hit * (channel ? 0.05 : 0.018 + 0.025 * clamp(t.progress))
      : 0;
  c.translate(vibration, 0);
  polygon(
    c,
    [
      [0, -hit],
      [-hit * 0.8, -hit * 0.6],
      [-hit * 0.95, hit * 0.15],
      [-hit * 0.58, hit * 0.76],
      [0, hit * 0.89],
      [hit * 0.58, hit * 0.76],
      [hit * 0.95, hit * 0.15],
      [hit * 0.8, -hit * 0.6],
    ],
    C.white,
    col,
    active || pending ? 3 : 2.2
  );
  polygon(
    c,
    [
      [-hit * 0.72, -hit * 0.47],
      [-hit * 0.82, hit * 0.12],
      [0, hit * 0.66],
      [0, -hit * 0.78],
    ],
    '#efe8d7'
  );
  stroke(
    c,
    [
      [0, hit * 0.49],
      [0, -hit * 0.51],
    ],
    col,
    Math.max(1.8, hit * 0.16)
  );
  polygon(
    c,
    [
      [0, -hit * 0.65],
      [-hit * 0.22, -hit * 0.25],
      [0, -hit * 0.06],
      [hit * 0.22, -hit * 0.25],
    ],
    gold ? C.gold : channel || warm ? C.green : '#a38a60'
  );
  c.restore();
  c.restore();
  if (hide > 0) {
    c.beginPath();
    c.ellipse(x, slotY, slotW * hide, slotH * hide, 0, 0, Math.PI);
    c.strokeStyle = ringSurfaceColor();
    c.lineWidth = r * 0.019;
    c.stroke();
    c.beginPath();
    c.ellipse(x, slotY - r * 0.003, slotW * hide, slotH * hide, 0, 0, Math.PI);
    c.strokeStyle = rgba(C.ink, 0.75 * hide);
    c.lineWidth = 1.3;
    c.stroke();
  }
  if (warm) {
    const progress = clamp(t.progress);
    c.beginPath();
    c.arc(x, y, hit * 1.5, -Math.PI / 2 - Math.PI * progress, -Math.PI / 2 + Math.PI * progress);
    c.strokeStyle = t.boost ? C.goldDark : C.green;
    c.lineWidth = 2.8;
    c.stroke();
    for (const side of [-1, 1])
      star(
        c,
        x + side * hit * (1.35 - 0.65 * progress),
        y - hit * (1.65 + 0.35 * progress),
        hit * 0.19,
        t.boost ? C.gold : C.green
      );
  }
  if (channel)
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * hit * 0.96, y - hit * 0.67],
          [x + side * hit * 1.18, y - hit * 0.18],
          [x + side * hit * 0.96, y + hit * 0.22],
        ],
        rgba(t.boost ? C.goldDark : C.green, 0.7),
        1.8
      );
  if (active) {
    c.beginPath();
    c.arc(x, y, hit * 1.25, -Math.PI * 0.94, -Math.PI * 0.06);
    c.strokeStyle = C.goldDark;
    c.lineWidth = 3.6;
    c.stroke();
  }
  if (p.echo && !warm && !channel)
    for (let i = 0; i < 3; i++)
      star(
        c,
        x + (i - 1) * hit * 0.88,
        y - hit * (1.75 + (i === 1 ? 0.3 : 0)),
        hit * 0.21,
        i === 1 ? C.goldDark : C.gold
      );
  if (pending) star(c, x, y - hit * 2.15, hit * 0.32, C.goldDark);
  if (stunned)
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * hit * 1.24, y - hit * 0.42],
          [x + side * hit * 1.5, y - hit * 0.1],
          [x + side * hit * 1.33, y + hit * 0.25],
        ],
        C.hurt,
        3.2
      );
  if (p.shockRemaining > 0) renderer.drawPlayerShock(v, p, x, y);
  else if (p.moveLocked && p.moveIntent)
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * r * 0.1, y - r * 0.012],
          [x + side * r * 0.1, y + r * 0.012],
        ],
        C.brown,
        2.1
      );
  c.restore();
}

export function drawPlayerBody(renderer, v, p) {
  const c = renderer.ctx,
    r = renderer.r,
    x = renderer.cx,
    y = renderer.cy + (p.radius ?? 0.975) * r,
    hit = (p.hitRadius ?? 0.06) * r,
    hide = clamp(p.hideProgress),
    body = Math.max(9.4, r * 0.078),
    shellX = x + body * 0.05,
    shellY = y - body * 0.36,
    shellRadius = Math.max(hit * 1.85, body * 1.48),
    active = !!p.parryActive,
    stunned = p.mode === 'stunned',
    stun = clamp(p.stunRemaining),
    pending = !!p.latePending,
    t = p.tune || {},
    channel = t.stage === 'channel',
    warm = t.stage === 'warmup',
    col = stunned ? C.hurt : pending || active || (t.boost && (channel || warm)) ? C.goldDark : C.ink;
  c.save();
  c.translate(renderer.cx, renderer.cy);
  c.rotate((p.angle ?? Math.PI / 2) + renderer.camera - Math.PI / 2);
  c.translate(-renderer.cx, -renderer.cy);
  const extending = p.mode === 'jump' && !p.shortcut,
    jump = extending ? clamp(p.jumpProgress) : 0;
  const extension = extending ? clamp((0.975 - (p.radius ?? 0.975)) / 0.23) : 0,
    seat = smoothstep(Math.max(hide, extension) * 3.6);
  // The handle meets the rail here. Its small contact shadow opens into
  // the socket, staying on the rail as the tines move in or out.
  const folded = smoothstep(hide),
    slotY = renderer.cy + r * 1.035;
  const slotW = Math.max(6, r * 0.056) * (0.62 + 0.38 * seat),
    slotH = Math.max(1.8, r * 0.018) * (0.58 + 0.42 * seat);
  if (!p.shortcut) ellipse(c, x, slotY, slotW, slotH, rgba(C.ink, 0.14 + 0.7 * seat));
  if (extending && seat > 0) {
    const start = y + body * 0.76,
      joint = (start + slotY) / 2;
    stroke(
      c,
      [
        [x, start],
        [x, slotY],
      ],
      rgba('#52676d', 0.43 * seat),
      Math.max(1.5, body * 0.15)
    );
    stroke(
      c,
      [
        [x, joint],
        [x, slotY],
      ],
      rgba('#52676d', 0.46 * seat),
      Math.max(2.4, body * 0.24)
    );
    stroke(
      c,
      [
        [x - body * 0.11, joint],
        [x + body * 0.11, joint],
      ],
      rgba('#52676d', 0.72 * seat),
      Math.max(1, body * 0.09)
    );
  }
  if (p.shortcut) {
    circle(c, x, y, hit * 1.62, rgba(C.green, 0.1), C.green, 1.8);
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * hit * 1.45, y + hit * 0.8],
          [x + side * hit * 1.75, y],
          [x + side * hit * 1.45, y - hit * 0.8],
        ],
        C.green,
        1.7
      );
  }
  if ((v.finale || v.boss?.finale)?.invulnerable) {
    const shell = r * 0.137,
      pulse = renderer.reducedMotion ? 1 : 0.91 + 0.09 * Math.sin(v.time / 150);
    polygon(
      c,
      Array.from({ length: 12 }, (_, i) => {
        const a = (i * TAU) / 12;
        return [x + Math.cos(a) * shell, y + Math.sin(a) * shell];
      }),
      rgba('#c7e1eb', 0.12),
      rgba('#7bafc1', 0.8 * pulse),
      2.0
    );
    circle(c, x, y, shell * 0.88, null, rgba(C.white, 0.85), 2.2);
    for (const side of [-1, 1])
      star(c, x + side * shell * 0.86, y - shell * 0.6, r * 0.016, C.white, C.goldDark);
  }
  const guide = renderer.tutorialGuide;
  if (
    guide?.aligned &&
    !guide.manual &&
    angularDistance(p.angle ?? Math.PI / 2, guide.angle) < (guide.halfWidth ?? 0.12) &&
    !active &&
    !pending &&
    !channel &&
    !warm
  ) {
    circle(
      c,
      shellX,
      shellY,
      shellRadius * (1.03 + 0.08 * guide.glow),
      rgba(C.gold, 0.08 + 0.12 * guide.glow)
    );
    c.beginPath();
    c.arc(shellX, shellY, shellRadius, -Math.PI * 0.94, -Math.PI * 0.06);
    c.strokeStyle = rgba(C.goldDark, 0.25 + 0.3 * guide.glow);
    c.lineWidth = 1.4;
    c.stroke();
  }
  c.save();
  if (hide > 0) {
    c.beginPath();
    c.rect(x - r * 0.16, renderer.cy - r * 1.2, r * 0.32, slotY - renderer.cy + r * 1.2);
    c.clip();
  }
  if (active || pending || p.echo)
    circle(
      c,
      shellX,
      shellY,
      shellRadius * (pending ? 1.12 : 1.04),
      rgba(C.gold, (pending ? 0.23 : 0.12) * (1 - hide))
    );
  c.save();
  c.translate(x, y);
  if (stunned) c.rotate(Math.sin((1 - stun) * Math.PI * 3) * 0.16 * stun);
  // The carriage extends on Up and folds flush into its seat on Down.
  // Only the release excites the tines. Its oscillation uses jump progress
  // so pause, slow practice and the tutorial cannot change the phase.
  const pluck = renderer.reducedMotion ? 0 : -0.18 * Math.sin(TAU * 3 * jump) * Math.exp(-3.8 * jump);
  c.scale(1 - folded * 0.18, 1 - folded * 0.78);
  const vibration =
    (channel || warm) && !renderer.reducedMotion
      ? Math.sin(v.time / 19) * body * (channel ? 0.045 : 0.018 + 0.025 * clamp(t.progress))
      : 0;
  flatForkSymbol(c, body, {
    outline: hide > 0.65 ? '#6e858d' : col,
    vibration,
    flex: pluck - 0.09 * folded,
  });
  c.restore();
  c.restore();
  if (seat > 0) {
    c.beginPath();
    c.ellipse(x, slotY, slotW, slotH, 0, 0, Math.PI);
    c.strokeStyle = rgba('#52676d', 0.74 * seat);
    c.lineWidth = 1.2;
    c.stroke();
    // At full retraction the two small metal end faces still identify the
    // contact on the rail even while the player moves under a snowball.
    if (hide > 0.6)
      for (const side of [-1, 1]) {
        const inset = side * body * (0.4 - 0.09 * folded) * (1 - 0.18 * folded),
          cap = y - body * 1.3 * (1 - 0.78 * folded);
        stroke(
          c,
          [
            [x + inset - body * 0.066, cap],
            [x + inset + body * 0.066, cap],
          ],
          rgba('#f8fcff', smoothstep((hide - 0.6) / 0.4)),
          Math.max(1.2, body * 0.116)
        );
      }
  }
  // The membrane follows the visible fork's asymmetric silhouette, while
  // the instrument itself remains anchored to the unchanged contact point.
  if (warm) {
    const progress = clamp(t.progress),
      a = -Math.PI / 2;
    c.beginPath();
    c.arc(shellX, shellY, shellRadius, a - Math.PI * progress, a + Math.PI * progress);
    c.strokeStyle = t.boost ? C.goldDark : C.green;
    c.lineWidth = 3;
    c.stroke();
    for (const side of [-1, 1]) {
      const px = shellX + side * shellRadius * (0.7 - 0.34 * progress),
        py = shellY - shellRadius * (0.91 + 0.1 * progress);
      star(c, px, py, hit * 0.17, t.boost ? C.gold : C.green);
    }
  }
  if (channel) {
    for (const side of [-1, 1]) {
      const a = side < 0 ? Math.PI : 0;
      c.beginPath();
      c.arc(shellX, shellY, shellRadius, a - Math.PI * 0.25, a + Math.PI * 0.25);
      c.strokeStyle = rgba(t.boost ? C.goldDark : C.green, 0.7);
      c.lineWidth = 1.8;
      c.stroke();
    }
  }
  if (active) {
    c.beginPath();
    c.arc(shellX, shellY, shellRadius, -Math.PI * 0.94, -Math.PI * 0.06);
    c.strokeStyle = C.goldDark;
    c.lineWidth = 4;
    c.stroke();
  }
  if (p.echo && !warm && !channel)
    for (let i = 0; i < 3; i++)
      star(
        c,
        x + (i - 1) * hit * 0.95,
        y - hit * (1.8 + (i === 1 ? 0.35 : 0)),
        hit * 0.23,
        i === 1 ? C.goldDark : C.gold
      );
  if (pending) star(c, x, y - hit * 2.2, hit * 0.35, C.goldDark);
  if (stunned)
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * hit * 1.24, y - hit * 0.42],
          [x + side * hit * 1.5, y - hit * 0.1],
          [x + side * hit * 1.33, y + hit * 0.25],
        ],
        C.hurt,
        3.3
      );
  if (p.shockRemaining > 0) renderer.drawPlayerShock(v, p, x, y);
  else if (p.moveLocked && p.moveIntent)
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [x + side * r * 0.115, y - r * 0.012],
          [x + side * r * 0.115, y + r * 0.012],
        ],
        C.brown,
        2.2
      );
  c.restore();
}
