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
  { artId: "kms-golden-chains", patterns: [/\bkms\b/, /\bk\s*m\s*s\b/, "golden chain", "gold chain", "金鑰", "金钥", "鎖鏈", "锁链", "王之寶庫", "王之宝库", "寶庫", "宝库", "天之鎖", "天之锁"] },
  { artId: "shield-rho-aegis", patterns: ["shield advanced", "rho aegis", "aegis", "神盾", "神頓", "神顿", "熾天覆七圓環", "炽天覆七圆环", "七圓環", "七圆环", "七環", "七环", "圓環", "圆环"] },
  { artId: "kinesis-stream-slash", patterns: ["kinesis", "stream slash", "water breathing", "串流", "水呼吸", "水之呼吸", "串流斬", "串流斩", "墨浪"] },
  { artId: "sqs-unlimited-queue", patterns: [/\bsqs\b/, /\bs\s*q\s*s\b/, "unlimited queue", "queue volley", "arrow rain", "佇列", "队列", "無限箭製", "无限箭制", "箭製", "箭制", "箭雨"] },
  { artId: "direct-connect-laser", patterns: ["direct connect", "fiber beam", "special beam", "laser", "光纖", "光纤", "魔貫", "魔贯", "光殺", "光杀", "雷射", "激光"] },
  { artId: "cloudtrail-audit-matrix", patterns: ["cloudtrail", "cloud trail", "audit matrix", "six eyes", "審計", "审计", "六眼", "追蹤陣", "追踪阵"] },
  { artId: "glacier-deep-archive", patterns: ["glacier", "deep archive", "冰川", "冰穿", "氷河", "冰河", "千年封存", "封存"] },
  { artId: "guardduty-threat-nova", patterns: ["guardduty", "guard duty", "threat nova", "getsuga", "月牙", "月芽", "天衝", "天冲", "威脅斷罪", "威胁断罪"] },
  { artId: "transit-singularity", patterns: ["transit gateway", "transit", "singularity hub", "wormhole", "中轉", "中转", "萬象天引", "万象天引", "天引", "星樞", "星枢", "蟲洞", "虫洞"] },
  { artId: "codepipeline-blade-rain", patterns: ["codepipeline", "code pipeline", "blade rain", "senbonzakura", "千本", "千本櫻", "千本樱", "萬象一閃", "万象一闪", "部署陣", "部署阵"] },
];

const VALID_ANIME_ART_SET = new Set(ANIME_AWS_PATTERNS.map(a => a.artId));

const COMBO_PATTERNS = [
  {
    spells: [...VALID_SPELLS],
    patterns: ["global deployment", "rumbling", "ultimate", "全域部署", "全域", "地鳴", "地鸣", "地名", "地明", "大招", "絕招", "绝招", "終極", "终极", "奧義", "奥义"],
  },
  {
    spells: ["lightning", "fireball", "frost", "storm"],
    patterns: ["aurora", "excalibur", "極光", "极光", "吉光", "聖劍", "圣剑", "誓約勝利", "誓约胜利"],
  },
  {
    spells: ["fireball", "frost", "storm", "shockwave"],
    patterns: ["sagemaker", "sage maker", "infinite void", "black hole", "無量空處", "无量空处", "空處", "空处", "黑洞"],
  },
  {
    spells: ["lightning", "fireball", "frost", "shockwave"],
    patterns: ["step functions", "step function", "malevolent shrine", "shrine", "伏魔", "御廚子", "御厨子", "神殿", "斬界", "斩界"],
  },
  {
    spells: ["lightning", "fireball", "frost"],
    patterns: [/\beks\b/, /\be\s*k\s*s\b/, "susanoo", "須佐", "须佐", "書佐", "魔神"],
  },
  {
    spells: ["fireball", "frost", "storm"],
    patterns: [/\bebs\b/, /\be\s*b\s*s\b/, "time rewind", "rewind", "clock", "時空", "时空", "回溯", "快照", "時間暫停", "时间暂停"],
  },
  {
    spells: ["lightning", "fireball", "shockwave"],
    patterns: ["lake formation", "planetary devastation", "chibaku", "地爆", "天星", "資料湖", "数据湖"],
  },
  {
    spells: ["lightning", "fireball"],
    patterns: ["fargate", /\becs\b/, /\be\s*c\s*s\b/, "千刃", "千人", "容器萬解", "容器万解", "blade barrage", "barrage"],
  },
  {
    spells: ["lightning", "frost"],
    patterns: ["dynamo", "dynamodb", "singularity", "hollow purple", "purple", "虛式", "虚式", "茈", "毫秒"],
  },
  {
    spells: ["frost", "shockwave"],
    patterns: ["bedrock", "titan meteor", "meteor", "基岩", "雞岩", "星隕", "星陨", "隕石", "陨石", "流星", "天礙震星", "天碍震星"],
  },
  {
    spells: ["lightning", "shockwave"],
    patterns: ["cloudfront", "cloud front", "edge flash", "炎呼吸", "炎之呼吸", "邊緣瞬閃", "边缘瞬闪", "瞬閃", "瞬闪"],
  },
  {
    spells: ["frost", "storm"],
    patterns: ["cloudwatch", "cloud watch", "omniscience", "amaterasu", "sharingan", "天照", "天造", "全知", "寫輪眼", "写轮眼"],
  },
  {
    spells: ["fireball", "storm"],
    patterns: ["almighty push", "shinra", /\balb\b/, /\ba\s*l\s*b\b/, /\belb\b/, "神羅", "神罗", "神落", "天征", "負載天征", "负载天征"],
  },
];

