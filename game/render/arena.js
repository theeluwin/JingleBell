/** 고리와 빙판의 바탕, 눈금, 접촉으로 생기는 고리 변형을 그린다. */
import { bellFinishProfile } from '../bells.js';
import { C, TAU, circle, mixColor, phaseSurface, polygon, rgba, smoothstep, stroke } from '../paint.js';
import { CLOUD_TRANSMISSION, cloudFade, cloudTransmission } from './influence.js';
import { effectAge } from './view.js';

// A single low contour is reserved for actual damage and incoming replies.
const RESONANCE_CIRCLE = Array.from({ length: 169 }, (_, i) => {
  const a = (i * TAU) / 168;
  return [a, Math.cos(a), Math.sin(a)];
});

// Replaying a small set of paths avoids filtering a large, mostly empty
// texture whenever the player rotates. Preserve the original facet order
// between materials and keep the zoom outside the cached unit geometry.
function appendTriangle(path, a, b, c) {
  path.moveTo(a[0], a[1]);
  path.lineTo(b[0], b[1]);
  path.lineTo(c[0], c[1]);
  path.closePath();
}

function iceInlay() {
  const paths = Array.from({ length: 5 }, () => new Path2D());
  const point = (angle, rad) => [Math.cos(angle) * rad, Math.sin(angle) * rad];
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16,
      b = ((i + 1) * TAU) / 16,
      p0 = point(a, 0.945),
      p1 = point(b, 0.945),
      p2 = point((a + b) / 2, i % 2 ? 0.32 : 0.46);
    appendTriangle(paths[i % 3 === 0 ? 0 : 1], [0, 0], p0, p2);
    appendTriangle(paths[i % 2 ? 2 : 3], p0, p1, p2);
  }
  const flecks = paths[4];
  for (let i = 0; i < 13; i++) {
    const [x, y] = point(i * 2.399963, 0.34 + 0.48 * (((i * 7) % 13) / 13));
    flecks.moveTo(x - 0.003, y);
    flecks.lineTo(x, y - 0.003);
    flecks.lineTo(x + 0.003, y);
    flecks.lineTo(x, y + 0.003);
    flecks.closePath();
  }
  const colors = [
    rgba('#7295b9', 0.038),
    rgba(C.white, 0.12),
    rgba(C.white, 0.12),
    rgba('#7c9dbc', 0.026),
    rgba(C.muted, 0.2),
  ];
  return paths.map((path, i) => ({ path, color: colors[i] }));
}

let floorInlay;

// Axis directions do not change when the camera turns. Group disjoint
// segments by pen so live camera motion does not re-stroke every tick.
const radialPens = (count) => {
  const pens = [[], []];
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count;
    pens[i % 4 === 0 ? 1 : 0].push({ x: Math.cos(a), y: Math.sin(a), index: i });
  }
  return pens;
};

const SPOKES = radialPens(16),
  ENGRAVINGS = radialPens(24);

const PHASE_INLAY = Array.from({ length: 6 }, (_, i) => {
  const angle = (i * TAU) / 6 - Math.PI / 2,
    point = (d, a = 0) => [Math.cos(angle + a) * d, Math.sin(angle + a) * d];
  return [point(0.24), point(0.34, -0.08), point(0.43), point(0.34, 0.08)];
});

