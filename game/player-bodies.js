import { playerGeometry, wrapAngle } from './motion.js';

// One instrument owns all contacts: movement, radial pose, health, tuning and
// the physical parry press are shared. Only these discrete tips can collide;
// the U-shaped frame in the renderer is decoration, never a solid semicircle.
const LAYOUTS = Object.freeze({
  single: Object.freeze([{ id: 'primary', offset: 0 }]),
  opposite: Object.freeze([
    { id: 'primary', offset: 0 },
    { id: 'opposite', offset: Math.PI },
  ]),
  trio: Object.freeze([
    { id: 'primary', offset: 0 },
    { id: 'right', offset: -Math.PI / 2 },
    { id: 'left', offset: Math.PI / 2 },
  ]),
});
export function playerLayout(state) {
  const tuning = state.tuning || {};
  if (Object.hasOwn(LAYOUTS, tuning.playerLayout)) return tuning.playerLayout;
  if (typeof tuning.dualRods === 'boolean') return tuning.dualRods ? 'opposite' : 'single';
  return 'single';
}
export const playerBodyOffsets = (state) => LAYOUTS[playerLayout(state)].map((body) => body.offset);
export function playerBodies(state) {
  const pose = playerGeometry(state),
    baseAngle = pose.angle ?? state.angle;
  return LAYOUTS[playerLayout(state)].map(({ id, offset }, index) => ({
    id,
    index,
    angle: wrapAngle(baseAngle + offset),
    radius: pose.radius,
    hitRadius: pose.hitRadius,
    jumpProgress: pose.jumpProgress,
    ...(pose.shortcutProgress === undefined ? {} : { shortcutProgress: pose.shortcutProgress }),
  }));
}
