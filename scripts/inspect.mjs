// Use the real director and scheduler. Printing raw YAML would omit cue shifts,
// protected pairs, mirrored lanes and the fight's seeded phrase selection.
import { GameEngine } from '../game/engine.js';
import { BOSS_LIST, getBoss, PATTERNS } from '../game/data.js';
const [bossId = BOSS_LIST[0].id, phaseArg = '1', patternId, seedArg = '1'] = process.argv.slice(2);
const boss = getBoss(bossId),
  phase = Number(phaseArg),
  seed = Number(seedArg);
if (
  !boss ||
  boss.tutorial ||
  !Number.isInteger(phase) ||
  phase < 1 ||
  phase > boss.phaseCount ||
  (patternId && patternId !== '-' && !boss.patterns.includes(patternId)) ||
  !Number.isInteger(seed)
) {
  console.error('npm run inspect -- BOSS PHASE [PATTERN|-] [SEED]');
  for (const b of BOSS_LIST) console.log(b.id, b.patterns.join(' '));
  process.exit(1);
}
const e = new GameEngine({
  bossId,
  seed,
  practice: true,
  patternId: patternId === '-' ? null : patternId,
});
e.start();
e.state.phase = phase;
e._beginPattern();
const a = e.state.encounter,
  t = a.startedAt;
console.log(boss.name, '· phase', phase, '· seed', seed, '·', a.id, a.name);
console.log(a.parts?.map((p) => p.key).join(' + ') || 'Full score', '· ms · 60 Hz');
const n = (x) => Number(x.toFixed(2));
const rows = [
  ...a.groups.map((g) => ({
    attack: g.visual === 'soundArc' ? 'arc' : g.style,
    parry: g.parryable,
    rays: g.scoreCount,
    warning: n((g.scoreCueAt ?? g.aimPreviewAt ?? g.launchAt) - t),
    launch: n(g.launchAt - t),
    contact: n(g.contactAt - t),
  })),
  ...a.hazards.map((h) => ({
    attack: h.kind,
    parry: false,
    rays: h.arms ?? '-',
    warning: n(h.cueAt - t),
    launch: '-',
    contact: n(h.contactAt - t),
  })),
].sort((a, b) => a.contact - b.contact);
console.table(rows.map((r) => ({ ...r, frame: n(r.contact * 0.06) })));
console.log('Practice scores:', boss.normals.map((k) => k + ' (' + PATTERNS[k].name + ')').join(', '));
