/** 파란별과 파워업의 입체 모양, 등장과 획득 효과, 남은 강화 시간을 그린다. */
import { C, TAU, circle, clamp, ellipse, polygon, rgba, smoothstep, star, stroke } from '../paint.js';
import { effectAge, playerBodies } from './view.js';

const holly = (c, x, y, size, angle = 0) => {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  for (const side of [-1, 1]) {
    polygon(
      c,
      [
        [0, 0],
        [side * size * 0.45, -size * 0.25],
        [side * size * 0.43, -size * 0.62],
        [side * size * 0.76, -size * 0.48],
        [side * size * 0.96, -size * 0.94],
        [side * size * 1.12, -size * 0.48],
        [side * size * 1.37, -size * 0.38],
        [side * size * 0.94, -size * 0.15],
        [side * size * 0.93, size * 0.14],
        [side * size * 0.47, size * 0.11],
      ],
      C.green,
      C.ink,
      1.1
    );
    stroke(
      c,
      [
        [0, 0],
        [side * size, -size * 0.68],
      ],
      rgba(C.white, 0.65),
      0.8
    );
  }
  for (const [x, y] of [
    [-0.2, 0.08],
    [0.18, 0.1],
    [0, -0.16],
  ])
    circle(c, x * size, y * size, size * 0.25, C.red, C.ink, 0.9);
  c.restore();
};

const snowflake = (c, x, y, size, color, width = 1.2) => {
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 6; i++) {
    c.save();
    c.rotate((i * TAU) / 6);
    stroke(
      c,
      [
        [0, 0],
        [size, 0],
      ],
      color,
      width
    );
    stroke(
      c,
      [
        [size * 0.52, -size * 0.22],
        [size * 0.72, 0],
        [size * 0.52, size * 0.22],
      ],
      color,
      width
    );
    c.restore();
  }
  c.restore();
};

const PICKUP_TURN_MS = 3600;

const ornamentOutline = (arms) =>
  Array.from({ length: arms * 2 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / arms,
      rad = i % 2 ? 0.46 : 1;
    return [Math.cos(a) * rad, Math.sin(a) * rad];
  });

const ornamentFaces = { clear: ornamentOutline(5), power: ornamentOutline(6) };

const healCross = [
  [-0.08, -0.26],
  [0.08, -0.26],
  [0.08, -0.08],
  [0.26, -0.08],
  [0.26, 0.08],
  [0.08, 0.08],
  [0.08, 0.26],
  [-0.08, 0.26],
  [-0.08, 0.08],
  [-0.26, 0.08],
  [-0.26, -0.08],
  [-0.08, -0.08],
];

const powerGem = Array.from({ length: 6 }, (_, i) => [
  Math.sin((i * TAU) / 6) * 0.16,
  -Math.cos((i * TAU) / 6) * 0.16,
]);

const pickupSymbol = (c, kind, size, turn) => {
  const clear = kind === 'clear',
    outline = ornamentFaces[kind],
    n = outline.length;
  const edge = clear ? C.healthDark : '#6f5840',
    depth = 0.135,
    cy = Math.cos(turn),
    sy = Math.sin(turn);
  // Rotate the extruded star around its own Y axis. A fixed pitch exposes
  // the rim. Compose only the facing cap and the visible side walls.
  const ct = 0.9928086359,
    st = 0.1197122073;
  const project = ([x, y], z) => [size * (x * cy + z * sy), size * (y * ct + st * (x * sy - z * cy))];
  const z = cy < 0 ? -depth : depth,
    face = outline.map((p) => project(p, z)),
    far = outline.map((p) => project(p, -z));
  const walls = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      [x, y] = outline[i],
      [xx, yy] = outline[j];
    if ((y - yy) * sy * ct + (x - xx) * st <= 1e-7) continue;
    walls.push({ i, j, depth: (y + yy) * st - (x + xx) * sy * ct });
  }
  walls.sort((a, b) => a.depth - b.depth);
  for (const { i, j } of walls) {
    const point = Math.floor((i + 1) / 2) % (n / 2);
    polygon(
      c,
      [far[i], far[j], face[j], face[i]],
      clear ? C.healthSide : point % 2 ? '#24633f' : '#a63e42',
      edge,
      0.72
    );
  }
  if (Math.abs(cy) < 1e-5) return;
  const center = project([0, 0], z);
  for (let i = 0; i < n / 2; i++) {
    const tip = i * 2,
      prev = (tip + n - 1) % n,
      next = tip + 1;
    polygon(c, [center, face[prev], face[tip], face[next]], clear ? C.health : i % 2 ? C.green : C.red);
    polygon(
      c,
      [center, face[cy < 0 ? next : prev], face[tip]],
      rgba(clear ? C.healthLight : i % 2 ? '#98ce98' : '#ffb4a1', 0.22)
    );
  }
  polygon(c, face, null, edge, 1.18);
  // A single flush inlay has no seam where the two arms cross.
  if (clear)
    polygon(
      c,
      healCross.map((p) => project(p, z)),
      C.white
    );
  else
    polygon(
      c,
      powerGem.map((p) => project(p, z)),
      '#fff0d4',
      rgba('#ad8955', 0.65),
      0.65
    );
};

