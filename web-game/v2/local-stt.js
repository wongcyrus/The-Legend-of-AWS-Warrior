export const LOCAL_STT_WORKER_VERSION = "20261230-166";

export const STT_ENGINE_STORAGE_KEY = "aws-warrior:v2:stt-engine";
export const STT_ENGINE_MODES = Object.freeze(["auto", "browser", "litert"]);

export function readSttEnginePreference(storage = undefined) {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    const raw = String(store?.getItem?.(STT_ENGINE_STORAGE_KEY) || "").trim().toLowerCase();
    return STT_ENGINE_MODES.includes(raw) ? raw : "auto";
  } catch {
    return "auto";
  }
}

export function saveSttEnginePreference(mode, storage = undefined) {
  const clean = String(mode || "").trim().toLowerCase();
  const next = STT_ENGINE_MODES.includes(clean) ? clean : "auto";
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    store?.setItem?.(STT_ENGINE_STORAGE_KEY, next);
  } catch {}
  return next;
}

export function shouldPreferLiteRtStt({
  mode = "auto",
  hasNativeSpeech = false,
  nav = globalThis.navigator,
  canLiteRt = false,
} = {}) {
  if (!canLiteRt) return false;
  const clean = String(mode || "auto").trim().toLowerCase();
  if (clean === "litert") return true;
  if (clean === "browser") return !hasNativeSpeech;
  return !hasNativeSpeech || isIosNonSafariBrowser(nav);
}

export const SENSEVOICE_MODEL = Object.freeze({
  id: "litert-community/SenseVoiceSmall",
  revision: "17eeff4365b003a518bf8a7ba0302af14a712de6",
  file: "sensevoice_small_10s_i8.tflite",
  bytes: 241908976,
});

