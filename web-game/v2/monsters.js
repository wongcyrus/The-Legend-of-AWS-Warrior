const ordinary = { health: 80, damage: 6, acceleration: 40, scale: 0.025,
  range: 6, reach: 5.5, windup: 0.8, cooldown: 1.4, hover: 0.35, behavior: "melee" };

export const MONSTERS = {
  // --- Core 16 Quaternius FBX Monsters (calibrated vs Hero = 3.7u tall) ---
  Ghost: { ...ordinary, label: "Ghost", scale: 0.029,
    behavior: "summoner", element: "frost", tint: 0xdff5ff, emissive: 0x3a9ec9 },
  GreenDemon: { ...ordinary, label: "Green demon", scale: 0.026 },
  Cyclops: { ...ordinary, label: "Cyclops", scale: 0.041, eliteScaleMultiplier: 2.0 },
  Skull: { ...ordinary, label: "Skull", scale: 0.020 },
  Yeti: { ...ordinary, label: "Frostpeak yeti", health: 180, damage: 22,
    acceleration: 20, scale: 0.047, eliteScaleMultiplier: 2.1, range: 7, reach: 7, windup: 1.3, cooldown: 2,
    behavior: "shielded", frontArmor: 0.5, element: "frost", tint: 0xe4f6ff, emissive: 0x2b86c5 },
  Cactus: { ...ordinary, label: "Sunspire cactus", health: 100, damage: 12,
    acceleration: 0, scale: 0.024, eliteScaleMultiplier: 2.8, range: 38, reach: 38, windup: 1, cooldown: 2.4,
    ranged: true, behavior: "ranged" },
  Bat: { ...ordinary, label: "Vault bat", health: 45, damage: 5,
    acceleration: 65, scale: 0.017, eliteScaleMultiplier: 3.0, windup: 0.5, cooldown: 0.9, hover: 2.2, bob: true, flyAltitude: 9.5 },
  Tree: { ...ordinary, label: "Whispering treant", health: 145, damage: 13,
    acceleration: 26, scale: 0.033, eliteScaleMultiplier: 1.8, range: 6.5, reach: 6.2, windup: 1, cooldown: 1.7,
    behavior: "bomber", emissive: 0x5c3a14 },
  Crab: { ...ordinary, label: "Mirrorwater crab", health: 110, damage: 9,
    acceleration: 35, scale: 0.016, windup: 0.75, cooldown: 1.3 },
  Bee: { ...ordinary, label: "Cloud hornet", health: 55, damage: 7,
    acceleration: 60, scale: 0.016, windup: 0.55, cooldown: 1, hover: 2, bob: true, flyAltitude: 10.0 },
  Demon: { ...ordinary, label: "Crimson demon", health: 130, damage: 15,
    acceleration: 42, scale: 0.042, eliteScaleMultiplier: 2.0, range: 6.5, reach: 6, windup: 0.85, cooldown: 1.5 },
  YellowDragon: { ...ordinary, label: "Sunspire wyvern", health: 160, damage: 17,
    acceleration: 46, scale: 0.048, eliteScaleMultiplier: 1.8, range: 6.5, reach: 6.2, windup: 0.9, cooldown: 1.6, hover: 1.8, bob: true, flyAltitude: 11.5,
    behavior: "charger", element: "fire", tint: 0xffecd2, emissive: 0xd95f18 },
  Alien: { ...ordinary, label: "Void stalker", health: 95, damage: 11,
    acceleration: 52, scale: 0.024, windup: 0.65, cooldown: 1.2,
    behavior: "melee", element: "void", tint: 0xe4d4ff, emissive: 0x6b2fd9 },
  Alien_Tall: { ...ordinary, label: "Vault sentinel", health: 125, damage: 14,
    acceleration: 36, scale: 0.035, eliteScaleMultiplier: 2.0, range: 6.5, reach: 6.2, windup: 0.85, cooldown: 1.5,
    behavior: "bomber", emissive: 0x9b3b1e },
  Deer: { ...ordinary, label: "Highland stag", health: 90, damage: 10,
    acceleration: 54, scale: 0.027, windup: 0.7, cooldown: 1.3,
    behavior: "charger", emissive: 0x6b4423 },
  Panda: { ...ordinary, label: "Bamboo guardian", health: 140, damage: 14,
    acceleration: 30, scale: 0.034, eliteScaleMultiplier: 2.2, range: 6.2, reach: 6, windup: 0.95, cooldown: 1.6,
    behavior: "shielded", frontArmor: 0.5, emissive: 0x334155 },

  // --- 5 Newly Activated Local Quaternius FBX Monsters ---
  Cthulhu: { ...ordinary, label: "Reef kraken", health: 155, damage: 17,
    acceleration: 36, scale: 0.048, eliteScaleMultiplier: 1.85, range: 11, reach: 7.2, windup: 1.1, cooldown: 1.9,
    hover: 1.8, bob: true, deathPitch: -Math.PI / 2, deathRoll: 0, deathRestY: 1.5,
    behavior: "puller", element: "frost", emissive: 0x0d5c63, emissiveIntensity: 0.12 },
  Mushroom: { ...ordinary, label: "Spore cap", health: 105, damage: 11,
    acceleration: 30, scale: 0.016, range: 7.5, reach: 6.5, windup: 0.95, cooldown: 1.8,
    deathRestY: 1.2, behavior: "hazard", element: "poison", emissive: 0x2d6a4f, emissiveIntensity: 0.08 },
  Penguin: { ...ordinary, label: "Glacier hopper", health: 85, damage: 10,
    acceleration: 56, scale: 0.017, range: 7, reach: 5.5, windup: 0.7, cooldown: 1.3,
    deathRestY: 1.2, behavior: "charger", element: "frost", emissive: 0x1e6091, emissiveIntensity: 0.1 },
  Pig: { ...ordinary, label: "Cloudland boar", health: 95, damage: 10,
    acceleration: 52, scale: 0.019, hover: 0.4, range: 6.5, reach: 5.5, windup: 0.75, cooldown: 1.4,
    deathRestY: 1.2, behavior: "charger", emissive: 0x7c4a2d, emissiveIntensity: 0.08 },
  Chicken: { ...ordinary, label: "Meadow pecker", health: 55, damage: 6,
    acceleration: 62, scale: 0.013, windup: 0.55, cooldown: 1.0, deathRestY: 0.8, behavior: "melee" },

  // --- 2 Reused Local Quaternius GLB Monsters (Zero Extra Download) ---
  FoundryDrone: { ...ordinary, label: "Inference drone", format: "gltf",
    modelPath: "./v2/assets/quaternius/RobotExpressive.glb",
    health: 120, damage: 13, acceleration: 38, scale: 1.70, eliteScaleMultiplier: 1.8, hover: 0,
    range: 26, reach: 6.5, windup: 1.05, cooldown: 2.1,
    behavior: "artillery", element: "fire", emissive: 0xc43c1a, emissiveIntensity: 0.14 },
  CitadelKnight: { ...ordinary, label: "Policy enforcer", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Skeleton_Rogue.glb",
    health: 165, damage: 16, acceleration: 32, scale: 2.30, hover: 0,
    range: 6.5, reach: 6.2, windup: 0.95, cooldown: 1.6,
    behavior: "reflector", frontArmor: 0.6, emissive: 0xb45309, emissiveIntensity: 0.1,
    clips: { walk: /^Walking_A$|^Running_A$/i, attack: /1H_Melee_Attack_Chop|1H_Melee_Attack_Slice/i } },

  // --- 12 CC0 Animated GLB Monsters (Quaternius + KayKit Skeletons) ---
  Spider: { ...ordinary, label: "Vault weaver", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Spider.glb",
    health: 90, damage: 11, acceleration: 54, scale: 1.12, hover: 0,
    range: 7, reach: 5.8, windup: 0.7, cooldown: 1.35,
    behavior: "hazard", element: "poison", emissive: 0x2d6a4f, emissiveIntensity: 0.08 },
  Snake: { ...ordinary, label: "Sunspire viper", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Snake_angry.glb",
    health: 85, damage: 12, acceleration: 50, scale: 1.05, hover: 0,
    range: 8, reach: 6, windup: 0.75, cooldown: 1.5,
    behavior: "hazard", element: "poison", emissive: 0x3f6212, emissiveIntensity: 0.08 },
  Frog: { ...ordinary, label: "Reef slime-toad", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Frog.glb",
    health: 110, damage: 10, acceleration: 42, scale: 1.40, hover: 0,
    range: 6.5, reach: 5.5, windup: 0.85, cooldown: 1.5,
    behavior: "splitter", splitKind: "Frog", emissive: 0x1b6b5c, emissiveIntensity: 0.08 },
  Velociraptor: { ...ordinary, label: "Dune raptor", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Velociraptor.glb",
    health: 105, damage: 14, acceleration: 62, scale: 1.30, eliteScaleMultiplier: 1.8, hover: 0,
    range: 9, reach: 7, windup: 0.65, cooldown: 1.25,
    behavior: "charger", element: "fire", emissive: 0x9a3412, emissiveIntensity: 0.08 },
  Triceratops: { ...ordinary, label: "Sandstone hornback", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Triceratops.glb",
    health: 185, damage: 19, acceleration: 26, scale: 0.84, eliteScaleMultiplier: 1.5, hover: 0,
    range: 9.5, reach: 8.5, windup: 1.15, cooldown: 1.9,
    behavior: "shielded", frontArmor: 0.55, emissive: 0x78350f, emissiveIntensity: 0.08 },
  Trex: { ...ordinary, label: "Canyon rex", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Trex.glb",
    health: 205, damage: 22, acceleration: 38, scale: 0.86, eliteScaleMultiplier: 1.5, hover: 0,
    range: 10.5, reach: 9.5, windup: 1.1, cooldown: 1.85,
    behavior: "charger", element: "fire", emissive: 0x7f1d1d, emissiveIntensity: 0.08 },
  Shark: { ...ordinary, label: "Edge reef shark", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Shark.glb",
    health: 125, damage: 15, acceleration: 58, scale: 0.85, eliteScaleMultiplier: 1.9, hover: 2.0, bob: true,
    range: 9, reach: 6.8, windup: 0.75, cooldown: 1.35,
    behavior: "charger", element: "frost", emissive: 0x0369a1, emissiveIntensity: 0.08 },
  MantaRay: { ...ordinary, label: "CloudFront ray", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Manta_ray.glb",
    health: 100, damage: 12, acceleration: 44, scale: 1.40, eliteScaleMultiplier: 1.8, hover: 2.2, bob: true, flyAltitude: 11.0,
    deathRoll: Math.PI, deathRestY: 0.55,
    range: 28, reach: 28, windup: 0.95, cooldown: 2.1,
    ranged: true, behavior: "ranged", element: "frost", emissive: 0x0284c7, emissiveIntensity: 0.08 },
  Wolf: { ...ordinary, label: "Frostfang wolf", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Wolf.glb",
    health: 105, damage: 13, acceleration: 60, scale: 1.55, hover: 0,
    range: 6.5, reach: 5.5, windup: 0.65, cooldown: 1.2,
    behavior: "charger", element: "frost", emissive: 0x1d4ed8, emissiveIntensity: 0.08 },
  FoundryMech: { ...ordinary, label: "Bedrock automaton", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Mech_Leela.glb",
    health: 180, damage: 20, acceleration: 28, scale: 2.20, hover: 0,
    eliteScaleMultiplier: 1.55,
    range: 28, reach: 8.5, windup: 1.2, cooldown: 2.2,
    behavior: "artillery", element: "fire", emissive: 0x0f766e, emissiveIntensity: 0.08,
    clips: { attack: /shoot|punch|swordslash/i } },
  SkeletonWarrior: { ...ordinary, label: "Citadel boneguard", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Skeleton_Warrior.glb",
    health: 150, damage: 16, acceleration: 36, scale: 2.20, hover: 0,
    eliteScaleMultiplier: 2.1,
    range: 6.5, reach: 6, windup: 0.85, cooldown: 1.5,
    behavior: "reflector", frontArmor: 0.55, emissive: 0xb45309, emissiveIntensity: 0.1,
    clips: { walk: /^Walking_A$|^Running_A$/i, attack: /1H_Melee_Attack_Chop|1H_Melee_Attack_Slice/i } },
  SkeletonMage: { ...ordinary, label: "Archive necromancer", format: "gltf",
    modelPath: "./resources/monsters/GLTF/Skeleton_Mage.glb",
    health: 115, damage: 14, acceleration: 30, scale: 2.10, hover: 0,
    range: 24, reach: 24, windup: 1.0, cooldown: 2.0,
    behavior: "spawner", spawnKind: "Skull", element: "void", emissive: 0x6d28d9, emissiveIntensity: 0.1,
    clips: { walk: /^Walking_A$|^Running_A$/i, attack: /Spellcast_Shoot|Spellcast_Raise/i } },
};

