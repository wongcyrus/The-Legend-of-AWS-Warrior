import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  SENSEVOICE_MODEL,
  LOCAL_STT_WORKER_VERSION,
  STT_ENGINE_STORAGE_KEY,
  isIosDevice,
  isIosNonSafariBrowser,
  normalizeNativeSpeechLang,
  prepareMicAudioSession,
  restorePlaybackAudioSession,
  readSttEnginePreference,
  saveSttEnginePreference,
  shouldPreferLiteRtStt,
  mapLangToSenseVoiceId,
  decodeSenseVoiceText,
  downsamplePcmTo16k,
  createLocalSttManager,
  createLiteRtSpeechRecognition,
} from '../v2/local-stt.js';
import { SoundEffects } from '../v2/audio.js';
import { BackgroundMusic } from '../v2/bgm.js';
import { createVoiceCastController, matchVoiceCommand } from '../v2/voice-cast.js';
import { bindMobileVoicePractice } from '../v2/voice-practice.js';

test('iOS Chrome detection & Apple WebKit Cantonese locale normalization', () => {
  const iosChrome = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.103 Mobile/15E148 Safari/604.1' };
  const ipadChrome = { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.103 Mobile/15E148 Safari/604.1' };
  const iosFirefox = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15' };
  const iosSafari = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1' };
  const ipadDesktopSafari = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15', maxTouchPoints: 5 };
  const desktopChrome = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };

  assert.equal(isIosDevice(iosChrome), true);
  assert.equal(isIosDevice(ipadDesktopSafari), true);
  assert.equal(isIosDevice(desktopChrome), false);

  assert.equal(isIosNonSafariBrowser(iosChrome), true);
  assert.equal(isIosNonSafariBrowser(ipadChrome), true);
  assert.equal(isIosNonSafariBrowser(iosFirefox), true);
  assert.equal(isIosNonSafariBrowser(iosSafari), false);
  assert.equal(isIosNonSafariBrowser(ipadDesktopSafari), false);
  assert.equal(isIosNonSafariBrowser(desktopChrome), false);

  // Apple WebKit expects zh-HK (like Voice Practice), while Desktop Chrome keeps yue-Hant-HK
  assert.equal(normalizeNativeSpeechLang('yue-Hant-HK', iosSafari), 'zh-HK');
  assert.equal(normalizeNativeSpeechLang('yue-Hant-HK', ipadDesktopSafari), 'zh-HK');
  assert.equal(normalizeNativeSpeechLang('yue-Hant-HK', desktopChrome), 'yue-Hant-HK');
  assert.equal(normalizeNativeSpeechLang('en-US', iosSafari), 'en-US');
});

test('SenseVoiceSmall language routing, CTC text cleaning, and 48kHz->16kHz downsampling', () => {
  assert.equal(mapLangToSenseVoiceId('yue-Hant-HK'), 7);
  assert.equal(mapLangToSenseVoiceId('zh-HK'), 7);
  assert.equal(mapLangToSenseVoiceId('zh-Hant'), 7);
  assert.equal(mapLangToSenseVoiceId('zh-CN'), 3);
  assert.equal(mapLangToSenseVoiceId('en-US'), 4);
  assert.equal(mapLangToSenseVoiceId('auto'), 0);

  const decodedYue = decodeSenseVoiceText('<|yue|><|EMO_UNKNOWN|><|Speech|><|withitn|>启动自动扩展军势▁Amazon▁S3▁用嚟储存档案。');
  assert.equal(decodedYue.detectedLang, 'yue');
  assert.equal(decodedYue.text, '启动自动扩展军势 Amazon S3 用嚟储存档案。');

  // Simplified Cantonese output from SenseVoiceSmall matches Voice Cast spells cleanly
  assert.deepEqual(matchVoiceCommand('启动自动扩展军势', 'yue-Hant-HK'), {
    tool: 'cast_cloud_art',
    spells: ['fireball'],
  });
  assert.deepEqual(matchVoiceCommand('开启私有云界', 'yue-Hant-HK'), {
    tool: 'cast_cloud_art',
    spells: ['storm'],
  });

  // 48kHz -> 16kHz (3:1 exact downsampling)
  const pcm48 = new Float32Array(4800);
  for (let i = 0; i < pcm48.length; i++) pcm48[i] = 0.25;
  const pcm16 = downsamplePcmTo16k(pcm48, 48000, 16000);
  assert.equal(pcm16.length, 1600);
  assert.ok(Math.abs(pcm16[0] - 0.25) < 1e-6);
});

