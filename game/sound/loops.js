import sound from '../generated/sound.js';
const { bells: BELLS, materials: SPECIAL_BELLS, sustain, electric, mix } = sound;
// Repeating an unchanged exponential target on each animation frame
// creates redundant automation events. New voices have fresh AudioParams.
const targets = new WeakMap();
function follow(param, value, time, decay) {
  const previous = targets.get(param);
  if (previous && previous.value === value && previous.decay === decay) return;
  param.setTargetAtTime(value, time, decay);
  if (previous) {
    previous.value = value;
    previous.decay = decay;
  } else targets.set(param, { value, decay });
}

// Only continuously audible voices are updated per frame. One-shot notes
// and contact sounds are dispatched by GameAudio.event().
export function update(audio, view) {
  audio.bellType = BELLS[view.boss?.bellType] ? view.boss.bellType : audio.bellType;
  const running =
      audio.enabled &&
      audio.context?.state === 'running' &&
      view.status === 'playing' &&
      !view.tutorial?.coaching,
    state = view.player.tune || { stage: 'idle' },
    tuneActive = running && ['warmup', 'channel'].includes(state.stage),
    pressureActive = running && view.player.mode === 'pressure' && !view.player.needsResumeHold;
  if (!tuneActive) audio.releaseLoop('tune');
  if (!pressureActive) audio.releaseLoop('pressure');
  audio.releaseLoop('laser');
  const audible =
    running &&
    !view.boss?.transitioning &&
    !view.boss?.breaking &&
    !view.player.needsResumeHide &&
    !view.player.needsResumeHold;
  const field =
    audible &&
    view.hazards?.find(
      (h) => h.kind === 'electric' && !h.visualOnly && !h.cancelled && view.time < h.endAt
    );
  try {
    const warning = field?.phase === 'tell';
    const current = warning ? electric.warning : electric.field;
    audio.syncCurrent(
      'electric',
      field ? current.rate : 0,
      current.gain,
      view.time,
      warning ? field.cueAt : field?.contactAt
    );
    audio.syncCurrent(
      'electricShock',
      audible && view.player.shockRemaining > 0 ? electric.shock.rate : 0,
      electric.shock.gain,
      view.time,
      audio.shockStartedAt
    );
  } catch {}
  if (!audio.context || audio.context.state !== 'running') return;
  const t = audio.context.currentTime,
    profile = BELLS[audio.bellType] || BELLS.jingle,
    duck = t < audio.duckUntil;
  follow(audio.ringBus.gain, duck ? mix.duck.bell : 1, t, 0.035);
  // Two gentle falling chimes mark the last part of the wreath without a HUD
  // number or a new attack-like beep. Pause does not replay a consumed chime.
  const buff = view.player.itemPower;
  if (!buff?.active) audio.powerWarning = 0;
  else if (running) {
    const stage = buff.remaining <= 650 ? 2 : buff.remaining <= 1600 ? 1 : 0;
    if (stage === 0) audio.powerWarning = 0;
    else if (stage > audio.powerWarning) {
      audio.powerWarning = stage;
      audio.bell(0.018, {
        pitch: stage === 1 ? 1.5 : 1.125,
        short: true,
        single: true,
        maxDuration: 0.25,
      });
    }
  }
  try {
    if (tuneActive) {
      if (audio.loops.tune && audio.loops.tune.bellType !== audio.bellType) audio.releaseLoop('tune');
      const loop = audio.loops.tune || audio.createLoop('tune'),
        warm = state.stage === 'warmup',
        progress = warm ? Math.max(0, Math.min(1, state.progress || 0)) : 1,
        intensity = Math.max(0, Math.min(1, state.intensity || 0)),
        powered = !!buff?.active;
      const powerRoot = Math.max(220, Math.min(440, profile.base)),
        ratios = [1 + 0.003 * (1 - progress), 2 - 0.004 * (1 - progress), 3],
        levels = powered ? sustain.power : sustain.tune;
      const frequencies = powered
        ? [powerRoot, powerRoot * 4 * (warm ? 0.98 + 0.02 * progress : 1), powerRoot * 4 + 5]
        : ratios.map((ratio) => profile.base * ratio);
      for (let i = 0; i < loop.sources.length; i++) {
        const source = loop.sources[i],
          type = powered && i === 0 ? 'triangle' : 'sine';
        if (source.type !== type) source.type = type;
        follow(source.frequency, frequencies[i], t, powered && warm ? 0.035 : 0.055);
        if (loop.parts?.[i]) follow(loop.parts[i].gain, levels[i], t, 0.055);
      }
      const level = powered
        ? warm
          ? 0.018 + 0.036 * progress
          : 0.052 + 0.02 * intensity
        : warm
          ? 0.006 + 0.012 * progress
          : 0.023 + 0.015 * intensity;
      follow(
        loop.gain.gain,
        level * (state.boost && !powered ? sustain.boost : 1) * (duck ? mix.duck.tune : 1),
        t,
        warm ? 0.04 : 0.025
      );
    }
    if (pressureActive) {
      const loop = audio.loops.pressure || audio.createLoop('pressure'),
        progress = Math.max(0, Math.min(1, view.player.holdProgress || 0)),
        root = SPECIAL_BELLS.pressure.base;
      const frequencies = [root * 0.75, root * 1.5 + 2 * (1 - progress), root * 2.25];
      for (let i = 0; i < loop.sources.length; i++)
        follow(loop.sources[i].frequency, frequencies[i], t, 0.04);
      follow(loop.gain.gain, (0.02 + 0.012 * progress) * (duck ? mix.duck.pressure : 1), t, 0.035);
    }
  } catch {}
}
