import { authHeaders, getTokenIdentity } from "./auth.js?v=20261217-cognito-29";

// Keep persisted spell IDs so existing equipment saves remain valid.
export const SPELLS = {
  lightning: { label: "瞬式・事件雷切", englishLabel: "Event-Driven λ", service: "AWS Lambda", color: 0xff9900, cost: 12,
    damage: 240, range: 90, cooldown: 12,
    bestFor: "A distant target and nearby followers", tradeoff: "Aim forward; up to three hits, each bounce halves damage." },
  fireball: { label: "影分身・彈性軍勢", englishLabel: "Auto Scaling Army", service: "EC2 Auto Scaling", color: 0xff7b00, cost: 15,
    damage: 240, range: 36, cooldown: 20,
    bestFor: "Sweeping enemies ahead", tradeoff: "Five giant spectral shadows charge in V-formation and unleash three sweeping slash waves each; walls stop their advance. Each shadow deals its listed damage across three hits." },
  frost: { label: "領域展開・無量儲存", englishLabel: "Domain: Infinite Storage", service: "Amazon S3", color: 0x7aa116, cost: 20,
    damage: 420, range: 18, cooldown: 45,
    bestFor: "Holding a crowded position", tradeoff: "Six-second stationary domain: six pulses and a final burst. Boss slow is reduced." },
  storm: { label: "結界術・私有雲界", englishLabel: "Private Cloud Barrier", service: "Amazon VPC", color: 0x8c4fff, cost: 15,
    damage: 140, range: 14, cooldown: 25,
    bestFor: "Defending a position", tradeoff: "Eight-second hexagonal barrier halves incoming damage inside it and repels each intruder once." },
  shockwave: { label: "終式・跨區復甦", englishLabel: "Cross-Region Recovery", service: "Cross-Region recovery", color: 0x7dffd0, cost: 25,
    damage: 0, range: 0, cooldown: 60,
    bestFor: "Recovering HP and surviving dangerous fights",
    tradeoff: "Restores 35% HP instantly on cast. Also drops a 12-second anchor: if hit to 25% HP or below, returns you and restores 35% HP." },
};

export function spellDamage(id, level, power) {
  return Math.round(SPELLS[id].damage * power / 50);
}

export function validSpellSelection(ids) {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= 5 &&
    new Set(ids).size === ids.length && ids.every(id => Object.hasOwn(SPELLS, id));
}

export const COMBO_ARTS = [
  // Rank A — 2-Art Awakening Combos (all 10 unique pairs, 27–45 MP, 9.0x–13.5x Power)
  { id: "blade-barrage", requires: ["lightning", "fireball"], label: "千刃・容器萬解", englishLabel: "Fargate Blade Barrage", service: "AWS Fargate", color: 0xffb400 },
  { id: "shield-rho-aegis", requires: ["lightning", "storm"], label: "熾天覆七圓環・神盾天穹", englishLabel: "Seven Rings of Aegis", service: "AWS Shield Advanced", color: 0xf43f5e },
  { id: "almighty-push", requires: ["fireball", "storm"], label: "神羅・負載天征", englishLabel: "ALB Almighty Push", service: "Elastic Load Balancing", color: 0xa87bff },
  { id: "cloudtrail-audit-matrix", requires: ["lightning", "frost"], label: "六眼審計・萬象追蹤陣", englishLabel: "CloudTrail Audit Matrix", service: "AWS CloudTrail", color: 0x0891b2 },
  { id: "glacier-deep-archive", requires: ["fireball", "frost"], label: "氷河絕域・千年封存", englishLabel: "Glacier Deep Archive", service: "Amazon S3 Glacier", color: 0x0369a1 },
  { id: "omniscience", requires: ["frost", "storm"], label: "天照・全知之眼", englishLabel: "CloudWatch Omniscience", service: "Amazon CloudWatch", color: 0x050208 },
  { id: "edge-flash", requires: ["lightning", "shockwave"], label: "炎呼吸・邊緣瞬閃", englishLabel: "CloudFront Edge Flash", service: "Amazon CloudFront", color: 0xff5500 },
  { id: "kinesis-stream-slash", requires: ["fireball", "shockwave"], label: "水呼吸・無限串流斬", englishLabel: "Kinesis Stream Slash", service: "Amazon Kinesis", color: 0x0284c7 },
  { id: "sqs-unlimited-queue", requires: ["storm", "shockwave"], label: "無限箭製・佇列連彈", englishLabel: "Unlimited Queue Volley", service: "Amazon SQS", color: 0xea580c },
  { id: "kms-golden-chains", requires: ["frost", "shockwave"], label: "王之寶庫・金鑰鎖鏈", englishLabel: "Gate of KMS Chains", service: "Amazon KMS", color: 0xf59e0b },
  // Rank S — 3-Art Grand Awakening Combos (8 unique arts across all 10 trios, 42–60 MP, 14.4x–19.2x Power)
  { id: "codepipeline-blade-rain", requires: ["lightning", "fireball", "storm"], label: "萬象一閃・千本部署陣", englishLabel: "Thousand Deploy Blades", service: "AWS CodePipeline", color: 0x10b981 },
  { id: "susanoo-mecha", requires: ["lightning", "fireball", "frost"], label: "須佐能乎・容器魔神", englishLabel: "EKS Susanoo Mecha", service: "Amazon EKS", color: 0x38bdf8 },
  { id: "guardduty-threat-nova", requires: ["lightning", "frost", "storm"], label: "月牙天衝・威脅斷罪", englishLabel: "GuardDuty Threat Nova", service: "Amazon GuardDuty", color: 0xdc2626 },
  { id: "time-rewind", requires: ["fireball", "frost", "storm"], label: "時空回溯・快照結界", englishLabel: "EBS Snapshot Time Rewind", service: "Amazon EBS Snapshots", color: 0xfbbf24 },
  { id: "planetary-devastation", requires: ["lightning", "fireball", "shockwave"], label: "地爆天星・資料湖封印", englishLabel: "Lake Formation Planetary Devastation", service: "AWS Lake Formation", color: 0xc084fc },
  { id: "titan-meteor", requires: ["lightning", "storm", "shockwave"], label: "天礙震星・基岩星隕", englishLabel: "Bedrock Titan Meteor", service: "Amazon Bedrock", color: 0xd95b26 },
  { id: "titan-meteor", requires: ["lightning", "frost", "shockwave"], label: "天礙震星・基岩星隕", englishLabel: "Bedrock Titan Meteor", service: "Amazon Bedrock", color: 0xd95b26 },
  { id: "transit-singularity", requires: ["fireball", "storm", "shockwave"], label: "萬象天引・星樞中轉", englishLabel: "Transit Singularity", service: "AWS Transit Gateway", color: 0x4f46e5 },
  { id: "transit-singularity", requires: ["fireball", "frost", "shockwave"], label: "萬象天引・星樞中轉", englishLabel: "Transit Singularity", service: "AWS Transit Gateway", color: 0x4f46e5 },
  { id: "direct-connect-laser", requires: ["frost", "storm", "shockwave"], label: "魔貫光殺・光纖專線", englishLabel: "Dedicated Fiber Beam", service: "AWS Direct Connect", color: 0x7e22ce },
  // Rank SS — 4-Art Mythic Awakening Combos (4 iconic Mythic Arts across all 5 quartets, 62–75 MP, 22.0x–28.0x Power)
  { id: "aurora-excalibur", requires: ["lightning", "fireball", "frost", "storm"], label: "誓約勝利・極光聖劍", englishLabel: "Aurora Excalibur", service: "Amazon Aurora", color: 0x64ffda },
  { id: "singularity", requires: ["lightning", "fireball", "storm", "shockwave"], label: "虛式「茈」・毫秒爆裂", englishLabel: "Dynamo Singularity", service: "Amazon DynamoDB", color: 0xb537f2 },
  { id: "malevolent-shrine", requires: ["lightning", "fireball", "frost", "shockwave"], label: "伏魔御廚子・無伺服器斬界", englishLabel: "Step Functions Malevolent Shrine", service: "AWS Step Functions", color: 0xdc2626 },
  { id: "malevolent-shrine", requires: ["lightning", "frost", "storm", "shockwave"], label: "伏魔御廚子・無伺服器斬界", englishLabel: "Step Functions Malevolent Shrine", service: "AWS Step Functions", color: 0xdc2626 },
  { id: "infinite-void", requires: ["fireball", "frost", "storm", "shockwave"], label: "無量空處・全知星圖", englishLabel: "SageMaker Infinite Void", service: "Amazon SageMaker", color: 0x818cf8 },
];

export function comboArtFor(ids) {
  if (!Array.isArray(ids) || ids.length < 2 || Object.keys(SPELLS).every(id => ids.includes(id))) return null;
  return COMBO_ARTS.find(combo => combo.requires.length === ids.length &&
    combo.requires.every(id => ids.includes(id))) || null;
}

export function canonicalSpellKey(ids) {
  return Array.isArray(ids) ? [...ids].filter(Boolean).sort().join("+") : "";
}

export const FULL_RELEASE_RANGE = 128;

export const DESTRUCTION_LEVEL_LABELS = Object.freeze({
  0: "Lv.0 Melee (Props & Slopes)",
  1: "Lv.1 Arcane (Trees, Rocks & Pillars)",
  2: "Lv.2 Siege (Walls, Arches & Fountains)",
  3: "Lv.3 Cataclysmic (Buildings, Towers & Ships)",
});

