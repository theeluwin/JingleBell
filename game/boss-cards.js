import { drawBell } from './bells.js';
import { CONFIG, BOSS_LIST } from './data.js';
import { GameRenderer } from './render.js';
import { ROLLING_BODY_RULES } from './motion.js';
import { C, TAU, circle } from './paint.js';

// Each card names one action. Its still illustration uses the actual combat
// sprites and materials, without starting the simulation or the battle music.
export const BOSS_CARDS = Object.freeze(
  Object.fromEntries(BOSS_LIST.filter((b) => b.cards?.length).map((b) => [b.id, Object.freeze(b.cards)]))
);

export function drawBossCard(canvas, boss, page = 0) {
  const w = 320,
    h = 150,
    mid = 160,
    id = boss.illustration ?? boss.id;
  if (!BOSS_CARDS[boss.id]?.[page]) return;
  const r = new GameRenderer(canvas),
    c = r.ctx;
  // Keep the card's 2x backing store independent of the CSS width even
  // when the host has not yet been laid out.
  canvas.width = w * 2;
  canvas.height = h * 2;
  r.reducedMotion = true;
  r.layers.enabled = false;
  r.r = 100;
  r.camera = 0;
  r.cx = 0;
  r.cy = 0;
  r.h = h;
  c.scale(2, 2);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const path = (pairs, color, width) => {
    c.beginPath();
    for (const [x, y] of pairs) c.lineTo(x, y);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  };
  const star = (x, y, a) => {
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const d = i % 2 ? a * 0.29 : a;
      c.lineTo(x + Math.cos((i * Math.PI) / 4) * d * 0.75, y + Math.sin((i * Math.PI) / 4) * d);
    }
    c.closePath();
    c.fillStyle = '#e7b146';
    c.fill();
  };
  const key = (x, y, d) => {
    c.save();
    c.translate(x, y);
    for (const [dy, color] of [
      [3, '#9f967d'],
      [0, '#fffefb'],
    ]) {
      c.beginPath();
      c.roundRect(-18, -17 + dy, 36, 34, 8);
      c.fillStyle = color;
      c.fill();
      c.lineWidth = 1.6;
      c.strokeStyle = '#776c59';
      c.stroke();
    }
    c.scale(1, d);
    path(
      [
        [0, -9],
        [0, 9],
      ],
      '#39595a',
      3.5
    );
    path(
      [
        [-7, 2],
        [0, 9],
        [7, 2],
      ],
      '#39595a',
      3.5
    );
    c.restore();
  };
  const note = (x, y, angle, options = {}) => {
    const a = angle + Math.PI / 2;
    r.drawProjectiles({
      time: 310,
      projectiles: [{ x: x / r.r, y: y / r.r, heading: a, radius: 0.071, ...options }],
    });
  };
  const bell = (x, y, size) => {
    c.save();
    c.translate(x, y);
    drawBell(c, size, {
      time: 0,
      boss,
      reducedMotion: true,
      status: 'ready',
      effects: [],
      preview: true,
    });
    c.restore();
  };
  if (id === 'chime') {
    // Keep the same bottom crop on both pages. The game places and clips
    // each body against its own surface of the silver ring.
    const snow = page === 0;
    r.r = 220;
    r.camera = -0.85;
    const v = {
      time: 0,
      boss: { phase: 1 },
      hazards: [
        {
          kind: snow ? 'veil' : 'orbit',
          phase: 'active',
          currentAngle: Math.PI / 2 - r.camera,
          contactAt: 0,
        },
      ],
    };
    c.fillStyle = C.bg;
    c.fillRect(0, 0, w, h);
    c.save();
    c.translate(mid, h / 2 - ROLLING_BODY_RULES.snowOuter * r.r);
    c.rotate(r.camera);
    r.drawArena(v);
    r.drawHazard(v);
    r.drawVeilFront(v);
    c.restore();
    for (const a of [
      [54, 22, 5],
      [98, 13, 3],
      [43, 116, 4],
      [92, 127, 6],
      [259, 23, 4],
      [296, 108, 4],
    ])
      star(...a);
    key(259, 77, snow ? 1 : -1);
    return;
  }
  const fork = (x, y, rotation, opacity) => {
    c.save();
    c.translate(x, y);
    c.rotate(rotation);
    c.globalAlpha = opacity;
    c.beginPath();
    c.moveTo(-8, -19);
    c.lineTo(-8, -5);
    c.bezierCurveTo(-8, 6, 8, 6, 8, -5);
    c.lineTo(8, -19);
    c.moveTo(0, 3);
    c.lineTo(0, 14);
    c.lineWidth = 4.5;
    c.strokeStyle = '#263c46';
    c.stroke();
    c.restore();
  };
  // The same engraved rail and player silhouette appear on each page of
  // a paired diagram. Local coordinates are centred on the arena.
  const arena = (x, y, radius, paint) => {
    const oldRadius = r.r;
    r.r = radius;
    c.save();
    c.translate(x, y);
    r.drawArena({ boss: { phase: 1 }, time: 0 });
    paint();
    c.restore();
    r.r = oldRadius;
  };
  const next = () => {
    path(
      [
        [149, 74],
        [171, 74],
        [164, 68],
      ],
      '#447a66',
      2.7
    );
    path(
      [
        [171, 74],
        [164, 80],
      ],
      '#447a66',
      2.7
    );
  };
  const warm = id === 'ribbon';
  const base = warm ? '#fff1d8' : '#e5f3f6',
    soft = warm ? '#efce9a' : '#b3d6df';
  const grad = c.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#fffdf8');
  grad.addColorStop(0.65, base);
  grad.addColorStop(1, '#fffdf8');
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);
  // Five staff lines behind the little study on each card.
  c.save();
  c.globalAlpha = 0.52;
  for (let i = -2; i <= 2; i++) {
    const y = 76 + i * 9;
    c.beginPath();
    c.moveTo(0, y + 8);
    c.bezierCurveTo(88, y - 21, 235, y + 22, w, y - 9);
    c.strokeStyle = soft;
    c.lineWidth = 1;
    c.stroke();
  }
  c.restore();
  if (id === 'gatekeeper') {
    const clear = page === 0;
    // Enlarge the real ornament, then show the result on the right.
    c.save();
    c.translate(83, 75);
    r.r = 460;
    r.drawPickups({
      time: 450,
      pickups: [{ id: 1, kind: clear ? 'clear' : 'power', angle: 0, radius: 0, age: 450 }],
    });
    c.restore();
    r.r = 100;
    next();
    const y = clear ? 62 : 74;
    arena(237, y, clear ? 47 : 56, () => {
      const player = {
        angle: Math.PI / 2,
        itemPower: { active: !clear },
        tune: { stage: clear ? 'idle' : 'channel' },
      };
      const v = { time: 200, player, beam: { active: true, intensity: 1 } };
      if (clear) {
        // Blue pulse and the same six sharp signs used for health in battle.
        r.r = 147;
        r.drawItemEffects({ time: 230, effects: [{ type: 'itemClear', time: 0, x: 0, y: 46 / r.r }] });
        r.r = 47;
      } else r.drawTuneBeam(v);
      r.drawPlayer(v);
    });
    bell(237, y, 65);
    if (clear) {
      c.save();
      c.translate(237, 11);
      r.r = 104;
      r.drawPlayerVitals({
        time: 300,
        boss,
        player: { life: 5, maxLife: 6 },
        effects: [{ type: 'heal', amount: 1, life: 5, time: 0 }],
      });
      c.restore();
    }
  } else if (id === 'cowbell' && page === 1) {
    // One stationary fork waits beside a live spoke. When the field has
    // expired the same point is safe to cross. The clock sits off the rail.
    for (const active of [true, false]) {
      const x = active ? 83 : 237;
      arena(x, 74, 54, () => {
        const down = Math.PI / 2,
          player = { angle: down + (active ? 0.59 : -0.59) };
        if (active) {
          const progress = 0.4,
            contactAt = CONFIG.fieldTell,
            duration = CONFIG.fieldDuration;
          r.drawHazard({
            time: contactAt + progress * duration,
            hazards: [
              {
                kind: 'electric',
                phase: 'active',
                angles: [down, down + TAU / 3, down - TAU / 3],
                progress,
                visualAlpha: 1,
                contactAt,
                duration,
                endAt: contactAt + duration,
              },
            ],
          });
        } else {
          c.beginPath();
          c.arc(0, 0, 54, down + 0.59, down - 0.26, true);
          c.strokeStyle = C.green;
          c.lineWidth = 2.8;
          c.stroke();
          path(
            [
              [10, 47],
              [15, 52],
              [13, 58],
            ],
            C.green,
            2.8
          );
        }
        r.drawPlayer({ time: 0, player });
      });
      bell(x, 74, 70);
    }
    next();
    circle(c, mid, 50, 10, '#fffdf8', '#447a66', 1.8);
    path(
      [
        [mid, 44],
        [mid, 50],
        [mid + 4, 53],
      ],
      '#447a66',
      2
    );
  } else if (id === 'cowbell') {
    // One returned note opens the bottom sector. The two ice diagrams
    // share gameplay geometry, including the gap left by the broken blade.
    const glacier = (x, broken) => {
      c.save();
      c.translate(x, 74);
      r.r = 60;
      c.beginPath();
      c.arc(0, 0, 60, 0, Math.PI * 2);
      c.fillStyle = '#f7fcff';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#a5bcca';
      c.stroke();
      const sectors = [-Math.PI / 6, (7 * Math.PI) / 6];
      if (!broken) sectors.push(Math.PI / 2);
      r.drawHazard({
        time: 900,
        hazards: [
          {
            kind: 'pizza',
            phase: 'active',
            currentAngle: 0,
            sectors,
            outerRadius: 1,
            innerRadius: 0.19,
            angularHalfWidth: 0.46,
            contactAt: 0,
          },
        ],
      });
      c.restore();
      bell(x, 73, 83);
    };
    glacier(83, false);
    glacier(237, true);
    next();
    r.r = 100;
    note(82, 119, 0, { parryable: true, radius: 0.068 });
    c.save();
    c.translate(237, 102);
    for (const sign of [-1, 1]) {
      c.save();
      c.scale(sign, 1);
      for (const [x, y, w] of [
        [12, 10, 7],
        [22, 22, 5],
        [8, 28, 4],
      ]) {
        c.beginPath();
        c.moveTo(x - w, y - w * 0.8);
        c.lineTo(x + w, y - w);
        c.lineTo(x + w * 0.3, y + w);
        c.closePath();
        c.fillStyle = '#a2d4ed';
        c.strokeStyle = '#5d94b2';
        c.lineWidth = 1;
        c.fill();
        c.stroke();
        path(
          [
            [x - w, y - w * 0.8],
            [x + w * 0.24, y - w * 0.34],
            [x + w * 0.3, y + w],
          ],
          '#effcff',
          1
        );
      }
      c.restore();
    }
    c.restore();
    note(237, 93, Math.PI, { returned: true, parryable: true, radius: 0.053 });
  } else if (id === 'prism' && page === 1) {
    // The pointed front and the striped forecast share the same aperture.
    const angle = Math.PI / 2,
      halfAngle = Math.PI / 6;
    arena(mid, -22, 150, () => {
      r.drawArcTells({ arcTells: [{ angle, halfAngle, progress: 0.73, sourceRadius: 0.22 }] });
      r.drawProjectiles({
        time: 0,
        projectiles: [
          {
            visual: 'soundArc',
            arc: {
              centerAngle: angle,
              halfAngle,
              radialDistance: 0.78,
              innerRadius: 0.75,
              outerRadius: 0.81,
              tapered: true,
            },
          },
        ],
      });
      r.drawPlayer({ time: 0, player: { angle: angle - 0.83 } });
      c.beginPath();
      c.arc(0, 0, 148, angle - 0.14, angle - 0.67, true);
      c.strokeStyle = C.green;
      c.lineWidth = 3;
      c.stroke();
      path(
        [
          [81, 115],
          [92, 116],
          [90, 126],
        ],
        C.green,
        3
      );
    });
    bell(mid, 23, 88);
  } else if ((id === 'prism' || id === 'ribbon') && page === 0) {
    const fire = id === 'ribbon';
    c.save();
    c.translate(160, 74);
    r.r = 64;
    c.beginPath();
    c.arc(0, 0, 61, 0, Math.PI * 2);
    c.fillStyle = '#fffdf8';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#bbbfbf';
    c.stroke();
    r.drawElementalWave(
      { time: 220 },
      { kind: fire ? 'ring' : 'area', phase: 'active', contactAt: 0, dangerEndAt: 420, flash: 1 }
    );
    c.restore();
    bell(160, 74, 104);
    key(259, 77, fire ? -1 : 1);
  } else if (id === 'weaver') {
    for (const side of [-1, 1]) {
      c.save();
      c.translate(mid, 0);
      c.scale(side, 1);
      c.setLineDash([3, 5]);
      c.beginPath();
      c.moveTo(32, 52);
      c.bezierCurveTo(108, 26, 119, 94, 57, 118);
      c.strokeStyle = '#9466be';
      c.lineWidth = 2.5;
      c.stroke();
      c.restore();
      note(mid + side * 57, 118, side * 0.97, {
        style: 'curve',
        curve: side * 0.45,
        radius: 0.085,
        parryable: side === 1,
      });
    }
    bell(mid, 52, 128);
  } else if (id === 'crown' && page === 0) {
    // A green reflection goes back up the staff, then the red, gold-centred
    // reply comes back to the fork. The triple flags are the gameplay glyph.
    c.save();
    c.setLineDash([4, 5]);
    c.beginPath();
    c.moveTo(80, 62);
    c.quadraticCurveTo(144, 15, 219, 53);
    c.strokeStyle = C.green;
    c.lineWidth = 2.5;
    c.stroke();
    c.beginPath();
    c.moveTo(219, 99);
    c.quadraticCurveTo(152, 135, 79, 93);
    c.strokeStyle = C.red;
    c.stroke();
    c.restore();
    path(
      [
        [208, 41],
        [219, 53],
        [203, 54],
      ],
      C.green,
      2.8
    );
    path(
      [
        [90, 106],
        [79, 93],
        [96, 92],
      ],
      C.red,
      2.8
    );
    note(152, 38, -Math.PI / 2, { returned: true, radius: 0.066 });
    note(133, 112, Math.PI / 2, { rally: true, rallyRound: 2, parryable: true, radius: 0.062 });
    fork(61, 77, Math.PI / 2, 1);
    bell(251, 77, 120);
  } else if (id === 'crown') {
    for (const active of [false, true]) {
      const x = active ? 237 : 83;
      arena(x, 74, 53, () => {
        const angles = Array.from({ length: 6 }, (_, i) => (i * TAU) / 6);
        r.drawLaser(
          { time: active ? 85 : 0 },
          {
            angles,
            phase: active ? 'active' : 'tell',
            progress: 1,
            flash: 1,
            locked: true,
            innerRadius: 0.2,
            outerRadius: 1.2,
            beamHalfWidth: 0.034,
            contactAt: 0,
          }
        );
      });
      bell(x, 74, 64);
    }
    next();
  } else {
    // The gray fork marks the previous position on the rail
    c.beginPath();
    c.moveTo(108, 121);
    c.quadraticCurveTo(195, 144, 282, 103);
    c.lineWidth = 4;
    c.strokeStyle = '#b4bec5';
    c.stroke();
    fork(139, 126, 0.09, 0.24);
    fork(252, 115, -0.29, 1);
    path(
      [
        [164, 115],
        [185, 114],
        [180, 109],
      ],
      '#587276',
      2.5
    );
    path(
      [
        [185, 114],
        [181, 119],
      ],
      '#587276',
      2.5
    );
    c.save();
    c.setLineDash([4, 5]);
    c.beginPath();
    c.moveTo(78, 43);
    c.bezierCurveTo(143, 40, 113, 97, 211, 88);
    c.strokeStyle = '#c85657';
    c.lineWidth = 2.5;
    c.stroke();
    c.restore();
    bell(71, 55, 111);
    note(211, 88, -1.22, { style: 'homing', radius: 0.084 });
  }
  for (const a of [
    [24, 61, 5],
    [48, 24, 7],
    [37, 118, 3],
    [281, 25, 5],
    [299, 100, 6],
    [278, 124, 3],
  ])
    star(...a);
}
