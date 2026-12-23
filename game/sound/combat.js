import sound from '../generated/sound.js';
import { notePitch } from './instruments.js';
const { bells, contact, launch, materials: SPECIAL_BELLS } = sound;
const dodge = (audio) =>
  audio.bell(0.028, { short: true, resolved: true, pitch: 1.25, maxDuration: 0.25 });

// The staff is visual. One note group produces one warning even when
// many trajectories leave the bell at once.
export const combat = {
  jumpSuccess: dodge,
  hideSuccess: dodge,
  tutorialSuccess(audio, event) {
    if (event.bossId !== 'tutorial') return;
    const key = `${event.step || ''}:${event.id ?? event.time ?? ''}`;
    if (audio.lastTutorialSuccess === key) return;
    audio.lastTutorialSuccess = key;
    audio.bell(0.025, { short: true, resolved: true, pitch: 1.25 });
    audio.bell(0.022, { short: true, resolved: true, pitch: 1.5, delay: 0.085 });
  },

  noteTell(audio, event) {
    audio.noteTell(event);
  },

  launch(audio, event) {
    // bossReturn owns a reply's single metal strike. An ordinary volley uses
    // its boss's material, not a synthetic instrument or a score chord.
    if (event.parryable && (event.rallyRound || 1) > 1) return;
    const broad = event.visual === 'soundArc' || event.arcHalfAngle > 0 || event.halfWidth > 0,
      external = event.incoming || event.originCue === 'outside';
    if (broad) {
      audio.bell(0.115, {
        material: 'arc',
        pitch: (event.weight || 1) >= 2 ? 0.75 : 1,
        maxDuration: 2.8,
      });
      audio.noise(0.45, 0.026, 2400, 'bandpass', {
        attack: 0.025,
        hold: 0.08,
        filterEnd: 1100,
        texture: 'wind',
      });
      return;
    }
    if (external) {
      audio.bell(0.044, {
        material: 'candy',
        pitch: event.visual === 'candy' ? 1.5 : 1.125,
        short: true,
        single: true,
        maxDuration: 0.24,
      });
      return;
    }
    if (event.visual === 'electric') {
      // Two tiny sparks over the owner bell. Reuse the short white-noise
      // buffer prepared at unlock; there is no per-frame tracking sound.
      audio.noise(0.035, 0.028, 5100, 'highpass');
      audio.noise(0.035, 0.018, 3200, 'bandpass', { delay: 0.031, filterEnd: 6800 });
    }
    audio.bell(event.parryable ? launch.gold : launch.normal, {
      pitch: notePitch(event),
      tailScale: bells[audio.bellType].launchTail,
    });
  },

  tuneStart(audio, event) {
    if (event.itemPower) {
      audio.magicBell(880, 0.36, 0.052, { attack: 0.035 });
      audio.noise(0.24, 0.015, 2300, 'bandpass', { attack: 0.06, hold: 0.07, filterEnd: 3800 });
    } else audio.bell(0.011, { pitch: 1, short: true, single: true, maxDuration: 0.24, attack: 0.022 });
  },

  tuneConnected(audio, event) {
    if (event.itemPower) {
      audio.duck(0.12);
      audio.tone(440, 0.36, { type: 'triangle', gain: 0.045, attack: 0.012, hold: 0.12, filter: 1900 });
      audio.noise(0.2, 0.036, 4100, 'bandpass', { attack: 0.012, hold: 0.065, filterEnd: 2500 });
    } else
      audio.bell(event.boost ? 0.041 : 0.03, { pitch: 1, short: true, single: true, maxDuration: 0.32 });
  },

  itemSpawn(audio, event) {
    audio.itemChime(event.kind);
  },

  itemCollect(audio, event) {
    if (event.kind === 'power') {
      audio.duck(0.22);
      audio.magicBell(1320, 0.8, 0.115);
      audio.noise(0.2, 0.025, 4200, 'bandpass', { attack: 0.02, hold: 0.06, filterEnd: 2900 });
    }
  },

  itemClear(audio, event) {
    audio.duck(0.24);
    audio.magicBell(1568, 0.85, 0.12);
    audio.noise(0.16, 0.022, 6800, 'highpass', { attack: 0.02, hold: 0.04, filterEnd: 3200 });
  },

  itemPowerEnd(audio, event) {
    audio.bell(0.022, { pitch: 0.875, short: true, single: true, maxDuration: 0.28 });
  },

  heal(audio, event) {
    audio.bell(0.032, { pitch: 1.5, resolved: true, maxDuration: 0.65 });
  },

  parryAttempt(audio, event) {
    const { gain, pitch, tail } = contact.attempt;
    audio.bell(gain, { pitch, short: true, single: true, maxDuration: tail });
  },

  parry(audio, event) {
    if (event.sharedInput || !audio.claimContactSound(event, 'parry')) return;
    const voice = bells[audio.bellType],
      normal = contact.catch,
      final = contact.finalCatch;
    const gain = voice.catchGain ?? (event.finalNote ? final.scale : 1);
    // The last sphere still has an immediate catch. Its full resolution is
    // owned by finaleParry only after the reflected sphere reaches the bell.
    audio.duck(event.finalNote ? final.duck : (voice.catchDuck ?? normal.duck));
    audio.magicBell(normal.hz, event.finalNote ? final.tail : normal.tail, normal.gain * gain);
    audio.noise(0.02, 0.025 * gain, 5600);
  },

  holdStart(audio, event) {
    audio.duck(0.12);
    audio.bell(0.047, { material: 'pressure', pitch: 0.875, short: true, maxDuration: 0.28 });
  },

  holdSuccess(audio, event) {
    audio.releaseLoop('pressure');
    audio.bell(0.11, { material: 'pressure', pitch: 1.25, resolved: true, maxDuration: 0.95 });
  },

  electricShock(audio, event) {
    audio.shockStartedAt = event.time;
  },

  shock(audio, event) {
    // One short, irregular discharge, well clear of the end of the lock.
    // No HP fracture, sustained alarm, or additional beat during recovery.
    audio.duck(0.12);
    audio.tone(295, 0.165, {
      type: 'sawtooth',
      gain: 0.062,
      end: 78,
      attack: 0.001,
      hold: 0.016,
      filter: 2600,
      filterEnd: 490,
    });
    audio.tone(645, 0.096, { type: 'triangle', gain: 0.043, end: 146, attack: 0.001, delay: 0.041 });
    audio.noise(0.035, 0.092, 4150, 'highpass');
    audio.noise(0.035, 0.074, 3700, 'bandpass', { delay: 0.023, filterEnd: 760 });
    audio.noise(0.035, 0.057, 4900, 'highpass', { delay: 0.072 });
    audio.noise(0.035, 0.039, 2700, 'bandpass', { delay: 0.139, filterEnd: 920 });
  },

  hurt(audio, event) {
    const time = Number.isFinite(event.time) ? event.time : (audio.context?.currentTime || 0) * 1000;
    if (event.damage === false || time - audio.lastHurt < 70) return;
    audio.lastHurt = time;
    const { duck, hz, gain, tail } = contact.hurt;
    audio.duck(duck);
    audio.magicBell(hz, tail, gain, { attack: 0.0018, rough: true });
    audio.noise(0.038, 0.048, 3800, 'highpass');
  },

  bossBreak(audio, event) {
    const quality = Math.max(0, Math.min(1, event.quality ?? 1)),
      weight = 0.55 + 0.45 * quality;
    audio.duck(0.3 + 0.15 * quality);
    const { gain, pitch, tailScale } = contact.break;
    audio.bell(gain * weight, { pitch, resolved: true, tailScale });
    audio.noise(0.045, 0.03 * weight, 3600);
  },

  bossReturn(audio, event) {
    audio.duck(0.19);
    const pitch = 2 ** ((Math.min(4, Math.max(0, (event.round || 2) - 2)) - 1) / 12);
    // Split the 2.756 partial by ~44 Hz for a brief metallic rasp, then let
    // the body ring. All modes strike together on the same contact bus.
    audio.bell(0.114, { material: 'reply', pitch });
    audio.tone(SPECIAL_BELLS.reply.base * pitch * 2.796, 0.215, {
      gain: 0.05,
      attack: 0.0012,
      hold: 0.012,
    });
    audio.noise(0.027, 0.049, 6400);
  },

  jump(audio, event) {
    audio.noise(0.075, 0.013, 2400, 'bandpass', { attack: 0.012, filterEnd: 3600 });
  },

  hide(audio, event) {
    audio.noise(0.075, 0.01, 1500, 'lowpass', { attack: 0.012, filterEnd: 800 });
  },

  bossHit(audio, event) {
    if (event.source === 'resonance') {
      if (!audio.claimContactSound(event, 'bossHit')) return;
      // The same final arrival also emits finaleParry. That event owns the
      // closing strike so the two notifications cannot double its volume.
      if (event.finalNote && event.finaleOrb) return;
      const terminal = !event.rally || event.rallyFinal || event.finalNote;
      audio.duck(terminal ? 0.22 : 0.1);
      if (terminal) {
        const { gain, hz, chimeGain, tail } = contact.return;
        audio.bell(event.finalNote ? 0.29 : gain, {
          pitch: event.finalNote ? 0.75 : 1,
          resolved: true,
          tailScale: event.finalNote ? 1.15 : 1,
          maxDuration: event.finalNote ? 2.8 : 1.4,
        });
        audio.magicBell(event.finalNote ? 1046.5 : hz, event.finalNote ? 1.35 : tail, chimeGain);
        audio.noise(0.034, 0.042, 4400);
      } else {
        audio.bell(0.07, { pitch: 1, short: true, maxDuration: 0.3 });
        audio.magicBell(1318.5, 0.22, 0.038);
      }
    } else if (event.itemPower) {
      audio.magicBell(1760, 0.48, 0.13);
      audio.noise(0.1, 0.027, 5400, 'bandpass', { attack: 0.006, hold: 0.02, filterEnd: 3100 });
    }
  },
};
