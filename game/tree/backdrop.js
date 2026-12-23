// Project branches and lights; prepare the cropped static plate in stages.
import { paintStageBackdrop } from '../bell-raster.js';
import { C, clamp } from '../paint.js';
import scene from '../generated/scene.js';
import { sortDepth } from './depth.js';
import { stageTreeProjection } from './layout.js';
import { lamp, lampAlpha } from './materials.js';
import { WORLD } from './model.js';

const { garland } = scene.tree;
// The fully lit scene can span a wide monitor. The actual tree usually
// occupies the middle third. Crop to the projected geometry, keeping
// device-pixel coordinates integral even when browser zoom is fractional.
function treeBounds(commands, width, height, dpr) {
  let left = width,
    top = height,
    right = 0,
    bottom = 0;
  for (const c of commands) {
    if (c.kind === 'light') {
      const p = c.point,
        r = c.radius * lamp.glowScale;
      left = Math.min(left, p.x - r);
      right = Math.max(right, p.x + r);
      top = Math.min(top, p.y - r);
      bottom = Math.max(bottom, p.y + r);
    } else
      for (const p of c.points) {
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        top = Math.min(top, p.y);
        bottom = Math.max(bottom, p.y);
      }
  }
  const x = Math.max(0, Math.floor((left - 4) * dpr)),
    y = Math.max(0, Math.floor((top - 4) * dpr));
  const w = Math.min(Math.ceil(width * dpr), Math.ceil((right + 4) * dpr)) - x;
  const h = Math.min(Math.ceil(height * dpr), Math.ceil((bottom + 4) * dpr)) - y;
  return { x, y, w, h };
}

function projectionScratch() {
  return { projected: [], faces: [], clips: [], lines: [], lamps: [] };
}
function projectTree(camera, time, reducedMotion, story, work, commands) {
  const { width: w, height: h } = camera;
  const { projected, faces, clips, lines, lamps } = work;
  for (let i = 0; i < WORLD.mesh.vertices.length; i++)
    camera.projectInto(WORLD.mesh.vertices[i], (projected[i] ??= {}));
  const occluders = [];
  for (let i = 0; i < WORLD.mesh.faces.length; i++) {
    const f = WORLD.mesh.faces[i],
      indices = f.indices,
      a = projected[indices[0]],
      b = projected[indices[1]],
      c = projected[indices[2]];
    if (
      a.z < 0.12 ||
      b.z < 0.12 ||
      c.z < 0.12 ||
      (a.x < 0 && b.x < 0 && c.x < 0) ||
      (a.x > w && b.x > w && c.x > w) ||
      (a.y < 0 && b.y < 0 && c.y < 0) ||
      (a.y > h && b.y > h && c.y > h)
    )
      continue;
    const p = WORLD.mesh.vertices[indices[0]],
      n = f.normal,
      eye = camera.eye;
    const facing = n[0] * (eye[0] - p[0]) + n[1] * (eye[1] - p[1]) + n[2] * (eye[2] - p[2]);
    if (facing <= 0 && !f.doubleSided) continue;
    const face = (faces[i] ??= {
      kind: 'face',
      points: [a, b, c],
      depth: 0,
      color: null,
      alpha: 1,
      glass: false,
      selected: false,
    });
    face.depth = (a.z + b.z + c.z) / 3;
    face.color = facing < 0 ? f.backLit : (story && f.storyLit) || f.lit;
    commands.push(face);
    if (!story) {
      const clip = (clips[i] ??= { points: face.points });
      clip.front = Math.min(a.z, b.z, c.z);
      clip.back = Math.max(a.z, b.z, c.z);
      clip.left = Math.min(a.x, b.x, c.x);
      clip.right = Math.max(a.x, b.x, c.x);
      clip.top = Math.min(a.y, b.y, c.y);
      clip.bottom = Math.max(a.y, b.y, c.y);
      occluders.push(clip);
    }
  }
  for (let i = 0; i < WORLD.wires.length; i++) {
    const wire = WORLD.wires[i],
      line = (lines[i] ??= { kind: 'line', points: [{}, {}], color: garland.wireColor });
    const a = camera.projectInto(wire[0], line.points[0]),
      b = camera.projectInto(wire[1], line.points[1]);
    if (a.z <= 0 || b.z <= 0) continue;
    line.depth = (a.z + b.z) / 2;
    line.width = Math.max(garland.minWirePx, (a.scale + b.scale) * garland.wireWidth);
    commands.push(line);
  }
  for (let i = 0; i < WORLD.lights.length; i++) {
    const light = WORLD.lights[i],
      command = (lamps[i] ??= { kind: 'light', point: {}, color: light.color, seed: light.seed });
    const p = camera.projectInto(light.position, command.point);
    if (p.z <= 0) continue;
    command.depth = p.z - 0.02;
    command.alpha = lampAlpha(time, reducedMotion, light.seed);
    command.radius = Math.max(lamp.minPx, p.scale * lamp.radius);
    commands.push(command);
  }
  sortDepth(commands);
  return occluders;
}

