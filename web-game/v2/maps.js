import { BUILDINGS, GUIDES, ENEMY_SPAWNS, PLAYER_SPAWN, RUIN_WALLS, seededRandom } from "./layout.js?v=20261222-62";

const wall = (x, z, width, depth, height = 13) => ({ x, z, width, depth, height });
const platform = (id, x, z, width, depth, y, style, opts = {}) => ({
  id, x, z, width, depth, y,
  thickness: opts.thickness ?? 0.8,
  solid: opts.solid ?? true,
  style,
  destructible: true,
  destroyed: false,
});
const ramp = (id, x, z, width, length, yStart, yEnd, dir, style) => ({
  id, x, z, width, length, yStart, yEnd, dir, style,
  destructible: true,
  destroyed: false,
});
const skyRelic = (id, x, z, y, label, kind = "platform") => ({
  id, x, z, y, label, kind,
});
const dungeonWalls = [
  wall(-152, 0, 5, 309), wall(152, 0, 5, 309),
  wall(0, -152, 299, 5), wall(0, 152, 299, 5),
];
for (const divider of [-48, 48]) {
  for (const centre of [-96, 0, 96]) {
    for (const offset of [-28.5, 28.5]) {
      dungeonWalls.push(wall(divider, centre + offset, 4, 39));
      dungeonWalls.push(wall(centre + offset, divider, 39, 4));
    }
  }
}

