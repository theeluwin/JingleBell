import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../game/data.js';
import { noteScore, scoreColumns } from '../../game/note-score.js';
import { toTime, until } from '../helpers.mjs';
import { round } from './round.mjs';

test('same launch, one beat: preserve distinct hazards and mark a parryable voice', () => {
  const common = { launchAt: 1000, contactAt: 1800, scoreCueAt: 500 };
  const score = {
    groups: [
      { ...common, id: 1, count: 3 },
      { ...common, id: 2, count: 2, parryable: true, contactAt: 1700 },
      { ...common, id: 3, count: 1, launchAt: 1200 },
    ],
    hazards: [{ id: 4, kind: 'ring', cueAt: 400, contactAt: 1000 }],
  };
  const columns = scoreColumns(score, 1000);
  assert.equal(columns.length, 2);
  const first = columns[0];
  assert.deepEqual(first.groupIds, [1, 2]);
  assert.deepEqual(first.hazardIds, [4]);
  assert.equal(first.voices.length, 1);
  assert.equal(first.voices[0].count, 5);
  assert.ok(first.voices[0].parryable);
  assert.equal(first.status, 'strike');
  assert.equal(columns[1].status, 'cue');
  assert.equal(scoreColumns(score, 1000 + CONFIG.strikeTail + 1)[0].status, 'spent');
});

test('the printed beat matches the actual telegraph and launch', () => {
  const { game, score } = round('gatekeeper');
  const beat = noteScore(score, score.startedAt).columns[0];
  const { at, cueAt, groupIds } = beat;
  assert.ok(cueAt < at);
  toTime(game, at, 50);
  const tells = game.events.filter((e) => e.type === 'noteTell' && groupIds.includes(e.groupId));
  assert.equal(tells.length, 1);
  assert.equal(tells[0].time, cueAt);
  assert.equal(tells[0].tellDuration, at - cueAt);
  const launches = game.events.filter((e) => e.type === 'launch' && e.time === at);
  assert.deepEqual(
    launches.map((e) => e.groupId),
    groupIds
  );
  assert.equal(noteScore(score, at).columns[0].status, 'strike');
});

test('cancelling a printed note preserves spacing and earlier snapshots', () => {
  const { score } = round('gatekeeper');
  const before = noteScore(score, score.startedAt);
  score.groups[0].cleared = true;
  const after = noteScore(score, score.startedAt);
  assert.deepEqual(
    after.columns.map((c) => c.at),
    before.columns.map((c) => c.at)
  );
  assert.equal(after.columns[0].status, 'cancelled');
  assert.notEqual(before.columns[0].status, 'cancelled');
});

test('a lingering summon blocks the rest cue but is not printed twice', () => {
  const score = {
    startedAt: 0,
    attackEndAt: 800,
    endAt: 1500,
    groups: [],
    hazards: [{ id: 1, kind: 'orbit', carried: true, endAt: 1000 }],
  };
  assert.deepEqual(noteScore(score, 900).columns, []);
  assert.equal(noteScore(score, 900).restActive, false);
  assert.equal(noteScore(score, 1100).restActive, true);
});

test('exterior candy keeps its reserved beat and locks its target before launch', () => {
  const { game, state, score } = round('crown', null, 3);
  const printed = scoreColumns(score, 0);
  until(game, () => state.bitSources.length > 0, score.endAt, 50);
  const slot = state.bitSources[0];
  const beat = printed.find((c) => c.extraIds.includes(slot.id));
  assert.ok(beat.symbols.some((s) => s.kind === 'candy'));
  assert.ok(slot.issued && !slot.fired);
  toTime(game, slot.lockAt, 50);
  const { targetX, targetY } = slot.lockedPath;
  game.setMove(1);
  toTime(game, beat.at, 50);
  const shot = state.bitProjectiles.find((p) => p.id === slot.id);
  assert.equal(slot.fireAt, beat.at);
  assert.equal(shot.parryable, false);
  assert.deepEqual([shot.targetX, shot.targetY], [targetX, targetY]);
});
