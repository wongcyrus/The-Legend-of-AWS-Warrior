import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { MONSTERS, monsterFor, monsterAnimations, clearShot, SpikeShots } from '../v2/monsters.js';
import { GUIDE_ARCHETYPES, guideArchetype } from '../v2/guides.js';

function modelExports(context) {
  const source = readFileSync(new URL('../v2/monster-models.js', import.meta.url), 'utf8');
  const executable = source
    .replace(/^import .*$/gm, '')
    .replace(/export function /g, 'function ')
    .replace(/export class /g, 'class ');
  return runInNewContext(executable + '\n({ MonsterModels, applyMonsterTint });',
    { MONSTERS, monsterAnimations, ...context });
}

function modelClass(context) {
  return modelExports(context).MonsterModels;
}

test('each map has a distinct roster without increasing its enemy count', () => {
  for (const [map, kind] of [['mountains', 'Yeti'], ['desert', 'Cactus'], ['dungeon', 'Bat']]) {
    const roster = Array.from({ length: 8 }, (_, index) => monsterFor(map, index));
    assert.equal(roster.length, 8);
    assert.ok(roster.filter(value => value === kind).length >= 5);
    assert.ok(roster.every(value => MONSTERS[value]));
  }
  assert.deepEqual(Array.from({ length: 4 }, (_, i) => monsterFor('village', i)),
    ['Ghost', 'GreenDemon', 'Cyclops', 'Skull']);
});

test('yetis are heavy and slow, bats are fast and fragile, cacti are stationary ranged enemies', () => {
  assert.ok(MONSTERS.Yeti.health > MONSTERS.Ghost.health);
  assert.ok(MONSTERS.Yeti.damage > MONSTERS.Ghost.damage);
  assert.ok(MONSTERS.Yeti.windup > MONSTERS.Ghost.windup);
  assert.ok(MONSTERS.Yeti.acceleration < MONSTERS.Ghost.acceleration);
  assert.ok(MONSTERS.Bat.health < MONSTERS.Ghost.health);
  assert.ok(MONSTERS.Bat.acceleration > MONSTERS.Ghost.acceleration);
  assert.equal(MONSTERS.Cactus.acceleration, 0);
  assert.equal(MONSTERS.Cactus.ranged, true);
  assert.ok(MONSTERS.Cactus.range > MONSTERS.Ghost.range * 4);
});

test('animation selection supports flying models and independent role fallbacks', () => {
  const clips = ['Idle', 'Fly', 'Attack', 'Death'].map(name => ({ name }));
  const roles = monsterAnimations(clips);
  assert.equal(roles.walk.name, 'Fly');
  assert.equal(roles.attack.name, 'Attack');
  assert.equal(roles.death.name, 'Death');
  const idle = { name: 'Idle' };
  assert.equal(monsterAnimations([idle]).attack, idle);
  assert.throws(() => monsterAnimations([]), /no animation/);
});

test('cacti cannot aim through terrain, including narrow walls', () => {
  assert.equal(clearShot({ x: 0, z: 0 }, { x: 20, z: 0 }, x => x < 9 || x > 10), false);
  assert.equal(clearShot({ x: 0, z: 0 }, { x: 20, z: 0 }, () => true), true);
});

test('melee enemy attacks require line of sight to wind up and land, and track enemy position', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  let clear = false;
  const hits = [];
  const Attack = runInNewContext(main.match(/class EnemyAttackController[\s\S]*?(?=\nclass HealthComponent)/)[0] +
    '\nEnemyAttackController;', {
    entity: { Component: class {} },
    isSafePosition: () => false,
    clearShot: () => clear,
  });
  const player = {
    _position: { x: 4, z: 0 },
    GetComponent: () => ({ IsAlive: () => true }),
    Broadcast: message => hits.push(message),
  };
  const attack = new Attack({
    map: 'dungeon', traveling: false, player,
    world: { canWalk: () => true },
    sound: { play() {} },
  });
  const parentPos = { x: 0, z: 0, distanceTo: other => Math.hypot(parentPos.x - other.x, parentPos.z - other.z) };
  attack._parent = { _position: parentPos };
  attack.ring = {
    visible: false,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    scale: { setScalar() {} },
    material: { color: { setHex() {} } },
  };
  attack.aimLine = { visible: false };
  const components = {
    HealthComponent: { _params: { strength: 18 }, IsAlive: () => true },
    NPCController: {
      kind: 'Ghost', profile: { range: 5.5, reach: 6, windup: 0.5, cooldown: 1.5, ranged: false },
      _stateMachine: { _currentState: { Name: 'idle' }, SetState() {} },
      _velocity: { set() {} },
    },
  };
  attack.GetComponent = name => components[name];
  attack.Update(0.1);
  assert.equal(attack.remaining, null, 'melee windup must not start through a wall');
  clear = true;
  attack.Update(0.1);
  assert.equal(attack.remaining, 0.5);
  assert.equal(attack.ring.visible, true);
  parentPos.x = 1.5;
  clear = false;
  attack.Update(0.5);
  assert.equal(attack.ring.position.x, 1.5, 'warning ring follows pushed enemy position');
  assert.equal(hits.length, 0, 'melee hit must not land through a wall');
  attack.cooldown = 0;
  clear = true;
  attack.Update(0.1);
  attack.Update(0.5);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].value, 18);
});

