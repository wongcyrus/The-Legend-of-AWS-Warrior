import { normalizeNativeSpeechLang, prepareMicAudioSession } from "./local-stt.js?v=20261230-166";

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
  { artId: "kms-golden-chains", patterns: [/\bkms\b/, /\bk\s*m\s*s\b/, "golden chain", "gold chain", "金鑰", "金钥", "金藥", "金药", "金若", "密鑰", "密钥", "鎖鏈", "锁链", "所鏈", "所链", "王之寶庫", "王之宝库", "王之寶付", "王之宝付", "寶庫", "宝库", "保庫", "保库", "宝付", "天之鎖", "天之锁"] },
  { artId: "shield-rho-aegis", patterns: ["shield advanced", "rho aegis", "aegis", "神盾", "神頓", "神顿", "神登", "新盾", "天穹", "熾天覆七圓環", "炽天覆七圆环", "熾天", "炽天", "次天", "七圓環", "七圆环", "七圆幻", "七玄幻", "七環", "七环", "圓環", "圆环"] },
  { artId: "kinesis-stream-slash", patterns: ["kinesis", "stream slash", "water breathing", "串流", "穿流", "水呼吸", "水之呼吸", "水夫吸", "串流斬", "串流斩", "串流站", "串流赞", "串流战", "墨浪"] },
  { artId: "sqs-unlimited-queue", patterns: [/\bsqs\b/, /\bs\s*q\s*s\b/, "unlimited queue", "queue volley", "arrow rain", "佇列", "队列", "处列", "处烈", "柱列", "柱烈", "储列", "储烈", "連彈", "连弹", "連蛋", "连蛋", "炼蛋", "练蛋", "连但", "無限箭製", "无限箭制", "無限戰製", "无限战制", "无限箭", "无限战", "箭製", "箭制", "戰製", "战制", "箭雨", "見雨", "见雨", "戰雨", "战雨", "劍雨", "剑雨", "建雨"] },
  { artId: "direct-connect-laser", patterns: ["direct connect", "fiber beam", "special beam", "laser", "光纖", "光纤", "光簽", "光签", "專線", "专线", "光線", "光线", "魔貫", "魔贯", "魔冠", "魔罐", "魔館", "魔馆", "魔官", "光殺", "光杀", "光澤", "光泽", "雷射", "鐳射", "镭射", "激光"] },
  { artId: "cloudtrail-audit-matrix", patterns: ["cloudtrail", "cloud trail", "audit matrix", "six eyes", "審計", "审计", "審記", "审记", "六眼", "陸眼", "陆眼", "鹿眼", "录眼", "追蹤陣", "追踪阵", "萬象追蹤", "万象追踪"] },
  { artId: "glacier-deep-archive", patterns: ["glacier", "deep archive", "冰川", "冰穿", "兵川", "餅川", "饼川", "氷河", "冰河", "千年封存", "千年疯存", "千年风存", "千年封村", "封存", "疯存", "风存", "封村"] },
  { artId: "guardduty-threat-nova", patterns: ["guardduty", "guard duty", "threat nova", "getsuga", "月牙", "月芽", "越牙", "天衝", "天冲", "天充", "威脅斷罪", "威胁断罪", "斷罪", "断罪"] },
  { artId: "transit-singularity", patterns: ["transit gateway", "transit", "singularity hub", "wormhole", "中轉", "中转", "中傳", "中传", "萬象天引", "万象天引", "萬像天引", "万像天引", "天引", "天影", "星樞", "星枢", "星書", "星书", "蟲洞", "虫洞"] },
  { artId: "codepipeline-blade-rain", patterns: ["codepipeline", "code pipeline", "blade rain", "senbonzakura", "千本", "千笨", "千本櫻", "千本樱", "萬象一閃", "万象一闪", "部署陣", "部署阵", "步數陣", "步数阵"] },
];

const VALID_ANIME_ART_SET = new Set(ANIME_AWS_PATTERNS.map(a => a.artId));

