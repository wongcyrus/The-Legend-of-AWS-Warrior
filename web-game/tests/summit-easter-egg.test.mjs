import test from "node:test";
import assert from "node:assert/strict";
import { MAPS } from "../v2/maps.js";
import { COMBO_ARTS } from "../v2/magic.js";
import {
  SUMMIT_COOLDOWN_SECONDS,
  SUMMIT_CHARGE_DURATION,
  SUMMIT_HOLD_SECONDS,
  SUMMIT_SPOTS,
  SUMMIT_VOLLEYS,
  summitSpotsForMap,
  pickRandomSummitVolley,
  SummitEasterEggManager,
} from "../v2/summit-easter-egg.js";

test("all 7 realms have predefined summit spots inside walkable bounds and valid 2-3 art themed volleys", () => {
  const comboIds = new Set(COMBO_ARTS.map(c => c.id));
  for (const [mapId, map] of Object.entries(MAPS)) {
    const spots = summitSpotsForMap(mapId);
    assert.ok(spots.length >= 1, `${mapId} must define at least 1 predefined summit spot`);
    for (const s of spots) {
      assert.ok(Math.abs(s.x) < map.limit - 8 && Math.abs(s.z) < map.limit - 8,
        `${mapId}:${s.id} (${s.x}, ${s.z}) must stay inside walkable limit ${map.limit}`);
      assert.ok(s.y >= 2.2 && s.radius >= 3.5, `${mapId}:${s.id} valid height and trigger radius`);
    }
  }
  assert.ok(SUMMIT_VOLLEYS.length >= 5, "at least 5 themed multi-art volleys");
  for (const v of SUMMIT_VOLLEYS) {
    assert.ok(v.arts.length >= 2 && v.arts.length <= 3, `${v.id} must fire 2-3 arts simultaneously`);
    for (const artId of v.arts) {
      assert.ok(artId === "ultimate" || comboIds.has(artId), `${v.id} art ${artId} must be a valid combo or ultimate`);
    }
  }
  const v1 = pickRandomSummitVolley(() => 0.0);
  const v2 = pickRandomSummitVolley(() => 0.0, v1.id);
  assert.notEqual(v1.id, v2.id, "pickRandomSummitVolley avoids repeating the previous volley");
});

