export const HITSTOP_PRESETS = Object.freeze({
  light: 35,
  heavy: 50,
  parry: 50,
  art: 65,
  kill: 65,
});

export const COMBO_POLARITIES = Object.freeze([0.94, -0.86, 0.24]);

const SPRING_DAMPING = 18;
const SPRING_FREQ = 29;
const SPRING_SETTLE_SEC = 0.45;
const FLINCH_DURATION_SEC = 0.18;
const FLINCH_DECAY_TAU = 0.06;
const SPRINT_BANK_MAX_ROLL = 0.14;
const SPRINT_FORWARD_PITCH = 0.08;

function detectReducedMotion() {
  if (typeof globalThis === "undefined" || typeof globalThis.matchMedia !== "function") {
    return false;
  }
  try {
    return Boolean(globalThis.matchMedia("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function dampedCosine(t) {
  return Math.exp(-SPRING_DAMPING * t) * Math.cos(SPRING_FREQ * t);
}

/**
 * Pooled 3D landing dust & dash ring bursts (Three.js r118+ compatible, zero per-frame allocations).
 */
export class LandingDustPool {
  constructor(THREE = null, { poolSize = 8, puffsPerBurst = 6 } = {}) {
    this.THREE = THREE || null;
    this.poolSize = Math.max(1, Math.floor(Number(poolSize) || 8));
    this.puffsPerBurst = Math.max(1, Math.floor(Number(puffsPerBurst) || 6));
    this._slots = [];
    this._cursor = 0;
    this._ringGeo = null;
    this._puffGeo = null;

    if (this.THREE) {
      this._initPool();
    }
  }

  _initPool() {
    const THREE = this.THREE;
    this._ringGeo = new THREE.RingGeometry(0.45, 0.78, 18);
    this._puffGeo = new THREE.SphereGeometry(0.28, 6, 5);
    const doubleSide = THREE.DoubleSide ?? 2;

    for (let i = 0; i < this.poolSize; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xe8dec8,
        transparent: true,
        opacity: 0.7,
        side: doubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(this._ringGeo, ringMat);
      if (ringMesh.rotation) ringMesh.rotation.x = -Math.PI / 2;
      group.add(ringMesh);

      const puffMat = new THREE.MeshBasicMaterial({
        color: 0xe8dec8,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const puffs = [];
      for (let j = 0; j < this.puffsPerBurst; j++) {
        const mesh = new THREE.Mesh(this._puffGeo, puffMat);
        group.add(mesh);
        puffs.push({ mesh, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, baseScale: 1 });
      }

      this._slots.push({
        active: false,
        age: 0,
        duration: 0.4,
        scene: null,
        group,
        ringMesh,
        ringMat,
        puffMat,
        puffs,
        ringStartScale: 0.5,
        ringEndScale: 2.4,
        ringOpacity: 0.65,
        puffOpacity: 0.62,
      });
    }
  }

  get activeCount() {
    let count = 0;
    for (let i = 0; i < this._slots.length; i++) {
      if (this._slots[i].active) count++;
    }
    return count;
  }

  _acquireSlot(scene) {
    if (!this.THREE || !scene || this._slots.length === 0) return null;
    let slot = null;
    for (let i = 0; i < this._slots.length; i++) {
      const candidate = this._slots[(this._cursor + i) % this._slots.length];
      if (!candidate.active) {
        slot = candidate;
        this._cursor = (this._cursor + i + 1) % this._slots.length;
        break;
      }
    }
    if (!slot) {
      // Recycle oldest active slot without allocating
      slot = this._slots[this._cursor % this._slots.length];
      this._cursor = (this._cursor + 1) % this._slots.length;
    }

    if (slot.scene !== scene) {
      if (slot.scene && typeof slot.scene.remove === "function") {
        slot.scene.remove(slot.group);
      }
      if (typeof scene.add === "function") {
        scene.add(slot.group);
      }
      slot.scene = scene;
    }
    return slot;
  }

  _setColor(mat, hex) {
    if (!mat) return;
    if (mat.color && typeof mat.color.setHex === "function") {
      mat.color.setHex(hex);
    } else {
      mat.color = hex;
    }
  }

  spawnLandingDust(scene, x, y, z, intensity = 1) {
    const slot = this._acquireSlot(scene);
    if (!slot) return false;

    const k = clamp(Number(intensity) || 1, 0.25, 2.5);
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.36 + 0.1 * Math.min(1, k);
    slot.ringStartScale = 0.5 * k;
    slot.ringEndScale = 1.8 + 1.1 * k;
    slot.ringOpacity = clamp(0.45 + 0.25 * k, 0.35, 0.8);
    slot.puffOpacity = clamp(0.45 + 0.22 * k, 0.35, 0.78);

    this._setColor(slot.ringMat, 0xe8dec8);
    this._setColor(slot.puffMat, 0xe8dec8);
    slot.ringMat.opacity = slot.ringOpacity;
    slot.puffMat.opacity = slot.puffOpacity;

    slot.group.position.set(Number(x) || 0, (Number(y) || 0) + 0.08, Number(z) || 0);
    slot.group.visible = true;
    slot.ringMesh.position.set(0, 0, 0);
    slot.ringMesh.scale.setScalar(slot.ringStartScale);

    const n = slot.puffs.length;
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + (i % 2 === 0 ? 0.14 : -0.14);
      const speed = (2.4 + (i % 3) * 0.65) * (0.65 + 0.45 * k);
      const p = slot.puffs[i];
      p.x = Math.cos(angle) * 0.35 * k;
      p.y = 0.12;
      p.z = Math.sin(angle) * 0.35 * k;
      p.vx = Math.cos(angle) * speed;
      p.vy = (1.35 + (i % 2) * 0.55) * (0.65 + 0.35 * k);
      p.vz = Math.sin(angle) * speed;
      p.baseScale = (0.75 + (i % 3) * 0.18) * (0.65 + 0.4 * k);
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.scale.setScalar(p.baseScale * 0.65);
    }
    return true;
  }

  spawnDashDust(scene, x, y, z, dirX = 0, dirZ = 1) {
    const slot = this._acquireSlot(scene);
    if (!slot) return false;

    const rawDx = Number(dirX) || 0;
    const rawDz = Number(dirZ) || 0;
    const len = Math.hypot(rawDx, rawDz);
    const nx = len > 1e-4 ? rawDx / len : 0;
    const nz = len > 1e-4 ? rawDz / len : 1;
    const backAngle = Math.atan2(-nz, -nx);

    slot.active = true;
    slot.age = 0;
    slot.duration = 0.28;
    slot.ringStartScale = 0.45;
    slot.ringEndScale = 2.05;
    slot.ringOpacity = 0.72;
    slot.puffOpacity = 0.65;

    this._setColor(slot.ringMat, 0xd4f0ff);
    this._setColor(slot.puffMat, 0xe8f3fa);
    slot.ringMat.opacity = slot.ringOpacity;
    slot.puffMat.opacity = slot.puffOpacity;

    slot.group.position.set(Number(x) || 0, (Number(y) || 0) + 0.12, Number(z) || 0);
    slot.group.visible = true;
    slot.ringMesh.position.set(0, 0, 0);
    slot.ringMesh.scale.setScalar(slot.ringStartScale);

    const n = slot.puffs.length;
    for (let i = 0; i < n; i++) {
      const spread = n > 1 ? ((i / (n - 1)) - 0.5) * 1.25 : 0;
      const angle = backAngle + spread;
      const speed = 3.2 + (i % 3) * 0.9;
      const p = slot.puffs[i];
      p.x = Math.cos(angle) * 0.28;
      p.y = 0.15;
      p.z = Math.sin(angle) * 0.28;
      p.vx = Math.cos(angle) * speed;
      p.vy = 1.1 + (i % 2) * 0.45;
      p.vz = Math.sin(angle) * speed;
      p.baseScale = 0.65 + (i % 3) * 0.16;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.scale.setScalar(p.baseScale * 0.6);
    }
    return true;
  }

  updateDust(dt) {
    const step = Math.max(0, Number(dt) || 0);
    if (step <= 0 || this._slots.length === 0) return;

    const drag = Math.exp(-4.5 * step);
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      if (!slot.active) continue;

      slot.age += step;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }

      const t = slot.age / slot.duration;
      const easeOut = 1 - (1 - t) * (1 - t);
      const ringScale = slot.ringStartScale + (slot.ringEndScale - slot.ringStartScale) * easeOut;
      slot.ringMesh.scale.setScalar(ringScale);
      slot.ringMat.opacity = (1 - t) * (1 - t) * slot.ringOpacity;
      slot.puffMat.opacity = (1 - t) * slot.puffOpacity;

      const puffScaleFactor = (0.6 + 0.8 * Math.sin(t * Math.PI)) * (1 - 0.35 * t);
      for (let j = 0; j < slot.puffs.length; j++) {
        const p = slot.puffs[j];
        p.x += p.vx * step;
        p.y = Math.max(0.04, p.y + p.vy * step);
        p.z += p.vz * step;
        p.vx *= drag;
        p.vz *= drag;
        p.vy -= 4.5 * step;
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.scale.setScalar(Math.max(0.05, p.baseScale * puffScaleFactor));
      }
    }
  }

  update(dt) {
    this.updateDust(dt);
  }

  clear() {
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      slot.active = false;
      slot.age = 0;
      if (slot.group) slot.group.visible = false;
    }
  }

  dispose() {
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      if (slot.scene && typeof slot.scene.remove === "function") {
        slot.scene.remove(slot.group);
      }
      slot.ringMat?.dispose?.();
      slot.puffMat?.dispose?.();
    }
    this._ringGeo?.dispose?.();
    this._puffGeo?.dispose?.();
    this._slots.length = 0;
    this._ringGeo = null;
    this._puffGeo = null;
  }
}