function radialLines(c, pens, from, to, color, width, offsets = null, r = 0) {
  c.beginPath();
  for (const { x, y, index } of pens) {
    const end = offsets ? to + r * offsets[index * 7] : to;
    c.moveTo(x * from, y * from);
    c.lineTo(x * end, y * end);
  }
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

// Opaque playfield only. Flatten previously deposited phases once in RGB
// space. The live deposit still animates over that base during a transition.
const phaseFloors = [null, C.field];

for (let phase = 1; phase <= 2; phase++) {
  const previous = parseInt(phaseFloors[phase].slice(1), 16),
    next = parseInt(phaseSurface(phase).slice(1), 16);
  let color = 0;
  for (const shift of [16, 8, 0]) {
    const a = (previous >> shift) & 255,
      b = (next >> shift) & 255;
    color |= Math.round(b + (a - b) * CLOUD_TRANSMISSION) << shift;
  }
  phaseFloors.push('#' + color.toString(16).padStart(6, '0'));
}

// Only the persistent battle canvas amortizes two extra surfaces.
// Limit uploads to a single-density display. At higher density the
// same rotation is cheaper as paths. A resize discards both layers.
export function reuseSurfaces(renderer) {
  return !renderer.supportsPaths || (!!renderer.observer && renderer.dpr <= 1);
}

export function drawArena(renderer, v) {
  const b = v.boss || {},
    horizon = renderer.horizonStrength(v);
  const stable = !b.transitioning && !b.completing && !b.completed && !b.horizonOpening;
  // Cache the rail with its floor only when nothing needs to be drawn
  // beneath the rail and there is no active deformation of the contour.
  const cache = renderer.reuseSurfaces();
  const rim = stable && cache && !v.bitSources?.length && !renderer.rimContact(v);
  const key = cache && (b.phase || 1) + ':' + horizon + ':' + v.arenaExtent + ':' + rim;
  // Sparse ornaments no longer enlarge every rotated backdrop by 95%.
  const baked =
    stable &&
    cache &&
    renderer.layers.layer('arena', key, renderer, 1.11, (ctx) => {
      const brush = Object.create(renderer);
      brush.ctx = ctx;
      brush.drawField(v);
      if (rim) brush.drawRing(v);
    });
  if (!baked) renderer.drawField(v);
  renderer.drawInfluence(v);
  renderer.drawPhaseSignature(v);
  renderer.drawSpokes(v);
  renderer.drawHorizon(v, stable);
  renderer.drawBitSources(v);
  if (!baked || !rim) renderer.drawRing(v);
}

export function drawField(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    b = v.boss || {},
    phase = b.phase || 1,
    fade = cloudFade(b);
  if (renderer.supportsPaths && c.globalAlpha === 1 && phaseFloors[phase]) {
    circle(c, 0, 0, r * 0.945, phaseFloors[phase]);
  } else {
    circle(c, 0, 0, r * 0.945, C.field);
    for (let i = 1; i < phase; i++)
      circle(c, 0, 0, r * 0.945, rgba(phaseSurface(i), 1 - CLOUD_TRANSMISSION));
  }
  if (fade > 0)
    circle(
      c,
      0,
      0,
      r * 0.945,
      rgba(phaseSurface(phase), 1 - CLOUD_TRANSMISSION / cloudTransmission(1 - fade))
    );
  // Quiet blue-white facets and a few fine frozen seams suggest ice. They
  // remain static and far below the contrast of any warning or projectile.
  // The completed green/gold wash is a persistent floor, never a new meter.
  if (renderer.supportsPaths) {
    c.save();
    c.scale(r, r);
    for (const { path, color } of (floorInlay ??= iceInlay())) {
      c.fillStyle = color;
      c.fill(path);
    }
    c.restore();
  } else {
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16,
        b = ((i + 1) * TAU) / 16,
        m = (a + b) / 2,
        inner = r * (i % 2 ? 0.32 : 0.46),
        p0 = [Math.cos(a) * r * 0.945, Math.sin(a) * r * 0.945],
        p1 = [Math.cos(b) * r * 0.945, Math.sin(b) * r * 0.945],
        p2 = [Math.cos(m) * inner, Math.sin(m) * inner];
      polygon(c, [[0, 0], p0, p2], rgba(i % 3 === 0 ? '#7295b9' : C.white, i % 3 === 0 ? 0.038 : 0.12));
      polygon(c, [p0, p1, p2], rgba(i % 2 ? C.white : '#7c9dbc', i % 2 ? 0.12 : 0.026));
    }
    for (let i = 0; i < 13; i++) {
      const a = i * 2.399963,
        rad = r * (0.34 + 0.48 * (((i * 7) % 13) / 13));
      polygon(
        c,
        [
          [Math.cos(a) * rad - r * 0.003, Math.sin(a) * rad],
          [Math.cos(a) * rad, Math.sin(a) * rad - r * 0.003],
          [Math.cos(a) * rad + r * 0.003, Math.sin(a) * rad],
          [Math.cos(a) * rad, Math.sin(a) * rad + r * 0.003],
        ],
        rgba(C.muted, 0.2)
      );
    }
  }
  for (const [a, rr, length] of [
    [-1.15, 0.79, 0.12],
    [0.95, 0.66, 0.16],
    [2.82, 0.82, 0.13],
  ]) {
    c.save();
    c.rotate(a);
    stroke(
      c,
      [
        [r * (rr - length), -r * 0.009],
        [r * (rr - length * 0.42), r * 0.004],
        [r * rr, -r * 0.013],
      ],
      rgba('#729da8', 0.13),
      0.75
    );
    stroke(
      c,
      [
        [r * (rr - length * 0.42), r * 0.004],
        [r * (rr - length * 0.21), r * 0.044],
      ],
      rgba(C.white, 0.42),
      0.8
    );
    c.restore();
  }
}

