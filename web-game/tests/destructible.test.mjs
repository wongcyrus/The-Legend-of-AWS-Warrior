import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { isWalkable, createScenery, BUILDINGS, RUIN_WALLS } from '../v2/layout.js';
import { MAPS, isMapWalkable, evaluateSurfaceHeight, isInsidePlatformOrRampFootprint } from '../v2/maps.js';
import { MagicCombat, SPELLS, FULL_RELEASE_RANGE } from '../v2/magic.js';

function makeThreeMock() {
  class Matrix4 {
    constructor() { this.elements = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
    makeScale(x, y, z) {
      this.elements = [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1];
      return this;
    }
    copy(m) { this.elements = [...m.elements]; return this; }
  }
  class Object3D {
    constructor() {
      this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.scale = {
        set(x, y, z) { this.x = x; this.y = y; this.z = z; },
        setScalar(s) { this.x = s; this.y = s; this.z = s; },
      };
      this.matrix = new Matrix4();
    }
    updateMatrix() {
      this.matrix.makeScale(this.scale.x ?? 1, this.scale.y ?? 1, this.scale.z ?? 1);
    }
  }
  class InstancedMesh {
    constructor(geometry, material, count) {
      this.geometry = geometry;
      this.material = material;
      this.count = count;
      this.matrices = new Array(count);
      this.setCalls = 0;
      this.updateCount = 0;
      const self = this;
      this.instanceMatrix = {
        _needsUpdate: false,
        get needsUpdate() { return this._needsUpdate; },
        set needsUpdate(v) {
          this._needsUpdate = v;
          if (v) self.updateCount++;
        },
      };
    }
    setMatrixAt(index, matrix) {
      this.matrices[index] = [...matrix.elements];
      this.setCalls++;
    }
  }
  // Match real Three.js r118.1: only *BufferGeometry classes expose setAttribute().
  class BoxBufferGeometry {
    constructor() { this.attributes = {}; }
    setAttribute(k, v) { this.attributes[k] = v; }
  }
  class CircleBufferGeometry extends BoxBufferGeometry {
    rotateX() { return this; }
  }
  class BoxGeometry {}
  class CircleGeometry {}
  class MeshStandardMaterial { constructor(opts) { Object.assign(this, opts); } }
  class MeshBasicMaterial { constructor(opts) { Object.assign(this, opts); } }
  return { Matrix4, Object3D, InstancedMesh, BoxGeometry, CircleGeometry, BoxBufferGeometry, CircleBufferGeometry, MeshStandardMaterial, MeshBasicMaterial };
}

function loadWorldClass(THREE) {
  const src = readFileSync(new URL('../v2/world.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '')
    .replace('export class World', 'class World');
  return runInNewContext(src + '\nWorld;', {
    THREE, MAPS, isMapWalkable, isWalkable, createScenery,
    evaluateSurfaceHeight, isInsidePlatformOrRampFootprint,
    instances: () => [], normalized: m => m,
    buildExpedition: () => {}, buildGates: () => {}, buildPlatformsAndRamps: () => {}, buildServiceLandmarks: () => {},
    servicePlaque: () => ({ userData: {} }),
    BUILDING_SERVICES: [], AWS_LANDMARKS: { village: [] }, plaqueObscuresPlayer: () => false,
    BUILDINGS: [], LAKE: { x: 78, z: 56, rx: 29, rz: 22 }, RUIN_WALLS: [], CHESTS: [], BOSS: { x: 132, z: -120 },
    SECRET_PATH: [{ x: 0, z: 0 }, { x: 1, z: 1 }], seededRandom: () => () => 0.5,
  });
}

function makeFakeWorld(THREE, { map = MAPS.village, low = false } = {}) {
  const World = loadWorldClass(THREE);
  const scene = { children: [], add(obj) { this.children.push(obj); } };
  const world = Object.create(World.prototype);
  world.scene = scene;
  world.map = map;
  world.scenery = { trees: [] };
  world.chests = [];
  world.destructibles = [];
  world._low = () => low;
  world._vfxDummy = new THREE.Object3D();
  world._lastTime = undefined;
  world._initDestructiblePools();
  return world;
}

test('destroyInRadius marks props destroyed, writes zero-scale matrices once per batch, and skips repeats', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const placements = [
    { x: 10, z: 10, scale: 1 },
    { x: 12, z: 10, scale: 1 },
    { x: 50, z: 50, scale: 1 },
  ];
  const meshA = new THREE.InstancedMesh({}, {}, 3);
  const meshB = new THREE.InstancedMesh({}, {}, 3);
  world.registerDestructibles('rock', placements, [meshA, meshB], { radius: 1.5 });

  assert.equal(world.destroyInRadius(10, 10, 5), 2);
  assert.equal(placements[0].destroyed, true);
  assert.equal(placements[1].destroyed, true);
  assert.equal(placements[2].destroyed, undefined);

  // Zero-scale matrix written to both sub-meshes for indices 0 and 1, needsUpdate batched once per mesh
  for (const mesh of [meshA, meshB]) {
    assert.deepEqual(mesh.matrices[0], [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1]);
    assert.deepEqual(mesh.matrices[1], [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1]);
    assert.equal(mesh.matrices[2], undefined);
    assert.equal(mesh.updateCount, 1);
  }

  // Second call on same area destroys 0 new props
  assert.equal(world.destroyInRadius(10, 10, 5), 0);
  assert.equal(meshA.updateCount, 1);
  assert.equal(world.destroyInRadius(NaN, 0, 5), 0);
  assert.equal(world.destroyInRadius(0, 0, 0), 0);
});

test('destroyInCorridor only destroys props inside the oriented beam corridor', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const placements = [
    { x: 0, z: 10, scale: 1 },   // inside
    { x: 3, z: 25, scale: 1 },   // inside
    { x: 20, z: 15, scale: 1 },  // too far laterally
    { x: 0, z: -15, scale: 1 },  // behind origin
    { x: 0, z: 60, scale: 1 },   // beyond range
  ];
  const mesh = new THREE.InstancedMesh({}, {}, placements.length);
  world.registerDestructibles('fence', placements, [mesh], { radius: 1 });

  const count = world.destroyInCorridor({ x: 0, z: 0 }, { x: 0, z: 1 }, 40, 5);
  assert.equal(count, 2);
  assert.equal(placements[0].destroyed, true);
  assert.equal(placements[1].destroyed, true);
  assert.equal(placements[2].destroyed, undefined);
  assert.equal(placements[3].destroyed, undefined);
  assert.equal(placements[4].destroyed, undefined);
});

test('destroying a tree clears collision in layout.isWalkable and world.canWalk', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE, { map: MAPS.village });
  const tree = { x: 0, z: 30, scale: 1 };
  world.scenery.trees = [tree];
  const mesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('tree', world.scenery.trees, [mesh], { collidable: true, radius: 1.6 });

  assert.equal(isWalkable(0, 30, 1.5, world.scenery.trees), false);
  assert.equal(world.canWalk(0, 30), false);

  assert.equal(world.destroyInRadius(0, 30, 4), 1);
  assert.equal(tree.destroyed, true);
  assert.equal(isWalkable(0, 30, 1.5, world.scenery.trees), true);
  assert.equal(world.canWalk(0, 30), true);

  // Also verify expedition (non-village) canWalk branch
  const mtnWorld = makeFakeWorld(THREE, { map: MAPS.mountains });
  const mtnTree = { x: 40, z: 40, scale: 1 };
  mtnWorld.scenery.trees = [mtnTree];
  mtnWorld.registerDestructibles('tree', mtnWorld.scenery.trees, [new THREE.InstancedMesh({}, {}, 1)], { collidable: true, radius: 2 });
  assert.equal(mtnWorld.canWalk(40, 40), false);
  assert.equal(mtnWorld.destroyInRadius(40, 40, 3), 1);
  assert.equal(mtnWorld.canWalk(40, 40), true);
});

