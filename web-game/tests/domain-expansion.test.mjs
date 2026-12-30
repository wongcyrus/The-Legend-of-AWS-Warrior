import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import { DomainExpansionManager, DOMAIN_KINDS } from "../v2/domain-expansion.js";

test("DomainExpansionManager spawns all three Shibuya-style realms and transitions barrier -> interior -> restore", () => {
  const scene = new THREE.Scene();
  const mgr = new DomainExpansionManager(THREE, scene);

  for (const kind of DOMAIN_KINDS) {
    const entry = mgr.spawn(kind, { x: 0, y: 0, z: 10 }, { range: 28, duration: 3.0, ownerId: "local" });
    assert.ok(entry, `should spawn ${kind}`);
    assert.equal(entry.kind, kind);

    // Phase 1: early expansion shows obsidian barrier shell, world still visible
    let state = mgr.update(0.12, {
      viewerPos: { x: 0, y: 0, z: 10 },
      camera: { position: { x: 0, y: 20, z: -15 } },
      actors: [{ x: 0, y: 0, z: 10 }],
    });
    assert.equal(state.active, true);
    assert.equal(state.worldHidden, false, `${kind}: world stays visible during opening barrier`);
    assert.equal(entry.outside.visible, true, `${kind}: obsidian barrier visible while expanding`);
    assert.equal(entry.root.visible, false);

    // Phase 2: full expansion switches to interior sky dome + mirror floor and hides world
    for (let i = 0; i < 6; i++) {
      state = mgr.update(0.08, {
        viewerPos: { x: 0, y: 0, z: 10 },
        camera: { position: { x: 0, y: 20, z: -15 } },
        actors: [{ x: 0, y: 0, z: 10 }],
      });
    }
    assert.equal(state.worldHidden, true, `${kind}: full interior hides normal world`);
    assert.equal(entry.root.visible, true, `${kind}: interior sky & mirror floor visible`);
    assert.equal(entry.outside.visible, false);

    // Phase 3: advance past duration -> cleanly disposed and world restored
    for (let i = 0; i < 40; i++) {
      state = mgr.update(0.08, { viewerPos: { x: 0, y: 0, z: 10 } });
    }
    assert.equal(state.active, false);
    assert.equal(state.worldHidden, false, `${kind}: world restored cleanly after domain expires`);
    assert.equal(mgr.active.length, 0);
    assert.equal(scene.children.length, 0, `${kind}: all domain meshes removed from scene`);
  }
});

test("DomainExpansionManager shows expanding obsidian barrier to outside Co-op viewers and switches inside when stepping in", () => {
  const scene = new THREE.Scene();
  const mgr = new DomainExpansionManager(THREE, scene);

  const entry = mgr.spawn("infinite-void", { x: 50, y: 0, z: 50 }, { range: 26, duration: 4.0, ownerId: "peer-9" });
  assert.ok(entry);

  // Advance to full expansion while viewer stands OUTSIDE (distance 60 > 26)
  let state;
  for (let i = 0; i < 8; i++) {
    state = mgr.update(0.08, { viewerPos: { x: 0, y: 0, z: 0 } });
  }
  assert.equal(state.worldHidden, false, "outside viewer keeps seeing normal world");
  assert.equal(entry.outside.visible, true, "outside viewer sees pulsing obsidian barrier dome");
  assert.equal(entry.root.visible, false, "outside viewer does not see interior sky");

  // Viewer walks INSIDE teammate's domain (distance 5 < 26)
  state = mgr.update(0.05, { viewerPos: { x: 48, y: 0, z: 48 } });
  assert.equal(state.worldHidden, true, "stepping inside teammate domain enters its reality");
  assert.equal(entry.root.visible, true);
  assert.equal(entry.outside.visible, false);

  mgr.clear();
  assert.equal(scene.children.length, 0);
});

test("DomainExpansionManager triggers Malevolent Shrine floor rifts and razor slash barrages on pulse", () => {
  const scene = new THREE.Scene();
  const mgr = new DomainExpansionManager(THREE, scene);
  const entry = mgr.spawn("malevolent-shrine", { x: 0, y: 0, z: 0 }, { range: 32, duration: 4.5, ownerId: "local" });
  assert.ok(entry.shrineGate);
  assert.ok(entry.shrineSlashes.length >= 4);

  for (let i = 0; i < 12; i++) {
    mgr.update(0.08, { viewerPos: { x: 0, y: 0, z: 0 } });
  }
  assert.ok(entry.pulseIndex >= 1, "malevolent shrine triggers domain pulses");
  assert.ok(entry.uniforms.uRifts.value[0].z > 0, "domain pulse shears crimson rift into floor");
  assert.ok(entry.shrineSlashes.some(s => s.active), "domain pulse fires sweeping razor slashes");

  mgr.dispose();
  assert.equal(scene.children.length, 0);
});