export const COMBO_COVERAGE = {
  // Rank A — 2-Art Awakening Combos (27–45 MP, 9.0x–13.5x Power, Lv.1–Lv.2 Destruction)
  "shield-rho-aegis": { shape: "corridor", range: 28, halfWidth: 10, duration: 2.8, mult: 3.0, push: 7, pulses: 3, totalMultiplier: 9.0, destructionLevel: 2, sound: "magicGravity" },
  "blade-barrage": { shape: "corridor", range: 58, halfWidth: 13, duration: 2.6, totalMultiplier: 9.6, destructionLevel: 2 },
  "almighty-push": { shape: "circle", range: 32, followPlayer: true, duration: 2.4, totalMultiplier: 10.0, destructionLevel: 2 },
  "cloudtrail-audit-matrix": { shape: "circle", range: 34, duration: 3.0, mult: 3.6, slow: 2.0, pulses: 3, totalMultiplier: 10.8, destructionLevel: 1, sound: "magicDomain" },
  "glacier-deep-archive": { shape: "circle", range: 34, duration: 2.8, mult: 3.8, slow: 2.5, pulses: 3, totalMultiplier: 11.4, destructionLevel: 1, sound: "magicFrost" },
  "omniscience": { shape: "circle", range: 30, duration: 7.0, totalMultiplier: 12.0, destructionLevel: 1 },
  "edge-flash": { shape: "corridor", range: 66, halfWidth: 8, duration: 3.0, totalMultiplier: 12.3, destructionLevel: 2 },
  "kinesis-stream-slash": { shape: "corridor", range: 52, halfWidth: 13, duration: 2.4, mult: 4.3, pulses: 3, totalMultiplier: 12.9, destructionLevel: 2, sound: "magicBeam" },
  "sqs-unlimited-queue": { shape: "circle", range: 34, offset: 14, duration: 2.6, mult: 4.3, pulses: 3, totalMultiplier: 12.9, destructionLevel: 2, sound: "magicMeteor" },
  "kms-golden-chains": { shape: "circle", range: 36, offset: 12, duration: 2.6, mult: 4.5, slow: 2.2, pulses: 3, totalMultiplier: 13.5, destructionLevel: 2, sound: "magicTime" },
  // Rank S — 3-Art Grand Awakening Combos (42–60 MP, 14.4x–19.2x Power, Lv.2 Siege Destruction)
  "codepipeline-blade-rain": { shape: "circle", range: 36, offset: 14, duration: 2.6, mult: 4.8, pulses: 3, totalMultiplier: 14.4, destructionLevel: 2, sound: "magicMeteor" },
  "susanoo-mecha": { shape: "circle", range: 42, followPlayer: true, duration: 3.6, totalMultiplier: 15.6, destructionLevel: 2 },
  "guardduty-threat-nova": { shape: "corridor", range: 72, halfWidth: 14, duration: 2.5, mult: 5.2, pulses: 3, totalMultiplier: 15.6, destructionLevel: 2, sound: "magicBeam" },
  "time-rewind": { shape: "circle", range: 38, duration: 4.0, totalMultiplier: 16.4, destructionLevel: 2 },
  "planetary-devastation": { shape: "circle", range: 40, offset: 22, duration: 3.2, totalMultiplier: 17.0, destructionLevel: 2 },
  "titan-meteor": { shape: "circle", range: 36, offset: 22, duration: 2.8, totalMultiplier: 17.5, destructionLevel: 2 },
  "transit-singularity": { shape: "corridor", range: 84, halfWidth: 13, duration: 2.8, mult: 6.1, slow: 2.0, pulses: 3, totalMultiplier: 18.3, destructionLevel: 2, sound: "magicGravity" },
  "direct-connect-laser": { shape: "corridor", range: 92, halfWidth: 8, duration: 2.5, mult: 6.4, pulses: 3, totalMultiplier: 19.2, destructionLevel: 2, sound: "magicBeam" },
  // Rank SS — 4-Art Mythic Awakening Combos (62–75 MP, 22.0x–28.0x Power, Lv.3 Cataclysmic Destruction)
  "aurora-excalibur": { shape: "corridor", range: 112, halfWidth: 12, duration: 3.2, totalMultiplier: 22.0, destructionLevel: 3 },
  "singularity": { shape: "corridor", range: 118, halfWidth: 14, duration: 2.5, totalMultiplier: 24.0, destructionLevel: 3 },
  "malevolent-shrine": { shape: "circle", range: 72, duration: 4.5, totalMultiplier: 25.6, destructionLevel: 3 },
  "infinite-void": { shape: "circle", range: 78, duration: 6.0, totalMultiplier: 28.0, destructionLevel: 3 },
};

export function buildCloudArtCatalog() {
  const sumCost = ids => ids.reduce((sum, id) => sum + (SPELLS[id]?.cost || 0), 0);
  const maxCooldown = ids => ids.reduce((max, id) => Math.max(max, SPELLS[id]?.cooldown || 0), 0);
  const rankForCount = n => (n >= 5 ? "EX" : n === 4 ? "SS" : n === 3 ? "S" : n === 2 ? "A" : "B");
  const rankOrder = { B: 0, A: 1, S: 2, SS: 3, EX: 4 };

  const baseArts = Object.entries(SPELLS).map(([id, spell]) => ({
    id,
    tier: "base",
    rank: "B",
    tierLabel: "B · Base",
    label: spell.label,
    englishLabel: spell.englishLabel,
    service: spell.service,
    color: spell.color,
    spells: [id],
    cost: spell.cost,
    cooldown: spell.cooldown,
    range: spell.range,
    totalMultiplier: Number((spell.damage / 50).toFixed(1)),
    destructionLevel: id === "frost" ? 2 : 1,
  })).sort((a, b) => a.cost - b.cost || a.cooldown - b.cooldown);

  const cheapestCombos = new Map();
  for (const combo of COMBO_ARTS) {
    const spells = [...combo.requires];
    const cost = sumCost(spells);
    const cooldown = maxCooldown(spells);
    const rank = rankForCount(spells.length);
    const spec = COMBO_COVERAGE[combo.id];
    const candidate = {
      id: combo.id,
      tier: "combo",
      rank,
      tierLabel: `${rank} · ${spells.length}-Art`,
      label: combo.label,
      englishLabel: combo.englishLabel,
      service: combo.service,
      color: combo.color,
      spells,
      cost,
      cooldown,
      range: spec?.range ?? 32,
      totalMultiplier: spec?.totalMultiplier ?? Number(((spec?.mult || 3) * (spec?.pulses || 3)).toFixed(1)),
      destructionLevel: spec?.destructionLevel ?? (spells.length >= 4 ? 3 : spells.length === 3 ? 2 : 1),
    };
    const prev = cheapestCombos.get(combo.id);
    if (!prev ||
        candidate.cost < prev.cost ||
        (candidate.cost === prev.cost && candidate.cooldown < prev.cooldown) ||
        (candidate.cost === prev.cost && candidate.cooldown === prev.cooldown &&
          candidate.spells.length < prev.spells.length)) {
      cheapestCombos.set(combo.id, candidate);
    }
  }
  const comboArts = [...cheapestCombos.values()].sort(
    (a, b) => (rankOrder[a.rank] - rankOrder[b.rank]) || (a.totalMultiplier - b.totalMultiplier) || (a.cost - b.cost) || (a.cooldown - b.cooldown) || a.id.localeCompare(b.id),
  );

  const allSpells = Object.keys(SPELLS);
  const ultimateArt = {
    id: "global-deployment",
    tier: "ultimate",
    rank: "EX",
    tierLabel: "EX · Ultimate",
    label: "全域部署 / 地鳴",
    englishLabel: "Global Deployment / Rumbling",
    service: "AWS Global Infrastructure",
    color: SPELLS.storm.color,
    spells: allSpells,
    cost: sumCost(allSpells),
    cooldown: maxCooldown(allSpells),
    range: FULL_RELEASE_RANGE,
    totalMultiplier: 99,
    destructionLevel: 3,
  };

  return [...baseArts, ...comboArts, ultimateArt];
}

export const CLOUD_ART_CATALOG = buildCloudArtCatalog();

export function availableCloudArts(balance, infinitiveMagic = false, catalog = CLOUD_ART_CATALOG) {
  const list = Array.isArray(catalog) ? catalog : CLOUD_ART_CATALOG;
  const rankOrder = { B: 0, A: 1, S: 2, SS: 3, EX: 4 };
  const filtered = infinitiveMagic === true
    ? [...list]
    : list.filter(art => Number(balance) >= art.cost);
  return filtered.sort((a, b) => {
    const rDiff = (rankOrder[a.rank] ?? 9) - (rankOrder[b.rank] ?? 9);
    if (rDiff) return rDiff;
    if (a.rank === "B") return (a.cost - b.cost) || (a.cooldown - b.cooldown);
    return ((a.totalMultiplier ?? 0) - (b.totalMultiplier ?? 0)) ||
      (a.cost - b.cost) ||
      (a.cooldown - b.cooldown);
  });
}

const MAGIC_CAMERA_PRIORITY = {
  "release-boundary": 101,
  avatar: 100,
  titan: 100,
  "aurora-excalibur": 85,
  "infinite-void": 85,
  "planetary-devastation": 80,
  "susanoo-mecha": 78,
  "malevolent-shrine": 78,
  "time-rewind": 76,
  "titan-meteor": 74,
  singularity: 72,
  "almighty-push": 72,
  "blade-barrage": 70,
  "edge-flash": 70,
  omniscience: 68,
  "direct-connect-laser": 82,
  "guardduty-threat-nova": 80,
  "transit-singularity": 78,
  "kms-golden-chains": 76,
  "codepipeline-blade-rain": 76,
  "sqs-unlimited-queue": 74,
  "cloudtrail-audit-matrix": 74,
  "kinesis-stream-slash": 72,
  "glacier-deep-archive": 72,
  "shield-rho-aegis": 70,
  lightning: 35,
  clone: 32,
  domain: 28,
  ward: 24,
  anchor: 22,
  recall: 22,
};

