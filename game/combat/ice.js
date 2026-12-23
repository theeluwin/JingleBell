/** 회전하는 빙하의 공명 표적, 추적탄과 조각 파괴를 관리한다. */
import { CONFIG as C, getBoss } from '../data.js';
import { wrapAngle, sampleHazard } from '../motion.js';
import { NOTE_SCORE_RULES } from '../note-score.js';

export function settleFrostQuestion(game, e, root, outcome) {
  if (
    root.seekerSlot &&
    (!root.frostSeekerId || (outcome === 'cancelled' && game.state.time < root.seekerSlot.launchAt))
  )
    root.seekerSlot.cancelled = true;
  root.frostFailureDecided = true;
  root.frostFailureOutcome = root.returnedHits ? 'returned' : outcome;
  // Only an explicit cleanup can recall the red note. A normal return
  // shatters a sector, giving the player space to avoid the same seeker.
  if (outcome === 'cancelled')
    for (const g of e.groups.filter((g) => g.frostFailureFor === root.id)) {
      g.cleared = true;
      g.retired = true;
      g.result = 'cleared';
      g.pendingContact = null;
      for (const p of game.state.projectiles)
        if (p.groupId === g.id && !p.returned) {
          game._retireProjectile(p);
          p.cleared = true;
          p.pendingAt = null;
          p.pendingContact = null;
        }
    }
  game._refreshEncounterEnd(e);
}

export function advanceFrostQuestions(game, e) {
  const s = game.state;
  // A successful question can append a new seeker while this loop runs.
  for (let i = 0, n = e.groups.length; i < n; i++) {
    const root = e.groups[i];
    if (!root.frostMissile || root.frostFailureDecided) continue;
    const h = e.hazards.find((h) => h.id === root.hazardId),
      allowed = getBoss(s.bossId).policy.frostMissilePhase === s.phase && h?.frostQuestions;
    // This narrow exception belongs only to the crown's authored ice question.
    // A return commits at the bell. The seeker then travels independently.
    if (
      !allowed ||
      root.cleared ||
      root.returnedHits ||
      !h ||
      h.cancelled ||
      h.finished ||
      s.time >= h.endAt ||
      h.brokenSlices.length >= h.slices
    ) {
      game._settleFrostQuestion(e, root, root.returnedHits ? 'returned' : 'cancelled');
      continue;
    }
    if (root.frostSeekerId) {
      if (
        s.time >= root.endAt + s.tuning.lateParryWindow &&
        !s.returns.some((r) => r.groupId === root.id && !r.landed)
      )
        game._settleFrostQuestion(e, root, 'seeker');
      continue;
    }
    const config = root.frostMissile,
      tell = Math.max(NOTE_SCORE_RULES.previewDuration, config.tellDuration ?? 650),
      travel = config.travel ?? 1150,
      cueAt = root.launchAt + (config.launchDelay ?? 300) - tell;
    if (s.time + 1e-7 < Math.max(h.cueAt, cueAt)) continue;
    // Count both announced and live seekers. A full campaign slot is
    // cancelled on its original beat without evicting any existing notes.
    const reserved = e.groups
      .filter((g) => g.style === 'homing' && !g.rally && !g.cleared && !g.retired && g.endAt > s.time)
      .reduce((n, g) => n + g.count, 0);
    if (reserved >= C.maxHomingNotes) {
      // A reserved strike cannot slide right if a previous seeker lingers.
      if (root.seekerSlot) game._settleFrostQuestion(e, root, 'cancelled');
      continue;
    }
    const next = game._makeNoteGroup(
      {
        at: tell + travel,
        travel,
        style: 'homing',
        target: 'track',
        layout: 'radial',
        count: 1,
        spread: 0,
        offset: 0,
        curve: 0,
        parryable: false,
        homingTurnRate: 3.2,
        homingStopDistance: config.homingStopDistance ?? 0.58,
        homingLifetime: config.homingLifetime ?? 1900,
        partIndex: root.partIndex,
        partKey: root.partKey,
        frostFailureFor: root.id,
        frostHazardId: h.id,
      },
      e.groups.length,
      s.time,
      e.mirror
    );
    next.aimPreviewAt = s.time;
    next.scoreCueAt = s.time;
    next.targetPreviewAt = s.time;
    if (root.seekerSlot) {
      root.seekerSlot.groupId = next.id;
      next.writtenSeeker = true;
    }
    root.frostFailureOutcome = 'approaching';
    root.frostSeekerId = next.id;
    e.groups.push(next);
    game._spawnProjectiles(next);
    game._refreshEncounterEnd(e);
  }
}

export function fractureFrost(game, h, r) {
  const s = game.state,
    e = s.encounter;
  if (!e || h.kind !== 'pizza' || s.time < h.contactAt || s.time > h.endAt) return false;
  const pose = sampleHazard(h, s.time),
    source = e.groups.find((g) => g.id === r.groupId),
    next = e.groups
      .filter(
        (g) =>
          g.target === 'hazardGap' &&
          g.hazardId === h.id &&
          g.locked &&
          g.contactAt > s.time &&
          (g.gapIndex || 0) === (source?.gapIndex || 0)
      )
      .sort((a, b) => a.contactAt - b.contactAt)[0];
  const wanted = next?.aimAngle ?? wrapAngle(r.angle + (h.direction * Math.PI) / h.slices),
    alive = Array.from({ length: h.slices }, (_, i) => i).filter((i) => !h.brokenSlices.includes(i));
  alive.sort(
    (a, b) =>
      Math.abs(wrapAngle(pose.currentAngle + (a * Math.PI * 2) / h.slices - wanted)) -
      Math.abs(wrapAngle(pose.currentAngle + (b * Math.PI * 2) / h.slices - wanted))
  );
  if (!alive.length) return false;
  const sliceIndex = alive[0],
    angle = wrapAngle(pose.currentAngle + (sliceIndex * Math.PI * 2) / h.slices);
  h.lastFractureAt = s.time;
  h.brokenSlices.push(sliceIndex);
  s.stats.shattered++;
  s.stats.frostHits++;
  if (h.brokenSlices.length === h.slices) {
    h.endAt = Math.min(h.endAt, s.time + 300);
    h.duration = h.endAt - h.contactAt;
    game._refreshEncounterEnd(e);
  }
  game._emit('frostHit', {
    x: Math.cos(r.angle) * 0.48,
    y: Math.sin(r.angle) * 0.48,
    angle: r.angle,
    hazardId: h.id,
    sliceIndex,
    frozenAngle: null,
    rotationContinues: true,
  });
  game._emit('shatter', {
    angle,
    innerRadius: h.innerRadius,
    outerRadius: h.outerRadius,
    angularHalfWidth: h.angularHalfWidth,
    direction: h.direction,
    source: 'frostCore',
    hazardId: h.id,
    sliceIndex,
  });
  return true;
}