test('local-stt-worker.js uses LiteRT.js 2.6.0, locateFile, iOS-safe createSyncAccessHandle OPFS, and WASM XNNPACK', () => {
  const workerSrc = readFileSync(new URL('../v2/local-stt-worker.js', import.meta.url), 'utf8');
  assert.match(workerSrc, /@litertjs\/core@2\.6\.0/);
  assert.match(workerSrc, /self\.Module\s*=\s*\{[\s\S]*locateFile/);
  assert.match(workerSrc, /createSyncAccessHandle/);
  assert.match(workerSrc, /accelerator:\s*"wasm"/);
  assert.ok(workerSrc.includes(SENSEVOICE_MODEL.revision));
  assert.ok(workerSrc.includes(SENSEVOICE_MODEL.file));
  assert.equal(LOCAL_STT_WORKER_VERSION, '20261230-166');
});

test('createLocalSttManager routes init, progress, and transcribe RPCs through classic Web Worker', async () => {
  const posted = [];
  const statuses = [];
  let terminated = false;

  class MockWorker {
    constructor(url) {
      this.url = String(url);
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    emit(type, data) {
      for (const fn of this.listeners.get(type) || []) fn({ data });
    }
    postMessage(msg) {
      posted.push(msg);
      if (msg.type === 'init') {
        queueMicrotask(() => {
          this.emit('message', { type: 'progress', progress: 0.5, label: 'Downloading LiteRT STT 115/231 MB' });
          this.emit('message', { type: 'init-result', id: msg.id, ok: true });
        });
      } else if (msg.type === 'transcribe') {
        queueMicrotask(() => {
          this.emit('message', {
            type: 'transcribe-result',
            id: msg.id,
            ok: true,
            text: '启动自动扩展军势',
            detectedLang: 'yue',
          });
        });
      }
    }
    terminate() { terminated = true; }
  }

  const stt = createLocalSttManager({
    WorkerCtor: MockWorker,
    onStatus: s => statuses.push({ ...s }),
  });
  await stt.ensureReady();
  assert.equal(stt.getStatus().status, 'ready');
  assert.ok(statuses.some(s => s.status === 'loading' && s.progress === 0.5));

  const pcm = new Float32Array(3200);
  pcm.fill(0.1);
  const res = await stt.transcribe(pcm, 'yue-Hant-HK');
  assert.equal(res.text, '启动自动扩展军势');
  assert.equal(res.detectedLang, 'yue');
  assert.equal(posted.find(m => m.type === 'transcribe')?.lang, 'yue-Hant-HK');

  stt.dispose();
  assert.equal(terminated, true);
});

test('createLiteRtSpeechRecognition captures mic PCM, transcribes on-device, and maps real mic deny to not-allowed', async () => {
  let captureCb = null;
  let tracksStopped = 0;
  const mockStt = {
    async ensureReady() { return true; },
    async transcribe(pcm, lang) {
      return { text: lang.startsWith('yue') ? '启动自动扩展军势' : 'Auto Scaling Army', detectedLang: 'yue' };
    },
  };
  const mockWin = {
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          return {
            getAudioTracks: () => [{ readyState: 'live', stop: () => { tracksStopped += 1; } }],
            getTracks: () => [{ stop: () => { tracksStopped += 1; } }],
          };
        },
      },
    },
    AudioContext: class {
      constructor() { this.state = 'running'; this.sampleRate = 16000; }
      createMediaStreamSource() { return { disconnect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    },
  };

  // 1. Hold-to-Speak manual flush mode (Voice Practice)
  const HoldRec = createLiteRtSpeechRecognition(mockStt, {
    windowRef: mockWin,
    vadAutoFlush: false,
    attachCapture: (_ctx, _src, onPcm) => {
      captureCb = onPcm;
      return { disconnect() {} };
    },
  });
  const rec = new HoldRec();
  rec.lang = 'yue-Hant-HK';
  let audioStarted = false;
  let finalTranscript = '';
  let ended = false;
  rec.onaudiostart = () => { audioStarted = true; };
  rec.onresult = ev => { finalTranscript = ev.results[ev.resultIndex][0].transcript; };
  rec.onend = () => { ended = true; };
  rec.start();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(audioStarted, true);
  const voiceChunk = new Float32Array(3200);
  voiceChunk.fill(0.2);
  captureCb(voiceChunk);
  rec.stop();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(finalTranscript, '启动自动扩展军势');
  assert.equal(ended, true);
  assert.equal(tracksStopped, 1);

  // 2. Real user mic permission denial -> emits not-allowed
  const deniedWin = {
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          const e = new Error('Permission denied');
          e.name = 'NotAllowedError';
          throw e;
        },
      },
    },
    AudioContext: mockWin.AudioContext,
  };
  const DeniedRec = createLiteRtSpeechRecognition(mockStt, { windowRef: deniedWin });
  const rec2 = new DeniedRec();
  let errCode = '';
  rec2.onerror = ev => { errCode = ev.error; };
  rec2.start();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(errCode, 'not-allowed');
});

test('Voice Cast & Voice Practice transparently fail over from iOS Chrome service-not-allowed to LiteRT STT', async () => {
  // 1. Voice Cast reactive failover on service-not-allowed (NOT falsely marked "denied"!)
  const statuses = [];
  const commands = [];
  class BlockedNativeRec {
    start() {
      queueMicrotask(() => this.onerror?.({ error: 'service-not-allowed' }));
    }
    abort() {}
    stop() {}
  }
  class FakeLiteRtRec {
    constructor() { this._isLiteRtFallback = true; }
    start() {
      queueMicrotask(() => {
        this.onstart?.();
        const r = [{ transcript: '启动自动扩展军势' }];
        r.isFinal = true;
        this.onresult?.({ resultIndex: 0, results: [r] });
      });
    }
    abort() {}
    stop() {}
  }

  const vc = createVoiceCastController({
    SpeechRecognitionCtor: BlockedNativeRec,
    FallbackSpeechRecognitionCtor: FakeLiteRtRec,
    lang: 'yue-Hant-HK',
    onStatus: s => statuses.push(s.status),
    onCommand: cmd => commands.push(cmd),
  });
  vc.start();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(vc.isUsingFallback(), true);
  assert.ok(!statuses.includes('denied'), 'must not show Mic Denied when LiteRT fallback takes over');
  assert.deepEqual(commands, [{ tool: 'cast_cloud_art', spells: ['fireball'] }]);
  vc.dispose();

  // 2. Voice Practice proactive failover on iOS Chrome (CriOS)
  const elements = new Map();
  const makeEl = () => ({
    textContent: '', disabled: false, hidden: false, style: { setProperty() {} },
    addEventListener() {}, setAttribute() {}, replaceChildren() {}, appendChild() {},
  });
  const docRef = {
    createElement: makeEl,
    querySelector: () => makeEl(),
    getElementById: id => {
      if (!elements.has(id)) elements.set(id, makeEl());
      return elements.get(id);
    },
  };
  let fallbackStarted = false;
  class FakePracticeLiteRtRec {
    constructor() { this._isLiteRtFallback = true; }
    start() {
      fallbackStarted = true;
      this.onaudiostart?.();
    }
    stop() {
      const r = [{ transcript: 'Amazon S3 stores objects in buckets.' }];
      r.isFinal = true;
      this.onresult?.({ resultIndex: 0, results: [r] });
      this.onend?.();
    }
    abort() {}
  }
  const winRef = {
    location: { hash: '', pathname: '/voice-practice.html' },
    navigator: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    history: { replaceState() {} },
    addEventListener() {},
    setTimeout,
    clearTimeout,
  };
  const vp = bindMobileVoicePractice({
    documentRef: docRef,
    windowRef: winRef,
    autoConnect: false,
    SpeechRecognitionClass: BlockedNativeRec,
    FallbackSpeechRecognitionClass: FakePracticeLiteRtRec,
    localStt: { getStatus: () => ({ status: 'ready', progress: 1, label: '' }), onStatusChange: () => () => {} },
  });
  vp.setSession({
    id: 's1', status: 'ready', mode: 'graded_read_aloud',
    readingTexts: { 'en-US': 'Amazon S3 stores objects in buckets.' },
    languages: [{ id: 'en-US', label: 'English', speechLocale: 'en-US' }],
    defaultLanguage: 'en-US', language: 'en-US', attempts: 0, maxAttempts: 6,
  });
  vp.speak();
  assert.equal(fallbackStarted, true, 'iOS Chrome should proactively use LiteRT STT');
  vp.releaseSpeech();
  assert.equal(docRef.getElementById('mobile-voice-transcript').textContent, 'Amazon S3 stores objects in buckets.');
  vp.suspend();
});