function smoothstep(x) {
  const t = Math.min(1, Math.max(0, Number(x) || 0));
  return t * t * (3 - 2 * t);
}

function mixNum(a, b, t) {
  return a + (b - a) * t;
}

function envelope(age, duration, rampIn = 0.25, rampOut = Math.min(0.6, duration * 0.28)) {
  if (!Number.isFinite(age) || !Number.isFinite(duration) || duration <= 0 || age < 0 || age >= duration) return 0;
  const enter = rampIn > 0 ? smoothstep(age / rampIn) : 1;
  const exit = rampOut > 0 ? smoothstep((duration - age) / rampOut) : 1;
  return Math.min(enter, exit);
}

function extractEffectForward(effect) {
  if (effect?.source && Number.isFinite(effect.source.dx) && Number.isFinite(effect.source.dz)) {
    const len = Math.hypot(effect.source.dx, effect.source.dz);
    if (len > 1e-6) return { x: effect.source.dx / len, z: effect.source.dz / len };
  }
  if (effect?.source && Number.isFinite(effect.source.heading)) {
    return { x: Math.sin(effect.source.heading), z: Math.cos(effect.source.heading) };
  }
  if (effect?.from && effect?.to && Number.isFinite(effect.to.x) && Number.isFinite(effect.to.z)) {
    const dx = effect.to.x - effect.from.x;
    const dz = effect.to.z - effect.from.z;
    const len = Math.hypot(dx, dz);
    if (len > 1) return { x: dx / len, z: dz / len };
  }
  return null;
}

function effectSpanSq(effect) {
  if (!effect?.from || !effect?.to || !Number.isFinite(effect.to.x) || !Number.isFinite(effect.to.z)) return 0;
  const dx = effect.to.x - effect.from.x;
  const dz = effect.to.z - effect.from.z;
  return dx * dx + dz * dz;
}

export function computeMagicCameraPose(activeEffects = [], {
  baseDistance = 29,
  basePitch = 0.65,
  baseFov = 55,
  aspect = 16 / 9,
  charY = 0,
  reducedMotion = false,
} = {}) {
  const inactive = {
    active: false, kind: null, framing: 0, yawOffset: 0, pitchOffset: 0,
    lookAhead: 0, lookYOffset: 0, fovOffset: 0, forward: null, isFullRelease: false,
  };
  const list = Array.isArray(activeEffects) ? activeEffects : [];
  let best = null;
  let bestPriority = 0;
  let bestSpan = -1;

  for (const effect of list) {
    if (effect?.cinematic === false || effect?.ownerId === "enemy") continue;
    const prio = MAGIC_CAMERA_PRIORITY[effect?.kind] || 0;
    if (!prio) continue;
    const span = effectSpanSq(effect);
    if (prio > bestPriority || (prio === bestPriority && span > bestSpan)) {
      best = effect;
      bestPriority = prio;
      bestSpan = span;
    }
  }
  if (!best) return inactive;

  const kind = best.kind;
  const age = Number(best.age) || 0;
  const duration = Number(best.duration) || 1;
  const progress = Math.min(1, Math.max(0, age / Math.max(duration, 1e-6)));

  let w = 0;
  let rawFraming = baseDistance;
  let yawOffset = 0;
  let pitchOffset = 0;
  let lookAhead = 0;
  let lookYOffset = 0;
  let fovOffset = 0;
  let isFullRelease = false;

  if (kind === "release-boundary" || kind === "avatar" || kind === "titan") {
    isFullRelease = true;
    w = envelope(age, duration, 0.25, 0.7);
    const halfFov = baseFov * Math.PI / 360;
    const fitFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * Math.max(0.5, aspect)));
    rawFraming = FULL_RELEASE_RANGE / Math.sin(fitFov) / Math.hypot(1, basePitch || 0.65);
    yawOffset = 0.42 * Math.sin(progress * Math.PI * 1.35);
    pitchOffset = 0.20;
    lookYOffset = 10;
    fovOffset = 7;
  } else if (kind === "aurora-excalibur") {
    w = envelope(age, duration);
    const m = smoothstep((age - 0.65) / 0.25);
    rawFraming = mixNum(76, 88, m);
    yawOffset = mixNum(-0.50, -0.62, m);
    pitchOffset = mixNum(-0.08, 0.16, m);
    lookAhead = mixNum(12, 26, m);
    lookYOffset = mixNum(11, 4, m);
    fovOffset = mixNum(4, 8, m);
  } else if (kind === "infinite-void") {
    w = envelope(age, duration, 0.35, 0.65);
    rawFraming = 36;
    yawOffset = 0.18 * Math.sin(progress * Math.PI);
    pitchOffset = -0.36;
    lookYOffset = 8.5;
    fovOffset = 6;
  } else if (kind === "planetary-devastation") {
    w = envelope(age, duration);
    const m = smoothstep((age - 1.75) / 0.25);
    rawFraming = mixNum(68, 72, m);
    yawOffset = mixNum(0.48 * Math.sin(progress * Math.PI), 0.38, m);
    pitchOffset = mixNum(-0.05, 0.16, m);
    lookAhead = 20;
    lookYOffset = mixNum(13, 5, m);
    fovOffset = mixNum(6, 7, m);
  } else if (kind === "susanoo-mecha") {
    w = envelope(age, duration);
    rawFraming = 60;
    yawOffset = -0.46;
    pitchOffset = -0.06;
    lookYOffset = 7;
    fovOffset = 5;
  } else if (kind === "malevolent-shrine") {
    w = envelope(age, duration, 0.35, 0.65);
    rawFraming = 38;
    yawOffset = 0.16 * Math.sin(progress * Math.PI);
    pitchOffset = -0.34;
    lookYOffset = 8.0;
    fovOffset = 5;
  } else if (kind === "time-rewind") {
    w = envelope(age, duration);
    rawFraming = 56;
    yawOffset = -0.38;
    pitchOffset = 0.34;
    lookYOffset = 3;
    fovOffset = 4;
  } else if (kind === "titan-meteor") {
    w = envelope(age, duration);
    const m = smoothstep((age - 1.15) / 0.25);
    rawFraming = mixNum(62, 64, m);
    yawOffset = mixNum(-0.45, -0.42, m);
    pitchOffset = mixNum(-0.06, 0.20, m);
    lookAhead = mixNum(18, 20, m);
    lookYOffset = mixNum(14, 3, m);
    fovOffset = mixNum(5, 6, m);
  } else if (kind === "singularity") {
    w = envelope(age, duration);
    rawFraming = 84;
    yawOffset = 0.58;
    pitchOffset = 0.12;
    lookAhead = 24;
    lookYOffset = 5;
    fovOffset = 7;
  } else if (kind === "almighty-push") {
    w = envelope(age, duration);
    rawFraming = 56;
    yawOffset = 0.42 * Math.sin(progress * Math.PI);
    pitchOffset = 0.10;
    lookYOffset = 5;
    fovOffset = 5;
  } else if (kind === "blade-barrage") {
    w = envelope(age, duration);
    rawFraming = 66;
    yawOffset = -0.55;
    pitchOffset = 0.06;
    lookAhead = 20;
    lookYOffset = 5;
    fovOffset = 5;
  } else if (kind === "edge-flash") {
    w = envelope(age, duration);
    rawFraming = 60;
    yawOffset = 0.50;
    pitchOffset = 0.08;
    lookAhead = 18;
    lookYOffset = 3;
    fovOffset = 5;
  } else if (kind === "omniscience") {
    w = envelope(age, duration);
    rawFraming = 52;
    yawOffset = 0.42 * Math.sin(progress * Math.PI);
    pitchOffset = 0.16;
    lookYOffset = 5;
    fovOffset = 4;
  } else if (kind === "lightning") {
    w = envelope(age, duration, 0.18, 0.45);
    rawFraming = baseDistance + 8;
    yawOffset = -0.24;
    pitchOffset = -0.04;
    lookAhead = 12;
    lookYOffset = 1;
    fovOffset = 4;
  } else if (kind === "clone") {
    w = envelope(age, duration, 0.22, 0.65);
    rawFraming = 32;
    yawOffset = 0.42;
    pitchOffset = 0.08;
    lookAhead = 14;
    lookYOffset = 2.5;
    fovOffset = 5;
  } else if (kind === "domain") {
    w = envelope(age, duration, 0.35, 0.85);
    rawFraming = 38;
    yawOffset = 0.15 * Math.sin(progress * Math.PI);
    pitchOffset = -0.32;
    lookYOffset = 7.5;
    fovOffset = 4;
  } else if (kind === "ward") {
    w = age >= 0 && age < 1.8 ? Math.sin((age / 1.8) * Math.PI) : 0;
    rawFraming = 38;
    yawOffset = -0.24;
    pitchOffset = 0.08;
    lookYOffset = 1;
    fovOffset = 2.5;
  } else if (kind === "direct-connect-laser" || kind === "guardduty-threat-nova" || kind === "kinesis-stream-slash" || kind === "transit-singularity") {
    w = envelope(age, duration, 0.22, 0.55);
    const isLongBeam = kind === "direct-connect-laser" || kind === "guardduty-threat-nova" || kind === "transit-singularity";
    rawFraming = isLongBeam ? 72 : 58;
    yawOffset = (kind === "guardduty-threat-nova" || kind === "transit-singularity" ? 0.52 : -0.50) * (0.75 + 0.25 * Math.sin(progress * Math.PI));
    pitchOffset = 0.14;
    lookAhead = isLongBeam ? 24 : 16;
    lookYOffset = 4;
    fovOffset = isLongBeam ? 8 : 6;
  } else if (kind === "kms-golden-chains" || kind === "sqs-unlimited-queue" || kind === "codepipeline-blade-rain") {
    w = envelope(age, duration, 0.22, 0.55);
    rawFraming = 62;
    yawOffset = 0.48 * Math.sin(progress * Math.PI);
    pitchOffset = 0.22;
    lookAhead = 10;
    lookYOffset = 6;
    fovOffset = 6;
  } else if (kind === "cloudtrail-audit-matrix" || kind === "glacier-deep-archive" || kind === "shield-rho-aegis") {
    w = envelope(age, duration, 0.22, 0.55);
    rawFraming = kind === "shield-rho-aegis" ? 50 : 64;
    yawOffset = kind === "shield-rho-aegis"
      ? 0.72 * Math.sin(progress * Math.PI)
      : (kind === "glacier-deep-archive" ? -0.50 : 0.52) * Math.sin(progress * Math.PI);
    pitchOffset = kind === "shield-rho-aegis" ? 0.10 : 0.20;
    lookAhead = kind === "shield-rho-aegis" ? 11 : 8;
    lookYOffset = kind === "shield-rho-aegis" ? 5 : 4;
    fovOffset = 6;
  } else if (kind === "anchor" || kind === "recall") {
    const win = kind === "recall" ? Math.min(duration, 1.4) : 1.4;
    w = age >= 0 && age < win ? Math.sin((age / win) * Math.PI) : 0;
    rawFraming = 35;
    yawOffset = 0.32;
    pitchOffset = -0.06;
    lookYOffset = 2;
    fovOffset = 3;
  }

  if (w <= 1e-4) return inactive;

  const framing = rawFraming > baseDistance
    ? baseDistance + (rawFraming - baseDistance) * w
    : baseDistance;
  return {
    active: true,
    kind,
    framing,
    yawOffset: (reducedMotion ? 0 : yawOffset * w) || 0,
    pitchOffset: (pitchOffset * w) || 0,
    lookAhead: (lookAhead * w) || 0,
    lookYOffset: (lookYOffset * w) || 0,
    fovOffset: (reducedMotion ? 0 : fovOffset * w) || 0,
    forward: extractEffectForward(best),
    isFullRelease,
  };
}

