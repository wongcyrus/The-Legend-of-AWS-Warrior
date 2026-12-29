import * as THREE from "./vendor/three/build/three.module.js";

export const SUMMIT_COOLDOWN_SECONDS = 90;
export const SUMMIT_CHARGE_DURATION = 30;
export const SUMMIT_HOLD_SECONDS = 0.85;

/**
 * Predefined high-place summit & ship-deck Easter egg vantage points across all 7 realms.
 * Coordinates align directly with static high platforms, canopies, peaks, and moored pirate ship decks in maps.js / map-world.js.
 */
export const SUMMIT_SPOTS = Object.freeze({
  village: Object.freeze([
    Object.freeze({ id: "vil-red-canopy", x: -15, z: 10, y: 6.18, radius: 4.2, label: "Red Market Canopy", zhLabel: "紅頂市集高棚" }),
    Object.freeze({ id: "vil-green-canopy", x: 17, z: 13, y: 6.18, radius: 4.2, label: "Green Market Canopy", zhLabel: "翠頂市集高棚" }),
    Object.freeze({ id: "vil-ruins-step", x: 128, z: -47, y: 7.5, radius: 4.8, label: "Ruins Summit Terrace", zhLabel: "古遺跡最高石台" }),
  ]),
  mountains: Object.freeze([
    Object.freeze({ id: "mtn-glacier-summit", x: -19, z: 15, y: 8.5, radius: 5.2, label: "Glacier Switchback Summit", zhLabel: "冰川絕嶺之巔" }),
    Object.freeze({ id: "mtn-ridge-step", x: 14, z: 15, y: 7.5, radius: 4.8, label: "Frostpeak Ridge Step", zhLabel: "霜峰高脊台" }),
    Object.freeze({ id: "mtn-peak-ne", x: 100, z: -85, y: 38, radius: 6.5, yMinOffset: 3.5, label: "Frostpeak Crown Peak", zhLabel: "霜峰最高絕頂" }),
    Object.freeze({ id: "mtn-peak-w", x: -110, z: -30, y: 35, radius: 6.5, yMinOffset: 3.5, label: "West Glacier Peak", zhLabel: "西冰川山巔" }),
    Object.freeze({ id: "mtn-peak-se", x: 85, z: 75, y: 28, radius: 6.0, yMinOffset: 3.5, label: "Highland East Peak", zhLabel: "東高地山巔" }),
    Object.freeze({ id: "mtn-peak-sw", x: -80, z: 100, y: 25, radius: 6.0, yMinOffset: 3.5, label: "South Glacier Peak", zhLabel: "南冰川山巔" }),
    Object.freeze({ id: "mtn-peak-n", x: -40, z: -150, y: 25, radius: 6.0, yMinOffset: 3.5, label: "North Summit Peak", zhLabel: "北嶺山巔" }),
  ]),
  desert: Object.freeze([
    Object.freeze({ id: "des-ziggurat-crest", x: 0, z: 121, y: 7.5, radius: 5.2, label: "Sunspire Ziggurat Crest", zhLabel: "日冕金字塔頂" }),
    Object.freeze({ id: "des-mesa-pillar", x: 0, z: -15, y: 6.5, radius: 4.8, label: "Canyon Mesa Pillar", zhLabel: "峽谷高岩柱" }),
    Object.freeze({ id: "des-great-pyramid-peak", x: 100, z: -60, y: 45, radius: 6.5, yMinOffset: 3.5, label: "Great Pyramid Peak", zhLabel: "大金字塔之巔" }),
    Object.freeze({ id: "des-west-pyramid-peak", x: -95, z: 75, y: 40, radius: 6.5, yMinOffset: 3.5, label: "West Pyramid Peak", zhLabel: "西金字塔之巔" }),
    Object.freeze({ id: "des-north-pyramid-peak", x: -75, z: -130, y: 32, radius: 6.0, yMinOffset: 3.5, label: "North Pyramid Peak", zhLabel: "北金字塔之巔" }),
    Object.freeze({ id: "des-east-pyramid-peak", x: 130, z: 130, y: 28, radius: 6.0, yMinOffset: 3.5, label: "East Pyramid Peak", zhLabel: "東金字塔之巔" }),
  ]),
  dungeon: Object.freeze([
    Object.freeze({ id: "dng-archive-sanctum", x: 3, z: -2, y: 6.5, radius: 4.8, label: "Archive Sanctum Summit", zhLabel: "秘庫聖壇高台" }),
  ]),
  citadel: Object.freeze([
    Object.freeze({ id: "cit-west-bastion", x: -13, z: -5, y: 7.0, radius: 4.8, label: "West Bastion Peak", zhLabel: "西堡壘高台" }),
    Object.freeze({ id: "cit-east-bastion", x: 13, z: -5, y: 7.0, radius: 4.8, label: "East Bastion Peak", zhLabel: "東堡壘高台" }),
    Object.freeze({ id: "cit-keep-north", x: 0, z: -135, y: 30.8, radius: 9.0, yMinOffset: 4.0, label: "Grand Citadel Keep Spire", zhLabel: "主城堡壘最高頂" }),
    Object.freeze({ id: "cit-keep-nw", x: -95, z: -45, y: 28.6, radius: 8.5, yMinOffset: 4.0, label: "Northwest Keep Spire", zhLabel: "西北高塔尖頂" }),
    Object.freeze({ id: "cit-keep-ne", x: 95, z: -45, y: 28.6, radius: 8.5, yMinOffset: 4.0, label: "Northeast Keep Spire", zhLabel: "東北高塔尖頂" }),
    Object.freeze({ id: "cit-keep-sw", x: -85, z: 85, y: 24.2, radius: 8.0, yMinOffset: 4.0, label: "Southwest Keep Spire", zhLabel: "西南高塔尖頂" }),
    Object.freeze({ id: "cit-keep-se", x: 85, z: 85, y: 24.2, radius: 8.0, yMinOffset: 4.0, label: "Southeast Keep Spire", zhLabel: "東南高塔尖頂" }),
  ]),
  foundry: Object.freeze([
    Object.freeze({ id: "fnd-reactor-apex", x: 12, z: 20, y: 9.5, radius: 5.2, label: "Reactor Apex Pod", zhLabel: "反應爐最高懸浮艙" }),
    Object.freeze({ id: "fnd-west-pod", x: -14, z: 9, y: 7.0, radius: 4.8, label: "West Reactor Pod", zhLabel: "西側懸浮艙" }),
    Object.freeze({ id: "fnd-bay-north", x: 24.5, z: -149.6, y: 19.6, radius: 6.5, yMinOffset: 1.8, label: "Core Foundry Bay Roof", zhLabel: "核心工坊最高台頂" }),
    Object.freeze({ id: "fnd-bay-nw", x: -85.5, z: -32.2, y: 16.8, radius: 6.5, yMinOffset: 1.8, label: "Northwest Foundry Roof", zhLabel: "西北工坊台頂" }),
    Object.freeze({ id: "fnd-bay-ne", x: 124.5, z: -32.2, y: 16.8, radius: 6.5, yMinOffset: 1.8, label: "Northeast Foundry Roof", zhLabel: "東北工坊台頂" }),
    Object.freeze({ id: "fnd-bay-sw", x: -71.5, z: 90.2, y: 14.0, radius: 6.5, yMinOffset: 1.8, label: "Southwest Foundry Roof", zhLabel: "西南工坊台頂" }),
    Object.freeze({ id: "fnd-bay-se", x: 108.5, z: 90.2, y: 14.0, radius: 6.5, yMinOffset: 1.8, label: "Southeast Foundry Roof", zhLabel: "東南工坊台頂" }),
  ]),
  archipelago: Object.freeze([
    Object.freeze({ id: "arc-west-stack", x: -14, z: -6, y: 6.5, radius: 4.8, label: "West Sea-Stack", zhLabel: "西海蝕柱之巔" }),
    Object.freeze({ id: "arc-east-stack", x: 12, z: -6, y: 6.5, radius: 4.8, label: "East Sea-Stack", zhLabel: "東海蝕柱之巔" }),
    Object.freeze({ id: "arc-harbor-step", x: 12, z: 125, y: 6.5, radius: 4.8, label: "Harbor Pier Lookout", zhLabel: "港灣高台瞭望點" }),
    Object.freeze({ id: "arc-west-galleon", x: -194, z: 120, y: 5.35, radius: 9.5, label: "West Pirate Galleon Deck", zhLabel: "西岸海盜巨艦甲板" }),
    Object.freeze({ id: "arc-east-ship", x: 192, z: 32, y: 4.5, radius: 7.8, label: "East Pirate Ship Deck", zhLabel: "東灣海盜船甲板" }),
    Object.freeze({ id: "arc-north-galleon", x: -78, z: -192, y: 5.35, radius: 9.5, label: "North Pirate Galleon Deck", zhLabel: "北海盜巨艦甲板" }),
    Object.freeze({ id: "arc-lighthouse-sw", x: -95, z: 85, y: 23.0, radius: 6.5, yMinOffset: 1.5, label: "Southwest Lighthouse Crown", zhLabel: "西南燈塔之巔" }),
    Object.freeze({ id: "arc-watchtower-se", x: 100, z: 75, y: 20.7, radius: 11.0, yMinOffset: 1.5, label: "Southeast Watchtower Roof", zhLabel: "東南瞭望塔頂" }),
    Object.freeze({ id: "arc-lighthouse-nw", x: -105, z: -80, y: 25.3, radius: 7.0, yMinOffset: 1.5, label: "Northwest Lighthouse Crown", zhLabel: "西北燈塔之巔" }),
    Object.freeze({ id: "arc-watchtower-ne", x: 100, z: -85, y: 25.3, radius: 13.0, yMinOffset: 1.5, label: "Northeast Watchtower Roof", zhLabel: "東北瞭望塔頂" }),
  ]),
});

