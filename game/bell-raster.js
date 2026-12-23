import { glassStyle, lamp, pixelBackground, pixelMetalOutline, pixelWire } from './tree/materials.js';

// Bounded CPU path for small, dense, opaque bells. Projected geometry,
// sorting, lighting and silhouette edges are shared with Canvas. One
// 2x2 sample grid resolves the entire mesh, including shared edges, before
// compositing. Never read back or replace any pixel of the game itself.
const LIMIT = 384;
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const surfaces = new WeakMap();

function getSurface(ctx, w, h) {
  let s = surfaces.get(ctx);
  if (!s) {
    const doc = ctx.canvas?.ownerDocument;
    const canvas =
      doc?.createElement?.('canvas') ??
      (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : null);
    const c = canvas?.getContext('2d');
    if (!c?.createImageData || !c.putImageData) return null;
    s = { canvas, c, stride: 0, rows: 0 };
    surfaces.set(ctx, s);
  }
  if (w > s.stride || h > s.rows) {
    s.stride = Math.max(s.stride, Math.ceil(w / 32) * 32);
    s.rows = Math.max(s.rows, Math.ceil(h / 32) * 32);
    s.canvas.width = s.stride;
    s.canvas.height = s.rows;
    s.drawnW = s.drawnH = 0;
    s.image = s.c.createImageData(s.stride, s.rows);
    s.output = new Uint32Array(s.image.data.buffer);
    s.samples = new Uint32Array(s.stride * s.rows * 4);
  }
  s.samples.fill(0, 0, 4 * s.stride * h);
  return s;
}

// Vertices are already in sample coordinates, offset by half a sample.
// Half-open spans give a shared mesh edge to exactly one triangle.
function triangle(data, pitch, ax, ay, bx, by, cx, cy, color) {
  let t;
  if (ay > by) {
    t = ax;
    ax = bx;
    bx = t;
    t = ay;
    ay = by;
    by = t;
  }
  if (by > cy) {
    t = bx;
    bx = cx;
    cx = t;
    t = by;
    by = cy;
    cy = t;
  }
  if (ay > by) {
    t = ax;
    ax = bx;
    bx = t;
    t = ay;
    ay = by;
    by = t;
  }
  const start = Math.ceil(ay),
    end = Math.ceil(cy);
  if (start >= end) return;
  const ab = (bx - ax) / (by - ay || 1),
    ac = (cx - ax) / (cy - ay),
    bc = (cx - bx) / (cy - by || 1);
  for (let y = start; y < end; y++) {
    const a = ax + (y - ay) * ac,
      b = y < by ? ax + (y - ay) * ab : bx + (y - by) * bc;
    const row = y * pitch,
      stop = row + Math.ceil(Math.max(a, b));
    const first = row + Math.ceil(Math.min(a, b));
    // Wide branch facets contain long opaque runs. Tiny bell facets cost
    // less in the inline loop and keep the same half-open sample coverage.
    if (stop - first > 48) data.fill(color, first, stop);
    else for (let x = first; x < stop; x++) data[x] = color;
  }
}

// Each horizontal sample row of a round-ended stroke is one interval.
// Clip the two straight tangents at their individual points of contact
// with the end circles. This avoids a projection and a distance test
// for every subpixel while preserving the exact 2x2 coverage under squash.
function edge(data, pitch, ax, ay, bx, by, sx, sy, r, color) {
  if (ay > by) {
    let t = ax;
    ax = bx;
    bx = t;
    t = ay;
    ay = by;
    by = t;
  }
  const top = Math.ceil(ay - sy * r),
    bottom = Math.floor(by + sy * r),
    rr = r * r;
  if (ay === by) {
    const a = Math.min(ax, bx),
      b = Math.max(ax, bx);
    for (let y = top; y <= bottom; y++) {
      const v = (y - ay) / sy,
        d = sx * Math.sqrt(Math.max(0, rr - v * v));
      const row = y * pitch,
        end = row + Math.floor(b + d);
      for (let i = row + Math.ceil(a - d); i <= end; i++) data[i] = color;
    }
    return;
  }
  const dx = (bx - ax) / sx,
    dy = (by - ay) / sy,
    length = Math.sqrt(dx * dx + dy * dy);
  const h = (sy * r * dx) / length,
    span = (sx * r * length) / dy,
    slope = (bx - ax) / (by - ay);
  for (let y = top; y <= bottom; y++) {
    const center = ax + slope * (y - ay);
    let left = center - span,
      right = center + span;
    if (y < ay + h || y < ay - h) {
      const v = (y - ay) / sy,
        d = sx * Math.sqrt(Math.max(0, rr - v * v));
      if (y < ay + h) left = ax - d;
      if (y < ay - h) right = ax + d;
    }
    if (y > by + h || y > by - h) {
      const v = (y - by) / sy,
        d = sx * Math.sqrt(Math.max(0, rr - v * v));
      if (y > by + h) left = bx - d;
      if (y > by - h) right = bx + d;
    }
    const row = y * pitch,
      end = row + Math.floor(right);
    for (let i = row + Math.ceil(left); i <= end; i++) data[i] = color;
  }
}