test("SummitEasterEggManager triggers after dwell, enforces 90s per-realm cooldown, and respects Exam Mode", () => {
  assert.equal(SUMMIT_COOLDOWN_SECONDS, 90);
  const cooldowns = new Map();
  let unlocked = null;
  const mtnMgr = new SummitEasterEggManager(null, MAPS.mountains, {
    realmCooldowns: cooldowns,
    random: () => 0.15,
    onUnlock: b => { unlocked = b; },
  });
  const summit = SUMMIT_SPOTS.mountains[0]; // Glacier Switchback Summit y=8.5

  // Standing on ground below the summit must not trigger
  mtnMgr.update(1.0, { x: summit.x, y: 0, z: summit.z });
  assert.equal(unlocked, null, "ground player under summit must not trigger");

  // Standing on top of summit for less than dwell time must not trigger yet
  mtnMgr.update(0.25, { x: summit.x, y: summit.y, z: summit.z });
  mtnMgr.update(0.25, { x: summit.x, y: summit.y, z: summit.z });
  assert.equal(unlocked, null);

  // Completing dwell (0.25*4 = 1.0s >= 0.85s) unlocks a 2-3 art volley and starts 90s realm cooldown
  mtnMgr.update(0.25, { x: summit.x, y: summit.y, z: summit.z });
  const res = mtnMgr.update(0.25, { x: summit.x, y: summit.y, z: summit.z });
  assert.ok(res && unlocked, "standing on summit unlocks Easter egg");
  assert.ok(res.volley.arts.length >= 2 && res.volley.arts.length <= 3);
  assert.ok(Math.abs(mtnMgr.getRealmCooldown("mountains") - 90) < 0.01, "90s per-realm cooldown started");
  assert.equal(mtnMgr.hasActiveBlessing(), true);

  // Consuming the blessing clears it; mountains stays on 90s cooldown
  const consumed = mtnMgr.consumeBlessing();
  assert.equal(consumed.volley.id, res.volley.id);
  assert.equal(mtnMgr.hasActiveBlessing(), false);
  unlocked = null;
  mtnMgr.update(1.5, { x: summit.x, y: summit.y, z: summit.z });
  assert.equal(unlocked, null, "mountains cannot re-trigger during 90s cooldown");

  // Travelling to another realm (desert) CAN trigger immediately while mountains cools down
  const desMgr = new SummitEasterEggManager(null, MAPS.desert, {
    realmCooldowns: cooldowns,
    random: () => 0.5,
  });
  const desSpot = SUMMIT_SPOTS.desert[0];
  desMgr.update(0.25, { x: desSpot.x, y: desSpot.y, z: desSpot.z });
  desMgr.update(0.25, { x: desSpot.x, y: desSpot.y, z: desSpot.z });
  desMgr.update(0.25, { x: desSpot.x, y: desSpot.y, z: desSpot.z });
  const desBlessing = desMgr.update(0.25, { x: desSpot.x, y: desSpot.y, z: desSpot.z });
  assert.ok(desBlessing, "different realm can trigger its own summit blessing independently");
  assert.ok(desMgr.getRealmCooldown("desert") > 88);
  assert.ok(desMgr.getRealmCooldown("mountains") > 87);

  // Unused blessing expires cleanly after SUMMIT_CHARGE_DURATION
  for (let i = 0; i < Math.ceil(SUMMIT_CHARGE_DURATION / 0.25) + 2; i++) desMgr.update(0.25, { x: 0, y: 0, z: 0 });
  assert.equal(desMgr.hasActiveBlessing(), false);

  // Exam mode completely disables Summit Easter Eggs
  const examMgr = new SummitEasterEggManager(null, MAPS.foundry, {
    isDisabled: () => true,
  });
  const fndSpot = SUMMIT_SPOTS.foundry[0];
  for (let i = 0; i < 10; i++) examMgr.update(0.2, { x: fndSpot.x, y: fndSpot.y, z: fndSpot.z });
  assert.equal(examMgr.hasActiveBlessing(), false, "Exam Mode disables Summit Easter Eggs");

  // Curated rarity & secrecy: 1–2 special spots per realm (all 4 pyramid peaks in desert), none right beside spawn
  for (const [mapId, map] of Object.entries(MAPS)) {
    const spots = summitSpotsForMap(mapId);
    const maxSpots = mapId === "desert" ? MAPS.desert.obstacles.length : 2;
    assert.ok(spots.length >= 1 && spots.length <= maxSpots, `${mapId} should keep curated rare secret spots (got ${spots.length})`);
    const [sx, sz] = map.spawn || [0, 0];
    for (const s of spots) {
      const distFromSpawn = Math.hypot(s.x - sx, s.z - sz);
      assert.ok(distFromSpawn >= 50, `${mapId}:${s.id} must not be right beside spawn (dist=${distFromSpawn.toFixed(1)})`);
    }
  }
  assert.ok(summitSpotsForMap("mountains").some(s => s.x === 100 && s.z === -85 && s.y === 38), "Frostpeak Crown Peak (H=38) kept");
  for (const obs of MAPS.desert.obstacles) {
    assert.ok(
      summitSpotsForMap("desert").some(s => s.x === obs.x && s.z === obs.z && s.y === obs.height),
      `Desert pyramid (${obs.x}, ${obs.z}, H=${obs.height}) must have a Summit Easter Egg at its apex`,
    );
  }

  // Visual shimmer stays hidden from afar (>24u) and softly reveals when climbing close
  const mockObj = () => ({ visible: true, position: { set() {} }, rotation: {}, children: [], add(c) { this.children.push(c); } });
  const mockThree = {
    DoubleSide: 2,
    Group: class { constructor() { Object.assign(this, mockObj()); } },
    Mesh: class { constructor(g, m) { Object.assign(this, mockObj(), { geometry: g, material: m }); } },
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } dispose() {} },
    RingGeometry: class { dispose() {} },
    OctahedronGeometry: class { dispose() {} },
  };
  const visMgr = new SummitEasterEggManager(mockObj(), MAPS.mountains, { THREE: mockThree });
  const crown = SUMMIT_SPOTS.mountains[0];
  visMgr.update(0.1, { x: 0, y: 0, z: 180 });
  assert.equal(visMgr.visuals[0].group.visible, false, "shimmer stays hidden when player is far away at spawn");
  visMgr.update(0.1, { x: crown.x, y: crown.y - 3, z: crown.z + 6 });
  assert.equal(visMgr.visuals[0].group.visible, true, "shimmer reveals when player climbs close to the secret peak");
});