/**
 * Rolling-frame adaptive pixel ratio scaler with hysteresis and cooldown to avoid oscillation.
 */
export class AdaptiveResolution {
  constructor({
    nativeDpr = (typeof globalThis !== "undefined" && Number(globalThis.devicePixelRatio)) || 1,
    minRatio = 0.75,
    maxRatio = 1.5,
    step = 0.125,
    windowSize = 30,
    downThresholdMs = 22,
    upThresholdMs = 14,
    cooldownSec = 2.0,
    initialRatio = undefined,
  } = {}) {
    this.minRatio = Number(minRatio) > 0 ? Number(minRatio) : 0.75;
    this.maxRatio = Number(maxRatio) >= this.minRatio ? Number(maxRatio) : 1.5;
    this.nativeDpr = Number(nativeDpr) > 0 ? Number(nativeDpr) : 1;
    this.cap = Math.max(this.minRatio, Math.min(this.nativeDpr, this.maxRatio));
    this.step = Number(step) > 0 ? Number(step) : 0.125;
    this.windowSize = Math.max(1, Math.floor(Number(windowSize) || 30));
    this.downThresholdMs = Number(downThresholdMs) > 0 ? Number(downThresholdMs) : 22;
    this.upThresholdMs = Number(upThresholdMs) > 0 ? Number(upThresholdMs) : 14;
    this.cooldownSec = Math.max(0, Number(cooldownSec) || 2.0);

    this.pixelRatio = initialRatio !== undefined
      ? clamp(Number(initialRatio) || this.cap, this.minRatio, this.cap)
      : this.cap;

    this._samples = new Float64Array(this.windowSize);
    this._index = 0;
    this._count = 0;
    this._sumMs = 0;
    this._cooldown = 0;
  }

