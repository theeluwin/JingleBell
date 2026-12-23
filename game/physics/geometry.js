/** 각도, 좌표계와 선분 거리 계산 */

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function worldToView(x, y, playerAngle) {
  const a = Math.PI / 2 - playerAngle,
    c = Math.cos(a),
    s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

const polar = (r, a) => ({ x: r * Math.cos(a), y: r * Math.sin(a) });

function polygonTouchesCircle(vertices, x, y, radius) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const v = vertices[i],
      w = vertices[j];
    if (segmentDistanceSquared(v.x, v.y, w.x, w.y, x, y) <= radius * radius + 1e-10) return true;
    if (v.y > y !== w.y > y && x < ((w.x - v.x) * (y - v.y)) / (w.y - v.y) + v.x) inside = !inside;
  }
  return inside;
}

function polygonTouchesOrigin(vertices, radius) {
  return polygonTouchesCircle(vertices, 0, 0, radius);
}

function segmentDistanceSquared(ax, ay, bx, by, px, py) {
  const dx = bx - ax,
    dy = by - ay,
    d = dx * dx + dy * dy,
    t = d ? clamp(((px - ax) * dx + (py - ay) * dy) / d) : 0;
  return (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
}
export {
  clamp,
  wrapAngle,
  worldToView,
  polygonTouchesCircle,
  segmentDistanceSquared,
  polar,
  polygonTouchesOrigin,
};
