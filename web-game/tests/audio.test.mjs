import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { SoundEffects, SAMPLE_FILES } from '../v2/audio.js';
import { WEAPONS } from '../v2/adventure.js';

function fixture(initial = {}) {
  const entries = new Map(Object.entries(initial));
  const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  const parameter = () => ({
    value: 0,
    setValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
    exponentialRampToValueAtTime(value) { this.value = value; },
  });
  const node = () => ({
    gain: parameter(), frequency: parameter(), disconnected: false,
    connect() {}, disconnect() { this.disconnected = true; },
    start(time) { this.started = time; }, stop(time) { this.stopped = time; },
  });
  const sources = [];
  const source = () => { const result = node(); sources.push(result); return result; };
  const context = {
    state: 'suspended', currentTime: 10, sampleRate: 48000, destination: {},
    createGain: node, createOscillator: source, createBufferSource: source, createBiquadFilter: node,
    createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }),
    async resume() { this.state = 'running'; },
  };
  let created = 0;
  const sound = new SoundEffects({ storage, createContext: () => { created++; return context; } });
  return { sound, context, sources, storage, created: () => created };
}

test('sound does not create an audio context or autoplay before user interaction', async () => {
  const { sound, created } = fixture();
  assert.equal(sound.play('quest'), false);
  assert.equal(created(), 0);
  assert.equal(await sound.unlock(), true);
  assert.equal(await sound.unlock(), true);
  assert.equal(created(), 1);
});

test('all sound cues generate finite, short-lived audio sources and release their nodes', async () => {
  const { sound, sources } = fixture();
  await sound.unlock();
  for (const effect of ['step', 'swing', 'hit', 'hurt', 'death', 'quest', 'success', 'failure',
    'axe', 'punch', 'dodge', 'evade', 'equip', 'yeti', 'slam', 'cactus', 'spike', 'bat',
    'portal', 'chest', 'revive', 'hammer', 'block', 'guardBreak']) {
    const before = sources.length;
    assert.equal(sound.play(effect), true);
    assert.ok(sources.length > before, effect);
  }
  for (const source of sources) {
    assert.ok(Number.isFinite(source.started));
    assert.ok(source.stopped > source.started && source.stopped - source.started < 1);
    source.onended();
    assert.equal(source.disconnected, true);
  }
  assert.equal(sound.play('unknown'), false);
});

test('enemy cues are distance-attenuated and rate-limited without suppressing other sounds', async () => {
  const { sound, context } = fixture();
  await sound.unlock();
  const voices = [];
  sound.voice = (note, attenuation) => voices.push({ note, attenuation });
  assert.equal(sound.play('bat', 30), true);
  assert.ok(voices.every(voice => voice.attenuation === 0.5));
  assert.equal(sound.play('bat', 30), false);
  assert.equal(sound.play('spike', 30), true);
  context.currentTime += 0.4;
  assert.equal(sound.play('bat', 30), true);
  assert.equal(sound.play('bat', 60), false);
  assert.equal(sound.play('bat', NaN), false);
});

test('mute and volume affect the audio output and persist across game instances', async () => {
  const { sound, storage, context, sources } = fixture();
  await sound.unlock();
  sound.setVolume(0.25);
  assert.equal(sound.master.gain.value, 0.25);
  sound.setMuted(true);
  assert.equal(sound.master.gain.value, 0);
  assert.equal(sound.play('hit'), false);
  assert.equal(sources.length, 0);
  const restored = new SoundEffects({ storage, createContext: () => context });
  assert.equal(restored.muted, true);
  assert.equal(restored.volume, 0.25);
  sound.setMuted(false);
  assert.equal(sound.master.gain.value, 0.25);
  sound.setVolume(0);
  assert.equal(sound.play('quest'), false);
  sound.setVolume(2);
  assert.equal(sound.volume, 1);
  sound.setVolume(-1);
  assert.equal(sound.volume, 0);
  sound.setVolume(NaN);
  assert.equal(sound.volume, 0);
});

test('muted games do not initialize audio until unmuted', async () => {
  const { sound, created } = fixture({ 'aws-warrior:v2:sound-muted': 'true' });
  assert.equal(await sound.unlock(), false);
  assert.equal(created(), 0);
  sound.setMuted(false);
  assert.equal(await sound.unlock(), true);
});