export function drawPickups(renderer, v) {
  if (!v.pickups?.length && !v.pickupGhosts?.length) return;
  const c = renderer.ctx,
    r = renderer.r;
  for (const item of [...(v.pickupGhosts || []), ...(v.pickups || [])]) {
    if (!['clear', 'power'].includes(item.kind) || !Number.isFinite(item.angle)) continue;
    const age = Math.max(0, item.age ?? v.time - (item.spawnedAt || 0)),
      arrive = smoothstep(age / 300),
      size = Math.max(15.3, r * 0.09) * (renderer.reducedMotion ? 1 : 0.6 + 0.4 * arrive),
      radius = item.radius ?? 0.975,
      x = Math.cos(item.angle) * radius * r,
      y = Math.sin(item.angle) * radius * r,
      clock = renderer.reducedMotion ? 0 : v.time / 1000,
      seed = Number(item.id) || 0,
      clear = item.kind === 'clear',
      colour = clear ? C.health : C.goldDark;
    c.save();
    c.translate(x, y);
    c.rotate(-renderer.camera);
    c.globalAlpha = item.alpha ?? arrive;
    const turn = renderer.reducedMotion ? 0.2 : (age * TAU) / PICKUP_TURN_MS - 0.32;
    ellipse(
      c,
      0,
      size * 0.82,
      size * (0.21 + 0.48 * Math.abs(Math.cos(turn))),
      size * 0.17,
      rgba(C.ink, 0.14)
    );
    const lift = renderer.reducedMotion ? 0 : Math.sin(clock * 2.2 + seed) * size * 0.11;
    c.translate(0, -lift);
    // Short sparkle trails remain open; the projected ornament has no plate
    // behind it. The ornament turns independently of the moving rail.
    for (let i = 0; i < 3; i++) {
      const a = (renderer.reducedMotion ? (i * TAU) / 3 : clock * 0.85 + (i * TAU) / 3) + seed * 0.31,
        rad = size * 1.43;
      for (let j = 0; j < 3; j++) {
        const from = a - j * 0.18,
          to = from - 0.15;
        stroke(
          c,
          [
            [Math.cos(from) * rad, Math.sin(from) * rad * 0.72],
            [Math.cos(to) * rad, Math.sin(to) * rad * 0.72],
          ],
          rgba(colour, 0.49 - j * 0.13),
          1.7 - j * 0.3
        );
      }
      star(c, Math.cos(a) * rad, Math.sin(a) * rad * 0.72, size * 0.13, C.white, rgba(colour, 0.75));
    }
    pickupSymbol(c, item.kind, size, turn);
    for (let i = 0; i < 4; i++) {
      const pulse = renderer.reducedMotion
          ? 0.72
          : 0.2 + 0.8 * Math.max(0, Math.sin(clock * 3.2 + i * 1.73 + seed)) ** 5,
        a = -0.85 + i * 1.77,
        rad = size * (1.18 + 0.13 * (i % 3)),
        xx = Math.cos(a) * rad,
        yy = Math.sin(a) * rad,
        sz = size * (0.13 + 0.24 * pulse);
      star(c, xx, yy, sz, C.white, rgba(colour, 0.84));
      if (pulse > 0.55)
        stroke(
          c,
          [
            [xx - sz * 1.15, yy + sz * 1.15],
            [xx + sz * 1.15, yy - sz * 1.15],
          ],
          rgba(colour, 0.32 * pulse),
          1.05
        );
    }
    const sweep = renderer.reducedMotion ? 0.72 : Math.max(0, Math.sin(clock * 2.1 + seed)) ** 8;
    if (sweep > 0.02)
      star(
        c,
        -size * 0.25,
        -size * 0.54,
        size * (0.17 + 0.19 * sweep),
        rgba(C.white, sweep),
        rgba(colour, sweep * 0.65)
      );
    c.restore();
  }
}

