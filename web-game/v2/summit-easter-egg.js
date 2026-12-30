import * as THREE from "./vendor/three/build/three.module.js";

export const SUMMIT_COOLDOWN_SECONDS = 90;
export const SUMMIT_CHARGE_DURATION = 30;
export const SUMMIT_HOLD_SECONDS = 0.85;
export const SUMMIT_REVEAL_DISTANCE = 24;

/**
 * Curated rare & hidden high-place Easter egg vantage points across all 7 realms (1–2 per realm).
 * Only the tallest summits, toughest multi-stage climbs, or secluded far corners — never near spawn
 * or on main roads. Shimmer cues stay invisible until the explorer approaches within 24u in 3D.
 */
export const SUMMIT_SPOTS = Object.freeze({
  village: Object.freeze([
    Object.freeze({ id: "vil-ruins-step", x: 128, z: -47, y: 7.5, radius: 4.8, label: "Ruins Summit Terrace", zhLabel: "古遺跡最高石台" }),
    Object.freeze({ id: "vil-forest-step", x: -102, z: -78, y: 6.5, radius: 4.8, label: "Whispering Forest Hidden Step", zhLabel: "密林深處秘台" }),
  ]),
  mountains: Object.freeze([
    Object.freeze({ id: "mtn-peak-ne", x: 100, z: -85, y: 38, radius: 6.5, yMinOffset: 3.5, label: "Frostpeak Crown Peak", zhLabel: "霜峰最高絕頂" }),
    Object.freeze({ id: "mtn-peak-w", x: -110, z: -30, y: 35, radius: 6.5, yMinOffset: 3.5, label: "West Glacier Peak", zhLabel: "西冰川絕嶺" }),
  ]),
  desert: Object.freeze([
    Object.freeze({ id: "des-great-pyramid-peak", x: 100, z: -60, y: 45, radius: 6.5, yMinOffset: 3.5, label: "Great Pyramid Apex", zhLabel: "大金字塔最高頂" }),
    Object.freeze({ id: "des-west-pyramid-peak", x: -95, z: 75, y: 40, radius: 6.5, yMinOffset: 3.5, label: "West Pyramid Peak", zhLabel: "西金字塔之巔" }),
    Object.freeze({ id: "des-north-pyramid-peak", x: -75, z: -130, y: 32, radius: 6.0, yMinOffset: 3.5, label: "North Pyramid Peak", zhLabel: "北金字塔之巔" }),
    Object.freeze({ id: "des-east-pyramid-peak", x: 130, z: 130, y: 28, radius: 6.0, yMinOffset: 3.5, label: "Far Southeast Dune Pyramid", zhLabel: "東南秘境金字塔" }),
  ]),
  dungeon: Object.freeze([
    Object.freeze({ id: "dng-north-altar", x: 0, z: -110, y: 3.0, radius: 5.5, yMinOffset: 1.0, label: "Deep Sanctum Altar", zhLabel: "深處聖壇高台" }),
    Object.freeze({ id: "dng-west-chamber", x: -96, z: 16, y: 4.0, radius: 5.0, yMinOffset: 1.0, label: "Hidden West Chamber Terrace", zhLabel: "西側密室石台" }),
  ]),
  citadel: Object.freeze([
    Object.freeze({ id: "cit-keep-north", x: 0, z: -135, y: 30.8, radius: 9.0, yMinOffset: 4.0, label: "Grand Citadel Keep Spire", zhLabel: "主城堡壘最高頂" }),
  ]),
  foundry: Object.freeze([
    Object.freeze({ id: "fnd-bay-north", x: 24.5, z: -149.6, y: 19.6, radius: 6.5, yMinOffset: 1.8, label: "Core Foundry Bay Roof", zhLabel: "核心工坊最高台頂" }),
    Object.freeze({ id: "fnd-reactor-apex", x: 12, z: 20, y: 9.5, radius: 5.2, label: "Reactor Apex Pod", zhLabel: "反應爐最高懸浮艙" }),
  ]),
  archipelago: Object.freeze([
    Object.freeze({ id: "arc-lighthouse-nw", x: -105, z: -80, y: 25.3, radius: 7.0, yMinOffset: 1.5, label: "Northwest Lighthouse Crown", zhLabel: "西北燈塔最高頂" }),
    Object.freeze({ id: "arc-north-galleon", x: -78, z: -192, y: 5.35, radius: 9.5, label: "Hidden North Pirate Galleon", zhLabel: "北海秘境巨艦甲板" }),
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

    // Animate subtle proximity-revealed summit shimmer cues (hidden from afar so secrets feel earned)
    const reduced = this._low();
    const hasPos = Boolean(playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z));
    const px = hasPos ? playerPos.x : 0;
    const pyVisual = hasPos ? (Number(playerPos.y) || 0) : 0;
    const pz = hasPos ? playerPos.z : 0;
    for (const v of this.visuals) {
      if (disabled || !hasPos) {
        v.group.visible = false;
        continue;
      }
      const dist3d = Math.hypot(px - v.spot.x, (pyVisual - v.spot.y) * 1.15, pz - v.spot.z);
      const proximity = Math.max(0, Math.min(1, 1 - (dist3d - 8) / Math.max(1, SUMMIT_REVEAL_DISTANCE - 8)));
      v.group.visible = proximity > 0.02;
      if (!v.group.visible) continue;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.6 + v.phase);
      v.ring.rotation.z = this.time * (reduced ? 0.35 : 0.75) + v.phase;
      v.ringMat.opacity = (realmReady ? (0.28 + pulse * 0.28) : 0.08) * proximity;
      v.wisp.visible = realmReady;
      if (realmReady) {
        v.wisp.position.y = 1.45 + Math.sin(this.time * 2.2 + v.phase) * 0.38;
        v.wisp.rotation.y = this.time * 1.9 + v.phase;
        v.wisp.rotation.x = this.time * 1.1;
        v.wispMat.opacity = (0.42 + pulse * 0.34) * proximity;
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
