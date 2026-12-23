/** 조준선, 음파 예고, 점프·숨기 힌트와 고양이 방울의 공명 위치를 표시한다. */
import { arcContour } from '../motion.js';
import { C, TAU, circle, clamp, rgba, star, stroke } from '../paint.js';
import { annularSectorPath } from './symbols.js';
import { angularDistance, playerBodies } from './view.js';

// A circle through the earliest valid note centre and both angular
// edges on the fork's orbit. No gameplay radius or timing is enlarged.
export function catchCircle(start, halfWidth, orbit = 0.975) {
  const center = (orbit * orbit - start * start) / (2 * (orbit * Math.cos(halfWidth) - start));
  return { center, radius: center - start };
}

function drawCatchOutline(c, r, guide) {
  const x = r * guide.circle.center,
    size = r * guide.circle.radius,
    active = guide.timingNow;
  const ink = guide.success ? '#208358' : active ? '#ae6307' : '#c58c10';
  // Only colour changes at contact. The rim stays in its own layer
  // above the instrument and below the incoming head.
  circle(c, x, 0, size, null, rgba('#fffef7', 0.94), 4);
  circle(c, x, 0, size, null, rgba(ink, active ? 1 : 0.87), 2);
  if (active) for (const side of [-1, 1]) star(c, x, side * size, r * 0.019, C.gold, C.white);
}

export function updateTutorialGuide(renderer, v) {
  if (!v.boss?.tutorial || v.boss.transitioning) {
    renderer.tutorialGuide = null;
    return;
  }
  const lesson = v.tutorial;
  if (lesson?.step) {
    if (
      !Number.isFinite(lesson.targetAngle) ||
      !['gold', 'clear', 'power'].includes(lesson.targetKind)
    ) {
      renderer.tutorialGuide = null;
      return;
    }
    const angle = lesson.targetAngle,
      kind = lesson.targetKind,
      gold = kind === 'gold';
    const halfWidth = clamp(lesson.targetHalfWidth ?? 0.2, 0.085, 0.34);
    let guide = renderer.tutorialGuide;
    // Once offered, a target has no dependency on player position, pose
    // or the time of the tap. Reuse the geometry until the next offer.
    if (
      !guide?.manual ||
      guide.angle !== angle ||
      guide.halfWidth !== halfWidth ||
      guide.targetKind !== kind
    ) {
      const marker = gold
        ? catchCircle(lesson.circleStart ?? lesson.rangeStart ?? 0.78, halfWidth)
        : null;
      guide = renderer.tutorialGuide = {
        manual: true,
        angle,
        halfWidth,
        targetKind: kind,
        circle: marker,
      };
    }
    const player = v.player || {};
    const available = player.mode !== 'stunned' && (player.hideProgress || 0) < 0.001;
    guide.aligned =
      lesson.aligned ??
      playerBodies(v).some((p) => angularDistance(angle, p.angle ?? Math.PI / 2) <= halfWidth);
    guide.timingNow =
      gold && available && guide.aligned && lesson.timingNow === true && lesson.cue === 'tap';
    guide.success = !!lesson.success;
    return;
  }
  if (v.boss.phase !== 2) {
    renderer.tutorialGuide = null;
    return;
  }
  const player = v.player || {},
    players = playerBodies(v),
    distance = (t) => Math.min(...players.map((p) => angularDistance(t.angle, p.angle ?? Math.PI / 2))),
    target = (v.targets || [])
      .filter((t) => Number.isFinite(t.angle))
      .sort((a, b) => distance(a) - distance(b))[0];
  if (!target) {
    renderer.tutorialGuide = null;
    return;
  }
  const aligned =
      distance(target) < 0.12 &&
      !['jump', 'hide', 'stunned'].includes(player.mode) &&
      (player.hideProgress || 0) < 0.2,
    previous = renderer.tutorialGuide,
    key = target.groupId ?? target.id,
    enteredAt = aligned && previous?.key === key && previous.aligned ? previous.enteredAt : v.time;
  renderer.tutorialGuide = {
    key,
    targetId: target.id,
    angle: target.angle,
    aligned,
    enteredAt,
    glow: aligned ? 0.2 + 0.8 * clamp(1 - (v.time - enteredAt) / 420) : 0,
  };
}

