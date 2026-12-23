// Procedural arc discharge. Short, irregular sparks leave space between
// peaks. No pitched carrier or separate whistle for the warning/contact.
// Generate the same 7 seconds in one pass or bounded idle-time chunks.
export function currentGenerator(ctx) {
  const rate = 16000,
    buffer = ctx.createBuffer(1, rate * 7, rate),
    out = buffer.getChannelData(0);
  let seed = 0x27c5ab19;
  function random() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  }
  // Three shallow pulses per 25 ms. Vary the position, width and strength
  // inside each, keeping the 120 Hz motion out of the audio itself.
  const cycle = rate / 40,
    mod = new Float32Array(cycle);
  for (let k = 0; k < cycle; k++) mod[k] = 1 - 0.17 * Math.cos((6 * Math.PI * k) / cycle);
  let i = 0,
    slot = 0,
    boundary = 0,
    start = 0,
    width = 1,
    accent = 0,
    swell = 1;
  let z1 = 0,
    z2 = 0,
    z3 = 0,
    z4 = 0;
  return function render(count) {
    const stop = Math.min(out.length, i + count);
    for (; i < stop; i++) {
      if (i === boundary) {
        boundary = Math.round((++slot * rate) / 120);
        if (slot % 18 === 1) swell = 0.75 + 0.5 * random();
        width = 39 + random() * 65;
        start = i + random() * (boundary - i - width);
        // Sporadic louder clusters among fine cracks, including a brief
        // pickup near the onset. Attack and release meet the floor smoothly.
        const strong = slot === 4 || slot === 6 || random() < 0.18;
        accent = (strong ? 0.17 + 0.09 * random() : 0.019 + 0.054 * random()) * swell;
      }
      const u = (i - start) / width,
        shape = u > 0 && u < 1 ? 4 * u * (1 - u) : 0;
      const envelope = (0.012 + accent * shape * shape) * mod[i % cycle];
      // A five-tap difference filter rejects both rumble and the very
      // highest frequencies. The short pulses have no resonant decay.
      const white = random() - 0.5,
        sample = (white - 2 * z2 + z4) * Math.SQRT2;
      z4 = z3;
      z3 = z2;
      z2 = z1;
      z1 = white;
      const spark = sample * envelope;
      out[i] = (spark / (1 + Math.abs(spark))) * Math.min(1, i / 128, (out.length - 1 - i) / 128);
    }
    return i === out.length ? buffer : null;
  };
}

// Render one struck A fork and six soft wall reflections. A single finite
// stereo voice can ring across the result panel without a live delay graph.
export function forkGenerator(ctx) {
  const rate = 16000,
    step = rate * 0.175,
    length = rate * 0.9; // 77 periods per echo
  const buffer = ctx.createBuffer(2, length + 6 * step, rate);
  const left = buffer.getChannelData(0),
    right = buffer.getChannelData(1);
  // The split tines hold their pitch while the bright bending mode
  // near 6.26 times the root and the irregular fracture fade first.
  const modes = [
    [440, 0.144, 0.067],
    [442.2, 0.051, 0.18],
    [2754, 0.082, 0.035],
    [2816, 0.044, 0.024],
    [4913, 0.034, 0.012],
  ].map(([hz, amp, decay]) => ({
    w: (2 * Math.PI * hz) / rate,
    amp,
    fall: Math.exp(-1 / (rate * decay)),
  }));
  const echoes = Array.from({ length: 7 }, (_, tap) => {
    const gain = 0.72 ** tap,
      pan = tap === 0 ? 0 : tap % 2 ? 0.29 : -0.29;
    return {
      sample: 0,
      delay: tap * step,
      filter: 1 / (1 + 0.43 * tap),
      l: gain * (1 - pan),
      r: gain * (1 + pan),
    };
  });
  let seed = 0x239f,
    grit = 0.088,
    i = 0;
  return function render(count) {
    const stop = Math.min(length, i + count);
    for (; i < stop; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      let dry = grit * (seed / 2147483648 - 1);
      grit *= 0.992;
      for (const mode of modes) {
        if (mode.amp < 0.00005) continue;
        dry += mode.amp * Math.sin(i * mode.w);
        mode.amp *= mode.fall;
      }
      dry *= Math.min(1, i / 14, (length - 1 - i) / 240);
      for (const e of echoes) {
        e.sample += e.filter * (dry - e.sample);
        left[i + e.delay] += e.sample * e.l;
        right[i + e.delay] += e.sample * e.r;
      }
    }
    return i === length ? buffer : null;
  };
}

export function prepareIdle(step, onError) {
  const schedule = () => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(prepare, { timeout: 110 });
    else setTimeout(prepare, 8);
  };
  const prepare = () => {
    try {
      if (!step()) schedule();
    } catch {
      onError();
    }
  };
  schedule();
}
