/** 가시공과 눈덩이의 형성 과정 및 완성된 모습. 보스 입장 카드에서도 같은 도형을 쓴다. */
import { C, TAU, circle, clamp, ellipse, polygon, rgba, smoothstep, stroke } from '../paint.js';

// The same teeth and curved ice surface assemble, roll and appear on the
// card. Each valley meets the round centre, without a separate badge.
const frostRim = Array.from({ length: 24 }, (_, i) => {
  const a = (i * TAU) / 24,
    r = i % 2 ? 0.56 : 1;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

const frostPoints = (size) => frostRim.map(([x, y]) => [size * x, size * y]);

function frostFaces(c, rim, peak, start, end) {
  for (let i = start; i < end; i++) {
    const shade = i % 6 === 0 ? '#a57d82' : i % 3 === 0 ? '#865763' : i % 2 ? '#663e4a' : '#76505c';
    polygon(c, [peak, rim[i], rim[(i + 1) % 24]], shade);
  }
}

function frostSurface(c, size) {
  // Shade the same material through the spike roots. The highlights follow
  // the sphere and leave the centre free of angular outlines or crossed seams.
  circle(c, 0, 0, size, '#50323f');
  circle(c, -size * 0.09, -size * 0.09, size * 0.87, '#6b414f');
  circle(c, -size * 0.22, -size * 0.26, size * 0.61, '#7d505c');
  c.beginPath();
  c.arc(0, 0, size * 0.68, -2.78, -1.93);
  c.strokeStyle = '#b78990';
  c.lineWidth = size * 0.115;
  c.stroke();
  circle(c, -size * 0.06, -size * 0.69, size * 0.063, '#edced3');
}

export const frostWheel = (c, x, y, size, spin = 0) => {
  const points = frostPoints(size),
    peak = [-size * 0.15, -size * 0.2];
  c.save();
  c.translate(x, y);
  c.rotate(spin);
  c.beginPath();
  c.arc(0, 0, size, 0, TAU);
  c.clip();
  polygon(c, points, '#663e4a');
  frostFaces(c, points, peak, 0, 24);
  frostSurface(c, size * 0.56);
  polygon(c, points, null, '#342833', 1.55);
  stroke(c, [points[16], points[17], points[18]], '#e7cfd2', 1.35);
  c.restore();
};

// One open, frost-blue imprint. All six forks branch out toward the
// tips, with clear space between neighbours even on a small rolling ball.
const snowArms = Array.from({ length: 6 }, (_, i) => {
  const a = (i * TAU) / 6 - Math.PI / 2,
    x = Math.cos(a),
    y = Math.sin(a);
  return [x, y, 0.76 * x + 0.24 * y, 0.76 * y - 0.24 * x, 0.76 * x - 0.24 * y, 0.76 * y + 0.24 * x];
});

function snowImprint(c, size, roll) {
  const depth = Math.cos(roll + 0.45);
  if (depth <= 0.18) return;
  const r = size * 0.45;
  c.save();
  c.translate(-size * 0.11, Math.sin(roll + 0.45) * size * 0.73);
  c.scale(1, depth);
  c.beginPath();
  for (const [x, y, ax, ay, bx, by] of snowArms) {
    c.moveTo(0, 0);
    c.lineTo(x * r, y * r);
    if (r < 4) continue;
    c.moveTo(ax * r, ay * r);
    c.lineTo(x * r * 0.52, y * r * 0.52);
    c.lineTo(bx * r, by * r);
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = Math.max(0.68, r * 0.155);
  c.strokeStyle = rgba('#6ca1b5', 0.82 * smoothstep((depth - 0.18) / 0.65));
  c.stroke();
  c.restore();
}

export const snowball = (c, x, y, size, roll = 0, glow = 0) => {
  c.save();
  c.translate(x, y);
  circle(c, 0, 0, size, '#c5dce1', '#537f8a', 1.1);
  c.save();
  c.clip();
  // Fixed spherical lighting; only the packed-snow surface rolls. Equal radii
  // keep the moving body round even when its route reverses.
  circle(c, -size * 0.23, -size * 0.18, size * 0.98, '#f6fbfa');
  circle(c, -size * 0.29, -size * 0.27, size * 0.62, C.white);
  for (let i = 0; i < 10; i++) {
    const longitude = roll + i * 2.399963,
      depth = Math.cos(longitude);
    if (depth <= 0) continue;
    const px = (((i * 7) % 11) / 10 - 0.5) * size * 1.52,
      latitude = Math.sqrt(Math.max(0, size * size - px * px)) * 0.85,
      py = Math.sin(longitude) * latitude,
      dot = size * (0.055 + (i % 3) * 0.018);
    ellipse(
      c,
      px,
      py,
      dot,
      dot * Math.max(0.2, depth),
      rgba(i % 3 === 0 ? '#8eb8c1' : '#bdd7dc', 0.3 + 0.4 * depth)
    );
  }
  snowImprint(c, size, roll);
  c.beginPath();
  c.arc(-size * 0.04, -size * 0.03, size * 0.78, -Math.PI * 0.91, -Math.PI * 0.42);
  c.strokeStyle = rgba(C.white, 0.95);
  c.lineWidth = Math.max(1.2, size * 0.11);
  c.stroke();
  if (glow > 0) circle(c, 0, 0, size, rgba(C.white, glow * 0.66));
  c.restore();
  c.restore();
};

export const assemblingFrost = (c, x, y, size, progress, reducedMotion = false) => {
  // Six actual crystal fragments close around a growing dark seed. Their
  // sharp facets settle into the released wheel; no warning halo hides it.
  const formed = smoothstep(progress / 0.9);
  if (formed >= 1) {
    frostWheel(c, x, y, size, 0);
    return;
  }
  const rim = frostPoints(size),
    peak = [-size * 0.15, -size * 0.2];
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 6; i++) {
    const join = smoothstep(clamp((progress - (i % 3) * 0.025) / (0.9 - (i % 3) * 0.025))),
      gap = (1 - join) ** 1.45 * size * (0.86 + (i % 3) * 0.13),
      twist = reducedMotion ? 0 : (1 - join) * 0.34 * (i % 2 ? 1 : -1),
      a = ((i + 0.5) * TAU) / 6 + twist;
    c.save();
    c.translate(Math.cos(a) * gap, Math.sin(a) * gap);
    c.rotate(twist);
    c.globalAlpha *= 0.28 + 0.72 * smoothstep(progress / 0.24);
    const first = i * 4,
      edge = [rim[first], rim[first + 1], rim[first + 2], rim[first + 3], rim[(first + 4) % 24]];
    polygon(c, [peak, ...edge], '#663e4a');
    frostFaces(c, rim, peak, first, first + 4);
    stroke(c, edge, '#342833', 1.55);
    if (first === 16) stroke(c, edge.slice(0, 3), '#e7cfd2', 1.35);
    c.restore();
  }
  frostSurface(c, size * 0.56 * (0.36 + 0.64 * formed));
  c.restore();
};

export const gatheringSnow = (c, x, y, size, progress, reducedMotion = false) => {
  const formed = smoothstep(progress / 0.9);
  if (formed >= 1) {
    snowball(c, x, y, size, 0);
    return;
  }
  // The opaque seed rolls while snow spirals into its surface. It reaches
  // the exact released radius before contact, rather than fading a sphere in.
  const body = size * (0.22 + 0.78 * formed),
    roll = reducedMotion ? 0 : TAU * 2 * (1 - (1 - formed) ** 1.4);
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 16; i++) {
    const seed = (i * 0.61803398875) % 1,
      join = smoothstep(clamp((progress - (i % 4) * 0.035) / (0.88 - (i % 4) * 0.035)));
    if (join > 0.97) continue;
    const a = i * 2.399963 + roll * (0.64 + seed * 0.28),
      rr = body + (1 - join) * size * (0.84 + seed * 0.68),
      grain = size * (0.055 + seed * 0.06),
      xx = Math.cos(a) * rr,
      yy = Math.sin(a) * rr;
    if (!reducedMotion) {
      const tail = a - 0.16 - 0.14 * (1 - join);
      stroke(
        c,
        [
          [Math.cos(tail) * (rr + grain), Math.sin(tail) * (rr + grain)],
          [xx, yy],
        ],
        rgba('#9db6bd', 0.28 + 0.25 * (1 - join)),
        Math.max(0.7, grain * 0.6)
      );
    }
    circle(c, xx, yy, grain, '#f7fbfa', '#9db6bd', 0.65);
  }
  snowball(c, 0, 0, body, roll);
  c.restore();
};
