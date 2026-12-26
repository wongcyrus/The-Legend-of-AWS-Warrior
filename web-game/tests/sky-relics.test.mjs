import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import { MAPS } from "../v2/maps.js";
import { loadRapier, WorldPhysics } from "../v2/physics.js";
import {
  SKY_RELIC_STORAGE_KEY,
  SKY_RELIC_REWARDS,
  SkyRelicManager,
  readCollectedRelicIds,
  writeCollectedRelicIds,
  formatSkyRelicBanner,
} from "../v2/sky-relics.js";

function memStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _map: map,
  };
}

function buildSolidPropsForMap(map) {
  const props = [];
  if (map.id === "dungeon") {
    for (const x of [-96, 0, 96]) {
      for (const z of [-96, 0, 96]) {
        props.push({ x: x + 24, z: z - 24, y: 2.8, collisionRadius: 1.2, height: 2.6, kind: "crystal" });
      }
    }
  }
  if (map.id === "foundry") {
    props.push({ x: 0, z: -45, y: 0, halfW: 8.75, halfD: 8.75, height: 3.5, kind: "holo" });
    props.push({ x: 0, z: -45, y: 3.5, collisionRadius: 6.6, height: 10.5, kind: "holo-orb" });
    for (const b of map.obstacles) {
      props.push({ x: b.x, z: b.z + b.depth / 2 + 0.8, y: 0, halfW: 6.51, halfD: 4.17, height: 12.0, kind: "computer" });
    }
    for (const [x, z] of [[-52, 60], [52, 60], [-60, -85], [60, -85]]) {
      props.push({ x, z, y: 1.8, collisionRadius: 2.1, height: 4.4, kind: "crystal" });
    }
  }
  return props;
}

test("all 7 maps define valid unique skyRelics covering big climbable props & high platforms", () => {
  const seenIds = new Set();
  let total = 0;
  for (const [mapId, map] of Object.entries(MAPS)) {
    assert.ok(Array.isArray(map.skyRelics), `${mapId} missing skyRelics array`);
    assert.ok(map.skyRelics.length >= 3 && map.skyRelics.length <= 6, `${mapId} should have 3-6 skyRelics, got ${map.skyRelics.length}`);
    for (const relic of map.skyRelics) {
      assert.ok(relic.id && !seenIds.has(relic.id), `duplicate/empty relic id ${relic.id}`);
      seenIds.add(relic.id);
      assert.ok(Number.isFinite(relic.x) && Number.isFinite(relic.z) && Number.isFinite(relic.y), `${relic.id} finite coords`);
      assert.ok(relic.y >= 3.0 && relic.y <= 10.0, `${relic.id} height ${relic.y} should be an elevated vantage point`);
      assert.ok(Math.abs(relic.x) < map.limit - 4 && Math.abs(relic.z) < map.limit - 4, `${relic.id} inside map limit`);
      assert.ok(typeof relic.label === "string" && relic.label.trim().length > 0, `${relic.id} label`);
      assert.ok(relic.kind === "prop" || relic.kind === "platform", `${relic.id} valid kind`);
      total++;
    }
  }
  assert.equal(total, 29);
  // Iconic big climbable static props included
  assert.ok(MAPS.village.skyRelics.some(r => r.id === "vil-stall-red" && r.kind === "prop"));
  assert.ok(MAPS.village.skyRelics.some(r => r.id === "vil-stall-green" && r.kind === "prop"));
  assert.ok(MAPS.dungeon.skyRelics.some(r => r.id === "dng-north-altar" && r.kind === "prop"));
  assert.ok(MAPS.foundry.skyRelics.some(r => r.id === "fnd-holo-deck" && r.kind === "prop"));
  assert.ok(MAPS.foundry.skyRelics.some(r => r.id === "fnd-core-apex" && r.y === 9.5));
});

