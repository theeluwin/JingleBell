// Stage selection and story illustration share a camera, tree and model cache.
// Ornaments retain their material on the back. Nearer branches occlude them.
import { STAGE_LIST } from './data.js';
import scene from './generated/scene.js';
import { C, clamp } from './paint.js';
import { mix, smooth } from './tree/math.js';
import {
  stageTreeLayout,
  stageTreeCamera,
  storyTreeCamera,
  stageTreeProjection,
  TYPES,
  LAST_STAGE,
} from './tree/layout.js';
import { bellModel, warmModels, bellPose, projectBell } from './tree/ornaments.js';
import { renderOrnament } from './tree/portrait.js';
import { drawGround, paint } from './tree/paint.js';
import {
  projectBackdrop,
  repaintLamps,
  prepareLanding,
  buildPlate,
  paintTree,
} from './tree/backdrop.js';

export { stageTreeLayout, stageTreeCamera, storyTreeCamera, stageTreeProjection };

const timing = scene.camera.motion;
function stateContains(collection, id, index) {
  if (collection instanceof Set) return collection.has(id) || collection.has(index);
  if (Array.isArray(collection)) return collection.includes(id) || collection.includes(index);
  return !!collection?.[id];
}

export class StageTreeRenderer {
  constructor(canvas) {
    warmModels();
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.index = 0;
    this.pose = stageTreeCamera(0);
    this.motion = null;
    this.anchors = [];
    this.selected = null;
    this.width = 0;
    this.height = 0;
    this.lastDraw = -Infinity;
    this.renderKey = '';
    this.disposed = false;
    this.lastScene = null;
    this.backdrop = null;
    this.artworkSurfaces = new Map();
    this.nativeSurfaces = this.artworkSurfaces;
    this.turnSurfaces = new Map();
    this.work = [];
    this.plate = null;
    this.sceneWork = null;
    this.targetWork = null;
  }
  setSelection(index, { immediate = false } = {}) {
    const next = clamp(Math.round(index), 0, LAST_STAGE),
      changed = next !== this.index;
    this.index = next;
    if (immediate) {
      this.pose = stageTreeCamera(next);
      this.motion = null;
      this.lastDraw = -Infinity;
      return;
    }
    if (!changed) return;
    const target = stageTreeCamera(next),
      from = { ...this.pose };
    // Adjacent settled chapters still follow the helix.
    // A distant click or queued key presses must not force multiple revolutions:
    // choose the equivalent destination nearest the current, visible pose.
    const angularDelta = Math.atan2(
      Math.sin(target.angle - from.angle),
      Math.cos(target.angle - from.angle)
    );
    target.angle = from.angle + angularDelta;
    // Retarget from the last visible pose and cap even a long vertical rise.
    const duration = clamp(
      Math.max(
        Math.abs(angularDelta) * timing.rotationMs,
        Math.abs(target.targetY - from.targetY) * timing.riseMs
      ),
      timing.minMs,
      timing.maxMs
    );
    this.motion = { from, target, elapsed: 0, duration, reveal: false };
  }
  reveal(index = this.index, { immediate = false } = {}) {
    this.index = clamp(Math.round(index), 0, LAST_STAGE);
    this.lastDraw = -Infinity;
    const target = stageTreeCamera(this.index);
    if (immediate) {
      this.pose = target;
      this.motion = null;
      return;
    }
    this.pose = stageTreeCamera(this.index, { overview: true });
    this.motion = {
      from: { ...this.pose },
      target,
      elapsed: 0,
      duration: timing.revealMs,
      reveal: true,
    };
  }
  getSelectionTarget() {
    return this.selected;
  }
  makeSurface(width, height, dpr = 1, reuse = null, grow = false) {
    const canvas =
      reuse?.canvas ||
      this.canvas.ownerDocument?.createElement?.('canvas') ||
      (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null);
    if (!canvas) return null;
    const storage = (size, prior) =>
      grow
        ? Math.max(reuse ? prior : 0, Math.ceil((size * dpr) / 32) * 32)
        : Math.max(1, Math.ceil(size * dpr));
    const pixelsW = storage(width, canvas.width),
      pixelsH = storage(height, canvas.height);
    if (canvas.width !== pixelsW) canvas.width = pixelsW;
    if (canvas.height !== pixelsH) canvas.height = pixelsH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return { canvas, ctx };
  }
  snapshotSelectedBell() {
    const scene = this.lastScene,
      ornament = scene?.ornaments.find((o) => o.index === this.index);
    if (!ornament?.artwork) return null;
    const a = ornament.artwork,
      copy = (source) => {
        const surface = this.makeSurface(a.width, a.height, scene.dpr);
        if (surface) {
          if (source === a.rawCanvas) this.drawPose(surface.ctx, a);
          else surface.ctx.drawImage(source, 0, 0);
        }
        return surface?.canvas || null;
      };
    return {
      canvas: copy(a.canvas),
      rawCanvas: copy(a.rawCanvas),
      left: a.left,
      top: a.top,
      width: a.width,
      height: a.height,
      anchor: { ...ornament.anchor },
      index: ornament.index,
    };
  }
  snapshotBackdrop() {
    const scene = this.lastScene;
    if (!scene) return null;
    const surface = this.makeSurface(this.width, this.height, scene.dpr);
    if (!surface) return null;
    const ctx = surface.ctx;
    ctx.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.width, this.height);
    this.paintTree(ctx, scene.camera, scene.commands, scene.dpr);
    for (const ornament of scene.ornaments)
      if (ornament.index !== this.index) this.paintOrnament(ctx, ornament);
    ctx.globalAlpha = 1;
    return surface.canvas;
  }
  hitTest(x, y) {
    return (
      this.anchors
        .filter((a) => {
          if (!a.visible || x < a.left || x > a.left + a.width || y < a.top || y > a.top + a.height)
            return false;
          const artwork = this.lastScene?.ornaments.find((o) => o.index === a.index)?.artwork;
          if (!artwork || a.index === this.index) return true;
          const px = Math.floor((x - artwork.left) * artwork.dpr),
            py = Math.floor((y - artwork.top) * artwork.dpr);
          if (px < 0 || py < 0 || px >= artwork.canvas.width || py >= artwork.canvas.height)
            return false;
          return artwork.canvas.getContext('2d').getImageData(px, py, 1, 1).data[3] > 20;
        })
        .sort((a, b) => a.depth - b.depth)[0] || null
    );
  }
  dispose() {
    this.disposed = true;
    this.motion = null;
    this.anchors = [];
    this.selected = null;
    this.lastScene = null;
    this.backdrop = null;
    this.nativeSurfaces.clear();
    this.turnSurfaces.clear();
    this.work = [];
    this.plate = null;
    this.sceneWork = null;
    this.targetWork = null;
  }
  drawStory({ time = 0, reducedMotion = false } = {}) {
    return this.draw({ time, reducedMotion, presentation: 'story' });
  }
  draw({
    time = 0,
    dt = 16.67,
    stages = STAGE_LIST,
    cleared = [],
    unlocked = [],
    selectedIndex = this.index,
    reducedMotion = false,
    presentation = 'stage',
  } = {}) {
    if (this.disposed || !this.context) return { anchors: [], selected: null, settled: true };
    const story = presentation === 'story';
    if (!story && selectedIndex !== this.index)
      this.setSelection(selectedIndex, { immediate: reducedMotion });
    const wasMoving = !story && !!this.motion,
      pending = this.motion?.pending;
    const started = wasMoving ? performance.now() : 0;
    if (!story) this.advanceCamera(dt, reducedMotion);
    const { w, h, dpr, resized } = this.viewport(story);
    const ctx = this.context;
    const renderKey = `${presentation}:${this.index}:${reducedMotion}:${stages.map((s, i) => `${s.bellType}:${stateContains(cleared, s.id, i)}:${stateContains(unlocked, s.id, i)}`).join('|')}`;
    // A settled camera keeps the same anchors, hit map and masks indefinitely.
    // Only the faint lamp overlay breathes (15 Hz). Story still has its own orbit.
    if (
      !wasMoving &&
      (story || !this.motion) &&
      !resized &&
      renderKey === this.renderKey &&
      (reducedMotion || time - this.lastDraw < (story ? 50 : 66))
    )
      return { anchors: this.anchors, selected: this.selected, settled: true };
    if (
      !story &&
      !wasMoving &&
      !resized &&
      renderKey === this.renderKey &&
      this.backdrop?.pose === this.pose
    ) {
      repaintLamps(this, time, reducedMotion);
      return { anchors: this.anchors, selected: this.selected, settled: true };
    }
    this.lastDraw = time;
    this.renderKey = renderKey;
    const cameraPose = story ? storyTreeCamera(time, { reducedMotion }) : this.pose,
      camera = stageTreeProjection(cameraPose, w, h);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w + 1, h + 1);
    const { commands, occluders } = projectBackdrop(this, cameraPose, camera, {
      time,
      story,
      reducedMotion,
      dpr,
      resized,
      pending,
    });
    this.anchors = [];
    const ornaments = story
      ? []
      : this.projectOrnaments(cameraPose, camera, occluders, dpr, stages, cleared, unlocked);
    // Render each ornament as one stable object, then mask branches nearer to it.
    // No yaw threshold removes a bell and no rear-view alpha override is used.
    this.paintTree(ctx, camera, commands, dpr);
    ornaments.sort(
      (a, b) => Number(a.selected) - Number(b.selected) || b.depth - a.depth || a.index - b.index
    );
    for (const ornament of ornaments) this.paintOrnament(ctx, ornament);
    ctx.globalAlpha = 1;
    this.selected = story ? null : this.anchors[this.index];
    this.lastScene = { camera, commands, ornaments, dpr, presentation };
    // Only use spare time. A slow frame receives no optional work.
    if (wasMoving && this.motion && dt > 0 && performance.now() - started < Math.min(12, dt * 0.75))
      this.prepareLanding(time, dt, w, h);
    return { anchors: this.anchors, selected: this.selected, settled: story || !this.motion };
  }

  advanceCamera(dt, reducedMotion) {
    const m = this.motion;
    if (!m) return;
    m.elapsed += clamp(dt, 0, 50);
    const t = clamp(m.elapsed / m.duration);
    if (reducedMotion || t === 1) {
      this.pose = m.target;
      this.motion = null;
      return;
    }
    const eased = smooth(t);
    for (const k of Object.keys(m.target)) this.pose[k] = mix(m.from[k], m.target[k], eased);
    if (!m.reveal) this.pose.distance += timing.arc * Math.sin(t * Math.PI);
  }
  viewport(story) {
    // CSS-pixel resolution in transit costs a quarter as many samples
    // on retina. Render the exact final camera in native density for the
    // idle display, hit testing and the transition into battle.
    const rect = this.canvas.getBoundingClientRect(),
      w = Math.max(1, rect.width),
      h = Math.max(1, rect.height),
      dpr = Math.min(!story && this.motion ? 1 : 2, globalThis.devicePixelRatio || 1),
      resized =
        w !== this.width ||
        h !== this.height ||
        this.canvas.width !== Math.round(w * dpr) ||
        this.canvas.height !== Math.round(h * dpr);
    if (this.canvas.width !== Math.round(w * dpr)) this.canvas.width = Math.round(w * dpr);
    if (this.canvas.height !== Math.round(h * dpr)) this.canvas.height = Math.round(h * dpr);
    // Never use oversized high-DPI texture uploads while turning. Keep a
    // distinct CSS-density pool across rotations on high-density displays.
    this.artworkSurfaces =
      this.motion && globalThis.devicePixelRatio > 1 ? this.turnSurfaces : this.nativeSurfaces;
    this.width = w;
    this.height = h;

    return { w, h, dpr, resized };
  }

  projectOrnaments(cameraPose, camera, occluders, dpr, stages, cleared, unlocked) {
    const { width: w, height: h } = camera;
    const ornaments = [];
    for (let i = 0; i < TYPES.length; i++) {
      const stage = stages[i] || STAGE_LIST[i],
        layout = stageTreeLayout(i),
        model = bellModel(stage.bellType || TYPES[i]),
        completed = stateContains(cleared, stage.id, i),
        locked = !stateContains(unlocked, stage.id, i),
        selected = i === this.index;
      const pose = bellPose(layout, camera);
      let work = this.work[i];
      if (work?.model !== model)
        this.work[i] = work = { model, points: [], faces: [], lines: [], draw: [] };
      const { minX, minY, maxX, maxY } = projectBell(model, pose, work),
        p = camera.project(layout.position),
        visible = maxX > 0 && minX < w && maxY > 0 && minY < h;
      const anchor = {
        index: i,
        id: stage.id,
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        left: minX - 9,
        top: minY - 9,
        width: maxX - minX + 18,
        height: maxY - minY + 18,
        depth: p.z,
        visible,
        locked,
        completed,
        behind: i !== LAST_STAGE && Math.cos(layout.angle - cameraPose.angle) < 0,
      };
      this.anchors.push(anchor);
      const lock =
        visible && locked
          ? {
              kind: 'lock',
              point: pose.vertex([0, model.bounds.min[1] - 0.12, 0.28], {}),
              radius: selected ? 11 : 8.5,
              selected,
            }
          : null;
      const ornament = { index: i, depth: p.z, selected, anchor, commands: [], artwork: null };
      if (visible) ornament.artwork = this.renderOrnament(ornament, occluders, dpr, pose, work, lock);
      ornaments.push(ornament);
    }

    return ornaments;
  }

  drawPose(ctx, a) {
    const { c, s, tx, ty } = a.transform;
    ctx.setTransform(c, s, -s, c, (tx - a.left) * a.dpr, (ty - a.top) * a.dpr);
    ctx.drawImage(a.rawCanvas, 0, 0);
  }
  paintOrnament(ctx, ornament) {
    const a = ornament.artwork;
    if (a) {
      ctx.globalAlpha = 1;
      ctx.drawImage(a.canvas, 0, 0, a.width * a.dpr, a.height * a.dpr, a.left, a.top, a.width, a.height);
    } else for (const command of ornament.commands) this.paint(ctx, command);
  }

  // The renderer owns all scratch buffers, surfaces and snapshots.
  prepareLanding(time, dt, w, h) {
    return prepareLanding(this, time, dt, w, h);
  }
  buildPlate(plate, width, height, dpr, budget) {
    return buildPlate(this, plate, width, height, dpr, budget);
  }
  paintTree(ctx, camera, commands, dpr) {
    return paintTree(this, ctx, camera, commands, dpr);
  }
  renderOrnament(ornament, occluders, dpr, pose, work, lock) {
    return renderOrnament(this, ornament, occluders, dpr, pose, work, lock);
  }
  drawGround(ctx, camera) {
    return drawGround(ctx, camera);
  }
  paint(ctx, c) {
    return paint(ctx, c);
  }
}
