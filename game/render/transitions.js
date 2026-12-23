/** 페이즈 경계, 왕관종의 마지막 연출과 종 완성 장면을 그린다. 진행 시계는 엔진이 소유한다. */
import { bellFinishProfile } from '../bells.js';
import { C, TAU, circle, clamp, rgba, smoothstep, star, stroke } from '../paint.js';

export function drawPhaseTransition(renderer, v) {
  const b = v.boss || {};
  if (!b.transitioning) return;
  const c = renderer.ctx,
    r = renderer.r,
    q = clamp(b.transitionProgress),
    horizon = !!b.horizonOpening || (b.bellType === 'crown' && b.nextPhase === 3),
    gather = smoothstep((q - 0.13) / 0.6),
    fade = clamp((0.9 - q) / 0.23),
    motion = renderer.reducedMotion ? 0.2 : 1;
  if (!horizon) {
    if (q < 0.92) {
      const rad = 0.9 + 0.045 * gather,
        colour = b.phase === 1 ? '#7fba8e' : '#c8ac57';
      circle(c, 0, 0, r * rad, null, rgba(colour, 0.6 * fade), Math.max(1.3, r * 0.011 * (1 - gather)));
      for (let i = 0; i < 18; i++) {
        const a = (i * TAU) / 18,
          rr = r * (0.88 + 0.055 * gather),
          lift = Math.sin(gather * Math.PI) * r * 0.018 * motion,
          size = r * (0.013 + (i % 3) * 0.004) * fade;
        star(
          c,
          Math.cos(a) * rr,
          Math.sin(a) * rr - lift,
          size,
          i % 3 === 0 ? colour : i % 3 === 1 ? C.white : '#e2d7af'
        );
      }
    }
    return;
  }
  // A short still point followed by the outside architecture separating is the
  // phase reveal. The actual playable rim stays intact and neutral throughout.
  const rupture = smoothstep((q - 0.24) / 0.2),
    flight = clamp((q - 0.24) / 0.56),
    shock = Math.max(0, 1 - Math.abs(q - 0.31) / 0.055);
  if (shock > 0 && !renderer.reducedMotion) {
    circle(
      c,
      0,
      0,
      r * (0.25 + 0.1 * shock),
      rgba('#f2ede0', shock * 0.58),
      rgba(C.ink, shock * 0.45),
      2.4
    );
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      stroke(
        c,
        [
          [Math.cos(a) * r * 0.34, Math.sin(a) * r * 0.34],
          [Math.cos(a) * r * 0.49, Math.sin(a) * r * 0.49],
        ],
        rgba(C.ink, shock * 0.58),
        2.1
      );
    }
  }
  if (q > 0.24 && q < 0.94) {
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16 + (i % 2 ? 0.025 : -0.025) * motion,
        rr = r * (0.33 + 1.08 * flight),
        size = r * (0.012 + (i % 3) * 0.004) * fade;
      star(c, Math.cos(a) * rr, Math.sin(a) * rr, size, i % 3 ? '#b9c9c6' : '#c8aa66');
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8,
        from = r * (0.46 + 0.54 * rupture),
        to = from + r * 0.14 * fade;
      stroke(
        c,
        [
          [Math.cos(a) * from, Math.sin(a) * from],
          [Math.cos(a) * to, Math.sin(a) * to],
        ],
        rgba('#94aaa0', fade * 0.44),
        1.4
      );
    }
  }
}

