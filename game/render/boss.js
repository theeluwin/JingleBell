/** 종의 자세와 피격 반응, 공명 반환이 닿았을 때의 파동을 그린다. */
import { bellFinishProfile, drawBell } from '../bells.js';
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
  starPath,
  stroke,
} from '../paint.js';
import { confirmedHit, effectAge, resonanceStrength } from './view.js';

// A stronger hit clears the bell sooner and holds its colour longer, without
// extending the response window. Only a break sweeps beyond the rail.
const RETURN_WAVES = {
  ordinary: {
    duration: 480,
    limit: 0.64,
    weight: 1.24,
    opacity: 0.92,
    layers: 1,
    decay: 2.7,
    hold: 0.1,
  },
  resolved: {
    duration: 560,
    limit: 0.72,
    weight: 1.44,
    opacity: 0.96,
    layers: 2,
    decay: 2.9,
    hold: 0.13,
  },
  opening: { duration: 720, limit: 1.1, weight: 1.9, opacity: 1, layers: 2, decay: 2.4, hold: 0.36 },
  finale: { duration: 920, limit: 0.93, weight: 2.15, opacity: 1, layers: 2, decay: 4.4, hold: 0.25 },
};

const waveProfile = (e) =>
  e.type === 'bossBreak'
    ? RETURN_WAVES.opening
    : e.finalNote
      ? RETURN_WAVES.finale
      : e.rallyFinal
        ? RETURN_WAVES.resolved
        : RETURN_WAVES.ordinary;

const waveStrength = (v, e) => (e.type === 'bossBreak' ? 1 : resonanceStrength(v, e));

const WAVE_MARKS = [0, 1].map((layer) =>
  Array.from({ length: 6 }, (_, i) => {
    const start = ((i + layer * 0.5) * TAU) / 6 + 0.12;
    return { start, x: Math.cos(start), y: Math.sin(start) };
  })
);

const FINALE_GLINTS = Array.from({ length: 12 }, (_, i) => {
  const a = (i * TAU) / 12;
  return { x: Math.cos(a), y: Math.sin(a), size: i % 3 ? 0.023 : 0.043 };
});

