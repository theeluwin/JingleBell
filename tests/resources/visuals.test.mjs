import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGE_LIST } from '../../game/data.js';
import { buildPart } from '../../game/models/catalog.js';
import { getBellStageModel, bellMeshStats } from '../../game/bells.js';
import { phaseEdge, phaseSurface } from '../../game/paint.js';
import { storyTreeCamera } from '../../game/stage-tree.js';
import { lampAlpha } from '../../game/tree/materials.js';
import scene from '../../game/generated/scene.js';
import models from '../../game/generated/models.js';

test('each stage has a complete mesh with valid vertices and materials', () => {
  const stats = bellMeshStats();
  for (const { bellType } of STAGE_LIST) {
    const mesh = getBellStageModel(bellType);
    assert.equal(stats[bellType].instances, models.models[bellType].instances.length);
    assert.ok(mesh.vertices.length && mesh.faces.length, bellType);
    for (const xyz of mesh.vertices) assert.ok(xyz.every(Number.isFinite));
    for (const { indices, material } of mesh.faces) {
      assert.ok(mesh.palette[material], material);
      for (const i of indices) assert.ok(mesh.vertices[i], bellType);
    }
  }
});

test('omitting alternate panels cuts holes without changing the rest of a model', () => {
  const spec = {
    shape: 'lathe',
    segments: 8,
    profile: [
      [1, 1],
      [2, 0],
      [2, -1],
    ],
    bands: [['metal', 'lip'], 'inside'],
    at: [3, 4, 5],
    scale: [2, 1, 1],
  };
  const solid = buildPart(spec);
  const cut = buildPart({ ...spec, omit: { bands: [0], every: 2, offset: 1 } });
  assert.deepEqual(solid.vertices[0], [5, 5, 5]);
  assert.equal(solid.faces.length - cut.faces.length, 8);
  assert.ok(!cut.faces.some((face) => face.material === 'lip'));
  const interior = (mesh) => mesh.faces.filter((face) => face.material === 'inside');
  assert.deepEqual(interior(solid), interior(cut));
});

test('phase colors come from the scene and reduced motion fixes camera and lamp animation', () => {
  for (const [i, phase] of scene.phases.entries()) {
    assert.equal(phaseSurface(i + 1), phase.surface);
    assert.equal(phaseEdge(i + 1), phase.edge);
  }
  for (const time of [0, 1300, 9000]) {
    assert.equal(storyTreeCamera(time, { reducedMotion: true }).angle, scene.camera.story.angle);
    assert.equal(lampAlpha(time, true, 2), scene.light.lamp.reducedAlpha);
  }
});