export const MAPS = {
  village: {
    id: "village", name: "Cloudlands Village", limit: 165, spawn: PLAYER_SPAWN,
    sky: 0x9bbbc0, ground: 0x738e49, fogNear: 95, fogFar: 310,
    guides: GUIDES, enemies: [...ENEMY_SPAWNS,
      [-102, -65], [-100, -90], [-56, -102], [-103, 28], [-78, 76], [87, -70],
      [125, -93], [69, -113], [135, 89], [34, 108], [-22, 114], [128, -28]],
    obstacles: BUILDINGS.map(b => wall(b.x, b.z, 17, 17, 16)),
    gates: [
      { x: -136, z: -102, to: "mountains", label: "FROSTPEAK HIGHLANDS", color: 0x88d9ff },
      { x: 130, z: -110.5, to: "desert", label: "SUNSPIRE DESERT", color: 0xffc475 },
      { x: 0, z: 150, to: "dungeon", label: "FORGOTTEN VAULT", color: 0xc3a0ff },
      { x: -136, z: 102, to: "citadel", label: "IAM CITADEL", color: 0xf4a261 },
      { x: 130, z: 102, to: "foundry", label: "BEDROCK FOUNDRY", color: 0x72efdd },
      { x: 0, z: -148, to: "archipelago", label: "EDGE ARCHIPELAGO", color: 0x56cfe1 },
    ],
    platforms: [
      platform("vil-plaza-deck", 24, -6, 10, 8, 3.5, "timber"),
      platform("vil-plaza-step", 24, 5, 6, 6, 6.0, "timber"),
      platform("vil-forest-deck", -89, -78, 10, 10, 4.0, "timber"),
      platform("vil-forest-step", -102, -78, 6, 6, 6.5, "timber"),
      platform("vil-south-deck", 0, 75, 10, 10, 4.0, "timber"),
      platform("vil-south-step", 12, 75, 6, 6, 6.5, "timber"),
      platform("vil-ruins-deck", 115, -47, 10, 10, 4.5, "stone"),
      platform("vil-ruins-step", 128, -47, 6, 6, 7.5, "stone"),
    ],
    ramps: [
      ramp("vil-plaza-ramp", 15, -6, 6, 8, 0, 3.5, "E", "timber"),
      ramp("vil-forest-ramp", -79, -78, 6, 10, 0, 4.0, "W", "timber"),
      ramp("vil-south-ramp-n", 0, 65, 8, 10, 0, 4.0, "S", "timber"),
      ramp("vil-south-ramp-s", 0, 85, 8, 10, 0, 4.0, "N", "timber"),
      ramp("vil-ruins-ramp", 105, -47, 6, 10, 0, 4.5, "E", "stone"),
    ],
    skyRelics: [
      skyRelic("vil-stall-red", -15, 10, 6.18, "Red Market Canopy", "prop"),
      skyRelic("vil-stall-green", 17, 13, 6.18, "Green Market Canopy", "prop"),
      skyRelic("vil-plaza-step", 24, 5, 6.0, "Plaza Overlook", "platform"),
      skyRelic("vil-forest-step", -102, -78, 6.5, "Whispering Forest Step", "platform"),
      skyRelic("vil-south-step", 12, 75, 6.5, "South Meadow Overpass", "platform"),
      skyRelic("vil-ruins-step", 128, -47, 7.5, "Crystal Ruins Overlook", "platform"),
    ],
  },
  mountains: {
    id: "mountains", name: "Frostpeak Highlands", limit: 220, spawn: [0, 180],
    sky: 0xb9cddc, ground: 0x8a999b, fogNear: 85, fogFar: 280,
    guides: [
      { x: 12, z: 170, name: "Mountain ranger" },
      { x: -24, z: 45, name: "Glacier architect" },
      { x: 20, z: -135, name: "Frostpeak sage" },
    ],
    gates: [{ x: 0, z: 201, to: "village", label: "RETURN TO CLOUDLANDS", color: 0xffd381 }],
    obstacles: [
      wall(-80, 100, 40, 60, 25), wall(85, 75, 55, 45, 28),
      wall(-110, -30, 50, 60, 35), wall(100, -85, 55, 70, 38),
      wall(-40, -150, 50, 35, 25),
    ],
    enemies: [[-40, 125], [45, 140], [-135, 90], [135, 5], [-45, -35], [30, -85], [-110, -140],
      [-28, 125], [57, 140], [-123, 90], [147, 5], [-33, -35], [42, -85], [-98, -140], [80, -170]],
    platforms: [
      platform("mtn-south-deck", 11, 140, 12, 10, 4.0, "ice"),
      platform("mtn-south-step", 24, 140, 6, 6, 7.0, "ice"),
      platform("mtn-mid-tier1", 0, 15, 12, 12, 4.5, "ice"),
      platform("mtn-mid-tier2", -19, 15, 10, 10, 8.5, "ice"),
      platform("mtn-mid-step", 14, 15, 6, 6, 7.5, "ice"),
      platform("mtn-north-deck", 0, -115, 12, 10, 5.0, "ice"),
    ],
    ramps: [
      ramp("mtn-south-ramp", 0, 140, 7, 10, 0, 4.0, "E", "ice"),
      ramp("mtn-mid-ramp1", 0, 26, 8, 10, 0, 4.5, "N", "ice"),
      ramp("mtn-mid-ramp2", -10, 15, 6, 8, 4.5, 8.5, "W", "ice"),
      ramp("mtn-north-ramp", 0, -104, 7, 12, 0, 5.0, "N", "ice"),
    ],
    skyRelics: [
      skyRelic("mtn-mid-tier2", -19, 15, 8.5, "Glacier Switchback Summit", "platform"),
      skyRelic("mtn-mid-step", 14, 15, 7.5, "Frostpeak Ridge Step", "platform"),
      skyRelic("mtn-south-step", 24, 140, 7.0, "Highland Trail Step", "platform"),
      skyRelic("mtn-north-deck", 0, -115, 5.0, "North Glacier Overlook", "platform"),
    ],
  },
  desert: {
    id: "desert", name: "Sunspire Desert", limit: 240, spawn: [0, 200],
    sky: 0xe9c9a1, ground: 0xd4b174, fogNear: 105, fogFar: 330,
    guides: [
      { x: 12, z: 190, name: "Desert wayfinder" },
      { x: -18, z: 60, name: "Oasis cartographer" },
      { x: 15, z: -155, name: "Sunspire oracle" },
    ],
    gates: [{ x: 0, z: 221, to: "village", label: "RETURN TO CLOUDLANDS", color: 0xffd381 }],
    obstacles: [
      wall(-95, 75, 65, 65, 40), wall(100, -60, 70, 70, 45),
      wall(-75, -130, 50, 60, 32), wall(130, 130, 45, 45, 28),
    ],
    enemies: [[-45, 135], [45, 140], [-150, 40], [150, 35], [-30, -45], [35, -110], [-130, -175],
      [-33, 135], [57, 140], [-138, 40], [162, 35], [-18, -45], [47, -110], [-118, -175], [110, -180]],
    platforms: [
      platform("des-zig-tier1", 0, 135, 14, 12, 4.0, "sandstone"),
      platform("des-zig-tier2", 0, 121, 8, 8, 7.5, "sandstone"),
      platform("des-mesa-w", -14, -15, 10, 10, 4.5, "sandstone"),
      platform("des-mesa-pillar", 0, -15, 6, 6, 6.5, "sandstone"),
      platform("des-mesa-e", 14, -15, 10, 10, 4.5, "sandstone"),
      platform("des-north-dais", 0, -115, 14, 10, 5.0, "sandstone"),
    ],
    ramps: [
      ramp("des-zig-ramp", 0, 146, 8, 10, 0, 4.0, "N", "sandstone"),
      ramp("des-mesa-ramp-w", -14, -5, 6, 10, 0, 4.5, "N", "sandstone"),
      ramp("des-mesa-ramp-e", 14, -5, 6, 10, 0, 4.5, "N", "sandstone"),
      ramp("des-north-ramp", 0, -104, 8, 12, 0, 5.0, "N", "sandstone"),
    ],
    skyRelics: [
      skyRelic("des-zig-tier2", 0, 121, 7.5, "Sunspire Ziggurat Crest", "platform"),
      skyRelic("des-mesa-pillar", 0, -15, 6.5, "Canyon Jump Pillar", "platform"),
      skyRelic("des-north-dais", 0, -115, 5.0, "Sunspire North Dais", "platform"),
    ],
  },
  dungeon: {
    id: "dungeon", name: "Forgotten Vault", limit: 155, spawn: [0, 125],
    sky: 0x172330, ground: 0x3e4655, fogNear: 45, fogFar: 155,
    guides: [
      { x: 12, z: 118, name: "Vault scholar" },
      { x: 0, z: 10, name: "Archive sentinel" },
      { x: 0, z: -80, name: "Sanctum keeper" },
    ],
    gates: [{ x: 0, z: 140, to: "village", label: "RETURN TO CLOUDLANDS", color: 0xffd381 }],
    obstacles: [...dungeonWalls, wall(0, -110, 12, 12, 3)],
    enemies: [[-95, 100], [95, 100], [-95, 0], [95, 0], [-95, -95], [95, -95], [-20, -100],
      [-83, 100], [107, 100], [-83, 0], [107, 0], [-83, -95], [107, -95], [-8, -100], [20, -100]],
    platforms: [
      platform("dng-south-deck", 0, 89, 10, 8, 3.5, "vault"),
      platform("dng-south-step", 12, 89, 6, 6, 6.0, "vault"),
      platform("dng-mid-deck", -10, -2, 12, 10, 4.0, "vault"),
      platform("dng-mid-step", 3, -2, 6, 6, 6.5, "vault"),
      platform("dng-west-deck", -96, 16, 10, 10, 4.0, "vault"),
      platform("dng-east-deck", 96, 16, 10, 10, 4.0, "vault"),
    ],
    ramps: [
      ramp("dng-south-ramp", 0, 97, 6, 8, 0, 3.5, "N", "vault"),
      ramp("dng-mid-ramp", -21, -2, 6, 10, 0, 4.0, "E", "vault"),
      ramp("dng-west-ramp", -96, 26, 6, 10, 0, 4.0, "N", "vault"),
      ramp("dng-east-ramp", 96, 26, 6, 10, 0, 4.0, "N", "vault"),
    ],
    skyRelics: [
      skyRelic("dng-north-altar", 0, -110, 3.0, "Ancient Vault Altar", "prop"),
      skyRelic("dng-mid-step", 3, -2, 6.5, "Archive Sanctum Step", "platform"),
      skyRelic("dng-south-step", 12, 89, 6.0, "Vault Entry Step", "platform"),
      skyRelic("dng-west-deck", -96, 16, 4.0, "West Chamber Deck", "platform"),
    ],
  },
  citadel: {
    id: "citadel", name: "IAM Citadel", limit: 195, spawn: [0, 155],
    sky: 0x3b4860, ground: 0x58626e, fogNear: 75, fogFar: 260,
    guides: [
      { x: 12, z: 145, name: "Citadel warden" },
      { x: -24, z: 30, name: "Policy scribe" },
      { x: 18, z: -115, name: "Vault sentinel" },
    ],
    gates: [{ x: 0, z: 178, to: "village", label: "RETURN TO CLOUDLANDS", color: 0xffd381 }],
    obstacles: [
      wall(-85, 85, 36, 36, 22), wall(85, 85, 36, 36, 22),
      wall(-95, -45, 40, 40, 26), wall(95, -45, 40, 40, 26),
      wall(0, -135, 44, 34, 28),
    ],
    enemies: [[-45, 110], [45, 110], [-120, 40], [120, 40], [-40, -10], [40, -10],
      [-125, -100], [125, -100], [-48, -95], [48, -95], [-55, 55], [55, -145],
      [-33, 110], [57, 110], [-108, 40]],
    platforms: [
      platform("cit-south-deck", 0, 104, 12, 10, 4.5, "citadel"),
      platform("cit-south-step", -13, 104, 6, 6, 7.0, "citadel"),
      platform("cit-mid-deck", 0, -5, 12, 10, 4.5, "citadel"),
      platform("cit-mid-step-w", -13, -5, 6, 6, 7.0, "citadel"),
      platform("cit-mid-step-e", 13, -5, 6, 6, 7.0, "citadel"),
      platform("cit-north-dais", 0, -86, 12, 10, 5.0, "citadel"),
    ],
    ramps: [
      ramp("cit-south-ramp-s", 0, 114, 8, 10, 0, 4.5, "N", "citadel"),
      ramp("cit-south-ramp-n", 0, 94, 8, 10, 0, 4.5, "S", "citadel"),
      ramp("cit-mid-ramp", 0, 5, 8, 10, 0, 4.5, "N", "citadel"),
      ramp("cit-north-ramp", 0, -75, 8, 12, 0, 5.0, "N", "citadel"),
    ],
    skyRelics: [
      skyRelic("cit-mid-step-w", -13, -5, 7.0, "West Bastion Step", "platform"),
      skyRelic("cit-mid-step-e", 13, -5, 7.0, "East Bastion Step", "platform"),
      skyRelic("cit-south-step", -13, 104, 7.0, "South Rampart Step", "platform"),
      skyRelic("cit-north-dais", 0, -86, 5.0, "Citadel North Dais", "platform"),
    ],
  },
  foundry: {
    id: "foundry", name: "Bedrock Foundry", limit: 210, spawn: [0, 170],
    sky: 0x1d233a, ground: 0x32394e, fogNear: 80, fogFar: 270,
    guides: [
      { x: 12, z: 160, name: "Model architect" },
      { x: -22, z: 40, name: "Agent smith" },
      { x: 36, z: -110, name: "Inference keeper" },
    ],
    gates: [{ x: 0, z: 192, to: "village", label: "RETURN TO CLOUDLANDS", color: 0xffd381 }],
    obstacles: [
      wall(-90, 95, 40, 32, 20), wall(90, 95, 40, 32, 20),
      wall(-105, -25, 42, 34, 24), wall(105, -25, 42, 34, 24),
      wall(0, -140, 52, 36, 28),
    ],
    enemies: [[-48, 120], [48, 120], [-135, 45], [135, 45], [-45, -10], [45, -10],
      [-130, -105], [130, -105], [-55, -90], [55, -90], [-75, 150], [75, -155],
      [-36, 120], [60, 120], [-123, 45]],
    platforms: [
      platform("fnd-south-deck", -1, 111, 12, 10, 4.5, "foundry"),
      platform("fnd-core-deck", -1, 9, 12, 10, 4.5, "foundry", { solid: true }),
      platform("fnd-core-pod-w", -14, 9, 6, 6, 7.0, "foundry", { solid: false }),
      platform("fnd-core-pod-e", 12, 9, 6, 6, 7.0, "foundry", { solid: false }),
      platform("fnd-core-apex", 12, 20, 6, 6, 9.5, "foundry", { solid: false }),
      platform("fnd-north-deck", -1, -91, 12, 10, 5.0, "foundry"),
    ],
    ramps: [
      ramp("fnd-south-ramp-s", -1, 121, 8, 10, 0, 4.5, "N", "foundry"),
      ramp("fnd-south-ramp-n", -1, 101, 8, 10, 0, 4.5, "S", "foundry"),
      ramp("fnd-core-ramp", -1, 19, 8, 10, 0, 4.5, "N", "foundry"),
      ramp("fnd-north-ramp", -1, -80, 8, 12, 0, 5.0, "N", "foundry"),
    ],
    skyRelics: [
      skyRelic("fnd-holo-deck", 0, -37.2, 3.5, "Hologram Console Deck", "prop"),
      skyRelic("fnd-core-apex", 12, 20, 9.5, "Reactor Apex Pod", "platform"),
      skyRelic("fnd-core-pod-w", -14, 9, 7.0, "West Reactor Pod", "platform"),
      skyRelic("fnd-north-deck", -1, -91, 5.0, "Foundry North Deck", "platform"),
    ],
  },
  archipelago: {
    id: "archipelago", name: "Edge Archipelago", limit: 215, spawn: [0, 175],
    sky: 0x8cc8e0, ground: 0xdcc494, fogNear: 95, fogFar: 300,
    guides: [
      { x: 12, z: 165, name: "Harbor captain" },
      { x: -20, z: 45, name: "Edge navigator" },
      { x: 18, z: -125, name: "Stream courier" },
    ],
    gates: [{ x: 0, z: 196, to: "village", label: "RETURN TO CLOUDLANDS", color: 0xffd381 }],
    obstacles: [
      wall(-95, 85, 11, 11, 20), wall(100, 75, 22, 22, 18),
      wall(-105, -80, 12, 12, 22), wall(100, -85, 26, 26, 22),
    ],
    enemies: [[-48, 130], [48, 130], [-135, 25], [135, 25], [-38, -25], [38, -25],
      [-135, -135], [135, -135], [-55, -110], [55, -110], [-75, 145], [85, -155],
      [-36, 130], [60, 130], [-123, 25]],
    platforms: [
      platform("arc-harbor-deck", -1, 125, 12, 10, 4.0, "pier"),
      platform("arc-harbor-step", 12, 125, 6, 6, 6.5, "pier"),
      platform("arc-atoll-deck", -1, -6, 12, 10, 4.0, "pier"),
      platform("arc-stack-w", -14, -6, 6, 6, 6.5, "stone"),
      platform("arc-stack-e", 12, -6, 6, 6, 6.5, "stone"),
      platform("arc-north-deck", -1, -101, 12, 10, 4.5, "pier"),
    ],
    ramps: [
      ramp("arc-harbor-ramp-s", -1, 135, 8, 10, 0, 4.0, "N", "pier"),
      ramp("arc-harbor-ramp-n", -1, 115, 8, 10, 0, 4.0, "S", "pier"),
      ramp("arc-atoll-ramp", -1, 4, 8, 10, 0, 4.0, "N", "pier"),
      ramp("arc-north-ramp", -1, -91, 8, 10, 0, 4.5, "N", "pier"),
    ],
    skyRelics: [
      skyRelic("arc-stack-w", -14, -6, 6.5, "West Sea-Stack", "platform"),
      skyRelic("arc-stack-e", 12, -6, 6.5, "East Sea-Stack", "platform"),
      skyRelic("arc-harbor-step", 12, 125, 6.5, "Harbor Pier Step", "platform"),
      skyRelic("arc-north-deck", -1, -101, 4.5, "Archipelago North Deck", "platform"),
    ],
  },
};

