import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { BackgroundMusic, BGM_TRACKS } from '../v2/bgm.js';

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function makeFakeAudioContext() {
  const sources = [];
  const oscillators = [];
  const gains = [];
  const ctx = {
    state: 'suspended',
    currentTime: 0,
    destination: { id: 'destination' },
    async resume() { this.state = 'running'; },
    createGain() {
      const node = {
        connected: [],
        disconnected: false,
        gain: {
          value: 1,
          ramps: [],
          targets: [],
          setValueAtTime(v, t) { this.value = v; this.ramps.push(['set', v, t]); },
          linearRampToValueAtTime(v, t) { this.value = v; this.ramps.push(['lin', v, t]); },
          exponentialRampToValueAtTime(v, t) { this.value = v; this.ramps.push(['exp', v, t]); },
          setTargetAtTime(v, t) { this.value = v; this.targets.push([v, t]); },
          cancelScheduledValues() {},
        },
        connect(dest) { this.connected.push(dest); },
        disconnect() { this.disconnected = true; },
      };
      gains.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        buffer: null,
        loop: false,
        started: false,
        stopped: false,
        disconnected: false,
        connect() {},
        disconnect() { this.disconnected = true; },
        start() { this.started = true; },
        stop() { this.stopped = true; },
      };
      sources.push(node);
      return node;
    },
    createOscillator() {
      const node = {
        type: 'sine',
        started: false,
        stopped: false,
        disconnected: false,
        frequency: { setValueAtTime() {} },
        connect() {},
        disconnect() { this.disconnected = true; },
        start() { this.started = true; },
        stop() { this.stopped = true; this.onended?.(); },
      };
      oscillators.push(node);
      return node;
    },
    async decodeAudioData(raw) {
      return { duration: 60, byteLength: raw.byteLength };
    },
    _sources: sources,
    _oscillators: oscillators,
    _gains: gains,
  };
  return ctx;
}

test('all 5 CC0 scene and boss BGM MP3 tracks and LICENSE.txt exist on disk with valid MP3 headers', () => {
  const bgmDir = fileURLToPath(new URL('../resources/bgm/', import.meta.url));
  assert.ok(existsSync(join(bgmDir, 'LICENSE.txt')), 'Missing resources/bgm/LICENSE.txt');
  const license = readFileSync(join(bgmDir, 'LICENSE.txt'), 'utf8');
  assert.match(license, /CC0 1\.0/);

  for (const [id, meta] of Object.entries(BGM_TRACKS)) {
    const full = join(bgmDir, meta.file);
    assert.ok(existsSync(full), `Missing BGM track for ${id}: ${meta.file}`);
    const buf = readFileSync(full);
    assert.ok(buf.byteLength > 50_000, `BGM track ${meta.file} unexpectedly small`);
    const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const isMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    assert.ok(isId3 || isMpegSync, `BGM track ${meta.file} does not have a valid MP3 header`);
  }
});

