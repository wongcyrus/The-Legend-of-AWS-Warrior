export const GEMMA4_MODEL = Object.freeze({
  id: "litert-community/gemma-4-E2B-it-litert-lm",
  revision: "cbb97a3e73fd566bd089ca762461458c78ed4761",
  file: "gemma-4-E2B-it-web.litertlm",
  bytes: 2008432640,
});

export const GEMMA4_MODEL_URL =
  `https://huggingface.co/${GEMMA4_MODEL.id}/resolve/${GEMMA4_MODEL.revision}/${GEMMA4_MODEL.file}`;

const URL_RE = /(?:https?:\/\/|www\.)\S+/i;
const OBVIOUS_SLUR_RE = /\b(?:f+u+c+k+|s+h+i+t+|b+i+t+c+h+|a+s+s+h+o+l+e+|k+y+s+|r+e+t+a+r+d+)\b/i;

export function isMobileOrLowMemoryDevice(nav = globalThis.navigator) {
  try {
    const ua = String(nav?.userAgent || "");
    if (/iPhone|iPad|iPod|Android|CriOS|FxiOS|EdgiOS/i.test(ua)) return true;
    if (/Macintosh/i.test(ua) && Number(nav?.maxTouchPoints) > 1) return true;
    if (nav?.platform === "MacIntel" && Number(nav?.maxTouchPoints) > 1) return true;
    if (typeof nav?.deviceMemory === "number" && nav.deviceMemory > 0 && nav.deviceMemory < 4) return true;
    return false;
  } catch {
    return false;
  }
}

export function detectWebGpuSupport(nav = globalThis.navigator) {
  try {
    return Boolean(nav?.gpu && typeof nav.gpu.requestAdapter === "function");
  } catch {
    return false;
  }
}

function fallbackModerate(text) {
  const s = String(text || "");
  if (URL_RE.test(s)) {
    return { safe: false, category: "link", reason: "External links are blocked", source: "fallback" };
  }
  if (OBVIOUS_SLUR_RE.test(s)) {
    return { safe: false, category: "profanity", reason: "Inappropriate language", source: "fallback" };
  }
  return { safe: true, category: "none", reason: "", source: "fallback" };
}

function parseModerationJson(raw) {
  if (typeof raw !== "string") return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    if (typeof parsed?.safe !== "boolean") return null;
    return {
      safe: parsed.safe,
      category: typeof parsed.category === "string" ? parsed.category : (parsed.safe ? "none" : "policy"),
      reason: typeof parsed.reason === "string" ? parsed.reason : "",
      source: "gemma4",
    };
  } catch {
    return null;
  }
}

function withTimeout(promise, timeoutMs) {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  let timer = null;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    timer.unref?.();
    Promise.resolve(promise).then(
      val => { clearTimeout(timer); resolve(val); },
      err => { clearTimeout(timer); reject(err); },
    );
  });
}

function parseMagicToolJson(raw) {
  if (typeof raw !== "string") return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.tool !== "string") return null;
  const validSpells = new Set(["lightning", "fireball", "frost", "storm", "shockwave"]);
  const validAnimeArts = new Set([
    "kms-golden-chains", "shield-rho-aegis", "kinesis-stream-slash", "sqs-unlimited-queue",
    "direct-connect-laser", "cloudtrail-audit-matrix", "glacier-deep-archive",
    "guardduty-threat-nova", "transit-singularity", "codepipeline-blade-rain",
  ]);
  const validWeapons = new Map([["sword", "Sword"], ["axe", "Axe"], ["unarmed", "Unarmed"]]);
  const tool = parsed.tool.trim();
  if (tool === "cast_anime_art" && typeof parsed.artId === "string") {
    const artId = parsed.artId.trim().toLowerCase();
    return validAnimeArts.has(artId) ? { tool: "cast_anime_art", artId } : null;
  }
  if (tool === "cast_cloud_art" && Array.isArray(parsed.spells)) {
    const spells = [];
    for (const s of parsed.spells) {
      if (typeof s !== "string") continue;
      const id = s.trim().toLowerCase();
      if (validSpells.has(id) && !spells.includes(id)) spells.push(id);
    }
    return spells.length ? { tool: "cast_cloud_art", spells } : null;
  }
  if (tool === "switch_weapon" && typeof parsed.weapon === "string") {
    const weapon = validWeapons.get(parsed.weapon.trim().toLowerCase());
    return weapon ? { tool: "switch_weapon", weapon } : null;
  }
  if (tool === "block") return { tool: "block" };
  if (tool === "dodge") return { tool: "dodge" };
  return null;
}

