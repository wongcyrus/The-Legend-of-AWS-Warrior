import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import { MAPS } from "../v2/maps.js";
import {
  DeformableTerrain,
  buildTerrainOuterSkirt,
  MAX_CRATER_DEPTH,
  CRATER_HOLD_SECONDS,
  CRATER_HEAL_SECONDS,
} from "../v2/terrain.js";
import { loadRapier, WorldPhysics } from "../v2/physics.js";
import { computeMagicCameraPose } from "../v2/magic.js";

test("DeformableTerrain builds vertex-colored heightfield across all 7 realms and outer horizon skirt leaves arena cutout", () => {
  for (const map of Object.values(MAPS)) {
    const terrain = new DeformableTerrain(THREE, map, { segments: 48 });
    assert.ok(terrain.mesh, `${map.id}: creates terrain mesh`);
    assert.ok(terrain.geometry.attributes.position, `${map.id}: has position buffer`);
    assert.ok(terrain.geometry.attributes.color, `${map.id}: has vertex color buffer`);
    assert.equal(terrain.getHeightAt(0, 0), 0, `${map.id}: starts flat at y=0`);
    terrain.dispose();
  }

  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x738e49 });
  const skirt = buildTerrainOuterSkirt(THREE, group, mat, 185, 700, -0.08);
  assert.equal(skirt.children.length, 4, "outer horizon skirt uses 4 perimeter strips with center cutout");
});

test("DeformableTerrain carves circular craters with rims, respects protected footprints, and auto-heals cleanly", () => {
  const terrain = new DeformableTerrain(THREE, MAPS.village, {
    segments: 80,
    isProtected: (x, z) => Math.hypot(x - 60, z - 60) <= 10,
  });

  // Carve blast in open ground
  const res = terrain.carveBlast(0, 40, 16, 3, { spell: "titan-meteor" });
  assert.ok(res.carvedCount > 20, "blast carves dozens of terrain vertices");
  const centerY = terrain.getHeightAt(0, 40);
  const rimY = terrain.getHeightAt(0, 40 + 12.2);
  assert.ok(centerY <= -2.5 && centerY >= -MAX_CRATER_DEPTH, `crater center dips deep and stays climbable (y=${centerY})`);
  assert.ok(rimY > 0.05, `ejecta rim rises around crater edge (rimY=${rimY})`);
  assert.ok(terrain.physicsVersion >= 1, "physicsVersion increments on carve");

  // Protected landmark footprint stays flat at y=0
  terrain.carveCrater(60, 60, 8, 4.0);
  assert.equal(terrain.getHeightAt(60, 60), 0, "protected landmark center never deforms");

  // Healing / defensive spells (shockwave, storm) do not blow holes in the ground
  const noCarve = terrain.carveBlast(-40, 40, 14, 1, { spell: "shockwave" });
  assert.equal(noCarve.carvedCount, 0);
  assert.equal(terrain.getHeightAt(-40, 40), 0);

  // Auto-heal restores height, scorch, and ember smoothly back to 0 after hold + heal window
  for (let i = 0; i < Math.ceil((CRATER_HOLD_SECONDS + CRATER_HEAL_SECONDS + 2) / 0.25); i++) {
    terrain.update(0.25);
  }
  assert.equal(terrain.activeVertexCount, 0, "all carved vertices recover back to inactive state");
  assert.equal(terrain.getHeightAt(0, 40), 0, "crater center healed back to y=0");
  terrain.dispose();
});

test("DeformableTerrain carves downward ray-ground impact crater, horizontal beam trench, and ignores upward sky shots", () => {
  const terrain = new DeformableTerrain(THREE, MAPS.mountains, { segments: 96 });

  // 1. Upward shot at flying dragon -> NEVER scars ground
  const up = terrain.carveCorridor({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.5, z: 0.866 }, 90, 10, 3, { spell: "aurora-excalibur" });
  assert.equal(up.carvedCount, 0, "upward sky beam leaves ground untouched");
  assert.equal(terrain.getHeightAt(0, 20), 0);

  // 2. Downward shot from a 30u mountain peak aimed at valley floor (tHit = 30 / 0.5 = 60, horiz = 60 * 0.866 = 52)
  const down = terrain.carveCorridor({ x: -30, y: 30, z: 0 }, { x: 0, y: -0.5, z: 0.866 }, 110, 12, 3, { spell: "aurora-excalibur" });
  assert.ok(down.carvedCount > 25, "downward angled beam carves ground impact crater + skid trench");
  assert.equal(terrain.getHeightAt(-30, 0), 0, "ground directly beneath elevated caster is untouched");
  const valleyHitY = terrain.getHeightAt(-30, 52);
  assert.ok(valleyHitY <= -2.0, `valley floor at beam ground-pierce point carved deep (y=${valleyHitY})`);

  // 3. Ground-level horizontal beam carves a continuous linear trench ahead of caster
  const horiz = terrain.carveCorridor({ x: 40, y: 0, z: -20 }, { x: 0, y: 0, z: 1 }, 60, 12, 3, { spell: "singularity" });
  assert.ok(horiz.carvedCount > 40, "ground-level beam rips a trench along corridor");
  assert.equal(terrain.getHeightAt(40, -20), 0, "caster standing spot stays undisturbed");
  assert.ok(terrain.getHeightAt(40, 0) <= -1.8, "mid-trench dips below y=0");
  assert.ok(terrain.getHeightAt(40, 25) <= -1.8, "far-trench dips below y=0");
  terrain.dispose();
});

