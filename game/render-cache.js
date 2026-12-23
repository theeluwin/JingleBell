// Local to one renderer. Never memoize gameplay state, contacts or timers.
// Large, slow-changing layers use one reusable bitmap per named slot.
// Small symbols are bounded independently, even while the camera zooms.
const MAX_EDGE = 1536;
const MAX_GLYPHS = 24;

export class RenderCache {
  constructor(canvas) {
    this.doc = canvas.ownerDocument;
    this.layers = new Map();
    this.glyphs = new Map();
    this.enabled = !!this.doc?.createElement;
  }
  clear() {
    this.glyphs.clear();
    this.layers.clear();
  }
  surface(width, height, existing) {
    const image = existing?.image || this.doc.createElement('canvas');
    if (image.width !== width) image.width = width;
    if (image.height !== height) image.height = height;
    const ctx = image.getContext('2d');
    if (!ctx) {
      this.enabled = false;
      return null;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return { image, ctx };
  }
  // A single current bitmap, with its local origin at the centre.
  layer(name, key, renderer, extent, paint, limit = MAX_EDGE) {
    if (!this.enabled) return false;
    const { r, dpr, ctx } = renderer;
    const span = 2 * extent * r;
    const edge = Math.min(limit, Math.ceil((span * dpr) / 2) * 2);
    let tile = this.layers.get(name);
    if (!tile || tile.key !== key) {
      tile = this.surface(edge, edge, tile);
      if (!tile) return false;
      const scale = edge / span;
      tile.ctx.save();
      tile.ctx.setTransform(scale, 0, 0, scale, edge / 2, edge / 2);
      paint(tile.ctx);
      tile.ctx.restore();
      tile.key = key;
      this.layers.set(name, tile);
    }
    ctx.drawImage(tile.image, -span / 2, -span / 2, span, span);
    return true;
  }
  // One symbol, at its actual orientation and size in the parent transform.
  // A quarter CSS pixel bucket changes texture sampling, never the hitbox.
  glyph(ctx, dpr, size, style, paint) {
    if (!this.enabled) return false;
    const scale = Math.max(1.5, dpr),
      bucket = Math.round(size * 4),
      key = style + ':' + bucket;
    let tile = this.glyphs.get(key);
    if (!tile) {
      const unit = bucket / 4;
      const w = Math.ceil((unit * 2.15 + 3) * scale),
        up = Math.ceil((unit * 4.3 + 3) * scale);
      if (w > 128 || up > 256) return false;
      let spare;
      if (this.glyphs.size >= MAX_GLYPHS) {
        const first = this.glyphs.keys().next().value;
        spare = this.glyphs.get(first);
        this.glyphs.delete(first);
      }
      tile = this.surface(w * 2, up + w, spare);
      if (!tile) return false;
      tile.ctx.setTransform(scale, 0, 0, scale, w, up);
      paint(tile.ctx, unit);
      tile.w = w;
      tile.up = up;
      tile.unit = unit;
      tile.scale = scale;
      this.glyphs.set(key, tile);
    }
    const factor = size / (tile.unit * tile.scale);
    ctx.drawImage(
      tile.image,
      -tile.w * factor,
      -tile.up * factor,
      tile.image.width * factor,
      tile.image.height * factor
    );
    return true;
  }
}
