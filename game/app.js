import { createBattleHud } from './ui/battle-hud.js';
import { setGameText } from './terms.js';
import { BOSS_CARDS, drawBossCard } from './boss-cards.js';
import { GameEngine } from './engine.js';
import { STAGE_LIST } from './data.js';
import { DefeatScene } from './defeat.js';
import { GameRenderer } from './render.js';
import { drawBellPreview } from './bells.js';
import { StageTreeRenderer } from './stage-tree.js';
import {
  BellArrival,
  createTrackCredit,
  releaseOverlay,
  BATTLE_ENTRY_DURATION,
  BATTLE_ENTRY_REDUCED_DURATION,
} from './battle-entry.js';
import { GameAudio } from './audio.js';
import { MENU_TRACK, MUSIC_TRACKS, musicStateForScene, musicTrackForScene } from './music.js';
import {
  selectRecordMode,
  isStageUnlocked,
  clearStage,
  nextAvailableStage,
  totalBestTime,
  formatClearTime,
} from './progress.js';
import { BattleInput, InputGate } from './input-gate.js';

const $ = (id) => document.getElementById(id),
  ids = STAGE_LIST.map((b) => b.id);
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};
const inputGate = new InputGate(),
  battleInput = new BattleInput();
// Keep earned records. Retired prototype options must never affect a new run.
const progressKey = 'jingle-bell-progress-v1';
const oldProgress = read('winter-bells-ornaments-v1', read('orbit-parry-ornaments-v1', []));
let progress = selectRecordMode(read(progressKey, oldProgress), ids, 'single');
write(progressKey, progress);
const engine = new GameEngine(),
  renderer = new GameRenderer($('gameCanvas')),
  audio = new GameAudio();
const stageTree = new StageTreeRenderer($('stageTree')),
  storyTree = new StageTreeRenderer($('storyTree'));
audio.setEnabled(read('orbit-parry-sound-v1', true) !== false);
const screens = {
  home: $('homeScreen'),
  story: $('storyScreen'),
  stage: $('stageScreen'),
  battle: $('battleScreen'),
};
renderer.observeSize();
const controls = {
  left: $('leftButton'),
  right: $('rightButton'),
  jump: $('jumpButton'),
  hide: $('hideButton'),
  action: $('actionButton'),
};
const bindings = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'jump',
  KeyW: 'jump',
  ArrowDown: 'hide',
  KeyS: 'hide',
  Space: 'action',
  KeyZ: 'action',
  KeyJ: 'action',
};
const keys = new Map(),
  pointers = new Map(),
  feedbackAnimations = new Map();
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let tutorialInput = window.matchMedia('(pointer: coarse)').matches ? 'pointer' : 'keyboard';
const lessonActionKey = document.createElement('span');
lessonActionKey.className = 'lesson-key';
lessonActionKey.setAttribute('aria-hidden', 'true');
controls.action.append(lessonActionKey);
const hurtWash = document.createElement('div');
hurtWash.className = 'viewport-hurt';
hurtWash.setAttribute('aria-hidden', 'true');
document.body.append(hurtWash);
const departureCanvas = document.createElement('canvas'),
  arrivalCanvas = document.createElement('canvas');
for (const canvas of [departureCanvas, arrivalCanvas]) {
  canvas.className = 'battle-arrival';
  canvas.hidden = true;
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
}
const arrival = new BellArrival(arrivalCanvas);
const defeatCanvas = document.createElement('canvas');
defeatCanvas.hidden = true;
defeatCanvas.setAttribute('aria-hidden', 'true');
defeatCanvas.style.pointerEvents = 'none';
$('arena').append(defeatCanvas);
const defeat = new DefeatScene(defeatCanvas);
let hurtWashAnimation = null,
  hurtWashTimer = 0;
let battleEntry = null,
  windowFocused = true,
  lastFinaleId = null;
let screen = 'home',
  stageIndex = Math.max(0, ids.indexOf(nextAvailableStage(progress, ids))),
  view = engine.getView(),
  lastFrame = performance.now(),
  lastEventId = 0,
  previousStatus = 'ready',
  resultWon = false,
  swipeStart = null,
  swipedUntil = 0,
  stageSettled = false,
  stageScene = null;
