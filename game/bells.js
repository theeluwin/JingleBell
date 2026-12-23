// Public bell drawing API. Assembly, event-driven motion, projection and
// painting are independent so a new model only needs a YAML recipe.
import { getBoss, STAGE_LIST } from './data.js';
import { clamp } from './models/geometry.js';
import { phasePose, sampleGesture } from './models/gesture.js';
export { phraseCueProfile } from './models/gesture.js';
import { bellModel, modelType } from './models/catalog.js';
import { bellReaction } from './models/reaction.js';
import { faceList, projectPart } from './models/projection.js';
import { drawMesh } from './models/painter.js';
export { getBellStageModel, bellMeshStats } from './models/catalog.js';
export { bellSurfaceColor, bellPortraitRGB, bellPortraitColor } from './models/lighting.js';
export { appendSolidTriangle } from './models/painter.js';

export function bellFinishProfile(boss = {}) {
  const phase = Math.max(1, boss.phase || 1),
    next = boss.nextPhase || phase + 1,
    t = clamp(((boss.transitionProgress || 0) - 0.24) / 0.42),
    mix = boss.transitioning ? t * t * (3 - 2 * t) : 0,
    value = phase + (next - phase) * mix;
  const done = !!boss.completed,
    q = boss.completing ? clamp(boss.completionProgress) : done ? 1 : 0,
    grow = clamp((q - 0.18) / 0.48),
    completion = done ? 1 : grow * grow * (3 - 2 * grow);
  return {
    phase,
    next,
    mix,
    decoration: clamp(value - 1),
    crown: clamp(value - 2),
    completion,
    completed: done,
  };
}
export function drawBell(ctx, r, v) {
  const type = modelType(v.boss?.bellType ?? getBoss(v.boss?.id || v.bossId)?.bellType);
  const model = bellModel(type),
    { motion } = model;
  const time = v.time || 0,
    reduced = !!v.reducedMotion,
    done = v.status === 'won' || !!v.boss?.completed;
  const { transition, completing, completionProgress: cq, fold, leap, landing } = phasePose(v.boss);
  const {
    cue,
    tell,
    twisty,
    idle,
    tremble,
    windup,
    anticipation,
    prep,
    chargePrep,
    prepSwing,
    prepTwist,
  } = sampleGesture(v, time, done, reduced, transition, completing);
  const {
    strike,
    recoil,
    celebrate,
    slam,
    impactFrame,
    replyStamp,
    resonanceStamp,
    heavyDrop,
    sideStrike,
    tubeStrike,
  } = bellReaction(v, model, time);
  const breakProgress = v.boss?.breakProgress || 0;
  const bp = v.boss?.breaking ? clamp(breakProgress / 0.055) * clamp((1 - breakProgress) / 0.14) : 0;
  const impact = (strike * 0.3 + slam * 0.61 + recoil * 0.12) * (reduced ? 0.2 : 1);
  const breakLean = bp * ((reduced ? 0.26 : 0.54) + (reduced ? 0 : Math.sin(time / 230) * 0.025));
  // Readiness whitens this same shaded mesh; the old small additive flash was
  // almost invisible on silver. Facet contrast and the dark silhouette remain,
  // while an actual impact briefly takes priority over the persistent signal.
  const palette = v.previewLocked || v.previewUncleared ? model.previewPalette : model.palette;
  const faces = faceList(ctx),
    unit = r * model.size;
  const flash = Math.max(clamp(v.boss?.hitFlash) * 0.68, resonanceStamp * 0.72),
    ready = clamp(v.boss?.breakReadyGlow) * (1 - clamp(flash / 0.18));

  for (const instance of model.instances) {
    const {
      at: [x, y, z],
      scale = 1,
      swing = 0,
      voice = 'all',
      idleGain = 1,
      trembleGain = 1,
      impactGain = 1,
    } = instance;
    const motionImpact =
      voice === 'all'
        ? impact * motion.impact
        : (clamp(sideStrike[voice === 'left' ? 0 : 1], -2, 2) * 0.36 + slam * 0.48 + recoil * 0.12) *
          (reduced ? 0.2 : 1) *
          motion.impact;
    const bodyLift = reduced ? 0 : Math.sin(time / 820) * motion.lift + anticipation * motion.windupLift;
    const pose = {
      scale,
      x: x + bp * 0.08,
      y: y - bp * 0.16 - (reduced ? 0 : heavyDrop * motion.drop) + bodyLift,
      z,
      swing:
        idle * idleGain +
        tremble * trembleGain +
        motionImpact * impactGain +
        swing +
        celebrate * 0.15 +
        windup +
        prepSwing +
        breakLean +
        (reduced ? 0 : landing * 0.18),
      twist:
        Math.sin(time / 1800) * 0.09 +
        slam * 0.1 +
        (reduced ? 0 : strike * motion.twist) +
        (tell && twisty ? Math.sin(time / 100) * 0.13 : 0) +
        prepTwist +
        (reduced ? 0 : leap * 0.22),
    };
    projectPart(model.body, pose, faces, unit);
    if (model.trim) projectPart(model.trim, pose, faces, unit);
    if (model.pendants)
      model.pendants.forEach((p, j) =>
        projectPart(
          p.mesh,
          {
            ...pose,
            y: pose.y - bp * 0.11 + (reduced ? 0 : Math.sin(time / (380 + j * 43) + j) * 0.035),
            clap:
              Math.sin(time / (220 + j * 37) + j) * 0.03 +
              (reduced ? 0.2 : 1) * clamp(tubeStrike[j], -2, 2) * 0.33 +
              impact * Math.sin(j + 1) * 0.4 +
              bp * (j % 2 ? 0.32 : -0.3),
            anchorX: p.x,
            anchorY: p.pivotY,
          },
          faces,
          unit
        )
      );
    else
      projectPart(
        model.clapper,
        {
          ...pose,
          y: pose.y - bp * 0.14,
          clap: -idle * 1.6 - Math.sin(time / 62) * Math.abs(strike) * 0.31 - impact * 0.95 + bp * 0.64,
        },
        faces,
        unit
      );
  }
  ctx.save();
  if (!reduced) {
    const squeeze =
        cue.motion === 'fold' ? 0.1 : cue.motion === 'fan' ? 0.075 : cue.motion === 'held' ? 0.045 : 0,
      squash =
        impactFrame * 0.25 +
        anticipation ** 4 * 0.11 +
        squeeze * prep +
        chargePrep * 0.18 +
        fold * 0.43 +
        Math.max(0, landing) * 0.15 +
        replyStamp * 0.075;
    ctx.translate(
      0,
      -leap * r * 0.21 +
        Math.max(0, landing) * r * 0.025 +
        replyStamp * r * 0.018 +
        resonanceStamp * r * 0.01
    );
    ctx.scale(1 + squash - leap * 0.1, 1 - squash * 0.62 + leap * 0.16);
    ctx.translate(0, -Math.max(0, slam) * r * 0.031);
  }
  if ((completing || done) && !v.preview) {
    const growth = completing ? clamp((cq - 0.12) / 0.52) : 1,
      show = growth * growth * (3 - 2 * growth),
      breath = done && !reduced ? 0.008 * Math.sin(time / 900) : 0;
    ctx.translate(0, -r * 0.035 * show);
    ctx.scale(1 + 0.42 * show + breath, 1 + 0.42 * show + breath);
  }
  ctx.lineJoin = 'round';
  const outlineColor = v.previewUncleared ? model.previewOutline : model.outline,
    outlineWidth = Math.max(0.7, r * 0.006);
  const mayCache =
    !v.preview &&
    !v.previewUncleared &&
    !v.previewLocked &&
    !transition &&
    !completing &&
    !done &&
    flash < 0.1 &&
    Math.abs(strike) < 0.18 &&
    Math.abs(slam) < 0.18 &&
    Math.abs(recoil) < 0.35;
  const dense = !v.preview && !v.previewUncleared && !v.previewLocked;

  drawMesh(ctx, faces, type, {
    palette,
    unit,
    flash,
    ready,
    outlineColor,
    outlineWidth,
    packedOutline: model.packedOutline,
    uncleared: v.previewUncleared,
    mayCache,
    dense,
  });
  ctx.restore();
}
// Shared by title, story card and stage carousel; no gameplay state is required.
export function drawBellPreview(
  canvas,
  { bellType = 'jingle', time = 0, locked = false, completed = true, reducedMotion = false } = {}
) {
  const rect = canvas.getBoundingClientRect(),
    w = Math.max(1, rect.width),
    h = Math.max(1, rect.height),
    dpr = Math.min(2.5, globalThis.devicePixelRatio || 1),
    finished = completed && !locked;
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  if (!c) return;
  const phaseCount = STAGE_LIST.find((b) => b.bellType === bellType)?.phaseCount ?? 2;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.save();
  c.translate(w / 2, h * 0.51);
  if (locked) c.globalAlpha = 0.55;
  drawBell(c, Math.min(w, h) * 1.43, {
    boss: { bellType, phase: finished ? phaseCount : 1, phaseCount, completed: finished },
    time,
    status: 'ready',
    effects: [],
    reducedMotion,
    preview: true,
    previewLocked: locked,
    previewUncleared: !finished,
  });
  c.restore();
}
