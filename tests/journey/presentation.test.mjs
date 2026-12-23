import test from 'node:test';
import assert from 'node:assert/strict';
import { BOSS_LIST, STAGE_LIST } from '../../game/data.js';
import { StageTreeRenderer } from '../../game/stage-tree.js';
import { drawBossCard } from '../../game/boss-cards.js';
import { bellArrivalFrame } from '../../game/battle-entry.js';
import { GameRenderer, cloudRadius } from '../../game/render.js';
import { updateCameraAngle, worldToCamera } from '../../game/camera.js';
import { DefeatScene } from '../../game/defeat.js';
import { started, advance, approx, until } from '../helpers.mjs';

// Inspect vector drawing commands without requiring a browser or a native canvas.
function surface(width, height) {
  const stack = [];
  const ctx = {
    globalAlpha: 1,
    marks: 0,
    save() {
      stack.push(this.globalAlpha);
    },
    restore() {
      assert.ok(stack.length, 'unmatched canvas restore');
      this.globalAlpha = stack.pop();
    },
    fill() {
      this.marks++;
    },
    stroke() {
      this.marks++;
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };
  const paths = [
    'arc',
    'beginPath',
    'bezierCurveTo',
    'clearRect',
    'clip',
    'closePath',
    'drawImage',
    'ellipse',
    'fillRect',
    'lineTo',
    'moveTo',
    'quadraticCurveTo',
    'rect',
    'rotate',
    'roundRect',
    'scale',
    'setLineDash',
    'setTransform',
    'transform',
    'translate',
  ];
  for (const key of paths)
    ctx[key] = (...args) => {
      for (const n of args)
        if (typeof n === 'number' && !Number.isFinite(n)) assert.fail('invalid geometry in ' + key);
    };
  return {
    getBoundingClientRect: () => ({ width, height }),
    getContext: () => ctx,
    check() {
      assert.equal(stack.length, 0, 'unmatched canvas save');
      assert.ok(ctx.marks > 0, 'no visible vector marks');
      ctx.marks = 0;
    },
  };
}

test('story has no stage targets; each selected ornament can be hit on mobile and desktop', () => {
  const ids = STAGE_LIST.map((stage) => stage.id);
  for (const [w, h] of [
    [360, 420],
    [1024, 640],
  ]) {
    const tree = new StageTreeRenderer(surface(w, h));
    assert.equal(tree.drawStory({ reducedMotion: true }).anchors.length, 0);
    for (const [index, id] of ids.entries()) {
      const { selected, anchors } = tree.draw({
        selectedIndex: index,
        unlocked: ids.slice(0, index + 1),
        cleared: ids.slice(0, index),
        reducedMotion: true,
      });
      assert.equal(selected.id, id);
      assert.ok(selected.x > 0 && selected.x < w && selected.y > 0 && selected.y < h);
      assert.equal(tree.hitTest(selected.x, selected.y)?.id, id);
      for (const anchor of anchors) {
        assert.equal(anchor.locked, anchor.index > index);
        assert.equal(anchor.completed, anchor.index < index);
      }
    }
    tree.dispose();
    assert.equal(tree.getSelectionTarget(), null);
  }
});

test('rapid changes use the shortest tree turn and reduced motion settles immediately', () => {
  const tree = new StageTreeRenderer(surface(360, 420));
  const last = STAGE_LIST.length - 1;
  tree.setSelection(last);
  tree.advanceCamera(40, false);
  const pose = { ...tree.pose };
  tree.setSelection(1);
  assert.deepEqual(tree.motion.from, pose);
  assert.ok(Math.abs(tree.motion.target.angle - pose.angle) <= Math.PI);
  const end = tree.draw({ reducedMotion: true });
  assert.equal(end.settled, true);
  assert.equal(end.selected.id, STAGE_LIST[1].id);
});

test('each authored instruction card draws without relying on the displayed canvas size', () => {
  for (const boss of BOSS_LIST) {
    for (const [page, text] of (boss.cards ?? []).entries()) {
      const canvas = surface(0, 0);
      assert.ok(text.trim());
      drawBossCard(canvas, boss, page);
      assert.ok(canvas.width > canvas.height && canvas.height > 0);
      canvas.check();
    }
  }
});

test('battle entry crosses canvas coordinate spaces; reduced motion skips the flight', () => {
  const scene = {
    source: { left: 10, top: 20, width: 40, height: 60 },
    sourceRect: { left: 2, top: 4, scaleX: 2, scaleY: 3 },
    target: { left: 120, top: 130, width: 90, height: 100 },
    targetRect: { left: 4, top: 8 },
  };
  const start = bellArrivalFrame(scene);
  assert.deepEqual([start.left, start.top, start.width, start.height], [22, 64, 80, 180]);
  const end = bellArrivalFrame({ ...scene, progress: 1 });
  const reduced = bellArrivalFrame({ ...scene, reducedMotion: true });
  for (const pose of [end, reduced]) {
    approx(pose.left, 124);
    approx(pose.top, 138);
    approx(pose.rotation, 0);
    assert.equal(pose.sourceAlpha, 0);
  }
  assert.equal(end.targetAlpha, 1);
});

test('the camera follows the fork across the seam and leaves room to reverse inside a dead zone', () => {
  let camera = 0;
  for (let i = -20; i <= 20; i++) {
    const a = (i * Math.PI) / 10;
    camera = updateCameraAngle(a, camera);
    const p = worldToCamera(Math.cos(a), Math.sin(a), camera);
    approx(p.x, 0);
    approx(p.y, 1);
  }
  const width = Math.PI / 8;
  const edge = updateCameraAngle(Math.PI / 2 + 2 * width, 0, width);
  approx(edge, -width);
  approx(updateCameraAngle(Math.PI / 2 + width, edge, width), edge);
});

test('the tuning disk grows continuously from an empty field to the rim', () => {
  assert.equal(cloudRadius(0), 0);
  assert.equal(cloudRadius(1), 1);
  for (let i = 1; i <= 100; i++) assert.ok(cloudRadius(i / 100) > cloudRadius((i - 1) / 100));
});

test('the gold marker covers the eligible orbit segment and stays put until impact', () => {
  const game = started({ bossId: 'tutorial', seed: 1 });
  game.pressAction();
  const offer = until(game, (v) => v.tutorial?.unit === 'resonance', 60000, 50);
  game.releaseAction();
  const renderer = new GameRenderer(surface(360, 420));
  renderer.draw(offer);
  const { angle, circle } = renderer.tutorialGuide;
  const { targetHalfWidth, circleStart } = offer.tutorial;
  approx(circle.center - circle.radius, circleStart);
  for (const offset of [-targetHalfWidth, targetHalfWidth]) {
    const x = offer.player.radius * Math.cos(offset) - circle.center;
    const y = offer.player.radius * Math.sin(offset);
    approx(Math.hypot(x, y), circle.radius);
  }
  const cue = until(game, (v) => v.tutorial.timingNow, 5000, 10);
  renderer.draw(cue);
  assert.ok(renderer.tutorialGuide.timingNow);
  approx(renderer.tutorialGuide.angle, angle);
  assert.deepEqual(renderer.tutorialGuide.circle, circle);
});

test('each battle fits the viewport and drawing never advances the fight', () => {
  const canvas = surface(360, 420);
  const renderer = new GameRenderer(canvas);
  for (const { id } of STAGE_LIST) {
    const game = started({ bossId: id, seed: 1 });
    game.setMove(1);
    const view = advance(game, 1800, 32);
    const before = structuredClone(view);
    renderer.draw(view);
    canvas.check();
    assert.equal(renderer.camera, view.cameraAngle);
    assert.ok(renderer.r > 0 && renderer.r * 2 < Math.min(renderer.w, renderer.h));
    assert.deepEqual(view, before);
    assert.equal(game.getView().time, before.time);
  }
});

test('defeat releases its overlay once, including in reduced motion', () => {
  const frame = new GameRenderer(surface(360, 420));
  const view = started().getView();
  frame.draw(view);
  for (const reduced of [false, true]) {
    const canvas = surface(360, 420);
    const scene = new DefeatScene(canvas);
    scene.start(frame, view.player, reduced);
    assert.equal(scene.advance(frame, scene.duration / 2), false);
    canvas.check();
    assert.equal(scene.advance(frame, scene.duration / 2), true);
    assert.ok(canvas.hidden);
    assert.equal(scene.advance(frame, scene.duration), false);
  }
});