test("WorldPhysics syncs live Rapier3D Heightfield collider with DeformableTerrain so player walks into crater, climbs out, and lifts on heal", async () => {
  const RAPIER = await loadRapier();
  const terrain = new DeformableTerrain(THREE, MAPS.village, { segments: 80 });
  const physics = new WorldPhysics(RAPIER, MAPS.village, { spawn: [-40, 15], terrain });
  const fakeWorld = { terrain, fountainDestroyed: false };

  // Starts grounded at y = 0
  assert.equal(physics.feetPosition.y, 0);
  const flatSurf = physics.querySurface(-40, 38, 5);
  assert.ok(Math.abs(flatSurf.y) < 0.05, `starts flat at (-40, 38): y=${flatSurf.y}`);

  // Carve two overlapping deep walkable craters at (-40, 38)
  terrain.carveCrater(-40, 38, 14, 4.2);
  terrain.carveCrater(-38, 41, 12, 3.8);
  const synced = physics.syncTerrain(fakeWorld);
  assert.equal(synced, true, "syncTerrain detects physicsVersion change and rebuilds Rapier heightfield");

  // Rapier raycast now hits the real carved crater floor below y = 0!
  const craterSurf = physics.querySurface(-40, 38, 5);
  assert.ok(craterSurf.hit && craterSurf.y <= -2.8, `Rapier heightfield raycast hits crater floor (y=${craterSurf.y})`);
  const expectedTerrainY = terrain.getHeightAt(-40, 38);
  assert.ok(Math.abs(craterSurf.y - expectedTerrainY) < 0.35, `Rapier height (${craterSurf.y}) matches visual terrain (${expectedTerrainY})`);

  // Walk player forward from z = 15 straight through the crater at z = 38 -> feet physically drop below y = 0!
  let minPlayerY = 0;
  for (let i = 0; i < 70; i++) {
    const res = physics.movePlayer(0, 0.35, 0.04, fakeWorld);
    if (res.y < minPlayerY) minPlayerY = res.y;
  }
  assert.ok(minPlayerY <= -2.4, `player physically walked down into carved crater (minY=${minPlayerY})`);
  assert.equal(physics.grounded, true, "player stays grounded inside crater bowl");

  // Walk player onward out the far side of the crater (z = 40 -> z = 64) -> climbs cleanly back out to y = 0!
  for (let i = 0; i < 75; i++) {
    physics.movePlayer(0, 0.35, 0.04, fakeWorld);
  }
  assert.ok(physics.feetPosition.z > 60, `player climbed out of stacked crater cleanly (z=${physics.feetPosition.z})`);
  assert.ok(Math.abs(physics.feetPosition.y) < 0.25, `player back at flat ground level after exiting crater (y=${physics.feetPosition.y})`);

  // Stand player directly inside the carved crater and let terrain heal -> player is smoothly lifted back to y = 0!
  physics.setPlayerFeetPosition(-40, terrain.getHeightAt(-40, 38), 38);
  assert.ok(physics.feetPosition.y <= -2.5, "player standing inside crater pit");
  for (let i = 0; i < Math.ceil((CRATER_HOLD_SECONDS + CRATER_HEAL_SECONDS + 2) / 0.25); i++) {
    terrain.update(0.25);
    physics.syncTerrain(fakeWorld);
  }
  assert.ok(physics.feetPosition.y >= -0.05, `healing ground smoothly lifted standing player back to surface (y=${physics.feetPosition.y})`);

  physics.dispose();
  terrain.dispose();
});

