/** 튜토리얼과 입력 표시의 DOM 상태를 하나의 전투 화면에 묶는다. */
import { lessonButtonTarget } from '../tutorial.js';
import { setGameText } from '../terms.js';
export function createBattleHud({ $, controls, setText, setAttribute, lessonActionKey }) {
  const controlEntries = Object.entries(controls);
  let lastLife = '';
  // The break meter counts hits on the bell, never attempts at the rim.
  const lessonMarks = Array.from($('lessonMarks').children);
  function updateLessonGoal(boss, lesson) {
    const goal = $('lessonGoal'),
      visible = lesson?.unit === 'opening';
    if (goal.hidden === visible) goal.hidden = !visible;
    if (!visible) return;
    // Marks and clock always occupy the same space, including on retries.
    const open = boss.breaking,
      clock = $('lessonClock');
    goal.classList.toggle('open', open);
    for (let i = 0; i < lessonMarks.length; i++)
      lessonMarks[i].classList.toggle('landed', i < lesson.landed);
    clock.firstElementChild.style.transform =
      'scaleX(' + (open ? boss.openingProgressRemaining : 0) + ')';
  }
  const lessonBars = Array.from($('lessonProgress').children);
  let lastGuidedBoss = null,
    lastMessage = '',
    lessonKeyboard = true,
    lastChapter = '';
  let lastGuide = null,
    lastTarget = null,
    lastGuideStatus = '',
    lastOpening = false;
  function updateLessonProgress(lesson) {
    const key = lesson ? lesson.phase + '-' + lesson.chapter + '-' + (lesson.step === 'reset') : '';
    if (key === lastChapter) return;
    lastChapter = key;
    if (!lesson) return;
    setAttribute($('lessonProgress'), 'data-phase', lesson.phase);
    lessonBars.forEach((bar, i) => {
      bar.hidden = i >= lesson.chapters;
      bar.classList.toggle(
        'done',
        i < lesson.chapter || (i === lesson.chapter && lesson.step === 'reset')
      );
      bar.classList.toggle('current', i === lesson.chapter && lesson.step !== 'reset');
    });
  }
  // Keep the last line in the card, with a fixed-width fill readout.
  // Its accessible value lives outside the polite region, so a reader
  // doesn't repeat the instructions at every change of percentage.
  const tuneGoal = $('tuneGoal'),
    tunePercent = $('tunePercent'),
    lessonFill = $('lessonFill');
  let goalPercent = -1;
  function updateTutorial(v, tutorialInput) {
    if (!v.boss.tutorial && lastGuidedBoss === false) return;
    const guided = !!v.boss.tutorial && !v.patternId;
    const lesson = v.tutorial,
      hint = $('tutorialHint'),
      screen = $('battleScreen');
    const visible =
      !!lesson?.prompt && !v.boss.transitioning && !['finishing', 'won'].includes(v.status);
    const remind = lesson?.remindTune === true;
    const cue = remind ? 'hold' : visible ? lesson.cue : '',
      message = visible ? lesson.message : '';
    const target = remind
      ? 'action'
      : visible && v.status === 'playing'
        ? lessonButtonTarget(lesson, v.player.moveIntent)
        : null;
    const goalVisible = visible && lesson.step !== 'intro';
    if (goalVisible) {
      const percent = lesson.step === 'reset' ? 100 : Math.floor(v.boss.progress * 100 + 1e-8);
      if (percent !== goalPercent) {
        goalPercent = percent;
        setText(tunePercent, percent + '%');
        setAttribute(lessonFill, 'aria-valuenow', percent);
      }
    }
    const prev = lastGuide;
    if (
      lastGuidedBoss === guided &&
      v.status === lastGuideStatus &&
      message === lastMessage &&
      lastTarget === target &&
      prev?.round === lesson?.round &&
      prev?.step === lesson?.step &&
      prev?.cue === lesson?.cue &&
      prev?.timingNow === lesson?.timingNow &&
      prev?.remindTune === lesson?.remindTune &&
      prev?.landed === lesson?.landed &&
      lastOpening === v.boss.breaking
    ) {
      if (v.boss.breaking && lesson?.unit === 'opening')
        $('lessonClock').firstElementChild.style.transform =
          'scaleX(' + v.boss.openingProgressRemaining + ')';
      return;
    }
    lastGuidedBoss = guided;
    lastTarget = target;
    lastGuideStatus = v.status;
    lastGuide = lesson;
    lastOpening = v.boss.breaking;
    // Keep the wording stable even if a player switches input mid-exercise.
    if (message !== lastMessage) {
      lastMessage = message;
      lessonKeyboard = tutorialInput === 'keyboard';
    }
    const keyboard = message ? lessonKeyboard : tutorialInput === 'keyboard';
    updateLessonProgress(visible ? lesson : null);
    setAttribute(screen, 'data-tutorial', guided);
    setAttribute(screen, 'data-solo', guided && v.boss.phase === 2);
    if (controls.jump.hidden !== guided) controls.jump.hidden = controls.hide.hidden = guided;
    setAttribute(screen, 'data-lesson-cue', cue);
    // Two or three authored lines. Only the last one receives the mint
    // emphasis. Never insert or replace text in reaction to a key press.
    const text = visible ? (keyboard ? lesson.prompt : lesson.touchPrompt) : '';
    const lines = text.split('\n');
    const goal = goalVisible ? lines.pop() : '';
    setGameText($('lessonAction'), lines.pop() || '');
    setGameText($('lessonReason'), lines[0] || '');
    setGameText($('tuneLabel'), goal);
    if (tuneGoal.hidden === goalVisible) tuneGoal.hidden = lessonFill.hidden = !goalVisible;
    setAttribute(hint, 'data-visual', visible ? lesson.visual : '');
    setAttribute(tuneGoal, 'data-remind', remind);
    updateLessonGoal(v.boss, visible ? lesson : null);
    if (hint.hidden === visible) hint.hidden = !visible;
    const description = visible ? 'tutorialHint' : '';
    setAttribute($('gameCanvas'), 'aria-describedby', description);
    setText(
      lessonActionKey,
      cue === 'release' ? '놓기' : keyboard ? 'Space' : cue === 'tap' ? '짧게' : '길게'
    );
    for (const [name, button] of controlEntries) {
      const focused = target === name || (target === 'both' && (name === 'left' || name === 'right'));
      button.classList.toggle('lesson-focus', focused);
      button.classList.toggle('lesson-now', focused && name === 'action' && lesson.timingNow === true);
      setAttribute(button, 'aria-describedby', focused ? description : '');
    }
  }

  let lastFill = 0,
    lastPad = null;
  function updatePad(v, battleEntry) {
    const p = v.player,
      t = p.tune || {},
      playing = v.status === 'playing',
      finishing = v.status === 'finishing';
    const scale =
      t.stage === 'channel' ? 1 : t.stage === 'warmup' ? Math.max(0, Math.min(1, t.progress || 0)) : 0;
    if (scale !== lastFill) {
      $('actionFill').style.transform = 'scaleY(' + scale + ')';
      lastFill = scale;
    }
    const boost = !!t.boost || !!p.echo,
      shocked = p.shockRemaining > 0,
      lesson = !!v.tutorial;
    const prev = lastPad;
    if (
      prev &&
      prev.status === v.status &&
      prev.mode === p.mode &&
      prev.stage === t.stage &&
      prev.boost === boost &&
      prev.parry === p.parryActive &&
      prev.held === p.actionHeld &&
      prev.resume === p.needsResumeHide &&
      prev.shocked === shocked &&
      prev.lesson === lesson &&
      prev.entry === !!battleEntry &&
      prev.life === p.life &&
      prev.maxLife === p.maxLife
    )
      return;
    lastPad = {
      status: v.status,
      mode: p.mode,
      stage: t.stage,
      boost,
      parry: p.parryActive,
      held: p.actionHeld,
      resume: p.needsResumeHide,
      shocked,
      lesson,
      entry: !!battleEntry,
      life: p.life,
      maxLife: p.maxLife,
    };
    const life = p.life + '/' + p.maxLife;
    setAttribute(
      $('gameCanvas'),
      'aria-label',
      v.tutorial
        ? '고양이 방울'
        : `굽쇠는 아래에 고정됩니다 · 검은 음표는 피하고 황금 음표에 공명하세요${p.shockRemaining > 0 ? ' · 감전으로 잠시 좌우로 움직일 수 없습니다' : ''}`
    );
    if (lastLife !== life) {
      lastLife = life;
      setAttribute($('lifePips'), 'aria-label', `집중 ${p.life} / ${p.maxLife}`);
    }
    const battle = $('battleScreen'),
      menu = $('battleMenu'),
      blockMenu = finishing || v.status === 'lost' || !!battleEntry;
    battle.classList.toggle('paused', v.status === 'paused');
    battle.classList.toggle('finishing', finishing || v.status === 'won' || v.status === 'lost');
    if (menu.disabled !== blockMenu) menu.disabled = blockMenu;
    for (const [, node] of controlEntries) if (node.disabled === playing) node.disabled = !playing;
    controls.jump.classList.toggle('state-on', p.mode === 'jump');
    controls.hide.classList.toggle(
      'state-on',
      ['hidden', 'retracting'].includes(p.mode) || p.needsResumeHide
    );
    controls.hide.classList.toggle('resume-needed', !!p.needsResumeHide);
    const action = controls.action;
    action.classList.toggle('active', !!p.parryActive);
    action.classList.toggle('channeling', t.stage === 'channel');
    action.classList.toggle('warming', t.stage === 'warmup');
    action.classList.toggle('boost', !!t.boost || !!p.echo);
    action.classList.toggle('stunned', p.mode === 'stunned');
    setAttribute(action, 'aria-pressed', !!p.actionHeld);
  }

  return {
    updateTutorial,
    updatePad,
    reset() {
      lastLife = '';
      lastPad = null;
    },
  };
}
