/** 피격과 늦은 공명의 유예 구간을 관리한다. */
import { CONFIG as C } from '../data.js';
import { wrapAngle } from '../motion.js';
import { playerBodies } from '../player-bodies.js';

export function hitProjectile(game, g, p, point) {
  const s = game.state;
  if (g.result !== 'parried') g.result = 'hit';
  g.hadHit = true;
  if (s.finale) g.hitBodyIndex = point.playerIndex;
  // A fermata can hit only once but keeps gliding and fading through the
  // rail. Retiring it here would leave a frozen 120ms impact ghost.
  if (p.visual === 'soundArc') p.spentArc = true;
  else game._retireProjectile(p);
  p.pendingAt = null;
  p.pendingContact = null;
  game._syncPendingContact(g);
  // Electricity locks lateral movement only. Cover the lock and a short
  // recovery with normal hit protection, keeping defensive inputs available.
  if (p.visual === 'electric') {
    if (s.finale || s.time < s.invulnerableUntil || s.status !== 'playing' || s.phaseTransitionUntil)
      return;
    s.shockDuration = C.shockDuration;
    s.shockUntil = s.time + s.shockDuration;
    s.moving = false;
    s.invulnerableUntil = s.time + C.hurtGrace;
    game._emit('shock', {
      x: point.x,
      y: point.y,
      angle: point.playerAngle ?? s.angle,
      playerIndex: point.playerIndex,
      visual: p.visual,
      groupId: g.id,
      projectileId: p.id,
      duration: C.shockDuration,
    });
    game._feedback('전기 음표 · 잠시 마비', 'bad', C.shockDuration);
    return;
  }
  let reason = p.parryable
    ? p.rallyRound > 1
      ? '붉은 답변 음표가 닿을 때도 공명하세요'
      : '황금 음표가 닿을 때 공명하세요'
    : p.style === 'homing'
      ? '붉은 꼬리 음표는 추적이 멎으면 좌우로 피하세요'
      : '검은 음표는 공명할 수 없습니다 · 좌우로 피하세요';
  if (p.parryable && s.guard.pressedAt > s.time - 1600 && s.time > s.guard.activeUntil)
    reason = '공명이 먼저 끝난 뒤 음표가 닿았습니다';
  if (s.hideProgress > 0.1) reason = '숨은 자리로 향하는 일반 음표도 피해야 합니다';
  if (s.jumpStartedAt !== null) reason = '점프 중에도 음표에 닿으면 맞습니다';
  game._hurt(reason, point);
}

export function advancePendingContacts(game) {
  const s = game.state,
    e = s.encounter;
  if (!e) return;
  for (const p of s.projectiles) {
    const c = p.pendingContact;
    if (!p.removed && !p.returned && c && s.time > c.expiresAt + 1e-7) {
      const g = e.groups.find((g) => g.id === p.groupId);
      if (g) game._hitProjectile(g, p, c.point);
      if (s.status !== 'playing') break;
    }
  }
}

export function tryLateParry(game) {
  const s = game.state,
    e = s.encounter;
  if (!e || !game._canParry()) return false;
  const pending = s.projectiles
    .filter(
      (p) => !p.removed && !p.returned && p.pendingContact && s.time <= p.pendingContact.expiresAt + 1e-7
    )
    .sort((a, b) => a.pendingContact.time - b.pendingContact.time);
  let reflected = false;
  for (const p of pending) {
    const c = p.pendingContact,
      g = e.groups.find((g) => g.id === p.groupId),
      body = playerBodies(s).find((q) => q.id === c.bodyId) || playerBodies(s)[0];
    if (g && game._canParry(body)) {
      game._reflect(g, p, c.point, true, body);
      reflected = true;
      if (s.encounter !== e || s.phaseTransitionUntil) break;
    }
  }
  if (reflected) {
    game._tryBreak();
    return true;
  }
  const h = e.hazards.find(
    (h) => h.kind === 'pressure' && h.pendingUntil && s.time <= h.pendingUntil + 1e-7
  );
  if (h && s.guard.held && Math.abs(wrapAngle(s.angle - h.aimAngle)) < 0.115) {
    game._capturePressure(h, true);
    return true;
  }
  return false;
}

export function hurt(game, reason, point = {}) {
  const s = game.state;
  if (
    s.lesson ||
    s.finale ||
    s.time < s.invulnerableUntil ||
    s.status !== 'playing' ||
    s.phaseTransitionUntil
  )
    return false;
  const bodies = playerBodies(s),
    angle =
      point.playerAngle ??
      (Number.isFinite(point.x) && Number.isFinite(point.y) ? Math.atan2(point.y, point.x) : s.angle),
    body = bodies.reduce((a, b) =>
      Math.abs(wrapAngle(b.angle - angle)) < Math.abs(wrapAngle(a.angle - angle)) ? b : a
    );
  s.stats.misses++;
  s.lastFailure = reason;
  s.stats.damageTaken++;
  if (!s.practice) s.life = Math.max(0, s.life - 1);
  s.invulnerableUntil = s.time + C.hurtGrace;
  s.stunUntil = s.time + s.tuning.hurtStun;
  s.moving = false;
  s.echoUntil = 0;
  s.chain = 0;
  if (!s.lesson) s.strain = Math.max(0, s.strain - 1);
  s.lastStrainAt = s.time;
  s.hitStopRemaining = Math.max(s.hitStopRemaining, C.hitStopHurt ?? 52);
  if (!s.lesson) s.influence = Math.max(s.settled, s.influence - 4);
  game._stopTune('hurt');
  s.guard.eligible = false;
  s.guard.activeUntil = -1e9;
  game._emit('hurt', {
    ...point,
    angle: body.angle,
    playerAngle: body.angle,
    playerRadius: body.radius,
    playerIndex: body.index,
    damage: true,
  });
  game._feedback(reason, 'bad', 1500);
  if (s.life <= 0) {
    s.status = 'lost';
    s.moveIntent = 0;
    s.actionHeld = false;
    s.tuneHeld = false;
    s.guard.held = false;
    game._emit('lose');
  }
  return true;
}