export function isMapWalkable(map, x, z, margin = 1.5) {
  if (!Number.isFinite(x) || !Number.isFinite(z) ||
      Math.abs(x) > map.limit - margin || Math.abs(z) > map.limit - margin) return false;
  const circular = map.id === "mountains";
  return !map.obstacles.some(b => {
    if (b.destroyed) return false;
    const rx = b.width / 2 + margin;
    const rz = b.depth / 2 + margin;
    if (circular) {
      return ((x - b.x) / rx) ** 2 + ((z - b.z) / rz) ** 2 < 1;
    }
    return Math.abs(x - b.x) < rx && Math.abs(z - b.z) < rz;
  });
}

export function isSafePosition(map, x, z) {
  return map.id === "village" ? Math.abs(x) < 58 && Math.abs(z) < 46 :
    Math.hypot(x - map.spawn[0], z - map.spawn[1]) < 30;
}

export function nearbyGate(map, posOrX, z = null, y = null) {
  let px, pz, py;
  if (posOrX && typeof posOrX === "object") {
    px = posOrX.x;
    pz = posOrX.z;
    py = z !== null && z !== undefined ? z : (posOrX.y ?? null);
  } else {
    px = posOrX;
    pz = z;
    py = y;
  }
  if (!Number.isFinite(px) || !Number.isFinite(pz)) return null;
  return map.gates.find(gate => {
    if (Math.hypot(px - gate.x, pz - gate.z) >= 9) return false;
    if (py !== null && py !== undefined && Number.isFinite(py)) {
      return Math.abs(py - (gate.y ?? 0)) < 4.5;
    }
    return true;
  }) || null;
}

