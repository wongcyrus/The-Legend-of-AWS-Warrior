import assert from "node:assert/strict";
import test from "node:test";
import {
  MeleeAttackVfxManager,
  MELEE_COMBO_PROFILES,
  MELEE_COMBO_WINDOW_SEC,
  MELEE_FINISH_COLORS,
  buildImpactStarburstGeometry,
} from "../v2/melee-vfx.js";

function createMockThree() {
  const counts = {
    bufferGeo: 0,
    boxGeo: 0,
    shaderMat: 0,
    basicMat: 0,
    mesh: 0,
    disposedGeo: 0,
    disposedMat: 0,
  };

  class Color {
    constructor(hex = 0xffffff) { this.hex = hex; }
    setHex(h) { this.hex = h; return this; }
  }

  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.needsUpdate = false;
      this.usage = null;
    }
    setUsage(u) { this.usage = u; }
    setXYZ(idx, x, y, z) {
      const o = idx * 3;
      this.array[o] = x;
      this.array[o + 1] = y;
      this.array[o + 2] = z;
    }
    setXY(idx, x, y) {
      const o = idx * 2;
      this.array[o] = x;
      this.array[o + 1] = y;
    }
  }

  class Float32BufferAttribute extends BufferAttribute {
    constructor(values, itemSize) {
      super(new Float32Array(values), itemSize);
    }
  }

  class BufferGeometry {
    constructor() {
      counts.bufferGeo++;
      this.attributes = {};
      this.index = null;
      this.drawRange = { start: 0, count: Infinity };
      this.disposed = false;
    }
    setAttribute(name, attr) { this.attributes[name] = attr; }
    setIndex(idx) { this.index = idx; }
    setDrawRange(start, count) { this.drawRange = { start, count }; }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        counts.disposedGeo++;
      }
    }
  }

  class BoxGeometry {
    constructor(...args) {
      counts.boxGeo++;
      this.args = args;
      this.disposed = false;
    }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        counts.disposedGeo++;
      }
    }
  }

  class ShaderMaterial {
    constructor(opts = {}) {
      counts.shaderMat++;
      this.uniforms = opts.uniforms || {};
      this.vertexShader = opts.vertexShader || "";
      this.fragmentShader = opts.fragmentShader || "";
      this.transparent = Boolean(opts.transparent);
      this.depthWrite = opts.depthWrite ?? true;
      this.side = opts.side ?? 0;
      this.disposed = false;
    }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        counts.disposedMat++;
      }
    }
  }

  class MeshBasicMaterial {
    constructor(opts = {}) {
      counts.basicMat++;
      this.color = new Color(opts.color ?? 0xffffff);
      this.opacity = opts.opacity ?? 1;
      this.transparent = Boolean(opts.transparent);
      this.depthWrite = opts.depthWrite ?? true;
      this.side = opts.side ?? 0;
      this.disposed = false;
    }
    dispose() {
      if (!this.disposed) {
        this.disposed = true;
        counts.disposedMat++;
      }
    }
  }

  class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  }

  class Mesh {
    constructor(geometry, material) {
      counts.mesh++;
      this.geometry = geometry;
      this.material = material;
      this.visible = true;
      this.frustumCulled = true;
      this.renderOrder = 0;
      this.position = new Vec3();
      this.scale = new Vec3(1, 1, 1);
      this.rotation = { x: 0, y: 0, z: 0, order: "XYZ" };
      this.onBeforeRender = null;
    }
  }

  class Scene {
    constructor() { this.children = []; }
    add(obj) { this.children.push(obj); }
    remove(obj) {
      const idx = this.children.indexOf(obj);
      if (idx >= 0) this.children.splice(idx, 1);
    }
  }

  return {
    counts,
    scene: new Scene(),
    THREE: {
      Color,
      BufferAttribute,
      Float32BufferAttribute,
      BufferGeometry,
      BoxGeometry,
      ShaderMaterial,
      MeshBasicMaterial,
      Mesh,
      DoubleSide: 2,
      DynamicDrawUsage: 35048,
    },
  };
}

test("buildImpactStarburstGeometry builds standard starburst and heavy flame-lash draw ranges", () => {
  const { THREE } = createMockThree();
  const built = buildImpactStarburstGeometry(THREE);
  assert.ok(built.geometry.attributes.position.array.length > 0);
  assert.ok(built.geometry.attributes.aInk.array.length > 0);
  assert.equal(built.standardRange.start, 0);
  assert.ok(built.standardRange.count > 400, "standard starburst has 39 layered anime spikes");
  assert.equal(built.heavyRange.start, built.standardRange.count);
  assert.ok(built.heavyRange.count > 200, "heavy burst includes core + 4 curved flame lashes");
});

