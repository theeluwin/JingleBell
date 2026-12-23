/** 전기, 불꽃, 눈보라와 공간 공격의 접촉 및 회피 유예를 처리한다. */
import { CONFIG as C } from '../data.js';
import { wrapAngle, sampleHazard, hazardTouchesPlayer, playerGeometry } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { contactedElectricArm } from '../static-field.js';
import { polar } from './geometry.js';
import { CRYSTAL_RELEASE_ALPHA } from './limits.js';

export function advanceField(game, h) {
  const s = game.state;
  if (h.finished || s.time < h.contactAt) return;
  if (s.time >= h.endAt) {
    h.finished = true;
    return;
  }
  if (!h.checked) {
    h.checked = true;
    h.fieldAngles = sampleHazard(h, s.time).angles;
    game._emit('hazardStart', {
      kind: h.kind,
      hazardId: h.id,
      angle: h.aimAngle,
      arms: h.arms,
      duration: h.duration,
    });
  }
  // A discharge consumes one fixed ray. Replace, never mutate, arrays
  // already exposed to a rendered frame or a cancellation snapshot.
  for (const body of playerBodies(s)) {
    const index = contactedElectricArm(h.fieldAngles, body.angle, body.radius, body.hitRadius);
    if (index < 0) continue;
    const slots = h.fieldSlots ?? h.fieldAngles.map((_, i) => i);
    h.fieldAngles = h.fieldAngles.filter((_, i) => i !== index);
    h.fieldSlots = slots.filter((_, i) => i !== index);
    if (!h.fieldAngles.length) h.finished = true;
    s.shockDuration = C.fieldShockDuration;
    s.shockUntil = s.time + s.shockDuration;
    s.moving = false;
    game._emit('electricShock', {
      ...polar(body.radius, body.angle),
      angle: body.angle,
      playerIndex: body.index,
      duration: C.fieldShockDuration,
    });
    game._feedback('마비 · 닿은 전기가 사라졌어요', 'special', C.fieldShockDuration);
    break;
  }
}

// Response forgiveness belongs to the matching mechanic, not to the whole
// player hitbox. Ordinary notes, lasers, exterior spikes and ice sectors
// still use their exact shared collision geometry during these inputs.
export function responseKind(game, kind) {
  return ['ring', 'orbit', 'echo'].includes(kind)
    ? 'jump'
    : ['area', 'veil'].includes(kind)
      ? 'hide'
      : null;
}

export function responseActive(game, kind) {
  const s = game.state,
    response = game._responseKind(kind),
    grace = C.reactionEarlyGrace;
  return response === 'jump'
    ? s.jumpStartedAt !== null || s.time - s.jumpEndedAt <= grace
    : response === 'hide' &&
        (s.hideIntent || s.hideProgress > 0.9 || s.time - s.hideReleasedAt <= grace);
}

export function recordResponse(game, h, body) {
  if (h.responded) return;
  h.responded = true;
  const jump = game._responseKind(h.kind) === 'jump',
    s = game.state;
  if (jump) {
    s.stats.jumps++;
    if (h.kind === 'orbit') h.jumpedPass = true;
  } else {
    s.stats.hides++;
    if (h.kind === 'veil') h.hiddenPass = true;
  }
  game._emit(jump ? 'jumpSuccess' : 'hideSuccess', {
    angle: body.angle,
    playerAngle: body.angle,
    playerIndex: body.index,
    kind: h.kind,
    hazardId: h.id,
  });
}

export function resolveResponses(game, h) {
  const s = game.state;
  for (const [id, pending] of Object.entries(h.pendingResponses || {})) {
    if (game._responseActive(h.kind)) {
      h.safeContacts[id] = true;
      game._recordResponse(h, pending.body);
      delete h.pendingResponses[id];
    } else if (s.time > pending.expiresAt + 1e-7) {
      h.hit = true;
      game._hurt(pending.reason, pending.point);
      delete h.pendingResponses[id];
    }
  }
}

export function queueResponse(game, h, body, reason) {
  // Decide damage eligibility at contact, not when the response window ends.
  // An attack touching during hurt grace cannot become a delayed new hit
  // after that grace has expired (or count as a successful jump/hide).
  if (game.state.time < game.state.invulnerableUntil) {
    h.hit = true;
    return;
  }
  h.pendingResponses ??= {};
  h.safeContacts ??= {};
  if (h.pendingResponses[body.id] || h.safeContacts[body.id]) return;
  h.pendingResponses[body.id] = {
    expiresAt: game.state.time + C.reactionLateGrace,
    body: { id: body.id, angle: body.angle, index: body.index },
    reason,
    point: {
      ...polar(body.radius, body.angle),
      angle: body.angle,
      playerAngle: body.angle,
      playerIndex: body.index,
    },
  };
}