test('indestructible buildings, ruin walls, lake, and dungeon obstacles remain blocked after destruction', () => {
  const THREE = makeThreeMock();
  const village = makeFakeWorld(THREE, { map: MAPS.village });
  village.registerDestructibles('rock', [{ x: -27, z: -25, scale: 1 }], [new THREE.InstancedMesh({}, {}, 1)]);
  village.destroyInRadius(0, 0, 500);
  // Village building, fountain, lake (off bridge), ruin wall remain blocked
  assert.equal(village.canWalk(-27, -25), false);
  assert.equal(village.canWalk(0, -7), false);
  assert.equal(village.canWalk(65, 56), false);
  assert.equal(village.canWalk(90, -96), false);

  // Dungeon walls remain blocked
  const wall = MAPS.dungeon.obstacles[0];
  assert.equal(isMapWalkable(MAPS.dungeon, wall.x, wall.z), false);
});

test('debris and scorch pools respect low quality mode and expire back to zero scale', () => {
  const THREE = makeThreeMock();
  const high = makeFakeWorld(THREE, { low: false });
  high.registerDestructibles('rock', [{ x: 5, z: 5, scale: 1 }], [new THREE.InstancedMesh({}, {}, 1)]);
  high.destroyInRadius(5, 5, 3);
  assert.equal(high._debrisActive, 6);
  assert.equal(high._scorchActive, 1);

  high._updateDestructiblePools(1.5);
  assert.equal(high._debrisActive, 0);
  assert.equal(high._scorchActive, 1);
  high._updateDestructiblePools(10);
  assert.equal(high._scorchActive, 0);

  const low = makeFakeWorld(THREE, { low: true });
  low.registerDestructibles('rock', [{ x: 5, z: 5, scale: 1 }], [new THREE.InstancedMesh({}, {}, 1)]);
  low.destroyInRadius(5, 5, 3);
  assert.equal(low._debrisActive, 3);
  assert.equal(low._scorchActive, 0);
});