const BASE_SPELL_PATTERNS = [
  {
    id: "lightning",
    patterns: ["lambda", "lamda", "lamba", "藍達", "蘭達", "event-driven", "event driven", "lightning", "thunder", "bolt", "zap", "雷切", "雷七", "雷砌", "雷電", "雷电", "閃電", "闪电", "打雷", "放電", "放电", "電佢", "电他"],
  },
  {
    id: "fireball",
    patterns: ["auto scaling", "auto-scaling", "autoscaling", /\bec2\b/, /\be\s*c\s*2\b/, "fireball", "fire", "clone", "army", "影分身", "引分身", "分身", "彈性", "弹性", "軍勢", "军势", "火球", "火求", "放火"],
  },
  {
    id: "frost",
    patterns: [/\bs3\b/, /\bs\s*3\b/, "s three", "storage", "frost", "freeze", "ice", "儲存", "储存", "無量儲存", "无量储存", "凍住", "冻住", "冰凍", "冰冻", "冰封", "結冰", "结冰", "冰"],
  },
  {
    id: "storm",
    patterns: [/\bvpc\b/, /\bv\s*p\s*c\b/, "barrier", "ward", "私有雲", "私有云", "結界", "结界", "盾界", "開盾", "开盾", "防護", "防护"],
  },
  {
    id: "shockwave",
    patterns: ["cross-region", "cross region", "recovery", "recover", /\bheal\b/, "healing", "復甦", "复苏", "補血", "补血", "回血", "回雪", "加血", "治療", "治疗", "救命"],
  },
];

const WEAPON_PATTERNS = [
  { weapon: "Sword", patterns: [/\bsword\b/, "長劍", "长剑", "拔劍", "拔剑", "拔刀", "換劍", "换剑", "劍", "剑", "刀"] },
  { weapon: "Axe", patterns: [/\baxe\b/, "戰斧", "战斧", "斧頭", "斧头", "斧"] },
  { weapon: "Unarmed", patterns: [/\bunarmed\b/, "fist", "徒手", "空手", "拳頭", "拳头", "拳"] },
];

const ACTION_PATTERNS = [
  { tool: "block", patterns: [/\bblock\b/, /\bparry\b/, "guard", "格擋", "格挡", "舉盾", "举盾", "擋住", "挡住", "防禦", "防御"] },
  { tool: "dodge", patterns: [/\bdodge\b/, /\broll\b/, "evade", "閃避", "闪避", "翻滾", "翻滚", "躲開", "躲开", "閃開", "闪开"] },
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
  if (tool === "cast_anime_art") {
    if (typeof parsed.artId !== "string") return null;
    const artId = parsed.artId.trim().toLowerCase();
    return VALID_ANIME_ART_SET.has(artId) ? { tool: "cast_anime_art", artId } : null;
  }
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
  debounceMs = 900,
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
    rec.maxAlternatives = 5;

    rec.onresult = event => {
      if (!active || disposed || !event?.results) return;
      const start = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
      for (let i = start; i < event.results.length; i++) {
        const result = event.results[i];
        const isFinal = Boolean(result?.isFinal);
        const primary = String(result?.[0]?.transcript || "").trim();
        if (!primary) continue;
        // Check all speech recognition alternatives (up to 5) so Cantonese/Mandarin homophones match immediately
        let bestAlt = primary;
        const altCount = Math.min(5, Number(result?.length) || 1);
        for (let a = 0; a < altCount; a++) {
          const cand = String(result?.[a]?.transcript || "").trim();
          if (cand && matchVoiceCommand(cand)) {
            bestAlt = cand;
            break;
          }
        }
        handleTranscript(bestAlt, isFinal);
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
