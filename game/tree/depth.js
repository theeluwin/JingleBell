const depthOrder = (a, b) => b.depth - a.depth;
// Exact far-to-near order. The buckets partition the depth range without
// quantising it; each short chain retains the original order on equal depths.
// One sorting workspace serves the tree and bells in succession.
const depthHeads = new Int32Array(1024);
let depthNext = new Int32Array(1024);
export function sortDepth(list) {
  const count = list.length;
  if (count < 64) {
    list.sort(depthOrder);
    return;
  }
  if (depthNext.length < count) depthNext = new Int32Array(count * 2);
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = list[i].depth;
    low = Math.min(low, x);
    high = Math.max(high, x);
  }
  const buckets = Math.min(count, depthHeads.length),
    scale = (buckets - 1) / (high - low || 1);
  depthHeads.fill(-1, 0, buckets);
  for (let i = count - 1; i >= 0; i--) {
    const x = list[i].depth,
      slot = ((high - x) * scale) | 0;
    let prior = -1,
      cursor = depthHeads[slot];
    while (cursor >= 0 && list[cursor].depth > x) {
      prior = cursor;
      cursor = depthNext[cursor];
    }
    depthNext[i] = cursor;
    if (prior < 0) depthHeads[slot] = i;
    else depthNext[prior] = i;
  }
  let k = 0;
  for (let slot = 0; slot < buckets; slot++)
    for (let i = depthHeads[slot]; i >= 0; i = depthNext[i]) depthList[k++] = list[i];
  for (let i = 0; i < count; i++) list[i] = depthList[i];
  depthList.length = 0;
}
const depthList = [];
