/** 실제 전조가 드러나는 시점과 공존할 수 없는 동작을 정의한다. */
import { CONFIG as C } from '../data.js';
import { isScoredNote, noteCueAt } from '../note-score.js';

const summoned = (kind) => kind === 'veil' || kind === 'orbit' || kind === 'pizza';

// A blue star follows the marks the player can already see. A printed
// future beat alone does not cancel an unrelated attack in the same bar.
const hiddenAim = (g) =>
  (g.frostRecovery && !g.recoveryDecided) ||
  (!g.locked && (g.target === 'hazardGap' || g.target === 'invite' || g.target === 'route'));

const aimAt = (g) => g.aimPreviewAt ?? (g.previewAtLock ? g.lockAt : g.launchAt - C.aimLead);

const targetAt = (g) => g.targetPreviewAt ?? (g.previewAtLock ? g.lockAt : g.launchAt - C.targetLead);

const arcAt = (g) => g.arcCueAt ?? g.launchAt - C.targetLead;

function attackShown(g, now, startedAt) {
  if (g.noteTellSent || g.arcTellSent || now >= g.launchAt) return true;
  if (g.visual === 'soundArc') return now >= arcAt(g);
  if (isScoredNote(g) && now >= noteCueAt(g, startedAt)) return true;
  return !hiddenAim(g) && (now >= aimAt(g) || (g.parryable && now >= targetAt(g)));
}

const posture = (kind) =>
  ['area', 'veil'].includes(kind) ? 'hide' : ['ring', 'orbit'].includes(kind) ? 'jump' : null;

// A field can keep moving through the next call. Choose an available
// response before resorting to delaying an incompatible, already drawn cell.
const conflictsWithSummon = (active, next) =>
  summoned(next) ||
  next === 'rally' ||
  (active === 'pizza' && next === 'homing') ||
  !!(posture(active) && posture(next) && posture(active) !== posture(next));

export { summoned, conflictsWithSummon, attackShown, posture, arcAt, hiddenAim, aimAt, targetAt };