const COMBO_PATTERNS = [
  {
    spells: [...VALID_SPELLS],
    patterns: ["global deployment", "rumbling", "rumble", "ultimate", /\bult\b/, "全域部署", "全域", "全玉", "地鳴", "地鸣", "地名", "地明", "低鳴", "低鸣", "弟鳴", "弟鸣", "大招", "大昭", "大朝", "絕招", "绝招", "終極", "终极", "奧義", "奥义", "奥二", "澳義", "澳义", "超大規模", "超大规模", "踏境", "搭警"],
  },
  {
    spells: ["lightning", "fireball", "frost", "storm"],
    patterns: ["aurora", "excalibur", "極光", "极光", "吉光", "急光", "擊光", "击光", "聖劍", "圣剑", "聖焰", "圣焰", "勝劍", "胜剑", "盛劍", "盛剑", "誓約勝利", "誓约胜利", "细弱圣利", "使曰胜利", "誓約", "誓约"],
  },
  {
    spells: ["fireball", "frost", "storm", "shockwave"],
    patterns: ["sagemaker", "sage maker", "infinite void", "black hole", "無量空處", "无量空处", "無量空", "无量空", "冇量空", "武量空", "空處", "空处", "空出", "黑洞", "全知星圖", "全知星图", "传之星图", "星圖", "星图"],
  },
  {
    spells: ["lightning", "fireball", "frost", "shockwave"],
    patterns: ["step functions", "step function", "malevolent shrine", "shrine", "伏魔", "服魔", "福魔", "復魔", "复魔", "伏摸", "服摸", "福摸", "御廚子", "御厨子", "與廚子", "与厨子", "玉厨子", "遇厨子", "御除子", "与除子", "玉除子", "廚子", "厨子", "除子", "神殿", "無伺服器", "无服务器", "无视服器", "斬界", "斩界", "斩介"],
  },
  {
    spells: ["lightning", "fireball", "frost"],
    patterns: [/\beks\b/, /\be\s*k\s*s\b/, "susanoo", "須佐", "须佐", "須座", "须座", "書佐", "书佐", "书座", "輸佐", "输佐", "输座", "虛佐", "虚佐", "虚座", "需佐", "需座", "苏佐", "苏座", "衰座", "衰佐", "能乎", "能芙", "能孚", "能夫", "容器魔神", "魔神"],
  },
  {
    spells: ["fireball", "frost", "storm"],
    patterns: [/\bebs\b/, /\be\s*b\s*s\b/, "time rewind", "rewind", "clock", "時空", "时空", "事空", "回溯", "回數", "回数", "回掃", "回扫", "回苏", "回素", "回首", "回收", "快照", "時間暫停", "时间暂停"],
  },
  {
    spells: ["lightning", "fireball", "shockwave"],
    patterns: ["lake formation", "planetary devastation", "chibaku", "地爆", "地報", "地报", "地寶", "地宝", "地包", "天星", "添星", "資料湖", "资料湖", "资料和", "数据湖"],
  },
  {
    spells: ["lightning", "fireball"],
    patterns: ["fargate", /\becs\b/, /\be\s*c\s*s\b/, "千刃", "千人", "千引", "千忍", "千韧", "千任", "簽刃", "签刃", "天刃", "容器萬解", "容器万解", "容气万解", "容器万界", "blade barrage", "barrage"],
  },
  {
    spells: ["lightning", "fireball", "storm", "shockwave"],
    patterns: ["dynamo", "dynamodb", "singularity", "hollow purple", "purple", "虛式", "虚式", "虛飾", "虚饰", "虛色", "虚色", "虚实", "虚势", "虚识", "茈", "毫秒", "爆裂"],
  },
  {
    spells: ["lightning", "storm", "shockwave"],
    patterns: ["bedrock", "titan meteor", "meteor", "基岩", "雞岩", "鸡岩", "機岩", "机岩", "計岩", "计岩", "基癌", "机癌", "鸡癌", "星隕", "星陨", "星韻", "星韵", "星运", "隕石", "陨石", "陨食", "殒石", "雲石", "云石", "允石", "流星", "天礙震星", "天碍震星", "天外振星", "天外震星", "天碍振星", "震星", "振星"],
  },
  {
    spells: ["lightning", "shockwave"],
    patterns: ["cloudfront", "cloud front", "edge flash", "炎呼吸", "炎之呼吸", "炎夫吸", "鹽呼吸", "盐呼吸", "盐夫吸", "沿呼吸", "沿夫吸", "嚴呼吸", "严呼吸", "言呼吸", "言夫吸", "煙呼吸", "烟呼吸", "演呼吸", "邊緣瞬閃", "边缘瞬闪", "邊緣", "边缘", "瞬閃", "瞬闪", "順閃", "顺闪", "遜閃", "逊闪", "讯闪", "信闪", "瞬间"],
  },
  {
    spells: ["frost", "storm"],
    patterns: ["cloudwatch", "cloud watch", "omniscience", "amaterasu", "sharingan", "天照", "天造", "添照", "全知之眼", "全知", "寫輪眼", "写轮眼", "社轮眼", "射轮眼"],
  },
  {
    spells: ["fireball", "storm"],
    patterns: ["almighty push", "shinra", /\balb\b/, /\ba\s*l\s*b\b/, /\belb\b/, "神羅", "神罗", "神落", "新羅", "新罗", "身羅", "身罗", "天征", "天精", "天正", "負載天征", "负载天征", "负在天精", "全部彈開", "全部弹开", "彈開", "弹开"],
  },
];