  getAverageFrameMs() {
    return this._count > 0 ? this._sumMs / this._count : 0;
  }

  reset(ratio = this.cap) {
    this.pixelRatio = clamp(Number(ratio) || this.cap, this.minRatio, this.cap);
    this._samples.fill(0);
    this._index = 0;
    this._count = 0;
    this._sumMs = 0;
    this._cooldown = 0;
  }

  recordFrame(frameMs, renderer = null) {
    const rawMs = Number(frameMs);
    if (!Number.isFinite(rawMs) || rawMs <= 0) {
      return { pixelRatio: this.pixelRatio, avgMs: this.getAverageFrameMs(), changed: false };
    }
    const ms = clamp(rawMs, 0.5, 250);

    if (this._cooldown > 0) {
      this._cooldown = Math.max(0, this._cooldown - ms / 1000);
    }

    if (this._count < this.windowSize) {
      this._samples[this._index] = ms;
      this._sumMs += ms;
      this._count++;
    } else {
      this._sumMs -= this._samples[this._index];
      this._samples[this._index] = ms;
      this._sumMs += ms;
    }
    this._index = (this._index + 1) % this.windowSize;

    const avgMs = this._sumMs / this._count;
    let changed = false;

    if (this._count >= this.windowSize && this._cooldown <= 0) {
      if (avgMs > this.downThresholdMs && this.pixelRatio > this.minRatio) {
        this.pixelRatio = Math.max(this.minRatio, Math.round((this.pixelRatio - this.step) * 1000) / 1000);
        this._cooldown = this.cooldownSec;
        changed = true;
      } else if (avgMs < this.upThresholdMs && this.pixelRatio < this.cap) {
        this.pixelRatio = Math.min(this.cap, Math.round((this.pixelRatio + this.step) * 1000) / 1000);
        this._cooldown = this.cooldownSec;
        changed = true;
      }
      if (changed && renderer && typeof renderer.setPixelRatio === "function") {
        renderer.setPixelRatio(this.pixelRatio);
      }
    }

    return { pixelRatio: this.pixelRatio, avgMs, changed };
  }
}

