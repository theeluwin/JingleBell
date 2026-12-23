/** 전투 캔버스와 카메라, 화면 해상도, 그리기 순서를 관리한다. */
import { CAMERA_HALF_WINDOW, updateCameraAngle } from './camera.js';
import { drawCrystalLances } from './crystal.js';
import { C, TAU, circle, clamp, rgba, smoothstep } from './paint.js';
import { RenderCache } from './render-cache.js';
import { hazardBodies, rollingHazardCue } from './render/view.js';
import { drawElementalWave, drawFireRail } from './wave-materials.js';
import * as arena from './render/arena.js';
import * as influence from './render/influence.js';
import * as horizon from './render/horizon.js';
import * as pickups from './render/pickups.js';
import * as hazards from './render/hazards.js';
import * as guides from './render/guides.js';
import * as projectiles from './render/projectiles.js';
import * as score from './render/score.js';
import * as boss from './render/boss.js';
import * as transitions from './render/transitions.js';
import * as player from './render/player.js';
import * as effects from './render/effects.js';

export const catchCircle = guides.catchCircle;
export const cloudRadius = influence.cloudRadius;
export { frostWheel, snowball } from './render/winter.js';

// Select the path strategy once for the lifetime of this renderer module.
const supportsPaths = typeof Path2D === 'function';