const BASE_SPELL_PATTERNS = [
  {
    id: "lightning",
    patterns: ["lambda", "lamda", "lamba", "lander", "ramda", "藍達", "蓝达", "蘭達", "兰达", "藍打", "蓝打", "爛打", "烂打", "event-driven", "event driven", "lightning", "thunder", "bolt", "zap", "瞬式", "事件雷切", "事件雷电", "事件雷", "雷切", "雷設", "雷设", "雷徹", "雷彻", "雷七", "雷砌", "雷車", "雷车", "來切", "来切", "類切", "类切", "雷電", "雷电", "閃電", "闪电", "打雷", "放電", "放电", "電佢", "电他", "電擊", "电击"],
  },
  {
    id: "fireball",
    patterns: ["auto scaling", "auto-scaling", "autoscaling", /\bscaling\b/, /\bec2\b/, /\be\s*c\s*2\b/, "easy 2", "easy to", "fireball", "fire", "clone", "army", "自動擴展", "自动扩展", "自动扩张", "影分身", "引分身", "應分身", "应分身", "營分身", "营分身", "分身", "粉身", "彈性", "弹性", "彈星", "弹星", "軍勢", "军势", "火球", "火求", "貨球", "货球", "放火", "噴火", "喷火"],
  },
  {
    id: "frost",
    patterns: [/\bs3\b/, /\bs\s*3\b/, "s three", "es three", "storage", "frost", "freeze", "frozen", "ice", "儲存", "储存", "存储", "無量儲存", "无量储存", "无量存储", "凍住", "冻住", "動住", "动住", "洞住", "冰凍", "冰冻", "冰封", "結冰", "结冰", "冰"],
  },
  {
    id: "storm",
    patterns: [/\bvpc\b/, /\bv\s*p\s*c\b/, /\bbpc\b/, "barrier", "ward", "私有雲", "私有云", "私有云界", "師有雲", "师有云", "思有云", "私雲", "私云", "雲界", "云界", "結界", "结界", "結介", "结介", "潔界", "洁界", "節界", "节界", "盾界", "開盾", "开盾", "防護", "防护"],
  },
  {
    id: "shockwave",
    patterns: ["cross-region", "cross region", "recovery", "recover", /\bheal\b/, "healing", "revive", "跨區復甦", "跨区复苏", "跨區", "跨区", "復甦", "复苏", "福蘇", "福苏", "補血", "补血", "保血", "寶血", "宝血", "布血", "回血", "回雪", "加血", "家血", "治療", "治疗", "救命"],
  },
];

const WEAPON_PATTERNS = [
  { weapon: "Sword", patterns: [/\bsword\b/, "長劍", "长剑", "拔劍", "拔剑", "拔刀", "換劍", "换剑", "劍", "剑", "刀"] },
  { weapon: "Axe", patterns: [/\baxe\b/, "戰斧", "战斧", "斧頭", "斧头", "斧"] },
  { weapon: "Unarmed", patterns: [/\bunarmed\b/, "fist", "徒手", "空手", "拳頭", "拳头", "拳"] },
];

const ACTION_PATTERNS = [
  { tool: "block", patterns: [/\bblock\b/, /\bparry\b/, "guard", "格擋", "格挡", "隔擋", "隔挡", "革擋", "革挡", "舉盾", "举盾", "擋住", "挡住", "防禦", "防御"] },
  { tool: "dodge", patterns: [/\bdodge\b/, /\broll\b/, "evade", "閃避", "闪避", "審避", "审避", "山避", "翻滾", "翻滚", "躲開", "躲开", "閃開", "闪开"] },
];

