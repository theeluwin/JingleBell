/** 물리 스텝이 건너뛰면 안 되는 다음 경계 시각을 찾는다. */
import { CONFIG as C } from '../data.js';

// Stop substeps exactly at authored boundaries. Read the live schedule
// every step because a hit can append replies or move the next encounter.
function nextBoundaryDelay(s) {
  const after = s.time + 1e-7;
  let next = Infinity;
  const visit = (at) => {
    if (at > after && at < next) next = at;
  };
  if (s.finale) {
    visit(s.finale.nextAt);
    visit(s.finale.returnAt);
  }
  visit(s.nextPatternAt);
  visit(s.nextBitAt);
  visit(s.phaseTransitionUntil);
  visit(s.breakUntil);
  visit(s.stunUntil);
  visit(s.shockUntil);
  visit(s.pickupAt);
  visit(s.itemPowerUntil);
  if (s.channel) {
    visit(s.channel.intentUntil);
    visit(s.channel.connectAt);
    visit(s.channel.boostUntil);
  }
  if (s.jumpStartedAt !== null) visit(s.jumpStartedAt + C.jumpDuration);
  for (const r of s.returns) visit(r.hitAt);
  for (const p of s.projectiles) if (p.pendingContact) visit(p.pendingContact.expiresAt);
  for (const q of s.bitSources) {
    visit(q.lockAt);
    visit(q.launchAt);
  }
  for (const p of s.bitProjectiles) visit(p.endAt);
  const e = s.encounter;
  if (e) {
    visit(e.attackEndAt);
    visit(e.endAt);
    for (const g of e.groups) {
      visit(g.seekerCueAt);
      visit(g.lockAt);
      visit(g.launchAt);
      visit(g.contactAt);
      visit(g.endAt);
      visit(g.scoreCueAt);
      visit(g.arcCueAt);
      if (g.pendingContact) visit(g.pendingContact.expiresAt);
      if (g.homingTrack) visit(g.homingTrack.lockAt);
    }
    for (const h of e.hazards) {
      visit(h.cueAt);
      visit(h.lockAt);
      visit(h.contactAt - 200);
      visit(h.contactAt);
      visit(h.endAt);
      visit(h.pendingUntil);
      visit(h.cueAt + h.tellDuration * 0.23);
      visit(h.cueAt + h.tellDuration * 0.55);
      if (h.reverseAt != null) {
        const at = h.contactAt + h.reverseAt;
        visit(at - h.reverseTell);
        visit(at);
        visit(at + h.reversePause);
      }
    }
  }
  return next - s.time;
}

export { nextBoundaryDelay };
