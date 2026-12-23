/** 화면 바깥 발사체의 예약, 예고, 조준과 충돌을 관리한다. */
import { CONFIG as C, PATTERNS, getBoss } from '../data.js';
import { sampleProjectile, bitGeometry, projectileSweepTouchesPlayer } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { worldToCamera } from '../camera.js';
import { retain, liveSource, liveBit } from './lifetime.js';
import { polar } from './geometry.js';

export function bitsAwake(game) {
  const s = game.state,
    b = getBoss(s.bossId);
  return !!b.bits && (s.phase >= b.bits.phase || !!(s.patternId && PATTERNS[s.patternId]?.horizon));
}

export function bitPath(game, side, launchAt, origin = null) {
  const s = game.state,
    b = getBoss(s.bossId),
    source = origin ?? worldToCamera(side * 1.2, -0.85, -game._cameraAngle()),
    target = polar(0.95, s.angle);
  // An emitter appears above the current view, then stays fixed in the world.
  // Its aim tracks only until the visible lock. Rotation moves the locked
  // flight across the screen, so either direction can evade that trajectory.
  return {
    style: 'bit',
    space: 'world',
    visual: 'candy',
    incoming: true,
    parryable: false,
    stopAtTarget: true,
    radius: 0.035,
    sourceX: source.x,
    sourceY: source.y,
    targetX: target.x,
    targetY: target.y,
    launchAt,
    contactAt: launchAt + (b.bits.travel ?? 580),
  };
}

export function bitWindowClear(game, from, to, e = game.state.encounter) {
  const s = game.state;
  const boss = getBoss(s.bossId),
    continuous = !!boss.bits?.continuous;
  if (!continuous && e?.scorePreviewUntil > from) return false;
  if (s.finale || s.phaseTransitionUntil || from < s.breakUntil) return false;
  if (!continuous && boss.quietDuration && (!e || to > e.attackEndAt || from >= e.attackEndAt))
    return false;
  if (e?.soloWindows?.some((w) => from < w.end + C.soloClearance && to > w.start - C.soloClearance))
    return false;
  // The four-way field already limits movement to a quadrant. Let its
  // score be notes and electricity alone. Reserve this before pagination.
  if (
    game._bitsAwake() &&
    e?.hazards?.some(
      (h) => h.kind === 'electric' && h.arms === 4 && !h.cancelled && from < h.endAt && to > h.contactAt
    )
  )
    return false;
  // Candy owns its clock and may accompany notes, beams or another mechanic.
  // Admit the complete source-warning/flight promise only while it would be
  // at most the third active family; never evict a shot already in the world.
  const windows = [
    ...(e?.groups || [])
      .filter((g) => !g.cleared && !g.rally)
      .map((g) => ({
        kind: g.style === 'homing' ? 'homing' : 'notes',
        start: g.launchAt,
        end: g.endAt,
      })),
    ...(e?.hazards || [])
      .filter((h) => !h.cancelled)
      .map((h) => ({ kind: h.kind, start: h.cueAt, end: h.endAt })),
  ].filter((w) => w.start < to && w.end > from);
  const points = [from, ...windows.filter((w) => w.start > from && w.start < to).map((w) => w.start)];
  return points.every(
    (t) => new Set(windows.filter((w) => w.start <= t && w.end > t).map((w) => w.kind)).size < 3
  );
}

