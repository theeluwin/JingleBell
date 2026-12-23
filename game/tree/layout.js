// Map campaign order to a helix, then project the world onto the canvas.
import { getBellStageModel } from '../bells.js';
import { CAMPAIGN, STAGE_LIST } from '../data.js';
import scene from '../generated/scene.js';
import { clamp } from '../paint.js';
import { cross, mix, sub, unit } from './math.js';

const { tree, layout, camera } = scene;
const { levels, foliage } = tree;
const { projection } = camera;
export const TYPES = STAGE_LIST.map((stage) => stage.bellType);
export const LAST_STAGE = TYPES.length - 1;

const LAYOUT_CACHE = new Map();

// Radius at a given height includes a small margin around the mesh. Keep
// the camera-facing portion of each model clear of the underlying branches.
function branchRadiusAt(y) {
  let radius = y >= 0 && y <= tree.trunk.top + 0.48 ? tree.trunk.radius + 0.01 : 0;
  const waist = foliage.waistHeight;
  for (const level of levels) {
    if (y < level.base - foliage.longDrop - 0.01 || y > level.top + 0.04) continue;
    const t = clamp((y - level.base) / (level.top - level.base));
    const middle = level.r * (foliage.waistRadius + 0.05);
    radius = Math.max(
      radius,
      t < waist
        ? mix(level.r * (foliage.longRadius + 0.01), middle, t / waist)
        : mix(middle, 0.06, (t - waist) / (1 - waist))
    );
  }
  return radius;
}

// Only the last chapter is on the tip. Resample branch base heights and
// radii between authored levels when the number of chapters changes.
function branchSlot(index) {
  if (levels.length === 1) {
    // On a single tier, distribute hangers along that tier instead.
    const { base, top, r } = levels[0];
    const y = mix(base, Math.min(top, layout.tip.y + layout.hangBelow), index / LAST_STAGE);
    return { base: y, r: Math.min(r, branchRadiusAt(y)) };
  }
  const position = (index * (levels.length - 1)) / Math.max(1, LAST_STAGE - 1);
  const lower = Math.floor(position),
    t = position - lower;
  const a = levels[lower],
    b = levels[Math.ceil(position)];
  return { base: mix(a.base, b.base, t), r: mix(a.r, b.r, t) };
}

export function stageTreeLayout(index) {
  const i = clamp(Math.round(index), 0, LAST_STAGE);
  if (LAYOUT_CACHE.has(i)) return LAYOUT_CACHE.get(i);
  const angle = layout.startYaw + i * layout.stepYaw;
  const tip = i === LAST_STAGE;
  const scale =
    CAMPAIGN.treeScale.length === TYPES.length
      ? CAMPAIGN.treeScale[i]
      : tip
        ? layout.tip.defaultScale
        : layout.defaultScale;
  let { y, r } = layout.tip;
  if (!tip) {
    const slot = branchSlot(i),
      model = getBellStageModel(TYPES[i]);
    y = slot.base - layout.hangBelow;
    const s = Math.sin(layout.bellYaw),
      c = Math.cos(layout.bellYaw);
    let nestedFit = -Infinity;
    for (const [x, dy, z] of model.vertices) {
      const radius = branchRadiusAt(y + dy * scale) - (-x * s + z * c) * scale;
      nestedFit = Math.max(nestedFit, radius);
    }
    r = Math.max(slot.r + layout.radialOffset, nestedFit - layout.nestDepth);
  }
  const position = Object.freeze([Math.sin(angle) * r, y, Math.cos(angle) * r]);
  const result = Object.freeze({ index: i, angle, y, r, scale, position });
  LAYOUT_CACHE.set(i, result);
  return result;
}

export function stageTreeCamera(index, { overview = false } = {}) {
  const p = stageTreeLayout(index);
  if (overview) return { angle: p.angle, ...camera.overview };
  if (p.index === LAST_STAGE) return { angle: p.angle, ...camera.tip };
  const b = camera.branch;
  const step = b.distanceDrop / Math.max(1, LAST_STAGE - 1);
  return {
    angle: p.angle,
    distance: b.distance - p.index * step,
    targetY: mix(b.targetY, p.y, b.follow) + Math.max(0, b.minY - p.y) * b.follow + b.offsetY,
    targetR: p.r * b.radialFollow,
    lift: b.lift,
  };
}

// Story sway never affects selection or hit-testing.
export function storyTreeCamera(time = 0, { reducedMotion = false } = {}) {
  const { angle, msPerRadian, sway, distance, targetY, targetR, lift } = camera.story;
  return {
    angle: angle + (reducedMotion ? 0 : Math.sin(time / msPerRadian) * sway),
    distance,
    targetY,
    targetR,
    lift,
  };
}

export function stageTreeProjection(camera, width, height) {
  const s = Math.sin(camera.angle),
    c = Math.cos(camera.angle),
    target = [s * camera.targetR, camera.targetY, c * camera.targetR],
    eye = [s * camera.distance, camera.targetY + camera.lift, c * camera.distance],
    forward = unit(sub(target, eye)),
    right = unit(cross(forward, [0, 1, 0])),
    up = cross(right, forward),
    focal = Math.min(height * projection.focalHeight, width * projection.focalWidth);
  function projectInto(p, out) {
    const x = p[0] - eye[0],
      y = p[1] - eye[1],
      z = p[2] - eye[2];
    const depth = x * forward[0] + y * forward[1] + z * forward[2];
    out.x = width * projection.centerX + ((x * right[0] + y * right[1] + z * right[2]) * focal) / depth;
    out.y = height * projection.centerY - ((x * up[0] + y * up[1] + z * up[2]) * focal) / depth;
    out.z = depth;
    out.scale = focal / depth;
    return out;
  }
  return {
    eye,
    forward,
    right,
    up,
    width,
    height,
    focal,
    projectInto,
    project: (p) => projectInto(p, {}),
  };
}