// Phonetic / pronunciation-similarity targets for English words (>= 5 chars, distinct from common filler words).
const PHONETIC_FUZZY_TARGETS = [
  { key: "lambda", cmd: { tool: "cast_cloud_art", spells: ["lightning"] } },
  { key: "lightning", cmd: { tool: "cast_cloud_art", spells: ["lightning"] } },
  { key: "thunder", cmd: { tool: "cast_cloud_art", spells: ["lightning"] } },
  { key: "fireball", cmd: { tool: "cast_cloud_art", spells: ["fireball"] } },
  { key: "autoscaling", cmd: { tool: "cast_cloud_art", spells: ["fireball"] } },
  { key: "scaling", cmd: { tool: "cast_cloud_art", spells: ["fireball"] } },
  { key: "storage", cmd: { tool: "cast_cloud_art", spells: ["frost"] } },
  { key: "freeze", cmd: { tool: "cast_cloud_art", spells: ["frost"] } },
  { key: "frost", cmd: { tool: "cast_cloud_art", spells: ["frost"] } },
  { key: "barrier", cmd: { tool: "cast_cloud_art", spells: ["storm"] } },
  { key: "recovery", cmd: { tool: "cast_cloud_art", spells: ["shockwave"] } },
  { key: "healing", cmd: { tool: "cast_cloud_art", spells: ["shockwave"] } },
  { key: "rumbling", cmd: { tool: "cast_cloud_art", spells: [...VALID_SPELLS] } },
  { key: "ultimate", cmd: { tool: "cast_cloud_art", spells: [...VALID_SPELLS] } },
  { key: "aurora", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "frost", "storm"] } },
  { key: "excalibur", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "frost", "storm"] } },
  { key: "sagemaker", cmd: { tool: "cast_cloud_art", spells: ["fireball", "frost", "storm", "shockwave"] } },
  { key: "shrine", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "frost", "shockwave"] } },
  { key: "susanoo", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "frost"] } },
  { key: "rewind", cmd: { tool: "cast_cloud_art", spells: ["fireball", "frost", "storm"] } },
  { key: "fargate", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball"] } },
  { key: "barrage", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball"] } },
  { key: "dynamo", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "storm", "shockwave"] } },
  { key: "dynamodb", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "storm", "shockwave"] } },
  { key: "singularity", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "storm", "shockwave"] } },
  { key: "purple", cmd: { tool: "cast_cloud_art", spells: ["lightning", "fireball", "storm", "shockwave"] } },
  { key: "bedrock", cmd: { tool: "cast_cloud_art", spells: ["lightning", "storm", "shockwave"] } },
  { key: "meteor", cmd: { tool: "cast_cloud_art", spells: ["lightning", "storm", "shockwave"] } },
  { key: "cloudfront", cmd: { tool: "cast_cloud_art", spells: ["lightning", "shockwave"] } },
  { key: "cloudwatch", cmd: { tool: "cast_cloud_art", spells: ["frost", "storm"] } },
  { key: "amaterasu", cmd: { tool: "cast_cloud_art", spells: ["frost", "storm"] } },
  { key: "almighty", cmd: { tool: "cast_cloud_art", spells: ["fireball", "storm"] } },
  { key: "aegis", cmd: { tool: "cast_anime_art", artId: "shield-rho-aegis" } },
  { key: "kinesis", cmd: { tool: "cast_anime_art", artId: "kinesis-stream-slash" } },
  { key: "glacier", cmd: { tool: "cast_anime_art", artId: "glacier-deep-archive" } },
  { key: "cloudtrail", cmd: { tool: "cast_anime_art", artId: "cloudtrail-audit-matrix" } },
  { key: "guardduty", cmd: { tool: "cast_anime_art", artId: "guardduty-threat-nova" } },
  { key: "getsuga", cmd: { tool: "cast_anime_art", artId: "guardduty-threat-nova" } },
  { key: "transit", cmd: { tool: "cast_anime_art", artId: "transit-singularity" } },
  { key: "wormhole", cmd: { tool: "cast_anime_art", artId: "transit-singularity" } },
  { key: "codepipeline", cmd: { tool: "cast_anime_art", artId: "codepipeline-blade-rain" } },
  { key: "senbonzakura", cmd: { tool: "cast_anime_art", artId: "codepipeline-blade-rain" } },
  { key: "laser", cmd: { tool: "cast_anime_art", artId: "direct-connect-laser" } },
  { key: "sword", cmd: { tool: "switch_weapon", weapon: "Sword" } },
  { key: "unarmed", cmd: { tool: "switch_weapon", weapon: "Unarmed" } },
  { key: "parry", cmd: { tool: "block" } },
  { key: "dodge", cmd: { tool: "dodge" } },
];

