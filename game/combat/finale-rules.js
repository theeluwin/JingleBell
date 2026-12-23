/** 왕관종의 마지막 연출 타임라인. */

// The opening wash and the gathering lead into the existing four-arm turn.
// All attack times below are offsets from the same phase-completion instant.
const sweepDuration = 500,
  windupDuration = 1125,
  laserFirstAt = sweepDuration + windupDuration;

const laserCount = 13,
  laserInterval = 285,
  laserDuration = 110,
  laserStageDuration = laserFirstAt + (laserCount - 1) * laserInterval + laserDuration + 330;

const spikeTell = 800,
  firstSpike = laserStageDuration + spikeTell,
  secondSpike = firstSpike + 1100;

const FINALE_RULES = Object.freeze({
  sweepDuration,
  windupDuration,
  laserCount,
  laserArms: 4,
  laserFirstAt,
  laserInterval,
  laserAngleStep: (Math.PI * 2) / laserCount,
  laserDuration,
  laserStageDuration,
  spikeContacts: Object.freeze([firstSpike, secondSpike]),
  spikeTell,
  chargeAt: secondSpike + 450,
  noteCharge: 1050,
  noteTravel: 650,
  noteRounds: 3,
  noteTravels: Object.freeze([650, 580, 510]),
  returnDurations: Object.freeze([245, 220, 195]),
});

export { FINALE_RULES };
