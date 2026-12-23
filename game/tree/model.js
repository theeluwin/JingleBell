// Static tree mesh and shared face normals. One world is reused across views.
import scene from '../generated/scene.js';
import { TAU } from '../paint.js';
import { cross, dot, mix, rand, rgb, sub, unit } from './math.js';

const { tree, light } = scene;
const { colors: COLORS, levels: LEVELS, trunk, foliage, balls, stars, garland, envelope } = tree;
const LIGHT = unit(light.direction);
const STORY_PINE_PALETTE = new Map(
  Object.entries(tree.storyColors).map(([name, color]) => [COLORS[name], color])
);

function mesh() {
  return { vertices: [], faces: [] };
}
function tri(m, a, b, c, color, doubleSided = false) {
  m.faces.push({ indices: [a, b, c], color, doubleSided });
}
function merge(out, part) {
  const base = out.vertices.length;
  out.vertices.push(...part.vertices);
  for (const f of part.faces) out.faces.push({ ...f, indices: f.indices.map((i) => i + base) });
  return out;
}
function sphere(center, r, color, segments, rings) {
  const m = mesh();
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i < segments; i++) {
      const a = (i * TAU) / segments,
        v = (j * Math.PI) / rings;
      m.vertices.push([
        center[0] + Math.cos(a) * Math.sin(v) * r,
        center[1] + Math.cos(v) * r,
        center[2] + Math.sin(a) * Math.sin(v) * r,
      ]);
    }
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < segments; i++) {
      const a = j * segments + i,
        b = j * segments + ((i + 1) % segments),
        c = (j + 1) * segments + i,
        d = (j + 1) * segments + ((i + 1) % segments);
      tri(m, a, b, c, color);
      tri(m, b, d, c, color);
    }
  return m;
}
function cylinder(a, b, r, color, sides) {
  const m = mesh(),
    v = unit(sub(b, a)),
    u = unit(cross(v, Math.abs(v[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
    w = cross(v, u);
  for (const p of [a, b])
    for (let i = 0; i < sides; i++) {
      const t = (i * TAU) / sides;
      m.vertices.push(p.map((q, j) => q + r * (u[j] * Math.cos(t) + w[j] * Math.sin(t))));
    }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    tri(m, i, j, sides + i, color);
    tri(m, j, sides + j, sides + i, color);
  }
  return m;
}
function star(center, r, yaw, color) {
  const m = mesh();
  m.vertices.push([
    center[0] + Math.sin(yaw) * stars.depth,
    center[1],
    center[2] + Math.cos(yaw) * stars.depth,
  ]);
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5,
      q = r * (i % 2 ? stars.inset : 1),
      x = Math.cos(a) * q;
    m.vertices.push([
      center[0] + Math.cos(yaw) * x,
      center[1] + Math.sin(a) * q,
      center[2] - Math.sin(yaw) * x,
    ]);
  }
  for (let i = 0; i < 10; i++)
    tri(m, 0, i + 1, ((i + 1) % 10) + 1, i % 2 ? COLORS.goldLight : color, true);
  return m;
}
function treeEnvelope(y) {
  return (
    Math.max(
      envelope.minimum,
      envelope.radius * Math.max(0, (envelope.top - y) / envelope.height) ** envelope.exponent
    ) + envelope.offset
  );
}
function buildTree() {
  const m = mesh(),
    lights = [],
    wires = [];
  // Keep the trunk under the upper foliage. The crown floats above the tip,
  // without a brown post or a moving support stretching up to it.
  merge(m, cylinder([0, trunk.base, 0], [0, trunk.top, 0], trunk.radius, COLORS.bark, trunk.sides));
  LEVELS.forEach((level, k) => addBranch(m, level, k));
  addGarland(wires, lights);
  addBalls(m);
  addStars(m);
  return { mesh: prepare(m, true), lights, wires };
}

function addBranch(m, level, k) {
  const n = foliage.segments,
    offset = foliage.alternateYaw * (k % 2) + k * foliage.stepYaw,
    base = m.vertices.length;
  m.vertices.push([Math.sin(k) * foliage.apexOffset, level.top, Math.cos(k) * foliage.apexOffset]);
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n + offset,
      r = level.r * foliage.waistRadius * (0.96 + rand(k * 31 + i) * 0.07);
    m.vertices.push([
      Math.cos(a + foliage.waistYaw) * r,
      mix(level.base, level.top, foliage.waistHeight) + rand(i + k * 8) * foliage.waistJitter,
      Math.sin(a + foliage.waistYaw) * r,
    ]);
  }
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n + offset,
      r = level.r * (i % 2 ? foliage.shortRadius : foliage.longRadius);
    m.vertices.push([
      Math.cos(a) * r,
      level.base - (i % 2 ? foliage.shortDrop : foliage.longDrop),
      Math.sin(a) * r,
    ]);
  }
  m.vertices.push([0, level.base + foliage.undersideLift, 0]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      a = base + 1 + i,
      b = base + 1 + j,
      c = base + 1 + n + i,
      d = base + 1 + n + j,
      color = [COLORS.pine, COLORS.pineLight, COLORS.pineTip][(i + k * 2) % 3];
    tri(m, base, b, a, color);
    tri(m, a, b, c, color);
    tri(m, b, d, c, i % 3 ? COLORS.pine : COLORS.pineDark);
    tri(m, c, d, base + 1 + n * 2, COLORS.underside);
    // Small pale facets at a few branch tips, not a snow-covered white tree.
    if ((i + k * 2) % foliage.snowEvery === 0) {
      const p = m.vertices[c],
        q = m.vertices[d],
        tip = m.vertices[a],
        v = m.vertices.length;
      m.vertices.push(
        p.map((x, j) => mix(x, tip[j], 0.055) + (j === 1 ? 0.009 : 0)),
        p.map((x, j) => mix(x, q[j], 0.18) + (j === 1 ? 0.012 : 0)),
        p.map((x, j) => mix(x, tip[j], 0.2) + (j === 1 ? 0.01 : 0))
      );
      tri(m, v, v + 1, v + 2, COLORS.snow, true);
    }
  }
}