export function drawBoss(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  // Special mechanics announce themselves at their real world locations.
  // Notes alone use the separate, screen-upright score above the bell.
  c.save();
  c.scale(1.34, 1.34);
  // Undo only camera rotation. The bell's own authored idle/tell/recoil survives.
  c.save();
  c.rotate(-renderer.camera);
  const pressure = clamp(v.boss?.tuningPressure);
  if (
    pressure > 0 &&
    !v.boss?.breaking &&
    !v.boss?.transitioning &&
    !v.boss?.completing &&
    !v.boss?.completed
  ) {
    const wave = renderer.reducedMotion ? 0 : Math.sin(v.time / 43) * r * 0.004 * pressure;
    for (const side of [-1, 1])
      for (let i = 0; i < 2; i++) {
        c.beginPath();
        c.ellipse(
          0,
          -r * 0.012,
          r * (0.3 + i * 0.034) + wave,
          r * (0.275 + i * 0.025),
          0,
          side < 0 ? Math.PI * 0.7 : -Math.PI * 0.3,
          side < 0 ? Math.PI * 1.3 : Math.PI * 0.3
        );
        c.strokeStyle = rgba(i ? C.green : C.goldDark, pressure * (i ? 0.42 : 0.78));
        c.lineWidth = (i ? 1.6 : 2.3) + pressure * 0.6;
        c.stroke();
      }
    if (pressure > 0.72)
      for (const side of [-1, 1])
        star(
          c,
          side * r * 0.3,
          -r * 0.19,
          r * 0.021 * clamp((pressure - 0.72) / 0.28),
          rgba(C.goldDark, 0.75)
        );
  }
  if (v.boss?.transitioning) {
    const leap = Math.sin(clamp((v.boss.transitionProgress - 0.22) / 0.46) * Math.PI),
      fade = clamp((1 - v.boss.transitionProgress) / 0.16);
    ellipse(
      c,
      0,
      r * 0.28,
      r * (0.23 - 0.055 * leap),
      r * 0.04,
      rgba(C.ink, (0.08 + 0.05 * leap) * fade)
    );
  }
  if (v.boss?.breaking) {
    const p = clamp(v.boss.breakProgress),
      quality = clamp(v.boss.breakQuality ?? 1),
      weight = 0.5 + 0.5 * quality,
      strength = clamp((1 - p) / 0.18);
    ellipse(
      c,
      r * 0.05,
      r * 0.3,
      r * (0.22 + 0.09 * quality),
      r * 0.062,
      rgba('#c6c6c6', 0.25 * strength * weight)
    );
  }
  if (v.boss?.bellType === 'crown') {
    const a = (v.time || 0) / 2200,
      finish = bellFinishProfile(v.boss).crown;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = (i * TAU) / 8 + (renderer.reducedMotion ? 0 : a);
      starPath(c, Math.cos(angle) * r * 0.38, Math.sin(angle) * r * 0.38, r * 0.018);
    }
    c.fillStyle = mixColor(C.silver, C.gold, finish);
    c.fill();
    if (finish > 0) circle(c, 0, 0, r * 0.37, null, rgba(C.gold, 0.58 * finish), 2.1);
  }
  // Merge same-gesture impacts while the preceding wave finishes.
  let landing, previous;
  for (const e of v.effects || []) {
    if (e.type !== 'bossBreak' && !confirmedHit(e)) continue;
    const age = effectAge(v, e);
    if (age < 0 || age >= waveProfile(e).duration) continue;
    if (
      landing &&
      (e.time <= landing.time ||
        (Number.isFinite(e.parryInputAt) && e.parryInputAt === landing.parryInputAt))
    ) {
      // A break is committed after the hit, possibly after a deferred reply.
      // Upgrade that gesture in place so its front stays single.
      if (e.type === 'bossBreak') landing = e;
      continue;
    }
    previous = landing;
    landing = e;
  }
  const age = landing ? effectAge(v, landing) : Infinity,
    terminal = !!(landing?.rallyFinal || landing?.finalNote || landing?.type === 'bossBreak'),
    strength = landing ? waveStrength(v, landing) : 0;
  // Draw the 3D mesh once. Its existing material response supplies the contact
  // contrast; a filtered duplicate made a hit substantially more expensive.
  const stamp = landing ? Math.exp(-age / (terminal ? 85 : 65)) * strength : 0;
  const near =
      !!v.boss?.breakNear &&
      !v.boss?.breaking &&
      !v.boss?.transitioning &&
      !v.boss?.completing &&
      !v.boss?.completed,
    nearGlow = near
      ? renderer.reducedMotion
        ? 0.43
        : 0.43 + 0.13 * Math.cos(((v.time || 0) * TAU) / 1100)
      : 0;
  drawBell(c, r, {
    ...v,
    boss: {
      ...v.boss,
      hitFlash: Math.max(v.boss?.hitFlash || 0, stamp * 0.92),
      breakReadyGlow: nearGlow,
    },
    reducedMotion: renderer.reducedMotion,
  });
  if (v.boss?.breaking) {
    // A small five-point star crown clearly marks the opening. Its ellipse
    // stays above the slumped model; the score uses a higher line during break.
    const p = clamp(v.boss.breakProgress),
      fade = clamp(p / 0.045) * clamp((1 - p) / 0.12),
      top = v.boss.bellType === 'chime' ? -0.54 : -0.43,
      turn = renderer.reducedMotion ? -0.35 : (v.time || 0) / 650;
    for (let i = 0; i < 3; i++) {
      const a = turn + (i * TAU) / 3,
        depth = Math.sin(a),
        x = Math.cos(a) * r * 0.205,
        y = r * (top + depth * 0.028),
        size = r * (0.025 + depth * 0.003),
        points = Array.from({ length: 10 }, (_, j) => {
          const theta = -Math.PI / 2 + (j * Math.PI) / 5,
            rad = size * (j % 2 ? 0.45 : 1);
          return [x + Math.cos(theta) * rad, y + Math.sin(theta) * rad];
        });
      c.save();
      c.globalAlpha *= fade * (0.77 + (0.23 * (depth + 1)) / 2);
      polygon(c, points, '#edc879', '#9d7b3b', 0.85);
      stroke(
        c,
        [
          [x - size * 0.45, y - size * 0.3],
          [x - size * 0.06, y - size * 0.6],
          [x + size * 0.13, y - size * 0.09],
        ],
        rgba('#fff7dd', 0.88),
        0.9
      );
      c.restore();
    }
  }
  c.restore();
  c.restore();
  // In world coordinates again, above the bell but under incoming notes.
  if (previous) renderer.drawReturnWave(previous, effectAge(v, previous), waveStrength(v, previous));
  if (landing) renderer.drawReturnWave(landing, age, strength);
}