export function isIosDevice(nav = globalThis.navigator) {
  try {
    const ua = String(nav?.userAgent || "");
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    if (/Macintosh/i.test(ua) && Number(nav?.maxTouchPoints) > 1) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Detects third-party iOS/iPadOS browsers (Chrome CriOS, Firefox FxiOS, Edge EdgiOS, Opera OPiOS)
 * running inside Apple WKWebView where window.webkitSpeechRecognition is exposed but fails
 * immediately with `service-not-allowed`, whereas navigator.mediaDevices.getUserMedia works.
 */
export function isIosNonSafariBrowser(nav = globalThis.navigator) {
  try {
    const ua = String(nav?.userAgent || "");
    if (/CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//i.test(ua)) return true;
    if (isIosDevice(nav) && !/Safari\//i.test(ua)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Normalizes Cantonese locale tags for native browser SpeechRecognition.
 * Apple WebKit (iOS/iPadOS/macOS Safari) expects `zh-HK` (as used by Voice Practice),
 * whereas Google Chrome Desktop/Android supports `yue-Hant-HK`.
 */
export function normalizeNativeSpeechLang(lang, nav = globalThis.navigator) {
  const clean = String(lang || "en-US").trim();
  const ua = String(nav?.userAgent || "");
  const isWebKit = isIosDevice(nav) || (/Safari\//i.test(ua) && !/Chrome\/|Chromium\/|Android/i.test(ua));
  if (isWebKit && /^yue(?:-|$)/i.test(clean)) {
    return "zh-HK";
  }
  return clean;
}

export function mapLangToSenseVoiceId(lang) {
  const s = String(lang || "").trim().toLowerCase();
  if (!s || s === "auto") return 0;
  if (s.startsWith("yue") || s === "zh-hk" || s.includes("hant") || s === "cantonese") return 7;
  if (s.startsWith("zh") || s === "mandarin") return 3;
  if (s.startsWith("en")) return 4;
  if (s.startsWith("ja")) return 11;
  if (s.startsWith("ko")) return 12;
  return 0;
}

export function decodeSenseVoiceText(raw) {
  const str = String(raw || "").replace(/▁/g, " ");
  const tagMatch = str.match(/<\|([a-z]{2,3})\|>/i);
  const detectedLang = tagMatch ? tagMatch[1].toLowerCase() : "";
  const text = str.replace(/<\|[^|]*\|>/g, "").replace(/\s+/g, " ").trim();
  return { text, detectedLang };
}

export function downsamplePcmTo16k(buffer, inputSampleRate = 48000, targetSampleRate = 16000) {
  if (!buffer || buffer.length === 0) return new Float32Array(0);
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0 || inputSampleRate === targetSampleRate) {
    return new Float32Array(buffer);
  }
  const ratio = inputSampleRate / targetSampleRate;
  const targetLength = Math.max(1, Math.round(buffer.length / ratio));
  const out = new Float32Array(targetLength);
  for (let i = 0; i < targetLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(buffer.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += buffer[j];
    out[i] = sum / (end - start);
  }
  return out;
}

// Batch 4096 input samples (~85 ms at 48 kHz) inside the AudioWorklet thread and transfer
// zero-copy ArrayBuffers (~11.7 msgs/s instead of 375 msgs/s) to prevent iOS WebKit
// MessagePort & TypedArray GC pressure over multi-minute play sessions.
const WORKLET_CODE = `
class AwsWarriorPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(4096);
    this._offset = 0;
  }
  process(inputs) {
    const ch = inputs && inputs[0] && inputs[0][0];
    if (!ch || !ch.length) return true;
    let srcOff = 0;
    while (srcOff < ch.length) {
      const take = Math.min(ch.length - srcOff, this._buf.length - this._offset);
      this._buf.set(ch.subarray(srcOff, srcOff + take), this._offset);
      this._offset += take;
      srcOff += take;
      if (this._offset >= this._buf.length) {
        const out = this._buf;
        this._buf = new Float32Array(4096);
        this._offset = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor("aws-warrior-pcm-processor", AwsWarriorPcmProcessor);
`;

const workletReadyMap = new WeakMap();

function ensureWorkletLoaded(audioCtx) {
  let p = workletReadyMap.get(audioCtx);
  if (!p) {
    p = (async () => {
      const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      try {
        await audioCtx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    workletReadyMap.set(audioCtx, p);
  }
  return p;
}

/**
 * Attaches an off-thread AudioWorklet PCM tap (downsampling to 16 kHz) with
 * automatic fallback to ScriptProcessorNode if AudioWorklet is unavailable.
 */
export function attachPcmCapture(audioCtx, sourceNode, onPcm16k) {
  let closed = false;
  const muteNode = typeof audioCtx?.createGain === "function" ? audioCtx.createGain() : null;
  if (muteNode) muteNode.gain.value = 0;

  // Keep strong references on the returned handle so WebKit GC cannot collect live audio nodes.
  const handle = {
    workletNode: null,
    scriptNode: null,
    muteNode,
    disconnect() {
      closed = true;
      try {
        if (handle.workletNode) {
          sourceNode.disconnect(handle.workletNode);
          handle.workletNode.disconnect();
          handle.workletNode.port.onmessage = null;
          handle.workletNode = null;
        }
      } catch {}
      try {
        if (handle.scriptNode) {
          sourceNode.disconnect(handle.scriptNode);
          handle.scriptNode.disconnect();
          handle.scriptNode.onaudioprocess = null;
          handle.scriptNode = null;
        }
      } catch {}
      try {
        handle.muteNode?.disconnect();
        handle.muteNode = null;
      } catch {}
    },
  };

  const attachScriptFallback = () => {
    if (closed || handle.scriptNode || typeof audioCtx?.createScriptProcessor !== "function") return false;
    try {
      const node = audioCtx.createScriptProcessor(4096, 1, 1);
      handle.scriptNode = node;
      node.onaudioprocess = ev => {
        if (closed) return;
        const raw = ev?.inputBuffer?.getChannelData?.(0);
        if (!raw || !raw.length) return;
        onPcm16k(downsamplePcmTo16k(raw, audioCtx.sampleRate || 48000, 16000));
      };
      sourceNode.connect(node);
      if (muteNode) {
        node.connect(muteNode);
        muteNode.connect(audioCtx.destination);
      } else {
        node.connect(audioCtx.destination);
      }
      return true;
    } catch {
      return false;
    }
  };

  if (
    typeof AudioWorkletNode !== "undefined" &&
    audioCtx?.audioWorklet &&
    typeof audioCtx.audioWorklet.addModule === "function" &&
    typeof URL !== "undefined" &&
    typeof Blob !== "undefined"
  ) {
    ensureWorkletLoaded(audioCtx)
      .then(() => {
        if (closed) return;
        try {
          const node = new AudioWorkletNode(audioCtx, "aws-warrior-pcm-processor");
          handle.workletNode = node;
          node.port.onmessage = ev => {
            if (closed) return;
            const raw = ev?.data;
            if (!raw || !raw.length) return;
            onPcm16k(downsamplePcmTo16k(raw, audioCtx.sampleRate || 48000, 16000));
          };
          sourceNode.connect(node);
          if (muteNode) {
            node.connect(muteNode);
            muteNode.connect(audioCtx.destination);
          } else {
            node.connect(audioCtx.destination);
          }
        } catch {
          attachScriptFallback();
        }
      })
      .catch(() => {
        workletReadyMap.delete(audioCtx);
        attachScriptFallback();
      });
  } else {
    attachScriptFallback();
  }

  return handle;
}

/**
 * Switches Apple WebKit's navigator.audioSession.type to "play-and-record" before
 * microphone capture. In iOS/iPadOS WebKit (Safari & Chrome WKWebView), calling
 * getUserMedia({ audio: true }) while audioSession.type === "playback" (set by
 * game SFX/BGM unlock) throws InvalidStateError: "AudioSession category is not
 * compatible with audio capture."
 */
export function prepareMicAudioSession(nav = globalThis.navigator) {
  try {
    const session = nav?.audioSession;
    if (!session) return null;
    const prev = session.type;
    if (prev !== "play-and-record") {
      try {
        session.type = "play-and-record";
      } catch {
        try { session.type = "auto"; } catch {}
      }
    }
    return prev;
  } catch {
    return null;
  }
}

export function restorePlaybackAudioSession(nav = globalThis.navigator, prevType = "auto") {
  try {
    const session = nav?.audioSession;
    if (!session) return;
    if (session.type === "play-and-record") {
      session.type = prevType && prevType !== "play-and-record" ? prevType : "auto";
    }
  } catch {}
}

let activeMicSessionCount = 0;

export function canUseLiteRtMicFallback(win = globalThis.window) {
  const nav = win?.navigator || globalThis.navigator;
  const hasMic = Boolean(nav?.mediaDevices && typeof nav.mediaDevices.getUserMedia === "function");
  const hasAudio = Boolean(win?.AudioContext || win?.webkitAudioContext || globalThis.AudioContext || globalThis.webkitAudioContext);
  const hasWorker = typeof (win?.Worker || globalThis.Worker) === "function";
  return Boolean(hasMic && hasAudio && hasWorker);
}

/**
 * Manages the on-device LiteRT.js SenseVoiceSmall classic Web Worker lifecycle.
 * Lazy-loaded: spawns nothing and downloads 0 bytes until ensureReady() / transcribe() is called.
 */
export function createLocalSttManager({
  WorkerCtor = undefined,
  workerUrl = undefined,
  onStatus = null,
} = {}) {
  let status = "idle"; // "idle" | "loading" | "ready" | "transcribing" | "error"
  let progress = 0;
  let label = "";
  let worker = null;
  let initPromise = null;
  let reqSeq = 1;
  let initPending = null;
  let inFlightId = null;
  const queuedJobs = [];
  const pending = new Map();
  const listeners = new Set();
  let disposed = false;

  if (typeof onStatus === "function") listeners.add(onStatus);

  function getStatus() {
    return { status, progress, label };
  }

  function emit(nextStatus, nextProgress = progress, nextLabel = label) {
    status = nextStatus;
    progress = Math.max(0, Math.min(1, Number(nextProgress) || 0));
    label = String(nextLabel || "");
    const snap = getStatus();
    for (const fn of listeners) {
      try { fn(snap); } catch {}
    }
  }

  function onStatusChange(fn) {
    if (typeof fn !== "function") return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function rejectAll(msg) {
    const err = new Error(msg || "LiteRT STT worker closed");
    inFlightId = null;
    if (initPending) {
      const p = initPending;
      initPending = null;
      p.reject(err);
    }
    while (queuedJobs.length > 0) {
      const q = queuedJobs.shift();
      q.copy = null;
      q.reject(err);
    }
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  }

  function dispatchNext() {
    if (disposed || !worker || inFlightId !== null || queuedJobs.length === 0) return;
    const job = queuedJobs.shift();
    const buf = job.copy.buffer;
    job.copy = null;
    inFlightId = job.id;
    pending.set(job.id, { resolve: job.resolve, reject: job.reject });
    emit("transcribing", 1, "Transcribing on-device…");
    try {
      worker.postMessage({
        type: "transcribe",
        id: job.id,
        lang: job.lang,
        dropStale: job.dropStale,
        pcmBuffer: buf,
      }, [buf]);
    } catch {
      worker.postMessage({
        type: "transcribe",
        id: job.id,
        lang: job.lang,
        dropStale: job.dropStale,
        pcmBuffer: buf,
      });
    }
  }

  function spawnWorker() {
    if (worker) return worker;
    const ResolvedWorker = WorkerCtor !== undefined
      ? WorkerCtor
      : (typeof globalThis.Worker === "function" ? globalThis.Worker : null);
    if (typeof ResolvedWorker !== "function") {
      throw new Error("Web Worker is unavailable in this browser");
    }
    const url = workerUrl || new URL(`./local-stt-worker.js?v=${LOCAL_STT_WORKER_VERSION}`, import.meta.url);
    const w = new ResolvedWorker(url);
    w.addEventListener?.("message", event => {
      const msg = event?.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "progress") {
        emit("loading", msg.progress, msg.label || "");
        return;
      }
      if (msg.type === "init-result" && initPending && msg.id === initPending.id) {
        const p = initPending;
        initPending = null;
        if (msg.ok) {
          emit("ready", 1, "");
          p.resolve(true);
        } else {
          emit("error", 0, msg.error || "LiteRT STT load failed");
          p.reject(new Error(msg.error || "LiteRT STT load failed"));
        }
        return;
      }
      if (msg.type === "transcribe-result" && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.id === inFlightId) inFlightId = null;
        if (msg.ok) {
          p.resolve({
            text: String(msg.text || ""),
            detectedLang: String(msg.detectedLang || ""),
            dropped: Boolean(msg.dropped),
          });
        } else {
          p.reject(new Error(msg.error || "Transcription failed"));
        }
        dispatchNext();
        if (inFlightId === null && queuedJobs.length === 0 && pending.size === 0 && status === "transcribing") {
          emit("ready", 1, "");
        }
      }
    });
    w.addEventListener?.("error", event => {
      const detail = String(event?.message || event?.error?.message || "LiteRT STT worker error");
      emit("error", 0, detail);
      rejectAll(detail);
      worker = null;
      initPromise = null;
    });
    worker = w;
    return w;
  }

  async function ensureReady() {
    if (disposed) throw new Error("LiteRT STT disposed");
    if (worker && (status === "ready" || status === "transcribing")) return true;
    if (initPromise) return initPromise;

    emit("loading", 0.02, "Starting LiteRT speech engine…");
    initPromise = (async () => {
      const w = spawnWorker();
      const id = reqSeq++;
      await new Promise((resolve, reject) => {
        initPending = { id, resolve, reject };
        w.postMessage({ type: "init", id });
      });
      return true;
    })();

    try {
      return await initPromise;
    } catch (err) {
      initPromise = null;
      throw err;
    }
  }

  async function transcribe(pcmFloat32, lang = "auto", { dropStale = false } = {}) {
    if (disposed) return { text: "", detectedLang: "" };
    if (!pcmFloat32 || pcmFloat32.length < 1600) return { text: "", detectedLang: "" };
    await ensureReady();
    if (!worker || disposed) return { text: "", detectedLang: "" };
    const id = reqSeq++;
    const copy = pcmFloat32 instanceof Float32Array ? pcmFloat32.slice() : new Float32Array(pcmFloat32);
    const shouldDrop = Boolean(dropStale);
    if (shouldDrop && queuedJobs.length > 0) {
      // Main-thread latest-wins coalescing: because LiteRT WASM runs synchronously inside
      // the worker thread, evicting stale waiting jobs BEFORE postMessage guarantees that
      // only the newest continuous Voice Cast utterance executes (zero backlog, zero wasted IPC).
      for (let i = queuedJobs.length - 1; i >= 0; i--) {
        if (queuedJobs[i].dropStale) {
          const stale = queuedJobs.splice(i, 1)[0];
          stale.copy = null;
          stale.resolve({ text: "", detectedLang: "", dropped: true });
        }
      }
    }
    return new Promise((resolve, reject) => {
      queuedJobs.push({ id, lang, dropStale: shouldDrop, copy, resolve, reject });
      dispatchNext();
    });
  }

  function dispose() {
    disposed = true;
    rejectAll("LiteRT STT disposed");
    if (worker) {
      try { worker.postMessage({ type: "dispose", id: reqSeq++ }); } catch {}
      try { worker.terminate?.(); } catch {}
      worker = null;
    }
    initPromise = null;
  }

  return {
    getStatus,
    onStatusChange,
    ensureReady,
    transcribe,
    dispose,
  };
}

let sharedSttManager = null;

export function getSharedLocalSttManager() {
  if (!sharedSttManager) {
    sharedSttManager = createLocalSttManager();
  }
  return sharedSttManager;
}

/**
 * Returns a Web Speech API-compatible SpeechRecognition constructor backed by
 * getUserMedia + AudioWorklet + LiteRT.js SenseVoiceSmall Web Worker.
 *
 * Works seamlessly on iOS/iPadOS Chrome (where webkitSpeechRecognition fails with
 * `service-not-allowed` but getUserMedia works cleanly) and supports English,
 * Cantonese (yue), and Mandarin (zh) 100% on-device.
 */
export function createLiteRtSpeechRecognition(
  localStt = null,
  {
    windowRef = undefined,
    vadAutoFlush = true,
    silenceMs = 360,
    singleTurnSilenceMs = 950,
    maxSegmentSec = 3.5,
    vadThreshold = 0.0028,
    preRollMs = 250,
    attachCapture = attachPcmCapture,
  } = {},
) {
  return class LiteRtSpeechRecognition {
    constructor() {
      this._isLiteRtFallback = true;
      this.lang = "en-US";
      this.continuous = true;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.onstart = null;
      this.onaudiostart = null;
      this.onsoundstart = null;
      this.onspeechstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;

      this._stt = localStt || getSharedLocalSttManager();
      this._running = false;
      this._stopping = false;
      this._aborted = false;
      this._stream = null;
      this._audioCtx = null;
      this._source = null;
      this._processor = null;
      this._chunks = [];
      this._samples = 0;
      this._speechSamples = 0;
      this._speechActive = false;
      this._lastVoiceAt = 0;
      this._silenceTimer = null;
      this._inFlight = new Set();
      this._results = [];
      this._audioSessionHeld = false;
      this._prevAudioSessionType = null;
      this._audioSessionNav = null;
      this._noiseFloor = vadThreshold * 0.5;
      this._preRoll = [];
      this._preRollSamples = 0;
      this._cleanupListeners = [];
    }

    _clearSilenceTimer() {
      if (this._silenceTimer) {
        clearTimeout(this._silenceTimer);
        this._silenceTimer = null;
      }
    }

    _releaseAudioSession() {
      if (!this._audioSessionHeld) return;
      this._audioSessionHeld = false;
      activeMicSessionCount = Math.max(0, activeMicSessionCount - 1);
      if (activeMicSessionCount === 0) {
        try { globalThis.__awsWarriorMicCaptureActive = false; } catch {}
        restorePlaybackAudioSession(this._audioSessionNav, this._prevAudioSessionType);
      }
      this._audioSessionNav = null;
      this._prevAudioSessionType = null;
    }

    _stopMicHardware() {
      this._clearSilenceTimer();
      while (this._cleanupListeners.length) {
        const fn = this._cleanupListeners.pop();
        try { fn(); } catch {}
      }
      try { this._processor?.disconnect?.(); } catch {}
      try { this._source?.disconnect?.(); } catch {}
      this._processor = null;
      this._source = null;
      if (this._stream) {
        try {
          for (const track of this._stream.getTracks?.() || []) track.stop?.();
        } catch {}
        this._stream = null;
      }
      if (this._audioCtx) {
        const ctx = this._audioCtx;
        this._audioCtx = null;
        try {
          if (ctx.state !== "closed") void ctx.close?.();
        } catch {}
      }
      this._releaseAudioSession();
    }

    _emitResult(transcript) {
      const clean = String(transcript || "").trim();
      if (!clean || this._aborted) return;
      const item = [{ transcript: clean, confidence: 0.92 }];
      item.isFinal = true;
      if (this.continuous) {
        // Keep results array bounded to 1 slot in continuous Voice Cast mode (zero unbounded array growth).
        this._results = [item];
        try {
          this.onresult?.({
            resultIndex: 0,
            results: this._results,
          });
        } catch {}
        return;
      }
      const idx = this._results.length;
      this._results.push(item);
      try {
        this.onresult?.({
          resultIndex: idx,
          results: this._results,
        });
      } catch {}
    }

    _drainBufferedPcm() {
      const speechSamples = this._speechSamples;
      const minTotal = 1600;
      const minSpeech = this.continuous && vadAutoFlush ? 1600 : 0;
      if (!this._chunks.length || this._samples < minTotal || (minSpeech > 0 && speechSamples < minSpeech)) {
        this._chunks = [];
        this._samples = 0;
        this._speechSamples = 0;
        this._speechActive = false;
        return null;
      }
      const merged = new Float32Array(this._samples);
      let off = 0;
      for (const c of this._chunks) {
        merged.set(c, off);
        off += c.length;
      }
      this._chunks = [];
      this._samples = 0;
      this._speechSamples = 0;
      this._speechActive = false;
      return merged;
    }

    _flushNow({ stopAfter = false } = {}) {
      this._clearSilenceTimer();
      const pcm = this._drainBufferedPcm();
      if (!pcm) {
        if (stopAfter) this._finishEnd();
        return Promise.resolve();
      }
      const p = Promise.resolve(this._stt.transcribe(pcm, this.lang, { dropStale: Boolean(this.continuous && vadAutoFlush) }))
        .then(res => {
          if (!this._aborted && res?.text) {
            this._emitResult(res.text);
          }
        })
        .catch(err => {
          if (!this._aborted && this._running) {
            try {
              this.onerror?.({ error: "litert-transcribe", message: String(err?.message || err) });
            } catch {}
          }
        })
        .finally(() => {
          this._inFlight.delete(p);
          if (stopAfter && this._inFlight.size === 0) {
            this._finishEnd();
          }
        });
      this._inFlight.add(p);
      return p;
    }

    _finishEnd() {
      if (!this._running && !this._stopping) return;
      this._running = false;
      this._stopping = false;
      this._stopMicHardware();
      if (!this._aborted) {
        try { this.onend?.(); } catch {}
      }
    }

    start() {
      if (this._running) return;
      this._running = true;
      this._stopping = false;
      this._aborted = false;
      this._chunks = [];
      this._samples = 0;
      this._speechSamples = 0;
      this._speechActive = false;
      this._lastVoiceAt = Date.now();
      this._results = [];

      const win = windowRef || globalThis.window || globalThis;
      const nav = win?.navigator || globalThis.navigator;
      const getUserMedia = nav?.mediaDevices?.getUserMedia?.bind(nav.mediaDevices);
      const AudioCtx = win?.AudioContext || win?.webkitAudioContext || globalThis.AudioContext || globalThis.webkitAudioContext;

      if (typeof getUserMedia !== "function" || typeof AudioCtx !== "function") {
        this._running = false;
        Promise.resolve().then(() => {
          if (this._aborted) return;
          try { this.onerror?.({ error: "audio-capture", message: "Microphone API unavailable" }); } catch {}
          try { this.onend?.(); } catch {}
        });
        return;
      }

      // IMPORTANT for iOS WebKit:
      // 1. Switch navigator.audioSession.type from "playback" (game SFX/BGM) to "play-and-record"
      //    BEFORE getUserMedia(), otherwise WebKit MediaDevices.cpp throws InvalidStateError.
      // 2. Call getUserMedia() synchronously inside the user tap gesture, and create AudioContext
      //    AFTER getUserMedia activates iOS AVAudioSession PlayAndRecord.
      if (!this._audioSessionHeld) {
        this._audioSessionNav = nav;
        this._prevAudioSessionType = prepareMicAudioSession(nav);
        this._audioSessionHeld = true;
        activeMicSessionCount += 1;
        try { globalThis.__awsWarriorMicCaptureActive = true; } catch {}
      }

      const modelReadyPromise = Promise.resolve(this._stt.ensureReady()).catch(err => {
        if (!this._aborted && this._running) {
          this._stopMicHardware();
          this._running = false;
          this._stopping = false;
          const detail = String(err?.message || err || "LiteRT STT load failed");
          try { this.onerror?.({ error: "litert-failed", message: detail }); } catch {}
          try { this.onend?.(); } catch {}
        }
        return false;
      });

      // Prefer hardware AEC + noise suppression + AGC (supported on iOS 15+ VoiceProcessingIO
      // as well as desktop) so game SFX/BGM never drowns out or delays the player's next spell;
      // automatically fall back to plain { audio: true } on any browser rejecting constraints.
      const micConstraints = {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      };
      const micPromise = getUserMedia(micConstraints).catch(err => {
        const name = String(err?.name || "");
        if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
          throw err;
        }
        if (name === "InvalidStateError") {
          try {
            if (nav?.audioSession) nav.audioSession.type = "auto";
          } catch {}
          return getUserMedia({ audio: true });
        }
        return getUserMedia({ audio: true });
      });

      micPromise.then(stream => {
        if (this._aborted || !this._running) {
          try { for (const t of stream.getTracks?.() || []) t.stop?.(); } catch {}
          return;
        }
        const audioTracks = stream.getAudioTracks?.() || [];
        if (!audioTracks.length || audioTracks[0]?.readyState === "ended") {
          try { for (const t of stream.getTracks?.() || []) t.stop?.(); } catch {}
          this._running = false;
          try { this.onerror?.({ error: "audio-capture", message: "[mic-track] No live audio track" }); } catch {}
          try { this.onend?.(); } catch {}
          return;
        }
        this._stream = stream;

        // Open a fresh AudioContext after PlayAndRecord session is active; retry once if createMediaStreamSource
        // hits WebKit InvalidStateError due to sample rate or context state transition.
        const openContextAndSource = () => {
          const ctx = new AudioCtx();
          try {
            if (ctx.state === "suspended" && typeof ctx.resume === "function") {
              void ctx.resume().catch(() => {});
            }
            const src = ctx.createMediaStreamSource(stream);
            return { ctx, src };
          } catch (err) {
            try {
              if (ctx.state !== "closed") void ctx.close?.();
            } catch {}
            throw err;
          }
        };
        try {
          const opened = openContextAndSource();
          this._audioCtx = opened.ctx;
          this._source = opened.src;
        } catch (srcErr1) {
          try {
            const opened = openContextAndSource();
            this._audioCtx = opened.ctx;
            this._source = opened.src;
          } catch (srcErr2) {
            this._stopMicHardware();
            this._running = false;
            const err = srcErr2 || srcErr1;
            try {
              this.onerror?.({
                error: "audio-capture",
                message: `[mic-src] ${err?.name || "AudioError"}: ${err?.message || err}`,
              });
            } catch {}
            try { this.onend?.(); } catch {}
            return;
          }
        }

        // Keep mic AudioContext alive across iOS interruptions/suspensions and detect OS track teardown.
        const ctx = this._audioCtx;
        const tryResumeCtx = () => {
          if (!this._running || this._stopping || this._aborted || !ctx) return;
          if (ctx.state === "suspended" || ctx.state === "interrupted") {
            void ctx.resume?.().catch(() => {});
          }
        };
        if (ctx && typeof ctx.addEventListener === "function") {
          ctx.addEventListener("statechange", tryResumeCtx);
          this._cleanupListeners.push(() => ctx.removeEventListener?.("statechange", tryResumeCtx));
        }
        const doc = win?.document || globalThis.document;
        if (doc && typeof doc.addEventListener === "function") {
          doc.addEventListener("pointerdown", tryResumeCtx, { passive: true });
          this._cleanupListeners.push(() => doc.removeEventListener?.("pointerdown", tryResumeCtx));
        }
        const primaryTrack = audioTracks[0];
        if (primaryTrack && typeof primaryTrack.addEventListener === "function") {
          const onTrackEnded = () => {
            if (!this._running || this._stopping || this._aborted) return;
            this._stopMicHardware();
            this._running = false;
            try {
              this.onerror?.({
                error: "audio-capture",
                message: "[mic-ended] Microphone interrupted by OS — tap Voice Cast to resume",
              });
            } catch {}
            try { this.onend?.(); } catch {}
          };
          primaryTrack.addEventListener("ended", onTrackEnded);
          this._cleanupListeners.push(() => primaryTrack.removeEventListener?.("ended", onTrackEnded));
        }

        this._noiseFloor = vadThreshold * 0.5;
        this._preRoll = [];
        this._preRollSamples = 0;
        const maxPreRollSamples = Math.max(0, Math.round((preRollMs / 1000) * 16000));
        const maxSamples = Math.max(16000 * 2.5, Math.round(maxSegmentSec * 16000));
        const effectiveVadAutoFlush = Boolean(vadAutoFlush || !this.continuous);
        const trailingSilenceMs = this.continuous ? silenceMs : singleTurnSilenceMs;
        this._processor = attachCapture(this._audioCtx, this._source, pcm16k => {
          if (!this._running || this._stopping || this._aborted || !pcm16k || !pcm16k.length) return;
          let sumSq = 0;
          for (let i = 0; i < pcm16k.length; i++) sumSq += pcm16k[i] * pcm16k[i];
          const rms = Math.sqrt(sumSq / pcm16k.length);

          if (!effectiveVadAutoFlush) {
            // Manual Hold-to-Speak / Start-Stop mode (Voice Practice): capture full recording,
            // auto-flushing every ~9.5s so long passages never hit the 10s bucket limit.
            this._chunks.push(pcm16k);
            this._samples += pcm16k.length;
            if (rms >= vadThreshold && !this._speechActive) {
              this._speechActive = true;
              try { this.onsoundstart?.(); } catch {}
              try { this.onspeechstart?.(); } catch {}
            }
            if (this._samples >= Math.round(9.5 * 16000)) {
              void this._flushNow({ stopAfter: false });
            }
            return;
          }

          // In continuous Voice Cast mode, don't enqueue ambient noise chunks until LiteRT model finishes loading.
          const sttState = this._stt.getStatus?.()?.status;
          if (this.continuous && sttState && sttState !== "ready" && sttState !== "transcribing") {
            return;
          }

          // Asymmetric noise floor: rises very slowly (immune to loud spell SFX bursts!),
          // decays rapidly when quiet, and relaxes gently after 8s idle so sensitivity
          // never degrades over long multi-minute iPad sessions.
          const dynamicThreshold = Math.max(vadThreshold, Math.min(0.0085, this._noiseFloor * 1.65));
          const nowMs = Date.now();
          if (!this._speechActive && rms < dynamicThreshold) {
            if (rms < this._noiseFloor) {
              this._noiseFloor = this._noiseFloor * 0.84 + rms * 0.16;
            } else if (nowMs - (this._lastVoiceAt || 0) > 8000) {
              this._noiseFloor = Math.max(vadThreshold * 0.5, this._noiseFloor * 0.96);
            } else {
              this._noiseFloor = this._noiseFloor * 0.992 + rms * 0.008;
            }
          }

          // Continuous VAD mode (Voice Cast) or single-turn VAD mode (NPC Chat Mic)
          if (rms >= dynamicThreshold) {
            this._lastVoiceAt = nowMs;
            if (!this._speechActive) {
              this._speechActive = true;
              this._speechSamples = 0;
              // Prepend pre-roll ring buffer so initial consonants of short spells are never clipped.
              if (this._preRoll.length) {
                for (const pre of this._preRoll) {
                  this._chunks.push(pre);
                  this._samples += pre.length;
                }
                this._preRoll = [];
                this._preRollSamples = 0;
              }
              try { this.onsoundstart?.(); } catch {}
              try { this.onspeechstart?.(); } catch {}
            }
            this._clearSilenceTimer();
            this._chunks.push(pcm16k);
            this._samples += pcm16k.length;
            this._speechSamples += pcm16k.length;
            if (this._samples >= maxSamples) {
              if (!this.continuous) {
                this.stop();
              } else {
                void this._flushNow({ stopAfter: false });
              }
            }
          } else if (this._speechActive) {
            this._chunks.push(pcm16k);
            this._samples += pcm16k.length;
            if (!this._silenceTimer) {
              this._silenceTimer = setTimeout(() => {
                this._silenceTimer = null;
                if (!this._running || this._stopping || this._aborted) return;
                if (!this.continuous) {
                  this.stop();
                } else {
                  void this._flushNow({ stopAfter: false });
                }
              }, trailingSilenceMs);
              this._silenceTimer.unref?.();
            }
          } else if (maxPreRollSamples > 0) {
            this._preRoll.push(pcm16k);
            this._preRollSamples += pcm16k.length;
            while (this._preRoll.length > 1 && this._preRollSamples - this._preRoll[0].length >= maxPreRollSamples) {
              this._preRollSamples -= this._preRoll.shift().length;
            }
          }
        });

        try { this.onstart?.(); } catch {}
        try { this.onaudiostart?.(); } catch {}
        void modelReadyPromise;
      }).catch(err => {
        if (this._aborted) return;
        this._stopMicHardware();
        this._running = false;
        this._stopping = false;
        const name = String(err?.name || "");
        const detail = `[mic-gum] ${name || "MicError"}: ${err?.message || err}`;
        const code = (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError")
          ? "not-allowed"
          : "audio-capture";
        try { this.onerror?.({ error: code, message: detail }); } catch {}
        try { this.onend?.(); } catch {}
      });
    }

    stop() {
      if (!this._running || this._stopping) return;
      this._stopping = true;
      this._stopMicHardware();
      const hasBuffered = this._samples >= 1600;
      if (hasBuffered) {
        void this._flushNow({ stopAfter: true });
      } else if (this._inFlight.size > 0) {
        Promise.allSettled([...this._inFlight]).then(() => this._finishEnd());
      } else {
        this._finishEnd();
      }
    }

    abort() {
      this._aborted = true;
      this._running = false;
      this._stopping = false;
      this._chunks = [];
      this._samples = 0;
      this._speechSamples = 0;
      this._preRoll = [];
      this._preRollSamples = 0;
      this._speechActive = false;
      this._results = [];
      this._stopMicHardware();
    }
  };
}