test('expedition super monsters use region-specific volley, glacial shockwave and shadow-step mechanics', () => {
  const { spikes, options } = shots();
  assert.equal(spikes.fireFan({ x: 0, z: 0 }, options.player, 22, { id: 'overlord' }), true);
  assert.equal(spikes.active.length, 3);

  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const effects = [], hits = [];
  let fanFired = 0;
  const Attack = runInNewContext(main.match(/class EnemyAttackController[\s\S]*?(?=\nclass HealthComponent)/)[0] +
    '\nEnemyAttackController;', {
    entity: { Component: class {} },
    isSafePosition: () => false,
    clearShot: () => true,
    findMovementBlockers: () => [],
  });
  const player = {
    _position: { x: 0, z: 16 },
    GetComponent: () => ({ IsAlive: () => true }),
    Broadcast: msg => hits.push(msg),
  };
  const game = {
    map: { id: 'dungeon' }, traveling: false, player,
    world: { canWalk: () => true },
    sound: { play() {} },
    magicEffects: { spawn: (...args) => effects.push(args) },
    spikes: {
      fire: () => false,
      fireFan: () => { fanFired++; return true; },
    },
  };
  const attack = new Attack(game, true);
  const parentPos = {
    x: 0, z: 0,
    set(x, y, z) { this.x = x; this.z = z; },
    distanceTo: other => Math.hypot(parentPos.x - other.x, parentPos.z - other.z),
  };
  attack._parent = { _position: parentPos, SetPosition(pos) { parentPos.x = pos.x; parentPos.z = pos.z; } };
  attack.ring = {
    visible: false,
    position: { set() {} },
    scale: { setScalar() {} },
    material: { color: { setHex() {} } },
  };
  attack.aimLine = {
    visible: false,
    geometry: { attributes: { position: { setXYZ() {}, needsUpdate: false } }, computeBoundingSphere() {} },
  };
  const controller = {
    elite: true, kind: 'Bat',
    profile: { label: 'Vault Nightlord', range: 8, reach: 7.5, windup: 1, cooldown: 1.2, ranged: false, color: 0xc98bff },
    _stateMachine: { _currentState: { Name: 'idle' }, SetState() {} },
    _velocity: { set() {} },
    _position: parentPos,
    _target: { visible: false, position: { set() {} } },
  };
  const health = { _health: 270, _maxHealth: 270, _params: { strength: 18 }, IsAlive: () => true };
  attack.GetComponent = name => name === 'NPCController' ? controller : health;

  attack.Update(0.1);
  assert.ok(Math.hypot(parentPos.x - player._position.x, parentPos.z - player._position.z) <= 4.6,
    'Vault Nightlord shadow-steps close to the player before winding up');
  assert.equal(attack.remaining, 1);

  game.map.id = 'mountains';
  controller.kind = 'Yeti';
  controller.profile = { label: 'Frostpeak Titan', range: 9, reach: 9, windup: 1, cooldown: 2, ranged: false, color: 0x7ddaff };
  attack.Update(1);
  assert.equal(hits.at(-1)?.chill, true);
  assert.ok(effects.some(([kind]) => kind === 'ward'));

  game.map.id = 'desert';
  controller.kind = 'Cactus';
  controller.profile = { label: 'Sunspire Overlord', range: 38, reach: 38, windup: 1, cooldown: 2, ranged: true, color: 0xff9b54 };
  attack.cooldown = 0;
  attack.Update(0.1);
  attack.Update(1);
  assert.equal(fanFired, 1);
});

function shots() {
  const removed = [], spawned = [], hits = [];
  const spikes = new SpikeShots({ spawn: shot => spawned.push(shot), remove: shot => removed.push(shot) });
  const options = { player: { x: 15, z: 0 }, canWalk: () => true,
    isSafe: () => false, hit: shot => hits.push(shot) };
  return { spikes, options, removed, spawned, hits };
}

