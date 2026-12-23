/** 외부 진입점과 엔진 상태의 소유자. 입력을 받고 시간을 전진시키며 스냅샷을 반환한다. */
import { FIRST_BOSS, normalizeTuning } from './data.js';
import { CAMERA_HALF_WINDOW, updateCameraAngle } from './camera.js';
import { consumeIntro } from './tutorial.js';
import { prepareCatalog } from './combat/catalog.js';
import { nextBoundaryDelay } from './combat/clock.js';
import { validBoss, validPattern } from './combat/selection.js';
import * as session from './combat/session.js';
import * as director from './combat/director.js';
import * as actions from './combat/actions.js';
import * as tuning from './combat/tuning.js';
import * as items from './combat/items.js';
import * as projectiles from './combat/projectiles.js';
import * as phases from './combat/phases.js';
import * as finale from './combat/finale.js';
import * as step from './combat/step.js';
import * as encounter from './combat/encounter.js';
import * as schedule from './combat/schedule.js';
import * as alignment from './combat/alignment.js';
import * as hazards from './combat/hazards.js';
import * as staff from './combat/staff.js';
import * as casts from './combat/casts.js';
import * as candy from './combat/candy.js';
import * as contact from './combat/contact.js';
import * as resonance from './combat/resonance.js';
import * as ice from './combat/ice.js';
import * as snapshot from './combat/snapshot.js';
export { PICKUP_RULES } from './data.js';
export { FINALE_RULES } from './combat/finale-rules.js';

export class GameEngine {
  constructor({
    bossId = FIRST_BOSS.id,
    seed = null,
    practice = false,
    speed = 1,
    patternId = null,
    tuning = {},
  } = {}) {
    this.eventId = 0;
    this.objectId = 0;
    this.events = [];
    this.fixedSeed = Number.isFinite(seed) ? seed >>> 0 : null;
    bossId = validBoss(bossId);
    this.state = {
      bossId,
      tuning: normalizeTuning(tuning),
      practice: !!practice,
      speed: speed === 0.7 ? 0.7 : 1,
      patternId: validPattern(patternId, bossId),
    };
    this._reset('ready');
  }
  _reset(status) {
    return session.reset(this, status);
  }

  start() {
    this._reset('playing');
    this._emit('start');
    return true;
  }
  restart() {
    return this.start();
  }
  selectBoss(id) {
    this.state.bossId = validBoss(id);
    this.state.patternId = null;
    this._reset('ready');
  }
  preparePatternCatalog(id) {
    prepareCatalog(id);
  }
  selectPattern(id) {
    this.state.patternId = validPattern(id, this.state.bossId);
    this._reset('ready');
  }
  setPractice(v) {
    this.state.practice = !!v;
  }
  setSpeed(v) {
    this.state.speed = v === 0.7 ? 0.7 : 1;
  }
  setTuning(patch = {}) {
    const legacy =
      Object.hasOwn(patch, 'dualRods') && !Object.hasOwn(patch, 'playerLayout')
        ? { playerLayout: patch.dualRods ? 'opposite' : 'single' }
        : {};
    this.state.tuning = normalizeTuning({ ...this.state.tuning, ...patch, ...legacy });
    this._reset('ready');
    return { ...this.state.tuning };
  }
  setTune(value) {
    this.state.tuneHeld = !!value;
    if (!value && (this.state.lesson || !this.state.tuning.autoTune)) this._stopTune('release');
  }
  // A physical press strikes once immediately. Holding the same strike gathers
  // that vibration into tuning; a release never delays the parry judgement.
  pressAction() {
    const s = this.state;
    if (s.status !== 'playing' || s.phaseTransitionUntil || s.actionHeld) return false;
    s.actionHeld = true;
    s.actionPressedAt = s.time;
    s.tuneHeld = true;
    if (s.lesson?.step !== 'intro') this.pressParry();
    return true;
  }
  releaseAction() {
    const s = this.state;
    if (s.finale) s.finale.needsRelease = false;
    s.actionHeld = false;
    s.tuneHeld = false;
    this.releaseParry();
    if (s.lesson || !s.tuning.autoTune) this._stopTune('release');
  }
  setMove(value) {
    const s = this.state;
    s.moveIntent = Math.sign(value) || 0;
    if (s.moveIntent) this._stopTune('move');
  }
  _cameraAngle() {
    const s = this.state;
    return updateCameraAngle(s.angle, s.cameraAngle, s.tuning.cameraWindow ? CAMERA_HALF_WINDOW : 0);
  }
  _random() {
    let n = this.randomState;
    n ^= n << 13;
    n ^= n >>> 17;
    n ^= n << 5;
    this.randomState = n >>> 0;
    return this.randomState / 4294967296;
  }
  _pickupRandom() {
    let n = this.pickupRandomState;
    n ^= n << 13;
    n ^= n >>> 17;
    n ^= n << 5;
    this.pickupRandomState = n >>> 0;
    return this.pickupRandomState / 4294967296;
  }
  _drawBag(pool, key) {
    return director.drawBag(this, pool, key);
  }

