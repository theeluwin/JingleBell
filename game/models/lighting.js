import { clamp } from './geometry.js';
// Both the battle mesh and tree portrait use view-space normals (+z toward
// the viewer). Keep the same key light and metal highlight across cameras.
function channel(value, intensity, highlight, whiteMix) {
  const lit = clamp(value * intensity + highlight, 0, 255);
  return Math.round(lit + (255 - lit) * whiteMix);
}
export function surfaceRGB(rgb, nx, ny, nz, flash, ready, reflection = 0) {
  const light = Math.max(0, nx * -0.43 + ny * 0.69 + nz * 0.58),
    spec = Math.max(0, nx * -0.18 + ny * 0.4 + nz * 0.9) ** 18;
  const intensity = 0.53 + light * 0.56,
    whiteMix = clamp(ready) * 0.5,
    highlight = spec * 58 + flash * 55 + reflection;
  return (
    (channel(rgb[0], intensity, highlight, whiteMix) << 16) |
    (channel(rgb[1], intensity, highlight, whiteMix) << 8) |
    channel(rgb[2], intensity, spec * 44 + flash * 55 + reflection, whiteMix)
  );
}
// A small, bounded cache for exact 8-bit colours. Hits reuse the CSS string
// across parts and frames. A collision merely replaces that one entry.
const rgbCodes = new Int32Array(4096).fill(-1),
  cssColors = new Array(4096);
export function colorCSS(code) {
  const key = Math.imul(code, 0x9e3779b1) >>> 20;
  if (rgbCodes[key] !== code) {
    rgbCodes[key] = code;
    cssColors[key] = 'rgb(' + (code >> 16) + ',' + ((code >> 8) & 255) + ',' + (code & 255) + ')';
  }
  return cssColors[key];
}
export function bellSurfaceColor(rgb, n, flash = 0, ready = 0) {
  return colorCSS(surfaceRGB(rgb, n[0], n[1], n[2], flash, ready));
}
// The stage camera looks almost straight at a hanging bell. Its broad
// vertical facets can miss the higher battle light. Reflect a nearby strip
// light and a small right rim off the polished surfaces only. Half vectors
// are in view space, so the highlights move across facets as the tree turns.
export function bellPortraitRGB(rgb, nx, ny, nz, polished) {
  let reflection = 0;
  if (polished && nz > 0) {
    const key = Math.max(0, 1 - 9 * (nx + 0.235) ** 2 - 5.4 * (ny - 0.13) ** 2);
    const rim = Math.max(0, 1 - 23 * (nx - 0.82) ** 2 - 4.8 * (ny - 0.12) ** 2);
    reflection = (key * key * 98 + rim * rim * 48) * Math.min(1, nz * 2);
  }
  return surfaceRGB(rgb, nx, ny, nz, 0, 0, reflection);
}
export function bellPortraitColor(rgb, nx, ny, nz, polished) {
  return colorCSS(bellPortraitRGB(rgb, nx, ny, nz, polished));
}