function resolve(s, w, h) {
  const { samples, output, stride } = s,
    pitch = stride * 2;
  for (let y = 0; y < h; y++) {
    let i = y * 2 * pitch,
      j = y * stride;
    for (let x = 0; x < w; x++, i += 2, j++) {
      const a = samples[i],
        b = samples[i + 1],
        c = samples[i + pitch],
        d = samples[i + pitch + 1];
      if (a === b && a === c && a === d) {
        output[j] = a;
        continue;
      }
      // Samples are either opaque or transparent black. ImageData expects
      // straight (unpremultiplied) colour even at a partially covered edge.
      const n = (a >>> 31) + (b >>> 31) + (c >>> 31) + (d >>> 31);
      const rb = (a & 0xff00ff) + (b & 0xff00ff) + (c & 0xff00ff) + (d & 0xff00ff);
      const g = ((a & 0xff00) + (b & 0xff00) + (c & 0xff00) + (d & 0xff00)) >>> 8;
      if (n === 4) {
        // Sum two channels at once. Adding two before the shift is round(x/4).
        output[j] = 0xff000000 | (((rb + 0x20002) >>> 2) & 0xff00ff) | (((g + 2) >>> 2) << 8);
        continue;
      }
      output[j] =
        Math.round((rb & 1023) / n) |
        (Math.round(g / n) << 8) |
        (Math.round((rb >>> 16) / n) << 16) |
        (Math.round(63.75 * n) << 24);
    }
  }
}

