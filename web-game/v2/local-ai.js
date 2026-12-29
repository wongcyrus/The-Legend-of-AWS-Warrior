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

export function createLocalAiManager({
  onStatus = null,
  loadEngine = null,
  navigator = globalThis.navigator,
  timeoutMs = 30000,
} = {}) {
  let status = "idle"; // "idle" | "checking" | "loading" | "ready" | "unavailable" | "error"
  let progress = 0;
  let reason = "";
  let engine = null;
  let loadPromise = null;
  let disposed = false;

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

  async function defaultLoadEngine(reportProgress) {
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
            samplerParams: SamplerType?.GREEDY != null ? { type: SamplerType.GREEDY } : undefined,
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

  function startBackgroundLoad() {
    if (disposed) return Promise.resolve(false);
    if (status === "ready") return Promise.resolve(true);
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      emit("checking", 0, "");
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
      const raw = await withTimeout(
        engine.generate(prompt, { maxTokens: 64, temperature: 0.1 }),
        timeoutMs,
      );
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
      const raw = await withTimeout(
        engine.generate(prompt, { systemPrompt: systemLines.join("\n"), maxTokens: 120, temperature: 0.65 }),
        timeoutMs,
      );
      const text = cleanReplyText(typeof raw === "string" ? raw : raw?.text);
      if (text) return { text, source: "gemma4" };
    } catch (err) {
      console.warn?.("[LocalAI] replyAsNpc failed, using fallback:", err?.message || err);
    }
    return { text: safeFallback, source: "fallback" };
  }

  async function resolveMagicCommand(transcript, alternatives = []) {
    const clean = String(transcript || "").trim();
    if (!clean || disposed || status !== "ready" || !engine) return null;
    const altList = Array.isArray(alternatives)
      ? [...new Set(alternatives.map(a => String(a || "").trim()).filter(Boolean))].slice(0, 5)
      : [];
    const systemPrompt = [
      "You are a fast phonetic voice-command router for the 3D RPG 'AWS Warrior'.",
      "The transcript comes from noisy browser speech recognition (English, Cantonese/粵語, or Mandarin/普通話).",
      "PRIORITIZE PRONUNCIATION / SOUND-ALIKE MATCHING over exact characters or spelling:",
      "- Match Cantonese Jyutping, Mandarin Pinyin, and English phonetic near-matches even when the ASR wrote completely different homophone characters.",
      "- Examples of sound-alike matches:",
      '  "藍打"/"雷七"/"來切"/"lamba"/"lander" -> {"tool":"cast_cloud_art","spells":["lightning"]}',
      '  "引分身"/"火求"/"easy two"/"auto scale" -> {"tool":"cast_cloud_art","spells":["fireball"]}',
      '  "動住"/"冰洞"/"s three"/"freze" -> {"tool":"cast_cloud_art","spells":["frost"]}',
      '  "潔界"/"開盾"/"v p c"/"bpc" -> {"tool":"cast_cloud_art","spells":["storm"]}',
      '  "回雪"/"保血"/"家血"/"heeling" -> {"tool":"cast_cloud_art","spells":["shockwave"]}',
      '  "地名"/"低鳴"/"大朝"/"rumble" -> {"tool":"cast_cloud_art","spells":["lightning","fireball","frost","storm","shockwave"]}',
      '  "雞岩"/"雲石"/"metior" -> {"tool":"cast_cloud_art","spells":["frost","shockwave"]}',
      '  "神頓"/"神登"/"aeges" -> {"tool":"cast_anime_art","artId":"shield-rho-aegis"}',
      '  "千人"/"forgate" -> {"tool":"cast_cloud_art","spells":["lightning","fireball"]}',
      '  "吉光"/"勝劍"/"arora" -> {"tool":"cast_cloud_art","spells":["lightning","fireball","frost","storm"]}',
      "Reply with ONLY ONE compact JSON object and zero explanation:",
      '- Base spells (combine 2-5 for combos/ultimates): {"tool":"cast_cloud_art","spells":[...]} where spells are from ["lightning","fireball","frost","storm","shockwave"]',
      "  lightning=Lambda/雷切/閃電/打雷/zap, fireball=AutoScaling/EC2/影分身/火球/fire, frost=S3/Storage/冰/凍住/freeze, storm=VPC/Barrier/結界/開盾, shockwave=Recovery/回血/補血/加血/heal",
      "  Combos: Fargate/ECS/千刃=[lightning,fireball], DynamoDB/HollowPurple/虛式茈=[lightning,frost], Bedrock/Meteor/基岩/隕石=[frost,shockwave], ALB/AlmightyPush/神羅=[fireball,storm], CloudFront/炎呼吸/瞬閃=[lightning,shockwave], CloudWatch/Amaterasu/天照=[frost,storm], EKS/Susanoo/須佐=[lightning,fireball,frost], EBS/TimeRewind/時空回溯=[fireball,frost,storm], LakeFormation/地爆天星=[lightning,fireball,shockwave], Aurora/Excalibur/極光聖劍=[lightning,fireball,frost,storm], StepFunctions/Shrine/伏魔御廚子=[lightning,fireball,frost,shockwave], SageMaker/Void/無量空處/黑洞=[fireball,frost,storm,shockwave], Ultimate/GlobalDeployment/Rumbling/全域部署/地鳴/大招=[lightning,fireball,frost,storm,shockwave]",
      '- Anime AWS arts: {"tool":"cast_anime_art","artId":"..."} (kms-golden-chains=KMS/金鑰/鎖鏈/寶庫, shield-rho-aegis=Shield/Aegis/神盾/七圓環, kinesis-stream-slash=Kinesis/水呼吸/串流, sqs-unlimited-queue=SQS/無限箭製/箭雨, direct-connect-laser=DirectConnect/光纖/魔貫/雷射, cloudtrail-audit-matrix=CloudTrail/六眼/審計, glacier-deep-archive=Glacier/冰川/冰河, guardduty-threat-nova=GuardDuty/月牙天衝, transit-singularity=Transit/萬象天引/蟲洞, codepipeline-blade-rain=CodePipeline/千本櫻/部署陣)',
      '- Weapon swap: {"tool":"switch_weapon","weapon":"Sword"|"Axe"|"Unarmed"}',
      '- Defense/move: {"tool":"block"} (格擋/舉盾/parry) or {"tool":"dodge"} (閃避/翻滾/roll)',
      '- Only return {"tool":"none"} if the speech clearly has no phonetic or semantic resemblance to any combat command.',
    ].join("\n");
    const extraAlts = altList.filter(a => a !== clean);
    const prompt = extraAlts.length
      ? `Spoken transcript: ${JSON.stringify(clean.slice(0, 160))}\nOther ASR phonetic candidates: ${JSON.stringify(extraAlts.slice(0, 4))}\nJSON:`
      : `Spoken transcript: ${JSON.stringify(clean.slice(0, 160))}\nJSON:`;
    try {
      const raw = await withTimeout(
        engine.generate(prompt, { systemPrompt, maxTokens: 64, temperature: 0.05 }),
        timeoutMs,
      );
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
