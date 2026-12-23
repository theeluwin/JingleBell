/** 피격과 반사, 보호막, 공격 해체 효과를 실제 접촉 시점과 위치에 맞춰 그린다. */
import { glacierBladePolygon } from '../motion.js';
import { C, TAU, circle, clamp, ellipse, polygon, rgba, smoothstep, stroke } from '../paint.js';
import { groundNote } from './symbols.js';
import { angularDistance, confirmedHit, effectAge, playerBodies, resonanceStrength } from './view.js';

export function drawImpactFrame(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const e of v.effects || []) {
    // The beam already shows sustained contact. Keep cuts for discrete
    // blows and let a simultaneous returned note retain its own impact.
    const hit = confirmedHit(e),
      hurt = e.type === 'hurt' && e.damage !== false,
      reply = e.type === 'bossReturn';
    if (!hit && !hurt && !reply && e.type !== 'parry' && e.type !== 'holdSuccess') continue;
    const age = effectAge(v, e),
      terminal = hit && (e.rallyFinal || e.finalNote);
    const duration = terminal ? 112 : reply ? 58 : hit ? 82 : hurt ? 90 : 50;
    if (age < 0 || age >= duration) continue;
    const q = age / duration,
      fade = (1 - q) ** 0.65,
      angle = (e.playerAngle ?? e.angle ?? Math.PI / 2) + renderer.camera;
    const worldRadius = hit
      ? 0.16
      : reply
        ? 0.24
        : hurt
          ? (e.playerRadius ?? 0.975) - 0.035
          : Math.min(1.01, Math.hypot(e.x ?? 0, e.y ?? 0) || 0.915);
    const x = renderer.cx + Math.cos(angle) * worldRadius * r,
      y = renderer.cy + Math.sin(angle) * worldRadius * r;
    const size =
      r *
      (terminal ? 0.248 : reply ? 0.155 : hit ? 0.172 : hurt ? 0.16 : 0.125) *
      (renderer.reducedMotion ? 0.85 : 1);
    const ink = hurt ? '#982843' : hit ? '#864b15' : reply ? '#694e55' : '#66737b';
    const warm = hurt ? '#e6656a' : hit ? '#e9a51c' : reply ? '#c4a3a6' : '#c0ac79';
    c.save();
    c.translate(x, y);
    c.rotate(angle + Math.PI / 2);
    c.globalAlpha = fade * (renderer.reducedMotion ? 0.78 : 1);
    // Two opposing cuts separate the point of contact from the silhouette.
    // No full-screen flash, second bell mesh or renewed rim effect is needed.
    if (hit || hurt) {
      const travel = renderer.reducedMotion ? 0 : 1 - (1 - q) ** 2;
      for (const side of [-1, 1]) {
        const dx = size * (0.53 + 0.46 * travel) * side,
          dy = size * (0.18 + 0.22 * travel);
        polygon(
          c,
          [
            [dx, dy],
            [dx + side * size * 0.32, dy + size * 0.29],
            [dx + side * size * 0.22, dy + size * 0.06],
          ],
          warm,
          C.white,
          0.9
        );
      }
    }
    polygon(
      c,
      [
        [-size, 0],
        [-size * 0.4, -size * 0.13],
        [size * 0.32, -size * 0.07],
        [size, 0],
        [size * 0.35, size * 0.12],
        [-size * 0.45, size * 0.055],
      ],
      age < 30 ? ink : warm,
      null
    );
    polygon(
      c,
      [
        [-size * 0.78, 0],
        [-size * 0.23, -size * 0.045],
        [size * 0.8, 0],
        [size * 0.25, size * 0.047],
      ],
      '#fffdf4',
      null
    );
    ellipse(
      c,
      0,
      0,
      size * (0.43 + 0.32 * q),
      size * (0.29 + 0.24 * q),
      null,
      rgba(warm, 0.92),
      terminal ? 2.8 : hit || hurt ? 2.1 : 1.4
    );
    if (terminal)
      ellipse(
        c,
        0,
        0,
        size * (0.7 + 0.3 * q),
        size * (0.47 + 0.2 * q),
        null,
        rgba('#d0bb86', 0.82),
        1.9
      );
    c.restore();
  }
}

