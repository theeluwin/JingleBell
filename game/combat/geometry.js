/** 플레이어와 탄환의 이동 구간, 방향별 상대 좌표를 계산한다. */
import { CONFIG as C } from '../data.js';
import { wrapAngle, segmentDistanceSquared } from '../motion.js';
import { playerBodies } from '../player-bodies.js';

const polar = (r, a) => ({ x: r * Math.cos(a), y: r * Math.sin(a) });

// One swept body per fork tip per physics step, shared by every lane.
function bodySweeps(state, oldBodies) {
  const paths = [];
  let innerEdge = Infinity;
  for (const body of playerBodies(state)) {
    const old = oldBodies.find((q) => q.id === body.id) || body;
    const oldP = polar(old.radius, old.angle),
      cr = Math.cos(body.angle),
      sr = Math.sin(body.angle);
    const pos = { x: body.radius * cr, y: body.radius * sr },
      playerRadius = Math.max(old.hitRadius, body.hitRadius);
    const minRadius = Math.sqrt(segmentDistanceSquared(oldP.x, oldP.y, pos.x, pos.y, 0, 0));
    innerEdge = Math.min(innerEdge, minRadius - playerRadius);
    paths.push({ body, oldP, pos, cr, sr, playerRadius });
  }
  return { paths, innerEdge };
}

function parrySweep(p, a, b, { cr, sr, oldP, pos, playerRadius }) {
  const rr = p.radius + playerRadius,
    tangent = rr + C.parryLateralReach;
  const ax = a.x - oldP.x,
    ay = a.y - oldP.y,
    bx = b.x - pos.x,
    by = b.y - pos.y;
  return (
    segmentDistanceSquared(
      (ax * cr + ay * sr) / rr,
      (-ax * sr + ay * cr) / tangent,
      (bx * cr + by * sr) / rr,
      (-bx * sr + by * cr) / tangent,
      0,
      0
    ) <=
    1 + 1e-10
  );
}

const buildLanes = (g) => {
  if (g.laneOffsets) return g.laneOffsets.map((offset) => ({ offset, splitOffset: 0 }));
  const count = Math.max(1, g.count || 1),
    branch = (i) => (i - (count - 1) / 2) * (g.spread || 0);
  if (g.layout === 'spokes')
    return Array.from({ length: Math.max(1, g.spokeCount || 4) }, (_, arm) =>
      Array.from({ length: count }, (_, i) => ({
        offset: wrapAngle((arm * Math.PI * 2) / (g.spokeCount || 4) + branch(i)),
        splitOffset: branch(i),
      }))
    ).flat();
  if (g.layout === 'radial' || g.layout === 'gap')
    return Array.from({ length: count }, (_, i) => ({
      offset: wrapAngle((i * Math.PI * 2) / count),
      splitOffset: 0,
    })).filter((q) => g.layout !== 'gap' || Math.abs(q.offset) >= g.gapHalfWidth);
  return Array.from({ length: count }, (_, i) => ({ offset: branch(i), splitOffset: branch(i) }));
};

// Telegraph, invitation and spawn use identical relative lanes. The aim
// itself stays live. Each entry dies with its group, outside replay state.
// Custom offsets can be edited in place, so never memoize those arrays.
const groupLanes = new WeakMap();

function geometryFor(g) {
  if (!g.laneOffsets) {
    const cached = groupLanes.get(g);
    if (
      cached &&
      cached.layout === g.layout &&
      cached.count === g.count &&
      cached.spokes === g.spokeCount &&
      cached.spread === g.spread &&
      cached.gap === g.gapHalfWidth
    )
      return cached;
  }
  const lanes = buildLanes(g);
  const result = {
    layout: g.layout,
    count: g.count,
    spokes: g.spokeCount,
    spread: g.spread,
    gap: g.gapHalfWidth,
    lanes,
    offsets: lanes.map((lane) => lane.offset),
  };
  if (!g.laneOffsets) groupLanes.set(g, result);
  return result;
}

const projectileLanes = (g) => geometryFor(g).lanes;

const projectileOffsets = (g) => geometryFor(g).offsets;

export { projectileOffsets, polar, bodySweeps, parrySweep, projectileLanes };