export function phaseSignatureStrength(renderer, v) {
  const b = v.boss || {};
  return b.phase >= 2
    ? 1
    : b.transitioning && b.nextPhase >= 2
      ? smoothstep(((b.transitionProgress || 0) - 0.2) / 0.6)
      : 0;
}

export function drawPhaseSignature(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    b = v.boss || {},
    amount = renderer.phaseSignatureStrength(v) * (1 - bellFinishProfile(b).completion * 0.88);
  if (amount <= 0) return;
  // A restrained inlaid star supports the lasting floor colour. Nothing is
  // painted on the warning rim, and it never counts remaining phases.
  c.save();
  c.globalAlpha = amount;
  c.rotate(-renderer.camera);
  c.beginPath();
  for (const p of PHASE_INLAY) {
    c.moveTo(p[0][0] * r, p[0][1] * r);
    for (let i = 1; i < p.length; i++) c.lineTo(p[i][0] * r, p[i][1] * r);
    c.closePath();
  }
  c.fillStyle = rgba(C.white, 0.36);
  c.fill();
  c.strokeStyle = rgba(b.phase >= 3 ? '#a6b8bf' : '#8fa991', 0.34);
  c.lineWidth = 1;
  c.stroke();
  c.restore();
}

export function drawSpokes(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    finish = bellFinishProfile(v.boss).completion;
  c.save();
  c.globalAlpha = 1 - finish * 0.82;
  radialLines(c, SPOKES[0], r * 0.47, r * 0.938, rgba(C.ink, 0.075), 0.9);
  radialLines(c, SPOKES[1], r * 0.47, r * 0.938, rgba(C.ink, 0.13), 1.15);
  for (const rad of [0.58, 0.76]) circle(c, 0, 0, r * rad, null, rgba(C.muted, 0.075), 0.8);
  c.restore();
}