function treePlate(pose, commands, occluders) {
  const lightIndices = [];
  for (let i = 0; i < commands.length; i++) if (commands[i].kind === 'light') lightIndices.push(i);
  return { pose, commands, occluders, lightIndices, cursor: 0 };
}
// Work through the final view in painter order while the live carousel
// still has its own lower-density camera. Retargeting discards the job
// with its motion object. Never use a partial plate for a visible frame.
export function prepareLanding(renderer, time, dt, w, h) {
  const motion = renderer.motion,
    dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  if (motion.elapsed < 48 || w * h * dpr * dpr > 4000000) return;
  let job = motion.pending;
  if (!job || job.w !== w || job.h !== h || job.dpr !== dpr) {
    const commands = [],
      camera = stageTreeProjection(motion.target, w, h);
    // Estimate the landing tick only for the occluded glow baked under
    // branches. Visible light commands are updated at the actual draw time.
    const step = clamp(dt, 0.5, 50),
      arrival = time + Math.ceil((motion.duration - motion.elapsed) / step) * step;
    const clips = projectTree(
      camera,
      arrival,
      false,
      false,
      (renderer.targetWork ??= projectionScratch()),
      commands
    );
    motion.pending = Object.assign(treePlate(motion.target, commands, clips), { w, h, dpr });
    return;
  }
  if (job.cursor < job.commands.length)
    renderer.buildPlate(job, w, h, dpr, Math.ceil(job.commands.length / 12));
}
export function buildPlate(renderer, plate, width, height, dpr, budget) {
  const { commands } = plate;
  if (!plate.surface) {
    const crop = (plate.crop = treeBounds(commands, width, height, dpr));
    const surface = renderer.makeSurface(crop.w, crop.h, 1, renderer.plate);
    if (!surface) return false;
    renderer.plate = plate.surface = surface;
    surface.ctx.setTransform(dpr, 0, 0, dpr, -crop.x, -crop.y);
    plate.lamps = [];
  }
  const target = plate.surface.ctx,
    end = Math.min(plate.cursor + budget, commands.length);
  for (let i = plate.cursor; i < end; i++) {
    const c = commands[i];
    if (c.kind !== 'light') {
      renderer.paint(target, c);
      continue;
    }
    const p = c.point;
    let covered = false;
    for (let j = i + 1; j < commands.length; j++) {
      if (commands[j].kind !== 'face') continue;
      const [a, b, d] = commands[j].points;
      if (
        (p.x < a.x && p.x < b.x && p.x < d.x) ||
        (p.x > a.x && p.x > b.x && p.x > d.x) ||
        (p.y < a.y && p.y < b.y && p.y < d.y) ||
        (p.y > a.y && p.y > b.y && p.y > d.y)
      )
        continue;
      const e = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x),
        f = (d.x - b.x) * (p.y - b.y) - (d.y - b.y) * (p.x - b.x),
        g = (a.x - d.x) * (p.y - d.y) - (a.y - d.y) * (p.x - d.x);
      if ((e >= 0 && f >= 0 && g >= 0) || (e <= 0 && f <= 0 && g <= 0)) {
        covered = true;
        break;
      }
    }
    if (!covered) plate.lamps.push(i);
    renderer.paint(target, covered ? c : { ...c, alpha: lamp.bakedAlpha });
  }
  plate.cursor = end;
  if (end === commands.length) {
    plate.patches = plate.lamps.map((i) => {
      const light = commands[i],
        p = light.point,
        r = light.radius * lamp.glowScale + 1;
      const x = Math.floor((p.x - r) * dpr),
        y = Math.floor((p.y - r) * dpr);
      return {
        x: x / dpr,
        y: y / dpr,
        w: (Math.ceil((p.x + r) * dpr) - x) / dpr,
        h: (Math.ceil((p.y + r) * dpr) - y) / dpr,
      };
    });
  }
  return true;
}
export function paintTree(renderer, ctx, camera, commands, dpr) {
  // The still camera reuses the complete clipped tree. Keep a weak glow
  // underneath, then breathe only the visible lamps on top of that image.
  const { width, height } = camera;
  if (renderer.motion) {
    renderer.drawGround(ctx, camera);
    if (!paintStageBackdrop(ctx, commands)) for (const c of commands) renderer.paint(ctx, c);
    return;
  }
  if (!renderer.backdrop || width * height * dpr * dpr > 4000000) {
    renderer.drawGround(ctx, camera);
    for (const c of commands) renderer.paint(ctx, c);
    return;
  }
  if (
    renderer.backdrop.cursor < commands.length &&
    !renderer.buildPlate(renderer.backdrop, width, height, dpr, Infinity)
  ) {
    renderer.drawGround(ctx, camera);
    for (const c of commands) renderer.paint(ctx, c);
    return;
  }
  const { x, y, w, h } = renderer.backdrop.crop;
  renderer.drawGround(ctx, camera);
  ctx.drawImage(renderer.plate.canvas, x / dpr, y / dpr, w / dpr, h / dpr);
  for (const i of renderer.backdrop.lamps) {
    const command = commands[i];
    renderer.paint(ctx, { ...command, alpha: Math.max(0, command.alpha - lamp.bakedAlpha) });
  }
}