test('spikes hit once without tunnelling and retain their actual attacker and damage', () => {
  const { spikes, options, hits, removed } = shots();
  const attacker = { id: 'cactus' };
  assert.equal(spikes.fire({ x: 0, z: 0 }, options.player, 12, attacker), true);
  spikes.update(1, options);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].damage, 12);
  assert.equal(hits[0].attacker, attacker);
  assert.equal(removed.length, 1);
  assert.equal(spikes.active.length, 0);
  spikes.update(1, options);
  assert.equal(hits.length, 1);
});

test('aim is locked before firing so moving sideways avoids a spike', () => {
  const { spikes, options, hits } = shots();
  spikes.fire({ x: 0, z: 0 }, options.player, 12, {});
  options.player = { x: 15, z: 5 };
  spikes.update(2, options);
  assert.equal(hits.length, 0);
  assert.equal(spikes.active.length, 0);
});

test('terrain and safe camps stop spikes before player damage', () => {
  for (const property of ['canWalk', 'isSafe']) {
    const { spikes, options, hits, removed } = shots();
    spikes.fire({ x: 0, z: 0 }, options.player, 12, {});
    options[property] = x => property === 'canWalk' ? x < 9 : x > 9;
    spikes.update(1, options);
    assert.equal(hits.length, 0);
    assert.equal(removed.length, 1);
    assert.equal(spikes.active.length, 0);
  }
});

test('spikes have a fixed cap and travel cleanup removes every visible projectile', () => {
  const { spikes, options, spawned, removed } = shots();
  assert.equal(spikes.fire(options.player, options.player, 12, {}), false);
  for (let i = 0; i < 30; i++) spikes.fire({ x: 0, z: 0 }, options.player, 12, {});
  assert.equal(spikes.active.length, 24);
  assert.equal(spawned.length, 24);
  spikes.clear();
  assert.equal(removed.length, 24);
  assert.equal(spikes.active.length, 0);
});

test('model preparation deduplicates downloads and validates animations before exposing a template', async () => {
  let downloads = 0, textures = 0;
  const template = { animations: [{ name: 'Idle' }], traverse() {} };
  const Models = modelClass({
    FBXLoader: class {
      constructor(manager) { assert.ok(manager); }
      load(url, resolve) { downloads++; resolve(template); }
    },
    THREE: {
      LoadingManager: class {},
      TextureLoader: class {
        constructor(manager) { assert.ok(manager); }
        load(url, resolve) { textures++; resolve({}); }
      },
    },
  });
  const models = new Models();
  assert.equal(models.ready(['Yeti']), false);
  await Promise.all([models.prepare(['Yeti', 'Yeti']), models.prepare(['Yeti'])]);
  assert.equal(downloads, 1);
  assert.equal(textures, 1);
  assert.equal(models.ready(['Yeti']), true);
});

test('a failed on-demand model download can be retried without exposing an incomplete template', async () => {
  let attempts = 0;
  const Models = modelClass({
    FBXLoader: class {
      load(url, resolve, progress, reject) {
        if (++attempts === 1) reject(new Error('Offline'));
        else resolve({ animations: [{ name: 'Idle' }], traverse() {} });
      }
    },
    THREE: {
      LoadingManager: class {},
      TextureLoader: class { load(url, resolve) { resolve({}); } },
    },
  });
  const models = new Models();
  await assert.rejects(models.load('Yeti'), /Offline/);
  assert.equal(models.ready(['Yeti']), false);
  assert.equal(models.pending.has('Yeti'), false);
  await models.load('Yeti');
  assert.equal(models.ready(['Yeti']), true);
  assert.equal(attempts, 2);
});

test('model swaps release unique materials and skeleton textures but preserve cached model resources', () => {
  let releasedMaterials = 0, releasedBones = 0, detached = 0;
  const shared = {
    clone() { return { dispose() { releasedMaterials++; } }; },
    dispose() { throw new Error('Shared material must remain cached'); },
  };
  const skeleton = { boneTexture: { dispose() { releasedBones++; } } };
  const geometry = { dispose() { throw new Error('Shared geometry must remain cached'); } };
  const children = [{ material: shared, skeleton, geometry }, { material: shared, skeleton, geometry }];
  const clone = { traverse(fn) { children.forEach(fn); }, parent: { remove() { detached++; } } };
  const Models = modelClass({
    THREE: { LoadingManager: class {} }, SkeletonUtils: { clone: () => clone },
  });
  const models = new Models();
  models.templates.set('Yeti', { animations: [{ name: 'Idle' }] });
  const { model } = models.create('Yeti');
  assert.notEqual(children[0].material, shared);
  assert.equal(children[0].material, children[1].material);
  models.release(model);
  assert.equal(releasedMaterials, 1);
  assert.equal(releasedBones, 1);
  assert.equal(detached, 1);
  assert.equal(models.ready(['Yeti']), true);
});

