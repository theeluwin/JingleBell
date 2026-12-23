const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(n) ? n : a));
const ease = (n) => {
  const q = clamp(n);
  return q * q * q * (q * (q * 6 - 15) + 10);
};
const mix = (a, b, t) => a + (b - a) * t;

export const BATTLE_ENTRY_DURATION = 900;
export const BATTLE_ENTRY_REDUCED_DURATION = 160;

// Coordinates are CSS pixels. Source and destination may belong to different
// canvases; each rect locates its canvas in the same viewport as the overlay.
export function bellArrivalFrame({
  source,
  sourceRect,
  target,
  targetRect,
  progress = 0,
  reducedMotion = false,
}) {
  const q = clamp(progress),
    sx = sourceRect?.scaleX || 1,
    sy = sourceRect?.scaleY || 1,
    from = {
      left: (sourceRect?.left || 0) + (source?.left || 0) * sx,
      top: (sourceRect?.top || 0) + (source?.top || 0) * sy,
      width: Math.max(1, (source?.width || 1) * sx),
      height: Math.max(1, (source?.height || 1) * sy),
    },
    to = {
      left: (targetRect?.left || 0) + (target?.left || 0),
      top: (targetRect?.top || 0) + (target?.top || 0),
      width: Math.max(1, target?.width || 1),
      height: Math.max(1, target?.height || 1),
    };
  if (reducedMotion)
    return { ...to, rotation: 0, sourceAlpha: 0, targetAlpha: ease(q / 0.65), arrival: 1 };
  const travel = ease(q / 0.86),
    blend = ease((q - 0.18) / 0.54),
    lift = Math.sin(Math.PI * travel) * Math.min(42, Math.abs(to.top - from.top) * 0.1 + 18);
  return {
    left: mix(from.left, to.left, travel),
    top: mix(from.top, to.top, travel) - lift,
    width: mix(from.width, to.width, travel),
    height: mix(from.height, to.height, travel),
    rotation: Math.sin(Math.PI * travel) * 0.035 * (to.left < from.left ? -1 : 1),
    sourceAlpha: 1 - blend,
    targetAlpha: blend,
    arrival: travel,
  };
}

// Hidden overlays keep their backing stores. Drop those pixels between entries.
export function releaseOverlay(canvas) {
  canvas.hidden = true;
  if (canvas.width !== 1) canvas.width = 1;
  if (canvas.height !== 1) canvas.height = 1;
}

export class BellArrival {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }
  // The moving layer only needs room for the larger of the two portraits.
  // Reserve enough margin for the 0.035-radian roll and bilinear filtering.
  resize(options) {
    const { source, target, sourceRect } = options;
    const w = Math.max(source.width * (sourceRect?.scaleX || 1), target.width);
    const h = Math.max(source.height * (sourceRect?.scaleY || 1), target.height);
    const dpr = Math.min(2.5, globalThis.devicePixelRatio || 1);
    const width = Math.ceil(w + 0.035 * h + 4),
      height = Math.ceil(h + 0.035 * w + 4);
    if (this.canvas.width !== Math.ceil(width * dpr)) this.canvas.width = Math.ceil(width * dpr);
    if (this.canvas.height !== Math.ceil(height * dpr)) this.canvas.height = Math.ceil(height * dpr);
    if (this.canvas.style && (width !== this.width || height !== this.height)) {
      this.canvas.style.width = width + 'px';
      this.canvas.style.height = height + 'px';
    }
    this.width = width;
    this.height = height;
  }
  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
  draw(options) {
    const { source, target } = options,
      c = this.ctx,
      frame = bellArrivalFrame(options);
    if (!source?.canvas || !target?.canvas) {
      this.clear();
      return frame;
    }
    this.resize(options);
    this.clear();
    const dx = frame.left + (frame.width - this.width) / 2,
      dy = frame.top + (frame.height - this.height) / 2;
    if (this.canvas.style) this.canvas.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0)';
    c.setTransform(this.canvas.width / this.width, 0, 0, this.canvas.height / this.height, 0, 0);
    c.save();
    c.translate(this.width / 2, this.height / 2);
    c.rotate(frame.rotation);
    // The projection and material settle while the same ornament is in motion.
    // No flash or replacement silhouette is introduced at the screen boundary.
    if (frame.sourceAlpha > 0) {
      const reveal = source.rawCanvas ? ease((options.progress || 0) / 0.16) : 0;
      if (reveal < 1) {
        c.globalAlpha = frame.sourceAlpha * (1 - reveal);
        c.drawImage(source.canvas, -frame.width / 2, -frame.height / 2, frame.width, frame.height);
      }
      if (reveal > 0) {
        c.globalAlpha = frame.sourceAlpha * reveal;
        c.drawImage(source.rawCanvas, -frame.width / 2, -frame.height / 2, frame.width, frame.height);
      }
    }
    if (frame.targetAlpha > 0) {
      c.globalAlpha = frame.targetAlpha;
      c.drawImage(target.canvas, -frame.width / 2, -frame.height / 2, frame.width, frame.height);
    }
    c.restore();
    return frame;
  }
}

// The title introduces the battle. Only entry and retry trigger it, while
// the first score still controls the actual music start in music.js.
export function createTrackCredit(node) {
  const duration = 4100;
  let animation = null,
    timer = null;
  function hide() {
    clearTimeout(timer);
    timer = null;
    animation?.cancel();
    animation = null;
    node.hidden = true;
  }
  function show(reducedMotion) {
    if (timer !== null) hide();
    node.hidden = false;
    if (!reducedMotion && typeof node.animate === 'function') {
      // Keep absolute segment durations. Easing the whole timeline would
      // delay the end of the short entrance past its keyframe.
      animation = node.animate(
        [
          { opacity: 0, transform: 'translateX(-18px)', easing: 'ease-out' },
          { opacity: 1, transform: 'translateX(0)', offset: 300 / duration },
          { opacity: 1, transform: 'translateX(0)', offset: 0.72, easing: 'ease-in-out' },
          { opacity: 0, transform: 'translateX(-18px)' },
        ],
        { duration, easing: 'linear', fill: 'forwards' }
      );
    }
    timer = setTimeout(hide, duration);
  }
  return { show, hide };
}
