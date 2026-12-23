// Translate recent combat events into visual impulses. No game clocks or
// contact state are advanced here. The authored gains live in the model.
import { clamp } from './geometry.js';

export function bellReaction(v, model, time) {
  const { motion } = model;
  let strike = 0,
    recoil = 0,
    celebrate = 0,
    slam = 0,
    impactFrame = 0,
    replyStamp = 0,
    resonanceStamp = 0,
    heavyDrop = 0;
  const sideStrike = [0, 0],
    tubeStrike = new Array(model.pendants?.length ?? 0).fill(0);
  for (const e of v.effects || []) {
    const age = time - e.time;
    if (age < 0) continue;
    if (e.type === 'launch' && (e.rallyRound || 1) <= 1 && age < 900) {
      const weight = clamp(e.weight ?? 1, 0.5, 1.9),
        period = motion.strikePeriodMs,
        decay = motion.strikeDecayMs,
        pulse = Math.sin((age + 22) / period) * Math.exp(-age / decay) * weight * 1.1;
      strike += pulse;
      if (e.voice === 'both') {
        sideStrike[0] += pulse * 0.84;
        sideStrike[1] += pulse * 0.84;
      } else sideStrike[(e.strokeSide ?? ((e.groupId || 0) % 2 ? -1 : 1)) < 0 ? 0 : 1] += pulse;
      const tube = Number.isFinite(e.voice) ? e.voice : e.groupId || 0;
      if (tubeStrike.length) tubeStrike[Math.abs(tube) % tubeStrike.length] += pulse;
      if (motion.drop)
        heavyDrop += Math.sin(Math.min(1, age / 240) * Math.PI) * Math.exp(-age / 270) * weight;
      impactFrame = Math.max(impactFrame, age < 52 ? (1 - age / 52) * 0.62 * Math.min(1.5, weight) : 0);
    }
    if (e.type === 'hazardStart' && e.kind !== 'echo' && age < 900) {
      slam += Math.sin((age + 36) / 72) * Math.exp(-age / 310) * 1.12;
      impactFrame = Math.max(impactFrame, age < 72 ? 1 - age / 72 : 0);
    }
    if (e.type === 'bossHit' && age < 440) {
      const returned = e.source === 'resonance',
        strength = returned ? clamp(e.visualStrength ?? motion.resonance, 0.25, 1) : 1,
        envelope = Math.exp(-age / (returned ? 155 : 90));
      recoil +=
        Math.sin((age + 15) / (returned ? 46 : 43)) * envelope * (returned ? 1.95 : 0.24) * strength;
      if (returned) {
        resonanceStamp = Math.max(resonanceStamp, Math.exp(-age / 78) * strength);
        impactFrame = Math.max(impactFrame, age < 62 ? (1 - age / 62) * 0.64 * strength : 0);
      }
    }
    if (e.type === 'bossBreak' && age < 680) {
      const strength = 0.5 + 0.5 * clamp(e.quality ?? 1);
      recoil += Math.sin((age + 20) / 55) * Math.exp(-age / 220) * 2.0 * strength;
      impactFrame = Math.max(impactFrame, age < 80 ? (1 - age / 80) * strength : 0);
    }
    if ((e.type === 'bossReturn' || e.type === 'rallyReturn') && age < 470) {
      const first = Math.exp(-age / 65),
        second = age >= 82 ? Math.exp(-(age - 82) / 75) : 0;
      replyStamp = Math.max(replyStamp, first * 0.85 + second);
      strike +=
        Math.sin((age + 17) / 33) * Math.exp(-age / 160) * 1.28 +
        (age >= 82 ? Math.sin((age - 65) / 31) * Math.exp(-(age - 82) / 150) * 0.8 : 0);
      impactFrame = Math.max(impactFrame, first * 0.6, second * 0.72);
    }
    if (e.type === 'phaseComplete' && !e.final && age < (e.duration || 1800))
      celebrate = Math.max(celebrate, Math.sin((Math.PI * age) / (e.duration || 1800)));
  }
  strike = clamp(strike, -2, 2);
  slam = clamp(slam, -1.4, 1.4);
  return {
    strike,
    recoil,
    celebrate,
    slam,
    impactFrame,
    replyStamp,
    resonanceStamp,
    heavyDrop,
    sideStrike,
    tubeStrike,
  };
}