test('first-gesture cues wait for audio resume and do not duplicate context resumes', async () => {
  const { sound, context, sources } = fixture();
  let resume;
  context.resume = () => new Promise(resolve => { resume = () => { context.state = 'running'; resolve(); }; });
  const first = sound.unlock();
  const second = sound.unlock();
  assert.equal(sound.play('quest'), true);
  assert.equal(sources.length, 0);
  resume();
  await Promise.all([first, second]);
  assert.equal(sources.length, 2);
  assert.equal(sound.pending.length, 0);
});

test('pausing a hidden game silences output without changing the saved mute preference', async () => {
  const { sound, storage } = fixture();
  await sound.unlock();
  sound.setPaused(true);
  assert.equal(sound.master.gain.value, 0);
  assert.equal(sound.play('success'), false);
  assert.equal(storage.getItem('aws-warrior:v2:sound-muted'), null);
  sound.setPaused(false);
  assert.equal(sound.master.gain.value, sound.volume);
});

test('footsteps track actual distance and ignore idle frames and teleports', () => {
  const { sound } = fixture();
  const cues = [];
  sound.play = effect => cues.push(effect);
  sound.step(1);
  sound.step(0);
  sound.step(1);
  assert.equal(cues.length, 0);
  sound.step(1);
  assert.deepEqual(cues, ['step']);
  sound.step(100);
  sound.step(2, true);
  assert.equal(cues.length, 1);
  sound.step(1, true);
  assert.deepEqual(cues, ['step', 'step']);
});

test('unsupported audio, storage denial, and resume failures do not break gameplay', async () => {
  const unsupported = new SoundEffects({ storage: null, createContext: null });
  assert.equal(unsupported.available, false);
  assert.equal(await unsupported.unlock(), false);
  assert.equal(unsupported.play('hit'), false);
  const denied = new SoundEffects({
    storage: { getItem() { throw new Error('Denied'); }, setItem() { throw new Error('Denied'); } },
    createContext: () => { throw new Error('No audio device'); },
  });
  assert.equal(denied.volume, 0.45);
  assert.doesNotThrow(() => denied.setMuted(true));
  denied.setMuted(false);
  assert.equal(await denied.unlock(), false);
  const { sound, context } = fixture();
  context.resume = async () => { throw new Error('Blocked'); };
  assert.equal(await sound.unlock(), false);
  assert.equal(sound.play('hit'), false);
  context.resume = async () => { context.state = 'running'; };
  assert.equal(await sound.unlock(), true);
});

test('attack sound plays once per actual swing, not once per animation frame', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class SoundComponent[\s\S]*?(?=\nclass Game)/)[0];
  const Component = runInNewContext(source + '\nSoundComponent;', {
    WEAPONS,
    entity: { Component: class { _RegisterHandler(topic, handler) { this.handler = handler; } } },
  });
  const cues = [];
  const component = new Component({ play: effect => cues.push(effect) });
  component.InitComponent();
  for (const [action, time] of [['idle', 0], ['attack', 0.01], ['attack', 0.3],
    ['attack', 0.7], ['attack', 0.01], ['idle', 0], ['attack', 0.02]]) {
    component.handler({ action, time });
  }
  assert.deepEqual(cues, ['swing', 'swing', 'swing']);
});