/**
 * Pure-JS combat feel controller: time-dilated hitstop, damped spring camera recoil/dip,
 * pooled 3D dust bursts, procedural hit-flinch & sprint banking, and adaptive resolution.
 */
export class CombatJuice {
  constructor({ reducedMotion, THREE = null, dustPoolSize = 8, nativeDpr } = {}) {
    this.reducedMotion = reducedMotion !== undefined ? Boolean(reducedMotion) : detectReducedMotion();

    // Time-dilated hitstop state
    this._hitstopRemaining = 0;
    this._hitstopScale = 1;

    // Damped spring camera kick & landing dip state
    this._comboPolarityIdx = 0;
    this._kick = null;
    this._dip = null;

    // Procedural additive hit-flinch & sprint banking state
    this._flinches = new Map();
    this._bankRoll = 0;
    this._sprintPitch = 0;

    // Optional Three.js pooled landing/dash dust bursts & adaptive resolution
    this.dustPool = THREE ? new LandingDustPool(THREE, { poolSize: dustPoolSize }) : null;
    this.adaptiveResolution = new AdaptiveResolution(nativeDpr !== undefined ? { nativeDpr } : {});
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
    if (this.reducedMotion) {
      this._hitstopRemaining = 0;
      this._hitstopScale = 1;
      this._kick = null;
      this._dip = null;
      this._flinches.clear();
      this._bankRoll = 0;
      this._sprintPitch = 0;
    }
  }

  attachThree(THREE, opts = {}) {
    if (this.dustPool) this.dustPool.dispose();
    this.dustPool = THREE ? new LandingDustPool(THREE, opts) : null;
    return this.dustPool;
  }

  // --- Time-Dilated Hitstop ---

