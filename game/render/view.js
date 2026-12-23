/** 엔진의 화면 상태를 읽는 공통 함수. 그리기 전용 잔상과 실제 위험을 구분한다. */
import { clamp } from '../paint.js';

export const angularDistance = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export const playerBodies = (v) => (v.players?.length ? v.players : [v.player || {}]);

// Retired hazards belong only to material drawing, never to warnings or cues.
// Paint dissolving blades behind the next cast, especially in the finale.
const NO_HAZARDS = Object.freeze([]);

export const hazardBodies = (v) => {
  const active = v.hazards?.length ? v.hazards : v.hazard ? [v.hazard] : NO_HAZARDS;
  return v.hazardGhosts?.length ? v.hazardGhosts.concat(active) : active;
};

export const hazardMaterialView = (v, h) =>
  h.cancelledGhost && Number.isFinite(h.retiredAt) ? { ...v, time: h.retiredAt } : v;

// Lessons freeze gameplay, while the impact that introduced the lesson is
// allowed to settle. The engine preserves this visual age on coach release.
export const effectAge = (v, e) =>
  (v.time || 0) -
  e.time +
  (e.lessonAge || 0) +
  (v.tutorial?.coaching ? Math.max(0, v.tutorial.coachElapsed || 0) : 0);

export const resonanceStrength = (v, e) =>
  clamp(
    e?.visualStrength ?? (v.boss?.bellType === 'twin' ? 0.65 : 1) * (e?.sharedInput ? 0.5 : 1),
    0.25,
    1
  );

// The intermediate contact still launches a reply and plays its own bell.
// Only a completed exchange earns the green front and landing accent.
export const confirmedHit = (e) =>
  e.type === 'bossHit' && e.source === 'resonance' && (!e.rally || e.rallyFinal);

// One instrument, one cue. Rank all live wheel/snowball approaches across
// every tip by wrapped distance. A passing body cannot flip the cue to the
// opposite side. During a reversal pause use the imminent return direction.
export const rollingHazardCue = (v) => {
  const hazards = v.hazards?.length ? v.hazards : v.hazard ? [v.hazard] : [];
  let near = null;
  for (const p of playerBodies(v)) {
    const angle = p.angle ?? Math.PI / 2;
    for (const h of hazards) {
      if (
        h.visualOnly ||
        h.cancelledGhost ||
        (h.kind !== 'orbit' && h.kind !== 'veil') ||
        (h.phase !== 'tell' && h.phase !== 'active')
      )
        continue;
      if (
        h.kind === 'veil' ? (p.hideProgress || 0) > 0.65 : p.mode === 'jump' || (p.jumpProgress || 0) > 0
      )
        continue;
      const direction = h.direction || (h.turning ? -(h.baseDirection || 1) : 1),
        a = h.currentAngle ?? h.angle ?? 0;
      const offset = Math.atan2(Math.sin(a - angle), Math.cos(a - angle)),
        lead = -offset * direction;
      if (lead < 0 || lead >= (h.phase === 'tell' ? 1 : 0.85) || (near && lead >= near.lead)) continue;
      near = { kind: h.kind, angle, side: -direction, lead };
    }
  }
  return near;
};
