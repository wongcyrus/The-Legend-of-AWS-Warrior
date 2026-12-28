/**
 * Anime Combat Feel & Hero VFX Manager for The Legend of AWS Warrior V2.
 *
 * Implements WebGL1 / Three.js r118.1 safe, zero-allocation pooled combat effects:
 *  1. Manga Impact Frame Flash (45-65ms B&W / inverted / crimson / gold cut)
 *  2. Radial Manga Action Speedlines overlay (dodge, beams, ultimates)
 *  3. Flash-Step / Shunpo Dodge Afterimage ghost silhouettes
 *  4. Boss / Elite Heavy Attack Danger Telegraph Fill + Perfect Parry Glint Star
 *  5. Ultimate-Ready Hero Power Aura (MP >= 87 or Rank SS/EX armed)
 *  6. Armed Cloud Art Weapon Enchant Shimmer
 */
import { createSpectralAuraMaterial } from "./anime-magic-vfx.js?v=20261228-113";

export const IMPACT_FRAME_STYLES = Object.freeze({
  bw: { duration: 0.055 },
  crimson: { duration: 0.065 },
  gold: { duration: 0.055 },
  void: { duration: 0.065 },
});

export class AnimeCombatFxManager {
  constructor(THREE, scene, { lowQuality = () => false, reducedMotion = () => false, documentRef = null } = {}) {
    this.THREE = THREE || null;
    this.scene = scene || null;
    this.lowQuality = typeof lowQuality === "function" ? lowQuality : () => Boolean(lowQuality);
    this.reducedMotion = typeof reducedMotion === "function" ? reducedMotion : () => Boolean(reducedMotion);
    this.doc = documentRef || (typeof document !== "undefined" ? document : null);

    this._impactTimer = 0;
    this._impactStyle = null;
    this._speedlineTimer = 0;
    this._speedlineDuration = 0.45;
    this._speedlineColor = "#e0f2fe";
    this._impactEl = null;
    this._speedlineEl = null;

    this._afterimages = [];
    this._afterimageCursor = 0;
    this._glints = [];
    this._glintCursor = 0;
    this._telegraphFill = null;
    this._heroAura = null;
    this._heroAuraRing = null;
    this._weaponEnchant = null;
    this._elapsed = 0;
    this._geometries = [];
    this._materials = [];
    this._dodgeTrailTimer = 0;

    this._initDomOverlays();
    if (this.THREE && this.scene) {
      this._initPools();
    }
  }

  _initDomOverlays() {
    const doc = this.doc;
    if (!doc?.body || typeof doc.createElement !== "function") return;
    let impactEl = doc.getElementById?.("anime-impact-frame");
    if (!impactEl) {
      impactEl = doc.createElement("div");
      impactEl.id = "anime-impact-frame";
      impactEl.className = "anime-impact-frame";
      impactEl.setAttribute?.("aria-hidden", "true");
      doc.body.appendChild(impactEl);
    }
    this._impactEl = impactEl;

    let speedEl = doc.getElementById?.("anime-speedlines");
    if (!speedEl) {
      speedEl = doc.createElement("div");
      speedEl.id = "anime-speedlines";
      speedEl.className = "anime-speedlines";
      speedEl.setAttribute?.("aria-hidden", "true");
      doc.body.appendChild(speedEl);
    }
    this._speedlineEl = speedEl;
  }

  _trackGeo(g) {
    if (g) this._geometries.push(g);
    return g;
  }

  _trackMat(m) {
    if (m) this._materials.push(m);
    return m;
  }