test('MagicCombat fires optional destroy callbacks on lightning, fireball, frost, combos, and release-wave', () => {
  const calls = [];
  const combat = new MagicCombat({
    targets: () => [{ id: 'e1', x: 0, z: 10, boss: false }],
    canWalk: () => true,
    clear: () => true,
    damage: () => {},
    slow: () => {},
    push: () => {},
    effect: () => {},
    destroy: {
      circle: (x, z, r, meta) => calls.push({ shape: 'circle', x, z, r, spell: meta?.spell }),
      corridor: (origin, forward, range, halfWidth, meta) =>
        calls.push({ shape: 'corridor', x: origin.x, z: origin.z, range, halfWidth, spell: meta?.spell }),
    },
  });

  // Lightning
  combat.cast('lightning', 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  assert.ok(calls.some(c => c.spell === 'lightning' && c.shape === 'circle'));

  // Fireball clones + immediate cast burst
  calls.length = 0;
  combat.cooldown = 0;
  combat.cast('fireball', 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  assert.ok(calls.some(c => c.spell === 'fireball' && c.shape === 'circle'));
  combat.update(0.7);
  assert.ok(calls.some(c => c.spell === 'fireball' && c.shape === 'corridor'));

  // Frost immediate cast + final burst
  calls.length = 0;
  combat.cooldown = 0;
  combat.cast('frost', 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  assert.ok(calls.some(c => c.spell === 'frost' && c.r === SPELLS.frost.range));
  calls.length = 0;
  combat.update(6.1);
  assert.ok(calls.some(c => c.spell === 'frost' && c.r === SPELLS.frost.range));

  // Release wave expands progressively with wave.radius instead of popping 128u at t=0
  calls.length = 0;
  combat.cooldown = 0;
  combat.castCombination(Object.keys(SPELLS), 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  combat.update(0.8);
  assert.ok(calls.some(c => c.spell === 'release-wave' && c.r > 0 && c.r < FULL_RELEASE_RANGE));
  combat.update(1.2);
  assert.ok(calls.some(c => c.spell === 'release-wave' && c.r === FULL_RELEASE_RANGE));
});

test('every base spell destroys nearby props on cast even with zero enemies', () => {
  const THREE = makeThreeMock();
  for (const spellId of Object.keys(SPELLS)) {
    const world = makeFakeWorld(THREE);
    const placements = [
      { x: 0, z: 4, scale: 1 },
      { x: 0, z: 12, scale: 1 },
    ];
    const mesh = new THREE.InstancedMesh({}, {}, placements.length);
    world.registerDestructibles('bush', placements, [mesh], { radius: 1.4 });

    let destroyed = 0;
    const combat = new MagicCombat({
      targets: () => [],
      canWalk: () => true,
      clear: () => true,
      damage: () => {},
      slow: () => {},
      push: () => {},
      effect: () => {},
      destroy: {
        circle: (x, z, r, meta) => { destroyed += world.destroyInRadius(x, z, r, meta); },
        corridor: (origin, forward, range, halfWidth, meta) => {
          destroyed += world.destroyInCorridor(origin, forward, range, halfWidth, meta);
        },
      },
    });

    assert.equal(combat.cast(spellId, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true), true, spellId);
    assert.ok(destroyed >= 1, `expected ${spellId} to destroy >= 1 nearby prop on cast with 0 enemies`);
  }
});

test('foliage debris budget is capped separately so trees and rocks keep full chunks', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const grass = Array.from({ length: 20 }, (_, i) => ({ x: i * 0.2, z: 0, scale: 1 }));
  const rock = [{ x: 0, z: 0, scale: 1 }];
  world.registerDestructibles('grass', grass, [new THREE.InstancedMesh({}, {}, grass.length)], { radius: 0.9 });
  world.registerDestructibles('rock', rock, [new THREE.InstancedMesh({}, {}, 1)], { radius: 1.8 });

  assert.equal(world.destroyInRadius(0, 0, 10), 21);
  // 8 foliage chunks + 6 rock chunks = 14 active debris chunks
  assert.equal(world._debrisActive, 14);
});

test('time-rewind combo destroys nearby props on impact step', () => {
  const calls = [];
  const combat = new MagicCombat({
    targets: () => [],
    canWalk: () => true,
    clear: () => true,
    damage: () => {},
    slow: () => {},
    push: () => {},
    effect: () => {},
    destroy: {
      circle: (x, z, r, meta) => calls.push({ shape: 'circle', x, z, r, spell: meta?.spell }),
      corridor: () => {},
    },
  });
  combat.spawnCombo({ id: 'time-rewind', color: 0x5cf2ff }, { x: 10, z: 20 }, { x: 0, z: 1 }, {});
  combat.update(0.5);
  assert.ok(calls.some(c => c.spell === 'time-rewind' && c.shape === 'circle' && c.r === 38));
});

test('registerDestructibleObject hides individual objects on hit and gives structures chunky debris', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const house = { visible: true };
  const fountain = { visible: true };
  const gate = { visible: true }; // NOT registered — must stay visible
  world.registerDestructibleObject('building', house, { x: 0, z: 0, radius: 9 });
  world.registerDestructibleObject('fountain', fountain, { x: 5, z: 0, radius: 4.5 });

  assert.equal(world.destroyInRadius(0, 0, 12), 2);
  assert.equal(house.visible, false);
  assert.equal(fountain.visible, false);
  assert.equal(gate.visible, true);
  assert.equal(world._debrisActive, 20); // 10 chunks per big structure
  assert.equal(world.destroyInRadius(0, 0, 12), 0); // no double-destroy
});

test('destroying buildings, ruin walls, fountain, and map.obstacles clears collision cleanly', () => {
  const THREE = makeThreeMock();
  const house = BUILDINGS[0];
  const wall = RUIN_WALLS[0];
  const mtnObs = { ...MAPS.mountains.obstacles[0] };
  const fakeMtnMap = { ...MAPS.mountains, obstacles: [mtnObs] };

  try {
    const village = makeFakeWorld(THREE, { map: MAPS.village });
    village.fountainDestroyed = false;
    village.registerDestructibleObject('building', { visible: true }, { x: house.x, z: house.z, radius: 9, source: house });
    village.registerDestructibleObject('wall', { visible: true }, { x: wall.x, z: wall.z, radius: 5, source: wall });
    village.registerDestructibleObject('fountain', { visible: true }, { x: 0, z: -7, radius: 4.5 });

    assert.equal(village.canWalk(house.x, house.z), false);
    assert.equal(village.canWalk(wall.x, wall.z), false);
    assert.equal(village.canWalk(0, -7), false);

    assert.equal(village.destroyInRadius(house.x, house.z, 10), 1);
    assert.equal(village.destroyInRadius(wall.x, wall.z, 6), 1);
    assert.equal(village.destroyInRadius(0, -7, 5), 1);

    assert.equal(village.canWalk(house.x, house.z), true);
    assert.equal(village.canWalk(wall.x, wall.z), true);
    assert.equal(village.canWalk(0, -7), true);
    assert.equal(village.fountainDestroyed, true);
    // Lake (off-bridge) stays solid!
    assert.equal(village.canWalk(65, 56), false);

    const mtn = makeFakeWorld(THREE, { map: fakeMtnMap });
    mtn.registerDestructibleObject('obstacle', { visible: true }, { x: mtnObs.x, z: mtnObs.z, radius: 20, source: mtnObs });
    assert.equal(isMapWalkable(fakeMtnMap, mtnObs.x, mtnObs.z), false);
    assert.equal(mtn.destroyInRadius(mtnObs.x, mtnObs.z, 25), 1);
    assert.equal(isMapWalkable(fakeMtnMap, mtnObs.x, mtnObs.z), true);
    assert.equal(isMapWalkable(fakeMtnMap, fakeMtnMap.limit, 0), false);
  } finally {
    house.destroyed = false;
    wall.destroyed = false;
  }
});

test('syncId emits onStructureDestroyed once and applyDestroyedIds clears without re-emitting', () => {
  const THREE = makeThreeMock();
  const house = BUILDINGS[0];
  const wall = RUIN_WALLS[0];
  const emitted = [];

  try {
    const world = makeFakeWorld(THREE, { map: MAPS.village });
    world.fountainDestroyed = false;
    world.setOnStructureDestroyed(ids => emitted.push([...ids]));
    const houseObj = { visible: true };
    const wallObj = { visible: true };
    const fountainObj = { visible: true };
    world.registerDestructibleObject('building', houseObj, { x: house.x, z: house.z, radius: 9, source: house, syncId: 'b:0' });
    world.registerDestructibleObject('wall', wallObj, { x: wall.x, z: wall.z, radius: 5, source: wall, syncId: 'r:0' });
    world.registerDestructibleObject('fountain', fountainObj, { x: 0, z: -7, radius: 4.5, syncId: 'fountain' });

    // Local destruction emits syncId once
    assert.equal(world.destroyInRadius(house.x, house.z, 10), 1);
    assert.deepEqual(emitted, [['b:0']]);
    assert.equal(world.destroyInRadius(house.x, house.z, 10), 0);
    assert.equal(emitted.length, 1);

    // Remote applyDestroyedIds clears visuals + collision WITHOUT re-emitting
    assert.equal(world.applyDestroyedIds(['r:0', 'fountain', 'unknown:99']), 2);
    assert.equal(wallObj.visible, false);
    assert.equal(fountainObj.visible, false);
    assert.equal(world.fountainDestroyed, true);
    assert.equal(world.canWalk(wall.x, wall.z), true);
    assert.equal(world.canWalk(0, -7), true);
    assert.equal(emitted.length, 1);

    // Idempotent & safe on empty/non-array inputs
    assert.equal(world.applyDestroyedIds(['r:0', 'fountain']), 0);
    assert.equal(world.applyDestroyedIds([]), 0);
    assert.equal(world.applyDestroyedIds(null), 0);
    assert.equal(emitted.length, 1);
  } finally {
    house.destroyed = false;
    wall.destroyed = false;
  }
});

test('AWS service landmark signs can be destroyed, stay hidden during world.update, and auto-recover', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE, { map: MAPS.village });
  world.servicePlaques = [];
  world.plaquePoint = { x: 0, y: 0, z: 0 };
  world.animated = [];
  world.detail = { visible: true };
  const postMesh = { visible: true, userData: {} };
  const signMesh = {
    visible: true,
    parent: world.scene,
    rotation: { y: 0 },
    userData: { awsLandmark: 's3', awsService: 's3', awsWidth: 6 },
    getWorldPosition(p) { Object.assign(p, { x: 10, y: 4.6, z: 10 }); },
    matrixWorld: { getMaxScaleOnAxis: () => 1 },
  };
  world.servicePlaques.push(signMesh);
  world.registerDestructibleObject('aws-sign', [postMesh, signMesh], { x: 10, z: 10, radius: 2.5 });

  // Light spell (power 1) destroys AWS service sign
  assert.equal(world.destroyInRadius(10, 10, 4, { spell: 'lightning', power: 1 }), 1);
  assert.equal(postMesh.visible, false);
  assert.equal(signMesh.visible, false);
  assert.equal(signMesh.userData.destroyed, true);

  // world.update must NOT flip destroyed sign back to visible before recovery
  world.update(1.0, { x: 0, z: 0 }, { position: { x: 0, y: 20, z: 20 } }, 0.05);
  assert.equal(signMesh.visible, false);
  assert.equal(postMesh.visible, false);

  // Before 15s, still destroyed; at 15s, both post and sign recover cleanly
  assert.equal(world._updateDestructibleRecovery(14, { x: 0, z: 0 }), 0);
  assert.equal(signMesh.visible, false);
  assert.equal(world._updateDestructibleRecovery(1.5, { x: 0, z: 0 }), 1);
  assert.equal(postMesh.visible, true);
  assert.equal(signMesh.visible, true);
  assert.equal(signMesh.userData.destroyed, false);

  world.update(16.5, { x: 0, z: 0 }, { position: { x: 0, y: 20, z: 20 } }, 0.05);
  assert.equal(signMesh.visible, true);
});