export function drawSnowHideCue(renderer, v, cue) {
  if (cue?.kind === 'veil') renderer.drawForkCue(v, cue, 1);
}

export function drawFrostJumpCue(renderer, v, cue) {
  if (cue?.kind === 'orbit') renderer.drawForkCue(v, cue, -1);
}

export function drawForkCue(renderer, v, { angle, side }, direction) {
  // Local x points away from the bell. Mirror the entire mark, including
  // the short fork-shaped seat. Keep it on the clear side of each hazard.
  const c = renderer.ctx,
    r = renderer.r,
    u = Math.max(3.4, r * 0.021),
    offset = Math.max(r * 0.15, u * 6.5),
    d = direction * u;
  const lift =
    renderer.reducedMotion || v.tutorial?.coaching ? 0 : 0.42 * Math.sin((v.time || 0) / 195) ** 2;
  const seat = [
    [-1.04 * d, -1.52 * u],
    [-1.6 * d, -1.52 * u],
    [-1.6 * d, 1.52 * u],
    [-1.04 * d, 1.52 * u],
  ];
  const tip = (2.55 + lift) * d,
    shaft = [
      [(lift - 0.55) * d, 0],
      [tip, 0],
    ],
    head = [
      [tip - 1.36 * d, -1.36 * u],
      [tip, 0],
      [tip - 1.36 * d, 1.36 * u],
    ];
  c.save();
  c.rotate(angle);
  c.translate(r * (direction < 0 ? 0.84 : 1), side * offset);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [colour, extra] of [
    [rgba(C.white, 0.66), 1.7],
    [rgba('#717579', 0.72), 0],
  ]) {
    stroke(c, seat, colour, 0.48 * u + extra);
    stroke(c, shaft, colour, 0.72 * u + extra);
    stroke(c, head, colour, 0.72 * u + extra);
  }
  c.restore();
}