  _invitationAngle(g) {
    return director.invitationAngle(this, g);
  }

  _nextPattern() {
    return director.nextPattern(this);
  }

  _drawPhrase(pool, key) {
    return director.drawPhrase(this, pool, key);
  }

  _crownVariation(phrase) {
    return director.crownVariation(this, phrase);
  }

  _fieldPhrase(pool, preferred) {
    return director.fieldPhrase(this, pool, preferred);
  }

  _phraseDefinition(id, carried, seekers) {
    return director.phraseDefinition(this, id, carried, seekers);
  }

  _pressureHeld() {
    return actions.pressureHeld(this);
  }

  _standingForParry() {
    return actions.standingForParry(this);
  }

  _canParry(body) {
    return actions.canParry(this, body);
  }

  pressParry() {
    return actions.pressParry(this);
  }

  releaseParry() {
    return actions.releaseParry(this);
  }

  jump() {
    return actions.jump(this);
  }

  _canHide() {
    return actions.canHide(this);
  }

  setHide(value) {
    return actions.setHide(this, value);
  }

  pause() {
    const s = this.state;
    if (s.status !== 'playing') return;
    s.resumePressure = !!this._pressureHeld();
    s.resumeHidden = s.hideProgress > 0.01;
    s.status = 'paused';
    s.moveIntent = 0;
    s.moving = false;
    s.guard.held = false;
    s.guard.eligible = false;
    s.guard.activeUntil = -1e9;
    s.hideIntent = false;
    s.actionHeld = false;
    s.tuneHeld = false;
    this._stopTune('pause');
  }
  resume() {
    const s = this.state;
    if (s.status !== 'paused') return;
    s.status = 'playing';
    s.needsResumeHold = !!s.resumePressure;
    // Waiting freezes the clock. Never wait for an input that needs the
    // same clock to advance first (e.g. a hit while lowering the fork).
    s.needsResumeHide = !s.lesson && !!s.resumeHidden && this._canHide();
  }
  _stopTune(reason) {
    return tuning.stopTune(this, reason);
  }

  _canTune() {
    return tuning.canTune(this);
  }

  _channelIntensity(c) {
    return tuning.channelIntensity(this, c);
  }

  _phaseTarget() {
    return tuning.phaseTarget(this);
  }

  _parryRewardScale() {
    return tuning.parryRewardScale(this);
  }

  _strainGain() {
    return tuning.strainGain(this);
  }

  _breakForecast() {
    return tuning.breakForecast(this);
  }

  _echoMultiplier() {
    return tuning.echoMultiplier(this);
  }

  _baseTuneScale() {
    return tuning.baseTuneScale(this);
  }

  _tuneMultiplier() {
    return tuning.tuneMultiplier(this);
  }

  _advanceTune(dt, oldTime) {
    return tuning.advanceTune(this, dt, oldTime);
  }

  _forcedWindow() {
    return tuning.forcedWindow(this);
  }

  _planPickup(first) {
    return items.planPickup(this, first);
  }

  _spawnPickup(kind, angle, phaseBonus) {
    return items.spawnPickup(this, kind, angle, phaseBonus);
  }

  _crownOpeningHeal() {
    return items.crownOpeningHeal(this);
  }

  _advancePickups(oldTime, oldBodies) {
    return items.advancePickups(this, oldTime, oldBodies);
  }

  _fadePickup(item) {
    return items.fadePickup(this, item);
  }

  _fadePickups() {
    return items.fadePickups(this);
  }

  _clearBullets() {
    return items.clearBullets(this);
  }