test('all destroyed props and buildings auto-recover and defer solid recovery while player occupies footprint', () => {
  const THREE = makeThreeMock();
  const house = BUILDINGS[0];
  try {
    const world = makeFakeWorld(THREE, { map: MAPS.village });
    world.fountainDestroyed = false;
    const houseObj = { visible: true, userData: {} };
    const plaque = { visible: true, parent: houseObj, userData: { frame: { visible: true } } };
    const tree = { x: 0, z: 30, scale: 1 };
    world.scenery.trees = [tree];
    const treeMesh = new THREE.InstancedMesh({}, {}, 1);
    world.registerDestructibleObject('building', houseObj, { x: house.x, z: house.z, radius: 9, source: house, plaque });
    world.registerDestructibles('tree', world.scenery.trees, [treeMesh], { collidable: true, radius: 1.6 });

    assert.equal(world.destroyInRadius(house.x, house.z, 10), 1);
    assert.equal(world.destroyInRadius(0, 30, 4), 1);
    assert.equal(houseObj.visible, false);
    assert.equal(plaque.visible, false);
    assert.equal(plaque.userData.destroyed, true);
    assert.equal(world.canWalk(house.x, house.z), true);
    assert.equal(world.canWalk(0, 30), true);

    // Player standing right on house footprint defers building recovery, while clear tree recovers at 20s
    assert.equal(world._updateDestructibleRecovery(20, { x: house.x, z: house.z }), 1);
    assert.equal(tree.destroyed, false);
    assert.equal(world.canWalk(0, 30), false);
    assert.notDeepEqual(treeMesh.matrices[0], [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1]);
    assert.equal(houseObj.visible, false);
    assert.equal(house.destroyed, true);

    // Once player walks away, house and its AWS service plaque recover
    assert.equal(world._updateDestructibleRecovery(0.1, { x: 0, z: 0 }), 1);
    assert.equal(houseObj.visible, true);
    assert.equal(plaque.visible, true);
    assert.equal(plaque.userData.destroyed, false);
    assert.equal(house.destroyed, false);
    assert.equal(world.canWalk(house.x, house.z), false);
  } finally {
    house.destroyed = false;
  }
});

