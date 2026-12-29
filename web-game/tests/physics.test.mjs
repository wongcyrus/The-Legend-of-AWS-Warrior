import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { loadRapier, WorldPhysics, buildConeHullVertices, buildRampHullVertices, buildHouseRoofHullVertices } from "../v2/physics.js";
import { BUILDINGS } from "../v2/layout.js";
import { MAPS } from "../v2/maps.js";
import { findMovementBlockers, findMeleeTargets } from "../v2/combat.js";
import { SpikeShots, HazardZones } from "../v2/monsters.js";
import { MagicCombat, SPELLS, inCorridor } from "../v2/magic.js";
import { spatial_hash_grid } from "../src/spatial-hash-grid.js";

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

test("Rapier3D KinematicCharacterController jumps onto Village 2-tier Fountain and Market Stall canopy and falls off ledges", async () => {
  const RAPIER = await loadRapier();
  const physics = new WorldPhysics(RAPIER, MAPS.village, { spawn: [0, -1] });
  try {
    // 1. Approach 2-tier fountain (center (0, -7): outer rim r=4.2 H=1.20, center spire r=1.62 H=2.02)
    physics.setPlayerFeetPosition(0, 0, -1.2);
    assert.equal(physics.startJump(), true);
    assert.equal(physics.startJump(), false, "cannot double-jump mid-air");

    let res = null;
    for (let i = 0; i < 60; i++) {
      // Move toward fountain center (-Z) while jumping -> lands on center spire (y~2.02)
      const dz = physics.feetPosition.z > -7 ? -0.22 : 0;
      res = physics.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should land on top of the fountain spire");
    assert.ok(res.y >= 1.9 && res.y <= 2.25, `expected hero standing on fountain center spire (y~2.02), got y=${res.y}`);

    // Step slightly south onto the outer basin rim (z ~ -4.0 -> y~1.20)
    for (let i = 0; i < 20; i++) {
      const dz = physics.feetPosition.z < -4.0 ? 0.2 : 0;
      res = physics.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should stand on outer fountain rim");
    assert.ok(res.y >= 1.1 && res.y <= 1.4, `expected hero standing on fountain rim (y~1.20), got y=${res.y}`);

    // Walk off the fountain back to open ground (z -> 2) and verify gravity drops hero to y=0
    for (let i = 0; i < 80; i++) {
      res = physics.movePlayer(0, 0.25, 0.02);
    }
    assert.equal(res.grounded, true);
    assert.ok(res.y < 0.1, `expected hero back on ground y=0, got y=${res.y}`);

    // 2. Jump onto market stall at (-15, 10) with exact visual canopy top at y=6.18 (no clipping inside!)
    physics.setPlayerFeetPosition(-15, 0, 14.5);
    assert.equal(physics.startJump(), true);
    for (let i = 0; i < 75; i++) {
      const dz = physics.feetPosition.z > 10.2 ? -0.18 : 0;
      res = physics.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should land cleanly on top of market stall canopy");
    assert.ok(res.y >= 6.0 && res.y <= 6.4, `expected hero standing on stall canopy top (y~6.18), got y=${res.y}`);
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
    // Walking into the South, North, and East flanks climbs smoothly UP the solid mountain slope (never clipping inside at y=0!)
    mtn.setPlayerFeetPosition(peak.x, 0, peak.z + 35);
    let southRes = null;
    for (let i = 0; i < 40; i++) {
      southRes = mtn.movePlayer(0, -0.5, 0.02);
      assert.ok(isOutsidePeak(southRes.x, southRes.z, peak) || southRes.y > 0.2,
        `step ${i}: hero clipped inside mountain south flank at (${southRes.x.toFixed(1)}, y=${southRes.y.toFixed(2)}, ${southRes.z.toFixed(1)})`);
    }
    assert.ok(southRes.y > 5.0, `hero should climb up mountain south slope, got y=${southRes.y.toFixed(2)}`);

    mtn.setPlayerFeetPosition(peak.x, 0, peak.z - 35);
    let northRes = null;
    for (let i = 0; i < 40; i++) {
      northRes = mtn.movePlayer(0, 0.5, 0.02);
      assert.ok(isOutsidePeak(northRes.x, northRes.z, peak) || northRes.y > 0.2,
        `hero clipped inside mountain north flank at (${northRes.x.toFixed(1)}, y=${northRes.y.toFixed(2)}, ${northRes.z.toFixed(1)})`);
    }
    assert.ok(northRes.y > 5.0, `hero should climb up mountain north slope, got y=${northRes.y.toFixed(2)}`);

    const peak1 = MAPS.mountains.obstacles[1];
    mtn.setPlayerFeetPosition(peak1.x + 33, 0, peak1.z);
    let eastRes = null;
    for (let i = 0; i < 40; i++) {
      eastRes = mtn.movePlayer(-0.5, 0, 0.02);
      assert.ok(isOutsidePeak(eastRes.x, eastRes.z, peak1) || eastRes.y > 0.2,
        `hero clipped inside mountain east flank at (${eastRes.x.toFixed(1)}, y=${eastRes.y.toFixed(2)}, ${eastRes.z.toFixed(1)})`);
    }
    assert.ok(eastRes.y > 5.0, `hero should climb up mountain east slope, got y=${eastRes.y.toFixed(2)}`);
  } finally {
    mtn.dispose();
  }

  const desert = new WorldPhysics(RAPIER, MAPS.desert, { spawn: MAPS.desert.spawn });
  try {
    const pyr = MAPS.desert.obstacles[0]; // x=-95, z=75, w=65, d=65, h=40 -> 4-sided pyramid (halfW=32.5)
    desert.setPlayerFeetPosition(pyr.x, 0, pyr.z + 37);
    let pyrRes = null;
    for (let i = 0; i < 40; i++) {
      pyrRes = desert.movePlayer(0, -0.5, 0.02);
      assert.ok(pyrRes.z >= pyr.z + 32.0 || pyrRes.y > 0.2,
        `hero must climb ON TOP of desert pyramid slope, not clip inside at (z=${pyrRes.z.toFixed(1)}, y=${pyrRes.y.toFixed(2)})`);
    }
    assert.ok(pyrRes.y > 5.0, `hero should climb up desert pyramid slope, got y=${pyrRes.y.toFixed(2)}`);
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

test("Rapier3D walks up/down single ramp, jumps mid-slope, and lands on elevated stepping-stone platform", async () => {
  const RAPIER = await loadRapier();
  const fixtureMap = {
    id: "test-plaza",
    limit: 165,
    obstacles: [],
    platforms: [
      { id: "vil-plaza-deck", x: 24, z: -6, width: 10, depth: 8, y: 3.5, solid: true, style: "timber", destructible: false },
      { id: "vil-plaza-step", x: 24, z: 5, width: 6, depth: 6, y: 6.0, solid: true, style: "stone", destructible: false },
    ],
    ramps: [
      { id: "vil-plaza-ramp", x: 15, z: -6, width: 6, length: 8, yStart: 0, yEnd: 3.5, dir: "E", style: "timber", destructible: false },
    ],
  };

  assert.equal(buildRampHullVertices(fixtureMap.ramps[0]).length, 6 * 3, "ground ramp uses 6-vertex wedge hull");

  const physics = new WorldPhysics(RAPIER, fixtureMap, { spawn: [8, -6] });
  try {
    // 1. Walk east (+X) up vil-plaza-ramp (x=11..19, 0->3.5) onto vil-plaza-deck (x=19..29, y=3.5)
    let res = null;
    for (let i = 0; i < 68; i++) {
      res = physics.movePlayer(0.25, 0, 0.02);
      assert.equal(res.grounded, true, `step ${i}: should remain grounded walking up ramp (x=${res.x.toFixed(2)}, y=${res.y.toFixed(2)})`);
    }
    assert.ok(res.x >= 21 && res.x <= 26, `expected hero on deck X, got x=${res.x}`);
    assert.ok(Math.abs(res.y - 3.5) < 0.2, `expected hero on deck y=3.5, got y=${res.y}`);

    // 2. Run downhill (-X) down vil-plaza-ramp staying glued cleanly via snapToGround(0.8)
    for (let i = 0; i < 62; i++) {
      res = physics.movePlayer(-0.28, 0, 0.02);
      assert.equal(res.grounded, true, `downhill step ${i}: should remain grounded running down ramp (x=${res.x.toFixed(2)}, y=${res.y.toFixed(2)})`);
    }
    assert.ok(res.x < 10.5, `expected hero back at foot of ramp, got x=${res.x}`);
    assert.ok(res.y < 0.15, `expected hero back at ground y=0, got y=${res.y}`);

    // 3. Jump mid-slope (disableSnapToGround fix ensures clean upward takeoff!)
    physics.setPlayerFeetPosition(15, 1.75, -6);
    physics.resetJump();
    assert.equal(physics.grounded, true, "hero standing mid-ramp should be grounded");
    assert.equal(physics.startJump(), true, "jump takeoff mid-slope must succeed");
    const takeoff = physics.movePlayer(0.2, 0, 0.02);
    assert.equal(takeoff.grounded, false, "takeoff frame must not be snapped back onto ramp");
    assert.ok(takeoff.y > 2.1, `mid-slope jump must lift hero cleanly above ramp, got y=${takeoff.y}`);
    assert.ok(takeoff.vy > 20, `upward velocity should stay strong after takeoff, got vy=${takeoff.vy}`);

    // 4. Jump from vil-plaza-deck (y=3.5, z=-2) across gap to vil-plaza-step (y=6.0, z=2..8)
    physics.setPlayerFeetPosition(24, 3.5, -2.5);
    physics.resetJump();
    assert.equal(physics.startJump(), true);
    for (let i = 0; i < 65; i++) {
      const dz = physics.feetPosition.z < 5.0 ? 0.18 : 0;
      res = physics.movePlayer(0, dz, 0.02);
    }
    assert.equal(res.grounded, true, "hero should land cleanly on upper stepping-stone platform");
    assert.ok(Math.abs(res.y - 6.0) < 0.25, `expected hero on vil-plaza-step (y=6.0), got y=${res.y}`);
  } finally {
    physics.dispose();
  }
});

test("Rapier3D walks smoothly up and down 2-tier switchback ramps (0 -> 4.5 -> 8.5)", async () => {
  const RAPIER = await loadRapier();
  const switchbackMap = {
    id: "test-mountains",
    limit: 220,
    obstacles: [],
    platforms: [
      { id: "mtn-mid-tier1", x: 0, z: 15, width: 12, depth: 12, y: 4.5, solid: true, style: "ice", destructible: false },
      { id: "mtn-mid-tier2", x: -19, z: 15, width: 10, depth: 10, y: 8.5, solid: true, style: "ice", destructible: false },
    ],
    ramps: [
      { id: "mtn-mid-ramp1", x: 0, z: 26, width: 8, length: 10, yStart: 0, yEnd: 4.5, dir: "N", style: "ice", destructible: false },
      { id: "mtn-mid-ramp2", x: -10, z: 15, width: 6, length: 8, yStart: 4.5, yEnd: 8.5, dir: "W", style: "ice", destructible: false },
    ],
  };

  assert.equal(buildRampHullVertices(switchbackMap.ramps[1]).length, 8 * 3, "elevated ramp uses solid 8-vertex wedge plinth");

  const physics = new WorldPhysics(RAPIER, switchbackMap, { spawn: [0, 34] });
  try {
    // 1. Walk North (-Z) up mtn-mid-ramp1 (z=31..21, 0->4.5) onto mtn-mid-tier1 (z=9..21, y=4.5)
    let res = null;
    for (let i = 0; i < 80; i++) {
      res = physics.movePlayer(0, -0.25, 0.02);
      assert.equal(res.grounded, true, `tier1 climb step ${i}: grounded=false at z=${res.z.toFixed(2)}, y=${res.y.toFixed(2)}`);
    }
    assert.ok(Math.abs(res.y - 4.5) < 0.25, `expected tier 1 height ~4.5, got y=${res.y}`);

    // 2. Turn West (-X) and climb mtn-mid-ramp2 (x=-6..-14, 4.5->8.5) onto mtn-mid-tier2 (x=-24..-14, y=8.5)
    for (let i = 0; i < 80; i++) {
      res = physics.movePlayer(-0.25, 0, 0.02);
      assert.equal(res.grounded, true, `tier2 climb step ${i}: grounded=false at x=${res.x.toFixed(2)}, y=${res.y.toFixed(2)}`);
    }
    assert.ok(res.x <= -14.5, `expected hero on tier 2 deck X, got x=${res.x}`);
    assert.ok(Math.abs(res.y - 8.5) < 0.25, `expected tier 2 height ~8.5, got y=${res.y}`);

    // 3. Run back down tier 2 ramp (+X) staying grounded
    for (let i = 0; i < 75; i++) {
      res = physics.movePlayer(0.25, 0, 0.02);
      assert.equal(res.grounded, true, `tier2 descend step ${i}: grounded=false at x=${res.x.toFixed(2)}, y=${res.y.toFixed(2)}`);
    }
    assert.ok(Math.abs(res.y - 4.5) < 0.25, `expected back on tier 1 height ~4.5, got y=${res.y}`);
  } finally {
    physics.dispose();
  }
});

test("Rapier3D solid:false pass-under pod, querySurface, probeStep, and castCameraRay", async () => {
  const RAPIER = await loadRapier();
  const foundryMap = {
    id: "test-foundry",
    limit: 210,
    obstacles: [
      { x: 30, z: 0, width: 10, depth: 10, height: 14 }, // tall wall -> blocked
    ],
    platforms: [
      { id: "fnd-core-deck", x: -1, z: 9, width: 12, depth: 10, y: 4.5, solid: true, style: "foundry", destructible: false },
      { id: "fnd-core-pod-w", x: -14, z: 9, width: 6, depth: 6, y: 7.0, thickness: 0.8, solid: false, style: "foundry", destructible: false },
    ],
    ramps: [
      { id: "fnd-core-ramp", x: -1, z: 19, width: 8, length: 10, yStart: 0, yEnd: 4.5, dir: "N", style: "foundry", destructible: false },
    ],
  };

  const physics = new WorldPhysics(RAPIER, foundryMap, { spawn: [-14, 16] });
  try {
    // 1. Walk cleanly UNDER solid:false pod (-14, 9, 6x6, y=7.0) at y=0
    let res = null;
    for (let i = 0; i < 65; i++) {
      res = physics.movePlayer(0, -0.25, 0.02);
      assert.equal(res.grounded, true);
      assert.ok(res.y < 0.15, `walking under pod must stay at y=0, got y=${res.y}`);
    }
    assert.ok(res.z < 4, `hero must pass completely under solid:false pod, got z=${res.z}`);

    // 2. Stand ON TOP of solid:false pod at y=7.0
    physics.setPlayerFeetPosition(-14, 7.0, 9);
    physics.resetJump();
    res = physics.movePlayer(0.1, 0, 0.02);
    assert.equal(res.grounded, true, "hero standing on top of pod must be grounded");
    assert.ok(Math.abs(res.y - 7.0) < 0.2, `expected y=7.0 on top of pod, got y=${res.y}`);

    // 3. querySurface respects fromY + 3.2 under overpass (NEVER snaps to roof at y=7.0 from y=0)
    const under = physics.querySurface(-14, 9, 0);
    assert.equal(under.hit, true);
    assert.ok(Math.abs(under.y - 0) < 0.1, `querySurface under pod should return y=0, got y=${under.y}`);
    assert.ok(under.ny > 0.99);

    const onTop = physics.querySurface(-14, 9, 7.0);
    assert.equal(onTop.hit, true);
    assert.ok(Math.abs(onTop.y - 7.0) < 0.1, `querySurface on top of pod should return y=7.0, got y=${onTop.y}`);

    const onRamp = physics.querySurface(-1, 19, 2.25);
    assert.equal(onRamp.hit, true);
    assert.ok(Math.abs(onRamp.y - 2.25) < 0.15, `querySurface mid-ramp expected ~2.25, got y=${onRamp.y}`);
    assert.ok(onRamp.ny > 0.85 && onRamp.ny < 0.96, `ramp normal ny expected ~0.91, got ${onRamp.ny}`);

    // 4. probeStep accurately classifies walkable, jumpable, drop, blocked
    const stepWalk = physics.probeStep({ x: -1, y: 0, z: 25 }, { x: -1, z: 23 });
    assert.equal(stepWalk.status, "walkable", `ramp approach should be walkable, got ${JSON.stringify(stepWalk)}`);

    const stepUnder = physics.probeStep({ x: -14, y: 0, z: 13 }, { x: -14, z: 9 });
    assert.equal(stepUnder.status, "walkable", `under solid:false pod should be walkable, got ${JSON.stringify(stepUnder)}`);

    const stepJump = physics.probeStep({ x: -7, y: 4.5, z: 9 }, { x: -13, z: 9 });
    assert.equal(stepJump.status, "jumpable", `deck (4.5) -> pod (7.0) should be jumpable, got ${JSON.stringify(stepJump)}`);
    assert.ok(Math.abs(stepJump.y - 7.0) < 0.2);

    const stepJumpFromGround = physics.probeStep({ x: 6, y: 0, z: 9 }, { x: 2, z: 9 });
    assert.equal(stepJumpFromGround.status, "jumpable", `ground (0) -> solid deck (4.5) should be jumpable, got ${JSON.stringify(stepJumpFromGround)}`);

    const stepDrop = physics.probeStep({ x: -1, y: 4.5, z: 4.5 }, { x: -1, z: 2 });
    assert.equal(stepDrop.status, "drop", `stepping off deck edge should be drop, got ${JSON.stringify(stepDrop)}`);

    const stepBlocked = physics.probeStep({ x: 24, y: 0, z: 0 }, { x: 30, z: 0 });
    assert.equal(stepBlocked.status, "blocked", `tall obstacle (h=14) should be blocked, got ${JSON.stringify(stepBlocked)}`);

    // 5. castCameraRay detects occlusion and returns null when unobstructed
    const occluded = physics.castCameraRay({ x: 20, y: 5, z: 0 }, { x: 40, y: 5, z: 0 });
    assert.ok(occluded !== null && occluded > 0.1 && occluded < 0.5, `expected hit fraction through wall, got ${occluded}`);
    const clear = physics.castCameraRay({ x: 0, y: 12, z: -20 }, { x: 0, y: 18, z: -40 });
    assert.equal(clear, null, "unobstructed elevated camera ray should return null");
  } finally {
    physics.dispose();
  }
});

test("Rapier3D coyote time, jump buffer, and destructible floor drop work cleanly", async () => {
  const RAPIER = await loadRapier();
  const destructiblePlatform = {
    id: "break-deck", x: 0, z: 0, width: 8, depth: 8, y: 4.0, solid: true, destructible: true, destroyed: false,
  };
  const map = { id: "test-coyote", limit: 120, obstacles: [], platforms: [destructiblePlatform], ramps: [] };
  const physics = new WorldPhysics(RAPIER, map, { spawn: [0, 0] });
  try {
    // 1. Coyote time: step off ledge (z=3.8 -> 5.2), wait 0.04s (< 0.10s), jump still succeeds!
    physics.setPlayerFeetPosition(0, 4.0, 3.8);
    physics.resetJump();
    let res = physics.movePlayer(0, 2.0, 0.02); // steps off ledge
    assert.equal(res.grounded, false, "should be airborne off ledge");
    res = physics.movePlayer(0, 0.2, 0.02); // still within 0.10s coyote window
    assert.equal(physics.startJump(), true, "coyote time should allow jumping briefly after leaving ledge");
    assert.ok(physics.vy > 20);

    // 2. Jump buffer: press jump 0.04s before landing -> fires automatically on touchdown
    physics.setPlayerFeetPosition(20, 0.4, 20);
    physics.grounded = false;
    physics._coyoteTimer = 0;
    physics.vy = -12;
    assert.equal(physics.startJump(), false, "airborne jump buffers and returns false");
    let bounced = false;
    for (let i = 0; i < 6; i++) {
      res = physics.movePlayer(0, 0, 0.02);
      if (res.vy > 15) { bounced = true; break; }
    }
    assert.equal(bounced, true, "buffered jump should trigger automatically on landing");

    // 3. Destroying platform under player clears grounded immediately so hero falls to y=0
    physics.setPlayerFeetPosition(0, 4.0, 0);
    physics.resetJump();
    assert.equal(physics.grounded, true);
    destructiblePlatform.destroyed = true;
    physics.syncDestructibles();
    assert.equal(physics.grounded, false, "destroying floor collider must immediately unground player");
    for (let i = 0; i < 40; i++) res = physics.movePlayer(0, 0, 0.02);
    assert.equal(res.grounded, true);
    assert.ok(res.y < 0.1, `player should fall cleanly to ground after platform breaks, got y=${res.y}`);
  } finally {
    physics.dispose();
  }
});

test("3D vertical checks in combat, SpikeShots, HazardZones, MagicCombat, and MagicEffects", () => {
  // 1. findMovementBlockers & findMeleeTargets vertical separation
  const grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
  const player = { _position: { x: 0, y: 0, z: 0 } };
  const groundEnemy = { _position: { x: 0, y: 0, z: 3.5 }, GetComponent: () => ({ IsAlive: () => true }) };
  const deckEnemy = { _position: { x: 0, y: 4.5, z: 3.5 }, GetComponent: () => ({ IsAlive: () => true }) };
  for (const a of [player, groundEnemy, deckEnemy]) {
    grid.NewClient([a._position.x, a._position.z], [1, 1]).entity = a;
  }
  assert.deepEqual(findMovementBlockers(grid, player, { x: 0, y: 0, z: 0.5 }), [groundEnemy]);
  assert.deepEqual(findMovementBlockers(grid, player, { x: 0, y: 4.5, z: 0.5 }), [deckEnemy]);
  assert.deepEqual(findMeleeTargets(grid, player, 5).map(c => c.entity), [groundEnemy]);

  // 2. SpikeShots 3D aim, pitch, hit/miss on elevation, and height-aware wall check
  const spikeHits = [];
  const spikes = new SpikeShots({
    spawn: shot => {
      shot.mesh = {
        position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        rotation: { x: 0, y: 0, z: 0, order: "XYZ" },
      };
    },
  });
  assert.equal(spikes.fire({ x: 0, y: 0, z: 0 }, { x: 15, y: 6.0, z: 0 }, 12, { id: "cactus" }), true);
  assert.ok(spikes.active[0].vy > 5, "spike aimed uphill should have positive vy");
  assert.ok(spikes.active[0].mesh.rotation.x < -0.1, "spike mesh should pitch upward along 3D velocity");
  // Player stays on y=6 -> hit!
  spikes.update(1.0, {
    player: { x: 15, y: 6.0, z: 0 },
    canWalk: (x, z, y) => !(x > 7 && x < 9 && y < 3), // low wall at y<3 does NOT block high shot
    isSafe: () => false,
    hit: s => spikeHits.push(s),
  });
  assert.equal(spikeHits.length, 1, "3D spike should clear low wall and hit elevated player");
  // Player drops to y=0 while shot is aimed at y=6 -> miss!
  spikes.fire({ x: 0, y: 0, z: 0 }, { x: 15, y: 6.0, z: 0 }, 12, { id: "cactus" });
  spikes.update(1.0, {
    player: { x: 15, y: 0, z: 0 },
    canWalk: () => true,
    isSafe: () => false,
    hit: s => spikeHits.push(s),
  });
  assert.equal(spikeHits.length, 1, "elevated spike must miss player standing far below");

  // 3. HazardZones stores zone.y, positions mesh at zone.y + 0.14, and checks relative height
  const hazardHits = [];
  const zones = new HazardZones({
    spawn: z => {
      z.mesh = { position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } } };
    },
  });
  zones.add({ x: 10, y: 4.5, z: 10, radius: 5, duration: 4, damage: 7 });
  assert.equal(zones.active[0].y, 4.5);
  assert.ok(Math.abs(zones.active[0].mesh.position.y - 4.64) < 1e-6);
  zones.update(0.2, { player: { x: 10, y: 0, z: 10 }, hit: z => hazardHits.push(z) });
  assert.equal(hazardHits.length, 0, "ground player below elevated hazard must not take damage");
  zones.update(0.2, { player: { x: 10, y: 6.2, z: 10 }, hit: z => hazardHits.push(z) });
  assert.equal(hazardHits.length, 0, "player jumping >= 1.4u above elevated hazard must not take damage");
  zones.update(0.2, { player: { x: 10, y: 4.5, z: 10 }, hit: z => hazardHits.push(z) });
  assert.equal(hazardHits.length, 1, "player standing on elevated hazard should take damage");

  // 4. MagicCombat 3D y preservation, vertical bounds, clone querySurface tracking, and anchor.y recovery
  assert.equal(inCorridor({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, { x: 0, y: 12, z: 10 }), false);
  assert.equal(inCorridor({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, { x: 0, y: 8, z: 10 }), true);

  const magicHits = [];
  let recoveredAnchor = null;
  const targets = [
    { id: "same", x: 0, y: 4.0, z: 8 },
    { id: "high", x: 0, y: 12.0, z: 8 }, // dy = 8 (> 5 for clones, <= 10 for domain, <= 14 for meteor)
    { id: "sky", x: 0, y: 20.0, z: 8 },  // dy = 16 (> 14 for meteor, <= 30 for release-wave)
  ];
  const magic = new MagicCombat({
    targets: () => targets,
    canWalk: () => true,
    clear: () => true,
    damage: (t, v) => magicHits.push({ id: t.id, v }),
    slow: () => {},
    push: () => {},
    effect: () => {},
    recover: anchor => { recoveredAnchor = anchor; return true; },
    querySurface: (x, z) => ({ y: Math.min(4.0, Math.max(0, z * 0.4)), ny: 0.92, hit: true }),
  });
  // Clones follow querySurface up a ramp and enforce |dy| <= 5
  magic.cast("fireball", 1, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  magic.update(2.0);
  assert.ok(magic.clones.every(c => c.y >= 3.5), "all V-formation clones should climb ramp via querySurface");
  assert.ok(magicHits.some(h => h.id === "same"), "clones hit enemy within |dy| <= 5");
  assert.ok(!magicHits.some(h => h.id === "high"), "clones skip enemy with |dy| > 5");

  // Anchor preserves y and passes anchor.y back to recover
  magic.cooldown = 0;
  magic.cast("shockwave", 1, { x: 5, y: 6.5, z: 5 }, { x: 0, z: 1 }, () => true);
  assert.equal(magic.anchor.y, 6.5);
  magic.update(1.1);
  assert.equal(magic.incomingDamage(90, { x: 5, y: 6.5, z: 5 }, 100, 100), 0);
  assert.equal(recoveredAnchor.y, 6.5, "recover must receive anchor.y");

  // Release-wave reaches up to |dy| <= 30
  const defeated = [];
  magic.defeat = t => defeated.push(t.id);
  magic.cooldown = 0;
  magic.castCombination(Object.keys(SPELLS), 1, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  assert.equal(magic.release.y, 0);
  magic.update(1.0);
  assert.ok(defeated.includes("sky"), "release-wave reaches targets with |dy| <= 30");

  // 5. MagicEffects 3D placement, lightning interpolation from from.y+3 to to.y+3, and almighty-push flyY offset
  class Resource {
    constructor(options) { Object.assign(this, options); }
    dispose() {}
    clone() { return new Resource({ ...this }); }
  }
  class Object3D {
    constructor(geometry, material) {
      Object.assign(this, {
        geometry, material, rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        scale: { x: 1, y: 1, z: 1, setScalar() {}, set() {}, multiplyScalar() {} },
      });
      this.children = [];
    }
    add(item) { this.children.push(item); }
    traverse(fn) { fn(this); this.children.forEach(item => item.traverse(fn)); }
    updateMatrixWorld() {}
  }
  let capturedCurvePoints = null;
  const THREE = {
    MeshBasicMaterial: Resource, BufferGeometry: Resource, SphereGeometry: Resource,
    RingGeometry: Resource, TubeGeometry: Resource, BoxGeometry: Resource, OctahedronGeometry: Resource,
    CatmullRomCurve3: class { constructor(pts) { capturedCurvePoints = pts; } },
    Mesh: Object3D, Group: Object3D,
    AnimationMixer: class { clipAction() { return { play() {}, setLoop() {} }; } update() {} stopAllAction() {} uncacheRoot() {} },
    Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    DoubleSide: 2,
  };
  const fxSource = readFileSync(new URL("../v2/magic-effects.js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace("export class", "class");
  const ANIME_AWS_ARTS = [
    { id: "kms-golden-chains", effectKey: "golden-chain-rain", radius: 36, duration: 2.6, color: 0xf59e0b },
    { id: "sqs-unlimited-queue", effectKey: "celestial-arrow-rain", radius: 34, duration: 2.6, color: 0xea580c },
    { id: "cloudtrail-audit-matrix", effectKey: "arcane-matrix", radius: 34, duration: 3.0, color: 0x0891b2 },
    { id: "glacier-deep-archive", effectKey: "ice-pillar-skill", radius: 34, duration: 2.8, color: 0x0369a1 },
    { id: "codepipeline-blade-rain", effectKey: "precision-sword-rain", radius: 36, duration: 2.6, color: 0x10b981 },
    { id: "guardduty-threat-nova", effectKey: "dark-annihilation-beam", radius: 72, duration: 2.5, color: 0xdc2626 },
  ];
  const createAnimeAwsVfx = () => ({ group: new Object3D(), update() { return false; }, dispose() {} });
  const SkeletonUtils = { clone: obj => obj };
  const MagicEffects = runInNewContext(fxSource + "\nMagicEffects;", { THREE, SPELLS, SkeletonUtils, ANIME_AWS_ARTS, createAnimeAwsVfx });
  const playerTarget = new Object3D();
  playerTarget.position.set(10, 6.0, 10);
  const effects = new MagicEffects({ add() {}, remove() {} }, { character: () => ({ _target: playerTarget }) });

  effects.spawn("lightning", { x: 0, y: 4.0, z: 0 }, { x: 10, y: 9.0, z: 0 });
  const bolt = effects.active[0];
  assert.equal(bolt.object.position.y, 4.0, "lightning group placed at from.y");
  assert.equal(capturedCurvePoints[0].y, 3.0, "lightning starts at from.y + 3 in world space");
  assert.equal(capturedCurvePoints.at(-1).y, 8.0, "lightning ends at to.y + 3 in world space (4 + 8 = 12 = 9 + 3)");

  const pushState = { x: 10, y: 6.0, z: 10 };
  effects.spawn("almighty-push", pushState, { range: 32, duration: 2.4 });
  effects.update(0.8);
  assert.ok(playerTarget.position.y > 23, `almighty-push should lift character above base y=6 (got ${playerTarget.position.y})`);
  const pushFx = effects.active.find(e => e.kind === "almighty-push");
  assert.equal(pushFx.object.position.y, 0, "almighty-push ground shockwave anchors to terrain y=0");
  effects.remove(pushFx);
  assert.equal(playerTarget.position.y, 6.0, "removing almighty-push restores character to base y=6.0");

  // All ground-scale fields, domains, corridors & sky-drops anchor to y=0 even when cast from a 38u mountain peak
  for (const kind of [
    "blade-barrage", "omniscience", "titan-meteor", "susanoo-mecha",
    "aurora-excalibur", "infinite-void", "malevolent-shrine", "domain", "frost",
    "time-rewind", "planetary-devastation", "release-boundary", "release-wave",
  ]) {
    effects.spawn(kind, { x: 100, y: 38, z: -85, dx: 0, dz: -1 }, { range: 34, duration: 2.0 });
    const fx = effects.active.at(-1);
    assert.equal(fx.object.position.y, 0, `${kind} must anchor to world ground y=0 from y=38 peak`);
    effects.update(0.1);
    assert.equal(fx.object.position.y, 0, `${kind} must remain anchored at y=0 during update()`);
    effects.remove(fx);
  }
  for (const artId of [
    "kms-golden-chains", "sqs-unlimited-queue", "cloudtrail-audit-matrix",
    "glacier-deep-archive", "codepipeline-blade-rain",
  ]) {
    const fx = effects.spawn(artId, { x: 100, y: 38, z: -85, dx: 0, dz: -1 }, { range: 34, duration: 2.0 });
    assert.equal(fx.from.y, 0, `${artId} from.y must anchor to world ground y=0 from y=38 peak`);
    assert.equal(fx.group.position.y, 0.2, `${artId} group.position.y must sit flush on ground (0.2)`);
  }
  const novaFx = effects.spawn("guardduty-threat-nova", { x: 100, y: 38, z: -85, dx: 0, dz: -1 }, { range: 72, duration: 2.5 });
  assert.equal(novaFx.from.y, 38, "guardduty-threat-nova forward crescent fires from caster height y=38");
});

test("Rapier3D Village house pitched roofs prevent interior clipping from ground and vil-plaza-step and slide hero off cleanly", async () => {
  const RAPIER = await loadRapier();
  const physics = new WorldPhysics(RAPIER, MAPS.village, { spawn: [0, 20], buildings: BUILDINGS });

  // Exact visual roof height of roof-gable-end.glb at house scale 8 + roof scale (2, 1.6, 2)
  const visualRoofY = (b, wx, wz) => {
    const dx = wx - b.x;
    const dz = wz - b.z;
    const rot = b.rotation || 0;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (lx < -8.57 || lx > 8.80 || Math.abs(lz) > 8.57) return null;
    const tZ = 1 - Math.abs(lz) / 8.57;
    const tX = lx < 0 ? 1 - (-lx) / 8.57 : 1;
    return 8.0 + 7.31 * Math.min(tZ, tX);
  };

  try {
    assert.equal(buildHouseRoofHullVertices(0).length, 6 * 3, "house roof convex hull should have 6 vertices");

    // 1. Jumping from ground (y=0) AND from vil-plaza-step height (y=6.0) into all 6 houses from all 4 sides
    // must NEVER leave the hero inside the visual house/roof interior, and must settle outside the house!
    for (let i = 0; i < BUILDINGS.length; i++) {
      const b = BUILDINGS[i];
      for (const [ox, oz, dx, dz] of [
        [0, 10.5, 0, -0.32],
        [0, -10.5, 0, 0.32],
        [10.5, 0, -0.32, 0],
        [-10.5, 0, 0.32, 0],
      ]) {
        // Ground jump (y=0)
        physics.setPlayerFeetPosition(b.x + ox, 0, b.z + oz);
        physics.resetJump(0);
        assert.equal(physics.startJump(), true);
        for (let step = 0; step < 85; step++) {
          const r = physics.movePlayer(dx, dz, 0.02);
          const ry = visualRoofY(b, r.x, r.z);
          assert.ok(
            ry === null || r.y >= ry - 0.15,
            `ground jump clipped inside house[${i}] at step ${step}: pos=(${r.x.toFixed(2)}, ${r.y.toFixed(2)}, ${r.z.toFixed(2)}) < roofY=${ry?.toFixed(2)}`,
          );
        }

        // Elevated jump from vil-plaza-step height (y=6.0)
        physics.setPlayerFeetPosition(b.x + ox, 6.0, b.z + oz);
        physics.vy = 28;
        physics.grounded = false;
        physics._coyoteTimer = 0;
        let res = null;
        for (let step = 0; step < 130; step++) {
          res = physics.movePlayer(step < 40 ? dx : 0, step < 40 ? dz : 0, 0.02);
          const ry = visualRoofY(b, res.x, res.z);
          assert.ok(
            ry === null || res.y >= ry - 0.15,
            `y=6 jump clipped inside house[${i}] at step ${step}: pos=(${res.x.toFixed(2)}, ${res.y.toFixed(2)}, ${res.z.toFixed(2)}) < roofY=${ry?.toFixed(2)}`,
          );
        }
        const insideFootprint = Math.abs(res.x - b.x) < 8.5 && Math.abs(res.z - b.z) < 8.5;
        assert.equal(
          insideFootprint,
          false,
          `hero should slide off house[${i}] roof instead of staying inside/stuck: (${res.x.toFixed(2)}, ${res.y.toFixed(2)}, ${res.z.toFixed(2)})`,
        );
      }
    }

    // 2. Dropping directly onto the pitched roof of BUILDINGS[4] (east of vil-plaza-step) slides hero safely outside to y=0
    const eastHouse = BUILDINGS[4]; // (47, 4)
    physics.setPlayerFeetPosition(eastHouse.x - 4, 14.0, eastHouse.z);
    physics.vy = 0;
    physics.grounded = false;
    let settled = null;
    for (let step = 0; step < 160; step++) settled = physics.movePlayer(0, 0, 0.02);
    assert.equal(settled.grounded, true, "hero sliding off pitched roof should land on ground");
    assert.ok(settled.y < 0.2, `expected hero back on ground y~0 after roof slide, got y=${settled.y}`);
    assert.ok(settled.x <= eastHouse.x - 8.5, `hero should slide completely outside house west wall, got x=${settled.x}`);

    // 3. Monster probeStep from elevated ledge onto house roof must report blocked (steep roof slope > 38°)
    const stepOnHouse = physics.probeStep({ x: eastHouse.x - 10, y: 6.0, z: eastHouse.z }, { x: eastHouse.x - 4, z: eastHouse.z });
    assert.equal(stepOnHouse.status, "blocked", `house roof must be blocked to monster step probes, got ${JSON.stringify(stepOnHouse)}`);

    // 4. Destroying a house disables BOTH wall and roof colliders, and recovery re-enables BOTH
    eastHouse.destroyed = true;
    physics.syncDestructibles();
    const destroyedSurf = physics.querySurface(eastHouse.x - 3, eastHouse.z, 16, 48);
    assert.ok(destroyedSurf.y < 0.1, `destroyed house roof collider must disable too, got y=${destroyedSurf.y}`);
    eastHouse.destroyed = false;
    physics.syncDestructibles();
    const recoveredSurf = physics.querySurface(eastHouse.x - 3, eastHouse.z, 16, 48);
    assert.ok(recoveredSurf.y > 10.0, `recovered house roof collider must re-enable, got y=${recoveredSurf.y}`);
  } finally {
    BUILDINGS.forEach(b => { b.destroyed = false; });
    physics.dispose();
  }
});

test("Rapier3D expedition structures (Dungeon walls, Citadel spires, Foundry hologram, Archipelago towers) match visual heights without clipping", async () => {
  const RAPIER = await loadRapier();

  // 1. Dungeon maze wall (h=13): jumping from ground or y=6.5 must never enter wall interior
  const dungeon = new WorldPhysics(RAPIER, MAPS.dungeon, { spawn: MAPS.dungeon.spawn });
  try {
    const divider = MAPS.dungeon.obstacles.find(o => o.width === 4 && o.depth === 39 && o.height === 13);
    assert.ok(divider, "expected interior Dungeon divider wall");
    dungeon.setPlayerFeetPosition(divider.x - 4.0, 6.0, divider.z);
    dungeon.vy = 28;
    dungeon.grounded = false;
    for (let i = 0; i < 80; i++) {
      const r = dungeon.movePlayer(i < 35 ? 0.28 : 0, 0, 0.02);
      const insideXZ = Math.abs(r.x - divider.x) < divider.width / 2 - 0.1 &&
        Math.abs(r.z - divider.z) < divider.depth / 2 - 0.1;
      assert.ok(
        !insideXZ || r.y >= divider.height - 0.15,
        `clipped inside dungeon wall at (${r.x.toFixed(2)}, ${r.y.toFixed(2)}, ${r.z.toFixed(2)}) < h=${divider.height}`,
      );
    }
  } finally {
    dungeon.dispose();
  }

  // 2. Citadel castle tower (base 0..0.65h + pyramid spire 0.64h..1.12h): never clips inside tower or spire
  const citadel = new WorldPhysics(RAPIER, MAPS.citadel, { spawn: MAPS.citadel.spawn });
  try {
    const tower = MAPS.citadel.obstacles[0]; // (-85, 85, 36, 36, 22) -> spire apex ~24.64
    const peakSurf = citadel.querySurface(tower.x, tower.z, 30, 48);
    assert.ok(peakSurf.y >= tower.height * 1.08, `citadel spire collider must reach >= 1.08h, got ${peakSurf.y}`);
    citadel.setPlayerFeetPosition(tower.x, 7.0, tower.z + tower.depth / 2 + 2.5);
    citadel.vy = 28;
    citadel.grounded = false;
    for (let i = 0; i < 80; i++) {
      const r = citadel.movePlayer(0, i < 35 ? -0.3 : 0, 0.02);
      const insideBase = Math.abs(r.x - tower.x) < tower.width / 2 - 0.1 &&
        Math.abs(r.z - tower.z) < tower.depth / 2 - 0.1;
      assert.ok(
        !insideBase || r.y >= tower.height * 0.64,
        `clipped inside citadel tower base at (${r.x.toFixed(2)}, ${r.y.toFixed(2)}, ${r.z.toFixed(2)})`,
      );
    }
  } finally {
    citadel.dispose();
  }

  // 3. Foundry 2-tier cylindrical hologram (console r=8.4 H=3.5 + lifted floating orb y=6.8..14 r=4.5), floating display wall (y=2..12), and cylindrical barrels
  const foundry = new WorldPhysics(RAPIER, MAPS.foundry, {
    spawn: MAPS.foundry.spawn,
    solidProps: [
      { x: 0, z: -45, y: 0, kind: "holo", collisionRadius: 8.4, height: 3.5 },
      { x: 0, z: -45, y: 6.8, kind: "holo-orb", collisionRadius: 4.5, height: 7.2 },
      { x: -90, z: 111.8, y: 2.0, kind: "computer", halfW: 6.51, halfD: 4.17, height: 10.0 },
      { x: 25, z: 40, y: 0, kind: "container", collisionRadius: 2.38, height: 5.5 },
    ],
  });
  try {
    // Jump onto cylindrical hologram console deck at (0, -37.2) -> y ~ 3.5, with open headroom under the floating planet
    foundry.setPlayerFeetPosition(0, 0, -34.2);
    foundry.resetJump(0);
    assert.equal(foundry.startJump(), true);
    let holoRes = null;
    for (let i = 0; i < 70; i++) {
      const dz = foundry.feetPosition.z > -37.2 ? -0.14 : 0;
      holoRes = foundry.movePlayer(0, dz, 0.02);
    }
    assert.equal(holoRes.grounded, true, "hero should stand on Foundry hologram console deck");
    assert.ok(holoRes.y >= 3.4 && holoRes.y <= 3.75, `expected hologram console deck y~3.5, got ${holoRes.y}`);
    // Old protruding square corner at (7.8, -37.2) (dist=11.0 > 8.4) is now empty air (no invisible corner!)
    const holoCorner = foundry.querySurface(7.8, -37.2, 6, 48);
    assert.ok(holoCorner.y < 0.1, `cylindrical hologram console must not protrude into empty corner, got y=${holoCorner.y}`);

    const holoOrbTop = foundry.querySurface(0, -45, 18, 48);
    assert.ok(holoOrbTop.y >= 13.8, `foundry hologram upper orb must reach 14u visual height, got ${holoOrbTop.y}`);

    // Wide display wall (y=2.0..12.0) blocks standing hero (capsule top 2.7u) outside z=115.97
    foundry.setPlayerFeetPosition(-90, 0, 118.5);
    let wallRes = null;
    for (let i = 0; i < 20; i++) wallRes = foundry.movePlayer(0, -0.35, 0.02);
    assert.ok(wallRes.z >= 116.5, `wide display wall must block hero outside z=115.97, got z=${wallRes.z}`);

    // Giant 4-legged Foundry table structures (station:structure) are hollow underneath so hero walks cleanly inside (-90, 95)
    foundry.setPlayerFeetPosition(-64, 0, 95);
    let insideRes = null;
    for (let i = 0; i < 80; i++) insideRes = foundry.movePlayer(-0.35, 0, 0.02);
    assert.ok(insideRes.x < -82 && insideRes.y < 0.2,
      `hero should walk cleanly underneath Foundry table structure to center (-90, 95), got (${insideRes.x.toFixed(1)}, y=${insideRes.y.toFixed(2)})`);
    const tableRoof = foundry.querySurface(-90, 95, 18, 48);
    assert.ok(tableRoof.y >= 13.5 && tableRoof.y <= 14.3, `Foundry table overhead roof slab sits at y~14, got ${tableRoof.y}`);
  } finally {
    foundry.dispose();
  }

  // 4. Archipelago lighthouse (0.355 * 1.15h), giant boulder (H=9.0, r=6.12), supply crate (2.4*s), bent palm
  const arch = new WorldPhysics(RAPIER, MAPS.archipelago, {
    spawn: MAPS.archipelago.spawn,
    trees: [{ x: 20, z: 20, scale: 0.5, rotation: 0, colliderHeight: 6.0, colliderRadius: 0.48, colliderX: 21.035, colliderZ: 20 }],
    solidProps: [
      { x: 40, z: 40, kind: "rock", collisionRadius: 6.12, height: 9.0 },
      { x: -20, z: 20, kind: "crate", halfW: 1.34, halfD: 1.63, height: 1.92, rotationY: 0.5 },
    ],
  });
  try {
    const t0 = MAPS.archipelago.obstacles[0];
    const t0Top = arch.querySurface(t0.x, t0.z, 28, 48);
    assert.ok(t0Top.y >= t0.height * 1.14, `archipelago lighthouse collider must match 1.15h (${t0.height * 1.15}), got ${t0Top.y}`);
    // Outside tight cylindrical lighthouse (r = 4.025) at dx=4.8 stays clear (no giant 11x11 invisible gap!)
    const t0Outside = arch.querySurface(t0.x + 4.8, t0.z, 28, 48);
    assert.ok(t0Outside.y < 0.1, `tight lighthouse footprint should stay open at dx=4.8, got y=${t0Outside.y}`);
    // Cylindrical watchtower (idx=1, w=22 -> r=11) has NO protruding invisible square corner at diagonal (+9.5, +9.5) (dist=13.4 > 11)
    const t1 = MAPS.archipelago.obstacles[1];
    const t1Corner = arch.querySurface(t1.x + 9.5, t1.z + 9.5, 28, 48);
    assert.ok(t1Corner.y < 0.1, `cylindrical watchtower must not have protruding square corner, got y=${t1Corner.y}`);

    const boulderTop = arch.querySurface(40, 40, 12, 48);
    assert.ok(boulderTop.y >= 8.8 && boulderTop.y <= 9.2, `archipelago giant boulder must respect height=9.0, got ${boulderTop.y}`);
    arch.setPlayerFeetPosition(40, 0, 48.5);
    let bRes = null;
    for (let i = 0; i < 20; i++) bRes = arch.movePlayer(0, -0.35, 0.02);
    assert.ok(bRes.z >= 46.8, `archipelago giant boulder (r=6.12) must block outside radius, got z=${bRes.z}`);

    // Jump onto supply crate (H = 1.92)
    arch.setPlayerFeetPosition(-20, 0, 23.2);
    arch.resetJump(0);
    assert.equal(arch.startJump(), true);
    let cRes = null;
    for (let i = 0; i < 65; i++) {
      const dz = arch.feetPosition.z > 20.1 ? -0.14 : 0;
      cRes = arch.movePlayer(0, dz, 0.02);
    }
    assert.equal(cRes.grounded, true, "hero should land on Archipelago supply crate");
    assert.ok(cRes.y >= 1.8 && cRes.y <= 2.15, `expected supply crate top y~1.92, got y=${cRes.y}`);

    // Bent palm trunk offset collider at (21.035, 20) with exact height=6.0
    const palmTop = arch.querySurface(21.035, 20, 10, 48);
    assert.ok(palmTop.y >= 5.8 && palmTop.y <= 6.2, `bent palm should have exact height 6.0 at shifted trunk, got y=${palmTop.y}`);
  } finally {
    arch.dispose();
  }
});

test("Rapier3D static-item audit: Village bench/cart/fence/no-phantom-chests, Dungeon crystal, Mountains/Desert rocks, Citadel walls, Gate lintel", async () => {
  const RAPIER = await loadRapier();

  // 1. Village: bench (0.90), rotated cart (2.41), offset perimeter fence (x=+61.775, H=2.28, NO phantom wall at x=+59), no phantom chests
  const vil = new WorldPhysics(RAPIER, MAPS.village, {
    spawn: [0, 20],
    solidProps: [
      { x: 61.775, z: 20, y: 0, kind: "fence", halfW: 0.28, halfD: 3.0, height: 2.28 },
      { x: 83.2, z: -90.4, y: 0, kind: "arch-pier", halfW: 1.8, halfD: 0.6, height: 12.0 },
      { x: -4.3, z: 150, y: 0, kind: "gate-pillar", halfW: 0.6, halfD: 0.7, height: 9.4 },
      { x: 4.3, z: 150, y: 0, kind: "gate-pillar", halfW: 0.6, halfD: 0.7, height: 9.4 },
      { x: 0, z: 150, y: 9.4, kind: "gate-lintel", halfW: 5.0, halfD: 0.7, height: 1.2 },
    ],
  });
  try {
    // Bench at (-13, 17), H=0.90: autostep or jump cleanly onto seat!
    vil.setPlayerFeetPosition(-13, 0, 19.2);
    vil.resetJump(0);
    assert.equal(vil.startJump(), true);
    let r = null;
    for (let i = 0; i < 60; i++) r = vil.movePlayer(0, vil.feetPosition.z > 17.05 ? -0.14 : 0, 0.02);
    assert.equal(r.grounded, true);
    assert.ok(r.y >= 0.85 && r.y <= 1.1, `expected hero on bench seat y~0.90, got y=${r.y}`);

    // Rotated Cart at (36.80, -10.84), H=2.41, rotY=-0.4
    vil.setPlayerFeetPosition(36.80, 0, -6.2);
    vil.resetJump(0);
    assert.equal(vil.startJump(), true);
    for (let i = 0; i < 65; i++) r = vil.movePlayer(0, vil.feetPosition.z > -10.8 ? -0.18 : 0, 0.02);
    assert.equal(r.grounded, true);
    assert.ok(r.y >= 2.3 && r.y <= 2.6, `expected hero on rotated cart top y~2.41, got y=${r.y}`);

    // Perimeter fence: NO phantom wall at x=59, real visual fence blocks at x=61.775, and hero can jump ON TOP at y~2.28
    vil.setPlayerFeetPosition(56.5, 0, 20);
    for (let i = 0; i < 30; i++) r = vil.movePlayer(0.25, 0, 0.02);
    assert.ok(r.x > 59.5 && r.x < 60.5, `hero must pass x=59 (no phantom wall) and stop before x=61.775, got x=${r.x}`);
    assert.equal(vil.startJump(), true);
    for (let i = 0; i < 65; i++) r = vil.movePlayer(vil.feetPosition.x < 61.7 ? 0.12 : 0, 0, 0.02);
    assert.equal(r.grounded, true);
    assert.ok(r.y >= 2.18 && r.y <= 2.48, `expected hero standing on perimeter fence top y~2.28, got y=${r.y}`);

    // Gate portal center (0, 150) stays 100% pass-through at y=0, while top lintel is solid at y=9.4..10.6
    vil.setPlayerFeetPosition(0, 0, 146);
    for (let i = 0; i < 30; i++) r = vil.movePlayer(0, 0.3, 0.02);
    assert.ok(r.z > 152, `gate portal opening must stay pass-through, got z=${r.z}`);
    const lintelTop = vil.querySurface(0, 150, 12, 48);
    assert.ok(lintelTop.y >= 10.4 && lintelTop.y <= 10.8, `gate lintel top should be at y~10.6, got y=${lintelTop.y}`);
    // Arrival ground query at gate elevation (fromY=0) must resolve to ground y=0 under the arch, NOT y=10.6 on top of the lintel!
    const arrivalGround = vil.querySurface(0, 150, 0, 48);
    assert.ok(arrivalGround.y < 0.1, `arrival at gate center with refY=0 must land on ground (y=0), not lintel, got y=${arrivalGround.y}`);

    // No phantom chest colliders at old CHESTS coords (-110, -48)
    const chestCheck = vil.querySurface(-110, -48, 5, 48);
    assert.ok(chestCheck.y < 0.1, `phantom chest collider must be removed, got y=${chestCheck.y}`);
  } finally {
    vil.dispose();
  }

  // 2. Dungeon chamber crystal (y=2.8..5.4, r=1.2) is cleanly jumpable onto top at y~5.4
  const dng = new WorldPhysics(RAPIER, MAPS.dungeon, {
    spawn: MAPS.dungeon.spawn,
    solidProps: [{ x: 24, z: -24, y: 2.8, kind: "crystal", collisionRadius: 1.2, height: 2.6 }],
  });
  try {
    dng.setPlayerFeetPosition(24, 0, -20.5);
    dng.resetJump(0);
    assert.equal(dng.startJump(), true);
    let r = null;
    for (let i = 0; i < 75; i++) r = dng.movePlayer(0, dng.feetPosition.z > -23.9 ? -0.15 : 0, 0.02);
    assert.equal(r.grounded, true, "hero should land cleanly on Dungeon crystal top");
    assert.ok(r.y >= 5.25 && r.y <= 5.65, `expected Dungeon crystal top y~5.4, got y=${r.y}`);
  } finally {
    dng.dispose();
  }

  // 3. Mountains & Desert scenery rocks block horizontally and are cleanly jumpable (H=2.0*s / 1.2*s)
  //    AND Desert pyramid / Frostpeak mountain slopes are climbable straight up to their peaks!
  const mtn = new WorldPhysics(RAPIER, MAPS.mountains, {
    spawn: MAPS.mountains.spawn,
    solidProps: [{ x: 20, z: 120, y: 0, kind: "rock", collisionRadius: 0.76, height: 1.6 }],
  });
  try {
    mtn.setPlayerFeetPosition(20, 0, 123.5);
    mtn.resetJump(0);
    assert.equal(mtn.startJump(), true);
    let r = null;
    for (let i = 0; i < 65; i++) r = mtn.movePlayer(0, mtn.feetPosition.z > 120.1 ? -0.14 : 0, 0.02);
    assert.equal(r.grounded, true, "hero should land on Mountains rock");
    assert.ok(r.y >= 1.5 && r.y <= 1.85, `expected Mountains rock top y~1.6, got y=${r.y}`);

    // Walk straight up the steepest Frostpeak mountain slope (obstacle[3], H=38) to the peak
    const peakMtn = MAPS.mountains.obstacles[3];
    mtn.setPlayerFeetPosition(peakMtn.x - 34, 0, peakMtn.z);
    mtn.resetJump(0);
    for (let i = 0; i < 420; i++) {
      const dx = peakMtn.x - mtn.feetPosition.x;
      const dz = peakMtn.z - mtn.feetPosition.z;
      const d = Math.hypot(dx, dz);
      r = mtn.movePlayer(d > 0.35 ? (dx / d) * 0.28 : 0, d > 0.35 ? (dz / d) * 0.28 : 0, 0.02);
    }
    assert.equal(r.grounded, true, "hero should stand solidly on Frostpeak mountain peak");
    assert.ok(r.y >= peakMtn.height - 1.0, `expected hero at mountain peak y~${peakMtn.height}, got y=${r.y}`);
  } finally {
    mtn.dispose();
  }

  const des = new WorldPhysics(RAPIER, MAPS.desert, { spawn: MAPS.desert.spawn });
  try {
    // Walk straight up the Sunspire Great Pyramid slope (obstacle[1], H=45) to the very peak
    const pyr = MAPS.desert.obstacles[1];
    des.setPlayerFeetPosition(pyr.x - 40, 0, pyr.z);
    des.resetJump(0);
    let pr = null;
    for (let i = 0; i < 480; i++) {
      const dx = pyr.x - des.feetPosition.x;
      const dz = pyr.z - des.feetPosition.z;
      const d = Math.hypot(dx, dz);
      const step = d > 0.35 ? Math.min(0.28, d) : 0;
      pr = des.movePlayer(d > 0.35 ? (dx / d) * step : 0, d > 0.35 ? (dz / d) * step : 0, 0.02);
    }
    assert.equal(pr.grounded, true, "hero should stand solidly on Great Pyramid peak");
    assert.ok(pr.y >= pyr.height - 0.5, `expected hero at Great Pyramid peak y~${pyr.height}, got y=${pr.y}`);
  } finally {
    des.dispose();
  }

  // 4. Citadel curtain walls block at limit - 2.1 (192.9) and corner tower blocks before ±189
  const cit = new WorldPhysics(RAPIER, MAPS.citadel, { spawn: MAPS.citadel.spawn });
  try {
    cit.setPlayerFeetPosition(188, 0, 0);
    let r = null;
    for (let i = 0; i < 30; i++) r = cit.movePlayer(0.4, 0, 0.02);
    assert.ok(r.x <= 192.0, `Citadel inner curtain wall must block before x=192.9, got x=${r.x}`);
  } finally {
    cit.dispose();
  }
});

test("Rapier3D variable-height jump (short hop vs full hold) and consumeLandingDrop tracking", async () => {
  const RAPIER = await loadRapier();
  const map = {
    id: "test-varjump",
    limit: 120,
    obstacles: [],
    platforms: [
      { id: "drop-deck", x: 0, z: 0, width: 8, depth: 8, y: 4.5, solid: true, destructible: false },
    ],
    ramps: [],
  };
  const physics = new WorldPhysics(RAPIER, map, { spawn: [20, 20] });
  try {
    // 1. Holding Space (setJumpHeld(true)) reaches full jump apex >= 6.6u and reports drop height on landing
    physics.setJumpHeld(true);
    assert.equal(physics.startJump(), true);
    let holdMaxY = 0;
    let res = null;
    for (let i = 0; i < 90; i++) {
      res = physics.movePlayer(0, 0, 0.02);
      if (res.y > holdMaxY) holdMaxY = res.y;
    }
    assert.equal(res.grounded, true, "hero should land back on ground after full jump");
    assert.ok(holdMaxY >= 6.6, `expected full-hold jump apex >= 6.6u, got ${holdMaxY.toFixed(3)}`);
    const holdDrop = physics.consumeLandingDrop();
    assert.ok(Math.abs(holdDrop - holdMaxY) < 0.2, `expected consumeLandingDrop() ~${holdMaxY.toFixed(2)}, got ${holdDrop.toFixed(2)}`);
    assert.equal(physics.consumeLandingDrop(), 0, "consumeLandingDrop() must reset to 0 after consumption");

    // 2. Releasing Space early (setJumpHeld(false)) produces a crisp short hop (3.0u <= maxY <= 4.8u)
    physics.setJumpHeld(false);
    assert.equal(physics.startJump(), true);
    let tapMaxY = 0;
    for (let i = 0; i < 70; i++) {
      res = physics.movePlayer(0, 0, 0.02);
      if (res.y > tapMaxY) tapMaxY = res.y;
    }
    assert.equal(res.grounded, true, "hero should land back on ground after short hop");
    assert.ok(tapMaxY >= 3.0 && tapMaxY <= 4.8, `expected short-hop apex in [3.0, 4.8], got ${tapMaxY.toFixed(3)}`);
    const tapDrop = physics.consumeLandingDrop();
    assert.ok(Math.abs(tapDrop - tapMaxY) < 0.2, `expected short-hop landing drop ~${tapMaxY.toFixed(2)}, got ${tapDrop.toFixed(2)}`);
    assert.equal(physics.consumeLandingDrop(), 0);

    // 3. Per-call opts ({ jumpHeld: false }) cuts jump height without overriding setJumpHeld(true)
    physics.setJumpHeld(true);
    assert.equal(physics.startJump(), true);
    let optsTapMaxY = 0;
    for (let i = 0; i < 70; i++) {
      // Hold for 2 frames (40ms tap), then release via opts
      res = physics.movePlayer(0, 0, 0.02, null, { jumpHeld: i < 2 });
      if (res.y > optsTapMaxY) optsTapMaxY = res.y;
    }
    assert.ok(optsTapMaxY >= 3.0 && optsTapMaxY <= 4.8, `expected 40ms tap via opts in [3.0, 4.8], got ${optsTapMaxY.toFixed(3)}`);
    physics.consumeLandingDrop();

    // 4. Walking off a 4.5u elevated platform records ~4.5u landing drop on touchdown
    physics.setPlayerFeetPosition(0, 4.5, 3.6);
    physics.resetJump();
    assert.equal(physics.grounded, true);
    for (let i = 0; i < 65; i++) {
      res = physics.movePlayer(0, i < 10 ? 0.35 : 0, 0.02);
    }
    assert.equal(res.grounded, true);
    assert.ok(res.y < 0.1);
    const ledgeDrop = physics.consumeLandingDrop();
    assert.ok(ledgeDrop >= 4.2 && ledgeDrop <= 4.8, `expected ledge walk-off drop ~4.5u, got ${ledgeDrop.toFixed(2)}`);
    assert.equal(physics.consumeLandingDrop(), 0);
  } finally {
    physics.dispose();
  }
});