export function projectBackdrop(
  renderer,
  cameraPose,
  camera,
  { time, story, reducedMotion, dpr, resized, pending }
) {
  const { width: w, height: h } = camera;
  const commands = [];
  // Rotation and the final camera have separate projection scratch. Only
  // accept a prepared plate for the exact destination and native viewport.
  const prepared =
    !story &&
    !renderer.motion &&
    !reducedMotion &&
    pending?.pose === cameraPose &&
    pending.w === w &&
    pending.h === h &&
    pending.dpr === dpr;
  if (prepared) renderer.backdrop = pending;
  const cached =
    !story && !renderer.motion && (!resized || prepared) && renderer.backdrop?.pose === cameraPose;
  let occluders;
  if (cached) {
    commands.push(...renderer.backdrop.commands);
    // Only the light strengths change. Keep depth order and every other
    // projected command from the frame when this camera pose settled.
    for (const index of renderer.backdrop.lightIndices) {
      const light = commands[index];
      commands[index] = { ...light, alpha: lampAlpha(time, reducedMotion, light.seed) };
    }
    if (prepared) renderer.backdrop.commands = commands;
    occluders = renderer.backdrop.occluders;
  } else {
    occluders = projectTree(
      camera,
      time,
      reducedMotion,
      story,
      (renderer.sceneWork ??= projectionScratch()),
      commands
    );
    renderer.backdrop = !story && !renderer.motion ? treePlate(cameraPose, commands, occluders) : null;
  }

  return { commands, occluders };
}

export function repaintLamps(renderer, time, reducedMotion) {
  const { context: ctx, width: w, height: h } = renderer;
  const { dpr } = renderer.lastScene;
  // On unusually large canvases without a cached plate, keep the lamps
  // static as well. Never rebuild the scene just to pulse the lights.
  if (!renderer.backdrop.surface) return;
  const { camera, commands, ornaments } = renderer.lastScene;
  renderer.lastDraw = time;
  for (const index of renderer.backdrop.lightIndices) {
    const light = commands[index];
    light.alpha = lampAlpha(time, reducedMotion, light.seed);
  }
  // On idle frames, only the light halos and pixels directly underneath
  // them can change. Do not clear the unused margins or repaint the crown.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const patches = renderer.backdrop.patches;
  if (patches && ctx.clip && ctx.rect) {
    ctx.save();
    ctx.beginPath();
    for (const p of patches) ctx.rect(p.x, p.y, p.w, p.h);
    ctx.clip();
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w + 1, h + 1);
    renderer.paintTree(ctx, camera, commands, dpr);
    for (const ornament of ornaments) {
      const a = ornament.artwork;
      if (
        a &&
        patches.some(
          (p) =>
            a.left < p.x + p.w && a.left + a.width > p.x && a.top < p.y + p.h && a.top + a.height > p.y
        )
      )
        renderer.paintOrnament(ctx, ornament);
    }
    ctx.restore();
  } else {
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w + 1, h + 1);
    renderer.paintTree(ctx, camera, commands, dpr);
    for (const ornament of ornaments) renderer.paintOrnament(ctx, ornament);
  }
}