test('magic destruction power tiers and footprint caps match spell scale', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const houseObj = { visible: true, userData: {} };
  const distantMtn = { visible: true, userData: {} };
  const signObj = { visible: true, userData: {} };
  world.registerDestructibleObject('building', houseObj, { x: 0, z: 4, radius: 9 });
  world.registerDestructibleObject('obstacle', distantMtn, { x: 0, z: 22, radius: 30 });
  world.registerDestructibleObject('aws-sign', signObj, { x: 0, z: 4, radius: 2.5 });

  // Light power (1) shatters sign but leaves heavy building & distant mountain intact
  assert.equal(world.destroyInRadius(0, 0, 5, { spell: 'lightning', power: 1 }), 1);
  assert.equal(signObj.visible, false);
  assert.equal(houseObj.visible, true);
  assert.equal(distantMtn.visible, true);

  // Siege power (2) spares cataclysmic buildings, while Cataclysmic power (3) destroys nearby building at z=4, NOT mountain at z=22 (capped margin)
  assert.equal(world.destroyInRadius(0, 0, 5, { spell: 'titan-meteor', power: 2 }), 0);
  assert.equal(houseObj.visible, true);
  assert.equal(world.destroyInRadius(0, 0, 5, { spell: 'aurora-excalibur', power: 3 }), 1);
  assert.equal(houseObj.visible, false);
  assert.equal(distantMtn.visible, true);
});

test('mountains use elliptical cone collision and archipelago footprints match towers', () => {
  // Mountains cone corner is outside ellipse (walkable) while center is blocked
  const mtn = MAPS.mountains.obstacles[0]; // x=-80, z=100, w=40, d=60 -> rx=20, rz=30
  assert.equal(isMapWalkable(MAPS.mountains, mtn.x, mtn.z), false);
  assert.equal(isMapWalkable(MAPS.mountains, mtn.x + 19, mtn.z + 28), true);

  // Archipelago lighthouse has tight 11x11 footprint instead of giant 38x38 invisible wall
  const arch = MAPS.archipelago.obstacles[0]; // x=-95, z=85, w=11, d=11
  assert.equal(isMapWalkable(MAPS.archipelago, arch.x, arch.z), false);
  assert.equal(isMapWalkable(MAPS.archipelago, arch.x + 12, arch.z), true);
});

test('solid static props block movement until destroyed, recover safely, and keep soft/opening props pass-through', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE, { map: MAPS.village });

  // Solid object prop (stall) blocks until destroyed, defers recovery while player stands inside
  const stallObj = { visible: true, userData: {} };
  world.registerDestructibleObject('stall', stallObj, {
    x: -15, z: 10, radius: 3.5, collidable: true, collisionRadius: 2.4,
  });
  assert.equal(world.canWalk(-15, 10), false);
  assert.equal(world.canWalk(-15, 13.0), false);
  assert.equal(world.canWalk(-15, 14.5), true);

  // Solid instanced box prop (fence segment) blocks along its length without fat X padding
  const fenceMesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('fence', [{ x: -59, z: 20, scale: 6 }], [fenceMesh], {
    collidable: true, radius: 2.2, halfW: 0.6, halfD: 3.0,
  });
  assert.equal(world.canWalk(-59, 20), false);
  assert.equal(world.canWalk(-59, 23.5), false);
  assert.equal(world.canWalk(-57.0, 20), true);

  // Arch side piers block while center archway remains walkable, and destroying arch opens both piers
  const archObj = { visible: true, userData: {} };
  world.registerDestructibleObject('arch', archObj, { x: 79, z: -85, radius: 5 });
  const archEntry = world.destructibles[world.destructibles.length - 1];
  world.registerSolidProp({ x: 79, z: -89.6, halfW: 0.9, halfD: 1.2, parentEntry: archEntry, kind: 'arch-pier' });
  world.registerSolidProp({ x: 79, z: -80.4, halfW: 0.9, halfD: 1.2, parentEntry: archEntry, kind: 'arch-pier' });
  assert.equal(world.canWalk(79, -85), true);
  assert.equal(world.canWalk(79, -89.6), false);
  assert.equal(world.canWalk(79, -80.4), false);

  // Transition gate stone pillars block while portal center stays wide open
  world.registerSolidProp({ x: -4.3, z: 150, halfW: 0.6, halfD: 0.7, kind: 'gate-pillar' });
  world.registerSolidProp({ x: 4.3, z: 150, halfW: 0.6, halfD: 0.7, kind: 'gate-pillar' });
  assert.equal(world.canWalk(0, 150), true);
  assert.equal(world.canWalk(-4.3, 150), false);
  assert.equal(world.canWalk(4.3, 150), false);

  // Soft decorative props (bush, aws-sign) remain pass-through
  const bushMesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('bush', [{ x: 5, z: 25, scale: 1 }], [bushMesh], { radius: 1.4 });
  world.registerDestructibleObject('aws-sign', { visible: true, userData: {} }, { x: 8, z: 25, radius: 2.5 });
  assert.equal(world.canWalk(5, 25), true);
  assert.equal(world.canWalk(8, 25), true);

  // Blast stall + arch: both open immediately
  assert.equal(world.destroyInRadius(-15, 10, 4, { power: 1 }), 1);
  assert.equal(world.canWalk(-15, 10), true);
  assert.equal(world.destroyInRadius(79, -85, 6, { power: 2 }), 1);
  assert.equal(world.canWalk(79, -89.6), true);

  // Standing on stall footprint defers stall recovery after 20s; moving away lets it recover and re-block
  assert.equal(world._updateDestructibleRecovery(20, { x: -15, z: 10 }), 1); // arch recovers, stall deferred
  assert.equal(world.canWalk(-15, 10), true);
  assert.equal(world.canWalk(79, -89.6), false);
  assert.equal(world._updateDestructibleRecovery(0.1, { x: 0, z: 0 }), 1); // stall recovers
  assert.equal(world.canWalk(-15, 10), false);
});