export function drawAims(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r,
    players = playerBodies(v);
  for (const a of v.aims || []) {
    if (a.full || a.style === 'bit' || a.bit) continue;
    const locked = !!a.locked,
      gold = !!a.parryable,
      col = a.visual === 'electric' ? C.electric : gold ? C.goldDark : C.ink,
      gap = clamp(a.gapHalfWidth, 0, Math.PI),
      attention = clamp(
        (1.05 - Math.min(...players.map((p) => angularDistance(a.angle || 0, p.angle ?? Math.PI / 2)))) /
          0.7
      ),
      start = gold ? 0.32 : 0.84 - 0.52 * attention,
      lineAlpha = gold
        ? locked
          ? 0.38
          : 0.14
        : locked
          ? 0.06 + 0.1 * attention
          : 0.025 + 0.035 * attention,
      markAlpha = gold ? 1 : 0.34 + 0.22 * attention;
    if (a.chord?.source && a.chord?.entry && a.chord?.exit) {
      const g = a.chord,
        end = g.outerExit || g.exit,
        points = [g.source, end].map((p) => [p.x * r, p.y * r]);
      c.save();
      c.setLineDash(locked ? [5, 8] : [2, 9]);
      stroke(c, points, rgba(col, lineAlpha), gold ? 1.55 : 1.15);
      c.setLineDash([]);
      const dx = end.x - g.source.x,
        dy = end.y - g.source.y,
        heading = Math.atan2(dy, dx),
        x = (g.source.x + g.entry.x) * 0.5 * r,
        y = (g.source.y + g.entry.y) * 0.5 * r;
      c.save();
      c.translate(x, y);
      c.rotate(heading);
      stroke(
        c,
        [
          [-r * 0.026, -r * 0.02],
          [0, 0],
          [-r * 0.026, r * 0.02],
        ],
        rgba(col, markAlpha),
        1.8
      );
      c.restore();
      if (locked)
        for (const [point, fade] of [
          [g.entry, 1],
          [g.exit, 0.55],
        ]) {
          const angle = point.angle ?? Math.atan2(point.y, point.x);
          c.beginPath();
          c.arc(0, 0, r * 1.02, angle - 0.045, angle + 0.045);
          c.strokeStyle = rgba(col, markAlpha * fade);
          c.lineWidth = gold ? 3.2 : 2.4;
          c.stroke();
        }
      c.restore();
      continue;
    }
    c.save();
    c.rotate(a.angle || 0);
    // Distant black lanes announce their landing area without drawing a web
    // across the bell. Gold opportunities retain a continuous, readable route.
    if (gap > 0) {
      for (const side of [-1, 1]) {
        c.save();
        c.rotate(side * gap);
        c.setLineDash(locked ? [4, 8] : [2, 9]);
        stroke(
          c,
          [
            [r * start, 0],
            [r * 1.065, 0],
          ],
          rgba(col, lineAlpha),
          locked ? 1.2 : 1.0
        );
        c.setLineDash([]);
        if (locked)
          stroke(
            c,
            [
              [r * 1.02, -r * 0.024],
              [r * 1.064, 0],
              [r * 1.02, r * 0.024],
            ],
            rgba(col, gold ? 0.7 : 0.32 + 0.22 * attention),
            1.7
          );
        c.restore();
      }
      c.restore();
      continue;
    }
    c.setLineDash(locked ? [4, 8] : [2, 9]);
    stroke(
      c,
      a.incoming
        ? [
            [r * (a.sourceRadius ?? 1.42), 0],
            [r * 1.045, 0],
          ]
        : [
            [r * start, 0],
            [r * 1.045, 0],
          ],
      rgba(col, lineAlpha),
      gold ? (locked ? 1.5 : 1.1) : locked ? 1.2 : 1.0
    );
    c.setLineDash([]);
    if (a.incoming) {
      const x = r * 1.22;
      stroke(
        c,
        [
          [x + r * 0.045, -r * 0.024],
          [x, 0],
          [x + r * 0.045, r * 0.024],
        ],
        rgba(col, markAlpha),
        1.8
      );
    }
    if (locked) {
      c.beginPath();
      c.arc(0, 0, r * 1.02, -0.046, 0.046);
      c.strokeStyle = rgba(col, markAlpha);
      c.lineWidth = gold ? 3.5 : 2.7;
      c.stroke();
    }
    c.restore();
  }
  const full = (v.aims || []).filter((a) => a.full);
  if (full.length) {
    const locked = full.some((a) => a.locked);
    for (let i = 0; i < 16; i++) {
      c.save();
      c.rotate((i * TAU) / 16);
      stroke(
        c,
        [
          [r * 0.33, 0],
          [r * (locked ? 0.43 : 0.38), 0],
        ],
        rgba(C.ink, locked ? 0.18 : 0.07),
        locked ? 1.5 : 1.0
      );
      c.restore();
    }
  }
}

