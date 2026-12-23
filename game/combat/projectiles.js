/** 탄환의 생성, 운동, 연속 충돌과 퇴장을 처리한다. */
import { CONFIG as C } from '../data.js';
import {
  sampleProjectile,
  projectilePoint,
  radialFlightClear,
  chordGeometry,
  projectileSweepTouchesPlayer,
  createHomingTrack,
  createSeekingTrack,
  advanceSeekingTrack,
  advanceReplyTrack,
  noteRadius,
  projectileEndAt,
} from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { isSeeker, isScoreGroup } from '../note-score.js';
import { polar, bodySweeps, parrySweep, projectileLanes } from './geometry.js';

export function syncPendingContact(game, g) {
  g.pendingContact =
    game.state.projectiles
      .filter((p) => p.groupId === g.id && p.pendingContact && !p.removed && !p.returned)
      .map((p) => p.pendingContact)
      .sort((a, b) => a.time - b.time)[0] || null;
}

export function retireProjectile(game, p) {
  const s = game.state;
  if (p.removed) return;
  if (
    !p.returned &&
    p.visual !== 'candy' &&
    p.style !== 'bit' &&
    s.time >= p.launchAt &&
    !(p.visual === 'soundArc' && s.time >= p.endAt)
  ) {
    const at = Math.min(p.pendingAt ?? s.time, p.endAt - 1e-6),
      pose = sampleProjectile(p, at);
    s.projectileGhosts.push({
      id: p.id,
      groupId: p.groupId,
      space: p.space || 'world',
      style: p.style,
      visual: p.visual,
      layout: p.layout,
      parryable: p.parryable,
      incoming: !!p.incoming,
      rally: !!p.rally,
      rallyRound: p.rallyRound,
      rallyRounds: p.rallyRounds,
      finalNote: !!p.finalNote,
      tailless: !!p.tailless,
      ...pose,
      active: false,
      visualOnly: true,
      retiredAt: s.time,
      alpha: pose.alpha,
    });
  }
  p.removed = true;
}

export function fadeLiveProjectiles(game) {
  for (const p of [...game.state.projectiles, ...game.state.bitProjectiles])
    if (!p.returned) game._retireProjectile(p);
}

export function spawnProjectiles(game, g) {
  const s = game.state;
  // Density is decided before any invitation is visible. Never remove a
  // previously announced homing note to make room for another group.
  if (g.style === 'homing' && !g.rally) {
    g.layout = 'radial';
    g.count = Math.min(C.maxHomingNotes, Math.max(1, g.count || 1));
    g.spread = 0;
    g.spokeCount = 1;
  }
  // Ordinary seeking ends in a committed straight exit. The old seek timeout
  // erased notes inside the arena, often exactly as the next group appeared.
  // Reserve enough time for a full diameter after the last possible turn.
  const lanes = projectileLanes(g),
    radius = noteRadius(g);
  g.scoreCount = lanes.length;
  g.scoreShown = isScoreGroup(g);
  g.endAt = projectileEndAt(g, radius);
  for (const { offset, splitOffset } of lanes) {
    const p = {
      id: ++game.objectId,
      groupId: g.id,
      layout: g.layout,
      style: g.style,
      visual: g.visual,
      halfWidth: g.halfWidth || 0,
      arcHalfAngle: g.arcHalfAngle || 0,
      curve: (g.curve || 0) + (g.pairCurve || 0) * Math.sign(splitOffset),
      turnDirection: g.turnDirection,
      orbitDuration: g.orbitDuration,
      orbitSpeed: g.orbitSpeed,
      chordSkew: g.chordSkew,
      homingTurnRate: g.homingTurnRate,
      homingTurnBudget: g.homingTurnBudget,
      homingLockFraction: g.homingLockFraction,
      homingStopDistance: g.homingStopDistance,
      homingLifetime: g.homingLifetime,
      tailless: !!g.tailless,
      finalNote: !!g.finalNote,
      offset,
      splitOffset,
      angle: g.aimAngle + offset,
      parryable: g.parryable,
      intercept: g.intercept,
      launchAt: g.launchAt,
      contactAt: g.contactAt,
      endAt: g.endAt,
      radius,
      incoming: !!g.incoming,
      sourceRadius: g.sourceRadius,
      rally: !!g.rally,
      rallyRound: g.rallyRound || 0,
      rallyRounds: g.rally?.rounds || 0,
      returned: false,
      removed: false,
    };
    if (g.style === 'chord') {
      p.endAt = chordGeometry(p).endAt;
      g.endAt = Math.max(g.endAt, p.endAt);
    }
    s.projectiles.push(p);
  }
}

