// Canvas and small software-rasterized bells use the same projected geometry.
import { paintDenseBell } from '../bell-raster.js';
import { colorCSS } from './lighting.js';
import {
  CAMERA_CX,
  CAMERA_CY,
  CAMERA_SX,
  CAMERA_SY,
  DEPTH_BUCKETS,
  GRID,
  shadePart,
} from './projection.js';

export function appendSolidTriangle(ctx, ax, ay, bx, by, cx, cy) {
  // Incenter expansion seals subpixel seams. The true silhouette remains
  // on the unexpanded projected edges.
  const abx = bx - ax,
    aby = by - ay,
    acx = cx - ax,
    acy = cy - ay;
  const ab = Math.sqrt(abx * abx + aby * aby),
    ac = Math.sqrt(acx * acx + acy * acy);
  const bcx = cx - bx,
    bcy = cy - by,
    bc = Math.sqrt(bcx * bcx + bcy * bcy);
  const per = ab + ac + bc || 1,
    x = (bc * ax + ac * bx + ab * cx) / per,
    y = (bc * ay + ac * by + ab * cy) / per;
  const grow = Math.min(
    (0.25 * per) / Math.max(1e-8, Math.abs(abx * acy - aby * acx)),
    0.75 / Math.max(1, ab, ac, bc)
  );
  ctx.moveTo(ax + grow * (ax - x), ay + grow * (ay - y));
  ctx.lineTo(bx + grow * (bx - x), by + grow * (by - y));
  ctx.lineTo(cx + grow * (cx - x), cy + grow * (cy - y));
  ctx.closePath();
}
function appendTriangle(ctx, f, flat) {
  if (flat) {
    ctx.moveTo(f.ax, f.ay);
    ctx.lineTo(f.bx, f.by);
    ctx.lineTo(f.cx, f.cy);
    ctx.closePath();
  } else appendSolidTriangle(ctx, f.ax, f.ay, f.bx, f.by, f.cx, f.cy);
}
function appendOutline(ctx, f) {
  for (let j = 0; j < f.used; j += 4) {
    ctx.moveTo(f.edges[j], f.edges[j + 1]);
    ctx.lineTo(f.edges[j + 2], f.edges[j + 3]);
  }
}
function paintSingle(ctx, f, outlineColor, outlineWidth, opacity, uncleared) {
  ctx.beginPath();
  appendTriangle(ctx, f, uncleared);
  ctx.fillStyle = colorCSS(f.code);
  if (uncleared) ctx.globalAlpha = opacity * 0.23;
  ctx.fill();
  if (uncleared) {
    ctx.strokeStyle = colorCSS(f.code);
    ctx.lineWidth = 0.45;
    ctx.stroke();
    ctx.globalAlpha = opacity * 0.6;
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineWidth;
  }
  if (f.used) {
    ctx.beginPath();
    appendOutline(ctx, f);
    ctx.stroke();
  }
}
function cell(value, step) {
  return Math.min(GRID - 1, Math.max(0, Math.floor(value * step + GRID / 2)));
}
function paintBellMesh(ctx, list, unit, outlineColor, outlineWidth, opacity, uncleared) {
  const transform = ctx.getTransform?.();
  // Preview applies separate alpha to every edge. On targets without a
  // measurable pixel transform, preserve strict painter order as well.
  if (uncleared || !transform || !Number.isFinite(transform.a)) {
    for (let i = 0; i < DEPTH_BUCKETS; i++)
      for (let f = list.depth[i]; f; f = f.next)
        paintSingle(ctx, f, outlineColor, outlineWidth, opacity, uncleared);
    return;
  }
  const { a, b, c, d } = transform,
    det = Math.abs(a * d - b * c);
  const padding =
    Math.max(0.75, outlineWidth * 0.5) +
    Math.max(Math.abs(d) + Math.abs(c), Math.abs(b) + Math.abs(a)) / (det || 1e-6);
  const { grid, layers, batches } = list,
    step = GRID / (3.2 * unit);
  grid.fill(0);
  let total = 0;
  // Disjoint bounding boxes can be drawn together without moving any edge
  // through a nearer face. Include the AA footprint in inverse device pixels.
  for (let i = 0; i < DEPTH_BUCKETS; i++)
    for (let f = list.depth[i]; f; f = f.next) {
      const left = cell(Math.min(f.ax, f.bx, f.cx) - padding, step),
        right = cell(Math.max(f.ax, f.bx, f.cx) + padding, step);
      const top = cell(Math.min(f.ay, f.by, f.cy) - padding, step) * GRID,
        bottom = cell(Math.max(f.ay, f.by, f.cy) + padding, step) * GRID;
      let layer = 0;
      for (let row = top; row <= bottom; row += GRID)
        for (let j = row + left; j <= row + right; j++) layer = Math.max(layer, grid[j]);
      for (let row = top; row <= bottom; row += GRID) grid.fill(layer + 1, row + left, row + right + 1);
      f.peer = layers[layer];
      layers[layer] = f;
      total = Math.max(total, layer + 1);
    }
  for (let layer = 0; layer < total; layer++) {
    let count = 0,
      hasEdges = false;
    for (let f = layers[layer]; f; f = f.peer) {
      let j = 0;
      while (j < count && batches[j].code !== f.code) j++;
      if (j === count) {
        count++;
        f.next = null;
      } else f.next = batches[j];
      batches[j] = f;
      if (f.used) hasEdges = true;
    }
    for (let j = 0; j < count; j++) {
      ctx.beginPath();
      for (let f = batches[j]; f; f = f.next) appendTriangle(ctx, f, false);
      ctx.fillStyle = colorCSS(batches[j].code);
      ctx.fill();
    }
    if (hasEdges) {
      ctx.beginPath();
      for (let f = layers[layer]; f; f = f.peer) appendOutline(ctx, f);
      ctx.stroke();
    }
    layers[layer] = null;
  }
}
// One pose texture per live canvas, at device resolution or higher. Keep
// physics, squash, motion of the hinge and return cues on the live clock.
const POSE_PIXELS = 1024,
  MAX_DRIFT = 0.5;