export function drawTargets(renderer, v) {
  // The teaching circle already marks this destination. Leave the space
  // between the rim and the HP row clear of a second golden bracket.
  if (!v.targets?.length || renderer.tutorialGuide?.circle) return;
  const c = renderer.ctx,
    r = renderer.r,
    seen = new Set(),
    tutorial = v.boss?.tutorial && v.boss.phase === 2 && !v.tutorial?.step,
    targets = (v.targets || [])
      .flatMap((t) => {
        const g = t.chord;
        if (!g?.exit || !g?.entry) return [t];
        const entry = g.entry.angle ?? Math.atan2(g.entry.y, g.entry.x),
          exit = g.exit.angle ?? Math.atan2(g.exit.y, g.exit.x);
        const firstOpportunity = Number.isFinite(g.innerEntryAt)
          ? v.time < g.innerEntryAt
          : angularDistance(t.angle, entry) < 0.001;
        return firstOpportunity && angularDistance(entry, exit) > 0.1
          ? [{ ...t, angle: exit, secondary: true }, t]
          : [t];
      })
      .sort((a, b) => (a.secondary ? 1 : 0) - (b.secondary ? 1 : 0));
  for (const t of targets) {
    if (!Number.isFinite(t.angle)) continue;
    const key = Math.round(Math.atan2(Math.sin(t.angle), Math.cos(t.angle)) * 80);
    if (seen.has(key)) continue;
    seen.add(key);
    c.save();
    c.rotate(t.angle);
    c.globalAlpha = (t.active ? 1 : 0.66) * (t.secondary ? 0.34 : 1);
    const half = t.intercept ? 0.049 : 0.043,
      rad = r * 1.112,
      guide = renderer.tutorialGuide,
      match = t.id === guide?.targetId ? guide.glow : 0;
    if (tutorial) {
      c.beginPath();
      c.arc(0, 0, r * 1.02, -0.066, 0.066);
      c.strokeStyle = rgba(C.gold, 0.22 + 0.23 * match);
      c.lineWidth = r * 0.084;
      c.stroke();
      c.beginPath();
      c.arc(0, 0, r * 0.958, -0.054, 0.054);
      c.strokeStyle = rgba(C.goldDark, 0.58 + 0.28 * match);
      c.lineWidth = 2.4;
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, rad, -half, half);
    c.strokeStyle = C.white;
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = C.goldDark;
    c.lineWidth = 2.7;
    c.stroke();
    for (const side of [-1, 1]) {
      const a = side * half;
      stroke(
        c,
        [
          [Math.cos(a) * r * 1.09, Math.sin(a) * r * 1.09],
          [Math.cos(a) * r * 1.137, Math.sin(a) * r * 1.137],
        ],
        C.goldDark,
        2.1
      );
    }
    c.restore();
  }
}

export function drawTutorialGuide(renderer, v) {
  // Mark only the short arcs that the real black notes will cross. Arrows
  // disappear as soon as the fork has moved clear of the predicted hit.
  const lanes = v.tutorial?.blackLanes;
  if (lanes) {
    const c = renderer.ctx,
      r = renderer.r,
      w = lanes.width;
    for (let i = 0; i < lanes.count; i++) {
      const angle = lanes.first + (lanes.offsets?.[i] ?? (i * TAU) / lanes.count);
      const here = lanes.threatened && angularDistance(v.player.angle, angle) <= w;
      c.save();
      c.rotate(angle);
      c.beginPath();
      c.arc(0, 0, r * 0.985, -w, w);
      c.strokeStyle = rgba(C.red, here ? 0.32 : 0.18);
      c.lineWidth = r * 0.104;
      c.stroke();
      c.beginPath();
      c.arc(0, 0, r * 0.933, -w, w);
      c.strokeStyle = rgba(C.red, 0.85);
      c.lineWidth = 2.3;
      c.stroke();
      for (let j = -2; j <= 2; j++) {
        c.save();
        c.rotate(j * w * 0.38);
        stroke(
          c,
          [
            [0.945 * r, -0.012 * r],
            [1.023 * r, 0.012 * r],
          ],
          rgba(C.red, 0.6),
          1.6
        );
        c.restore();
      }
      if (here)
        for (const sign of [-1, 1]) {
          c.save();
          c.rotate(sign * (w + 0.08));
          stroke(
            c,
            [
              [r * 0.925, -sign * r * 0.022],
              [r * 0.965, sign * r * 0.019],
              [r * 1.005, -sign * r * 0.022],
            ],
            C.red,
            2.6
          );
          c.restore();
        }
      c.restore();
    }
  }
  const guide = renderer.tutorialGuide;
  if (!guide?.manual) return;
  const c = renderer.ctx,
    r = renderer.r;
  // The destination belongs to the world ring. It stays at the same place
  // while the player's fixed screen position approaches through rotation.
  c.save();
  c.rotate(guide.angle);
  if (guide.circle) {
    drawCatchOutline(c, r, guide);
  } else {
    const width = guide.halfWidth,
      clear = guide.targetKind === 'clear';
    const col = guide.success ? C.green : clear ? C.health : C.red,
      fill = guide.success ? C.mint : clear ? C.healthLight : C.rose;
    c.beginPath();
    c.arc(0, 0, r * 1.015, -width, width);
    c.strokeStyle = rgba(fill, 0.2);
    c.lineWidth = r * 0.08;
    c.stroke();
    c.beginPath();
    c.arc(0, 0, r * 0.958, -width * 0.92, width * 0.92);
    c.strokeStyle = rgba(col, 0.72);
    c.lineWidth = 2.2;
    c.stroke();
    for (const side of [-1, 1]) {
      c.save();
      c.rotate(side * width);
      stroke(
        c,
        [
          [r * 0.971, 0],
          [r * 1.04, 0],
        ],
        rgba(col, 0.7),
        1.9
      );
      c.restore();
    }
    circle(c, r * 0.975, 0, r * 0.087, null, rgba(col, 0.46), 1.6);
  }
  c.restore();
}