  triggerHitstop(durationMs, scale = 0.05) {
    if (this.reducedMotion) return false;
    const durationSec = Math.max(0, Number(durationMs) || 0) / 1000;
    if (durationSec <= 0) return false;
    const clampedScale = clamp(Number(scale) || 0.05, 0.01, 1);
    if (durationSec > this._hitstopRemaining) {
      this._hitstopRemaining = durationSec;
      this._hitstopScale = clampedScale;
    } else if (this._hitstopRemaining > 0 && clampedScale < this._hitstopScale) {
      this._hitstopScale = clampedScale;
    }
    return true;
  }

  isHitstopActive() {
    return !this.reducedMotion && this._hitstopRemaining > 0;
  }

  stepTime(rawDt) {
    const dt = Math.max(0, Number(rawDt) || 0);
    if (this.reducedMotion || this._hitstopRemaining <= 0) {
      this._hitstopRemaining = 0;
      this._hitstopScale = 1;
      return dt;
    }
    const activeSlice = Math.min(dt, this._hitstopRemaining);
    const normalSlice = dt - activeSlice;
    this._hitstopRemaining = Math.max(0, this._hitstopRemaining - activeSlice);
    const scaled = activeSlice * this._hitstopScale + normalSlice;
    if (this._hitstopRemaining <= 1e-6) {
      this._hitstopRemaining = 0;
      this._hitstopScale = 1;
    }
    return scaled;
  }

  // --- Damped Spring Camera Recoil & Landing Dip ---

  triggerCameraKick({ amp = 0.55, pitch = 0.014, roll = 0.012, yaw = 0.008, polarity } = {}) {
    if (this.reducedMotion) return false;
    let resolvedPolarity;
    if (polarity === undefined || polarity === null) {
      resolvedPolarity = COMBO_POLARITIES[this._comboPolarityIdx % COMBO_POLARITIES.length];
      this._comboPolarityIdx++;
    } else {
      resolvedPolarity = Number(polarity) || 1;
    }
    this._kick = {
      t: 0,
      amp: Number(amp) || 0,
      pitch: Number(pitch) || 0,
      roll: Number(roll) || 0,
      yaw: Number(yaw) || 0,
      polarity: resolvedPolarity,
    };
    return true;
  }

  triggerLandingDip(dropHeight) {
    if (this.reducedMotion) return false;
    const drop = Number(dropHeight) || 0;
    if (drop <= 1.5) return false;
    const intensity = clamp((drop - 1.5) / 6.5, 0, 1);
    const amp = 0.14 + 0.58 * intensity;
    this._dip = {
      t: 0,
      amp,
      pitch: 0.006 + 0.014 * intensity,
    };
    return true;
  }

  sampleCameraOffset(dt = 0) {
    if (this.reducedMotion) {
      this._kick = null;
      this._dip = null;
      return { zKick: 0, yDip: 0, pitch: 0, yaw: 0, roll: 0 };
    }

    const step = Math.max(0, Number(dt) || 0);
    let zKick = 0;
    let yDip = 0;
    let pitch = 0;
    let yaw = 0;
    let roll = 0;

    if (this._kick) {
      this._kick.t += step;
      if (this._kick.t >= SPRING_SETTLE_SEC) {
        this._kick = null;
      } else {
        const w = dampedCosine(this._kick.t);
        zKick = this._kick.amp * w;
        pitch += this._kick.pitch * w;
        yaw += this._kick.yaw * this._kick.polarity * w;
        roll += this._kick.roll * this._kick.polarity * w;
      }
    }

    if (this._dip) {
      this._dip.t += step;
      if (this._dip.t >= SPRING_SETTLE_SEC) {
        this._dip = null;
      } else {
        const w = dampedCosine(this._dip.t);
        yDip = -this._dip.amp * w;
        pitch -= this._dip.pitch * w;
      }
    }

    return { zKick, yDip, pitch, yaw, roll };
  }

  // --- Pooled 3D Landing Dust & Dash Ring ---