export function rankLockableTargets(origin, baseForward, targets = [], { maxRange = 115 } = {}) {
  const ox = Number(origin?.x) || 0;
  const oy = Number(origin?.y) || 0;
  const oz = Number(origin?.z) || 0;
  const hLen = Math.hypot(baseForward?.x, baseForward?.z) || 1;
  const fx = (baseForward?.x ?? 0) / hLen;
  const fz = (baseForward?.z ?? 1) / hLen;
  if (!Array.isArray(targets)) return [];
  const scored = [];
  for (const target of targets) {
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) continue;
    const dx = target.x - ox;
    const dz = target.z - oz;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist > maxRange) continue;
    const dy = (Number(target.y) || 0) - oy;
    const dist3d = Math.hypot(dx, dy, dz);
    const dot = horizDist > 1e-4 ? (dx * fx + dz * fz) / horizDist : 1;
    const behindPenalty = dot < 0.15 ? 120 : 0;
    const score = behindPenalty + (1 - dot) * 28 + dist3d * 0.6;
    scored.push({ target, score, dist3d, dot });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.map(s => s.target);
}

export function cycleLockedTarget(currentId, origin, baseForward, targets = [], step = 1, opts = {}) {
  const ranked = rankLockableTargets(origin, baseForward, targets, opts);
  if (!ranked.length) return null;
  const dir = step < 0 ? -1 : 1;
  if (currentId === null || currentId === undefined) {
    return dir > 0 ? ranked[0] : ranked[ranked.length - 1];
  }
  const idx = ranked.findIndex(t => t.id === currentId);
  if (idx < 0) return dir > 0 ? ranked[0] : ranked[ranked.length - 1];
  return ranked[(idx + dir + ranked.length) % ranked.length];
}

export function resolveMagicAimDirection(origin, baseForward, targets = [], {
  lockedTarget = null,
  autoLock = false,
  cameraPitch = 0.65,
  maxRange = 120,
  minConeDot = 0.72,
  maxPitch = 0.96,
} = {}) {
  const ox = Number(origin?.x) || 0;
  const oy = Number(origin?.y) || 0;
  const oz = Number(origin?.z) || 0;
  const hLen = Math.hypot(baseForward?.x, baseForward?.z) || 1;
  const fx = (baseForward?.x ?? 0) / hLen;
  const fz = (baseForward?.z ?? 1) / hLen;

  // Priority 1: Explicit player-chosen locked target (Click / Tab / Q) -> exact 3D yaw + pitch!
  if (lockedTarget && Number.isFinite(lockedTarget.x) && Number.isFinite(lockedTarget.z)) {
    const dx = lockedTarget.x - ox;
    const dz = lockedTarget.z - oz;
    const horizDist = Math.max(0.5, Math.hypot(dx, dz));
    const dy = (Number(lockedTarget.y) || 0) - oy;
    const rawPitch = Math.atan2(dy, horizDist);
    const pitch = Math.max(-maxPitch, Math.min(maxPitch, rawPitch));
    const c = Math.cos(pitch);
    const bx = dx / horizDist;
    const bz = dz / horizDist;
    return { x: bx * c, y: Math.sin(pitch), z: bz * c, pitch, lockedTarget };
  }

  // Optional soft auto-lock (disabled by default so free-aim never snaps onto a random enemy)
  let best = null;
  let bestScore = Infinity;
  if (autoLock && Array.isArray(targets)) {
    for (const target of targets) {
      if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) continue;
      const dx = target.x - ox;
      const dz = target.z - oz;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist < 0.5 || horizDist > maxRange) continue;
      const dot = (dx * fx + dz * fz) / horizDist;
      if (horizDist > 10 && dot < minConeDot) continue;
      const ty = Number(target.y) || 0;
      const dy = ty - oy;
      if (Math.abs(Math.atan2(dy, horizDist)) > maxPitch + 0.25) continue;
      const elevBonus = Math.abs(dy) >= 2.5 ? -5 : 0;
      const score = (1 - dot) * 45 + horizDist * 0.25 + elevBonus;
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }
  }

  if (best) {
    const dx = best.x - ox;
    const dz = best.z - oz;
    const horizDist = Math.max(0.5, Math.hypot(dx, dz));
    const dy = (Number(best.y) || 0) - oy;
    const rawPitch = Math.atan2(dy, horizDist);
    const pitch = Math.max(-maxPitch, Math.min(maxPitch, rawPitch));
    const c = Math.cos(pitch);
    const bx = dx / horizDist;
    const bz = dz / horizDist;
    const blend = horizDist <= 10 ? 0.55 : 0.72;
    let aimX = fx * (1 - blend) + bx * blend;
    let aimZ = fz * (1 - blend) + bz * blend;
    const aLen = Math.hypot(aimX, aimZ) || 1;
    aimX /= aLen;
    aimZ /= aLen;
    return { x: aimX * c, y: Math.sin(pitch), z: aimZ * c, pitch, lockedTarget: best };
  }

  // Free-aim: straight along hero facing + optional camera-pitch up/down tilt
  const camP = Number.isFinite(Number(cameraPitch)) ? Number(cameraPitch) : 0.65;
  let freePitch = 0;
  if (camP < 0.45) {
    freePitch = Math.min(0.75, (0.45 - camP) * 1.6);
  } else if (camP > 0.85) {
    freePitch = -Math.min(0.78, (camP - 0.85) * 1.35);
  }
  const c = Math.cos(freePitch);
  return { x: fx * c, y: Math.sin(freePitch), z: fz * c, pitch: freePitch, lockedTarget: null };
}

export function inCorridor(origin, forward, target, { minZ = -1, maxZ = 100, halfWidth = 10, maxDy = 10 } = {}) {
  const fyRaw = Number.isFinite(Number(forward?.y)) ? Number(forward.y) : 0;
  const dx = (target?.x ?? 0) - (origin?.x ?? 0);
  const dy = (Number(target?.y) || 0) - (Number(origin?.y) || 0);
  const dz = (target?.z ?? 0) - (origin?.z ?? 0);
  if (Math.abs(fyRaw) > 1e-4) {
    const len3 = Math.hypot(forward?.x ?? 0, fyRaw, forward?.z ?? 0) || 1;
    const fx = (forward?.x ?? 0) / len3;
    const fy = fyRaw / len3;
    const fz = (forward?.z ?? 1) / len3;
    const along = dx * fx + dy * fy + dz * fz;
    if (along < minZ || along > maxZ) return false;
    const px = dx - fx * along;
    const py = dy - fy * along;
    const pz = dz - fz * along;
    return Math.hypot(px, py, pz) <= halfWidth;
  }
  const len = Math.hypot(forward?.x, forward?.z) || 1;
  const fx = (forward?.x ?? 0) / len;
  const fz = (forward?.z ?? 1) / len;
  if (Number.isFinite(maxDy) && Math.abs(dy) > maxDy) return false;
  const along = dx * fx + dz * fz;
  const lateral = Math.abs(dx * fz - dz * fx);
  return along >= minZ && along <= maxZ && lateral <= halfWidth;
}

export function validWallet(wallet) {
  return wallet?.max === 100 &&
    ["balance", "earned", "spent", "revision"].every(name =>
      Number.isSafeInteger(wallet[name]) && wallet[name] >= 0) && wallet.balance <= wallet.max;
}

