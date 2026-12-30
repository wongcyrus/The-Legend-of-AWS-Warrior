import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { SPELLS, COMBO_COVERAGE } from "./magic.js?v=20261230-153";
import { SkeletonUtils } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/utils/SkeletonUtils.js";
import { createPrismParryFx, createThunderStrikeFx } from "./procedural-vfx.js?v=20261224-90";
import { ANIME_AWS_ARTS, createAnimeAwsVfx } from "./procedural-vfx-pack2.js?v=20261229-119";
import { createConvergenceOrbMaterial, createAnamorphicFlareMaterial, createConvergenceBeamMaterial, createShockwaveRingMaterial, stepHollowPurpleSingularity } from "./convergence-vfx.js?v=20261228-110";
import { buildBlackFlashGeometry, createBlackFlashMaterial, createMoltenMeteorMaterial, createMagmaCraterMaterial, createGatePortalMaterial, createSpiralBeamMaterial, createShadowPoolMaterial, createPressureDomeMaterial, createClockworkDialMaterial, createSpectralAuraMaterial, createHexBarrierDomeMaterial, createTectonicFissureMaterial } from "./anime-magic-vfx.js?v=20261228-113";

// Ground-scale fields, domains, sky-drops, corridors & marching ultimates ALWAYS anchor to world ground (y = 0)
// so casting from a 38u mountain peak, 45u pyramid, or 25u tower never floats a 34u magic circle in mid-air.
const TERRAIN_ANCHOR_KINDS = new Set([
  "titan", "avatar", "release-boundary", "release-wave",
  "blade-barrage", "almighty-push", "cloudtrail-audit-matrix", "glacier-deep-archive", "omniscience",
  "kms-golden-chains", "sqs-unlimited-queue", "codepipeline-blade-rain",
  "titan-meteor", "planetary-devastation", "aurora-excalibur", "time-rewind", "susanoo-mecha",
  "domain", "frost", "infinite-void", "malevolent-shrine",
]);
// Targeted point strikes snap to the exact surface at the target (tx, tz).
const SURFACE_ANCHOR_KINDS = new Set(["lightning", "bolt", "edge-flash", "seal"]);
const ANGLED_CORRIDOR_KINDS = new Set([
  "blade-barrage", "aurora-excalibur", "edge-flash", "singularity",
  "shield-rho-aegis", "kinesis-stream-slash", "guardduty-threat-nova",
  "direct-connect-laser", "transit-singularity",
]);

function applyAimRotation(obj, dx = 0, dy = 0, dz = 1, fallbackYaw = undefined) {
  if (!obj?.rotation) return;
  const hx = Number(dx) || 0;
  const hz = Number(dz) || 0;
  const horiz = Math.hypot(hx, hz);
  const yaw = horiz > 1e-6 ? Math.atan2(hx, hz) : (Number.isFinite(fallbackYaw) ? fallbackYaw : 0);
  const pitch = Math.atan2(Number(dy) || 0, Math.max(1e-6, horiz > 1e-6 ? horiz : 1));
  obj.rotation.order = "YXZ";
  obj.rotation.y = yaw;
  obj.rotation.x = -pitch;
}

function resolveMagicAnchorMode(kind) {
  if (TERRAIN_ANCHOR_KINDS.has(kind)) return "terrain";
  if (SURFACE_ANCHOR_KINDS.has(kind)) return "surface";
  return "caster";
}

function resolveMagicAnchorY(kind, x, z, casterY = 0, querySurface = null, opts = null) {
  const cy = Number.isFinite(Number(casterY)) ? Number(casterY) : 0;
  // Angled 3D corridor beams (shooting up at flying monsters or down from a peak) originate at caster elevation
  if (ANGLED_CORRIDOR_KINDS.has(kind) && Math.abs(Number(opts?.dy) || 0) > 0.04) return cy;
  const mode = resolveMagicAnchorMode(kind);
  if (mode === "terrain") return 0;
  if (mode === "caster" || typeof querySurface !== "function") return cy;
  const probeY = Math.max(2.0, cy + 1.5);
  try {
    const res = querySurface(x ?? 0, z ?? 0, probeY);
    const sy = Number(res?.y);
    if (Number.isFinite(sy)) return Math.max(0, sy);
  } catch {}
  return cy;
}