export function drawContactArc(renderer, angle, parry, travel, fade) {
  const c = renderer.ctx,
    r = renderer.r;
  c.rotate(angle + Math.PI);
  c.beginPath();
  c.arc(0, 0, r * (0.024 + (parry ? 0.105 : 0.12) * travel), -1.18, 1.18);
  c.strokeStyle = parry ? '#a59164' : C.ink;
  c.lineWidth = (parry ? 2.4 : 2.0) * fade + 0.6;
  c.stroke();
  if (!parry)
    for (const side of [-1, 1])
      stroke(
        c,
        [
          [r * 0.02, side * r * 0.025],
          [r * (0.035 + 0.1 * travel), side * r * 0.045],
        ],
        rgba(C.goldDark, 0.6),
        1.5
      );
}

export function drawShieldScatter(renderer, e, age, body) {
  const q = age / (renderer.reducedMotion ? 240 : 440);
  if (q < 0 || q >= 1) return;
  if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
  const c = renderer.ctx,
    r = renderer.r,
    red = e.round > 1,
    ink = red ? '#a4374d' : '#9a680d',
    tint = red ? '#f3747b' : '#ffc947';
  const travel = renderer.reducedMotion ? 0.14 : 1 - (1 - q) ** 2;
  const heading = e.hitShield ? Math.atan2(e.y - e.shieldY, e.x - e.shieldX) : e.angle + Math.PI;
  c.save();
  c.globalAlpha = (1 - q) ** 1.25;
  if (e.hitShield) {
    // The shield holds. Reflect a short blue-white glint back toward the
    // incoming orb; a clean lateral evade leaves the shield untouched.
    // Attach only the glint to the moving fork. The debris stays at impact.
    const angle = body?.angle ?? e.angle,
      radius = body?.radius ?? Math.hypot(e.shieldX, e.shieldY);
    c.save();
    c.translate(Math.cos(angle) * radius * r, Math.sin(angle) * radius * r);
    c.rotate(heading + (angle - e.angle));
    for (const [colour, width] of [
      ['#5e99ae', 4.4],
      ['#f8feff', 2.4],
    ]) {
      c.beginPath();
      c.arc(0, 0, r * 0.137, -0.57 - 0.56 * travel, 0.57 + 0.56 * travel);
      c.lineWidth = width;
      c.strokeStyle = colour;
      c.stroke();
    }
    c.restore();
  }
  c.translate(e.x * r, e.y * r);
  c.rotate(heading);
  const count = renderer.reducedMotion ? 5 : 9;
  for (let i = 0; i < count; i++) {
    const a = (i - (count - 1) / 2) * (e.hitShield ? 3.7 / (count - 1) : TAU / count);
    const distance = r * (0.038 + 0.019 * (i % 3) + (0.12 + 0.04 * ((i * 5) % 4)) * travel);
    const x = Math.cos(a) * distance,
      y = Math.sin(a) * distance,
      sz = r * (0.02 + 0.005 * (i % 3)) * (1 - 0.56 * q);
    const tilt = a + (i % 2 ? 1 : -1) * (0.32 + 1.4 * travel),
      dx = sz * Math.cos(tilt),
      dy = sz * Math.sin(tilt);
    polygon(
      c,
      [
        [x + dx * 1.32, y + dy * 1.32],
        [x - dy * 0.55, y + dx * 0.55],
        [x - dx, y - dy],
        [x + dy * 0.36, y - dx * 0.36],
      ],
      i % 3 ? tint : C.white,
      ink,
      0.85
    );
  }
  c.restore();
}