export function advanceBits(game, oldTime, oldBodies, oldCameraAngle = game._cameraAngle()) {
  const s = game.state;
  if (!game._bitsAwake() || s.time < s.breakUntil) return;
  const b = getBoss(s.bossId),
    config = b.bits;
  if (!s.nextBitAt) s.nextBitAt = s.time + C.candyDelay;
  if (s.time + 1e-7 >= s.nextBitAt) {
    const plan = s.encounter?.candyPlan;
    // Never insert an unannounced beat into an open bar. A missed
    // reservation keeps its crossed-out position.
    const slot = plan?.find((q) => !q.issued && !q.cancelled && q.startedAt >= s.time - 1e-6);
    if (plan) for (const q of plan) if (!q.issued && q.startedAt < s.time - 1e-6) q.cancelled = true;
    if (plan && (!slot || slot.startedAt > s.time + 1e-6)) {
      s.nextBitAt = slot?.startedAt ?? Math.max(s.time + 1, s.encounter.endAt);
    } else {
      const side = s.bitCycle % 2 === 0 ? -1 : 1,
        launchAt = slot?.launchAt ?? s.time + (config.warning ?? 900);
      const path = game._bitPath(side, launchAt),
        geometry = bitGeometry(path);
      if (geometry.valid && game._bitWindowClear(s.time, geometry.endAt)) {
        const source = Object.assign(slot ?? { id: ++game.objectId }, {
          space: 'world',
          issued: true,
          side,
          startedAt: s.time,
          launchAt,
          lockAt: launchAt - (config.lockLead ?? 420),
          warning: config.warning ?? 900,
          x: path.sourceX,
          y: path.sourceY,
          targetX: path.targetX,
          targetY: path.targetY,
          lockedPath: null,
          fired: false,
        });
        s.bitSources.push(source);
        if (!plan && s.encounter) (s.encounter.scoreExtras ??= []).push(source);
        s.nextBitAt = s.time + (config.interval ?? 2050);
        game._emit('bitCharge', {
          space: 'world',
          x: source.x,
          y: source.y,
          side,
          duration: source.warning,
          style: 'bit',
          bit: true,
        });
      } else {
        if (slot) slot.cancelled = true;
        s.nextBitAt = s.time + 100;
      }
    }
  }
  for (const source of s.bitSources) {
    if (source.fired || source.cancelled) continue;
    const path = source.lockedPath || game._bitPath(source.side, source.launchAt, source);
    source.targetX = path.targetX;
    source.targetY = path.targetY;
    if (!source.lockedPath && s.time + 1e-7 >= source.lockAt) {
      source.lockedPath = path;
      game._emit('bitLock', {
        space: 'world',
        x: source.x,
        y: source.y,
        targetX: path.targetX,
        targetY: path.targetY,
        side: source.side,
        bit: true,
      });
    }
    if (s.time + 1e-7 >= source.launchAt) {
      const geometry = bitGeometry(path);
      source.fired = true;
      source.fireAt = s.time;
      // Count launches, not warnings cancelled by an earned break.
      s.bitCycle++;
      if (config.burstSize && ++s.bitBurst === config.burstSize) {
        s.bitBurst = 0;
        s.nextBitAt = Math.max(s.nextBitAt, source.startedAt + config.interval + config.burstRest);
      }
      // Once its source is visible, a normal phrase change cannot revoke this
      // attack. Breaks/transitions/finale explicitly clear the source elsewhere;
      // solo reservations include every previously committed exterior lifetime.
      const p = {
        ...path,
        id: source.id,
        groupId: `bit:${source.id}`,
        endAt: geometry.endAt,
        removed: false,
        returned: false,
      };
      s.bitProjectiles.push(p);
      game._emit('bitLaunch', {
        space: 'world',
        x: source.x,
        y: source.y,
        side: source.side,
        angle: Math.atan2(path.targetY - path.sourceY, path.targetX - path.sourceX),
        style: 'bit',
        bit: true,
        parryable: false,
      });
    }
  }
  retain(s.bitSources, s.time, liveSource);
  if (!s.bitProjectiles.length) return;
  const bodies = playerBodies(s),
    cameraAngle = game._cameraAngle();
  for (const p of s.bitProjectiles) {
    if (p.removed || s.time < p.launchAt) continue;
    const time = Math.min(s.time, p.endAt);
    for (const body of bodies) {
      const old = oldBodies.find((q) => q.id === body.id) || body,
        worldOld = polar(old.radius, old.angle),
        worldNow = polar(body.radius, body.angle),
        before = p.space === 'screen' ? worldToCamera(worldOld.x, worldOld.y, oldCameraAngle) : worldOld,
        after = p.space === 'screen' ? worldToCamera(worldNow.x, worldNow.y, cameraAngle) : worldNow;
      if (
        projectileSweepTouchesPlayer(
          p,
          Math.min(time, Math.max(oldTime, p.launchAt)),
          time,
          before,
          after,
          Math.max(old.hitRadius, body.hitRadius)
        )
      ) {
        const point = sampleProjectile(p, time),
          world = p.space === 'screen' ? worldToCamera(point.x, point.y, -cameraAngle) : point;
        game._hurt('캔디의 조준이 고정되면 좌우로 피하세요', {
          ...world,
          angle: body.angle,
          playerAngle: body.angle,
          playerIndex: body.index,
        });
        game._retireProjectile(p);
        game._emit('bitEnd', {
          space: p.space || 'world',
          x: point.x,
          y: point.y,
          angle: point.heading,
          radius: p.radius,
        });
        break;
      }
    }
    if (!p.removed && s.time >= p.endAt) {
      game._retireProjectile(p);
      game._emit('bitEnd', {
        space: p.space || 'world',
        x: p.targetX,
        y: p.targetY,
        angle: Math.atan2(p.targetY - p.sourceY, p.targetX - p.sourceX),
        radius: p.radius,
      });
    }
  }
  retain(s.bitProjectiles, s.time, liveBit);
}
