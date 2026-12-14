import { buildDaodunHero, buildChefKnife } from "./daodun-model.js?v=20261214-daodun-hero-4";

export const DEFAULT_HERO = "daodun";
export const HERO_STORAGE_KEY = "aws_warrior_hero_v2";

const ANIMAL_CLIPS = {
  idle: [/^(?:AnimalArmature\|)?Idle$/i],
  walk: [/^(?:AnimalArmature\|)?Walk$/i],
  run: [/^(?:AnimalArmature\|)?Gallop$/i],
  attack: [/^(?:AnimalArmature\|)?Jump_ToIdle$/i, /^(?:AnimalArmature\|)?Attack$/i],
  death: [/^(?:AnimalArmature\|)?Death$/i],
};

function createAnimalHero({ id, label, shortLabel, badge, model, scale = 1.35 }) {
  return {
    id,
    label,
    shortLabel,
    badge,
    format: "glb",
    model,
    scale,
    yOffset: 0,
    weaponAnchor: "Head",
    shieldAnchor: "Torso2",
    animalAttackSlash: true,
    guardY: 2.55,
    guardDistance: 3.65,
    guardSideOffset: 0,
    clips: ANIMAL_CLIPS,
    weaponMount: {
      scaleMultiplier: 0.85,
      position: [0.0011, 0.0045, -0.0020],
      rotation: [0.10, -0.22, -1.24],
    },
    shieldMount: {
      scaleMultiplier: 0.90,
      position: [-0.0046, 0.0012, 0.0004],
      rotation: [0, -Math.PI / 2, 0],
    },
  };
}

export const HEROES = {
  daodun: {
    id: "daodun",
    label: "我的刀盾",
    shortLabel: "刀盾",
    badge: "🔪 我的刀盾",
    format: "procedural",
    scale: 1.0,
    yOffset: 0,
    weaponAnchor: "RightHand",
    shieldAnchor: "LeftHand",
    attackTiming: 0.52,
    guardY: 1.45,
    guardDistance: 2.35,
    guardSideOffset: 0,
    buildModel: buildDaodunHero,
    buildDefaultWeapon: buildChefKnife,
    clips: {
      idle: [/^Idle$/i],
      walk: [/^Walk$/i],
      run: [/^Run$/i],
      attack: [/^Attack$/i],
      death: [/^Death$/i],
    },
    weaponMount: {
      scaleMultiplier: 0.78,
      position: [0, 0.28, 0.08],
      rotation: [0, Math.PI / 2, 0],
    },
    customWeaponMount: {
      scale: 1.0,
      position: [0, -0.06, 0.04],
      rotation: [0, Math.PI / 2 - 0.22, -0.05],
    },
    shieldMount: {
      scaleMultiplier: 1.05,
      position: [0.16, 0.10, 0.18],
      rotation: [0, -Math.PI / 2 + 0.28, 0],
    },
  },
  shiba: createAnimalHero({
    id: "shiba",
    label: "3D 柴犬",
    shortLabel: "柴犬",
    badge: "🐕 柴犬",
    model: "./v2/assets/quaternius/ShibaInu.glb",
    scale: 1.35,
  }),
  husky: createAnimalHero({
    id: "husky",
    label: "銀毛哈士奇",
    shortLabel: "哈士奇",
    badge: "🐺 哈士奇",
    model: "./v2/assets/quaternius/Husky.glb",
    scale: 1.30,
  }),
  fox: createAnimalHero({
    id: "fox",
    label: "赤焰靈狐",
    shortLabel: "靈狐",
    badge: "🦊 靈狐",
    model: "./v2/assets/quaternius/Fox.glb",
    scale: 1.35,
  }),
  robot: {
    id: "robot",
    label: "雲端機甲",
    shortLabel: "機甲",
    badge: "🤖 機甲",
    format: "glb",
    model: "./v2/assets/quaternius/RobotExpressive.glb",
    scale: 1.25,
    yOffset: 0,
    weaponAnchor: "Palm2R",
    shieldAnchor: "Palm2L",
    robotAttackSlash: true,
    attackTiming: 0.36,
    guardY: 2.8,
    guardDistance: 1.8,
    guardSideOffset: 0.35,
    clips: {
      idle: [/^Idle$/i],
      walk: [/^Walking$/i],
      run: [/^Running$/i],
      attack: [/^Punch$/i],
      death: [/^Death$/i],
    },
    weaponMount: {
      scaleMultiplier: 0.95,
      position: [0, 0.002, 0.0055],
      rotation: [Math.PI / 2, 0, 0],
    },
    shieldMount: {
      scaleMultiplier: 0.95,
      position: [0.001, 0.002, 0.002],
      rotation: [Math.PI / 2, Math.PI, Math.PI / 2],
    },
  },
  knight: {
    id: "knight",
    label: "Cloud Knight",
    shortLabel: "騎士",
    badge: "🛡️ 騎士",
    format: "fbx",
    model: "./resources/guard/castle_guard_01.fbx",
    path: "./resources/guard/",
    scale: 0.035,
    yOffset: 0,
    weaponAnchor: "RightHandIndex1",
    shieldAnchor: "LeftHand",
    guardY: 3,
    guardDistance: 1.4,
    guardSideOffset: 0.6,
    animations: {
      idle: "Sword And Shield Idle.fbx",
      walk: "Sword And Shield Walk.fbx",
      run: "Sword And Shield Run.fbx",
      attack: "Sword And Shield Slash.fbx",
      death: "Sword And Shield Death.fbx",
    },
  },
};