test('all 16 monster species and 4 guide character archetypes have valid local 3D models, textures and licenses', () => {
  assert.equal(Object.keys(MONSTERS).length, 16);
  for (const [name, profile] of Object.entries(MONSTERS)) {
    assert.ok(profile.health > 0 && profile.damage > 0 && profile.scale > 0, name);
    assert.ok(existsSync(new URL(`../resources/monsters/FBX/${name}.fbx`, import.meta.url)), `${name}.fbx`);
    assert.ok(existsSync(new URL(`../resources/monsters/Textures/${name}_Texture.png`, import.meta.url)), `${name}_Texture.png`);
  }
  const spawnedAcrossWorld = new Set(
    ['village', 'mountains', 'desert', 'dungeon'].flatMap(map =>
      Array.from({ length: map === 'village' ? 24 : 15 }, (_, index) => monsterFor(map, index)))
  );
  assert.equal(spawnedAcrossWorld.size, 16, 'all 16 monster models appear across the four map rosters');

  assert.equal(GUIDE_ARCHETYPES.length, 4);
  for (let i = 0; i < 4; i++) {
    const archetype = guideArchetype(i);
    assert.ok(existsSync(new URL(`../${archetype.model.slice(2)}`, import.meta.url)), archetype.model);
    if (archetype.format === 'glb') {
      const bytes = readFileSync(new URL(`../${archetype.model.slice(2)}`, import.meta.url));
      assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
      assert.equal(bytes.readUInt32LE(4), 2);
    }
  }
  assert.match(readFileSync(new URL('../v2/assets/quaternius/LICENSE.txt', import.meta.url), 'utf8'),
    /Creative Commons Zero/);
  const playerGuide = readFileSync(new URL('../../PLAYER_GUIDE.md', import.meta.url), 'utf8');
  assert.match(playerGuide, /Timed Perfect Parry/);
  assert.match(playerGuide, /Cold-Start Surge/);
  assert.match(playerGuide, /16-Monster Bestiary/);
});

test('monster archetypes define valid behaviors, elements, front armor and visual tints', () => {
  const validBehaviors = new Set(['melee', 'ranged', 'charger', 'bomber', 'shielded', 'summoner']);
  const validElements = new Set(['frost', 'fire', 'void']);
  for (const [name, profile] of Object.entries(MONSTERS)) {
    assert.ok(validBehaviors.has(profile.behavior), `${name} behavior ${profile.behavior}`);
    if (profile.element !== undefined) {
      assert.ok(validElements.has(profile.element), `${name} element ${profile.element}`);
    }
    if (profile.frontArmor !== undefined) {
      assert.ok(profile.frontArmor > 0 && profile.frontArmor < 1, `${name} frontArmor`);
    }
    if (profile.tint !== undefined) assert.equal(typeof profile.tint, 'number', `${name} tint`);
    if (profile.emissive !== undefined) assert.equal(typeof profile.emissive, 'number', `${name} emissive`);
  }
  assert.equal(MONSTERS.Deer.behavior, 'charger');
  assert.equal(MONSTERS.YellowDragon.behavior, 'charger');
  assert.equal(MONSTERS.YellowDragon.element, 'fire');
  assert.equal(MONSTERS.Tree.behavior, 'bomber');
  assert.equal(MONSTERS.Alien_Tall.behavior, 'bomber');
  assert.equal(MONSTERS.Yeti.behavior, 'shielded');
  assert.equal(MONSTERS.Yeti.frontArmor, 0.5);
  assert.equal(MONSTERS.Yeti.element, 'frost');
  assert.equal(MONSTERS.Panda.behavior, 'shielded');
  assert.equal(MONSTERS.Panda.frontArmor, 0.5);
  assert.equal(MONSTERS.Ghost.behavior, 'summoner');
  assert.equal(MONSTERS.Ghost.element, 'frost');
  assert.equal(MONSTERS.Alien.behavior, 'melee');
  assert.equal(MONSTERS.Alien.element, 'void');
  assert.equal(MONSTERS.Cactus.behavior, 'ranged');
  assert.equal(MONSTERS.Cactus.ranged, true);
});