export function advanceHoming(game, g, oldBodies) {
  if (g.style !== 'homing') return;
  const s = game.state,
    bodies = playerBodies(s),
    target = bodies.find((body) => body.id === g.homingTargetBodyId) || bodies[0],
    previous = oldBodies?.find((body) => body.id === target.id) || target,
    reply = g.rallyRound > 1;
  if (reply) {
    if (!g.homingTrack) {
      g.aimAngle = target.angle;
      for (const p of s.projectiles) if (p.groupId === g.id) p.angle = g.aimAngle + p.offset;
      if (s.time < g.launchAt) return;
      g.homingTrack = {
        ...createHomingTrack(g),
        turnRate: 2.6,
        turnBudget: Infinity,
        lockFraction: Infinity,
        lockAt: Infinity,
        kind: 'reply',
      };
      g.homingTargetBodyId = target.id;
      for (const p of s.projectiles) if (p.groupId === g.id) p.homingTrack = g.homingTrack;
    }
    if (!s.projectiles.some((p) => p.groupId === g.id && !p.removed && !p.returned && !p.pendingContact))
      return;
    advanceReplyTrack(g.homingTrack, target.angle, s.time, previous.angle);
    return;
  }
  if (s.time < g.launchAt) return;
  for (const p of s.projectiles)
    if (p.groupId === g.id && !p.removed && !p.returned && !p.pendingContact) {
      if (!p.homingTrack) p.homingTrack = createSeekingTrack(p);
      advanceSeekingTrack(
        p.homingTrack,
        { ...polar(target.radius, target.angle), angle: target.angle, radius: target.radius },
        s.time,
        { ...polar(previous.radius, previous.angle), angle: previous.angle, radius: previous.radius }
      );
    }
}

export function advanceProjectiles(game, oldTime, oldBodies) {
  const s = game.state,
    e = s.encounter;
  if (!e) return;
  let sweeps, g;
  for (const p of s.projectiles) {
    if (p.removed || p.returned || s.time < p.launchAt || p.pendingContact) continue;
    // Siblings are normally consecutive, but ownership still follows the ID.
    if (!g || g.id !== p.groupId) g = e.groups.find((q) => q.id === p.groupId);
    if (!g || g.cleared) continue;
    if (s.time >= p.endAt) {
      game._retireProjectile(p);
      continue;
    }
    if (p.spentArc) continue;
    sweeps ??= bodySweeps(s, oldBodies);
    if (radialFlightClear(p, s.time, sweeps.innerEdge)) continue;
    const from = Math.max(oldTime, p.launchAt),
      a = projectilePoint(p, from),
      b = projectilePoint(p, s.time);
    for (const path of sweeps.paths) {
      const { body, oldP, pos, playerRadius } = path;
      if (p.parryable && game._canParry(body) && parrySweep(p, a, b, path)) {
        game._reflect(g, p, b, false, body);
        break;
      }
      if (!projectileSweepTouchesPlayer(p, from, s.time, oldP, pos, playerRadius, a, b)) continue;
      const point = {
        ...sampleProjectile(p, s.time),
        angle: body.angle,
        playerAngle: body.angle,
        playerIndex: body.index,
      };
      if (p.parryable && s.tuning.lateParryWindow > 0 && game._standingForParry()) {
        p.pendingContact = {
          time: s.time,
          expiresAt: s.time + s.tuning.lateParryWindow,
          point,
          bodyId: body.id,
          projectileId: p.id,
        };
        p.pendingAt = s.time;
        game._syncPendingContact(g);
      } else game._hitProjectile(g, p, point);
      break;
    }
    if (
      !p.pendingContact &&
      !p.returned &&
      p.style !== 'chord' &&
      (p.incoming ? Math.hypot(b.x, b.y) < 0.12 : Math.hypot(b.x, b.y) > 1.23)
    ) {
      game._retireProjectile(p);
      p.removalReason = 'exit';
    }
    if (s.encounter !== e || s.status !== 'playing' || s.phaseTransitionUntil) break;
  }
  // Retirement frees the physical slots but never rewrites a campaign
  // downbeat. An isolated practice loop still plays the whole flight.
  let retired = false;
  for (const g of e.groups)
    if (
      isSeeker(g) &&
      g.launched &&
      !g.retired &&
      !s.projectiles.some((p) => p.groupId === g.id && !p.removed && !p.returned)
    ) {
      g.retired = true;
      g.endAt = s.time;
      if (g.result === 'pending') {
        g.result = 'dodged';
        s.stats.dodged++;
      }
      retired = true;
    }
  if (retired && !e.shortScore && s.encounter === e) game._refreshEncounterEnd(e);
  game._tryBreak();
}