function phoneticNormalizeEn(word) {
  return String(word || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/qu/g, "kw")
    .replace(/ee|ea/g, "i")
    .replace(/oo/g, "u")
    .replace(/([a-z])\1+/g, "$1");
}

function editDistanceBounded(a, b, maxDist) {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i < rows; i++) d[i][0] = i;
  for (let j = 0; j < cols; j++) d[0][j] = j;
  for (let i = 1; i < rows; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return d[a.length][b.length];
}

const PRECOMPUTED_FUZZY = PHONETIC_FUZZY_TARGETS.map(entry => ({
  ...entry,
  norm: phoneticNormalizeEn(entry.key),
}));

function fuzzyMatchEnglishVoiceCommand(text) {
  const words = text.split(/[^a-z0-9]+/).filter(w => w.length >= 4);
  if (!words.length) return null;
  let best = null;
  let bestDist = Infinity;
  for (const w of words) {
    const nw = phoneticNormalizeEn(w);
    if (nw.length < 4) continue;
    for (const target of PRECOMPUTED_FUZZY) {
      const maxDist = target.norm.length >= 8 ? 2 : 1;
      if (Math.abs(nw.length - target.norm.length) > maxDist) continue;
      // Require same starting letter for short (<= 6) targets to avoid filler-word false positives.
      if (target.norm.length <= 6 && nw[0] !== target.norm[0]) continue;
      const d = editDistanceBounded(nw, target.norm, maxDist);
      if (d <= maxDist && d < bestDist) {
        bestDist = d;
        best = target.cmd;
        if (d === 0) break;
      }
    }
    if (bestDist === 0) break;
  }
  if (!best) return null;
  if (best.tool === "cast_cloud_art") return { tool: "cast_cloud_art", spells: [...best.spells] };
  return { ...best };
}

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

function normalizeLangBucket(lang) {
  const s = String(lang || "").trim().toLowerCase();
  if (!s || s === "auto") return "auto";
  if (s.startsWith("en")) return "en";
  if (s.startsWith("yue") || s === "zh-hk" || s.includes("hant")) return "zh-HK";
  if (s.startsWith("zh")) return "zh-CN";
  return "auto";
}

