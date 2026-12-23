// Timing and drawing shared by the gameplay renderer and instruction cards.
// Collision and retirement remain in the engine.
import { C, TAU, clamp, smoothstep, rgba, circle, polygon, curvedStroke } from './paint.js';

// Only the red outer tongues and their embers pick up speed. The pale
// ground spans consecutive attacks, so keep its continuous world clock.
const BED_TURN_MS = 1920;
const FIRE_COUNT = 11,
  FIRE_TURN_MS = 1680;
const INNER_FIRE_COUNT = 8,
  INNER_FIRE_TURN_MS = 1080;
// The quick inner curl catches first. Its base closes over the rail at
// contact, then the taller outer tips finish unfolding during the hit.
const FIRE_LEAD_MS = 96,
  CREST_AFTER_MS = 72;
const kindle = (age) => smoothstep(1 + age / FIRE_LEAD_MS);
const WIND_RIBBONS = Array.from({ length: 7 }, (_, i) => {
  const seed = (i * 0.61803398875) % 1,
    rr = 0.18 + 0.82 * seed,
    length = 1.34 + seed * 0.82;
  const outer = [],
    inner = [],
    centre = [];
  for (let j = 0; j <= 18; j++) {
    const t = j / 18,
      theta = t * length,
      rad = rr + 0.07 * (t - 0.5),
      half = (0.02 + seed * 0.028) * Math.sin(t * Math.PI) ** 0.8;
    const co = Math.cos(theta),
      si = Math.sin(theta);
    outer.push([co * (rad + half), si * (rad + half)]);
    inner.push([co * (rad - half), si * (rad - half)]);
    centre.push([co * rad, si * rad]);
  }
  return { seed, outline: [...outer, ...inner.reverse()], centre: centre.slice(2, 17) };
});

// A warm, rolling base covers the engraved rail under the two currents.
// Tangent joins at the midpoints keep the ground continuously curved.
const BED = Array.from({ length: FIRE_COUNT * 2 }, (_, i) => {
  const a = (i * Math.PI) / FIRE_COUNT,
    d = i % 2 ? 1.02 : 1.045;
  return { x: d * Math.cos(a), y: d * Math.sin(a) };
});
for (const [i, p] of BED.entries()) {
  const next = BED[(i + 1) % BED.length];
  p.endX = (p.x + next.x) / 2;
  p.endY = (p.y + next.y) / 2;
}
const HATCH = Array.from({ length: 28 }, (_, i) => {
  const a = (i * TAU) / 28,
    x = Math.cos(a),
    y = Math.sin(a);
  return {
    ax: 0.973 * x + 0.025 * y,
    ay: 0.973 * y - 0.025 * x,
    bx: 1.059 * x - 0.025 * y,
    by: 1.059 * y + 0.025 * x,
  };
});

// Batch the same 128 airborne grains by ink and opacity. Positions and
// tangential speeds remain independent, including during the afterglow.
const GRAINS = Array.from({ length: 9 }, (_, i) => ({
  colour: rgba(['#4b428f', '#ffffff', '#a0aceb'][i % 3], 0.76 + 0.076 * Math.floor(i / 3)),
  flakes: [],
}));
const WAKES = Array.from({ length: 3 }, (_, i) => ({
  colour: rgba('#534bb0', 0.44 + 0.076 * i),
  weight: 0.00275 + 0.0012 * i,
  flakes: [],
}));
const GLINT = { colour: rgba('#969be2', 0.28), flakes: [] };
const SNOW = Array.from({ length: 128 }, (_, i) => {
  const seed = (i * 0.61803398875) % 1,
    layer = (i * 0.41421356237) % 1;
  const near = i % 9 === 0,
    band = Math.floor(layer * 3);
  GRAINS[(near ? 2 : band) * 3 + (i % 3)].flakes.push(i);
  if (near) GLINT.flakes.push(i);
  if (i % 4 === 0) WAKES[band].flakes.push(i);
  return {
    radius: 0.055 + 0.96 * Math.sqrt(seed),
    speed: 0.54 + layer * 0.86,
    tail: 0.042 + layer * 0.075,
    size: 0.003 + layer * 0.005,
    rx: near ? 1.55 : 1.15 + layer * 0.8,
    ry: near ? 1.18 : 0.64,
  };
});
const SNOW_INKS = [GLINT, ...GRAINS];

