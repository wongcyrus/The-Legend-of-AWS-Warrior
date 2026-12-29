export const VALID_SPELLS = Object.freeze([
  "lightning",
  "fireball",
  "frost",
  "storm",
  "shockwave",
]);

export const VALID_WEAPONS = Object.freeze(["Sword", "Axe", "Unarmed"]);

const VALID_SPELL_SET = new Set(VALID_SPELLS);
const VALID_WEAPON_MAP = new Map(VALID_WEAPONS.map(w => [w.toLowerCase(), w]));

const ANIME_AWS_PATTERNS = [
  { artId: "kms-golden-chains", patterns: [/\bkms\b/, "golden chain", "金鑰", "王之寶庫", "金锁链", "金鑰鎖鏈"] },
  { artId: "shield-rho-aegis", patterns: ["shield advanced", "rho aegis", "神盾", "熾天覆七圓環", "七圓環"] },
  { artId: "kinesis-stream-slash", patterns: ["kinesis", "stream slash", "串流", "水呼吸", "串流斬"] },
  { artId: "sqs-unlimited-queue", patterns: [/\bsqs\b/, "unlimited queue", "佇列", "無限箭製", "队列"] },
  { artId: "direct-connect-laser", patterns: ["direct connect", "fiber beam", "光纖", "魔貫光殺", "光纤"] },
  { artId: "cloudtrail-audit-matrix", patterns: ["cloudtrail", "audit matrix", "審計", "六眼", "审计"] },
  { artId: "glacier-deep-archive", patterns: ["glacier", "deep archive", "冰川", "氷河", "千年封存"] },
  { artId: "guardduty-threat-nova", patterns: ["guardduty", "threat nova", "月牙", "威脅斷罪", "月牙天衝"] },
  { artId: "transit-singularity", patterns: ["transit gateway", "singularity hub", "中轉", "萬象天引", "星樞"] },
  { artId: "codepipeline-blade-rain", patterns: ["codepipeline", "blade rain", "千本", "萬象一閃", "部署陣"] },
];

const COMBO_PATTERNS = [
  {
    spells: [...VALID_SPELLS],
    patterns: ["global deployment", "rumbling", "全域部署", "地鳴", "地鸣"],
  },
  {
    spells: ["lightning", "fireball", "frost", "storm"],
    patterns: ["aurora", "excalibur", "極光聖劍", "极光圣剑"],
  },
  {
    spells: ["fireball", "frost", "storm", "shockwave"],
    patterns: ["sagemaker", "infinite void", "無量空處", "无量空处"],
  },
  {
    spells: ["lightning", "fireball", "frost", "shockwave"],
    patterns: ["step functions", "malevolent shrine", "伏魔御廚子", "伏魔御厨子"],
  },
  {
    spells: ["lightning", "fireball", "frost"],
    patterns: [/\beks\b/, "susanoo", "須佐能乎", "须佐能乎"],
  },
  {
    spells: ["fireball", "frost", "storm"],
    patterns: [/\bebs\b/, "time rewind", "時空回溯", "时空回溯"],
  },
  {
    spells: ["lightning", "fireball", "shockwave"],
    patterns: ["lake formation", "planetary devastation", "地爆天星"],
  },
  {
    spells: ["lightning", "fireball"],
    patterns: ["fargate", "千刃", "blade barrage"],
  },
  {
    spells: ["lightning", "frost"],
    patterns: ["dynamo", "dynamodb", "singularity"],
  },
  {
    spells: ["frost", "shockwave"],
    patterns: ["bedrock", "titan meteor", "基岩星隕", "基岩星陨"],
  },
  {
    spells: ["lightning", "shockwave"],
    patterns: ["cloudfront", "edge flash"],
  },
  {
    spells: ["frost", "storm"],
    patterns: ["cloudwatch", "omniscience"],
  },
  {
    spells: ["fireball", "storm"],
    patterns: ["almighty push", /\balb\b/],
  },
];

const BASE_SPELL_PATTERNS = [
  {
    id: "lightning",
    patterns: ["lambda", "event-driven", "event driven", "雷切", "雷電", "雷电", "閃電", "闪电", "電佢", "电他"],
  },
  {
    id: "fireball",
    patterns: ["auto scaling", "autoscaling", /\bec2\b/, "影分身", "彈性", "弹性", "火球"],
  },
  {
    id: "frost",
    patterns: [/\bs3\b/, "storage", "儲存", "储存", "無量儲存", "无量储存", "凍住", "冻住", "冰"],
  },
  {
    id: "storm",
    patterns: [/\bvpc\b/, "barrier", "私有雲", "私有云", "結界", "结界", "盾界"],
  },
  {
    id: "shockwave",
    patterns: ["cross-region", "cross region", "recovery", "復甦", "复苏", "補血", "补血", "回血", /\bheal\b/],
  },
];

