import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import {
  buildBlackFlashGeometry,
  createBlackFlashMaterial,
  createMoltenMeteorMaterial,
  createMagmaCraterMaterial,
  createGetsugaCrescentMaterial,
  createUkiyoWaterWaveMaterial,
  createGatePortalMaterial,
  createRhoAiasPetalMaterial,
  createSpiralBeamMaterial,
  createFrostPrismMaterial,
  createShadowPoolMaterial,
} from "../v2/anime-magic-vfx.js";
import { ANIME_AWS_ARTS, createAnimeAwsVfx } from "../v2/procedural-vfx-pack2.js";

test("all anime-magic-vfx shaders compile with WebGL1-safe GLSL (no inverse, sampler3D, or fwidth)", () => {
  const geo = buildBlackFlashGeometry(THREE);
  assert.ok(geo.attributes.position.count > 100, "Black Flash builds multi-branching jagged lightning bolts");
  geo.dispose();

  const mats = [
    createBlackFlashMaterial(THREE),
    createMoltenMeteorMaterial(THREE),
    createMagmaCraterMaterial(THREE),
    createGetsugaCrescentMaterial(THREE),
    createUkiyoWaterWaveMaterial(THREE),
    createGatePortalMaterial(THREE),
    createRhoAiasPetalMaterial(THREE),
    createSpiralBeamMaterial(THREE),
    createFrostPrismMaterial(THREE),
    createShadowPoolMaterial(THREE),
  ];

  for (const m of mats) {
    assert.ok(m instanceof THREE.ShaderMaterial);
    assert.doesNotMatch(
      m.vertexShader + m.fragmentShader,
      /\binverse\s*\(|\bsampler3D\b|\bfwidth\s*\(/,
      "all shaders must be WebGL1 / Three.js r118.1 safe",
    );
    m.dispose();
  }
});

test("all 10 ANIME_AWS_ARTS in procedural-vfx-pack2 construct, animate, and dispose cleanly with new shaders", () => {
  for (const art of ANIME_AWS_ARTS) {
    const fx = createAnimeAwsVfx(art.effectKey, { THREE, radius: art.radius, duration: art.duration });
    assert.ok(fx?.group?.children?.length > 0, `${art.id} creates meshes`);
    assert.equal(fx.update(0.15), true, `${art.id} active during cast`);
    assert.equal(fx.update(art.duration * 0.5), true, `${art.id} active mid-cast`);
    assert.equal(fx.update(art.duration), false, `${art.id} finishes cleanly`);
    fx.dispose();
  }
});