function snow(renderer, clock, spin) {
  const c = renderer.ctx,
    r = renderer.r;
  const pose = (renderer.snowPose ??= new Float64Array(SNOW.length * 5));
  for (let i = 0; i < SNOW.length; i++) {
    const p = SNOW[i],
      a = i * 2.399963 + spin * p.speed + Math.sin(clock / 150 + i) * 0.02,
      j = i * 5;
    pose[j] = a;
    pose[j + 1] = r * (p.radius + Math.sin(clock / 105 + i) * 0.009);
    pose[j + 2] = Math.cos(a);
    pose[j + 3] = Math.sin(a);
    pose[j + 4] = Math.max(0.65, r * p.size);
  }
  for (const ink of WAKES) {
    c.beginPath();
    for (const i of ink.flakes) {
      const j = i * 5,
        a = pose[j],
        rr = pose[j + 1],
        start = a - SNOW[i].tail;
      c.moveTo(rr * Math.cos(start), rr * Math.sin(start));
      c.arc(0, 0, rr, start, a);
    }
    c.strokeStyle = ink.colour;
    c.lineWidth = Math.max(0.75, r * ink.weight);
    c.stroke();
  }
  for (const ink of SNOW_INKS) {
    c.beginPath();
    for (const i of ink.flakes) {
      const j = i * 5,
        p = SNOW[i],
        rr = pose[j + 1],
        co = pose[j + 2],
        si = pose[j + 3],
        size = pose[j + 4];
      const x = rr * co,
        y = rr * si,
        rx = size * (ink === GLINT ? 2 : p.rx),
        ry = size * (ink === GLINT ? 1.45 : p.ry);
      c.moveTo(x - rx * si, y + rx * co);
      c.ellipse(x, y, rx, ry, pose[j] + Math.PI / 2, 0, TAU);
    }
    c.fillStyle = ink.colour;
    c.fill();
  }
}

const dangerEndAt = (h, time) => h.dangerEndAt ?? h.endAt ?? time + 1;
const waveEndAt = (h, dangerEnd) => h.visualEndAt ?? dangerEnd + (h.kind === 'area' ? 1000 : 850);
const waveDecay = (time, dangerEnd, visualEnd) =>
  time < dangerEnd ? 1 : (1 - clamp((time - dangerEnd) / Math.max(1, visualEnd - dangerEnd))) ** 1.55;

function fireStrength(waves, time) {
  let strength = 0;
  if (waves)
    for (const h of waves) {
      if (h.kind !== 'ring') continue;
      if (h.phase === 'tell') {
        if (!h.cancelledGhost && time < h.contactAt)
          strength = Math.max(strength, kindle(time - h.contactAt));
        continue;
      }
      if (time < h.contactAt) continue;
      const end = dangerEndAt(h, time);
      strength = Math.max(strength, waveDecay(time, end, waveEndAt(h, end)));
    }
  return strength;
}

// One opaque ground during contact, one fade through the trail handoff.
// It sits under all actors, including any overlapping attack previews.
export function drawFireRail(renderer, v) {
  const live = v.hazards?.length ? v.hazards : v.hazard ? [v.hazard] : null;
  const heat = Math.max(fireStrength(live, v.time), fireStrength(v.elementalTrails, v.time));
  if (!heat) return;
  const c = renderer.ctx,
    r = renderer.r,
    last = BED.at(-1);
  c.save();
  c.rotate((renderer.reducedMotion ? 0 : (v.time * TAU) / BED_TURN_MS) - 0.146);
  c.beginPath();
  c.moveTo(last.endX * r, last.endY * r);
  for (const p of BED) c.quadraticCurveTo(p.x * r, p.y * r, p.endX * r, p.endY * r);
  c.closePath();
  c.strokeStyle = rgba('#ffefc8', heat * (2 - heat));
  c.lineWidth = r * 0.18 + 2;
  c.stroke();
  c.restore();
}