export function monsterSizeVariation(index = 0, kind = "", elite = false, boss = false) {
  if (elite || boss) return 1;
  let h = (Number(index) || 0) * 2654435761;
  for (let i = 0; i < kind.length; i++) {
    h = Math.imul(h ^ kind.charCodeAt(i), 2246822519);
  }
  const u = ((h >>> 0) % 1000) / 1000;
  return Number((0.86 + u * 0.30).toFixed(3));
}

export const SUPER_MONSTERS = {
  mountains: { label: "Frostpeak Titan", health: 540, damage: 30, color: 0x7ddaff },
  desert: { label: "Sunspire Overlord", health: 360, damage: 22, color: 0xff9b54 },
  dungeon: { label: "Vault Nightlord", health: 270, damage: 18, color: 0xc98bff },
  citadel: { label: "Citadel Warden", health: 420, damage: 25, color: 0xf4a261 },
  foundry: { label: "Foundry Colossus", health: 480, damage: 27, color: 0x72efdd },
  archipelago: { label: "Archipelago Kraken", health: 390, damage: 23, color: 0x56cfe1 },
};

export function superMonsterProfile(name, map) {
  const elite = SUPER_MONSTERS[map];
  if (!elite || !Object.hasOwn(MONSTERS, name)) return null;
  const base = MONSTERS[name];
  const scaleMult = base.eliteScaleMultiplier ?? 3.3;
  return { ...base, ...elite, scale: base.scale * scaleMult,
    windup: base.windup + 0.5, cooldown: base.cooldown + 0.3,
    range: base.ranged || base.behavior === "artillery" ? base.range : base.range + 2,
    reach: base.ranged ? base.reach : base.reach + 2 };
}