function canReuse(cache, list, ctx, unit) {
  const from = cache.hinge,
    to = list.parts[0].pose,
    delta = to.swing - from.swing,
    scale = unit / cache.unit;
  if (Math.abs(delta) > 0.024 || Math.abs(to.twist - from.twist) > 0.016 || Math.abs(scale - 1) > 0.025)
    return false;
  const cos = Math.cos(delta) * scale,
    sin = -Math.sin(delta) * scale;
  // Projection has negative screen Y. Use the projected pivot at local
  // height 1.06 to follow the live swing, then check the residual of every
  // vertex, including independent clappers, pendants and the second bell.
  const x0 = cache.x0,
    y0 = cache.y0;
  const x =
    unit * (to.x * CAMERA_CY + ((to.y + 1.06 * to.scale) * CAMERA_SX + to.z * CAMERA_CX) * CAMERA_SY);
  const y = -unit * ((to.y + 1.06 * to.scale) * CAMERA_CX - to.z * CAMERA_SX);
  const tx = x - cos * x0 + sin * y0,
    ty = y - sin * x0 - cos * y0;
  let k = 0;
  for (let i = 0; i < list.nparts; i++) {
    const points = list.parts[i].points;
    for (let j = 0; j < points.length; j += 3) {
      const u = cache.xy[k++],
        v = cache.xy[k++];
      const dx = cos * u - sin * v + tx - points[j],
        dy = sin * u + cos * v + ty - points[j + 1];
      if (dx * dx + dy * dy > MAX_DRIFT * MAX_DRIFT) return false;
    }
  }
  ctx.transform(cos, sin, -sin, cos, tx, ty);
  return true;
}
function poseTexture(ctx, list, type, unit, flash, ready, outlineWidth) {
  const m = ctx.getTransform?.();
  if (
    !m ||
    !Number.isFinite(m.a) ||
    typeof ctx.drawImage !== 'function' ||
    typeof ctx.transform !== 'function' ||
    ctx.globalAlpha !== 1
  )
    return null;
  const density = Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d));
  if (!(density > 0)) return null;
  let cache = list.cache;
  if (!cache) {
    const doc = ctx.canvas?.ownerDocument;
    const canvas =
      doc?.createElement?.('canvas') ??
      (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null);
    const c = canvas?.getContext('2d');
    if (!c) return null;
    list.cache = cache = { canvas, c, xy: new Float64Array(0) };
  }
  if (
    cache.type === type &&
    cache.ratio >= density - 0.001 &&
    Math.abs(flash - cache.flash) * 55 + Math.abs(ready - cache.ready) * 127.5 < 2 &&
    canReuse(cache, list, ctx, unit)
  )
    return cache;
  let count = 0,
    left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (let i = 0; i < list.nparts; i++) count += list.parts[i].points.length / 3;
  if (cache.xy.length < count * 2) cache.xy = new Float64Array(count * 2);
  let k = 0;
  for (let i = 0; i < list.nparts; i++) {
    const points = list.parts[i].points;
    for (let j = 0; j < points.length; j += 3) {
      const x = points[j],
        y = points[j + 1];
      cache.xy[k++] = x;
      cache.xy[k++] = y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  // Quantize upward in eighths. A small squash or a 1.6× backing store
  // used to promote the whole mesh to 2× on the next pose-cache miss.
  const ratio = Math.max(1.5, Math.ceil((density - 0.0001) * 8) / 8),
    pad = 3 + outlineWidth;
  const ix = Math.floor((left - pad) * ratio),
    iy = Math.floor((top - pad) * ratio);
  const w = Math.ceil((right + pad) * ratio) - ix,
    h = Math.ceil((bottom + pad) * ratio) - iy;
  const { canvas, c } = cache;
  cache.type = null;
  if (w > POSE_PIXELS || h > POSE_PIXELS) return null;
  if (canvas.width < w) canvas.width = Math.ceil(w / 64) * 64;
  if (canvas.height < h) canvas.height = Math.ceil(h / 64) * 64;
  // The crown shrinks as the camera widens in phase 3. Filtering a rotated
  // drawImage crop can pick up the old silhouette just past its lower edge.
  // Clear the whole reusable texture on repaint, never on a cache hit.
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.setTransform(ratio, 0, 0, ratio, -ix, -iy);
  c.lineCap = ctx.lineCap;
  c.lineJoin = 'round';
  const p = list.parts[0].pose;
  cache.x0 =
    unit * (p.x * CAMERA_CY + ((p.y + 1.06 * p.scale) * CAMERA_SX + p.z * CAMERA_CX) * CAMERA_SY);
  cache.y0 = -unit * ((p.y + 1.06 * p.scale) * CAMERA_CX - p.z * CAMERA_SX);
  Object.assign(cache, { type, unit, flash, ready, ratio, ix, iy, w, h, hinge: p, redraw: true });
  return cache;
}
export function drawMesh(
  ctx,
  list,
  type,
  { palette, unit, flash, ready, outlineColor, outlineWidth, packedOutline, uncleared, mayCache, dense }
) {
  // Fast windups and recoil should go straight to the target, avoiding a
  // texture upload that cannot be reused on the following frame.
  const pose = list.parts[0].pose,
    previous = list.previous;
  const fast =
    previous &&
    (Math.abs(pose.swing - previous.swing) > 0.019 || Math.abs(pose.twist - previous.twist) > 0.012);
  list.previous = pose;
  const cache =
    mayCache && !fast ? poseTexture(ctx, list, type, unit, flash, ready, outlineWidth) : null;
  if (!cache || cache.redraw) {
    list.depth.fill(null);
    for (let i = 0; i < list.nparts; i++) shadePart(list.parts[i], list, palette, flash, ready);
    const target = cache?.c ?? ctx;
    target.strokeStyle = outlineColor;
    target.lineWidth = outlineWidth;
    if (!dense || !paintDenseBell(target, list, outlineWidth, ctx, packedOutline))
      paintBellMesh(target, list, unit, outlineColor, outlineWidth, ctx.globalAlpha, uncleared);
  }
  if (cache) {
    const { canvas, w, h, ix, iy, ratio } = cache;
    ctx.drawImage(canvas, 0, 0, w, h, ix / ratio, iy / ratio, w / ratio, h / ratio);
    cache.redraw = false;
  }
}