test("every Sky Relic across all 7 maps sits directly on a flat Rapier3D surface with zero overhead embedding", async () => {
  const RAPIER = await loadRapier();

  for (const [mapId, map] of Object.entries(MAPS)) {
    const physics = new WorldPhysics(RAPIER, map, {
      spawn: map.spawn,
      solidProps: buildSolidPropsForMap(map),
    });
    try {
      for (const r of map.skyRelics) {
        const surf = physics.querySurface(r.x, r.z, r.y + 0.5, 32);
        assert.equal(surf.hit, true, `${mapId}/${r.id}: must hit a static Rapier surface`);
        assert.ok(
          Math.abs(surf.y - r.y) <= 0.30,
          `${mapId}/${r.id}: surface Y mismatch (expected ${r.y}, got ${surf.y})`,
        );
        assert.ok(
          surf.ny >= 0.90,
          `${mapId}/${r.id}: surface must be flat/standable (ny=${surf.ny})`,
        );

        // Overhead clearance ray from r.y + 8.0 down: must land on the exact same top surface,
        // proving the relic is NOT embedded inside any roof, orb, pillar, or upper collider.
        const highSurf = physics.querySurface(r.x, r.z, r.y + 8.0, 32);
        assert.ok(
          Math.abs(highSurf.y - r.y) <= 0.30,
          `${mapId}/${r.id}: overhead collider detected at y=${highSurf.y} (expected ${r.y})`,
        );
      }
    } finally {
      physics.dispose();
    }
  }
});

test("every Sky Relic across all 7 maps is genuinely climbable/reachable via Rapier3D jump or ramp chain", async () => {
  const RAPIER = await loadRapier();

  // Verify every relic has either a direct jump <= 6.5u from adjacent ground OR a reachable stepping/ramp launchpad within jump range
  const launchPoints = {
    village: {
      "vil-stall-red": [-15, 0, 14.5],
      "vil-stall-green": [17, 0, 17.5],
      "vil-plaza-step": [24, 3.5, -2.5],
      "vil-forest-step": [-93, 4.0, -78],
      "vil-south-step": [4, 4.0, 75],
      "vil-ruins-step": [119, 4.5, -47],
    },
    mountains: {
      "mtn-mid-tier2": [-14, 8.5, 15],
      "mtn-mid-step": [5, 4.5, 15],
      "mtn-south-step": [16, 4.0, 140],
      "mtn-north-deck": [0, 5.0, -110],
    },
    desert: {
      "des-zig-tier2": [0, 4.0, 129.5],
      "des-mesa-pillar": [-9.5, 4.5, -15],
      "des-north-dais": [0, 5.0, -110],
    },
    dungeon: {
      "dng-north-altar": [0, 0, -102],
      "dng-mid-step": [-4.5, 4.0, -2],
      "dng-south-step": [4.5, 3.5, 89],
      "dng-west-deck": [-96, 4.0, 21],
    },
    citadel: {
      "cit-mid-step-w": [-5.5, 4.5, -5],
      "cit-mid-step-e": [5.5, 4.5, -5],
      "cit-south-step": [-5.5, 4.5, 104],
      "cit-north-dais": [0, 5.0, -81],
    },
    foundry: {
      "fnd-holo-deck": [0, 0, -34.0],
      "fnd-core-apex": [12, 7.0, 11.5],
      "fnd-core-pod-w": [-6.5, 4.5, 9],
      "fnd-north-deck": [-1, 5.0, -86],
    },
    archipelago: {
      "arc-stack-w": [-6.5, 4.0, -6],
      "arc-stack-e": [4.5, 4.0, -6],
      "arc-harbor-step": [4.5, 4.0, 125],
      "arc-north-deck": [-1, 4.5, -96],
    },
  };

  for (const [mapId, map] of Object.entries(MAPS)) {
    const physics = new WorldPhysics(RAPIER, map, {
      spawn: map.spawn,
      solidProps: buildSolidPropsForMap(map),
    });
    try {
      for (const r of map.skyRelics) {
        const launch = launchPoints[mapId]?.[r.id];
        assert.ok(launch, `missing launch point for ${mapId}/${r.id}`);
        const [lx, ly, lz] = launch;
        // Confirm launch point itself sits on a real walkable Rapier surface
        const launchSurf = physics.querySurface(lx, lz, ly + 0.5, 32);
        assert.ok(
          Math.abs(launchSurf.y - ly) <= 0.35 && launchSurf.ny >= 0.85,
          `${mapId}/${r.id}: launch (${lx},${ly},${lz}) not on walkable surface (got y=${launchSurf.y}, ny=${launchSurf.ny})`,
        );
        // Vertical step from launch to relic must be <= 6.5u (well within 7.0u jump apex)
        assert.ok(r.y - ly <= 6.5, `${mapId}/${r.id}: vertical delta ${r.y - ly} exceeds 6.5u jump limit`);

        // Simulate actual Rapier3D jump & landing from launch onto the relic
        physics.setPlayerFeetPosition(lx, ly, lz);
        physics.resetJump(ly);
        if (r.y > ly + 0.3) {
          assert.equal(physics.startJump(), true, `${mapId}/${r.id}: jump should start cleanly`);
        }
        let res = null;
        for (let step = 0; step < 90; step++) {
          const dx = r.x - physics.feetPosition.x;
          const dz = r.z - physics.feetPosition.z;
          const d = Math.hypot(dx, dz);
          const move = d > 0.25 ? Math.min(0.28, d) : 0;
          res = physics.movePlayer(d > 0.01 ? (dx / d) * move : 0, d > 0.01 ? (dz / d) * move : 0, 0.02);
        }
        const distXZ = Math.hypot(res.x - r.x, res.z - r.z);
        assert.equal(res.grounded, true, `${mapId}/${r.id}: hero must land grounded`);
        assert.ok(Math.abs(res.y - r.y) <= 0.40, `${mapId}/${r.id}: landed Y=${res.y}, expected ~${r.y}`);
        assert.ok(distXZ < 2.2, `${mapId}/${r.id}: landed within collection radius (distXZ=${distXZ.toFixed(2)})`);
      }
    } finally {
      physics.dispose();
    }
  }
});