export function drawHazardCancellations(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const e of v.effects || []) {
    if (e.type !== 'hazardCancel') continue;
    const age = effectAge(v, e),
      q = age / (e.duration || 360);
    if (q < 0 || q >= 1) continue;
    const fade = (1 - q) ** 1.5,
      travel = renderer.reducedMotion ? q * 0.15 : smoothstep(q),
      warm = e.kind === 'ring',
      color = warm ? '#d78540' : '#7da8bd';
    c.save();
    c.globalAlpha = fade;
    if (e.kind === 'pizza') {
      for (const sector of e.sectors || [e.angle ?? 0]) {
        const a = typeof sector === 'number' ? sector : sector.angle;
        if (!Number.isFinite(a)) continue;
        const width = e.angularHalfWidth ?? Math.PI / 8,
          inner = e.innerRadius ?? 0.18,
          outer = e.outerRadius ?? 1.075;
        c.save();
        c.rotate(a);
        polygon(
          c,
          glacierBladePolygon(inner, outer, width, e.direction || 1, 0).map((p) => [p.x * r, p.y * r]),
          null,
          rgba(color, 0.35 * (1 - q)),
          1.25
        );
        for (let i = 0; i < 6; i++) {
          const angle = (-0.72 + i * 0.29) * width + (e.direction || 1) * 0.045 * travel,
            rr = r * (inner + (outer - inner) * (0.48 + 0.09 * (i % 3)) - 0.035 * travel),
            x = Math.cos(angle) * rr,
            y = Math.sin(angle) * rr,
            size = r * 0.015 * (1 - q * 0.65);
          polygon(
            c,
            [
              [x - size, y],
              [x, y - size * 0.7],
              [x + size, y + size * 0.4],
            ],
            i % 2 ? C.white : color,
            rgba(color, 0.68),
            0.8
          );
        }
        c.restore();
      }
    } else if (['ring', 'area'].includes(e.kind)) {
      for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10 + 0.06,
          rr = r * ((warm ? 1.02 : 0.88) - 0.06 * travel);
        c.beginPath();
        c.arc(0, 0, rr, a, a + 0.17 * (1 - q * 0.6));
        c.strokeStyle = rgba(color, 0.55);
        c.lineWidth = 1.7 * (1 - q) + 0.5;
        c.stroke();
        circle(
          c,
          Math.cos(a) * rr,
          Math.sin(a) * rr,
          r * 0.009 * (1 - q * 0.6),
          rgba(warm ? '#e8af5c' : C.white, 0.8),
          color,
          0.6
        );
      }
    } else {
      const a = e.angle ?? 0,
        rad = e.radius ?? (e.kind === 'veil' ? 0.82 : 1),
        x = Number.isFinite(e.x) ? e.x * r : Math.cos(a) * r * rad,
        y = Number.isFinite(e.y) ? e.y * r : Math.sin(a) * r * rad,
        size = r * (e.bodyRadius ?? 0.08);
      circle(c, x, y, size * (1 - 0.38 * travel), null, rgba(color, 0.54), 1.4);
      for (let i = 0; i < 7; i++) {
        const angle = (i * TAU) / 7 + 0.21,
          rr = size * (0.72 + 0.46 * travel),
          xx = x + Math.cos(angle) * rr,
          yy = y + Math.sin(angle) * rr,
          grain = Math.max(1, r * 0.01) * (1 - q * 0.65);
        if (e.kind === 'veil') circle(c, xx, yy, grain, rgba(C.white, 0.92), color, 0.7);
        else
          polygon(
            c,
            [
              [xx - grain, yy],
              [xx, yy - grain * 0.8],
              [xx + grain, yy + grain * 0.4],
            ],
            i % 2 ? C.white : color,
            rgba(color, 0.8),
            0.65
          );
      }
    }
    c.restore();
  }
}