export class MagicEffects {
  constructor(scene, { low = () => false, character = () => null, cpuSkinning = () => false, maxActive = 40, domainExpansion = null, querySurface = null } = {}) {
    Object.assign(this, {
      scene, low, character, cpuSkinning, domainExpansion, querySurface,
      maxActive: Math.max(40, Number(maxActive) || 40),
      active: [],
      procVfx: [],
      _lastProcTime: null,
    });
  }
  _resolveAnchorY(kind, x, z, casterY = 0, opts = null) {
    return resolveMagicAnchorY(kind, x, z, casterY, this.querySurface, opts);
  }
  spawnProcedural(fx, x = 0, y = 0, z = 0) {
    if (!fx?.group || !this.scene) return null;
    if (!this.procVfx) this.procVfx = [];
    while (this.procVfx.length >= 12) {
      const oldest = this.procVfx.shift();
      oldest?.group?.parent?.remove?.(oldest.group);
      oldest?.dispose?.();
    }
    fx.group.position.set(x, y, z);
    this.scene.add(fx.group);
    this.procVfx.push(fx);
    return fx;
  }
  spawnAnimeAwsArt(artIdOrKey, origin, opts = {}) {
    if (typeof createAnimeAwsVfx !== "function") return null;
    const desc = Array.isArray(ANIME_AWS_ARTS)
      ? ANIME_AWS_ARTS.find(a => a.id === artIdOrKey || a.effectKey === artIdOrKey)
      : null;
    const key = desc?.effectKey || artIdOrKey;
    const dur = opts.duration ?? desc?.duration ?? 2.2;
    const fx = createAnimeAwsVfx(key, {
      color: opts.color ?? desc?.color ?? 0xff9900,
      radius: opts.radius ?? desc?.radius ?? 6,
      duration: dur,
      THREE,
    });
    if (!fx) return null;
    fx.kind = desc?.id || artIdOrKey;
    fx.age = 0;
    fx.duration = dur;
    const ox = origin?.x ?? 0;
    const oz = origin?.z ?? 0;
    const originY = this._resolveAnchorY(fx.kind, ox, oz, Number(origin?.y) || 0, {
      radius: opts.radius ?? desc?.radius ?? 14,
      dx: opts.dx,
      dy: opts.dy,
      dz: opts.dz,
    });
    fx.from = origin ? { x: ox, y: originY, z: oz } : { x: 0, y: 0, z: 0 };
    if (opts.dx !== undefined || opts.dz !== undefined || opts.dy !== undefined) {
      fx.source = { dx: opts.dx || 0, dy: opts.dy || 0, dz: opts.dz || 0 };
    } else if (opts.yaw !== undefined) {
      fx.source = { dx: Math.sin(opts.yaw), dy: opts.dy || 0, dz: Math.cos(opts.yaw) };
    }
    if (fx.group?.rotation && (opts.yaw !== undefined || opts.dx !== undefined || opts.dz !== undefined || opts.dy !== undefined)) {
      applyAimRotation(fx.group, opts.dx, opts.dy, opts.dz, opts.yaw);
    }
    return this.spawnProcedural(fx, ox, opts.y ?? (originY + 0.2), oz);
  }
  _resolveCharacter(targetOrEffect) {
    const ch = targetOrEffect?.character;
    if (typeof ch === "function") return ch();
    if (ch) return ch;
    return this.character();
  }
  spawnAvatarFormation(origin, forward, opts = {}) {
    const ownerId = opts?.ownerId || "local";
    const character = opts?.character || null;
    for (const effect of [...this.active]) {
      if ((effect.kind === "avatar" || effect.kind === "titan") && (effect.ownerId || "local") === ownerId) {
        this.remove(effect);
      }
    }
    const angle = Math.atan2(forward.x, forward.z);
    for (let i = 0; i < 4; i++) {
      const heading = angle + i * Math.PI / 2;
      const dx = Math.sin(heading), dz = Math.cos(heading);
      const ax = origin.x + dx * 12, az = origin.z + dz * 12;
      const ay = this._resolveAnchorY("avatar", ax, az, Number(origin?.y) || 0);
      this.spawn("avatar", { x: ax, y: ay, z: az, dx, dz },
        { color: SPELLS.storm.color, duration: 6, ownerId, character }, 1);
    }
  }
  spawnRumblingFormation(origin, forward, opts = {}) {
    const ownerId = opts?.ownerId || "local";
    const character = opts?.character || null;
    for (const effect of [...this.active]) {
      if ((effect.kind === "avatar" || effect.kind === "titan") && (effect.ownerId || "local") === ownerId) {
        this.remove(effect);
      }
    }
    const boundary = this.active.find(
      effect => effect.kind === "release-boundary" && (effect.ownerId || "local") === ownerId,
    );
    if (boundary) {
      boundary.rumbling = true;
      boundary.material?.color?.setHex?.(0xff3b1f);
      boundary.object.traverse(item => {
        if (item.userData?.destroyPillar !== undefined)
          item.material?.color?.setHex?.(item.userData.destroyPillar % 2 ? 0xff4500 : 0xfed7aa);
      });
    }
    const angle = Math.atan2(forward.x, forward.z);
    const originY = this._resolveAnchorY("titan", origin.x, origin.z, Number(origin?.y) || 0);
    const reduced = this.low();
    const ranks = reduced
      ? [{ count: 8, startDist: 14, angleOffset: 0 }]
      : [
          { count: 8, startDist: 12, angleOffset: 0 },
          { count: 8, startDist: 30, angleOffset: Math.PI / 8 },
        ];
    let idx = 0;
    for (const rank of ranks) {
      for (let i = 0; i < rank.count; i++, idx++) {
        const heading = angle + rank.angleOffset + (i * Math.PI * 2) / rank.count;
        const dx = Math.sin(heading), dz = Math.cos(heading);
        const startDist = rank.startDist;
        const stompPhase = idx * 0.65;
        this.spawn(
          "titan",
          {
            x: origin.x + dx * startDist,
            y: originY,
            z: origin.z + dz * startDist,
            originX: origin.x,
            originY,
            originZ: origin.z,
            dx,
            dz,
            startDist,
            stompPhase,
          },
          { color: idx % 2 === 0 ? 0xdc2626 : 0xea580c, range: 128, duration: 6, ownerId, character },
          1,
        );
      }
    }
  }
  spawn(kind, from, to, level = 1) {
    if (typeof ANIME_AWS_ARTS !== "undefined" && Array.isArray(ANIME_AWS_ARTS) && ANIME_AWS_ARTS.some(a => a.id === kind)) {
      const dx = to?.dx ?? from?.dx;
      const dy = to?.dy ?? from?.dy ?? 0;
      const dz = to?.dz ?? from?.dz;
      const yaw = dx !== undefined || dz !== undefined
        ? Math.atan2(dx || 0, dz || 0)
        : undefined;
      return this.spawnAnimeAwsArt(kind, from, {
        color: to?.color,
        radius: to?.range,
        duration: to?.duration,
        dx,
        dy,
        dz,
        yaw,
      });
    }
    const ownerId = to?.ownerId || "local";
    if (!this.low() && typeof createThunderStrikeFx === "function" && (kind === "lightning" || kind === "bolt")) {
      try {
        const tx = to?.x ?? from?.x ?? 0;
        const tz = to?.z ?? from?.z ?? 0;
        const rawToY = Number(to?.y);
        const ty = (to?.flying || to?.id) && Number.isFinite(rawToY)
          ? Math.max(0, rawToY)
          : this._resolveAnchorY(kind, tx, tz, Number(to?.y ?? from?.y) || 0);
        const r = Math.max(3, Math.min(8, Number(to?.range) || 4));
        this.spawnProcedural(createThunderStrikeFx({ color: to?.color || SPELLS.lightning.color, radius: r, height: 22, THREE }), tx, ty, tz);
      } catch {}
    } else if (!this.low() && typeof createPrismParryFx === "function" && (kind === "ward" || kind === "storm")) {
      try {
        const wx = from?.x ?? to?.x ?? 0;
        const wy = Number(from?.y ?? to?.y) || 0;
        const wz = from?.z ?? to?.z ?? 0;
        const r = Math.max(2, Math.min(6, (Number(to?.range) || 5) * 0.55));
        this.spawnProcedural(createPrismParryFx({ color: to?.color || SPELLS.storm.color, radius: r, THREE }), wx, wy + 1.5, wz);
      } catch {}
    }
    if (kind === "avatar" || kind === "titan") {
      const giants = this.active.filter(
        effect => (effect.kind === "avatar" || effect.kind === "titan") && (effect.ownerId || "local") === ownerId,
      );
      const maxGiants = kind === "titan" ? 16 : 4;
      if (giants.length >= maxGiants) this.remove(giants[0]);
    }
    const color = to?.color || ({ domain: SPELLS.frost.color, ward: SPELLS.storm.color,
      anchor: SPELLS.shockwave.color, recall: SPELLS.shockwave.color,
      clone: SPELLS.fireball.color, "susanoo-mecha": 0x38bdf8 })[kind] || SPELLS.lightning.color;
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7,
      side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
    const object = new THREE.Group(), radius = to?.range || 4;
    const reduced = this.low(), segments = reduced ? 16 : 40;
    const ownedGeometries = [];
    const mesh = (geometry, x = 0, y = 0, z = 0) => {
      ownedGeometries.push(geometry);
      const item = new THREE.Mesh(geometry, material);
      item.position.set(x, y, z);
      object.add(item);
      return item;
    };
    const ring = size => {
      const item = mesh(new THREE.RingGeometry(size * 0.94, size, segments), 0, 0.2, 0);
      item.rotation.x = -Math.PI / 2;
      return item;
    };
    const comboHalfWidth = (id, fallback) =>
      to?.halfWidth || (typeof COMBO_COVERAGE !== "undefined" ? COMBO_COVERAGE[id]?.halfWidth : 0) || fallback;
    const corridorGuide = (halfW, len, laneColor, edgeColor, startZ = 0, baseOpacity = 0.18, railOpacity = 0.72, tagKey = null) => {
      const laneMat = new THREE.MeshBasicMaterial({ color: laneColor, transparent: true,
        opacity: baseOpacity, depthWrite: false, fog: false, toneMapped: false });
      const railMat = new THREE.MeshBasicMaterial({ color: edgeColor, transparent: true,
        opacity: railOpacity, depthWrite: false, fog: false, toneMapped: false });
      const lane = mesh(new THREE.BoxGeometry(halfW * 2, 0.12, len), 0, 0.16, startZ + len / 2);
      lane.material = laneMat;
      if (tagKey) lane.userData = { [tagKey]: baseOpacity };
      for (const side of [-1, 1]) {
        const rail = mesh(new THREE.BoxGeometry(0.45, 0.22, len), side * halfW, 0.22, startZ + len / 2);
        rail.material = railMat;
        if (tagKey) rail.userData = { [tagKey]: railOpacity };
      }
    };
    let duration = to?.duration || (kind === "lightning" ? 1.2 : kind === "recall" ? 1.45 : 0.8), mixer, model, attack, blade, staticMaterial = null;
    const skins = [];
    const hasDomainRenderer = Boolean(
      this.domainExpansion?.isSupportedKind?.(kind) &&
      typeof this.domainExpansion.spawn === "function",
    );
    if (hasDomainRenderer) {
      const domY = this._resolveAnchorY(kind, from.x, from.z, Number(from?.y) || 0, { radius, dx: from.dx ?? to?.dx, dz: from.dz ?? to?.dz });
      this.domainExpansion.spawn(kind, {
        x: from.x,
        y: domY,
        z: from.z,
        dx: from.dx ?? to?.dx,
        dz: from.dz ?? to?.dz,
      }, {
        ...to,
        range: radius,
        duration: kind === "domain" ? (to?.duration || 6) : kind === "infinite-void" ? (to?.duration || 4.8) : (to?.duration || 4.6),
        ownerId,
      });
    }
    if (kind === "release-boundary") {
      ring(radius);
      ring(radius * 0.68);
      ring(radius * 0.36);
      material.opacity = 0.72;
      if (typeof createTectonicFissureMaterial === "function" && typeof THREE.CircleGeometry === "function") {
        const fissureFloor = mesh(new THREE.CircleGeometry(radius * 0.98, segments), 0, 0.22, 0);
        fissureFloor.rotation.x = -Math.PI / 2;
        fissureFloor.material = createTectonicFissureMaterial(THREE, { magmaColor: 0xff7b24, basaltColor: 0x1a0d0a });
        fissureFloor.renderOrder = 6;
        fissureFloor.userData = { tectonicFloor: true };
      }
      const fissureCount = reduced ? 4 : 8;
      for (let i = 0; i < fissureCount; i++) {
        const fissure = mesh(new THREE.BoxGeometry(1.8, 0.45, radius * 1.94), 0, 0.35, 0);
        fissure.rotation.y = i * Math.PI / fissureCount;
        fissure.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffb454 : 0xff5436,
          transparent: true, opacity: 0.82, depthWrite: false, fog: false, toneMapped: false });
      }
      const pillarCount = reduced ? 12 : 24;
      const pillarColors = [0xffd166, 0x38bdf8, 0xff477e];
      for (let i = 0; i < pillarCount; i++) {
        const a = i * Math.PI * 2 / pillarCount;
        const rRatio = [0.26, 0.56, 0.86][i % 3];
        const px = Math.cos(a) * radius * rRatio, pz = Math.sin(a) * radius * rRatio;
        const pillar = mesh(new THREE.BoxGeometry(3.4, 52, 3.4), px, 26, pz);
        pillar.material = new THREE.MeshBasicMaterial({ color: pillarColors[i % 3],
          transparent: true, opacity: 0.88, depthWrite: false, fog: false, toneMapped: false });
        pillar.userData = { destroyPillar: i, rRatio };
        const spire = mesh(i % 2 ? new THREE.OctahedronGeometry(4.4) : new THREE.BoxGeometry(4.2, 14, 4.2),
          Math.cos(a + 0.14) * radius * (rRatio + 0.06), 1.5, Math.sin(a + 0.14) * radius * (rRatio + 0.06));
        spire.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0x3d281c : 0xea580c,
          transparent: true, opacity: 0.95, depthWrite: true, fog: false, toneMapped: false });
        spire.userData = { destroyDebris: i, rRatio };
      }
      const ribCount = reduced ? 4 : 6;
      for (let i = 0; i < ribCount; i++) {
        const rib = mesh(new THREE.RingGeometry(18 + i * 1.4, 20.4 + i * 1.4, segments, 1, 0, Math.PI), 0, 2, (i - (ribCount - 1) / 2) * 6.5);
        rib.material = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true,
          opacity: 0.94, side: THREE.DoubleSide, depthWrite: true, fog: false, toneMapped: false });
        rib.scale?.setScalar?.(0.001);
        rib.userData = { founderBone: i + 1 };
      }
      const spine = mesh(new THREE.BoxGeometry(2.8, 2.8, 38), 0, 22, 0);
      spine.material = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true,
        opacity: 0.95, depthWrite: true, fog: false, toneMapped: false });
      spine.scale?.setScalar?.(0.001);
      spine.userData = { founderBone: 99 };
    } else if (kind === "release-wave") {
      const slash = mesh(new THREE.RingGeometry(0.88, 1, segments, 1, -Math.PI / 4, Math.PI / 2 - 0.04), 0, 0.02, 0);
      slash.rotation.x = -Math.PI / 2;
      slash.rotation.z = Math.PI / 2 - to.heading;
      const upperSlash = mesh(new THREE.RingGeometry(0.91, 0.99, segments, 1, -Math.PI / 4, Math.PI / 2 - 0.04), 0, 0.08, 0);
      upperSlash.rotation.x = -Math.PI / 2;
      upperSlash.rotation.z = Math.PI / 2 - to.heading;
      upperSlash.material = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true,
        opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      const spikeCount = reduced ? 4 : 8;
      for (let i = 0; i < spikeCount; i++) {
        const arc = (to.heading || 0) - Math.PI / 4 + (i + 0.5) * (Math.PI / 2) / spikeCount;
        const r = 0.94;
        const spike = mesh(i % 2 ? new THREE.OctahedronGeometry(0.045) : new THREE.BoxGeometry(0.038, 0.14, 0.038),
          Math.sin(arc) * r, 0.06, Math.cos(arc) * r);
        spike.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff5436 : 0x3d281c,
          transparent: true, opacity: 0.92, depthWrite: true, fog: false, toneMapped: false });
        spike.userData = { waveSpike: i };
      }
    } else if (kind === "lightning") {
      const fromY = Number(from?.y) || 0;
      const toY = Number(to?.y) || 0;
      const points = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        points.push(new THREE.Vector3((to.x - from.x) * t + (i && i < 20 ? Math.sin(i * 19) * 1.15 : 0),
          3 + (toY - fromY) * t, (to.z - from.z) * t));
      }
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), reduced ? 20 : 56, 0.45, 6, false));
      const core = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), reduced ? 20 : 56, 0.16, 6, false));
      core.material = new THREE.MeshBasicMaterial({ color: 0xfff3d1, transparent: true,
        opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
      if (typeof buildBlackFlashGeometry === "function" && typeof createBlackFlashMaterial === "function") {
        const tx = to.x - from.x, ty = 2.6 + (toY - fromY), tz = to.z - from.z;
        const bfGeo = buildBlackFlashGeometry(THREE);
        if (bfGeo) {
          const bf = mesh(bfGeo, tx, ty, tz);
          bf.scale?.setScalar?.(reduced ? 3.2 : 4.4);
          bf.material = createBlackFlashMaterial(THREE, {
            coreColor: 0x050208, edgeColor: 0x38bdf8, flareColor: 0xfef08a,
          });
          bf.renderOrder = 12;
          bf.userData = { blackFlashBolts: true };
        }
        if (typeof createShockwaveRingMaterial === "function") {
          const bfRing = mesh(new THREE.RingGeometry(0.68, 1.18, segments), tx, 0.32 + (toY - fromY), tz);
          bfRing.rotation.x = -Math.PI / 2;
          bfRing.material = createShockwaveRingMaterial(THREE, { color: 0x38bdf8 });
          bfRing.scale?.setScalar?.(4.8);
          bfRing.renderOrder = 11;
          bfRing.userData = { blackFlashRing: true };
        }
      }
    } else if (kind === "domain" || kind === "ward") {
      if (kind === "domain" && hasDomainRenderer) {
        // Full Shibuya Rumble S3 Eclipse Domain Expansion renders sky, mirror floor, barrier & monoliths
        const r = ring(radius);
        r.visible = false;
      } else {
        ring(radius);
        const hasHexDome = kind === "ward" && typeof createHexBarrierDomeMaterial === "function";
        const dome = mesh(new THREE.SphereGeometry(radius, segments, reduced ? 10 : 20,
          0, Math.PI * 2, 0, Math.PI / 2));
        if (hasHexDome) {
          dome.material = createHexBarrierDomeMaterial(THREE, { hexColor: color, rimColor: 0x38bdf8 });
          dome.renderOrder = 9;
          dome.userData = { shaderDome: true };
        } else {
          dome.material = material.clone();
          dome.material.wireframe = true;
          dome.material.opacity = 0.18;
        }
        const count = reduced ? 6 : 16;
        for (let i = 0; i < count; i++) {
          const angle = i * Math.PI * 2 / count;
          const item = mesh(kind === "domain" ? new THREE.BoxGeometry(1, 1, 1) :
            new THREE.BoxGeometry(0.3, 5, 1.8), Math.cos(angle) * radius * 0.85,
          kind === "domain" ? 2 + i % 4 * 2 : 3, Math.sin(angle) * radius * 0.85);
          item.rotation.y = -angle;
        }
      }
    } else if (kind === "clone" || kind === "avatar" || kind === "titan") {
      const controller = this._resolveCharacter(to);
      if (!controller?._target) { material.dispose(); return; }
      const scaleMultiplier = kind === "titan" ? 7.5 : kind === "avatar" ? 6 : 1.85;
      if (kind === "clone") material.opacity = 0.90;
      const cloned = this._cloneHeroModel(controller, material, { scaleMultiplier, clipKind: kind });
      model = cloned.model;
      mixer = cloned.mixer;
      attack = cloned.attack;
      staticMaterial = cloned.staticMaterial;
      skins.push(...cloned.skins);
      object.add(model);
      duration = kind === "avatar" || kind === "titan" ? 6 : 3.2;
      if (kind === "clone") {
        const yaw = Math.atan2(from.dx, from.dz);
        model.rotation.set(0, yaw, 0);
        const hasShadowPool = typeof createShadowPoolMaterial === "function";
        const auraRing = mesh(
          hasShadowPool ? new THREE.CircleGeometry(2.6, segments) : new THREE.RingGeometry(1.6, 2.35, segments),
          0, 0.18, 0,
        );
        auraRing.rotation.x = -Math.PI / 2;
        auraRing.material = hasShadowPool
          ? createShadowPoolMaterial(THREE, { edgeColor: 0xff9900 })
          : new THREE.MeshBasicMaterial({
              color: 0xffd166, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
              depthWrite: false, fog: false, toneMapped: false,
            });
        auraRing.userData = { cloneRing: true, shaderTime: hasShadowPool };
        const scaleBeam = mesh(new THREE.BoxGeometry(1.1, 14, 1.1), 0, 7, 0);
        scaleBeam.material = new THREE.MeshBasicMaterial({
          color: 0xff9900, transparent: true, opacity: 0.72,
          depthWrite: false, fog: false, toneMapped: false,
        });
        scaleBeam.userData = { clonePillar: true };
        const slashArc = mesh(new THREE.RingGeometry(2.1, 3.6, segments, 1, -Math.PI * 0.42, Math.PI * 0.84), 0, 2.2, 0);
        slashArc.rotation.x = -Math.PI / 2;
        slashArc.rotation.z = yaw - Math.PI / 2;
        slashArc.material = new THREE.MeshBasicMaterial({
          color: 0xffe066, transparent: true, opacity: 0.0, side: THREE.DoubleSide,
          depthWrite: false, fog: false, toneMapped: false,
        });
        slashArc.userData = { cloneSlash: true, yaw };
        if (!reduced) {
          for (let i = 0; i < 2; i++) {
            const side = i === 0 ? -1.1 : 1.1;
            const trail = mesh(new THREE.BoxGeometry(0.28, 0.45, 5.2),
              Math.cos(yaw) * side - Math.sin(yaw) * 2.8,
              1.6 + i * 0.6,
              -Math.sin(yaw) * side - Math.cos(yaw) * 2.8);
            trail.rotation.y = yaw;
            trail.material = new THREE.MeshBasicMaterial({
              color: i === 0 ? 0xff5400 : 0xffd166, transparent: true, opacity: 0.78,
              depthWrite: false, fog: false, toneMapped: false,
            });
            trail.userData = { cloneTrail: i + 1 };
          }
        }
      } else {
        const bounds = this._measureHeroBounds(model, kind === "titan"
          ? { minY: 0, maxY: 45, width: 16, height: 45, depth: 10, maxZ: 5 }
          : { minY: 0, maxY: 36, width: 14, height: 36, depth: 8, maxZ: 4.5 });
        object.rotation.y = Math.atan2(from.dx, from.dz);
        const minH = kind === "titan" ? 12 : 10, minW = kind === "titan" ? 10 : 8, minD = kind === "titan" ? 8 : 6;
        const h = Math.max(bounds.height, minH), w = Math.max(bounds.width, minW), d = Math.max(bounds.depth, minD);
        const baseY = bounds.minY;
        if (kind === "avatar") {
          const armor = mesh(
            new THREE.BoxGeometry(Math.max(w * 1.10, h * 0.42), Math.max(h * 0.56, 8), Math.max(d * 1.10, h * 0.25)),
            0, baseY + h * 0.56, 0);
          armor.material = new THREE.MeshBasicMaterial({ color: SPELLS.storm.color, wireframe: true,
            transparent: true, opacity: 0.4, depthWrite: false });
          const core = mesh(new THREE.OctahedronGeometry(Math.max(h * 0.062, 1.4)),
            0, baseY + h * 0.56, Math.max(bounds.maxZ * 0.92, d * 0.55));
          core.material = new THREE.MeshBasicMaterial({ color: SPELLS.frost.color, transparent: true,
            opacity: 0.9, depthWrite: false });
          blade = mesh(
            new THREE.BoxGeometry(Math.max(h * 0.025, 0.65), Math.max(h * 0.62, 12), Math.max(h * 0.058, 1.5)),
            Math.max(w * 0.58, h * 0.33), baseY + h * 0.54, 0);
          blade.material = new THREE.MeshBasicMaterial({ color: 0xffb454, transparent: true,
            opacity: 0.7, depthWrite: false });
        } else if (kind === "titan") {
          const skull = mesh(new THREE.OctahedronGeometry(Math.max(h * 0.072, 1.8)),
            0, baseY + h * 0.80, Math.max(bounds.maxZ * 0.72, d * 0.42));
          skull.material = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true,
            opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
          const steamRadius = Math.max(h * 0.092, 2.4);
          const steamRise = Math.max(h * 0.22, 5);
          for (let i = 0; i < 3; i++) {
            const steamY = baseY + h * (0.40 + i * 0.11);
            const steam = mesh(new THREE.SphereGeometry(steamRadius, 10, 8),
              (i - 1) * Math.max(w * 0.30, 4.5), steamY, -Math.max(d * 0.25, 2));
            steam.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffedd5 : 0xfed7aa,
              transparent: true, opacity: 0.55, depthWrite: false, fog: false, toneMapped: false });
            steam.userData = { titanSteam: i + 1, baseY: steamY, steamRise };
          }
          const ringOuter = Math.max(w * 0.52, 9.2);
          const stompRing = mesh(new THREE.RingGeometry(ringOuter * 0.70, ringOuter, segments), 0, 0.35, 0);
          stompRing.rotation.x = -Math.PI / 2;
          stompRing.material = new THREE.MeshBasicMaterial({ color: 0xff5436, transparent: true,
            opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
          stompRing.userData = { titanStep: true };
        }
      }
    } else if (kind === "blade-barrage") {
      applyAimRotation(object, to?.dx ?? from?.dx ?? 0, to?.dy ?? from?.dy ?? 0, to?.dz ?? from?.dz ?? 1);
      const halfW = comboHalfWidth("blade-barrage", 14);
      corridorGuide(halfW, radius, 0xffb400, 0xffe082, 0);
      const hasGatePortal = typeof createGatePortalMaterial === "function";
      const count = reduced ? 8 : 18;
      for (let i = 0; i < count; i++) {
        const arc = (i / Math.max(1, count - 1) - 0.5) * Math.PI * 0.9;
        const x = Math.sin(arc) * (halfW - 1), y = 5 + Math.cos(arc) * 8 + (i % 3) * 1.5, z = -3 - (i % 3) * 1.5;
        const portal = mesh(
          hasGatePortal ? new THREE.CircleGeometry(1.85, segments) : new THREE.RingGeometry(1.1, 1.45, segments),
          x, y, z,
        );
        portal.material = hasGatePortal
          ? createGatePortalMaterial(THREE, { primaryColor: 0xf59e0b, rimColor: 0xfff3b0 })
          : new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true,
              opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
        portal.userData = { gatePortal: true, shaderTime: hasGatePortal };
        const sword = mesh(new THREE.BoxGeometry(0.32, 0.32, 5.2), x, y, z + 1);
        sword.material = new THREE.MeshBasicMaterial({ color: 0xfff5c0, transparent: true,
          opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
        sword.userData = { sword: true, baseZ: z + 1, delay: (i % 6) * 0.2, speed: 34 + (i % 4) * 5 };
        mesh(new THREE.OctahedronGeometry(0.6), x, y, z - 0.4);
      }
    } else if (kind === "singularity") {
      applyAimRotation(object, to?.dx ?? from?.dx ?? 0, to?.dy ?? from?.dy ?? 0, to?.dz ?? from?.dz ?? 1);
      const halfW = comboHalfWidth("singularity", 11);
      corridorGuide(halfW, radius, 0x9333ea, 0xe879f9, 0);
      const hasConvShader = typeof createConvergenceOrbMaterial === "function";

      // Phase 1: Lapse Blue & Reversal Red volumetric plasma orbs + anamorphic flares
      const blue = mesh(new THREE.SphereGeometry(hasConvShader ? 4.4 : 2.6, 22, 16), -8, 6.8, 5.5);
      blue.material = hasConvShader
        ? createConvergenceOrbMaterial(THREE, { variant: "blue", lowQuality: reduced })
        : new THREE.MeshBasicMaterial({ color: 0x00d2ff, transparent: true,
            opacity: 0.92, depthWrite: false, fog: false, toneMapped: false });
      blue.renderOrder = 10;
      blue.userData = { orb: 1 };

      const red = mesh(new THREE.SphereGeometry(hasConvShader ? 4.4 : 2.6, 22, 16), 8, 6.8, 5.5);
      red.material = hasConvShader
        ? createConvergenceOrbMaterial(THREE, { variant: "red", lowQuality: reduced })
        : new THREE.MeshBasicMaterial({ color: 0xff2a6d, transparent: true,
            opacity: 0.92, depthWrite: false, fog: false, toneMapped: false });
      red.renderOrder = 10;
      red.userData = { orb: -1 };

      if (hasConvShader && typeof createAnamorphicFlareMaterial === "function") {
        const blueFlare = mesh(new THREE.PlaneGeometry(2, 2), -8, 6.8, 5.5);
        blueFlare.material = createAnamorphicFlareMaterial(THREE, { color: 0x0898ff, radius: 9.5, rays: 0.72 });
        blueFlare.renderOrder = 12;
        blueFlare.userData = { orbFlare: 1 };

        const redFlare = mesh(new THREE.PlaneGeometry(2, 2), 8, 6.8, 5.5);
        redFlare.material = createAnamorphicFlareMaterial(THREE, { color: 0xff1236, radius: 9.5, rays: 0.72 });
        redFlare.renderOrder = 12;
        redFlare.userData = { orbFlare: -1 };
      }

      // Phase 2 & 3: Fused Hollow Purple volumetric sphere + anamorphic flare + shockwave ring + turbulent beam trail
      const core = mesh(new THREE.SphereGeometry(hasConvShader ? 8.2 : 6.8, 26, 18), 0, 6.8, 5.5);
      core.material = hasConvShader
        ? createConvergenceOrbMaterial(THREE, { variant: "purple", lowQuality: reduced })
        : new THREE.MeshBasicMaterial({ color: 0xb537f2, transparent: true,
            opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
      core.renderOrder = 11;
      core.userData = { core: true };

      if (hasConvShader) {
        const purpleFlare = mesh(new THREE.PlaneGeometry(2, 2), 0, 6.8, 5.5);
        purpleFlare.material = createAnamorphicFlareMaterial(THREE, { color: 0xd82bff, radius: 14, rays: 0.78 });
        purpleFlare.renderOrder = 13;
        purpleFlare.userData = { purpleFlare: true };

        const purpleShock = mesh(new THREE.RingGeometry(0.68, 1.18, reduced ? 28 : 56), 0, 6.8, 5.5);
        purpleShock.material = createShockwaveRingMaterial(THREE, { color: 0xc23bff });
        purpleShock.renderOrder = 12;
        purpleShock.userData = { purpleShock: true };

        const beamGeo = new THREE.CylinderGeometry(1, 1, 1, reduced ? 16 : 32, 12, true);
        const beam = mesh(beamGeo, 0, 6.8, 5.5);
        beam.rotation.x = Math.PI / 2;
        beam.material = createConvergenceBeamMaterial(THREE, { shadeColor: 0x300478, heatColor: 0xe124ff });
        beam.renderOrder = 9;
        beam.visible = false;
        beam.userData = { purpleBeam: true };
      } else {
        const inner = mesh(new THREE.SphereGeometry(4.2, 18, 14), 0, 6.8, 5);
        inner.material = new THREE.MeshBasicMaterial({ color: 0xffe6ff, transparent: true,
          opacity: 0.98, depthWrite: false, fog: false, toneMapped: false });
        inner.userData = { core: true };
        const shell = mesh(new THREE.SphereGeometry(9.2, 18, 14), 0, 6.8, 5);
        shell.material = new THREE.MeshBasicMaterial({ color: 0xff477e, wireframe: true,
          transparent: true, opacity: 0.72, depthWrite: false, fog: false, toneMapped: false });
        shell.userData = { core: true };
      }

      const wakeCount = reduced ? 4 : 8;
      for (let i = 1; i <= wakeCount; i++) {
        const z = i * radius / wakeCount;
        const wake = mesh(new THREE.RingGeometry(hasConvShader ? 0.68 : 6.5, hasConvShader ? 1.16 : 8.2, segments), 0, 6.8, z);
        if (hasConvShader) {
          wake.scale?.setScalar?.(7.2);
          wake.material = createShockwaveRingMaterial(THREE, { color: i % 2 ? 0xc03aff : 0xff2e88 });
        } else {
          wake.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xd8b4fe : 0xff477e,
            transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
        }
        wake.visible = false;
        wake.userData = { wakeZ: z };
      }
    } else if (kind === "almighty-push") {
      for (let i = 1; i <= 3; i++) ring(radius * i / 3);
      const hasPressure = typeof createPressureDomeMaterial === "function";
      const coreSphere = mesh(new THREE.SphereGeometry(2.8, reduced ? 10 : 18, reduced ? 8 : 14), 0, 3.2, 0);
      coreSphere.material = new THREE.MeshBasicMaterial({ color: 0xfff0d4, transparent: true,
        opacity: 0.92, depthWrite: false, fog: false, toneMapped: false });
      coreSphere.userData = { pushOrigin: true };
      const innerSphere = mesh(new THREE.SphereGeometry(radius * 0.72, segments, reduced ? 10 : 18), 0, 3.2, 0);
      innerSphere.material = hasPressure
        ? createPressureDomeMaterial(THREE, { innerColor: 0x7c3aed, rimColor: 0xf3e8ff })
        : new THREE.MeshBasicMaterial({ color: 0xb794f4, transparent: true,
            opacity: 0.26, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      innerSphere.renderOrder = 10;
      innerSphere.userData = { pushDome: 0.85, shaderDome: hasPressure };
      const dome = mesh(new THREE.SphereGeometry(radius, segments, reduced ? 12 : 20), 0, 3.2, 0);
      dome.material = hasPressure
        ? createPressureDomeMaterial(THREE, { innerColor: 0x4c1d95, rimColor: 0x38bdf8 })
        : new THREE.MeshBasicMaterial({ color: 0xe9d5ff, wireframe: true,
            transparent: true, opacity: 0.48, depthWrite: false, fog: false, toneMapped: false });
      dome.renderOrder = 11;
      dome.userData = { pushDome: 1, shaderDome: hasPressure };
      if (typeof createShockwaveRingMaterial === "function") {
        const pushRing = mesh(new THREE.RingGeometry(0.68, 1.18, segments), 0, 0.35, 0);
        pushRing.rotation.x = -Math.PI / 2;
        pushRing.material = createShockwaveRingMaterial(THREE, { color: 0xa855f7 });
        pushRing.scale?.setScalar?.(radius * 0.85);
        pushRing.renderOrder = 12;
        pushRing.userData = { pushShock: true };
      }
      const count = reduced ? 8 : 16;
      for (let i = 0; i < count; i++) {
        const a = i * Math.PI * 2 / count;
        const pitch = ((i % 3) - 1) * 0.32;
        const spike = mesh(new THREE.BoxGeometry(0.45, 0.9, 5.2), Math.cos(a) * 2, 3.2, Math.sin(a) * 2);
        spike.rotation.y = a;
        spike.rotation.x = pitch;
        spike.userData = { radial: a, pitch };
      }
    } else if (kind === "omniscience") {
      material.opacity = 0.96;
      material.depthWrite = true;
      for (const existing of this.active) {
        if (existing.kind === "domain" || existing.kind === "ward") {
          existing.object.traverse(item => {
            item.material?.color?.setHex?.(0x07030c);
          });
        }
      }
      ring(radius);
      ring(radius * 0.6);
      const sharingan = mesh(new THREE.RingGeometry(radius * 0.28, radius * 0.34, segments), 0, 0.28, 0);
      sharingan.rotation.x = -Math.PI / 2;
      sharingan.material = new THREE.MeshBasicMaterial({ color: 0xb8001f, transparent: true,
        opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      const eye = mesh(new THREE.SphereGeometry(typeof createConvergenceOrbMaterial === "function" ? 3.8 : 2.4, 20, 14), 0, 13, 0);
      eye.material = typeof createConvergenceOrbMaterial === "function"
        ? createConvergenceOrbMaterial(THREE, { variant: "red", lowQuality: reduced })
        : new THREE.MeshBasicMaterial({ color: 0x050208, transparent: true,
            opacity: 0.98, depthWrite: true, fog: false, toneMapped: false });
      eye.userData = { eye: true };
      const halo = mesh(new THREE.RingGeometry(typeof createShockwaveRingMaterial === "function" ? 0.68 : 2.8, typeof createShockwaveRingMaterial === "function" ? 1.18 : 3.8, segments), 0, 13, 0);
      if (typeof createShockwaveRingMaterial === "function") {
        halo.scale?.setScalar?.(4.8);
        halo.material = createShockwaveRingMaterial(THREE, { color: 0xdc0834 });
      } else {
        halo.material = new THREE.MeshBasicMaterial({ color: 0xb8001f, transparent: true,
          opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      }
      halo.userData = { eyeHalo: true };
      const beam = mesh(new THREE.BoxGeometry(0.55, 0.55, radius), 0, 1.2, radius / 2);
      beam.material = new THREE.MeshBasicMaterial({ color: 0x08030d, transparent: true,
        opacity: 0.95, depthWrite: true, fog: false, toneMapped: false });
      const count = reduced ? 10 : 24;
      for (let i = 0; i < count; i++) {
        const a = i * Math.PI * 2 / count;
        const r = radius * (i % 3 === 0 ? 0.45 : i % 3 === 1 ? 0.72 : 0.9);
        const h = 7.5 + (i % 4) * 2.2;
        const flame = mesh(new THREE.BoxGeometry(1.35, h, 1.35),
          Math.cos(a) * r, h / 2, Math.sin(a) * r);
        flame.rotation.y = a + i * 0.4;
        flame.material = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0x12061a : 0x050208,
          transparent: true, opacity: 0.96, depthWrite: true, fog: false, toneMapped: false });
        flame.userData = { blackFlame: i, baseY: h / 2 };
        const tongue = mesh(new THREE.OctahedronGeometry(1.85),
          Math.cos(a) * r, h * 0.75, Math.sin(a) * r);
        tongue.material = new THREE.MeshBasicMaterial({ color: 0x050208,
          transparent: true, opacity: 0.94, depthWrite: true, fog: false, toneMapped: false });
        tongue.userData = { blackFlame: i + 0.5, baseY: h * 0.75 };
      }
    } else if (kind === "edge-flash") {
      applyAimRotation(object, to?.dx ?? from?.dx ?? 0, to?.dy ?? from?.dy ?? 0, to?.dz ?? from?.dz ?? 1);
      const halfW = comboHalfWidth("edge-flash", 7);
      corridorGuide(halfW, radius, 0xff5500, 0xffd700, 0);
      const pointsA = [], pointsB = [];
      for (let i = 0; i <= 18; i++) {
        const s = i / 18, z = s * radius;
        pointsA.push(new THREE.Vector3(Math.sin(s * Math.PI * 6) * 4.8, 3.2 + Math.cos(s * Math.PI * 6) * 1.8, z));
        pointsB.push(new THREE.Vector3(-Math.sin(s * Math.PI * 6) * 4.8, 3.2 - Math.cos(s * Math.PI * 6) * 1.8, z));
      }
      const flameDragon = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pointsA), reduced ? 18 : 48, 0.72, 6, false));
      flameDragon.material = new THREE.MeshBasicMaterial({ color: 0xff4500, transparent: true,
        opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
      const thunderDragon = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pointsB), reduced ? 18 : 48, 0.44, 6, false));
      thunderDragon.material = new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true,
        opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
      const head = mesh(new THREE.OctahedronGeometry(2.3), 0, 3.5, 4);
      head.material = new THREE.MeshBasicMaterial({ color: 0xfff0b3, transparent: true,
        opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
      head.userData = { dragonHead: true };
      if (typeof buildBlackFlashGeometry === "function" && typeof createBlackFlashMaterial === "function") {
        const bfGeo = buildBlackFlashGeometry(THREE);
        if (bfGeo) {
          const bf = mesh(bfGeo, 0, 3.5, 4);
          bf.scale?.setScalar?.(reduced ? 3.0 : 4.2);
          bf.material = createBlackFlashMaterial(THREE, {
            coreColor: 0x050105, edgeColor: 0xff2244, flareColor: 0xffd700,
          });
          bf.renderOrder = 12;
          bf.userData = { dragonHead: true, blackFlashBolts: true };
        }
      }
      const count = reduced ? 4 : 8;
      for (let i = 1; i <= count; i++) {
        const z = i * radius / count;
        const pillar = mesh(new THREE.BoxGeometry(1.1, 9, 1.1), (i % 2 ? 1 : -1) * 5.5, 4.5, z);
        pillar.userData = { stepPillar: i / count };
      }
    } else if (kind === "titan-meteor") {
      ring(radius);
      ring(radius * 0.5);
      const skyPortal = mesh(new THREE.RingGeometry(radius * 0.42, radius * 0.68, segments), 0, 34, 0);
      skyPortal.rotation.x = -Math.PI / 2;
      skyPortal.material = new THREE.MeshBasicMaterial({ color: 0x3b1d14, transparent: true,
        opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      const hasMolten = typeof createMoltenMeteorMaterial === "function";
      const hasCrater = typeof createMagmaCraterMaterial === "function";
      const meteor = mesh(
        hasMolten ? new THREE.SphereGeometry(8.6, reduced ? 16 : 28, reduced ? 12 : 20) : new THREE.OctahedronGeometry(8.2, reduced ? 0 : 1),
        0, 36, 0,
      );
      meteor.material = hasMolten
        ? createMoltenMeteorMaterial(THREE)
        : new THREE.MeshBasicMaterial({ color: 0x3d281c, transparent: true,
            opacity: 0.98, depthWrite: true, fog: false, toneMapped: false });
      meteor.userData = { meteor: 1, shaderTime: hasMolten };
      if (!hasMolten) {
        const rockMantle = mesh(new THREE.BoxGeometry(10.6, 10.6, 10.6), 0, 36, 0);
        rockMantle.rotation?.set?.(0.6, 0.8, 0.4);
        rockMantle.material = new THREE.MeshBasicMaterial({ color: 0x543828, transparent: true,
          opacity: 0.96, depthWrite: true, fog: false, toneMapped: false });
        rockMantle.userData = { meteor: 1 };
      }
      const crust = mesh(new THREE.OctahedronGeometry(9.2, reduced ? 0 : 1), 0, 36, 0);
      crust.material = new THREE.MeshBasicMaterial({ color: 0xff5500, wireframe: true,
        transparent: true, opacity: hasMolten ? 0.38 : 0.85, depthWrite: false, fog: false, toneMapped: false });
      crust.userData = { meteor: 1 };
      const secondRock = mesh(
        hasMolten ? new THREE.SphereGeometry(6.8, reduced ? 14 : 22, reduced ? 10 : 16) : new THREE.OctahedronGeometry(6.8, reduced ? 0 : 1),
        0, 46, 0,
      );
      secondRock.material = hasMolten
        ? createMoltenMeteorMaterial(THREE)
        : new THREE.MeshBasicMaterial({ color: 0x2e1d14, transparent: true,
            opacity: 0.96, depthWrite: true, fog: false, toneMapped: false });
      secondRock.userData = { meteor: 2, shaderTime: hasMolten };
      if (hasCrater) {
        const crater = mesh(new THREE.CircleGeometry(radius * 0.95, segments), 0, 0.24, 0);
        crater.rotation.x = -Math.PI / 2;
        crater.material = createMagmaCraterMaterial(THREE);
        crater.scale?.setScalar?.(0.001);
        crater.renderOrder = 8;
        crater.userData = { magmaCrater: true };
      }
      if (typeof buildBlackFlashGeometry === "function" && typeof createBlackFlashMaterial === "function") {
        const bfGeo = buildBlackFlashGeometry(THREE);
        if (bfGeo) {
          const bf = mesh(bfGeo, 0, 3.2, 0);
          bf.material = createBlackFlashMaterial(THREE, {
            coreColor: 0x050205, edgeColor: 0xff3b14, flareColor: 0xffe066,
          });
          bf.scale?.setScalar?.(0.001);
          bf.renderOrder = 12;
          bf.userData = { meteorFlash: true };
        }
      }
      const shock = mesh(new THREE.RingGeometry(radius * 0.85, radius, segments), 0, 0.5, 0);
      shock.rotation.x = -Math.PI / 2;
      shock.userData = { impactWave: true };
      const count = reduced ? 5 : 10;
      for (let i = 0; i < count; i++) {
        const a = i * Math.PI * 2 / count;
        const spire = mesh(new THREE.BoxGeometry(2.1, 11, 2.1),
          Math.cos(a) * radius * 0.68, 0.2, Math.sin(a) * radius * 0.68);
        spire.rotation.y = a;
        spire.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0x3d281c : 0xd95b26,
          transparent: true, opacity: 0.95, depthWrite: true, fog: false, toneMapped: false });
        spire.userData = { impactSpire: true };
      }
    } else if (kind === "susanoo-mecha") {
      ring(radius);
      const waveRing = ring(radius);
      waveRing.material = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true,
        opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      waveRing.scale?.setScalar?.(0.001);
      waveRing.userData = { susanooWave: true };
      const controller = this._resolveCharacter(to);
      if (controller?._target && typeof SkeletonUtils?.clone === "function") {
        material.opacity = 0.45;
        const cloned = this._cloneHeroModel(controller, material, { scaleMultiplier: 3.8, clipKind: "susanoo" });
        model = cloned.model;
        mixer = cloned.mixer;
        attack = cloned.attack;
        staticMaterial = cloned.staticMaterial;
        skins.push(...cloned.skins);
        if (staticMaterial) staticMaterial.opacity = 0.45;
        object.add(model);
        const bounds = this._measureHeroBounds(model, { minY: 0, maxY: 22, width: 12, height: 22, depth: 8, maxZ: 4 });
        const h = Math.max(bounds.height, 8), w = Math.max(bounds.width, 6), d = Math.max(bounds.depth, 5);
        const baseY = bounds.minY;
        const armorW = Math.max(w * 1.18, h * 0.46), armorH = Math.max(h * 0.72, 10), armorD = Math.max(d * 1.18, h * 0.30);
        const hasAura = typeof createSpectralAuraMaterial === "function";
        const armor = mesh(
          hasAura ? new THREE.CylinderGeometry(Math.max(armorW, armorD) * 0.56, Math.max(armorW, armorD) * 0.68, armorH * 1.15, reduced ? 14 : 24, 1, true)
                  : new THREE.BoxGeometry(armorW, armorH, armorD),
          0, baseY + armorH * 0.55, 0,
        );
        armor.material = hasAura
          ? createSpectralAuraMaterial(THREE, { coreColor: 0x0284c7, flameColor: 0xbae6fd })
          : new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true,
              transparent: true, opacity: 0.52, depthWrite: false, fog: false, toneMapped: false });
        armor.userData = { susanooAura: hasAura };
        for (let i = 0; i < 4; i++) {
          const innerR = Math.max(w, d) * 0.52 + i * Math.max(w * 0.06, 0.6);
          const rib = mesh(new THREE.RingGeometry(innerR, innerR + Math.max(w * 0.09, 0.9), 6), 0, baseY + h * (0.20 + i * 0.19), 0);
          rib.rotation.x = Math.PI / 2;
        }
        const crest = mesh(new THREE.OctahedronGeometry(Math.max(h * 0.13, 1.8)),
          0, baseY + h * 1.02, Math.max(bounds.maxZ * 0.55, 1.5));
        crest.material = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true,
          opacity: 0.92, depthWrite: false, fog: false, toneMapped: false });
        const bladeLen = Math.max(h * 1.15, 18);
        const bladeThick = Math.max(h * 0.048, 0.85);
        for (const side of [-1, 1]) {
          const katana = mesh(new THREE.BoxGeometry(bladeThick, bladeThick, bladeLen),
            side * Math.max(w * 0.68, 6.5), baseY + h * 0.52, Math.max(d * 0.55, 4.5));
          katana.material = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true,
            opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
          katana.userData = { susanooBlade: side };
        }
      } else {
        const hasAura = typeof createSpectralAuraMaterial === "function";
        const armor = mesh(
          hasAura ? new THREE.CylinderGeometry(7.2, 8.6, 24, reduced ? 14 : 24, 1, true)
                  : new THREE.BoxGeometry(12, 22, 8),
          0, 12, 0,
        );
        armor.material = hasAura
          ? createSpectralAuraMaterial(THREE, { coreColor: 0x0284c7, flameColor: 0xbae6fd })
          : new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true,
              transparent: true, opacity: 0.52, depthWrite: false, fog: false, toneMapped: false });
        armor.userData = { susanooAura: hasAura };
        for (let i = 0; i < 4; i++) {
          const rib = mesh(new THREE.RingGeometry(6.5 + i * 0.8, 7.6 + i * 0.8, 6), 0, 4 + i * 4, 0);
          rib.rotation.x = Math.PI / 2;
        }
        const crest = mesh(new THREE.OctahedronGeometry(3.2), 0, 24, 2);
        crest.material = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true,
          opacity: 0.92, depthWrite: false, fog: false, toneMapped: false });
        for (const side of [-1, 1]) {
          const katana = mesh(new THREE.BoxGeometry(1.1, 1.1, 26), side * 8, 11, 6);
          katana.material = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true,
            opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
          katana.userData = { susanooBlade: side };
        }
      }
    } else if (kind === "malevolent-shrine") {
      for (const existing of this.active) {
        if (existing.kind === "domain" || existing.kind === "ward") {
          existing.object.traverse(item => item.material?.color?.setHex?.(0x1f0408));
        }
      }
      if (hasDomainRenderer) {
        // Full Shibuya Rumble Malevolent Shrine renders obsidian-crimson barrier, blood abyss, lacquer rift floor, rising gate & razor slashes
        const r = ring(radius);
        r.visible = false;
      } else {
        ring(radius);
        for (const side of [-6, 6]) {
          const pillar = mesh(new THREE.BoxGeometry(1.8, 16, 1.8), side, 8, -4);
          pillar.material = new THREE.MeshBasicMaterial({ color: 0x1a0508, transparent: true,
            opacity: 0.96, depthWrite: true, fog: false, toneMapped: false });
        }
        const roof = mesh(new THREE.BoxGeometry(18, 2.2, 3.2), 0, 15.5, -4);
        roof.material = new THREE.MeshBasicMaterial({ color: 0x7f1d1d, transparent: true,
          opacity: 0.96, depthWrite: true, fog: false, toneMapped: false });
        const beam = mesh(new THREE.BoxGeometry(14, 1.4, 2.2), 0, 12, -4);
        beam.material = new THREE.MeshBasicMaterial({ color: 0x1a0508, transparent: true,
          opacity: 0.96, depthWrite: true, fog: false, toneMapped: false });
        const skull = mesh(new THREE.OctahedronGeometry(3.4), 0, 7.5, -3);
        skull.material = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true,
          opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
        const count = reduced ? 10 : 24;
        for (let i = 0; i < count; i++) {
          const a = i * Math.PI * 2 / count;
          const r = radius * (0.30 + (i % 4) * 0.20);
          const slash = mesh(new THREE.BoxGeometry(0.32, 0.32, 14),
            Math.cos(a) * r, 2 + (i % 5) * 2.2, Math.sin(a) * r);
          slash.rotation.y = a + 0.8;
          slash.rotation.z = (i % 3 - 1) * 0.6;
          slash.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffffff : 0xff2a4b,
            transparent: true, opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
          slash.userData = { shrineSlash: i };
        }
      }
    } else if (kind === "planetary-devastation") {
      ring(radius);
      const hasConv = typeof createConvergenceOrbMaterial === "function";
      const core = mesh(new THREE.SphereGeometry(hasConv ? 6.2 : 4.8, 22, 16), 0, 6, 0);
      core.material = hasConv
        ? createConvergenceOrbMaterial(THREE, { variant: "purple", lowQuality: reduced })
        : new THREE.MeshBasicMaterial({ color: 0x050208, transparent: true,
            opacity: 0.98, depthWrite: true, fog: false, toneMapped: false });
      core.userData = { chibakuCore: true };
      const halo = mesh(new THREE.RingGeometry(hasConv ? 0.68 : 5.8, hasConv ? 1.18 : 7.6, segments), 0, 6, 0);
      if (hasConv && typeof createShockwaveRingMaterial === "function") {
        halo.scale?.setScalar?.(8.2);
        halo.material = createShockwaveRingMaterial(THREE, { color: 0xc05cff });
      } else {
        halo.material = new THREE.MeshBasicMaterial({ color: 0xe9d5ff, transparent: true,
          opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      }
      halo.userData = { chibakuCore: true, chibakuHalo: true };
      const hasCrackedRock = typeof createPressureDomeMaterial === "function";
      const planetInner = mesh(new THREE.SphereGeometry(12.6, reduced ? 10 : 18, reduced ? 8 : 14), 0, 6, 0);
      planetInner.material = hasCrackedRock
        ? createPressureDomeMaterial(THREE, { innerColor: 0x3b1e54, rimColor: 0xd8b4fe })
        : new THREE.MeshBasicMaterial({ color: 0x4a3222, transparent: true,
            opacity: 0.97, depthWrite: true, fog: false, toneMapped: false });
      planetInner.userData = { chibakuPlanet: 1, shaderDome: hasCrackedRock };
      const planetCrust = mesh(new THREE.SphereGeometry(14.2, reduced ? 8 : 12, reduced ? 6 : 10), 0, 6, 0);
      planetCrust.material = new THREE.MeshBasicMaterial({ color: 0x2a1a14, wireframe: true,
        transparent: true, opacity: 0.78, depthWrite: false, fog: false, toneMapped: false });
      planetCrust.userData = { chibakuPlanet: 2 };
      const count = reduced ? 10 : 18;
      const rockColors = [0x2a1b2e, 0x3f2920, 0x1e1326];
      for (let i = 0; i < count; i++) {
        const a = i * Math.PI * 2 / count;
        const size = 5.0 + (i % 3) * 1.1;
        const rock = mesh(i % 2 ? new THREE.OctahedronGeometry(size) : new THREE.BoxGeometry(size * 1.15, size, size * 1.05),
          Math.cos(a) * radius * 0.95, 2.5, Math.sin(a) * radius * 0.95);
        rock.rotation?.set?.(i * 0.7, a, i * 0.5);
        rock.material = new THREE.MeshBasicMaterial({ color: rockColors[i % rockColors.length],
          transparent: true, opacity: 0.94, depthWrite: true, fog: false, toneMapped: false });
        rock.userData = { chibakuRock: a, offset: ((i % 5) - 2) * 3.2 };
      }
    } else if (kind === "time-rewind") {
      ring(radius);
      ring(radius * 0.65);
      const hasClock = typeof createClockworkDialMaterial === "function" && typeof THREE.CircleGeometry === "function";
      if (hasClock) {
        const groundDial = mesh(new THREE.CircleGeometry(radius * 0.96, segments), 0, 0.24, 0);
        groundDial.rotation.x = -Math.PI / 2;
        groundDial.material = createClockworkDialMaterial(THREE, { goldColor: 0xfbbf24, inkColor: 0x140d04 });
        groundDial.renderOrder = 8;
        groundDial.userData = { clockDial: true };
        const skyDial = mesh(new THREE.CircleGeometry(radius * 0.64, segments), 0, 14, 0);
        skyDial.rotation.x = -Math.PI / 2;
        skyDial.material = createClockworkDialMaterial(THREE, { goldColor: 0xfef08a, inkColor: 0x1c1206 });
        skyDial.renderOrder = 9;
        skyDial.userData = { clockDial: true };
      } else {
        const skyClock = mesh(new THREE.RingGeometry(radius * 0.72, radius * 0.8, segments), 0, 14, 0);
        skyClock.rotation.x = -Math.PI / 2;
      }
      const handLong = mesh(new THREE.BoxGeometry(0.85, 0.4, radius * 0.85), 0, 0.6, 0);
      handLong.material = new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true,
        opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
      handLong.userData = { clockHand: -8 };
      const handShort = mesh(new THREE.BoxGeometry(1.2, 0.5, radius * 0.55), 0, 0.7, 0);
      handShort.userData = { clockHand: -2.5 };
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const tick = mesh(new THREE.BoxGeometry(0.9, 3.5, 2.2),
          Math.cos(a) * radius * 0.9, 1.75, Math.sin(a) * radius * 0.9);
        tick.rotation.y = -a;
      }
    } else if (kind === "aurora-excalibur") {
      applyAimRotation(object, to?.dx ?? from?.dx ?? 0, to?.dy ?? from?.dy ?? 0, to?.dz ?? from?.dz ?? 1);
      const halfW = comboHalfWidth("aurora-excalibur", 10);
      corridorGuide(halfW, radius, 0x64ffda, 0xfff59d, 2.5, 0.10, 0.45, "excaliburLane");
      const skyBeam = mesh(new THREE.BoxGeometry(4.8, 92, 4.8), 0, 46, 2.5);
      skyBeam.material = new THREE.MeshBasicMaterial({ color: 0xfff9c4, transparent: true,
        opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
      skyBeam.userData = { excaliburSkyBeam: true };

      const skyAura = mesh(new THREE.BoxGeometry(9.6, 92, 9.6), 0, 46, 2.5);
      skyAura.material = new THREE.MeshBasicMaterial({ color: 0x64ffda, transparent: true,
        opacity: 0.55, depthWrite: false, fog: false, toneMapped: false });
      skyAura.userData = { excaliburSkyBeam: true };

      const swordBlade = mesh(new THREE.BoxGeometry(2.2, 46, 1.2), 0, 26.2, 2.5);
      swordBlade.material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true,
        opacity: 0.98, depthWrite: false, fog: false, toneMapped: false });
      swordBlade.userData = { excaliburSword: true, length: 46, hiltY: 3.2, hiltZ: 2.5 };

      const swordAura = mesh(new THREE.BoxGeometry(5.2, 48, 2.4), 0, 26.2, 2.5);
      swordAura.material = new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true,
        opacity: 0.8, depthWrite: false, fog: false, toneMapped: false });
      swordAura.userData = { excaliburSword: true, length: 46, hiltY: 3.2, hiltZ: 2.5 };

      for (let i = 0; i < 4; i++) {
        const ringItem = mesh(new THREE.RingGeometry(3.6 + i * 1.6, 5.0 + i * 1.6, segments), 0, 12 + i * 18, 2.5);
        ringItem.rotation.x = -Math.PI / 2;
        ringItem.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xfff59d : 0x64ffda,
          transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
        ringItem.userData = { excaliburGatherRing: i + 1, baseY: 12 + i * 18 };
      }

      const hasSpiralBeam = typeof createSpiralBeamMaterial === "function";
      const outerBeam = mesh(
        hasSpiralBeam
          ? new THREE.CylinderGeometry(5.6, 5.6, radius, reduced ? 16 : 28, 1, true)
          : new THREE.BoxGeometry(18, 7.5, radius),
        0, 3.8, radius / 2 + 2.5,
      );
      if (hasSpiralBeam) outerBeam.rotation.x = Math.PI / 2;
      outerBeam.material = hasSpiralBeam
        ? createSpiralBeamMaterial(THREE, { coreColor: 0xfff9c4, spiralColor: 0x06d6a0 })
        : new THREE.MeshBasicMaterial({ color: 0x64ffda, transparent: true,
            opacity: 0.82, depthWrite: false, fog: false, toneMapped: false });
      outerBeam.scale?.setScalar?.(0.001);
      outerBeam.userData = { excaliburBeam: true, shaderTime: hasSpiralBeam };

      const innerBeam = mesh(new THREE.BoxGeometry(8.5, 4.5, radius), 0, 3.8, radius / 2 + 2.5);
      innerBeam.material = new THREE.MeshBasicMaterial({ color: 0xfff9c4, transparent: true,
        opacity: 0.96, depthWrite: false, fog: false, toneMapped: false });
      innerBeam.scale?.setScalar?.(0.001);
      innerBeam.userData = { excaliburBeam: true };

      const impactCrest = mesh(new THREE.RingGeometry(5.5, 8.5, segments), 0, 0.4, 6.0);
      impactCrest.rotation.x = -Math.PI / 2;
      impactCrest.material = new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true,
        opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
      impactCrest.scale?.setScalar?.(0.001);
      impactCrest.userData = { excaliburImpact: true };

      const count = reduced ? 5 : 10;
      for (let i = 1; i <= count; i++) {
        const r = mesh(new THREE.RingGeometry(8.2, 10.2, segments), 0, 3.8, i * radius / count);
        r.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffd700 : 0x64ffda, transparent: true,
          opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
        r.scale?.setScalar?.(0.001);
        r.userData = { excaliburSurgeRing: i };
      }
    } else if (kind === "infinite-void") {
      for (const existing of this.active) {
        if (existing.kind === "domain" || existing.kind === "ward") {
          existing.object.traverse(item => item.material?.color?.setHex?.(0x04020a));
        }
      }
      if (hasDomainRenderer) {
        // Full Shibuya Rumble Infinite Void renders obsidian barrier, gravitational-lens black hole sky, mirror floor & starlight
        const r = ring(radius);
        r.visible = false;
      } else {
        ring(radius);
        const voidDome = mesh(new THREE.SphereGeometry(radius, segments, reduced ? 10 : 18, 0, Math.PI * 2, 0, Math.PI / 2));
        voidDome.material = new THREE.MeshBasicMaterial({ color: 0x05020d, transparent: true,
          opacity: 0.88, side: THREE.DoubleSide, depthWrite: true, fog: false, toneMapped: false });
        const horizon = mesh(new THREE.RingGeometry(8, 15, segments), 0, 9, 0);
        horizon.rotation.x = Math.PI / 2.3;
        horizon.material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true,
          opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
        horizon.userData = { voidStar: 0 };
        const count = reduced ? 10 : 24;
        for (let i = 0; i < count; i++) {
          const a = i * Math.PI * 2 / count;
          const r = radius * (0.28 + (i % 4) * 0.16);
          const star = mesh(new THREE.OctahedronGeometry(1.1), Math.cos(a) * r, 3 + (i % 6) * 2.5, Math.sin(a) * r);
          star.material = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffffff : 0x7dd3fc,
            transparent: true, opacity: 0.95, depthWrite: false, fog: false, toneMapped: false });
          star.userData = { voidStar: a, orbitR: r, orbitY: 3 + (i % 6) * 2.5 };
        }
      }
    } else if (kind === "anchor") {
      // 終式・跨區復甦 (Cross-Region Recovery): Emerald-gold sanctuary beacon + expanding cast wave + astrolabe core + rising healing motes
      const sanctR = Math.max(radius, 6.2);
      // 1. Expanding cast shockwave burst (0..0.95s)
      const burstMint = mesh(new THREE.RingGeometry(sanctR * 1.45, sanctR * 2.0, segments), 0, 0.28, 0);
      burstMint.rotation.x = -Math.PI / 2;
      burstMint.material = new THREE.MeshBasicMaterial({
        color: 0x00c88c, transparent: true, opacity: 0.94,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      burstMint.userData = { anchorBurst: 1 };
      const burstGold = mesh(new THREE.RingGeometry(sanctR * 1.9, sanctR * 2.35, segments), 0, 0.34, 0);
      burstGold.rotation.x = -Math.PI / 2;
      burstGold.material = new THREE.MeshBasicMaterial({
        color: 0xff9900, transparent: true, opacity: 0.9,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      burstGold.userData = { anchorBurst: 2 };
      // 2. Persistent concentric sanctuary seal + 4-way cross-region compass bars
      const innerSeal = mesh(new THREE.RingGeometry(sanctR * 0.78, sanctR * 0.94, segments), 0, 0.22, 0);
      innerSeal.rotation.x = -Math.PI / 2;
      innerSeal.material = new THREE.MeshBasicMaterial({
        color: 0x00c88c, transparent: true, opacity: 0.9,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      innerSeal.userData = { anchorSeal: 1 };
      const outerSeal = mesh(new THREE.RingGeometry(sanctR * 1.12, sanctR * 1.28, segments), 0, 0.2, 0);
      outerSeal.rotation.x = -Math.PI / 2;
      outerSeal.material = new THREE.MeshBasicMaterial({
        color: 0xff9900, transparent: true, opacity: 0.88,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      outerSeal.userData = { anchorSeal: -1 };
      for (let i = 0; i < 4; i++) {
        const bar = mesh(new THREE.BoxGeometry(0.36, 0.14, sanctR * 2.34), 0, 0.21, 0);
        bar.rotation.y = i * Math.PI / 4;
        bar.material = new THREE.MeshBasicMaterial({
          color: i % 2 ? 0xff9900 : 0x00b884, transparent: true, opacity: 0.74,
          depthWrite: false, fog: false, toneMapped: false,
        });
        bar.userData = { anchorSeal: 1 };
      }
      // 3. Translucent skyward recovery light pillar + golden core shaft
      const beamOuter = mesh(new THREE.BoxGeometry(2.3, 28, 2.3), 0, 14, 0);
      beamOuter.material = new THREE.MeshBasicMaterial({
        color: 0x00d49a, transparent: true, opacity: 0.56,
        depthWrite: false, fog: false, toneMapped: false,
      });
      beamOuter.userData = { anchorBeam: 1 };
      const beamInner = mesh(new THREE.BoxGeometry(0.9, 30, 0.9), 0, 15, 0);
      beamInner.material = new THREE.MeshBasicMaterial({
        color: 0xffd166, transparent: true, opacity: 0.86,
        depthWrite: false, fog: false, toneMapped: false,
      });
      beamInner.userData = { anchorBeam: 2 };
      // 4. Elevated Cross-Region Astrolabe Core + dual tilted counter-rotating orbital rings
      const core = mesh(new THREE.OctahedronGeometry(1.65), 0, 4.8, 0);
      core.material = new THREE.MeshBasicMaterial({
        color: 0x7dffd0, transparent: true, opacity: 0.96,
        depthWrite: false, fog: false, toneMapped: false,
      });
      core.userData = { anchorCore: true };
      for (const dir of [-1, 1]) {
        const orbit = mesh(new THREE.RingGeometry(2.55, 3.08, segments), 0, 4.8, 0);
        orbit.rotation.x = dir > 0 ? 1.05 : -1.05;
        orbit.rotation.z = dir > 0 ? 0.45 : -0.45;
        orbit.material = new THREE.MeshBasicMaterial({
          color: dir > 0 ? 0xff9900 : 0x00c88c, transparent: true, opacity: 0.94,
          side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
        });
        orbit.userData = { anchorOrbit: dir };
      }
      // 5. Floating perimeter sanctuary obelisks
      const pylonCount = reduced ? 4 : 6;
      for (let i = 0; i < pylonCount; i++) {
        const a = i * Math.PI * 2 / pylonCount;
        const px = Math.cos(a) * sanctR * 0.96, pz = Math.sin(a) * sanctR * 0.96;
        const pylon = mesh(new THREE.BoxGeometry(0.46, 3.6, 0.46), px, 2.2, pz);
        pylon.material = new THREE.MeshBasicMaterial({
          color: i % 2 ? 0xff9900 : 0x00b884, transparent: true, opacity: 0.88,
          depthWrite: false, fog: false, toneMapped: false,
        });
        pylon.userData = { anchorPylon: i, baseAngle: a, orbitR: sanctR * 0.96 };
      }
      // 6. Spiraling upward healing motes
      const moteCount = reduced ? 8 : 16;
      for (let i = 0; i < moteCount; i++) {
        const a = i * Math.PI * 2 / moteCount;
        const r = sanctR * (0.28 + (i % 4) * 0.2);
        const mote = mesh(new THREE.OctahedronGeometry(0.4), Math.cos(a) * r, 0.8 + (i % 5) * 1.8, Math.sin(a) * r);
        mote.material = new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xffa500 : 0x00d992, transparent: true, opacity: 0.96,
          depthWrite: false, fog: false, toneMapped: false,
        });
        mote.userData = { anchorMote: a, orbitR: r, phase: (i / moteCount) };
      }
    } else if (kind === "recall") {
      // Cross-Region Emergency Failover Warp Burst
      const warpR = Math.max(radius, 8);
      const waveMint = mesh(new THREE.RingGeometry(warpR * 0.72, warpR * 0.94, segments), 0, 0.35, 0);
      waveMint.rotation.x = -Math.PI / 2;
      waveMint.material = new THREE.MeshBasicMaterial({
        color: 0x00c88c, transparent: true, opacity: 0.96,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      waveMint.userData = { recallWave: 1 };
      const waveGold = mesh(new THREE.RingGeometry(warpR * 1.0, warpR * 1.24, segments), 0, 0.45, 0);
      waveGold.rotation.x = -Math.PI / 2;
      waveGold.material = new THREE.MeshBasicMaterial({
        color: 0xff9900, transparent: true, opacity: 0.94,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      waveGold.userData = { recallWave: 2 };
      const beamOuter = mesh(new THREE.BoxGeometry(3.4, 34, 3.4), 0, 17, 0);
      beamOuter.material = new THREE.MeshBasicMaterial({
        color: 0x00c88c, transparent: true, opacity: 0.86,
        depthWrite: false, fog: false, toneMapped: false,
      });
      beamOuter.userData = { recallBeam: 1 };
      const beamCore = mesh(new THREE.BoxGeometry(1.3, 36, 1.3), 0, 18, 0);
      beamCore.material = new THREE.MeshBasicMaterial({
        color: 0xffd166, transparent: true, opacity: 0.98,
        depthWrite: false, fog: false, toneMapped: false,
      });
      beamCore.userData = { recallBeam: 2 };
      const dome = mesh(new THREE.SphereGeometry(warpR * 0.58, segments, reduced ? 8 : 14), 0, 3.2, 0);
      dome.material = new THREE.MeshBasicMaterial({
        color: 0x00b884, wireframe: true, transparent: true, opacity: 0.82,
        side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
      });
      dome.userData = { recallDome: true };
      const sparkCount = reduced ? 8 : 14;
      for (let i = 0; i < sparkCount; i++) {
        const a = i * Math.PI * 2 / sparkCount;
        const spark = mesh(new THREE.OctahedronGeometry(0.6), Math.cos(a) * 1.5, 2.0, Math.sin(a) * 1.5);
        spark.material = new THREE.MeshBasicMaterial({
          color: i % 2 ? 0xff9900 : 0x00d992, transparent: true, opacity: 0.96,
          depthWrite: false, fog: false, toneMapped: false,
        });
        spark.userData = { recallSpark: a, elev: 1.5 + (i % 4) * 2.2, reach: warpR * (0.75 + (i % 3) * 0.25) };
      }
    } else if (kind === "seal") {
      const burstR = Math.max(2.6, Math.min(8, radius * 0.85));
      const shockRing = ring(burstR);
      shockRing.material = new THREE.MeshBasicMaterial({
        color: 0xffd166, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
        depthWrite: false, fog: false, toneMapped: false,
      });
      shockRing.userData = { sealRing: true };
      for (const tilt of [-0.65, 0.65]) {
        const slash = mesh(new THREE.BoxGeometry(burstR * 1.45, 0.35, 0.6), 0, 2.1, 0);
        slash.rotation.x = tilt * 0.5;
        slash.rotation.y = tilt * 1.2;
        slash.rotation.z = tilt;
        slash.material = new THREE.MeshBasicMaterial({
          color: tilt > 0 ? color : 0xfff3b0, transparent: true, opacity: 0.95,
          depthWrite: false, fog: false, toneMapped: false,
        });
        slash.userData = { sealSlash: tilt };
      }
    } else {
      ring(1);
      mesh(new THREE.OctahedronGeometry(1), 0, 2, 0);
    }
    const spawnY = this._resolveAnchorY(kind, from.x, from.z, Number(from?.y) || 0, {
      radius, dx: from.dx ?? to?.dx, dy: from.dy ?? to?.dy, dz: from.dz ?? to?.dz,
    });
    const baseY = kind === "almighty-push"
      ? (this._resolveCharacter(to)?._target?.position?.y ?? (Number(from?.y) || 0))
      : spawnY;
    object.position.set(from.x, spawnY, from.z);
    if (this.active.length >= this.maxActive) this.remove(this.active[0]);
    this.scene.add(object);
    const isCinematic = to?.cinematic !== false && ownerId !== "enemy";
    if (kind === "ward" && !isCinematic) {
      // Enemy AoE/telegraph/burn/chill dome — purely visual, never triggers player camera cinematic or PrismParry!
    }
    this.active.push({ object, material, staticMaterial, kind, from: { x: from.x, y: spawnY, z: from.z },
      to: to ? { x: to.x, y: Number(to.y) || 0, z: to.z } : null, age: 0, duration, radius,
      ownerId, cinematic: isCinematic, character: to?.character || null, baseY, rumbling: Boolean(to?.rumbling),
      reduced, level, mixer, model, attack, skins, ownedGeometries, blade, poseAge: 0, strikes: 0,
      source: ["anchor", "domain", "ward", "clone", "titan", "release-wave", "release-boundary",
        "blade-barrage", "singularity", "almighty-push", "omniscience", "edge-flash", "titan-meteor",
        "susanoo-mecha", "malevolent-shrine", "planetary-devastation", "time-rewind", "aurora-excalibur", "infinite-void"].includes(kind) ? from : null });
  }
  _cloneHeroModel(controller, material, { scaleMultiplier = 1, clipKind = "clone" } = {}) {
    const model = SkeletonUtils.clone(controller._target);
    let hasSkinned = false;
    model.traverse(item => { if (item.isSkinnedMesh) hasSkinned = true; });
    const cpu = this.cpuSkinning();
    material.skinning = hasSkinned && !cpu;
    const staticMaterial = (hasSkinned && !cpu) ? material.clone() : null;
    if (staticMaterial) staticMaterial.skinning = false;
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    if (scaleMultiplier !== 1) model.scale.multiplyScalar(scaleMultiplier);
    const skins = [];
    model.traverse(item => {
      if (item.isMesh) {
        if (cpu && item.isSkinnedMesh) {
          const source = item.geometry;
          item.geometry = source.clone();
          item.frustumCulled = false;
          skins.push({ mesh: item, source, geometry: item.geometry });
        }
        item.material = (item.isSkinnedMesh || !staticMaterial) ? material : staticMaterial;
        item.castShadow = false;
        item.receiveShadow = false;
      }
    });
    const mixer = new THREE.AnimationMixer(model);
    const anims = controller._animations || {};
    const runClip = clipKind === "avatar" ? anims.idle?.clip :
      clipKind === "titan" ? (anims.walk?.clip || anims.run?.clip || anims.idle?.clip) :
      clipKind === "susanoo" ? (anims.attack?.clip || anims.idle?.clip || anims.walk?.clip) :
      (anims.run?.clip || anims.walk?.clip || anims.idle?.clip);
    const attackClip = anims.attack?.clip;
    if (runClip) mixer.clipAction(runClip).play();
    const attack = (attackClip && clipKind !== "titan" && clipKind !== "susanoo") ? mixer.clipAction(attackClip) : null;
    mixer.update(0);
    model.updateMatrixWorld(true);
    this.poseSkins(skins);
    return { model, mixer, attack, skins, staticMaterial };
  }
  _measureHeroBounds(model, fallback) {
    if (!THREE.Box3 || !THREE.Vector3) return fallback;
    try {
      const box = new THREE.Box3().setFromObject(model);
      if (box.isEmpty()) return fallback;
      const coords = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z];
      if (!coords.every(Number.isFinite)) return fallback;
      return {
        minY: box.min.y,
        maxY: box.max.y,
        width: Math.max(box.max.x - box.min.x, 1),
        height: Math.max(box.max.y - box.min.y, 1),
        depth: Math.max(box.max.z - box.min.z, 1),
        maxZ: box.max.z,
      };
    } catch {
      return fallback;
    }
  }
  _stepModelAnimation(effect, dt) {
    effect.mixer?.update(dt);
    effect.poseAge += dt;
    if (effect.skins.length && effect.poseAge >= 1 / 20) {
      effect.model.updateMatrixWorld(true);
      this.poseSkins(effect.skins);
      effect.poseAge = 0;
    }
  }
  clearCharacterModels() {
    for (const effect of [...this.active]) {
      if (effect.model) this.remove(effect);
    }
  }
  poseSkins(skins) {
    if (!skins.length) return;
    const vertex = new THREE.Vector3();
    for (const { mesh, source, geometry } of skins) {
      // boneTransform reads bind-pose positions; never feed it last frame's deformed vertices.
      mesh.geometry = source;
      try {
        const positions = geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          mesh.boneTransform(i, vertex);
          positions.setXYZ(i, vertex.x, vertex.y, vertex.z);
        }
        positions.needsUpdate = true;
      } finally { mesh.geometry = geometry; }
    }
  }
  remove(effect) {
    if (effect.kind === "almighty-push") {
      const charTarget = this._resolveCharacter(effect)?._target;
      if (charTarget?.position) charTarget.position.y = Number(effect.source?.y ?? effect.baseY) || 0;
    }
    effect.object.parent?.remove(effect.object);
    const geometries = new Set(), materials = new Set();
    effect.skins.forEach(skin => geometries.add(skin.geometry));
    effect.ownedGeometries.forEach(geometry => geometries.add(geometry));
    effect.mixer?.stopAllAction();
    if (effect.model) effect.mixer?.uncacheRoot?.(effect.model);
    if (effect.staticMaterial) materials.add(effect.staticMaterial);
    effect.object.traverse(item => {
      if (effect.model && item.skeleton?.boneTexture) item.skeleton.boneTexture.dispose();
      if (item.geometry && !effect.model) geometries.add(item.geometry);
      if (item.material) materials.add(item.material);
    });
    for (const resource of [...geometries, ...materials]) resource.dispose();
    this.active.splice(this.active.indexOf(effect), 1);
  }
  update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    if (Array.isArray(this.procVfx) && this.procVfx.length) {
      for (let i = this.procVfx.length - 1; i >= 0; i--) {
        const fx = this.procVfx[i];
        fx.age = (fx.age || 0) + dt;
        let alive = false;
        try { alive = fx.update(dt) !== false; } catch { alive = false; }
        if (!alive) {
          fx?.group?.parent?.remove?.(fx.group);
          fx?.dispose?.();
          this.procVfx.splice(i, 1);
        }
      }
    }
    for (const effect of [...this.active]) {
      if (effect.kind === "release-wave") effect.age = effect.source.age;
      else effect.age += dt;
      if (effect.age >= effect.duration || effect.source?.done) { this.remove(effect); continue; }
      const t = effect.age / effect.duration;
      const baseOpacity = effect.kind === "susanoo-mecha" && effect.model ? 0.45 : 0.7;
      effect.material.opacity = baseOpacity * Math.min(1, (1 - t) * 4);
      if (effect.staticMaterial) effect.staticMaterial.opacity = effect.material.opacity;
      if (effect.kind === "release-wave") {
        effect.object.scale.setScalar(effect.source.radius);
        effect.material.opacity = 0.85 * Math.min(1, (effect.duration - effect.age) / 0.2);
      } else if (effect.kind === "release-boundary") {
        effect.material.opacity = 0.72 * Math.min(1, (effect.duration - effect.age) / 0.5);
        const waveAge = Math.max(0, effect.age - 0.7) % 1.6;
        const waveFront = Math.min(1, waveAge / 1.2);
        const march = Math.min(1, effect.age / 5.2);
        const stomp = Math.abs(Math.sin(effect.age * 6.5));
        effect.object.children.forEach(item => {
          if (item.userData?.tectonicFloor && item.material?.uniforms) {
            item.material.uniforms.uTime.value = effect.age;
            item.material.uniforms.uRumbling.value = effect.rumbling ? 1.0 : 0.0;
            item.material.uniforms.uOpacity.value = Math.min(1, (effect.duration - effect.age) / 0.6);
          } else if (item.userData?.destroyPillar !== undefined) {
            if (effect.rumbling) {
              item.scale?.setScalar?.(0.001);
            } else {
              const active = effect.age >= 0.7 && waveFront + 0.15 >= item.userData.rRatio;
              item.scale?.setScalar?.(active ? 0.65 + Math.abs(Math.sin(effect.age * 12 + item.userData.destroyPillar)) * 0.55 : 0.15);
            }
          } else if (item.userData?.destroyDebris !== undefined) {
            const active = effect.age >= 0.7 && waveFront + 0.1 >= item.userData.rRatio;
            item.position.y = active ? 4.5 + Math.abs(Math.sin(effect.age * 7 + item.userData.destroyDebris)) * 7.5 : -6;
            if (item.rotation) {
              item.rotation.x = (item.rotation.x || 0) + dt * 2.4;
              item.rotation.y = (item.rotation.y || 0) + dt * 3.1;
            }
          } else if (item.userData?.founderBone !== undefined) {
            item.scale?.setScalar?.(effect.rumbling ? Math.min(1, effect.age * 2.2) : 0.001);
          }
        });
      } else if (effect.kind === "clone" || effect.kind === "avatar" || effect.kind === "titan") {
        if (effect.kind === "titan" && effect.source) {
          const march = Math.min(1, effect.age / 5.2);
          const startDist = Number(effect.source.startDist) || 12;
          const stompPhase = Number(effect.source.stompPhase) || 0;
          const dist = startDist + march * (effect.radius - startDist);
          const stomp = Math.abs(Math.sin(effect.age * 6.0 + stompPhase));
          const titanX = (effect.source.originX ?? effect.source.x) + effect.source.dx * dist;
          const titanZ = (effect.source.originZ ?? effect.source.z) + effect.source.dz * dist;
          const titanBaseY = this._resolveAnchorY("titan", titanX, titanZ, Number(effect.source.originY ?? effect.source.y ?? effect.baseY) || 0);
          effect.object.position.set(titanX, titanBaseY + stomp * 1.6, titanZ);
          if (effect.object.rotation) {
            effect.object.rotation.z = Math.sin(effect.age * 6.0 + stompPhase) * 0.045;
          }
          effect.object.children.forEach(item => {
            if (item.userData?.titanSteam) {
              const rise = item.userData.steamRise || 10;
              item.position.y = item.userData.baseY + ((effect.age * rise * 0.8 + item.userData.titanSteam * (rise * 0.2)) % rise);
              item.scale?.setScalar?.(0.85 + Math.sin(effect.age * 6 + item.userData.titanSteam) * 0.25);
            } else if (item.userData?.titanStep) {
              item.position.y = 0.35 - stomp * 1.6;
              item.scale?.setScalar?.(0.65 + (1 - stomp) * 0.85);
            }
          });
        } else if (effect.source) {
          effect.object.position.set(effect.source.x, Number(effect.source.y ?? effect.baseY) || 0, effect.source.z);
        }
        const strikes = effect.kind === "avatar" ? Math.max(0, Math.min(3, Math.floor((effect.age - 0.7) / 1.6) + 1)) :
          (effect.source?.strikes || 0) + (effect.source?.hitStrikes || 0);
        if (effect.kind === "clone") {
          const lastStrikeTime = Math.max(
            (effect.source?.strikes || 0) > 0 ? 0.6 + ((effect.source?.strikes || 1) - 1) * 0.85 : -1,
            effect.source?.lastHitAge ?? -1,
          );
          const strikePulse = lastStrikeTime >= 0 ? Math.max(0, 1 - ((effect.age - lastStrikeTime) / 0.42)) : 0;
          effect.object.children.forEach(item => {
            if (item.userData?.cloneRing) {
              item.rotation.z = effect.age * 4.2;
              item.scale?.setScalar?.(0.95 + Math.sin(effect.age * 10) * 0.14 + strikePulse * 0.35);
              if (item.material?.uniforms?.uTime) item.material.uniforms.uTime.value = effect.age;
              if (item.material?.uniforms?.uOpacity) item.material.uniforms.uOpacity.value = Math.min(1, (1 - t) * 3.5);
            } else if (item.userData?.clonePillar) {
              const beamFade = Math.max(0, 1 - effect.age / 0.65);
              if (item.scale?.set) item.scale.set(0.7 + beamFade * 0.8, Math.max(0.01, beamFade), 0.7 + beamFade * 0.8);
              if (item.material) item.material.opacity = beamFade * 0.78;
            } else if (item.userData?.cloneSlash) {
              item.scale?.setScalar?.(0.6 + (1 - strikePulse) * 1.2);
              if (item.material) item.material.opacity = strikePulse * 0.92;
            } else if (item.userData?.cloneTrail) {
              if (item.material) item.material.opacity = Math.max(0, (1 - t) * 0.82);
            }
          });
        }
        if (effect.attack && effect.strikes !== strikes) {
          effect.strikes = strikes;
          effect.mixer.stopAllAction();
          effect.attack.reset().setLoop(THREE.LoopOnce, 1);
          effect.attack.clampWhenFinished = true;
          effect.attack.setDuration(effect.kind === "avatar" ? 1.6 : 0.8).play();
        }
        if (effect.blade) effect.blade.rotation.z = effect.age < 0.7 ? -0.3 :
          Math.sin(Math.min(effect.age - 0.7, 4.8) / 1.6 * Math.PI * 2) * 1.1;
        this._stepModelAnimation(effect, dt);
      } else if (["domain", "ward"].includes(effect.kind)) {
        effect.object.scale.setScalar(Math.min(1, effect.age * 3));
        if (!effect.reduced) effect.object.rotation.y += dt * (effect.kind === "domain" ? 0.3 : 0.12);
        effect.object.children.forEach(item => {
          if (item.userData?.shaderDome && item.material?.uniforms) {
            item.material.uniforms.uTime.value = effect.age;
            item.material.uniforms.uOpacity.value = Math.min(1, (1 - t) * 4);
          }
        });
      } else if (effect.kind === "anchor") {
        const fadeOut = Math.min(1, Math.max(0, (effect.duration - effect.age) / 0.8));
        const burstT = Math.min(1, effect.age / 0.95);
        const breathe = 0.86 + Math.sin(effect.age * 4.2) * 0.14;
        effect.object.scale.setScalar(Math.min(1, effect.age * 4.5));
        effect.object.children.forEach(item => {
          if (item.userData?.anchorBurst) {
            const isOuter = item.userData.anchorBurst === 2;
            const bScale = 0.18 + burstT * (isOuter ? 1.25 : 1.05);
            item.scale?.setScalar?.(bScale);
            if (item.material) item.material.opacity = Math.max(0, (1 - burstT) * (isOuter ? 0.85 : 0.92));
          } else if (item.userData?.anchorSeal) {
            if (!effect.reduced && item.rotation) {
              item.rotation.z = (item.rotation.z || 0) + dt * 0.65 * item.userData.anchorSeal;
            }
            if (item.material) item.material.opacity = 0.78 * breathe * fadeOut;
          } else if (item.userData?.anchorBeam) {
            const isCore = item.userData.anchorBeam === 2;
            const flare = 1 - Math.min(1, effect.age / 0.9);
            const widthPulse = (isCore ? 0.85 : 1.0) + flare * 0.85 + Math.sin(effect.age * 6) * 0.08;
            if (item.scale?.set) item.scale.set(widthPulse, 1, widthPulse);
            else item.scale?.setScalar?.(widthPulse);
            if (item.material) item.material.opacity = ((isCore ? 0.52 : 0.28) + flare * 0.42) * fadeOut;
          } else if (item.userData?.anchorCore) {
            if (item.position) item.position.y = 4.8 + Math.sin(effect.age * 3.6) * 0.55;
            if (item.rotation) {
              item.rotation.y = (item.rotation.y || 0) + dt * 2.4;
              item.rotation.x = Math.sin(effect.age * 2.1) * 0.35;
            }
            if (item.material) item.material.opacity = 0.95 * fadeOut;
          } else if (item.userData?.anchorOrbit) {
            const dir = item.userData.anchorOrbit;
            if (item.position) item.position.y = 4.8 + Math.sin(effect.age * 3.6) * 0.55;
            if (item.rotation) {
              item.rotation.y = (item.rotation.y || 0) + dt * 2.6 * dir;
              item.rotation.z = (item.rotation.z || 0) + dt * 1.4 * dir;
            }
            if (item.material) item.material.opacity = 0.86 * fadeOut;
          } else if (item.userData?.anchorPylon !== undefined) {
            const a = item.userData.baseAngle + effect.age * 0.35;
            const bob = 2.2 + Math.sin(effect.age * 3.2 + item.userData.anchorPylon * 1.1) * 0.65;
            item.position?.set?.(Math.cos(a) * item.userData.orbitR, bob, Math.sin(a) * item.userData.orbitR);
            if (item.rotation) item.rotation.y = -a;
            if (item.material) item.material.opacity = 0.78 * fadeOut;
          } else if (item.userData?.anchorMote !== undefined) {
            const cycle = (effect.age * 0.48 + item.userData.phase) % 1;
            const a = item.userData.anchorMote + effect.age * 1.45;
            const r = item.userData.orbitR * (1 - cycle * 0.35);
            item.position?.set?.(Math.cos(a) * r, 0.5 + cycle * 11.5, Math.sin(a) * r);
            item.scale?.setScalar?.(0.65 + Math.sin(cycle * Math.PI) * 0.75);
            if (item.material) item.material.opacity = Math.sin(cycle * Math.PI) * 0.94 * fadeOut;
          }
        });
      } else if (effect.kind === "recall") {
        const ease = 1 - (1 - t) * (1 - t);
        const fade = Math.max(0, 1 - t);
        effect.object.children.forEach(item => {
          if (item.userData?.recallWave) {
            const isOuter = item.userData.recallWave === 2;
            item.scale?.setScalar?.(0.2 + ease * (isOuter ? 1.5 : 1.25));
            if (item.material) item.material.opacity = fade * (isOuter ? 0.92 : 0.95);
          } else if (item.userData?.recallBeam) {
            const w = Math.max(0.08, (1 - ease * 0.78) * (item.userData.recallBeam === 2 ? 1.1 : 1.35));
            if (item.scale?.set) item.scale.set(w, 1, w);
            else item.scale?.setScalar?.(w);
            if (item.material) item.material.opacity = fade * (item.userData.recallBeam === 2 ? 0.98 : 0.88);
          } else if (item.userData?.recallDome) {
            item.scale?.setScalar?.(0.35 + ease * 1.45);
            if (item.rotation) item.rotation.y = (item.rotation.y || 0) + dt * 3.5;
            if (item.material) item.material.opacity = fade * 0.72;
          } else if (item.userData?.recallSpark !== undefined) {
            const a = item.userData.recallSpark + ease * 1.2;
            const r = 1.2 + ease * item.userData.reach;
            item.position?.set?.(Math.cos(a) * r, 1.5 + ease * item.userData.elev * 2.2, Math.sin(a) * r);
            item.scale?.setScalar?.(Math.max(0.1, (1 - t * 0.7) * 1.2));
            if (item.material) item.material.opacity = fade * 0.96;
          }
        });
      } else if (effect.kind === "blade-barrage") {
        effect.object.children.forEach(item => {
          if (item.userData?.sword) {
            const activeAge = Math.max(0, effect.age - item.userData.delay);
            item.position.z = item.userData.baseZ + Math.min(effect.radius, activeAge * item.userData.speed);
            if (item.rotation) item.rotation.z = activeAge * 10;
          } else if (item.userData?.gatePortal && item.material?.uniforms) {
            item.material.uniforms.uTime.value = effect.age;
            item.material.uniforms.uOpacity.value = Math.min(1, (1 - t) * 3.5);
          }
        });
      } else if (effect.kind === "singularity") {
        if (typeof stepHollowPurpleSingularity === "function") {
          stepHollowPurpleSingularity(effect, dt);
        } else {
          const merge = Math.min(1, effect.age / 0.4);
          const shoot = Math.max(0, Math.min(1, (effect.age - 0.35) / Math.max(0.1, effect.duration - 0.35)));
          const zPos = 5 + shoot * effect.radius;
          effect.object.children.forEach(item => {
            if (item.userData?.orb) {
              const angle = effect.age * 14 + (item.userData.orb > 0 ? 0 : Math.PI);
              const r = 9 * (1 - merge);
              item.position?.set?.(Math.cos(angle) * r, 6.8 + Math.sin(angle) * r * 0.4, 5);
              item.scale?.setScalar?.(Math.max(0.01, 1 - merge * 0.95));
            } else if (item.userData?.core) {
              item.position?.set?.(0, 6.8, zPos);
              item.scale?.setScalar?.((0.15 + merge * 0.85) * (1 + Math.sin(effect.age * 24) * 0.1));
              if (item.rotation) item.rotation.y = (item.rotation.y || 0) + dt * 5;
            } else if (item.userData?.gyro) {
              item.position?.set?.(0, 6.8, zPos);
              if (item.rotation) item.rotation.z += dt * 4 * item.userData.gyro;
              item.scale?.setScalar?.(0.15 + merge * 0.85);
            } else if (item.userData?.wakeZ !== undefined) {
              item.scale?.setScalar?.(zPos >= item.userData.wakeZ ? 1.15 : 0.01);
            }
          });
        }
      } else if (effect.kind === "almighty-push") {
        const ascend = Math.min(1, effect.age / 0.4);
        const descend = effect.age > effect.duration - 0.5 ? Math.max(0, (effect.duration - effect.age) / 0.5) : 1;
        const flyY = 18 * ascend * descend + (ascend >= 1 && descend >= 1 ? Math.sin(effect.age * 6) * 0.6 : 0);
        const pushBaseY = Number(effect.source?.y ?? effect.baseY) || 0;
        const pushGroundY = Number(effect.from?.y);
        const groundAnchorY = Number.isFinite(pushGroundY) ? pushGroundY : pushBaseY;
        const charTarget = this._resolveCharacter(effect)?._target;
        if (charTarget?.position) {
          charTarget.position.y = pushBaseY + flyY;
          effect.object.position?.set?.(charTarget.position.x, groundAnchorY, charTarget.position.z);
        } else {
          effect.object.position?.set?.(effect.object.position.x, groundAnchorY, effect.object.position.z);
        }
        const centerY = (pushBaseY - groundAnchorY) + flyY + 3.2;
        const pulseAge = Math.max(0, effect.age - 0.35);
        const inPulse = effect.age >= 0.35 && effect.age < 2.05;
        const wave = inPulse ? (pulseAge % 0.85) / 0.85 : 0;
        effect.object.children.forEach(item => {
          if (item.userData?.pushOrigin) {
            item.position?.set?.(0, centerY, 0);
            item.scale?.setScalar?.(1 + Math.sin(effect.age * 18) * 0.2);
          } else if (item.userData?.pushDome) {
            item.position?.set?.(0, centerY, 0);
            const scale = !inPulse ? 0.08 : (0.08 + wave * 0.98) * item.userData.pushDome;
            item.scale?.setScalar?.(scale);
            if (item.userData?.shaderDome && item.material?.uniforms) {
              item.material.uniforms.uTime.value = effect.age;
              item.material.uniforms.uOpacity.value = inPulse ? Math.max(0.15, (1 - wave * 0.65) * Math.min(1, (1 - t) * 4)) : 0.2;
            }
          } else if (item.userData?.pushShock && item.material?.uniforms) {
            item.scale?.setScalar?.(inPulse ? (0.18 + wave * 0.92) * effect.radius : 0.01);
            item.material.uniforms.uAge.value = effect.age;
            item.material.uniforms.uPower.value = inPulse ? (1 - wave * 0.6) * 1.15 : 0;
          } else if (item.userData?.radial !== undefined) {
            const dist = !inPulse ? 1.5 : 2 + wave * (effect.radius - 2);
            const pitch = item.userData.pitch || 0;
            item.position?.set?.(Math.cos(item.userData.radial) * dist,
              centerY + Math.sin(pitch) * dist * 0.45,
              Math.sin(item.userData.radial) * dist);
          }
        });
      } else if (effect.kind === "omniscience") {
        effect.material.opacity = Math.min(0.96, (1 - t) * 3.5);
        effect.object.scale.setScalar(Math.min(1, effect.age * 3));
        if (!effect.reduced) effect.object.rotation.y += dt * 1.4;
        effect.object.children.forEach(item => {
          if (item.userData?.blackFlame !== undefined) {
            const flicker = 0.82 + Math.sin(effect.age * 14 + item.userData.blackFlame * 2.1) * 0.24;
            item.scale?.setScalar?.(flicker);
            if (item.position) item.position.y = item.userData.baseY * flicker;
          } else if (item.userData?.eye && item.material?.uniforms) {
            item.material.uniforms.uTime.value = effect.age;
            item.material.uniforms.uOpacity.value = Math.min(1, (1 - t) * 3.5);
          } else if (item.userData?.eyeHalo && item.material?.uniforms) {
            item.material.uniforms.uAge.value = effect.age;
            item.material.uniforms.uPower.value = Math.min(1.1, (1 - t) * 3.0);
          }
        });
      } else if (effect.kind === "edge-flash") {
        const progress = Math.min(1, effect.age / 1.2);
        effect.object.children.forEach(item => {
          if (item.userData?.dragonHead) {
            item.position.z = progress * effect.radius;
            if (item.userData?.blackFlashBolts && item.material?.uniforms) {
              item.material.uniforms.uAge.value = (effect.age * 1.45) % 1.0;
              item.material.uniforms.uDrive.value = Math.min(1, (1 - t) * 2.2);
              if (item.rotation) item.rotation.z += dt * 4.5;
            }
          } else if (item.userData?.stepPillar !== undefined)
            item.scale?.setScalar?.(effect.age >= item.userData.stepPillar * 1.1 ? 1 : 0.01);
        });
      } else if (effect.kind === "titan-meteor") {
        const fall = Math.min(1, effect.age / 1.2);
        const fall2 = Math.min(1, Math.max(0, (effect.age - 0.25) / 1.1));
        const impacted = effect.age >= 1.2;
        const postImpact = Math.max(0, effect.age - 1.2);
        effect.object.children.forEach(item => {
          if (item.userData?.meteor === 1) {
            item.position?.set?.(0, 36 * (1 - fall) + 4.5 * fall, 0);
            if (item.rotation) { item.rotation.y += dt * 3.2; item.rotation.x = (item.rotation.x || 0) + dt * 2.1; }
            if (item.material?.uniforms?.uTime) item.material.uniforms.uTime.value = effect.age;
          } else if (item.userData?.meteor === 2) {
            item.position?.set?.(0, 46 * (1 - fall2) + 9.5 * fall2, 0);
            if (item.rotation) { item.rotation.y -= dt * 2.6; item.rotation.z = (item.rotation.z || 0) + dt * 1.8; }
            if (item.material?.uniforms?.uTime) item.material.uniforms.uTime.value = effect.age + 1.3;
          } else if (item.userData?.magmaCrater) {
            if (impacted) {
              const p = Math.min(1, postImpact / 0.55);
              item.scale?.setScalar?.(0.2 + p * 0.85);
              if (item.material?.uniforms) {
                item.material.uniforms.uTime.value = effect.age;
                item.material.uniforms.uProgress.value = Math.min(1, postImpact / Math.max(0.4, effect.duration - 1.2));
              }
            } else {
              item.scale?.setScalar?.(0.001);
            }
          } else if (item.userData?.meteorFlash) {
            if (impacted && postImpact < 1.1) {
              const ft = postImpact / 1.1;
              item.scale?.setScalar?.((effect.reduced ? 5.2 : 7.4) * (0.7 + ft * 0.8));
              if (item.rotation) item.rotation.y += dt * 3.0;
              if (item.material?.uniforms) {
                item.material.uniforms.uAge.value = ft;
                item.material.uniforms.uDrive.value = 1 - ft * 0.65;
              }
            } else {
              item.scale?.setScalar?.(0.001);
            }
          } else if (item.userData?.impactWave) {
            item.scale?.setScalar?.(impacted ? Math.min(1.0, postImpact * 2.5) : 0.01);
          } else if (item.userData?.impactSpire) {
            item.position.y = impacted ? Math.min(5.5, postImpact * 18) : -6;
          }
        });
      } else if (effect.kind === "susanoo-mecha") {
        const charTarget = this._resolveCharacter(effect)?._target;
        if (charTarget?.position) {
          const susanooY = Number.isFinite(Number(effect.from?.y)) ? Number(effect.from.y) : 0;
          effect.object.position?.set?.(charTarget.position.x, susanooY, charTarget.position.z);
        }
        if (charTarget?.quaternion && effect.object.quaternion?.copy) effect.object.quaternion.copy(charTarget.quaternion);
        const pulseAge = effect.age - 0.4;
        const inPulse = pulseAge >= 0 && effect.age < 3.4;
        const wave = inPulse ? (pulseAge % 0.75) / 0.75 : 0;
        effect.object.children.forEach(item => {
          if (item.userData?.susanooBlade && item.rotation)
            item.rotation.y = Math.sin(effect.age * 7) * 1.4 * item.userData.susanooBlade;
          else if (item.userData?.susanooAura && item.material?.uniforms) {
            item.material.uniforms.uTime.value = effect.age;
            item.material.uniforms.uOpacity.value = Math.min(1, (1 - t) * 3.5);
          } else if (item.userData?.susanooWave) {
            item.scale?.setScalar?.(inPulse ? 0.15 + wave * 0.85 : 0.001);
            if (item.material) item.material.opacity = inPulse ? 0.85 * (1 - wave * 0.65) : 0;
          }
        });
        if (effect.model) this._stepModelAnimation(effect, dt);
      } else if (effect.kind === "malevolent-shrine") {
        effect.object.children.forEach(item => {
          if (item.userData?.shrineSlash !== undefined && item.rotation) {
            item.rotation.y += dt * 12;
            item.scale?.setScalar?.(0.6 + Math.abs(Math.sin(effect.age * 18 + item.userData.shrineSlash)) * 0.7);
          }
        });
      } else if (effect.kind === "planetary-devastation") {
        const rise = Math.min(1, effect.age / 0.55);
        const pull = Math.min(1, Math.max(0, (effect.age - 0.3) / 1.35));
        const crush = effect.age >= 1.85 ? Math.min(1, (effect.age - 1.85) / 0.4) : 0;
        const coreY = (6 + 20 * rise) * (1 - crush) + 10 * crush;
        effect.object.children.forEach(item => {
          if (item.userData?.chibakuCore) {
            item.position?.set?.(0, coreY, 0);
            if (item.rotation) item.rotation.z += dt * 4;
            if (item.material?.uniforms) {
              if (item.userData.chibakuHalo) {
                item.material.uniforms.uAge.value = effect.age;
                item.material.uniforms.uPower.value = (1 - crush * 0.6) * 1.1;
              } else {
                item.material.uniforms.uTime.value = effect.age;
                item.material.uniforms.uCompression.value = pull;
                item.material.uniforms.uPulse.value = 0.5 + 0.5 * Math.sin(effect.age * 10);
                item.material.uniforms.uRupture.value = crush;
              }
            }
          } else if (item.userData?.chibakuPlanet) {
            item.position?.set?.(0, coreY, 0);
            item.scale?.setScalar?.(0.08 + pull * 0.95);
            if (item.userData?.shaderDome && item.material?.uniforms) {
              item.material.uniforms.uTime.value = effect.age;
              item.material.uniforms.uOpacity.value = Math.min(0.95, (1 - t) * 3.5);
            }
            if (item.rotation) {
              item.rotation.y = (item.rotation.y || 0) + dt * (item.userData.chibakuPlanet === 1 ? 1.8 : -1.4);
              item.rotation.x = (item.rotation.x || 0) + dt * 0.9;
            }
          } else if (item.userData?.chibakuRock !== undefined) {
            const a = item.userData.chibakuRock + effect.age * 3.2;
            const r = effect.radius * 0.95 * (1 - pull) + 9.5 * pull;
            const y = 2.5 * (1 - pull) + (coreY + item.userData.offset) * pull;
            item.position?.set?.(Math.cos(a) * r, y, Math.sin(a) * r);
            if (item.rotation) {
              item.rotation.x = (item.rotation.x || 0) + dt * 2.5;
              item.rotation.y = (item.rotation.y || 0) + dt * 3.1;
            }
          }
        });
      } else if (effect.kind === "time-rewind") {
        effect.object.children.forEach(item => {
          if (item.userData?.clockHand && item.rotation)
            item.rotation.y = (item.rotation.y || 0) + dt * item.userData.clockHand;
          else if (item.userData?.clockDial && item.material?.uniforms) {
            item.material.uniforms.uTime.value = effect.age;
            item.material.uniforms.uOpacity.value = Math.min(1, (1 - t) * 3.5);
          }
        });
      } else if (effect.kind === "aurora-excalibur") {
        const cutStart = 0.5;
        const cutEnd = 0.75;
        const isCutting = effect.age >= cutStart && effect.age < cutEnd;
        const hasImpacted = effect.age >= cutEnd;
        const cutProgress = Math.min(1, Math.max(0, (effect.age - cutStart) / (cutEnd - cutStart)));
        const swingAngle = Math.pow(cutProgress, 2.0) * (Math.PI / 2);

        effect.object.children.forEach(item => {
          if (item.userData?.excaliburSkyBeam) {
            if (hasImpacted) {
              item.scale?.setScalar?.(0.001);
            } else if (isCutting) {
              const fade = Math.max(0.01, 1 - cutProgress);
              if (item.scale?.set) item.scale.set(fade, fade, fade);
              else item.scale?.setScalar?.(fade);
            } else {
              item.scale?.setScalar?.(1 + Math.sin(effect.age * 16) * 0.08);
            }
          } else if (item.userData?.excaliburGatherRing) {
            if (hasImpacted) {
              item.scale?.setScalar?.(0.001);
            } else {
              item.position.y = item.userData.baseY - ((effect.age * 14) % 8);
              if (item.rotation) item.rotation.z += dt * 4;
            }
          } else if (item.userData?.excaliburSword) {
            const angle = hasImpacted ? (Math.PI / 2) : swingAngle;
            if (item.rotation) item.rotation.x = angle;
            const halfLen = item.userData.length / 2;
            item.position.y = item.userData.hiltY + Math.cos(angle) * halfLen;
            item.position.z = item.userData.hiltZ + Math.sin(angle) * halfLen;
            if (hasImpacted) {
              const swordFade = Math.max(0, (effect.duration - effect.age) / 1.5);
              if (item.material) item.material.opacity = 0.95 * swordFade;
            }
          } else if (item.userData?.excaliburImpact) {
            if (hasImpacted) {
              const impactProgress = Math.min(1, (effect.age - cutEnd) / 0.35);
              item.scale?.setScalar?.(impactProgress * 2.8);
              if (item.material) item.material.opacity = 0.95 * Math.max(0, 1 - (effect.age - cutEnd) / 1.6);
            } else {
              item.scale?.setScalar?.(0.001);
            }
          } else if (item.userData?.excaliburBeam) {
            if (hasImpacted) {
              const roarPulse = 1 + Math.sin((effect.age - cutEnd) * 22) * 0.14;
              const fadeOp = Math.max(0, Math.min(0.96, (effect.duration - effect.age) / 0.6));
              if (item.userData?.shaderTime) {
                if (item.scale?.set) item.scale.set(roarPulse, 1, roarPulse);
                else item.scale?.setScalar?.(roarPulse);
                if (item.material?.uniforms) {
                  item.material.uniforms.uTime.value = effect.age;
                  item.material.uniforms.uOpacity.value = fadeOp;
                }
              } else {
                if (item.scale?.set) item.scale.set(roarPulse, roarPulse, 1);
                else item.scale?.setScalar?.(roarPulse);
                if (item.material) item.material.opacity = fadeOp;
              }
            } else {
              item.scale?.setScalar?.(0.001);
            }
          } else if (item.userData?.excaliburSurgeRing) {
            if (hasImpacted) {
              item.scale?.setScalar?.(1);
              if (item.rotation) item.rotation.z += dt * 5;
            } else {
              item.scale?.setScalar?.(0.001);
            }
          } else if (item.userData?.excaliburLane !== undefined) {
            const fade = hasImpacted ? Math.max(0, Math.min(1, (effect.duration - effect.age) / 0.6)) : 1;
            const targetOp = item.userData.excaliburLane > 0.3
              ? (hasImpacted ? 0.82 * fade : 0.45)
              : (hasImpacted ? 0.24 * fade : 0.10);
            if (item.material) item.material.opacity = targetOp;
          }
        });
      } else if (effect.kind === "infinite-void") {
        effect.material.opacity = Math.min(0.95, (1 - t) * 3.5);
        effect.object.children.forEach(item => {
          if (item.userData?.voidStar !== undefined) {
            if (item.userData.orbitR) {
              const a = item.userData.voidStar + effect.age * 1.8;
              item.position?.set?.(Math.cos(a) * item.userData.orbitR, item.userData.orbitY, Math.sin(a) * item.userData.orbitR);
            } else if (item.rotation) item.rotation.z += dt * 2.5;
          }
        });
      } else if (effect.kind === "seal") {
        const expand = 0.35 + t * 0.95;
        effect.object.children.forEach(item => {
          if (item.userData?.sealRing) {
            item.scale?.setScalar?.(expand);
            if (item.material) item.material.opacity = (1 - t) * 0.92;
          } else if (item.userData?.sealSlash) {
            item.scale?.setScalar?.(0.7 + t * 0.75);
            if (item.rotation) item.rotation.y += dt * 4.5 * Math.sign(item.userData.sealSlash);
            if (item.material) item.material.opacity = (1 - t) * 0.95;
          }
        });
      } else if (effect.kind === "lightning") {
        effect.object.children.forEach(item => {
          if (item.userData?.blackFlashBolts && item.material?.uniforms) {
            item.material.uniforms.uAge.value = t;
            item.material.uniforms.uDrive.value = Math.max(0.2, 1 - t * 0.6);
            if (item.rotation) item.rotation.y += dt * 3.8;
          } else if (item.userData?.blackFlashRing && item.material?.uniforms) {
            item.material.uniforms.uAge.value = effect.age;
            item.material.uniforms.uPower.value = Math.max(0, 1 - t);
            item.scale?.setScalar?.(2.6 + t * 5.2);
          }
        });
      } else {
        effect.object.scale.setScalar(Math.max(0.2, effect.radius * t));
      }
    }
  }
  clear() {
    [...this.active].forEach(effect => this.remove(effect));
    this.domainExpansion?.clear?.();
    if (Array.isArray(this.procVfx)) {
      for (const fx of this.procVfx) {
        fx?.group?.parent?.remove?.(fx.group);
        fx?.dispose?.();
      }
      this.procVfx.length = 0;
    }
    this._lastProcTime = null;
  }
}
