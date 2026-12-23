// Rasterize a bell once, reuse frames within subpixel error, then apply
// the foreground branch mask in screen space.
import { appendSolidTriangle } from '../bells.js';
import { paintStagePortrait } from '../bell-raster.js';
import scene from '../generated/scene.js';
import { glassStyle } from './materials.js';
import { orderBell } from './ornaments.js';

// A fresh backing texture is only needed if the image has ceased to be
// a rigid projection to subpixel accuracy. Compare all vertices against
// the last real mesh draw, not against the previous frame, to bound drift.
function reproject(old, work, pose, anchor) {
  const turn = pose.yaw - old.yaw;
  if (Math.abs(turn) > (old.selected ? 0.045 : 0.085)) return null;
  const delta = pose.roll - old.roll;
  if (Math.abs(delta) > 0.055) return null;
  const c = Math.cos(delta),
    s = Math.sin(delta),
    points = work.points;
  const tx = anchor.x - old.x * c + old.y * s,
    ty = anchor.y - old.x * s - old.y * c;
  const limit = old.selected ? 0.45 * 0.45 : 1;
  for (let i = 0; i < points.length; i++) {
    const u = old.xy[2 * i],
      v = old.xy[2 * i + 1];
    const dx = points[i].x - (c * u - s * v + tx),
      dy = points[i].y - (s * u + c * v + ty);
    if (dx * dx + dy * dy > limit) return null;
  }
  return { c, s, tx, ty };
}
// Seal the anti-aliased joins as part of the fill. A second stroke for
// every tiny facet used to account for thousands of extra canvas calls.
// Preserve painter order, batching contiguous runs of one colour or outline.
function paintMetal(ctx, commands, selected) {
  ctx.strokeStyle = scene.ornaments.metalOutline;
  ctx.lineJoin = 'round';
  ctx.lineWidth = selected ? 1.25 : 0.95;
  for (let i = 0; i < commands.length; ) {
    const f = commands[i];
    ctx.beginPath();
    if (f.kind === 'line') {
      do {
        const points = commands[i++].points;
        ctx.moveTo(points[0].x, points[0].y);
        ctx.lineTo(points[1].x, points[1].y);
      } while (i < commands.length && commands[i].kind === 'line');
      ctx.globalAlpha = 0.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      do {
        const points = commands[i++].points,
          a = points[0],
          b = points[1],
          c = points[2];
        appendSolidTriangle(ctx, a.x, a.y, b.x, b.y, c.x, c.y);
      } while (i < commands.length && commands[i].kind === 'face' && commands[i].color === f.color);
      ctx.fillStyle = f.color;
      ctx.fill();
    }
  }
}
// Unpolished ornaments are all one translucent material. Batch faces and
// their wire seams together rather than issuing two commands per triangle.
function paintGlass(ctx, commands, selected) {
  const style = glassStyle(selected);
  ctx.beginPath();
  for (const f of commands)
    if (f.kind === 'face') {
      const [a, b, c] = f.points;
      ctx.moveTo(a.x, a.y);
      if ((b.x - a.x) * (c.y - a.y) > (b.y - a.y) * (c.x - a.x)) {
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(b.x, b.y);
      } else {
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
      }
      ctx.closePath();
    }
  ctx.globalAlpha = style.alpha;
  ctx.fillStyle = style.body;
  ctx.fill();
  ctx.lineWidth = 0.55;
  ctx.strokeStyle = style.seam;
  ctx.stroke();
  ctx.beginPath();
  for (const edge of commands)
    if (edge.kind === 'line') {
      const [a, b] = edge.points;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = style.outline;
  ctx.lineWidth = selected ? 1.25 : 0.95;
  ctx.stroke();
  ctx.globalAlpha = 1;
}
function foregroundPolygon(points, depth) {
  // Clip a projected branch against a constant ornament depth. This continuous
  // mask avoids triangle-centroid sorting jumps, including while the view turns.
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      inside = a.z < depth,
      nextInside = b.z < depth;
    if (inside) out.push(a);
    if (inside !== nextInside) {
      const t = (depth - a.z) / (b.z - a.z);
      out.push({
        x: (a.x * a.z * (1 - t) + b.x * b.z * t) / depth,
        y: (a.y * a.z * (1 - t) + b.y * b.z * t) / depth,
        z: depth,
      });
    }
  }
  return out;
}

