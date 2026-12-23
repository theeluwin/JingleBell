import physics from './generated/physics.js';
import { clamp, smoothstep, starPath } from './paint.js';

// The changing filaments never move the contact line. Each arm is a
// *segment*, so an arm opposite the player is not projected through the bell.
export const ELECTRIC_REACH = physics.electric.reach;
export const ELECTRIC_HALF_WIDTH = physics.electric.halfWidth;
export function contactedElectricArm(angles, playerAngle, playerRadius, hitRadius) {
  const reach = hitRadius + ELECTRIC_HALF_WIDTH;
  for (let i = 0; i < angles.length; i++) {
    const arm = angles[i];
    const delta = playerAngle - arm,
      along = playerRadius * Math.cos(delta),
      across = playerRadius * Math.sin(delta);
    const beyond = along < 0 ? along : Math.max(0, along - ELECTRIC_REACH);
    if (beyond * beyond + across * across <= reach * reach + 1e-10) return i;
  }
  return -1;
}
export function touchesElectricField(angles, playerAngle, playerRadius, hitRadius) {
  return contactedElectricArm(angles, playerAngle, playerRadius, hitRadius) >= 0;
}

export const FIELD_BLUE = '#167fd9',
  FIELD_CORE = '#ecffff',
  FIELD_HALO = '#2ebeff';
// Compact bolt on the staff, including when the note & spell share a beat.
export function drawElectricGlyph(c, size) {
  c.beginPath();
  c.moveTo(size * 0.22, -size * 1.4);
  c.lineTo(size * 0.98, -size * 1.4);
  c.lineTo(size * 0.2, -size * 0.19);
  c.lineTo(size * 0.94, -size * 0.19);
  c.lineTo(-size * 0.66, size * 1.4);
  c.lineTo(-size * 0.21, size * 0.19);
  c.lineTo(-size * 0.97, size * 0.19);
  c.closePath();
  c.lineJoin = 'round';
  c.fillStyle = FIELD_CORE;
  c.fill();
  c.strokeStyle = FIELD_BLUE;
  c.lineWidth = Math.max(0.68, size * 0.2);
  c.stroke();
}

// One uninterrupted path, painted three times. The translucent spread costs
// one stroke for the whole field and needs no blur or offscreen texture.
function glow(c, width, alpha) {
  c.globalAlpha = alpha * 0.19;
  c.strokeStyle = FIELD_HALO;
  c.lineWidth = width * 2.3;
  c.stroke();
  c.globalAlpha = alpha * 0.88;
  c.strokeStyle = FIELD_BLUE;
  c.lineWidth = width;
  c.stroke();
  c.globalAlpha = alpha;
  c.strokeStyle = FIELD_CORE;
  c.lineWidth = width * 0.42;
  c.stroke();
}

// Each spark is one section of the final arc. Keep a fixed kink at each
// joint and move only its tip slightly, with unrelated phases. A travelling
// sine along the whole spoke made the fixed boundary look like a wave.
const SECTIONS = 6,
  SPAN = ELECTRIC_REACH / SECTIONS;
function wire(arm, small) {
  const steps = small ? 3 : 5,
    points = [];
  let n = 1853 + arm * 573;
  const rand = () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
  for (let j = 0; j <= SECTIONS * steps; j++) {
    const end = j % steps === 0;
    const x = (j + (end ? 0 : (rand() - 0.5) * 0.66)) / steps;
    // At jump, standing and hiding radii, constrain the luminous centre
    // of the wire to the existing collision half-width.
    const scale =
      j === 0 || j === SECTIONS * steps
        ? 0
        : x * SPAN >= 0.62
          ? ELECTRIC_HALF_WIDTH
          : small
            ? 0.062
            : 0.045;
    points.push({
      x: x * SPAN,
      kink: scale * (rand() - 0.5) * 1.14,
      phase: rand() * 6.28,
      speed: 0.019 + rand() * 0.014,
      edge: scale * (0.18 + rand() * 0.13),
    });
  }
  return { steps, points };
}
const arms = [0, 1, 2, 3],
  arcs = arms.map((i) => wire(i, false)),
  cardArcs = arms.map((i) => wire(i, true));
const offset = (p, t) => (p.edge ? p.kink + p.edge * Math.sin(p.phase + t * p.speed) : 0);

