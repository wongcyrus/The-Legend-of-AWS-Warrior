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
