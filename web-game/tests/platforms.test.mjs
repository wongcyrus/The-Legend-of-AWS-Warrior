import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  MAPS,
  evaluateSurfaceHeight,
  getRampFootPoint,
  isInsidePlatformOrRampFootprint,
  isMapWalkable,
} from '../v2/maps.js';
import { BUILDINGS, RUIN_WALLS, LAKE, CHESTS, BOSS, isWalkable } from '../v2/layout.js';
import { AWS_LANDMARKS } from '../v2/aws-theme.js';
import {
  MAPS as SERVER_MAPS,
  evaluateSurfaceHeight as serverEvaluateSurfaceHeight,
  getRampFootPoint as serverGetRampFootPoint,
} from '../../src/MultiplayerServer/game-data.mjs';

const VALID_STYLES = new Set(['timber', 'stone', 'ice', 'sandstone', 'vault', 'citadel', 'foundry', 'pier']);
const VALID_DIRS = new Set(['N', 'S', 'E', 'W']);

function boxOf(item) {
  if ('dir' in item) {
    const ns = item.dir === 'N' || item.dir === 'S';
    const hx = (ns ? item.width : item.length) / 2;
    const hz = (ns ? item.length : item.width) / 2;
    return { id: item.id, minX: item.x - hx, maxX: item.x + hx, minZ: item.z - hz, maxZ: item.z + hz };
  }
  const hx = item.width / 2;
  const hz = item.depth / 2;
  return { id: item.id, minX: item.x - hx, maxX: item.x + hx, minZ: item.z - hz, maxZ: item.z + hz };
}

function pointBoxDist(px, pz, box) {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dz = Math.max(box.minZ - pz, 0, pz - box.maxZ);
  return Math.hypot(dx, dz);
}

function boxesOverlapArea(a, b) {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return ox > 0 && oz > 0 ? ox * oz : 0;
}

function rampEndPoint(r, high = true) {
  const halfLen = r.length / 2;
  const s = high ? 1 : -1;
  const y = high ? r.yEnd : r.yStart;
  if (r.dir === 'N') return { x: r.x, z: r.z - s * halfLen, y };
  if (r.dir === 'S') return { x: r.x, z: r.z + s * halfLen, y };
  if (r.dir === 'E') return { x: r.x + s * halfLen, z: r.z, y };
  if (r.dir === 'W') return { x: r.x - s * halfLen, z: r.z, y };
  throw new Error(`Invalid dir ${r.dir}`);
}

