import { getBoss } from './data.js';
import resources from './generated/resources.js';

// Music owns its playback clock and output. Combat voices never change its
// gain. Track changes finish the old fade and source before the next starts.
export const MENU_TRACK = resources.menu;
export const MUSIC_TRACKS = Object.freeze(
  Object.fromEntries(
    Object.entries(resources.tracks).map(([id, rule]) => [
      id,
      Object.freeze({ ...rule, sources: Object.freeze([...rule.sources]) }),
    ])
  )
);
export const MUSIC_RULES = Object.freeze({ ...MUSIC_TRACKS[MENU_TRACK], ...resources.playback });
export function musicTrackForScene(screen, bossId) {
  if (screen !== 'battle') return MENU_TRACK;
  const track = getBoss(bossId)?.music;
  return track && Object.hasOwn(MUSIC_TRACKS, track) ? track : MENU_TRACK;
}

// The first score increments cycle. A track may wait for that cue in battle
// even if it also plays immediately on the menu. In-game pause keeps the
// music running. Only page inactivity suspends the playback clock here.
export function musicStateForScene(screen, { bossId, cycle }, inactive = false) {
  const track = musicTrackForScene(screen, bossId);
  const waitForOpening = screen === 'battle' && cycle === 0 && MUSIC_TRACKS[track].waitForOpening;
  return { track, waitForOpening, paused: inactive };
}

// Apply optional bar-based gain ramps once, in place. They stay aligned
// through pauses, scene changes and loops without per-frame gain changes.
async function balancePhrases(buffer, { bpm, beatsPerBar, ramps }) {
  const bar = (buffer.sampleRate * beatsPerBar * 60) / bpm;
  let sliceStart = performance.now();
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (const [first, last, from, to] of ramps) {
      const start = Math.round(first * bar),
        end = Math.min(data.length, Math.round((last ?? Infinity) * bar));
      if (start >= end) continue;
      const step = (to - from) / (end - start);
      // A late decode can coincide with live play. Let the browser draw.
      for (let i = start; i < end; ) {
        const limit = Math.min(i + 65536, end);
        for (; i < limit; i++) data[i] *= from + (i - start) * step;
        if (performance.now() - sliceStart >= 4) {
          if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
          else await new Promise((resolve) => setTimeout(resolve, 0));
          sliceStart = performance.now();
        }
      }
    }
  }
}

function musicDecoder(context) {
  // Decode long music buffers at the configured rate. The live AudioContext
  // keeps the device rate and full-bandwidth SFX.
  // A one-frame OfflineAudioContext needs no user gesture or rendered output.
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (Offline)
    try {
      return new Offline(2, 1, MUSIC_RULES.decodeSampleRate);
    } catch {}
  return context;
}
function normalizedPosition(position, { loopStart, loopEnd }) {
  // With a whole-file loop, duration is unknown until a source decodes.
  if (loopEnd == null || loopEnd <= loopStart || position < loopEnd) return Math.max(0, position);
  return loopStart + ((position - loopStart) % (loopEnd - loopStart));
}

function loopEndFor(rule, duration) {
  return Math.min(rule.loopEnd ?? duration, duration);
}

function playableRange(rule, duration) {
  // Allow for up to 10 ms of rounding between encodings. A shorter or
  // malformed alternative should fall through to the next source.
  if (!Number.isFinite(duration) || duration <= 0) return false;
  if (rule.loopEnd != null && duration < rule.loopEnd - 0.01) return false;
  const end = loopEndFor(rule, duration);
  return rule.loopStart >= 0 && rule.loopStart < end && rule.startOffset >= 0 && rule.startOffset < end;
}