function rampHalfExtents(r) {
  const ns = r.dir === "N" || r.dir === "S";
  return { halfX: (ns ? r.width : r.length) / 2, halfZ: (ns ? r.length : r.width) / 2 };
}

export function getRampFootPoint(r) {
  if (!r) return { x: 0, z: 0, y: 0 };
  const halfLen = (r.length || 0) / 2;
  const y = Number.isFinite(r.yStart) ? r.yStart : 0;
  if (r.dir === "N") return { x: r.x, z: r.z + halfLen, y };
  if (r.dir === "S") return { x: r.x, z: r.z - halfLen, y };
  if (r.dir === "E") return { x: r.x - halfLen, z: r.z, y };
  if (r.dir === "W") return { x: r.x + halfLen, z: r.z, y };
  return { x: r.x, z: r.z, y };
}

export function isInsidePlatformOrRampFootprint(map, x, z, margin = 0) {
  if (!map || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  const pad = Number.isFinite(margin) ? margin : 0;
  if (Array.isArray(map.platforms)) {
    for (const p of map.platforms) {
      if (Math.abs(x - p.x) <= p.width / 2 + pad && Math.abs(z - p.z) <= p.depth / 2 + pad) {
        return true;
      }
    }
  }
  if (Array.isArray(map.ramps)) {
    for (const r of map.ramps) {
      if (r.destroyed) continue;
      const { halfX, halfZ } = rampHalfExtents(r);
      if (Math.abs(x - r.x) <= halfX + pad && Math.abs(z - r.z) <= halfZ + pad) {
        return true;
      }
    }
  }
  return false;
}

export function evaluateSurfaceHeight(map, x, z, fromY = 0) {
  const best = { y: 0, ny: 1, nx: 0, nz: 0, hit: false, surfaceId: null, kind: "ground" };
  if (!map || !Number.isFinite(x) || !Number.isFinite(z)) return best;
  const refY = Number.isFinite(fromY) ? fromY : 0;
  const ceilingY = refY + 3.2;

  if (Array.isArray(map.platforms)) {
    for (const p of map.platforms) {
      if (p.destroyed) continue;
      if (Math.abs(x - p.x) > p.width / 2 || Math.abs(z - p.z) > p.depth / 2) continue;
      if (p.solid === false && p.y > ceilingY) continue;
      if (p.y > best.y || (!best.hit && p.y >= best.y)) {
        best.y = p.y;
        best.nx = 0;
        best.ny = 1;
        best.nz = 0;
        best.hit = true;
        best.surfaceId = p.id;
        best.kind = "platform";
      }
    }
  }

  if (Array.isArray(map.ramps)) {
    for (const r of map.ramps) {
      if (r.destroyed) continue;
      const { halfX, halfZ } = rampHalfExtents(r);
      if (Math.abs(x - r.x) > halfX || Math.abs(z - r.z) > halfZ) continue;
      let t = 0;
      let dx = 0;
      let dz = 0;
      if (r.dir === "N") {
        t = ((r.z + halfZ) - z) / r.length;
        dz = -1;
      } else if (r.dir === "S") {
        t = (z - (r.z - halfZ)) / r.length;
        dz = 1;
      } else if (r.dir === "E") {
        t = (x - (r.x - halfX)) / r.length;
        dx = 1;
      } else if (r.dir === "W") {
        t = ((r.x + halfX) - x) / r.length;
        dx = -1;
      }
      t = Math.max(0, Math.min(1, t));
      const dy = r.yEnd - r.yStart;
      const surfY = r.yStart + t * dy;
      if (r.solid === false && surfY > ceilingY) continue;
      if (surfY > best.y + 1e-6 || (!best.hit && surfY >= best.y)) {
        const hyp = Math.hypot(r.length, dy) || 1;
        best.y = surfY;
        best.nx = (-dx * dy) / hyp;
        best.ny = r.length / hyp;
        best.nz = (-dz * dy) / hyp;
        best.hit = true;
        best.surfaceId = r.id;
        best.kind = "ramp";
      }
    }
  }

  return best;
}

export function isMagicWaveClear(map, from, to) {
  if (![from?.x, from?.z, to?.x, to?.z].every(Number.isFinite)) return false;
  const fromY = Number.isFinite(from?.y) ? from.y : 0;
  const toY = Number.isFinite(to?.y) ? to.y : 0;
  const waveY = Math.max(fromY, toY);
  const obstacles = map.id === "village" ? [...map.obstacles, ...RUIN_WALLS.map(wall => ({
    ...wall, width: wall.rotation === 0 ? 10 : 1.6, depth: wall.rotation === 0 ? 1.6 : 10, height: wall.height ?? 6,
  }))] : map.obstacles;
  const circular = map.id === "mountains";
  return !obstacles.some(obstacle => {
    if (obstacle.destroyed) return false;
    if ((obstacle.height ?? 99) <= waveY + 1.0) return false;
    if (circular) {
      const rx = Math.max(obstacle.width / 2, 0.01);
      const rz = Math.max(obstacle.depth / 2, 0.01);
      const sx = (from.x - obstacle.x) / rx, sz = (from.z - obstacle.z) / rz;
      const dx = (to.x - from.x) / rx, dz = (to.z - from.z) / rz;
      const a = dx * dx + dz * dz;
      const t = a > 1e-8 ? Math.max(0, Math.min(1, -(sx * dx + sz * dz) / a)) : 0;
      const px = sx + dx * t, pz = sz + dz * t;
      return px * px + pz * pz < 1;
    }
    let enter = 0, exit = 1;
    for (const [axis, size] of [["x", "width"], ["z", "depth"]]) {
      const delta = to[axis] - from[axis];
      const min = obstacle[axis] - obstacle[size] / 2, max = obstacle[axis] + obstacle[size] / 2;
      if (delta === 0) {
        if (from[axis] < min || from[axis] > max) return false;
      } else {
        const a = (min - from[axis]) / delta, b = (max - from[axis]) / delta;
        enter = Math.max(enter, Math.min(a, b));
        exit = Math.min(exit, Math.max(a, b));
        if (enter > exit) return false;
      }
    }
    return true;
  });
}

export function mapScenery(map) {
  const random = seededRandom(map.id === "mountains" ? 415 : 953);
  const scenery = [];
  for (let i = 0; i < 180; i++) {
    const x = (random() * 2 - 1) * (map.limit - 12);
    const z = (random() * 2 - 1) * (map.limit - 12);
    if (Math.abs(x) < 13 || Math.abs(z + 70) < 12 ||
        isSafePosition(map, x, z) || !isMapWalkable(map, x, z, 5) ||
        map.enemies.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < 10)) continue;
    scenery.push({ x, z, scale: 0.3 + random() * 0.6, rotation: random() * Math.PI * 2 });
  }
  return scenery;
}