test('all 7 maps define exact 44 platforms and 29 ramps with valid schema, angles <= 30 deg, and width >= 6', () => {
  const expectedCounts = {
    village: { platforms: 8, ramps: 5 },
    mountains: { platforms: 6, ramps: 4 },
    desert: { platforms: 6, ramps: 4 },
    dungeon: { platforms: 6, ramps: 4 },
    citadel: { platforms: 6, ramps: 4 },
    foundry: { platforms: 6, ramps: 4 },
    archipelago: { platforms: 6, ramps: 4 },
  };
  let totalPlatforms = 0;
  let totalRamps = 0;
  const seenIds = new Set();

  for (const [id, map] of Object.entries(MAPS)) {
    assert.ok(Array.isArray(map.platforms), `${id} missing platforms array`);
    assert.ok(Array.isArray(map.ramps), `${id} missing ramps array`);
    assert.equal(map.platforms.length, expectedCounts[id].platforms, `${id} platform count`);
    assert.equal(map.ramps.length, expectedCounts[id].ramps, `${id} ramp count`);
    totalPlatforms += map.platforms.length;
    totalRamps += map.ramps.length;

    for (const p of map.platforms) {
      assert.ok(p.id && !seenIds.has(p.id), `duplicate/empty platform id ${p.id}`);
      seenIds.add(p.id);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
      assert.ok(p.width >= 6 && p.depth >= 6, `${p.id} dimensions`);
      assert.ok(p.y >= 3.5 && p.y <= 10, `${p.id} height ${p.y}`);
      assert.equal(p.thickness, 0.8, `${p.id} thickness`);
      assert.equal(typeof p.solid, 'boolean', `${p.id} solid flag`);
      assert.ok(VALID_STYLES.has(p.style), `${p.id} invalid style ${p.style}`);
      assert.equal(p.destructible, true, `${p.id} must be destructible`);
      const box = boxOf(p);
      assert.ok(Math.abs(box.minX) < map.limit - 4 && Math.abs(box.maxX) < map.limit - 4, `${p.id} X within limit`);
      assert.ok(Math.abs(box.minZ) < map.limit - 4 && Math.abs(box.maxZ) < map.limit - 4, `${p.id} Z within limit`);
    }

    for (const r of map.ramps) {
      assert.ok(r.id && !seenIds.has(r.id), `duplicate/empty ramp id ${r.id}`);
      seenIds.add(r.id);
      assert.ok(Number.isFinite(r.x) && Number.isFinite(r.z));
      assert.ok(r.width >= 6, `${r.id} width ${r.width} < 6`);
      assert.ok(r.length >= 8, `${r.id} length ${r.length}`);
      assert.ok(r.yStart >= 0 && r.yEnd > r.yStart, `${r.id} yStart/yEnd`);
      assert.ok(VALID_DIRS.has(r.dir), `${r.id} invalid dir ${r.dir}`);
      assert.ok(VALID_STYLES.has(r.style), `${r.id} invalid style ${r.style}`);
      assert.equal(r.destructible, true, `${r.id} must be destructible`);

      const angleDeg = Math.atan2(r.yEnd - r.yStart, r.length) * (180 / Math.PI);
      assert.ok(angleDeg >= 20 && angleDeg <= 30, `${r.id} angle ${angleDeg.toFixed(2)} deg out of range`);
      const box = boxOf(r);
      assert.ok(Math.abs(box.minX) < map.limit - 4 && Math.abs(box.maxX) < map.limit - 4, `${r.id} X within limit`);
      assert.ok(Math.abs(box.minZ) < map.limit - 4 && Math.abs(box.maxZ) < map.limit - 4, `${r.id} Z within limit`);
    }
  }

  assert.equal(totalPlatforms, 44);
  assert.equal(totalRamps, 29);

  // Bedrock Foundry floating pods are solid: false; all other platforms are solid: true
  const nonSolidIds = Object.values(MAPS)
    .flatMap(m => m.platforms)
    .filter(p => p.solid === false)
    .map(p => p.id)
    .sort();
  assert.deepEqual(nonSolidIds, ['fnd-core-apex', 'fnd-core-pod-e', 'fnd-core-pod-w']);
});

test('all 29 ramps have flush seams (< 0.05u) with connecting platforms and 0 self-overlaps across all 7 maps', () => {
  for (const map of Object.values(MAPS)) {
    const items = [...map.platforms, ...map.ramps];
    const boxes = items.map(boxOf);

    // Zero interior overlap between any two structures (touching edges are flush seams, area === 0)
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const area = boxesOverlapArea(boxes[i], boxes[j]);
        assert.ok(area < 1e-4, `${map.id}: ${boxes[i].id} overlaps ${boxes[j].id} by area ${area}`);
      }
    }

    // Every ramp high edge must sit flush (< 0.05u) against a platform of matching height
    for (const r of map.ramps) {
      const top = rampEndPoint(r, true);
      const connectedTop = map.platforms.some(p => {
        const dist = pointBoxDist(top.x, top.z, boxOf(p));
        return dist < 0.05 && Math.abs(p.y - top.y) < 0.05;
      });
      assert.ok(connectedTop, `${map.id}: ramp ${r.id} high edge (${top.x}, ${top.z}, y=${top.y}) not flush with any platform`);

      // If ramp starts above ground (switchback tier), its foot must also sit flush on a platform at yStart
      if (r.yStart > 0) {
        const foot = rampEndPoint(r, false);
        const connectedFoot = map.platforms.some(p => {
          const dist = pointBoxDist(foot.x, foot.z, boxOf(p));
          return dist < 0.05 && Math.abs(p.y - foot.y) < 0.05;
        });
        assert.ok(connectedFoot, `${map.id}: elevated ramp ${r.id} foot (${foot.x}, ${foot.z}, y=${foot.y}) not flush with lower platform`);
      }
    }
  }
});

