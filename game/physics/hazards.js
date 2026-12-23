/** 공간 공격의 궤도와 충돌 판정 */
import { clamp, wrapAngle, polar, polygonTouchesCircle, segmentDistanceSquared } from './geometry.js';
import { ROLLING_BODY_RULES } from './rules.js';
import { glacierBladePolygon, glacierContact } from './glacier.js';
import { CONFIG } from '../data.js';
import {
  crystalExpired,
  crystalLancePolygon,
  placeCrystal,
  crystalDangerAngle,
  crystalContact,
} from './crystal.js';
import { touchesElectricField } from '../static-field.js';

// Moving special geometry is shared by collision and rendering. World angles
// remain independent of the player's camera rotation.
function sampleHazard(h, time) {
  const elapsed = Math.max(0, Math.min(h.duration, time - h.contactAt)),
    baseDirection = h.direction || 1,
    speed = h.angularSpeed ?? (h.kind === 'laser' ? 0.38 : 1.15);
  let distance = elapsed / 1000,
    direction = baseDirection,
    velocity = 1,
    turning = false,
    reversed = false,
    turnProgress = 0;
  // The cue is a visible deceleration, followed by a brief stop and a sudden
  // return. Integrating velocity makes the reversal continuous at every phase.
  if (['orbit', 'veil'].includes(h.kind) && Number.isFinite(h.reverseAt) && h.reverseAt > 0) {
    const at = h.reverseAt,
      tell = Math.max(1, Math.min(at, h.reverseTell ?? 300)),
      pause = Math.max(0, h.reversePause ?? 140),
      start = at - tell,
      scale = Math.max(0.1, h.reverseSpeedScale ?? 1.12);
    turnProgress = clamp((elapsed - start) / tell);
    turning = elapsed >= start && elapsed < at + pause;
    reversed = elapsed >= at + pause;
    if (elapsed >= at + pause) {
      distance = (at - tell / 2 - scale * (elapsed - at - pause)) / 1000;
      direction = -baseDirection;
      velocity = -scale;
    } else if (elapsed >= at) {
      distance = (at - tell / 2) / 1000;
      direction = 0;
      velocity = 0;
    } else if (elapsed > start) {
      const t = elapsed - start;
      distance = (start + t - (t * t) / (2 * tell)) / 1000;
      velocity = 1 - t / tell;
    }
  }
  const frozen = h.frozenAt != null && time >= h.frozenAt;
  const pulse = ['laser', 'spikes'].includes(h.kind) && ['pulse', 'thrust'].includes(h.mode),
    tracked = h.kind === 'laser' && h.mode === 'chase' && Number.isFinite(h.trackedAngle);
  const forecastMs = tracked
    ? Math.max(0, Math.min(time, h.contactAt + h.duration) - (h.trackedAt ?? time))
    : 0;
  const angle = frozen
    ? h.frozenAngle
    : tracked
      ? wrapAngle(h.trackedAngle + ((h.trackedVelocity || 0) * forecastMs) / 1000)
      : wrapAngle(
          h.aimAngle +
            (h.startOffset ?? (['laser', 'spikes'].includes(h.kind) ? 0 : -baseDirection * 1.12)) +
            (pulse ? 0 : baseDirection * speed * distance)
        );
  const angularVelocity =
    frozen || pulse ? 0 : tracked ? h.trackedVelocity || 0 : baseDirection * speed * velocity;
  const sectors =
    h.kind === 'pizza'
      ? Array.from({ length: h.slices || 3 }, (_, i) => i)
          .filter((i) => !(h.brokenSlices || []).includes(i))
          .map((i) => wrapAngle(angle + (i * Math.PI * 2) / (h.slices || 3)))
      : undefined;
  const endpoints =
    h.kind === 'bridge'
      ? [h.aimAngle, wrapAngle(h.aimAngle + (direction * Math.PI * 2) / 3)]
      : undefined;
  const angles =
    h.kind === 'electric' && h.fieldAngles
      ? h.fieldAngles
      : ['laser', 'spikes', 'electric'].includes(h.kind)
        ? Array.from({ length: h.arms || 1 }, (_, i) =>
            wrapAngle(angle + (i * Math.PI * 2) / (h.arms || 1))
          )
        : undefined;
  const innerRadius =
      h.innerRadius ??
      (h.kind === 'laser' ? 0.2 : h.kind === 'veil' ? ROLLING_BODY_RULES.snowInner : 0.7),
    outerRadius = h.outerRadius ?? (h.kind === 'laser' ? 1.16 : ROLLING_BODY_RULES.snowOuter);
  const angularHalfWidth = h.angularHalfWidth ?? (h.kind === 'orbit' ? 0.105 : 0.18),
    bladePolygons =
      h.kind === 'pizza'
        ? Array.from({ length: h.slices || 3 }, (_, index) => index)
            .filter((index) => !(h.brokenSlices || []).includes(index))
            .map((index) => {
              const a = wrapAngle(angle + (index * Math.PI * 2) / (h.slices || 3));
              return {
                index,
                sliceIndex: index,
                angle: a,
                polygon: glacierBladePolygon(
                  innerRadius,
                  outerRadius,
                  angularHalfWidth,
                  baseDirection,
                  a
                ),
              };
            })
        : undefined;
  const thrust = h.kind === 'spikes' && h.mode === 'thrust',
    baseRadius = h.baseRadius ?? 1.5,
    baseHalfWidth = h.baseHalfWidth ?? CONFIG.crystalHalfWidth,
    tipStartRadius = h.tipStartRadius ?? 1.12,
    tipEndRadius = Math.max(CONFIG.crystalStopRadius, h.tipEndRadius ?? 0);
  // The material fades independently after the shared physical cutoff.
  const age = time - h.contactAt,
    expired = thrust && crystalExpired(h, time),
    insertion = age >= 0 && !expired ? 1 : 0;
  const lanceTellDuration = Math.max(1, h.tellDuration ?? 1000),
    cue = h.cueAt ?? h.contactAt - lanceTellDuration,
    lanceTellProgress = clamp((time - cue) / lanceTellDuration);
  // Freeze in the time between appearance and aim lock. Tracking may still
  // change the world angle. The crystal never spins about its own centre.
  const freeze = thrust ? clamp((time - cue) / Math.max(1, (h.lockAt ?? h.contactAt) - cue)) : 0;
  const lanceFormation = freeze * freeze * (3 - 2 * freeze);
  const tipRadius = age < 0 ? tipStartRadius : tipEndRadius;
  const lanceLocal =
    !thrust || expired
      ? null
      : crystalLancePolygon(tipRadius, baseRadius, baseHalfWidth, 0, tipEndRadius);
  const polygons = thrust ? (expired ? [] : angles.map((a) => placeCrystal(lanceLocal, a))) : undefined;
  const lanceDangerHalfAngle =
    thrust && age < 0 ? crystalDangerAngle(baseRadius, baseHalfWidth, tipEndRadius) : undefined;
  const radius = h.radius ?? (h.kind === 'orbit' ? ROLLING_BODY_RULES.frostCenter : 1);
  return {
    mode: h.mode,
    spikeDesign: thrust ? 'crystal' : undefined,
    tipRadius,
    tipStartRadius,
    tipEndRadius,
    baseRadius,
    baseHalfWidth,
    insertion,
    polygons,
    lanceLocal,
    lanceDangerHalfAngle,
    lanceTellProgress,
    lanceFormation,
    lanceFacingRotation: 0,
    caneTellProgress: lanceTellProgress,
    caneFacingRotation: 0,
    finale: !!h.finale,
    currentAngle: angle,
    travelAngle: baseDirection * speed * distance,
    direction,
    baseDirection,
    angularVelocity,
    turning: turning && !frozen,
    turnProgress,
    reversed,
    radius,
    radialHalfWidth: h.radialHalfWidth ?? 0.045,
    innerRadius,
    outerRadius,
    centerRadius: h.kind === 'orbit' ? radius : (innerRadius + outerRadius) / 2,
    bodyRadius:
      h.kind === 'orbit'
        ? (h.bodyRadius ?? ROLLING_BODY_RULES.frostRadius)
        : (outerRadius - innerRadius) / 2,
    angularHalfWidth,
    beamHalfWidth: h.beamHalfWidth ?? 0.03,
    angles,
    fieldSlots: h.fieldSlots,
    sectors,
    bladePolygons,
    endpoints,
    originalSlices: h.kind === 'pizza' ? h.slices : undefined,
    brokenCount: h.brokenSlices?.length || 0,
  };
}

