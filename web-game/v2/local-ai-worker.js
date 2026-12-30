/* Classic Web Worker for on-device Gemma 4 E2B (@litert-lm/core + WebGPU + OPFS).
 *
 * Uses a classic worker (not { type: "module" }) intentionally because
 * @litertjs/wasm-utils loads litertlm_wasm_internal.js via importScripts(),
 * which is only defined in classic workers, while dynamic import() works
 * natively for @litert-lm/core ESM in modern Chromium/WebGPU browsers.
 */
(function initLocalAiWorker() {
  "use strict";

  const GEMMA4_MODEL = {
    id: "litert-community/gemma-4-E2B-it-litert-lm",
    revision: "cbb97a3e73fd566bd089ca762461458c78ed4761",
    file: "gemma-4-E2B-it-web.litertlm",
    bytes: 2008432640,
  };
  const GEMMA4_MODEL_URL =
    "https://huggingface.co/" + GEMMA4_MODEL.id + "/resolve/" + GEMMA4_MODEL.revision + "/" + GEMMA4_MODEL.file;
  const LITERT_CDN_BASE = "https://cdn.jsdelivr.net/npm/@litert-lm/core@0.15.0";
  const OPFS_FILE_NAME = "gemma4-3a08e8d94e23b814ae5414469c370c503813949acb8ceaa17e4ebf8a35af35b5.litertlm";

  let rawEngine = null;
  let SamplerType = null;
  let initPromise = null;
  let disposed = false;

  // Single-flight generation queue so overlapping Voice Cast / NPC / moderation calls
  // never collide on the LiteRT-LM WASM/WebGPU session.
  const queue = [];
  let running = false;

  function postProgress(progress, label) {
    self.postMessage({ type: "progress", progress: progress, label: label || "" });
  }

  async function ensureEngine() {
    if (disposed) throw new Error("Worker disposed");
    if (rawEngine) return rawEngine;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const nav = self.navigator;
      const ua = String((nav && nav.userAgent) || "");
      const isMobileOrIos =
        /iPhone|iPad|iPod|Android|CriOS|FxiOS|EdgiOS/i.test(ua) ||
        (/Macintosh/i.test(ua) && Number(nav && nav.maxTouchPoints) > 1) ||
        ((nav && nav.platform) === "MacIntel" && Number(nav && nav.maxTouchPoints) > 1);
      if (isMobileOrIos) {
        throw new Error("Gemma 4 E2B (~1.9 GB) disabled on iOS/mobile to prevent browser OOM");
      }
      if (typeof (nav && nav.deviceMemory) === "number" && nav.deviceMemory > 0 && nav.deviceMemory < 4) {
        throw new Error("Device RAM below 4 GB minimum for Gemma 4 E2B");
      }

      postProgress(0.05, "Loading Gemma 4 E2B");
      const mod = await import(LITERT_CDN_BASE + "/+esm");
      const Engine = mod && mod.Engine;
      const loadLiteRtLm = mod && mod.loadLiteRtLm;
      SamplerType = (mod && mod.SamplerType) || null;
      if (typeof (Engine && Engine.create) !== "function" || typeof loadLiteRtLm !== "function") {
        throw new Error("LiteRT-LM CDN module missing Engine/loadLiteRtLm");
      }

      postProgress(0.15, "Loading LiteRT-LM WASM…");
      // Inside a Web Worker, document.currentScript is undefined, so Emscripten falls back to
      // self.location.href (our app origin) unless self.Module.locateFile points to jsDelivr's /wasm/ dir!
      self.Module = {
        locateFile: function (file) {
          const clean = String(file || "");
          if (/^https?:\/\//i.test(clean)) return clean;
          return LITERT_CDN_BASE + "/wasm/" + clean.replace(/^\/+/, "");
        },
      };
      await loadLiteRtLm(LITERT_CDN_BASE + "/wasm/");

      const totalMb = Math.round(GEMMA4_MODEL.bytes / (1024 * 1024));
      let modelInput = null;
      let opfsHandle = null;

      // 1. Check OPFS cache first.
      try {
        const storage = self.navigator && self.navigator.storage;
        if (storage && typeof storage.getDirectory === "function") {
          const dir = await storage.getDirectory();
          opfsHandle = await dir.getFileHandle(OPFS_FILE_NAME, { create: true });
          const existing = await opfsHandle.getFile();
          if (existing.size === GEMMA4_MODEL.bytes) {
            postProgress(0.92, "Loading cached Gemma 4 E2B…");
            modelInput = existing.stream();
          } else if (typeof storage.estimate === "function") {
            const est = await storage.estimate();
            if (est && Number.isFinite(est.quota) && Number.isFinite(est.usage)) {
              if (est.quota - est.usage < GEMMA4_MODEL.bytes) {
                throw new Error("Insufficient browser storage for Gemma 4");
              }
            }
          }
        }
      } catch (quotaErr) {
        if (/Insufficient browser storage/i.test(String((quotaErr && quotaErr.message) || ""))) {
          throw quotaErr;
        }
        opfsHandle = null;
      }

      // 2. Download full model to OPFS before passing stream to LiteRT-LM WASM.
      if (!modelInput) {
        postProgress(0.35, "Downloading 0/" + totalMb + " MB…");
        const resp = await fetch(GEMMA4_MODEL_URL);
        if (!resp.ok || !resp.body) {
          throw new Error("Model download failed (" + resp.status + ")");
        }
        if (opfsHandle && typeof TransformStream === "function") {
          let received = 0;
          let lastPct = -1;
          const writer = await opfsHandle.createWritable();
          try {
            await resp.body
              .pipeThrough(new TransformStream({
                transform(chunk, controller) {
                  received += chunk.byteLength || 0;
                  const ratio = Math.min(1, received / GEMMA4_MODEL.bytes);
                  const pct = Math.round(ratio * 100);
                  if (pct !== lastPct) {
                    lastPct = pct;
                    const mb = Math.round(received / (1024 * 1024));
                    postProgress(0.35 + ratio * 0.57, "Downloading " + mb + "/" + totalMb + " MB");
                  }
                  controller.enqueue(chunk);
                },
              }))
              .pipeTo(writer);
            const cachedFile = await opfsHandle.getFile();
            if (cachedFile.size !== GEMMA4_MODEL.bytes) {
              throw new Error("Incomplete download (" + cachedFile.size + "/" + GEMMA4_MODEL.bytes + ")");
            }
            if (self.navigator && self.navigator.storage && typeof self.navigator.storage.persist === "function") {
              await self.navigator.storage.persist().catch(() => false);
            }
            modelInput = cachedFile.stream();
          } catch (pipeErr) {
            if (writer && typeof writer.abort === "function") {
              await writer.abort().catch(() => {});
            }
            throw pipeErr;
          }
        } else {
          throw new Error("OPFS storage unavailable for 2 GB Gemma 4 cache");
        }
      }

      // 3. Initialize WebGPU engine inside this worker thread (never blocks UI!).
      postProgress(0.95, "Initializing WebGPU engine…");
      rawEngine = await Engine.create({
        model: modelInput,
        mainExecutorSettings: { maxNumTokens: 2048 },
      });
      if (disposed) {
        try { await rawEngine.close?.(); } catch {}
        try { await rawEngine.dispose?.(); } catch {}
        rawEngine = null;
        throw new Error("Worker disposed");
      }
      postProgress(1, "");
      return rawEngine;
    })();

    try {
      return await initPromise;
    } finally {
      initPromise = null;
    }
  }

  function buildSamplerParams(opts) {
    if (!SamplerType) return undefined;
    const temp = Number(opts && opts.temperature);
    if (Number.isFinite(temp) && temp > 0.15 && SamplerType.TOP_P != null) {
      // @litert-lm/core@0.15.0 strictly expects { type, k, p, temperature, seed } (NOT topK/topP).
      return {
        type: SamplerType.TOP_P,
        k: 40,
        p: 0.92,
        temperature: Math.min(1.2, temp),
        seed: Math.floor(Math.random() * 2147483647),
      };
    }
    return SamplerType.GREEDY != null ? { type: SamplerType.GREEDY } : undefined;
  }

  async function runGenerate(prompt, opts) {
    const eng = await ensureEngine();
    const o = opts || {};
    const conv = await eng.createConversation({
      preface: {
        messages: [{ role: "system", content: o.systemPrompt || "Be concise." }],
        extra_context: { enable_thinking: false },
      },
      sessionConfig: {
        maxOutputTokens: Math.max(16, Math.min(256, Number(o.maxTokens) || 120)),
        samplerParams: buildSamplerParams(o),
      },
    });
    let text = "";
    try {
      if (typeof conv.sendMessageStreaming === "function") {
        for await (const chunk of conv.sendMessageStreaming(prompt)) {
          const part = typeof chunk === "string"
            ? chunk
            : typeof (chunk && chunk.content) === "string"
              ? chunk.content
              : Array.isArray(chunk && chunk.content)
                ? chunk.content.filter(p => typeof (p && p.text) === "string").map(p => p.text).join("")
                : typeof (chunk && chunk.text) === "string"
                  ? chunk.text
                  : "";
          if (!part) continue;
          text += part;
        }
      } else if (typeof conv.sendMessage === "function") {
        const res = await conv.sendMessage(prompt);
        text = typeof res === "string"
          ? res
          : typeof (res && res.content) === "string"
            ? res.content
            : Array.isArray(res && res.content)
              ? res.content.filter(p => typeof (p && p.text) === "string").map(p => p.text).join("")
              : ((res && res.text) || "");
      }
    } finally {
      try { if (conv && typeof conv.delete === "function") await conv.delete(); } catch {}
    }
    if (!text.trim()) throw new Error("Gemma 4 returned an empty response");
    return text;
  }

  async function drainQueue() {
    if (running) return;
    running = true;
    try {
      while (queue.length > 0 && !disposed) {
        const job = queue.shift();
        try {
          const text = await runGenerate(job.prompt, job.opts);
          self.postMessage({ type: "result", id: job.id, ok: true, text: text });
        } catch (err) {
          self.postMessage({
            type: "result",
            id: job.id,
            ok: false,
            error: String((err && err.message) || err || "Generation failed"),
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
        await ensureEngine();
        self.postMessage({ type: "init-result", id: msg.id, ok: true });
      } catch (err) {
        self.postMessage({
          type: "init-result",
          id: msg.id,
          ok: false,
          error: String((err && err.message) || err || "Model load failed"),
        });
      }
      return;
    }

    if (msg.type === "generate") {
      const coalesceKey = msg.opts && msg.opts.coalesceKey;
      // Drop superseded queued requests with the same coalesceKey (e.g. older Voice Cast utterances)
      if (coalesceKey) {
        for (let i = queue.length - 1; i >= 0; i--) {
          if (queue[i].opts && queue[i].opts.coalesceKey === coalesceKey) {
            const stale = queue.splice(i, 1)[0];
            self.postMessage({ type: "result", id: stale.id, ok: false, error: "superseded" });
          }
        }
      }
      queue.push({ id: msg.id, prompt: msg.prompt, opts: msg.opts || {} });
      drainQueue();
      return;
    }

    if (msg.type === "dispose") {
      disposed = true;
      while (queue.length > 0) {
        const stale = queue.shift();
        self.postMessage({ type: "result", id: stale.id, ok: false, error: "disposed" });
      }
      const prev = rawEngine;
      rawEngine = null;
      try { if (prev && typeof prev.close === "function") await prev.close(); } catch {}
      try { if (prev && typeof prev.dispose === "function") await prev.dispose(); } catch {}
      self.postMessage({ type: "disposed", id: msg.id });
    }
  });
})();