test('BackgroundMusic defers AudioContext until unlock, crossfades across scenes and boss combat, and persists settings', async () => {
  let createdContexts = 0;
  let fakeCtx = null;
  const storage = makeStorage();
  const fetchedUrls = [];
  const timeouts = [];

  const bgm = new BackgroundMusic({
    storage,
    createContext: () => {
      createdContexts++;
      fakeCtx = makeFakeAudioContext();
      return fakeCtx;
    },
    fetcher: async url => {
      fetchedUrls.push(url);
      return { ok: true, async arrayBuffer() { return new ArrayBuffer(128); } };
    },
    crossfadeSeconds: 0.5,
    setTimeoutFn: fn => { timeouts.push(fn); return timeouts.length; },
    clearTimeoutFn: () => {},
  });

  // Never creates AudioContext or fetches before user gesture
  bgm.setScene('mountains');
  assert.equal(createdContexts, 0);
  assert.equal(fetchedUrls.length, 0);
  assert.equal(bgm.activeTrackId, 'mountains');

  // First user interaction unlocks and starts mountains track
  const unlocked = await bgm.unlock();
  assert.equal(unlocked, true);
  assert.equal(createdContexts, 1);
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.current?.trackId, 'mountains');
  assert.equal(bgm.current?.kind, 'buffer');
  assert.equal(fakeCtx._sources.length, 1);
  assert.equal(fakeCtx._sources[0].loop, true);
  assert.equal(fetchedUrls[0], './resources/bgm/mountains.mp3');

  // Boss combat crossfades to boss track and stops previous after fade timer
  bgm.setBossActive(true);
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.activeTrackId, 'boss');
  assert.equal(bgm.current?.trackId, 'boss');
  assert.equal(fakeCtx._sources.length, 2);
  assert.equal(timeouts.length, 1);
  timeouts.shift()();
  assert.equal(fakeCtx._sources[0].stopped, true);
  assert.equal(fakeCtx._sources[0].disconnected, true);

  // Leaving boss combat smoothly returns to cached mountains track without re-fetching
  const fetchCountBefore = fetchedUrls.length;
  bgm.setBossActive(false);
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.current?.trackId, 'mountains');
  assert.equal(fetchedUrls.length, fetchCountBefore);

  // Voice practice ducking silences master gain, then restores on close
  bgm.setVoiceDuck(true);
  assert.equal(bgm.effectiveVolume(), 0);
  assert.equal(bgm.master.gain.value, 0);
  bgm.setVoiceDuck(false);
  assert.equal(bgm.effectiveVolume(), 0.55);

  // Master mute (top-bar Sound: On/Off) immediately stops playback and silences master gain
  bgm.setMasterMuted(true);
  assert.equal(bgm.effectiveVolume(), 0);
  assert.equal(bgm.master.gain.value, 0);
  assert.equal(bgm.current, null);
  assert.equal(await bgm.unlock(), false);
  // Unmuting restores playback seamlessly
  bgm.setMasterMuted(false);
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.current?.trackId, 'mountains');

  // Settings persistence for toggle & volume
  bgm.setVolume(0.6);
  assert.equal(storage.getItem('aws-warrior:v2:bgm-volume'), '0.6');
  bgm.setEnabled(false);
  assert.equal(storage.getItem('aws-warrior:v2:bgm-enabled'), 'false');
  assert.equal(bgm.current, null);

  bgm.dispose();
});

test('BackgroundMusic falls back cleanly to procedural Web Audio synth loop if MP3 fetch fails', async () => {
  let fakeCtx = null;
  let clearedInterval = false;
  const bgm = new BackgroundMusic({
    storage: makeStorage(),
    createContext: () => (fakeCtx = makeFakeAudioContext()),
    fetcher: async () => ({ ok: false, status: 503 }),
    crossfadeSeconds: 0,
    setIntervalFn: () => 42,
    clearIntervalFn: id => { if (id === 42) clearedInterval = true; },
  });

  bgm.setScene('desert');
  await bgm.unlock();
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.current?.trackId, 'desert');
  assert.equal(bgm.current?.kind, 'synth');
  assert.ok(fakeCtx._oscillators.length >= 2, 'Expected melody + bass synth oscillators');

  bgm.dispose();
  assert.equal(clearedInterval, true);
});