export function drawWorldEffects(renderer, v, foreground) {
  const c = renderer.ctx,
    r = renderer.r;
  if (foreground) {
    // Only the shield scatter and first break contour sit above projectiles.
    // Avoid a second full projection and save/restore pass over every effect.
    for (const e of v.effects || []) {
      if (e.type === 'finaleMiss')
        renderer.drawShieldScatter(e, effectAge(v, e), v.players?.[e.playerIndex] ?? v.player);
      else if (e.type === 'bossBreak') {
        const age = effectAge(v, e);
        if (age >= 0 && age < 95) {
          const sz = r * 0.19 * (0.5 + 0.5 * clamp(e.quality ?? 1));
          c.save();
          ellipse(c, 0, 0, sz, sz * 0.76, null, rgba('#c3af7d', 1 - age / 95), 2.0);
          c.restore();
        }
      }
    }
    return;
  }
  renderer.drawHazardCancellations(v);
  for (const e of v.effects || []) {
    const parry = e.type === 'parry',
      attempt = e.type === 'parryAttempt',
      hurt = e.type === 'hurt' && e.damage !== false,
      nodeHit = e.type === 'nodeHit' || e.type === 'frostHit',
      shatter = e.type === 'shatter' && e.kind !== 'veil' && e.kind !== 'orbit',
      cancel = e.type === 'echoCancel',
      reply = e.type === 'bossReturn',
      launch = e.type === 'launch' && (e.rallyRound || 1) <= 1;
    if (!parry && !attempt && !hurt && !nodeHit && !shatter && !cancel && !launch && !reply) continue;
    const age = effectAge(v, e),
      duration = shatter
        ? 560
        : cancel
          ? 210
          : reply
            ? 340
            : parry
              ? 310
              : attempt
                ? 240
                : hurt
                  ? 380
                  : nodeHit
                    ? 300
                    : 170,
      q = age / duration;
    if (q < 0 || q >= 1) continue;
    const fade = (1 - q) ** 1.4,
      travel = (1 - (1 - q) ** 2) * (renderer.reducedMotion ? 0.3 : 1),
      strength = parry ? resonanceStrength(v, e) : 1;
    if (attempt && e.players?.length) {
      for (const p of e.players) {
        const angle = typeof p === 'number' ? p : p.angle,
          d = r * Math.max(0.1, (p.radius ?? 0.975) - 0.06);
        c.save();
        c.translate(Math.cos(angle) * d, Math.sin(angle) * d);
        c.globalAlpha = fade;
        renderer.drawContactArc(angle, false, travel, fade);
        c.restore();
      }
      continue;
    }
    const a = Number.isFinite(e.angle) ? e.angle : Math.atan2(e.y || 0, e.x || 0),
      origin = cancel ? 1 : launch ? (e.sourceRadius ?? 0.22) : 0.915;
    const x = shatter || reply ? 0 : Number.isFinite(e.x) ? e.x * r : Math.cos(a) * r * origin,
      y = shatter || reply ? 0 : Number.isFinite(e.y) ? e.y * r : Math.sin(a) * r * origin;
    c.save();
    c.translate(x, y);
    if (strength < 1) {
      const scale = Math.sqrt(strength);
      c.scale(scale, scale);
    }
    c.globalAlpha = fade * strength;
    if (shatter) {
      const inner = e.innerRadius ?? 0.18,
        outer = e.outerRadius ?? 1.075,
        width = e.angularHalfWidth ?? Math.PI / 8,
        direction = e.direction || 1;
      c.rotate(a);
      for (let i = 0; i < 16; i++) {
        const startAngle = (((i % 7) - 3) / 3) * width * 0.83,
          startRadius = inner + (outer - inner) * (0.16 + ((i * 7) % 13) / 16),
          angle = startAngle + direction * 0.16 * travel + (i % 2 ? 0.06 : -0.06) * travel,
          rr = r * (startRadius + 0.1 * travel),
          x = Math.cos(angle) * rr,
          y = Math.sin(angle) * rr,
          sz = r * (0.014 + (i % 3) * 0.006) * fade;
        c.save();
        c.translate(x, y);
        c.rotate(i * 0.83 + travel * (i % 2 ? 1 : -1));
        polygon(
          c,
          [
            [-sz, -sz * 0.45],
            [sz * 0.75, -sz * 0.75],
            [sz * 0.35, sz],
          ],
          i % 3 === 0 ? C.white : i % 3 === 1 ? '#bed5dc' : '#d4e6d9',
          rgba('#6f9597', 0.65),
          0.8
        );
        c.restore();
      }
      if (age < 220) {
        c.beginPath();
        c.arc(0, 0, r * (0.975 + 0.08 * travel), -width * 0.9, width * 0.9);
        c.strokeStyle = rgba(C.goldDark, 1 - age / 220);
        c.lineWidth = 2.4;
        c.stroke();
        c.beginPath();
        c.arc(0, 0, r * (0.94 - 0.07 * travel), -width * 0.78, width * 0.78);
        c.strokeStyle = C.white;
        c.lineWidth = 3 * fade;
        c.stroke();
      }
    } else if (cancel) {
      c.rotate(a);
      groundNote(c, -r * 0.025 * travel, 0, r * 0.028 * (1 - q), rgba(C.ink, 0.42 * fade));
      for (const side of [-1, 1]) {
        const distance = r * (0.03 + 0.085 * travel);
        stroke(
          c,
          [
            [-r * 0.018, side * distance * 0.75],
            [r * 0.005, side * distance],
            [r * 0.02, side * distance * 1.1],
          ],
          rgba(C.silver, 0.9 * fade),
          1.6
        );
      }
    } else if (reply) {
      c.rotate(a);
      for (const delay of [0, 82]) {
        const age2 = age - delay;
        if (age2 < 0 || age2 > 230) continue;
        const q2 = age2 / 230,
          rr = r * (0.22 + 0.2 * q2);
        c.beginPath();
        c.arc(0, 0, rr, -0.85, 0.85);
        c.strokeStyle = rgba('#8c6f78', (1 - q2) * 0.72);
        c.lineWidth = 1.6 * (1 - q2) + 0.7;
        c.stroke();
      }
    } else if (parry || attempt) renderer.drawContactArc(a, parry, travel, fade);
    else if (hurt) {
      c.rotate(a + Math.PI / 2);
      ellipse(
        c,
        0,
        0,
        r * (0.04 + 0.11 * travel),
        r * (0.025 + 0.075 * travel),
        null,
        rgba(C.hurt, 0.72),
        1.9 * fade + 0.6
      );
      for (const side of [-1, 1])
        stroke(
          c,
          [
            [side * r * 0.035, -r * 0.012],
            [side * r * (0.07 + 0.07 * travel), 0],
          ],
          rgba('#9d7e89', 0.62),
          1.4
        );
    } else if (nodeHit) {
      for (const side of [-1, 1]) {
        const d = r * (0.025 + 0.08 * travel);
        c.save();
        c.rotate(a + side * 0.7);
        stroke(
          c,
          [
            [d - r * 0.014, -r * 0.009],
            [d + r * 0.014, 0],
            [d - r * 0.008, r * 0.012],
          ],
          side < 0 ? C.goldDark : '#9aa4a4',
          2.4 * fade + 1
        );
        c.restore();
      }
      circle(c, 0, 0, r * (0.03 + 0.075 * travel), null, rgba(C.white, 0.9 * fade), 2.3);
    } else if (launch) {
      c.rotate(a + (e.incoming ? Math.PI : 0));
      const weight = clamp(e.weight ?? 1, 0.65, 1.75),
        length = r * (0.06 + 0.04 * travel) * weight,
        width = r * 0.023 * fade * Math.sqrt(weight),
        bright = e.parryable || e.type === 'bossReturn';
      polygon(
        c,
        [
          [0, -width],
          [length, 0],
          [0, width],
          [length * 0.18, 0],
        ],
        bright ? C.gold : C.ink
      );
      for (const side of [-1, 1])
        stroke(
          c,
          [
            [0, side * r * 0.035],
            [r * 0.025, side * r * 0.065],
          ],
          bright ? C.goldDark : C.ink,
          2
        );
    }
    c.restore();
  }
}