export const FLYING_MONSTER_KINDS = Object.freeze(new Set(["YellowDragon", "Bat", "Bee", "MantaRay"]));

export function isFlyingMonsterInMap(kind, mapId = "village") {
  // First map (Cloudlands Village) intentionally has zero flying monsters so new players learn on ground first.
  if (mapId === "village") return false;
  return FLYING_MONSTER_KINDS.has(kind);
}

export function flyingAltitudeFor(kind, mapId = "village", elite = false) {
  if (!isFlyingMonsterInMap(kind, mapId)) return 0;
  const base = MONSTERS[kind]?.flyAltitude || 10.5;
  return elite ? Math.min(16, base + 2.5) : base;
}

const rosters = {
  village: ["Ghost", "GreenDemon", "Cyclops", "Skull",
    "Tree", "Crab", "Wolf", "Demon", "Panda", "Deer", "Pig", "Alien",
    "Pig", "Chicken", "Mushroom", "Alien_Tall", "Tree", "Crab", "Deer", "Pig",
    "Chicken", "Mushroom", "Panda", "Deer"],
  mountains: ["Yeti", "Yeti", "Wolf", "Yeti", "Penguin", "Yeti", "Yeti", "Triceratops",
    "YellowDragon", "Penguin", "Panda", "Deer", "YellowDragon", "Ghost", "Yeti"],
  desert: ["Cactus", "Velociraptor", "Cactus", "Cactus", "Snake", "Cactus", "Cactus", "Trex",
    "Triceratops", "YellowDragon", "Velociraptor", "YellowDragon", "Bee", "Demon", "Cactus"],
  dungeon: ["Bat", "Bat", "Spider", "Bat", "SkeletonMage", "Bat", "Bat", "Mushroom",
    "Spider", "Alien", "Alien_Tall", "SkeletonWarrior", "Skull", "Ghost", "Bat"],
  citadel: ["SkeletonWarrior", "CitadelKnight", "SkeletonMage", "Demon", "Bat",
    "CitadelKnight", "Cyclops", "SkeletonMage", "Ghost", "Alien_Tall",
    "YellowDragon", "SkeletonWarrior", "Skull", "Demon", "SkeletonWarrior"],
  foundry: ["FoundryDrone", "FoundryMech", "Alien", "YellowDragon", "Alien_Tall",
    "FoundryMech", "FoundryDrone", "YellowDragon", "Demon", "FoundryMech",
    "Alien", "FoundryDrone", "Cyclops", "Alien_Tall", "FoundryMech"],
  archipelago: ["Shark", "MantaRay", "Cthulhu", "Crab", "Frog",
    "Shark", "MantaRay", "Cthulhu", "Frog", "Crab",
    "YellowDragon", "Bee", "Shark", "MantaRay", "Cthulhu"],
};

