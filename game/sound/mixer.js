import sound from '../generated/sound.js';
import { currentGenerator, forkGenerator, prepareIdle } from './buffers.js';
import { GameMusic } from '../music.js';

// Web Audio output, voice lifetime and reusable buffers. One instance owns
// the entire SFX graph. GameMusic connects directly to the output.
export class Mixer {
  constructor() {
    this.enabled = true;
    this.context = null;
    this.master = null;
    this.ringBus = null;
    this.voices = new Set();
    this.protectedVoices = new Set();
    this.loops = { tune: null, pressure: null, laser: null };
    this.duckUntil = 0;
    this.noiseBuffers = new Map();
    this.noiseWarmScheduled = false;
    this.music = new GameMusic();
  }
  setEnabled(value) {
    this.enabled = !!value;
    this.music.setState({ enabled: this.enabled });
    if (!this.enabled) this.stop();
  }
  setMusicState({
    paused = this.music.paused,
    track = this.music.track,
    waitForOpening = this.music.waitForOpening,
  } = {}) {
    const wake = this.enabled && this.context && this.music.paused && !paused;
    this.music.setState({ enabled: this.enabled, paused, track, waitForOpening });
    if (wake) this.unlock();
  }
  setMusicPaused(paused) {
    this.setMusicState({ paused });
  }
  preloadMusic(track) {
    return this.enabled && this.context ? this.music.preload(track) : Promise.resolve(false);
  }
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.context) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        this.context = new Audio();
        this.master = this.context.createGain();
        this.master.gain.value = sound.mix.master;
        this.ringBus = this.context.createGain();
        this.ringBus.connect(this.master);
        const compressor = this.context.createDynamicsCompressor();
        for (const [name, value] of Object.entries(sound.mix.compressor)) compressor[name].value = value;
        this.master.connect(compressor);
        compressor.connect(this.context.destination);
      }
      this.music.attach(this.context);
      this.warmNoise();
      if (this.context.state !== 'running' && this.context.state !== 'closed')
        this.context
          .resume()
          .then(() => this.music.setState())
          .catch(() => {});
    } catch {}
  }
  warmNoise() {
    if (this.noiseWarmScheduled || !this.context) return;
    this.noiseWarmScheduled = true;
    // Prepare one texture per slice to keep the first menu responsive.
    const textures = [
      [0.66, 'wind'],
      [0.18, 'white'],
      [0.58, 'wind'],
      [0.035, 'white'],
      [0.26, 'white'],
    ];
    let index = 0;
    prepareIdle(
      () => {
        if (index < textures.length) {
          this.noiseBuffer(...textures[index++]);
          return false;
        }
        return this.defeatBuffer(256);
      },
      () => {
        this.noiseWarmScheduled = false;
        this.renderFork = null;
      }
    );
  }
  track(source, nodes = [], persistent = false) {
    this.voices.add(source);
    if (persistent) this.protectedVoices.add(source);
    source.onended = () => {
      if (source === this.defeatVoice) this.defeatVoice = null;
      this.voices.delete(source);
      this.protectedVoices.delete(source);
      try {
        source.disconnect();
        for (const node of nodes) node.disconnect();
      } catch {}
    };
    if (this.voices.size > 80) {
      const oldest = [...this.voices].find(
        (voice) => !this.protectedVoices.has(voice) && voice !== source
      );
      if (oldest) {
        try {
          oldest.stop();
        } catch {}
        this.voices.delete(oldest);
      }
    }
  }
  stop({ keepDefeat = false } = {}) {
    this.loops = { tune: null, pressure: null, laser: null };
    for (const source of this.voices) {
      if (keepDefeat && source === this.defeatVoice) continue;
      try {
        source.stop();
      } catch {}
      this.voices.delete(source);
      this.protectedVoices.delete(source);
    }
    if (!keepDefeat) this.defeatVoice = null;
    this.duckUntil = 0;
  }
  defeatBuffer(count = Infinity) {
    if (!this.forkBuffer) {
      const render = (this.renderFork ??= forkGenerator(this.context));
      this.forkBuffer = render(count);
      if (this.forkBuffer) this.renderFork = null;
    }
    return this.forkBuffer;
  }
  defeatChime() {
    const ctx = this.context;
    if (!this.enabled || ctx?.state !== 'running' || this.defeatVoice) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.defeatBuffer();
      source.connect(this.master);
      source.start(ctx.currentTime);
      this.track(source, [], true);
      this.defeatVoice = source;
    } catch {}
  }
  duck(duration = 0.22) {
    if (this.context) this.duckUntil = Math.max(this.duckUntil, this.context.currentTime + duration);
  }
  tone(
    frequency,
    duration = 0.1,
    {
      type = 'sine',
      gain = 0.1,
      delay = 0,
      end = null,
      bus = 'main',
      pan = 0,
      attack = 0.003,
      hold = 0,
      filter = null,
      filterEnd = null,
      resonance = 0.7,
    } = {}
  ) {
    if (!this.enabled || !this.context || this.context.state !== 'running' || gain <= 0) return;
    const ctx = this.context,
      t = ctx.currentTime + delay;
    try {
      const oscillator = ctx.createOscillator(),
        envelope = ctx.createGain(),
        panner = pan && typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null,
        timbre =
          filter && typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      const onset = Math.min(duration * 0.35, Math.max(0.001, attack)),
        body = Math.min(duration * 0.8, Math.max(onset, onset + hold)),
        peak = Math.max(0.0002, gain);
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(Math.max(30, frequency), t);
      if (end) oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, end), t + duration);
      envelope.gain.setValueAtTime(0.0001, t);
      envelope.gain.exponentialRampToValueAtTime(peak, t + onset);
      if (body > onset) envelope.gain.setValueAtTime(peak, t + body);
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      if (timbre) {
        timbre.type = 'lowpass';
        timbre.frequency.setValueAtTime(Math.max(80, Math.min(16000, filter)), t);
        if (filterEnd)
          timbre.frequency.exponentialRampToValueAtTime(
            Math.max(80, Math.min(16000, filterEnd)),
            t + duration
          );
        if (timbre.Q) timbre.Q.value = Math.max(0.1, Math.min(4, resonance));
        oscillator.connect(timbre);
        timbre.connect(envelope);
      } else oscillator.connect(envelope);
      const busNode = bus === 'bell' ? this.ringBus : this.master;
      if (panner) {
        panner.pan.setValueAtTime(Math.max(-0.65, Math.min(0.65, pan)), t);
        envelope.connect(panner);
        panner.connect(busNode);
      } else envelope.connect(busNode);
      this.track(oscillator, [envelope, ...(timbre ? [timbre] : []), ...(panner ? [panner] : [])]);
      oscillator.start(t);
      oscillator.stop(t + duration + 0.015);
    } catch {}
  }
  noiseBuffer(duration, texture) {
    const ctx = this.context,
      length = Math.max(1, Math.floor(ctx.sampleRate * duration)),
      key = `${ctx.sampleRate}:${length}:${texture}`;
    if (this.noiseBuffers.has(key)) return this.noiseBuffers.get(key);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate),
      data = buffer.getChannelData(0);
    let grain = 0,
      breeze = 0;
    // Correlated air and irregular flame grains replace an unmodulated hiss.
    // They are finite buffer textures, not rhythmic percussion or new loops.
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1,
        time = i / ctx.sampleRate;
      grain = grain * 0.93 + white * 0.07;
      breeze = breeze * 0.997 + white * 0.003;
      const air =
        texture === 'wind'
          ? 0.62 + 0.23 * Math.sin(time * 5.1 + 0.45) + 0.15 * Math.sin(time * 11.7 + 1.8)
          : 1;
      const body =
        texture === 'wind'
          ? (white * 0.48 + grain * 1.7) * air
          : texture === 'fire'
            ? white * (0.42 + Math.min(0.55, Math.abs(breeze) * 18)) + grain * 1.15
            : white;
      data[i] =
        Math.max(-1, Math.min(1, body)) *
        (texture === 'white' ? 1 - i / length : 1 - (0.16 * i) / length);
    }
    this.noiseBuffers.set(key, buffer);
    if (this.noiseBuffers.size > 24) this.noiseBuffers.delete(this.noiseBuffers.keys().next().value);
    return buffer;
  }
  noise(
    duration = 0.04,
    gain = 0.05,
    filter = 1400,
    type = 'highpass',
    { delay = 0, attack = 0, hold = 0, filterEnd = null, texture = 'white' } = {}
  ) {
    if (!this.enabled || !this.context || this.context.state !== 'running' || gain <= 0) return;
    const ctx = this.context,
      t = ctx.currentTime + delay;
    try {
      const buffer = this.noiseBuffer(duration, texture);
      const source = ctx.createBufferSource(),
        envelope = ctx.createGain(),
        tone = ctx.createBiquadFilter();
      source.buffer = buffer;
      tone.type = type;
      tone.frequency.value = filter;
      if (filterEnd) {
        tone.frequency.setValueAtTime(filter, t);
        tone.frequency.exponentialRampToValueAtTime(Math.max(80, filterEnd), t + duration);
      }
      const onset = Math.min(duration * 0.4, Math.max(0, attack)),
        body = Math.min(duration * 0.8, onset + Math.max(0, hold));
      envelope.gain.setValueAtTime(onset ? 0.0001 : gain, t);
      if (onset) envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + onset);
      if (body > onset) envelope.gain.setValueAtTime(gain, t + body);
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      source.connect(tone);
      tone.connect(envelope);
      envelope.connect(this.master);
      this.track(source, [tone, envelope]);
      source.start(t);
    } catch {}
  }
  releaseLoop(kind) {
    const loop = this.loops[kind];
    if (!loop) return;
    this.loops[kind] = null;
    try {
      const t = this.context.currentTime;
      loop.gain.gain.cancelScheduledValues(t);
      loop.gain.gain.setTargetAtTime(0.0001, t, 0.01);
      for (const source of loop.sources) {
        this.protectedVoices.delete(source);
        source.stop(t + 0.045);
      }
    } catch {}
  }
  createLoop(kind) {
    const ctx = this.context,
      gain = ctx.createGain(),
      sources = [],
      parts = [];
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.connect(this.master);
    const levels = kind === 'tune' ? sound.sustain.tune : sound.sustain.pressure;
    for (let i = 0; i < 3; i++) {
      const source = ctx.createOscillator(),
        part = ctx.createGain();
      source.type = 'sine';
      part.gain.value = levels[i];
      source.connect(part);
      part.connect(gain);
      this.track(source, [part, ...(i === 2 ? [gain] : [])], true);
      source.start();
      sources.push(source);
      parts.push(part);
    }
    const loop = { sources, parts, gain, bellType: this.bellType };
    this.loops[kind] = loop;
    return loop;
  }
  // Generate in small idle slices on entry to the first relevant battle.
  // If play starts before the last slice, finish the same buffer once.
  currentBuffer(count = Infinity) {
    if (!this.fieldCurrent) {
      const render = (this.renderCurrent ??= currentGenerator(this.context));
      this.fieldCurrent = render(count);
      if (this.fieldCurrent) this.renderCurrent = null;
    }
    return this.fieldCurrent;
  }
  warmCurrent() {
    if (!this.context || this.fieldCurrent || this.fieldCurrentWarmScheduled) return;
    this.fieldCurrentWarmScheduled = true;
    prepareIdle(
      () => this.currentBuffer(2048),
      () => {
        this.fieldCurrentWarmScheduled = false;
        this.renderCurrent = null;
      }
    );
  }
  // The live view owns the sustained sound. There is no queued stream
  // of delayed snaps left to play after a break or an early phase change.
  syncCurrent(key, rate, gainValue, now, startedAt = 0) {
    const old = this.loops[key];
    if (old && old.rate === rate && old.startedAt === startedAt) return;
    if (old) this.releaseLoop(key);
    if (!rate || gainValue <= 0) return;
    const ctx = this.context,
      t = ctx.currentTime;
    const buffer = this.currentBuffer();
    const source = ctx.createBufferSource(),
      gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(gainValue, t + 0.022);
    source.connect(gain);
    gain.connect(this.master);
    // Enter the discharge at its own onset, even several minutes into a fight.
    // A pause resumes at the elapsed time of that particular arc.
    source.start(t, (Math.max(0, now - startedAt) * 0.001 * rate) % buffer.duration);
    this.track(source, [gain], true);
    this.loops[key] = { sources: [source], gain, rate, startedAt };
  }
}
