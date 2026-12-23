// One compiled recipe is shared by battle meshes, previews and tree portraits.
import design from '../generated/models.js';
import { combine, move, scaleMesh, sphere, box, torus, revolve } from './geometry.js';
import { bow, star, collar, slot, mirrored, ribs, beads, peaks, snowflake } from './ornaments.js';

const primitives = {
  lathe: revolve,
  shell: revolve,
  sphere: (p) => sphere(p.radius, [0, 0, 0], p.segments, p.rings, p.material),
  box: (p) => box(...p.halfSize, [0, 0, 0], p.material),
  torus: (p) => torus(p.radius, p.tube, p.material, p.segments, p.sides),
  group: (p) => assemble(p.parts),
  star,
  collar,
  slot,
  mirrored,
  ribs,
  beads,
  peaks,
  snowflake,
};

export function buildPart(spec) {
  // The bow expands about its knot rather than the model origin.
  if (spec.shape === 'bow') return bow(spec);
  const build = primitives[spec.shape];
  if (!build) throw new Error('Unknown bell part ' + spec.shape);
  let part = build(spec);
  if (spec.scale)
    part = Array.isArray(spec.scale) ? scaleMesh(part, ...spec.scale) : scaleMesh(part, spec.scale);
  if (spec.at) part = move(part, ...spec.at);
  return part;
}

function assemble(parts) {
  return combine(...parts.map(buildPart));
}

function packedRGB(hex) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return (0xff000000 | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0;
}

export function assembleModel(spec) {
  const { preview, palette, motion, outline } = design.defaults;
  const pendants = spec.pendants?.map((p) => ({ mesh: buildPart(p), x: p.at[0], pivotY: p.pivotY }));
  const finish = spec.outline ?? outline;
  return {
    size: spec.size,
    instances: spec.instances,
    body: assemble(spec.body),
    clapper: pendants ? combine(...pendants.map((p) => p.mesh)) : assemble(spec.clapper),
    trim: spec.trim ? assemble(spec.trim) : null,
    pendants,
    palette: { ...palette, ...spec.palette },
    previewPalette: {
      ...Object.fromEntries(
        Object.keys(spec.palette).map((k) => [k, k === 'inside' ? preview.inside : preview.body])
      ),
      ribbon: preview.ribbon,
      ribbonDark: preview.ribbonDark,
    },
    outline: finish,
    previewOutline: preview.outline,
    packedOutline: packedRGB(finish),
    motion: { ...motion, ...spec.motion },
  };
}

// Assemble once per model. All imported geometry is independent of the animation clock.
const models = new Map();
export const modelType = (id) => (Object.hasOwn(design.models, id) ? id : 'jingle');
export function bellModel(requested) {
  const id = modelType(requested);
  if (!models.has(id)) models.set(id, assembleModel(design.models[id]));
  return models.get(id);
}

export function bellMeshStats() {
  return Object.fromEntries(
    Object.keys(design.models).map((id) => {
      const m = bellModel(id);
      return [
        id,
        {
          vertices: m.body.vertices.length + m.clapper.vertices.length,
          triangles: m.body.faces.length + m.clapper.faces.length,
          instances: m.instances.length,
        },
      ];
    })
  );
}

// The tree uses model space from the same instance list, without dynamic tilt.
const portraits = new Map();
export function getBellStageModel(requested = 'jingle') {
  const type = modelType(requested);
  if (portraits.has(type)) return portraits.get(type);
  const model = bellModel(type),
    parts = [];
  for (const { scale = 1, at } of model.instances) {
    for (const part of [model.body, model.clapper, model.trim]) {
      if (part) parts.push(move(scaleMesh(part, scale), ...at));
    }
  }
  const combined = combine(...parts);
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const vertex of combined.vertices) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], vertex[i]);
      max[i] = Math.max(max[i], vertex[i]);
    }
  }
  const result = {
    type,
    ...combined,
    palette: model.palette,
    bounds: { min, max },
    hanger: [0, max[1], 0],
  };
  portraits.set(type, result);
  return result;
}