function includesPattern(text, pattern, langBucket = "auto") {
  if (langBucket === "en" && typeof pattern === "string" && CJK_RE.test(pattern)) {
    return false;
  }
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

export function matchVoiceCommand(transcript, lang = "auto") {
  const raw = String(transcript || "").trim();
  if (!raw) return null;
  const text = raw.toLowerCase();
  const langBucket = normalizeLangBucket(lang);

  // 0. Anime x AWS procedural arts
  for (const art of ANIME_AWS_PATTERNS) {
    if (art.patterns.some(p => includesPattern(text, p, langBucket))) {
      return { tool: "cast_anime_art", artId: art.artId };
    }
  }

  // 1. Named combos / ultimates take priority (so "aurora excalibur" returns 4 spells directly).
  for (const combo of COMBO_PATTERNS) {
    if (combo.patterns.some(p => includesPattern(text, p, langBucket))) {
      return { tool: "cast_cloud_art", spells: [...combo.spells] };
    }
  }

  // 2. Multi-spell & base spell matching (preserves spoken order, deduplicated).
  const matchedSpells = [];
  for (const spec of BASE_SPELL_PATTERNS) {
    if (spec.patterns.some(p => includesPattern(text, p, langBucket))) {
      if (!matchedSpells.includes(spec.id)) matchedSpells.push(spec.id);
    }
  }
  if (matchedSpells.length) {
    return { tool: "cast_cloud_art", spells: matchedSpells };
  }

  // 3. Weapons
  for (const spec of WEAPON_PATTERNS) {
    if (spec.patterns.some(p => includesPattern(text, p, langBucket))) {
      return { tool: "switch_weapon", weapon: spec.weapon };
    }
  }

  // 4. Defensive / movement actions
  for (const spec of ACTION_PATTERNS) {
    if (spec.patterns.some(p => includesPattern(text, p, langBucket))) {
      return { tool: spec.tool };
    }
  }

  // 5. Phonetic / pronunciation-similarity fuzzy fallback for slightly misheard English words
  return fuzzyMatchEnglishVoiceCommand(text);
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
  FallbackSpeechRecognitionCtor = null,
  preferFallback = false,
  localAi = null,
  onCommand = null,
  onHeard = null,
  onSpeechStart = null,
  onStatus = null,
  shouldSuppress = null,
  lang = "yue-Hant-HK",
  debounceMs = 2200,
  watchdogMs = 45000,
  now = () => Date.now(),
} = {}) {
  const resolveNativeCtor = () => {
    if (typeof SpeechRecognitionCtor === "function") return SpeechRecognitionCtor;
    return globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
  };
  const resolveFallbackCtor = () => (typeof FallbackSpeechRecognitionCtor === "function" ? FallbackSpeechRecognitionCtor : null);
  let usingFallback = Boolean(preferFallback && resolveFallbackCtor());
  const resolveCtor = () => {
    const fb = resolveFallbackCtor();
    const native = resolveNativeCtor();
    if (usingFallback && fb) return fb;
    if (native) return native;
    if (fb) {
      usingFallback = true;
      return fb;
    }
    return null;
  };

  let currentLang = String(lang || "yue-Hant-HK");
  let recognition = null;
  let active = false;
  let disposed = false;
  let restartTimer = null;
  let watchdogTimer = null;
  let consecutiveErrors = 0;
  let lastErrorCode = "";
  let lastStatus = "stopped";
  let lastActivityAt = 0;
  let lastSig = "";
  let lastSigAt = -Infinity;
  const firedInterimSlots = new Set();
  const pauseReasons = new Set();
  let resumeAfterPause = false;

  const isSuppressed = () => {
    if (pauseReasons.size > 0) return true;
    try {
      return Boolean(typeof shouldSuppress === "function" && shouldSuppress());
    } catch {
      return false;
    }
  };

  function emitStatus(status, reason = "") {
    lastStatus = status;
    try {
      onStatus?.({ status, active, paused: pauseReasons.size > 0, lang: currentLang, reason });
    } catch {
      // Never break voice loop on listener errors.
    }
  }

  function dispatchCommand(cmd, transcript, source) {
    if (!cmd || isSuppressed()) return false;
    const sig = commandSignature(cmd);
    const ts = Number(now());
    // LiteRT emits discrete final utterances (never streaming duplicate interims), so use a snappy
    // 600ms repeat cooldown instead of the 2200ms Web Speech interim-dedupe window.
    const effectiveDebounce = usingFallback ? Math.min(debounceMs, 600) : debounceMs;
    if (sig && sig === lastSig && ts - lastSigAt < effectiveDebounce) {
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

  function handleTranscript(transcript, isFinal, alternatives = [], resultSlot = null) {
    if (isSuppressed()) return false;
    const clean = String(transcript || "").trim();
    if (!clean) return false;
    lastActivityAt = Number(now());
    try {
      onHeard?.({ transcript: clean, isFinal });
    } catch {
      // Ignore UI callback errors.
    }
    const fast = matchVoiceCommand(clean, currentLang);
    if (fast) {
      const fired = dispatchCommand(fast, clean, "keyword");
      if (fired && !isFinal && resultSlot !== null) {
        firedInterimSlots.add(resultSlot);
      }
      return fired;
    }
    if (isFinal && localAi && typeof localAi.resolveMagicCommand === "function" &&
        localAi.getStatus?.()?.status === "ready") {
      Promise.resolve(localAi.resolveMagicCommand(clean, alternatives, currentLang))
        .then(cmd => {
          if (disposed || !active || isSuppressed() || !cmd) return;
          dispatchCommand(cmd, clean, "gemma4");
        })
        .catch(() => {});
    }
    return false;
  }

  function clearRestartTimer() {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
  }

  function clearWatchdog() {
    if (watchdogTimer) {
      clearInterval(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function setVoiceCastActiveFlag(isOn) {
    try { globalThis.__awsWarriorVoiceCastActive = Boolean(isOn); } catch {}
  }

  function teardownRecognition({ abort = true } = {}) {
    clearRestartTimer();
    clearWatchdog();
    firedInterimSlots.clear();
    setVoiceCastActiveFlag(false);
    const rec = recognition;
    recognition = null;
    if (rec) {
      try {
        rec.onstart = null;
        rec.onsoundstart = null;
        rec.onspeechstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        if (abort) rec.abort?.();
        else rec.stop?.();
      } catch {
        // Ignore teardown errors.
      }
    }
  }

  function ensureWatchdog() {
    clearWatchdog();
    // On LiteRT fallback, getUserMedia runs continuously on its own; restarting from a background
    // timer breaks iOS WebKit's user-gesture requirement.
    if (usingFallback) return;
    const interval = Number(watchdogMs);
    if (!Number.isFinite(interval) || interval <= 0) return;
    const tickMs = Math.max(2000, Math.min(15000, Math.floor(interval / 3)));
    watchdogTimer = setInterval(() => {
      if (!active || disposed || pauseReasons.size > 0) {
        clearWatchdog();
        return;
      }
      if (Number(now()) - lastActivityAt >= interval) {
        lastActivityAt = Number(now());
        attachAndStart();
      }
    }, tickMs);
    watchdogTimer.unref?.();
  }

  function scheduleRestart({ forceFresh = false } = {}) {
    if (!active || disposed || pauseReasons.size > 0) return;
    clearRestartTimer();
    const delayMs = consecutiveErrors <= 0
      ? 120
      : Math.min(2000, 250 * Math.pow(2, Math.min(3, consecutiveErrors - 1)));
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!active || disposed || pauseReasons.size > 0) return;
      const needsFresh = forceFresh || !recognition || lastErrorCode === "network" || lastErrorCode === "audio-capture" || lastErrorCode === "aborted";
      lastErrorCode = "";
      if (!needsFresh) {
        try {
          firedInterimSlots.clear();
          recognition.start();
          lastActivityAt = Number(now());
          emitStatus("listening");
          return;
        } catch {
          // Fall through to creating a clean recognition instance.
        }
      }
      attachAndStart();
    }, delayMs);
    restartTimer.unref?.();
  }

  function attachAndStart() {
    if (pauseReasons.size > 0) {
      teardownRecognition({ abort: true });
      return false;
    }
    const Ctor = resolveCtor();
    if (!Ctor) {
      active = false;
      clearWatchdog();
      emitStatus("unsupported", "SpeechRecognition unavailable");
      return false;
    }
    teardownRecognition({ abort: true });
    const rec = new Ctor();
    rec.lang = usingFallback ? currentLang : normalizeNativeSpeechLang(currentLang);
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;

    rec.onstart = () => {
      if (!active || disposed) return;
      consecutiveErrors = 0;
      lastActivityAt = Number(now());
      emitStatus("listening");
    };

    rec.onsoundstart = () => { lastActivityAt = Number(now()); };
    rec.onspeechstart = () => {
      lastActivityAt = Number(now());
      try { onSpeechStart?.(); } catch {}
    };

    rec.onresult = event => {
      if (!active || disposed || !event?.results) return;
      consecutiveErrors = 0;
      lastActivityAt = Number(now());
      const start = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
      for (let i = start; i < event.results.length; i++) {
        const result = event.results[i];
        const isFinal = Boolean(result?.isFinal);
        const primary = String(result?.[0]?.transcript || "").trim();
        if (!primary) continue;
        // One spoken sentence fires at most once: ignore later interim refinements and the
        // final revision of a result slot that already triggered a command.
        if (firedInterimSlots.has(i)) {
          lastSigAt = Number(now());
          if (isFinal) firedInterimSlots.delete(i);
          continue;
        }
        // Collect up to 5 speech recognition alternatives so homophones match immediately
        // and Gemma 4 receives all phonetic candidates when falling back.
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
    };

    rec.onerror = event => {
      const code = String(event?.error || "");
      const detail = event?.message ? `${code}: ${event.message}` : code;
      // When iOS Chrome WKWebView or restricted browsers reject Web Speech with service-not-allowed
      // (or language-not-supported), transparently fail over to the LiteRT.js mic recognizer.
      if ((code === "service-not-allowed" || code === "language-not-supported") && !usingFallback && resolveFallbackCtor()) {
        usingFallback = true;
        consecutiveErrors = 0;
        lastErrorCode = "";
        emitStatus("reconnecting", "litert-fallback");
        attachAndStart();
        return;
      }
      if (code === "not-allowed" || code === "service-not-allowed") {
        active = false;
        setVoiceCastActiveFlag(false);
        clearRestartTimer();
        clearWatchdog();
        emitStatus("denied", detail);
      } else if (code === "litert-failed" || (usingFallback && code === "audio-capture")) {
        // Don't spin in setTimeout retries on LiteRT init/mic failures (iOS requires a fresh tap for getUserMedia).
        active = false;
        setVoiceCastActiveFlag(false);
        clearRestartTimer();
        clearWatchdog();
        emitStatus("error", detail);
      } else if (code === "litert-transcribe") {
        // Non-fatal single-segment worker error: keep live mic capture running.
        lastErrorCode = "";
      } else if (code === "no-speech" || code === "aborted") {
        // Expected silence / recycle pause: keep listening seamlessly when onend fires.
        lastErrorCode = code;
      } else if (code) {
        lastErrorCode = code;
        consecutiveErrors += 1;
        // Keep active = true and auto-recover instead of halting voice input.
        emitStatus("reconnecting", detail);
        if (consecutiveErrors >= 6) {
          active = false;
          setVoiceCastActiveFlag(false);
          clearRestartTimer();
          clearWatchdog();
          emitStatus("error", detail);
        } else {
          scheduleRestart({ forceFresh: true });
        }
      }
    };

    rec.onend = () => {
      if (!active || disposed) {
        setVoiceCastActiveFlag(false);
        // Preserve "error" / "denied" status instead of clobbering it with "stopped"!
        if (!disposed && lastStatus !== "error" && lastStatus !== "denied") emitStatus("stopped");
        return;
      }
      // On LiteRT fallback, never auto-restart getUserMedia from a background timer (iOS requires user gesture).
      if (usingFallback) {
        active = false;
        setVoiceCastActiveFlag(false);
        clearRestartTimer();
        clearWatchdog();
        if (lastStatus !== "error" && lastStatus !== "denied") emitStatus("stopped");
        return;
      }
      scheduleRestart({ forceFresh: false });
    };

    recognition = rec;
    prepareMicAudioSession();
    setVoiceCastActiveFlag(true);
    try {
      rec.start();
      lastActivityAt = Number(now());
      ensureWatchdog();
      emitStatus("listening");
      return true;
    } catch (err) {
      const detail = `[rec-start] ${err?.name ? `${err.name}: ` : ""}${err?.message || err || "start failed"}`;
      consecutiveErrors += 1;
      if (!usingFallback && active && !disposed && consecutiveErrors < 6) {
        emitStatus("reconnecting", detail);
        scheduleRestart({ forceFresh: true });
        return true;
      }
      active = false;
      setVoiceCastActiveFlag(false);
      clearWatchdog();
      emitStatus("error", detail);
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
    consecutiveErrors = 0;
    lastErrorCode = "";
    active = true;
    if (pauseReasons.size > 0) {
      resumeAfterPause = true;
      emitStatus("paused", [...pauseReasons][0] || "paused");
      return true;
    }
    return attachAndStart();
  }

  function stop() {
    active = false;
    resumeAfterPause = false;
    teardownRecognition({ abort: false });
    if (!disposed) emitStatus("stopped");
  }

  function pause(reason = "external") {
    const key = String(reason || "external");
    pauseReasons.add(key);
    if (active) {
      resumeAfterPause = true;
      teardownRecognition({ abort: true });
      if (!disposed) emitStatus("paused", key);
    }
  }

  function resume(reason = "external") {
    const key = String(reason || "external");
    pauseReasons.delete(key);
    if (pauseReasons.size > 0 || disposed) return;
    if (active && resumeAfterPause) {
      resumeAfterPause = false;
      consecutiveErrors = 0;
      lastErrorCode = "";
      attachAndStart();
    }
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
    if (active && !disposed && pauseReasons.size === 0) {
      if (usingFallback && recognition) {
        // LiteRT reads recognition.lang on every segment; update in place without tearing down
        // getUserMedia / AudioContext (avoids iOS audio-session & keyboard focus churn).
        recognition.lang = currentLang;
        emitStatus(lastStatus || "listening");
      } else {
        attachAndStart();
      }
    }
  }

  function setPreferFallback(nextPrefer) {
    const fb = resolveFallbackCtor();
    const native = resolveNativeCtor();
    const nextUsing = Boolean((nextPrefer && fb) || (!native && fb));
    if (nextUsing === usingFallback) return usingFallback;
    usingFallback = nextUsing;
    if (active && !disposed && pauseReasons.size === 0) {
      consecutiveErrors = 0;
      lastErrorCode = "";
      attachAndStart();
    }
    return usingFallback;
  }

  function dispose() {
    disposed = true;
    pauseReasons.clear();
    stop();
  }

  return {
    start,
    stop,
    pause,
    resume,
    toggle,
    setLang,
    setPreferFallback,
    getLang: () => currentLang,
    isActive: () => active,
    isPaused: () => pauseReasons.size > 0,
    isUsingFallback: () => usingFallback,
    isSupported: () => Boolean(resolveCtor()),
    dispose,
  };
}
