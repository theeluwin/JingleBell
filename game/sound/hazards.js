import sound from '../generated/sound.js';
const { laser } = sound;
const laserPitch = (event) =>
  2 ** ((Math.min(12, Math.max(0, event.sequenceIndex || 0)) * laser.semitones) / 12);

// A hazard emits separate events as its warning, lock and active phase
// begin. No future hit is scheduled from a warning that may be cancelled.
export const hazards = {
  arcTell(audio, event) {
    const heavy = (event.weight || 1) >= 2 || (event.halfAngle || 0) > 0.55;
    audio.bell(heavy ? 0.048 : 0.039, {
      material: 'arc',
      pitch: heavy ? 0.75 : 0.875,
      maxDuration: 0.56,
      attack: 0.04,
    });
    audio.noise(0.37, 0.013, 1800, 'bandpass', {
      attack: 0.085,
      hold: 0.065,
      filterEnd: 950,
      texture: 'wind',
    });
  },

  specialTell(audio, event) {
    if (event.kind === 'echo') {
      audio.bell(0.027, { material: 'echo', short: true, pitch: 0.875, maxDuration: 0.22 });
      return;
    }
    audio.duck(0.24);
    const kind = event.kind;
    if (kind === 'laser') {
      // Gathering stays steady and separate from the falling release. Even
      // the shortest finale preparation finishes before the actual aim lock.
      const lockBudget = Math.max(
          0.01,
          (event.aimLockDelay ?? Math.max(24, (event.tellDuration || 1050) - 300)) / 1000
        ),
        duration = Math.min(0.4, lockBudget * 0.72) / (event.speed || 1),
        f = laser.warningHz * laserPitch(event);
      audio.tone(f, duration, { gain: 0.025, attack: 0.04, hold: 0.04 });
      audio.tone(f * 2, duration * 0.94, { gain: 0.012, attack: 0.045, hold: 0.035 });
      audio.noise(duration, 0.011, 1800, 'bandpass', {
        attack: 0.05,
        hold: 0.04,
        filterEnd: 2800,
        texture: 'wind',
      });
      return;
    }
    if (kind === 'spikes') {
      // The two quiet bowed modes beat while the ice turns. Bring out the
      // upper edge through a rising noise band. The lock has its own event.
      const lockSeconds =
        (event.aimLockDelay ?? Math.max(24, (event.tellDuration || 1400) - 650)) /
        1000 /
        (event.speed || 1);
      if (lockSeconds <= 0.02) return;
      const d = Math.min(0.58, lockSeconds * 0.83);
      audio.tone(1318.51, d, { gain: 0.021, attack: 0.22 * d, hold: 0.4 * d, pan: -0.19 });
      audio.tone(1326.11, d, { gain: 0.011, attack: 0.31 * d, hold: 0.39 * d, pan: 0.19 });
      audio.tone(2774.42, d * 0.88, { gain: 0.008, attack: 0.3 * d, hold: 0.36 * d, pan: 0.12 });
      audio.noise(d, 0.034, 1200, 'bandpass', {
        attack: 0.24 * d,
        hold: 0.47 * d,
        filterEnd: 6200,
        texture: 'wind',
      });
      return;
    }
    if (kind === 'orbit') {
      // Crystalline pieces collect around a bright metal resonance. Snow below
      // has a lower, softer bell and broad air, with no shared four-beat rhythm.
      audio.bell(0.042, { material: 'orbit', pitch: 1.5, maxDuration: 0.52, attack: 0.035 });
      audio.noise(0.48, 0.017, 3400, 'bandpass', { attack: 0.1, hold: 0.12, filterEnd: 1800 });
      return;
    }
    if (kind === 'veil') {
      audio.bell(0.036, { material: 'veil', pitch: 0.75, maxDuration: 0.62, attack: 0.11 });
      audio.noise(0.62, 0.024, 1800, 'lowpass', {
        attack: 0.12,
        hold: 0.18,
        filterEnd: 880,
        texture: 'wind',
      });
      return;
    }
    if (kind === 'pizza') {
      audio.glacierStrike(0);
      return;
    }
    if (kind === 'ring' || kind === 'area') {
      audio.warningBell(kind, 0);
      return;
    }
    const pitch = kind === 'bridge' ? 1.5 : 1;
    audio.bell(0.07, { material: kind, pitch, short: true, maxDuration: 0.35 });
  },

  laserLock(audio, event) {
    audio.duck(0.1);
    audio.tone(laser.lockHz * laserPitch(event), 0.075, { gain: 0.026, attack: 0.012, hold: 0.015 });
  },

  spikeLock(audio, event) {
    // A brittle, dry snap leaves silence before the longer collision.
    audio.duck(0.1);
    audio.tone(2217.46, 0.118, { gain: 0.033, attack: 0.001 });
    audio.tone(5649.2, 0.06, { gain: 0.015, attack: 0.001 });
    audio.noise(0.035, 0.044, 4700, 'highpass');
  },

  bitCharge(audio, event) {
    audio.bell(0.027, { material: 'candy', pitch: 1.75, short: true, single: true, maxDuration: 0.19 });
  },

  bitLaunch(audio, event) {
    audio.bell(0.046, { material: 'candy', pitch: 1.25, short: true, single: true, maxDuration: 0.2 });
    audio.noise(0.028, 0.017, 5600);
  },

  bitLock(audio, event) {
    audio.bell(0.035, { material: 'candy', pitch: 2, short: true, single: true, maxDuration: 0.1 });
  },

  bitEnd(audio, event) {
    audio.noise(0.026, 0.01, 7200);
  },

  hazardCancel(audio, event) {
    if (event.reason === 'finale') return; // One shared wash sounds for the whole field.
    // A quiet metal decay marks a cancelled preparation. Multiple cancelled
    // hazards in one break share it instead of sounding like fresh attacks.
    const now = Number.isFinite(event.time) ? event.time : (audio.context?.currentTime || 0) * 1000;
    if (now - audio.lastHazardCancel < 60) return;
    audio.lastHazardCancel = now;
    audio.bell(0.014, {
      material: event.kind || 'soft',
      pitch: event.kind === 'ring' ? 0.875 : 1.125,
      short: true,
      single: true,
      maxDuration: 0.2,
      attack: 0.035,
    });
    if (event.kind === 'ring') audio.noise(0.1, 0.006, 3400, 'bandpass', { attack: 0.022 });
  },

  flash(audio, event) {
    if (['orbit', 'veil', 'electric'].includes(event.kind)) return;
    if (event.kind === 'pizza') {
      audio.glacierStrike(event.index === 1 ? 2 : 1);
      return;
    }
    if (event.kind === 'echo') {
      audio.bell(0.03, { material: 'echo', pitch: 1, short: true, maxDuration: 0.15 });
      return;
    }
    if (event.kind === 'laser') return;
    // The actual latch owns the only counted lance preparation accent. A
    // decorative flash can occur 20ms later and must not fake another lock.
    if (event.kind === 'spikes') return;
    if (event.kind === 'ring' || event.kind === 'area') {
      audio.duck(0.1);
      audio.warningBell(event.kind, event.index ? 2 : 1);
      return;
    }
    // Red tell, two flashes, release: retain the established four strikes.
    const pitch = (event.kind === 'area' ? 0.75 : 1.25) * (event.index ? 1.25 : 1.125);
    audio.duck(0.1);
    audio.bell(0.078, { material: event.kind || 'soft', pitch, short: true, maxDuration: 0.28 });
  },

  hazardTurnCue(audio, event) {
    audio.duck(0.1);
    audio.bell(0.037, {
      material: event.kind || 'soft',
      pitch: event.kind === 'orbit' ? 1.5 : 1.125,
      short: true,
      maxDuration: 0.22,
    });
  },

  hazardTurn(audio, event) {
    audio.bell(0.048, {
      material: event.kind || 'soft',
      pitch: event.kind === 'orbit' ? 1.25 : 1.5,
      short: true,
      maxDuration: 0.24,
    });
    audio.noise(0.026, 0.012, 4400);
  },

  hazardStart(audio, event) {
    if (event.kind === 'echo') {
      audio.bell(0.045, { material: 'echo', pitch: 0.875, short: true, maxDuration: 0.22 });
      return;
    }
    audio.duck(0.22);
    if (event.kind === 'ring') {
      const release = Math.max(0.85, Math.min(1.8, (event.releaseDuration ?? 880) / 1000));
      audio.bell(0.165, { material: 'ring', pitch: 1.667, maxDuration: 1.15 });
      // A continuous flare and irregular small embers leave an airy tail;
      // these quiet grains do not imitate another counted attack onset.
      audio.noise(release, 0.08, 3100, 'bandpass', {
        attack: 0.012,
        hold: 0.16,
        filterEnd: 1050,
        texture: 'fire',
      });
      audio.noise(release * 0.75, 0.035, 1150, 'lowpass', {
        attack: 0.035,
        hold: 0.12,
        filterEnd: 540,
        texture: 'fire',
      });
      for (const [i, fraction] of [0.036, 0.125, 0.224, 0.386, 0.557, 0.716].entries())
        audio.noise(0.022 + (i % 3) * 0.009, 0.018 - i * 0.0018, 4800 - i * 190, 'highpass', {
          delay: fraction * release,
          attack: 0.001,
          texture: 'fire',
        });
    } else if (event.kind === 'area') {
      const release = Math.max(1.05, Math.min(2.2, (event.releaseDuration ?? 1150) / 1000));
      audio.bell(0.175, { material: 'area', pitch: 1, maxDuration: 1.4 });
      audio.noise(release, 0.084, 4200, 'highpass', {
        attack: 0.022,
        hold: 0.18,
        filterEnd: 1900,
        texture: 'wind',
      });
      audio.noise(release * 0.82, 0.058, 1500, 'bandpass', {
        attack: 0.055,
        hold: 0.16,
        filterEnd: 2900,
        texture: 'wind',
      });
      audio.noise(release * 0.67, 0.025, 2600, 'bandpass', {
        delay: release * 0.14,
        attack: 0.09,
        hold: 0.12,
        filterEnd: 1100,
        texture: 'wind',
      });
    } else if (event.kind === 'orbit') {
      audio.bell(0.071, { material: 'orbit', pitch: 1.5, maxDuration: 0.62 });
      audio.noise(0.16, 0.027, 2800, 'bandpass');
    } else if (event.kind === 'veil') {
      audio.bell(0.064, { material: 'veil', pitch: 0.75, maxDuration: 0.75, attack: 0.018 });
      audio.noise(0.36, 0.03, 1600, 'lowpass', {
        attack: 0.022,
        hold: 0.05,
        filterEnd: 850,
        texture: 'wind',
      });
    } else if (event.kind === 'pizza') {
      audio.glacierStrike(3);
    } else if (event.kind === 'laser') {
      const f = laser.fireHz * laserPitch(event),
        duration = Math.max(0.3, Math.min(0.74, (event.duration ?? 110) / 1000 + 0.19)),
        end = f * laser.endRatio;
      // A rounded falling ray instead of the previous stationary chapel chord.
      // Each shot bends down, while successive shot roots still rise together.
      audio.tone(f, duration, {
        gain: 0.098,
        end,
        attack: 0.009,
        hold: 0.065,
        filter: 2400,
        filterEnd: 950,
        resonance: 0.8,
      });
      audio.tone(f * 1.004, duration * 0.96, {
        type: 'triangle',
        gain: 0.028,
        end: end * 1.004,
        attack: 0.012,
        hold: 0.055,
        filter: 1900,
        filterEnd: 680,
        pan: 0.13,
      });
      audio.tone(f * 2, duration * 0.76, {
        gain: 0.02,
        end: end * 2,
        attack: 0.008,
        hold: 0.045,
        pan: -0.12,
      });
      audio.tone(f * 0.5, duration * 0.82, { gain: 0.017, end: end * 0.5, attack: 0.012, hold: 0.05 });
      audio.noise(duration * 0.72, 0.016, 3300, 'bandpass', {
        attack: 0.014,
        hold: 0.045,
        filterEnd: 1200,
        texture: 'wind',
      });
    } else if (event.kind === 'spikes') {
      // One collision excites all modes at contact. The lower doublet
      // shimmers slowly; split upper modes and a brief chip die away first.
      audio.tone(1174.66, 1.95, { gain: 0.133, attack: 0.0014 });
      audio.tone(1177.43, 1.45, { gain: 0.04, attack: 0.0014, pan: 0.24 });
      audio.tone(3154.21, 1.08, { gain: 0.047, attack: 0.0011, pan: -0.16 });
      audio.tone(3165.92, 0.59, { gain: 0.016, attack: 0.0011, pan: 0.2 });
      audio.tone(5981.49, 0.39, { gain: 0.02, attack: 0.001, pan: -0.08 });
      audio.tone(8126.8, 0.15, { gain: 0.008, attack: 0.001 });
      audio.tone(2021.5, 0.105, { gain: 0.027, attack: 0.001 });
      audio.noise(0.035, 0.049, 6100, 'highpass');
      audio.noise(0.18, 0.034, 4500, 'bandpass', { attack: 0.001, hold: 0.004, filterEnd: 2350 });
    } else if (event.kind === 'bridge')
      audio.bell(0.085, { material: 'bridge', pitch: 1.5, maxDuration: 0.55 });
  },

  shatter(audio, event) {
    if (event.source === 'item' || event.source === 'clearItem') return;
    audio.bell(0.055, { material: 'shatter', short: true, pitch: 1.75, maxDuration: 0.32 });
    audio.noise(0.045, 0.022, 7000);
  },

  frostHit(audio, event) {
    audio.magicBell(2349, 0.27, 0.072);
    audio.noise(0.026, 0.022, 5600);
  },

  nodeHit(audio, event) {
    audio.magicBell(2637, 0.2, 0.048);
    audio.noise(0.018, 0.018, 6100);
  },

  echoCancel(audio, event) {
    audio.noise(0.055, 0.01, 5400);
  },

  shortcut(audio, event) {
    audio.duck(0.1);
    audio.bell(0.083, {
      material: 'bridge',
      short: true,
      resolved: true,
      pitch: 1.25,
      maxDuration: 0.45,
    });
    audio.noise(0.12, 0.015, 3200);
  },
};
