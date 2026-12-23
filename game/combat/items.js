/** 아이템 배치, 원주 위 수집과 파란별 소거 규칙을 관리한다. */
import { CONFIG as C, PICKUP_RULES, getBoss } from '../data.js';
import { clamp, wrapAngle, sampleHazard, hazardTouchesPlayer, playerGeometry } from '../motion.js';
import { playerBodies } from '../player-bodies.js';
import { retain, liveItem } from './lifetime.js';
import { polar } from './geometry.js';
import { summoned, attackShown } from './telegraphs.js';

export function planPickup(game, first = false) {
  const s = game.state,
    b = getBoss(s.bossId);
  if (b.tutorial || s.patternId) {
    s.pickupKind = null;
    s.pickupAt = Infinity;
    return;
  }
  // Each phase gets one healing and one power item. Existing ring objects
  // survive a phase change; new allotments wait for one of the two slots.
  // Unspawned allotments are not banked into a later phase.
  if (!s.pickupOrder.length)
    s.pickupOrder = game._pickupRandom() < 0.5 ? ['clear', 'power'] : ['power', 'clear'];
  s.pickupKind = s.pickupOrder.find((kind) => s.pickupSpawned[kind] < PICKUP_RULES.maxPerKind) ?? null;
  if (!s.pickupKind) {
    s.pickupAt = Infinity;
    return;
  }
  s.pickupRoll = game._pickupRandom();
  s.pickupAt =
    s.time +
    (first ? PICKUP_RULES.firstDelay : PICKUP_RULES.nextDelay) +
    game._pickupRandom() * (first ? PICKUP_RULES.delayRange : PICKUP_RULES.nextDelayRange);
}

export function spawnPickup(game, kind, angle, phaseBonus = false) {
  const s = game.state,
    item = { id: ++game.objectId, kind, angle, radius: C.normalRadius, spawnedAt: s.time };
  if (phaseBonus) item.phaseBonus = true;
  else s.pickupSpawned[kind]++;
  s.pickups.push(item);
  s.stats.pickupsSpawned++;
  game._emit('itemSpawn', { pickupId: item.id, kind, angle, radius: item.radius });
}

export function crownOpeningHeal(game) {
  const s = game.state;
  // Reachable before the first score, on either side of the fork. At
  // most two saved items can block these four separated positions.
  const side = s.seed & 1 ? 1 : -1;
  const angle = PICKUP_RULES.bonusOffsets
    .flatMap((a) => [a, -a])
    .map((offset) => wrapAngle(s.angle + side * offset))
    .find((a) =>
      s.pickups.every((item) => Math.abs(wrapAngle(item.angle - a)) >= PICKUP_RULES.minimumSeparation)
    );
  game._spawnPickup('clear', angle, true);
}

export function advancePickups(game, oldTime, oldBodies) {
  const s = game.state;
  if (s.itemPowerUntil && s.time >= s.itemPowerUntil) {
    s.itemPowerUntil = 0;
    game._emit('itemPowerEnd', { angle: s.angle });
  }
  if (
    s.pickupKind &&
    s.pickups.length < PICKUP_RULES.maxOnRing &&
    s.time >= s.pickupAt &&
    !game._forcedWindow()
  ) {
    const sign = s.pickupRoll < 0.5 ? -1 : 1,
      offset = PICKUP_RULES.nearOffset + s.pickupRoll * PICKUP_RULES.offsetRange,
      candidates = [offset, ...PICKUP_RULES.fallbackOffsets]
        .flatMap((a) => [a, -a])
        .map((a) => wrapAngle(s.angle + a * sign));
    const angle = candidates.find(
      (a) =>
        s.pickups.every(
          (item) => Math.abs(wrapAngle(item.angle - a)) >= PICKUP_RULES.minimumSeparation
        ) &&
        !(s.encounter?.hazards || []).some(
          (h) =>
            !h.cancelled &&
            s.time >= h.contactAt &&
            s.time <= h.endAt &&
            hazardTouchesPlayer(h, s.time, a, { radius: C.normalRadius, hitRadius: C.normalHitRadius })
        )
    );
    if (angle !== undefined) {
      game._spawnPickup(s.pickupKind, angle);
      game._planPickup();
    }
  }
  if (!s.pickups.length) return;
  const bodies = playerBodies(s);
  for (const item of s.pickups) {
    if (item.collected) continue;
    // Items are attached to the rail position: moving past that position also
    // collects them during a jump or while the tip is tucked into the ring.
    const collector = bodies.find((body) => {
      const old = oldBodies.find((q) => q.id === body.id) || body,
        a = wrapAngle(item.angle - old.angle),
        travel = wrapAngle(body.angle - old.angle),
        closest = clamp(a, Math.min(0, travel), Math.max(0, travel));
      return Math.abs(wrapAngle(a - closest)) <= PICKUP_RULES.angularReach;
    });
    if (!collector) continue;
    game._fadePickup(item);
    item.collected = true;
    const payload = {
      kind: item.kind,
      angle: item.angle,
      ...polar(item.radius, item.angle),
      duration: PICKUP_RULES.powerDuration,
      multiplier: PICKUP_RULES.powerMultiplier,
    };
    game._emit('itemCollect', payload);
    if (item.kind === 'clear') {
      s.stats.clearItems++;
      const count = game._clearBullets(),
        clearedHazards = game._clearInteriorHazards(),
        previousLife = s.life,
        healed = Math.min(PICKUP_RULES.heal, C.life - s.life);
      s.life += healed;
      s.stats.healedLife += healed;
      s.stats.clearedProjectiles += count;
      s.stats.clearedHazards += clearedHazards;
      game._emit('itemClear', {
        ...payload,
        clearedCount: count,
        clearedHazards,
        healed,
        life: s.life,
        previousLife,
      });
      if (healed)
        game._emit('heal', {
          amount: healed,
          life: s.life,
          previousLife,
          maxLife: C.life,
          angle: s.angle,
          ...polar(playerGeometry(s).radius, s.angle),
        });
    } else {
      s.stats.powerItems++;
      s.itemPowerUntil = s.time + PICKUP_RULES.powerDuration;
    }
  }
  retain(s.pickups, s.time, liveItem);
}