export function renderOrnament(renderer, ornament, occluders, dpr, pose, work, lock) {
  const a = ornament.anchor,
    r = lock ? lock.radius + 2 : 0;
  const left = Math.floor(lock ? Math.min(a.left, lock.point.x - r) : a.left);
  const top = Math.floor(lock ? Math.min(a.top, lock.point.y - r) : a.top);
  const width = Math.ceil(lock ? Math.max(a.left + a.width, lock.point.x + r) : a.left + a.width) - left;
  const height = Math.ceil(lock ? Math.max(a.top + a.height, lock.point.y + r) : a.top + a.height) - top;
  const old = renderer.artworkSurfaces.get(ornament.index) || {};
  const direct = !lock && (!!renderer.motion || !!renderer.context.putImageData);
  let masked = direct ? null : renderer.makeSurface(width, height, dpr, old.masked, true);
  const { model } = work;
  let transform =
    renderer.motion &&
    old.model === model &&
    old.dpr === dpr &&
    old.completed === a.completed &&
    old.selected === ornament.selected
      ? reproject(old, work, pose, a)
      : null;
  if (transform) {
    const t = transform;
    t.tx += t.c * old.left - t.s * old.top;
    t.ty += t.s * old.left + t.c * old.top;
  } else {
    const raw = (direct || masked) && renderer.makeSurface(width, height, dpr, old.raw, true);
    const raster = raw && paintStagePortrait(raw.ctx, renderer.context, width, height, dpr, left, top);
    const commands = orderBell(model, pose, work, !a.completed, ornament.selected, !!raster);
    ornament.commands = commands;
    if (!raw) {
      if (lock) commands.push(lock);
      return null;
    }
    if (raster) raster(commands, !a.completed, ornament.selected, work.points, model.outline);
    else {
      raw.ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
      if (!a.completed) paintGlass(raw.ctx, commands, ornament.selected);
      else paintMetal(raw.ctx, commands, ornament.selected);
    }
    if (lock) commands.push(lock);
    const xy =
      old.xy?.length === work.points.length * 2 ? old.xy : new Float64Array(work.points.length * 2);
    for (let j = 0; j < work.points.length; j++) {
      xy[2 * j] = work.points[j].x;
      xy[2 * j + 1] = work.points[j].y;
    }
    Object.assign(old, {
      model,
      dpr,
      raw,
      left,
      top,
      xy,
      x: a.x,
      y: a.y,
      roll: pose.roll,
      yaw: pose.yaw,
      completed: a.completed,
      selected: ornament.selected,
    });
    transform = { c: 1, s: 0, tx: left, ty: top };
  }
  renderer.artworkSurfaces.set(ornament.index, old);
  const artwork = {
    canvas: old.raw.canvas,
    rawCanvas: old.raw.canvas,
    left,
    top,
    width,
    height,
    dpr,
    transform,
  };
  // A moving, already rasterised portrait in front of every nearby branch
  // can be copied straight from its raw tile. Keep the independent mask
  // for lock overlays, reprojected poses, entry captures and clipped bells.
  const depth = ornament.depth - 0.025;
  // Unlocked anchors include a nine-pixel pointer margin. Only geometry
  // inside the actual portrait can occlude it, with ample AA padding.
  const inset = lock ? 0 : 5;
  const l = left + inset,
    t = top + inset,
    right = left + width - inset,
    bottom = top + height - inset;
  let ctx,
    any = false;
  const setup = () => {
    if (!masked) masked = renderer.makeSurface(width, height, dpr, old.masked, true);
    old.masked = masked;
    artwork.canvas = masked.canvas;
    ctx = masked.ctx;
    renderer.drawPose(ctx, artwork);
    ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
    if (lock) renderer.paint(ctx, lock);
    ctx.beginPath();
  };
  if (!direct || transform.c !== 1 || transform.s !== 0 || transform.tx !== left || transform.ty !== top)
    setup();
  for (const o of occluders) {
    if (o.front >= depth || o.right < l || o.left > right || o.bottom < t || o.top > bottom) continue;
    const points = o.back < depth ? o.points : foregroundPolygon(o.points, depth);
    if (points.length < 3) continue;
    if (!ctx) setup();
    const [u, v, w] = points;
    ctx.moveTo(u.x, u.y);
    if ((v.x - u.x) * (w.y - u.y) > (v.y - u.y) * (w.x - u.x)) {
      for (let j = points.length - 1; j > 0; j--) ctx.lineTo(points[j].x, points[j].y);
    } else for (let j = 1; j < points.length; j++) ctx.lineTo(points[j].x, points[j].y);
    ctx.closePath();
    any = true;
  }
  if (any) {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  return artwork;
}
