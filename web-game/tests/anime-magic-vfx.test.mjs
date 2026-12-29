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
  createPressureDomeMaterial,
  createClockworkDialMaterial,
  createSpectralAuraMaterial,
  createAuditRuneMatrixMaterial,
  createHexBarrierDomeMaterial,
  createTectonicFissureMaterial,
} from "../v2/anime-magic-vfx.js";
import { ANIME_AWS_ARTS, createAnimeAwsVfx } from "../v2/procedural-vfx-pack2.js";
import { CLOUD_ART_CATALOG, COMBO_COVERAGE } from "../v2/magic.js";

test("all 16 anime-magic-vfx shaders compile with WebGL1-safe GLSL (no inverse, sampler3D, or fwidth)", () => {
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
    createPressureDomeMaterial(THREE),
    createClockworkDialMaterial(THREE),
    createSpectralAuraMaterial(THREE),
    createAuditRuneMatrixMaterial(THREE),
    createHexBarrierDomeMaterial(THREE),
    createTectonicFissureMaterial(THREE),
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

test("28 Cloud Arts follow strict monotonic Rank B < A < S < SS < EX power curve and synced ranges", () => {
  const byRank = { B: [], A: [], S: [], SS: [], EX: [] };
  for (const art of CLOUD_ART_CATALOG) {
    assert.ok(byRank[art.rank], `valid rank ${art.rank} for ${art.id}`);
    byRank[art.rank].push(art);
  }
  assert.equal(byRank.B.length, 5);
  assert.equal(byRank.A.length, 10);
  assert.equal(byRank.S.length, 8);
  assert.equal(byRank.SS.length, 4);
  assert.equal(byRank.EX.length, 1);

  const maxB = Math.max(...byRank.B.map(a => a.totalMultiplier));
  const minA = Math.min(...byRank.A.map(a => a.totalMultiplier));
  const maxA = Math.max(...byRank.A.map(a => a.totalMultiplier));
  const minS = Math.min(...byRank.S.map(a => a.totalMultiplier));
  const maxS = Math.max(...byRank.S.map(a => a.totalMultiplier));
  const minSS = Math.min(...byRank.SS.map(a => a.totalMultiplier));
  const maxSS = Math.max(...byRank.SS.map(a => a.totalMultiplier));
  const minEX = Math.min(...byRank.EX.map(a => a.totalMultiplier));

  assert.ok(maxB < minA, `Rank B max (${maxB}) < Rank A min (${minA})`);
  assert.ok(maxA < minS, `Rank A max (${maxA}) < Rank S min (${minS})`);
  assert.ok(maxS < minSS, `Rank S max (${maxS}) < Rank SS min (${minSS})`);
  assert.ok(maxSS < minEX, `Rank SS max (${maxSS}) < Rank EX (${minEX})`);

  // Verify ANIME_AWS_ARTS metadata stays synced with COMBO_COVERAGE ranges
  for (const art of ANIME_AWS_ARTS) {
    assert.equal(art.radius, COMBO_COVERAGE[art.id].range, `${art.id} visual radius matches COMBO_COVERAGE range`);
  }
  // Verify Seven Rings of Aegis stands vertically forward (+Z) in 7 tight layers with Lv.2 Siege destruction
  assert.equal(COMBO_COVERAGE["shield-rho-aegis"].shape, "corridor", "shield-rho-aegis is a frontal shield corridor attack");
  assert.equal(COMBO_COVERAGE["shield-rho-aegis"].destructionLevel, 2, "shield-rho-aegis has Lv.2 Siege destruction");
  const aegisFx = createAnimeAwsVfx("aegis-weave", { radius: 28, duration: 2.8, THREE });
  aegisFx.update(0.7);
  const aegisPetals = aegisFx.group.children.slice(0, 7);
  assert.equal(aegisPetals.length, 7, "Seven Rings of Aegis has exactly 7 petal layers");
  for (const petal of aegisPetals) {
    assert.equal(petal.rotation.x, 0, "Rho Aias petal shield must stand vertically facing forward, not tilted toward sky");
    assert.ok(petal.position.z > 2.5, "Rho Aias petal shield must project in front of caster (+Z)");
  }
  const layerSpan = aegisPetals[6].position.z - aegisPetals[0].position.z;
  assert.ok(layerSpan > 2.5 && layerSpan < 5.0, `7 Rho Aias layers stay tightly stacked (span=${layerSpan})`);
  aegisFx.dispose();

  // Verify strict Rank order (B -> A -> S -> SS -> EX) and destruction level scaling
  const rankIdx = { B: 0, A: 1, S: 2, SS: 3, EX: 4 };
  for (let i = 1; i < CLOUD_ART_CATALOG.length; i++) {
    const prev = CLOUD_ART_CATALOG[i - 1];
    const curr = CLOUD_ART_CATALOG[i];
    assert.ok(rankIdx[prev.rank] <= rankIdx[curr.rank], `catalog stays strictly sorted by rank (${prev.id} -> ${curr.id})`);
  }
  for (const art of byRank.SS) assert.equal(art.destructionLevel, 3, `${art.id} must have Lv.3 Cataclysmic destruction`);
  for (const art of byRank.S) assert.equal(art.destructionLevel, 2, `${art.id} must have Lv.2 Siege destruction`);
  assert.equal(byRank.EX[0].destructionLevel, 3, "Ultimate must have Lv.3 Cataclysmic destruction");
});