test('axe and unarmed attacks use different cues without repeating every frame', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class SoundComponent[\s\S]*?(?=\nclass Game)/)[0];
  const Component = runInNewContext(source + '\nSoundComponent;', {
    WEAPONS,
    entity: { Component: class { _RegisterHandler(topic, handler) { this.handler = handler; } } },
  });
  const cues = [];
  let weapon = 'Axe';
  const component = new Component({ play: effect => cues.push(effect) }, () => weapon);
  component.InitComponent();
  component.handler({ action: 'attack', time: 0.1 });
  component.handler({ action: 'attack', time: 0.4 });
  component.handler({ action: 'idle', time: 0 });
  weapon = 'Unarmed';
  component.handler({ action: 'attack', time: 0.1 });
  component.handler({ action: 'attack', time: 0.5 });
  assert.deepEqual(cues, ['axe', 'punch']);
});
test('attack speech selects Cantonese, replaces queued speech and follows mute, volume and pause', () => {
  const spoken = [];
  let cancelled = 0, voices = [{ lang: 'en-US' }, { lang: 'zh-CN' }, { lang: 'zh-HK', localService: true }];
  const synthesis = { getVoices: () => voices, speak: value => spoken.push(value), cancel: () => cancelled++ };
  const sound = new SoundEffects({ storage: null, createContext: null, synthesis,
    Utterance: class { constructor(text) { this.text = text; } } });
  sound.unlockSpeech();
  sound.unlockSpeech();
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].volume, 0);
  assert.equal(sound.speakAttack('影分身・彈性軍勢'), true);
  assert.equal(spoken.at(-1).text, '影分身，彈性軍勢');
  assert.equal(spoken.at(-1).voice, voices[2]);
  assert.equal(spoken.at(-1).volume, 0.45);
  voices = [{ lang: 'yue-HK', localService: true }];
  sound.speakAttack('領域展開・無量儲存');
  assert.equal(spoken.at(-1).lang, 'yue-HK');
  assert.equal(cancelled, 2);
  sound.setMuted(true);
  assert.equal(sound.speakAttack('test'), false);
  assert.equal(cancelled, 3);
  sound.setMuted(false);
  sound.setVolume(0);
  assert.equal(sound.speakAttack('test'), false);
  sound.setVolume(0.7);
  sound.setPaused(true);
  assert.equal(sound.speakAttack('test'), false);
  sound.setPaused(false);
  voices = [];
  sound.speakAttack('跨區復甦');
  assert.equal(spoken.at(-1).lang, 'zh-HK');
  assert.equal(spoken.at(-1).voice, null);
  assert.equal(spoken.at(-1).volume, 0.7);
  synthesis.speak = () => { throw new Error('unavailable'); };
  assert.equal(sound.speakAttack('test'), false);
});
test('Cantonese voice choice persists, excludes other languages and falls back when unavailable', () => {
  const data = new Map(), spoken = [];
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  let voices = [{ name: 'Female Cantonese', voiceURI: 'cantonese-f', lang: 'zh-HK', localService: true },
    { name: 'Male Cantonese', voiceURI: 'cantonese-m', lang: 'yue-HK' },
    { name: 'Other voice', voiceURI: 'other', lang: 'en-US' }];
  const options = { storage, createContext: null,
    synthesis: { getVoices: () => voices, speak: value => spoken.push(value), cancel() {} },
    Utterance: class { constructor(text) { this.text = text; } } };
  const sound = new SoundEffects(options);
  sound.speakAttack('事件雷切');
  assert.equal(spoken.at(-1).voice, voices[1], 'auto voice selection prefers male Cantonese voice');
  assert.ok(spoken.at(-1).pitch < 1, 'attack TTS uses deeper male warrior pitch');
  assert.equal(sound.selectVoice('other'), false);
  assert.equal(sound.selectVoice('cantonese-m'), true);
  const restored = new SoundEffects(options);
  restored.speakAttack('無量儲存');
  assert.equal(spoken.at(-1).voice, voices[1]);
  voices = [voices[0]];
  restored.speakAttack('無量儲存');
  assert.equal(spoken.at(-1).voice, voices[0]);
  assert.equal(restored.selectVoice(''), true);
  assert.equal(new SoundEffects(options).voiceURI, '');
});

test('attack speech falls back to Chinese voices when Cantonese is absent and resumes paused synthesis', () => {
  const spoken = [];
  let resumed = 0;
  const voices = [
    { name: 'English', voiceURI: 'en', lang: 'en-US', localService: true },
    { name: 'Mandarin TW', voiceURI: 'zh-tw', lang: 'zh-TW', localService: true },
  ];
  const synthesis = {
    paused: true,
    getVoices: () => voices,
    speak: value => spoken.push(value),
    cancel() {},
    resume: () => { resumed++; synthesis.paused = false; },
  };
  const sound = new SoundEffects({
    storage: null,
    createContext: null,
    synthesis,
    Utterance: class { constructor(text) { this.text = text; } },
  });
  assert.equal(sound.speakAttack('熾天覆七圓環・神盾天穹'), true);
  assert.equal(resumed, 1, 'paused Chrome speechSynthesis queue is resumed before speaking');
  assert.equal(spoken.at(-1).voice, voices[1], 'falls back to zh-TW when no zh-HK/yue voice exists');
  assert.equal(spoken.at(-1).lang, 'zh-TW');
});