export function drawFinaleSweep(renderer, old, q) {
  const c = renderer.ctx,
    r = renderer.r,
    reach = r * (renderer.reducedMotion ? 0.98 : 0.3 + 1.61 * (1 - (1 - q) ** 1.38)),
    fade = 1 - smoothstep((q - 0.35) / 0.65);
  // The last poses of the cancelled attacks are visible only ahead of the
  // passing edge. Exterior candy uses screen coordinates, with the same clip.
  if (old && !renderer.reducedMotion) {
    c.save();
    c.beginPath();
    c.rect(-2 * r, -2 * r, 4 * r, 4 * r);
    c.moveTo(reach, 0);
    c.arc(0, 0, reach, 0, TAU);
    c.clip('evenodd');
    renderer.drawBitSources(old);
    renderer.drawHazard(old);
    renderer.drawVeilFront(old);
    renderer.drawPickups(old);
    renderer.drawProjectiles(old);
    c.rotate(-renderer.camera);
    renderer.drawBitSources(old, 'screen');
    renderer.drawProjectiles(old, 'screen');
    c.restore();
  }
  c.save();
  c.globalAlpha = fade * (renderer.reducedMotion ? 0.55 : 1);
  circle(c, 0, 0, reach, null, rgba(C.gold, 0.36), r * 0.064);
  circle(c, 0, 0, reach, null, C.white, Math.max(2, r * 0.024));
  circle(c, 0, 0, reach + r * 0.009, null, rgba(C.goldDark, 0.85), 1.2);
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16,
      rr = reach - r * 0.008;
    star(c, Math.cos(a) * rr, Math.sin(a) * rr, r * (i % 2 ? 0.017 : 0.032), C.white, C.goldDark);
  }
  c.restore();
}

export function drawFinaleWindup(renderer, q, aim) {
  const c = renderer.ctx,
    r = renderer.r,
    build = smoothstep(q),
    halo = r * (renderer.reducedMotion ? 0.46 : 0.68 - 0.26 * build);
  c.save();
  c.globalAlpha = smoothstep(q / 0.15) * (1 - smoothstep((q - 0.88) / 0.12));
  circle(c, 0, 0, halo, rgba(C.gold, 0.035 + 0.085 * build), rgba(C.goldDark, 0.36 + 0.48 * build), 1.6);
  circle(c, 0, 0, halo - r * 0.018, null, rgba(C.white, 0.85), 2);
  // Four fans converge behind the emitters. Leave their red sight lines open.
  for (let i = 0; i < 4; i++)
    for (const side of [-1, 1])
      for (let j = 0; j < 3; j++) {
        const t = renderer.reducedMotion ? 0.65 : smoothstep((q - j * 0.095) / 0.81),
          left = 1 - t;
        const a = aim + (i * TAU) / 4 + side * (0.105 + (0.24 + j * 0.135) * left),
          x = Math.cos(a),
          y = Math.sin(a);
        const rad = halo + r * (0.04 + (0.17 + j * 0.074) * left),
          tail = rad + r * 0.105 * Math.sin(t * Math.PI);
        if (!renderer.reducedMotion)
          stroke(
            c,
            [
              [x * rad, y * rad],
              [x * tail, y * tail],
            ],
            rgba(C.white, 0.85),
            1.8
          );
        star(
          c,
          x * rad,
          y * rad,
          r * (0.012 + 0.014 * Math.sin(t * Math.PI)),
          j === 1 ? C.white : C.gold,
          j === 1 ? C.goldDark : C.white
        );
      }
  c.restore();
}

