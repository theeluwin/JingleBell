// Development-only harness. No public query parameter or save manipulation.
import { GameEngine } from '/engine.js';
import { GameRenderer } from '/render.js';
import { BOSS_LIST, getBoss, PATTERNS } from '/data.js';
const $ = (id) => document.getElementById(id);
const renderer = new GameRenderer($('arena'));
const boss = $('boss'),
  phase = $('phase'),
  pattern = $('pattern'),
  seed = $('seed');
const bindings = {
  Space: 'action',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'jump',
  ArrowDown: 'hide',
};
const held = new Map();
let game,
  paused = false,
  last = performance.now();
function edge(key, action, down) {
  if (down === held.has(key)) return;
  const active = (a) => [...held.values()].includes(a);
  const before = active(action);
  if (down) held.set(key, action);
  else held.delete(key);
  if (before === active(action)) return;
  $(action).classList.toggle('pressed', down);
  if (action === 'action') down ? game.pressAction() : game.releaseAction();
  if (action === 'jump' && down) game.jump();
  if (action === 'hide') game.setHide(down);
  if (action === 'left' || action === 'right')
    game.setMove(Number(active('right')) - Number(active('left')));
}
function releaseAll() {
  for (const [key, action] of held) edge(key, action, false);
}
for (const action of Object.values(bindings)) {
  const el = $(action);
  el.onpointerdown = (e) => {
    el.setPointerCapture(e.pointerId);
    edge(e.pointerId, action, true);
  };
  el.onlostpointercapture =
    el.onpointerup =
    el.onpointercancel =
      (e) => edge(e.pointerId, action, false);
}
window.onkeydown = (e) => {
  if (!bindings[e.code] || ['INPUT', 'SELECT'].includes(e.target.tagName)) return;
  e.preventDefault();
  if (!e.repeat) edge(e.code, bindings[e.code], true);
};
window.onkeyup = (e) => {
  if (held.has(e.code)) edge(e.code, held.get(e.code), false);
};
window.onblur = () => {
  releaseAll();
  pause(true);
};
function pause(value) {
  paused = value;
  $('pause').textContent = paused ? '계속' : '정지';
}
function draw() {
  const v = game.getView(),
    e = game.state.encounter;
  renderer.draw(v);
  const text = [
    e?.name ?? '준비',
    Math.round(v.time) + ' ms',
    '공명 ' + v.stats.parries,
    '피격 ' + v.stats.damageTaken,
  ].join(' · ');
  if ($('status').value !== text) $('status').value = text;
}
function reset() {
  releaseAll();
  pause(false);
  game = new GameEngine({
    bossId: boss.value,
    patternId: pattern.value || null,
    practice: true,
    seed: Number(seed.value) || 1,
  });
  game.start();
  game.state.phase = Number(phase.value);
  last = performance.now();
  $('tell').textContent = PATTERNS[pattern.value]?.tell || getBoss(boss.value).description;
  const params = new URLSearchParams({
    boss: boss.value,
    phase: phase.value,
    pattern: pattern.value,
    seed: seed.value,
  });
  history.replaceState(null, '', '#' + params);
  draw();
}
function selectBoss() {
  const b = getBoss(boss.value);
  phase.replaceChildren(...b.phaseNormals.map((_, i) => new Option(String(i + 1), String(i + 1))));
  pattern.replaceChildren(
    new Option('페이즈 구성', ''),
    ...b.patterns.map((id) => new Option(PATTERNS[id].name, id))
  );
}
boss.replaceChildren(...BOSS_LIST.map((b) => new Option(b.name, b.id)));
const state = new URLSearchParams(location.hash.slice(1));
function restore(element) {
  const value = state.get(element.id);
  if ([...element.options].some((o) => o.value === value)) element.value = value;
}
restore(boss);
selectBoss();
restore(phase);
restore(pattern);
seed.value = state.get('seed') || '1';
boss.onchange = () => {
  selectBoss();
  reset();
};
phase.onchange = pattern.onchange = seed.onchange = $('restart').onclick = reset;
$('pause').onclick = () => pause(!paused);
$('step').onclick = () => {
  pause(true);
  game.update(1000 / 60);
  draw();
};
window.onresize = draw;
function frame(now) {
  if (!paused) {
    game.update(Math.max(0, Math.min(100, now - last)));
    draw();
  }
  last = now;
  requestAnimationFrame(frame);
}
reset();
requestAnimationFrame(frame);
