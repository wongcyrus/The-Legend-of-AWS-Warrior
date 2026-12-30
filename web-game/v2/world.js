import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { instances, normalized } from "./assets.js?v=20261229-128";
import { BUILDINGS, LAKE, RUIN_WALLS, CHESTS, BOSS, SECRET_PATH, createScenery, isWalkable, seededRandom } from "./layout.js?v=20261222-62";
import { MAPS, isMapWalkable, evaluateSurfaceHeight, isInsidePlatformOrRampFootprint } from "./maps.js?v=20261228-111";
import { buildExpedition, buildGates, buildPlatformsAndRamps } from "./map-world.js?v=20261229-151";
import { DeformableTerrain, buildTerrainOuterSkirt } from "./terrain.js?v=20261230-152";
import { servicePlaque, buildServiceLandmarks } from "./aws-world.js?v=20261229-128";
import { BUILDING_SERVICES, AWS_LANDMARKS, plaqueObscuresPlayer } from "./aws-theme.js?v=20261222-58";
import { createAstralGateFx } from "./procedural-vfx.js?v=20261224-90";

let cachedZeroMatrix = null;
function getZeroMatrix() {
  if (!cachedZeroMatrix) cachedZeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  return cachedZeroMatrix;
}
const DEBRIS_CAPACITY = 200;
const SCORCH_CAPACITY = 40;
const DEBRIS_GRAVITY = 24;
const DESTRUCTIBLE_RECOVER_SECONDS = 20;
const AWS_SIGN_RECOVER_SECONDS = 15;
const CATACLYSMIC_DESTRUCTIBLE_KINDS = new Set([
  "building", "tower", "ship",
]);
const HEAVY_DESTRUCTIBLE_KINDS = new Set([
  "building", "tower", "ship", "wall", "obstacle", "fountain", "arch", "holo", "pylon",
]);
const MELEE_DESTRUCTIBLE_KINDS = new Set([
  "grass", "flower", "bush", "crate", "fence", "stall", "cart", "lantern", "sign", "aws-sign",
  "platform", "ramp",
]);
const DESTRUCTIBLE_HEIGHTS = {
  building: 16, tower: 24, obstacle: 26, wall: 13, arch: 13,
  tree: 12, palm: 12, pillar: 8, holo: 10, fountain: 5,
  platform: 6, ramp: 5,
  stall: 4.5, cart: 4.5, container: 4.5, computer: 4.5,
  fence: 3.5, crate: 3.5, rock: 3.5, crystal: 3.5, lantern: 3.5,
};

export class World {
  constructor(scene, models, map = MAPS.village, readServices = new Set(), serviceVoiceSummary = null, { low = () => false, onStructureDestroyed = null } = {}) {
    this.scene = scene;
    this.models = models;
    this.map = map;
    this.readServices = readServices;
    this.serviceVoiceSummary = serviceVoiceSummary;
    this._low = typeof low === "function" ? low : () => Boolean(low);
    this._onStructureDestroyed = typeof onStructureDestroyed === "function" ? onStructureDestroyed : null;
    this.destructibles = [];
    this.solidProps = [];
    this._destroyedCount = 0;
    this.fountainDestroyed = false;
    BUILDINGS.forEach(b => { b.destroyed = false; });
    RUIN_WALLS.forEach(w => { w.destroyed = false; });
    if (map?.obstacles) map.obstacles.forEach(o => { o.destroyed = false; });
    this._vfxDummy = new THREE.Object3D();
    this._lastTime = undefined;
    this._initDestructiblePools();
    this.scenery = map.id === "village" ? createScenery() : { trees: [] };
    for (const kind of Object.keys(this.scenery)) {
      this.scenery[kind] = this.scenery[kind].filter(point =>
        !AWS_LANDMARKS[map.id].some(landmark => Math.hypot(point.x - landmark.x, point.z - landmark.z) < 9) &&
        !isInsidePlatformOrRampFootprint(map, point.x, point.z, 4.5));
    }
    if (map.id === "village" && Array.isArray(map.enemies)) {
      for (const kind of ["trees", "rocks"]) {
        if (!Array.isArray(this.scenery[kind])) continue;
        this.scenery[kind] = this.scenery[kind].filter(point =>
          !map.enemies.some(([ex, ez]) => Math.hypot(point.x - ex, point.z - ez) < 5));
      }
    }
    this.animated = [];
    this.restorations = [];
    this.servicePlaques = [];
    this.plaquePoint = new THREE.Vector3();
    this.chests = [];
    this.detail = new THREE.Group();
    scene.add(this.detail);
    if (map.id !== "village") {
      buildExpedition(this);
      buildGates(this);
      this._attachAstralGates?.();
      buildServiceLandmarks(this);
      return;
    }
    this.buildGround();
    this.buildVillage();
    this.buildLake();
    this.buildRuins();
    this.buildPlatformsAndRamps(map);
    this.buildScenery();
    this.buildAdventure();
    this.buildHorizon();
    buildGates(this);
    this._attachAstralGates?.();
    buildServiceLandmarks(this);
  }

  _attachAstralGates() {
    if (typeof createAstralGateFx !== "function" || !Array.isArray(this.map?.gates)) return;
    for (const gate of this.map.gates) {
      try {
        const fx = createAstralGateFx({ color: gate.color || 0x38bdf8, radius: 3.1, THREE });
        if (!fx?.group) continue;
        fx.group.position.set(gate.x, 4.6, gate.z);
        this.scene.add(fx.group);
        this.animated.push({ object: fx.group, fx, type: "astral-gate" });
      } catch {
        // Safe fallback inside minimal test mocks.
      }
    }
  }

