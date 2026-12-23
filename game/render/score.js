/** 엔진이 확정한 악보 한 페이지를 기호와 진행선으로 표시한다. 발사 시각과 배치는 변경하지 않는다. */
import { staffStepForCount } from '../note-score.js';
import { C, circle, clamp, ellipse, polygon, rgba, stroke } from '../paint.js';
import { drawElectricGlyph } from '../static-field.js';

export function drawNoteScore(renderer, v) {
  const score = v.noteScore,
    columns = (score?.columns || []).filter((column) => column.symbols?.length || column.voices?.length);
  if (
    v.tutorial?.step ||
    !score ||
    !columns.length ||
    v.boss?.transitioning ||
    v.boss?.completing ||
    v.boss?.completed
  )
    return;
  const c = renderer.ctx,
    r = renderer.r,
    timed =
      Number.isFinite(score.timeStart) &&
      Number.isFinite(score.timeEnd) &&
      score.timeEnd > score.timeStart &&
      columns.every((column) => Number.isFinite(column.at ?? column.launchAt)),
    span = timed ? score.timeEnd - score.timeStart : 8000,
    half = Math.min(136, r * clamp(0.24 + span / 50000, 0.28, 0.44)),
    base = -r * (v.boss?.breaking ? 0.9 : 0.65),
    gap = r * 0.015,
    bend = r * 0.025,
    ink = '#58646b',
    dense = columns.length > 14;
  const curve = (x) => base + bend * (x / half) ** 2,
    position = (column, index) =>
      timed
        ? -half +
          2 *
            half *
            clamp(((column.at ?? column.launchAt) - score.timeStart) / (score.timeEnd - score.timeStart))
        : (index - (columns.length - 1) / 2) *
          Math.min(r * 0.25, (2 * half) / Math.max(1, columns.length - 1));
  c.save();
  c.translate(renderer.cx, renderer.cy);
  c.lineCap = 'round';
  c.beginPath();
  for (let i = -2; i <= 2; i++) {
    c.moveTo(-half, curve(-half) + i * gap);
    c.quadraticCurveTo(0, base - bend + i * gap, half, curve(half) + i * gap);
  }
  c.strokeStyle = rgba(ink, 0.2);
  c.lineWidth = 0.8;
  c.stroke();
  const glyph = (symbol, x, y, size) => {
    const kind = symbol.kind || 'note',
      color =
        symbol.visual === 'electric'
          ? C.electric
          : symbol.parryable
            ? C.goldDark
            : kind === 'orbit'
              ? '#753d46'
              : kind === 'spikes'
                ? '#376cc5'
                : kind === 'laser'
                  ? '#936a43'
                  : kind === 'ring'
                    ? '#aa704e'
                    : kind === 'area'
                      ? '#536fa0'
                      : symbol.style === 'homing'
                        ? '#9e4551'
                        : symbol.curved
                          ? C.curve
                          : ink;
    c.save();
    c.translate(x, y);
    c.lineWidth = 1.15;
    c.strokeStyle = color;
    c.fillStyle = color;
    if (kind === 'note') {
      ellipse(c, 0, 0, size * 1.04, size * 0.71, symbol.parryable ? C.gold : color, color, 0.55);
      stroke(
        c,
        [
          [size * 0.9, 0],
          [size * 0.9, -size * 3.9],
        ],
        color,
        1.05
      );
      c.beginPath();
      c.moveTo(size * 0.9, -size * 3.9);
      c.quadraticCurveTo(size * 3.2, -size * 2.9, size * 1.7, -size * 1.9);
      c.stroke();
    } else if (kind === 'area') {
      circle(c, 0, 0, size, rgba('#7899aa', 0.38), color, 1.0);
      stroke(
        c,
        [
          [-size * 0.6, 0],
          [size * 0.6, 0],
        ],
        rgba('#ffffff', 0.85),
        0.8
      );
    } else if (kind === 'ring') {
      circle(c, 0, 0, size * 1.18, null, color, 1.1);
      circle(c, 0, 0, size * 0.65, null, color, 0.9);
    } else if (kind === 'veil') {
      circle(c, 0, 0, size * 1.1, '#f4f6f5', '#769099', 1.15);
      c.beginPath();
      c.arc(-size * 0.1, -size * 0.05, size * 0.55, -1.4, 1.0);
      c.strokeStyle = '#769099';
      c.stroke();
    } else if (kind === 'orbit') {
      polygon(
        c,
        Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6,
            rad = size * (i % 2 ? 0.57 : 1.2);
          return [Math.cos(a) * rad, Math.sin(a) * rad];
        }),
        rgba(color, 0.22),
        color,
        1.0
      );
    } else if (kind === 'arc') {
      c.beginPath();
      c.arc(0, size * 0.55, size * 1.35, Math.PI * 1.04, Math.PI * 1.96);
      c.strokeStyle = '#565566';
      c.stroke();
      circle(c, 0, size * 0.38, size * 0.38, '#565566');
    } else if (kind === 'pizza' || kind === 'spikes') {
      const w = kind === 'pizza' ? size * 1.12 : size * 0.69,
        tip = kind === 'pizza' ? -size * 1.03 : -size * 1.55,
        tint = kind === 'pizza' ? '#608c9b' : color;
      polygon(
        c,
        [
          [0, tip],
          [w, size * 0.86],
          [-w, size * 0.86],
        ],
        rgba(tint, 0.38),
        tint,
        0.95
      );
    } else if (kind === 'electric') {
      drawElectricGlyph(c, size);
    } else if (kind === 'laser') {
      for (const shift of [-0.45, 0.45])
        stroke(
          c,
          [
            [-size * 1.25, size * 0.9 + size * shift],
            [size * 1.25, -size * 0.9 + size * shift],
          ],
          color,
          1.0
        );
    } else if (kind === 'candy' || kind === 'chord') {
      polygon(
        c,
        [
          [0, -size * 1.1],
          [size * 0.75, 0],
          [0, size * 1.1],
          [-size * 0.75, 0],
        ],
        rgba('#a86b77', 0.25),
        '#8c5360',
        1.0
      );
      stroke(
        c,
        [
          [-size * 1.7, 0],
          [-size * 0.9, 0],
        ],
        '#8c5360',
        1
      );
      stroke(
        c,
        [
          [size * 0.9, 0],
          [size * 1.7, 0],
        ],
        '#8c5360',
        1
      );
    } else if (kind === 'final') {
      circle(c, 0, 0, size * 1.25, '#ffffff', C.goldDark, 1.7);
    } else if (kind === 'echo') {
      for (const k of [0.75, 1.35]) {
        c.beginPath();
        c.arc(-size * 0.5, 0, size * k, -1.15, 1.15);
        c.stroke();
      }
    } else if (kind === 'pressure') {
      stroke(
        c,
        [
          [-size * 1.4, 0],
          [size * 1.4, 0],
        ],
        color,
        2
      );
      circle(c, -size * 1.4, 0, size * 0.45, color);
    } else {
      stroke(
        c,
        [
          [-size * 1.2, size * 0.6],
          [0, -size * 0.7],
          [size * 1.2, size * 0.6],
        ],
        color,
        1.2
      );
    }
    if (symbol.rounds > 1) {
      // Dots denote the responses of this one call, not future unrelated
      // projectiles. Their placement never changes with the input timing.
      for (let j = 1; j < symbol.rounds; j++)
        circle(c, size * (1.3 + j * 0.94), -size * 0.28, size * 0.34, C.goldDark);
    }
    c.restore();
  };
  const xs = columns.map(position);
  for (const [index, column] of columns.entries()) {
    const x = xs[index],
      neighbour = Math.min(
        index ? x - xs[index - 1] : Infinity,
        index + 1 < xs.length ? xs[index + 1] - x : Infinity
      ),
      size = Math.max(1.45, Math.min(r * (dense ? 0.013 : 0.0155), neighbour * 0.34)),
      symbols = column.symbols?.length
        ? column.symbols
        : [column.voices.find((v) => v.parryable) || column.voices[0]],
      spent = column.status === 'spent',
      cancelled = column.status === 'cancelled';
    c.save();
    c.globalAlpha = cancelled
      ? 0.23
      : spent
        ? 0.43
        : column.status === 'strike'
          ? 1
          : column.status === 'cue'
            ? 0.9
            : 0.72;
    // All simultaneous families share one instant on the staff. Keep the
    // note at its count-defined pitch and stack the compact spell signs
    // below it, clear of the upward stem. A late candy cannot move a note.
    const lead = symbols[0],
      hasNote = (lead.kind || 'note') === 'note',
      staffStep = hasNote ? (lead.staffStep ?? staffStepForCount(lead.count ?? column.count ?? 1)) : 0;
    const pitch = hasNote ? gap * (2 - staffStep * 0.5) : 0;
    if (hasNote && staffStep === -2) {
      const y = curve(x) + pitch;
      stroke(
        c,
        [
          [x - size * 1.55, y],
          [x + size * 1.55, y],
        ],
        rgba(ink, 0.52),
        0.85
      );
    }
    const spacing = Math.max(2.55 * size, 2.2 * gap);
    for (const [i, symbol] of symbols.entries()) {
      const y = curve(x) + (hasNote ? pitch + i * spacing : (i - (symbols.length - 1) / 2) * spacing);
      glyph(symbol, x, y, symbols.length > 1 && symbol.kind !== 'note' ? size * 0.92 : size);
    }
    if (cancelled)
      stroke(
        c,
        [
          [x - size * 1.5, curve(x) + size * 1.4],
          [x + size * 1.5, curve(x) - size * 1.4],
        ],
        ink,
        0.9
      );
    c.restore();
  }
  // A single playhead follows simulation time. The fixed score has no lower
  // progress trail, reverse countdown, or command to start tuning.
  const cursor = clamp(
      score.cursor ?? (timed ? (v.time - score.timeStart) / (score.timeEnd - score.timeStart) : 0)
    ),
    px = -half + 2 * half * cursor,
    accent = '#9a7c42';
  stroke(
    c,
    [
      [px, curve(px) - gap * 3.4],
      [px, curve(px) + gap * 3.9],
    ],
    accent,
    1.7
  );
  polygon(
    c,
    [
      [px, curve(px) - gap * 3.2],
      [px - r * 0.012, curve(px) - gap * 4.1],
      [px + r * 0.012, curve(px) - gap * 4.1],
    ],
    accent
  );
  for (const shift of [0, r * 0.014])
    stroke(
      c,
      [
        [half + shift, curve(half) - gap * 2.35],
        [half + shift, curve(half) + gap * 2.35],
      ],
      rgba(ink, 0.6),
      shift ? 1.0 : 1.6
    );
  c.restore();
}