test("SkyRelicManager builds beacons, collects on climb, grants rewards & Sky Surge, persists IDs, and prevents duplicate farming", () => {
  const storage = memStorage();
  const root = new THREE.Group();
  const collectedEvents = [];

  const mgr = new SkyRelicManager(root, MAPS.village, {
    storage,
    onCollect: evt => collectedEvents.push(evt),
  });

  assert.equal(mgr.totalCount, 6);
  assert.equal(mgr.collectedCount, 0);
  assert.equal(mgr.surgeActive, false);
  assert.equal(mgr.speedMultiplier, 1);
  assert.equal(mgr.powerMultiplier, 1);

  const redStallEntry = mgr.entries.find(e => e.spec.id === "vil-stall-red");
  assert.ok(redStallEntry);
  assert.equal(redStallEntry.collected, false);
  assert.equal(redStallEntry.beacon.visible, true);
  assert.equal(redStallEntry.coreBeam.visible, true);

  // Standing on ground directly beneath the stall canopy (y=0 vs y=6.18) must NOT collect it!
  let events = mgr.update(0.05, { x: -15, y: 0, z: 10 });
  assert.equal(events.length, 0);
  assert.equal(mgr.collectedCount, 0);

  // Climbing onto the canopy (y=6.18) collects it!
  events = mgr.update(0.05, { x: -15, y: 6.18, z: 10.2 });
  assert.equal(events.length, 1);
  assert.equal(collectedEvents.length, 1);
  assert.equal(events[0].relic.id, "vil-stall-red");
  assert.equal(events[0].xp, SKY_RELIC_REWARDS.xp);
  assert.equal(events[0].heal, SKY_RELIC_REWARDS.heal);
  assert.equal(events[0].surgeDuration, SKY_RELIC_REWARDS.surgeDuration);
  assert.equal(events[0].collectedInMap, 1);
  assert.equal(events[0].totalInMap, 6);
  assert.match(events[0].banner, /Red Market Canopy \(1\/6\)/);
  assert.match(events[0].banner, /\+30 XP/);
  assert.match(events[0].banner, /\+35 HP/);
  assert.match(events[0].banner, /Sky Surge 15s/);

  // Visual state switched to conquered cyan crest with beacon hidden & celebration burst active
  assert.equal(redStallEntry.collected, true);
  assert.equal(redStallEntry.beacon.visible, false);
  assert.equal(redStallEntry.coreBeam.visible, false);
  assert.equal(redStallEntry.crystalMat.opacity, 0.38);
  assert.equal(mgr.bursts.length, 1);

  // Sky Surge buff active (+18% speed, +15% power)
  assert.equal(mgr.surgeActive, true);
  assert.equal(mgr.speedMultiplier, 1.18);
  assert.equal(mgr.powerMultiplier, 1.15);

  // Remaining on the canopy must NOT grant duplicate XP/HP
  events = mgr.update(0.05, { x: -15, y: 6.18, z: 10.0 });
  assert.equal(events.length, 0);
  assert.equal(collectedEvents.length, 1);

  // Advance time past burst lifetime (~1.1s): celebration burst cleans up cleanly
  for (let i = 0; i < 15; i++) mgr.update(0.1, { x: 0, y: 0, z: 20 });
  assert.equal(mgr.bursts.length, 0);
  assert.equal(mgr.surgeActive, true);

  // Advance past 15s Sky Surge duration: multipliers return to 1.0
  for (let i = 0; i < 160; i++) mgr.update(0.1, { x: 0, y: 0, z: 20 });
  assert.equal(mgr.surgeActive, false);
  assert.equal(mgr.speedMultiplier, 1);
  assert.equal(mgr.powerMultiplier, 1);

  // Persistence check: fresh SkyRelicManager with same storage loads conquered state & blocks duplicate XP farming
  const persisted = readCollectedRelicIds(storage);
  assert.equal(persisted.has("vil-stall-red"), true);
  assert.ok(storage.getItem(SKY_RELIC_STORAGE_KEY).includes("vil-stall-red"));

  const root2 = new THREE.Group();
  const collected2 = [];
  const mgr2 = new SkyRelicManager(root2, MAPS.village, {
    storage,
    onCollect: evt => collected2.push(evt),
  });
  const redEntry2 = mgr2.entries.find(e => e.spec.id === "vil-stall-red");
  assert.equal(redEntry2.collected, true);
  assert.equal(redEntry2.beacon.visible, false);
  assert.equal(mgr2.collectedCount, 1);

  const dupEvents = mgr2.update(0.05, { x: -15, y: 6.18, z: 10 });
  assert.equal(dupEvents.length, 0);
  assert.equal(collected2.length, 0);

  mgr.dispose();
  mgr2.dispose();
  assert.equal(mgr.entries.length, 0);
  assert.equal(mgr2.entries.length, 0);
});