test('all new combat, AWS mission, and UI sound cues synthesize cleanly and all bundled CC0 SFX files exist on disk', async () => {
  const sfxDir = new URL('../resources/sfx/', import.meta.url);
  assert.ok(statSync(new URL('LICENSE.txt', sfxDir)).size > 0);
  const allSampleFiles = new Set(Object.values(SAMPLE_FILES).flatMap(entry => entry.files));
  for (const filename of allSampleFiles) {
    assert.ok(statSync(new URL(filename, sfxDir)).size > 0, `Missing or empty SFX file: ${filename}`);
  }

  const { sound, sources } = fixture();
  await sound.unlock();
  for (const effect of [
    'perfectParry', 'comboAwaken', 'ultimateCast', 'missionPass',
    'expiredAlert', 'gradingStart', 'uiClick', 'tabSwitch', 'dialogOpen', 'mpGain',
    'magicFire', 'magicShock', 'magicBeam', 'magicMeteor', 'magicBarrage',
    'magicGravity', 'magicDomain', 'magicTime', 'magicWave',
  ]) {
    const before = sources.length;
    assert.equal(sound.play(effect), true, effect);
    assert.ok(sources.length > before, effect);
  }
  for (const source of sources) {
    assert.ok(Number.isFinite(source.started));
    assert.ok(source.stopped > source.started && source.stopped - source.started < 1);
    source.onended();
    assert.equal(source.disconnected, true);
  }
});

test('SoundEffects decodes bundled samples when supported and falls back to synth on decode error', async () => {
  const { context, storage } = fixture();
  const sampleSources = [];
  context.createBufferSource = () => {
    const gainParam = {
      value: 0,
      setValueAtTime(v) { this.value = v; },
      setTargetAtTime(v) { this.value = v; },
      exponentialRampToValueAtTime(v) { this.value = v; },
    };
    const node = {
      buffer: null,
      playbackRate: { value: 1 },
      gain: gainParam,
      frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      disconnected: false,
      connect() {},
      disconnect() { this.disconnected = true; },
      start(t) { this.started = t; },
      stop(t) { this.stopped = t; },
    };
    sampleSources.push(node);
    return node;
  };
  context.decodeAudioData = async buf => {
    const tag = new TextDecoder().decode(new Uint8Array(buf));
    if (tag === 'FAIL') throw new Error('Codec unsupported');
    return { duration: 0.4, tag };
  };

  const fetched = [];
  const sound = new SoundEffects({
    storage,
    createContext: () => context,
    fetcher: async url => {
      fetched.push(String(url));
      const payload = String(url).endsWith('.ogg') ? 'FAIL' : 'WAVOK';
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode(payload).buffer };
    },
  });

  await sound.unlock();
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(fetched.length >= 10);
  // .wav samples decoded cleanly while failing .ogg decoded safely without throwing
  assert.ok(sound.buffers.has('confirmation_002.wav'));
  assert.equal(sound.buffers.has('footstep_grass_000.ogg'), false);

  const beforeWav = sampleSources.length;
  assert.equal(sound.play('missionPass', 30), true);
  assert.equal(sampleSources.length, beforeWav + 1);
  assert.equal(sampleSources.at(-1).buffer.tag, 'WAVOK');
  sampleSources.at(-1).onended();
  assert.equal(sampleSources.at(-1).disconnected, true);

  // Undecoded .ogg cue seamlessly falls back to synth voices
  let fallbackVoices = 0;
  sound.voice = () => { fallbackVoices++; };
  assert.equal(sound.play('perfectParry'), true);
  assert.ok(fallbackVoices > 0);
});

test('SoundEffects avoids native fetch Illegal invocation and retries preload when 0 buffers loaded', async () => {
  const { context, storage } = fixture();
  context.decodeAudioData = async () => ({ duration: 0.25 });
  let failOnce = true;
  async function strictFetch() {
    if (this && this !== globalThis) {
      throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    }
    if (failOnce) return { ok: false };
    return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer };
  }

  const sound = new SoundEffects({ storage, createContext: () => context, fetcher: strictFetch });
  await sound.unlock();
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(sound.buffers.size, 0);
  assert.equal(sound._samplesPreloaded, false);

  failOnce = false;
  await sound.preloadSamples();
  assert.ok(sound.buffers.size > 0);
  assert.equal(sound._samplesPreloaded, true);
});