test('two-handed hybrid controls map Space to Jump, LMB/J to Attack, RMB/K to Magic, and L/U/I/O/P to combat actions', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const reader = readFileSync(new URL('../v2/aws-service-reader.js', import.meta.url), 'utf8');
  assert.match(main, /event\.code === "Space"[\s\S]*?tryJump/);
  assert.match(main, /event\.code === "KeyJ"[\s\S]*?_keys\.space = true/);
  assert.match(main, /event\.code === "KeyK"/);
  assert.match(main, /event\.code === "KeyL"/);
  assert.match(main, /"KeyU"/);
  assert.match(main, /"KeyI"/);
  assert.match(main, /"KeyO",\s*"KeyP"/);
  assert.match(main, /drag\.button === 0[\s\S]*?_pickServicePlaque[\s\S]*?triggerControlAction\("attack"\)/);
  assert.match(main, /drag\.button === 2[\s\S]*?triggerControlAction\("magic"\)/);
  assert.match(reader, /game\._pickServicePlaque = pickHit/);
  assert.match(html, /<kbd>Space<\/kbd>.*Jump/);
  assert.match(html, /<kbd>LMB\/J<\/kbd>.*Attack/);
  assert.match(html, /<kbd>RMB\/K<\/kbd>.*Magic/);

  // Legacy left-hand combat keys (X, R, Q, F, Z, C, V) must NOT trigger actions anymore
  const source = main.match(/class BasicCharacterControllerInput[\s\S]*?(?=\nclass SpatialGridController)/)[0];
  const Input = runInNewContext(source + '\nBasicCharacterControllerInput;', {
    player_input: {
      BasicCharacterControllerInput: class {
        constructor() { this._keys = { space: false }; }
        _onKeyDown() {}
        _onKeyUp() {}
      },
    },
  });
  const fired = [];
  const input = new Input();
  input._params = {
    game: {
      progressChanging: false,
      castMagic: () => fired.push('magic'),
      startBlock: () => fired.push('block'),
      guard: { release: () => fired.push('unblock') },
      tryDodge: () => fired.push('dodge'),
      tryJump: () => fired.push('jump'),
      cycleCloudArt: () => fired.push('art'),
      cycleWeapon: () => fired.push('weapon'),
      cycleShield: () => fired.push('shield'),
    },
  };
  for (const [code, key] of [['KeyX', 'x'], ['KeyR', 'r'], ['KeyQ', 'q'], ['KeyF', 'f'], ['KeyZ', 'z'], ['KeyC', 'c'], ['KeyV', 'v']]) {
    input._onKeyDown({ code, key, repeat: false, target: { closest: () => null }, preventDefault() {} });
    input._onKeyUp({ code, key, target: { closest: () => null } });
  }
  assert.deepEqual(fired, []);
});