test("MagicEffects delegates domain, infinite-void, and malevolent-shrine cleanly to DomainExpansionManager", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const { SPELLS, COMBO_COVERAGE } = await import("../v2/magic.js");
  const src = readFileSync(new URL("../v2/magic-effects.js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "")
    .replace("export class MagicEffects", "class MagicEffects") + "\nMagicEffects;";
  const MagicEffects = runInNewContext(src, { THREE, SPELLS, COMBO_COVERAGE });

  const scene = new THREE.Scene();
  const domainExpansion = new DomainExpansionManager(THREE, scene);
  const effects = new MagicEffects(scene, { domainExpansion });

  for (const kind of DOMAIN_KINDS) {
    effects.spawn(kind, { x: 2, y: 0, z: 5, dx: 0, dz: 1 }, { range: 30, duration: 4.5 });
    assert.equal(domainExpansion.active.length, 1, `MagicEffects.spawn(${kind}) spawns DomainExpansionManager entry`);
    assert.equal(domainExpansion.active[0].kind, kind);
  }
  effects.clear();
  assert.equal(domainExpansion.active.length, 0, "MagicEffects.clear() clears active Domain Expansions");
});

test("Malevolent Shrine & Infinite Void visual floor, interior dome, and slashes match COMBO_COVERAGE range 1:1 and sure-hit all monsters inside", async () => {
  const { COMBO_COVERAGE, MagicCombat } = await import("../v2/magic.js");
  const scene = new THREE.Scene();
  const mgr = new DomainExpansionManager(THREE, scene);

  for (const kind of ["malevolent-shrine", "infinite-void"]) {
    const spec = COMBO_COVERAGE[kind];
    assert.ok(spec.range >= 70, `${kind} mythic domain has wide battlefield range (${spec.range})`);
    const entry = mgr.spawn(kind, { x: 10, y: 0, z: -20 }, { range: spec.range, duration: spec.duration, ownerId: "local" });
    assert.equal(entry.radius, spec.range);
    assert.equal(entry.floor.geometry.parameters.radius, spec.range, `${kind}: mirror floor radius matches damage range 1:1`);
    assert.equal(entry.interiorWall.geometry.parameters.radius, spec.range, `${kind}: interior barrier dome matches damage range 1:1`);
    // All shaders must stay WebGL1-safe (no inverse, sampler3D, or fwidth)
    for (const mesh of [entry.floor, entry.interiorWall, entry.outside]) {
      assert.doesNotMatch(
        mesh.material.vertexShader + mesh.material.fragmentShader,
        /\binverse\s*\(|\bsampler3D\b|\bfwidth\s*\(/,
        `${kind}: domain shaders stay WebGL1-safe`,
      );
    }

    let state;
    for (let i = 0; i < 14; i++) {
      state = mgr.update(0.08, { viewerPos: { x: 10, y: 0, z: -20 } });
    }
    assert.equal(state.worldHidden, true);
    assert.equal(state.radius, spec.range);
    assert.deepEqual(state.center, { x: 10, y: 0, z: -20 });
    assert.ok(entry.outside.scale.x <= spec.range + 0.01, `${kind}: outer barrier never exceeds damage range`);

    if (kind === "malevolent-shrine") {
      for (const rift of entry.uniforms.uRifts.value) {
        assert.ok(rift.z <= spec.range, `crimson rift reach (${rift.z}) stays inside radius ${spec.range}`);
      }
      for (const slash of entry.shrineSlashes) {
        if (!slash.active) continue;
        const d = Math.hypot(slash.mesh.position.x, slash.mesh.position.z);
        assert.ok(d + slash.uniforms.uSpan.value * 0.5 <= spec.range + 0.01, `slash stays strictly inside radius ${spec.range}`);
      }
    }
    mgr.clear();
  }

  // Sure-hit damage verification: ground edge, behind wall, summit, and high-flying monsters ALL deduct HP; outside takes 0
  for (const [kind, spells, expectedPulses] of [
    ["malevolent-shrine", ["lightning", "fireball", "frost", "shockwave"], 8],
    ["infinite-void", ["fireball", "frost", "storm", "shockwave"], 6],
  ]) {
    const range = COMBO_COVERAGE[kind].range;
    const hits = new Map();
    const enemies = [
      { id: "near-ground", x: 10, y: 0, z: -20 + 12 },
      { id: "perimeter-behind-wall", x: 10 + (range - 0.5), y: 0, z: -20 },
      { id: "high-flyer", x: 10, y: 46, z: -20 + (range - 2) },
      { id: "summit-monster", x: 10 - (range * 0.6), y: 28, z: -20 },
      { id: "outside-edge", x: 10 + (range + 1.5), y: 0, z: -20 },
    ];
    const combat = new MagicCombat({
      power: () => 50,
      targets: () => enemies,
      canWalk: () => true,
      clear: () => false, // Simulate solid obstacle wall blocking normal LOS
      waveClear: () => false, // Simulate hidden wall inside worldRoot blocking waveClear
      damage: (target, value) => hits.set(target.id, (hits.get(target.id) || 0) + value),
      slow: () => {},
      push: () => {},
      effect: () => {},
    });
    assert.equal(combat.castCombination(spells, 1, { x: 10, y: 0, z: -20 }, { x: 0, z: 1 }, () => true), true);
    for (let i = 0; i < 65; i++) combat.update(0.1);

    for (const insideId of ["near-ground", "perimeter-behind-wall", "high-flyer", "summit-monster"]) {
      assert.ok((hits.get(insideId) || 0) > 0, `${kind}: ${insideId} inside radius ${range} must deduct HP despite walls/altitude`);
    }
    assert.equal(hits.get("outside-edge") || 0, 0, `${kind}: outside-edge (${range + 1.5}u) must not take damage`);
    assert.equal(
      hits.get("near-ground"),
      hits.get("perimeter-behind-wall"),
      `${kind}: edge monster receives identical full ${expectedPulses}-pulse damage as center monster`,
    );
  }
});

test("Game._syncDomainEnemyVisibility seals outside enemies during pocket-dimension Domain Expansion and restores them cleanly", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const main = readFileSync(new URL("../v2/main.js", import.meta.url), "utf8");
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + "\nGame;", {
    document: { querySelector: () => false, getElementById: () => null },
  });

  const makeEnemy = (name, x, z, alive = true) => {
    const npc = { _target: { visible: alive }, _flyShadow: { visible: alive } };
    const health = { IsAlive: () => alive };
    const attack = { ring: { visible: alive }, aimLine: { visible: alive }, superLabel: { visible: alive } };
    return {
      Name: name,
      _active: alive,
      _position: { x, y: 0, z },
      GetComponent: key => (key === "NPCController" ? npc : key === "HealthComponent" ? health : attack),
    };
  };

  const inside = makeEnemy("in", 0, 68, true);
  const outside = makeEnemy("out", 0, 82, true);
  const dead = makeEnemy("dead", 0, 95, false);
  const fakeGame = { enemies: [inside, outside, dead] };

  // Active Malevolent Shrine pocket dimension (radius 72)
  Game.prototype._syncDomainEnemyVisibility.call(fakeGame, {
    worldHidden: true,
    center: { x: 0, y: 0, z: 0 },
    radius: 72,
  });
  assert.equal(inside.GetComponent("NPCController")._target.visible, true, "inside enemy stays visible");
  assert.equal(outside.GetComponent("NPCController")._target.visible, false, "outside enemy sealed outside barrier");
  assert.equal(outside.GetComponent("NPCController")._flyShadow.visible, false, "outside fly shadow hidden");
  assert.equal(outside.GetComponent("EnemyAttackController").ring.visible, false, "outside ring hidden");
  assert.equal(outside._domainHidden, true);
  assert.equal(dead.GetComponent("NPCController")._target.visible, false, "dead enemy stays hidden");

  // Outside enemy walks inside domain radius -> immediately revealed
  outside._position.z = 70;
  Game.prototype._syncDomainEnemyVisibility.call(fakeGame, {
    worldHidden: true,
    center: { x: 0, y: 0, z: 0 },
    radius: 72,
  });
  assert.equal(outside.GetComponent("NPCController")._target.visible, true, "enemy stepping inside becomes visible");
  assert.equal(outside._domainHidden, false);

  // Move outside again, then close Domain Expansion -> restored cleanly while dead stays hidden
  outside._position.z = 90;
  Game.prototype._syncDomainEnemyVisibility.call(fakeGame, { worldHidden: true, center: { x: 0, y: 0, z: 0 }, radius: 72 });
  assert.equal(outside.GetComponent("NPCController")._target.visible, false);
  Game.prototype._syncDomainEnemyVisibility.call(fakeGame, { worldHidden: false, center: null, radius: 0 });
  assert.equal(outside.GetComponent("NPCController")._target.visible, true, "outside enemy restored when domain closes");
  assert.equal(outside._domainHidden, false);
  assert.equal(dead.GetComponent("NPCController")._target.visible, false, "dead enemy never resurrected visually");
});