const setText = (node, text) => {
  text = String(text ?? '');
  if (node.textContent !== text) node.textContent = text;
};
const setAttribute = (node, name, value) => {
  value = String(value);
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
};
const has = (action) => {
  for (const down of keys.values()) if (down === action) return true;
  for (const pointer of pointers.values()) if (pointer.action === action) return true;
  return false;
};
function releasePointer(id, item) {
  try {
    if (item.element.hasPointerCapture(id)) item.element.releasePointerCapture(id);
  } catch {}
}
const trackCredit = createTrackCredit($('trackCredit'));
function syncMusic() {
  const scene = musicStateForScene(screen, engine.state, document.hidden || !windowFocused);
  audio.setMusicState(scene);
}
function stopAll({ keepDefeat = false } = {}) {
  clearHurtWash();
  inputGate.boundary();
  battleInput.clear();
  const entries = [...pointers];
  pointers.clear();
  keys.clear();
  engine.setMove(0);
  engine.releaseAction();
  engine.setHide(false);
  audio.stop({ keepDefeat });
  for (const [id, item] of entries) releasePointer(id, item);
  for (const b of Object.values(controls)) b.classList.remove('held');
}
function blurControl() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
function setScreen(next) {
  defeat.clear();
  trackCredit.hide();
  if (next === 'battle') renderer.resetFrameBudget();
  clearBattleEntry();
  stopAll();
  if (screen === 'battle' && engine.state.status === 'playing') engine.pause();
  screen = next;
  for (const [key, node] of Object.entries(screens)) node.hidden = key !== next;
  for (const id of ['pauseOverlay', 'resultOverlay']) $(id).hidden = true;
  blurControl();
  if (next === 'stage') {
    stageSettled = reducedMotion.matches;
    renderStage();
    if (reducedMotion.matches) stageTree.setSelection(stageIndex, { immediate: true });
    else stageTree.reveal(stageIndex);
  }
  if (next === 'home') soundUI();
  syncMusic();
  lastFrame = performance.now();
}
function saveProgress() {
  write(progressKey, progress);
}
function openStory() {
  setScreen('story');
  $('storyContinue').focus({ preventScroll: true });
}
function openStages({ suggest = false } = {}) {
  if (suggest) stageIndex = Math.max(0, ids.indexOf(nextAvailableStage(progress, ids)));
  setScreen('stage');
}
function continueFromStory() {
  openStages({ suggest: true });
}
function chooseStage(index) {
  const next = Math.max(0, Math.min(STAGE_LIST.length - 1, index));
  if (next === stageIndex) return;
  inputGate.boundary();
  stageIndex = next;
  stageSettled = reducedMotion.matches;
  stageTree.setSelection(stageIndex, { immediate: reducedMotion.matches });
  renderStage();
}
function renderStage() {
  const b = STAGE_LIST[stageIndex],
    unlocked = isStageUnlocked(progress, b.id, ids),
    done = progress.cleared.includes(b.id);
  const track = musicTrackForScene('battle', b.id);
  if (unlocked && track !== MENU_TRACK) audio.preloadMusic(track);
  setText($('stageName'), b.name);
  const best = progress.bestTimesMs[b.id],
    total = totalBestTime(progress, ids);
  setText($('stageBest'), done && best ? `최고 ${formatClearTime(best)}` : '');
  setText($('campaignBest'), total ? `합계 ${formatClearTime(total)}` : '');
  $('campaignBest').hidden = total === null;
  $('stagePrev').disabled = stageIndex === 0;
  $('stageNext').disabled = stageIndex === STAGE_LIST.length - 1;
  $('stageStart').disabled = !unlocked || !stageSettled;
  $('stageBellButton').disabled = !unlocked || !stageSettled;
  setAttribute(
    $('stageBellButton'),
    'aria-label',
    `${b.name}${done ? ' · 조율 완료' : ''}${unlocked ? ' · 조율하기' : ' · 잠김'}`
  );
  setAttribute(
    $('stageTree'),
    'aria-label',
    `크리스마스 트리 · 선택한 종 ${b.name}${done ? ' · 조율 완료' : ''}${unlocked ? '' : ' · 잠김'}`
  );
  lastAnchor = null;
  stageScene = {
    stages: STAGE_LIST,
    cleared: progress.cleared,
    unlocked: ids.filter((id) => isStageUnlocked(progress, id, ids)),
    selectedIndex: stageIndex,
  };
}
let lastAnchor = null;
function drawStageTree(now, dt) {
  const scene = stageTree.draw({ ...stageScene, time: now, dt, reducedMotion: reducedMotion.matches });
  const anchor = scene?.selected || stageTree.getSelectionTarget(),
    settled = !!scene?.settled;
  if (anchor && anchor === lastAnchor && settled === stageSettled) return;
  lastAnchor = anchor;
  stageSettled = settled;
  const button = $('stageBellButton'),
    start = $('stageStart');
  const blocked = !stageSettled || !stageScene.unlocked.includes(ids[stageIndex]);
  const visible = settled && !!anchor?.visible;
  if (button.hidden === visible) button.hidden = !visible;
  if (button.disabled !== blocked) button.disabled = blocked;
  if (start.disabled !== blocked) start.disabled = blocked;
  if (!visible) return;
  // Position the focus target once, after the camera has settled.
  const style = button.style,
    dpr = globalThis.devicePixelRatio || 1;
  const px = (n) => Math.round(n * dpr) / dpr + 'px';
  const left = px(anchor.left),
    top = px(anchor.top),
    width = px(Math.max(44, anchor.width)),
    height = px(Math.max(44, anchor.height));
  if (style.left !== left) style.left = left;
  if (style.top !== top) style.top = top;
  if (style.width !== width) style.width = width;
  if (style.height !== height) style.height = height;
}
function enterSelectedStage() {
  if (screen === 'stage' && stageSettled && performance.now() > swipedUntil) beginBattle();
}
function clearBattleEntry() {
  hud.reset();
  battleEntry = null;
  releaseOverlay(arrivalCanvas);
  releaseOverlay(departureCanvas);
  $('battleScreen').classList.remove('entering');
  $('battleScreen').style.removeProperty('--entry-controls');
  setAttribute($('battleScreen'), 'aria-busy', false);
}
function startPreparedBattle() {
  clearBattleEntry();
  stopAll();
  engine.start();
  previousStatus = 'playing';
  hud.reset();
  view = engine.getView();
  updateBattle(view);
  renderer.draw(view);
  lastFrame = performance.now();
}
function entrySourceRect(entry) {
  const sx = window.innerWidth / entry.viewport.width,
    sy = window.innerHeight / entry.viewport.height,
    k = Math.min(sx, sy),
    r = entry.sourceRect;
  return {
    left: (r.left + r.width / 2) * sx - (r.width * k) / 2,
    top: (r.top + r.height / 2) * sy - (r.height * k) / 2,
    width: r.width * k,
    height: r.height * k,
    scaleX: k,
    scaleY: k,
  };
}
function drawBattleEntry(dt) {
  const entry = battleEntry;
  if (!entry) return;
  if (!document.hidden && windowFocused) entry.elapsed += dt;
  const progress = Math.min(1, entry.elapsed / entry.duration);
  if (progress >= 1) {
    startPreparedBattle();
    return;
  }
  renderer.drawEntry(view, progress);
  const targetRect = $('gameCanvas').getBoundingClientRect(),
    targetKey = `${targetRect.width}:${targetRect.height}:${renderer.dpr}`;
  if (entry.targetKey !== targetKey) {
    entry.target = renderer.captureEntryBell(view);
    entry.targetKey = targetKey;
  }
  const sourceRect = entrySourceRect(entry),
    fade = Math.max(0, 1 - progress / (entry.reducedMotion ? 1 : 0.5));
  if (fade > 0) {
    // Snapshot once at the size of the tree, not at viewport resolution
    // on every frame. Resize and fade that same layer in the compositor.
    const style = departureCanvas.style;
    if (!entry.backdropReady) {
      departureCanvas.width = entry.backdrop.width;
      departureCanvas.height = entry.backdrop.height;
      departureCanvas.getContext('2d').drawImage(entry.backdrop, 0, 0);
      entry.backdropReady = true;
    }
    if (entry.screenW !== window.innerWidth || entry.screenH !== window.innerHeight) {
      entry.screenW = window.innerWidth;
      entry.screenH = window.innerHeight;
      style.width = sourceRect.width + 'px';
      style.height = sourceRect.height + 'px';
      style.transform = 'translate3d(' + sourceRect.left + 'px,' + sourceRect.top + 'px,0)';
    }
    style.opacity = String(fade * fade);
  } else if (entry.backdrop) {
    releaseOverlay(departureCanvas);
    entry.backdrop = null;
  }
  arrival.draw({
    source: entry.source,
    sourceRect,
    target: entry.target,
    targetRect,
    progress,
    reducedMotion: entry.reducedMotion,
  });
  const opacity = Math.max(0, Math.min(1, (progress - 0.64) / 0.3));
  if (opacity !== entry.opacity) {
    entry.opacity = opacity;
    $('battleScreen').style.setProperty('--entry-controls', opacity);
  }
}
let pendingEntry = null;
function showCardPage(page) {
  const { boss } = pendingEntry,
    pages = BOSS_CARDS[boss.id];
  if (!pages[page]) return;
  pendingEntry.page = page;
  inputGate.boundary();
  setText($('bossCardTitle'), boss.name);
  setGameText($('bossCardText'), pages[page]);
  $('bossCardBack').hidden = !page;
  $('bossCardProgress').hidden = pages.length === 1;
  setText($('bossCardProgress'), `${page + 1} / ${pages.length}`);
  setGameText($('bossCardStart').querySelector('span'), page + 1 < pages.length ? '다음' : '조율하기');
  drawBossCard($('bossCardImage'), boss, page);
  $('bossCardStart').focus({ preventScroll: true });
}
function openBossCard(bossId) {
  const boss = STAGE_LIST.find((b) => b.id === bossId);
  pendingEntry = { boss, previous: document.activeElement, page: 0 };
  $('app').inert = true;
  $('bossCardOverlay').hidden = false;
  showCardPage(0);
  engine.preparePatternCatalog(boss.id);
}
function closeBossCard(accepted = false) {
  if (!pendingEntry) return;
  const { boss, previous, page } = pendingEntry;
  if (accepted && page + 1 < BOSS_CARDS[boss.id].length) {
    showCardPage(page + 1);
    return;
  }
  pendingEntry = null;
  inputGate.boundary();
  $('bossCardOverlay').hidden = true;
  $('app').inert = false;
  if (accepted) {
    beginBattle(boss.id, true);
    return;
  }
  previous?.focus({ preventScroll: true });
}
$('bossCardBack').addEventListener('click', () => showCardPage(pendingEntry.page - 1));
$('bossCardClose').addEventListener('click', () => closeBossCard());
$('bossCardStart').addEventListener('click', () => closeBossCard(true));
function beginBattle(bossId = ids[stageIndex], cardsRead = false) {
  if (pendingEntry || !isStageUnlocked(progress, bossId, ids)) return;
  if (screen === 'stage' && !cardsRead && BOSS_CARDS[bossId]?.length) {
    openBossCard(bossId);
    return;
  }
  const source = screen === 'stage' ? stageTree.snapshotSelectedBell() : null,
    departure = source
      ? {
          source,
          backdrop: stageTree.snapshotBackdrop(),
          sourceRect: $('stageTree').getBoundingClientRect(),
          viewport: { width: window.innerWidth, height: window.innerHeight },
        }
      : null;
  stopAll();
  engine.selectBoss(bossId);
  setScreen('battle');
  audio.unlock();
  hud.reset();
  view = engine.getView();
  const track = MUSIC_TRACKS[musicTrackForScene('battle', bossId)];
  if (track.showCredit) {
    setText($('trackTitle'), track.title);
    setText($('trackComposer'), track.composer);
    $('trackByline').hidden = !track.composer;
    trackCredit.show(reducedMotion.matches);
  }
  if (departure?.backdrop) {
    battleEntry = {
      ...departure,
      elapsed: 0,
      duration: reducedMotion.matches ? BATTLE_ENTRY_REDUCED_DURATION : BATTLE_ENTRY_DURATION,
      reducedMotion: reducedMotion.matches,
    };
    arrivalCanvas.hidden = false;
    departureCanvas.hidden = false;
    $('battleScreen').classList.add('entering');
    setAttribute($('battleScreen'), 'aria-busy', true);
    updateBattle(view);
    drawBattleEntry(0);
    lastFrame = performance.now();
  } else startPreparedBattle();
}
function retryBattle() {
  beginBattle(view.bossId);
}
function exitBattle() {
  stageIndex = Math.max(0, ids.indexOf(view.bossId));
  openStages();
}
function pauseBattle() {
  if (screen !== 'battle' || engine.state.status !== 'playing') return;
  stopAll();
  engine.pause();
  view = engine.getView();
  syncMusic();
  $('pauseBossName').textContent = view.boss.name;
  $('pauseOverlay').hidden = false;
  updateBattle(view);
  $('resumeButton').focus({ preventScroll: true });
}
function resumeBattle() {
  if (screen !== 'battle' || engine.state.status !== 'paused') return;
  stopAll();
  $('pauseOverlay').hidden = true;
  engine.resume();
  audio.unlock();
  lastFrame = performance.now();
  blurControl();
  view = engine.getView();
  syncMusic();
  updateBattle(view);
}
function showResult(v) {
  stopAll({ keepDefeat: v.status === 'lost' });
  $('pauseOverlay').hidden = true;
  $('resultOverlay').hidden = false;
  const won = v.status === 'won',
    oldBest = progress.bestTimesMs[v.bossId];
  if (won) {
    progress = clearStage(progress, v.bossId, ids, { elapsedMs: v.stats.elapsedMs });
    saveProgress();
  }
  resultWon = won;
  const all = won && progress.cleared.length === ids.length;
  const timed = won && progress.bestTimesMs[v.bossId],
    newBest = timed && (!oldBest || v.stats.elapsedMs < oldBest);
  const message = timed ? `${newBest ? '최고 ' : ''}${formatClearTime(v.stats.elapsedMs)}` : '';
  $('resultOverlay').querySelector('.result-card').classList.toggle('failed', !won);
  setText($('resultKicker'), v.boss.name);
  setGameText($('resultTitle'), won ? (all ? '모든 종 조율 완료' : '조율 완료') : '다시 도전');
  setText($('resultMessage'), message);
  $('resultMessage').hidden = !message;
  setText($('resultPrimary').querySelector('span'), won ? '나가기' : '다시하기');
  setText($('resultSecondary'), won ? '다시하기' : '나가기');
  $('resultPrimary').focus({ preventScroll: true });
}
const hud = createBattleHud({ $, controls, setText, setAttribute, lessonActionKey });
function updateBattle(v) {
  const finale = v.finale || null,
    finaleId = finale ? `${v.bossId}:${finale.startedAt}` : null;
  // The last held tuning input belongs to the battle, not to its final reply.
  // Keep the same identity across pause/resume; require one new gesture.
  if (finaleId && finaleId !== lastFinaleId) {
    stopAll();
    blurControl();
  }
  lastFinaleId = finaleId;
  setAttribute($('battleScreen'), 'data-finale-stage', finale?.stage || '');
  setAttribute(
    controls.action,
    'aria-label',
    finale
      ? `마지막 공명 ${Math.min(finale.parries || 0, 3)} / ${finale.rounds || 3} · 금빛 구체와 붉은 답변 구체에 맞춰 각각 누르고 놓으세요`
      : '공명과 조율 · 한 번 누르면 공명, 계속 누르면 예열 후 조율'
  );
  const finishing = v.status === 'finishing';
  hud.updateTutorial(v, tutorialInput);
  hud.updatePad(v, battleEntry);
  if (v.status !== previousStatus) {
    previousStatus = v.status;
    if (finishing || v.status === 'lost') {
      stopAll();
      blurControl();
    }
    if (v.status === 'won') showResult(v);
    if (v.status === 'lost') defeat.start(renderer, v.player, reducedMotion.matches);
  }
}
// Apply the button response immediately. The next paint uses one combat
// snapshot, with every physical press and release in its own time slice.
function controlEdge(action, held, event) {
  controls[action].classList.toggle('held', held);
  if (action === 'left' || action === 'right') {
    battleInput.push('move', Number(has('right')) - Number(has('left')), event.timeStamp);
  } else if (action !== 'jump' || held) battleInput.push(action, held, event.timeStamp);
}
for (const [action, node] of Object.entries(controls)) {
  node.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (screen !== 'battle' || engine.state.status !== 'playing' || pointers.has(event.pointerId))
      return;
    tutorialInput = 'pointer';
    const wasHeld = has(action);
    pointers.set(event.pointerId, { action, element: node });
    try {
      node.setPointerCapture(event.pointerId);
    } catch {}
    if (!wasHeld) controlEdge(action, true, event);
  });
  const end = (event) => {
    const item = pointers.get(event.pointerId);
    if (!item) return;
    event.preventDefault();
    pointers.delete(event.pointerId);
    releasePointer(event.pointerId, item);
    if (!has(item.action)) controlEdge(item.action, false, event);
  };
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
  node.addEventListener('lostpointercapture', end);
  node.addEventListener('contextmenu', (event) => event.preventDefault());
}
function activeModal() {
  return ['bossCardOverlay', 'pauseOverlay', 'resultOverlay'].map($).find((n) => !n.hidden) || null;
}
const swallow = (event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};
// Capture before button default actions, including the keyup-generated Space click.
document.addEventListener(
  'keydown',
  (event) => {
    if (!inputGate.keyDown(event.code, { repeat: event.repeat })) swallow(event);
    else if (!event.repeat && audio.context?.state !== 'running') audio.unlock();
  },
  true
);
document.addEventListener(
  'keyup',
  (event) => {
    if (!inputGate.keyUp(event.code)) swallow(event);
  },
  true
);
document.addEventListener(
  'pointerdown',
  (event) => {
    inputGate.pointerDown(event.pointerId);
    if (audio.context?.state !== 'running') audio.unlock();
  },
  true
);
document.addEventListener(
  'pointerup',
  (event) => {
    if (!inputGate.pointerUp(event.pointerId)) swallow(event);
  },
  true
);
document.addEventListener(
  'pointercancel',
  (event) => {
    if (!inputGate.pointerUp(event.pointerId, { cancelled: true })) swallow(event);
  },
  true
);
document.addEventListener(
  'click',
  (event) => {
    if (
      !inputGate.allowClick({
        detail: event.detail,
        pointerId: Number.isFinite(event.pointerId) ? event.pointerId : -1,
      })
    )
      swallow(event);
  },
  true
);
document.addEventListener('keydown', (event) => {
  const modal = activeModal();
  if (event.code === 'Tab' && modal) {
    const nodes = [
        ...modal.querySelectorAll(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]'
        ),
      ].filter((n) => n.offsetParent !== null),
      first = nodes[0],
      last = nodes.at(-1);
    if (
      nodes.length &&
      ((event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last))
    ) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
    return;
  }
  if (event.code === 'Escape') {
    event.preventDefault();
    if (event.repeat || defeat.active) return;
    if (pendingEntry) closeBossCard();
    else if (screen === 'battle') {
      if (view.status === 'paused') resumeBattle();
      else if (view.status === 'playing') pauseBattle();
      else if (view.status !== 'finishing') exitBattle();
    } else if (screen === 'stage' || screen === 'story') setScreen('home');
    return;
  }
  if (pendingEntry && ['ArrowLeft', 'ArrowRight'].includes(event.code)) {
    event.preventDefault();
    if (!event.repeat) showCardPage(pendingEntry.page + (event.code === 'ArrowLeft' ? -1 : 1));
    return;
  }
  const editing =
    event.target instanceof Element &&
    event.target.closest('input,select,textarea,[contenteditable="true"]');
  if (editing || modal) return;
  if (screen === 'stage' && ['ArrowLeft', 'ArrowRight'].includes(event.code)) {
    event.preventDefault();
    if (!event.repeat) chooseStage(stageIndex + (event.code === 'ArrowRight' ? 1 : -1));
    return;
  }
  if (screen === 'stage' && event.code === 'Enter' && !event.target.closest?.('button')) {
    event.preventDefault();
    if (!event.repeat) enterSelectedStage();
    return;
  }
  if (screen !== 'battle' || engine.state.status !== 'playing') return;
  const action = bindings[event.code];
  if (!action) return;
  event.preventDefault();
  if (event.repeat || keys.has(event.code)) return;
  tutorialInput = 'keyboard';
  const wasHeld = has(action);
  keys.set(event.code, action);
  if (!wasHeld) controlEdge(action, true, event);
});
document.addEventListener('keyup', (event) => {
  const action = keys.get(event.code);
  if (!action) return;
  event.preventDefault();
  keys.delete(event.code);
  if (!has(action)) controlEdge(action, false, event);
});
function loseFocus() {
  if (screen === 'battle' && engine.state.status === 'playing') pauseBattle();
  else stopAll();
  syncMusic();
}
window.addEventListener('blur', () => {
  windowFocused = false;
  loseFocus();
});
window.addEventListener('focus', () => {
  windowFocused = true;
  lastFrame = performance.now();
  syncMusic();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) loseFocus();
  else syncMusic();
});
window.addEventListener('pagehide', () => {
  loseFocus();
  audio.setMusicPaused(true);
});
window.addEventListener('pageshow', syncMusic);
$('stagePortrait').addEventListener('pointerdown', (e) => {
  swipeStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
$('stagePortrait').addEventListener('pointerup', (e) => {
  if (!swipeStart || swipeStart.id !== e.pointerId) return;
  const dx = e.clientX - swipeStart.x,
    dy = e.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    swipedUntil = performance.now() + 350;
    chooseStage(stageIndex + (dx < 0 ? 1 : -1));
  }
});
$('stagePortrait').addEventListener('pointercancel', () => {
  swipeStart = null;
});
$('stageTree').addEventListener('click', (e) => {
  if (performance.now() <= swipedUntil) return;
  const box = $('stageTree').getBoundingClientRect(),
    target = stageTree.hitTest(e.clientX - box.left, e.clientY - box.top);
  if (!target) return;
  if (target.index !== stageIndex) chooseStage(target.index);
  else enterSelectedStage();
});
$('stageBellButton').addEventListener('click', enterSelectedStage);
$('startButton').addEventListener('click', () => {
  audio.unlock();
  openStory();
});
$('storyReplay').addEventListener('click', openStory);
$('storyBack').addEventListener('click', () => setScreen('home'));
$('storyContinue').addEventListener('click', continueFromStory);
$('stageExit').addEventListener('click', () => setScreen('home'));
$('stagePrev').addEventListener('click', () => chooseStage(stageIndex - 1));
$('stageNext').addEventListener('click', () => chooseStage(stageIndex + 1));
$('stageStart').addEventListener('click', enterSelectedStage);
$('battleMenu').addEventListener('click', pauseBattle);
$('resumeButton').addEventListener('click', resumeBattle);
$('retryButton').addEventListener('click', retryBattle);
$('battleExit').addEventListener('click', exitBattle);
$('pauseOverlay').addEventListener('click', (e) => {
  if (e.target === $('pauseOverlay')) resumeBattle();
});
$('resultPrimary').addEventListener('click', () => (resultWon ? exitBattle() : retryBattle()));
$('resultSecondary').addEventListener('click', () => (resultWon ? retryBattle() : exitBattle()));
function soundUI() {
  $('soundButton').classList.toggle('muted', !audio.enabled);
  setAttribute($('soundButton'), 'aria-pressed', audio.enabled);
  setAttribute($('soundButton'), 'aria-label', audio.enabled ? '소리 끄기' : '소리 켜기');
}
$('soundButton').addEventListener('click', () => {
  audio.setEnabled(!audio.enabled);
  if (audio.enabled) audio.unlock();
  write('orbit-parry-sound-v1', audio.enabled);
  soundUI();
});
function pulse(node, keyframes, duration) {
  if (reducedMotion.matches || typeof node.animate !== 'function') return;
  feedbackAnimations.get(node)?.cancel();
  const a = node.animate(keyframes, { duration, easing: 'ease-out' });
  feedbackAnimations.set(node, a);
  a.onfinish = () => {
    if (feedbackAnimations.get(node) === a) feedbackAnimations.delete(node);
  };
}
function clearHurtWash() {
  hurtWashAnimation?.cancel();
  hurtWashAnimation = null;
  clearTimeout(hurtWashTimer);
  hurtWashTimer = 0;
  hurtWash.style.opacity = '0';
}
function flashHurtWash() {
  clearHurtWash();
  const opacity = reducedMotion.matches ? 0.45 : 1,
    duration = reducedMotion.matches ? 100 : 180;
  if (typeof hurtWash.animate === 'function') {
    const animation = hurtWash.animate([{ opacity }, { opacity: 0 }], { duration, easing: 'ease-out' });
    hurtWashAnimation = animation;
    animation.onfinish = () => {
      if (hurtWashAnimation === animation) hurtWashAnimation = null;
    };
  } else {
    hurtWash.style.opacity = String(opacity);
    hurtWashTimer = setTimeout(clearHurtWash, duration);
  }
}
function feedbackEvent(event) {
  if (event.type === 'parry')
    pulse(
      controls.action,
      [
        { filter: 'brightness(1.3)', outline: '4px solid #e4b342', outlineOffset: '2px' },
        { filter: 'brightness(1)', outline: '0px solid transparent', outlineOffset: '9px' },
      ],
      260
    );
  if (event.type === 'hurt' && event.damage !== false) {
    flashHurtWash();
    pulse(
      $('lifePips'),
      [
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(3px)', offset: 0.25 },
        { transform: 'translateX(0)' },
      ],
      240
    );
  }
}
function deliverEvents(v) {
  const { events, eventId } = engine;
  for (let i = Math.max(0, events.length - (eventId - lastEventId)); i < events.length; i++) {
    const event = events[i];
    if (event.id <= lastEventId) continue;
    if (v.status !== 'paused' && !document.hidden && (v.status !== 'lost' || event.type === 'lose')) {
      audio.event({
        ...event,
        speed: v.speed,
        bossId: v.bossId,
        bellType: v.boss.bellType,
        phase: event.phase ?? v.boss.phase,
        phaseCount: v.boss.phaseCount,
      });
      feedbackEvent(event);
    }
    lastEventId = event.id;
  }
}
function drawBattleFrame(now, dt, rawDt) {
  if (battleEntry) {
    drawBattleEntry(dt);
    return;
  }
  if (defeat.active) {
    if (document.hidden || !windowFocused) return;
    if (renderer.resize()) renderer.draw(view);
    if (defeat.advance(renderer, dt)) showResult(view);
    return;
  }
  const { status, needsResumeHide, needsResumeHold } = engine.state;
  const waiting =
    (needsResumeHide && view.player.needsResumeHide) || (needsResumeHold && view.player.needsResumeHold);
  if (
    status === view.status &&
    ((waiting && !battleInput.pending) || status === 'paused' || status === 'won' || status === 'lost')
  ) {
    // The last complete frame stays on the canvas until a resize or input.
    if (renderer.resize()) renderer.draw(view);
    return;
  }
  if (status === 'playing' && !document.hidden) renderer.observeFrame(rawDt);
  // Hitstop can consume a whole tick. Keep the previous paint on the screen
  // while still accounting for every millisecond and accepting new gestures.
  const intro = view.tutorial?.step === 'intro' && !battleInput.pending;
  const frozen =
    status === 'playing' &&
    engine.state.hitStopRemaining >= dt &&
    dt > 0 &&
    !view.tutorial &&
    !battleInput.pending &&
    view.time === engine.state.time &&
    engine.eventId === lastEventId;
  battleInput.advance(engine, now, dt, rawDt);
  if (
    (frozen || (intro && engine.state.lesson?.step === 'intro')) &&
    engine.state.time === view.time &&
    engine.state.status === status
  ) {
    if (renderer.resize()) renderer.draw(view);
    return;
  }
  view = engine.getView();
  // A normal hurt overlay would otherwise stick on the last combat frame.
  if (view.status === 'lost') view = { ...view, effects: view.effects.filter((e) => e.type !== 'hurt') };
  renderer.draw(view);
  updateBattle(view);
  deliverEvents(view);
  audio.update(view);
}
function frame(now) {
  // The rAF timestamp may predate an input already received by this callback.
  if (screen === 'battle') now = Math.max(now, performance.now());
  const rawDt = Math.max(0, now - lastFrame),
    dt = Math.min(100, rawDt);
  lastFrame = now;
  if (screen === 'battle') drawBattleFrame(now, dt, rawDt);
  else if (!document.hidden && !pendingEntry) {
    const time = reducedMotion.matches ? 0 : now;
    if (screen === 'home') drawBellPreview($('homeBell'), { bellType: 'jingle', time });
    else if (screen === 'story') storyTree.drawStory({ time, reducedMotion: reducedMotion.matches });
    else if (screen === 'stage') drawStageTree(now, dt);
  }
  syncMusic();
  requestAnimationFrame(frame);
}
for (const node of document.querySelectorAll('[data-game-text]')) setGameText(node, node.textContent);
renderStage();
soundUI();
setScreen('home');
requestAnimationFrame(frame);