test("storage helpers fail safely without localStorage and main.js _onSkyRelicCollected grants XP, capped HP, chime, and status", () => {
  assert.equal(readCollectedRelicIds(null).size, 0);
  assert.equal(writeCollectedRelicIds(["a"], null), false);
  const banner = formatSkyRelicBanner({ id: "x", label: "Apex" }, 2, 4);
  assert.equal(banner, "✦ Sky Relic · Apex (2/4) — +30 XP · +35 HP · Sky Surge 15s");

  // VM-load Game class from main.js to verify _onSkyRelicCollected & _initSkyRelics safety
  const mainSrc = readFileSync(new URL("../v2/main.js", import.meta.url), "utf8");
  const gameClassSrc = mainSrc.match(/class Game[\s\S]*?(?=\nconst game =)/)[0];
  const Game = runInNewContext(`${gameClassSrc}\nGame;`, {
    MAPS,
    SkyRelicManager,
    document: { getElementById: () => null },
  });

  const broadcasts = [];
  const sounds = [];
  const statuses = [];
  const health = {
    _health: 80,
    _maxHealth: 100,
    _params: { experience: 10, strength: 50 },
    IsAlive: () => true,
    _UpdateUI: () => {},
  };
  const fakeGame = {
    player: {
      Broadcast: msg => broadcasts.push(msg),
      GetComponent: name => (name === "HealthComponent" ? health : null),
    },
    sound: { play: cue => sounds.push(cue) },
    status: msg => statuses.push(msg),
  };

  Game.prototype._onSkyRelicCollected.call(fakeGame, {
    xp: 30,
    heal: 35,
    surgeDuration: 15,
    banner: "✦ Sky Relic · Red Market Canopy (1/6) — +30 XP · +35 HP · Sky Surge 15s",
  });

  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].topic, "health.add-experience");
  assert.equal(broadcasts[0].value, 30);
  assert.equal(health._health, 100, "heal should be capped at _maxHealth");
  assert.deepEqual(sounds, ["chest"]);
  assert.equal(statuses.length, 1);
  assert.equal(fakeGame._skySurgeRemaining, 15);
});