  _clearInteriorHazards() {
    return items.clearInteriorHazards(this);
  }

  _syncPendingContact(g) {
    return projectiles.syncPendingContact(this, g);
  }

  _retireProjectile(p) {
    return projectiles.retireProjectile(this, p);
  }

  _fadeLiveProjectiles() {
    return projectiles.fadeLiveProjectiles(this);
  }

  _gain(amount, source) {
    return tuning.gain(this, amount, source);
  }

  _finishPhase() {
    return phases.finishPhase(this);
  }

  _beginFinale() {
    return finale.beginFinale(this);
  }

  _chargeFinalNote() {
    return finale.chargeFinalNote(this);
  }

  _launchFinalNote(round) {
    return finale.launchFinalNote(this, round);
  }

  _advanceFinale(oldTime, oldBodies) {
    return finale.advanceFinale(this, oldTime, oldBodies);
  }

  _finaleView() {
    return finale.finaleView(this);
  }

  _advanceCompletion(dt) {
    return phases.advanceCompletion(this, dt);
  }

  _beginNextPhase() {
    return phases.beginNextPhase(this);
  }

  update(realDt, elapsedDt = realDt) {
    const s = this.state;
    if (
      !Number.isFinite(realDt) ||
      realDt <= 0 ||
      s.status === 'ready' ||
      s.status === 'paused' ||
      s.status === 'lost'
    )
      return;
    if (s.needsResumeHold || s.needsResumeHide) return;
    // Hitstop consumes wall time, including in slow practice. Every gameplay clock
    // uses s.time, so no guard, warmup, projectile, or hazard can advance alone.
    let left = Math.min(realDt, 20000 / s.speed);
    // The app caps simulation catch-up but passes the uncapped visible frame
    // duration separately. Credit only the portion consumed before the result.
    const clockRate = (Number.isFinite(elapsedDt) && elapsedDt >= 0 ? elapsedDt : realDt) / left;
    if (s.status === 'finishing') {
      this._advanceCompletion(left);
      return;
    }
    if (s.status !== 'playing') {
      const frozen = Math.min(left, s.hitStopRemaining);
      s.hitStopRemaining -= frozen;
      left -= frozen;
      const oldTime = s.time;
      s.time += Math.min(left, 50);
      this._advanceReturns(oldTime);
      return;
    }
    while (left > 1e-7 && s.status === 'playing') {
      // Only the timed invitation pauses play. No action unlocks a lesson.
      if (s.lesson?.step === 'intro') {
        const rate = clockRate > 0 ? clockRate : 1;
        left -= consumeIntro(this, left * rate) / rate;
        continue;
      }
      if (s.hitStopRemaining > 0) {
        const frozen = Math.min(left, s.hitStopRemaining);
        s.hitStopRemaining -= frozen;
        left -= frozen;
        if (!s.finale?.parriedAt) s.stats.elapsedMs += frozen * clockRate;
        continue;
      }
      const dt = Math.min(5, left * s.speed, nextBoundaryDelay(s));
      left -= dt / s.speed;
      if (!s.finale?.parriedAt) s.stats.elapsedMs += (dt / s.speed) * clockRate;
      this._tick(dt);
    }
    if (s.status === 'finishing' && left > 0) this._advanceCompletion(left);
  }
  _tick(dt) {
    return step.tick(this, dt);
  }

  _makeHazard(kind, contactAt, details, mirror) {
    return encounter.makeHazard(this, kind, contactAt, details, mirror);
  }

  _spawnProjectiles(g) {
    return projectiles.spawnProjectiles(this, g);
  }

  _advanceHoming(g, oldBodies) {
    return projectiles.advanceHoming(this, g, oldBodies);
  }

  _addEchoHazards(e, g) {
    return encounter.addEchoHazards(this, e, g);
  }

  _encounterRest(e) {
    return schedule.encounterRest(this, e);
  }

  _refreshEncounterEnd(e) {
    return schedule.refreshEncounterEnd(this, e);
  }

  _scheduleFairEncounter(e) {
    return schedule.scheduleFairEncounter(this, e);
  }

  _shiftPhraseParts(e, fromIndex, delta) {
    return alignment.shiftPhraseParts(this, e, fromIndex, delta);
  }

  _alignPhraseParts(e) {
    return alignment.alignPhraseParts(this, e);
  }

