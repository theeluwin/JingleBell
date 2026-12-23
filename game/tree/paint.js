// Vector fallback, projected ground shadow, lamps and lock overlays.
import { appendSolidTriangle } from '../bells.js';
import scene from '../generated/scene.js';
import { TAU, rgba } from '../paint.js';
import { glassStyle, lamp, lockFill } from './materials.js';
import { rgb } from './math.js';

const { shadow } = scene.light;
const shadowCenter = rgba(shadow.center, shadow.centerAlpha);
const shadowEdge = rgba(shadow.edge, shadow.edgeAlpha);
const shadowClear = rgba(shadow.edge, 0);
const glowPrefix = 'rgba(' + lamp.glowRGB.join(',') + ',';
function path(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
}
export function drawGround(ctx, camera) {
  const center = camera.project([0, 0, 0]),
    px = camera.project([shadow.radius, 0, 0]),
    pz = camera.project([0, 0, shadow.radius]);
  if (center.z < 0.2) return;
  ctx.save();
  ctx.transform(px.x - center.x, px.y - center.y, pz.x - center.x, pz.y - center.y, center.x, center.y);
  const gradient = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
  gradient.addColorStop(0, shadowCenter);
  gradient.addColorStop(0.45, shadowEdge);
  gradient.addColorStop(1, shadowClear);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, TAU);
  ctx.fill();
  ctx.restore();
}
export function paint(ctx, c) {
  if (c.kind === 'face') {
    ctx.globalAlpha = c.alpha;
    if (c.glass) {
      path(ctx, c.points);
      ctx.lineWidth = 0.55;
      ctx.strokeStyle = glassStyle(c.selected).seam;
      ctx.stroke();
    } else {
      const [a, b, d] = c.points;
      ctx.beginPath();
      appendSolidTriangle(ctx, a.x, a.y, b.x, b.y, d.x, d.y);
    }
    ctx.fillStyle = c.color;
    ctx.fill();
    return;
  }
  ctx.globalAlpha = 1;
  if (c.kind === 'line') {
    ctx.globalAlpha = c.alpha ?? 1;
    ctx.beginPath();
    ctx.moveTo(c.points[0].x, c.points[0].y);
    ctx.lineTo(c.points[1].x, c.points[1].y);
    ctx.strokeStyle = c.color;
    ctx.lineWidth = c.width;
    ctx.lineJoin = 'round';
    ctx.stroke();
    return;
  }
  if (c.kind === 'light') {
    const p = c.point,
      g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, c.radius * lamp.glowScale);
    g.addColorStop(0, glowPrefix + c.alpha + ')');
    g.addColorStop(1, glowPrefix + '0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, c.radius * lamp.glowScale, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgb(c.color);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, c.radius * lamp.coreScale), 0, TAU);
    ctx.fill();
    return;
  }
  if (c.kind === 'lock') {
    const { x, y } = c.point,
      r = c.radius;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = lockFill;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = scene.ornaments.lockOutline;
    ctx.lineWidth = c.selected ? 1.55 : 1.3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.roundRect(-r * 0.39, -r * 0.02, r * 0.78, r * 0.57, r * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.24, -r * 0.02);
    ctx.lineTo(-r * 0.24, -r * 0.25);
    ctx.arc(0, -r * 0.25, r * 0.24, Math.PI, 0);
    ctx.lineTo(r * 0.24, -r * 0.02);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, r * 0.19);
    ctx.lineTo(0, r * 0.3);
    ctx.stroke();
    ctx.restore();
  }
}
