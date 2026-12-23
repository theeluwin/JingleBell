/** 발사 전조, 조준 확정, 생성과 진행 상태를 갱신한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { wrapAngle, sampleHazard, advanceChaseAngle } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { hasLingeringSummon, isScoredNote, noteColumns, noteCueAt } from '../note-score.js';
import { arcAt } from './telegraphs.js';

export function advanceNoteTells(game, e) {
  const s = game.state;
  // Creation of a chord is only needed on its cue tick. Do the cheap
  // eligibility pass first, including groups added mid-measure. Siblings
  // can share a rounded timestamp but have different preview leads.
  if (
    !e.groups.some(
      (g) =>
        !g.noteTellSent &&
        !g.cleared &&
        s.time <= g.launchAt + 0.001 &&
        s.time >= noteCueAt(g, e.startedAt) &&
        isScoredNote(g)
    )
  )
    return;
  const pending = e.groups.filter((g) => !g.noteTellSent && !g.cleared);
  for (const column of noteColumns({ startedAt: e.startedAt, groups: pending }, s.time)) {
    if (s.time < column.cueAt || s.time > column.launchAt) continue;
    const groups = e.groups.filter((g) => column.groupIds.includes(g.id));
    for (const g of groups) g.noteTellSent = true;
    game._emit('noteTell', {
      groupId: groups[0].id,
      groupIds: column.groupIds,
      count: column.count,
      style: groups[0].style,
      parryable: groups.some((g) => g.parryable),
      weight: Math.max(...groups.map((g) => g.weight ?? 1)),
      tellDuration: column.launchAt - column.cueAt,
      patternId: e.id,
    });
  }
}

export function advanceEncounter(game, e, oldBodies = playerBodies(game.state)) {
  const s = game.state;
  // Lock the moving field before any dependent invitation. Both are sampled
  // at the same visible cue, then the note keeps its announced flight path.
  for (const h of e.hazards)
    if (!h.cancelled && !h.announced && s.time >= h.cueAt) {
      if (h.kind === 'echo') {
        const source = e.groups.find((g) => g.id === h.sourceGroupId);
        const projectile = s.projectiles.find((p) => p.id === h.sourceProjectileId);
        if (!source || projectile?.cleared) {
          h.cancelled = true;
          h.finished = true;
          continue;
        }
        // A reflected note is still in flight. Keep its residue unannounced
        // until the boss accepts the return and commits the cancellation.
        if (projectile?.returned) continue;
        h.aimAngle = wrapAngle(source.aimAngle + h.sourceOffset);
      } else if (Number.isFinite(h.fixedAimAngle)) h.aimAngle = h.fixedAimAngle;
      else if (h.kind !== 'bridge') h.aimAngle = wrapAngle(s.angle + h.anchorOffset);
      h.announced = true;
      h.scoreShown = true;
      game._emit('specialTell', {
        kind: h.kind,
        hazardId: h.id,
        mode: h.mode,
        sequenceIndex: h.sequenceIndex,
        finale: h.finale,
        patternId: e.id,
        tellDuration: h.tellDuration,
        aimLockDelay: Math.max(0, h.lockAt - h.cueAt),
        arms: h.arms,
        marks: 2,
        angle: h.aimAngle,
      });
      game._feedback(
        h.kind === 'electric'
          ? '전기 · 닿으면 잠시 마비돼요'
          : h.kind === 'ring'
            ? '불꽃 · 안쪽으로 점프'
            : h.kind === 'area'
              ? '눈보라 · 고리 속에 숨기'
              : h.kind === 'orbit'
                ? '가시공 · 만날 때 점프'
                : h.kind === 'veil'
                  ? '굴러오는 눈덩이 · 고리 속에 숨기'
                  : h.kind === 'pizza'
                    ? '회전하는 빙하 조각 · 틈을 따라 이동'
                    : h.kind === 'spikes'
                      ? '바깥의 송곳 · 조준 방향에서 이동'
                      : h.kind === 'laser'
                        ? h.mode === 'chase'
                          ? '따라오는 섬광 · 계속 거리를 벌리세요'
                          : '섬광이 뻗습니다 · 조준선을 비우세요'
                        : h.kind === 'echo'
                          ? '고리에 남은 잔향 · 울릴 때 뛰거나 비키기'
                          : h.kind === 'bridge'
                            ? '초록 리본의 입구에서 점프하면 건너편으로'
                            : '이어지는 울림',
        'special',
        h.tellDuration
      );
    }
  for (const g of e.groups) {
    if (g.cleared) continue;
    if (g.frostRecovery && !g.recoveryDecided && s.time >= g.launchAt - C.targetLead) {
      g.recoveryDecided = true;
      const h = e.hazards.find((h) => h.id === g.hazardId);
      // Decide before the first visible invitation. Once shown, the spare note
      // keeps its promise even if another return breaks the last piece later.
      if (!h || h.cancelled || h.finished || s.time >= h.endAt || h.brokenSlices.length >= h.slices) {
        g.cleared = true;
        g.result = 'cleared';
        for (const p of s.projectiles) if (p.groupId === g.id) game._retireProjectile(p);
        game._refreshEncounterEnd(e);
        continue;
      }
      g.scoreShown = true;
    }
    if (!g.locked && s.time >= g.lockAt) {
      if (g.target === 'hazardGap') {
        const h = e.hazards.find((h) => h.id === g.hazardId);
        g.aimAngle = wrapAngle(
          h.aimAngle +
            (h.direction * h.angularSpeed * (g.contactAt - h.contactAt)) / 1000 +
            ((g.gapIndex || 0) * Math.PI * 2) / h.slices
        );
      } else
        g.aimAngle =
          g.target === 'route'
            ? g.routeAngle
            : g.target === 'invite'
              ? game._invitationAngle(g)
              : wrapAngle(s.angle + g.offset);
      g.aimBaseAngle = s.angle;
      g.locked = true;
      for (const p of s.projectiles) if (p.groupId === g.id) p.angle = g.aimAngle + p.offset;
    }
    game._advanceHoming(g, oldBodies);
    if (g.visual === 'soundArc' && !g.arcTellSent && s.time >= arcAt(g) && s.time <= g.launchAt) {
      g.arcTellSent = true;
      game._emit('arcTell', {
        groupId: g.id,
        angle: g.locked ? g.aimAngle : wrapAngle(s.angle + g.offset),
        halfAngle: g.arcHalfAngle,
        weight: g.weight ?? 1,
        tellDuration: g.launchAt - arcAt(g),
        patternId: e.id,
      });
    }
    if (!g.launched && s.time >= g.launchAt) {
      g.launched = true;
      e.stage = 'attack';
      if (g.parryable) s.stats.bluesSeen++;
      game._emit('launch', {
        patternId: e.id,
        style: g.style,
        visual: g.visual,
        halfWidth: g.halfWidth || 0,
        angle: g.aimAngle,
        groupId: g.id,
        parryable: g.parryable,
        intercept: g.intercept,
        incoming: !!g.incoming,
        sourceRadius: g.sourceRadius,
        voice: g.voice,
        weight: g.weight ?? 1,
        originCue: g.originCue || (g.incoming ? 'outside' : 'inside'),
        strokeSide:
          g.strokeSide ?? (g.voice === 0 ? -1 : g.voice === 1 ? 1 : g.index % 2 === 0 ? -1 : 1),
        rally: !!g.rally,
        rallyRound: g.rallyRound,
        rallyRounds: g.rally?.rounds,
      });
      if (g.rallyRound > 1) {
        s.stats.rallyReturns++;
        s.hitStopRemaining = Math.max(s.hitStopRemaining, C.hitStopReply);
        game._emit('bossReturn', {
          angle: g.aimAngle,
          groupId: g.id,
          round: g.rallyRound,
          rounds: g.rally.rounds,
        });
      }
    }
    if (g.result === 'pending' && !g.pendingContact && s.time >= g.endAt) {
      g.result = g.parryable ? 'missed' : 'dodged';
      if (g.parryable) s.stats.blueMisses++;
      else s.stats.dodged++;
      for (const p of s.projectiles) if (p.groupId === g.id) game._retireProjectile(p);
    }
  }
  game._advanceFrostQuestions(e);
  game._tryBreak();
  if (s.encounter !== e) return;
  game._advanceNoteTells(e);
  for (const h of e.hazards) {
    if (h.cancelled) continue;
    if (['laser', 'spikes'].includes(h.kind) && h.announced) {
      if (s.time <= h.lockAt && h.trackDuringCharge) h.aimAngle = s.angle;
      if (s.time >= h.lockAt && !h.aimLocked) {
        h.aimLocked = true;
        h.lockSent = true;
        game._emit(h.kind === 'spikes' ? 'spikeLock' : 'laserLock', {
          kind: h.kind,
          mode: h.mode,
          sequenceIndex: h.sequenceIndex,
          finale: h.finale,
          arms: h.arms,
          angle: h.aimAngle + h.startOffset,
          hazardId: h.id,
        });
      }
      if (h.mode === 'chase' && s.time >= h.contactAt && s.time <= h.endAt) {
        if (h.trackedAngle === null) {
          h.trackedAngle = wrapAngle(h.aimAngle + h.startOffset);
          h.trackedAt = h.contactAt;
        }
        const elapsed = s.time - h.trackedAt,
          previous = h.trackedAngle;
        if (elapsed > 0) {
          h.trackedAngle = advanceChaseAngle(previous, s.angle, elapsed, h.angularSpeed);
          h.trackedVelocity = (wrapAngle(h.trackedAngle - previous) * 1000) / elapsed;
          h.trackedAt = s.time;
        }
      }
    }
    while (h.announced && h.flashIndex < 2) {
      const i = h.flashIndex;
      if (s.time < h.cueAt + h.tellDuration * (i === 0 ? 0.23 : 0.55)) break;
      h.flashIndex++;
      game._emit('flash', { kind: h.kind, mode: h.mode, index: i, patternId: e.id, angle: h.aimAngle });
    }
    if (h.reverseAt != null && s.time < h.endAt) {
      const turnAt = h.contactAt + h.reverseAt;
      if (!h.turnCueSent && s.time >= turnAt - h.reverseTell) {
        h.turnCueSent = true;
        game._emit('hazardTurnCue', {
          kind: h.kind,
          angle: sampleHazard(h, s.time).currentAngle,
          hazardId: h.id,
          duration: h.reverseTell,
        });
      }
      if (!h.turnSent && s.time >= turnAt) {
        h.turnSent = true;
        game._emit('hazardTurn', {
          kind: h.kind,
          angle: sampleHazard(h, s.time).currentAngle,
          hazardId: h.id,
          duration: h.reversePause,
        });
      }
    }
    if (s.time >= h.contactAt && s.time <= h.endAt) e.stage = 'attack';
    if (h.kind === 'electric') game._advanceField(h);
    else if (h.kind === 'pressure') game._advancePressure(h);
    else if (['orbit', 'veil', 'pizza', 'echo', 'laser', 'spikes'].includes(h.kind))
      game._advanceSpatial(h);
    else if (h.kind === 'bridge') {
      if (!h.checked && s.time >= h.contactAt) {
        h.checked = true;
        game._emit('hazardStart', { kind: h.kind, angle: h.aimAngle });
      }
      if (s.time >= h.endAt) h.finished = true;
    } else game._advanceArea(h);
    if (s.encounter !== e || s.status !== 'playing' || s.phaseTransitionUntil) return;
  }
  // A natural rest has no extra state or hidden damage multiplier. Only a
  // player-earned break opens the stronger tuning window.
  if (s.time >= e.attackEndAt && !hasLingeringSummon(e, s.time)) {
    e.stage = 'rest';
    if (!e.restAnnounced && getBoss(s.bossId).quietDuration) {
      e.restAnnounced = true;
      game._emit('bossRest', { duration: e.endAt - s.time, patternId: e.id });
      game._feedback('잠깐 숨 고르기', 'info', e.endAt - s.time);
    }
  }
}
