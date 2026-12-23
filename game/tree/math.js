// Geometry, interpolation and deterministic variation shared by tree modules.
import { clamp } from '../paint.js';
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a) => {
  const n = Math.hypot(...a) || 1;
  return a.map((v) => v / n);
};
export const rgb = (a) => `rgb(${a.map((x) => Math.round(clamp(x, 0, 255))).join(',')})`;
export const rand = (n) => {
  const s = Math.sin(n * 91.193 + 17.517) * 47113.397;
  return s - Math.floor(s);
};