/**
 * Themed 2-3 art simultaneous volleys unlocked by climbing predefined high summits.
 * 1 press fires all listed Cloud Arts at once for 0 MP without touching server MP wallet.
 */
export const SUMMIT_VOLLEYS = Object.freeze([
  Object.freeze({
    id: "celestial-cataclysm",
    englishLabel: "Celestial Cataclysm Trio",
    zhLabel: "天墜星隕・極光三連齊鳴",
    color: 0xfbbf24,
    impactStyle: "gold",
    arts: Object.freeze(["titan-meteor", "planetary-devastation", "aurora-excalibur"]),
  }),
  Object.freeze({
    id: "cursed-convergence",
    englishLabel: "Hollow Convergence Volley",
    zhLabel: "虛式炎月・三重斷罪齊射",
    color: 0xc084fc,
    impactStyle: "void",
    arts: Object.freeze(["edge-flash", "guardduty-threat-nova", "singularity"]),
  }),
  Object.freeze({
    id: "royal-armory",
    englishLabel: "Sovereign Treasury Barrage",
    zhLabel: "王之寶庫・萬刃金鏈齊發",
    color: 0xf59e0b,
    impactStyle: "gold",
    arts: Object.freeze(["blade-barrage", "sqs-unlimited-queue", "kms-golden-chains"]),
  }),
  Object.freeze({
    id: "shrine-of-blades",
    englishLabel: "Susanoo Shrine Awakening",
    zhLabel: "須佐伏魔・雙重滅界共鳴",
    color: 0xf43f5e,
    impactStyle: "crimson",
    arts: Object.freeze(["susanoo-mecha", "malevolent-shrine"]),
  }),
  Object.freeze({
    id: "infinite-horizon",
    englishLabel: "Chrono Infinite Void",
    zhLabel: "時空無量・星圖雙界展開",
    color: 0x38bdf8,
    impactStyle: "void",
    arts: Object.freeze(["time-rewind", "infinite-void"]),
  }),
  Object.freeze({
    id: "elements-unleashed",
    englishLabel: "Aegis Torrent Cannon",
    zhLabel: "神盾水龍・光殺三連齊射",
    color: 0x22d3ee,
    impactStyle: "gold",
    arts: Object.freeze(["shield-rho-aegis", "kinesis-stream-slash", "direct-connect-laser"]),
  }),
  Object.freeze({
    id: "sovereign-rumbling",
    englishLabel: "Sovereign Rumbling Finale",
    zhLabel: "極光地鳴・雙終極奧義共鳴",
    color: 0xef4444,
    impactStyle: "crimson",
    arts: Object.freeze(["aurora-excalibur", "ultimate"]),
  }),
]);

