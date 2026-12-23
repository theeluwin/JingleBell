import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleHud } from '../../game/ui/battle-hud.js';
import { TUTORIAL_BOSS } from '../../game/data.js';
import { started, until } from '../helpers.mjs';

function element() {
  const classes = new Set();
  return {
    children: [],
    style: {},
    hidden: false,
    disabled: false,
    textContent: '',
    ownerDocument: { createElement: element },
    classList: {
      contains: (key) => classes.has(key),
      toggle: (key, on) => (on ? classes.add(key) : classes.delete(key)),
    },
    setAttribute(key, value) {
      this[key] = String(value);
    },
    replaceChildren(...parts) {
      this.children = parts;
      this.textContent = parts.map((p) => p.textContent ?? p).join('');
    },
  };
}

function screen() {
  const nodes = new Map();
  function $(name) {
    if (!nodes.has(name)) nodes.set(name, element());
    return nodes.get(name);
  }
  $('lessonProgress').children = Array.from({ length: 4 }, element);
  $('lessonMarks').children = Array.from({ length: TUTORIAL_BOSS.breakThreshold }, element);
  $('lessonClock').firstElementChild = element();
  const controls = Object.fromEntries(['action', 'left', 'right', 'jump', 'hide'].map((k) => [k, $(k)]));
  const hud = createBattleHud({
    $,
    controls,
    lessonActionKey: $('key'),
    setText(node, text) {
      node.textContent = text;
    },
    setAttribute(node, key, value) {
      node.setAttribute(key, value);
    },
  });
  const draw = (view, input = 'keyboard') => {
    hud.updateTutorial(view, input);
    hud.updatePad(view);
  };
  return { $, draw };
}

test('the lesson keeps its initial input wording while visible and accessible progress agree', () => {
  for (const input of ['keyboard', 'touch']) {
    const { $, draw } = screen();
    const game = started({ bossId: TUTORIAL_BOSS.id });
    const start = game.getView();
    draw(start, input);
    const expected = input === 'touch' ? start.tutorial.touchPrompt : start.tutorial.prompt;
    assert.equal($('tuneLabel').textContent, expected.split('\n').at(-1));
    assert.ok($('action').classList.contains('lesson-focus'));
    assert.equal($('action')['aria-describedby'], 'tutorialHint');
    assert.ok($('jump').hidden && $('hide').hidden);
    game.pressAction();
    const live = until(game, (v) => v.boss.progress > 0.1);
    draw(live, input === 'touch' ? 'keyboard' : 'touch');
    assert.equal($('tuneLabel').textContent, expected.split('\n').at(-1));
    assert.equal($('tunePercent').textContent, $('lessonFill')['aria-valuenow'] + '%');
    assert.equal(Number($('lessonFill')['aria-valuenow']), Math.floor(live.boss.progress * 100 + 1e-8));
    assert.equal($('action')['aria-pressed'], 'true');
    assert.ok($('action').classList.contains('channeling'));
  }
});

test('the opening meter counts landed notes and updates the clock without replacing the hint', () => {
  const { $, draw } = screen();
  const game = started({ bossId: TUTORIAL_BOSS.id });
  game.pressAction();
  const view = until(game, (v) => v.tutorial?.unit === 'opening', 60000, 100);
  const required = view.tutorial.required;
  for (let landed = 0; landed <= required; landed++) {
    draw({ ...view, tutorial: { ...view.tutorial, landed } });
    const lit = $('lessonMarks').children.filter((mark) => mark.classList.contains('landed'));
    assert.equal(lit.length, landed);
  }
  const label = $('tuneLabel').children;
  for (const remaining of [1, 0.5, 0]) {
    draw({
      ...view,
      tutorial: { ...view.tutorial, landed: required, step: 'break_tune' },
      boss: { ...view.boss, breaking: true, openingProgressRemaining: remaining },
    });
    assert.equal($('lessonClock').firstElementChild.style.transform, 'scaleX(' + remaining + ')');
    assert.equal($('tuneLabel').children, label);
  }
});

test('leaving the tutorial clears prompts, and pause disables all battle buttons', () => {
  const { $, draw } = screen();
  draw(started({ bossId: TUTORIAL_BOSS.id }).getView());
  const game = started();
  draw(game.getView());
  assert.ok($('tutorialHint').hidden);
  assert.equal($('gameCanvas')['aria-describedby'], '');
  assert.ok(!$('jump').hidden && !$('hide').hidden);
  for (const paused of [true, false]) {
    if (paused) game.pause();
    else game.resume();
    draw(game.getView());
    assert.equal($('battleScreen').classList.contains('paused'), paused);
    for (const key of ['left', 'right', 'action', 'jump', 'hide']) assert.equal($(key).disabled, paused);
  }
});
