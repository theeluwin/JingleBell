// Derive Canvas and little-endian pixel values from the same authored colors.
import scene from '../generated/scene.js';
import { rgba } from '../paint.js';

const { ornaments, light, tree, palette } = scene;
const value = (hex) => Number.parseInt(hex.slice(1), 16);
function packed(hex, alpha = 255) {
  const rgb = value(hex);
  return ((alpha << 24) | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0;
}

function glass(style) {
  return {
    ...style,
    seam: rgba(style.seam, style.seamAlpha),
    pixels: {
      body: packed(style.body, Math.round(style.alpha * 255)),
      seam: packed(style.pixelSeam, style.pixelSeamAlpha),
      outline: packed(style.outline, style.pixelOutlineAlpha),
    },
  };
}

const plain = glass(ornaments.glass),
  active = glass(ornaments.selectedGlass);
export const glassStyle = (selected) => (selected ? active : plain);
export const pixelMetalOutline = packed(ornaments.metalOutline);
export const pixelWire = packed(tree.garland.wireColor);
export const pixelBackground = packed(palette.bg);
export const lockFill = rgba(ornaments.lockFill, ornaments.lockAlpha);
export const lamp = light.lamp;
export function lampAlpha(time, reducedMotion, seed) {
  return reducedMotion
    ? lamp.reducedAlpha
    : lamp.alpha + lamp.amplitude * Math.sin(time / lamp.msPerRadian + seed);
}