export function summitSpotsForMap(mapId) {
  return Object.hasOwn(SUMMIT_SPOTS, mapId) ? SUMMIT_SPOTS[mapId] : [];
}

export function pickRandomSummitVolley(random = Math.random, excludeId = null) {
  const pool = excludeId && SUMMIT_VOLLEYS.length > 1
    ? SUMMIT_VOLLEYS.filter(v => v.id !== excludeId)
    : SUMMIT_VOLLEYS;
  const r = Math.max(0, Math.min(0.999999, Number(typeof random === "function" ? random() : Math.random()) || 0));
  return pool[Math.floor(r * pool.length)] || SUMMIT_VOLLEYS[0];
}

export class SummitEasterEggManager {
  constructor(parent, map, {
    realmCooldowns = null,
    activeBlessing = null,
    onUnlock = null,
    random = Math.random,
    isDisabled = () => false,
    low = () => false,
    THREE: ThreeLib = THREE,
  } = {}) {
    this.THREE = ThreeLib;
    this.parent = parent || null;
    this.mapId = map?.id || "village";
    this.spots = summitSpotsForMap(this.mapId);
    this.realmCooldowns = realmCooldowns instanceof Map ? realmCooldowns : new Map();
    this.activeBlessing = activeBlessing && activeBlessing.remaining > 0 ? { ...activeBlessing } : null;
    this.onUnlock = typeof onUnlock === "function" ? onUnlock : null;
    this._random = typeof random === "function" ? random : Math.random;
    this._isDisabled = typeof isDisabled === "function" ? isDisabled : () => Boolean(isDisabled);
    this._low = typeof low === "function" ? low : () => Boolean(low);
    this.time = 0;
    this.dwellSpotId = null;
    this.dwellSeconds = 0;
    this.lastVolleyId = this.activeBlessing?.volley?.id || null;
    this.root = null;
    this.visuals = [];

    if (this.spots.length > 0 && this.parent && this.THREE?.Group) {
      this._buildVisuals();
    }
  }

