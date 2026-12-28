import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import {
  createConvergenceOrbMaterial,
  createAnamorphicFlareMaterial,
  createConvergenceBeamMaterial,
  createShockwaveRingMaterial,
  stepHollowPurpleSingularity,
} from "../v2/convergence-vfx.js";
import { createAnimeAwsVfx } from "../v2/procedural-vfx-pack2.js";

test("Hollow Purple shader factories build WebGL1-safe GLSL materials without inverse(), sampler3D, or fwidth", () => {
  const mats = [
    createConvergenceOrbMaterial(THREE, { variant: "blue" }),
    createConvergenceOrbMaterial(THREE, { variant: "red" }),
    createConvergenceOrbMaterial(THREE, { variant: "purple" }),
    createAnamorphicFlareMaterial(THREE, { color: 0xd82bff }),
    createConvergenceBeamMaterial(THREE, { shadeColor: 0x300478, heatColor: 0xe124ff }),
    createShockwaveRingMaterial(THREE, { color: 0xc23bff }),
  ];

  for (const m of mats) {
    assert.ok(m instanceof THREE.ShaderMaterial);
    assert.doesNotMatch(m.vertexShader + m.fragmentShader, /\binverse\s*\(|\bsampler3D\b|\bfwidth\s*\(/,
      "shaders must remain WebGL1 / Three.js r118.1 safe");
    m.dispose();
  }
});

test("stepHollowPurpleSingularity animates Blue+Red convergence -> Hollow Purple launch -> rupture", () => {
  const group = new THREE.Group();
  const blue = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 10), createConvergenceOrbMaterial(THREE, { variant: "blue" }));
  blue.userData = { orb: 1 };
  const red = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 10), createConvergenceOrbMaterial(THREE, { variant: "red" }));
  red.userData = { orb: -1 };
  const core = new THREE.Mesh(new THREE.SphereGeometry(8, 12, 10), createConvergenceOrbMaterial(THREE, { variant: "purple" }));
  core.userData = { core: true };
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12, 4, true), createConvergenceBeamMaterial(THREE));
  beam.userData = { purpleBeam: true };
  const shock = new THREE.Mesh(new THREE.RingGeometry(0.68, 1.18, 16), createShockwaveRingMaterial(THREE));
  shock.userData = { purpleShock: true };
  group.add(blue, red, core, beam, shock);

  const effect = { object: group, age: 0.18, duration: 2.5, radius: 115 };
  // Phase 1: Blue & Red orbiting inward, beam hidden
  stepHollowPurpleSingularity(effect, 0.05);
  assert.equal(blue.visible, true);
  assert.equal(red.visible, true);
  assert.equal(beam.visible, false);

  // Phase 2: Fused Hollow Purple launching down the corridor with beam & shockwave
  effect.age = 1.25;
  stepHollowPurpleSingularity(effect, 0.05);
  assert.equal(blue.visible, false, "blue orb fused into Hollow Purple");
  assert.equal(red.visible, false, "red orb fused into Hollow Purple");
  assert.equal(core.visible, true);
  assert.ok(core.position.z > 25, "Hollow Purple advances down the corridor");
  assert.equal(beam.visible, true, "turbulent Hollow Purple trail beam active during launch");
  assert.equal(shock.visible, true);

  // Phase 3: Rupture tear near end of cast
  effect.age = 2.25;
  stepHollowPurpleSingularity(effect, 0.05);
  assert.ok(core.material.uniforms.uRupture.value > 0.4, "rupture tear progresses during detonation");
});

test("transit-singularity (dark-gravity-sphere) merges Blue+Red, shoots Hollow Purple ball forward, and disposes cleanly", () => {
  const fx = createAnimeAwsVfx("dark-gravity-sphere", { THREE, radius: 76, duration: 2.8 });
  assert.ok(fx?.group);
  const sphere = fx.group.children[0];
  assert.equal(fx.update(0.2), true);
  const zEarly = sphere.position.z;
  assert.equal(fx.update(1.2), true);
  assert.ok(sphere.position.z > zEarly + 25, `combined Hollow Purple ball should shoot forward (${zEarly} -> ${sphere.position.z})`);
  assert.equal(fx.update(2.0), false);
  fx.dispose();
});
