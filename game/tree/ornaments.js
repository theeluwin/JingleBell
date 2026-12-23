// Mesh and edge caches, ornament projection and depth-ordered draw commands.
import { getBellStageModel, bellPortraitRGB, bellPortraitColor } from '../bells.js';
import scene from '../generated/scene.js';
import { sortDepth } from './depth.js';
import { stageTreeLayout, TYPES } from './layout.js';
import { glassStyle } from './materials.js';
import { prepare } from './model.js';

const {
  layout: mount,
  camera: { projection },
  ornaments,
} = scene;
// Edge identities belong to the mesh. Only their visible counts and the
// first incident face change as the camera turns. Reuse the scratch arrays
// for this model and put only projected points into finished draw commands.
function outlineBuffer(mesh) {
  const ids = new Map(),
    n = mesh.vertices.length;
  for (const face of mesh.faces) {
    face.edges = face.indices.map((a, j) => {
      const b = face.indices[(j + 1) % 3],
        key = a < b ? a * n + b : b * n + a;
      if (!ids.has(key)) ids.set(key, ids.size);
      return ids.get(key);
    });
  }
  const count = ids.size;
  return {
    uses: new Uint16Array(count),
    order: new Uint32Array(count),
    from: new Uint32Array(count),
    to: new Uint32Array(count),
    depth: new Float64Array(count),
  };
}
const MODEL_CACHE = new Map();
const POLISHED = new Set(ornaments.polished);
export function bellModel(type) {
  if (MODEL_CACHE.has(type)) return MODEL_CACHE.get(type);
  const source = getBellStageModel(type),
    part = prepare({
      ...source,
      faces: source.faces.map((f) => ({
        indices: f.indices,
        doubleSided: f.doubleSided,
        opacity: f.opacity,
        polished: POLISHED.has(f.material),
        color: source.palette[f.material] || source.palette.metal,
      })),
    });
  part.outline = outlineBuffer(part);
  MODEL_CACHE.set(type, part);
  return part;
}
// Both the story and stage canvases share a single queue. Prepare one
// model per idle callback on the title screen, leaving the normal lazy
// path intact for direct entry, slow devices and missing idle support.
let warming = false;
export function warmModels() {
  if (warming || typeof globalThis.requestIdleCallback !== 'function') return;
  warming = true;
  let i = 0;
  function next() {
    if (i >= TYPES.length) return;
    const index = i++;
    stageTreeLayout(index);
    bellModel(TYPES[index]);
    if (i < TYPES.length) globalThis.requestIdleCallback(next);
  }
  globalThis.requestIdleCallback(next);
}
// Each hanger stays fixed on its branch. Rotate the camera basis once per
// ornament, then project positions and unit normals using the same axes.
export function bellPose(layout, camera) {
  const yaw = layout.angle + mount.bellYaw,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const { eye, right, up, forward, focal, width, height } = camera;
  const axis = (x, y, z) => [
    x * right[0] + y * right[1] + z * right[2],
    x * up[0] + y * up[1] + z * up[2],
    -x * forward[0] - y * forward[1] - z * forward[2],
  ];
  const X = axis(c, 0, -s),
    Y = axis(0, 1, 0),
    Z = axis(s, 0, c);
  const pivot = axis(layout.position[0] - eye[0], layout.y - eye[1], layout.position[2] - eye[2]);
  const px = width * projection.centerX,
    py = height * projection.centerY,
    scale = layout.scale;
  function vertex(p, out) {
    const x = p[0],
      y = p[1],
      z = p[2],
      d = -pivot[2] - (x * X[2] + y * Y[2] + z * Z[2]) * scale,
      k = focal / d;
    out.x = px + (pivot[0] + (x * X[0] + y * Y[0] + z * Z[0]) * scale) * k;
    out.y = py - (pivot[1] + (x * X[1] + y * Y[1] + z * Z[1]) * scale) * k;
    out.z = d;
    return out;
  }
  return { X, Y, Z, vertex, roll: Math.atan2(Y[0], Y[1]), yaw: yaw - Math.atan2(-right[2], right[0]) };
}
export function projectBell(model, pose, work) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < model.vertices.length; i++) {
    const p = pose.vertex(model.vertices[i], (work.points[i] ??= { x: 0, y: 0, z: 0 }));
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}
export function orderBell(model, pose, work, glass, selected, raster) {
  const shade = raster ? bellPortraitRGB : bellPortraitColor;
  const { X, Y, Z } = pose,
    { points, faces, lines, draw } = work,
    edges = model.outline;
  const style = glassStyle(selected),
    lineColor = glass ? style.outline : ornaments.metalOutline;
  let edgeCount = 0,
    numFaces = 0,
    numLines = 0;
  edges.uses.fill(0);
  draw.length = 0;
  for (const f of model.faces) {
    const indices = f.indices,
      a = points[indices[0]],
      b = points[indices[1]],
      c = points[indices[2]];
    const back = (b.x - a.x) * (c.y - a.y) >= (b.y - a.y) * (c.x - a.x);
    if (back && !f.doubleSided) continue;
    const depth = (a.z + b.z + c.z) / 3;
    const face = (faces[numFaces++] ??= {
      kind: 'face',
      points: [null, null, null],
      depth: 0,
      color: null,
      alpha: 1,
      glass: false,
      selected: false,
    });
    face.points[0] = a;
    face.points[1] = b;
    face.points[2] = c;
    face.depth = depth;
    face.glass = glass;
    face.selected = selected;
    if (glass) {
      face.color = style.body;
      face.alpha = style.faceAlpha;
    } else {
      const sign = back ? -1 : 1,
        n = f.normal,
        x = n[0] * sign,
        y = n[1] * sign,
        z = n[2] * sign;
      face.color = shade(
        f.color,
        x * X[0] + y * Y[0] + z * Z[0],
        x * X[1] + y * Y[1] + z * Z[1],
        x * X[2] + y * Y[2] + z * Z[2],
        f.polished
      );
      face.alpha = f.opacity ?? 1;
    }
    draw.push(face);
    for (let j = 0; j < 3; j++) {
      const id = f.edges[j];
      if (edges.uses[id]++ !== 0) continue;
      edges.order[edgeCount++] = id;
      edges.from[id] = indices[j];
      edges.to[id] = indices[(j + 1) % 3];
      edges.depth[id] = depth;
    }
  }
  for (let i = 0; i < edgeCount; i++) {
    const id = edges.order[i];
    if (edges.uses[id] !== 1) continue;
    const line = (lines[numLines++] ??= {
      kind: 'line',
      points: [null, null],
      depth: 0,
      color: null,
      width: 0,
      alpha: 0.8,
    });
    line.points[0] = points[edges.from[id]];
    line.points[1] = points[edges.to[id]];
    line.depth = edges.depth[id] - 0.012;
    line.color = lineColor;
    line.width = selected ? 1.25 : 0.95;
    draw.push(line);
  }
  edges.count = edgeCount;
  if (!raster || !glass) sortDepth(draw);
  return draw;
}
