/* Classic Web Worker for on-device Speech-to-Text via Google LiteRT.js
 * (@litertjs/core@2.6.0 WASM XNNPACK) + SenseVoiceSmall INT8 static-shape model.
 *
 * Designed specifically for browsers where Web Speech API (webkitSpeechRecognition)
 * is unavailable or blocked with service-not-allowed (notably iOS/iPadOS Chrome
 * WKWebView, Firefox, etc.) while navigator.mediaDevices.getUserMedia works.
 *
 * Native language support: Cantonese (yue=7), Mandarin (zh=3), English (en=4),
 * Japanese (ja=11), Korean (ko=12), and Auto (0).
 *
 * Uses a classic worker (not { type: "module" }) intentionally because
 * @litertjs/wasm-utils loads litert_wasm*_internal.js via importScripts(),
 * while dynamic import() loads @litertjs/core/+esm natively in Chromium & WebKit.
 */
(function initLocalSttWorker() {
  "use strict";

  const LITERT_CDN_BASE = "https://cdn.jsdelivr.net/npm/@litertjs/core@2.6.0";
  const HF_REPO = "litert-community/SenseVoiceSmall";
  const HF_REV = "17eeff4365b003a518bf8a7ba0302af14a712de6";
  const HF_BASE = "https://huggingface.co/" + HF_REPO + "/resolve/" + HF_REV + "/";

  const MODEL_FILE = "sensevoice_small_10s_i8.tflite";
  const MODEL_BYTES = 241908976;
  const OPFS_MODEL_NAME = "sensevoice-small-10s-i8-" + HF_REV.slice(0, 8) + ".tflite";
  const CACHE_NAME = "aws-warrior-litert-stt-v1";

  const SAMPLE_RATE = 16000;
  const WIN_LEN = 400; // 25ms
  const HOP_LEN = 160; // 10ms
  const FFT_N = 512;
  const NUM_MELS = 80;
  const LFR_M = 7;
  const LFR_N = 6;
  const MAX_CHUNK_SAMPLES = 156800; // ~9.8s per 10s SenseVoice bucket

  let compiledModel = null;
  let TensorCtor = null;
  let cmvnShift = null;
  let cmvnScale = null;
  let vocab = null;
  let inputFrames = 167;
  let initPromise = null;
  let disposed = false;

  // Single-flight queue so concurrent utterances never collide on LiteRT WASM.
  const queue = [];
  let running = false;

  function postProgress(progress, label) {
    self.postMessage({
      type: "progress",
      progress: Math.max(0, Math.min(1, Number(progress) || 0)),
      label: String(label || ""),
    });
  }

  // --- Pure JS 512-point Radix-2 Cooley-Tukey FFT ---
  const bitRev = new Uint16Array(FFT_N);
  const cosTable = new Float32Array(FFT_N / 2);
  const sinTable = new Float32Array(FFT_N / 2);
  for (let i = 0; i < FFT_N; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < 9; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }
  for (let i = 0; i < FFT_N / 2; i++) {
    const angle = (-2 * Math.PI * i) / FFT_N;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
  }

  function fft512Power(input400, re, im, powerOut) {
    for (let i = 0; i < FFT_N; i++) {
      const r = bitRev[i];
      re[r] = i < WIN_LEN ? input400[i] : 0;
      im[r] = 0;
    }
    for (let size = 2; size <= FFT_N; size <<= 1) {
      const half = size >> 1;
      const step = FFT_N / size;
      for (let i = 0; i < FFT_N; i += size) {
        for (let j = 0; j < half; j++) {
          const idx1 = i + j;
          const idx2 = idx1 + half;
          const wIdx = j * step;
          const wr = cosTable[wIdx];
          const wi = sinTable[wIdx];
          const tr = re[idx2] * wr - im[idx2] * wi;
          const ti = re[idx2] * wi + im[idx2] * wr;
          re[idx2] = re[idx1] - tr;
          im[idx2] = im[idx1] - ti;
          re[idx1] += tr;
          im[idx1] += ti;
        }
      }
    }
    for (let k = 0; k <= FFT_N / 2; k++) {
      powerOut[k] = re[k] * re[k] + im[k] * im[k];
    }
  }

  // --- Precomputed Hamming window & Kaldi 80-Mel filterbank ---
  const hamming = new Float32Array(WIN_LEN);
  for (let i = 0; i < WIN_LEN; i++) {
    hamming[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WIN_LEN - 1));
  }

  function hzToKaldiMel(freq) {
    return 1127.0 * Math.log(1.0 + freq / 700.0);
  }

  const melFilters = [];
  (function initMelFilters() {
    const melLow = hzToKaldiMel(20.0);
    const melHigh = hzToKaldiMel(SAMPLE_RATE / 2);
    const melDelta = (melHigh - melLow) / (NUM_MELS + 1);
    const fftBinWidth = SAMPLE_RATE / FFT_N;
    for (let m = 0; m < NUM_MELS; m++) {
      const leftMel = melLow + m * melDelta;
      const centerMel = melLow + (m + 1) * melDelta;
      const rightMel = melLow + (m + 2) * melDelta;
      const bins = [];
      for (let k = 0; k < FFT_N / 2; k++) {
        const melF = hzToKaldiMel(k * fftBinWidth);
        const up = (melF - leftMel) / (centerMel - leftMel);
        const down = (rightMel - melF) / (rightMel - centerMel);
        const w = Math.max(0, Math.min(up, down));
        if (w > 0) bins.push(k, w);
      }
      melFilters.push(bins);
    }
  })();

  function parseAmMvn(text) {
    const lines = String(text || "").split(/\r?\n/);
    let shift = null;
    let scale = null;
    let mode = "";
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.indexOf("<AddShift>") !== -1) { mode = "shift"; continue; }
      if (line.indexOf("<Rescale>") !== -1) { mode = "scale"; continue; }
      if (mode && line.indexOf("[") !== -1) {
        const start = line.indexOf("[") + 1;
        const end = line.lastIndexOf("]");
        if (end > start) {
          const nums = line.slice(start, end).trim().split(/\s+/).map(Number);
          if (mode === "shift") shift = new Float32Array(nums);
          if (mode === "scale") scale = new Float32Array(nums);
        }
        mode = "";
      }
    }
    if (!shift || !scale || shift.length !== 560 || scale.length !== 560) {
      throw new Error("Invalid SenseVoice CMVN metadata");
    }
    return { shift: shift, scale: scale };
  }

  function parseTokensTxt(text) {
    const map = [];
    const lines = String(text || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const tab = line.indexOf("\t");
      if (tab === -1) continue;
      const id = Number(line.slice(0, tab));
      if (Number.isInteger(id) && id >= 0) {
        map[id] = line.slice(tab + 1);
      }
    }
    if (map.length < 1000) throw new Error("Invalid SenseVoice vocabulary");
    return map;
  }

  function mapLangToSenseVoiceId(lang) {
    const s = String(lang || "").trim().toLowerCase();
    if (!s || s === "auto") return 0;
    if (s.startsWith("yue") || s === "zh-hk" || s.indexOf("hant") !== -1 || s === "cantonese") return 7;
    if (s.startsWith("zh") || s === "mandarin") return 3;
    if (s.startsWith("en")) return 4;
    if (s.startsWith("ja")) return 11;
    if (s.startsWith("ko")) return 12;
    return 0;
  }

  function isNoiseArtifact(text, lang) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return true;
    // Pure punctuation / symbols
    if (/^[\s.,!?。，！？、；：「」『』（）()\-~—…·]+$/.test(trimmed)) return true;
    const norm = String(lang || "").toLowerCase();
    if (norm.startsWith("zh") || norm.startsWith("yue") || norm.startsWith("en")) {
      // Reject stray Hangul/Arabic/Thai/Cyrillic hallucinations on ambient noise
      if (/[\uAC00-\uD7AF\u1100-\u11FF\u0600-\u06FF\u0E00-\u0E7F\u0400-\u04FF]/.test(trimmed)) {
        return true;
      }
    }
    return false;
  }

  function hasValidTfliteMagic(bytes) {
    return Boolean(
      bytes &&
      bytes.byteLength >= 8 &&
      bytes[4] === 84 && // 'T'
      bytes[5] === 70 && // 'F'
      bytes[6] === 76 && // 'L'
      bytes[7] === 51    // '3'
    );
  }

  async function fetchCachedText(url) {
    const cacheStorage = self.caches || null;
    if (cacheStorage) {
      try {
        const cache = await cacheStorage.open(CACHE_NAME);
        const hit = await cache.match(url);
        if (hit && hit.ok) return await hit.text();
      } catch {}
    }
    const resp = await fetch(url, { credentials: "omit" });
    if (!resp.ok) throw new Error("Failed to fetch " + url + " (" + resp.status + ")");
    const text = await resp.text();
    if (cacheStorage) {
      try {
        const cache = await cacheStorage.open(CACHE_NAME);
        await cache.put(url, new Response(text, {
          status: 200,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }));
      } catch {}
    }
    return text;
  }

  async function loadModelBytes() {
    const modelUrl = HF_BASE + MODEL_FILE;
    const totalMb = Math.round(MODEL_BYTES / (1024 * 1024));
    const cacheStorage = self.caches || null;

    // 1. Check CacheStorage first (most reliable across iOS Chrome WKWebView & Safari; zero file-lock InvalidStateError).
    if (cacheStorage) {
      try {
        const cache = await cacheStorage.open(CACHE_NAME);
        const hit = await cache.match(modelUrl);
        if (hit && hit.ok) {
          postProgress(0.88, "Loading cached LiteRT speech model…");
          const bytes = new Uint8Array(await hit.arrayBuffer());
          if (bytes.byteLength === MODEL_BYTES && hasValidTfliteMagic(bytes)) {
            return bytes;
          }
        }
      } catch {}
    }

    // 2. Check OPFS cache (fully guarded so iOS WebKit OPFS InvalidStateError can never abort load).
    try {
      const storage = self.navigator && self.navigator.storage;
      if (storage && typeof storage.getDirectory === "function") {
        const dir = await storage.getDirectory();
        const fh = await dir.getFileHandle(OPFS_MODEL_NAME, { create: false });
        const existing = await fh.getFile();
        if (existing.size === MODEL_BYTES) {
          postProgress(0.88, "Loading cached LiteRT speech model…");
          const bytes = new Uint8Array(await existing.arrayBuffer());
          if (hasValidTfliteMagic(bytes)) return bytes;
        }
      }
    } catch {}

    // 3. Download once directly into a single pre-allocated Uint8Array (no duplicate merge copy, no OPFS lock risk).
    postProgress(0.15, "Downloading LiteRT STT 0/" + totalMb + " MB…");
    let resp;
    try {
      resp = await fetch(modelUrl, { credentials: "omit" });
    } catch (fetchErr) {
      throw new Error("[fetch] " + ((fetchErr && fetchErr.name) || "Error") + ": " + ((fetchErr && fetchErr.message) || fetchErr));
    }
    if (!resp.ok || !resp.body) {
      throw new Error("[fetch] HTTP " + resp.status);
    }
    const contentLen = Number(resp.headers.get("content-length")) || MODEL_BYTES;
    const reader = resp.body.getReader();

    let buf = new Uint8Array(contentLen);
    let offset = 0;
    let lastPct = -1;
    try {
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        const chunk = step.value;
        if (!chunk || !chunk.byteLength) continue;
        if (offset + chunk.byteLength > buf.byteLength) {
          const grown = new Uint8Array(Math.max(buf.byteLength * 2, offset + chunk.byteLength));
          grown.set(buf.subarray(0, offset), 0);
          buf = grown;
        }
        buf.set(chunk, offset);
        offset += chunk.byteLength;
        const ratio = Math.min(1, offset / contentLen);
        const pct = Math.round(ratio * 100);
        if (pct !== lastPct) {
          lastPct = pct;
          const mb = Math.round(offset / (1024 * 1024));
          postProgress(0.15 + ratio * 0.73, "Downloading LiteRT STT " + mb + "/" + totalMb + " MB");
        }
      }
    } catch (readErr) {
      throw new Error("[download] " + ((readErr && readErr.name) || "Error") + ": " + ((readErr && readErr.message) || readErr));
    }

    const bytes = offset === buf.byteLength ? buf : buf.slice(0, offset);
    if (!hasValidTfliteMagic(bytes)) {
      throw new Error("[download] Corrupted model (" + bytes.byteLength + " bytes)");
    }

    // 4. Best-effort persistent caching (CacheStorage first, then OPFS createSyncAccessHandle).
    // Storage failures are strictly non-fatal so iOS WebKit storage limits never block STT.
    let cached = false;
    if (cacheStorage) {
      try {
        const cache = await cacheStorage.open(CACHE_NAME);
        await cache.put(modelUrl, new Response(bytes, {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(bytes.byteLength),
          },
        }));
        cached = true;
      } catch {}
    }
    if (!cached) {
      let syncHandle = null;
      try {
        const storage = self.navigator && self.navigator.storage;
        if (storage && typeof storage.getDirectory === "function") {
          const dir = await storage.getDirectory();
          const fh = await dir.getFileHandle(OPFS_MODEL_NAME, { create: true });
          if (typeof fh.createSyncAccessHandle === "function") {
            syncHandle = await fh.createSyncAccessHandle();
            syncHandle.truncate(0);
            syncHandle.write(bytes, { at: 0 });
            syncHandle.flush();
            syncHandle.close();
            syncHandle = null;
            cached = true;
          }
        }
      } catch {
        if (syncHandle) {
          try { syncHandle.close(); } catch {}
        }
      }
    }
    if (cached && self.navigator && self.navigator.storage && typeof self.navigator.storage.persist === "function") {
      void self.navigator.storage.persist().catch(() => false);
    }

    return bytes;
  }

  async function ensureModel() {
    if (disposed) throw new Error("STT worker disposed");
    if (compiledModel && TensorCtor && cmvnShift && vocab) return compiledModel;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      postProgress(0.05, "Loading LiteRT.js runtime…");
      let mod;
      try {
        mod = await import(LITERT_CDN_BASE + "/+esm");
      } catch (impErr) {
        throw new Error("[esm] " + ((impErr && impErr.name) || "Error") + ": " + ((impErr && impErr.message) || impErr));
      }
      const loadLiteRt = mod && mod.loadLiteRt;
      const loadAndCompile = mod && mod.loadAndCompile;
      TensorCtor = mod && mod.Tensor;
      if (typeof loadLiteRt !== "function" || typeof loadAndCompile !== "function" || !TensorCtor) {
        throw new Error("[esm] LiteRT.js CDN module missing loadLiteRt/loadAndCompile/Tensor");
      }

      // Fix Emscripten WASM lookup inside classic Web Worker (document.currentScript is undefined).
      self.Module = {
        locateFile: function (file) {
          const clean = String(file || "");
          if (/^https?:\/\//i.test(clean)) return clean;
          return LITERT_CDN_BASE + "/wasm/" + clean.replace(/^\/+/, "");
        },
      };
      try {
        await loadLiteRt(LITERT_CDN_BASE + "/wasm/");
      } catch (loadErr) {
        if (!/already/i.test(String((loadErr && loadErr.message) || loadErr))) {
          throw new Error("[wasm] " + ((loadErr && loadErr.name) || "Error") + ": " + ((loadErr && loadErr.message) || loadErr));
        }
      }

      postProgress(0.12, "Loading Cantonese/English vocab…");
      try {
        const [mvnText, tokText] = await Promise.all([
          fetchCachedText(HF_BASE + "am.mvn"),
          fetchCachedText(HF_BASE + "tokens.txt"),
        ]);
        const mvn = parseAmMvn(mvnText);
        cmvnShift = mvn.shift;
        cmvnScale = mvn.scale;
        vocab = parseTokensTxt(tokText);
      } catch (vocErr) {
        throw new Error("[vocab] " + ((vocErr && vocErr.name) || "Error") + ": " + ((vocErr && vocErr.message) || vocErr));
      }

      let modelBytes = await loadModelBytes();
      if (disposed) throw new Error("STT worker disposed");

      postProgress(0.92, "Compiling LiteRT XNNPACK model…");
      try {
        compiledModel = await loadAndCompile(modelBytes, { accelerator: "wasm" });
      } catch (compErr) {
        throw new Error("[compile] " + ((compErr && compErr.name) || "Error") + ": " + ((compErr && compErr.message) || compErr));
      } finally {
        // Release the 231 MB raw model Uint8Array immediately after WASM compile so iOS WebKit can reclaim it.
        modelBytes = null;
      }
      const inputs = typeof compiledModel.getInputDetails === "function"
        ? compiledModel.getInputDetails()
        : [];
      for (let i = 0; i < inputs.length; i++) {
        const d = inputs[i];
        if (d && (d.name === "speech" || (d.shape && d.shape[1] === 560)) && d.shape && d.shape[2]) {
          inputFrames = Number(d.shape[2]) || 167;
          break;
        }
      }

      postProgress(1, "");
      return compiledModel;
    })();

    try {
      return await initPromise;
    } finally {
      initPromise = null;
    }
  }

  // Reusable per-worker scratch buffers to avoid repeated large TypedArray churn on iOS WebKit.
  const fftFrame = new Float32Array(WIN_LEN);
  const fftRe = new Float32Array(FFT_N);
  const fftIm = new Float32Array(FFT_N);
  const fftPower = new Float32Array(FFT_N / 2 + 1);
  let reusableSpeechBuf = null;
  let reusableSpeechFrames = 0;

  function extractSenseVoiceFeatures(pcmFloat32, maxLfrFrames) {
    const srcLen = pcmFloat32 ? pcmFloat32.length : 0;
    const nSamples = Math.max(WIN_LEN, srcLen);
    const scaled = new Float32Array(nSamples);

    // Dynamic peak auto-gain for quiet/distant mobile microphone recordings (up to 10x)
    let peak = 0.0001;
    for (let i = 0; i < srcLen; i++) {
      const a = Math.abs(pcmFloat32[i]);
      if (a > peak) peak = a;
    }
    const gain = peak < 0.3 && peak > 0.0012 ? Math.min(0.88 / peak, 10.0) : 1.0;
    for (let i = 0; i < srcLen; i++) {
      const clamped = Math.max(-1, Math.min(1, pcmFloat32[i] * gain));
      scaled[i] = clamped * 32768.0;
    }

    const numFrames = 1 + Math.floor((nSamples - WIN_LEN) / HOP_LEN);
    const fbank = new Float32Array(numFrames * NUM_MELS);
    const EPS = 1.1920928955078125e-7;

    for (let t = 0; t < numFrames; t++) {
      const start = t * HOP_LEN;
      let mean = 0;
      for (let i = 0; i < WIN_LEN; i++) mean += scaled[start + i];
      mean /= WIN_LEN;
      let prev = scaled[start] - mean;
      fftFrame[0] = (prev - 0.97 * prev) * hamming[0];
      for (let i = 1; i < WIN_LEN; i++) {
        const cur = scaled[start + i] - mean;
        fftFrame[i] = (cur - 0.97 * prev) * hamming[i];
        prev = cur;
      }
      fft512Power(fftFrame, fftRe, fftIm, fftPower);
      const outOff = t * NUM_MELS;
      for (let m = 0; m < NUM_MELS; m++) {
        const bins = melFilters[m];
        let e = 0;
        for (let b = 0; b < bins.length; b += 2) {
          e += fftPower[bins[b]] * bins[b + 1];
        }
        fbank[outOff + m] = Math.log(Math.max(e, EPS));
      }
    }

    // LFR m=7, n=6 + CMVN + transpose to feature-major [1, 560, maxLfrFrames]
    const leftPad = 3;
    const tPad = numFrames + leftPad;
    const tLfr = Math.min(maxLfrFrames, Math.ceil(numFrames / LFR_N));
    if (!reusableSpeechBuf || reusableSpeechFrames !== maxLfrFrames) {
      reusableSpeechBuf = new Float32Array(560 * maxLfrFrames);
      reusableSpeechFrames = maxLfrFrames;
    } else {
      reusableSpeechBuf.fill(0);
    }
    const speech = reusableSpeechBuf;

    for (let i = 0; i < tLfr; i++) {
      for (let j = 0; j < LFR_M; j++) {
        const src = Math.min(i * LFR_N + j, tPad - 1);
        const orig = src < leftPad ? 0 : (src - leftPad);
        const fOff = orig * NUM_MELS;
        const dBase = j * NUM_MELS;
        for (let m = 0; m < NUM_MELS; m++) {
          const d = dBase + m;
          speech[d * maxLfrFrames + i] = (fbank[fOff + m] + cmvnShift[d]) * cmvnScale[d];
        }
      }
    }
    return { speech: speech, lfrLen: tLfr };
  }

  function decodeCtc(logits, numRows, vocabSize) {
    const ids = [];
    let prev = -1;
    for (let r = 0; r < numRows; r++) {
      const base = r * vocabSize;
      let bestId = 0;
      let bestVal = logits[base];
      for (let v = 1; v < vocabSize; v++) {
        const val = logits[base + v];
        if (val > bestVal) {
          bestVal = val;
          bestId = v;
        }
      }
      if (bestId !== prev) {
        if (bestId !== 0) ids.push(bestId);
        prev = bestId;
      }
    }
    let raw = "";
    for (let i = 0; i < ids.length; i++) {
      raw += vocab[ids[i]] || "";
    }
    raw = raw.replace(/▁/g, " ");
    const tagMatch = raw.match(/<\|([a-z]{2,3})\|>/i);
    const detectedLang = tagMatch ? tagMatch[1].toLowerCase() : "";
    const text = raw.replace(/<\|[^|]*\|>/g, "").replace(/\s+/g, " ").trim();
    return { text: text, detectedLang: detectedLang };
  }

  async function runChunk(slice, langId, lang) {
    let sumSq = 0;
    for (let i = 0; i < slice.length; i++) sumSq += slice[i] * slice[i];
    const rms = slice.length ? Math.sqrt(sumSq / slice.length) : 0;
    if (rms < 0.0009) return { text: "", detectedLang: "" };

    const { speech, lfrLen } = extractSenseVoiceFeatures(slice, inputFrames);
    const tSpeech = new TensorCtor(speech, [1, 560, inputFrames]);
    const tLen = new TensorCtor(new Int32Array([lfrLen]), [1]);
    const tLang = new TensorCtor(new Int32Array([langId]), [1]);
    const tNorm = new TensorCtor(new Int32Array([14]), [1]); // withitn

    let outMap;
    try {
      outMap = await compiledModel.run({
        speech: tSpeech,
        speech_lengths: tLen,
        language: tLang,
        textnorm: tNorm,
      });
    } finally {
      try { tSpeech.delete(); } catch {}
      try { tLen.delete(); } catch {}
      try { tLang.delete(); } catch {}
      try { tNorm.delete(); } catch {}
    }

    const logitsTensor = outMap.ctc_logits || Object.values(outMap)[0];
    const shape = (logitsTensor && logitsTensor.type && logitsTensor.type.layout && logitsTensor.type.layout.dimensions)
      || (logitsTensor && logitsTensor.shape)
      || [1, inputFrames + 4, 25055];
    const logitsData = typeof logitsTensor.data === "function"
      ? await logitsTensor.data()
      : logitsTensor.toTypedArray();
    const outVals = Object.values(outMap);
    for (let i = 0; i < outVals.length; i++) {
      try { outVals[i] && outVals[i].delete && outVals[i].delete(); } catch {}
    }

    const vocabSize = Number(shape[shape.length - 1]) || 25055;
    const decoded = decodeCtc(logitsData, Math.min(lfrLen + 4, inputFrames + 4), vocabSize);
    if (isNoiseArtifact(decoded.text, lang)) {
      return { text: "", detectedLang: decoded.detectedLang };
    }
    return decoded;
  }

  async function runTranscribe(pcmFloat32, lang) {
    await ensureModel();
    if (!pcmFloat32 || pcmFloat32.length < 1600) {
      return { text: "", detectedLang: "" };
    }
    const langId = mapLangToSenseVoiceId(lang);
    const parts = [];
    let detectedLang = "";
    for (let offset = 0; offset < pcmFloat32.length; offset += MAX_CHUNK_SAMPLES) {
      const end = Math.min(pcmFloat32.length, offset + MAX_CHUNK_SAMPLES);
      if (end - offset < 1600) break;
      const slice = pcmFloat32.subarray(offset, end);
      const res = await runChunk(slice, langId, lang);
      if (res.detectedLang && !detectedLang) detectedLang = res.detectedLang;
      if (res.text) parts.push(res.text);
    }
    return { text: parts.join(" ").trim(), detectedLang: detectedLang };
  }

  async function drainQueue() {
    if (running) return;
    running = true;
    try {
      while (queue.length > 0 && !disposed) {
        const job = queue.shift();
        try {
          const res = await runTranscribe(job.pcm, job.lang);
          self.postMessage({
            type: "transcribe-result",
            id: job.id,
            ok: true,
            text: res.text,
            detectedLang: res.detectedLang,
          });
        } catch (err) {
          self.postMessage({
            type: "transcribe-result",
            id: job.id,
            ok: false,
            error: String((err && err.message) || err || "Transcription failed"),
          });
        }
      }
    } finally {
      running = false;
    }
  }

  self.addEventListener("message", async event => {
    const msg = event && event.data;
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "init") {
      try {
        await ensureModel();
        self.postMessage({ type: "init-result", id: msg.id, ok: true });
      } catch (err) {
        self.postMessage({
          type: "init-result",
          id: msg.id,
          ok: false,
          error: String((err && err.message) || err || "LiteRT STT init failed"),
        });
      }
      return;
    }

    if (msg.type === "transcribe") {
      const pcm = msg.pcmBuffer instanceof ArrayBuffer
        ? new Float32Array(msg.pcmBuffer)
        : (msg.pcm instanceof Float32Array ? msg.pcm : null);
      const dropStale = Boolean(msg.dropStale);
      if (dropStale && queue.length > 0) {
        // In continuous Voice Cast mode, never let stale noise/utterance jobs pile up in memory:
        // evict older pending dropStale jobs immediately so the newest utterance runs with zero backlog.
        for (let i = queue.length - 1; i >= 0; i--) {
          if (queue[i].dropStale) {
            const stale = queue.splice(i, 1)[0];
            stale.pcm = null;
            self.postMessage({
              type: "transcribe-result",
              id: stale.id,
              ok: true,
              text: "",
              detectedLang: "",
              dropped: true,
            });
          }
        }
      }
      queue.push({ id: msg.id, pcm: pcm, lang: msg.lang || "auto", dropStale: dropStale });
      drainQueue();
      return;
    }

    if (msg.type === "dispose") {
      disposed = true;
      while (queue.length > 0) {
        const stale = queue.shift();
        self.postMessage({ type: "transcribe-result", id: stale.id, ok: false, error: "disposed" });
      }
      const prev = compiledModel;
      compiledModel = null;
      try { if (prev && typeof prev.delete === "function") prev.delete(); } catch {}
      try { if (prev && typeof prev.unload === "function") await prev.unload(); } catch {}
      self.postMessage({ type: "disposed", id: msg.id });
    }
  });
})();