test('all 44 platforms and 29 ramps have 0 clearance conflicts against spawns, guides, gates, enemies, obstacles, village landmarks, and all 302 AWS_LANDMARKS', () => {
  const allLandmarks = Object.values(AWS_LANDMARKS).flat();
  assert.equal(allLandmarks.length, 302);

  for (const map of Object.values(MAPS)) {
    const items = [...map.platforms, ...map.ramps];
    const boxes = items.map(boxOf);

    for (const box of boxes) {
      // Spawn point clearance
      assert.ok(pointBoxDist(map.spawn[0], map.spawn[1], box) >= 2, `${map.id}: ${box.id} conflicts with spawn`);

      // Guides
      for (const guide of map.guides) {
        assert.ok(pointBoxDist(guide.x, guide.z, box) >= 1.5, `${map.id}: ${box.id} conflicts with guide ${guide.name}`);
      }

      // Gates
      for (const gate of map.gates) {
        assert.ok(pointBoxDist(gate.x, gate.z, box) >= 3, `${map.id}: ${box.id} conflicts with gate ${gate.to}`);
      }

      // Enemies
      for (const [ex, ez] of map.enemies) {
        assert.ok(pointBoxDist(ex, ez, box) >= 1.5, `${map.id}: ${box.id} conflicts with enemy [${ex},${ez}]`);
      }

      // All 302 AWS landmarks
      for (const lm of AWS_LANDMARKS[map.id]) {
        assert.ok(pointBoxDist(lm.x, lm.z, box) >= 1.5, `${map.id}: ${box.id} conflicts with AWS landmark ${lm.service} at (${lm.x},${lm.z})`);
      }

      // Map obstacles
      for (const obs of map.obstacles) {
        if (map.id === 'mountains') {
          // Elliptical mountain cones: sample box corners & center
          const cx = Math.max(box.minX, Math.min(obs.x, box.maxX));
          const cz = Math.max(box.minZ, Math.min(obs.z, box.maxZ));
          const rx = obs.width / 2;
          const rz = obs.depth / 2;
          const norm = ((cx - obs.x) / rx) ** 2 + ((cz - obs.z) / rz) ** 2;
          assert.ok(norm >= 1, `${map.id}: ${box.id} intersects mountain obstacle at (${obs.x},${obs.z})`);
        } else {
          const obsBox = {
            minX: obs.x - obs.width / 2, maxX: obs.x + obs.width / 2,
            minZ: obs.z - obs.depth / 2, maxZ: obs.z + obs.depth / 2,
          };
          assert.equal(boxesOverlapArea(box, obsBox), 0, `${map.id}: ${box.id} overlaps obstacle at (${obs.x},${obs.z})`);
        }
      }

      // Village-specific landmarks: buildings, ruin walls, lake, fountain, chests, boss
      if (map.id === 'village') {
        for (const b of BUILDINGS) {
          const bBox = { minX: b.x - 8, maxX: b.x + 8, minZ: b.z - 8, maxZ: b.z + 8 };
          assert.equal(boxesOverlapArea(box, bBox), 0, `village: ${box.id} overlaps building (${b.x},${b.z})`);
        }
        for (const w of RUIN_WALLS) {
          const hw = w.rotation === 0 ? 5 : 0.8;
          const hd = w.rotation === 0 ? 0.8 : 5;
          const wBox = { minX: w.x - hw, maxX: w.x + hw, minZ: w.z - hd, maxZ: w.z + hd };
          assert.equal(boxesOverlapArea(box, wBox), 0, `village: ${box.id} overlaps ruin wall (${w.x},${w.z})`);
        }
        // Fountain at (0, -7), r = 4.5
        assert.ok(pointBoxDist(0, -7, box) >= 4.5, `village: ${box.id} overlaps fountain`);
        // Lake ellipse
        const lcx = Math.max(box.minX, Math.min(LAKE.x, box.maxX));
        const lcz = Math.max(box.minZ, Math.min(LAKE.z, box.maxZ));
        const lakeNorm = ((lcx - LAKE.x) / LAKE.rx) ** 2 + ((lcz - LAKE.z) / LAKE.rz) ** 2;
        assert.ok(lakeNorm >= 1, `village: ${box.id} overlaps Mirrorwater Lake`);
        // Chests & Boss
        for (const chest of CHESTS) {
          assert.ok(pointBoxDist(chest.x, chest.z, box) >= 2, `village: ${box.id} overlaps chest ${chest.id}`);
        }
        assert.ok(pointBoxDist(BOSS.x, BOSS.z, box) >= 5, `village: ${box.id} overlaps boss`);
      }

      // Platform/ramp centers must remain walkable in base 2D walkability (not inside obstacles)
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      assert.ok(
        map.id === 'village' ? isWalkable(cx, cz, 0.5) : isMapWalkable(map, cx, cz, 0.5),
        `${map.id}: ${box.id} center (${cx},${cz}) is not on open ground`,
      );
    }
  }
});

