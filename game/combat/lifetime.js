/** 만료된 객체를 생성 순서대로 제거한다. */

// Simulation lists are private. Compact in launch order and only touch
// slots following an actual retirement. The renderer gets a fresh snapshot.
function retain(list, now, visible) {
  let write = 0;
  for (let read = 0; read < list.length; read++) {
    const item = list[read];
    if (!visible(item, now)) continue;
    if (read !== write) list[write] = item;
    write++;
  }
  if (write < list.length) list.length = write;
}

const activeEffect = (e, now) => now - e.time < 1800;

const activeTrail = (h, now) => now < h.visualEndAt;

const fadingGhost = (p, now) => now - p.retiredAt < 120;

const fadingHazard = (h, now) => now - h.retiredAt < 160;

const liveItem = (item) => !item.collected;

const liveSource = (q, now) => !q.cancelled && (!q.fired || now - q.fireAt < 400);

const liveBit = (p) => !p.removed;

const activeReturn = (r) => !r.landed;

const onStage = (p, now) => !p.returned || now < p.returnAt + 400;

export {
  retain,
  liveItem,
  activeEffect,
  activeTrail,
  fadingGhost,
  fadingHazard,
  liveSource,
  liveBit,
  activeReturn,
  onStage,
};