  spawnLandingDust(scene, x, y, z, intensity = 1) {
    if (!this.dustPool) return false;
    return this.dustPool.spawnLandingDust(scene, x, y, z, intensity);
  }

  spawnDashDust(scene, x, y, z, dirX = 0, dirZ = 1) {
    if (!this.dustPool) return false;
    return this.dustPool.spawnDashDust(scene, x, y, z, dirX, dirZ);
  }

  updateDust(dt) {
    this.dustPool?.updateDust(dt);
  }

  // --- Procedural Additive Hit-Flinch & Sprint Banking ---

  triggerHitFlinch(entityId, dirX = 1, strength = 1) {
    if (this.reducedMotion || entityId === undefined || entityId === null) return false;
    const prev = this._flinches.get(entityId);
    const side = prev ? -prev.side : ((Number(dirX) || 1) >= 0 ? 1 : -1);
    const clampedStrength = clamp(Number(strength) || 1, 0.1, 2.5);
    this._flinches.set(entityId, {
      age: 0,
      duration: FLINCH_DURATION_SEC,
      strength: clampedStrength,
      side,
    });
    return true;
  }

  getHitFlinch(entityId, dt = 0) {
    if (this.reducedMotion || entityId === undefined || entityId === null) {
      return { pitch: 0, roll: 0 };
    }
    const entry = this._flinches.get(entityId);
    if (!entry) return { pitch: 0, roll: 0 };

    entry.age += Math.max(0, Number(dt) || 0);
    if (entry.age >= entry.duration) {
      this._flinches.delete(entityId);
      return { pitch: 0, roll: 0 };
    }

    const progress = entry.age / entry.duration;
    const env = Math.exp(-entry.age / FLINCH_DECAY_TAU) * (1 - progress);
    return {
      pitch: -0.22 * entry.strength * env,
      roll: 0.26 * entry.strength * entry.side * env,
    };
  }

  computeSprintBank(turnRate, isSprinting, dt = 0) {
    if (this.reducedMotion) {
      this._bankRoll = 0;
      this._sprintPitch = 0;
      return { roll: 0, pitch: 0 };
    }

    const step = Math.max(0, Number(dt) || 0);
    const sprinting = Boolean(isSprinting);
    const targetRoll = sprinting
      ? clamp((Number(turnRate) || 0) * 0.055, -SPRINT_BANK_MAX_ROLL, SPRINT_BANK_MAX_ROLL)
      : 0;
    const targetPitch = sprinting ? SPRINT_FORWARD_PITCH : 0;

    if (step > 0) {
      const alpha = 1 - Math.exp(-12 * step);
      this._bankRoll += (targetRoll - this._bankRoll) * alpha;
      this._sprintPitch += (targetPitch - this._sprintPitch) * alpha;
    }

    this._bankRoll = clamp(this._bankRoll, -SPRINT_BANK_MAX_ROLL, SPRINT_BANK_MAX_ROLL);
    this._sprintPitch = clamp(this._sprintPitch, 0, SPRINT_FORWARD_PITCH);

    if (targetRoll === 0 && Math.abs(this._bankRoll) < 1e-4) this._bankRoll = 0;
    if (targetPitch === 0 && Math.abs(this._sprintPitch) < 1e-4) this._sprintPitch = 0;

    return { roll: this._bankRoll, pitch: this._sprintPitch };
  }

  recordFrame(frameMs, renderer = null) {
    return this.adaptiveResolution.recordFrame(frameMs, renderer);
  }

  reset() {
    this._hitstopRemaining = 0;
    this._hitstopScale = 1;
    this._kick = null;
    this._dip = null;
    this._flinches.clear();
    this._bankRoll = 0;
    this._sprintPitch = 0;
    this.dustPool?.clear();
  }

  dispose() {
    this.reset();
    this.dustPool?.dispose();
    this.dustPool = null;
  }
}