// Only MP accounting is server-authoritative; combat and its effects still run locally.
export class MagicWallet {
  constructor({ baseUrl, readKey, getToken = null, fetcher = (...args) => globalThis.fetch(...args),
    uuid = () => globalThis.crypto.randomUUID(), changed = () => {} }) {
    Object.assign(this, { baseUrl, readKey, getToken, fetcher, uuid, changed });
    this.epoch = 0;
    this.key = "";
    this.reset();
  }
  reset() {
    this.epoch++;
    this.wallet = null;
    this.pending = null;
    this.applied = new Set();
    this.checking = 0;
    this.busy = false;
    this.error = "";
  }
  syncKey() {
    let key = "";
    try { key = this.readKey()?.trim() || ""; } catch { /* Fail closed without a token. */ }
    const identity = getTokenIdentity(key);
    this.key = key;
    if (identity !== this.identity) {
      this.identity = identity;
      this.reset();
      this.changed();
    }
    return key;
  }
  current(epoch) {
    this.syncKey();
    return epoch === this.epoch;
  }
  accept(wallet) {
    if (!validWallet(wallet)) throw new Error("The server returned an invalid MP wallet. Please retry.");
    if (!this.wallet || wallet.revision >= this.wallet.revision) this.wallet = { ...wallet };
  }
  acceptServerWallet(wallet) {
    this.syncKey();
    if (!this.key || !validWallet(wallet)) return false;
    if (!this.wallet || wallet.revision >= this.wallet.revision) {
      this.wallet = { ...wallet };
      this.error = "";
      this.changed();
      return true;
    }
    return false;
  }
  async resolveToken(options) {
    let token = this.key;
    if (typeof this.getToken === "function") {
      try {
        const fresh = String((await this.getToken(options)) || "").trim();
        if (fresh) token = fresh;
      } catch { /* Fall back to current stored token. */ }
    }
    return token;
  }
  async request(path, body) {
    const send = token => this.fetcher(new URL(path, this.baseUrl), {
      method: body ? "POST" : "GET",
      headers: authHeaders(token, body ? { "Content-Type": "application/json" } : {}),
      cache: "no-store", signal: AbortSignal.timeout(20000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (typeof this.getToken !== "function") {
      return send(this.key);
    }
    const firstToken = await this.resolveToken();
    const response = await send(firstToken);
    if (response.status === 401) {
      const refreshed = await this.resolveToken({ forceRefresh: true });
      if (refreshed && refreshed !== firstToken) {
        return send(refreshed);
      }
    }
    return response;
  }
  async refresh() {
    this.syncKey();
    if (!this.key) { this.error = "Sign in to load MP."; this.changed(); return false; }
    const epoch = this.epoch, before = this.wallet;
    this.checking++;
    this.error = "";
    this.changed();
    try {
      const response = await this.request("voice/wallet");
      if (!this.current(epoch)) return false;
      if (!response.ok) {
        const authFailed = response.status === 401 || response.status === 403;
        throw Object.assign(new Error(authFailed
          ? "Your sign-in session expired. Sign in again to load MP." : "Could not load MP. Please retry."),
        { authFailed });
      }
      const wallet = await response.json();
      if (!this.current(epoch)) return false;
      this.accept(wallet);
      return true;
    } catch (error) {
      if (!this.current(epoch)) return false;
      if (this.wallet === before) {
        if (!before || error?.authFailed) this.wallet = null;
        this.error = error instanceof TypeError ? "Could not connect to load MP. Please retry." :
          error.name === "TimeoutError" || error.name === "AbortError" ? "MP checking timed out. Please retry." : error.message;
      }
      return false;
    } finally {
      if (this.current(epoch)) { this.checking--; this.changed(); }
    }
  }
  async cast({ spell, level, spells, valid, execute }) {
    this.syncKey();
    if (this.busy || this.checking) return false;
    const combined = spells !== undefined;
    const ids = combined ? spells : [spell];
    if (!validSpellSelection(ids) || (!combined &&
        (!Number.isInteger(level) || level < 1 || level > 3)) || !valid()) return false;
    const selection = combined ? { spells: [...ids].sort() } : { spell, level };
    if (!this.key || (!this.wallet && !this.pending)) {
      this.error = "Load your server MP wallet before casting."; this.changed(); return false;
    }
    if (this.pending && (combined ? JSON.stringify(this.pending.spells) !== JSON.stringify(selection.spells) :
      this.pending.spell !== spell || this.pending.level !== level || this.pending.spells)) {
      this.error = "Retry the reserved art selection first to resolve its MP reservation.";
      this.changed(); return false;
    }
    const cost = ids.reduce((sum, id) => sum + SPELLS[id].cost, 0);
    if (!this.pending && this.wallet.balance < cost) {
      this.error = `Need ${cost} MP. Complete graded voice activities to earn MP.`; this.changed(); return false;
    }
    const epoch = this.epoch;
    this.busy = true;
    this.error = "";
    this.changed();
    try {
      this.pending ||= { requestId: this.uuid(), ...selection, authorized: false };
      const pending = this.pending;
      if (!pending.authorized) {
        const response = await this.request("voice/casts", {
          requestId: pending.requestId, ...selection,
        });
        if (!this.current(epoch)) return false;
        if (!response.ok) {
          if (response.status >= 400 && response.status < 500) this.pending = null;
          if (response.status === 409) {
            await this.refresh();
            if (!this.current(epoch)) return false;
          }
          throw new Error(response.status === 401 || response.status === 403
            ? "Your sign-in session expired. Sign in again before casting."
            : response.status === 429 ? "The server cooldown is active. Wait before retrying."
            : response.status === 409 ? "The server rejected this cast: check MP and wait for the shared cooldown before retrying."
            : "MP reservation failed. Retry the same spell and level.");
        }
        const result = await response.json();
        if (!this.current(epoch)) return false;
        if (result.requestId !== pending.requestId || result.cost !== cost ||
            (combined ? JSON.stringify(result.spells) !== JSON.stringify(selection.spells) :
              result.spell !== spell || result.level !== level)) {
          throw new Error("The server returned an invalid cast authorization.");
        }
        this.accept(result.wallet);
        pending.authorized = true;
      }
      if (this.applied.has(pending.requestId)) { this.pending = null; return false; }
      if (!valid()) {
        this.error = "MP reserved. Return to gameplay and retry the same spell and level to cast.";
        return false;
      }
      // Mark before invoking local effects so an exception cannot replay a paid cast.
      this.applied.add(pending.requestId);
      this.pending = null;
      let paid = false;
      return execute(amount => {
        if (paid || amount !== cost) return false;
        paid = true;
        return true;
      }) === true;
    } catch (error) {
      if (!this.current(epoch)) return false;
      this.error = this.pending
        ? "MP reservation is unresolved. Retry the same spell and level; its request ID is kept to avoid paying twice."
        : error.message;
      return false;
    } finally {
      if (this.current(epoch)) { this.busy = false; this.changed(); }
    }
  }
}

export class MagicCombat {
  constructor({ targets, canWalk, clear, damage, slow, push, effect, power = () => 50,
    recover = () => false, defeat = (target, batch) => damage(target, Number.MAX_SAFE_INTEGER, batch),
    waveClear = clear, heal = () => false, playerPosition = null, sound = () => {}, destroy = null,
    querySurface = null }) {
    Object.assign(this, {
      targets, canWalk, clear, damage, slow, push, effect, power, recover, defeat,
      waveClear, heal, playerPosition, sound, destroy, querySurface,
    });
    this.cooldown = 0;
    this.fields = [];
    this.clones = [];
    this.combos = [];
    this.anchor = null;
    this.release = null;
  }
  _sampleSurfaceY(x, z, fallbackY = 0) {
    const baseY = Number(fallbackY) || 0;
    if (typeof this.querySurface !== "function") return baseY;
    const res = this.querySurface(x, z, baseY);
    if (typeof res === "number" && Number.isFinite(res)) return res;
    if (res && Number.isFinite(res.y)) return res.y;
    return baseY;
  }
  resolveOffsetCenter(origin, forward, offset) {
    const oy = Number(origin?.y) || 0;
    for (let d = offset; d >= 0; d -= 2) {
      const cx = origin.x + forward.x * d;
      const cz = origin.z + forward.z * d;
      const cy = this._sampleSurfaceY(cx, cz, oy);
      const candidate = { x: cx, y: cy, z: cz };
      if (this.waveClear(origin, candidate)) return candidate;
    }
    return { x: origin.x, y: oy, z: origin.z };
  }
  enemies(from, range, clear = this.clear, maxDy = 10, { groundAnchored = false } = {}) {
    const fromY = Number(from?.y) || 0;
    return this.targets().filter(target => {
      if (Math.hypot(target.x - from.x, target.z - from.z) > range) return false;
      const targetY = Number(target.y) || 0;
      if (Number.isFinite(maxDy)) {
        const dy = Math.abs(targetY - fromY);
        const okGround = groundAnchored && targetY <= maxDy;
        if (dy > maxDy && !okGround) return false;
      }
      return clear(from, target);
    }).sort((a, b) =>
      Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
  }
  canCast(id, level, origin, direction) {
    const spell = Object.hasOwn(SPELLS, id) ? SPELLS[id] : null;
    const length = Math.hypot(direction?.x, direction?.z);
    if (!spell || !Number.isInteger(level) || level < 1 || level > 3 || this.cooldown > 0 ||
        !length || !Number.isFinite(length) || !Number.isFinite(origin?.x) || !Number.isFinite(origin?.z)) return false;
    return true;
  }
  castCombination(ids, level, origin, direction, pay) {
    if (!validSpellSelection(ids) || !ids.every(id => this.canCast(id, level, origin, direction)) ||
        typeof pay !== "function" || pay(ids.reduce((sum, id) => sum + SPELLS[id].cost, 0)) !== true) return false;
    const batch = {};
    const combo = comboArtFor(ids);
    const ultimate = Object.keys(SPELLS).every(id => ids.includes(id));
    const originY = Number(origin?.y) || 0;
    try {
      if (combo) {
        this.spawnCombo(combo, origin, direction, batch);
      } else if (!ultimate) {
        for (const id of ids) {
          this.cooldown = 0;
          this.cast(id, level, origin, direction, () => true, batch);
        }
      }
      if (ultimate) {
        if (this.release) {
          this.release.done = true;
          this.release.waves.forEach(wave => { wave.done = true; });
        }
        this.release = { x: origin.x, y: originY, z: origin.z, age: 0, strikes: 0, batch, waves: [],
          heading: Math.atan2(direction.x, direction.z) };
        this.effect("release-boundary", this.release, { range: FULL_RELEASE_RANGE, duration: 6, color: SPELLS.storm.color }, 1);
      }
    } finally { this.cooldown = Math.max(...ids.map(id => SPELLS[id].cooldown)); }
    return true;
  }
  spawnCombo(combo, origin, direction, batch) {
    const horizLen = Math.hypot(direction.x, direction.z) || 1;
    const rawDy = Number.isFinite(Number(direction?.y)) ? Number(direction.y) : 0;
    const len3 = Math.hypot(direction.x, rawDy, direction.z) || horizLen;
    const forward = { x: direction.x / horizLen, z: direction.z / horizLen };
    const dir3 = { x: direction.x / len3, y: rawDy / len3, z: direction.z / len3 };
    const power = this.power();
    const spec = COMBO_COVERAGE[combo.id] || { shape: "circle", range: 32, duration: 3.0 };
    const originY = Number(origin?.y) || 0;
    const center = spec.offset ? this.resolveOffsetCenter(origin, forward, spec.offset) : { x: origin.x, y: originY, z: origin.z };
    const state = {
      id: combo.id,
      x: center.x,
      y: center.y ?? originY,
      z: center.z,
      ...(spec.shape === "corridor" ? { dx: dir3.x, dy: dir3.y, dz: dir3.z } : {}),
      age: 0,
      step: 0,
      duration: spec.duration,
      power,
      batch,
    };
    this.combos.push(state);
    this.effect(combo.id, state, {
      ...(spec.shape === "corridor" ? { dx: dir3.x, dy: dir3.y, dz: dir3.z, halfWidth: spec.halfWidth } : {}),
      range: spec.range,
      duration: spec.duration,
      color: combo.color,
    }, 1);
  }
  cast(id, level, origin, direction, pay, batch = {}) {
    if (!this.canCast(id, level, origin, direction) || typeof pay !== "function" || pay(SPELLS[id].cost) !== true) return false;
    const spell = SPELLS[id], length = Math.hypot(direction.x, direction.z);
    const forward = { x: direction.x / length, z: direction.z / length };
    const rawDy = Number.isFinite(Number(direction?.y)) ? Number(direction.y) : 0;
    const len3 = Math.hypot(direction.x, rawDy, direction.z) || length;
    const dir3 = { x: direction.x / len3, y: rawDy / len3, z: direction.z / len3 };
    const range = spell.range, damage = spellDamage(id, level, this.power());
    const originY = Number(origin?.y) || 0;
    const castOrigin = { x: origin.x, y: originY, z: origin.z };
    this.cooldown = spell.cooldown;
    this.effect("cast", castOrigin, { color: spell.color }, level);
    const inFront = target => {
      const dx = target.x - origin.x, dz = target.z - origin.z, distance = Math.hypot(dx, dz);
      return distance <= 5 || (dx * forward.x + dz * forward.z) / distance >= 0.5;
    };
    const enemies = this.enemies(castOrigin, range, this.clear, id === "lightning" ? 45 : 10);
    if (id === "fireball") {
      this.destroy?.circle?.(origin.x, origin.z, 4.5, { spell: "fireball", power: 1, carveGround: false });
      this.clones.forEach(clone => { clone.done = true; });
      this.clones.length = 0;
      const peered = this.fields.some(field => field.id === "storm" && !field.done);
      for (let index = 0; index < 5; index++) {
        const offset = (index - 2) * 3.4;
        const stagger = -Math.abs(index - 2) * 1.4;
        const sx = origin.x + forward.z * offset + forward.x * stagger;
        const sz = origin.z - forward.x * offset + forward.z * stagger;
        const spawn = {
          x: sx,
          y: this._sampleSurfaceY(sx, sz, originY),
          z: sz,
        };
        const position = this.canWalk(spawn.x, spawn.z) && this.clear(castOrigin, spawn) ? spawn : castOrigin;
        const clone = { x: position.x, y: position.y ?? originY, z: position.z, dx: forward.x, dz: forward.z,
          age: 0, strikes: 0, hitStrikes: 0, lastHitAge: -1, engageHold: 0,
          damage, batch, peered, slot: index };
        this.clones.push(clone);
        this.effect("clone", clone, { duration: 3.2 }, 1);
      }
    } else if (id === "lightning") {
      const preferredId = direction?.lockedTargetId ?? batch?.lockedTargetId ?? null;
      let target = (preferredId && enemies.find(enemy => enemy.id === preferredId)) || enemies.find(inFront);
      let from = castOrigin;
      const hit = new Set();
      for (let i = 0; target && i < 3; i++) {
        hit.add(target.id);
        this.effect("lightning", from, target, level);
        this.destroy?.circle?.(target.x, target.z, 3.5, { spell: "lightning", power: 1, carveGround: (Number(target.y) || 0) <= 3.5 });
        this.damage(target, Math.round(damage * 0.5 ** i), batch);
        from = target;
        target = this.enemies(from, 40, this.clear, 45).find(enemy => !hit.has(enemy.id));
      }
      const domain = this.fields.find(field => field.id === "frost" && !field.done);
      if (domain) {
        for (const extra of this.enemies(domain, SPELLS.frost.range, this.clear, 24, { groundAnchored: true })) {
          if (hit.has(extra.id)) continue;
          hit.add(extra.id);
          this.effect("lightning", domain, extra, level);
          this.destroy?.circle?.(extra.x, extra.z, 3.5, { spell: "lightning", power: 1, carveGround: (Number(extra.y) || 0) <= 3.5 });
          this.damage(extra, Math.round(damage * 0.5), batch);
          this.slow?.(extra, extra.boss ? 0.4 : 1.5);
        }
      }
      const ex = origin.x + dir3.x * range;
      const ez = origin.z + dir3.z * range;
      const endY = Math.abs(dir3.y) > 1e-4
        ? Math.max(0.5, originY + dir3.y * range)
        : this._sampleSurfaceY(ex, ez, originY);
      const endPoint = { x: ex, y: endY, z: ez };
      this.effect("lightning", castOrigin, endPoint, level);
      this.destroy?.corridor?.(castOrigin, dir3, range, 2.0, { spell: "lightning", power: 1 });
      this.destroy?.circle?.(endPoint.x, endPoint.z, 3.5, { spell: "lightning", power: 1, carveGround: endY <= 3.5 && dir3.y <= 0.10 });
      if (hit.size && Math.hypot(from.x - endPoint.x, from.z - endPoint.z) > 8)
        this.effect("lightning", from, endPoint, level);
    } else if (id === "shockwave") {
      if (this.anchor) this.anchor.done = true;
      this.anchor = { x: origin.x, y: originY, z: origin.z, age: 0 };
      this.effect("anchor", this.anchor, { range: 3, duration: 13 }, 1);
      this.destroy?.circle?.(origin.x, origin.z, 4, { spell: "shockwave", power: 1 });
      this.heal?.(level);
    } else {
      for (const previous of this.fields.filter(field => field.id === id)) previous.done = true;
      this.fields = this.fields.filter(field => field.id !== id);
      const field = { id, x: origin.x, y: originY, z: origin.z, age: 0, pulse: 0, damage, hit: new Set(), batch };
      this.fields.push(field);
      this.effect(id === "frost" ? "domain" : "ward", field, { range, duration: id === "frost" ? 6 : 8 }, 1);
      this.destroy?.circle?.(origin.x, origin.z, range, { spell: id, power: 1 });
    }
    return true;
  }
  update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.release) {
      const release = this.release;
      release.age += dt;
      while (release.strikes < 3 && release.age + 1e-8 >= 0.7 + release.strikes * 1.6) {
        const wave = { x: release.x, y: release.y ?? 0, z: release.z, startedAt: 0.7 + release.strikes * 1.6,
          age: 0, radius: 0, hit: new Set() };
        release.waves.push(wave);
        release.strikes++;
        for (let i = 0; i < 4; i++) this.effect("release-wave", wave, {
          range: FULL_RELEASE_RANGE, heading: release.heading + i * Math.PI / 2,
          color: i % 2 ? SPELLS.storm.color : SPELLS.lightning.color, duration: 1.4,
        }, 1);
        this.sound?.("magicWave");
      }
      for (const wave of release.waves) {
        if (wave.done) continue;
        wave.age = Math.max(0, release.age - wave.startedAt);
        wave.radius = FULL_RELEASE_RANGE * Math.min(1, wave.age / 1.2);
        if (wave.radius > (wave.destroyedRadius || 0) + 4 || (wave.radius >= FULL_RELEASE_RANGE && (wave.destroyedRadius || 0) < FULL_RELEASE_RANGE)) {
          const carveThisStep = !wave.carvedTerrain && wave.radius >= 26;
          if (carveThisStep) wave.carvedTerrain = true;
          wave.destroyedRadius = wave.radius;
          this.destroy?.circle?.(wave.x, wave.z, wave.radius, { spell: "release-wave", power: 3, carveGround: carveThisStep });
        }
        for (const target of this.enemies(wave, wave.radius, this.waveClear, 45, { groundAnchored: true })) {
          if (wave.hit.has(target.id)) continue;
          wave.hit.add(target.id);
          this.defeat(target, release.batch);
        }
        if (wave.age >= 1.4) wave.done = true;
      }
      if (release.strikes === 3 && release.waves.every(wave => wave.done)) {
        release.done = true;
        this.release = null;
      }
    }
    for (const clone of [...this.clones]) {
      let remaining = Math.min(dt, 3.2 - clone.age);
      const sealReach = clone.peered ? 7.5 : 5.5;
      const strikeReach = clone.peered ? 9.5 : 7.5;
      const inStrikeArc = target => {
        const dx = target.x - clone.x, dz = target.z - clone.z;
        return dx * clone.dx + dz * clone.dz >= -4.5;
      };
      while (remaining > 0) {
        const step = Math.min(remaining, 0.05);
        remaining -= step;
        clone.age += step;
        const holding = (clone.engageHold || 0) > 0;
        if (holding) clone.engageHold = Math.max(0, clone.engageHold - step);
        const speed = holding ? 2.5 : 12.5;
        const nx = clone.x + clone.dx * step * speed;
        const nz = clone.z + clone.dz * step * speed;
        const ny = this._sampleSurfaceY(nx, nz, clone.y ?? 0);
        const next = { x: nx, y: ny, z: nz };
        if (!this.canWalk(next.x, next.z)) {
          this.destroy?.circle?.(next.x, next.z, 2.5, { spell: "fireball", power: 1 });
        }
        if (this.canWalk(next.x, next.z) && this.clear(clone, next)) {
          clone.x = next.x; clone.y = next.y; clone.z = next.z;
        }
        let emittedFx = false;
        if (clone.strikes < 3 && clone.age + 1e-8 >= 0.6 + clone.strikes * 0.85) {
          clone.strikes++;
          this.effect("seal", clone, { color: SPELLS.fireball.color, range: sealReach }, 1);
          this.sound?.("magicBarrage");
          this.destroy?.corridor?.(clone, { x: clone.dx, z: clone.dz }, sealReach, sealReach * 0.75, { spell: "fireball", power: 1 });
          emittedFx = true;
        }
        if ((clone.hitStrikes || 0) < 3 && (clone.age - (clone.lastHitAge ?? -1)) >= 0.32 - 1e-8) {
          const targets = this.enemies(clone, strikeReach, this.clear, 5).filter(inStrikeArc).slice(0, 4);
          if (targets.length > 0) {
            clone.hitStrikes = (clone.hitStrikes || 0) + 1;
            clone.lastHitAge = clone.age;
            clone.engageHold = 0.32;
            if (!emittedFx) {
              this.effect("seal", clone, { color: SPELLS.fireball.color, range: sealReach }, 1);
              this.sound?.("magicBarrage");
              this.destroy?.corridor?.(clone, { x: clone.dx, z: clone.dz }, sealReach, sealReach * 0.75, { spell: "fireball", power: 1 });
            }
            for (const target of targets) {
              this.damage(target, Math.round(clone.damage / 3), clone.batch);
              if (clone.peered) this.push?.(target, clone, target.boss ? 0.5 : 2.5);
            }
          }
        }
      }
      if (clone.age < 3.2 - 1e-8) continue;
      clone.done = true;
      this.clones.splice(this.clones.indexOf(clone), 1);
    }
    for (const field of [...this.fields]) {
      field.age += dt;
      const targets = this.enemies(field, SPELLS[field.id].range, this.clear, field.id === "frost" ? 24 : 16, {
        groundAnchored: field.id === "frost",
      });
      if (field.id === "frost") {
        const pulses = Math.min(6, Math.floor(field.age));
        while (field.pulse < pulses) {
          field.pulse++;
          for (const target of targets) {
            this.damage(target, Math.round(field.damage / 10), field.batch);
            this.slow(target, target.boss ? 0.25 : 1.2);
          }
        }
        if (field.age >= 6) {
          for (const target of targets) this.damage(target, Math.round(field.damage * 0.4), field.batch);
          this.effect("seal", field, { range: SPELLS.frost.range, color: SPELLS.frost.color }, 1);
          this.sound?.("magicDomain");
          this.destroy?.circle?.(field.x, field.z, SPELLS.frost.range, { spell: "frost", power: 2 });
        }
      } else {
        for (const target of targets) {
          if (field.hit.has(target.id)) continue;
          field.hit.add(target.id);
          this.damage(target, field.damage, field.batch);
          this.push(target, field, target.boss ? 1 : 6);
        }
      }
      if (field.age >= (field.id === "frost" ? 6 : 8)) {
        field.done = true;
        this.fields.splice(this.fields.indexOf(field), 1);
      }
    }
    if (this.anchor && (this.anchor.age += dt) >= 13) {
      this.anchor.done = true;
      this.anchor = null;
    }
    for (const combo of [...this.combos]) {
      combo.age += dt;
      const spec = COMBO_COVERAGE[combo.id];
      if (spec?.followPlayer && typeof this.playerPosition === "function") {
        const pos = this.playerPosition();
        if (Number.isFinite(pos?.x) && Number.isFinite(pos?.z)) {
          combo.x = pos.x;
          combo.z = pos.z;
          if (Number.isFinite(pos?.y)) combo.y = pos.y;
        }
      }
      const dPower = spec?.destructionLevel ?? 2;
      const comboAngled = Math.abs(combo.dy || 0) > 1e-4;
      const corridorMaxDy = comboAngled ? Infinity : 12;
      if (combo.id === "blade-barrage") {
        const range = spec?.range ?? 58;
        const halfWidth = spec?.halfWidth ?? 13;
        while (combo.step < 3 && combo.age + 1e-8 >= 0.55 + combo.step * 0.7) {
          combo.step++;
          this.sound?.("magicBarrage");
          const front = Math.min(range, Math.max(25, combo.age * 42));
          const forward = { x: combo.dx, y: combo.dy || 0, z: combo.dz };
          this.destroy?.corridor?.(combo, forward, front, halfWidth, { spell: combo.id, power: dPower, carveGround: combo.step === 1 || combo.step === 3 });
          const targets = this.enemies(combo, range + 4, this.waveClear, corridorMaxDy)
            .filter(target => inCorridor(combo, forward, target, { minZ: -4, maxZ: front, halfWidth, maxDy: 12 }));
          for (const target of targets) this.damage(target, Math.round(combo.power * 3.2), combo.batch);
        }
      } else if (combo.id === "singularity") {
        const range = spec?.range ?? 118;
        const halfWidth = spec?.halfWidth ?? 14;
        while (combo.step < 4 && combo.age + 1e-8 >= 0.55 + combo.step * 0.6) {
          combo.step++;
          this.sound?.(combo.step === 1 ? "magicBeam" : "magicGravity");
          const shoot = Math.max(0, Math.min(1, (combo.age - 0.35) / Math.max(0.1, combo.duration - 0.35)));
          const orbZ = 5 + shoot * range;
          const forward = { x: combo.dx, y: combo.dy || 0, z: combo.dz };
          this.destroy?.corridor?.(combo, forward, Math.min(range + 5, orbZ + 10), halfWidth, { spell: combo.id, power: dPower, carveGround: combo.step === 1 || combo.step === 3 });
          for (const target of this.enemies(combo, range + 10, this.waveClear, corridorMaxDy)) {
            if (inCorridor(combo, forward, target, { minZ: -4, maxZ: Math.min(range + 5, orbZ + 10), halfWidth, maxDy: 12 })) {
              this.damage(target, Math.round(combo.power * 6.0), combo.batch);
              this.push?.(target, combo, target.boss ? 2.0 : 6);
              this.slow?.(target, target.boss ? 0.6 : 1.4);
            }
          }
        }
      } else if (combo.id === "almighty-push") {
        while (combo.step < 2 && combo.age + 1e-8 >= 0.35 + combo.step * 0.85) {
          combo.step++;
          this.sound?.("magicGravity");
          const fullRange = spec?.range ?? 32;
          const stepRange = combo.step === 1 ? fullRange * 0.55 : fullRange;
          this.destroy?.circle?.(combo.x, combo.z, stepRange, { spell: combo.id, power: dPower, carveGround: combo.step === 1 });
          for (const target of this.enemies(combo, fullRange, this.waveClear, 24, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 5.0), combo.batch);
            this.push?.(target, combo, target.boss ? 2.0 : 7);
          }
        }
      } else if (combo.id === "omniscience") {
        while (combo.step < 6 && combo.age + 1e-8 >= 0.8 + combo.step * 1.0) {
          combo.step++;
          if (combo.step === 1 || combo.step === 4) this.sound?.("magicDomain");
          this.destroy?.circle?.(combo.x, combo.z, spec?.range ?? 30, { spell: combo.id, power: dPower });
          for (const target of this.enemies(combo, spec?.range ?? 30, this.waveClear, 24, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 2.0), combo.batch);
            this.slow?.(target, target.boss ? 0.5 : 1.5);
          }
        }
      } else if (combo.id === "edge-flash") {
        const range = spec?.range ?? 66;
        const halfWidth = spec?.halfWidth ?? 8;
        while (combo.step < 3 && combo.age + 1e-8 >= 0.4 + combo.step * 0.75) {
          combo.step++;
          this.sound?.("magicBeam");
          const front = Math.min(range, Math.max(0, combo.age / 1.2) * range);
          const forward = { x: combo.dx, y: combo.dy || 0, z: combo.dz };
          this.destroy?.corridor?.(combo, forward, Math.min(range, front + 4), halfWidth, { spell: combo.id, power: dPower, carveGround: combo.step === 1 || combo.step === 3 });
          for (const target of this.enemies(combo, range + 4, this.waveClear, corridorMaxDy)) {
            if (inCorridor(combo, forward, target, { minZ: -4, maxZ: Math.min(range, front + 4), halfWidth, maxDy: 12 }))
              this.damage(target, Math.round(combo.power * 4.1), combo.batch);
          }
        }
      } else if (combo.id === "titan-meteor") {
        const range = spec?.range ?? 36;
        if (combo.step === 0 && combo.age + 1e-8 >= 1.2) {
          combo.step++;
          this.sound?.("magicMeteor");
          this.destroy?.circle?.(combo.x, combo.z, range, { spell: combo.id, power: Math.max(dPower, 3), carveGround: true });
          for (const target of this.enemies(combo, range, this.waveClear, 26, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 10.5), combo.batch);
            this.push?.(target, combo, target.boss ? 2.0 : 4.5);
          }
        }
        if (combo.step === 1 && combo.age + 1e-8 >= 1.35) {
          combo.step++;
          this.sound?.("magicMeteor");
          this.destroy?.circle?.(combo.x, combo.z, range, { spell: combo.id, power: dPower, carveGround: false });
          for (const target of this.enemies(combo, range, this.waveClear, 26, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 7.0), combo.batch);
            this.push?.(target, combo, target.boss ? 1.2 : 3.0);
          }
        }
      } else if (combo.id === "susanoo-mecha") {
        while (combo.step < 4 && combo.age + 1e-8 >= 0.4 + combo.step * 0.75) {
          combo.step++;
          this.sound?.("magicBarrage");
          const fullRange = spec?.range ?? 42;
          const stepRange = combo.step === 1 ? fullRange * 0.55 : combo.step === 2 ? fullRange * 0.8 : fullRange;
          this.destroy?.circle?.(combo.x, combo.z, stepRange, { spell: combo.id, power: dPower, carveGround: combo.step === 1 });
          for (const target of this.enemies(combo, fullRange, this.waveClear, 26, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 3.9), combo.batch);
            this.push?.(target, combo, target.boss ? 1.5 : 4);
          }
        }
      } else if (combo.id === "malevolent-shrine") {
        const range = spec?.range ?? 72;
        while (combo.step < 8 && combo.age + 1e-8 >= 0.35 + combo.step * 0.5) {
          combo.step++;
          this.sound?.("magicBarrage");
          this.destroy?.circle?.(combo.x, combo.z, range, { spell: combo.id, power: dPower });
          // Sure-hit Domain Expansion: every monster inside the visual domain boundary deducts HP (ignores hidden walls & altitude)
          for (const target of this.enemies(combo, range, () => true, Infinity, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 3.2), combo.batch);
            this.slow?.(target, target.boss ? 0.6 : 1.8);
          }
        }
      } else if (combo.id === "planetary-devastation") {
        const range = spec?.range ?? 40;
        while (combo.step < 3 && combo.age + 1e-8 >= 0.45 + combo.step * 0.45) {
          combo.step++;
          this.sound?.("magicGravity");
          for (const target of this.enemies(combo, range, this.waveClear, 26, { groundAnchored: true })) {
            this.push?.(target, combo, target.boss ? -1.8 : -5.0);
            this.slow?.(target, target.boss ? 0.6 : 1.6);
          }
        }
        if (combo.step === 3 && combo.age + 1e-8 >= 1.9) {
          combo.step++;
          this.sound?.("magicMeteor");
          this.destroy?.circle?.(combo.x, combo.z, range, { spell: combo.id, power: dPower });
          for (const target of this.enemies(combo, range, this.waveClear, 26, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 17.0), combo.batch);
            this.push?.(target, combo, target.boss ? 2.5 : 6.5);
          }
        }
      } else if (combo.id === "time-rewind") {
        while (combo.step < 4 && combo.age + 1e-8 >= 0.4 + combo.step * 0.85) {
          combo.step++;
          this.sound?.("magicTime");
          this.destroy?.circle?.(combo.x, combo.z, spec?.range ?? 38, { spell: combo.id, power: dPower });
          for (const target of this.enemies(combo, spec?.range ?? 38, this.waveClear, 24, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * 4.1), combo.batch);
            this.slow?.(target, target.boss ? 1.0 : 2.8);
          }
        }
      } else if (combo.id === "aurora-excalibur") {
        const range = spec?.range ?? 112;
        const halfWidth = spec?.halfWidth ?? 12;
        while (combo.step < 4 && combo.age + 1e-8 >= 0.75 + combo.step * 0.55) {
          combo.step++;
          if (combo.step === 1 || combo.step === 3) this.sound?.("magicBeam");
          const forward = { x: combo.dx, y: combo.dy || 0, z: combo.dz };
          this.destroy?.corridor?.(combo, forward, range + 2.5, halfWidth, { spell: combo.id, power: dPower, carveGround: combo.step === 1 });
          for (const target of this.enemies(combo, range + 5, this.waveClear, corridorMaxDy)) {
            if (inCorridor(combo, forward, target, { minZ: -4, maxZ: range + 2.5, halfWidth, maxDy: 12 }))
              this.damage(target, Math.round(combo.power * 5.5), combo.batch);
          }
        }
      } else if (combo.id === "infinite-void") {
        const range = spec?.range ?? 78;
        while (combo.step < 6 && combo.age + 1e-8 >= 0.5 + combo.step * 0.85) {
          combo.step++;
          if (combo.step === 1) this.sound?.("magicDomain");
          else if (combo.step === 6) this.sound?.("magicMeteor");
          this.destroy?.circle?.(combo.x, combo.z, range, { spell: combo.id, power: dPower });
          // Sure-hit Domain Expansion: every monster inside the visual domain boundary deducts HP (ignores hidden walls & altitude)
          for (const target of this.enemies(combo, range, () => true, Infinity, { groundAnchored: true })) {
            this.damage(target, Math.round(combo.power * (combo.step === 6 ? 8.0 : 4.0)), combo.batch);
            this.slow?.(target, target.boss ? 1.2 : 3.0);
          }
        }
      } else if (spec?.pulses) {
        const pulses = spec.pulses;
        const stepInterval = Math.max(0.35, (spec.duration - 0.35) / pulses);
        const comboMaxDy = 24;
        while (combo.step < pulses && combo.age + 1e-8 >= 0.25 + combo.step * stepInterval) {
          combo.step++;
          if (combo.step === 1 && spec.sound) this.sound?.(spec.sound);
          const dmg = Math.round(combo.power * (spec.mult ?? 2.2));
          if (spec.shape === "corridor") {
            const forward = { x: combo.dx, y: combo.dy || 0, z: combo.dz };
            const hw = spec.halfWidth ?? 10;
            const progress = Math.min(1, Math.max(0.3, combo.step / pulses));
            const destroyFront = combo.id === "guardduty-threat-nova" || combo.id === "kinesis-stream-slash" || combo.id === "transit-singularity"
              ? Math.min(spec.range + 2, spec.range * progress + 6)
              : spec.range + 2;
            this.destroy?.corridor?.(combo, forward, destroyFront, hw, { spell: combo.id, power: dPower, carveGround: combo.step === 1 });
            for (const target of this.enemies(combo, spec.range + 4, this.waveClear, corridorMaxDy)) {
              if (inCorridor(combo, forward, target, { minZ: -2, maxZ: spec.range + 2, halfWidth: hw, maxDy: 12 })) {
                this.damage(target, dmg, combo.batch);
                if (spec.slow) this.slow?.(target, target.boss ? 0.6 : spec.slow);
                if (spec.push) this.push?.(target, combo, target.boss ? 1.5 : spec.push);
              }
            }
          } else {
            this.destroy?.circle?.(combo.x, combo.z, spec.range, { spell: combo.id, power: dPower, carveGround: combo.step === 1 });
            for (const target of this.enemies(combo, spec.range, this.waveClear, comboMaxDy, { groundAnchored: true })) {
              this.damage(target, dmg, combo.batch);
              if (spec.slow) this.slow?.(target, target.boss ? 0.6 : spec.slow);
              if (spec.push) this.push?.(target, combo, target.boss ? 1.5 : spec.push);
            }
          }
        }
      }
      if (combo.age >= combo.duration) {
        combo.done = true;
        this.combos.splice(this.combos.indexOf(combo), 1);
      }
    }
  }
  incomingDamage(value, position, health, maxHealth) {
    const posY = Number(position?.y) || 0;
    if (this.fields.some(field => field.id === "storm" && field.age < 8 &&
        Math.abs(posY - (Number(field.y) || 0)) <= 10 &&
        Math.hypot(position.x - field.x, position.z - field.z) <= SPELLS.storm.range &&
        this.clear(field, position))) value = Math.ceil(value / 2);
    const anchor = this.anchor;
    if (anchor && anchor.age >= 1 && anchor.age < 13 && health - value <= maxHealth * 0.25 &&
        this.canWalk(anchor.x, anchor.z) && this.recover(anchor, maxHealth * 0.35)) {
      this.anchor = null;
      anchor.done = true;
      this.effect("recall", anchor, { range: 6, color: SPELLS.shockwave.color }, 1);
      return 0;
    }
    return value;
  }
  clearProjectiles() {
    if (this.release) {
      this.release.done = true;
      this.release.waves.forEach(wave => { wave.done = true; });
    }
    this.release = null;
    if (this.anchor) this.anchor.done = true;
    this.fields.forEach(field => { field.done = true; });
    this.clones.forEach(clone => { clone.done = true; });
    this.combos.forEach(combo => { combo.done = true; });
    this.fields.length = 0;
    this.clones.length = 0;
    this.combos.length = 0;
    this.anchor = null;
  }
}