export function fadePickup(game, item) {
  const s = game.state;
  s.pickupGhosts.push({ ...item, retiredAt: s.time, visualOnly: true });
}

export function fadePickups(game) {
  for (const item of game.state.pickups) game._fadePickup(item);
}

export function clearBullets(game) {
  // Exterior candy has its own warning, lock, projectile and four-shot
  // clock. Keep all four, even while a candy crosses the disk.
  const s = game.state,
    e = s.encounter,
    visible = new Set(),
    removed = new Set();
  for (const g of e?.groups || [])
    if (!g.cleared && attackShown(g, s.time, e.startedAt)) visible.add(g.id);
  let count = 0;
  for (const p of s.projectiles)
    if (
      !p.removed &&
      !p.returned &&
      (visible.has(p.groupId) || s.time >= p.launchAt) &&
      (s.time < p.endAt || p.pendingContact)
    ) {
      game._retireProjectile(p);
      p.cleared = true;
      p.pendingAt = null;
      p.pendingContact = null;
      removed.add(p.groupId);
      count++;
    }
  for (const g of e?.groups || []) {
    if (!removed.has(g.id)) continue;
    game._syncPendingContact(g);
    // Keep the return's encounter until the boss has received it, even
    // when this star just removed the last hostile sibling in a volley.
    if (s.returns.some((r) => r.groupId === g.id && !r.landed)) continue;
    g.cleared = true;
    if (g.result === 'pending') g.result = 'cleared';
    if (g.frostMissile) game._settleFrostQuestion(e, g, 'cancelled');
  }
  for (const slot of e?.scoreExtras || []) {
    if (
      slot.groupId &&
      s.time < slot.launchAt &&
      e.groups.some((g) => g.id === slot.groupId && g.cleared)
    )
      slot.cancelled = true;
  }
  if (e) game._refreshEncounterEnd(e);
  return count;
}

export function clearInteriorHazards(game) {
  const s = game.state,
    e = s.encounter;
  // Remove the field and its movement lock in the same tick, before the
  // collision pass. Lingering fire/snow must not reappear after the wave.
  s.shockUntil = 0;
  s.elementalTrails.length = 0;
  if (!e) return 0;
  let count = 0;
  for (const h of e.hazards) {
    if (h.cancelled || h.kind === 'spikes') continue;
    // A cancelled note cannot leave an echo on a later beat. Otherwise
    // keep attacks whose warnings have not started yet.
    const orphan =
      h.kind === 'echo' && s.projectiles.some((p) => p.id === h.sourceProjectileId && p.cleared);
    if (s.time < h.cueAt && !orphan) continue;
    if (h.finished) {
      if (h.announced && s.time < h.endAt + 250) h.cancelled = true;
      continue;
    }
    // Pending jump/hide and hold decisions can outlive the active body.
    h.cancelled = true;
    h.finished = true;
    h.clearedByItem = true;
    h.pendingResponses = null;
    h.pendingUntil = 0;
    if (h.holding) {
      h.holding = false;
      s.guard.readyAt = s.time;
    }
    if (h.kind === 'electric') {
      h.fieldAngles = [];
      h.fieldSlots = [];
    }
    if (s.time >= h.cueAt) count++;
    if (!summoned(h.kind)) continue;
    const q = sampleHazard(h, s.time);
    if (h.kind === 'pizza')
      for (let i = 0; i < h.slices; i++) {
        if (h.brokenSlices.includes(i)) continue;
        h.brokenSlices.push(i);
        s.stats.shattered++;
        game._emit('shatter', {
          kind: 'pizza',
          source: 'item',
          hazardId: h.id,
          sliceIndex: i,
          angle: wrapAngle(q.currentAngle + (i * Math.PI * 2) / h.slices),
          innerRadius: h.innerRadius,
          outerRadius: h.outerRadius,
          angularHalfWidth: h.angularHalfWidth,
          direction: h.direction,
        });
      }
    else {
      const radius = q.bodyRadius,
        center = q.centerRadius;
      game._emit('shatter', {
        kind: h.kind,
        source: 'item',
        hazardId: h.id,
        ...polar(center, q.currentAngle),
        radius,
        bodyRadius: radius,
        angle: q.currentAngle,
      });
    }
    // Dependent invitations and approaching answers cannot resurrect a field
    // removed by the potion. Unannounced, unrelated future casts keep their turn.
    if (h.kind === 'pizza')
      for (const g of e.groups.filter((g) => g.hazardId === h.id)) {
        if (g.frostMissile) game._settleFrostQuestion(e, g, 'cancelled');
        if (g.launchAt > s.time) {
          g.cleared = true;
          g.result = 'cleared';
          for (const p of s.projectiles)
            if (p.groupId === g.id && !p.returned) {
              game._retireProjectile(p);
              p.cleared = true;
            }
        }
      }
  }
  game._refreshEncounterEnd(e);
  return count;
}
