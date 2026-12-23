/** 여러 레이어가 공유하는 기호와 부채꼴 윤곽. 좌표와 크기는 호출하는 쪽에서 정한다. */
import { C, ellipse, star, stroke } from '../paint.js';

export const annularSectorPath = (ctx, inner, outer, halfWidth) => {
  ctx.beginPath();
  ctx.arc(0, 0, inner, -halfWidth, halfWidth);
  ctx.lineTo(Math.cos(halfWidth) * outer, Math.sin(halfWidth) * outer);
  ctx.arc(0, 0, outer, halfWidth, -halfWidth, true);
  ctx.closePath();
};

// Every laser and exterior star has the same facets. Group like faces
// into a single paint so the cost does not multiply by eight tiny fills.
const starRays = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8,
    d = i % 2 ? 0.31 : i % 4 ? 0.68 : 1;
  return [Math.cos(a) * d, Math.sin(a) * d];
});

export const christmasStar = (c, x, y, size, glow = 0) => {
  c.beginPath();
  for (let i = 0; i < 16; i++) {
    const [u, v] = starRays[i];
    if (i) c.lineTo(x + u * size, y + v * size);
    else c.moveTo(x + u * size, y + v * size);
  }
  c.closePath();
  c.fillStyle = '#fff1cf';
  c.fill();
  c.strokeStyle = '#a78949';
  c.lineWidth = 1;
  c.stroke();
  for (let side = 0; side < 2; side++) {
    c.beginPath();
    for (let j = side * 2; j < 16; j += 4) {
      const a = starRays[j],
        b = starRays[j + 1];
      c.moveTo(x, y);
      c.lineTo(x + a[0] * size, y + a[1] * size);
      c.lineTo(x + b[0] * size, y + b[1] * size);
      c.closePath();
    }
    c.fillStyle = side ? '#efcfa0' : C.white;
    c.fill();
  }
  star(c, x, y, size * 0.25, glow > 0.5 ? C.white : '#d7b66b');
};

export const groundNote = (c, x, y, size, color = C.ink) => {
  c.save();
  c.translate(x, y);
  c.rotate(Math.PI / 2);
  ellipse(c, 0, 0, size * 1.1, size * 0.62, color);
  stroke(
    c,
    [
      [size * 0.76, 0],
      [size * 0.76, -size * 2.12],
    ],
    color,
    Math.max(1.7, size * 0.33)
  );
  c.beginPath();
  c.moveTo(size * 0.76, -size * 2.12);
  c.quadraticCurveTo(size * 1.85, -size * 1.75, size * 1.32, -size * 0.83);
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.4, size * 0.31);
  c.stroke();
  c.restore();
};