function hazardTouchesPlayer(h, time, playerAngle, pg, pose) {
  if (h.kind === 'bridge') return false;
  if (!pose && h.kind === 'pizza') return glacierContact(h, time, playerAngle, pg);
  if (h.kind === 'spikes' && h.mode === 'thrust') return crystalContact(h, time, playerAngle, pg);
  const q = pose ?? sampleHazard(h, time);
  if (h.kind === 'electric')
    return (
      !h.cancelled &&
      time >= h.contactAt &&
      time < h.endAt &&
      touchesElectricField(q.angles, playerAngle, pg.radius, pg.hitRadius)
    );
  if (h.kind === 'pizza') {
    const p = polar(pg.radius, playerAngle);
    return q.bladePolygons.some((blade) => polygonTouchesCircle(blade.polygon, p.x, p.y, pg.hitRadius));
  }
  if (h.kind === 'laser') {
    const p = polar(pg.radius, playerAngle),
      rr = pg.hitRadius + q.beamHalfWidth;
    return q.angles.some((angle) => {
      const a = polar(q.innerRadius, angle),
        b = polar(q.outerRadius, angle);
      return segmentDistanceSquared(a.x, a.y, b.x, b.y, p.x, p.y) <= rr * rr + 1e-10;
    });
  }
  if (h.kind === 'veil' || h.kind === 'orbit') {
    const snowball = polar(q.centerRadius, q.currentAngle),
      player = polar(pg.radius, playerAngle),
      reach = q.bodyRadius + pg.hitRadius;
    return (player.x - snowball.x) ** 2 + (player.y - snowball.y) ** 2 <= reach * reach + 1e-10;
  }
  const floor = ['orbit', 'echo', 'spikes'].includes(h.kind),
    inner = floor ? q.radius - q.radialHalfWidth : q.innerRadius,
    outer = floor ? q.radius + q.radialHalfWidth : q.outerRadius;
  return (q.sectors || q.angles || [q.currentAngle]).some((angle) => {
    const delta = wrapAngle(playerAngle - angle),
      a = clamp(delta, -q.angularHalfWidth, q.angularHalfWidth),
      difference = delta - a;
    const radial = clamp(pg.radius * Math.cos(difference), inner, outer),
      distanceSquared = pg.radius ** 2 + radial ** 2 - 2 * pg.radius * radial * Math.cos(difference);
    return distanceSquared <= pg.hitRadius ** 2 + 1e-10;
  });
}
export { sampleHazard, hazardTouchesPlayer };