test('normal melee attack (power 0) destroys small items and clears their solid collision while leaving trees, big rocks, pillars, and buildings intact', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE, { map: MAPS.village });

  // Small melee-destructible items near (4, 25)
  const crateMesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('crate', [{ x: 4, z: 25, scale: 1 }], [crateMesh], { collidable: true, radius: 1.4, collisionRadius: 1.1 });
  const bushMesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('bush', [{ x: 4, z: 26, scale: 1 }], [bushMesh], { radius: 1.4 });
  const smallRockMesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('rock', [{ x: 4, z: 27, scale: 0.4 }], [smallRockMesh], { radius: 1.0 });
  const stallObj = { visible: true, userData: {} };
  world.registerDestructibleObject('stall', stallObj, { x: 5, z: 25, radius: 3.5, collidable: true, collisionRadius: 2.0 });
  const signObj = { visible: true, userData: {} };
  world.registerDestructibleObject('aws-sign', signObj, { x: 3, z: 25, radius: 2.5 });

  // Larger/hard items near (4, 20) — also inside the swing radius, must NOT break on melee!
  const bigRockMesh = new THREE.InstancedMesh({}, {}, 1);
  world.registerDestructibles('rock', [{ x: 4, z: 18, scale: 1.2 }], [bigRockMesh], { collidable: true, radius: 1.8, collisionRadius: 1.7 });
  const tree = { x: 2, z: 18, scale: 1 };
  world.scenery.trees = [tree];
  world.registerDestructibles('tree', world.scenery.trees, [new THREE.InstancedMesh({}, {}, 1)], { collidable: true, radius: 1.6 });
  const pillarObj = { visible: true, userData: {} };
  world.registerDestructibleObject('pillar', pillarObj, { x: 6, z: 18, radius: 2.5, collidable: true, collisionRadius: 1.5 });
  const houseObj = { visible: true, userData: {} };
  world.registerDestructibleObject('building', houseObj, { x: 8, z: 18, radius: 9 });

  assert.equal(world.canWalk(4, 25), false);
  const smashed = world.destroyInRadius(4, 22, 6, { scorch: false, power: 0, spell: 'melee' });
  assert.equal(smashed, 5);
  assert.equal(world.canWalk(4, 25), true); // smashed crate + stall cleared collision
  assert.equal(stallObj.visible, false);
  assert.equal(signObj.visible, false);
  assert.equal(world._scorchActive, 0); // melee leaves no magic scorch mark

  // Trees, big rocks, stone pillars, and buildings remain intact after melee swing
  assert.equal(tree.destroyed, undefined);
  assert.equal(world.canWalk(4, 18), false); // big rock still solid
  assert.equal(pillarObj.visible, true);
  assert.equal(houseObj.visible, true);

  // AttackController hooks melee destruction into world.destroyInRadius with power: 0
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(main, /game\?\.world\?\.destroyInRadius\?\.\(hitX,\s*hitZ,[\s\S]*?power:\s*0[\s\S]*?spell:\s*"melee"/);
  // Magic line-of-sight uses isMagicWaveClear (ignoring small props/trees/lake) and Ultimate defeat bypasses frontArmor
  assert.match(main, /clear:\s*\(from,\s*to\)\s*=>\s*isMagicWaveClear\(this\.map,\s*from,\s*to\)/);
  assert.match(main, /!message\.bypassArmor && npc\?\.profile\?\.frontArmor > 0/);
  assert.match(main, /bypassArmor:\s*true/);
  // Loading/error overlay sits above Voice Cast & Team Chat and auto-recovers on webglcontextrestored
  const css = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');
  const loadingZ = Number(css.match(/\.loading\s*\{[^}]*z-index:\s*(\d+)/)?.[1] || 0);
  const voiceZ = Number(css.match(/\.voice-cast-wrap\s*\{[^}]*z-index:\s*(\d+)/)?.[1] || 0);
  assert.ok(loadingZ > voiceZ && loadingZ >= 50, `loading z-index (${loadingZ}) must sit above voice-cast (${voiceZ})`);
  assert.match(main, /webglcontextrestored/);
  assert.doesNotMatch(main, /try Classic/);
});

test('solid recovery defers when a remote co-op teammate occupies the destroyed footprint', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE, { map: MAPS.village });
  const stallObj = { visible: true, userData: {} };
  world.registerDestructibleObject('stall', stallObj, { x: -15, z: 10, radius: 3.5, collidable: true, collisionRadius: 2.4 });
  assert.equal(world.destroyInRadius(-15, 10, 4, { power: 1 }), 1);

  // Local player is far away at (0, 20), but remote teammate stands at (-15, 10) -> must defer recovery!
  assert.equal(world._updateDestructibleRecovery(25, { x: 0, z: 20 }, [{ x: -15, z: 10 }]), 0);
  assert.equal(stallObj.visible, false);
  assert.equal(world.canWalk(-15, 10), true);

  // Once remote teammate walks clear, stall recovers cleanly
  assert.equal(world._updateDestructibleRecovery(0.1, { x: 0, z: 20 }, [{ x: 10, z: 20 }]), 1);
  assert.equal(stallObj.visible, true);
  assert.equal(world.canWalk(-15, 10), false);
});

test('solid recovery respects 3D Y overlap and optional liveActors/enemies and supports destructible platforms & ramps', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE, { map: MAPS.foundry });
  const stallObj = { visible: true, userData: {} };
  world.registerDestructibleObject('stall', stallObj, { x: -14, z: 9, y: 0, radius: 3.5, collidable: true, collisionRadius: 2.4 });
  assert.equal(world.destroyInRadius(-14, 9, 4, { power: 1 }), 1);

  // Live enemy standing on ground (y=0) inside footprint defers recovery
  const liveEnemy = { _position: { x: -14, y: 0, z: 9 }, alive: true };
  assert.equal(world._updateDestructibleRecovery(25, { x: 0, z: 170, y: 0 }, null, [liveEnemy]), 0);
  assert.equal(stallObj.visible, false);

  // Dead enemy does not block recovery, nor does a player standing high overhead on fnd-core-pod-w (y=7.0 > 4.5 + 1.0)
  const deadEnemy = { _position: { x: -14, y: 0, z: 9 }, alive: false };
  const playerOverhead = { x: -14, y: 7.0, z: 9 };
  assert.equal(world._updateDestructibleRecovery(0.1, playerOverhead, null, [deadEnemy]), 1);
  assert.equal(stallObj.visible, true);

  // Platforms & ramps are destructible with melee/magic and recover cleanly
  for (const map of Object.values(MAPS)) {
    for (const p of map.platforms) assert.equal(p.destructible, true);
    for (const r of map.ramps) assert.equal(r.destructible, true);
  }
  const rampObj = { visible: true, userData: {} };
  const sampleRamp = MAPS.village.ramps[0];
  sampleRamp.destroyed = false;
  world.registerDestructibleObject('ramp', rampObj, {
    x: sampleRamp.x, z: sampleRamp.z, y: 0, radius: 5, halfW: 4, halfD: 3, height: 3.5, source: sampleRamp, collidable: false,
  });
  assert.equal(world.destroyInRadius(sampleRamp.x, sampleRamp.z, 3.5, { power: 0 }), 1);
  assert.equal(sampleRamp.destroyed, true);
  assert.equal(rampObj.visible, false);
  // Recovers after 20s when clear
  assert.equal(world._updateDestructibleRecovery(21, { x: 100, y: 0, z: 100 }), 1);
  assert.equal(sampleRamp.destroyed, false);
  assert.equal(rampObj.visible, true);

  assert.equal(world.getChestElevation({ x: -1, z: 9 }), 4.5);
  assert.equal(world.getChestElevation({ x: -1, z: 9, y: 8.2 }), 8.2);
});