export function monsterFor(map, index) {
  const roster = rosters[map] || rosters.village;
  return roster[index % roster.length];
}

export function monsterAnimations(clips, profile = null) {
  const find = pattern => pattern ? clips.find(clip => pattern.test(clip.name)) : null;
  const custom = profile?.clips || null;
  const idle = find(custom?.idle) || find(/(?:^|\|)(?:[a-z]+_)?idle$/i) || find(/idle/i) || find(/fly|swim/i) || clips[0];
  if (!idle) throw new Error("Monster has no animation clips.");
  const deathClip = find(custom?.death) || find(/death_a$|death|die/i) || null;
  return {
    idle,
    walk: find(custom?.walk) || find(/(?:^|\|)(?:[a-z]+_)?walk(?:ing)?(?:_[a-z])?$/i) || find(/walk/i) || find(/fly|run|swim|gallop|jump/i) || idle,
    attack: find(custom?.attack) || find(/bite_front/i) || find(/attack|punch|bite|spellcast_shoot|shoot|slash/i) || idle,
    death: deathClip || idle,
    hasDeathClip: Boolean(deathClip),
    hit: find(custom?.hit) || find(/hitrecieve/i) || find(/hit_a$|hit|hurt|flinch/i) || null,
  };
}

export function clearShot(from, to, canWalk) {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.max(1, Math.ceil(distance / 0.5));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!canWalk(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)) return false;
  }
  return true;
}