test("computeMagicCameraPose ignores enemy ward/seal attack VFX so monster attacks never flash-zoom or hide the HUD", () => {
  const enemyWard = { kind: "ward", age: 0.2, duration: 0.6, radius: 8, cinematic: false, ownerId: "enemy" };
  const enemySeal = { kind: "seal", age: 0.2, duration: 0.7, radius: 4.5, ownerId: "enemy" };
  const poseEnemyOnly = computeMagicCameraPose([enemyWard, enemySeal]);
  assert.equal(poseEnemyOnly.active, false, "enemy ward/seal effects never activate player cinematic camera");

  const playerWard = { kind: "ward", age: 0.4, duration: 8, radius: 18, ownerId: "local", cinematic: true };
  const posePlayer = computeMagicCameraPose([enemyWard, playerWard]);
  assert.equal(posePlayer.active, true, "player-cast spells still activate cinematic camera normally");
});

test("Domain Expansions & non-excavating spells never drop player underground, flattenRadius lifts standing player, and radial spells preserve safe caster footing", async () => {
  const RAPIER = await loadRapier();
  const terrain = new DeformableTerrain(THREE, MAPS.desert, { segments: 80 });
  const physics = new WorldPhysics(RAPIER, MAPS.desert, { spawn: [0, 20], terrain });
  const fakeWorld = { terrain, fountainDestroyed: false };

  // 1. Domain Expansions & arcane/ice/clone spells never carve pits beneath flat ground VFX
  for (const spell of ["malevolent-shrine", "infinite-void", "frost", "domain", "fireball", "cloudtrail-audit-matrix", "glacier-deep-archive", "omniscience", "time-rewind"]) {
    const res = terrain.carveBlast(0, 20, 72, 3, { spell });
    assert.equal(res.carvedCount, 0, `${spell} does not excavate ground`);
  }
  assert.equal(terrain.getHeightAt(0, 20), 0, "ground stays flat at y=0 after all non-excavating spells");

  // 2. Self-centered radial shockwaves preserve safe caster footing while carving outer impact ring
  for (const spell of ["almighty-push", "susanoo-mecha", "release-wave"]) {
    const res = terrain.carveBlast(0, 20, 42, 3, { spell, safeCenter: { x: 0, z: 20, radius: 7.5 } });
    assert.ok(res.carvedCount > 20, `${spell} carves outer ring craters`);
    assert.equal(terrain.getHeightAt(0, 20), 0, `${spell} keeps caster standing spot completely flat at y=0`);
  }

  // 3. Standing inside a deep pre-existing crater and opening a Domain Expansion flattens terrain & lifts player cleanly
  terrain.carveCrater(40, 40, 14, 4.5);
  physics.syncTerrain(fakeWorld);
  const pitY = terrain.getHeightAt(40, 40);
  assert.ok(pitY <= -3.0, `pre-existing crater carved deep (y=${pitY})`);
  physics.setPlayerFeetPosition(40, pitY, 40);
  assert.ok(physics.feetPosition.y <= -3.0, "player standing inside deep crater");

  const flattened = terrain.flattenRadius(40, 40, 76);
  assert.ok(flattened > 20, "flattenRadius clears pre-existing crater inside domain boundary");
  assert.equal(terrain.getHeightAt(40, 40), 0, "domain floor area is flat at y=0");
  physics.syncTerrain(fakeWorld);
  assert.ok(physics.feetPosition.y >= -0.02, `syncTerrain lifted player onto domain floor (y=${physics.feetPosition.y})`);

  physics.dispose();
  terrain.dispose();
});

test("computeMagicCameraPose ignores enemy ward/seal attack VFX so monster attacks never flash-zoom or hide the HUD", () => {
  const enemyWard = { kind: "ward", age: 0.2, duration: 0.6, radius: 8, cinematic: false, ownerId: "enemy" };
  const enemySeal = { kind: "seal", age: 0.2, duration: 0.7, radius: 4.5, ownerId: "enemy" };
  const poseEnemyOnly = computeMagicCameraPose([enemyWard, enemySeal]);
  assert.equal(poseEnemyOnly.active, false, "enemy ward/seal effects never activate player cinematic camera");

  const playerWard = { kind: "ward", age: 0.4, duration: 8, radius: 18, ownerId: "local", cinematic: true };
  const posePlayer = computeMagicCameraPose([enemyWard, playerWard]);
  assert.equal(posePlayer.active, true, "player-cast spells still activate cinematic camera normally");
});