  _initPools() {
    const THREE = this.THREE;
    const doubleSide = THREE.DoubleSide ?? 2;

    // 1. Pooled Flash-Step / Shunpo Dodge Afterimage silhouettes (6 slots)
    const bodyGeo = this._trackGeo(new THREE.CylinderGeometry(0.62, 0.92, 2.5, 10, 1, true));
    const headGeo = this._trackGeo(new THREE.SphereGeometry(0.62, 10, 8));
    const ringGeo = this._trackGeo(new THREE.RingGeometry(0.95, 1.45, 20));
    for (let i = 0; i < 6; i++) {
      const group = new THREE.Group();
      group.visible = false;
      const mat = this._trackMat(new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.72,
        side: doubleSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }));
      const body = new THREE.Mesh(bodyGeo, mat);
      body.position.set(0, 1.45, 0);
      const head = new THREE.Mesh(headGeo, mat);
      head.position.set(0, 3.0, 0);
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.16, 0);
      group.add(body, head, ring);
      this.scene.add(group);
      this._afterimages.push({ group, mat, age: 0, duration: 0.34, active: false });
    }

    // 2. Pooled Perfect Parry Glint Stars (4 slots — crossed diamond rays + timing ring)
    const rayHGeo = this._trackGeo(new THREE.PlaneGeometry(5.2, 0.55));
    const rayVGeo = this._trackGeo(new THREE.PlaneGeometry(0.55, 5.2));
    const coreGeo = this._trackGeo(new THREE.OctahedronGeometry(0.75));
    const glintRingGeo = this._trackGeo(new THREE.RingGeometry(1.35, 1.85, 24));
    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      group.visible = false;
      const rayMat = this._trackMat(new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.96,
        side: doubleSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }));
      const ringMat = this._trackMat(new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.92,
        side: doubleSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }));
      const rayH = new THREE.Mesh(rayHGeo, rayMat);
      const rayV = new THREE.Mesh(rayVGeo, rayMat);
      const core = new THREE.Mesh(coreGeo, rayMat);
      const gRing = new THREE.Mesh(glintRingGeo, ringMat);
      group.add(rayH, rayV, core, gRing);
      group.renderOrder = 14;
      this.scene.add(group);
      this._glints.push({ group, rayMat, ringMat, gRing, age: 0, duration: 0.32, active: false });
    }

    // 3. Boss Heavy Attack Danger Telegraph Fill Disc (1 pooled ground disc)
    if (typeof THREE.CircleGeometry === "function") {
      const fillGeo = this._trackGeo(new THREE.CircleGeometry(1, 32));
      const fillMat = this._trackMat(new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.42,
        side: doubleSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }));
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.rotation.x = -Math.PI / 2;
      fillMesh.visible = false;
      fillMesh.renderOrder = 7;
      this.scene.add(fillMesh);
      this._telegraphFill = { mesh: fillMesh, mat: fillMat };
    }

    // 4. Ultimate-Ready Hero Power Aura (Fresnel spectral cursed/golden flame cylinder + ring)
    const auraGeo = this._trackGeo(new THREE.CylinderGeometry(1.75, 2.35, 5.2, 20, 1, true));
    const auraMat = this._trackMat(
      typeof createSpectralAuraMaterial === "function"
        ? createSpectralAuraMaterial(THREE, { coreColor: 0xff9900, flameColor: 0xfef08a })
        : new THREE.MeshBasicMaterial({
            color: 0xffb454,
            transparent: true,
            opacity: 0.4,
            side: doubleSide,
            depthWrite: false,
            fog: false,
            toneMapped: false,
          }),
    );
    const auraMesh = new THREE.Mesh(auraGeo, auraMat);
    auraMesh.visible = false;
    auraMesh.renderOrder = 9;
    this.scene.add(auraMesh);
    this._heroAura = { mesh: auraMesh, mat: auraMat, strength: 0 };

    const auraRingGeo = this._trackGeo(new THREE.RingGeometry(1.9, 2.55, 28));
    const auraRingMat = this._trackMat(new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.72,
      side: doubleSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }));
    const auraRing = new THREE.Mesh(auraRingGeo, auraRingMat);
    auraRing.rotation.x = -Math.PI / 2;
    auraRing.visible = false;
    auraRing.renderOrder = 8;
    this.scene.add(auraRing);
    this._heroAuraRing = { mesh: auraRing, mat: auraRingMat };

    // 5. Armed Cloud Art Weapon Enchant Shimmer (orbiting rune spark around hero weapon)
    const enchantGroup = new THREE.Group();
    enchantGroup.visible = false;
    const enchantRingGeo = this._trackGeo(new THREE.RingGeometry(0.45, 0.72, 16));
    const enchantCoreGeo = this._trackGeo(new THREE.OctahedronGeometry(0.32));
    const enchantMat = this._trackMat(new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: doubleSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }));
    const enchantRing = new THREE.Mesh(enchantRingGeo, enchantMat);
    const enchantCore = new THREE.Mesh(enchantCoreGeo, enchantMat);
    enchantGroup.add(enchantRing, enchantCore);
    enchantGroup.renderOrder = 12;
    this.scene.add(enchantGroup);
    this._weaponEnchant = { group: enchantGroup, ring: enchantRing, core: enchantCore, mat: enchantMat };
  }

  triggerImpactFrame(style = "bw", durationSec = null) {
    if (this.reducedMotion()) return false;
    const spec = IMPACT_FRAME_STYLES[style] || IMPACT_FRAME_STYLES.bw;
    const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : spec.duration;
    this._impactTimer = Math.max(this._impactTimer, dur);
    this._impactStyle = Object.prototype.hasOwnProperty.call(IMPACT_FRAME_STYLES, style) ? style : "bw";
    if (this._impactEl) {
      this._impactEl.dataset.style = this._impactStyle;
      this._impactEl.classList?.add?.("is-active");
    }
    return true;
  }

  triggerSpeedlines(durationSec = 0.45, color = "#e0f2fe") {
    if (this.reducedMotion()) return false;
    const dur = Math.max(0.15, Number(durationSec) || 0.45);
    this._speedlineTimer = Math.max(this._speedlineTimer, dur);
    this._speedlineDuration = Math.max(this._speedlineDuration, dur);
    this._speedlineColor = color || "#e0f2fe";
    if (this._speedlineEl) {
      this._speedlineEl.style?.setProperty?.("--speedline-color", this._speedlineColor);
      this._speedlineEl.classList?.add?.("is-active");
    }
    return true;
  }

  spawnDodgeAfterimage({ x = 0, y = 0, z = 0, yaw = 0, color = 0x38bdf8 } = {}) {
    if (!this._afterimages.length || this.lowQuality()) return null;
    const slot = this._afterimages[this._afterimageCursor % this._afterimages.length];
    this._afterimageCursor++;
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.34;
    slot.group.visible = true;
    slot.group.position.set(x, y, z);
    if (slot.group.rotation) slot.group.rotation.y = yaw;
    slot.group.scale?.setScalar?.(1);
    slot.mat.color?.setHex?.(color);
    slot.mat.opacity = 0.72;
    return slot;
  }

  spawnParryGlint({ x = 0, y = 4.2, z = 0, color = 0xfef08a, ringColor = 0x38bdf8 } = {}) {
    if (!this._glints.length) return null;
    const slot = this._glints[this._glintCursor % this._glints.length];
    this._glintCursor++;
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.32;
    slot.group.visible = true;
    slot.group.position.set(x, y, z);
    slot.group.scale?.setScalar?.(1);
    slot.rayMat.color?.setHex?.(color);
    slot.ringMat.color?.setHex?.(ringColor);
    slot.rayMat.opacity = 0.98;
    slot.ringMat.opacity = 0.92;
    return slot;
  }

  updateTelegraphFill({ visible = false, x = 0, y = 0.18, z = 0, radius = 5.5, progress = 0, parryWindow = false } = {}) {
    if (!this._telegraphFill) return;
    const { mesh, mat } = this._telegraphFill;
    if (!visible || this.lowQuality()) {
      mesh.visible = false;
      return;
    }
    const p = Math.max(0.08, Math.min(1, Number(progress) || 0));
    mesh.visible = true;
    mesh.position.set(x, y, z);
    mesh.scale?.setScalar?.(Math.max(1, radius) * p);
    mat.color?.setHex?.(parryWindow ? 0xfacc15 : 0xef4444);
    mat.opacity = parryWindow ? 0.56 : (0.18 + p * 0.32);
  }

  updateHeroAura(dt, {
    pos = null,
    mpBalance = 0,
    armedColor = 0xff9900,
    armedRank = "B",
    infinitiveMagic = false,
    visible = true,
  } = {}) {
    if (!this._heroAura || !this._heroAuraRing) return;
    const show = Boolean(
      visible &&
      pos &&
      !this.lowQuality() &&
      (Number(mpBalance) >= 87 || armedRank === "SS" || armedRank === "EX" || infinitiveMagic),
    );
    const targetStrength = show ? 1 : 0;
    this._heroAura.strength += (targetStrength - this._heroAura.strength) * Math.min(1, dt * 8);
    const s = this._heroAura.strength;
    if (s < 0.02 || !pos) {
      this._heroAura.mesh.visible = false;
      this._heroAuraRing.mesh.visible = false;
      return;
    }
    const y = Number(pos.y) || 0;
    const coreHex = Number(mpBalance) >= 87 || armedRank === "EX" ? 0xff9900 : (armedColor || 0x818cf8);
    const flameHex = Number(mpBalance) >= 87 || armedRank === "EX" ? 0xfef08a : 0xe0f2fe;

    this._heroAura.mesh.visible = true;
    this._heroAura.mesh.position.set(pos.x, y + 2.55, pos.z);
    this._heroAura.mesh.rotation.y = this._elapsed * 1.4;
    this._heroAura.mesh.scale?.setScalar?.(0.85 + s * 0.22 + Math.sin(this._elapsed * 7) * 0.05);
    if (this._heroAura.mat.uniforms) {
      this._heroAura.mat.uniforms.uTime.value = this._elapsed;
      this._heroAura.mat.uniforms.uOpacity.value = s * 0.72;
      this._heroAura.mat.uniforms.uCoreColor.value?.setHex?.(coreHex);
      this._heroAura.mat.uniforms.uFlameColor.value?.setHex?.(flameHex);
    } else {
      this._heroAura.mat.opacity = s * 0.36;
      this._heroAura.mat.color?.setHex?.(coreHex);
    }

    this._heroAuraRing.mesh.visible = true;
    this._heroAuraRing.mesh.position.set(pos.x, y + 0.16, pos.z);
    this._heroAuraRing.mesh.rotation.z = -this._elapsed * 2.1;
    this._heroAuraRing.mesh.scale?.setScalar?.(0.85 + s * 0.25 + Math.sin(this._elapsed * 6) * 0.08);
    this._heroAuraRing.mat.color?.setHex?.(flameHex);
    this._heroAuraRing.mat.opacity = s * 0.65;
  }

  updateWeaponEnchant(dt, { pos = null, yaw = 0, armedColor = 0x38bdf8, active = false } = {}) {
    if (!this._weaponEnchant) return;
    const { group, ring, core, mat } = this._weaponEnchant;
    if (!active || !pos || this.lowQuality()) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const rightX = Math.cos(yaw) * 1.35 + Math.sin(yaw) * 1.15;
    const rightZ = -Math.sin(yaw) * 1.35 + Math.cos(yaw) * 1.15;
    const bob = Math.sin(this._elapsed * 6.5) * 0.28;
    group.position.set(pos.x + rightX, (Number(pos.y) || 0) + 2.3 + bob, pos.z + rightZ);
    ring.rotation.x = this._elapsed * 4.2;
    ring.rotation.y = this._elapsed * 3.1;
    core.rotation.y = -this._elapsed * 5.0;
    const pulse = 0.85 + Math.sin(this._elapsed * 9) * 0.18;
    group.scale?.setScalar?.(pulse);
    mat.color?.setHex?.(armedColor || 0x38bdf8);
  }

  stepDodgeTrail(dt, { active = false, pos = null, yaw = 0, color = 0x38bdf8 } = {}) {
    if (!active || !pos) {
      this._dodgeTrailTimer = 0;
      return;
    }
    this._dodgeTrailTimer -= dt;
    if (this._dodgeTrailTimer <= 0) {
      this.spawnDodgeAfterimage({ x: pos.x, y: Number(pos.y) || 0, z: pos.z, yaw, color });
      this._dodgeTrailTimer = 0.075;
    }
  }

  update(dt, { camera = null } = {}) {
    if (!Number.isFinite(dt) || dt < 0) return;
    this._elapsed += dt;

    // 1. Impact Frame countdown
    if (this._impactTimer > 0) {
      this._impactTimer = Math.max(0, this._impactTimer - dt);
      if (this._impactTimer === 0 && this._impactEl) {
        this._impactEl.classList?.remove?.("is-active");
      }
    }

    // 2. Radial Speedlines countdown
    if (this._speedlineTimer > 0) {
      this._speedlineTimer = Math.max(0, this._speedlineTimer - dt);
      if (this._speedlineEl) {
        if (this._speedlineTimer <= 0) {
          this._speedlineEl.classList?.remove?.("is-active");
          if (this._speedlineEl.style) this._speedlineEl.style.opacity = "0";
        } else {
          const frac = Math.min(1, this._speedlineTimer / Math.max(0.15, this._speedlineDuration));
          if (this._speedlineEl.style) {
            this._speedlineEl.style.opacity = String((0.72 * frac).toFixed(3));
          }
        }
      }
    }

    // 3. Step Dodge Afterimages
    for (const slot of this._afterimages) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
      const p = slot.age / slot.duration;
      slot.mat.opacity = 0.72 * (1 - p);
      slot.group.scale?.setScalar?.(1 + p * 0.24);
    }

    // 4. Step Parry Glint Stars
    for (const slot of this._glints) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
      const p = slot.age / slot.duration;
      const flash = Math.sin(p * Math.PI);
      slot.group.scale?.setScalar?.(0.55 + flash * 1.15);
      if (camera?.quaternion && slot.group.quaternion?.copy) {
        slot.group.quaternion.copy(camera.quaternion);
      }
      slot.gRing.scale?.setScalar?.(0.4 + p * 1.65);
      slot.rayMat.opacity = Math.max(0, 1 - p * 0.9);
      slot.ringMat.opacity = Math.max(0, (1 - p) * 0.95);
    }
  }

  clear() {
    this._impactTimer = 0;
    this._speedlineTimer = 0;
    this._dodgeTrailTimer = 0;
    this._impactEl?.classList?.remove?.("is-active");
    this._speedlineEl?.classList?.remove?.("is-active");
    if (this._speedlineEl?.style) this._speedlineEl.style.opacity = "0";
    for (const slot of this._afterimages) {
      slot.active = false;
      slot.group.visible = false;
    }
    for (const slot of this._glints) {
      slot.active = false;
      slot.group.visible = false;
    }
    if (this._telegraphFill) this._telegraphFill.mesh.visible = false;
    if (this._heroAura) {
      this._heroAura.strength = 0;
      this._heroAura.mesh.visible = false;
    }
    if (this._heroAuraRing) this._heroAuraRing.mesh.visible = false;
    if (this._weaponEnchant) this._weaponEnchant.group.visible = false;
  }

  dispose() {
    this.clear();
    for (const slot of this._afterimages) slot.group.parent?.remove?.(slot.group);
    for (const slot of this._glints) slot.group.parent?.remove?.(slot.group);
    this._telegraphFill?.mesh?.parent?.remove?.(this._telegraphFill.mesh);
    this._heroAura?.mesh?.parent?.remove?.(this._heroAura.mesh);
    this._heroAuraRing?.mesh?.parent?.remove?.(this._heroAuraRing.mesh);
    this._weaponEnchant?.group?.parent?.remove?.(this._weaponEnchant.group);
    for (const g of this._geometries) g?.dispose?.();
    for (const m of this._materials) m?.dispose?.();
    this._geometries.length = 0;
    this._materials.length = 0;
  }
}
