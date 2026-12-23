// The last combat frame stays on the main canvas. Only this transparent
// layer has a clock, so a fatal hit cannot consume another note or pickup.
import { clamp, smoothstep, circle, polygon, stroke, rgba, TAU } from './paint.js';

export const DEFEAT_MS = 920,
  REDUCED_DEFEAT_MS = 320;
const red = '#bc2942',
  rim = '#e74552',
  light = '#fff4dc';
// Cut the tines of the in-game fork at different heights. Every fracture
// edge has its complement on the base, including the small central chip.
const parts = [
  [
    [-0.53, -1.38],
    [-0.27, -1.38],
    [-0.27, -0.66],
    [-0.39, -0.56],
    [-0.53, -0.7],
  ],
  [
    [0.53, -1.38],
    [0.27, -1.38],
    [0.27, -0.38],
    [0.42, -0.51],
    [0.53, -0.43],
  ],
  [
    [-0.53, -0.7],
    [-0.39, -0.56],
    [-0.27, -0.66],
    [-0.27, -0.06],
    [-0.16, 0.12],
    [0.16, 0.12],
    [0.27, -0.06],
    [0.27, -0.38],
    [0.42, -0.51],
    [0.53, -0.43],
    [0.53, 0.04],
    [0.35, 0.33],
    [0.13, 0.42],
    [0.13, 0.51],
    [0.02, 0.45],
    [-0.13, 0.57],
    [-0.13, 0.42],
    [-0.35, 0.33],
    [-0.53, 0.04],
  ],
  [
    [-0.13, 0.57],
    [0.02, 0.45],
    [0.13, 0.51],
    [0.13, 0.84],
    [-0.13, 0.84],
  ],
];
const scatter = [
  [-2.78, -2.6, -2.1],
  [2.43, -2.18, 2.45],
  [0.54, -0.37, 0.62],
  [-0.73, 1.27, -1.38],
];
const flecks = Array.from({ length: 16 }, (_, i) => {
  const angle = (TAU * i) / 16 + 0.14 * Math.sin(i * 13);
  return { x: Math.cos(angle), y: Math.sin(angle), length: 1.48 + ((i * 7) % 10) * 0.34, angle };
});
export function drawDefeat(c, frame, player, progress, reduced = false) {
  const { cx, cy, r, camera, w, h } = frame,
    angle = player.angle + camera,
    rad = r * player.radius;
  const x = cx + Math.cos(angle) * rad,
    y = cy + Math.sin(angle) * rad;
  const t = clamp(progress),
    size = Math.max(9.4, r * 0.078),
    alpha = 1 - smoothstep((t - 0.46) / 0.54);
  const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  const wave = reduced ? size * 2.5 : size * 0.52 + (reach + size) * (1 - (1 - t) ** 1.65);
  c.save();
  c.translate(x, y);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  // A single outward-moving crest with a narrow warm highlight and a
  // translucent inner skirt, leaving the frozen projectiles visible.
  const width = Math.min(wave * 0.7, size * (0.65 + 1.76 * t));
  const halo = c.createRadialGradient(0, 0, wave - width, 0, 0, wave);
  halo.addColorStop(0, 'rgba(195,38,63,0)');
  halo.addColorStop(0.78, rgba(rim, 0.16 * alpha));
  halo.addColorStop(1, rgba(rim, 0.45 * alpha));
  circle(c, 0, 0, wave, halo, rgba(red, 0.86 * alpha), Math.max(1.7, size * 0.28) * alpha + 0.25);
  circle(c, 0, 0, wave - size * 0.17, null, rgba(light, 0.97 * alpha), Math.max(1, size * 0.09));
  c.rotate(angle - Math.PI / 2);
  c.scale(size, size);
  const q = reduced ? 0.19 : 1 - (1 - clamp((t - 0.04) / 0.9)) ** 2;
  c.globalAlpha = 1 - smoothstep((t - 0.38) / 0.45);
  if (!reduced)
    for (const { x: dx, y: dy, length, angle: a } of flecks) {
      const u = q * length,
        tail = u - Math.min(u, 0.37) * (1 - q);
      stroke(
        c,
        [
          [dx * tail, dy * tail],
          [dx * u, dy * u],
        ],
        Math.cos(a * 5) < 0 ? rim : light,
        0.072
      );
    }
  const fold = smoothstep(player.hideProgress || 0);
  for (let i = 0; i < parts.length; i++) {
    const [dx, dy, spin] = scatter[i];
    c.save();
    c.translate(dx * q, dy * q + (reduced ? 0 : q * q * 1.35));
    c.rotate(spin * q);
    c.scale(1 - 0.18 * fold, 1 - 0.78 * fold);
    polygon(c, parts[i], t < 0.09 ? '#96283c' : '#462433', light, 0.046);
    stroke(c, parts[i].slice(i < 2 ? 2 : 0, i < 2 ? 5 : 3), '#ff7564', 0.067);
    c.restore();
  }
  c.restore();
}

export class DefeatScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.active = false;
  }
  start(frame, player, reduced) {
    this.active = true;
    this.player = player;
    this.reduced = reduced;
    this.elapsed = 0;
    this.duration = reduced ? REDUCED_DEFEAT_MS : DEFEAT_MS;
    this.canvas.hidden = false;
    this.paint(frame);
  }
  paint(frame) {
    const { canvas } = this,
      w = Math.round(frame.w * frame.dpr),
      h = Math.round(frame.h * frame.dpr);
    if (w !== canvas.width) canvas.width = w;
    if (h !== canvas.height) canvas.height = h;
    const c = canvas.getContext('2d');
    c.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
    c.clearRect(0, 0, frame.w, frame.h);
    drawDefeat(c, frame, this.player, this.elapsed / this.duration, this.reduced);
  }
  advance(frame, dt) {
    if (!this.active) return false;
    this.elapsed += dt;
    if (this.elapsed >= this.duration) {
      this.clear();
      return true;
    }
    this.paint(frame);
    return false;
  }
  clear() {
    if (!this.active) return;
    this.canvas.hidden = true;
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.active = false;
    this.player = null;
  }
}
