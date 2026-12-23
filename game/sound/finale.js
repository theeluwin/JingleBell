import sound from '../generated/sound.js';
// A caught orb is distinct from a completed return to the bell.
export const finale = {
  finaleStart(audio, event) {
    const wash = (event.sweepDuration || 500) / 1000 / (event.speed || 1);
    audio.bell(0.12, { pitch: 0.875, resolved: true, maxDuration: 1.2 });
    audio.noise(wash, 0.03, 3800, 'bandpass', {
      attack: wash * 0.09,
      hold: wash * 0.17,
      filterEnd: 950,
      texture: 'wind',
    });
  },

  finaleWindup(audio, event) {
    // Swell below the laser warning, leaving the aim lock and release clear.
    const base = sound.bells[audio.bellType].base;
    const swell = ((event.duration || 1125) * 0.76) / 1000 / (event.speed || 1);
    audio.tone(base * 0.75, swell, {
      gain: 0.058,
      attack: swell * 0.5,
      hold: swell * 0.13,
      bus: 'bell',
    });
    audio.tone(base * 1.51, swell * 0.96, {
      gain: 0.024,
      attack: swell * 0.53,
      hold: swell * 0.1,
      bus: 'bell',
    });
    audio.noise(swell, 0.018, 900, 'bandpass', {
      attack: swell * 0.48,
      hold: swell * 0.15,
      filterEnd: 3200,
      texture: 'wind',
    });
  },

  finaleCharge(audio, event) {
    const base = sound.bells[audio.bellType].base;
    const seconds = Math.max(0.35, (event.duration || 1400) / 1000),
      duration = seconds * 0.88;
    // Gathering is a stable, slowly swelling metal resonance. No multi-octave
    // electronic whistle or score chord; the whole swell ends before launch.
    audio.bell(0.042, {
      pitch: 1.25,
      maxDuration: seconds * 0.6,
      attack: Math.min(0.12, seconds * 0.1),
    });
    audio.tone(base * 1.5, duration, {
      gain: 0.043,
      attack: duration * 0.28,
      hold: duration * 0.22,
      bus: 'bell',
    });
    audio.tone(base * 3.02, duration * 0.92, {
      gain: 0.019,
      attack: duration * 0.3,
      hold: duration * 0.2,
      bus: 'bell',
    });
    audio.noise(duration, 0.018, 3600, 'bandpass', {
      attack: duration * 0.28,
      hold: duration * 0.18,
      filterEnd: 5200,
    });
  },

  finaleLaunch(audio, event) {
    audio.bell(0.105, { pitch: 1.5, maxDuration: 0.58 });
    audio.noise(0.1, 0.02, 4200, 'bandpass', { attack: 0.018, hold: 0.02 });
  },

  finaleMiss(audio, event) {
    // The intact shield rings gently. Two high fragments disperse left and
    // right before the next charge swells. No damage or victory transient.
    audio.tone(587.33, 0.33, { gain: 0.055, attack: 0.006 });
    audio.tone(1572.48, 0.23, { gain: 0.027, attack: 0.003, pan: -0.44 });
    audio.tone(2396.3, 0.17, { gain: 0.016, delay: 0.017, attack: 0.004, pan: 0.44 });
  },

  finaleParry(audio, event) {
    audio.duck(0.3);
    audio.bell(0.27, { pitch: 1, resolved: true, tailScale: 1.15 });
    audio.noise(0.024, 0.039, 4400);
  },

  phaseComplete(audio, event) {
    audio.releaseLoop('tune');
    audio.releaseLoop('pressure');
    audio.releaseLoop('laser');
    const seconds = Math.max(1, (event.duration || (event.final ? 2800 : 1800)) / 1000);
    if (event.final) {
      if (audio.completionChime) return;
      audio.completionChime = true;
      audio.victoryChime();
    } else {
      audio.bell(0.17, { pitch: event.phase >= 2 ? 0.9375 : 0.75, resolved: true });
      audio.bell(0.065, { pitch: event.phase >= 2 ? 1.5 : 1.25, resolved: true, delay: seconds * 0.55 });
    }
  },

  phaseStart(audio, event) {
    if (event.phase >= 2)
      audio.bell(0.065, { short: true, resolved: true, pitch: event.phase >= 3 ? 1.5 : 1.25 });
  },

  win(audio, event) {
    if (audio.completionChime) return;
    audio.completionChime = true;
    audio.victoryChime();
  },

  lose(audio, event) {
    audio.defeatChime();
  },
};
