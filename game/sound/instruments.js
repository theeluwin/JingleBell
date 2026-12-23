import sound from '../generated/sound.js';
const {
  bells: BELLS,
  materials: SPECIAL_BELLS,
  notePitch: NOTE_PITCH,
  item: ITEM_CHIME,
  glacier: GLACIER_STRIKES,
} = sound;
export const notePitch = (event) =>
  (NOTE_PITCH[event.style] ?? NOTE_PITCH.straight ?? 1) * (event.parryable ? sound.goldPitch : 1);

export function bell(
  audio,
  strength = 0.12,
  {
    pitch = 1,
    delay = 0,
    short = false,
    resolved = false,
    single = false,
    pan = 0,
    maxDuration = Infinity,
    tailScale = 1,
    attack = null,
    material = null,
  } = {}
) {
  const profile = material
      ? SPECIAL_BELLS[material] || SPECIAL_BELLS.soft
      : BELLS[audio.bellType] || BELLS.jingle,
    tail = Math.min(maxDuration, profile.tail * (short ? 0.28 : 1) * (resolved ? 1.08 : 1) * tailScale),
    count = short ? Math.min(3, profile.ratios.length) : profile.ratios.length,
    root = profile.base * pitch;
  // Keep the original bodies, including Grand's 245 Hz tubular fundamental.
  // Resolution softens the upper partials; it never turns the metal into a
  // harmonic keyboard chord. Higher partials decay before the body does.
  for (let i = 0; i < count; i++)
    audio.tone(
      root * profile.ratios[i],
      profile.decays ? tail * profile.decays[i] : tail / (1 + i * 0.32),
      {
        gain: strength * profile.weights[i] * (resolved && i > 0 ? 0.82 : 1),
        delay,
        bus: profile.bus || 'bell',
        pan,
        attack: attack ?? profile.attack,
      }
    );
  if (material) return;

  // Additional modes differ by instrument, but all use the same oscillator.
  for (const mode of profile.extras || []) {
    if ((mode.paired && single) || (mode.fullOnly && short)) continue;
    const seconds =
      mode.tailScale != null
        ? tail * mode.tailScale
        : Math.min(maxDuration, (short ? mode.shortTail : null) ?? mode.tail);
    const options = {
      gain: strength * mode.weight,
      delay: delay + (mode.delay ?? 0),
      bus: profile.bus || 'bell',
      pan: pan || mode.pan || 0,
      attack: attack ?? mode.attack,
    };
    if (mode.wave) options.type = mode.wave;
    audio.tone(root * mode.ratio, seconds, options);
  }
}

export function glacierStrike(audio, stage) {
  const { hz, gain, tail, pan } = GLACIER_STRIKES[stage];
  audio.bell(gain, { material: 'pizza', pitch: hz / SPECIAL_BELLS.pizza.base, pan, maxDuration: tail });
  if (stage === 0)
    audio.noise(0.66, 0.017, 2600, 'bandpass', {
      attack: 0.04,
      hold: 0.16,
      filterEnd: 5600,
      texture: 'wind',
    });
  if (stage === 3) {
    // A slightly split fifth beats at 4.6 Hz. Keep the crack brief so the
    // parry and the first returning note have their own space above it.
    audio.tone(880, 1.32, { gain: 0.059, attack: 0.002, pan: -0.16, bus: 'main' });
    audio.tone(884.6, 1.09, { gain: 0.023, attack: 0.002, pan: 0.16, bus: 'main' });
    audio.noise(0.035, 0.027, 5100, 'highpass');
  }
}

export function magicBell(
  audio,
  frequency,
  duration,
  gain,
  { delay = 0, attack = 0.003, rough = false, pan = 0 } = {}
) {
  // Contact feedback lives above the boss's material register. A close,
  // dissonant pair means damage; clean separated partials mean a good catch.
  const { ratios, weights } = rough ? sound.contact.rough : sound.contact.clean;
  for (let i = 0; i < ratios.length; i++)
    audio.tone(Math.min(8800, frequency * ratios[i]), duration / (1 + i * 0.45), {
      gain: gain * weights[i],
      delay,
      attack,
      pan,
      bus: 'main',
    });
}

export function itemChime(audio, kind) {
  // The high octave blossoms after the key instead of striking with the
  // other bells. Opposite pans separate its trail, with the envelope and
  // detuning doing the same job in mono. No extra voices or feedback bus.
  audio.duck(0.56);
  const bright = kind === 'power';
  for (const { hz, delay, tail, gain, pan } of ITEM_CHIME) {
    const side = bright ? -pan : pan;
    audio.tone(hz, tail, { delay, attack: 0.012, hold: 0.014, gain, pan: side, bus: 'main' });
    audio.tone(hz * 2 + (bright ? 4 : -3), tail * 0.9, {
      delay,
      attack: bright ? 0.045 : 0.058,
      hold: 0.018,
      gain: gain * (bright ? 0.33 : 0.24),
      pan: -side * 2,
      bus: 'main',
    });
  }
}

export function victoryChime(audio) {
  // A brief D-major rise resolves on the octave. It belongs to completed
  // victories only; ordinary parries and intermediate rallies keep one hit.
  audio.bell(0.17, { resolved: true, tailScale: 1.1, maxDuration: 1.7 });
  for (const { hz, tail, gain, delay, pan } of sound.victory)
    audio.magicBell(hz, tail, gain, { delay, attack: 0.006, pan });
  audio.tone(293.66, 1.85, { gain: 0.055, delay: 0.7, attack: 0.012, bus: 'bell' });
  audio.tone(440, 1.65, { gain: 0.025, delay: 0.7, attack: 0.012, bus: 'bell' });
}

export function warningBell(audio, kind, stage = 0) {
  // Two low gathering knocks and a firmer third warning belong to the
  // existing visible flashes. The actual attack owns the final open strike.
  const { gain, pitch, tail } = sound.warning[Math.min(sound.warning.length - 1, stage)];
  audio.bell(gain, { material: kind, pitch, maxDuration: tail, attack: 0.006 });
}

export function noteTell(audio, event) {
  const key =
    event.groupId == null
      ? event.groupIds?.length
        ? event.groupIds.join(',')
        : null
      : String(event.groupId);
  if (key && audio.noteTellKeys.has(key)) return;
  if (key) {
    audio.noteTellKeys.add(key);
    if (audio.noteTellKeys.size > 128)
      audio.noteTellKeys.delete(audio.noteTellKeys.values().next().value);
  }
  // The staff is a visual preview only. One actual group gets one quiet bell,
  // irrespective of its ray count or any former score pitches/instruments.
  audio.bell(sound.launch.preview, { pitch: notePitch(event), short: true, maxDuration: 0.34 });
}