function cleanReplyText(raw) {
  return String(raw || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const LOCAL_AI_WORKER_VERSION = "20261230-156";

export function createLocalAiManager({
  onStatus = null,
  loadEngine = null,
  WorkerCtor = undefined,
  workerUrl = undefined,
  navigator = globalThis.navigator,
  timeoutMs = 30000,
} = {}) {
  let status = "idle"; // "idle" | "checking" | "loading" | "ready" | "unavailable" | "error"
  let progress = 0;
  let reason = "";
  let engine = null;
  let loadPromise = null;
  let disposed = false;

  // Main-thread serialization lock for non-worker/injected engines so overlapping calls never collide.
  let serialTail = Promise.resolve();
  function serializeCall(fn) {
    const next = serialTail.then(fn, fn);
    serialTail = next.catch(() => {});
    return next;
  }

  function emit(nextStatus, nextProgress = progress, nextReason = reason) {
    status = nextStatus;
    progress = Math.max(0, Math.min(1, Number(nextProgress) || 0));
    reason = String(nextReason || "");
    try {
      onStatus?.(getStatus());
    } catch {
      // Never propagate status listener errors.
    }
  }

  function getStatus() {
    return { status, progress, reason };
  }

  const LITERT_CDN_BASE = "https://cdn.jsdelivr.net/npm/@litert-lm/core@0.15.0";

  async function loadWorkerEngine(reportProgress) {
    const ResolvedWorker = WorkerCtor !== undefined
      ? WorkerCtor
      : (typeof globalThis.Worker === "function" ? globalThis.Worker : null);
    if (typeof ResolvedWorker !== "function") return null;

    const url = workerUrl || new URL(`./local-ai-worker.js?v=${LOCAL_AI_WORKER_VERSION}`, import.meta.url);
    let worker;
    try {
      worker = new ResolvedWorker(url);
    } catch {
      return null;
    }

    let reqSeq = 1;
    let initPending = null;
    const pending = new Map();
    let closed = false;

    const rejectAll = msg => {
      const err = new Error(msg || "Local AI worker closed");
      if (initPending) {
        const p = initPending;
        initPending = null;
        p.reject(err);
      }
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    };

    const onMessage = event => {
      const msg = event?.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "progress") {
        reportProgress?.(msg.progress, msg.label || "");
        return;
      }
      if (msg.type === "init-result" && initPending && msg.id === initPending.id) {
        const p = initPending;
        initPending = null;
        if (msg.ok) p.resolve(true);
        else p.reject(new Error(msg.error || "Worker model load failed"));
        return;
      }
      if (msg.type === "result" && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.text);
        else p.reject(new Error(msg.error || "Worker generation failed"));
      }
    };

    const onError = event => {
      const detail = String(event?.message || event?.error?.message || "Local AI worker error");
      closed = true;
      rejectAll(detail);
    };

    worker.addEventListener?.("message", onMessage);
    worker.addEventListener?.("error", onError);

    try {
      const initId = reqSeq++;
      await new Promise((resolve, reject) => {
        initPending = { id: initId, resolve, reject };
        worker.postMessage({ type: "init", id: initId });
      });
    } catch (err) {
      closed = true;
      try { worker.removeEventListener?.("message", onMessage); } catch {}
      try { worker.removeEventListener?.("error", onError); } catch {}
      try { worker.terminate?.(); } catch {}
      throw err;
    }

    return {
      isWorker: true,
      generate(prompt, opts = {}) {
        if (closed || disposed) return Promise.reject(new Error("Local AI worker disposed"));
        const id = reqSeq++;
        return new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          worker.postMessage({ type: "generate", id, prompt, opts });
        });
      },
      dispose() {
        if (closed) return;
        closed = true;
        rejectAll("Local AI worker disposed");
        try { worker.postMessage({ type: "dispose", id: reqSeq++ }); } catch {}
        try { worker.removeEventListener?.("message", onMessage); } catch {}
        try { worker.removeEventListener?.("error", onError); } catch {}
        try { worker.terminate?.(); } catch {}
      },
    };
  }

  async function defaultLoadMainThreadEngine(reportProgress) {
    // Load @litert-lm/core from CDN (never bundled locally) when WebGPU is available.
    reportProgress?.(0.05);
    const mod = await import(/* @vite-ignore */ `${LITERT_CDN_BASE}/+esm`);
    const Engine = mod?.Engine;
    const loadLiteRtLm = mod?.loadLiteRtLm;
    const SamplerType = mod?.SamplerType;
    if (typeof Engine?.create !== "function" || typeof loadLiteRtLm !== "function") {
      throw new Error("LiteRT-LM CDN module missing Engine/loadLiteRtLm");
    }
    reportProgress?.(0.15);
    await loadLiteRtLm(`${LITERT_CDN_BASE}/wasm/`);
    const OPFS_FILE_NAME = "gemma4-3a08e8d94e23b814ae5414469c370c503813949acb8ceaa17e4ebf8a35af35b5.litertlm";
    const totalMb = Math.round(GEMMA4_MODEL.bytes / (1024 * 1024));
    let modelInput = null;

    // 1. Check OPFS cache first (matches proven kubernetes-webai-rag pattern).
    let opfsHandle = null;
    try {
      const storage = navigator?.storage;
      if (storage?.getDirectory) {
        const dir = await storage.getDirectory();
        opfsHandle = await dir.getFileHandle(OPFS_FILE_NAME, { create: true });
        const existing = await opfsHandle.getFile();
        if (existing.size === GEMMA4_MODEL.bytes) {
          reportProgress?.(0.92, "Loading cached Gemma 4 E2B…");
          modelInput = existing.stream();
        } else {
          const est = await storage.estimate?.();
          if (est && Number.isFinite(est.quota) && Number.isFinite(est.usage)) {
            if (est.quota - est.usage < GEMMA4_MODEL.bytes) {
              throw new Error("Insufficient browser storage for Gemma 4");
            }
          }
        }
      }
    } catch (quotaErr) {
      if (/Insufficient browser storage/i.test(String(quotaErr?.message || ""))) throw quotaErr;
      opfsHandle = null;
    }

    // 2. If not cached in OPFS, download full file to OPFS first (never pass a live
    //    redirected HTTP stream into LiteRT-LM WASM — avoids model_data.cc:368 fetch errors).
    if (!modelInput) {
      reportProgress?.(0.35, `Downloading 0/${totalMb} MB…`);
      const resp = await fetch(GEMMA4_MODEL_URL);
      if (!resp.ok || !resp.body) {
        throw new Error(`Model download failed (${resp.status})`);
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
                  reportProgress?.(0.35 + ratio * 0.57, `Downloading ${mb}/${totalMb} MB`);
                }
                controller.enqueue(chunk);
              },
            }))
            .pipeTo(writer);
          const cachedFile = await opfsHandle.getFile();
          if (cachedFile.size !== GEMMA4_MODEL.bytes) {
            throw new Error(`Incomplete download (${cachedFile.size}/${GEMMA4_MODEL.bytes})`);
          }
          await navigator?.storage?.persist?.().catch?.(() => false);
          modelInput = cachedFile.stream();
        } catch (pipeErr) {
          await writer.abort?.().catch?.(() => {});
          throw pipeErr;
        }
      } else {
        throw new Error("OPFS storage unavailable for 2 GB Gemma 4 cache");
      }
    }

    // 3. Hand verified local OPFS file stream to LiteRT-LM Engine.create.
    reportProgress?.(0.95, "Initializing WebGPU engine…");
    const rawEngine = await Engine.create({
      model: modelInput,
      mainExecutorSettings: { maxNumTokens: 2048 },
    });
    reportProgress?.(1, "");
    return {
      async generate(prompt, opts = {}) {
        const conv = await rawEngine.createConversation({
          preface: {
            messages: [{ role: "system", content: opts.systemPrompt || "Be concise." }],
            extra_context: { enable_thinking: false },
          },
          sessionConfig: {
            maxOutputTokens: Math.max(16, Math.min(256, Number(opts.maxTokens) || 120)),
            samplerParams: (Number(opts.temperature) > 0.15 && SamplerType?.TOP_P != null)
              ? {
                type: SamplerType.TOP_P,
                k: 40,
                p: 0.92,
                temperature: Math.min(1.2, Number(opts.temperature)),
                seed: Math.floor(Math.random() * 2147483647),
              }
              : (SamplerType?.GREEDY != null ? { type: SamplerType.GREEDY } : undefined),
          },
        });
        let text = "";
        try {
          if (typeof conv.sendMessageStreaming === "function") {
            for await (const chunk of conv.sendMessageStreaming(prompt)) {
              const part = typeof chunk === "string"
                ? chunk
                : typeof chunk?.content === "string"
                  ? chunk.content
                  : Array.isArray(chunk?.content)
                    ? chunk.content.filter(p => typeof p?.text === "string").map(p => p.text).join("")
                    : typeof chunk?.text === "string"
                      ? chunk.text
                      : "";
              if (!part) continue;
              text += part;
            }
          } else if (typeof conv.sendMessage === "function") {
            const res = await conv.sendMessage(prompt);
            text = typeof res === "string"
              ? res
              : typeof res?.content === "string"
                ? res.content
                : Array.isArray(res?.content)
                  ? res.content.filter(p => typeof p?.text === "string").map(p => p.text).join("")
                  : (res?.text || "");
          }
        } finally {
          try { await conv?.delete?.(); } catch {}
        }
        if (!text.trim()) throw new Error("Gemma 4 returned an empty response");
        return text;
      },
      async dispose() {
        await rawEngine.close?.();
        await rawEngine.dispose?.();
      },
    };
  }

  async function defaultLoadEngine(reportProgress) {
    // Prefer running LiteRT-LM + WebGPU + OPFS in a dedicated Web Worker so model
    // loading and token generation never block the 3D game UI / render loop.
    // Never retry a failed worker download/WASM boot on the main thread (prevents UI hangs & mobile OOM).
    const ResolvedWorker = WorkerCtor !== undefined
      ? WorkerCtor
      : (typeof globalThis.Worker === "function" ? globalThis.Worker : null);
    if (typeof ResolvedWorker === "function") {
      const workerEng = await loadWorkerEngine(reportProgress);
      if (workerEng) return workerEng;
    }
    return defaultLoadMainThreadEngine(reportProgress);
  }

  function runEngineGenerate(prompt, opts = {}) {
    if (!engine) return Promise.reject(new Error("Engine unavailable"));
    // Worker engines serialize internally (and support coalesceKey dropping);
    // main-thread / injected engines serialize via serializeCall().
    if (engine.isWorker) {
      return withTimeout(engine.generate(prompt, opts), timeoutMs);
    }
    return serializeCall(() => withTimeout(engine.generate(prompt, opts), timeoutMs));
  }

  function startBackgroundLoad() {
    if (disposed) return Promise.resolve(false);
    if (status === "ready") return Promise.resolve(true);
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      emit("checking", 0, "");
      if (!loadEngine && isMobileOrLowMemoryDevice(navigator)) {
        emit("unavailable", 0, "Mobile memory guard");
        return false;
      }
      if (!detectWebGpuSupport(navigator)) {
        emit("unavailable", 0, "WebGPU not supported");
        return false;
      }
      if (!loadEngine && typeof navigator?.gpu?.requestAdapter === "function") {
        try {
          const adapter = await navigator.gpu.requestAdapter();
          if (!adapter) {
            emit("unavailable", 0, "No WebGPU adapter");
            return false;
          }
        } catch {
          emit("unavailable", 0, "WebGPU adapter failed");
          return false;
        }
      }
      emit("loading", 0, "Loading Gemma 4 E2B");
      try {
        const loader = typeof loadEngine === "function" ? loadEngine : defaultLoadEngine;
        const loaded = await loader((p, label) => {
          if (!disposed && status === "loading") {
            emit("loading", p, label || "Loading Gemma 4 E2B");
          }
        });
        if (disposed) {
          await loaded?.dispose?.();
          return false;
        }
        if (!loaded || typeof loaded.generate !== "function") {
          emit("unavailable", 0, "Engine unavailable");
          return false;
        }
        engine = loaded;
        emit("ready", 1, "");
        return true;
      } catch (err) {
        if (!disposed) {
          const msg = String(err?.message || err || "");
          const missing = !loadEngine && /cannot find|failed to resolve|only urls with a scheme|unsupported.*scheme|module|litert-lm/i.test(msg);
          emit(missing ? "unavailable" : "error", 0, msg || "Model load failed");
        }
        return false;
      } finally {
        loadPromise = null;
      }
    })();

    return loadPromise;
  }

  async function moderateText(text) {
    const fast = fallbackModerate(text);
    if (!fast.safe) return fast;
    if (disposed || status !== "ready" || !engine) {
      return { safe: true, category: "none", reason: "", source: "fallback" };
    }
    const prompt = [
      "Classify this game team chat message for safety (harassment, hate, bullying, self-harm, scams).",
      'Reply strictly as JSON: {"safe":true,"category":"none","reason":""}',
      `Message: ${JSON.stringify(String(text || "").slice(0, 160))}`,
    ].join("\n");
    try {
      const raw = await runEngineGenerate(prompt, { maxTokens: 64, temperature: 0.1 });
      const parsed = parseModerationJson(typeof raw === "string" ? raw : raw?.text);
      if (parsed) return parsed;
    } catch {
      // Safe fallback on timeout or parse error.
    }
    return { safe: true, category: "none", reason: "", source: "fallback" };
  }

  async function replyAsNpc({
    npcName = "Guide",
    npcTitle = "",
    npcRole = "AWS Guide",
    npcRegion = "",
    npcBackground = "",
    mapName = "Cloudlands",
    playerInfo = null,
    history = [],
    message = "",
    fallbackReply = "",
  } = {}) {
    const safeFallback = String(fallbackReply || "Let's keep exploring AWS together!");
    if (disposed || status !== "ready" || !engine) {
      return { text: safeFallback, source: "fallback" };
    }
    const roleDesc = npcTitle || npcRole || "AWS Guide";
    const placeDesc = npcRegion && npcRegion !== mapName ? `${npcRegion} (${mapName})` : (npcRegion || mapName);
    const systemLines = [
      `You are ${npcName}, ${roleDesc}, stationed in ${placeDesc} inside the educational 3D RPG "The Legend of AWS Warrior".`,
      "Stay in character. Reply in 1-2 short, vivid sentences with zero thinking tags or markdown. Do not repeat earlier lines.",
    ];
    if (npcBackground) {
      systemLines.push(`Background & lore: ${String(npcBackground).slice(0, 480)}`);
    }
    if (playerInfo && typeof playerInfo === "object") {
      const parts = [];
      if (playerInfo.name) parts.push(`name="${String(playerInfo.name).slice(0, 24)}"`);
      if (playerInfo.hero) parts.push(`hero=${String(playerInfo.hero).slice(0, 20)}`);
      if (Number.isFinite(playerInfo.hp) && Number.isFinite(playerInfo.maxHp)) {
        parts.push(`HP=${Math.round(playerInfo.hp)}/${Math.round(playerInfo.maxHp)}`);
      }
      if (Number.isFinite(playerInfo.mp)) parts.push(`MP=${Math.round(playerInfo.mp)}`);
      if (Number.isFinite(playerInfo.xp)) parts.push(`XP=${Math.round(playerInfo.xp)}`);
      if (typeof playerInfo.signedIn === "boolean") {
        parts.push(playerInfo.signedIn ? "signed-in student" : "exploring guest");
      }
      if (parts.length) systemLines.push(`Player: ${parts.join(", ")}`);
    }
    const recent = Array.isArray(history) ? history.slice(-6) : [];
    const promptLines = [];
    if (recent.length) {
      promptLines.push("Recent conversation:");
      for (const turn of recent) {
        if (!turn?.text) continue;
        const speaker = turn.role === "npc" ? npcName : (playerInfo?.name || "Player");
        promptLines.push(`${speaker}: ${String(turn.text).slice(0, 200)}`);
      }
    }
    promptLines.push(`Prompt: ${String(message || "Say something fresh in character about this place or AWS.").slice(0, 220)}`);
    const prompt = promptLines.join("\n");
    try {
      const raw = await runEngineGenerate(prompt, { systemPrompt: systemLines.join("\n"), maxTokens: 120, temperature: 0.65 });
      const text = cleanReplyText(typeof raw === "string" ? raw : raw?.text);
      if (text) return { text, source: "gemma4" };
    } catch (err) {
      console.warn?.("[LocalAI] replyAsNpc failed, using fallback:", err?.message || err);
    }
    return { text: safeFallback, source: "fallback" };
  }

  async function resolveMagicCommand(transcript, alternatives = [], lang = "en-US") {
    const clean = String(transcript || "").trim();
    if (!clean || disposed || status !== "ready" || !engine) return null;
    const altList = Array.isArray(alternatives)
      ? [...new Set(alternatives.map(a => String(a || "").trim()).filter(Boolean))].slice(0, 5)
      : [];
    const normLang = String(lang || "en-US").toLowerCase();
    const isCantonese = normLang.startsWith("yue") || normLang === "zh-hk" || normLang.includes("hant");
    const isMandarin = !isCantonese && normLang.startsWith("zh");

    let systemPrompt;
    if (isCantonese) {
      systemPrompt = [
        "You are a fast Cantonese (粵語 / 繁體中文) + AWS voice-command router for the 3D RPG 'AWS Warrior'.",
        "The browser ASR runs in Cantonese (yue-Hant-HK). Match by Cantonese pronunciation (Jyutping sound-alikes) or spoken AWS service names, even when ASR writes wrong homophone characters.",
        "Reply with ONLY ONE compact JSON object and zero prose:",
        '- Cloud Arts: {"tool":"cast_cloud_art","spells":[...]} from ["lightning","fireball","frost","storm","shockwave"]:',
        "  基礎: lightning=雷切/閃電/打雷/電佢/Lambda, fireball=影分身/火球/彈性/EC2/AutoScaling, frost=無量儲存/凍住/冰封/S3, storm=結界/私有雲/開盾/VPC, shockwave=跨區復甦/補血/回血/加血",
        "  連攜: 千刃/Fargate=[lightning,fireball], 神羅/ALB=[fireball,storm], 炎呼吸/瞬閃/CloudFront=[lightning,shockwave], 天照/CloudWatch=[frost,storm], 須佐/EKS=[lightning,fireball,frost], 時空回溯/快照/EBS=[fireball,frost,storm], 地爆天星/LakeFormation=[lightning,fireball,shockwave], 基岩/隕石/Bedrock=[lightning,storm,shockwave], 極光/聖劍/Aurora=[lightning,fireball,frost,storm], 虛式茈/DynamoDB=[lightning,fireball,storm,shockwave], 伏魔御廚子/StepFunctions=[lightning,fireball,frost,shockwave], 無量空處/黑洞/SageMaker=[fireball,frost,storm,shockwave], 全域部署/地鳴/大招/絕招/奧義=[lightning,fireball,frost,storm,shockwave]",
        '- 動漫雲術: {"tool":"cast_anime_art","artId":"..."} (kms-golden-chains=金鑰鎖鏈/寶庫/KMS, shield-rho-aegis=神盾/七圓環/Shield, kinesis-stream-slash=水呼吸/串流/Kinesis, sqs-unlimited-queue=無限箭製/箭雨/SQS, direct-connect-laser=魔貫光殺/光纖/DirectConnect, cloudtrail-audit-matrix=六眼/審計/CloudTrail, glacier-deep-archive=冰川/冰河/Glacier, guardduty-threat-nova=月牙天衝/GuardDuty, transit-singularity=萬象天引/蟲洞/Transit, codepipeline-blade-rain=千本櫻/部署陣/CodePipeline)',
        '- 武器: {"tool":"switch_weapon","weapon":"Sword"|"Axe"|"Unarmed"} (劍/刀, 斧, 拳)',
        '- 動作: {"tool":"block"} (格擋/舉盾/防禦) or {"tool":"dodge"} (閃避/翻滾/躲開)',
        '- 無關語句: {"tool":"none"}',
      ].join("\n");
    } else if (isMandarin) {
      systemPrompt = [
        "You are a fast Mandarin (普通话 / 简体中文) + AWS voice-command router for the 3D RPG 'AWS Warrior'.",
        "The browser ASR runs in Mandarin (zh-CN). Match by Mandarin pronunciation (Pinyin sound-alikes) or spoken AWS service names, even when ASR writes wrong homophone characters.",
        "Reply with ONLY ONE compact JSON object and zero prose:",
        '- Cloud Arts: {"tool":"cast_cloud_art","spells":[...]} from ["lightning","fireball","frost","storm","shockwave"]:',
        "  基础: lightning=雷切/闪电/打雷/Lambda, fireball=影分身/火球/弹性/EC2/AutoScaling, frost=无量存储/冻住/冰封/S3, storm=结界/私有云/开盾/VPC, shockwave=跨区复苏/补血/回血/加血",
        "  连携: 千刃/Fargate=[lightning,fireball], 神罗/ALB=[fireball,storm], 炎呼吸/瞬闪/CloudFront=[lightning,shockwave], 天照/CloudWatch=[frost,storm], 须佐/EKS=[lightning,fireball,frost], 时空回溯/快照/EBS=[fireball,frost,storm], 地爆天星/LakeFormation=[lightning,fireball,shockwave], 基岩/陨石/Bedrock=[lightning,storm,shockwave], 极光/圣剑/Aurora=[lightning,fireball,frost,storm], 虚式茈/DynamoDB=[lightning,fireball,storm,shockwave], 伏魔御厨子/StepFunctions=[lightning,fireball,frost,shockwave], 无量空处/黑洞/SageMaker=[fireball,frost,storm,shockwave], 全域部署/地鸣/大招/绝招/奥义=[lightning,fireball,frost,storm,shockwave]",
        '- 动漫云术: {"tool":"cast_anime_art","artId":"..."} (kms-golden-chains=密钥锁链/宝库/KMS, shield-rho-aegis=神盾/七圆环/Shield, kinesis-stream-slash=水呼吸/串流/Kinesis, sqs-unlimited-queue=无限箭制/箭雨/SQS, direct-connect-laser=魔贯光杀/光纤/DirectConnect, cloudtrail-audit-matrix=六眼/审计/CloudTrail, glacier-deep-archive=冰川/冰河/Glacier, guardduty-threat-nova=月牙天冲/GuardDuty, transit-singularity=万象天引/虫洞/Transit, codepipeline-blade-rain=千本樱/部署阵/CodePipeline)',
        '- 武器: {"tool":"switch_weapon","weapon":"Sword"|"Axe"|"Unarmed"} (剑/刀, 斧, 拳)',
        '- 动作: {"tool":"block"} (格挡/举盾/防御) or {"tool":"dodge"} (闪避/翻滚/躲开)',
        '- 无关语句: {"tool":"none"}',
      ].join("\n");
    } else {
      systemPrompt = [
        "You are a fast English voice-command router for the 3D RPG 'AWS Warrior'.",
        "The browser ASR runs in English (en-US). Match by English pronunciation / sound-alikes even when ASR mishears or misspells AWS or combat words.",
        "Reply with ONLY ONE compact JSON object and zero prose:",
        '- Cloud Arts: {"tool":"cast_cloud_art","spells":[...]} from ["lightning","fireball","frost","storm","shockwave"]:',
        "  Base: lightning=Lambda/Lightning/Thunder/Zap, fireball=AutoScaling/EC2/Fireball/Clone, frost=S3/Storage/Frost/Freeze/Ice, storm=VPC/Barrier/Ward, shockwave=Recovery/CrossRegion/Heal",
        "  Combos: Fargate/ECS/Barrage=[lightning,fireball], ALB/AlmightyPush=[fireball,storm], CloudFront/EdgeFlash=[lightning,shockwave], CloudWatch/Amaterasu=[frost,storm], EKS/Susanoo=[lightning,fireball,frost], EBS/TimeRewind=[fireball,frost,storm], LakeFormation/PlanetaryDevastation=[lightning,fireball,shockwave], Bedrock/TitanMeteor/Meteor=[lightning,storm,shockwave], Aurora/Excalibur=[lightning,fireball,frost,storm], DynamoDB/Singularity/HollowPurple=[lightning,fireball,storm,shockwave], StepFunctions/Shrine=[lightning,fireball,frost,shockwave], SageMaker/InfiniteVoid/BlackHole=[fireball,frost,storm,shockwave], Ultimate/GlobalDeployment/Rumbling=[lightning,fireball,frost,storm,shockwave]",
        '- Anime AWS Arts: {"tool":"cast_anime_art","artId":"..."} (kms-golden-chains=KMS/GoldenChain, shield-rho-aegis=ShieldAdvanced/Aegis, kinesis-stream-slash=Kinesis/WaterBreathing, sqs-unlimited-queue=SQS/ArrowRain, direct-connect-laser=DirectConnect/Laser/FiberBeam, cloudtrail-audit-matrix=CloudTrail/SixEyes, glacier-deep-archive=Glacier/DeepArchive, guardduty-threat-nova=GuardDuty/ThreatNova, transit-singularity=TransitGateway/Wormhole, codepipeline-blade-rain=CodePipeline/BladeRain)',
        '- Weapon: {"tool":"switch_weapon","weapon":"Sword"|"Axe"|"Unarmed"}',
        '- Action: {"tool":"block"} (block/parry/guard) or {"tool":"dodge"} (dodge/roll/evade)',
        '- Unrelated speech: {"tool":"none"}',
      ].join("\n");
    }
    const extraAlts = altList.filter(a => a !== clean);
    const prompt = extraAlts.length
      ? `Spoken transcript: ${JSON.stringify(clean.slice(0, 160))}\nOther ASR phonetic candidates: ${JSON.stringify(extraAlts.slice(0, 4))}\nJSON:`
      : `Spoken transcript: ${JSON.stringify(clean.slice(0, 160))}\nJSON:`;
    try {
      const raw = await runEngineGenerate(prompt, {
        systemPrompt,
        maxTokens: 64,
        temperature: 0.05,
        coalesceKey: "voice-cast",
      });
      return parseMagicToolJson(typeof raw === "string" ? raw : raw?.text);
    } catch {
      return null;
    }
  }

  function dispose() {
    disposed = true;
    const prev = engine;
    engine = null;
    try {
      prev?.dispose?.();
    } catch {
      // Ignore dispose errors.
    }
    emit("idle", 0, "");
  }

  return {
    startBackgroundLoad,
    moderateText,
    replyAsNpc,
    resolveMagicCommand,
    getStatus,
    dispose,
  };
}