export function drawReturnWave(renderer, e, age, strength) {
  const c = renderer.ctx,
    r = renderer.r,
    angle = e.angle ?? Math.PI / 2;
  const { duration, limit, weight, opacity, layers, decay, hold } = waveProfile(e),
    q = clamp(age / duration),
    still = renderer.reducedMotion;
  // Tie the opening front to the rail, independent of screen aspect.
  // Even at maximum width it fits inside the smallest arena margin.
  const rest = e.type === 'bossBreak' ? limit : (0.055 + limit) / 2;
  const reach = r * (still ? rest : 0.055 + (limit - 0.055) * (1 - (1 - q) ** decay));
  const fade = 1 - smoothstep((q - hold) / (1 - hold));
  c.save();
  // The wave shares the arena origin. Only the impact cut stays at
  // the note's off-centre contact on the bell.
  c.globalAlpha *= strength * (still ? 0.68 : 1);
  // Match the healing front's coloured lip and silver lining. The
  // metallic arcs ride that same front instead of starting at centre.
  circle(
    c,
    0,
    0,
    reach,
    null,
    rgba(C.green, opacity * fade),
    Math.max(3, r * 0.023) * weight * (0.4 + 0.6 * fade)
  );
  circle(
    c,
    0,
    0,
    reach - r * 0.012 * weight,
    null,
    rgba(C.white, 0.96 * fade),
    Math.max(1.5, r * 0.011) * weight
  );
  // Batch each material as six disjoint arcs with one stroke.
  c.rotate(angle);
  for (let layer = 0; layer < layers; layer++) {
    const radius = reach - r * (layer ? 0.049 : 0.034);
    c.beginPath();
    for (const mark of WAVE_MARKS[layer]) {
      c.moveTo(radius * mark.x, radius * mark.y);
      c.arc(0, 0, radius, mark.start, mark.start + 0.35);
    }
    c.strokeStyle = rgba(layer ? '#bacbd1' : '#a78c53', fade * (layer ? 0.8 : 0.64));
    c.lineWidth = 1.5 * weight * (1 - 0.4 * q);
    c.stroke();
  }
  if (e.finalNote) {
    const echo = clamp((age - 130) / (duration - 130)),
      light = smoothstep(echo * 8) * (1 - smoothstep((echo - 0.15) / 0.85));
    if (light > 0) {
      const second = r * (still ? 0.35 : 0.055 + 0.715 * (1 - (1 - echo) ** 2.7));
      circle(c, 0, 0, second, null, rgba(C.gold, 0.96 * light), Math.max(3, r * 0.038) * light + 1);
      circle(c, 0, 0, second - r * 0.016, null, rgba(C.white, light), Math.max(1.6, r * 0.015));
    }
    if (!still && q > 0.04) {
      const glow = smoothstep((q - 0.04) / 0.16) * fade,
        d = reach - r * 0.008;
      c.beginPath();
      for (const p of FINALE_GLINTS) starPath(c, p.x * d, p.y * d, p.size * r * glow);
      c.fillStyle = rgba(C.white, glow);
      c.fill();
      c.strokeStyle = rgba(C.goldDark, glow);
      c.lineWidth = 1;
      c.stroke();
    }
  }
  c.restore();
}