const WEAPON_PATTERNS = [
  { weapon: "Sword", patterns: [/\bsword\b/, "劍", "剑", "刀"] },
  { weapon: "Axe", patterns: [/\baxe\b/, "斧"] },
  { weapon: "Unarmed", patterns: [/\bunarmed\b/, "拳"] },
];

const ACTION_PATTERNS = [
  { tool: "block", patterns: [/\bblock\b/, /\bparry\b/, "格擋", "格挡"] },
  { tool: "dodge", patterns: [/\bdodge\b/, /\broll\b/, "閃避", "闪避"] },
];

function includesPattern(text, pattern) {
  if (pattern instanceof RegExp) return pattern.test(text);
  return text.includes(pattern);
}

export function parseMagicToolCall(raw) {
  if (raw === null || raw === undefined) return null;
  let parsed = raw;
  if (typeof raw === "string") {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      parsed = JSON.parse(raw.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.tool !== "string") {
    return null;
  }
  const tool = parsed.tool.trim();
  if (tool === "cast_cloud_art") {
    if (!Array.isArray(parsed.spells)) return null;
    const deduped = [];
    for (const item of parsed.spells) {
      if (typeof item !== "string") continue;
      const id = item.trim().toLowerCase();
      if (VALID_SPELL_SET.has(id) && !deduped.includes(id)) {
        deduped.push(id);
      }
    }
    if (!deduped.length) return null;
    return { tool: "cast_cloud_art", spells: deduped };
  }
  if (tool === "switch_weapon") {
    if (typeof parsed.weapon !== "string") return null;
    const weapon = VALID_WEAPON_MAP.get(parsed.weapon.trim().toLowerCase());
    if (!weapon) return null;
    return { tool: "switch_weapon", weapon };
  }
  if (tool === "block") return { tool: "block" };
  if (tool === "dodge") return { tool: "dodge" };
  return null;
}

export function matchVoiceCommand(transcript) {
  const raw = String(transcript || "").trim();
  if (!raw) return null;
  const text = raw.toLowerCase();

  // 0. Anime x AWS procedural arts
  for (const art of ANIME_AWS_PATTERNS) {
    if (art.patterns.some(p => includesPattern(text, p))) {
      return { tool: "cast_anime_art", artId: art.artId };
    }
  }

  // 1. Named combos / ultimates take priority (so "aurora excalibur" returns 4 spells directly).
  for (const combo of COMBO_PATTERNS) {
    if (combo.patterns.some(p => includesPattern(text, p))) {
      return { tool: "cast_cloud_art", spells: [...combo.spells] };
    }
  }

  // 2. Multi-spell & base spell matching (preserves spoken order, deduplicated).
  const matchedSpells = [];
  for (const spec of BASE_SPELL_PATTERNS) {
    if (spec.patterns.some(p => includesPattern(text, p))) {
      if (!matchedSpells.includes(spec.id)) matchedSpells.push(spec.id);
    }
  }
  if (matchedSpells.length) {
    return { tool: "cast_cloud_art", spells: matchedSpells };
  }

  // 3. Weapons
  for (const spec of WEAPON_PATTERNS) {
    if (spec.patterns.some(p => includesPattern(text, p))) {
      return { tool: "switch_weapon", weapon: spec.weapon };
    }
  }

  // 4. Defensive / movement actions
  for (const spec of ACTION_PATTERNS) {
    if (spec.patterns.some(p => includesPattern(text, p))) {
      return { tool: spec.tool };
    }
  }

  return null;
}

function commandSignature(cmd) {
  if (!cmd?.tool) return "";
  if (cmd.tool === "cast_anime_art") {
    return `anime:${cmd.artId}`;
  }
  if (cmd.tool === "cast_cloud_art") {
    return `cast:${[...(cmd.spells || [])].sort().join("+")}`;
  }
  if (cmd.tool === "switch_weapon") {
    return `weapon:${cmd.weapon}`;
  }
  return cmd.tool;
}

export function createVoiceCastController({
  SpeechRecognitionCtor = null,
  localAi = null,
  onCommand = null,
  onHeard = null,
  onStatus = null,
  lang = "yue-Hant-HK",
  debounceMs = 1500,
  now = () => Date.now(),
} = {}) {
  const resolveCtor = () => {
    if (typeof SpeechRecognitionCtor === "function") return SpeechRecognitionCtor;
    return globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
  };

  let currentLang = String(lang || "yue-Hant-HK");
  let recognition = null;
  let active = false;
  let disposed = false;
  let restartTimer = null;
  let lastSig = "";
  let lastSigAt = -Infinity;

  function emitStatus(status, reason = "") {
    try {
      onStatus?.({ status, active, lang: currentLang, reason });
    } catch {
      // Never break voice loop on listener errors.
    }
  }

  function dispatchCommand(cmd, transcript, source) {
    if (!cmd) return false;
    const sig = commandSignature(cmd);
    const ts = Number(now());
    if (sig && sig === lastSig && ts - lastSigAt < debounceMs) {
      return false;
    }
    lastSig = sig;
    lastSigAt = ts;
    try {
      onCommand?.(cmd, { transcript, source });
    } catch {
      // Never break voice loop on command handler errors.
    }
    return true;
  }

  function handleTranscript(transcript, isFinal) {
    const clean = String(transcript || "").trim();
    if (!clean) return;
    try {
      onHeard?.({ transcript: clean, isFinal });
    } catch {
      // Ignore UI callback errors.
    }
    const fast = matchVoiceCommand(clean);
    if (fast) {
      dispatchCommand(fast, clean, "keyword");
      return;
    }
    if (isFinal && localAi && typeof localAi.resolveMagicCommand === "function" &&
        localAi.getStatus?.()?.status === "ready") {
      Promise.resolve(localAi.resolveMagicCommand(clean))
        .then(cmd => {
          if (disposed || !active || !cmd) return;
          dispatchCommand(cmd, clean, "gemma4");
        })
        .catch(() => {});
    }
  }

  function clearRestartTimer() {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
  }

  function attachAndStart() {
    const Ctor = resolveCtor();
    if (!Ctor) {
      active = false;
      emitStatus("unsupported", "SpeechRecognition unavailable");
      return false;
    }
    if (recognition) {
      try {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.abort?.();
      } catch {
        // Ignore teardown errors.
      }
      recognition = null;
    }
    const rec = new Ctor();
    rec.lang = currentLang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = event => {
      if (!active || disposed || !event?.results) return;
      const start = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
      for (let i = start; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript || "";
        const isFinal = Boolean(result?.isFinal);
        if (transcript) handleTranscript(transcript, isFinal);
      }
    };

    rec.onerror = event => {
      const code = String(event?.error || "");
      if (code === "not-allowed" || code === "service-not-allowed") {
        active = false;
        clearRestartTimer();
        emitStatus("denied", code);
      } else if (code && code !== "no-speech" && code !== "aborted") {
        emitStatus("error", code);
      }
    };

    rec.onend = () => {
      if (!active || disposed) {
        if (!disposed) emitStatus("stopped");
        return;
      }
      clearRestartTimer();
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (!active || disposed) return;
        try {
          rec.start();
        } catch {
          attachAndStart();
        }
      }, 120);
      restartTimer.unref?.();
    };

    recognition = rec;
    try {
      rec.start();
      emitStatus("listening");
      return true;
    } catch (err) {
      active = false;
      emitStatus("error", String(err?.message || err || "start failed"));
      return false;
    }
  }

  function start() {
    if (disposed) return false;
    if (active) return true;
    if (!resolveCtor()) {
      emitStatus("unsupported", "SpeechRecognition unavailable");
      return false;
    }
    active = true;
    return attachAndStart();
  }

  function stop() {
    active = false;
    clearRestartTimer();
    const rec = recognition;
    recognition = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop?.();
      } catch {
        // Ignore stop errors.
      }
    }
    if (!disposed) emitStatus("stopped");
  }

  function toggle() {
    if (active) {
      stop();
      return false;
    }
    return start();
  }

  function setLang(nextLang) {
    const cleaned = String(nextLang || "").trim();
    if (!cleaned || cleaned === currentLang) return;
    currentLang = cleaned;
    if (active && !disposed) {
      attachAndStart();
    }
  }

  function dispose() {
    disposed = true;
    stop();
  }

  return {
    start,
    stop,
    toggle,
    setLang,
    isActive: () => active,
    isSupported: () => Boolean(resolveCtor()),
    dispose,
  };
}