export function drawFinale(renderer, v) {
  const finale = v.finale || v.boss?.finale;
  if (!finale) return;
  const c = renderer.ctx,
    r = renderer.r,
    stage = finale.stage,
    q = clamp(finale.stageProgress),
    charge = clamp(finale.chargeProgress ?? (stage === 'charge' ? q : 0)),
    clock = renderer.reducedMotion ? 0 : (v.time || 0) / 1000;
  c.save();
  // A quiet gold perimeter belongs to the invulnerable closing exchange.
  // The actual sweeping beams and blades remain the existing hazard painter.
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    c.beginPath();
    c.arc(0, 0, r * 1.125, a + 0.035, a + 0.24);
    c.strokeStyle = rgba(C.goldDark, 0.24 + 0.12 * Math.sin(clock * 1.4 + i) ** 2);
    c.lineWidth = 1.8;
    c.stroke();
  }
  if (stage === 'sweep') renderer.drawFinaleSweep(finale.remnants, q);
  else if (stage === 'windup') renderer.drawFinaleWindup(q, v.encounter?.aimAngle ?? 0);
  else if (stage === 'charge') {
    const spin = clock * 0.32,
      reach = r * (0.9 - 0.53 * charge),
      count = renderer.reducedMotion ? 10 : 24;
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count + spin,
        fraction = renderer.reducedMotion ? 0.52 : (clock * 0.85 + i * 0.173) % 1,
        rad = reach * (0.35 + 0.65 * (1 - fraction)),
        x = Math.cos(a) * rad,
        y = Math.sin(a) * rad,
        size = r * (i % 3 === 0 ? 0.024 : 0.014) * (0.55 + 0.45 * charge);
      star(c, x, y, size, i % 3 === 0 ? C.white : C.gold, i % 3 === 0 ? C.goldDark : null);
    }
    for (let i = 0; i < 3; i++) {
      const rad = r * (0.3 + 0.26 * (1 - charge) + i * 0.036),
        a = spin + (i % 2 ? 1 : -1) * charge * 1.2;
      c.beginPath();
      c.arc(0, 0, rad, a, a + Math.PI * 1.35);
      c.strokeStyle = rgba(i === 1 ? C.white : C.goldDark, 0.22 + 0.55 * charge);
      c.lineWidth = i === 1 ? 3.6 : 2.1;
      c.stroke();
    }
    circle(c, 0, 0, r * (0.28 + 0.1 * charge), rgba(C.gold, 0.025 + 0.065 * charge));
  } else if (stage === 'return') {
    const pulse = 1 - clamp(finale.returnProgress ?? q);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      stroke(
        c,
        [
          [Math.cos(a) * r * 0.31, Math.sin(a) * r * 0.31],
          [Math.cos(a) * r * (0.39 + 0.22 * pulse), Math.sin(a) * r * (0.39 + 0.22 * pulse)],
        ],
        rgba(C.goldDark, 0.72 * pulse),
        2.6
      );
      star(c, Math.cos(a) * r * 0.39, Math.sin(a) * r * 0.39, r * 0.024 * pulse, C.white, C.goldDark);
    }
  }
  c.restore();
}

export function drawCompletion(renderer, v) {
  const b = v.boss || {};
  if (!b.completing && !b.completed) return;
  const c = renderer.ctx,
    r = renderer.r,
    q = b.completed ? 1 : clamp(b.completionProgress),
    gather = clamp((q - 0.1) / 0.54),
    fade = clamp((0.78 - q) / 0.3),
    finish = bellFinishProfile(b).completion;
  circle(
    c,
    0,
    -r * 0.035,
    r * (0.25 + 0.15 * finish),
    rgba(C.gold, 0.045 * finish),
    rgba(C.goldDark, 0.15 * finish),
    1.4
  );
  if (q < 0.78) {
    for (let i = 0; i < 24; i++) {
      const a = (i * TAU) / 24 + (renderer.reducedMotion ? 0 : gather * 0.28),
        rad = r * (0.96 - 0.63 * gather),
        size = r * (0.014 + (i % 3) * 0.005) * fade,
        color = [C.green, C.red, C.gold][i % 3];
      star(c, Math.cos(a) * rad, Math.sin(a) * rad, size, color);
    }
    if (q > 0.18) circle(c, 0, 0, r * (1.01 - 0.66 * gather), null, rgba(C.white, 0.7 * fade), 2.4);
  }
  if (finish > 0.65) {
    const arrive = clamp((finish - 0.65) / 0.35);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8 - Math.PI / 2,
        rr = r * 0.48;
      star(
        c,
        Math.cos(a) * rr,
        Math.sin(a) * rr - r * 0.035,
        r * (i % 2 ? 0.014 : 0.022) * arrive,
        rgba(i % 3 === 0 ? C.red : i % 3 === 1 ? C.green : C.gold, 0.62)
      );
    }
  }
}