export function drawPlayerEffects(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const e of v.effects || []) {
    if (e.type !== 'hurt' || e.damage === false) continue;
    const age = effectAge(v, e);
    if (age < 0 || age > 260) continue;
    const players = playerBodies(v),
      p =
        players[e.playerIndex] ||
        players.reduce(
          (near, p) =>
            angularDistance(p.angle ?? 0, e.playerAngle ?? e.angle ?? 0) <
            angularDistance(near.angle ?? 0, e.playerAngle ?? e.angle ?? 0)
              ? p
              : near,
          players[0]
        ),
      q = age / 260,
      y = renderer.cy + r * (p.radius ?? 0.975);
    c.save();
    c.translate(renderer.cx, renderer.cy);
    c.rotate((e.playerAngle ?? p.angle ?? Math.PI / 2) + renderer.camera - Math.PI / 2);
    c.translate(-renderer.cx, -renderer.cy);
    c.globalAlpha = (1 - q) ** 1.4;
    for (const side of [-1, 1]) {
      const dx = r * (0.1 + 0.05 * q),
        dy = r * 0.07;
      stroke(
        c,
        [
          [renderer.cx + side * (dx - r * 0.012), y - dy + r * 0.014],
          [renderer.cx + side * dx, y - dy],
          [renderer.cx + side * (dx + r * 0.027), y - dy - r * 0.018],
        ],
        C.hurt,
        3.6
      );
    }
    c.restore();
  }
}

export function drawHurtScreen(renderer, v) {
  const hit = v.effects?.findLast(
    (e) => e.type === 'hurt' && e.damage !== false && effectAge(v, e) >= 0 && effectAge(v, e) < 280
  );
  if (!hit) return;
  const age = effectAge(v, hit),
    c = renderer.ctx,
    fade = (1 - age / 280) ** 1.8,
    flash = clamp(1 - age / 115) * (renderer.reducedMotion ? 0.07 : 0.14);
  c.save();
  if (flash > 0) {
    c.fillStyle = rgba(C.rose, flash);
    c.fillRect(0, 0, renderer.w, renderer.h);
  }
  const shade = c.createRadialGradient(
    renderer.cx,
    renderer.cy,
    renderer.r * 0.45,
    renderer.cx,
    renderer.cy,
    Math.hypot(renderer.w, renderer.h) * 0.55
  );
  shade.addColorStop(0, rgba(C.hurt, 0));
  shade.addColorStop(0.55, rgba(C.hurt, 0.015 * fade));
  shade.addColorStop(1, rgba(C.hurt, (renderer.reducedMotion ? 0.1 : 0.2) * fade));
  c.fillStyle = shade;
  c.fillRect(0, 0, renderer.w, renderer.h);
  c.restore();
}
