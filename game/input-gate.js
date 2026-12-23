// Physical input outlives a game state. A new screen must receive a new gesture.
const ACTIVATION_KEYS = new Set(['Space', 'Enter', 'NumpadEnter']);
export class InputGate {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.keys = new Set();
    this.blockedKeys = new Set();
    this.pointers = new Set();
    this.blockedPointers = new Set();
    this.pointerClicks = new Map();
    this.keyboardClickUntil = 0;
    this.keyboardClickPermitUntil = 0;
    this.legacyPointerClickUntil = 0;
  }
  keyDown(code, { repeat = false } = {}) {
    const known = this.keys.has(code);
    this.keys.add(code);
    // A non-repeating down is a new hardware edge, even after a lost blur keyup.
    if (!repeat) {
      this.blockedKeys.delete(code);
      if (ACTIVATION_KEYS.has(code)) this.keyboardClickUntil = 0;
    } else if (!known) this.blockedKeys.add(code);
    const allowed = !this.blockedKeys.has(code);
    if (ACTIVATION_KEYS.has(code)) {
      if (!allowed) this.keyboardClickPermitUntil = 0;
      else if (!repeat) this.keyboardClickPermitUntil = this.now() + 350;
    }
    return allowed;
  }
  keyUp(code) {
    const blocked = this.blockedKeys.delete(code),
      known = this.keys.delete(code);
    if (ACTIVATION_KEYS.has(code)) {
      if (blocked) {
        this.keyboardClickUntil = this.now() + 350;
        this.keyboardClickPermitUntil = 0;
      } else if (known) this.keyboardClickPermitUntil = this.now() + 350;
    }
    return !blocked;
  }
  pointerDown(id) {
    this.pointers.add(id);
    this.blockedPointers.delete(id);
    this.pointerClicks.delete(id);
    this.legacyPointerClickUntil = 0;
    return true;
  }
  pointerUp(id, { cancelled = false } = {}) {
    const blocked = this.blockedPointers.delete(id);
    this.pointers.delete(id);
    if (blocked && !cancelled) {
      const until = this.now() + 750;
      this.pointerClicks.set(id, until);
      this.legacyPointerClickUntil = until;
    }
    return !blocked;
  }
  boundary() {
    this.keyboardClickPermitUntil = 0;
    for (const code of this.keys) this.blockedKeys.add(code);
    for (const id of this.pointers) this.blockedPointers.add(id);
  }
  allowClick({ detail = 0, pointerId = -1 } = {}) {
    const now = this.now();
    for (const [id, until] of this.pointerClicks) if (until < now) this.pointerClicks.delete(id);
    if (detail === 0) {
      if (this.keyboardClickPermitUntil >= now && this.keyboardClickPermitUntil > 0) {
        this.keyboardClickPermitUntil = 0;
        return true;
      }
      if ([...this.blockedKeys].some((code) => ACTIVATION_KEYS.has(code))) return false;
      if (this.keyboardClickUntil >= now && this.keyboardClickUntil > 0) {
        this.keyboardClickUntil = 0;
        return false;
      }
      return true;
    }
    if (this.blockedPointers.has(pointerId)) return false;
    if (this.pointerClicks.has(pointerId)) {
      this.pointerClicks.delete(pointerId);
      this.legacyPointerClickUntil = 0;
      return false;
    }
    // Older touch browsers expose their delayed compatibility click as a MouseEvent.
    if (pointerId < 0 && this.legacyPointerClickUntil >= now && this.legacyPointerClickUntil > 0) {
      this.legacyPointerClickUntil = 0;
      return false;
    }
    return true;
  }
}

// Keyboard and pointer edges share the frame clock. Applying only the final
// held state loses a short tap, and backdates a late press by an entire frame.
export class BattleInput {
  constructor() {
    this.edges = [];
  }
  get pending() {
    return this.edges.length !== 0;
  }
  clear() {
    this.edges.length = 0;
  }
  push(type, value, stamp) {
    // Older WebKit timestamps can use Unix milliseconds rather than timeOrigin.
    if (stamp > 1e12) stamp -= performance.timeOrigin;
    const at = Number.isFinite(stamp) && stamp > 0 ? stamp : performance.now();
    this.edges.push({ type, value, at });
  }
  advance(game, now, dt, rawDt) {
    if (!this.pending) return game.update(dt, rawDt);
    const rate = rawDt > 0 ? dt / rawDt : 0,
      finale = game.state.finale;
    let cursor = now - rawDt;
    for (const { type, value, at } of this.edges) {
      // Preserve dispatch order even for coarse, delayed or out-of-order stamps.
      const next = Math.max(cursor, Math.min(at, now)),
        wall = next - cursor;
      if (wall > 0) game.update(wall * rate, wall);
      cursor = next;
      if (game.state.status !== 'playing' || game.state.finale !== finale) break;
      switch (type) {
        case 'move':
          game.setMove(value);
          break;
        case 'jump':
          game.jump();
          break;
        case 'hide':
          game.setHide(value);
          break;
        case 'action':
          if (value) game.pressAction();
          else game.releaseAction();
          break;
      }
    }
    this.clear();
    // Share one catch-up cap across all slices and retain the uncapped clock
    // used for personal bests. No paint or full view is needed between edges.
    if (now > cursor && (game.state.status === 'playing' || game.state.status === 'finishing')) {
      game.update((now - cursor) * rate, now - cursor);
    }
  }
}
