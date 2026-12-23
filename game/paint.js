// Shared Canvas palette and primitives. Coordinates are in CSS pixels.
import scene from './generated/scene.js';
export const TAU = Math.PI * 2;
export const C = scene.palette;
// The last entry covers any additional phases.
function phaseColors(phase) {
  const index = Number.isInteger(phase) && phase > 0 ? phase - 1 : 0;
  return scene.phases[Math.min(index, scene.phases.length - 1)];
}
export const phaseSurface = (phase) => phaseColors(phase).surface;
export const phaseEdge = (phase) => phaseColors(phase).edge;
export const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(n) ? n : a));
export const smoothstep = (n) => {
  const q = clamp(n);
  return q * q * (3 - 2 * q);
};
// Cache only stable input pigments. Animated opacity stays continuous.
const pigments = new Map();
function pigment(hex) {
  let color = pigments.get(hex);
  if (color === undefined) {
    const n = parseInt(hex.slice(1), 16);
    color = { n, prefix: `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},` };
    if (pigments.size < 256) pigments.set(hex, color);
  }
  return color;
}
export const rgba = (hex, a) => pigment(hex).prefix + clamp(a) + ')';
export function mixColor(a, b, t) {
  const l = pigment(a).n,
    r = pigment(b).n,
    q = clamp(t),
    p = 1 - q;
  const red = Math.round(((l >> 16) & 255) * p + ((r >> 16) & 255) * q);
  const green = Math.round(((l >> 8) & 255) * p + ((r >> 8) & 255) * q);
  const blue = Math.round((l & 255) * p + (r & 255) * q);
  return `rgb(${red},${green},${blue})`;
}
export const polygon = (ctx, points, fill, line, width = 1) => {
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i) ctx.lineTo(p[0], p[1]);
    else ctx.moveTo(p[0], p[1]);
  }
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = width;
    ctx.stroke();
  }
};
export const circle = (ctx, x, y, r, fill, line, width = 1) => {
  if (r <= 0) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = width;
    ctx.stroke();
  }
};
export const stroke = (ctx, points, color, width = 1) => {
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i) ctx.lineTo(p[0], p[1]);
    else ctx.moveTo(p[0], p[1]);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
};
export const curvedStroke = (c, points, color, width = 1) => {
  if (points.length < 2) return;
  c.beginPath();
  c.moveTo(...points[0]);
  for (let i = 1; i < points.length - 1; i++)
    c.quadraticCurveTo(
      ...points[i],
      (points[i][0] + points[i + 1][0]) / 2,
      (points[i][1] + points[i + 1][1]) / 2
    );
  c.lineTo(...points[points.length - 1]);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
};
export const ellipse = (c, x, y, rx, ry, fill, line, width = 1) => {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, TAU);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (line) {
    c.strokeStyle = line;
    c.lineWidth = width;
    c.stroke();
  }
};
// Append a closed star to the current path, so a group sharing the same
// material can be filled and stroked as a unit.
export const starPath = (c, x, y, size) => {
  const d = size * 0.3 * Math.SQRT1_2;
  c.moveTo(x + size, y);
  c.lineTo(x + d, y + d);
  c.lineTo(x, y + size);
  c.lineTo(x - d, y + d);
  c.lineTo(x - size, y);
  c.lineTo(x - d, y - d);
  c.lineTo(x, y - size);
  c.lineTo(x + d, y - d);
  c.closePath();
};
export const star = (c, x, y, size, color, line) => {
  c.beginPath();
  starPath(c, x, y, size);
  c.fillStyle = color;
  c.fill();
  if (line) {
    c.strokeStyle = line;
    c.lineWidth = 1;
    c.stroke();
  }
};
