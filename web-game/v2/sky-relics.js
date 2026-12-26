import * as THREE from "./vendor/three/build/three.module.js";

export const SKY_RELIC_STORAGE_KEY = "aws_warrior_sky_relics_v2";
export const SKY_RELIC_COLLECT_RADIUS_XZ = 2.8;
export const SKY_RELIC_COLLECT_DELTA_Y = 3.0;
export const SKY_RELIC_REWARDS = Object.freeze({
  xp: 30,
  heal: 35,
  surgeDuration: 15,
  speedMultiplier: 1.18,
  powerMultiplier: 1.15,
});

export function readCollectedRelicIds(storage = globalThis.localStorage) {
  const result = new Set();
  if (!storage || typeof storage.getItem !== "function") return result;
  try {
    const raw = storage.getItem(SKY_RELIC_STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const id of parsed) {
        if (typeof id === "string" && id.trim()) result.add(id.trim());
      }
    }
  } catch {
    // Ignore storage access or parse errors in restricted environments.
  }
  return result;
}

export function writeCollectedRelicIds(ids, storage = globalThis.localStorage) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    const list = Array.from(ids instanceof Set ? ids : new Set(ids || [])).filter(
      id => typeof id === "string" && id.trim().length > 0,
    );
    storage.setItem(SKY_RELIC_STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function formatSkyRelicBanner(relic, collectedInMap, totalInMap) {
  const label = relic?.label || relic?.id || "High Vantage";
  const countPart = totalInMap > 0 ? ` (${collectedInMap}/${totalInMap})` : "";
  return `✦ Sky Relic · ${label}${countPart} — +${SKY_RELIC_REWARDS.xp} XP · +${SKY_RELIC_REWARDS.heal} HP · Sky Surge ${SKY_RELIC_REWARDS.surgeDuration}s`;
}

export class SkyRelicManager {
  constructor(parent, map, {
    storage = globalThis.localStorage,
    onCollect = null,
    initialSurgeRemaining = 0,
    low = () => false,
    THREE: ThreeLib = THREE,
  } = {}) {
    this.THREE = ThreeLib;
    this.parent = parent || null;
    this.map = map || null;
    this.storage = storage;
    this.onCollect = typeof onCollect === "function" ? onCollect : null;
    this._low = typeof low === "function" ? low : () => Boolean(low);
    this.time = 0;
    this.surgeRemaining = Math.max(0, Number(initialSurgeRemaining) || 0);
    this.collectedIds = readCollectedRelicIds(storage);
    this.entries = [];
    this.bursts = [];
    this.root = null;

    const specs = Array.isArray(map?.skyRelics) ? map.skyRelics : [];
    if (specs.length > 0) {
      this._build(specs);
    }
  }

  get surgeActive() {
    return this.surgeRemaining > 0;
  }

  get speedMultiplier() {
    return this.surgeRemaining > 0 ? SKY_RELIC_REWARDS.speedMultiplier : 1;
  }

  get powerMultiplier() {
    return this.surgeRemaining > 0 ? SKY_RELIC_REWARDS.powerMultiplier : 1;
  }

  get totalCount() {
    return this.entries.length;
  }

  get collectedCount() {
    let count = 0;
    for (const entry of this.entries) {
      if (entry.collected) count++;
    }
    return count;
  }

  _build(specs) {
    const T = this.THREE;
    if (!T?.Group) return;
    this.root = new T.Group();
    this.root.name = "sky-relics";
    this.parent?.add?.(this.root);

    for (let index = 0; index < specs.length; index++) {
      const spec = specs[index];
      if (!spec || !Number.isFinite(spec.x) || !Number.isFinite(spec.z) || !Number.isFinite(spec.y)) {
        continue;
      }
      const collected = this.collectedIds.has(spec.id);
      const group = new T.Group();
      group.position.set(spec.x, spec.y, spec.z);
      group.userData = { skyRelicId: spec.id, label: spec.label, collected };
      this.root.add(group);

      // 1. Landing Rune Ring flush on the top surface (y + 0.09)
      const runeMat = new T.MeshBasicMaterial({
        color: collected ? 0x72efdd : 0xffd95a,
        transparent: true,
        opacity: collected ? 0.28 : 0.80,
        side: T.DoubleSide,
        depthWrite: false,
      });
      const runeRing = new T.Mesh(new T.RingGeometry(1.1, 1.45, 24), runeMat);
      runeRing.rotation.x = -Math.PI / 2;
      runeRing.position.y = 0.09;
      group.add(runeRing);

      // 2. Vertical Sky Beacon Shaft (warm golden outer pillar + radiant additive shimmer core)
      const beaconMat = new T.MeshBasicMaterial({
        color: 0xffc933,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: T.DoubleSide,
      });
      const beacon = new T.Mesh(new T.CylinderGeometry(0.16, 0.85, 11.5, 10, 1, true), beaconMat);
      beacon.position.y = 5.85;
      beacon.visible = !collected;
      group.add(beacon);

      const coreBeamMat = new T.MeshBasicMaterial({
        color: 0xfff099,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
      });
      const coreBeam = new T.Mesh(new T.CylinderGeometry(0.06, 0.28, 10.5, 8, 1, true), coreBeamMat);
      coreBeam.position.y = 5.35;
      coreBeam.visible = !collected;
      group.add(coreBeam);

      // 3. Hovering Crystal Assembly (faceted golden octahedron + pale-gold inner core + orbiting halo)
      const hoverGroup = new T.Group();
      hoverGroup.position.y = 2.1;
      group.add(hoverGroup);

      const crystalMat = new T.MeshStandardMaterial({
        color: collected ? 0xbef5ff : 0xffd24c,
        emissive: collected ? 0x48cae4 : 0xffa600,
        emissiveIntensity: collected ? 0.45 : 0.95,
        metalness: 0.52,
        roughness: 0.18,
        transparent: true,
        opacity: collected ? 0.38 : 0.96,
      });
      const crystal = new T.Mesh(new T.OctahedronGeometry(0.85, 0), crystalMat);
      crystal.scale.set(0.92, 1.28, 0.92);
      hoverGroup.add(crystal);

      const innerMat = new T.MeshBasicMaterial({
        color: collected ? 0xe8fbff : 0xfff8cc,
        transparent: true,
        opacity: collected ? 0.35 : 0.95,
      });
      const innerCore = new T.Mesh(new T.OctahedronGeometry(0.44, 0), innerMat);
      innerCore.scale.set(0.88, 1.22, 0.88);
      hoverGroup.add(innerCore);

      const haloMat = new T.MeshBasicMaterial({
        color: collected ? 0x72efdd : 0xffe478,
        transparent: true,
        opacity: collected ? 0.32 : 0.90,
      });
      const halo = new T.Mesh(new T.TorusGeometry(1.25, 0.08, 8, 24), haloMat);
      halo.rotation.set(0.72, 0, 0.35);
      hoverGroup.add(halo);

      if (collected) {
        hoverGroup.scale.setScalar(0.55);
      }

      this.entries.push({
        spec,
        index,
        collected,
        group,
        hoverGroup,
        crystal,
        crystalMat,
        innerCore,
        innerMat,
        halo,
        haloMat,
        beacon,
        beaconMat,
        coreBeam,
        coreBeamMat,
        runeRing,
        runeMat,
      });
    }
  }

  _applyCollectedVisual(entry) {
    entry.collected = true;
    if (entry.group?.userData) entry.group.userData.collected = true;
    if (entry.beacon) entry.beacon.visible = false;
    if (entry.coreBeam) entry.coreBeam.visible = false;
    if (entry.hoverGroup?.scale?.setScalar) entry.hoverGroup.scale.setScalar(0.55);
    if (entry.crystalMat) {
      entry.crystalMat.color?.setHex?.(0xbef5ff);
      entry.crystalMat.emissive?.setHex?.(0x48cae4);
      entry.crystalMat.emissiveIntensity = 0.45;
      entry.crystalMat.opacity = 0.38;
    }
    if (entry.innerMat) {
      entry.innerMat.color?.setHex?.(0xe8fbff);
      entry.innerMat.opacity = 0.35;
    }
    if (entry.haloMat) {
      entry.haloMat.color?.setHex?.(0x72efdd);
      entry.haloMat.opacity = 0.32;
    }
    if (entry.runeMat) {
      entry.runeMat.color?.setHex?.(0x72efdd);
      entry.runeMat.opacity = 0.28;
    }
  }

  _spawnCelebrationBurst(spec) {
    const T = this.THREE;
    if (!this.root || !T?.Group) return;
    const burstGroup = new T.Group();
    burstGroup.position.set(spec.x, spec.y + 1.2, spec.z);
    this.root.add(burstGroup);

    const ringGeo = new T.RingGeometry(0.65, 1.35, 28);
    const ringMat = new T.MeshBasicMaterial({
      color: 0xffe478,
      transparent: true,
      opacity: 0.92,
      side: T.DoubleSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const ring = new T.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    burstGroup.add(ring);

    const sparkleCount = this._low() ? 6 : 12;
    const sparkleGeo = new T.OctahedronGeometry(0.22, 0);
    const sparkles = [];
    for (let i = 0; i < sparkleCount; i++) {
      const angle = (i / sparkleCount) * Math.PI * 2;
      const mat = new T.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xffe680 : 0x8ef7ff,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: T.AdditiveBlending,
      });
      const mesh = new T.Mesh(sparkleGeo, mat);
      burstGroup.add(mesh);
      sparkles.push({
        mesh,
        mat,
        angle,
        speedXZ: 2.8 + (i % 3) * 1.1,
        speedY: 4.5 + (i % 4) * 1.3,
      });
    }

    this.bursts.push({
      group: burstGroup,
      ring,
      ringGeo,
      ringMat,
      sparkleGeo,
      sparkles,
      age: 0,
      life: 1.05,
    });
  }

  _collectEntry(entry) {
    if (!entry || entry.collected) return null;
    this.collectedIds.add(entry.spec.id);
    writeCollectedRelicIds(this.collectedIds, this.storage);
    this._applyCollectedVisual(entry);
    this._spawnCelebrationBurst(entry.spec);
    this.surgeRemaining = Math.max(this.surgeRemaining, SKY_RELIC_REWARDS.surgeDuration);

    const collectedInMap = this.collectedCount;
    const totalInMap = this.totalCount;
    const event = {
      relic: entry.spec,
      mapId: this.map?.id || null,
      collectedInMap,
      totalInMap,
      xp: SKY_RELIC_REWARDS.xp,
      heal: SKY_RELIC_REWARDS.heal,
      surgeDuration: SKY_RELIC_REWARDS.surgeDuration,
      speedMultiplier: SKY_RELIC_REWARDS.speedMultiplier,
      powerMultiplier: SKY_RELIC_REWARDS.powerMultiplier,
      banner: formatSkyRelicBanner(entry.spec, collectedInMap, totalInMap),
    };
    this.onCollect?.(event);
    return event;
  }

  update(dt, playerPosition = null) {
    const stepDt = Math.max(0, Math.min(0.1, Number(dt) || 0));
    this.time += stepDt;
    if (this.surgeRemaining > 0 && stepDt > 0) {
      this.surgeRemaining = Math.max(0, this.surgeRemaining - stepDt);
    }

    const px = Number(playerPosition?.x);
    const py = Number(playerPosition?.y);
    const pz = Number(playerPosition?.z);
    const hasPlayer = Number.isFinite(px) && Number.isFinite(pz);
    const playerY = Number.isFinite(py) ? py : 0;

    const collectedEvents = [];
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      const phase = this.time * 2.6 + entry.index * 0.9;

      if (entry.hoverGroup) {
        entry.hoverGroup.position.y = (entry.collected ? 1.55 : 2.1) + Math.sin(phase) * (entry.collected ? 0.16 : 0.35);
      }
      if (entry.crystal) {
        entry.crystal.rotation.y = this.time * (entry.collected ? 0.8 : 1.9) + entry.index;
      }
      if (entry.innerCore) {
        entry.innerCore.rotation.y = -this.time * (entry.collected ? 1.0 : 2.4) + entry.index;
      }
      if (entry.halo) {
        entry.halo.rotation.z = this.time * (entry.collected ? 0.9 : 2.2) + entry.index;
        entry.halo.rotation.y = this.time * (entry.collected ? 0.5 : 1.3);
      }
      if (entry.runeRing) {
        entry.runeRing.rotation.z = this.time * (entry.collected ? 0.35 : 0.9);
        const pulse = entry.collected ? 1 : (1 + Math.sin(this.time * 3.2 + entry.index) * 0.06);
        entry.runeRing.scale?.setScalar?.(pulse);
      }
      if (!entry.collected && entry.beaconMat) {
        entry.beaconMat.opacity = 0.24 + Math.sin(this.time * 2.4 + entry.index) * 0.06;
        if (entry.coreBeamMat) {
          entry.coreBeamMat.opacity = 0.20 + Math.cos(this.time * 3.1 + entry.index) * 0.06;
        }
      }

      if (hasPlayer && !entry.collected) {
        const distXZ = Math.hypot(px - entry.spec.x, pz - entry.spec.z);
        if (distXZ < SKY_RELIC_COLLECT_RADIUS_XZ && Math.abs(playerY - entry.spec.y) < SKY_RELIC_COLLECT_DELTA_Y) {
          const evt = this._collectEntry(entry);
          if (evt) collectedEvents.push(evt);
        }
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.age += stepDt;
      const progress = Math.min(1, burst.age / burst.life);
      if (burst.ring) {
        burst.ring.scale?.setScalar?.(1 + progress * 5.2);
        burst.ringMat.opacity = Math.max(0, 0.92 * (1 - progress));
      }
      for (const sp of burst.sparkles) {
        const r = sp.speedXZ * burst.age;
        const spin = sp.angle + burst.age * 2.8;
        sp.mesh.position.set(
          Math.cos(spin) * r,
          sp.speedY * burst.age - 1.8 * burst.age * burst.age,
          Math.sin(spin) * r,
        );
        sp.mesh.rotation.y = burst.age * 6;
        sp.mat.opacity = Math.max(0, 0.95 * (1 - progress));
        sp.mesh.scale?.setScalar?.(Math.max(0.05, 1 - progress * 0.65));
      }
      if (burst.age >= burst.life) {
        this._disposeBurst(burst);
        this.bursts.splice(i, 1);
      }
    }

    return collectedEvents;
  }

  _disposeBurst(burst) {
    burst.group?.parent?.remove?.(burst.group);
    burst.ringGeo?.dispose?.();
    burst.ringMat?.dispose?.();
    burst.sparkleGeo?.dispose?.();
    for (const sp of burst.sparkles || []) {
      sp.mat?.dispose?.();
    }
  }

  dispose() {
    for (const burst of this.bursts) {
      this._disposeBurst(burst);
    }
    this.bursts.length = 0;
    if (this.root) {
      this.root.traverse?.(obj => {
        obj.geometry?.dispose?.();
        if (Array.isArray(obj.material)) {
          obj.material.forEach(m => m?.dispose?.());
        } else {
          obj.material?.dispose?.();
        }
      });
      this.root.parent?.remove?.(this.root);
    }
    this.root = null;
    this.entries.length = 0;
  }
}