export function drawItemEffects(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const e of v.effects || []) {
    const age = effectAge(v, e);
    if (age < 0) continue;
    const clear = e.type === 'itemClear',
      power = e.type === 'itemCollect' && e.kind === 'power',
      spawn = e.type === 'itemSpawn',
      ended = e.type === 'itemPowerEnd',
      snow = e.type === 'shatter' && e.kind === 'veil',
      crystal = e.type === 'shatter' && e.kind === 'orbit',
      heal = e.type === 'heal';
    if (!clear && !power && !spawn && !ended && !snow && !crystal && !heal) continue;
    const duration = clear ? 850 : power ? 800 : spawn ? 650 : ended ? 600 : heal ? 850 : 560,
      q = clamp(age / duration);
    if (q >= 1) continue;
    const angle = Number.isFinite(e.angle) ? e.angle : Math.PI / 2,
      x = Number.isFinite(e.x) ? e.x * r : Math.cos(angle) * r * 0.975,
      y = Number.isFinite(e.y) ? e.y * r : Math.sin(angle) * r * 0.975,
      fade = (1 - q) ** 1.35,
      travel = renderer.reducedMotion ? q * 0.1 : 1 - (1 - q) ** 3;
    c.save();
    c.translate(x, y);
    if (clear) {
      // The cleansing front travels from the collected blue star across the
      // arena. Thin silver/white rings leave incoming danger cues readable.
      const reach = r * (0.06 + 2.1 * travel);
      circle(c, 0, 0, reach, null, rgba(C.health, 0.65 * fade), 4.3 * fade + 1);
      circle(c, 0, 0, Math.max(1, reach - r * 0.018), null, rgba(C.white, 0.96 * fade), 3.1);
      const count = renderer.reducedMotion ? 6 : 18;
      for (let i = 0; i < count; i++) {
        const a = (i * TAU) / count,
          rr = reach * (0.98 + 0.02 * Math.sin(i * 1.7));
        snowflake(
          c,
          Math.cos(a) * rr,
          Math.sin(a) * rr,
          r * (i % 3 === 0 ? 0.028 : 0.017) * fade,
          rgba(C.health, 0.62 * fade),
          1.1
        );
      }
      if (age < 180) {
        snowflake(c, 0, 0, r * (0.065 + 0.035 * q), rgba(C.white, (1 - age / 180) * 0.94), 3.8);
        snowflake(c, 0, 0, r * 0.053, rgba(C.health, (1 - age / 180) * 0.86), 1.6);
      }
    } else if (power) {
      for (let i = 0; i < 14; i++) {
        const a = (i * TAU) / 14 + travel * 0.38,
          rr = r * (0.025 + 0.23 * travel),
          s = r * (i % 2 ? 0.023 : 0.034) * fade;
        c.save();
        c.translate(Math.cos(a) * rr, Math.sin(a) * rr);
        c.rotate(-renderer.camera - a);
        if (i % 3 === 0) holly(c, 0, 0, s * 0.77, a);
        else star(c, 0, 0, s, i % 2 ? C.red : C.white, i % 2 ? C.white : C.green);
        c.restore();
      }
      circle(c, 0, 0, r * (0.035 + 0.17 * travel), null, rgba(C.green, 0.7 * fade), 3.3);
      if (age < 180) {
        star(c, 0, 0, r * 0.12 * (1 - age / 220), C.white, C.red);
        star(c, 0, 0, r * 0.055 * (1 - age / 220), C.gold);
      }
    } else if (spawn) {
      const col = e.kind === 'clear' ? C.health : C.green;
      circle(c, 0, 0, r * (0.07 + 0.07 * travel), null, rgba(col, 0.55 * fade), 2.2);
      for (const sign of [-1, 1])
        star(
          c,
          sign * r * (0.07 + 0.025 * travel),
          -r * 0.045,
          r * 0.013 * fade,
          rgba(col, 0.75 * fade)
        );
    } else if (snow) {
      const size = r * (e.bodyRadius || 0.11);
      for (let i = 0; i < 14; i++) {
        const a = i * 2.39996,
          rr = size * (0.2 + 1.9 * travel),
          s = size * (0.12 + (i % 3) * 0.045) * fade;
        circle(
          c,
          Math.cos(a) * rr,
          Math.sin(a) * rr,
          s,
          rgba(i % 3 ? '#e6f2ef' : '#93b8c0', 0.88 * fade),
          rgba('#8aadb3', 0.3 * fade),
          0.8
        );
      }
      snowflake(c, 0, 0, size * (0.55 + 0.55 * travel), rgba(C.white, 0.88 * fade), 2.1);
    } else if (crystal) {
      // The snow seal breaks the wheel at its actual rail position. Sharp
      // faceted shards remain distinct from the snowball’s round snow clumps.
      const size = r * (e.bodyRadius ?? e.radius ?? 0.045);
      for (let i = 0; i < 12; i++) {
        const a = i * 2.39996,
          rr = size * (0.22 + 2.4 * travel),
          s = size * (0.17 + (i % 3) * 0.055) * fade;
        c.save();
        c.translate(Math.cos(a) * rr, Math.sin(a) * rr);
        c.rotate(a + travel * (i % 2 ? 1 : -1));
        polygon(
          c,
          [
            [-s, -s * 0.5],
            [s * 0.88, -s * 0.7],
            [s * 0.69, s * 0.61],
            [-s * 0.41, s],
          ],
          i % 4 === 0 ? '#ffffff' : i % 4 === 1 ? '#7ca7c0' : '#b7d6e5',
          rgba('#47778b', 0.55 * fade),
          0.65
        );
        if (i % 3 === 0)
          stroke(
            c,
            [
              [-s * 0.65, 0],
              [s * 0.6, 0],
            ],
            rgba(C.white, 0.95 * fade),
            Math.max(0.7, s * 0.3)
          );
        c.restore();
      }
    } else if (heal) {
      c.rotate(-renderer.camera);
      for (let i = 0; i < 4; i++) {
        const lift = r * (0.02 + 0.17 * travel),
          xx = (i - 1.5) * r * 0.022,
          yy = -lift + r * (i % 2) * 0.025;
        star(c, xx, yy, r * 0.018 * fade, rgba(C.health, 0.9 * fade), C.white);
      }
      const size = r * 0.028 * fade;
      stroke(
        c,
        [
          [-size, -r * 0.075 * travel],
          [size, -r * 0.075 * travel],
        ],
        rgba(C.health, fade),
        Math.max(2, r * 0.016)
      );
      stroke(
        c,
        [
          [0, -size - r * 0.075 * travel],
          [0, size - r * 0.075 * travel],
        ],
        rgba(C.health, fade),
        Math.max(2, r * 0.016)
      );
    } else {
      const rad = r * (0.117 + 0.045 * travel);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8 + travel * 0.2;
        c.beginPath();
        c.arc(0, 0, rad, a, a + 0.36 * (1 - q));
        c.strokeStyle = rgba(i % 2 ? C.red : C.green, 0.7 * fade);
        c.lineWidth = 3.3 * fade + 0.6;
        c.stroke();
        star(
          c,
          Math.cos(a) * rad,
          Math.sin(a) * rad,
          r * 0.014 * fade,
          rgba(i % 2 ? C.red : C.green, 0.6 * fade)
        );
      }
    }
    c.restore();
  }
}

