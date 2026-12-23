/** 반지름과 소멸 시각 계산 */
import { CONFIG } from '../data.js';
import { NOTE_SIZE_RULES, ARC_RETIRE_RULES } from './rules.js';
import { clamp } from './geometry.js';

function noteRadius(g) {
  const base = Number.isFinite(g.radius) ? g.radius : g.parryable ? 0.031 : CONFIG.bulletRadius;
  if (
    g.visual === 'soundArc' ||
    g.arcHalfAngle > 0 ||
    g.style === 'bit' ||
    g.visual === 'candy' ||
    g.finalNote
  )
    return base;
  const authoredTravel = g.travel ?? g.contactAt - g.launchAt,
    travel = Number.isFinite(authoredTravel)
      ? Math.max(1, authoredTravel)
      : NOTE_SIZE_RULES.referenceTravel,
    scale = clamp(
      (travel / NOTE_SIZE_RULES.referenceTravel) ** NOTE_SIZE_RULES.exponent,
      NOTE_SIZE_RULES.minScale,
      NOTE_SIZE_RULES.maxScale
    );
  return clamp(base * scale, NOTE_SIZE_RULES.minRadius, NOTE_SIZE_RULES.maxRadius);
}

function projectileEndAt(g, radius = noteRadius(g)) {
  if (g.style === 'homing' && !(g.rallyRound > 1)) {
    const speed =
      (CONFIG.normalRadius - CONFIG.normalHitRadius - radius - 0.18) /
      Math.max(1, g.contactAt - g.launchAt);
    // At the last turn, a slow seeker is at most start radius + path length
    // from the centre. The far rim is another 1.23 away. Reserving a full
    // diameter here would push the next score past its intended beat.
    const steering = g.homingLifetime ?? 3100,
      exitDistance = g.visual === 'electric' ? Math.min(2.5, 0.18 + speed * steering + 1.23) : 2.5;
    return g.launchAt + steering + Math.ceil(exitDistance / Math.max(0.00001, speed)) + 20;
  }
  return (
    g.contactAt +
    (g.visual === 'soundArc'
      ? ARC_RETIRE_RULES.visualTail
      : g.style === 'orbit'
        ? (g.orbitDuration ?? CONFIG.orbitNoteDuration)
        : 550)
  );
}
export { noteRadius, projectileEndAt };