export class GameMusic {
  constructor({
    fetcher = (...args) => globalThis.fetch(...args),
    sources = null,
    decoderFactory = musicDecoder,
  } = {}) {
    this.fetcher = fetcher;
    this.decoderFactory = decoderFactory;
    this.context = null;
    this.decoder = null;
    this.output = null;
    this.source = null;
    this.records = new Map(
      Object.entries(MUSIC_TRACKS).map(([id, rule]) => [
        id,
        {
          rule: id === MENU_TRACK && sources ? { ...rule, sources } : rule,
          buffer: null,
          offset: 0,
          loading: null,
          failed: false,
          loadedSource: null,
          lastUsed: 0,
        },
      ])
    );
    this.useCount = 0;
    this.track = MENU_TRACK;
    this.activeTrack = null;
    this.enabled = true;
    this.paused = false;
    this.disposed = false;
    this.startedAt = 0;
    this.transition = null;
    this.waitForOpening = false;
    this.openingQueued = false;
    this.envelope = { from: 0, to: 0, start: 0, end: 0 };
    this.startCount = 0;
    this.decodeCount = 0;
    this.transitionCount = 0;
  }
  // Keep the single-track inspection surface useful to the developer panel.
  get sources() {
    return this.records.get(this.track).rule.sources;
  }
  get buffer() {
    return this.records.get(this.track).buffer;
  }
  get offset() {
    return this.records.get(this.track).offset;
  }
  get loading() {
    return this.records.get(this.track).loading;
  }
  get failed() {
    return this.records.get(this.track).failed;
  }
  get loadedSource() {
    return this.records.get(this.track).loadedSource;
  }
  _track(id) {
    return this.records.has(id) ? id : MENU_TRACK;
  }
  attach(context) {
    if (this.disposed || !context) return Promise.resolve(false);
    if (!this.context) {
      try {
        this.output = context.createGain();
        this.output.gain.value = 0;
        this.output.connect(context.destination);
        this.context = context;
        this.decoder = this.decoderFactory(context) || context;
      } catch {
        this.records.get(this.track).failed = true;
        return Promise.resolve(false);
      }
    }
    if (this.context !== context) return Promise.resolve(false);
    const pending = this._ensureLoad(this.track);
    this._drive();
    return pending;
  }
  preload(track) {
    // Stage selection can prepare a track without playing it. Before the
    // first user unlock this does not create a context or start any requests.
    if (this.disposed || !this.context) return Promise.resolve(false);
    return this._ensureLoad(this._track(track));
  }
  _ensureLoad(track) {
    const record = this.records.get(track);
    record.lastUsed = ++this.useCount;
    if (!record.loading) record.loading = this._load(record);
    return record.loading;
  }
  _trimBuffers() {
    // Keep the two-track memory budget even if every boss gets a theme.
    // Preserve resume offsets. Order by request time, since decodes can
    // finish out of order when the player browses the stage list quickly.
    if (this.records.size <= 2) return;
    const cached = [...this.records].filter(([, record]) => record.buffer);
    if (cached.length <= 2) return;
    const candidates = cached
      .filter(([id]) => id !== this.activeTrack && id !== this.track)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [, record] of candidates.slice(0, cached.length - 2)) {
      record.buffer = null;
      record.loadedSource = null;
      record.loading = null;
    }
  }
  async _load(record) {
    for (const url of record.rule.sources) {
      try {
        const response = await this.fetcher(url, { cache: 'no-cache' });
        if (!response.ok) continue;
        const bytes = await response.arrayBuffer();
        if (this.disposed) return false;
        const buffer = await this.decoder.decodeAudioData(bytes);
        this.decodeCount++;
        if (this.disposed) return false;
        if (!playableRange(record.rule, buffer?.duration)) continue;
        const { balance } = record.rule;
        if (balance?.ramps.length && buffer.getChannelData) await balancePhrases(buffer, balance);
        if (this.disposed) return false;
        record.buffer = buffer;
        record.loadedSource = url;
        this._trimBuffers();
        this._drive();
        return !!record.buffer;
      } catch {}
    }
    // Cache failures per track to prevent a new request every frame.
    record.failed = true;
    return false;
  }
  _range(track) {
    const record = this.records.get(track),
      rule = record.rule;
    return {
      ...rule,
      loopEnd: record.buffer ? loopEndFor(rule, record.buffer.duration) : rule.loopEnd,
    };
  }
  position(track = this.activeTrack || this.track) {
    const id = this._track(track),
      record = this.records.get(id);
    let position = record.offset;
    if (this.source && this.activeTrack === id && this.context) {
      const time = this.transition
        ? Math.min(this.context.currentTime, this.transition.endAt)
        : this.context.currentTime;
      position += Math.max(0, time - this.startedAt);
    }
    return normalizedPosition(position, this._range(id));
  }
  setState({
    enabled = this.enabled,
    paused = this.paused,
    track = this.track,
    waitForOpening = track === this.track && this.waitForOpening,
  } = {}) {
    const previousTrack = this.track;
    this.enabled = !!enabled;
    this.paused = !!paused;
    this.track = this._track(track);
    if (this.disposed) return;
    const record = this.records.get(this.track);
    this.waitForOpening = record.rule.waitForOpening && !!waitForOpening;
    // Keep this latch through lost focus, mute, delayed decoding and the
    // outgoing source's onended. Only a new attempt queues the first note.
    if (this.waitForOpening || previousTrack !== this.track) this.openingQueued = this.waitForOpening;
    // A failed stage-select preload must not silence the whole battle. Allow
    // one new request on entering the scene, never on its frame updates.
    if (previousTrack !== this.track && record.failed && !record.buffer) {
      record.loading = null;
      record.failed = false;
    }
    if (!this.enabled || this.paused) {
      this._pause();
      return;
    }
    if (this.context) this._ensureLoad(this.track);
    this._drive();
  }
  _levelAt(time) {
    const e = this.envelope;
    if (time >= e.end || e.end <= e.start) return e.to;
    if (time <= e.start) return e.from;
    return e.from + ((e.to - e.from) * (time - e.start)) / (e.end - e.start);
  }
  _gainTo(value, duration = 0) {
    const now = this.context.currentTime,
      from = this._levelAt(now),
      gain = this.output.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(duration ? from : value, now);
    if (duration) gain.linearRampToValueAtTime(value, now + duration);
    this.envelope = { from: duration ? from : value, to: value, start: now, end: now + duration };
  }
  _drive() {
    if (
      this.disposed ||
      !this.context ||
      !this.enabled ||
      this.paused ||
      this.context.state !== 'running'
    )
      return;
    if (this.source) {
      if ((this.waitForOpening || this.activeTrack !== this.track) && !this.transition) this._fadeOut();
      return;
    }
    if (this.waitForOpening) return;
    const record = this.records.get(this.track);
    if (!record.buffer || record.failed) return;
    this._start(this.track, record);
  }
  _start(track, record) {
    if (this.source || this.transition) return;
    const context = this.context,
      now = context.currentTime,
      range = this._range(track);
    let source;
    try {
      source = context.createBufferSource();
      source.buffer = record.buffer;
      source.loop = true;
      source.loopStart = range.loopStart;
      source.loopEnd = range.loopEnd;
      source.connect(this.output);
      source.onended = () => this._ended(source);
      // Apply the opening offset and attack once per attempt. Regular loops
      // and resumes preserve their exact musical positions.
      const firstNote = this.openingQueued;
      record.offset = firstNote ? range.startOffset : normalizedPosition(record.offset, range);
      this._gainTo(0);
      this._gainTo(record.rule.gain, firstNote ? range.attack : MUSIC_RULES.fadeIn);
      source.start(now, record.offset);
      this.openingQueued = false;
      this.source = source;
      this.activeTrack = track;
      this.startedAt = now;
      this.startCount++;
    } catch {
      try {
        source?.disconnect();
      } catch {}
      record.failed = true;
    }
  }
  _fadeOut() {
    const source = this.source;
    if (!source || this.transition) return;
    const fade = this.waitForOpening ? MUSIC_RULES.entryFadeOut : MUSIC_RULES.fadeOut,
      endAt = this.context.currentTime + fade;
    this.transition = { source, track: this.activeTrack, endAt };
    this.transitionCount++;
    try {
      this._gainTo(0, fade);
      source.stop(endAt);
    } catch {
      this._pause();
      this._drive();
    }
  }
  _ended(source) {
    try {
      source.disconnect();
    } catch {}
    if (this.source !== source) return;
    const record = this.records.get(this.activeTrack);
    record.offset = this.position();
    this.source = null;
    this.activeTrack = null;
    this.transition = null;
    // onended follows the audio-clock stop. A delayed JS callback only leaves
    // silence; it can never make old and new buffer sources overlap.
    this._gainTo(0);
    this._drive();
  }
  _pause() {
    const source = this.source;
    // Visibility and mute state are synchronized on every animation frame.
    // A stopped source already has zero gain and no pending transition.
    if (!source && this.envelope.to === 0) return;
    if (source) {
      this.records.get(this.activeTrack).offset = this.position();
      this.source = null;
      this.activeTrack = null;
      this.transition = null;
    }
    if (this.context && this.output)
      try {
        this._gainTo(0);
      } catch {}
    // A hidden page, lost focus or mute requests silence. Its source
    // stops immediately, keeps its musical position, and cannot finish a stale
    // transition into a newly requested track while the page remains silent.
    if (source)
      try {
        source.stop();
        source.disconnect();
      } catch {}
  }
  getState() {
    const active = this.activeTrack || this.track,
      range = this._range(active),
      now = this.context?.currentTime || 0;
    const playing = !!this.source && (!this.transition || now < this.transition.endAt);
    const cached = [...this.records].filter(([, r]) => r.buffer);
    return {
      loaded: !!this.buffer,
      failed: this.failed,
      enabled: this.enabled,
      paused: this.paused,
      playing,
      contextState: this.context?.state ?? 'locked',
      liveSources: playing ? 1 : 0,
      track: this.track,
      activeTrack: this.activeTrack,
      waitForOpening: this.waitForOpening,
      transitioning: !!this.transition,
      fadeEndsAt: this.transition?.endAt ?? null,
      transitionCount: this.transitionCount,
      position: this.position(),
      loopStart: range.loopStart,
      loopEnd: range.loopEnd,
      startCount: this.startCount,
      decodeCount: this.decodeCount,
      loadedSource: this.loadedSource,
      cachedTracks: cached.map(([id]) => id),
      decodedBytes: cached.reduce(
        (sum, [, r]) => sum + (r.buffer.length || 0) * (r.buffer.numberOfChannels || 0) * 4,
        0
      ),
      decodedSampleRates: Object.fromEntries(cached.map(([id, r]) => [id, r.buffer.sampleRate || null])),
    };
  }
  dispose() {
    this.disposed = true;
    this._pause();
    for (const record of this.records.values()) {
      record.buffer = null;
      record.loading = null;
    }
    try {
      this.output?.disconnect();
    } catch {}
    this.output = null;
    this.decoder = null;
  }
}