export function advanceArea(game, h) {
  const s = game.state;
  if (h.finished || s.time < h.contactAt) return;
  game._resolveResponses(h);
  if (s.time <= h.endAt) {
    if (!h.checked) {
      h.checked = true;
      h.visualEndAt = h.dangerEndAt + (h.kind === 'ring' ? 850 : 1000);
      s.elementalTrails.push({
        id: h.id,
        kind: h.kind,
        contactAt: h.contactAt,
        dangerEndAt: h.dangerEndAt,
        endAt: h.endAt,
        visualEndAt: h.visualEndAt,
      });
      game._emit('hazardStart', {
        kind: h.kind,
        hazardId: h.id,
        angle: h.aimAngle,
        duration: h.duration,
        dangerDuration: h.dangerEndAt - h.contactAt,
        releaseDuration: h.visualEndAt - h.contactAt,
      });
    }
    const pg = playerGeometry(s),
      danger = h.kind !== 'ring' || s.time <= h.dangerEndAt,
      hit =
        danger &&
        (h.kind === 'ring'
          ? pg.radius + pg.hitRadius >= 0.96 && pg.radius - pg.hitRadius <= 1.08
          : pg.radius - pg.hitRadius < 0.95);
    if (danger && !h.hit && !h.responded) {
      const body = playerBodies(s)[0];
      if (game._responseActive(h.kind)) {
        game._recordResponse(h, body);
        h.pendingResponses = {};
      } else if (hit)
        game._queueResponse(
          h,
          body,
          h.kind === 'ring' ? '불꽃은 안쪽 점프로 넘으세요' : '안쪽 잔향이 번질 때는 링 속에 숨으세요'
        );
    }
  }
  if (s.time >= h.endAt && !Object.keys(h.pendingResponses || {}).length) {
    h.finished = true;
    if (!h.hit) {
      if (!h.responded) game._recordResponse(h, playerBodies(s)[0]);
      game._feedback(
        h.kind === 'ring' ? '불꽃을 넘었습니다 · 다음 음표' : '눈보라가 지나갔습니다 · 다시 연결',
        'good',
        850
      );
    }
  }
}

export function advanceSpatial(game, h) {
  const s = game.state;
  if (h.finished || s.time < h.contactAt) return;
  game._resolveResponses(h);
  if (!h.checked) {
    h.checked = true;
    game._emit('hazardStart', {
      kind: h.kind,
      hazardId: h.id,
      mode: h.mode,
      sequenceIndex: h.sequenceIndex,
      finale: h.finale,
      arms: h.arms,
      duration: h.duration,
      angle: sampleHazard(h, s.time).currentAngle,
    });
  }
  if (s.time <= h.endAt) {
    const touching = [],
      response = game._responseKind(h.kind);
    h.safeContacts ??= {};
    // Crystal and glacier contacts transform the fork into the rigid
    // shape's local space. They need no draw mesh at the physics rate.
    const pose = h.kind === 'spikes' || h.kind === 'pizza' ? null : sampleHazard(h, s.time);
    for (const body of playerBodies(s)) {
      const touch = hazardTouchesPlayer(h, s.time, body.angle, body, pose);
      if (response) {
        const wouldTouch =
          body.radius === C.normalRadius && body.hitRadius === C.normalHitRadius
            ? touch
            : hazardTouchesPlayer(
                h,
                s.time,
                body.angle,
                { radius: C.normalRadius, hitRadius: C.normalHitRadius },
                pose
              );
        if (!wouldTouch && !h.pendingResponses?.[body.id]) delete h.safeContacts[body.id];
        if (wouldTouch && game._responseActive(h.kind)) {
          h.safeContacts[body.id] = true;
          game._recordResponse(h, body);
          if (h.pendingResponses) delete h.pendingResponses[body.id];
        }
      }
      const reason =
        h.kind === 'orbit'
          ? '가시공은 안쪽 점프로 넘으세요'
          : h.kind === 'spikes'
            ? '바깥에서 찌르는 거대 송곳의 방향을 비우세요'
            : h.kind === 'pizza'
              ? '회전하는 빙하 조각 사이의 틈을 따라 움직이세요'
              : h.kind === 'laser'
                ? '섬광은 공명할 수 없습니다 · 조준 방향을 보고 움직이세요'
                : h.kind === 'echo'
                  ? '고리에 남은 잔향은 점프로 넘거나 옆으로 비키세요'
                  : '굴러오는 눈덩이는 고리 안에 숨어 보내세요';
      if (
        touch &&
        !h.safeContacts[body.id] &&
        (h.kind === 'pizza' || !(h.touchingBodies || []).includes(body.id))
      ) {
        if (response) game._queueResponse(h, body, reason);
        else {
          h.hit = true;
          game._hurt(reason, {
            ...polar(body.radius, body.angle),
            angle: body.angle,
            playerAngle: body.angle,
            playerIndex: body.index,
          });
        }
      }
      if (touch) touching.push(body.id);
    }
    h.touchingBodies = touching;
    h.wasTouching = touching.length > 0;
  }
  if (s.time >= h.endAt && !Object.keys(h.pendingResponses || {}).length) {
    h.finished = true;
    // Retire one frozen, fully deployed volley into the 160 ms material
    // fade. The tell diamond cannot return or retain a contact of its own.
    if (h.kind === 'spikes' && h.mode === 'thrust')
      s.hazardGhosts.push({
        ...game._hazardView(h, h.contactAt),
        visualOnly: true,
        retiredAt: h.endAt,
        visualAlpha: CRYSTAL_RELEASE_ALPHA,
      });
  }
}