test('4-tier destruction levels strictly separate Lv.0 Melee, Lv.1 Arcane, Lv.2 Siege, and Lv.3 Cataclysmic', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const crate = { visible: true, userData: {} };
  const tree = { visible: true, userData: {} };
  const wall = { visible: true, userData: {} };
  const building = { visible: true, userData: {} };
  world.registerDestructibleObject('crate', crate, { x: 0, z: 0, radius: 1 });
  world.registerDestructibleObject('tree', tree, { x: 1, z: 0, radius: 2 });
  world.registerDestructibleObject('wall', wall, { x: 2, z: 0, radius: 3 });
  world.registerDestructibleObject('building', building, { x: 3, z: 0, radius: 6 });

  // Lv.0 Melee breaks crate only
  assert.equal(world.destroyInRadius(0, 0, 10, { power: 0 }), 1);
  assert.equal(crate.visible, false);
  assert.equal(tree.visible, true);
  assert.equal(wall.visible, true);
  assert.equal(building.visible, true);

  // Lv.1 Arcane breaks tree, spares wall & building
  assert.equal(world.destroyInRadius(0, 0, 10, { power: 1 }), 1);
  assert.equal(tree.visible, false);
  assert.equal(wall.visible, true);
  assert.equal(building.visible, true);

  // Lv.2 Siege breaks wall, spares building
  assert.equal(world.destroyInRadius(0, 0, 10, { power: 2 }), 1);
  assert.equal(wall.visible, false);
  assert.equal(building.visible, true);

  // Lv.3 Cataclysmic levels building
  assert.equal(world.destroyInRadius(0, 0, 10, { power: 3 }), 1);
  assert.equal(building.visible, false);
});

test('destroyInCorridor from an elevated perch (mountain peak / platform) never breaks the floor beneath feet or ground props below', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const mountain = { visible: true, userData: {} };
  const groundTree = { visible: true, userData: {} };
  const tallTowerAhead = { visible: true, userData: {} };
  world.registerDestructibleObject('obstacle', mountain, { x: 0, z: 0, radius: 32, source: { height: 38 } });
  world.registerDestructibleObject('tree', groundTree, { x: 0, z: 20, radius: 2, height: 12 });
  world.registerDestructibleObject('tower', tallTowerAhead, { x: 0, z: 35, radius: 8, source: { height: 50 } });

  // Shooting a forward corridor from mountain peak (y = 38) spares the mountain under feet and ground tree below
  const brokenFromPeak = world.destroyInCorridor({ x: 0, y: 38, z: 0 }, { x: 0, z: 1 }, 80, 12, { power: 3 });
  assert.equal(brokenFromPeak, 1, 'only the taller tower intersecting the elevated beam height should break');
  assert.equal(mountain.visible, true, 'mountain under caster feet must stay intact');
  assert.equal(groundTree.visible, true, 'ground tree 26u below elevated beam must stay intact');
  assert.equal(tallTowerAhead.visible, false, 'tall tower intersecting beam height breaks');

  // Even from ground (y = 0), Lv.2 Siege beam breaks the ground tree but does NOT vaporize giant climbable mountains (height >= 25)
  assert.equal(world.destroyInCorridor({ x: 0, y: 0, z: -40 }, { x: 0, z: 1 }, 80, 12, { power: 2 }), 1);
  assert.equal(groundTree.visible, false, 'Lv.2 beam from ground breaks the ground tree');
  assert.equal(mountain.visible, true, 'Lv.2 beam spares giant climbable mountain');
});

test('destroyInCorridor respects 3D upward and downward beam pitch', () => {
  const THREE = makeThreeMock();
  const world = makeFakeWorld(THREE);
  const lowCrate = { visible: true, userData: {} };
  const valleyCrate = { visible: true, userData: {} };
  const mountain = { visible: true, userData: {} };
  world.registerDestructibleObject('crate', lowCrate, { x: 0, z: 24, radius: 2, height: 2 });
  world.registerDestructibleObject('crate', valleyCrate, { x: 0, z: 45, radius: 2, height: 2 });
  world.registerDestructibleObject('obstacle', mountain, { x: 0, z: 0, radius: 32, source: { height: 38 } });

  // Shooting UP (+30 deg) from ground flies high over lowCrate at z=24 (beamY ~ 13.8 > topY 2)
  assert.equal(world.destroyInCorridor({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.5, z: 0.866 }, 80, 10, { power: 2 }), 0);
  assert.equal(lowCrate.visible, true, 'upward angled beam spares ground crate underneath');

  // Shooting DOWN from mountain peak (y=38) toward valleyCrate at z=45 hits valleyCrate while sparing mountain under feet
  const len = Math.hypot(0, -38, 45);
  const brokenDown = world.destroyInCorridor({ x: 0, y: 38, z: 0 }, { x: 0, y: -38 / len, z: 45 / len }, 90, 10, { power: 3 });
  assert.equal(brokenDown, 1, 'downward beam from peak hits valley crate at impact point');
  assert.equal(valleyCrate.visible, false, 'valley crate struck by downward beam breaks');
  assert.equal(mountain.visible, true, 'mountain under caster feet stays intact');
});
