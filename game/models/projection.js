// Project static parts, group shared normals, and order visible faces by depth.
import { surfaceRGB } from './lighting.js';
const COMPILED_PARTS = new WeakMap();
export const CAMERA_CX = Math.cos(-0.31),
  CAMERA_SX = Math.sin(-0.31),
  CAMERA_CY = Math.cos(0.24),
  CAMERA_SY = Math.sin(0.24);
function compiledPart(part) {
  let out = COMPILED_PARTS.get(part);
  if (out) return out;
  const edgeIds = new Map(),
    edges = [],
    normals = [],
    normalIds = new Map();
  function edge(a, b) {
    const key = a < b ? a * part.vertices.length + b : b * part.vertices.length + a;
    let id = edgeIds.get(key);
    if (id === undefined) {
      id = edges.length;
      edges.push({ from: a * 3, to: b * 3 });
      edgeIds.set(key, id);
    }
    return id;
  }
  const faces = part.faces.map((face) => {
    const [i, j, k] = face.indices,
      a = part.vertices[i],
      b = part.vertices[j],
      c = part.vertices[k];
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      length = Math.hypot(nx, ny, nz);
    // The two triangles of each flat panel, and repeated pieces of the
    // crown, share material and normal. Evaluate each lighting group once.
    const key = [
      face.material,
      +face.doubleSided,
      ...[nx, ny, nz].map((v) => Math.round((v / length) * 1e11)),
    ].join('/');
    let normal = normalIds.get(key);
    if (!normal) {
      normal = {
        x: nx / length,
        y: ny / length,
        z: nz / length,
        material: face.material,
        double: face.doubleSided,
        code: -1,
      };
      normals.push(normal);
      normalIds.set(key, normal);
    }
    return { a: i * 3, b: j * 3, c: k * 3, e0: edge(i, j), e1: edge(j, k), e2: edge(k, i), normal };
  });
  out = {
    faces,
    edges,
    normals,
    vertices: new Float64Array(part.vertices.flat()),
    visible: new Uint32Array(faces.length),
    edgeCounts: new Uint16Array(edges.length),
  };
  COMPILED_PARTS.set(part, out);
  return out;
}

// Buckets narrow the search for a depth without rounding the painter's
// order. Each chain uses the original floating-point depth, including ties.
export const DEPTH_BUCKETS = 2048,
  GRID = 32;