export function capturePressure(game, h, late = false) {
  const s = game.state;
  h.pendingUntil = 0;
  h.holding = true;
  h.late = late;
  game._stopTune('pressure');
  s.guard.activeUntil = -1e9;
  s.guard.readyAt = h.endAt;
  game._emit('holdStart', { angle: s.angle, late });
  game._feedback('첫 접촉 성공 · 울림이 끝날 때까지 유지', 'gold', h.duration);
}

export function advancePressure(game, h) {
  const s = game.state;
  if (h.finished) return;
  if (s.time >= h.contactAt && !h.checked) {
    h.checked = true;
    game._emit('hazardStart', { kind: 'pressure', angle: h.aimAngle });
    const close = Math.abs(wrapAngle(s.angle - h.aimAngle)) < 0.115;
    if (close) {
      if (game._canParry() && s.guard.held) game._capturePressure(h);
      else if (s.tuning.lateParryWindow > 0 && game._standingForParry())
        h.pendingUntil = s.time + s.tuning.lateParryWindow;
      else {
        h.failed = true;
        game._hurt('첫 접촉에 공명하고 짧은 울림을 유지하세요', polar(C.normalRadius, s.angle));
      }
    } else h.dodged = true;
  }
  if (h.pendingUntil && s.time > h.pendingUntil + 1e-7) {
    h.pendingUntil = 0;
    h.failed = true;
    game._hurt('첫 접촉에 공명하고 짧은 울림을 유지하세요', polar(C.normalRadius, s.angle));
  }
  if (h.holding && !s.guard.held) {
    h.holding = false;
    h.failed = true;
    game._hurt('울림이 끝나기 전에 손을 뗐습니다', polar(C.normalRadius, s.angle));
  }
  if (
    h.checked &&
    !h.pendingUntil &&
    !h.holding &&
    !h.failed &&
    s.time < h.endAt &&
    Math.abs(wrapAngle(s.angle - h.aimAngle)) < 0.115
  ) {
    h.failed = true;
    game._hurt('이미 이어진 울림 안으로 들어왔습니다', polar(C.normalRadius, s.angle));
  }
  if (s.time >= h.endAt) {
    h.finished = true;
    if (h.holding) {
      h.holding = false;
      s.guard.eligible = false;
      s.guard.readyAt = s.time + C.parrySuccessRecovery;
      s.stats.holds++;
      s.stats.parries++;
      if (h.late) s.stats.lateParries++;
      game._emit('holdSuccess', { angle: s.angle, ...polar(0.915, s.angle), late: !!h.late });
      game._emit('bossHit', { x: 0, y: 0, boost: true });
      game._feedback('이어진 공명 성공 · 놓고 조율', 'good', 1100);
      game._resonanceReward(C.pressureGain);
    } else if (!h.failed) game._feedback('긴 울림을 비켰습니다', 'info', 650);
  }
}