test('evaluateSurfaceHeight returns exact heights and unit normals on ground, ramps, platforms, and solid:false pods', () => {
  // Ground
  const ground = evaluateSurfaceHeight(MAPS.village, 0, 20, 0);
  assert.deepEqual(ground, { y: 0, ny: 1, nx: 0, nz: 0, hit: false, surfaceId: null, kind: 'ground' });

  // Solid platform top (vil-plaza-deck at (24,-6), y=3.5)
  const deck = evaluateSurfaceHeight(MAPS.village, 24, -6, 0);
  assert.equal(deck.y, 3.5);
  assert.equal(deck.ny, 1);
  assert.equal(deck.nx, 0);
  assert.equal(deck.nz, 0);
  assert.equal(deck.hit, true);
  assert.equal(deck.surfaceId, 'vil-plaza-deck');
  assert.equal(deck.kind, 'platform');

  // East-climbing ramp (vil-plaza-ramp: x=15, z=-6, length=8 -> x in [11, 19], y: 0 -> 3.5)
  const midE = evaluateSurfaceHeight(MAPS.village, 15, -6, 1.5);
  assert.ok(Math.abs(midE.y - 1.75) < 1e-6);
  assert.equal(midE.hit, true);
  assert.equal(midE.surfaceId, 'vil-plaza-ramp');
  assert.equal(midE.kind, 'ramp');
  assert.ok(Math.abs(Math.hypot(midE.nx, midE.ny, midE.nz) - 1) < 1e-6);
  assert.ok(midE.nx < 0 && midE.ny > 0 && Math.abs(midE.nz) < 1e-6);
  const expectedNyE = 8 / Math.hypot(8, 3.5);
  assert.ok(Math.abs(midE.ny - expectedNyE) < 1e-6);

  // West-climbing ramp (vil-forest-ramp: x=-79, z=-78, length=10 -> x in [-84,-74], y: 0 -> 4.0)
  const quarterW = evaluateSurfaceHeight(MAPS.village, -76.5, -78, 0);
  assert.ok(Math.abs(quarterW.y - 1.0) < 1e-6);
  assert.ok(quarterW.nx > 0 && quarterW.ny > 0 && Math.abs(quarterW.nz) < 1e-6);

  // South-climbing ramp (vil-south-ramp-n: x=0, z=65, length=10 -> z in [60,70], y: 0 -> 4.0)
  const midS = evaluateSurfaceHeight(MAPS.village, 0, 65, 2.0);
  assert.ok(Math.abs(midS.y - 2.0) < 1e-6);
  assert.ok(midS.nz < 0 && midS.ny > 0 && Math.abs(midS.nx) < 1e-6);

  // North-climbing ramp (vil-south-ramp-s: x=0, z=85, length=10 -> z in [80,90], y: 0 -> 4.0)
  const midN = evaluateSurfaceHeight(MAPS.village, 0, 85, 2.0);
  assert.ok(Math.abs(midN.y - 2.0) < 1e-6);
  assert.ok(midN.nz > 0 && midN.ny > 0 && Math.abs(midN.nx) < 1e-6);

  // Elevated 2nd-tier switchback ramp (mtn-mid-ramp2: x=-10, z=15, length=8 -> x in [-14,-6], y: 4.5 -> 8.5, W)
  const switchbackMid = evaluateSurfaceHeight(MAPS.mountains, -10, 15, 6.0);
  assert.ok(Math.abs(switchbackMid.y - 6.5) < 1e-6);
  assert.equal(switchbackMid.surfaceId, 'mtn-mid-ramp2');
  assert.equal(switchbackMid.kind, 'ramp');

  // Critical overpass rule on Bedrock Foundry solid:false pods:
  // fnd-core-pod-w at (-14, 9), y=7.0, solid:false
  const underPodW = evaluateSurfaceHeight(MAPS.foundry, -14, 9, 0);
  assert.equal(underPodW.y, 0);
  assert.equal(underPodW.kind, 'ground');
  assert.equal(underPodW.hit, false);

  const underPodWLowJump = evaluateSurfaceHeight(MAPS.foundry, -14, 9, 3.0);
  assert.equal(underPodWLowJump.y, 0, 'fromY=3.0 + 3.2 = 6.2 < 7.0 must stay on ground');

  const onPodWFromDeck = evaluateSurfaceHeight(MAPS.foundry, -14, 9, 4.5);
  assert.equal(onPodWFromDeck.y, 7.0);
  assert.equal(onPodWFromDeck.surfaceId, 'fnd-core-pod-w');
  assert.equal(onPodWFromDeck.kind, 'platform');
  assert.equal(onPodWFromDeck.hit, true);

  // fnd-core-apex at (12, 20), y=9.5, solid:false
  assert.equal(evaluateSurfaceHeight(MAPS.foundry, 12, 20, 0).y, 0);
  assert.equal(evaluateSurfaceHeight(MAPS.foundry, 12, 20, 6.0).y, 0);
  const onApex = evaluateSurfaceHeight(MAPS.foundry, 12, 20, 7.0);
  assert.equal(onApex.y, 9.5);
  assert.equal(onApex.surfaceId, 'fnd-core-apex');

  // Invalid inputs fail safely to ground
  assert.equal(evaluateSurfaceHeight(MAPS.village, NaN, 0).y, 0);
  assert.equal(evaluateSurfaceHeight(null, 0, 0).y, 0);
});