export class SpikeShots {
  constructor({ spawn = () => {}, remove = () => {} } = {}) {
    this.active = [];
    this.spawn = spawn;
    this.remove = remove;
  }

  fire(from, target, damage, attacker) {
    const horizLength = Math.hypot(target.x - from.x, target.z - from.z);
    if (!horizLength || this.active.length >= 24) return false;
    const startY = (Number(from.y) || 0) + 2.5;
    const targetY = (Number(target.y) || 0) + 2.2;
    const rx = target.x - from.x;
    const ry = targetY - startY;
    const rz = target.z - from.z;
    const length3d = Math.hypot(rx, ry, rz) || horizLength;
    const dx = rx / length3d;
    const dy = ry / length3d;
    const dz = rz / length3d;
    const speed = 24;
    const vx = dx * speed;
    const vy = dy * speed;
    const vz = dz * speed;
    const shot = {
      x: from.x + dx * 2,
      y: startY + dy * 2,
      z: from.z + dz * 2,
      vx, vy, vz,
      yaw: Math.atan2(vx, vz),
      pitch: -Math.atan2(vy, Math.hypot(vx, vz)),
      remaining: 2,
      damage,
      attacker,
    };
    this.active.push(shot);
    this.spawn(shot);
    if (shot.mesh) {
      if (shot.mesh.position?.set) shot.mesh.position.set(shot.x, shot.y, shot.z);
      if (shot.mesh.rotation) {
        shot.mesh.rotation.order = "YXZ";
        shot.mesh.rotation.y = shot.yaw;
        shot.mesh.rotation.x = shot.pitch;
      }
    }
    return true;
  }

  fireFan(from, target, damage, attacker, angles = [-0.26, 0, 0.26]) {
    const length = Math.hypot(target.x - from.x, target.z - from.z);
    if (!length) return false;
    const baseAngle = Math.atan2(target.x - from.x, target.z - from.z);
    let fired = false;
    for (const offset of angles) {
      const angle = baseAngle + offset;
      const aim = {
        x: from.x + Math.sin(angle) * length,
        y: target.y,
        z: from.z + Math.cos(angle) * length,
      };
      if (this.fire(from, aim, damage, attacker)) fired = true;
    }
    return fired;
  }