export function paintDenseBell(ctx, list, outlineWidth, owner = ctx, outline = 0xff262626) {
  if (
    !LITTLE_ENDIAN ||
    ctx.globalAlpha !== 1 ||
    typeof ctx.drawImage !== 'function' ||
    !ctx.setTransform
  )
    return false;
  const m = ctx.getTransform?.();
  // The gameplay camera cancels its own rotation before drawing the bell.
  // Keep the full vector path for other transforms, previews and large art.
  if (!m || !(m.a > 0 && m.d > 0) || Math.abs(m.b) + Math.abs(m.c) > 1e-6 || !Number.isFinite(m.e + m.f))
    return false;
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (let i = 0; i < list.nparts; i++) {
    const points = list.parts[i].points;
    for (let j = 0; j < points.length; j += 3) {
      const x = points[j],
        y = points[j + 1];
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const r = outlineWidth / 2,
    sx = m.a * 2,
    sy = m.d * 2;
  const x = Math.floor((left - r) * m.a + m.e) - 1,
    y = Math.floor((top - r) * m.d + m.f) - 1;
  const w = Math.ceil((right + r) * m.a + m.e) - x + 1,
    h = Math.ceil((bottom + r) * m.d + m.f) - y + 1;
  if (!(w > 0 && h > 0 && w <= LIMIT && h <= LIMIT)) return false;
  const s = getSurface(owner, w, h);
  if (!s) return false;
  const data = s.samples,
    pitch = s.stride * 2,
    tx = (m.e - x) * 2 - 0.5,
    ty = (m.f - y) * 2 - 0.5;
  for (let i = 0; i < list.depth.length; i++)
    for (let f = list.depth[i]; f; f = f.next) {
      const rgb = f.code,
        rgba = 0xff000000 | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16);
      triangle(
        data,
        pitch,
        f.ax * sx + tx,
        f.ay * sy + ty,
        f.bx * sx + tx,
        f.by * sy + ty,
        f.cx * sx + tx,
        f.cy * sy + ty,
        rgba
      );
      for (let j = 0; j < f.used; j += 4) {
        const e = f.edges;
        edge(
          data,
          pitch,
          e[j] * sx + tx,
          e[j + 1] * sy + ty,
          e[j + 2] * sx + tx,
          e[j + 3] * sy + ty,
          sx,
          sy,
          r,
          outline
        );
      }
    }
  resolve(s, w, h);
  // A pose texture is already isolated and cleared. Write there directly,
  // sharing the exact same sample storage with high-motion frames.
  if (ctx !== owner && ctx.putImageData) {
    ctx.putImageData(s.image, x, y, 0, 0, w, h);
    return true;
  }
  // The contact frame uses a separate scratch canvas. A dirty upload
  // overwrites only its new crop, leaving a strip of the previous recoil
  // on a shrink. Keep its surrounding texels transparent as on cached poses.
  if (w < s.drawnW || h < s.drawnH) s.c.clearRect(0, 0, s.stride, s.rows);
  s.c.putImageData(s.image, 0, 0, 0, 0, w, h);
  s.drawnW = w;
  s.drawnH = h;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(s.canvas, 0, 0, w, h, x, y, w, h);
  ctx.restore();
  return true;
}

// Portrait geometry is already in sample coordinates, including its radius.
function portraitStroke(data, pitch, ax, ay, bx, by, r, color) {
  edge(data, pitch, ax, ay, bx, by, 1, 1, r, color);
}

// Glass has multiple translucent materials. Take a coverage-weighted
// average, and only convert back to straight alpha when storing ImageData.
function resolveGlass(s, w, h) {
  const { samples, output, stride } = s,
    pitch = stride * 2;
  for (let y = 0; y < h; y++) {
    let i = y * 2 * pitch,
      j = y * stride;
    for (let x = 0; x < w; x++, i += 2, j++) {
      const a = samples[i],
        b = samples[i + 1],
        c = samples[i + pitch],
        d = samples[i + pitch + 1];
      if (a === b && a === c && a === d) {
        output[j] = a;
        continue;
      }
      const u = a >>> 24,
        v = b >>> 24,
        m = c >>> 24,
        n = d >>> 24,
        total = u + v + m + n;
      const r = ((a & 255) * u + (b & 255) * v + (c & 255) * m + (d & 255) * n) / total;
      const g =
        (((a >> 8) & 255) * u + ((b >> 8) & 255) * v + ((c >> 8) & 255) * m + ((d >> 8) & 255) * n) /
        total;
      const blue =
        (((a >> 16) & 255) * u + ((b >> 16) & 255) * v + ((c >> 16) & 255) * m + ((d >> 16) & 255) * n) /
        total;
      output[j] =
        Math.round(r) | (Math.round(g) << 8) | (Math.round(blue) << 16) | (Math.round(total / 4) << 24);
    }
  }
}

// Share a single small sample buffer between the independent
// stage portraits. The camera, normals and depth order stay unchanged.
// A missing pixel API or a large preview uses the original vector path.
export function paintStagePortrait(ctx, owner, width, height, dpr, left, top) {
  const w = Math.ceil(width * dpr),
    h = Math.ceil(height * dpr);
  if (!LITTLE_ENDIAN || !ctx.putImageData || w > LIMIT || h > LIMIT) return null;
  const s = getSurface(owner, w, h);
  if (!s) return null;
  const data = s.samples,
    pitch = s.stride * 2,
    k = dpr * 2,
    tx = -left * k - 0.5,
    ty = -top * k - 0.5;
  return function paint(commands, glass, selected, points, edges) {
    const radius = selected ? 0.625 : 0.475;
    // Little-endian RGBA corresponding to paintGlass and paintMetal.
    const { body, seam, outline: glassOutline } = glassStyle(selected).pixels;
    const outline = glass ? glassOutline : pixelMetalOutline;
    for (const f of commands) {
      const a = f.points[0],
        b = f.points[1],
        c = f.points[2];
      const ax = a.x * k + tx,
        ay = a.y * k + ty,
        bx = b.x * k + tx,
        by = b.y * k + ty;
      if (f.kind === 'line') {
        if (glass) break;
        portraitStroke(data, pitch, ax, ay, bx, by, k * radius, outline);
      } else {
        const rgb = f.color,
          rgba = glass ? body : 0xff000000 | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16);
        triangle(data, pitch, ax, ay, bx, by, c.x * k + tx, c.y * k + ty, rgba);
      }
    }
    if (glass) {
      // The pale wireframe is drawn once per unique shared edge.
      for (let j = 0; j < edges.count; j++) {
        const id = edges.order[j],
          a = points[edges.from[id]],
          b = points[edges.to[id]];
        if (edges.uses[id] > 1)
          portraitStroke(
            data,
            pitch,
            a.x * k + tx,
            a.y * k + ty,
            b.x * k + tx,
            b.y * k + ty,
            k * 0.275,
            seam
          );
      }
      for (const f of commands)
        if (f.kind === 'line') {
          const [a, b] = f.points;
          portraitStroke(
            data,
            pitch,
            a.x * k + tx,
            a.y * k + ty,
            b.x * k + tx,
            b.y * k + ty,
            k * radius,
            outline
          );
        }
      resolveGlass(s, w, h);
    } else resolve(s, w, h);
    ctx.putImageData(s.image, 0, 0, 0, 0, w, h);
  };
}