test('getRampFootPoint, isInsidePlatformOrRampFootprint, and server game-data re-exports match', () => {
  const plazaRamp = MAPS.village.ramps.find(r => r.id === 'vil-plaza-ramp');
  assert.deepEqual(getRampFootPoint(plazaRamp), { x: 11, z: -6, y: 0 });

  const forestRamp = MAPS.village.ramps.find(r => r.id === 'vil-forest-ramp');
  assert.deepEqual(getRampFootPoint(forestRamp), { x: -74, z: -78, y: 0 });

  const southRampN = MAPS.village.ramps.find(r => r.id === 'vil-south-ramp-n');
  assert.deepEqual(getRampFootPoint(southRampN), { x: 0, z: 60, y: 0 });

  const southRampS = MAPS.village.ramps.find(r => r.id === 'vil-south-ramp-s');
  assert.deepEqual(getRampFootPoint(southRampS), { x: 0, z: 90, y: 0 });

  const switchbackRamp = MAPS.mountains.ramps.find(r => r.id === 'mtn-mid-ramp2');
  assert.deepEqual(getRampFootPoint(switchbackRamp), { x: -6, z: 15, y: 4.5 });

  // Footprint check with and without margin
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, 24, -6), true);
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, 15, -6), true);
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, 30.5, -6, 0), false);
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, 30.5, -6, 3), true);
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, 0, 20, 3), false);

  // Server game-data re-exports match client evaluator identically
  assert.deepEqual(
    serverEvaluateSurfaceHeight(SERVER_MAPS.foundry, -14, 9, 0),
    evaluateSurfaceHeight(MAPS.foundry, -14, 9, 0),
  );
  assert.deepEqual(
    serverEvaluateSurfaceHeight(SERVER_MAPS.foundry, -14, 9, 7.0),
    evaluateSurfaceHeight(MAPS.foundry, -14, 9, 7.0),
  );
  assert.deepEqual(
    serverGetRampFootPoint(SERVER_MAPS.mountains.ramps[2]),
    getRampFootPoint(MAPS.mountains.ramps[2]),
  );
});

