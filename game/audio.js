import { getBoss } from './data.js';
import sound from './generated/sound.js';
import { Mixer } from './sound/mixer.js';
import * as instruments from './sound/instruments.js';
import { update } from './sound/loops.js';
import { combat } from './sound/combat.js';
import { hazards } from './sound/hazards.js';
import { finale } from './sound/finale.js';

const cues = Object.freeze({ ...combat, ...hazards, ...finale });

// The public audio API is shared by the game loop and the silent test rig.
// GameMusic owns its independent playback clock and is never ducked.
export class GameAudio extends Mixer {
  constructor() {
    super();
    this.bellType = 'jingle';
    this.noteTellKeys = new Set();
    this.contactSoundKeys = { parry: new Map(), bossHit: new Map() };
    this.resetCues();
  }
  resetCues() {
    this.shockStartedAt = 0;
    this.lastHurt = -1e9;
    this.lastHazardCancel = -1e9;
    this.powerWarning = 0;
    this.lastTutorialSuccess = null;
    this.completionChime = false;
    this.noteTellKeys.clear();
    this.contactSoundKeys.parry.clear();
    this.contactSoundKeys.bossHit.clear();
  }
  claimContactSound(event, kind) {
    const input = event.parryInputAt,
      now = Number.isFinite(event.time) ? event.time : 0;
    const key = Number.isFinite(input)
      ? `input:${input}`
      : event.groupId != null && Number.isFinite(event.time)
        ? `group:${event.groupId}`
        : null;
    if (key === null) return true;
    const keys = this.contactSoundKeys[kind],
      last = keys.get(key);
    if (last !== undefined && (Number.isFinite(input) || Math.abs(now - last) <= 30)) return false;
    keys.set(key, now);
    if (keys.size > 128) keys.delete(keys.keys().next().value);
    return true;
  }

  bell(strength, options) {
    instruments.bell(this, strength, options);
  }
  magicBell(frequency, duration, gain, options) {
    instruments.magicBell(this, frequency, duration, gain, options);
  }
  glacierStrike(stage) {
    instruments.glacierStrike(this, stage);
  }
  itemChime(kind) {
    instruments.itemChime(this, kind);
  }
  victoryChime() {
    instruments.victoryChime(this);
  }
  warningBell(kind, stage) {
    instruments.warningBell(this, kind, stage);
  }
  noteTell(event) {
    instruments.noteTell(this, event);
  }

  update(view) {
    update(this, view);
  }

  event(event) {
    const { type, bellType, kind } = event;
    if (Object.hasOwn(sound.bells, bellType)) this.bellType = bellType;
    if (type === 'start') {
      this.stop();
      this.resetCues();
      if (!this.enabled) return;
      if (getBoss(event.bossId)?.policy?.field) this.warmCurrent();
      this.bell(0.08, { short: true, resolved: true });
      return;
    }
    if (!this.enabled) return;
    // A sustained electrical field is owned by update(), including retries.
    if (
      kind === 'electric' &&
      ['specialTell', 'hazardCue', 'hazardStart', 'hazardCancel'].includes(type)
    )
      return;
    if (Object.hasOwn(cues, type)) cues[type](this, event);
  }
}
