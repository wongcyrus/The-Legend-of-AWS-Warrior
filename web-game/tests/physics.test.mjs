import assert from "node:assert/strict";
import test from "node:test";
import { loadRapier, WorldPhysics } from "../v2/physics.js";
import { BUILDINGS } from "../v2/layout.js";
import { MAPS } from "../v2/maps.js";

test("Rapier3D loads from vendored module and provides smooth diagonal wall sliding", async () => {
  const RAPIER = await loadRapier();
  assert.ok(RAPIER.version(), "Rapier version should be reported");

  const physics = new WorldPhysics(RAPIER, MAPS.village, { spawn: [0, 20] });
  try {
    // Place player right in front of BUILDINGS[0] (center x=-27, z=-25, half-size 8 -> south face at z=-17)
    const house = BUILDINGS[0];
    physics.setPlayerFeetPosition(house.x, 0, house.z + 9.6);

    // Move diagonally into the south wall (+X and -Z): should slide along +X rather than dead-stopping!
    let res = null;
    for (let i = 0; i < 20; i++) {
      res = physics.movePlayer(0.4, -0.4, 0.02);
    }
    assert.ok(res.x > house.x + 5.0, `expected smooth +X slide along wall, got x=${res.x} (house.x=${house.x})`);
    assert.ok(res.z >= house.z + 8.5, `must not penetrate house wall (z=${res.z}, face=${house.z + 8})`);
    assert.equal(res.grounded, true);
  } finally {
    physics.dispose();
  }
});

test("Rapier3D KinematicCharacterController jumps onto Village Fountain and Market Stall and falls off ledges", async () => {
  const RAPIER = await loadRapier();
  const physics = new WorldPhysics(RAPIER, MAPS.village, { spawn: [0, -1] });
  try {
    // Approach fountain (center (0, -7), radius 4.3, top at y=2.0) and jump onto it
    physics.setPlayerFeetPosition(0, 0, -1.2);
    assert.equal(physics.startJump(), true);
    assert.equal(physics.startJump(), false, "cannot double-jump mid-air");

    let res = null;
    for (let i = 0; i < 60; i++) {
      // Move toward fountain center (-Z) while jumping
      const dz = physics.feetPosition.z > -7 ? -0.22 : 0;
      res = physics.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should land on top of the fountain");
    assert.ok(res.y >= 1.3 && res.y <= 1.8, `expected hero standing on fountain rim (y~1.5), got y=${res.y}`);

    // Walk off the fountain back to open ground (z -> 2) and verify gravity drops hero to y=0
    for (let i = 0; i < 80; i++) {
      res = physics.movePlayer(0, 0.25, 0.02);
    }
    assert.equal(res.grounded, true);
    assert.ok(res.y < 0.1, `expected hero back on ground y=0, got y=${res.y}`);

    // Jump onto market stall at (-15, 10) with top at y=4.0
    physics.setPlayerFeetPosition(-15, 0, 14.5);
    assert.equal(physics.startJump(), true);
    for (let i = 0; i < 65; i++) {
      const dz = physics.feetPosition.z > 10.2 ? -0.18 : 0;
      res = physics.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should land on market stall roof");
    assert.ok(res.y >= 3.8 && res.y <= 4.3, `expected hero standing on stall roof (y~4.0), got y=${res.y}`);
  } finally {
    physics.dispose();
  }
});

test("Rapier3D syncs colliders live when buildings or trees are destroyed and recovered", async () => {
  const RAPIER = await loadRapier();
  const house = BUILDINGS[0];
  const tree = { x: 12, z: 20, scale: 1, destroyed: false };
  const physics = new WorldPhysics(RAPIER, MAPS.village, { trees: [tree], spawn: [0, 20], buildings: BUILDINGS });
  try {
    // 1. Intact house blocks movement into its center
    physics.setPlayerFeetPosition(house.x, 0, house.z + 10.5);
    let res = null;
    for (let i = 0; i < 20; i++) res = physics.movePlayer(0, -0.5, 0.02);
    assert.ok(res.z >= house.z + 8.5, `intact house must block at z=${res.z}`);

    // 2. Destroying the house disables its Rapier collider so player walks right through
    house.destroyed = true;
    for (let i = 0; i < 30; i++) res = physics.movePlayer(0, -0.5, 0.02);
    assert.ok(res.z < house.z + 2, `destroyed house must be walkable, got z=${res.z}`);

    // 3. Recovering the house re-enables its Rapier collider
    house.destroyed = false;
    physics.setPlayerFeetPosition(house.x, 0, house.z + 10.5);
    for (let i = 0; i < 20; i++) res = physics.movePlayer(0, -0.5, 0.02);
    assert.ok(res.z >= house.z + 8.5, `recovered house must block again at z=${res.z}`);

    // 4. Destroyed tree becomes passable
    physics.setPlayerFeetPosition(12, 0, 23);
    tree.destroyed = true;
    for (let i = 0; i < 20; i++) res = physics.movePlayer(0, -0.3, 0.02);
    assert.ok(res.z < 19, `destroyed tree must be passable, got z=${res.z}`);
  } finally {
    house.destroyed = false;
    physics.dispose();
  }
});

test("Rapier3D builds 3D cone colliders for Mountains and jumpable altar for Dungeon", async () => {
  const RAPIER = await loadRapier();

  const mtn = new WorldPhysics(RAPIER, MAPS.mountains, { spawn: MAPS.mountains.spawn });
  try {
    const peak = MAPS.mountains.obstacles[0]; // x=-80, z=100, w=40, d=60 -> cone r=20
    mtn.setPlayerFeetPosition(peak.x + 19, 0, peak.z + 28);
    const res = mtn.movePlayer(0.2, 0, 0.02);
    assert.ok(res.x > peak.x + 19.05, "empty corner outside mountain cone must stay walkable");
  } finally {
    mtn.dispose();
  }

  const dungeon = new WorldPhysics(RAPIER, MAPS.dungeon, { spawn: MAPS.dungeon.spawn });
  try {
    // Dungeon altar at (0, -110), width 12, depth 12, height 3 -> jumpable!
    dungeon.setPlayerFeetPosition(0, 0, -101);
    assert.equal(dungeon.startJump(), true);
    let res = null;
    for (let i = 0; i < 65; i++) {
      const dz = dungeon.feetPosition.z > -108 ? -0.22 : 0;
      res = dungeon.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should land on dungeon altar");
    assert.ok(res.y >= 2.8 && res.y <= 3.3, `expected altar height ~3.0, got y=${res.y}`);
  } finally {
    dungeon.dispose();
  }
});