test('monsterAnimations maps optional hit clip from HitRecieve or hit/hurt/flinch without throwing', () => {
  const clips = ['MonsterArmature|Idle', 'MonsterArmature|Walk', 'MonsterArmature|HitRecieve', 'MonsterArmature|Death']
    .map(name => ({ name }));
  assert.equal(monsterAnimations(clips).hit.name, 'MonsterArmature|HitRecieve');
  assert.equal(monsterAnimations([{ name: 'Idle' }, { name: 'Hurt' }]).hit.name, 'Hurt');
  assert.equal(monsterAnimations([{ name: 'Idle' }, { name: 'Flinch' }]).hit.name, 'Flinch');
  assert.equal(monsterAnimations([{ name: 'Idle' }, { name: 'Hit_Light' }]).hit.name, 'Hit_Light');
  assert.equal(monsterAnimations([{ name: 'Idle' }]).hit, null);
});

test('all 7 map rosters reference valid MONSTERS entries and include varied behaviors', () => {
  const maps = ['village', 'mountains', 'desert', 'dungeon', 'citadel', 'foundry', 'archipelago'];
  for (const map of maps) {
    const entries = Array.from({ length: 24 }, (_, i) => monsterFor(map, i));
    assert.ok(entries.every(name => Object.hasOwn(MONSTERS, name)), `${map} has unknown monster`);
    const behaviors = new Set(entries.map(name => MONSTERS[name].behavior));
    assert.ok(behaviors.size >= 3, `${map} should mix at least 3 behaviors, got ${[...behaviors]}`);
  }
});

test('MonsterModels supports GLTFLoader by format or extension and applies tint/emissive', async () => {
  const gltfUrls = [];
  let fbxCalls = 0;
  const mat = {
    side: null,
    color: { value: null, setHex(v) { this.value = v; } },
    emissive: { value: null, setHex(v) { this.value = v; } },
    emissiveIntensity: 0,
    clone() {
      return {
        side: this.side,
        color: { value: this.color.value, setHex(v) { this.value = v; } },
        emissive: { value: this.emissive.value, setHex(v) { this.value = v; } },
        emissiveIntensity: this.emissiveIntensity,
        dispose() {},
      };
    },
  };
  const gltfScene = {
    traverse(fn) { fn({ material: mat, castShadow: false, receiveShadow: false }); },
  };
  const { MonsterModels, applyMonsterTint } = modelExports({
    FBXLoader: class { load() { fbxCalls++; } },
    GLTFLoader: class {
      constructor(manager) { assert.ok(manager); }
      load(url, resolve) {
        gltfUrls.push(url);
        resolve({ scene: gltfScene, animations: [{ name: 'Idle' }, { name: 'Hit' }] });
      }
    },
    THREE: {
      LoadingManager: class {},
      DoubleSide: 2,
      sRGBEncoding: 3001,
      TextureLoader: class { load() { throw new Error('glTF should not require external texture by default'); } },
    },
    SkeletonUtils: {
      clone: () => {
        const child = { material: mat };
        return { traverse(fn) { fn(child); } };
      },
    },
  });

  const models = new MonsterModels();
  const slimeProfile = { format: 'gltf', modelPath: './resources/monsters/GLTF/GreenBlob.glb', tint: 0xaaffaa, emissive: 0x114411 };
  await models.load('GreenBlob', slimeProfile);
  await models.load('MushroomKing.glb', {});
  assert.equal(fbxCalls, 0);
  assert.deepEqual(gltfUrls, [
    './resources/monsters/GLTF/GreenBlob.glb',
    './resources/monsters/GLTF/MushroomKing.glb',
  ]);
  const created = models.create('GreenBlob', slimeProfile);
  assert.equal(created.animations.hit.name, 'Hit');
  const clonedMaterials = [];
  created.model.traverse(c => clonedMaterials.push(c.material));
  assert.equal(clonedMaterials[0].color.value, 0xaaffaa);
  assert.equal(clonedMaterials[0].emissive.value, 0x114411);
  assert.equal(clonedMaterials[0].emissiveIntensity, 0.3);
  assert.equal(mat.color.value, null, 'template material must remain unmodified');
  assert.equal(applyMonsterTint(null, slimeProfile), null);
});

test('all v2 ES modules import three@0.118.1 via /build/three.module.js (matches importmap)', () => {
  const dir = new URL('../v2/', import.meta.url);
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.js')) continue;
    const src = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(
      src,
      /three@0\.118\.1\/three\.module\.js/,
      `${file} imports three@0.118.1/three.module.js without /build/`,
    );
  }
});