export function drawRing(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  circle(c, 0, 0, r * 1.02, null, rgba(C.ring, 0.72), r * 0.14 - 2);
  // Cool silver is suggested by a pale satin band and three short
  // highlights. The fixed boundaries and uncluttered warning lane stay clear.
  circle(c, 0, 0, r * 1.066, null, rgba('#a2acb8', 0.17), r * 0.011);
  circle(c, 0, 0, r * 1.021, null, rgba('#fcfdff', 0.64), r * 0.031);
  circle(c, 0, 0, r * 0.95, null, rgba(C.ink, 0.74), 1.55);
  // The engravings belong to the vibrating rim. Keep their inner ends
  // anchored, and move their tips with the same samples as the contour.
  const offsets = (renderer.rimOffsets ??= new Float32Array(RESONANCE_CIRCLE.length - 1));
  const moving = renderer.drawResonance(v, offsets);
  if (!moving) circle(c, 0, 0, r * 1.09, null, rgba(C.ink, 0.74), 1.55);
  for (const [angle, length] of [
    [-1.82, 0.3],
    [0.35, 0.17],
    [2.4, 0.23],
  ]) {
    c.beginPath();
    c.arc(0, 0, r * 0.984, angle, angle + length);
    c.strokeStyle = rgba(C.white, 0.94);
    c.lineWidth = Math.max(0.9, r * 0.008);
    c.stroke();
    c.beginPath();
    c.arc(0, 0, r * 1.058, angle + 0.025, angle + length * 0.72);
    c.strokeStyle = rgba('#8496a6', 0.22);
    c.lineWidth = 0.8;
    c.stroke();
  }
  radialLines(
    c,
    ENGRAVINGS[0],
    r * 1.055,
    r * 1.079,
    rgba(C.ink, 0.17),
    1.2,
    moving ? offsets : null,
    r
  );
  radialLines(c, ENGRAVINGS[1], r * 1.03, r * 1.079, rgba(C.ink, 0.48), 2, moving ? offsets : null, r);
  for (const a of [0.77, 2.78, 4.91]) {
    c.save();
    c.rotate(a);
    const tip = 1.082 + (moving ? offsets[Math.round((a * offsets.length) / TAU)] : 0);
    stroke(
      c,
      [
        [r * 0.957, 0],
        [r * tip, 0],
      ],
      rgba(C.ink, 0.5),
      2
    );
    c.restore();
  }
}

export function rimContact(renderer, v) {
  // The fork answers a parry locally. Only actual damage and an incoming
  // boss reply disturb the rail. A later parry also settles an old reply.
  let contact;
  for (const e of v.effects || []) {
    if (
      e.type !== 'bossReturn' &&
      e.type !== 'parry' &&
      e.type !== 'holdSuccess' &&
      !(e.type === 'hurt' && e.damage !== false)
    )
      continue;
    if ((!contact || e.time >= contact.time) && effectAge(v, e) >= 0) contact = e;
  }
  if (!contact || contact.type === 'parry' || contact.type === 'holdSuccess') return false;
  const reply = contact.type === 'bossReturn',
    q = effectAge(v, contact) / (reply ? 720 : 640);
  return q < 1 ? { contact, reply, q } : null;
}

export function drawResonance(renderer, v, offsets) {
  const response = renderer.rimContact(v);
  if (!response) return false;
  const { contact, reply, q } = response;
  const c = renderer.ctx,
    r = renderer.r,
    power = (1 - q) ** 1.35 * (reply ? 0.78 : 1),
    amplitude = renderer.reducedMotion ? 0 : 0.008 * power;
  const centre = ((((contact.playerAngle ?? contact.angle ?? Math.PI / 2) + TAU * q) % TAU) + TAU) % TAU;
  c.save();
  c.globalAlpha *= 0.74 + 0.26 * power;
  c.beginPath();
  for (let i = 0; i < RESONANCE_CIRCLE.length; i++) {
    const [a, ca, sa] = RESONANCE_CIRCLE[i],
      distance = Math.abs(a - centre),
      d = Math.min(distance, TAU - distance);
    const displacement = amplitude
      ? amplitude * Math.cos(d * 6) * (0.22 + 0.78 * Math.exp(-((d / 0.81) ** 2)))
      : 0;
    if (offsets && i < offsets.length) offsets[i] = displacement;
    const radius = r * (1.09 + displacement);
    if (i) c.lineTo(ca * radius, sa * radius);
    else c.moveTo(ca * radius, sa * radius);
  }
  c.strokeStyle = mixColor(C.ink, reply ? '#94717c' : '#865d6c', power);
  c.lineWidth = 1.55 + power * 0.7;
  c.stroke();
  c.restore();
  return true;
}