  _honorExteriorPromises(e, carried, seekers) {
    return alignment.honorExteriorPromises(this, e, carried, seekers);
  }

  _advanceField(h) {
    return hazards.advanceField(this, h);
  }

  _reserveScore(e, carried, seekers) {
    return staff.reserveScore(this, e, carried, seekers);
  }

  _prepareScore(e) {
    return staff.prepareScore(this, e);
  }

  _makeNoteGroup(h, index, startedAt, mirror) {
    return encounter.makeNoteGroup(this, h, index, startedAt, mirror);
  }

  _beginPattern(carried, seekers) {
    return encounter.beginPattern(this, carried, seekers);
  }

  _advanceNoteTells(e) {
    return casts.advanceNoteTells(this, e);
  }

  _advanceEncounter(e, oldBodies) {
    return casts.advanceEncounter(this, e, oldBodies);
  }

  _advanceProjectiles(oldTime, oldBodies) {
    return projectiles.advanceProjectiles(this, oldTime, oldBodies);
  }

  _bitsAwake() {
    return candy.bitsAwake(this);
  }

  _bitPath(side, launchAt, origin) {
    return candy.bitPath(this, side, launchAt, origin);
  }

  _bitWindowClear(from, to, e) {
    return candy.bitWindowClear(this, from, to, e);
  }

  _advanceBits(oldTime, oldBodies, oldCameraAngle) {
    return candy.advanceBits(this, oldTime, oldBodies, oldCameraAngle);
  }

  _hitProjectile(g, p, point) {
    return contact.hitProjectile(this, g, p, point);
  }

  _advancePendingContacts() {
    return contact.advancePendingContacts(this);
  }

  _tryLateParry() {
    return contact.tryLateParry(this);
  }

  _resonanceReward(amount) {
    return resonance.resonanceReward(this, amount);
  }

  _breakThreshold() {
    return resonance.breakThreshold(this);
  }

  _cancelHazardTelegraphs(reason) {
    return resonance.cancelHazardTelegraphs(this, reason);
  }

  _tryBreak(impact) {
    return resonance.tryBreak(this, impact);
  }

  _scheduleRally(g, angle, bodyId, parriedAt) {
    return resonance.scheduleRally(this, g, angle, bodyId, parriedAt);
  }

  _settleFrostQuestion(e, root, outcome) {
    return ice.settleFrostQuestion(this, e, root, outcome);
  }

  _advanceFrostQuestions(e) {
    return ice.advanceFrostQuestions(this, e);
  }

  _fractureFrost(h, r) {
    return ice.fractureFrost(this, h, r);
  }

  _advanceReturns(oldTime) {
    return resonance.advanceReturns(this, oldTime);
  }

  _reflect(g, p, point, late, body) {
    return resonance.reflect(this, g, p, point, late, body);
  }

  _responseKind(kind) {
    return hazards.responseKind(this, kind);
  }

  _responseActive(kind) {
    return hazards.responseActive(this, kind);
  }

  _recordResponse(h, body) {
    return hazards.recordResponse(this, h, body);
  }

  _resolveResponses(h) {
    return hazards.resolveResponses(this, h);
  }

  _queueResponse(h, body, reason) {
    return hazards.queueResponse(this, h, body, reason);
  }

  _advanceArea(h) {
    return hazards.advanceArea(this, h);
  }

  _advanceSpatial(h) {
    return hazards.advanceSpatial(this, h);
  }

  _capturePressure(h, late) {
    return hazards.capturePressure(this, h, late);
  }

  _advancePressure(h) {
    return hazards.advancePressure(this, h);
  }

  _hurt(reason, point) {
    return contact.hurt(this, reason, point);
  }

  _feedback(text, kind = 'info', duration = 1100) {
    this.state.feedback = { text, kind, until: this.state.time + duration };
  }
  _emit(type, payload = {}) {
    const e = { id: ++this.eventId, type, time: this.state.time, ...payload };
    this.events.push(e);
    if (this.events.length > 800) this.events.shift();
    if (!['start', 'lose', 'win'].includes(type)) {
      this.state.effects.push(e);
      if (this.state.effects.length > 110) this.state.effects.shift();
    }
  }
  _hazardView(h, now) {
    return snapshot.hazardView(this, h, now);
  }

  getView() {
    return snapshot.getView(this);
  }
}