const facePools = new WeakMap();
export function faceList(ctx) {
  let list = facePools.get(ctx);
  if (!list) {
    list = {
      pool: [],
      count: 0,
      parts: [],
      nparts: 0,
      depth: new Array(DEPTH_BUCKETS),
      grid: new Uint16Array(GRID * GRID),
      layers: [],
      batches: [],
    };
    facePools.set(ctx, list);
  }
  list.count = 0;
  list.nparts = 0;
  return list;
}
function queueFace(list, depth) {
  const f = (list.pool[list.count] ??= {
    ax: 0,
    ay: 0,
    bx: 0,
    by: 0,
    cx: 0,
    cy: 0,
    depth: 0,
    code: 0,
    edges: new Float64Array(12),
    used: 0,
    next: null,
    peer: null,
  });
  list.count++;
  f.depth = depth;
  const bucket = Math.max(0, Math.min(DEPTH_BUCKETS - 1, (depth * 400 + DEPTH_BUCKETS / 2) | 0));
  let head = list.depth[bucket];
  if (!head || depth < head.depth) {
    f.next = head;
    list.depth[bucket] = f;
  } else {
    while (head.next && head.next.depth <= depth) head = head.next;
    f.next = head.next;
    head.next = f;
  }
  return f;
}
function addEdge(tri, edge, points, n) {
  tri.edges[n] = points[edge.from];
  tri.edges[n + 1] = points[edge.from + 1];
  tri.edges[n + 2] = points[edge.to];
  tri.edges[n + 3] = points[edge.to + 1];
  return n + 4;
}
export function projectPart(part, pose, faces, unit) {
  const {
    scale = 1,
    x = 0,
    y = 0,
    z = 0,
    swing = 0,
    twist = 0,
    clap = 0,
    anchorX = 0,
    anchorY = 0.35,
  } = pose;
  const cache = compiledPart(part),
    { vertices } = cache;
  const state = (faces.parts[faces.nparts] ??= {});
  faces.nparts++;
  if (state.points?.length !== vertices.length) state.points = new Float64Array(vertices.length);
  state.cache = cache;
  state.pose = pose;
  const points = state.points;
  const cc = Math.cos(clap),
    sc = Math.sin(clap),
    ct = Math.cos(twist),
    st = Math.sin(twist),
    cs = Math.cos(swing),
    ss = Math.sin(swing);
  for (let i = 0; i < vertices.length; i += 3) {
    const u = vertices[i] - anchorX,
      v = vertices[i + 1] - anchorY,
      w = vertices[i + 2];
    const px = u * cc - v * sc + anchorX,
      py = u * sc + v * cc + anchorY - 1.06,
      tx = px * ct + w * st,
      tz = -px * st + w * ct;
    const sx = (tx * cs - py * ss) * scale + x,
      sy = (tx * ss + py * cs + 1.06) * scale + y,
      sz = tz * scale + z;
    const cy = sy * CAMERA_CX - sz * CAMERA_SX,
      cz = sy * CAMERA_SX + sz * CAMERA_CX;
    points[i] = (sx * CAMERA_CY + cz * CAMERA_SY) * unit;
    points[i + 1] = -cy * unit;
    points[i + 2] = -sx * CAMERA_SY + cz * CAMERA_CY;
  }
  state.cc = cc;
  state.sc = sc;
  state.ct = ct;
  state.st = st;
  state.cs = cs;
  state.ss = ss;
}
export function shadePart(state, faces, palette, flash, ready) {
  const { points, cache, cc, sc, ct, st, cs, ss } = state,
    { edgeCounts, edges, visible, normals } = cache;
  for (let i = 0; i < normals.length; i++) {
    const n = normals[i],
      px = n.x * cc - n.y * sc,
      py = n.x * sc + n.y * cc,
      tx = px * ct + n.z * st,
      tz = -px * st + n.z * ct;
    const sx = tx * cs - py * ss,
      sy = tx * ss + py * cs,
      cy = sy * CAMERA_CX - tz * CAMERA_SX,
      cz = sy * CAMERA_SX + tz * CAMERA_CX;
    const xx = sx * CAMERA_CY + cz * CAMERA_SY,
      zz = -sx * CAMERA_SY + cz * CAMERA_CY,
      sign = zz <= 0 ? -1 : 1;
    n.code =
      zz <= 0 && !n.double
        ? -1
        : surfaceRGB(
            palette[n.material] || palette.metal,
            xx * sign,
            cy * sign,
            zz * sign,
            flash,
            ready
          );
  }
  edgeCounts.fill(0);
  let count = 0;
  for (let i = 0; i < cache.faces.length; i++) {
    const f = cache.faces[i];
    if (f.normal.code < 0) continue;
    visible[count++] = i;
    edgeCounts[f.e0]++;
    edgeCounts[f.e1]++;
    edgeCounts[f.e2]++;
  }
  for (let i = 0; i < count; i++) {
    const f = cache.faces[visible[i]],
      a = f.a,
      b = f.b,
      c = f.c;
    const tri = queueFace(faces, (points[a + 2] + points[b + 2] + points[c + 2]) / 3);
    tri.ax = points[a];
    tri.ay = points[a + 1];
    tri.bx = points[b];
    tri.by = points[b + 1];
    tri.cx = points[c];
    tri.cy = points[c + 1];
    tri.code = f.normal.code;
    let n = 0;
    if (edgeCounts[f.e0] === 1) n = addEdge(tri, edges[f.e0], points, n);
    if (edgeCounts[f.e1] === 1) n = addEdge(tri, edges[f.e1], points, n);
    if (edgeCounts[f.e2] === 1) n = addEdge(tri, edges[f.e2], points, n);
    tri.used = n;
  }
}