const backdrops = new WeakMap();
const rgbCodes = new Map();
function solid(color) {
  if (rgbCodes.has(color)) return rgbCodes.get(color);
  const [r, g, b] = color.match(/\d+/g).map(Number);
  const rgba = 0xff000000 | (b << 16) | (g << 8) | r;
  rgbCodes.set(color, rgba);
  return rgba;
}

// The rotating tree is many small polygons and lights in a compact
// part of the viewport. Keep only that region in one supersampled tile.
// The stationary scene still uses vector artwork at full device density.
export function paintStageBackdrop(ctx, commands) {
  if (!LITTLE_ENDIAN || !ctx.canvas?.ownerDocument?.createElement || !ctx.putImageData) return false;
  let storage = backdrops.get(ctx);
  if (!storage) {
    storage = { canvas: ctx.canvas };
    backdrops.set(ctx, storage);
  }
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const c of commands) {
    if (c.kind === 'light') {
      const p = c.point,
        d = c.radius * lamp.glowScale;
      l = Math.min(l, p.x - d);
      t = Math.min(t, p.y - d);
      r = Math.max(r, p.x + d);
      b = Math.max(b, p.y + d);
    } else
      for (const p of c.points) {
        l = Math.min(l, p.x);
        t = Math.min(t, p.y);
        r = Math.max(r, p.x);
        b = Math.max(b, p.y);
      }
  }
  const left = Math.floor(l) - 4,
    top = Math.floor(t) - 4,
    w = Math.ceil(r) - left + 4,
    h = Math.ceil(b) - top + 4;
  if (w > 576 || h > 800 || w * h > 245760 || w < 1 || h < 1) return false;
  const s = getSurface(storage, w, h);
  if (!s) return false;
  const data = s.samples,
    pitch = s.stride * 2,
    tx = -left * 2 - 0.5,
    ty = -top * 2 - 0.5;
  for (const c of commands) {
    if (c.kind === 'face') {
      const [a, b, d] = c.points;
      triangle(
        data,
        pitch,
        a.x * 2 + tx,
        a.y * 2 + ty,
        b.x * 2 + tx,
        b.y * 2 + ty,
        d.x * 2 + tx,
        d.y * 2 + ty,
        solid(c.color)
      );
    } else if (c.kind === 'line') {
      const [a, b] = c.points;
      portraitStroke(
        data,
        pitch,
        a.x * 2 + tx,
        a.y * 2 + ty,
        b.x * 2 + tx,
        b.y * 2 + ty,
        c.width,
        pixelWire
      );
    } else {
      const x = c.point.x * 2 + tx,
        y = c.point.y * 2 + ty,
        d = c.radius * lamp.glowScale * 2,
        core = Math.max(2, c.radius * lamp.coreScale * 2);
      const [glowR, glowG, glowB] = lamp.glowRGB;
      const [red, green, blue] = c.color,
        color = 0xff000000 | (blue << 16) | (green << 8) | red;
      for (let v = Math.ceil(y - d); v <= y + d; v++) {
        const offset = v * pitch,
          dy = (v - y) ** 2;
        for (let u = Math.ceil(x - d); u <= x + d; u++) {
          const dist = dy + (u - x) ** 2;
          if (dist >= d * d) continue;
          if (dist < core * core) {
            data[offset + u] = color;
            continue;
          }
          const old = data[offset + u] || pixelBackground,
            a = c.alpha * (1 - Math.sqrt(dist) / d),
            q = 1 - a;
          data[offset + u] =
            0xff000000 |
            (((old & 255) * q + glowR * a) << 0) |
            ((((old >> 8) & 255) * q + glowG * a) << 8) |
            ((((old >> 16) & 255) * q + glowB * a) << 16);
        }
      }
    }
  }
  resolve(s, w, h);
  s.c.putImageData(s.image, 0, 0, 0, 0, w, h);
  ctx.drawImage(s.canvas, 0, 0, w, h, left, top, w, h);
  return true;
}