test('buildPlatformsAndRamps builds meshes for all 7 maps with watertight wedges and registers destructibles', () => {
  const src = readFileSync(new URL('../v2/map-world.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace(/export function /g, 'function ');

  class Group {
    constructor() {
      this.children = [];
      this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.userData = {};
    }
    add(child) { this.children.push(child); }
  }
  class BufferGeometry {
    constructor() { this.attributes = {}; this.groups = []; this.normalsComputed = false; }
    setAttribute(name, attr) { this.attributes[name] = attr; }
    addGroup(start, count, matIndex) { this.groups.push({ start, count, matIndex }); }
    computeVertexNormals() { this.normalsComputed = true; }
  }
  class BufferAttribute {
    constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
  }
  class BoxGeometry {
    constructor(w, h, d) { this.w = w; this.h = h; this.d = d; }
  }
  class Mesh {
    constructor(geometry, material) {
      this.geometry = geometry;
      this.material = material;
      this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { x: 0, y: 0, z: 0 };
      this.userData = {};
    }
  }
  const THREE = { Group, BufferGeometry, BufferAttribute, BoxGeometry, Mesh };
  const { buildPlatformsAndRamps } = runInNewContext(src + '\n({ buildPlatformsAndRamps });', {
    THREE, evaluateSurfaceHeight, isInsidePlatformOrRampFootprint,
    instances: () => [], normalized: m => m, mapScenery: () => [], AWS_LANDMARKS,
  });

  for (const map of Object.values(MAPS)) {
    const destructibleCalls = [];
    const scene = new Group();
    const world = {
      scene,
      map,
      material: (color, extra = {}) => ({ color, ...extra }),
      mesh(geometry, material, x, y, z, parent = scene) {
        const m = new Mesh(geometry, material);
        m.position.set(x, y, z);
        m.receiveShadow = true;
        parent.add(m);
        return m;
      },
      registerDestructibles: (...args) => destructibleCalls.push(args),
      registerDestructibleObject: (...args) => destructibleCalls.push(args),
      registerSolidProp: (...args) => destructibleCalls.push(args),
    };

    const built = buildPlatformsAndRamps(world, map);
    assert.ok(built, `${map.id} should return built result`);
    assert.equal(built.platforms.length, map.platforms.length, `${map.id} platform groups`);
    assert.equal(built.ramps.length, map.ramps.length, `${map.id} ramp groups`);
    const coreCalls = destructibleCalls.filter(c => c[2]?.syncId);
    const stepCalls = destructibleCalls.filter(c => c[0] === 'platform' && c[2]?.collidable === true);
    assert.equal(coreCalls.length, map.platforms.length + map.ramps.length, `${map.id} must register every platform/ramp as destructible`);
    assert.ok(stepCalls.length >= 2, `${map.id} should add intermediate stepping ledges across elevated platform gaps`);

    // Verify every ramp wedge geometry is a valid BufferGeometry with normals and multi-material groups
    for (const rGroup of built.ramps) {
      const wedge = rGroup.children[0];
      assert.ok(wedge.geometry instanceof BufferGeometry);
      assert.equal(wedge.geometry.normalsComputed, true);
      assert.ok(wedge.geometry.attributes.position.count >= 24, 'watertight wedge has >= 8 triangles (24 verts)');
      assert.equal(wedge.geometry.groups.length, 2);
      assert.equal(wedge.castShadow, true);
      assert.equal(wedge.receiveShadow, true);
      assert.equal(rGroup.userData.destructible, true);
    }

    // Verify floating pods (solid: false) build thin 0.55x0.55 corner pillars
    if (map.id === 'foundry') {
      const podW = built.platforms.find(g => g.userData.platformId === 'fnd-core-pod-w');
      assert.ok(podW);
      assert.equal(podW.userData.solid, false);
      const pillars = podW.children.filter(c => c.geometry instanceof BoxGeometry && c.geometry.w === 0.55 && c.geometry.d === 0.55);
      assert.equal(pillars.length, 4, 'solid:false pod must have 4 corner support pillars');
    }
  }
});

test('instances() clones material(s) and buildExpedition never shares a material between Mesh and InstancedMesh (Three r118)', () => {
  const assetsSrc = readFileSync(new URL('../v2/assets.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace(/export class /g, 'class ')
    .replace(/export const /g, 'const ')
    .replace(/export function /g, 'function ');

  class Mat {
    constructor(color) { this.color = color; }
    clone() { return new Mat(this.color); }
  }
  class Object3D {
    constructor() {
      this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.scale = { setScalar(s) { this.s = s; } };
      this.matrix = {};
      this.matrixWorld = {};
    }
    updateMatrix() {}
    updateMatrixWorld() {}
  }
  class Matrix4 { multiplyMatrices() {} }
  class BufferGeometry {
    constructor() { this.isBufferGeometry = true; this.attrs = {}; }
    clone() { return new BufferGeometry(); }
    fromGeometry() { return this; }
    setAttribute(k, v) { this.attrs[k] = v; }
  }
  class InstancedMesh {
    constructor(geometry, material, count) {
      this.geometry = geometry;
      this.material = material;
      this.count = count;
      this.isInstancedMesh = true;
      this.instanceMatrix = { needsUpdate: false };
    }
    setMatrixAt() {}
  }
  const { instances } = runInNewContext(assetsSrc + '\n({ instances });', {
    THREE: { Object3D, Matrix4, BufferGeometry, InstancedMesh },
  });

  // 1. Single material and multi-material array are always cloned for InstancedMesh
  const sharedSingle = new Mat(0xb7894e);
  const sharedArr = [new Mat(0x111111), new Mat(0x222222)];
  const parent = { children: [], add(c) { this.children.push(c); } };
  const makeTemplate = mat => ({
    updateMatrixWorld() {},
    traverse(fn) { fn({ isMesh: true, geometry: new BufferGeometry(), material: mat, matrixWorld: {} }); },
  });
  const [instSingle] = instances(parent, makeTemplate(sharedSingle), [{ x: 1, z: 2 }]);
  assert.notEqual(instSingle.material, sharedSingle, 'InstancedMesh must not share single material reference');
  assert.equal(instSingle.material.color, sharedSingle.color);

  const [instArr] = instances(parent, makeTemplate(sharedArr), [{ x: 1, z: 2 }]);
  assert.ok(Array.isArray(instArr.material));
  assert.notEqual(instArr.material[0], sharedArr[0], 'InstancedMesh must clone material array elements');
  assert.notEqual(instArr.material[1], sharedArr[1]);

  // 2. buildExpedition on desert and mountains never shares obstacleMaterial with peakMeshes
  const mapWorldSrc = readFileSync(new URL('../v2/map-world.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace(/export function /g, 'function ');
  class Group {
    constructor() {
      this.children = [];
      this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.userData = {};
    }
    add(c) { this.children.push(c); }
  }
  class Geom {
    constructor() { this.isBufferGeometry = true; this.boundingBox = { min: { x: -1, z: -1 }, max: { x: 1, z: 1 } }; }
    rotateY() {}
    computeBoundingBox() {}
    translate() {}
    clone() { return new Geom(); }
    setAttribute() {}
    addGroup() {}
    computeVertexNormals() {}
  }
  class Mesh {
    constructor(geometry, material) {
      this.isMesh = true;
      this.geometry = geometry;
      this.material = material;
      this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { x: 0, y: 0, z: 0 };
      this.scale = { set() {} };
      this.userData = {};
      this.matrixWorld = {};
    }
    updateMatrixWorld() {}
    traverse(fn) { fn(this); }
  }
  class BufferAttribute { constructor(a, n) { this.array = a; this.itemSize = n; } }
  const { buildExpedition } = runInNewContext(mapWorldSrc + '\n({ buildExpedition });', {
    THREE: {
      Group, Mesh, InstancedMesh, Object3D, Matrix4, BufferAttribute,
      BufferGeometry: Geom, BoxGeometry: Geom, PlaneGeometry: Geom, ConeGeometry: Geom,
    },
    instances,
    normalized: () => new Mesh(new Geom(), new Mat(0xcccccc)),
    mapScenery: () => [],
    evaluateSurfaceHeight,
    isInsidePlatformOrRampFootprint,
    AWS_LANDMARKS,
  });

  for (const mapId of ['desert', 'mountains']) {
    const regularMaterials = new Set();
    const instancedMaterials = new Set();
    const scene = new Group();
    const detail = new Group();
    const world = {
      scene,
      detail,
      map: MAPS[mapId],
      scenery: { trees: [] },
      models: { 'rock-small': {}, 'tree-high': {}, Bush_1: {} },
      material: color => new Mat(color),
      mesh(geo, mat, x, y, z, parentNode = scene) {
        const m = new Mesh(geo, mat);
        m.position.set(x, y, z);
        parentNode.add(m);
        for (const mm of (Array.isArray(mat) ? mat : [mat])) regularMaterials.add(mm);
        return m;
      },
      sign() {},
      registerDestructibleObject() {},
      registerDestructibles() {},
    };
    buildExpedition(world);
    for (const child of [...scene.children, ...detail.children]) {
      if (child.isInstancedMesh) {
        for (const mm of (Array.isArray(child.material) ? child.material : [child.material])) {
          instancedMaterials.add(mm);
        }
      }
    }
    assert.ok(instancedMaterials.size > 0, `${mapId} should build instanced peakMeshes`);
    for (const mat of instancedMaterials) {
      assert.equal(regularMaterials.has(mat), false, `${mapId} must not share a material between Mesh and InstancedMesh`);
    }
  }

  // 3. Procedural scenery clearance around vil-forest-ramp uses >= 4.5u margin
  const worldSrc = readFileSync(new URL('../v2/world.js', import.meta.url), 'utf8');
  assert.match(worldSrc, /isInsidePlatformOrRampFootprint\(map, point\.x, point\.z, 4\.5\)/);
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, -75.5, -71.9, 4.5), true);
  assert.equal(isInsidePlatformOrRampFootprint(MAPS.village, -74.5, -84.8, 4.5), true);

  // 4. Edge Archipelago boats and ships are moored inside walkable map bounds with tapered recessed decks (not flat rectangles) & boarding jetties
  const arcMap = MAPS.archipelago;
  const arcScene = new Group();
  const arcDetail = new Group();
  const registered = [];
  const solidProps = [];
  const arcWorld = {
    map: arcMap,
    scene: arcScene,
    detail: arcDetail,
    scenery: {},
    destructibles: [],
    models: new Proxy({}, { get: () => new Mesh(new Geom(), new Mat(0xcccccc)) }),
    material: color => new Mat(color),
    mesh(geo, mat, x = 0, y = 0, z = 0) {
      const m = new Mesh(geo, mat);
      m.position.set(x, y, z);
      arcScene.add(m);
      return m;
    },
    sign() {},
    registerDestructibleObject(kind, obj, opts) {
      registered.push({ kind, opts });
      arcWorld.destructibles.push({ kind, ...opts });
    },
    registerSolidProp(prop) { solidProps.push(prop); },
    registerDestructibles() {},
  };
  buildExpedition(arcWorld);
  const ships = registered.filter(r => r.kind === 'ship');
  assert.equal(ships.length, 4, 'Archipelago should register all 4 ships & rowboat');
  for (const s of ships) {
    assert.ok(Math.abs(s.opts.x) < arcMap.limit - 10 && Math.abs(s.opts.z) < arcMap.limit - 10,
      `ship at (${s.opts.x}, ${s.opts.z}) must be well inside walkable limit ${arcMap.limit}`);
    assert.equal(s.opts.collidable, false, 'ship outer model uses tapered recessed inner decks instead of a flat rectangle');
  }
  const boatFloors = solidProps.filter(p => p.kind === 'boat-floor');
  const shipDecks = solidProps.filter(p => p.kind === 'ship-deck');
  const boatDiscs = boatFloors.filter(f => Number.isFinite(f.collisionRadius) && !f.halfW);
  const boatBench = boatFloors.filter(f => Number.isFinite(f.halfW));
  assert.equal(boatDiscs.length, 3, 'Rowboat uses 3 tapered circular inner floor segments so players step inside');
  assert.ok(boatDiscs.every(f => f.height >= 1.0 && f.height <= 1.3 && f.collisionRadius >= 1.4), 'Rowboat floor sits at exact GLB inner floor height (y=1.15)');
  assert.equal(boatBench.length, 1, 'Rowboat includes 1 inner wooden bench seat at y=1.55');
  assert.equal(shipDecks.length, 17, 'All 3 tall ships use tapered circular deck + stern stair + captain quarterdeck zones (6+6+5)');
  const jetties = registered.filter(r => r.kind === 'platform' && r.opts.collidable === true);
  assert.ok(jetties.length >= 9, 'Archipelago registers 2-step gangway boarding docks for all 3 tall ships plus intermediate stepping ledges');
});