  update(dt, { player, canWalk, isSafe, hit, isBlocked = null }) {
    const playerY = Number(player?.y) || 0;
    for (const shot of [...this.active]) {
      let alive = true;
      const time = Math.min(Math.max(dt, 0), shot.remaining);
      const speed = Math.hypot(shot.vx, shot.vy || 0, shot.vz) || 24;
      const steps = Math.max(1, Math.ceil(time * speed / 0.4));
      for (let i = 0; i < steps; i++) {
        shot.x += shot.vx * time / steps;
        shot.y = (shot.y ?? 2.5) + (shot.vy || 0) * time / steps;
        shot.z += shot.vz * time / steps;
        if (shot.y <= 0.1 ||
            (typeof isBlocked === "function" && isBlocked(shot.x, shot.y, shot.z)) ||
            !canWalk(shot.x, shot.z, shot.y) ||
            isSafe(shot.x, shot.z)) {
          alive = false;
          break;
        }
        if (Math.hypot(shot.x - player.x, shot.z - player.z) < 1.8 &&
            Math.abs(shot.y - (playerY + 2.0)) < 2.2) {
          hit(shot);
          alive = false;
          break;
        }
      }
      shot.remaining -= time;
      if (!alive || shot.remaining <= 0) {
        this.active.splice(this.active.indexOf(shot), 1);
        this.remove(shot);
      } else if (shot.mesh) {
        if (shot.mesh.position?.set) shot.mesh.position.set(shot.x, shot.y, shot.z);
        if (shot.mesh.rotation) {
          shot.mesh.rotation.order = "YXZ";
          shot.mesh.rotation.y = shot.yaw ?? Math.atan2(shot.vx, shot.vz);
          shot.mesh.rotation.x = shot.pitch ?? -Math.atan2(shot.vy || 0, Math.hypot(shot.vx, shot.vz));
        }
      }
    }
  }

  clear() {
    this.active.forEach(shot => this.remove(shot));
    this.active.length = 0;
  }
}

export class HazardZones {
  constructor({ spawn = () => {}, remove = () => {}, maxZones = 12 } = {}) {
    this.active = [];
    this.spawn = spawn;
    this.remove = remove;
    this.maxZones = maxZones;
  }

  add({ x, y = 0, z, radius = 5, duration = 4, damage = 5, tickInterval = 0.85,
    color = 0x52b788, element = "poison", attacker = null } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || radius <= 0 || duration <= 0) return false;
    const zy = Number.isFinite(Number(y)) ? Number(y) : 0;
    while (this.active.length >= this.maxZones) {
      const oldest = this.active.shift();
      this.remove(oldest);
    }
    const zone = {
      x, y: zy, z, radius, duration, remaining: duration,
      damage: Math.max(1, Math.round(damage)),
      tickInterval: Math.max(0.2, tickInterval),
      tickCooldown: 0.15,
      color, element, attacker,
    };
    this.active.push(zone);
    this.spawn(zone);
    if (zone.mesh?.position?.set) {
      zone.mesh.position.set(zone.x, zone.y + 0.14, zone.z);
    }
    return true;
  }

  update(dt, { player, isSafe = () => false, hit = () => {} } = {}) {
    const step = Math.max(0, dt);
    for (const zone of [...this.active]) {
      zone.remaining -= step;
      if (zone.remaining <= 0) {
        const idx = this.active.indexOf(zone);
        if (idx >= 0) this.active.splice(idx, 1);
        this.remove(zone);
        continue;
      }
      zone.tickCooldown = Math.max(0, zone.tickCooldown - step);
      const relY = (Number(player?.y) || 0) - (zone.y || 0);
      if (player && zone.tickCooldown <= 0 && !isSafe(player.x, player.z) &&
          relY >= -1.0 && relY < 1.4 &&
          Math.hypot(player.x - zone.x, player.z - zone.z) <= zone.radius) {
        zone.tickCooldown = zone.tickInterval;
        hit(zone);
      }
    }
  }

  clear() {
    this.active.forEach(zone => this.remove(zone));
    this.active.length = 0;
  }
}