test("MeleeAttackVfxManager cycles 3-hit combo polarities, adds cross-arc on finisher, and resets after combo window", () => {
  const { THREE, scene, counts } = createMockThree();
  const vfx = new MeleeAttackVfxManager(THREE, scene, {
    slashPoolSize: 6,
    impactPoolSize: 4,
    sparkPoolSize: 20,
  });

  const initialMeshes = counts.mesh;

  // Hit 1: right-to-left diagonal slash
  const hit1 = vfx.spawnSwing({ actorId: "local", x: 1, y: 0, z: 2, yaw: 0.4, weapon: "Sword" });
  assert.equal(hit1.combo, 0);
  assert.equal(hit1.finisher, false);
  assert.equal(vfx.getActiveCount().slashes, 1);

  // Hit 2: reverse diagonal slash within combo window
  for (let i = 0; i < 4; i++) vfx.update(0.08);
  assert.equal(vfx.getActiveCount().slashes, 0, "hit 1 slash expired cleanly");
  const hit2 = vfx.spawnSwing({ actorId: "local", x: 1, y: 0, z: 2, yaw: 0.4, weapon: "Sword" });
  assert.equal(hit2.combo, 1);
  assert.equal(hit2.finisher, false);
  assert.equal(vfx.getActiveCount().slashes, 1);

  // Hit 3: golden finisher cleave + vertical counter-slash cross arc
  for (let i = 0; i < 4; i++) vfx.update(0.08);
  const hit3 = vfx.spawnSwing({ actorId: "local", x: 1, y: 0, z: 2, yaw: 0.4, weapon: "Sword" });
  assert.equal(hit3.combo, 2);
  assert.equal(hit3.finisher, true);
  assert.equal(vfx.getActiveCount().slashes, 2, "combo 3 spawns primary cleave + cross-lash arc");

  // After exceeding combo window, combo resets cleanly to 0
  for (let i = 0; i < 20; i++) vfx.update(0.1); // 2.0s > MELEE_COMBO_WINDOW_SEC
  assert.equal(vfx.getActiveCount().total, 0);
  const resetHit = vfx.spawnSwing({ actorId: "local", x: 0, y: 0, z: 0, yaw: 0, weapon: "Sword" });
  assert.equal(resetHit.combo, 0);

  // Zero runtime mesh allocations (pure object pooling)
  assert.equal(counts.mesh, initialMeshes, "pooling must allocate zero meshes during gameplay");
  vfx.dispose();
});

test("MeleeAttackVfxManager spawns starburst impact, directional sparks, and crossed golden parry arcs", () => {
  const { THREE, scene } = createMockThree();
  const vfx = new MeleeAttackVfxManager(THREE, scene, {
    slashPoolSize: 8,
    impactPoolSize: 4,
    sparkPoolSize: 32,
  });

  // Melee impact burst + sparks
  const ok = vfx.spawnImpact({ x: 4, y: 2, z: 6, yaw: 0.2, color: MELEE_FINISH_COLORS.crystal, heavy: true, combo: 2 });
  assert.equal(ok, true);
  const activeAfterHit = vfx.getActiveCount();
  assert.equal(activeAfterHit.impacts, 1);
  assert.ok(activeAfterHit.sparks >= 12, "heavy impact spawns directional sparks");

  // Perfect parry spawns twin crossed arcs + starburst + spark shower
  vfx.spawnParry({ x: 0, y: 2, z: 1, yaw: 0, perfect: true });
  const activeAfterParry = vfx.getActiveCount();
  assert.equal(activeAfterParry.slashes, 2, "perfect parry spawns twin crossed golden arcs");
  assert.equal(activeAfterParry.impacts, 2);

  // All effects expire cleanly back to pool
  for (let i = 0; i < 10; i++) vfx.update(0.06);
  assert.equal(vfx.getActiveCount().total, 0);
  vfx.dispose();
  assert.equal(scene.children.length, 0, "dispose removes all pooled meshes from scene");
});

test("MeleeAttackVfxManager respects weapon finishes, reducedMotion, and remote peer isolation", () => {
  const { THREE, scene } = createMockThree();
  const vfx = new MeleeAttackVfxManager(THREE, scene, {
    reducedMotion: () => true,
  });

  const localSwing = vfx.spawnSwing({ actorId: "local", weapon: "Sword", finish: "verdant" });
  const peerSwing = vfx.spawnSwing({ actorId: "remote:peer-1", weapon: "Sword", finish: "gold" });
  assert.equal(localSwing.combo, 0);
  assert.equal(peerSwing.combo, 0, "remote peers track their own independent combo counters");
  assert.equal(localSwing.color, MELEE_FINISH_COLORS.verdant);
  assert.equal(peerSwing.color, MELEE_FINISH_COLORS.gold);

  // Under reducedMotion, impact skips sparks and finisher skips extra cross-arc
  vfx.spawnImpact({ x: 0, y: 2, z: 0, yaw: 0, heavy: true });
  assert.equal(vfx.getActiveCount().sparks, 0);
  assert.equal(vfx.getActiveCount().impacts, 1);
  vfx.dispose();
});