test('Voice Cast preserves exact error reason when rec.onend fires right after rec.onerror', async () => {
  const events = [];
  class FailingLiteRtRec {
    constructor() { this._isLiteRtFallback = true; }
    start() {
      queueMicrotask(() => {
        this.onerror?.({ error: 'litert-failed', message: 'WASM OOM test' });
        this.onend?.();
      });
    }
    abort() {}
    stop() {}
  }
  const vc = createVoiceCastController({
    SpeechRecognitionCtor: null,
    FallbackSpeechRecognitionCtor: FailingLiteRtRec,
    preferFallback: true,
    onStatus: s => events.push({ status: s.status, reason: s.reason }),
  });
  vc.start();
  await new Promise(r => setTimeout(r, 20));
  const last = events.at(-1);
  assert.equal(last.status, 'error');
  assert.match(last.reason, /WASM OOM test/);
  vc.dispose();
});

test('LiteRT mic creates AudioContext after getUserMedia, recovers from InvalidStateError retry, and tags worker stages', async () => {
  const workerSrc = readFileSync(new URL('../v2/local-stt-worker.js', import.meta.url), 'utf8');
  for (const tag of ['[esm]', '[wasm]', '[vocab]', '[fetch]', '[download]', '[compile]']) {
    assert.ok(workerSrc.includes(tag), `worker should include stage tag ${tag}`);
  }
  // CacheStorage is checked before OPFS so iOS WKWebView OPFS InvalidStateError never blocks startup
  assert.ok(workerSrc.indexOf('cacheStorage.open(CACHE_NAME)') < workerSrc.indexOf('createSyncAccessHandle'));

  const order = [];
  let sourceAttempts = 0;
  let closedContexts = 0;
  const mockStt = {
    getStatus: () => ({ status: 'ready', progress: 1, label: '' }),
    async ensureReady() { return true; },
    async transcribe() { return { text: '', detectedLang: '' }; },
  };
  const mockWin = {
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          order.push('getUserMedia');
          const track = { readyState: 'live', stop() {} };
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      constructor() {
        order.push('AudioContext');
        this.state = 'running';
        this.sampleRate = 16000;
      }
      createMediaStreamSource() {
        sourceAttempts += 1;
        if (sourceAttempts === 1) {
          const e = new Error('Invalid state error');
          e.name = 'InvalidStateError';
          throw e;
        }
        return { disconnect() {} };
      }
      close() {
        closedContexts += 1;
        this.state = 'closed';
        return Promise.resolve();
      }
    },
  };

  const Rec = createLiteRtSpeechRecognition(mockStt, {
    windowRef: mockWin,
    attachCapture: () => ({ disconnect() {} }),
  });
  const rec = new Rec();
  let started = false;
  let errEvt = null;
  rec.onstart = () => { started = true; };
  rec.onerror = ev => { errEvt = ev; };
  rec.start();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(order[0], 'getUserMedia', 'getUserMedia must run before new AudioContext()');
  assert.equal(order[1], 'AudioContext');
  assert.equal(sourceAttempts, 2, 'should retry once after InvalidStateError');
  assert.equal(closedContexts, 1, 'failed first AudioContext must be closed cleanly');
  assert.equal(started, true);
  assert.equal(errEvt, null);
  rec.abort();
});

