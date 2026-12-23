import assert from 'node:assert/strict';
import test from 'node:test';
import { BOSS_LIST, CONFIG, PATTERNS } from '../../game/data.js';
import { isSeeker, noteScore } from '../../game/note-score.js';
import { approx } from '../helpers.mjs';
import { round } from './round.mjs';

function checkTiming(score, projectiles) {
  const { startedAt, groups, hazards, soloWindows, attackEndAt, endAt, id } = score;
  assert.ok(attackEndAt > startedAt && endAt >= attackEndAt, id);
  for (const g of groups) {
    assert.ok(startedAt <= g.lockAt && g.lockAt <= g.launchAt, id);
    assert.ok(g.scoreCueAt <= g.launchAt && g.contactAt <= g.endAt, id);
    approx(g.contactAt - g.launchAt, g.travel);
    const rays = projectiles.filter((p) => p.groupId === g.id);
    assert.equal(rays.length, g.scoreCount, id);
    for (const p of rays) {
      approx(p.launchAt, g.launchAt);
      approx(p.contactAt, g.contactAt);
    }
  }
  for (const h of hazards) {
    assert.ok(h.cueAt >= startedAt && h.cueAt < h.contactAt && h.contactAt < h.endAt, id);
    for (const w of soloWindows)
      assert.ok(h.endAt <= w.start || h.cueAt >= w.end, `${id}: ${h.kind} overlaps a rally`);
    if (h.kind === 'spikes')
      for (const laser of hazards.filter((q) => q.kind === 'laser'))
        assert.ok(
          laser.endAt + CONFIG.soloClearance <= h.cueAt || h.endAt + CONFIG.soloClearance <= laser.cueAt,
          `${id}: overlapping laser and spikes`
        );
  }
  const seekers = groups.filter(isSeeker);
  for (const { launchAt } of seekers) {
    const live = seekers.filter((g) => g.launchAt <= launchAt && launchAt < g.endAt);
    assert.ok(live.reduce((n, g) => n + g.count, 0) <= CONFIG.maxHomingNotes, id);
  }
  for (const page of score.scoreBars ?? []) {
    const shown = noteScore(score, page.timeStart);
    assert.ok(shown.columns.length && shown.preview, id);
    assert.ok(shown.columns[0].at >= page.timeStart + CONFIG.pagePreview - 1e-7, id);
  }
}

for (const boss of BOSS_LIST) {
  test(`${boss.id}: all practice schedules align cues, shots and hits`, () => {
    assert.ok(boss.patterns.length);
    for (const pattern of boss.patterns) {
      const { state, score } = round(boss.id, pattern);
      assert.equal(score.id, pattern);
      if (PATTERNS[pattern].kind === 'normal') assert.ok(score.groups.length || score.hazards.length);
      else assert.equal(score.hazard.kind, PATTERNS[pattern].kind);
      checkTiming(score, state.projectiles);
    }
  });

  test(`${boss.id}: each phase opens as authored and composes compatible attacks`, () => {
    for (let phase = 1; phase <= boss.phaseCount; phase++) {
      const pool = boss.phaseNormals[phase - 1];
      const mode = boss.phaseModes[phase - 1];
      for (const seed of [17, 8192]) {
        const { game, state, score } = round(boss.id, null, phase, seed);
        if (mode !== 'sequence') assert.equal(score.id, boss.phaseOpeners[phase - 1]);
        let lastBurst = false;
        // Sample the director independently of survival or the player's clear speed.
        for (let i = 0; i < Math.max(8, pool.length * 2); i++) {
          if (i) {
            state.time = state.encounter.endAt;
            state.encounter = null;
            game._beginPattern();
          }
          const e = state.encounter;
          if (mode === 'sequence') assert.equal(e.id, pool[i % pool.length]);
          else assert.ok(pool.includes(e.id) || boss.specialCycle.includes(e.id), e.id);
          checkTiming(e, state.projectiles);
          const burst = e.hazards.some((h) => Number.isFinite(h.burstIndex));
          if (mode === 'mix') assert.ok(!(burst && lastBurst), 'consecutive laser barrages');
          lastBurst = burst;
        }
      }
    }
  });
}