function mainLine(c, shape, r, t, gap) {
  const { steps, points } = shape;
  c.moveTo(0, 0);
  for (let j = 1; j < points.length; j++) {
    const p = points[j],
      u = j % steps;
    // Shrinking gaps make the tell meet the live arc at exactly t = 0.
    if (gap && u === 1 && j > 1) {
      const prev = points[j - 1];
      c.moveTo((prev.x + gap * SPAN) * r, offset(prev, t) * r);
    }
    const dx = gap && j > steps && u ? gap * ((1 + Math.floor(j / steps)) * SPAN - p.x) : 0;
    c.lineTo((p.x + dx) * r, offset(p, t) * r);
  }
}

// Two faint, short offshoots near the bell. Both begin on an existing
// joint, and neither reaches the playable rail.
function branches(c, shape, r, t, arm, gap) {
  for (let i = 0; i < 2; i++) {
    const p = shape.points[(2 + i) * shape.steps + 1];
    const x = (p.x + gap * ((3 + i) * SPAN - p.x)) * r,
      y = offset(p, t) * r;
    const u = 0.74 + 0.13 * Math.sin(t * 0.018 + arm + 3.1 * i);
    const dx = r * u * 0.104,
      dy = (i === arm % 2 ? 1 : -1) * r * (0.018 + u * 0.042);
    c.moveTo(x, y);
    c.lineTo(x + dx * 0.37, y + dy * 0.66);
    c.lineTo(x + dx * 0.55, y + dy * 0.47);
    c.lineTo(x + dx, y + dy);
  }
}

export function drawElectricField(renderer, hz, time = 0) {
  const { ctx: c, r, reducedMotion } = renderer,
    angles = hz.angles;
  if (!angles?.length || hz.phase === 'finished' || hz.visualAlpha <= 0) return;
  const tell = hz.phase === 'tell',
    off = hz.phase === 'recoil' || hz.visualOnly;
  const charge = tell ? smoothstep(hz.progress) : 1,
    gap = tell ? 0.58 * (1 - charge) : 0;
  const t = reducedMotion ? 0 : time - (hz.contactAt ?? 0),
    small = r < 92,
    bank = small ? cardArcs : arcs;
  const width = Math.max(1.83, r * 0.0145) * (0.72 + 0.28 * charge);
  const alpha = c.globalAlpha * clamp(hz.visualAlpha ?? 1) * (off ? 0.52 : 0.7 + 0.3 * charge);
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  if (!small && charge > 0.7) {
    c.beginPath();
    for (let i = 0; i < angles.length; i++) {
      const slot = hz.fieldSlots?.[i] ?? i;
      c.save();
      c.rotate(angles[i]);
      branches(c, bank[slot], r, t, slot, gap);
      c.restore();
    }
    c.globalAlpha = alpha * 0.52 * smoothstep((charge - 0.7) / 0.3);
    c.lineWidth = width * 0.42;
    c.strokeStyle = FIELD_BLUE;
    c.stroke();
  }
  c.beginPath();
  for (let i = 0; i < angles.length; i++) {
    c.save();
    c.rotate(angles[i]);
    mainLine(c, bank[hz.fieldSlots?.[i] ?? i], r, t, gap);
    c.restore();
  }
  glow(c, width, alpha);
  if (!off) {
    c.beginPath();
    const reach = r * ELECTRIC_REACH,
      size = Math.max(2.15, r * (0.016 + 0.01 * charge));
    for (const a of angles) starPath(c, reach * Math.cos(a), reach * Math.sin(a), size);
    c.fillStyle = FIELD_CORE;
    c.fill();
    c.strokeStyle = FIELD_BLUE;
    c.globalAlpha = alpha * 0.65;
    c.lineWidth = Math.max(0.76, r * 0.0046);
    c.stroke();
  }
  c.restore();
}

// Two narrow, bowed arcs share the glow of the boundary. They hug the
// outline of the fork without filling the gap between the tines.
export function drawElectricShock(renderer, x, y, time, remaining, hide = 0) {
  const { ctx: c, r, reducedMotion } = renderer;
  const size = Math.max(9.4, r * 0.078),
    height = size * (1 - 0.38 * clamp(hide));
  const t = reducedMotion ? 0 : time;
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  for (let arm = 0; arm < 2; arm++) {
    const side = arm ? 1 : -1;
    for (let j = 0; j <= 12; j++) {
      const q = j / 6 - 1;
      const bend = 0.065 * Math.sin(j * 2.87 + arm * 4) + 0.054 * Math.sin(j * 1.7 - t * 0.025 + arm);
      const xx = x + side * size * (0.67 + 0.63 * (1 - q * q) + bend);
      const yy = y + height * (-0.31 + 1.31 * q);
      if (!j) c.moveTo(xx, yy);
      else c.lineTo(xx, yy);
    }
  }
  glow(c, Math.max(1.65, r * 0.0105), c.globalAlpha * clamp(remaining * 7));
  c.restore();
}