// A circular mask plus a second blurred copy of each warning used to
// allocate full-size intermediate surfaces on the busiest beats. Trace
// the twelve slanted strips once as chords with circular end caps. All
// views share the same unit path, independent of zoom or device density.
let warningStrips;
function blizzardStrips() {
  const path = new Path2D(),
    radius = 0.941,
    slope = 0.3,
    scale = Math.hypot(1, slope);
  for (let i = 0; i < 12; i++) {
    const y = (-1 + i * 0.17 + slope) / scale,
      lo = Math.max(-radius, y - 0.0175),
      hi = Math.min(radius, y + 0.0175);
    if (lo >= hi) continue;
    const a = Math.asin(lo / radius),
      b = Math.asin(hi / radius);
    path.moveTo(-radius * Math.cos(a), lo);
    path.lineTo(radius * Math.cos(a), lo);
    path.arc(0, 0, radius, a, b);
    path.lineTo(-radius * Math.cos(b), hi);
    path.arc(0, 0, radius, Math.PI - b, Math.PI - a);
    path.closePath();
  }
  return path;
}
// Two thin translucent strokes give the bright edge its falloff without
// filtering the interior of the disk or the whole rectangular viewport.
function warningHalo(c, radius, width, blur, alpha) {
  if (blur < 0.3 || alpha <= 0) return;
  circle(c, 0, 0, radius, null, rgba(C.red, 0.13 * alpha), width + blur * 1.55);
  circle(c, 0, 0, radius, null, rgba(C.red, 0.26 * alpha), width + blur * 0.62);
}