test('iOS WebKit audioSession "playback" switches to "play-and-record" before getUserMedia and SFX/BGM do not clobber it', async () => {
  const audioSession = { type: 'playback' };
  const origNav = globalThis.navigator;
  // Verify SoundEffects & BackgroundMusic never downgrade "play-and-record" back to "playback"
  const soundSrc = readFileSync(new URL('../v2/audio.js', import.meta.url), 'utf8');
  const bgmSrc = readFileSync(new URL('../v2/bgm.js', import.meta.url), 'utf8');
  assert.match(soundSrc, /curType !== "play-and-record"/);
  assert.match(bgmSrc, /curType !== "play-and-record"/);

  // Verify prepareMicAudioSession + restorePlaybackAudioSession helpers
  const prev = prepareMicAudioSession({ audioSession });
  assert.equal(prev, 'playback');
  assert.equal(audioSession.type, 'play-and-record');
  restorePlaybackAudioSession({ audioSession }, prev);
  assert.equal(audioSession.type, 'playback');

  // Simulate real iOS WebKit MediaDevices.cpp throwing InvalidStateError if audioSession.type === "playback"
  const mockStt = {
    getStatus: () => ({ status: 'ready', progress: 1, label: '' }),
    async ensureReady() { return true; },
    async transcribe() { return { text: '', detectedLang: '' }; },
  };
  let observedSessionAtGum = null;
  const mockWin = {
    navigator: {
      audioSession,
      mediaDevices: {
        async getUserMedia() {
          observedSessionAtGum = audioSession.type;
          if (audioSession.type !== 'play-and-record' && audioSession.type !== 'auto') {
            const e = new Error('AudioSession category is not compatible with audio capture.');
            e.name = 'InvalidStateError';
            throw e;
          }
          const track = { readyState: 'live', stop() {} };
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      constructor() { this.state = 'running'; this.sampleRate = 16000; }
      createMediaStreamSource() { return { disconnect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    },
  };

  const Rec = createLiteRtSpeechRecognition(mockStt, {
    windowRef: mockWin,
    attachCapture: () => ({ disconnect() {} }),
  });
  const rec = new Rec();
  let started = false;
  let errEvt = null;
  rec.onstart = () => { started = true; };
  rec.onerror = ev => { errEvt = ev; };
  rec.start();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(observedSessionAtGum, 'play-and-record');
  assert.equal(started, true);
  assert.equal(errEvt, null);
  assert.equal(audioSession.type, 'play-and-record');

  // Stopping mic restores previous playback session cleanly
  rec.abort();
  assert.equal(audioSession.type, 'playback');
  assert.equal(typeof SoundEffects, 'function');
  assert.equal(typeof BackgroundMusic, 'function');
  assert.equal(globalThis.navigator, origNav);
});

test('continuous LiteRT Voice Cast handles multiple back-to-back utterances, suppresses TTS during mic capture, and auto-resumes interrupted AudioContext', async () => {
  let captureCb = null;
  let resumeCalls = 0;
  let stateChangeFn = null;
  let transcribeCall = 0;
  const mockStt = {
    getStatus: () => ({ status: 'ready', progress: 1, label: '' }),
    async ensureReady() { return true; },
    async transcribe() {
      transcribeCall += 1;
      const phrases = ['启动自动扩展军势', '开启私有云界', '事件雷切'];
      return { text: phrases[(transcribeCall - 1) % phrases.length], detectedLang: 'yue' };
    },
  };
  let ctxInstance = null;
  const mockWin = {
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          const track = { readyState: 'live', stop() {}, addEventListener() {}, removeEventListener() {} };
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      constructor() {
        ctxInstance = this;
        this.state = 'running';
        this.sampleRate = 16000;
      }
      addEventListener(ev, fn) { if (ev === 'statechange') stateChangeFn = fn; }
      removeEventListener() {}
      resume() {
        resumeCalls += 1;
        this.state = 'running';
        return Promise.resolve();
      }
      createMediaStreamSource() { return { disconnect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    },
  };

  let ttsCalls = 0;
  const sfx = new SoundEffects({
    createContext: null,
    synthesis: { speak() { ttsCalls += 1; }, cancel() {}, getVoices: () => [] },
    Utterance: class { constructor(t) { this.text = t; } },
    storage: { getItem: () => null, setItem() {} },
  });

  const LiteRtRec = createLiteRtSpeechRecognition(mockStt, {
    windowRef: mockWin,
    vadAutoFlush: true,
    silenceMs: 30,
    attachCapture: (_ctx, _src, onPcm) => { captureCb = onPcm; return { disconnect() {} }; },
  });

  const commands = [];
  const vc = createVoiceCastController({
    SpeechRecognitionCtor: null,
    FallbackSpeechRecognitionCtor: LiteRtRec,
    preferFallback: true,
    lang: 'yue-Hant-HK',
    debounceMs: 0,
    onCommand: cmd => {
      commands.push(cmd);
      // Attempting speakAttack while LiteRT mic is active must NOT call window.speechSynthesis.speak()!
      sfx.speakAttack('影分身・彈性軍勢');
    },
  });

  vc.start();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(globalThis.__awsWarriorMicCaptureActive, true);

  // Utterance 1 on the SAME recognition instance
  const voice = new Float32Array(3200).fill(0.15);
  const silence = new Float32Array(1600);
  captureCb(voice);
  captureCb(silence);
  await new Promise(r => setTimeout(r, 60));

  // Simulate iOS AudioContext interruption between utterance 1 and 2
  ctxInstance.state = 'interrupted';
  stateChangeFn?.();
  assert.equal(resumeCalls, 1, 'interrupted AudioContext should auto-resume');

  // Utterance 2 & 3 on the EXACT SAME recognition instance (without toggling Voice Cast!)
  captureCb(voice);
  captureCb(silence);
  await new Promise(r => setTimeout(r, 60));
  captureCb(voice);
  captureCb(silence);
  await new Promise(r => setTimeout(r, 60));

  assert.equal(commands.length, 3, 'all 3 back-to-back utterances must fire commands');
  assert.deepEqual(commands.map(c => c.spells[0]), ['fireball', 'storm', 'lightning']);
  assert.equal(ttsCalls, 0, 'speechSynthesis.speak must be suppressed while LiteRT mic is active on iOS');

  vc.dispose();
  assert.equal(globalThis.__awsWarriorMicCaptureActive, false);
  // Once Voice Cast is turned off, speakAttack works normally again
  assert.equal(sfx.speakAttack('事件雷切'), true);
  assert.equal(ttsCalls, 1);
});

test('LiteRT VAD preserves 250ms pre-roll on soft speech and allows rapid 600ms repeat casting', async () => {
  let captureCb = null;
  const seenLengths = [];
  const mockStt = {
    getStatus: () => ({ status: 'ready', progress: 1, label: '' }),
    async ensureReady() { return true; },
    async transcribe(pcm) {
      seenLengths.push(pcm.length);
      return { text: '火球', detectedLang: 'yue' };
    },
  };
  const mockWin = {
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          const track = { readyState: 'live', stop() {}, addEventListener() {}, removeEventListener() {} };
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      constructor() { this.state = 'running'; this.sampleRate = 16000; }
      addEventListener() {}
      removeEventListener() {}
      createMediaStreamSource() { return { disconnect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    },
  };

  let fakeNow = 10000;
  const commands = [];
  const LiteRtRec = createLiteRtSpeechRecognition(mockStt, {
    windowRef: mockWin,
    vadAutoFlush: true,
    silenceMs: 30,
    attachCapture: (_ctx, _src, onPcm) => { captureCb = onPcm; return { disconnect() {} }; },
  });
  const vc = createVoiceCastController({
    SpeechRecognitionCtor: null,
    FallbackSpeechRecognitionCtor: LiteRtRec,
    preferFallback: true,
    lang: 'yue-Hant-HK',
    debounceMs: 2200, // default 2.2s should clamp to 600ms on LiteRT!
    now: () => fakeNow,
    onCommand: cmd => commands.push(cmd),
  });

  vc.start();
  await new Promise(r => setTimeout(r, 20));

  // Quiet opening consonant (pre-roll) + soft voice (0.0035 RMS, below old 0.005 threshold!)
  const preConsonant = new Float32Array(1600).fill(0.0015);
  const softVoice = new Float32Array(2000).fill(0.0035);
  const silence = new Float32Array(1600);
  captureCb(preConsonant);
  captureCb(softVoice);
  captureCb(silence);
  await new Promise(r => setTimeout(r, 55));

  // Only 700ms later (well below old 2200ms debounce!): same spell should fire immediately!
  fakeNow += 700;
  captureCb(softVoice);
  captureCb(silence);
  await new Promise(r => setTimeout(r, 55));

  assert.equal(commands.length, 2, 'soft repeat spell 700ms later should fire without waiting 2.2s');
  assert.ok(seenLengths[0] >= 3600, `pre-roll should be prepended (got ${seenLengths[0]} samples)`);
  vc.dispose();
});

test('matchVoiceCommand handles empirical Cantonese SenseVoiceSmall Simplified homophones across all 28 arts without collisions', () => {
  const cases = [
    ['事件雷设。', { tool: 'cast_cloud_art', spells: ['lightning'] }],
    ['无量储存。', { tool: 'cast_cloud_art', spells: ['frost'] }], // must NOT collide with SageMaker Infinite Void!
    ['结介术师有云界。', { tool: 'cast_cloud_art', spells: ['storm'] }],
    ['次天蝠七玄幻神盾天穹。', { tool: 'cast_anime_art', artId: 'shield-rho-aegis' }],
    ['发动千引容器万解。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball'] }],
    ['神罗负在天精。', { tool: 'cast_cloud_art', spells: ['fireball', 'storm'] }],
    ['鹿眼审计追踪阵。', { tool: 'cast_anime_art', artId: 'cloudtrail-audit-matrix' }],
    ['冰河绝域千年疯存。', { tool: 'cast_anime_art', artId: 'glacier-deep-archive' }],
    ['发动天照社轮眼。', { tool: 'cast_cloud_art', spells: ['frost', 'storm'] }],
    ['沿呼吸边缘逊闪。', { tool: 'cast_cloud_art', spells: ['lightning', 'shockwave'] }],
    ['盐呼吸边缘逊闪。', { tool: 'cast_cloud_art', spells: ['lightning', 'shockwave'] }],
    ['边缘信闪。', { tool: 'cast_cloud_art', spells: ['lightning', 'shockwave'] }],
    ['水呼吸无限串流站。', { tool: 'cast_anime_art', artId: 'kinesis-stream-slash' }],
    ['发动无限战制战雨。', { tool: 'cast_anime_art', artId: 'sqs-unlimited-queue' }],
    ['无限战制处列连蛋。', { tool: 'cast_anime_art', artId: 'sqs-unlimited-queue' }],
    ['处烈炼蛋。', { tool: 'cast_anime_art', artId: 'sqs-unlimited-queue' }],
    ['王之宝付金若锁链。', { tool: 'cast_anime_art', artId: 'kms-golden-chains' }],
    ['衰座能芙容器魔神。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost'] }],
    ['需座能孚。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost'] }],
    ['月牙天充威胁断罪。', { tool: 'cast_anime_art', artId: 'guardduty-threat-nova' }],
    ['发动时空回扫快照。', { tool: 'cast_cloud_art', spells: ['fireball', 'frost', 'storm'] }],
    ['天外振星机岩星韵。', { tool: 'cast_cloud_art', spells: ['lightning', 'storm', 'shockwave'] }],
    ['机癌陨食。', { tool: 'cast_cloud_art', spells: ['lightning', 'storm', 'shockwave'] }],
    ['魔冠光泽光签专线。', { tool: 'cast_anime_art', artId: 'direct-connect-laser' }],
    ['细弱圣利发动极光圣焰。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'storm'] }],
    ['虚色词发动毫秒爆裂。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'storm', 'shockwave'] }],
    ['伏摸御除子。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'shockwave'] }],
    ['无量空处传之星图。', { tool: 'cast_cloud_art', spells: ['fireball', 'frost', 'storm', 'shockwave'] }],
    ['地名超大规模搭警。', { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'storm', 'shockwave'] }],
  ];
  for (const [transcript, expected] of cases) {
    assert.deepEqual(matchVoiceCommand(transcript, 'yue-Hant-HK'), expected, `failed for "${transcript}"`);
  }
});

test('Voice Cast prevents focus steal without blur() limbo, uses capture-phase window keys + IME fallback, keeps voice HUD interactive in cinematics, and suppresses TTS in both engines', () => {
  const mainSrc = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const cssSrc = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');
  // #voice-cast-btn must prevent focus steal via mousedown/pointerdown and never call destructive btn.blur() before canvas.focus()
  assert.match(mainSrc, /this\._preventFocusSteal\?\.\(btn\);/);
  assert.match(mainSrc, /this\.voiceCast\.toggle\(\);\s*this\._ensureCanvasKeyboardFocus\?\.\(\{ force: true \}\);/);
  assert.doesNotMatch(mainSrc, /active\.blur\?\.\(\);\s*\}\s*catch\s*\{\}\s*\}\s*try\s*\{\s*this\.renderer\?\.domElement\?\.focus/);
  // Must map WASD/Arrow/Shift by event.code/key/keyCode + Chinese IME fallback directly
  assert.match(mainSrc, /_resolveMoveKey\(event\)/);
  assert.match(mainSrc, /code === "KeyW" \|\| code === "ArrowUp"/);
  assert.match(mainSrc, /kc === 87 \|\| kc === 38/);
  assert.match(mainSrc, /key === "田" \|\| key === "ㄊ"/);
  assert.match(mainSrc, /this\._keys\[moveKey\] = true;/);
  assert.match(mainSrc, /this\._keys\[moveKey\] = false;/);
  // Must listen on window in CAPTURE phase (deduped via WeakSet) and avoid async iOS focus churn
  assert.match(mainSrc, /window\.addEventListener\("keydown", e => this\._onKeyDown\(e\), true\)/);
  assert.match(mainSrc, /window\.addEventListener\("keyup", e => this\._onKeyUp\(e\), true\)/);
  assert.match(mainSrc, /if \(!force && !stuckOnControl && isIosDevice\(\)\) return;/);
  assert.match(mainSrc, /if \(info\?\.status === "listening"\)\s*\{\s*this\._ensureCanvasKeyboardFocus\?\.\(\);/);
  assert.match(mainSrc, /if \(!cinematic\) this\._ensureCanvasKeyboardFocus\?\.\(\);/);
  // Voice-triggered block must auto-release so guard.active cannot stick
  assert.match(mainSrc, /this\._voiceBlockTimer = setTimeout/);
  // #voice-cast-btn and #voice-cast-pill must NOT be set to pointer-events: none during magic-cinematic
  assert.doesNotMatch(cssSrc, /body\.magic-cinematic #voice-cast-btn[^}]*pointer-events:\s*none/);
  assert.match(cssSrc, /body\.magic-cinematic #voice-cast-btn,\s*body\.magic-cinematic #voice-cast-pill\s*\{\s*opacity:\s*0\.72;\s*\}/);

  // Browser Web Speech Voice Cast must ALSO suppress SoundEffects.speakAttack() so AVSpeechSynthesizer
  // never hijacks iOS AVAudioSession during Browser Web Speech either!
  let spokenCount = 0;
  const sfx = new SoundEffects({
    storage: null,
    synthesis: {
      speak: () => { spokenCount += 1; },
      cancel: () => {},
      getVoices: () => [{ lang: 'zh-HK', name: 'Sinji', voiceURI: 'sinji', localService: true }],
    },
    Utterance: class { constructor(t) { this.text = t; } },
  });
  class NativeSpeechRec {
    start() { this.onstart?.(); }
    abort() {}
    stop() {}
  }
  const vc = createVoiceCastController({
    SpeechRecognitionCtor: NativeSpeechRec,
    preferFallback: false,
  });
  try {
    assert.equal(sfx.speakAttack('事件雷切'), true);
    assert.equal(spokenCount, 1);
    vc.start();
    assert.equal(globalThis.__awsWarriorVoiceCastActive, true);
    assert.equal(sfx.speakAttack('影分身・彈性軍勢'), false);
    assert.equal(spokenCount, 1);
    vc.pause('voice-task');
    assert.equal(globalThis.__awsWarriorVoiceCastActive, false);
    assert.equal(sfx.speakAttack('影分身・彈性軍勢'), true);
    assert.equal(spokenCount, 2);
    vc.resume('voice-task');
    assert.equal(globalThis.__awsWarriorVoiceCastActive, true);
    assert.equal(sfx.speakAttack('跨區復甦'), false);
    vc.stop();
    assert.equal(globalThis.__awsWarriorVoiceCastActive, false);
    assert.equal(sfx.speakAttack('事件雷切'), true);
    assert.equal(spokenCount, 3);
  } finally {
    vc.dispose();
    globalThis.__awsWarriorVoiceCastActive = false;
  }
});

test('Settings Speech Recognition preference lets Windows 11 switch between Browser Web Speech and On-Device LiteRT.js live', async () => {
  const store = new Map();
  const mockStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  const win11Chrome = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36' };
  const iosChrome = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1' };

  assert.equal(readSttEnginePreference(mockStorage), 'auto');
  assert.equal(shouldPreferLiteRtStt({ mode: 'auto', hasNativeSpeech: true, nav: win11Chrome, canLiteRt: true }), false);
  assert.equal(shouldPreferLiteRtStt({ mode: 'auto', hasNativeSpeech: true, nav: iosChrome, canLiteRt: true }), true);
  assert.equal(shouldPreferLiteRtStt({ mode: 'litert', hasNativeSpeech: true, nav: win11Chrome, canLiteRt: true }), true);
  assert.equal(shouldPreferLiteRtStt({ mode: 'browser', hasNativeSpeech: true, nav: win11Chrome, canLiteRt: true }), false);
  assert.equal(shouldPreferLiteRtStt({ mode: 'litert', hasNativeSpeech: true, nav: win11Chrome, canLiteRt: false }), false);

  assert.equal(saveSttEnginePreference('litert', mockStorage), 'litert');
  assert.equal(store.get(STT_ENGINE_STORAGE_KEY), 'litert');
  assert.equal(readSttEnginePreference(mockStorage), 'litert');
  assert.equal(saveSttEnginePreference('invalid-value', mockStorage), 'auto');

  // Live switching on active Voice Cast controller without reload
  let nativeStarts = 0;
  let litertStarts = 0;
  let lastLitertRec = null;
  class NativeRec {
    start() { nativeStarts += 1; this.onstart?.(); }
    abort() {}
    stop() {}
  }
  class LiteRtRec {
    constructor() { this._isLiteRtFallback = true; lastLitertRec = this; }
    start() { litertStarts += 1; this.onstart?.(); }
    abort() {}
    stop() {}
  }
  const vc = createVoiceCastController({
    SpeechRecognitionCtor: NativeRec,
    FallbackSpeechRecognitionCtor: LiteRtRec,
    preferFallback: false,
  });
  vc.start();
  assert.equal(vc.isUsingFallback(), false);
  assert.equal(nativeStarts, 1);

  // Switch Windows 11 user to On-Device LiteRT.js in Settings
  vc.setPreferFallback(true);
  assert.equal(vc.isUsingFallback(), true);
  assert.equal(litertStarts, 1);

  // Changing language in LiteRT mode must update rec.lang IN PLACE without restarting getUserMedia!
  vc.setLang('en-US');
  assert.equal(lastLitertRec.lang, 'en-US');
  assert.equal(litertStarts, 1, 'LiteRT setLang must not tear down / restart active mic capture');

  // Switch back to Browser Built-in
  vc.setPreferFallback(false);
  assert.equal(vc.isUsingFallback(), false);
  assert.equal(nativeStarts, 2);
  vc.dispose();

  // Verify Settings dialog defers live mic switch until close and never blurs/focuses inert canvas inside <select> onchange
  const mainSrc = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /deferVoiceRestart:\s*Boolean\(settingsDialog\?\.open\)/);
  assert.match(mainSrc, /this\._flushDeferredVoiceSettings\?\.\(\);\s*this\._restoreKeyboardAfterOverlay\?\.\(\);/);
  assert.match(mainSrc, /id = "kbd-focus-nudge"/);
  assert.doesNotMatch(mainSrc, /sttEngineSelect\.blur\?\.\(\)/);
  assert.doesNotMatch(mainSrc, /cameraViewSelect\.blur\?\.\(\)/);
  assert.doesNotMatch(mainSrc, /voiceSelect\.blur\?\.\(\)/);
  assert.doesNotMatch(mainSrc, /quality\.blur\?\.\(\)/);

  // Verify Voice Practice on Windows 11 honors localStorage stt-engine="litert"
  store.set(STT_ENGINE_STORAGE_KEY, 'litert');
  const elements = new Map();
  const makeEl = () => ({
    textContent: '', disabled: false, hidden: false, style: { setProperty() {} },
    addEventListener() {}, setAttribute() {}, replaceChildren() {}, appendChild() {},
  });
  const docRef = {
    createElement: makeEl,
    querySelector: () => makeEl(),
    getElementById: id => {
      if (!elements.has(id)) elements.set(id, makeEl());
      return elements.get(id);
    },
  };
  let practiceLiteRtStarted = false;
  class PracticeLiteRtRec {
    constructor() { this._isLiteRtFallback = true; }
    start() { practiceLiteRtStarted = true; this.onaudiostart?.(); }
    stop() { this.onend?.(); }
    abort() {}
  }
  const vp = bindMobileVoicePractice({
    documentRef: docRef,
    windowRef: {
      location: { hash: '', pathname: '/game-v2.html' },
      navigator: win11Chrome,
      localStorage: mockStorage,
      sessionStorage: mockStorage,
      history: { replaceState() {} },
      addEventListener() {},
      setTimeout,
      clearTimeout,
    },
    autoConnect: false,
    SpeechRecognitionClass: NativeRec,
    FallbackSpeechRecognitionClass: PracticeLiteRtRec,
    localStt: { getStatus: () => ({ status: 'ready', progress: 1, label: '' }), onStatusChange: () => () => {} },
  });
  vp.setSession({
    id: 'win11-s1', status: 'ready', mode: 'graded_read_aloud',
    readingTexts: { 'en-US': 'Amazon S3 stores objects.' },
    languages: [{ id: 'en-US', label: 'English', speechLocale: 'en-US' }],
    defaultLanguage: 'en-US', language: 'en-US', attempts: 0, maxAttempts: 6,
  });
  vp.speak();
  assert.equal(practiceLiteRtStarted, true, 'Windows 11 Voice Practice should use LiteRT when selected in Settings');
  vp.suspend();

  // Verify Settings HTML and all 3 locales include the Speech Recognition controls
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /id="stt-engine"/);
  assert.match(html, /id="settings-stt-status"/);
  for (const loc of ['en.json', 'zh-HK.json', 'zh-CN.json']) {
    const json = JSON.parse(readFileSync(new URL(`../v2/locales/${loc}`, import.meta.url), 'utf8'));
    for (const key of ['settings.sttEngine', 'settings.sttAuto', 'settings.sttBrowser', 'settings.sttLiteRt']) {
      assert.ok(json[key], `${loc} missing ${key}`);
    }
  }
});

test('iOS memory leak & backlog prevention: 4096-sample worklet batching, dropStale coalescing, reusable worker buffers, bounded results, and short click rejection', async () => {
  const sttSrc = readFileSync(new URL('../v2/local-stt.js', import.meta.url), 'utf8');
  const workerSrc = readFileSync(new URL('../v2/local-stt-worker.js', import.meta.url), 'utf8');
  // 4096-sample batching + zero-copy Transferable in AudioWorklet (32x fewer IPC messages/allocs)
  assert.match(sttSrc, /new Float32Array\(4096\)/);
  assert.match(sttSrc, /this\.port\.postMessage\(out, \[out\.buffer\]\)/);
  // Worker frees 231 MB modelBytes after compile, reuses scratch buffers, and evicts stale queued Voice Cast jobs
  assert.match(workerSrc, /modelBytes = null;/);
  assert.match(workerSrc, /reusableSpeechBuf/);
  assert.match(workerSrc, /if \(dropStale && queue\.length > 0\)/);

  // Verify continuous Voice Cast passes dropStale: true, ignores sub-100ms click pops, and keeps _results bounded to length 1
  let captureCb = null;
  const calls = [];
  const mockStt = {
    getStatus: () => ({ status: 'ready', progress: 1, label: '' }),
    async ensureReady() { return true; },
    async transcribe(pcm, lang, opts) {
      calls.push({ len: pcm.length, lang, dropStale: Boolean(opts?.dropStale) });
      return { text: '火球', detectedLang: 'yue' };
    },
  };
  const mockWin = {
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          const track = { readyState: 'live', stop() {}, addEventListener() {}, removeEventListener() {} };
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      constructor() { this.state = 'running'; this.sampleRate = 16000; }
      addEventListener() {}
      removeEventListener() {}
      createMediaStreamSource() { return { disconnect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    },
  };
  const LiteRtRec = createLiteRtSpeechRecognition(mockStt, {
    windowRef: mockWin,
    vadAutoFlush: true,
    silenceMs: 25,
    attachCapture: (_ctx, _src, onPcm) => { captureCb = onPcm; return { disconnect() {} }; },
  });
  const rec = new LiteRtRec();
  rec.continuous = true;
  const emittedSizes = [];
  rec.onresult = ev => emittedSizes.push(ev.results.length);
  rec.start();
  await new Promise(r => setTimeout(r, 15));

  // 1. Short 50ms click pop (800 samples < 1600 minSpeech) should be ignored without calling worker!
  captureCb(new Float32Array(800).fill(0.2));
  captureCb(new Float32Array(1600));
  await new Promise(r => setTimeout(r, 45));
  assert.equal(calls.length, 0, 'short click burst should not waste LiteRT WASM inference');

  // 2. Two real utterances should pass dropStale=true and keep emitted results bounded to length 1
  for (let i = 0; i < 2; i++) {
    captureCb(new Float32Array(2400).fill(0.15));
    captureCb(new Float32Array(1600));
    await new Promise(r => setTimeout(r, 45));
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].dropStale, true);
  assert.deepEqual(emittedSizes, [1, 1], 'continuous results array must stay bounded at length 1');
  rec.abort();
});

test('createLocalSttManager single-flight main-thread queue drops stale Voice Cast jobs while preserving full FIFO for Voice Practice', async () => {
  const dispatched = [];
  const pendingReplies = [];
  class ControlledWorker {
    constructor() { this.listeners = new Map(); }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    emit(type, data) {
      for (const fn of this.listeners.get(type) || []) fn({ data });
    }
    postMessage(msg) {
      if (msg.type === 'init') {
        queueMicrotask(() => this.emit('message', { type: 'init-result', id: msg.id, ok: true }));
      } else if (msg.type === 'transcribe') {
        dispatched.push({ id: msg.id, lang: msg.lang });
        pendingReplies.push(() => this.emit('message', {
          type: 'transcribe-result',
          id: msg.id,
          ok: true,
          text: `run-${msg.lang}`,
          detectedLang: msg.lang,
        }));
      }
    }
    terminate() {}
  }

  const stt = createLocalSttManager({ WorkerCtor: ControlledWorker });
  await stt.ensureReady();
  const pcm = new Float32Array(2000).fill(0.1);

  // Fire 5 Voice Cast (dropStale: true) jobs while #1 is in flight: #2/#3/#4 must be dropped BEFORE postMessage!
  const p1 = stt.transcribe(pcm, 's1', { dropStale: true });
  const p2 = stt.transcribe(pcm, 's2', { dropStale: true });
  const p3 = stt.transcribe(pcm, 's3', { dropStale: true });
  const p4 = stt.transcribe(pcm, 's4', { dropStale: true });
  const p5 = stt.transcribe(pcm, 's5', { dropStale: true });
  await new Promise(r => setTimeout(r, 10));

  assert.equal(dispatched.length, 1, 'only 1 job should be in flight to the worker');
  assert.deepEqual(await p2, { text: '', detectedLang: '', dropped: true });
  assert.deepEqual(await p3, { text: '', detectedLang: '', dropped: true });
  assert.deepEqual(await p4, { text: '', detectedLang: '', dropped: true });

  // Finish #1 -> should immediately dispatch #5 (the latest!)
  pendingReplies.shift()();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(dispatched.map(d => d.lang), ['s1', 's5']);
  pendingReplies.shift()();
  const [r1, r5] = await Promise.all([p1, p5]);
  assert.equal(r1.text, 'run-s1');
  assert.equal(r5.text, 'run-s5');

  // Fire 3 Voice Practice (dropStale: false) jobs -> ALL 3 must execute in strict FIFO order!
  dispatched.length = 0;
  const f1 = stt.transcribe(pcm, 'vp1', { dropStale: false });
  const f2 = stt.transcribe(pcm, 'vp2', { dropStale: false });
  const f3 = stt.transcribe(pcm, 'vp3', { dropStale: false });
  await new Promise(r => setTimeout(r, 10));
  while (pendingReplies.length) {
    pendingReplies.shift()();
    await new Promise(r => setTimeout(r, 5));
  }
  const vpRes = await Promise.all([f1, f2, f3]);
  assert.deepEqual(vpRes.map(r => r.text), ['run-vp1', 'run-vp2', 'run-vp3']);
  assert.deepEqual(dispatched.map(d => d.lang), ['vp1', 'vp2', 'vp3']);
  stt.dispose();
});