function addGarland(wires, lights) {
  const points = [],
    count = garland.segments;
  for (let i = 0; i <= count; i++) {
    const t = i / count,
      a = t * TAU * garland.turns + garland.yaw,
      y = garland.base + t * garland.rise - garland.sag * Math.sin(a * 2) ** 2,
      r = treeEnvelope(y);
    points.push([Math.sin(a) * r, y, Math.cos(a) * r]);
  }
  for (let i = 0; i < points.length - 1; i++) wires.push([points[i], points[i + 1]]);
  for (let i = 2; i < points.length - 2; i += garland.lampEvery) {
    const p = points[i],
      color = lights.length % garland.redEvery === 0 ? COLORS.redLight : COLORS.goldLight;
    lights.push({ position: p, color, seed: i });
  }
}

// The permanent trimmings are smaller than earned bells.
function addBalls(m) {
  for (let i = 0; i < balls.count; i++) {
    const y = balls.base + rand(i + 18) * balls.rise,
      a = i * balls.stepYaw,
      r = treeEnvelope(y) + balls.offset,
      p = [Math.sin(a) * r, y, Math.cos(a) * r],
      color = COLORS[balls.colors[i % balls.colors.length]],
      size = balls.radius + rand(i + 45) * balls.radiusJitter;
    merge(m, sphere(p, size, color, balls.segments, balls.rings));
    merge(
      m,
      cylinder(
        [p[0], y + size, p[2]],
        [p[0], y + size + balls.stemHeight, p[2]],
        balls.stemRadius,
        COLORS.gold,
        balls.stemSides
      )
    );
  }
}

function addStars(m) {
  for (let i = 0; i < stars.count; i++) {
    const y = stars.base + i * stars.stepY,
      a = i * stars.stepYaw + stars.yaw,
      r = treeEnvelope(y) + stars.offset;
    merge(m, star([Math.sin(a) * r, y, Math.cos(a) * r], stars.radius, a, COLORS.gold));
  }
}

// Branch colors are static. Bells retain their normals for each camera angle.
export function prepare(m, staticTree = false) {
  const shade = (color, normal) =>
    rgb(color.map((v) => v * (light.ambient + Math.max(0, dot(normal, LIGHT)) * light.diffuse)));
  const faces = m.faces.map((f) => {
    const [i, j, k] = f.indices,
      a = m.vertices[i],
      b = m.vertices[j],
      c = m.vertices[k];
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      len = Math.hypot(nx, ny, nz) || 1;
    const normal = [nx / len, ny / len, nz / len];
    if (!staticTree)
      return {
        indices: f.indices,
        color: f.color,
        doubleSided: f.doubleSided,
        polished: f.polished,
        opacity: f.opacity,
        normal,
        edges: null,
      };
    const storyColor = STORY_PINE_PALETTE.get(f.color);
    return {
      ...f,
      normal,
      lit: shade(f.color, normal),
      backLit: f.doubleSided
        ? shade(
            f.color,
            normal.map((x) => -x)
          )
        : null,
      storyLit: storyColor ? shade(storyColor, normal) : null,
    };
  });
  return { ...m, faces };
}

export const WORLD = buildTree();