export function drawItemPower(renderer, v) {
  const buff = v.player?.itemPower;
  if (!buff?.active) return;
  const c = renderer.ctx,
    r = renderer.r,
    remaining = clamp((buff.remaining ?? 0) / Math.max(1, buff.duration || 6500)),
    clock = renderer.reducedMotion ? 0 : v.time / 1000;
  c.save();
  c.translate(renderer.cx, renderer.cy);
  c.rotate(renderer.camera);
  for (const p of playerBodies(v)) {
    const a = p.angle ?? Math.PI / 2,
      radius = p.radius ?? 0.975,
      x = Math.cos(a) * r * radius,
      y = Math.sin(a) * r * radius,
      halo = r * 0.117,
      stage = p.tune?.stage,
      channel = stage === 'channel',
      warm = stage === 'warmup',
      weight = channel ? 1 : warm ? 0.84 : 0.63,
      ending = (buff.remaining ?? 0) < 1800,
      pulse = ending && !renderer.reducedMotion ? 0.76 + 0.24 * Math.sin(clock * TAU * 2) : 1;
    c.save();
    c.translate(x, y);
    c.rotate(-renderer.camera);
    // A rising, translucent aura follows the actual tip through jump and hide.
    // Its centre stays open so nearby notes and the contact remain readable.
    for (const side of [-1, 1]) {
      const flutter = renderer.reducedMotion ? 0 : Math.sin(clock * 4.3 + side) * r * 0.009,
        height = r * (channel ? 0.255 : warm ? 0.225 : 0.185),
        width = r * 0.074;
      c.beginPath();
      c.moveTo(side * r * 0.018, r * 0.055);
      c.bezierCurveTo(
        side * (width + flutter),
        -height * 0.15,
        side * width * 0.48,
        -height * 0.6,
        side * (r * 0.026 + flutter),
        -height
      );
      c.bezierCurveTo(
        side * r * 0.01,
        -height * 0.58,
        side * r * 0.031,
        -height * 0.15,
        side * r * 0.018,
        r * 0.055
      );
      c.closePath();
      c.fillStyle = rgba(side < 0 ? C.green : C.red, 0.14 * weight * pulse);
      c.fill();
      c.beginPath();
      c.moveTo(side * r * 0.054, r * 0.015);
      c.bezierCurveTo(
        side * (width + flutter),
        -height * 0.2,
        side * r * 0.044,
        -height * 0.55,
        side * (r * 0.026 + flutter),
        -height * 0.84
      );
      c.strokeStyle = rgba(side < 0 ? C.green : C.red, 0.6 * weight * pulse);
      c.lineWidth = Math.max(1.5, r * 0.01);
      c.stroke();
    }
    const particleCount = renderer.reducedMotion ? 4 : 9;
    for (let i = 0; i < particleCount; i++) {
      const q = renderer.reducedMotion
          ? (i + 0.5) / particleCount
          : (clock * 0.65 + i / particleCount) % 1,
        side = i % 2 ? 1 : -1,
        px = side * r * (0.025 + 0.038 * Math.sin(q * Math.PI)),
        py = r * (0.035 - 0.235 * q),
        fade = Math.sin(q * Math.PI) * weight;
      star(
        c,
        px,
        py,
        r * (i % 3 === 0 ? 0.018 : 0.01) * fade,
        rgba(i % 2 ? C.red : C.green, 0.88 * fade)
      );
    }
    // One complete wreath is the full duration. Its coloured arc continuously
    // unwinds, with a bright moving star marking the exact remaining endpoint.
    circle(c, 0, 0, halo, null, rgba(C.ink, 0.14), Math.max(2.8, r * 0.019));
    for (let i = 0; i < 12; i++) {
      const begin = -Math.PI / 2 + (i * TAU) / 12,
        end = Math.min(begin + TAU / 12 - 0.035, -Math.PI / 2 + TAU * remaining);
      if (end <= begin) continue;
      c.beginPath();
      c.arc(0, 0, halo, begin, end);
      c.strokeStyle = rgba(i % 2 ? C.red : C.green, pulse);
      c.lineWidth = Math.max(3.4, r * 0.022);
      c.stroke();
    }
    const tip = -Math.PI / 2 + TAU * remaining;
    star(c, Math.cos(tip) * halo, Math.sin(tip) * halo, r * 0.026, C.white, C.goldDark);
    star(c, Math.cos(tip) * halo, Math.sin(tip) * halo, r * 0.013, C.gold);
    if (ending) {
      c.beginPath();
      c.arc(0, 0, halo + r * 0.02, -Math.PI / 2, -Math.PI / 2 + TAU * remaining);
      c.strokeStyle = rgba(C.goldDark, 0.7 * pulse);
      c.lineWidth = 1.6;
      c.stroke();
    }
    c.restore();
  }
  c.restore();
}