test('BackgroundMusic handles rapid unlock spam during fetch, iOS interrupted state, and callback-only decodeAudioData', async () => {
  let resolveFetch;
  const fakeCtx = makeFakeAudioContext();
  fakeCtx.state = 'interrupted';
  // Simulate older Safari callback-only decodeAudioData (returns undefined instead of Promise)
  fakeCtx.decodeAudioData = (raw, onSuccess) => {
    onSuccess({ duration: 90, byteLength: raw.byteLength });
  };

  let fetchCount = 0;
  const bgm = new BackgroundMusic({
    storage: makeStorage(),
    createContext: () => fakeCtx,
    fetcher: () => {
      fetchCount++;
      return new Promise(resolve => {
        resolveFetch = () => resolve({ ok: true, async arrayBuffer() { return new ArrayBuffer(64); } });
      });
    },
    crossfadeSeconds: 0,
  });

  // First unlock resumes iOS "interrupted" AudioContext and kicks off village fetch
  const ok1 = await bgm.unlock();
  assert.equal(ok1, true);
  assert.equal(fakeCtx.state, 'running');
  const epochAfterFirst = bgm.transitionEpoch;

  // Simulate repeated keydown/click unlock calls while fetch is still pending
  await bgm.unlock();
  await bgm.unlock();
  await bgm.unlock();
  assert.equal(bgm.transitionEpoch, epochAfterFirst, 'Repeated unlocks for same pending track must not bump transitionEpoch');
  assert.equal(fetchCount, 1, 'Should not duplicate in-flight MP3 fetch');

  resolveFetch();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(bgm.current?.trackId, 'village');
  assert.equal(bgm.current?.kind, 'buffer');
  assert.equal(fakeCtx._sources.length, 1);

  // Returning from background when iOS interrupted the AudioContext resumes cleanly
  bgm.setPaused(true);
  fakeCtx.state = 'interrupted';
  bgm.setPaused(false);
  await new Promise(r => setImmediate(r));
  assert.equal(fakeCtx.state, 'running');

  bgm.dispose();
});

test('game-v2.html exposes independent Music toggle and volume slider inside Settings', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /id="settings-bgm-toggle"/);
  assert.match(html, /id="bgm-volume"/);
  assert.match(html, /id="bgm-volume-value"/);
  assert.match(html, /data-i18n="settings\.enableBgm"/);
  assert.match(html, /data-i18n="settings\.bgmVolume"/);
});

test('BackgroundMusic persists masterMuted, ignores setVolume while muted, and aborts track start if muted mid-unlock', async () => {
  const storage = makeStorage();
  let resolveResume;
  const fakeCtx = makeFakeAudioContext();
  fakeCtx.state = 'suspended';
  fakeCtx.resume = () => new Promise(resolve => {
    resolveResume = () => { fakeCtx.state = 'running'; resolve(); };
  });

  const bgm = new BackgroundMusic({
    storage,
    createContext: () => fakeCtx,
    fetcher: async () => ({ ok: true, async arrayBuffer() { return new ArrayBuffer(32); } }),
    crossfadeSeconds: 0,
  });

  // Start unlock (suspended -> resuming), then user immediately clicks Sound: Off before resume settles
  const unlockPromise = bgm.unlock();
  bgm.setMasterMuted(true);
  assert.equal(storage.getItem('aws-warrior:v2:bgm-master-muted'), 'true');
  resolveResume();
  const unlocked = await unlockPromise;
  assert.equal(unlocked, false);
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.current, null, 'Muting mid-unlock must NOT start BGM playback');

  // Changing volume while master-muted must NOT start playback either
  bgm.setVolume(0.8);
  await new Promise(r => setImmediate(r));
  assert.equal(bgm.current, null);

  // Fresh instance after reload preserves masterMuted independently of SFX mute
  const reloaded = new BackgroundMusic({
    storage,
    createContext: () => fakeCtx,
    fetcher: async () => ({ ok: true, async arrayBuffer() { return new ArrayBuffer(32); } }),
    crossfadeSeconds: 0,
  });
  assert.equal(reloaded.masterMuted, true);
  assert.equal(reloaded.isAudible, false);
  assert.equal(await reloaded.unlock(), false);

  bgm.dispose();
  reloaded.dispose();
});

test('main.js guards Sound On/Off button against gesture-unlock races and Space focus traps', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(main, /unlockSoundFromGesture[\s\S]*?#sound-button/);
  assert.match(main, /this\._preventFocusSteal\?\.\(soundButton\)/);
  assert.match(main, /soundButton\.onclick\s*=\s*\(\)\s*=>\s*\{[\s\S]*?this\._ensureCanvasKeyboardFocus\?\.\(\{ force: true \}\);/);
  assert.match(main, /this\.bgm\.read\?\.\("master-muted"\) === null/);
});
