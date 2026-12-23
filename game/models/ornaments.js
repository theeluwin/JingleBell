// Repeated details are constructed from coordinates in design/models.
// No model identity is needed to draw a bow, crystal rib, or pointed crown.
import { TAU, mesh, triangle, quad, sphere, combine } from './geometry.js';

function repeatPanels({ vertices, faces }, copies, transform) {
  const m = mesh();
  for (const index of copies) {
    const start = m.vertices.length;
    for (const xyz of vertices) m.vertices.push(transform(xyz, index));
    for (const [a, b, c, material] of faces)
      triangle(m, start + a, start + b, start + c, material, true);
  }
  return m;
}

export function mirrored(spec) {
  return repeatPanels(spec, [-1, 1], ([x, y, z], side) => [side * x, y, z]);
}

// The knot stays on the local pivot as the two wings grow or shrink.
export function bow(spec) {
  const { at: [x, y, z] = [0, 0, 0], scale = 1, knot } = spec;
  const wings = repeatPanels(spec, [-1, 1], ([u, v, w], side) => [side * u, y + v, w]);
  const [dx, dy, dz] = knot.at;
  const middle = sphere(knot.radius, [dx, y + dy, dz], knot.segments, knot.rings, knot.material);
  const m = combine(wings, middle);
  if (x || z || scale !== 1)
    m.vertices = m.vertices.map(([u, v, w]) => [x + u * scale, y + (v - y) * scale, z + w * scale]);
  return m;
}

export function peaks(spec) {
  const copies = Array.from({ length: spec.count }, (_, i) => (i * TAU) / spec.count);
  return repeatPanels(spec, copies, ([offset, r, y], base) => [
    Math.cos(base + offset) * r,
    y,
    Math.sin(base + offset) * r,
  ]);
}

export function star({ radius, material, count = 5, innerScale = 0.45 }) {
  const m = mesh(),
    n = count * 2;
  m.vertices.push([0, 0, 0]);
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 + (i * TAU) / n,
      r = radius * (i % 2 ? innerScale : 1);
    m.vertices.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }
  for (let i = 0; i < n; i++) triangle(m, 0, 1 + i, 1 + ((i + 1) % n), material, true);
  return m;
}

export function beads({ count, radius, ringRadius, segments, rings, material }) {
  return combine(
    ...Array.from({ length: count }, (_, i) => {
      const a = (i * TAU) / count;
      return sphere(
        radius,
        [Math.cos(a) * ringRadius, 0, Math.sin(a) * ringRadius],
        segments,
        rings,
        material
      );
    })
  );
}

export function ribs({ count, angle, halfWidth, profile, material }) {
  const m = mesh();
  for (let j = 0; j < count; j++) {
    const a = angle + (j * TAU) / count,
      n = m.vertices.length,
      cos = Math.cos(a),
      sin = Math.sin(a);
    for (const [r, y] of profile) {
      for (const side of [-1, 1])
        m.vertices.push([cos * r - sin * side * halfWidth, y, sin * r + cos * side * halfWidth]);
    }
    for (let i = 0; i < profile.length - 1; i++) {
      const p = n + i * 2;
      quad(m, p, p + 1, p + 3, p + 2, material);
    }
  }
  return m;
}

export function snowflake({ radius, count, angle, spoke, branch, relief, material }) {
  const m = mesh();
  for (let i = 0; i < count; i++) {
    const a = angle + (i * TAU) / count,
      cos = Math.cos(a),
      sin = Math.sin(a);
    function blade(vertices, side, z) {
      const n = m.vertices.length;
      for (const [r, t] of vertices)
        m.vertices.push([
          radius * (cos * r - sin * (side * t)),
          radius * (sin * r + cos * (side * t)),
          z,
        ]);
      quad(m, n, n + 1, n + 2, n + 3, material);
    }
    blade(spoke, 1, 0);
    for (const side of [-1, 1]) blade(branch, side, relief);
  }
  return m;
}

export function collar({ segments, outer, inner, depth, front, back }) {
  const m = mesh();
  for (let i = 0; i < segments; i++) {
    const a = (i * TAU) / segments;
    for (const z of depth) {
      for (const [rx, ry] of [outer, inner]) m.vertices.push([Math.cos(a) * rx, Math.sin(a) * ry, z]);
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 4,
      b = ((i + 1) % segments) * 4;
    quad(m, a, b, b + 1, a + 1, front, false);
    quad(m, a + 2, a + 3, b + 3, b + 2, back, false);
    quad(m, a, a + 2, b + 2, b, back, false);
    quad(m, a + 1, b + 1, b + 3, a + 3, front, false);
  }
  return m;
}

// Project the slit and keyhole onto the *same* ellipsoid as the outer shell.
export function slot({ surface, segments, slit, neck, hole, relief, material }) {
  const {
    radius,
    at: [cx, cy, cz],
    scale: [sx, sy, sz],
  } = surface;
  const point = (x, y) => [
    x,
    y,
    cz + Math.sqrt(Math.max(0, radius ** 2 - ((x - cx) / sx) ** 2 - ((y - cy) / sy) ** 2)) * sz + relief,
  ];
  const m = mesh(),
    [x0, step, top, bottom] = slit;
  for (let i = 0; i <= segments; i++) {
    const x = x0 + i * step;
    m.vertices.push(point(x, top), point(x, bottom));
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    triangle(m, a, a + 2, a + 1, material, true);
    triangle(m, a + 2, a + 3, a + 1, material, true);
  }
  const n = m.vertices.length;
  for (const xy of neck) m.vertices.push(point(...xy));
  quad(m, n, n + 1, n + 2, n + 3, material);
  const start = m.vertices.length,
    [x, y, rx, ry] = hole;
  m.vertices.push(point(x, y));
  for (let i = 0; i < segments; i++) {
    const a = (i * TAU) / segments;
    m.vertices.push(point(x + Math.cos(a) * rx, y + Math.sin(a) * ry));
    triangle(m, start, start + 1 + i, start + 1 + ((i + 1) % segments), material, true);
  }
  return m;
}