  material(color, extra = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...extra });
  }

  mesh(geometry, material, x, y, z, parent = this.scene) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  model(name, x, y, z, scale = 1, rotation = 0, parent = this.scene) {
    const model = this.models[name].clone(true);
    model.position.set(x, y, z);
    model.scale.setScalar(scale);
    model.rotation.y = rotation;
    parent.add(model);
    return model;
  }

  isTerrainProtected(x, z) {
    const map = this.map;
    if (!map) return false;
    // Never deform realm portal thresholds
    if (Array.isArray(map.gates)) {
      for (const gate of map.gates) {
        if (Math.hypot(x - gate.x, z - gate.z) <= 10.5) return true;
      }
    }
    // Protect Village lake & intact houses / fountain
    if (map.id === "village") {
      if (LAKE) {
        const rx = (LAKE.rx || 29) + 4;
        const rz = (LAKE.rz || 22) + 4;
        if (((x - LAKE.x) / rx) ** 2 + ((z - LAKE.z) / rz) ** 2 <= 1.0) return true;
      }
      if (!this.fountainDestroyed && Math.hypot(x, z) <= 7.0) return true;
      if (Array.isArray(BUILDINGS)) {
        for (const b of BUILDINGS) {
          if (b.destroyed) continue;
          if (Math.abs(x - b.x) <= 10.5 && Math.abs(z - b.z) <= 10.5) return true;
        }
      }
    }
    // Protect intact obstacles (mountains, pyramids, towers, walls); once destroyed, craters can carve their rubble!
    if (Array.isArray(map.obstacles)) {
      for (const o of map.obstacles) {
        if (o.destroyed) continue;
        const hw = (o.width || 10) * 0.5 + 2.5;
        const hd = (o.depth || 10) * 0.5 + 2.5;
        if (Math.abs(x - o.x) <= hw && Math.abs(z - o.z) <= hd) return true;
      }
    }
    // Protect intact platforms and ramps
    if (typeof isInsidePlatformOrRampFootprint === "function" && isInsidePlatformOrRampFootprint(map, x, z, 2.0)) {
      return true;
    }
    return false;
  }

  getTerrainHeight(x, z) {
    return this.terrain ? this.terrain.getHeightAt(x, z) : 0;
  }

  buildOuterOcean(halfExtent) {
    if (typeof buildTerrainOuterSkirt !== "function") return null;
    const mat = this.material(0x1f8fa8, { roughness: 0.28, metalness: 0.22 });
    return buildTerrainOuterSkirt(THREE, this.scene, mat, halfExtent, 700, -0.35);
  }

  buildRealmGround(map = this.map) {
    if (typeof DeformableTerrain === "function" && typeof THREE.PlaneBufferGeometry === "function") {
      const terrain = new DeformableTerrain(THREE, map, {
        low: Boolean(this._low?.()),
        isProtected: (x, z) => this.isTerrainProtected(x, z),
        secretPath: map?.id === "village" ? SECRET_PATH : null,
      });
      if (terrain.mesh) {
        this.terrain = terrain;
        this.scene.add(terrain.mesh);
        if (map?.id === "village" && typeof buildTerrainOuterSkirt === "function") {
          buildTerrainOuterSkirt(THREE, this.scene, this.material(0x738e49), terrain.halfExtent, 700, -0.08);
        }
        return terrain.mesh;
      }
    }
    return null;
  }

  buildGround() {
    const builtTerrain = this.buildRealmGround(this.map);
    if (!builtTerrain) {
      const ground = this.mesh(new THREE.PlaneGeometry(1400, 1400),
        this.material(0x738e49), 0, -0.08, 0);
      ground.rotation.x = -Math.PI / 2;
      const pathMaterial = this.material(0xc1ac7c);
      const path = (x, z, width, length, angle = 0) => {
        const mesh = this.mesh(new THREE.PlaneGeometry(width, length), pathMaterial, x, 0.01, z);
        mesh.rotation.set(-Math.PI / 2, 0, angle);
      };
      path(0, 0, 10, 310);
      path(0, 0, 142, 10);
      path(-68, -51, 9, 172, Math.atan2(1, 0.75));
      path(65, -55, 9, 170, -Math.atan2(1, 0.85));
      path(-68, 51, 9, 172, -Math.atan2(1, 0.75));
      path(65, 51, 9, 170, Math.atan2(1, 0.785));
      const [a, b] = SECRET_PATH;
      const secret = this.mesh(new THREE.PlaneGeometry(Math.hypot(b.x - a.x, b.z - a.z), 3),
        this.material(0x9b9767), (a.x + b.x) / 2, 0.02, (a.z + b.z) / 2);
      secret.rotation.set(-Math.PI / 2, 0, -Math.atan2(b.z - a.z, b.x - a.x));
      const square = this.mesh(new THREE.CircleGeometry(23, 48),
        this.material(0xcdbb94), 0, 0.025, 0);
      square.rotation.x = -Math.PI / 2;
    }
    const random = seededRandom(905);
    const stones = [];
    for (let i = 0; i < 150; i++) {
      const angle = random() * Math.PI * 2;
      const radius = 23 + random() * 4;
      const sx = Math.cos(angle) * radius;
      const sz = Math.sin(angle) * radius;
      const scale = 0.15 + random() * 0.18;
      if (isInsidePlatformOrRampFootprint(this.map, sx, sz, 1.5)) continue;
      stones.push({ x: sx, z: sz, scale, rotation: angle });
    }
    const stoneMeshes = instances(this.scene, normalized(this.models["rock-small"], 2), stones, false);
    this.registerDestructibles("rock", stones, stoneMeshes, { radius: 1.0 });
  }

  buildVillage() {
    for (const [index, building] of BUILDINGS.entries()) {
      const house = new THREE.Group();
      house.position.set(building.x, 0, building.z);
      house.rotation.y = building.rotation;
      house.scale.setScalar(8);
      this.scene.add(house);
      const base = building.timber ? "wall-wood" : "wall";
      for (const offset of [-0.5, 0.5]) {
        this.model(base, 0.5, 0, offset, 1, 0, house);
        this.model("wall-window-shutters", -0.5, 0, offset, 1, Math.PI, house);
        this.model(offset < 0 ? "wall-window-shutters" : "wall-door",
          offset, 0, 0.5, 1, -Math.PI / 2, house);
        this.model(base, offset, 0, -0.5, 1, Math.PI / 2, house);
      }
      const roof = this.model("roof-gable-end", 0, 1, 0, 1, 0, house);
      roof.scale.set(2, 1.6, 2);
      this.model("chimney", -0.4, 1.45, -0.35, 0.8, 0, house);
      this.model(building.timber ? "banner-green" : "banner-red",
        -0.45, 0.72, 1.02, 0.7, -Math.PI / 2, house);
      const boards = new THREE.Group();
      house.add(boards);
      for (const angle of [-0.6, 0.6]) {
        const board = this.mesh(new THREE.BoxGeometry(1.3, 0.13, 0.08),
          this.material(0x544235), 0, 0.5, 1.03, boards);
        board.rotation.z = angle;
      }
      const restored = new THREE.Group();
      house.add(restored);
      restored.visible = false;
      this.mesh(new THREE.SphereGeometry(0.13, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffd479 }), 0, 0.85, 1.05, restored);
      for (const x of [-0.7, 0.7]) {
        const flowers = normalized(this.models.Flowers, 0.22);
        flowers.position.set(x, 0, 1.2);
        restored.add(flowers);
      }
      const plaque = servicePlaque(this, house, BUILDING_SERVICES[index],
        { x: 0.2, y: 1.18, z: 1.1, width: 0.95 });
      const frame = this.mesh(new THREE.PlaneGeometry(1.03, 0.44),
        new THREE.MeshBasicMaterial({ color: 0x617080, side: THREE.DoubleSide }),
        0.2, 1.18, 1.09, house);
      plaque.userData.frame = frame;
      this.restorations.push({ boards, restored, plaque, frame });
      this.registerDestructibleObject("building", house, {
        x: building.x, z: building.z, radius: 9, source: building, syncId: `b:${index}`, plaque,
      });
    }
    const fountain = this.model("fountain-round-detail", 0, 0, -7, 4.2);
    this.registerDestructibleObject("fountain", fountain, { x: 0, z: -7, radius: 4.5, collidable: true, collisionRadius: 3.4, height: 2.2, syncId: "fountain" });
    const stallRed = this.model("stall-red", -15, 0, 10, 5, Math.PI / 2);
    this.registerDestructibleObject("stall", stallRed, { x: -15, z: 10, radius: 3.5, collidable: true, halfW: 2.5, halfD: 2.5, height: 6.18 });
    const stallGreen = this.model("stall-green", 17, 0, 13, 5, -Math.PI / 2);
    this.registerDestructibleObject("stall", stallGreen, { x: 17, z: 13, radius: 3.5, collidable: true, halfW: 2.5, halfD: 2.5, height: 6.18 });
    // Wooden stepping crates beside both tall Market Canopies so players easily climb 0 -> 3.0 -> 6.18
    const crateWood = this.material(0x9a6d3f, { roughness: 0.88, metalness: 0.04 });
    const crateTrim = this.material(0x634323, { roughness: 0.9, metalness: 0.05 });
    for (const [cx, cz] of [[-15, 14.0], [17, 17.0]]) {
      const stepGroup = new THREE.Group();
      stepGroup.position.set(cx, 0, cz);
      this.mesh(new THREE.BoxGeometry(3.0, 3.0, 2.8), crateWood, 0, 1.5, 0, stepGroup).castShadow = true;
      this.mesh(new THREE.BoxGeometry(3.15, 0.24, 2.95), crateTrim, 0, 2.9, 0, stepGroup);
      this.mesh(new THREE.BoxGeometry(3.15, 0.24, 2.95), crateTrim, 0, 1.5, 0, stepGroup);
      this.scene.add(stepGroup);
      this.registerDestructibleObject("crate", stepGroup, {
        x: cx, z: cz, radius: 2.2, collidable: true, halfW: 1.55, halfD: 1.45, height: 3.0,
      });
    }
    const stallBench = this.model("stall-bench", -13, 0, 17, 4, Math.PI / 2);
    this.registerDestructibleObject("stall", stallBench, { x: -13, z: 17, radius: 2.5, collidable: true, halfW: 1.88, halfD: 0.52, height: 0.90 });
    const cart = this.model("cart", 37, 0, -11, 4.5, -0.4);
    this.registerDestructibleObject("cart", cart, { x: 36.80, z: -10.84, radius: 3.5, collidable: true, halfW: 2.01, halfD: 3.02, height: 2.41, rotationY: -0.4 });
    for (const x of [-59, 59]) {
      const fences = [];
      for (let z = -32; z <= 32; z += 6) {
        if (Math.abs(z) > 9) fences.push({ x, z, scale: 6 });
      }
      const fenceMeshes = instances(this.scene, this.models.fence, fences);
      this.registerDestructibles("fence", fences, fenceMeshes, {
        collidable: true, radius: 2.2, halfW: 0.28, halfD: 3.0, height: 2.28, offsetX: 2.775,
      });
    }
    for (const [x, z] of [[-11, 23], [12, -22], [-60, -40], [50, 25], [57, -61]]) {
      const lamp = new THREE.Group();
      this.scene.add(lamp);
      const pole = this.mesh(new THREE.CylinderGeometry(0.18, 0.25, 7, 6),
        this.material(0x5a4031), x, 3.5, z, lamp);
      pole.castShadow = true;
      this.model("lantern", x, 6.6, z, 3, 0, lamp);
      const glow = this.mesh(new THREE.SphereGeometry(0.25, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffce78 }), x, 6.8, z, lamp);
      this.animated.push({ object: glow, type: "glow", base: 0.25 });
      this.registerDestructibleObject("lantern", lamp, { x, z, radius: 2.0, collidable: true, collisionRadius: 0.45, height: 11.2 });
    }
    for (const [x, z, text] of [[-57, -40, "WHISPERING FOREST"], [46, 25, "MIRRORWATER"],
      [57, -61, "CRYSTAL RUINS"]]) this.sign(x, z, text);
  }

  sign(x, z, text, destructible = true) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#49382a";
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = "#c8a66b";
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 502, 86);
    ctx.fillStyle = "#fff1ca";
    ctx.font = "bold 30px Georgia";
    ctx.textAlign = "center";
    ctx.fillText(text, 256, 59);
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    const group = new THREE.Group();
    this.scene.add(group);
    this.mesh(new THREE.BoxGeometry(0.3, 5, 0.3),
      this.material(0x5a4031), x, 2.5, z, group);
    const board = this.mesh(new THREE.PlaneGeometry(7, 1.4),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }), x, 4.6, z, group);
    board.rotation.y = -0.4;
    this.animated.push({ object: board, type: "billboard" });
    if (destructible) this.registerDestructibleObject("sign", group, { x, z, radius: 2.5 });
    return group;
  }

  buildLake() {
    const shore = this.mesh(new THREE.CircleGeometry(1, 64), this.material(0xb0a076),
      LAKE.x, -0.01, LAKE.z);
    shore.rotation.x = -Math.PI / 2;
    shore.scale.set(LAKE.rx + 2, LAKE.rz + 2, 1);
    const water = this.mesh(new THREE.CircleGeometry(1, 64),
      this.material(0x418f9f, { transparent: true, opacity: 0.86, roughness: 0.28,
        metalness: 0.25 }), LAKE.x, 0.04, LAKE.z);
    water.rotation.x = -Math.PI / 2;
    water.scale.set(LAKE.rx, LAKE.rz, 1);
    this.water = water;
    const wood = this.material(0x876443);
    for (let z = LAKE.z - 26; z <= LAKE.z + 26; z += 2) {
      const seg = new THREE.Group();
      this.scene.add(seg);
      this.mesh(new THREE.BoxGeometry(6, 0.16, 1.8), wood, LAKE.x, 0.11, z, seg).castShadow = true;
      for (const side of [-3, 3]) {
        this.mesh(new THREE.BoxGeometry(0.17, 0.17, 2), wood, LAKE.x + side, 2, z, seg);
        if (z % 4 === 2) {
          this.mesh(new THREE.BoxGeometry(0.25, 2.6, 0.25), wood, LAKE.x + side, 1, z, seg);
        }
      }
      this.registerDestructibleObject("bridge", seg, { x: LAKE.x, z, radius: 3.2 });
    }
    for (let i = 0; i < 5; i++) {
      const ring = this.mesh(new THREE.RingGeometry(2.8, 2.85, 48),
        new THREE.MeshBasicMaterial({ color: 0x9bd8cf, transparent: true, opacity: 0.3,
          side: THREE.DoubleSide, depthWrite: false }),
        LAKE.x - 14 + i * 6, 0.09, LAKE.z + (i % 2 ? 8 : -7));
      ring.rotation.x = -Math.PI / 2;
      this.animated.push({ object: ring, type: "ripple", offset: i });
    }
  }

  buildRuins() {
    const platform = this.mesh(new THREE.CircleGeometry(27, 9),
      this.material(0x929484), 94, 0.015, -85);
    platform.rotation.x = -Math.PI / 2;
    for (const [index, wall] of RUIN_WALLS.entries()) {
      const model = normalized(this.models["wall-broken"], 10);
      model.position.set(wall.x, 0, wall.z);
      model.rotation.y = wall.rotation + Math.PI / 2;
      this.scene.add(model);
      this.registerDestructibleObject("wall", model, { x: wall.x, z: wall.z, radius: 5, source: wall, syncId: `r:${index}` });
    }
    const arch = this.model("wall-arch", 79, 0, -85, 12, Math.PI / 2);
    this.registerDestructibleObject("arch", arch, { x: 83.2, z: -90.4, radius: 5 });
    const archEntry = this.destructibles[this.destructibles.length - 1];
    this.registerSolidProp({ x: 83.2, z: -90.4, halfW: 1.8, halfD: 0.6, height: 12.0, parentEntry: archEntry, kind: "arch-pier" });
    for (const [x, z] of [[83, -68], [104, -105], [112, -65]]) {
      const pillar = this.model("pillar-stone", x, 0, z, 8);
      this.registerDestructibleObject("pillar", pillar, { x, z, radius: 2.5, collidable: true, halfW: 0.64, halfD: 0.64, height: 8.0 });
    }
    for (let i = 0; i < 5; i++) {
      const angle = i * Math.PI * 2 / 5;
      const cx = 94 + Math.cos(angle) * 7, cz = -85 + Math.sin(angle) * 7;
      const r = 2 + (i % 2);
      const crystal = this.mesh(new THREE.OctahedronGeometry(r, 0),
        this.material(0x73d8d4, { emissive: 0x176975, emissiveIntensity: 0.6,
          metalness: 0.25, roughness: 0.3 }), cx, 4, cz);
      crystal.scale.y = 1.8;
      this.animated.push({ object: crystal, type: "crystal", offset: i });
      this.registerDestructibleObject("crystal", crystal, { x: cx, z: cz, y: 0, radius: r + 0.5, collidable: true, collisionRadius: r, height: 4 + r * 1.8 });
    }
    const brokenFence = this.model("fence-broken", 113, 0, -58, 7, Math.PI / 2);
    this.registerDestructibleObject("fence", brokenFence, { x: 113, z: -60.61, radius: 3, collidable: true, halfW: 3.5, halfD: 0.89, height: 2.66 });
  }

  buildScenery() {
    const scenery = this.scenery;
    const treeNames = ["tree", "tree-high", "tree-crooked", "tree-high-round"];
    treeNames.forEach((name, index) => {
      const baseH = 15 + index * 2;
      const placements = scenery.trees.filter((_, i) => i % 4 === index);
      for (const p of placements) {
        p.colliderHeight = baseH * (p.scale || 1);
        p.colliderRadius = Math.max(0.8, 0.6 + (p.scale || 1) * 0.6);
      }
      const meshes = instances(this.scene, normalized(this.models[name], baseH), placements);
      this.registerDestructibles("tree", placements, meshes, { collidable: true, radius: 1.6 });
    });
    const rockMeshes = instances(this.scene, normalized(this.models["rock-large"], 3), scenery.rocks);
    this.registerDestructibles("rock", scenery.rocks, rockMeshes, {
      collidable: true,
      radius: 1.8,
      collisionRadius: p => 1.95 * (p.scale || 1),
      height: p => 3.0 * (p.scale || 1),
    });
    const bushMeshes = instances(this.scene, normalized(this.models.Bush_1, 2.5), scenery.bushes);
    this.registerDestructibles("bush", scenery.bushes, bushMeshes, { radius: 1.4 });
    const grassMeshes = instances(this.detail, normalized(this.models.Grass, 1.1), scenery.grass, false);
    this.registerDestructibles("grass", scenery.grass, grassMeshes, { radius: 0.9 });
    const flowerMeshes = instances(this.detail, normalized(this.models.Flowers, 1.4), scenery.flowers, false);
    this.registerDestructibles("flower", scenery.flowers, flowerMeshes, { radius: 0.9 });
    const random = seededRandom(122);
    const points = new Float32Array(180 * 3);
    for (let i = 0; i < points.length; i += 3) {
      points[i] = (random() * 2 - 1) * 130;
      points[i + 1] = 1 + random() * 10;
      points[i + 2] = (random() * 2 - 1) * 130;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(points, 3));
    this.motes = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xffe6ab, size: 0.22, transparent: true, opacity: 0.6, depthWrite: false,
    }));
    this.detail.add(this.motes);
  }

  buildHorizon() {
    const random = seededRandom(503);
    const mountains = [];
    const limit = this.map?.limit || 165;
    for (let i = 0; i < 36; i++) {
      const angle = i * Math.PI * 2 / 36;
      const s = Math.sin(angle), c = Math.cos(angle);
      const scale = 1 + random();
      const ring = (limit + 52) / Math.max(Math.abs(s), Math.abs(c));
      mountains.push({ x: s * ring, z: c * ring, scale, rotation: angle });
    }
    const mountain = new THREE.Mesh(new THREE.ConeGeometry(23, 60, 5),
      this.material(0x687c77));
    mountain.position.y = 18;
    instances(this.scene, mountain, mountains, false);
    const cloud = new THREE.Mesh(new THREE.SphereGeometry(10, 7, 5),
      this.material(0xffead3, { flatShading: true }));
    cloud.scale.set(2.5, 0.6, 1);
    instances(this.scene, cloud, Array.from({ length: 18 }, (_, i) => ({
      x: Math.sin(i * 2.4) * 190, y: 85 + i % 4 * 6,
      z: Math.cos(i * 2.4) * 190, scale: 1 + i % 3 * 0.25,
    })), false);
  }

  buildAdventure() {
    const arena = this.mesh(new THREE.RingGeometry(10.5, 11, 48),
      new THREE.MeshBasicMaterial({ color: 0x9d87cc, transparent: true, opacity: 0.65,
        side: THREE.DoubleSide }), BOSS.x, 0.06, BOSS.z);
    arena.rotation.x = -Math.PI / 2;
    this.sign(BOSS.x - 8, BOSS.z + 14, "OPTIONAL: CRYSTAL WARDEN");
  }

  buildPlatformsAndRamps(map = this.map) {
    return buildPlatformsAndRamps(this, map);
  }

  getSurfaceHeight(x, z, fromY = 0) {
    return evaluateSurfaceHeight(this.map, x, z, fromY);
  }

  getChestElevation(chest) {
    if (!chest) return 0;
    if (Number.isFinite(chest.y)) return chest.y;
    return evaluateSurfaceHeight(this.map, chest.x, chest.z, 20).y;
  }

  setAdventure(data) {
    this.restorations.forEach(({ boards, restored, frame }, index) => {
      boards.visible = index >= data.passed.length;
      restored.visible = !boards.visible;
      frame.material.color.setHex(boards.visible ? 0x617080 : 0xff9900);
    });
    this.chests.forEach(chest => {
      const opened = data.chests.includes(chest.id);
      if (chest.group?.position) chest.group.position.y = this.getChestElevation(chest);
      chest.lid.rotation.x = opened ? -1.15 : 0;
      chest.glow.visible = !opened;
    });
  }

  _initDestructiblePools() {
    this._debrisCursor = 0;
    this._debrisActive = 0;
    this._debrisSlots = Array.from({ length: DEBRIS_CAPACITY }, () => ({
      active: false, age: 0, life: 0.9,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0, vr: 0, scale: 1,
    }));
    this._scorchCursor = 0;
    this._scorchActive = 0;
    this._scorchSlots = Array.from({ length: SCORCH_CAPACITY }, () => ({
      active: false, age: 0, life: 10, x: 0, z: 0, radius: 3,
    }));
    const zeroMatrix = getZeroMatrix();
    const debrisGeo = new THREE.BoxBufferGeometry(0.65, 0.5, 0.65);
    const debrisMat = new THREE.MeshStandardMaterial({ color: 0x8d7b62, roughness: 0.88, metalness: 0.05 });
    this.debrisPool = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_CAPACITY);
    debrisGeo.setAttribute("mapInstanceMatrix", this.debrisPool.instanceMatrix);
    for (let i = 0; i < DEBRIS_CAPACITY; i++) this.debrisPool.setMatrixAt(i, zeroMatrix);
    this.debrisPool.frustumCulled = false;
    this.debrisPool.instanceMatrix.needsUpdate = true;
    this.scene.add(this.debrisPool);

    const scorchGeo = new THREE.CircleBufferGeometry(1, 20);
    scorchGeo.rotateX(-Math.PI / 2);
    const scorchMat = new THREE.MeshBasicMaterial({
      color: 0x1a1612, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
    });
    this.scorchPool = new THREE.InstancedMesh(scorchGeo, scorchMat, SCORCH_CAPACITY);
    scorchGeo.setAttribute("mapInstanceMatrix", this.scorchPool.instanceMatrix);
    for (let i = 0; i < SCORCH_CAPACITY; i++) this.scorchPool.setMatrixAt(i, zeroMatrix);
    this.scorchPool.frustumCulled = false;
    this.scorchPool.visible = false;
    this.scorchPool.instanceMatrix.needsUpdate = true;
    this.scene.add(this.scorchPool);
  }

  setLowQuality(low) {
    this._low = typeof low === "function" ? low : () => Boolean(low);
  }

  setOnStructureDestroyed(fn) {
    this._onStructureDestroyed = typeof fn === "function" ? fn : null;
  }

  _captureInstanceMatrix(mesh, index, p) {
    if (typeof THREE?.Matrix4 !== "function") return null;
    const matrix = new THREE.Matrix4();
    if (typeof mesh?.getMatrixAt === "function") {
      mesh.getMatrixAt(index, matrix);
      return matrix;
    }
    if (mesh?.instanceMatrix?.array && mesh.instanceMatrix.array.length >= (index + 1) * 16) {
      if (typeof matrix.fromArray === "function") {
        matrix.fromArray(mesh.instanceMatrix.array, index * 16);
      } else {
        matrix.elements = Array.from(mesh.instanceMatrix.array.slice(index * 16, index * 16 + 16));
      }
      return matrix;
    }
    if (Array.isArray(mesh?.matrices?.[index])) {
      matrix.elements = [...mesh.matrices[index]];
      return matrix;
    }
    const dummy = this._vfxDummy;
    if (dummy) {
      dummy.position.set(p.x, p.y || 0, p.z);
      dummy.rotation.set(0, p.rotation || 0, 0);
      dummy.scale.setScalar(p.scale || 1);
      dummy.updateMatrix();
      return matrix.copy(dummy.matrix);
    }
    return matrix;
  }

  registerSolidProp({
    x, z, y = 0, radius = 1.5, collisionRadius = null, halfW = null, halfD = null,
    height = null, rotationY = 0, parentEntry = null, kind = "solid",
  } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    if (!this.solidProps) this.solidProps = [];
    const prop = {
      x,
      z,
      y: Number.isFinite(y) ? y : 0,
      kind,
      radius,
      collisionRadius: Number.isFinite(collisionRadius) ? collisionRadius : radius,
      halfW: Number.isFinite(halfW) ? halfW : null,
      halfD: Number.isFinite(halfD) ? halfD : null,
      height: Number.isFinite(height) && height > 0 ? height : null,
      rotationY: Number.isFinite(rotationY) ? rotationY : 0,
      parentEntry: parentEntry || null,
      destroyed: false,
    };
    this.solidProps.push(prop);
    return prop;
  }

  registerDestructibles(kind, placements, meshes, {
    collidable = false, radius = null, collisionRadius = null, halfW = null, halfD = null,
    height = null, rotationY = null, offsetX = 0, offsetZ = 0, recoverAfter = null,
  } = {}) {
    if (!placements?.length || !meshes?.length) return 0;
    if (collidable && !this.solidProps) this.solidProps = [];
    const resolveNum = (val, p) => {
      const res = typeof val === "function" ? val(p) : val;
      return Number.isFinite(res) ? res : null;
    };
    let count = 0;
    for (let index = 0; index < placements.length; index++) {
      const p = placements[index];
      const baseRadius = radius ?? ((p.scale || 1) * (collidable ? 1.5 : 1.0));
      const resolvedCollisionRadius = resolveNum(collisionRadius, p) ?? baseRadius;
      const resolvedHalfW = resolveNum(halfW, p);
      const resolvedHalfD = resolveNum(halfD, p);
      const resolvedHeight = resolveNum(height, p);
      const resolvedRotY = resolveNum(rotationY, p) ?? 0;
      const ox = resolveNum(offsetX, p) ?? 0;
      const oz = resolveNum(offsetZ, p) ?? 0;
      const pRot = Number(p.rotation) || 0;
      const c = Math.cos(pRot);
      const s = Math.sin(pRot);
      const wx = p.x + ox * c + oz * s;
      const wz = p.z - ox * s + oz * c;
      const entry = {
        x: wx,
        z: wz,
        y: p.y || 0,
        kind,
        radius: baseRadius,
        collisionRadius: resolvedCollisionRadius,
        halfW: resolvedHalfW,
        halfD: resolvedHalfD,
        height: resolvedHeight !== null && resolvedHeight > 0 ? resolvedHeight : null,
        rotationY: resolvedRotY,
        collidable,
        destroyed: false,
        destroyedAge: 0,
        recoverAfter: recoverAfter ?? DESTRUCTIBLE_RECOVER_SECONDS,
        source: p,
        meshRefs: meshes.map(mesh => ({ mesh, index, matrix: this._captureInstanceMatrix(mesh, index, p) })),
      };
      this.destructibles.push(entry);
      if (collidable && kind !== "tree" && kind !== "palm") {
        this.solidProps.push(entry);
      }
      count++;
    }
    return count;
  }

  registerDestructibleObject(kind, object, {
    x, z, y = 0, radius = 4, collisionRadius = null, halfW = null, halfD = null, height = null,
    rotationY = 0, source = null, collidable = false, syncId = null, plaque = null, recoverAfter = null,
  } = {}) {
    const objects = Array.isArray(object) ? object.filter(Boolean) : (object ? [object] : []);
    if (!objects.length) return 0;
    const entry = {
      x,
      z,
      y,
      kind,
      radius,
      collisionRadius: Number.isFinite(collisionRadius) ? collisionRadius : radius,
      halfW: Number.isFinite(halfW) ? halfW : null,
      halfD: Number.isFinite(halfD) ? halfD : null,
      height: Number.isFinite(height) && height > 0 ? height : null,
      rotationY: Number.isFinite(rotationY) ? rotationY : 0,
      collidable,
      destroyed: false,
      destroyedAge: 0,
      recoverAfter: recoverAfter ?? (kind === "aws-sign" ? AWS_SIGN_RECOVER_SECONDS : DESTRUCTIBLE_RECOVER_SECONDS),
      source,
      syncId: syncId || null,
      plaque: plaque || null,
      object: objects.length === 1 ? objects[0] : null,
      objects,
    };
    this.destructibles.push(entry);
    if (collidable && !["building", "wall", "fountain", "obstacle", "tower"].includes(kind)) {
      if (!this.solidProps) this.solidProps = [];
      this.solidProps.push(entry);
    }
    return 1;
  }

  _spawnDebris(x, y, z, count) {
    if (!this.debrisPool || !count) return;
    for (let i = 0; i < count; i++) {
      const slot = this._debrisSlots[this._debrisCursor];
      this._debrisCursor = (this._debrisCursor + 1) % DEBRIS_CAPACITY;
      if (!slot.active) this._debrisActive++;
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 8;
      slot.active = true;
      slot.age = 0;
      slot.life = 0.75 + Math.random() * 0.35;
      slot.x = x + (Math.random() - 0.5) * 1.4;
      slot.y = y + Math.random() * 1.8;
      slot.z = z + (Math.random() - 0.5) * 1.4;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 6 + Math.random() * 8;
      slot.vz = Math.sin(angle) * speed;
      slot.rx = Math.random() * Math.PI;
      slot.ry = Math.random() * Math.PI;
      slot.rz = Math.random() * Math.PI;
      slot.vr = (Math.random() > 0.5 ? 1 : -1) * (4 + Math.random() * 6);
      slot.scale = 0.65 + Math.random() * 0.9;
    }
  }

  _spawnScorch(x, z, radius) {
    if (!this.scorchPool || this._low()) return;
    const slot = this._scorchSlots[this._scorchCursor];
    this._scorchCursor = (this._scorchCursor + 1) % SCORCH_CAPACITY;
    if (!slot.active) this._scorchActive++;
    slot.active = true;
    slot.age = 0;
    slot.life = 10;
    slot.x = x;
    slot.z = z;
    slot.radius = Math.max(2, Math.min(14, radius));
    const dummy = this._vfxDummy;
    dummy.position.set(x, 0.05, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(slot.radius, 1, slot.radius);
    dummy.updateMatrix();
    this.scorchPool.setMatrixAt(
      (this._scorchCursor + SCORCH_CAPACITY - 1) % SCORCH_CAPACITY,
      dummy.matrix,
    );
    this.scorchPool.instanceMatrix.needsUpdate = true;
  }

  _destroyMatching(predicate, { scorch = true, scorchX = 0, scorchZ = 0, scorchRadius = 4, emitSync = true, power = 3 } = {}) {
    if (!this.destructibles.length) return 0;
    const isLow = Boolean(this._low());
    const destroyPower = Number.isFinite(Number(power)) ? Number(power) : 3;
    const dirtyMeshes = new Set();
    const syncIds = new Set();
    let count = 0;
    let debrisBudget = isLow ? 24 : 48;
    let foliageDebrisBudget = isLow ? 4 : 8;
    const perProp = isLow ? 3 : 6;
    const perBig = isLow ? 5 : 10;
    const zeroMatrix = getZeroMatrix();
    for (let i = 0; i < this.destructibles.length; i++) {
      const entry = this.destructibles[i];
      if (entry.destroyed) continue;
      if (destroyPower < 1) {
        const isSmallRock = entry.kind === "rock" && (entry.radius ?? 0) <= 1.5;
        if (!MELEE_DESTRUCTIBLE_KINDS.has(entry.kind) && !isSmallRock) continue;
      } else if (destroyPower < 2 && HEAVY_DESTRUCTIBLE_KINDS.has(entry.kind)) {
        continue;
      } else if (destroyPower < 3 && (CATACLYSMIC_DESTRUCTIBLE_KINDS.has(entry.kind) ||
        (entry.kind === "obstacle" && (entry.source?.height ?? 0) >= 25))) {
        continue;
      }
      if (!predicate(entry)) continue;
      entry.destroyed = true;
      entry.destroyedAge = 0;
      this._destroyedCount = (this._destroyedCount || 0) + 1;
      if (entry.source) entry.source.destroyed = true;
      if (entry.kind === "fountain") this.fountainDestroyed = true;
      if (entry.syncId) syncIds.add(entry.syncId);
      const targets = entry.objects || (entry.object ? [entry.object] : []);
      if (targets.length) {
        for (const obj of targets) {
          obj.visible = false;
          if (obj.userData) obj.userData.destroyed = true;
        }
      } else if (entry.meshRefs) {
        for (const ref of entry.meshRefs) {
          if (!ref.mesh?.setMatrixAt) continue;
          ref.mesh.setMatrixAt(ref.index, zeroMatrix);
          dirtyMeshes.add(ref.mesh);
        }
      }
      if (entry.plaque) {
        entry.plaque.visible = false;
        if (entry.plaque.userData) {
          entry.plaque.userData.destroyed = true;
          if (entry.plaque.userData.frame) entry.plaque.userData.frame.visible = false;
        }
      }
      count++;
      if (entry.kind === "grass" || entry.kind === "flower") {
        if (foliageDebrisBudget > 0) {
          this._spawnDebris(entry.x, entry.y + 0.4, entry.z, 1);
          foliageDebrisBudget--;
        }
      } else if (debrisBudget > 0) {
        const isBig = HEAVY_DESTRUCTIBLE_KINDS.has(entry.kind);
        const chunks = Math.min(isBig ? perBig : perProp, debrisBudget);
        this._spawnDebris(entry.x, entry.y + (isBig ? 2.8 : 1.2), entry.z, chunks);
        debrisBudget -= chunks;
      }
    }
    for (const mesh of dirtyMeshes) mesh.instanceMatrix.needsUpdate = true;
    if (count > 0 && scorch && !isLow) {
      this._spawnScorch(scorchX, scorchZ, scorchRadius);
    }
    if (emitSync && syncIds.size && this._onStructureDestroyed) {
      this._onStructureDestroyed([...syncIds]);
    }
    return count;
  }

  applyDestroyedIds(ids) {
    if (!Array.isArray(ids) || !ids.length || !this.destructibles.length) return 0;
    const targets = new Set(ids.filter(id => typeof id === "string" && id.length > 0));
    if (!targets.size) return 0;
    return this._destroyMatching(
      entry => Boolean(entry.syncId && targets.has(entry.syncId)),
      { scorch: false, emitSync: false },
    );
  }

  destroyInRadius(x, z, radius, opts = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius <= 0) return 0;
    const destroyed = this._destroyMatching(
      entry => Math.hypot(entry.x - x, entry.z - z) <= radius + Math.min(entry.radius || 0, 4) * 0.5,
      { scorch: !this.terrain, scorchX: x, scorchZ: z, scorchRadius: radius, ...opts },
    );
    if (this.terrain && opts.carveGround !== false) {
      const carved = this.terrain.carveBlast(x, z, radius, opts.power ?? 2, {
        spell: opts.spell || "",
        safeCenter: opts.safeCenter || null,
      });
      if (carved.carvedCount > 0 && !this._low?.()) {
        const groundY = this.getTerrainHeight(carved.impactX, carved.impactZ);
        const chunks = Math.min(10, Math.max(3, Math.round(carved.maxDepth * 2.2)));
        this._spawnDebris(carved.impactX, groundY + 0.8, carved.impactZ, chunks);
      }
    }
    return destroyed;
  }

  destroyInCorridor(origin, forward, range, halfWidth, opts = {}) {
    const ox = Number(origin?.x), oz = Number(origin?.z);
    if (!Number.isFinite(ox) || !Number.isFinite(oz) || !Number.isFinite(range) || range <= 0 ||
        !Number.isFinite(halfWidth) || halfWidth <= 0) return 0;
    const oy = Number.isFinite(Number(origin?.y)) ? Number(origin.y) : 0;
    const fyRaw = Number.isFinite(Number(forward?.y)) ? Number(forward.y) : 0;
    const len3 = Math.hypot(forward?.x ?? 0, fyRaw, forward?.z ?? 0) || 1;
    const fy = fyRaw / len3;
    const lenH = Math.hypot(forward?.x, forward?.z) || 1;
    const fx = (forward?.x ?? 0) / lenH;
    const fz = (forward?.z ?? 1) / lenH;
    const scorchX = ox + fx * Math.min(range * 0.5, 18);
    const scorchZ = oz + fz * Math.min(range * 0.5, 18);
    const destroyed = this._destroyMatching(entry => {
      const dx = entry.x - ox;
      const dz = entry.z - oz;
      const along = dx * fx + dz * fz;
      const lateral = Math.abs(dx * fz - dz * fx);
      if (along < -2 || along > range || lateral > halfWidth + Math.min(entry.radius || 0, 4) * 0.5) return false;
      const baseY = Number.isFinite(entry.y) ? entry.y : 0;
      const topY = Number.isFinite(entry.source?.height)
        ? Math.max(baseY, entry.source.height)
        : baseY + (Number.isFinite(entry.height) ? entry.height : (DESTRUCTIBLE_HEIGHTS[entry.kind] ?? 4));
      if (oy > 0.8 && Math.hypot(dx, dz) <= (entry.radius || 0) + 1.5 && baseY <= oy + 0.5) return false;
      if (Math.abs(fy) > 0.06) {
        const horizCos = Math.max(0.2, Math.sqrt(Math.max(0, 1 - fy * fy)));
        const beamY = oy + (fy / horizCos) * Math.max(0, along);
        if (fy > 0) return topY >= beamY - 2.5;
        return beamY <= topY + 3.5 && beamY >= baseY - 4.0;
      }
      if (oy > 0.8 && topY <= oy + 0.8) return false;
      return true;
    }, { scorch: !this.terrain, scorchX, scorchZ, scorchRadius: halfWidth, ...opts });
    if (this.terrain && opts.carveGround !== false) {
      const carved = this.terrain.carveCorridor(origin, forward, range, halfWidth, opts.power ?? 2, { spell: opts.spell || "" });
      if (carved.carvedCount > 0 && !this._low?.()) {
        const groundY = this.getTerrainHeight(carved.impactX, carved.impactZ);
        const chunks = Math.min(10, Math.max(3, Math.round(carved.maxDepth * 2.2)));
        this._spawnDebris(carved.impactX, groundY + 0.8, carved.impactZ, chunks);
      }
    }
    return destroyed;
  }

  _updateDestructiblePools(dt) {
    if (!dt || (!this._debrisActive && !this._scorchActive)) return;
    const dummy = this._vfxDummy;
    const zeroMatrix = getZeroMatrix();
    if (this._debrisActive && this.debrisPool) {
      let dirty = false;
      for (let i = 0; i < DEBRIS_CAPACITY; i++) {
        const s = this._debrisSlots[i];
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.life) {
          s.active = false;
          this._debrisActive--;
          this.debrisPool.setMatrixAt(i, zeroMatrix);
          dirty = true;
          continue;
        }
        s.vy -= DEBRIS_GRAVITY * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        const floorY = (this.terrain ? this.terrain.getHeightAt(s.x, s.z) : 0) + 0.15;
        if (s.y < floorY) {
          s.y = floorY;
          s.vy *= -0.35;
          s.vx *= 0.65;
          s.vz *= 0.65;
        }
        s.rx += s.vr * dt;
        s.ry += s.vr * 0.7 * dt;
        const t = s.age / s.life;
        const shrink = t > 0.55 ? Math.max(0, 1 - (t - 0.55) / 0.45) : 1;
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(s.rx, s.ry, s.rz);
        dummy.scale.setScalar(s.scale * shrink);
        dummy.updateMatrix();
        this.debrisPool.setMatrixAt(i, dummy.matrix);
        dirty = true;
      }
      if (dirty) this.debrisPool.instanceMatrix.needsUpdate = true;
    }
    if (this._scorchActive && this.scorchPool) {
      let dirty = false;
      for (let i = 0; i < SCORCH_CAPACITY; i++) {
        const s = this._scorchSlots[i];
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.life) {
          s.active = false;
          this._scorchActive--;
          this.scorchPool.setMatrixAt(i, zeroMatrix);
          dirty = true;
          continue;
        }
        const t = s.age / s.life;
        if (t > 0.45) {
          const shrink = Math.max(0, 1 - (t - 0.45) / 0.55);
          dummy.position.set(s.x, 0.05, s.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(s.radius * shrink, 1, s.radius * shrink);
          dummy.updateMatrix();
          this.scorchPool.setMatrixAt(i, dummy.matrix);
          dirty = true;
        }
      }
      if (dirty) this.scorchPool.instanceMatrix.needsUpdate = true;
    }
  }

  _updateDestructibleRecovery(dt, player = null, extraPlayers = null, liveActors = null) {
    if (!dt || !this._destroyedCount || !this.destructibles?.length) return 0;
    const dirtyMeshes = new Set();
    let recovered = 0;
    const occupants = [];
    const pushOccupant = actor => {
      if (!actor) return;
      if (actor.alive === false || (Number.isFinite(actor.hp) && actor.hp <= 0)) return;
      const pos = actor._position || actor.position || actor;
      if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.z)) return;
      occupants.push({ x: pos.x, z: pos.z, y: Number.isFinite(pos.y) ? pos.y : null });
    };
    pushOccupant(player);
    if (extraPlayers) {
      for (const p of extraPlayers) pushOccupant(p);
    }
    if (liveActors) {
      for (const a of liveActors) pushOccupant(a);
    }
    for (let i = 0; i < this.destructibles.length; i++) {
      const entry = this.destructibles[i];
      if (!entry.destroyed) continue;
      entry.destroyedAge = (entry.destroyedAge || 0) + dt;
      const recoverAfter = Number.isFinite(entry.recoverAfter) ? entry.recoverAfter : DESTRUCTIBLE_RECOVER_SECONDS;
      if (entry.destroyedAge < recoverAfter) continue;
      const blocksWalk = entry.collidable || entry.kind === "building" || entry.kind === "wall" ||
        entry.kind === "fountain" || entry.kind === "obstacle" || entry.kind === "tower" || entry.kind === "arch" ||
        entry.kind === "platform" || entry.kind === "ramp";
      if (blocksWalk && occupants.length) {
        const clearance = Math.max(
          entry.radius || 2,
          entry.collisionRadius || 0,
          Math.hypot(entry.halfW || 0, entry.halfD || 0),
        ) + 4;
        const baseY = Number.isFinite(entry.y) ? entry.y : 0;
        const height = Number.isFinite(entry.height)
          ? entry.height
          : (Number.isFinite(entry.source?.height) ? entry.source.height : (DESTRUCTIBLE_HEIGHTS[entry.kind] ?? 5));
        if (occupants.some(occ => {
          if (Math.hypot(occ.x - entry.x, occ.z - entry.z) >= clearance) return false;
          if (occ.y !== null) {
            return occ.y < baseY + height + 1.0 && occ.y + 4.0 > baseY - 0.5;
          }
          return true;
        })) continue;
      }
      entry.destroyed = false;
      entry.destroyedAge = 0;
      this._destroyedCount = Math.max(0, (this._destroyedCount || 1) - 1);
      if (entry.source && !this.destructibles.some(other => other !== entry && other.source === entry.source && other.destroyed)) {
        entry.source.destroyed = false;
      }
      if (entry.kind === "fountain") this.fountainDestroyed = false;
      const targets = entry.objects || (entry.object ? [entry.object] : []);
      if (targets.length) {
        for (const obj of targets) {
          obj.visible = true;
          if (obj.userData) obj.userData.destroyed = false;
        }
      } else if (entry.meshRefs) {
        for (const ref of entry.meshRefs) {
          if (!ref.mesh?.setMatrixAt || !ref.matrix) continue;
          ref.mesh.setMatrixAt(ref.index, ref.matrix);
          dirtyMeshes.add(ref.mesh);
        }
      }
      if (entry.plaque) {
        if (entry.plaque.userData) entry.plaque.userData.destroyed = false;
        entry.plaque.visible = true;
        if (entry.plaque.userData?.frame) entry.plaque.userData.frame.visible = true;
      }
      recovered++;
    }
    for (const mesh of dirtyMeshes) mesh.instanceMatrix.needsUpdate = true;
    return recovered;
  }

  update(time, player, camera, dt = 0, extraPlayers = null, liveActors = null) {
    const stepDt = dt > 0 ? Math.min(0.1, dt) :
      (this._lastTime !== undefined && Number.isFinite(time) ? Math.min(0.1, Math.max(0, time - this._lastTime)) : 0);
    if (Number.isFinite(time)) this._lastTime = time;
    this._updateDestructiblePools?.(stepDt);
    this._updateDestructibleRecovery?.(stepDt, player, extraPlayers, liveActors);
    this.terrain?.update?.(stepDt);
    if (camera && player) {
      const cullSq = Math.pow(Math.min(this.map.fogFar || 220, 140), 2);
      for (const plaque of this.servicePlaques) {
        if (plaque.userData?.destroyed || (plaque.parent && plaque.parent.visible === false)) {
          plaque.visible = false;
          if (plaque.userData?.frame) plaque.userData.frame.visible = false;
          continue;
        }
        plaque.getWorldPosition(this.plaquePoint);
        const dx = this.plaquePoint.x - player.x;
        const dz = this.plaquePoint.z - player.z;
        if (dx * dx + dz * dz > cullSq) {
          plaque.visible = false;
          if (plaque.userData.frame) plaque.userData.frame.visible = false;
          continue;
        }
        if (plaque.userData.awsLandmark || plaque.parent === this.scene) {
          plaque.rotation.y = Math.atan2(camera.position.x - this.plaquePoint.x,
            camera.position.z - this.plaquePoint.z);
        }
        const width = plaque.userData.awsWidth * plaque.matrixWorld.getMaxScaleOnAxis();
        plaque.visible = !plaqueObscuresPlayer(this.plaquePoint, width, camera.position, player);
        if (plaque.userData.frame) plaque.userData.frame.visible = plaque.visible;
      }
    }
    this.animated.forEach(item => {
      const { object, fx, type, offset = 0 } = item;
      if (type === "astral-gate") {
        fx?.update?.(stepDt);
      } else if (type === "billboard") {
        if (camera?.position && object?.position && object?.rotation) {
          object.rotation.y = Math.atan2(
            camera.position.x - object.position.x,
            camera.position.z - object.position.z,
          );
        }
      } else if (type === "crystal") {
        object.rotation.y = time * 0.3 + offset;
        object.position.y = 4 + Math.sin(time * 1.4 + offset) * 0.5;
      } else if (type === "ripple") {
        object.scale.setScalar(1 + ((time * 0.2 + offset * 0.3) % 1) * 1.5);
      } else {
        if (!Number.isFinite(item._baseScale)) {
          item._baseScale = (Number.isFinite(object?.scale?.x) && object.scale.x > 0) ? object.scale.x : 1;
        }
        const amp = item._baseScale > 5 ? 0.015 : 0.12;
        object.scale.setScalar(item._baseScale * (1 + Math.sin(time * 3) * amp));
      }
    });
    if (this.motes) this.motes.position.y = Math.sin(time * 0.25) * 0.6;
    if (player) this.detail.visible = Math.abs(player.x) < this.map.limit && Math.abs(player.z) < this.map.limit;
  }

  _blocksSolidProp(x, z, margin = 1.0) {
    if (!this.solidProps?.length) return false;
    return this.solidProps.some(p => {
      if (p.destroyed || p.parentEntry?.destroyed) return false;
      // Overhead-only props (e.g. gate lintels at y >= 5.0) leave the walk-under opening pass-through in 2D
      if (p.kind === "gate-lintel" || (Number.isFinite(p.y) && p.y >= 5.0)) return false;
      if (Number.isFinite(p.halfW) && Number.isFinite(p.halfD)) {
        const dx = x - p.x;
        const dz = z - p.z;
        const rot = Number(p.rotationY) || 0;
        if (Math.abs(rot) > 1e-4) {
          const c = Math.cos(rot);
          const s = Math.sin(rot);
          const lx = dx * c - dz * s;
          const lz = dx * s + dz * c;
          return Math.abs(lx) < p.halfW + margin && Math.abs(lz) < p.halfD + margin;
        }
        return Math.abs(dx) < p.halfW + margin && Math.abs(dz) < p.halfD + margin;
      }
      const r = Number.isFinite(p.collisionRadius) ? p.collisionRadius : (p.radius || 1.5);
      return Math.hypot(x - p.x, z - p.z) < r + margin;
    });
  }

  canWalk(x, z) {
    if (this._blocksSolidProp(x, z)) return false;
    if (this.map.id !== "village") return isMapWalkable(this.map, x, z) &&
      !this.scenery.trees.some(tree => {
        if (tree.destroyed) return false;
        const tx = Number.isFinite(tree.colliderX) ? tree.colliderX : tree.x;
        const tz = Number.isFinite(tree.colliderZ) ? tree.colliderZ : tree.z;
        const tr = Number.isFinite(tree.colliderRadius) ? tree.colliderRadius + 0.7 : (1.1 + (tree.scale || 0.6) * 0.9);
        return Math.hypot(x - tx, z - tz) < tr;
      });
    return isWalkable(x, z, 1.5, this.scenery.trees, { skipFountain: this.fountainDestroyed }) &&
      !this.chests.some(chest => Math.hypot(x - chest.x, z - chest.z) < 2);
  }
}