  _buildVisuals() {
    const T = this.THREE;
    this.root = new T.Group();
    this.root.name = "summit-easter-eggs";
    this.parent.add(this.root);

    for (let i = 0; i < this.spots.length; i++) {
      const spot = this.spots[i];
      const group = new T.Group();
      group.position.set(spot.x, spot.y, spot.z);
      this.root.add(group);

      const ringMat = new T.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.42,
        side: T.DoubleSide,
        depthWrite: false,
      });
      const ring = new T.Mesh(new T.RingGeometry(1.5, 1.95, 24), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.14;
      group.add(ring);

      const wispMat = new T.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.48,
        side: T.DoubleSide,
        depthWrite: false,
      });
      const wisp = new T.Mesh(new T.OctahedronGeometry(0.42, 0), wispMat);
      wisp.position.y = 1.65;
      group.add(wisp);

      this.visuals.push({ spot, group, ring, ringMat, wisp, wispMat, phase: i * 1.17 });
    }
  }

  getRealmCooldown(mapId = this.mapId) {
    return Math.max(0, Number(this.realmCooldowns.get(mapId)) || 0);
  }

  hasActiveBlessing() {
    return Boolean(this.activeBlessing && this.activeBlessing.remaining > 0);
  }

  consumeBlessing() {
    if (!this.hasActiveBlessing()) return null;
    const blessing = this.activeBlessing;
    this.activeBlessing = null;
    return blessing;
  }

  update(dt, playerPos) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.time += step;

    // Tick down per-realm cooldowns (90s each)
    for (const [realmId, rem] of [...this.realmCooldowns.entries()]) {
      const next = rem - step;
      if (next <= 0) this.realmCooldowns.delete(realmId);
      else this.realmCooldowns.set(realmId, next);
    }

    // Tick down active unused summit blessing charge
    if (this.activeBlessing) {
      this.activeBlessing.remaining -= step;
      if (this.activeBlessing.remaining <= 0) {
        this.activeBlessing = null;
      }
    }

    const disabled = this._isDisabled();
    const realmReady = !disabled && this.getRealmCooldown(this.mapId) <= 0 && !this.hasActiveBlessing();

    // Animate subtle summit shimmer cues
    const reduced = this._low();
    for (const v of this.visuals) {
      v.group.visible = !disabled;
      if (disabled) continue;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.6 + v.phase);
      v.ring.rotation.z = this.time * (reduced ? 0.35 : 0.75) + v.phase;
      v.ringMat.opacity = realmReady ? (0.28 + pulse * 0.28) : 0.08;
      v.wisp.visible = realmReady;
      if (realmReady) {
        v.wisp.position.y = 1.45 + Math.sin(this.time * 2.2 + v.phase) * 0.38;
        v.wisp.rotation.y = this.time * 1.9 + v.phase;
        v.wisp.rotation.x = this.time * 1.1;
        v.wispMat.opacity = 0.42 + pulse * 0.34;
      }
    }

    if (!realmReady || !playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
      this.dwellSpotId = null;
      this.dwellSeconds = 0;
      return null;
    }

    const py = Number(playerPos.y) || 0;
    let matched = null;
    for (const spot of this.spots) {
      const dist = Math.hypot(playerPos.x - spot.x, playerPos.z - spot.z);
      const yMinOffset = Number.isFinite(spot.yMinOffset) ? spot.yMinOffset : 0.85;
      if (dist <= spot.radius && py >= spot.y - yMinOffset && py <= spot.y + 4.5) {
        matched = spot;
        break;
      }
    }

    if (!matched) {
      this.dwellSpotId = null;
      this.dwellSeconds = 0;
      return null;
    }

    if (this.dwellSpotId === matched.id) {
      this.dwellSeconds += step;
    } else {
      this.dwellSpotId = matched.id;
      this.dwellSeconds = step;
    }

    if (this.dwellSeconds + 1e-8 >= SUMMIT_HOLD_SECONDS) {
      const volley = pickRandomSummitVolley(this._random, this.lastVolleyId);
      this.lastVolleyId = volley.id;
      this.dwellSpotId = null;
      this.dwellSeconds = 0;
      this.realmCooldowns.set(this.mapId, SUMMIT_COOLDOWN_SECONDS);
      this.activeBlessing = {
        volley,
        spot: matched,
        mapId: this.mapId,
        remaining: SUMMIT_CHARGE_DURATION,
      };
      this.onUnlock?.(this.activeBlessing);
      return this.activeBlessing;
    }

    return null;
  }

  dispose() {
    for (const v of this.visuals) {
      v.ring?.geometry?.dispose?.();
      v.ringMat?.dispose?.();
      v.wisp?.geometry?.dispose?.();
      v.wispMat?.dispose?.();
    }
    this.visuals.length = 0;
    if (this.root?.parent?.remove) this.root.parent.remove(this.root);
    this.root = null;
  }
}