export function drawElementalWave(renderer, v, hz) {
  const c = renderer.ctx,
    r = renderer.r,
    active = hz.phase === 'active',
    recoil = hz.phase === 'recoil',
    afterglow = hz.phase === 'afterglow',
    flash = clamp(hz.flash),
    elapsed = v.time - (hz.contactAt ?? v.time),
    dangerEnd = dangerEndAt(hz, v.time),
    visualEnd = waveEndAt(hz, dangerEnd),
    spent = v.time >= dangerEnd,
    decay = waveDecay(v.time, dangerEnd, visualEnd);
  if ((active || recoil || afterglow) && v.time >= visualEnd) return;
  const kindling =
    hz.kind === 'ring' &&
    hz.phase === 'tell' &&
    !hz.cancelledGhost &&
    elapsed < 0 &&
    elapsed > -FIRE_LEAD_MS;
  if (!active && !recoil && !afterglow && !kindling) {
    // Both red/white beats finish before the short ignition at the end of the tell.
    c.save();
    const blur = renderer.reducedMotion ? 0 : (r * 0.035 * flash) / (renderer.dpr || 1);
    if (hz.kind === 'ring') {
      const strength = flash * 0.82;
      warningHalo(c, r * 1.02, r * 0.14 - 2, blur, strength);
      const heat = blur > 0 ? 1 - (1 - strength) * (1 - strength * 0.68) : strength;
      circle(c, 0, 0, r * 1.02, null, rgba(C.red, heat), r * 0.14 - 2);
      circle(c, 0, 0, r * 0.95, null, rgba(C.gold, flash), 3);
      if (strength > 0) {
        c.beginPath();
        for (const p of HATCH) {
          c.moveTo(r * p.ax, r * p.ay);
          c.lineTo(r * p.bx, r * p.by);
        }
        c.strokeStyle = rgba(C.white, strength);
        c.lineWidth = 3.2;
        c.stroke();
      }
    } else {
      // Keep a quiet red edge and diagonal hatching between the two beats
      // and through the last approach, including over a previous blizzard.
      const progress = clamp(hz.progress),
        late = smoothstep((progress - 0.55) / 0.45);
      const base =
        smoothstep(progress / 0.11) * (renderer.reducedMotion ? 0.56 + 0.19 * late : 0.38 + 0.18 * late);
      const warning = renderer.reducedMotion ? base : base + (1 - base) * flash;
      const baseAlpha = warning * 0.18;
      circle(c, 0, 0, r * 0.945, rgba(C.red, baseAlpha * (1 + (1 - baseAlpha) * smoothstep(blur))));
      warningHalo(c, r * 0.945, 3, blur, warning);
      circle(c, 0, 0, r * 0.945, null, rgba(C.red, warning * 0.95), 3);
      if (warning > 0.05 && typeof Path2D === 'function') {
        c.save();
        c.rotate(Math.atan(0.3));
        c.scale(r, r);
        c.fillStyle = rgba(C.white, warning * 0.34);
        c.fill((warningStrips ??= blizzardStrips()));
        c.restore();
      } else if (warning > 0.05) {
        c.save();
        c.beginPath();
        c.arc(0, 0, r * 0.941, 0, TAU);
        c.clip();
        c.beginPath();
        for (let y = -r; y < r; y += r * 0.17) {
          c.moveTo(-r, y);
          c.lineTo(r, y + r * 0.6);
        }
        c.strokeStyle = rgba(C.white, warning * 0.34);
        c.lineWidth = r * 0.035;
        c.stroke();
        c.restore();
      }
    }
    c.restore();
    return;
  }
  // Released waves have one clock from contact through dissipation. Ordinary
  // hazards fade over 160ms of recoil and disappear from the view at 250ms.
  // Applying that alpha here would black out the wave before its longer-lived
  // visual-only record takes over the same ID.
  const clock = renderer.reducedMotion ? 0 : elapsed,
    spin = (clock * TAU) / (hz.kind === 'ring' ? FIRE_TURN_MS : 390);
  // Yield to a fresh disc over 180ms, starting only after the old danger
  // expires. Continue yielding after the next strike to avoid a bright pop.
  const next =
    hz.kind === 'area' &&
    spent &&
    v.hazards?.find((h) => h.kind === 'area' && h.contactAt > hz.contactAt && h.cueAt <= v.time);
  const strength = kindling
    ? kindle(elapsed)
    : next
      ? decay * (1 - 0.64 * smoothstep((v.time - Math.max(dangerEnd, next.cueAt)) / 180))
      : decay;
  const peak = 1 - smoothstep((v.time - dangerEnd) / 180);
  if (hz.kind === 'ring') {
    circle(c, 0, 0, r * 1.02, null, rgba('#ed7a27', strength * (0.045 + 0.06 * peak)), r * 0.14);
    // Outer crests bend out from the rail. Their trailing tips overlap
    // and the sparks stay on this slower layer throughout the afterglow.
    const body = rgba('#f87518', strength * 0.91),
      heart = rgba('#ffc24b', strength * 0.96);
    // Keep the radius-64 card intact. Battle crests lift to 1.173R,
    // below the canvas edge, while the jump lane stays clear.
    const scale = smoothstep((r - 64) / 64),
      shoulder = 0.017 * scale,
      core = 0.021 * scale,
      wisp = 0.01 * scale;
    // Grow only in the radial direction. The roots and both angular
    // clocks stay on the ring even on frames straddling the strike.
    let growth = renderer.reducedMotion
      ? 1
      : smoothstep((elapsed + FIRE_LEAD_MS) / (FIRE_LEAD_MS + CREST_AFTER_MS));
    const radius = (d) => r * (growth === 1 ? d : 1.02 + (d - 1.02) * growth);
    const bend = (cr, ca, rr, a) => {
      const u = radius(cr),
        v = radius(rr);
      c.quadraticCurveTo(u * Math.cos(ca), u * Math.sin(ca), v * Math.cos(a), v * Math.sin(a));
    };
    const begin = (rad, a) => {
      const d = radius(rad);
      c.beginPath();
      c.moveTo(d * Math.cos(a), d * Math.sin(a));
    };
    const finish = (colour) => {
      c.closePath();
      c.fillStyle = colour;
      c.fill();
    };
    for (let i = 0; i < FIRE_COUNT; i++) {
      // Three broad swells travel along the rim. The shoulder lifts with
      // each crest, while a slower two-cycle lean curls the pointed tip.
      const angle = (i * TAU) / FIRE_COUNT,
        wave = Math.sin(clock / 146 - 3 * angle),
        drift = Math.sin(clock / 193 - 2 * angle + 0.84);
      const flare = 1.114 + 0.026 * scale + 0.028 * wave + 0.005 * drift,
        tip = -0.42 + 0.067 * drift,
        tail = -0.62 + 0.06 * wave;
      c.save();
      c.rotate(angle + spin);
      begin(1.014, 0.081);
      bend(1.022 + shoulder, 0.023, 1.069 + 0.016 * wave + shoulder, -0.073);
      bend(1.14 + 0.036 * wave + shoulder, -0.146, 1.064 + 0.012 * wave + shoulder, -0.252);
      bend(1.064 + 0.015 * wave + shoulder, tip + 0.064, flare, tip);
      bend(1.062 + 0.011 * wave, tip + 0.03, 1.035, -0.239);
      bend(1.022 + wisp, -0.304, 1.033 + shoulder, -0.39);
      bend(1.045 + shoulder, -0.495, 1.018, tail);
      bend(1.037, -0.486, 1.004, -0.367);
      bend(0.985, -0.259, 0.998, -0.168);
      bend(1.005, -0.078, 0.99, -0.014);
      bend(1.015, -0.049, 1.022, -0.1);
      bend(1.023, -0.027, 1.014, 0.081);
      finish(body);
      begin(1.023, 0.033);
      bend(1.106 + 0.016 * wave + core, -0.109, 1.059 + 0.009 * wave + core, -0.183 + 0.018 * wave);
      bend(1.063 + 0.5 * wisp, -0.128, 1.035 + wisp, -0.144);
      bend(1.012 + wisp, -0.177, 1.024 + wisp, -0.288);
      bend(1.038 + wisp, -0.434, 1.02, -0.536);
      bend(1.019, -0.393, 1.0, -0.284);
      bend(0.995, -0.225, 1.006, -0.152);
      bend(1.015, -0.095, 1.023, 0.033);
      finish(heart);
      // The glints are short curved sparks, never separate circular beads.
      for (let k = 0; k < 2; k++) {
        const phase = clock / (510 + 60 * k) + i * 0.618 + k * 0.48,
          q = phase - Math.floor(phase),
          angle = -0.14 - 0.42 * q - 0.15 * k;
        const rr = 1.084 + 0.024 * scale + wisp + 0.044 * q + 0.01 * drift - 0.012 * k;
        c.beginPath();
        c.arc(0, 0, radius(rr), angle - 0.016 - 0.041 * (1 - q), angle);
        c.strokeStyle = rgba(k ? '#ffbc33' : '#e25317', strength * Math.sin(Math.PI * q));
        c.lineWidth = Math.max(0.95, r * (0.011 + 0.004 * wave - 0.002 * scale));
        c.stroke();
      }
      c.restore();
    }
    // A second, quicker current curls inward. Its eight wider flames
    // pass the eleven outer peaks in turn, avoiding a synchronized pulse.
    growth = renderer.reducedMotion ? 1 : kindle(elapsed);
    const innerSpin = (clock * TAU) / INNER_FIRE_TURN_MS + 0.19;
    const amber = rgba('#ff9c27', strength * 0.84),
      hot = rgba('#fff5c1', strength * 0.96);
    for (let i = 0; i < INNER_FIRE_COUNT; i++) {
      const lift = Math.sin(clock / 151 + i * 2.37),
        drift = Math.sin(clock / 184 + i * 1.77);
      const tip = -0.56 + 0.046 * drift;
      c.save();
      c.rotate((i * TAU) / INNER_FIRE_COUNT + innerSpin);
      begin(1.011, 0.048);
      bend(1.02, -0.009, 1.032 + wisp, -0.106);
      bend(1.037 + wisp, -0.185, 1.004 + 0.5 * wisp, -0.291);
      bend(1.018 + 0.5 * wisp, -0.395, 1.052 + 0.011 * lift + 0.5 * wisp, tip);
      bend(1.008, -0.421, 0.996, -0.384);
      bend(0.993, -0.511, 1.02, -0.741 + 0.024 * lift);
      bend(0.977, -0.507, 0.989, -0.314);
      bend(0.982, -0.203, 0.99 + 0.007 * lift, -0.121);
      bend(1.005, -0.166, 1.011, -0.206);
      bend(1.013, -0.089, 1.011, 0.048);
      finish(amber);
      begin(1.018, -0.042);
      bend(1.037 + wisp, -0.148, 1.001 + 0.5 * wisp, -0.25);
      bend(0.989 + 0.5 * wisp, -0.35, 1.004, -0.538 + 0.035 * drift);
      bend(0.984, -0.361, 0.997, -0.218);
      bend(1.016, -0.15, 1.018, -0.042);
      finish(hot);
      c.restore();
    }
    return;
  }
  // Saturated indigo, tapered wind ribbons make the whole disk readable.
  // Small snow grains follow that flow; contrast comes from colour, not blur.
  circle(c, 0, 0, r * 0.945, rgba('#49439f', (0.05 + 0.08 * peak) * strength));
  circle(c, 0, 0, r * 0.945, null, rgba('#38316f', strength * 0.84), 1.1 + 0.9 * peak);
  c.save();
  const burst = 0.56 + peak * (0.14 + 0.3 * Math.exp(-elapsed / 180));
  for (let i = 0; i < WIND_RIBBONS.length; i++) {
    const shape = WIND_RIBBONS[i],
      seed = shape.seed,
      a = i * 2.177963 + spin * (0.65 + seed * 0.65);
    c.save();
    c.rotate(a);
    c.scale(r, r);
    polygon(c, shape.outline, rgba('#3e348d', strength * burst * (0.72 + 0.18 * seed)));
    curvedStroke(
      c,
      shape.centre,
      rgba('#6d6ad2', strength * burst * 0.64),
      Math.max(0.8 / r, 0.0045 + seed * 0.003)
    );
    c.restore();
  }
  // Every flake fades with the same front. Material alphas are constant.
  c.globalAlpha *= strength;
  snow(renderer, clock, spin);
  c.restore();
}
