> **12-Part Technical Blog Series:** **Part 12 (This Post)** is a deep-dive hands-on guide to building **Hands-Free Voice Cast Mode** and **Live In-Character NPC Chat** with **On-Device Local WebAI (`Gemma 4 E2B` on WebGPU via `@litert-lm/core` and OPFS)** inside a vanilla-JS 3D Action RPG—with full production code, Chrome Web Speech battle scars, and **$0.00/token** local inference economics. Read the full series starting from [Part 1 (The Game)](https://builder.aws.com/content/3LS44Q4LyiYOfUK1aatHL43DMUC), [Part 2 (Zero-Trust AgentCore Design)](https://builder.aws.com/content/3LSIrGdoptFKZ6lJxQv2Vj4lwat), [Part 5 (3D RPG Labs & Trilingual UI)](https://builder.aws.com/content/3NdXRpqU2d0OrNodoCtW80Rb1rj/the-legend-of-aws-warrior-part-5-3d-rpg-labs-playing-real-aws-labs-trilingual-ui-and-cc0-bgm), [Part 7 (150-Player Co-op MicroVMs)](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms), and [Part 11 (Fail-Fast Pricing & Voice Q&A)](https://builder.aws.com/content/3NdlaF0faoCY36ReyHF8Kyptb6e/the-legend-of-aws-warrior-part-11-cost-and-voice-qa-fail-fast-aws-pricing-and-ergo-10-voice-qanda).

## Why Build Hands-Free Voice Cast on Local WebAI?

In **The Legend of AWS Warrior V2**, students earn Magic Points (MP) by completing real AWS labs and spoken architecture explanations, then spend that MP to unleash **28 Anime × AWS Cloud Arts** across 7 3D realms—from **Event-Driven λ** (`AWS Lambda`, 12 MP) up to **Aurora Excalibur** (`Amazon Aurora`, 62 MP) and the 5-rune Rank EX ultimates **Global Deployment** and **Hyperscale Rumbling** (87 MP).

Clicking through 28 spells mid-boss fight breaks immersion—and shouting anime move names like *"Unleash Aurora Excalibur!"* or *「誓約勝利，發動極光聖劍！」* while dodging boss shockwaves is half the fun of an Action RPG.

Sending every interim voice transcript from 150 concurrent classroom players to a cloud LLM for real-time combat routing, however, has three fatal flaws:

1. **Unacceptable combat latency:** Network round-trips (`400–1,200 ms`) make dodging or blocking by voice feel sluggish.
2. **Unbounded token spend:** Continuous microphone listening generates dozens of partial utterances per minute per student.
3. **Privacy & zero-PII boundaries:** Casual classroom chatter picked up by an open mic should never leave the student's browser.

Our solution is a **Two-Tier Hybrid Local Voice Pipeline** that runs **100% inside the browser** at **$0.00 inference cost**, while still enforcing **Zero-Trust server-side MP authorization** (`POST /voice/casts`) whenever a Cloud Art actually fires:

- **Tier 1 (0 ms, works on every browser):** Streaming `Web Speech API` (`maxAlternatives = 5`) paired with UI-language-scoped keyword matching and bounded Damerau-Levenshtein phonetic matching.
- **Tier 2 (On-Device WebGPU fallback):** Optional local **Gemma 4 E2B** (`gemma-4-E2B-it-web.litertlm`, `2.0 GB` cached permanently in browser **OPFS**) loaded via `@litert-lm/core` WebGPU, receiving all 5 browser ASR phonetic candidates and returning a strictly validated JSON tool call.

---

## Live Demo

Watch hands-free Voice Cast Mode and on-device **Gemma 4 E2B WebGPU** running live in the browser before diving into the architecture and code:

<Youtube id="Byb5F1puau8" />

---

## Architecture Overview

> **[INSERT IMAGE: `docs/images/part12_voice_cast_local_webai_architecture.jpg` — Upload via AWS Builder Center's Insert Image button so it hosts on `prod-assets.cosmic.aws.dev` and avoids HTTP 422 `INVALID_ASSET_DOMAIN`.]**

*Two-Tier Hybrid Local Voice Pipeline: 0 ms client-side phonetic/keyword matching + on-device Gemma 4 E2B WebGPU fallback backed by OPFS cache, feeding a strict JSON tool allowlist and Zero-Trust AWS Lambda/DynamoDB MP authorization.*

Notice the strict security separation between **client-side intent parsing** and **cloud-side game authority**:

- **Local WebAI decides *what* the player tried to say** (intent routing, NPC small talk, optional chat pre-filtering).
- **AWS Lambda + DynamoDB still decide *whether* the player has enough MP** to cast the spell (`POST /voice/casts`), and **never trust client-side LLM output for graded tasks** (Voice Practice & Q&A still run through the Zero-Trust AgentCore pipeline from Part 2).

---

## Step 1: Running Local WebAI (Gemma 4 E2B) in Any Vanilla-JS Web App

Our entire local AI engine lives in a single zero-bundler ES module: [`web-game/v2/local-ai.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/local-ai.js). You do not need Vite, Webpack, or a backend proxy to run it—just WebGPU in a modern Chromium browser.

### 1.1 Safe WebGPU Detection & Non-Blocking Background Load

Never block initial page render or crash on Safari/iPad/older laptops without WebGPU. Check `navigator.gpu.requestAdapter()` safely, load `@litert-lm/core` dynamically from CDN only when WebGPU is present, and degrade gracefully to Tier-1 keyword matching everywhere else:

```javascript
export const GEMMA4_MODEL = Object.freeze({
  id: "litert-community/gemma-4-E2B-it-litert-lm",
  revision: "cbb97a3e73fd566bd089ca762461458c78ed4761",
  file: "gemma-4-E2B-it-web.litertlm",
  bytes: 2008432640, // Exact byte count for OPFS cache verification
});

export const GEMMA4_MODEL_URL =
  `https://huggingface.co/${GEMMA4_MODEL.id}/resolve/${GEMMA4_MODEL.revision}/${GEMMA4_MODEL.file}`;

export function detectWebGpuSupport(nav = globalThis.navigator) {
  try {
    return Boolean(nav?.gpu && typeof nav.gpu.requestAdapter === "function");
  } catch {
    return false;
  }
}
```

Pinning both the exact Hugging Face commit `revision` and exact `bytes` (`2,008,432,640` bytes ≈ `1,915 MB`) guarantees deterministic cache hits and catches interrupted downloads before handing the file to WASM.

### 1.2 OPFS Cache-First Download (Fixing `model_data.cc:368`)

One of the hardest WebAI production pitfalls with **LiteRT-LM WASM** is passing a live redirected Hugging Face `fetch()` stream directly into `Engine.create()`. Hugging Face serves large `.litertlm` weights through multi-hop CDN redirects, which frequently triggers WASM `model_data.cc:368` fetch/range errors and forces a 2 GB re-download on every refresh.

The fix is to **stream the model into the browser's Origin Private File System (OPFS) first** using a `TransformStream` for live MB progress, verify `cachedFile.size === GEMMA4_MODEL.bytes`, call `navigator.storage.persist()`, and then pass `cachedFile.stream()` into `Engine.create()`:

```javascript
const LITERT_CDN_BASE = "https://cdn.jsdelivr.net/npm/@litert-lm/core@0.15.0";

async function defaultLoadEngine(reportProgress) {
  const mod = await import(/* @vite-ignore */ `${LITERT_CDN_BASE}/+esm`);
  const { Engine, loadLiteRtLm, SamplerType } = mod;

  await loadLiteRtLm(`${LITERT_CDN_BASE}/wasm/`);

  const OPFS_FILE_NAME = "gemma4-e2b-it-web.litertlm";
  const totalMb = Math.round(GEMMA4_MODEL.bytes / (1024 * 1024));
  let modelInput = null;
  let opfsHandle = null;

  // 1. Check OPFS cache first (instant reload on repeat visits)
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
      if (est && (est.quota - est.usage) < GEMMA4_MODEL.bytes) {
        throw new Error("Insufficient browser storage for Gemma 4");
      }
    }
  }

  // 2. Download to OPFS with live progress before initializing WASM
  if (!modelInput) {
    const resp = await fetch(GEMMA4_MODEL_URL);
    if (!resp.ok || !resp.body) throw new Error(`Download failed (${resp.status})`);
    let received = 0;
    const writer = await opfsHandle.createWritable();
    await resp.body
      .pipeThrough(new TransformStream({
        transform(chunk, controller) {
          received += chunk.byteLength || 0;
          const ratio = Math.min(1, received / GEMMA4_MODEL.bytes);
          reportProgress?.(0.35 + ratio * 0.57, `Downloading ${Math.round(received / 1048576)}/${totalMb} MB`);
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
  }

  // 3. Hand verified local OPFS file stream to LiteRT-LM WebGPU Engine
  const rawEngine = await Engine.create({
    model: modelInput,
    mainExecutorSettings: { maxNumTokens: 2048 },
  });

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
        for await (const chunk of conv.sendMessageStreaming(prompt)) {
          text += typeof chunk === "string" ? chunk : (chunk?.text || chunk?.content || "");
        }
      } finally {
        await conv?.delete?.(); // Critical: free KV-cache VRAM after every call!
      }
      return text;
    },
    async dispose() {
      await rawEngine.close?.();
      await rawEngine.dispose?.();
    },
  };
}
```

Three production details in that `generate()` wrapper matter enormously on consumer GPUs:

1. **`extra_context: { enable_thinking: false }`:** Gemma 4 supports chain-of-thought thinking tokens. Disabling thinking for real-time voice command routing cuts output tokens from `150+` down to `≈15` tokens (`{"tool":"cast_cloud_art","spells":["lightning"]}`), turning latency from seconds into a fraction of a second.
2. **`SamplerType.GREEDY` + `maxOutputTokens: 64`:** Deterministic greedy decoding eliminates random JSON syntax glitches and bounds worst-case inference time.
3. **`finally { await conv?.delete?.(); }`:** Every LiteRT-LM conversation allocates GPU KV-cache buffers. Always delete the conversation in a `finally` block so long gaming sessions never leak WebGPU memory.

---

## Step 2: Designing a Fast, Language-Scoped Phonetic Router Prompt

Our first prompt tried to handle English, Cantonese, and Mandarin all at once inside a single system prompt, and even hardcoded 10 pronunciation lookup examples. Testing live revealed two problems:

1. **Mixed-language prompt pollution:** When the browser ASR is locked to `en-US`, stuffing Traditional and Simplified Chinese characters into the system prompt wastes prefill tokens and confuses a 2B model.
2. **Hardcoding pronunciation examples doesn't scale:** Gemma 4 E2B already understands Cantonese Jyutping, Mandarin Pinyin, and English phonetics natively.

Instead, `resolveMagicCommand(transcript, alternatives, lang)` builds a **dedicated single-language system prompt** matching the active UI language (`en-US`, `yue-Hant-HK`, or `zh-CN`), passes **all up-to-5 browser ASR phonetic candidates**, and lets Gemma 4 reason phonetically on its own:

<SimpleTabs>

<SimpleTab name="English (en-US)">

```text
You are a fast English voice-command router for the 3D RPG 'AWS Warrior'.
The browser ASR runs in English (en-US). Match by English pronunciation / sound-alikes
even when ASR mishears or misspells AWS or combat words.
Reply with ONLY ONE compact JSON object and zero prose:
- Cloud Arts: {"tool":"cast_cloud_art","spells":[...]} from ["lightning","fireball","frost","storm","shockwave"]:
  Base: lightning=Lambda/Lightning/Thunder/Zap, fireball=AutoScaling/EC2/Fireball/Clone,
        frost=S3/Storage/Frost/Freeze/Ice, storm=VPC/Barrier/Ward, shockwave=Recovery/CrossRegion/Heal
  Combos: Fargate/ECS/Barrage=[lightning,fireball], ALB/AlmightyPush=[fireball,storm],
          Bedrock/TitanMeteor/Meteor=[lightning,storm,shockwave], Aurora/Excalibur=[lightning,fireball,frost,storm],
          DynamoDB/HollowPurple=[lightning,fireball,storm,shockwave], Ultimate/Rumbling=[all 5] ...
- Anime AWS Arts: {"tool":"cast_anime_art","artId":"..."}
- Weapon: {"tool":"switch_weapon","weapon":"Sword"|"Axe"|"Unarmed"}
- Action: {"tool":"block"} or {"tool":"dodge"}
- Unrelated speech: {"tool":"none"}
```

</SimpleTab>

<SimpleTab name="Cantonese (yue-Hant-HK)">

```text
You are a fast Cantonese (粵語 / 繁體中文) + AWS voice-command router for the 3D RPG 'AWS Warrior'.
The browser ASR runs in Cantonese (yue-Hant-HK). Match by Cantonese pronunciation
(Jyutping sound-alikes) or spoken AWS service names, even when ASR writes wrong homophone characters.
Reply with ONLY ONE compact JSON object and zero prose:
- Cloud Arts: {"tool":"cast_cloud_art","spells":[...]}
  基礎: lightning=雷切/閃電/打雷/電佢/Lambda, fireball=影分身/火球/彈性/EC2/AutoScaling,
        frost=無量儲存/凍住/冰封/S3, storm=結界/私有雲/開盾/VPC, shockwave=跨區復甦/補血/回血/加血
  連攜: 千刃/Fargate, 神羅/ALB, 基岩/隕石/Bedrock, 極光/聖劍/Aurora, 虛式茈/DynamoDB, 全域部署/地鳴/大招 ...
- 動漫雲術: {"tool":"cast_anime_art","artId":"..."} (神盾/七圓環, 金鑰鎖鏈/寶庫, 水呼吸/串流, 冰川 ...)
- 武器 / 動作 / 無關語句: {"tool":"switch_weapon"|"block"|"dodge"|"none"}
```

</SimpleTab>

<SimpleTab name="Mandarin (zh-CN)">

```text
You are a fast Mandarin (普通话 / 简体中文) + AWS voice-command router for the 3D RPG 'AWS Warrior'.
The browser ASR runs in Mandarin (zh-CN). Match by Mandarin pronunciation
(Pinyin sound-alikes) or spoken AWS service names, even when ASR writes wrong homophone characters.
Reply with ONLY ONE compact JSON object and zero prose:
- Cloud Arts: {"tool":"cast_cloud_art","spells":[...]}
  基础: lightning=雷切/闪电/打雷/Lambda, fireball=影分身/火球/弹性/EC2/AutoScaling,
        frost=无量存储/冻住/冰封/S3, storm=结界/私有云/开盾/VPC, shockwave=跨区复苏/补血/回血/加血
  连携: 千刃/Fargate, 神罗/ALB, 基岩/陨石/Bedrock, 极光/圣剑/Aurora, 虚式茈/DynamoDB, 全域部署/地鸣/大招 ...
- 动漫云术: {"tool":"cast_anime_art","artId":"..."} (神盾/七圆环, 密钥锁链/宝库, 水呼吸/串流, 冰川 ...)
- 武器 / 动作 / 无关语句: {"tool":"switch_weapon"|"block"|"dodge"|"none"}
```

</SimpleTab>

</SimpleTabs>

### Strict Allowlist Validation (Zero Hallucinations)

Never execute raw LLM JSON directly. Every response from Gemma 4 passes through `parseMagicToolJson()`, which extracts the first JSON object and enforces strict `Set` allowlists on tools, spell IDs, anime art IDs, and weapons:

```javascript
function parseMagicToolJson(raw) {
  if (typeof raw !== "string") return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed;
  try { parsed = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }

  const validSpells = new Set(["lightning", "fireball", "frost", "storm", "shockwave"]);
  const validAnimeArts = new Set([
    "kms-golden-chains", "shield-rho-aegis", "kinesis-stream-slash", "sqs-unlimited-queue",
    "direct-connect-laser", "cloudtrail-audit-matrix", "glacier-deep-archive",
    "guardduty-threat-nova", "transit-singularity", "codepipeline-blade-rain",
  ]);
  const validWeapons = new Map([["sword", "Sword"], ["axe", "Axe"], ["unarmed", "Unarmed"]]);

  const tool = String(parsed?.tool || "").trim();
  if (tool === "cast_anime_art" && typeof parsed.artId === "string") {
    const artId = parsed.artId.trim().toLowerCase();
    return validAnimeArts.has(artId) ? { tool: "cast_anime_art", artId } : null;
  }
  if (tool === "cast_cloud_art" && Array.isArray(parsed.spells)) {
    const spells = [...new Set(parsed.spells.map(s => String(s).trim().toLowerCase()))]
      .filter(id => validSpells.has(id));
    return spells.length ? { tool: "cast_cloud_art", spells } : null;
  }
  if (tool === "switch_weapon" && typeof parsed.weapon === "string") {
    const weapon = validWeapons.get(parsed.weapon.trim().toLowerCase());
    return weapon ? { tool: "switch_weapon", weapon } : null;
  }
  if (tool === "block" || tool === "dodge") return { tool };
  return null; // Rejects {"tool":"none"} and any hallucinated tool/spell
}
```

---

## Step 3: The Live Debug Story — 6 Real Bugs We Hit While Recording the Demo

Unit tests passed on day one, yet the moment we turned on a real microphone to record a gameplay demo, **six subtle browser, ASR, and prompt bugs** surfaced one after another across nine rapid iterations (`v20261229-130` → `v20261229-139`). Walking through the real debug timeline is the fastest way to save yourself hours when building browser voice + WebAI apps:

### Bug 1: The Silent `onStatus` Object Bug ("I Clicked Voice Cast and Nothing Happened")

**Symptom:** Clicking `🎤 Voice Cast` actually started the microphone, yet the button never turned red (`🔴 Voice Cast ON`) and the live `Heard: "..."` transcript pill stayed hidden.

**Root Cause:** `createVoiceCastController` emitted a rich status object `{ status: "listening", active: true, lang }`, while `main.js` compared the object directly against a string:

```javascript
// Before (broken: info is an object, so info === "listening" is ALWAYS false!)
onStatus: st => {
  const active = st === "listening";
  if (!active && pill) pill.hidden = true;
}

// After (unwraps status + tracks paused/reconnecting + localized UI language badge)
onStatus: info => {
  const st = typeof info === "string" ? info : info?.status;
  const paused = st === "paused" || Boolean(info?.paused);
  const active = typeof info === "object" && info !== null && "active" in info
    ? Boolean(info.active)
    : st === "listening";
}
```

### Bug 2: Chrome Silently Halted Voice Input After 10–60 Seconds

**Symptom:** Voice Cast worked for the first couple of casts, then stopped responding entirely with no error on screen.

**Root Cause:** Chrome's cloud `SpeechRecognition` automatically ends sessions after brief silence (`no-speech` → `onend`), transient `network` blips, or ≈60 seconds of continuous listening. Re-calling `rec.start()` on the **same** instance after an error often threw `InvalidStateError`—and our `catch` block set `active = false`, permanently killing Voice Cast! Even when `rec.start()` succeeded, it never re-emitted `"listening"`.

**Fix:** Keep `active = true` across transient errors (`no-speech`, `aborted`, `network`, `audio-capture`), spawn a **fresh** `SpeechRecognition` instance with exponential backoff (`120 ms` → `250 ms` → `500 ms` → `1,000 ms`), re-emit `"listening"` in `rec.onstart`, and run a **45-second silent-stall watchdog** that recycles Chrome's session if it ever stops emitting events. Only explicit Stop or `not-allowed` disables Voice Cast.

### Bug 3: Mixed Languages + Hardcoded Pronunciation Examples Confused Detection

**Symptom:** With English, Cantonese, and Mandarin triggers all mixed into one prompt, recognition was sluggish and noisy; switching the UI language didn't immediately switch the Voice Cast button or `SpeechRecognition.lang`; and putting 10 hardcoded pronunciation lookup examples into Gemma 4's prompt bloated prefill tokens unnecessarily.

**Fix:**
1. Wired `this.syncVoiceCastLanguage()` directly into `refreshLocalizedUI()`, immediately updating `SpeechRecognition.lang` (`en-US` / `yue-Hant-HK` / `zh-CN`), localizing the button & transcript pill (`🔴 語音施法 (粵)` / `聽到：「…」`, `🔴 语音施法 (普)`, `🔴 Voice Cast (EN)`), and scoping Tier-1 keyword matching to the active language.
2. Split Gemma 4's `resolveMagicCommand()` into **three lean, dedicated single-language system prompts** (zero CJK tokens in `en-US` mode, zero hardcoded pronunciation lookup tables—trusting Gemma 4's native Jyutping / Pinyin / English phonetic reasoning across all 5 ASR candidates).

### Bug 4: Single-Microphone Contention with Graded Voice Practice Tasks

**Symptom:** Right after adding the auto-restart loop in Bug 2, we audited how Voice Cast interacted with our graded **Voice Practice / Q&A** dialog (`#voice-desktop-dialog`) and **NPC chat mic** (`#rpg-chat-mic`). Because Chrome only allows **one active `SpeechRecognition` per tab**, opening a graded Voice Task would abort Voice Cast—and our new auto-restart loop would steal the microphone right back 120 ms later! Worse, reading *"Amazon S3"* or *"AWS Lambda"* aloud during a graded Voice Task could fire spells in the background.

**Fix:** Added reference-counted `pause(reason)` / `resume(reason)` plus a `shouldSuppress()` safety net:

```javascript
// In voice-cast.js: immediately abort recognition & stop restart/watchdog timers
function pause(reason = "external") {
  pauseReasons.add(String(reason || "external"));
  if (active) {
    resumeAfterPause = true;
    teardownRecognition({ abort: true });
    if (!disposed) emitStatus("paused", reason);
  }
}

function resume(reason = "external") {
  pauseReasons.delete(String(reason || "external"));
  if (pauseReasons.size > 0 || disposed) return;
  if (active && resumeAfterPause) {
    resumeAfterPause = false;
    attachAndStart();
  }
}

// In voice-practice.js: yield microphone cleanly while Voice Task dialog is open
if (!dialog.open) dialog.showModal();
game.bgm?.setVoiceDuck?.(true);
game.voiceCast?.pause?.("voice-practice");
// ...and on dialog close:
game.bgm?.setVoiceDuck?.(false);
game.voiceCast?.resume?.("voice-practice");
```

Now Voice Cast switches cleanly to `⏸ 語音施法 (粵)` / `⏸ Voice Cast (EN)` the moment a student opens a graded Voice Task or clicks the NPC mic, and resumes automatically once they return to combat. In addition, **Voice Task Stealth** (`v20261229-150`) automatically prevents nearby monsters from detecting or attacking the hero while the Voice Task dialog is open so learners never lose HP mid-answer.

### Bug 5: Isolated 2-Character Words Failed—Distinct Battle-Cry Phrases Worked

**Symptom:** Even with 5 ASR alternatives and Gemma 4 ready, speaking an isolated 2-character Cantonese word like `神盾` or `千刃` frequently caused Chrome's language model (which has zero sentence context) to guess common everyday homophones.

**Discovery & Fix:** Speaking a **short distinct 4–8 character anime battle cry** (or 2–5 word English phrase) gave Chrome's acoustic and language model rich phrase context and immediately raised first-try hit rates. We rewrote the Combat Guide (`戰鬥指南` → `語音施法`) across all three locales to showcase short battle-cry sentences instead of bare words, and verified every single example phrase across all three locale JSONs in automated tests:

| UI Language | Short Battle-Cry Phrase | Cloud Art Triggered | MP |
| - | - | - | - |
| `en` (`en-US`) | `"Cast Lambda lightning!"` | Event-Driven λ | 12 |
| `en` (`en-US`) | `"Drop Bedrock titan meteor!"` | Bedrock Titan Meteor | 52 |
| `en` (`en-US`) | `"Unleash Aurora Excalibur!"` | Aurora Excalibur | 62 |
| `en` (`en-US`) | `"Unleash global deployment rumbling ultimate!"` | Rank EX Ultimate | 87 |
| `zh-HK` (`yue-Hant-HK`) | `「出招，閃電雷切！」` | 瞬式・事件雷切 | 12 |
| `zh-HK` (`yue-Hant-HK`) | `「天礙震星，召喚基岩隕石！」` | 天礙震星・基岩星隕 | 52 |
| `zh-HK` (`yue-Hant-HK`) | `「誓約勝利，發動極光聖劍！」` | 誓約勝利・極光聖劍 | 62 |
| `zh-HK` (`yue-Hant-HK`) | `「發動終極奧義，全域部署地鳴大招！」` | 全域部署 / 地鳴踏境 | 87 |

While auditing that demo cheat sheet against `magic.js`, we also caught two stale combo recipes (`Bedrock / 隕石` and `DynamoDB / 虛式茈`) that still pointed at old 2-rune combinations from before the 28-art rebalance—fixing them immediately prevented the wrong art from firing on camera.

### Bug 6: One Spoken Sentence Fired Two or Three Times

**Symptom:** Once distinct battle-cry sentences recognized reliably, saying a single 3-second sentence like *「誓約勝利，發動極光聖劍！」* cast **Aurora Excalibur** twice—or even three times!

**Root Cause:** With `interimResults = true`, Chrome streams multiple interim refinements (`t = 0.4s`, `t = 1.6s`) plus a final `isFinal: true` revision (`t = 2.8s`) all on the **same utterance slot `event.results[i]`**. Because the sentence lasted longer than our `900 ms` debounce window, later updates of the exact same utterance re-triggered the spell!

**Fix:** Lock each utterance slot in a `firedInterimSlots` `Set` and raise the default repeat debounce to `2,200 ms` (refreshing the timestamp while a locked slot refines):

```javascript
for (let i = start; i < event.results.length; i++) {
  const result = event.results[i];
  const isFinal = Boolean(result?.isFinal);
  const primary = String(result?.[0]?.transcript || "").trim();
  if (!primary) continue;

  // One spoken sentence fires at most once across all interim + final updates
  if (firedInterimSlots.has(i)) {
    lastSigAt = Number(now());
    if (isFinal) firedInterimSlots.delete(i);
    continue;
  }

  // Inspect all 5 browser ASR alternatives before falling back to Gemma 4
  const alts = [];
  let bestAlt = primary;
  let matched = false;
  const altCount = Math.min(5, Number(result?.length) || 1);
  for (let a = 0; a < altCount; a++) {
    const cand = String(result?.[a]?.transcript || "").trim();
    if (!cand) continue;
    if (!alts.includes(cand)) alts.push(cand);
    if (!matched && matchVoiceCommand(cand, currentLang)) {
      bestAlt = cand;
      matched = true;
    }
  }
  handleTranscript(bestAlt, isFinal, alts, i);
}
```

Once slot `i` triggers on an interim event, `firedInterimSlots.add(i)` blocks every subsequent refinement AND the final revision of that sentence, while allowing the next distinct battle cry on slot `i + 1` to fire immediately.

---

## Step 4: Reusing the Same Gemma 4 Engine for Live In-Character NPC Chat

Once the browser has loaded our 1.9 GB OPFS-cached **Gemma 4 E2B** engine into WebGPU VRAM, we do not waste it on voice routing alone. The exact same `createLocalAiManager()` instance powers **live, in-character conversations with all 22 roaming AWS guides across 7 realms**—works for both signed-in students and exploring guests at **$0.00 cloud token cost**.

> **[INSERT IMAGE: `docs/images/part12_screen_01_gemma4_npc_chat.jpg` — Live 3D Cloudhaven Village screenshot showing the Village keeper dialogue box powered by on-device `Gemma 4`, typed + 🎤 voice chat input, and `⏸ Voice Cast (EN)` automatically paused to prevent mic contention.]**

### 4.1 Persona Grounding + Live Player State Injection

Every NPC in [`web-game/v2/npc-dialogue.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/npc-dialogue.js) carries a structured `NPC_PERSONAS` entry with its role, region, greeting, and AWS exam tips (for example, the *Village keeper* knows Cloudhaven restoration and IAM least privilege; the *Ruins scholar* shares DynamoDB partition-key guidance).

When a player walks up to a guide and types a question—or clicks the **🎤 NPC Chat Mic** (`#rpg-chat-mic`)—`replyAsNpc()` builds a compact, context-aware system prompt grounded in **both** the NPC's lore and the player's live RPG stats (`name`, `hero`, `HP`, `MP`, `XP`, `signedIn`), while keeping only a **6-turn sliding window** per guide so Gemma 4's `2,048`-token context budget never overflows:

```javascript
// In web-game/v2/local-ai.js — shares the exact same WebGPU engine as Voice Cast
async function replyAsNpc({
  npcName = "Guide",
  npcTitle = "",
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

  const systemLines = [
    `You are ${npcName}, ${npcTitle || "AWS Guide"}, stationed in ${npcRegion || mapName} inside the educational 3D RPG "The Legend of AWS Warrior".`,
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
    if (parts.length) systemLines.push(`Player: ${parts.join(", ")}`);
  }

  // Keep a bounded 6-turn sliding window per NPC to stay well inside 2,048 tokens
  const recent = Array.isArray(history) ? history.slice(-6) : [];
  const promptLines = [];
  if (recent.length) {
    promptLines.push("Recent conversation:");
    for (const turn of recent) {
      const speaker = turn.role === "npc" ? npcName : (playerInfo?.name || "Player");
      promptLines.push(`${speaker}: ${String(turn.text).slice(0, 200)}`);
    }
  }
  promptLines.push(`Prompt: ${String(message || "Say something fresh in character.").slice(0, 220)}`);

  try {
    const raw = await withTimeout(
      engine.generate(promptLines.join("\n"), {
        systemPrompt: systemLines.join("\n"),
        maxTokens: 120,
        temperature: 0.65,
      }),
      timeoutMs,
    );
    const text = cleanReplyText(typeof raw === "string" ? raw : raw?.text);
    if (text) return { text, source: "gemma4" };
  } catch {
    // Graceful degradation on timeout or GPU busy
  }
  return { text: safeFallback, source: "fallback" };
}
```

### 4.2 Race-Safe UI Updates, Tag Cleanup, and Mic Handoff

Four small engineering guardrails keep on-device NPC chat reliable inside a 60 FPS 3D game loop:

1. **Hide chat input until ready (`#rpg-chat-form`):** If a student plays on an iPad or non-WebGPU laptop, the free-form chat box stays hidden and guides seamlessly deliver their handcrafted `NPC_PERSONAS` exam tips—no broken UI or confusing error popups.
2. **Stale-NPC race guard (`main.js`):** WebGPU generation takes ≈1–2 seconds for a 2-sentence reply. If the player closes the dialogue or walks to a different guide before the promise resolves, `sendNpcChatMessage()` checks `guideKey(curInfo) === reqKey` before touching `#rpg-dialogue-speech` so a late reply never leaks onto the wrong NPC.
3. **Output hygiene (`cleanReplyText`):** Strips any accidental `<think>...</think>` blocks or fenced markdown so dialogue renders cleanly in the RPG speech panel, and displays a transparent **`Gemma 4`** vs. **`Fallback`** source pill.
4. **Zero-conflict voice dictation (`#rpg-chat-mic`):** Clicking the microphone next to the NPC chat input pauses Voice Cast (`this.voiceCast?.pause?.("npc-mic")`), runs a single non-continuous `SpeechRecognition` utterance synced to the active UI language (`en-US` / `yue-Hant-HK` / `zh-CN`), feeds the transcript directly to `sendNpcChatMessage()`, and resumes Voice Cast in `done()`.

| Local WebAI Feature | Shared Engine Method | Max Tokens & Decoding | Fallback Without WebGPU |
| - | - | - | - |
| Hands-Free Voice Cast | `resolveMagicCommand()` | `64` tokens · `GREEDY` · strict JSON allowlist | Tier-1 0 ms keyword & Damerau-Levenshtein matcher |
| 22 Roaming RPG NPCs | `replyAsNpc()` | `120` tokens · `temp 0.65` · 6-turn per-NPC memory | Handcrafted `NPC_PERSONAS` exam tips & lore |
| Private Team Chat Pre-Filter | `moderateText()` | `64` tokens · `temp 0.1` · JSON safety schema | Fast regex link/profanity filter + server Bedrock Guardrail |

---

## Testing Local WebAI & Voice Cast Without a GPU or Microphone

Because both `local-ai.js` and `voice-cast.js` use constructor dependency injection (`loadEngine`, `SpeechRecognitionCtor`, `now`, `shouldSuppress`), the entire Voice Cast + Local WebAI pipeline runs deterministically in `node --test` in under **0.6 seconds** with zero browser or GPU required:

```bash
node --test web-game/tests/local-ai.test.mjs web-game/tests/voice-cast.test.mjs
```

Our regression suite (`537/537` total V2 unit tests) verifies:

- Safe WebGPU absence degradation and OPFS/engine lifecycle cleanup.
- Strict JSON tool allowlists rejecting hallucinated spells (`{"tool":"cast_cloud_art","spells":["nuke"]}` → `null`) and invalid `artId` values.
- Single-language Gemma 4 system prompts (`en-US` contains zero CJK characters; `yue-Hant-HK` uses Cantonese; `zh-CN` uses Mandarin) and forwarding of all 5 ASR phonetic candidates.
- Zero false positives on ordinary English and Chinese conversation.
- Automatic recovery on transient `network` errors without halting, clean `pause("voice-practice")` / `resume("voice-practice")` microphone release, and guaranteed single-fire per spoken sentence across slow interim + final updates.

---

## Monthly Cost Breakdown (Assuming ZERO AWS Free Tier, `us-east-1`)

One of the biggest advantages of pairing **Static CloudFront + S3 delivery** with **On-Device WebGPU WebAI** is that scaling Voice Cast from 1 student to 150 concurrent classroom players adds **zero LLM inference spend**:

| Cost Category | Service / Component | Idle (0 Players) | 100-Student Classroom Pilot (≈50,000 spoken utterances / mo) |
| - | - | - | - |
| Voice ASR | Browser `Web Speech API` | `$0.00` | `$0.00` |
| Intent Routing LLM | On-Device `Gemma 4 E2B` (`@litert-lm/core` WebGPU + OPFS) | `$0.00` | `$0.00` |
| Static JS Modules | Amazon S3 + Amazon CloudFront (`voice-cast.js` + `local-ai.js`, ≈45 KB gzipped, SW cached) | `≈$0.00` | `≈$0.01` |
| Server MP Authorization | API Gateway + Lambda + DynamoDB (`POST /voice/casts`, ≈8,000 actual spell casts) | `$0.00` | `≈$0.04` |
| **Total Voice Cast Incremental Cost** | **Zero-Free-Tier Estimate** | **`$0.00/mo`** | **`≈$0.05/mo`** |

Compare that against routing 50,000 noisy real-time voice transcripts per month through a hosted cloud LLM API (plus higher combat latency and privacy overhead): on-device WebAI shifts both compute and privacy to the edge while AWS stays focused on what the cloud does best—authoritative MP accounting, grading, and global static asset delivery.

---

## Try It Yourself

1. Open [The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) in a WebGPU-capable Chromium browser (Chrome / Edge).
2. Open **Settings** to watch **Gemma 4 WebAI** download once into OPFS (`≈1.9 GB`) and flip to **Ready** (on repeat visits it loads straight from OPFS in seconds).
3. Click **`🎤 Voice Cast (EN)`** (or switch the top-bar language to **`繁中`** / **`简中`** for **`🎤 語音施法 (粵)`** / **`🎤 语音施法 (普)`**).
4. Open **Combat Guide → Voice Cast** and try shouting *"Cast Lambda lightning!"*, *"Drop Bedrock titan meteor!"*, or *「誓約勝利，發動極光聖劍！」* mid-battle.

All source code—including [`local-ai.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/local-ai.js), [`voice-cast.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/voice-cast.js), and the full Node unit test suite—is open source on GitHub: [wongcyrus/The-Legend-of-AWS-Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior).
