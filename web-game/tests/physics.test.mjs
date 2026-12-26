import assert from "node:assert/strict";
import test from "node:test";
import { loadRapier, WorldPhysics, buildConeHullVertices } from "../v2/physics.js";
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
    const peak = MAPS.mountains.obstacles[0]; // x=-80, z=100, w=40, d=60 -> elliptical 7-sided cone (rx=20, rz=30)
    // Empty corner outside the 7-sided cone stays walkable
    mtn.setPlayerFeetPosition(peak.x + 19, 0, peak.z + 28);
    const cornerRes = mtn.movePlayer(0.2, 0, 0.02);
    assert.ok(cornerRes.x > peak.x + 19.05, "empty corner outside mountain cone must stay walkable");

    // Helper: confirm point (x, z) is strictly OUTSIDE the rendered 7-sided mountain base polygon
    const isOutsidePeak = (x, z, b) => {
      const verts = buildConeHullVertices(b.width, b.height, b.depth, 7, 0);
      const px = x - b.x, pz = z - b.z;
      const pts = [];
      for (let i = 1; i <= 7; i++) pts.push([verts[i * 3], verts[i * 3 + 2]]);
      // Polygon vertices wind CCW in (x, z); a point is outside if it lies on the outward side of at least one edge
      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
        const nx = z2 - z1, nz = -(x2 - x1); // outward normal (check sign against center (0,0))
        const sign = (nx * (-x1) + nz * (-z1)) > 0 ? -1 : 1;
        if ((nx * (px - x1) + nz * (pz - z1)) * sign >= -0.05) return true;
      }
      return false;
    };
    mtn.setPlayerFeetPosition(peak.x, 0, peak.z + 35);
    for (let i = 0; i < 40; i++) {
      const southRes = mtn.movePlayer(0, -0.5, 0.02);
      assert.equal(isOutsidePeak(southRes.x, southRes.z, peak), true,
        `step ${i}: hero entered mountain south flank at (${southRes.x.toFixed(1)}, ${southRes.z.toFixed(1)})`);
    }

    // Walking straight into the LONG North flank (z = peak.z - 30) stays outside the mountain
    mtn.setPlayerFeetPosition(peak.x, 0, peak.z - 35);
    for (let i = 0; i < 40; i++) {
      const northRes = mtn.movePlayer(0, 0.5, 0.02);
      assert.equal(isOutsidePeak(northRes.x, northRes.z, peak), true,
        `hero entered mountain north flank at (${northRes.x.toFixed(1)}, ${northRes.z.toFixed(1)})`);
    }

    // Walking straight into the LONG East flank of peak 1 (x=85, z=75, w=55, d=45 -> rx=27.5) stays outside the mountain
    const peak1 = MAPS.mountains.obstacles[1];
    mtn.setPlayerFeetPosition(peak1.x + 33, 0, peak1.z);
    for (let i = 0; i < 40; i++) {
      const eastRes = mtn.movePlayer(-0.5, 0, 0.02);
      assert.equal(isOutsidePeak(eastRes.x, eastRes.z, peak1), true,
        `hero entered mountain east flank at (${eastRes.x.toFixed(1)}, ${eastRes.z.toFixed(1)})`);
    }
  } finally {
    mtn.dispose();
  }

  const desert = new WorldPhysics(RAPIER, MAPS.desert, { spawn: MAPS.desert.spawn });
  try {
    const pyr = MAPS.desert.obstacles[0]; // x=-95, z=75, w=65, d=65, h=40 -> 4-sided pyramid (halfW=32.5)
    desert.setPlayerFeetPosition(pyr.x, 0, pyr.z + 37);
    let pyrRes = null;
    for (let i = 0; i < 40; i++) pyrRes = desert.movePlayer(0, -0.5, 0.02);
    assert.ok(pyrRes.z >= pyr.z + 31.5, `hero must NOT walk inside desert pyramid, got z=${pyrRes.z}`);
  } finally {
    desert.dispose();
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