export function drawArcTells(renderer, v) {
  const c = renderer.ctx,
    r = renderer.r;
  for (const arc of v.arcTells || []) {
    const progress = clamp(arc.progress),
      angle = arc.angle ?? 0,
      half = clamp(arc.halfAngle ?? 0.18, 0.01, Math.PI),
      inner = Math.max(0.001, arc.sourceRadius ?? 0.18),
      outer = Math.max(inner + 0.001, 1.09),
      alpha = 0.27 + 0.43 * progress;
    // A red sector announces the entire direction, not a second travelling
    // attack. Its angular edges always equal the committed arc's real span.
    c.save();
    c.rotate(angle);
    annularSectorPath(c, r * inner, r * outer, half);
    c.fillStyle = rgba(C.red, 0.045 + 0.09 * progress);
    c.fill();
    c.strokeStyle = rgba('#a95657', alpha);
    c.lineWidth = 1.0 + progress * 0.45;
    c.stroke();
    c.save();
    annularSectorPath(c, r * inner, r * outer, half);
    c.clip();
    const drift = r * 0.035 * progress;
    c.beginPath();
    for (let i = -18; i <= 18; i++) {
      const y = i * r * 0.065 + drift;
      c.moveTo(-r * 0.96, y);
      c.lineTo(r * 0.96, y + r * 0.68);
    }
    c.strokeStyle = rgba('#bd4f50', 0.035 + 0.065 * progress);
    c.lineWidth = Math.max(0.8, r * 0.008);
    c.stroke();
    // One moving crest previews the curved front inside the fixed sector.
    const peak = inner + (outer - inner) * progress,
      guide = {
        halfAngle: half,
        radialDistance: peak,
        innerRadius: peak,
        outerRadius: peak,
        tapered: true,
      };
    stroke(
      c,
      arcContour(guide, Math.max(24, Math.ceil(half * 20) * 2), r, (renderer.arcGuide ??= [])),
      rgba('#ad5559', 0.42 * Math.sin(Math.PI * progress)),
      (arc.weight ?? 1) + 0.6
    );
    c.restore();
    c.beginPath();
    c.arc(0, 0, r * outer, -half, half);
    c.strokeStyle = rgba('#bd4f50', 0.38 + 0.42 * progress);
    c.lineWidth = 1.6 + progress * 0.6;
    c.stroke();
    for (const side of [-1, 1]) {
      const a = side * half;
      stroke(
        c,
        [
          [Math.cos(a) * r * inner, Math.sin(a) * r * inner],
          [Math.cos(a) * r * outer, Math.sin(a) * r * outer],
        ],
        rgba('#a95657', alpha),
        1.2 + progress * 0.4
      );
    }
    c.restore();
  }
}