// draw()가 레이어 순서를 정한다. 각 모듈은 첫 인자로 이 렌더러를 받고
// ctx, 반지름 r, 카메라와 캐시를 공유한다. 엔진 상태 v는 읽기만 한다.
export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.supportsPaths = supportsPaths;
    // Only the battle surface is opaque. Cards and arrival cutouts retain alpha.
    this.ctx = canvas.getContext('2d', canvas.id === 'gameCanvas' ? { alpha: false } : undefined);
    this.layers = new RenderCache(canvas);
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.resetFrameBudget();
    this.reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false;
    this.resize();
  }

  // Lower only excess device pixels on sustained slow displays. Never thin
  // the objects or skip simulation. Re-evaluate at the next battle rather
  // than repeatedly reallocating the canvas between attacks.
  resetFrameBudget() {
    this.densityLimit = 2.5;
    this.frames = 0;
    this.slowFrames = 0;
    this.streak = 0;
    this.stalls = 0;
    this.needsMeasure = true;
  }

  observeFrame(interval) {
    if (this.dpr <= 1 || !(interval > 0 && interval < 300)) {
      this.streak = 0;
      return;
    }
    if (interval > 25) {
      this.slowFrames++;
      this.streak++;
    } else this.streak = 0;
    // Several missed frames per beat need one direct adjustment. A single
    // GC pause and the long intervals from a suspended tab do not qualify.
    if (interval >= 48) this.stalls++;
    if (++this.frames < 45 && this.streak < 9 && this.stalls < 4) return;
    if (this.slowFrames >= 9 || this.stalls >= 4) {
      this.densityLimit = this.stalls >= 4 ? 1 : this.dpr > 1.75 ? 1.6 : this.dpr > 1.25 ? 1.25 : 1;
      this.needsMeasure = true;
    }
    this.frames = 0;
    this.slowFrames = 0;
    this.streak = 0;
    this.stalls = 0;
  }

  // Only the long-lived battle canvas owns a resize observer. Cards and
  // transient entry canvases are measured on demand and need no teardown.
  observeSize() {
    if (typeof ResizeObserver !== 'function' || this.observer) return;
    this.observer = new ResizeObserver(() => {
      this.needsMeasure = true;
    });
    this.observer.observe(this.canvas);
  }

  resize() {
    const device = globalThis.devicePixelRatio || 1;
    if (this.observer && !this.needsMeasure && this.device === device && this.w > 1 && this.h > 1)
      return false;
    this.needsMeasure = false;
    this.device = device;
    const rect = this.canvas.getBoundingClientRect(),
      w = Math.max(1, rect.width),
      h = Math.max(1, rect.height);
    // Limit large high-density screens to about 1.35 MP per battle frame.
    const dpr = Math.min(this.densityLimit, device, Math.max(1, Math.sqrt(1350000 / (w * h))));
    if (w === this.w && h === this.h && dpr === this.dpr) return false;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.layers.clear();
    this.cloudPose = null;
    return true;
  }

  measure(v) {
    this.resize();
    let target = clamp(v?.arenaExtent ?? 1.195, 1.15, 1.75);
    for (const h of hazardBodies(v || {})) {
      if (h.kind === 'spikes' && h.phase !== 'finished')
        target = Math.max(target, (h.baseRadius ?? 1.5) + 0.07);
    }
    const time = v?.time || 0,
      key = `${v?.boss?.id || v?.bossId || ''}:${v?.seed ?? ''}`,
      old = this.framingState;
    const reset = !old || old.key !== key || time < old.time || v?.status === 'ready';
    // An exterior crystal needs room before it moves. Framing is presentation
    // only; it never changes world positions, collision or response timing.
    const extent =
      reset || this.reducedMotion
        ? target
        : old.extent +
          (target - old.extent) *
            (1 - Math.exp(-Math.max(0, time - old.time) / (target > old.extent ? 110 : 240)));
    this.framingState = { key, time, extent };
    this.r = Math.max(20, Math.min(this.w, this.h) / (extent * 2));
    this.cx = this.w / 2;
    this.cy = this.h / 2 - 0.012 * this.r;
  }

  captureEntryBell(v) {
    this.measure(v);
    const doc = this.canvas.ownerDocument || globalThis.document,
      make = (w, h) => {
        const canvas = doc?.createElement ? doc.createElement('canvas') : new OffscreenCanvas(w, h);
        canvas.width = w;
        canvas.height = h;
        return canvas;
      },
      dpr = this.dpr,
      pad = Math.ceil(this.r * 0.68 + 12),
      size = Math.ceil(pad * 2 * dpr),
      full = make(size, size),
      ctx = full.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(pad, pad);
    // Use the actual battle painter, including the crown's surrounding stars.
    // Cropping this image makes the arrival end at the exact gameplay pixels.
    const painter = Object.create(this);
    painter.ctx = ctx;
    painter.camera = 0;
    painter.drawBoss(v);
    const pixels = ctx.getImageData(0, 0, size, size).data;
    let minX = size,
      minY = size,
      maxX = -1,
      maxY = -1;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if (pixels[(y * size + x) * 4 + 3] > 0) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
    if (maxX < minX) {
      minX = 0;
      minY = 0;
      maxX = size - 1;
      maxY = size - 1;
    }
    minX = Math.max(0, minX - 2);
    minY = Math.max(0, minY - 2);
    maxX = Math.min(size - 1, maxX + 2);
    maxY = Math.min(size - 1, maxY + 2);
    const width = maxX - minX + 1,
      height = maxY - minY + 1,
      canvas = make(width, height);
    canvas.getContext('2d').drawImage(full, minX, minY, width, height, 0, 0, width, height);
    return {
      canvas,
      left: this.cx - pad + minX / dpr,
      top: this.cy - pad + minY / dpr,
      width: width / dpr,
      height: height / dpr,
    };
  }

  drawEntry(v, progress = 0) {
    const q = clamp(progress);
    if (q >= 1) {
      this.draw(v);
      return;
    }
    this.measure(v);
    if (!v || !this.ctx) return;
    const c = this.ctx,
      r = this.r;
    this.v = v;
    this.camera = this.updateCamera(v);
    this.tutorialGuide = null;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    c.fillStyle = C.bg;
    c.fillRect(0, 0, this.w, this.h);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // The stage is constructed in place. The travelling bell is rendered by the
    // viewport overlay, so it never duplicates the boss at the destination.
    const field = this.reducedMotion ? 1 : smoothstep((q - 0.18) / 0.52),
      cloud = this.reducedMotion ? 1 : smoothstep((q - 0.42) / 0.35),
      rim = this.reducedMotion ? 1 : smoothstep((q - 0.31) / 0.49),
      player = this.reducedMotion ? 1 : smoothstep((q - 0.69) / 0.25);
    c.save();
    c.translate(this.cx, this.cy);
    c.rotate(this.camera);
    if (field > 0) {
      c.save();
      c.beginPath();
      c.arc(0, 0, r * 1.12 * field, 0, TAU);
      c.clip();
      this.drawField(v);
      this.drawSpokes(v);
      c.restore();
    }
    if (cloud > 0) {
      c.save();
      c.scale(Math.max(0.001, cloud), Math.max(0.001, cloud));
      this.drawInfluence(v);
      this.drawPhaseSignature(v);
      c.restore();
    }
    if (rim > 0) {
      c.save();
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, r * 1.2, Math.PI / 2 - Math.PI * rim, Math.PI / 2 + Math.PI * rim);
      c.closePath();
      c.clip();
      this.drawRing(v);
      c.restore();
    }
    c.restore();
    if (player > 0) {
      c.save();
      c.translate(this.cx, this.cy + r * 0.975);
      c.scale(player, player);
      c.translate(-this.cx, -this.cy - r * 0.975);
      this.drawPlayerVitals(v);
      this.drawPlayer(v);
      c.restore();
    }
  }

  updateCamera(v) {
    const time = Number.isFinite(v.time) ? v.time : 0,
      player = v.player?.angle ?? Math.PI / 2,
      enabled = v.tuning?.cameraWindow === true,
      key = `${v.boss?.id || v.bossId || ''}:${v.seed ?? ''}`,
      previous = this.cameraState;
    // Candy, its locked route and player collision share the engine camera pose.
    if (Number.isFinite(v.cameraAngle)) {
      this.cameraState = { key, enabled, time, angle: v.cameraAngle };
      return v.cameraAngle;
    }
    const reset =
      !previous ||
      previous.key !== key ||
      previous.enabled !== enabled ||
      time < previous.time ||
      v.status === 'ready';
    let angle = reset ? Math.PI / 2 - player : previous.angle;
    if (!reset && time > previous.time && v.status !== 'paused')
      angle = updateCameraAngle(player, angle, enabled ? CAMERA_HALF_WINDOW : 0);
    this.cameraState = { key, enabled, time, angle };
    return angle;
  }

  draw(v) {
    this.measure(v);
    if (!v || !this.ctx) return;
    const c = this.ctx,
      w = this.w,
      h = this.h,
      cx = this.cx,
      cy = this.cy;
    this.v = v;
    this.camera = this.updateCamera(v);
    this.updateTutorialGuide(v);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = C.bg;
    c.fillRect(0, 0, w, h);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.save();
    c.translate(cx, cy);
    c.rotate(this.camera);
    // 카메라와 함께 도는 전장 위에 조준선과 안내를 그린다.
    this.drawArena(v);
    drawFireRail(this, v);
    this.drawPhaseTransition(v);
    this.drawFinale(v);
    this.drawCompletion(v);
    this.drawItemEffects(v);
    this.drawHazard(v);
    this.drawFrostCore(v);
    this.drawAims(v);
    this.drawTargets(v);
    const marker = this.tutorialGuide;
    if (marker?.circle) {
      // The soft wash is behind the fork, never tinted over its black metal.
      c.save();
      c.rotate(marker.angle);
      circle(
        c,
        this.r * marker.circle.center,
        0,
        this.r * marker.circle.radius,
        rgba(marker.success ? C.mint : '#ffda48', marker.timingNow ? 0.58 : marker.aligned ? 0.28 : 0.19)
      );
      c.restore();
    } else this.drawTutorialGuide(v);
    this.drawPickups(v);
    this.drawWorldEffects(v, false);
    this.drawTuneBeam(v);
    this.drawBoss(v);
    this.drawArcTells(v);
    c.restore();
    // 굽쇠와 체력은 화면 좌표에서, 앞을 지나는 음표는 다시 전장 좌표에서 그린다.
    this.drawPlayerVitals(v);
    if (v.status !== 'lost') this.drawPlayer(v);
    c.save();
    c.translate(cx, cy);
    c.rotate(this.camera);
    if (marker?.circle) this.drawTutorialGuide(v);
    this.drawVeilFront(v);
    this.drawProjectiles(v);
    this.drawBitEndings(v);
    this.drawWorldEffects(v, true);
    const cue = rollingHazardCue(v);
    this.drawSnowHideCue(v, cue);
    this.drawFrostJumpCue(v, cue);
    c.restore();
    c.save();
    c.translate(cx, cy);
    // 외부 캔디의 좌표에는 카메라 회전을 한 번 더 적용하지 않는다.
    this.drawBitSources(v, 'screen');
    this.drawProjectiles(v, 'screen');
    this.drawBitEndings(v, 'screen');
    c.restore();
    // 악보, 강화 표시, 피격 효과는 마지막에 포갠다.
    this.drawNoteScore(v);
    this.drawItemPower(v);
    this.drawPlayerEffects(v);
    this.drawHurtScreen(v);
    this.drawImpactFrame(v);
  }

  // 고리와 빙판의 바탕, 눈금, 접촉으로 생기는 고리 변형을 그린다.
  reuseSurfaces() {
    return arena.reuseSurfaces(this);
  }
  drawArena(v) {
    return arena.drawArena(this, v);
  }
  drawField(v) {
    return arena.drawField(this, v);
  }
  phaseSignatureStrength(v) {
    return arena.phaseSignatureStrength(this, v);
  }
  drawPhaseSignature(v) {
    return arena.drawPhaseSignature(this, v);
  }
  drawSpokes(v) {
    return arena.drawSpokes(this, v);
  }
  drawRing(v) {
    return arena.drawRing(this, v);
  }
  rimContact(v) {
    return arena.rimContact(this, v);
  }
  drawResonance(v, offsets) {
    return arena.drawResonance(this, v, offsets);
  }

  // 현재 울림과 정착량을 반지름과 투명도로 변환하고 페이즈가 바뀔 때 바탕에 합성한다.
  smoothInfluence(v) {
    return influence.smoothInfluence(this, v);
  }
  drawInfluence(v) {
    return influence.drawInfluence(this, v);
  }
  paintCloud(c, r, outer, core, ripple, clock, detail, fill, edge) {
    return influence.paintCloud(this, c, r, outer, core, ripple, clock, detail, fill, edge);
  }

  // 왕관종에서 고리 밖에 보이는 배경과 외부 캔디의 발사 지점, 퇴장 효과를 그린다.
  horizonStrength(v) {
    return horizon.horizonStrength(this, v);
  }
  drawHorizon(v, baked = false) {
    return horizon.drawHorizon(this, v, baked);
  }
  drawFixedTrim(v) {
    return horizon.drawFixedTrim(this, v);
  }
  drawHorizonTrim(v, open, reveal) {
    return horizon.drawHorizonTrim(this, v, open, reveal);
  }
  drawBitSources(v, space = 'world') {
    return horizon.drawBitSources(this, v, space);
  }
  drawBitEndings(v, space = 'world') {
    return horizon.drawBitEndings(this, v, space);
  }

  // 파란별과 파워업의 입체 모양, 등장과 획득 효과, 남은 강화 시간을 그린다.
  drawPickups(v) {
    return pickups.drawPickups(this, v);
  }
  drawItemEffects(v) {
    return pickups.drawItemEffects(this, v);
  }
  drawItemPower(v) {
    return pickups.drawItemPower(this, v);
  }

  // 공간 공격을 종류별로 그린다. 눈덩이는 굽쇠 앞뒤로 나눠 그려서 가려지는 순서를 유지한다.
  drawHazard(v) {
    return hazards.drawHazard(this, v);
  }
  drawEcho(v, hz) {
    return hazards.drawEcho(this, v, hz);
  }
  drawVeil(v, hz, foreground = false) {
    return hazards.drawVeil(this, v, hz, foreground);
  }
  drawVeilFront(v) {
    return hazards.drawVeilFront(this, v);
  }
  drawLaser(v, hz) {
    return hazards.drawLaser(this, v, hz);
  }
  drawFrostCore(v) {
    return hazards.drawFrostCore(this, v);
  }
  drawElementalWave(v, hz) {
    drawElementalWave(this, v, hz);
  }
  drawSpikes(v, hz) {
    drawCrystalLances(this, v, hz);
  }

  // 조준선, 음파 예고, 점프·숨기 힌트와 고양이 방울의 공명 위치를 표시한다.
  updateTutorialGuide(v) {
    return guides.updateTutorialGuide(this, v);
  }
  drawSnowHideCue(v, cue = rollingHazardCue(v)) {
    return guides.drawSnowHideCue(this, v, cue);
  }
  drawFrostJumpCue(v, cue = rollingHazardCue(v)) {
    return guides.drawFrostJumpCue(this, v, cue);
  }
  drawForkCue(v, cue, direction) {
    return guides.drawForkCue(this, v, cue, direction);
  }
  drawAims(v) {
    return guides.drawAims(this, v);
  }
  drawTargets(v) {
    return guides.drawTargets(this, v);
  }
  drawTutorialGuide(v) {
    return guides.drawTutorialGuide(this, v);
  }
  drawArcTells(v) {
    return guides.drawArcTells(this, v);
  }

  // 음표의 궤적과 머리, 꼬리, 외부 탄과 마지막 구체를 엔진에서 전달한 위치에 그린다.
  drawProjectiles(v, space = 'world') {
    return projectiles.drawProjectiles(this, v, space);
  }
  drawNoteBody(c, size, style) {
    return projectiles.drawNoteBody(this, c, size, style);
  }

  // 엔진이 확정한 악보 한 페이지를 기호와 진행선으로 표시한다. 발사 시각과 배치는 변경하지 않는다.
  drawNoteScore(v) {
    return score.drawNoteScore(this, v);
  }

  // 종의 자세와 피격 반응, 공명 반환이 닿았을 때의 파동을 그린다.
  drawBoss(v) {
    return boss.drawBoss(this, v);
  }
  drawReturnWave(e, age, strength) {
    return boss.drawReturnWave(this, e, age, strength);
  }

  // 페이즈 경계, 왕관종의 마지막 연출과 종 완성 장면을 그린다. 진행 시계는 엔진이 소유한다.
  drawPhaseTransition(v) {
    return transitions.drawPhaseTransition(this, v);
  }
  drawFinaleSweep(old, q) {
    return transitions.drawFinaleSweep(this, old, q);
  }
  drawFinaleWindup(q, aim) {
    return transitions.drawFinaleWindup(this, q, aim);
  }
  drawFinale(v) {
    return transitions.drawFinale(this, v);
  }
  drawCompletion(v) {
    return transitions.drawCompletion(this, v);
  }

  // 굽쇠의 자세, 접점과 조율 빔, 감전 및 체력 기호를 그린다.
  drawTuneBeam(v) {
    return player.drawTuneBeam(this, v);
  }
  drawSparks(time, x, y, size, remaining = 1) {
    return player.drawSparks(this, time, x, y, size, remaining);
  }
  drawPlayerShock(v, p, x, y) {
    return player.drawPlayerShock(this, v, p, x, y);
  }
  drawPlayerVitals(v) {
    return player.drawPlayerVitals(this, v);
  }
  drawPlayer(v) {
    return player.drawPlayer(this, v);
  }
  drawTuningFrame(v, players) {
    return player.drawTuningFrame(this, v, players);
  }
  drawContactTip(v, p) {
    return player.drawContactTip(this, v, p);
  }
  drawPlayerBody(v, p) {
    return player.drawPlayerBody(this, v, p);
  }

  // 피격과 반사, 보호막, 공격 해체 효과를 실제 접촉 시점과 위치에 맞춰 그린다.
  drawImpactFrame(v) {
    return effects.drawImpactFrame(this, v);
  }
  drawContactArc(angle, parry, travel, fade) {
    return effects.drawContactArc(this, angle, parry, travel, fade);
  }
  drawShieldScatter(e, age, body) {
    return effects.drawShieldScatter(this, e, age, body);
  }
  drawHazardCancellations(v) {
    return effects.drawHazardCancellations(this, v);
  }
  drawWorldEffects(v, foreground = false) {
    return effects.drawWorldEffects(this, v, foreground);
  }
  drawPlayerEffects(v) {
    return effects.drawPlayerEffects(this, v);
  }
  drawHurtScreen(v) {
    return effects.drawHurtScreen(this, v);
  }
}
