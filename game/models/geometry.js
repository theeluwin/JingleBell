// All recipe coordinates are in model space. The camera and the shading
// pass operate on the same welded triangles in battle and in the stage tree.
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(x) ? x : a));
export const TAU = Math.PI * 2;
export const mesh = () => ({ vertices: [], faces: [] });
export const triangle = (m, a, b, c, material = 'metal', doubleSided = false) =>
  m.faces.push({ indices: [a, b, c], material, doubleSided });
// Lathe poles and joins share positions. Welding them removes zero-area faces
// and false silhouette edges without smoothing the intended low-poly facets.
function tidyMesh(source) {
  const out = mesh(),
    positions = new Map(),
    remap = [];
  for (const p of source.vertices) {
    const key = p.map((v) => Math.round(v * 1e8)).join(':');
    let index = positions.get(key);
    if (index === undefined) {
      index = out.vertices.length;
      positions.set(key, index);
      out.vertices.push(p);
    }
    remap.push(index);
  }
  const seen = new Set();
  for (const face of source.faces) {
    const indices = face.indices.map((i) => remap[i]);
    if (new Set(indices).size !== 3) continue;
    const [a, b, c] = indices.map((i) => out.vertices[i]),
      u = b.map((v, i) => v - a[i]),
      v = c.map((q, i) => q - a[i]),
      area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    if (area < 1e-10) continue;
    const key = `${[...indices].sort((a, b) => a - b).join(':')}:${face.material}:${!!face.doubleSided}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.faces.push({ ...face, indices });
  }
  return out;
}
export function lathe(profile, segments = 12, material = 'metal', omit = null) {
  const m = mesh();
  for (const [radius, y] of profile)
    for (let j = 0; j < segments; j++) {
      const a = (j * TAU) / segments;
      m.vertices.push([Math.cos(a) * radius, y, Math.sin(a) * radius]);
    }
  for (let i = 0; i < profile.length - 1; i++)
    for (let j = 0; j < segments; j++) {
      if (omit?.(i, j)) continue;
      const a = i * segments + j,
        b = i * segments + ((j + 1) % segments),
        d = (i + 1) * segments + j,
        c = (i + 1) * segments + ((j + 1) % segments),
        mat = typeof material === 'function' ? material(i, j) : material;
      triangle(m, a, b, d, mat);
      triangle(m, b, c, d, mat);
    }
  return tidyMesh(m);
}
export function move(m, x = 0, y = 0, z = 0) {
  return { vertices: m.vertices.map((p) => [p[0] + x, p[1] + y, p[2] + z]), faces: m.faces };
}
export function scaleMesh(m, x, y = x, z = x) {
  return { vertices: m.vertices.map((p) => [p[0] * x, p[1] * y, p[2] * z]), faces: m.faces };
}
export function sphere(radius, center = [0, 0, 0], segments = 10, rings = 6, material = 'metal') {
  const p = Array.from({ length: rings + 1 }, (_, i) => [
    Math.sin((i * Math.PI) / rings) * radius,
    Math.cos((i * Math.PI) / rings) * radius,
  ]);
  return move(lathe(p, segments, material), ...center);
}
export function box(w, h, d, center = [0, 0, 0], material = 'wood') {
  const m = mesh();
  m.vertices = [
    [-w, -h, -d],
    [w, -h, -d],
    [w, h, -d],
    [-w, h, -d],
    [-w, -h, d],
    [w, -h, d],
    [w, h, d],
    [-w, h, d],
  ];
  for (const q of [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [3, 7, 6, 2],
    [1, 2, 6, 5],
    [0, 4, 7, 3],
  ]) {
    triangle(m, q[0], q[1], q[2], material);
    triangle(m, q[0], q[2], q[3], material);
  }
  return move(m, ...center);
}
export function torus(radius, tube, material, around = 10, sides = 4) {
  const m = mesh();
  for (let i = 0; i < around; i++)
    for (let j = 0; j < sides; j++) {
      const u = (i * TAU) / around,
        v = (j * TAU) / sides,
        ring = radius + tube * Math.cos(v);
      m.vertices.push([Math.cos(u) * ring, Math.sin(u) * ring, tube * Math.sin(v)]);
    }
  for (let i = 0; i < around; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j,
        b = ((i + 1) % around) * sides + j,
        c = ((i + 1) % around) * sides + ((j + 1) % sides),
        d = i * sides + ((j + 1) % sides);
      triangle(m, a, b, d, material);
      triangle(m, b, c, d, material);
    }
  return m;
}
export function combine(...meshes) {
  const m = mesh();
  for (const p of meshes) {
    const n = m.vertices.length;
    m.vertices.push(...p.vertices);
    for (const f of p.faces) m.faces.push({ ...f, indices: f.indices.map((i) => i + n) });
  }
  return tidyMesh(m);
}

export function quad(m, a, b, c, d, material, doubleSided = true) {
  triangle(m, a, b, c, material, doubleSided);
  triangle(m, a, c, d, material, doubleSided);
}

// A stripe sequence cycles around a band, not down the profile.
export function revolve(spec) {
  const { segments, omit, bands, material } = spec;
  let profile = spec.profile;
  if (spec.shape === 'shell') {
    const { rings, radius, innerScale } = spec;
    const outer = Array.from({ length: rings + 1 }, (_, i) => [
      Math.sin((i * Math.PI) / rings) * radius,
      Math.cos((i * Math.PI) / rings) * radius,
    ]);
    const inner = outer
      .slice()
      .reverse()
      .map(([r, y]) => [r * innerScale, y * innerScale]);
    profile = outer.concat(inner);
  }
  function materialAt(i, j) {
    const band = bands?.[i] ?? material;
    return Array.isArray(band) ? band[j % band.length] : band;
  }
  const skip = omit ? (i, j) => omit.bands.includes(i) && j % omit.every === omit.offset : null;
  return lathe(profile, segments, materialAt, skip);
}
