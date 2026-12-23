import assert from 'node:assert/strict';
import test from 'node:test';
import { STAGE_LIST } from '../../game/data.js';
import { GameMusic, MENU_TRACK, MUSIC_TRACKS, musicStateForScene } from '../../game/music.js';
import { approx } from '../helpers.mjs';

// A silent clock records requests and transport changes. No audio device required.
function transport(decode = () => 60) {
  const requests = [];
  const context = {
    currentTime: 0,
    state: 'running',
    createGain: () => ({
      connect() {},
      disconnect() {},
      gain: { cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} },
    }),
    createBufferSource: () => ({
      connect() {},
      disconnect() {},
      start(when, offset) {
        this.offset = offset;
      },
      stop(at) {
        this.stoppedAt = at;
      },
    }),
    decodeAudioData: async (url) => ({ duration: decode(url) }),
  };
  const music = new GameMusic({
    fetcher: async (url) => {
      requests.push(url);
      return { ok: true, arrayBuffer: async () => url };
    },
  });
  return { music, context, requests };
}

test('only a battle may override the menu track or wait for an opening', () => {
  for (const { id: bossId, music } of STAGE_LIST) {
    const scene = (screen, cycle = 0) => musicStateForScene(screen, { bossId, cycle });
    assert.deepEqual(scene('home'), { track: MENU_TRACK, waitForOpening: false, paused: false });
    assert.equal(scene('battle').track, music);
    assert.equal(scene('battle').waitForOpening, MUSIC_TRACKS[music].waitForOpening);
    assert.equal(scene('battle', 1).waitForOpening, false);
    assert.equal(musicStateForScene('battle', { bossId, cycle: 1 }, true).paused, true);
  }
});

test('invalid audio falls back to the next encoding; a whole-file loop uses its duration', async () => {
  const { music, context, requests } = transport((url) => (url === 'short' ? NaN : 13));
  const record = music.records.get(MENU_TRACK);
  record.rule = {
    ...record.rule,
    sources: ['short', 'good'],
    loopStart: 0,
    startOffset: 0,
    loopEnd: null,
  };
  assert.equal(await music.attach(context), true);
  assert.deepEqual(requests, ['short', 'good']);
  assert.equal(music.loadedSource, 'good');
  assert.equal(music.source.loopEnd, 13);
  context.currentTime = 28.5;
  approx(music.position(), 2.5);
  music.setState({ paused: true });
  assert.equal(music.getState().liveSources, 0);
  context.currentTime += 90;
  music.setState({ paused: false });
  approx(music.source.offset, 2.5);
  assert.equal(requests.length, 2);
});

test('switching themes fades the previous voice before the new opening cue', async () => {
  const { music, context } = transport(() => 600);
  const menu = music.records.get(MENU_TRACK);
  music.records.set('second', { ...menu, rule: { ...menu.rule, waitForOpening: true } });
  await music.attach(context);
  await music.preload('second');
  const outgoing = music.source;
  music.setState({ track: 'second', waitForOpening: true });
  assert.ok(outgoing.stoppedAt > context.currentTime);
  context.currentTime = outgoing.stoppedAt;
  outgoing.onended();
  assert.equal(music.source, null);
  music.setState({ waitForOpening: false });
  assert.equal(music.activeTrack, 'second');
  assert.equal(music.getState().liveSources, 1);
  music.dispose();
  assert.equal(music.getState().liveSources, 0);
});

test('an unavailable theme does not trigger a download on every frame', async () => {
  const { music, context, requests } = transport(() => 0);
  assert.equal(await music.attach(context), false);
  for (let i = 0; i < 60; i++) music.setState({});
  assert.deepEqual(requests, music.sources);
  assert.equal(music.source, null);
});
