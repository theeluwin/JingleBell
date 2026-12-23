/** 점프와 숨기에 따른 굽쇠 위치 */
import { clamp, polar } from './geometry.js';
import { CONFIG } from '../data.js';

function playerGeometry(s) {
  const h = s.hideProgress || 0,
    j = s.jumpStartedAt === null ? 0 : clamp((s.time - s.jumpStartedAt) / CONFIG.jumpDuration);
  const hopping = s.jumpStartedAt !== null;
  if (s.shortcut) {
    const q = clamp((s.time - s.shortcut.startedAt) / CONFIG.jumpDuration),
      t = q * q * (3 - 2 * q);
    const a = polar(CONFIG.normalRadius, s.shortcut.fromAngle),
      b = polar(CONFIG.normalRadius, s.shortcut.toAngle);
    const x = a.x + (b.x - a.x) * t,
      y = a.y + (b.y - a.y) * t;
    return {
      radius: Math.hypot(x, y),
      angle: Math.atan2(y, x),
      hitRadius: CONFIG.normalHitRadius,
      jumpProgress: q,
      shortcutProgress: q,
    };
  }
  return {
    radius:
      CONFIG.normalRadius +
      (CONFIG.hiddenRadius - CONFIG.normalRadius) * h -
      (hopping ? CONFIG.jumpDepth * Math.max(0, Math.sin(Math.PI * j)) ** CONFIG.jumpLiftPower : 0),
    hitRadius: CONFIG.normalHitRadius + (CONFIG.hiddenHitRadius - CONFIG.normalHitRadius) * h,
    jumpProgress: hopping ? j : 0,
  };
}
export { playerGeometry };