export function getHeroProfile(id) {
  return (id && Object.hasOwn(HEROES, id)) ? HEROES[id] : HEROES[DEFAULT_HERO];
}

export function readSavedHero(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(HERO_STORAGE_KEY);
    return (raw && Object.hasOwn(HEROES, raw)) ? raw : DEFAULT_HERO;
  } catch {
    return DEFAULT_HERO;
  }
}

export function saveHeroChoice(id, storage = globalThis.localStorage) {
  const normalized = getHeroProfile(id).id;
  try {
    storage?.setItem?.(HERO_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
  return normalized;
}

export function selectAnimationClip(clips, patterns = []) {
  const list = Array.isArray(clips) ? clips : [];
  for (const pattern of patterns) {
    const match = list.find(clip => clip?.name && pattern.test(clip.name));
    if (match) return match;
  }
  return list[0] || null;
}

export function computeNormalizedMountScale(
  baseScale,
  boneWorldScale,
  scaleMultiplier = 1,
  referenceBoneScale = 0.035,
) {
  return (baseScale * referenceBoneScale * scaleMultiplier) / Math.max(boneWorldScale, 1e-6);
}

export function computeAnimalAttackSlash(progress) {
  const p = Math.min(1, Math.max(0, Number(progress) || 0));
  const smooth = x => x * x * (3 - 2 * x);
  let totalYaw = 0;
  let pitch = 0;
  let lunge = 0;
  if (p > 0 && p < 0.26) {
    const u = smooth(p / 0.26);
    totalYaw = -0.42 * u;
    pitch = 0.22 * u;
    lunge = -0.0008 * u;
  } else if (p >= 0.26 && p < 0.68) {
    const u = smooth((p - 0.26) / 0.42);
    totalYaw = -0.42 + 2.57 * u;
    pitch = 0.22 * (1 - u) + 0.18 * u + 0.20 * Math.sin(u * Math.PI);
    lunge = -0.0008 * (1 - u) + 0.0038 * Math.sin(u * Math.PI);
  } else if (p >= 0.68 && p < 1) {
    const u = smooth((p - 0.68) / 0.32);
    totalYaw = 2.15 * (1 - u);
    pitch = 0.18 * (1 - u);
  }
  return {
    headYaw: (totalYaw * 0.42) || 0,
    headPitch: (0.32 * Math.sin(p * Math.PI)) || 0,
    weaponYaw: (totalYaw * 0.58) || 0,
    weaponPitch: pitch || 0,
    weaponLunge: lunge || 0,
  };
}

export function computeRobotAttackSlash(progress) {
  const p = Math.min(1, Math.max(0, Number(progress) || 0));
  const smooth = x => x * x * (3 - 2 * x);
  let pitchForward = 0;
  let sweepYaw = 0;
  let bodyTwist = 0;
  if (p > 0 && p < 0.16) {
    const u = smooth(p / 0.16);
    pitchForward = -0.25 * u;
    sweepYaw = -0.55 * u;
    bodyTwist = -0.22 * u;
  } else if (p >= 0.16 && p < 0.60) {
    const u = smooth((p - 0.16) / 0.44);
    const punchPhase = Math.sin(Math.min(1, u * 1.45) * Math.PI * 0.5);
    pitchForward = -0.25 * (1 - u) + 1.42 * punchPhase * (1 - 0.12 * u);
    sweepYaw = -0.55 + 1.75 * u;
    bodyTwist = -0.22 * (1 - u) + 0.36 * Math.sin(u * Math.PI);
  } else if (p >= 0.60 && p < 1) {
    const u = smooth((p - 0.60) / 0.40);
    pitchForward = 1.25 * (1 - u);
    sweepYaw = 1.20 * (1 - u);
  }
  return {
    pitchForward: pitchForward || 0,
    sweepYaw: sweepYaw || 0,
    bodyTwist: bodyTwist || 0,
  };
}
