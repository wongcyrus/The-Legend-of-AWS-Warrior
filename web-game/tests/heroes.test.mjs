import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as THREE from '../v2/vendor/three/build/three.module.js';
import { SkeletonUtils } from '../v2/vendor/three/examples/jsm/utils/SkeletonUtils.js';
import {
  DEFAULT_HERO,
  HERO_STORAGE_KEY,
  HEROES,
  getHeroProfile,
  readSavedHero,
  saveHeroChoice,
  selectAnimationClip,
  computeNormalizedMountScale,
  computeAnimalAttackSlash,
  computeRobotAttackSlash,
} from '../v2/heroes.js';
import { buildDaodunHero, buildChefKnife } from '../v2/daodun-model.js';
import { FINISHES } from '../v2/adventure.js';
import { SPELLS } from '../v2/magic.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

function readGlbHeader(relativePath) {
  const glb = readFileSync(new URL(relativePath, import.meta.url));
  assert.equal(glb.subarray(0, 4).toString('utf8'), 'glTF', `${relativePath} invalid glTF magic`);
  const jsonLength = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
  return {
    nodeNames: new Set((gltf.nodes || []).map(n => n.name)),
    animNames: new Set((gltf.animations || []).map(a => a.name)),
  };
}

test('heroes catalog defaults to daodun and defines all 6 playable heroes', () => {
  assert.equal(DEFAULT_HERO, 'daodun');
  assert.deepEqual(Object.keys(HEROES), ['daodun', 'shiba', 'husky', 'fox', 'robot', 'knight']);

  assert.equal(HEROES.daodun.format, 'procedural');
  assert.equal(HEROES.daodun.weaponAnchor, 'RightHand');
  assert.equal(HEROES.daodun.shieldAnchor, 'LeftHand');
  assert.equal(typeof HEROES.daodun.buildModel, 'function');
  assert.equal(typeof HEROES.daodun.buildDefaultWeapon, 'function');
  assert.ok(HEROES.daodun.customWeaponMount);

  for (const animalId of ['shiba', 'husky', 'fox']) {
    const hero = HEROES[animalId];
    assert.equal(hero.format, 'glb');
    assert.equal(hero.weaponAnchor, 'Head');
    assert.equal(hero.shieldAnchor, 'Torso2');
    assert.equal(hero.animalAttackSlash, true);
    assert.ok(hero.weaponMount);
    assert.ok(hero.shieldMount);
    for (const clipKey of ['idle', 'walk', 'run', 'attack', 'death']) {
      assert.ok(hero.clips[clipKey].length >= 1);
    }
    const { animNames } = readGlbHeader(`../v2/assets/quaternius/${animalId === 'shiba' ? 'ShibaInu' : animalId[0].toUpperCase() + animalId.slice(1)}.glb`);
    const fakeClips = [...animNames].map(name => ({ name }));
    assert.match(selectAnimationClip(fakeClips, hero.clips.attack)?.name || '', /Jump_ToIdle/i);
  }

  assert.equal(HEROES.robot.format, 'glb');
  assert.equal(HEROES.robot.weaponAnchor, 'Palm2R');
  assert.equal(HEROES.robot.shieldAnchor, 'Palm2L');

  assert.equal(HEROES.knight.format, 'fbx');
  assert.equal(HEROES.knight.weaponAnchor, 'RightHandIndex1');
  assert.equal(HEROES.knight.shieldAnchor, 'LeftHand');

  assert.equal(getHeroProfile('unknown').id, 'daodun');
  assert.equal(getHeroProfile('shiba').id, 'shiba');
  assert.equal(getHeroProfile('husky').id, 'husky');
  assert.equal(getHeroProfile('fox').id, 'fox');
  assert.equal(getHeroProfile('robot').id, 'robot');
  assert.equal(getHeroProfile('knight').id, 'knight');
});

test('readSavedHero and saveHeroChoice persist all heroes and ignore invalid/throwing storage', () => {
  const store = memoryStorage();
  assert.equal(readSavedHero(store), 'daodun');

  for (const id of ['knight', 'shiba', 'husky', 'fox', 'robot', 'daodun']) {
    assert.equal(saveHeroChoice(id, store), id);
    assert.equal(store.getItem(HERO_STORAGE_KEY), id);
    assert.equal(readSavedHero(store), id);
  }

  store.setItem(HERO_STORAGE_KEY, 'dragon_invalid');
  assert.equal(readSavedHero(store), 'daodun');
  assert.equal(saveHeroChoice('dragon_invalid', store), 'daodun');

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(readSavedHero(broken), 'daodun');
  assert.equal(saveHeroChoice('robot', broken), 'robot');
});

test('buildDaodunHero and buildChefKnife produce valid Three.js bones, limbs, and all 5 clips', () => {
  const { model, clips } = buildDaodunHero(THREE);
  assert.equal(model.name, 'DaodunHero');
  assert.ok(model.getObjectByName('Body'));
  assert.ok(model.getObjectByName('LeftFoot'));
  assert.ok(model.getObjectByName('RightFoot'));

  const rightHand = model.getObjectByName('RightHand');
  const leftHand = model.getObjectByName('LeftHand');
  assert.equal(rightHand?.isBone, true);
  assert.equal(leftHand?.isBone, true);

  const clipNames = clips.map(c => c.name);
  assert.deepEqual(clipNames, ['Idle', 'Walk', 'Run', 'Attack', 'Death']);
  assert.equal(selectAnimationClip(clips, HEROES.daodun.clips.attack)?.name, 'Attack');

  const knife = buildChefKnife(THREE);
  assert.equal(knife.name, 'DaodunChefKnife');
  assert.ok(knife.children.length >= 6);
  const box = new THREE.Box3().setFromObject(knife);
  assert.ok(box.max.y > 2.0, `Expected tall chef blade, got max.y=${box.max.y}`);
});

test('selectAnimationClip and computeNormalizedMountScale handle GLB, procedural, and FBX rigs', () => {
  const prefixedClips = ['AnimalArmature|Death', 'AnimalArmature|Idle', 'AnimalArmature|Gallop']
    .map(name => ({ name }));
  assert.equal(selectAnimationClip(prefixedClips, HEROES.shiba.clips.idle)?.name, 'AnimalArmature|Idle');
  assert.equal(selectAnimationClip(prefixedClips, HEROES.husky.clips.run)?.name, 'AnimalArmature|Gallop');
  assert.equal(selectAnimationClip(prefixedClips, HEROES.fox.clips.death)?.name, 'AnimalArmature|Death');

  const knightScale = computeNormalizedMountScale(0.25, 0.035, 1);
  assert.ok(Math.abs(knightScale - 0.25) < 1e-9);

  const procScale = computeNormalizedMountScale(0.25, 1.0, HEROES.daodun.weaponMount.scaleMultiplier);
  assert.ok(Math.abs(procScale - 0.25 * 0.035 * HEROES.daodun.weaponMount.scaleMultiplier) < 1e-9);
});

test('CC0 GLBs (ShibaInu, Husky, Fox, RobotExpressive) exist with bones, animations, and attribution docs', () => {
  for (const glbName of ['ShibaInu.glb', 'Husky.glb', 'Fox.glb']) {
    const { nodeNames, animNames } = readGlbHeader(`../v2/assets/quaternius/${glbName}`);
    for (const bone of ['Head', 'Torso2']) {
      assert.ok(nodeNames.has(bone), `${glbName} missing bone ${bone}`);
    }
    for (const clip of ['Idle', 'Walk', 'Gallop', 'Attack', 'Death']) {
      assert.ok(
        animNames.has(clip) || animNames.has(`AnimalArmature|${clip}`),
        `${glbName} missing clip ${clip}`,
      );
    }
  }

  const robot = readGlbHeader('../v2/assets/quaternius/RobotExpressive.glb');
  for (const bone of ['Palm2.R', 'Palm2.L']) {
    assert.ok(robot.nodeNames.has(bone), `RobotExpressive.glb missing bone ${bone}`);
  }
  for (const clip of ['Idle', 'Walking', 'Running', 'Punch', 'Death']) {
    assert.ok(robot.animNames.has(clip), `RobotExpressive.glb missing clip ${clip}`);
  }

  const licenseTxt = readFileSync(new URL('../v2/assets/quaternius/LICENSE.txt', import.meta.url), 'utf8');
  assert.match(licenseTxt, /ShibaInu\.glb/);
  assert.match(licenseTxt, /Husky\.glb/);
  assert.match(licenseTxt, /Fox\.glb/);
  assert.match(licenseTxt, /CC0/i);

  const sourcesJson = JSON.parse(readFileSync(new URL('../v2/assets/sources.json', import.meta.url), 'utf8'));
  assert.match(sourcesJson.existingAssets, /ShibaInu\.glb/);
  assert.match(sourcesJson.existingAssets, /Husky\.glb/);
  assert.match(sourcesJson.existingAssets, /Fox\.glb/);
  assert.equal(sourcesJson.quaterniusCharacters.license, 'CC0-1.0');

  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /id="edit-character-btn"/);
});

test('EquipWeapon uses Chef Knife for Sword on daodun and swaps cleanly between FBX & GLB heroes', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class EquipWeapon[\s\S]*?(?=\nclass InventoryController)/)[0];
  const makeVec = (x = 0, y = 0, z = 0) => ({
    x, y, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; },
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; },
    applyQuaternion() { return this; },
    toArray() { return [this.x, this.y, this.z]; },
  });
  const makeBone = (name, worldScale) => ({
    name,
    children: [],
    updateWorldMatrix() {},
    getWorldScale: out => out.set(worldScale, worldScale, worldScale),
    getWorldQuaternion: out => out,
    worldToLocal: v => v,
    add(child) {
      child.parent?.remove?.(child);
      child.parent = this;
      if (!this.children.includes(child)) this.children.push(child);
    },
    remove(child) {
      this.children = this.children.filter(c => c !== child);
      if (child.parent === this) child.parent = null;
    },
  });
  const fakeModel = name => ({
    name,
    parent: null,
    scale: { x: 1, setScalar(s) { this.x = s; } },
    position: makeVec(),
    rotation: {
      x: 0, y: 0, z: 0,
      set(rx, ry, rz) { this.x = rx; this.y = ry; this.z = rz; return this; },
      rotateX(rx) { this.x += rx; },
      rotateY(ry) { this.y += ry; },
    },
    quaternion: { copy() {} },
    rotateX(rx) { this.rotation.x += rx; },
    rotateY(ry) { this.rotation.y += ry; },
    traverse() {},
  });
  const handlers = {};
  const loadedCallbacks = [];
  const fbxFilesLoaded = [];
  let customKnifeBuilt = 0;
  const { EquipWeapon, EquipShield } = runInNewContext(source + '\n({ EquipWeapon, EquipShield });', {
    FINISHES,
    THREE: {
      LoadingManager: class {},
      Vector3: class { constructor(x = 0, y = 0, z = 0) { return makeVec(x, y, z); } },
      Quaternion: class {
        copy() { return this; }
        setFromUnitVectors() { return this; }
        inverse() { return this; }
        multiply() { return this; }
      },
      Box3: class { setFromObject() { return { getSize: v => v.set(0.1, 1, 1) }; } },
    },
    FBXLoader: class {
      setPath() {}
      load(file, cb) {
        fbxFilesLoaded.push(file);
        loadedCallbacks.push({ file, cb });
      }
    },
    equip_weapon_component: {
      EquipWeapon: class {
        constructor(params) { this._params = params; this._name = null; }
        _RegisterHandler(topic, fn) { handlers[topic] = fn; }
        GetComponent() {
          return { GetItemByName: name => ({ GetComponent: () => ({ RenderParams: { name, scale: 0.25 } }) }) };
        }
        Broadcast() {}
      },
    },
  });

  const daodunProfile = {
    ...HEROES.daodun,
    buildDefaultWeapon: () => {
      customKnifeBuilt++;
      return fakeModel('DaodunChefKnife');
    },
  };
  const guard = { equipped: false, active: false, release() {} };
  const game = { progress: { data: { finish: 'plain' } }, guard, player: { _position: makeVec(), _rotation: {} } };
  const weapon = new EquipWeapon({ anchor: 'RightHandIndex1', game, hero: daodunProfile });
  const shield = new EquipShield({ anchor: 'LeftHand', game, shield: true, hero: daodunProfile });
  shield.InitComponent();
  const shieldHandler = handlers['load.character'];

  // Sword on daodun builds procedural Chef Knife immediately without requesting Sword.fbx
  weapon._OnEquip({ value: 'Sword' });
  assert.equal(customKnifeBuilt, 1);
  assert.equal(fbxFilesLoaded.length, 0);
  assert.equal(weapon._target.name, 'DaodunChefKnife');

  const daodunBones = { RightHand: makeBone('RightHand', 1), LeftHand: makeBone('LeftHand', 1) };
  weapon._OnCharacterLoaded({ bones: daodunBones, hero: daodunProfile });
  shield._OnEquip({ value: 'Shield_Round' });
  loadedCallbacks[0].cb(fakeModel('Shield_Round'));
  shieldHandler({ bones: daodunBones, hero: daodunProfile });

  assert.equal(weapon._target.parent, daodunBones.RightHand);
  assert.equal(shield._target.parent, daodunBones.LeftHand);
  assert.equal(weapon._target.scale.x, HEROES.daodun.customWeaponMount.scale);

  // Equipping Axe on daodun loads Axe.fbx and normalizes scale for procedural world bone
  weapon._OnEquip({ value: 'Axe' });
  assert.deepEqual(fbxFilesLoaded, ['Shield_Round.fbx', 'Axe.fbx']);
  loadedCallbacks[1].cb(fakeModel('Axe'));
  assert.equal(weapon._target.parent, daodunBones.RightHand);

  // Switching back to Sword on daodun restores Chef Knife, then switching to Knight swaps to Sword.fbx
  weapon._OnEquip({ value: 'Sword' });
  assert.equal(customKnifeBuilt, 2);
  const knightBones = { RightHandIndex1: makeBone('RightHandIndex1', 0.035), LeftHand: makeBone('LeftHand', 0.035) };
  weapon._OnCharacterLoaded({ bones: knightBones, hero: HEROES.knight });
  assert.equal(fbxFilesLoaded[fbxFilesLoaded.length - 1], 'Sword.fbx');
  loadedCallbacks[2].cb(fakeModel('Sword'));
  assert.equal(weapon._target.parent, knightBones.RightHandIndex1);
  assert.equal(weapon._target.scale.x, 0.25);

  // Switching back to daodun automatically restores Chef Knife on RightHand
  weapon._OnCharacterLoaded({ bones: daodunBones, hero: daodunProfile });
  assert.equal(customKnifeBuilt, 3);
  assert.equal(weapon._target.name, 'DaodunChefKnife');
  assert.equal(weapon._target.parent, daodunBones.RightHand);
});

test('magic-effects.js gates material.skinning by whether the cloned hero contains a SkinnedMesh', () => {
  const magicEffects = readFileSync(new URL('../v2/magic-effects.js', import.meta.url), 'utf8');
  assert.match(magicEffects, /hasSkinned\s*=\s*true/);
  assert.match(magicEffects, /material\.skinning\s*=\s*hasSkinned\s*&&\s*!cpu/);
});

test('BasicCharacterController preserves proxy._animations identity across hero loads and swaps', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class BasicCharacterController extends[\s\S]*?(?=\nclass BasicCharacterControllerInput)/)[0];
  const makeVec = (x = 0, y = 0, z = 0) => ({
    x, y, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; },
    clone() { return makeVec(this.x, this.y, this.z); },
  });
  const makeQuat = () => ({ copy() { return this; }, clone() { return makeQuat(); } });
  const Controller = runInNewContext(source + '\nBasicCharacterController;', {
    player_entity: {
      BasicCharacterController: class {
        constructor() {
          this._animations = {};
          this._stateMachine = {
            _proxy: { _animations: this._animations },
            _currentState: null,
            SetState: name => {
              const entry = this._stateMachine._proxy._animations[name];
              assert.ok(entry?.action, `proxy missing animation "${name}"`);
              this._stateMachine._currentState = { Name: name, Exit() {} };
            },
          };
        }
      },
    },
    THREE: { Vector3: class { constructor() { return makeVec(); } }, Quaternion: class { constructor() { return makeQuat(); } }, sRGBEncoding: 3001 },
    findMovementBlockers: () => [],
    clearShot: () => true,
  });

  const c = new Controller();
  const initialProxyRef = c._stateMachine._proxy._animations;
  c._params = { scene: { add() {} } };
  c.Broadcast = () => {};

  const fakeModel = name => ({
    name,
    scale: { setScalar() {} },
    position: makeVec(),
    quaternion: makeQuat(),
    parent: { remove() {} },
    traverse(fn) { fn({ isMesh: true, isBone: true, name: 'RightHand', geometry: { dispose() {} }, material: { dispose() {} } }); },
  });

  c._FinishCharacterLoad(fakeModel('DaodunHero'), HEROES.daodun, {
    mixer: { stopAllAction() {}, uncacheRoot() {} },
    map: { idle: { clip: {}, action: { id: 'daodun-idle' } }, attack: { clip: {}, action: { id: 'daodun-attack' } } },
  });
  assert.equal(c._animations, initialProxyRef);
  assert.equal(c._stateMachine._proxy._animations.idle.action.id, 'daodun-idle');

  c._FinishCharacterLoad(fakeModel('Robot'), HEROES.robot, {
    mixer: { stopAllAction() {}, uncacheRoot() {} },
    map: { idle: { clip: {}, action: { id: 'robot-idle' } } },
  });
  assert.equal(c._animations, initialProxyRef);
  assert.equal(c._stateMachine._proxy._animations, initialProxyRef);
  assert.equal(c._stateMachine._proxy._animations.idle.action.id, 'robot-idle');
  assert.equal(c._stateMachine._proxy._animations.attack, undefined);

  // Verify _UnloadCharacterModel clears active hero-model VFX before disposing _target geometries
  const calls = [];
  c._params.game = { magicEffects: { clearCharacterModels: () => calls.push('clear') } };
  c._target = {
    parent: { remove: () => calls.push('remove') },
    traverse: fn => fn({
      isMesh: true,
      geometry: { dispose: () => calls.push('disposeGeometry') },
      material: { dispose: () => calls.push('disposeMaterial') },
    }),
  };
  c._UnloadCharacterModel();
  assert.equal(calls[0], 'clear');
  assert.ok(calls.indexOf('disposeGeometry') > calls.indexOf('clear'));
});

function loadMagicEffectsClass() {
  const source = readFileSync(new URL('../v2/magic-effects.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace('export class', 'class');
  return runInNewContext(source + '\nMagicEffects;', { THREE, SPELLS, SkeletonUtils });
}

test('MagicEffects separates skinned body material from non-skinned gear material and disposes once', () => {
  const MagicEffects = loadMagicEffectsClass();
  const scene = new THREE.Scene();

  const bone = new THREE.Bone();
  const geom = new THREE.BoxBufferGeometry(1, 2, 1);
  const posCount = geom.attributes.position.count;
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(posCount * 4), 4));
  const weights = new Float32Array(posCount * 4);
  for (let i = 0; i < posCount; i++) weights[i * 4] = 1;
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const skinnedBody = new THREE.SkinnedMesh(geom, new THREE.MeshBasicMaterial());
  skinnedBody.add(bone);
  skinnedBody.bind(new THREE.Skeleton([bone]));

  const attachedSword = new THREE.Mesh(new THREE.BoxBufferGeometry(0.2, 1.5, 0.2), new THREE.MeshBasicMaterial());
  attachedSword.name = 'AttachedSword';
  bone.add(attachedSword);

  const skinnedGroup = new THREE.Group();
  skinnedGroup.add(skinnedBody);
  const effects = new MagicEffects(scene, {
    character: () => ({ _target: skinnedGroup, _animations: {} }),
    cpuSkinning: () => false,
  });

  for (const kind of ['clone', 'avatar', 'titan']) {
    effects.spawn(kind, { x: 0, z: 0, dx: 0, dz: 1 }, { range: 20, duration: 2 }, 1);
    const effect = effects.active.at(-1);
    assert.equal(effect.material.skinning, true, `${kind} skinned body material should have skinning: true`);
    assert.ok(effect.staticMaterial, `${kind} should create staticMaterial for non-skinned attached gear`);
    assert.equal(effect.staticMaterial.skinning, false, `${kind} staticMaterial must keep skinning: false`);

    let clonedSkinned = null;
    let clonedStaticSword = null;
    effect.model.traverse(item => {
      if (item.isSkinnedMesh) clonedSkinned = item;
      else if (item.name === 'AttachedSword') clonedStaticSword = item;
    });
    assert.equal(clonedSkinned.material, effect.material);
    assert.equal(clonedStaticSword.material, effect.staticMaterial);

    let mainDisposed = 0;
    let staticDisposed = 0;
    const origMainDispose = effect.material.dispose.bind(effect.material);
    const origStaticDispose = effect.staticMaterial.dispose.bind(effect.staticMaterial);
    effect.material.dispose = () => { mainDisposed++; origMainDispose(); };
    effect.staticMaterial.dispose = () => { staticDisposed++; origStaticDispose(); };

    effects.update(1.75);
    assert.equal(effect.staticMaterial.opacity, effect.material.opacity, `${kind} staticMaterial fades with main material`);
    effects.remove(effect);
    assert.equal(mainDisposed, 1, `${kind} main material disposed once`);
    assert.equal(staticDisposed, 1, `${kind} staticMaterial disposed once`);
  }

  // Procedural daodun hero (no SkinnedMesh) uses skinning: false without staticMaterial
  const { model: daodun } = buildDaodunHero(THREE);
  effects.character = () => ({ _target: daodun, _animations: {} });
  effects.spawn('clone', { x: 0, z: 0, dx: 0, dz: 1 }, { range: 20, duration: 2 }, 1);
  const daodunClone = effects.active.at(-1);
  assert.equal(daodunClone.material.skinning, false);
  assert.equal(daodunClone.staticMaterial, null);
  effects.clear();
});

test('MagicEffects scales Global Deployment avatars and Rumbling titans proportionally across hero heights', () => {
  const MagicEffects = loadMagicEffectsClass();
  const scene = new THREE.Scene();

  const { model: daodun } = buildDaodunHero(THREE);
  const knife = buildChefKnife(THREE);
  daodun.getObjectByName('RightHand').add(knife);

  const tallKnight = new THREE.Group();
  const tallGeom = new THREE.BoxBufferGeometry(2.2, 6.0, 1.4);
  tallGeom.translate(0, 3.0, 0);
  tallKnight.add(new THREE.Mesh(tallGeom, new THREE.MeshBasicMaterial()));

  const spawnFor = (hero, kind) => {
    const effects = new MagicEffects(scene, {
      character: () => ({ _target: hero, _animations: {} }),
      cpuSkinning: () => false,
    });
    effects.spawn(kind, { x: 0, z: 0, dx: 0, dz: 1 }, { range: 118, duration: 6 }, 1);
    const effect = effects.active[0];
    effects.remove(effect);
    return effect;
  };

  const daodunAvatar = spawnFor(daodun, 'avatar');
  const knightAvatar = spawnFor(tallKnight, 'avatar');
  assert.equal(daodunAvatar.model.scale.x, 6);
  assert.equal(knightAvatar.model.scale.x, 6);
  const daodunArmor = daodunAvatar.object.children.find(c => c.material?.wireframe);
  const knightArmor = knightAvatar.object.children.find(c => c.material?.wireframe);
  assert.ok(daodunArmor.position.y > 6 && daodunArmor.position.y < knightArmor.position.y - 5,
    `daodun avatar armor Y=${daodunArmor.position.y} should be proportionally lower than knight armor Y=${knightArmor.position.y}`);
  assert.ok(knightArmor.position.y > 18,
    `knight avatar armor Y=${knightArmor.position.y} should match tall Knight height`);

  const daodunTitan = spawnFor(daodun, 'titan');
  const knightTitan = spawnFor(tallKnight, 'titan');
  assert.equal(daodunTitan.model.scale.x, 7.5);
  assert.equal(knightTitan.model.scale.x, 7.5);
  assert.equal(daodunTitan.object.children.find(c => c.material?.wireframe), undefined,
    'Rumbling titans must not render a rectangular wireframe box around the giant');
  const daodunSteam = daodunTitan.object.children.find(c => c.userData?.titanSteam === 2);
  const knightSteam = knightTitan.object.children.find(c => c.userData?.titanSteam === 2);
  const daodunSkull = daodunTitan.object.children.find(c => c.material?.color?.getHex?.() === 0xfef08a);
  const knightSkull = knightTitan.object.children.find(c => c.material?.color?.getHex?.() === 0xfef08a);
  assert.ok(daodunSteam.position.y < knightSteam.position.y - 5 && daodunSkull.position.y < knightSkull.position.y - 8,
    `daodun titan overlays (steam=${daodunSteam.position.y}, skull=${daodunSkull.position.y}) scale down proportionally vs knight (${knightSteam.position.y}, ${knightSkull.position.y})`);
  assert.ok(knightSteam.position.y > 20 && knightSkull.position.y > 32,
    `knight titan overlays (steam=${knightSteam.position.y}, skull=${knightSkull.position.y}) fit tall Knight`);

  // Hyperscale Rumbling spawns a 2-rank legion of 16 marching Colossal Titans (8 in low quality)
  const rumblingFx = new MagicEffects(scene, {
    character: () => ({ _target: daodun, _animations: {} }),
    cpuSkinning: () => false,
  });
  rumblingFx.spawnRumblingFormation({ x: 0, z: 0 }, { x: 0, z: 1 });
  assert.equal(rumblingFx.active.filter(e => e.kind === 'titan').length, 16,
    'Hyperscale Rumbling unleashes 16 marching Colossal Titans across 2 staggered wall ranks');
  rumblingFx.clear();
  const rumblingLowFx = new MagicEffects(scene, {
    low: () => true,
    character: () => ({ _target: daodun, _animations: {} }),
    cpuSkinning: () => false,
  });
  rumblingLowFx.spawnRumblingFormation({ x: 0, z: 0 }, { x: 0, z: 1 });
  assert.equal(rumblingLowFx.active.filter(e => e.kind === 'titan').length, 8,
    'Hyperscale Rumbling scales to 8 marching Colossal Titans in low-quality mode');
  rumblingLowFx.clear();
});

test('susanoo-mecha clones active hero cleanly and clearCharacterModels skips pure-VFX effects', () => {
  const MagicEffects = loadMagicEffectsClass();
  const scene = new THREE.Scene();
  const { model: daodun } = buildDaodunHero(THREE);
  daodun.position.set(10, 0, -5);
  daodun.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 3);

  const effects = new MagicEffects(scene, {
    character: () => ({ _target: daodun, _animations: {} }),
    cpuSkinning: () => false,
  });
  effects.spawn('domain', { x: 0, z: 0 }, { range: 16, duration: 6 }, 1);
  effects.spawn('susanoo-mecha', { x: 10, z: -5 }, { range: 42, duration: 3.6, color: 0x38bdf8 }, 1);

  const susanoo = effects.active.find(e => e.kind === 'susanoo-mecha');
  assert.ok(susanoo?.model, 'susanoo-mecha clones the active hero');
  assert.equal(susanoo.model.scale.x, 3.8);
  assert.equal(susanoo.material.skinning, false);
  assert.equal(susanoo.staticMaterial, null);

  effects.update(0.25);
  assert.equal(susanoo.object.position.x, 10);
  assert.equal(susanoo.object.position.z, -5);
  assert.ok(Math.abs(susanoo.object.quaternion.y - daodun.quaternion.y) < 1e-6);

  effects.clearCharacterModels();
  assert.equal(effects.active.some(e => e.kind === 'susanoo-mecha'), false);
  assert.equal(effects.active.some(e => e.kind === 'domain'), true);
  effects.clear();
});

test('computeAnimalAttackSlash produces smooth windup, forward horizontal cleave, and full reset', () => {
  const start = computeAnimalAttackSlash(0);
  const end = computeAnimalAttackSlash(1);
  for (const k of Object.keys(start)) {
    assert.equal(start[k], 0);
    assert.ok(Math.abs(end[k]) < 1e-9);
  }
  const windup = computeAnimalAttackSlash(0.20);
  assert.ok(windup.weaponYaw < -0.15 && windup.headYaw < -0.1, 'winds up to the right');
  const strike = computeAnimalAttackSlash(0.52);
  assert.ok(strike.weaponYaw > 0.4 && strike.headYaw > 0.3 && strike.weaponPitch > 0.25 && strike.weaponLunge > 0.002,
    `forward strike should lunge forward and lift blade cleanly: ${JSON.stringify(strike)}`);
});

function loadGlbRigClip(glbName, clipPattern, scale = 1) {
  const buf = readFileSync(new URL(`../v2/assets/quaternius/${glbName}`, import.meta.url));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.subarray(20 + jsonLen + 8);
  const readAcc = idx => {
    const acc = gltf.accessors[idx], bv = gltf.bufferViews[acc.bufferView];
    const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const comp = { SCALAR: 1, VEC3: 3, VEC4: 4 }[acc.type];
    return new Float32Array(bin.buffer, bin.byteOffset + off, acc.count * comp);
  };

  const nodes = gltf.nodes.map((n, i) => {
    const o = new THREE.Object3D();
    const raw = n.name || `node_${i}`;
    o.name = THREE.PropertyBinding?.sanitizeNodeName ? THREE.PropertyBinding.sanitizeNodeName(raw) : raw.replace(/\./g, '');
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  const root = new THREE.Group();
  root.scale.setScalar(scale);
  gltf.nodes.forEach((n, i) => (n.children || []).forEach(c => nodes[i].add(nodes[c])));
  for (const r of gltf.scenes[0].nodes) root.add(nodes[r]);

  const anim = gltf.animations.find(a => clipPattern.test(a.name));
  assert.ok(anim, `${glbName} missing clip matching ${clipPattern}`);
  const tracks = [];
  for (const ch of anim.channels) {
    const node = nodes[ch.target.node];
    const samp = anim.samplers[ch.sampler];
    const times = readAcc(samp.input), vals = readAcc(samp.output);
    const prop = { translation: '.position', rotation: '.quaternion', scale: '.scale' }[ch.target.path];
    if (prop === '.quaternion') tracks.push(new THREE.QuaternionKeyframeTrack(node.name + prop, times, vals));
    else if (prop) tracks.push(new THREE.VectorKeyframeTrack(node.name + prop, times, vals));
  }
  return { root, nodes, clip: new THREE.AnimationClip(anim.name, -1, tracks) };
}

test('ShibaInu, Husky, and Fox Jump_ToIdle + forward slash never hits the floor and sweeps across the front', () => {
  for (const [heroId, glbName] of [['shiba', 'ShibaInu.glb'], ['husky', 'Husky.glb'], ['fox', 'Fox.glb']]) {
    const profile = HEROES[heroId];
    const { root, nodes, clip } = loadGlbRigClip(glbName, /Jump_ToIdle$/i, profile.scale);

    const head = nodes.find(n => n.name === 'Head');
    const weapon = new THREE.Object3D();
    weapon.position.set(...profile.weaponMount.position);
    weapon.rotation.set(...profile.weaponMount.rotation);
    const tip = new THREE.Object3D();
    // 0.032 Head-local matches ~4.3 world units (full sword/claymore blade reach)
    tip.position.set(0, 0.032, 0);
    weapon.add(tip);
    head.add(weapon);

    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clip).play();

    const baseQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(...profile.weaponMount.rotation, 'XYZ'));
    let minY = Infinity, maxZ = -Infinity, minX = Infinity, maxX = -Infinity;
    for (let t = 0; t <= clip.duration; t += 0.05) {
      mixer.setTime(t);
      const slash = computeAnimalAttackSlash(t / clip.duration);
      head.quaternion
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.headYaw))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slash.headPitch));
      weapon.quaternion
        .copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.weaponYaw))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slash.weaponPitch))
        .multiply(baseQuat);
      weapon.position.set(
        profile.weaponMount.position[0],
        profile.weaponMount.position[1] + slash.weaponLunge,
        profile.weaponMount.position[2],
      );
      root.updateMatrixWorld(true);
      const tp = new THREE.Vector3().setFromMatrixPosition(tip.matrixWorld);
      minY = Math.min(minY, tp.y);
      maxZ = Math.max(maxZ, tp.z);
      minX = Math.min(minX, tp.x);
      maxX = Math.max(maxX, tp.x);
    }

    assert.ok(minY > 1.5, `${heroId} blade tip must stay off the floor (minY=${minY.toFixed(2)})`);
    assert.ok(maxZ > 6.5, `${heroId} blade tip must strike well forward (maxZ=${maxZ.toFixed(2)})`);
    assert.ok(minX < -2.0 && maxX > 1.5, `${heroId} blade must sweep horizontally across front (x=${minX.toFixed(2)}..${maxX.toFixed(2)})`);
  }
});

test('daodun Attack clip cleaves forward horizontally above ground across blade tips', () => {
  assert.equal(HEROES.daodun.attackTiming, 0.52);
  assert.ok(HEROES.daodun.weaponMount.position[1] >= 0.25);

  const { model: dd, clips } = buildDaodunHero(THREE);
  const knife = buildChefKnife(THREE);
  knife.scale.setScalar(HEROES.daodun.customWeaponMount.scale);
  knife.position.set(...HEROES.daodun.customWeaponMount.position);
  knife.rotation.set(...HEROES.daodun.customWeaponMount.rotation);
  const tip = new THREE.Object3D();
  tip.position.set(0, 2.55, 0);
  knife.add(tip);
  dd.getObjectByName('RightHand').add(knife);

  const attackClip = clips.find(c => c.name === 'Attack');
  assert.ok(attackClip);
  const mixer = new THREE.AnimationMixer(dd);
  mixer.clipAction(attackClip).play();

  let minY = Infinity, maxZ = -Infinity, peakDirZ = -Infinity, minX = Infinity, maxX = -Infinity;
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * attackClip.duration;
    mixer.setTime(t);
    dd.updateMatrixWorld(true);
    const bp = knife.localToWorld(new THREE.Vector3(0, 0, 0));
    const tp = tip.getWorldPosition(new THREE.Vector3());
    const dir = tp.clone().sub(bp).normalize();
    minY = Math.min(minY, tp.y, bp.y);
    maxZ = Math.max(maxZ, tp.z);
    if (t >= 0.40 && t <= 0.72) {
      peakDirZ = Math.max(peakDirZ, dir.z);
      minX = Math.min(minX, tp.x);
      maxX = Math.max(maxX, tp.x);
    }
  }
  assert.ok(minY >= 0.50, `daodun knife must stay cleanly off the floor (minY=${minY.toFixed(2)})`);
  assert.ok(maxZ >= 3.4, `daodun knife must reach forward in +Z (maxZ=${maxZ.toFixed(2)})`);
  assert.ok(peakDirZ >= 0.75, `daodun blade must cleave forward into +Z (peakDirZ=${peakDirZ.toFixed(2)})`);
  assert.ok(minX < -0.5 && maxX > 0.7, `daodun cleave must sweep across front (x=${minX.toFixed(2)}..${maxX.toFixed(2)})`);
});

test('computeRobotAttackSlash + RobotExpressive Punch sweeps sword forward with early hit timing', () => {
  assert.equal(HEROES.robot.robotAttackSlash, true);
  assert.equal(HEROES.robot.attackTiming, 0.36);
  const start = computeRobotAttackSlash(0);
  const end = computeRobotAttackSlash(1);
  for (const k of Object.keys(start)) {
    assert.equal(start[k], 0);
    assert.equal(end[k], 0);
  }
  const mid = computeRobotAttackSlash(0.42);
  assert.ok(mid.pitchForward > 1.0, `robot strike pitches vertical blade forward (${mid.pitchForward})`);

  const profile = HEROES.robot;
  const { root, nodes, clip } = loadGlbRigClip('RobotExpressive.glb', /^Punch$/i, profile.scale);
  const body = nodes.find(n => n.name === 'Body');
  const palmR = nodes.find(n => n.name === 'Palm2R');
  const weapon = new THREE.Object3D();
  weapon.position.set(...profile.weaponMount.position);
  weapon.rotation.set(...profile.weaponMount.rotation);
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.032, 0);
  weapon.add(tip);
  palmR.add(weapon);

  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const baseQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(...profile.weaponMount.rotation, 'XYZ'));
  let minY = Infinity, maxZ = -Infinity, minX = Infinity, maxX = -Infinity;
  for (let i = 0; i <= 40; i++) {
    const p = i / 40;
    mixer.setTime(p * clip.duration);
    const slash = computeRobotAttackSlash(p);
    body.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), slash.bodyTwist));
    const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slash.pitchForward);
    const qSweep = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.sweepYaw);
    weapon.quaternion.copy(qSweep).multiply(qPitch).multiply(baseQuat);
    root.updateMatrixWorld(true);
    const tp = tip.getWorldPosition(new THREE.Vector3());
    minY = Math.min(minY, tp.y);
    maxZ = Math.max(maxZ, tp.z);
    minX = Math.min(minX, tp.x);
    maxX = Math.max(maxX, tp.x);
  }
  assert.ok(minY >= 0.55, `robot sword tip stays above floor (minY=${minY.toFixed(2)})`);
  assert.ok(maxZ >= 5.5, `robot sword strikes forward (maxZ=${maxZ.toFixed(2)})`);
  assert.ok(minX < -0.5 && maxX > 1.5, `robot sword sweeps across front (x=${minX.toFixed(2)}..${maxX.toFixed(2)})`);
});

test('BasicCharacterController._ApplyHeroAttackMotion handles quadruped & robot slashes and restores mount', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class BasicCharacterController extends[\s\S]*?(?=\nclass BasicCharacterControllerInput)/)[0];
  const Controller = runInNewContext(source + '\nBasicCharacterController;', {
    player_entity: { BasicCharacterController: class {} },
    THREE,
    computeAnimalAttackSlash,
    computeRobotAttackSlash,
    findMovementBlockers: () => [],
    clearShot: () => true,
  });

  const c = Object.create(Controller.prototype);
  const head = new THREE.Bone();
  head.name = 'Head';
  const weapon = new THREE.Object3D();
  weapon.position.set(...HEROES.shiba.weaponMount.position);
  weapon.rotation.set(...HEROES.shiba.weaponMount.rotation);
  head.add(weapon);

  c._heroProfile = HEROES.shiba;
  c._bones = { Head: head };
  c._stateMachine = { _currentState: { Name: 'attack' } };
  c._animations = { attack: { action: { time: 0.7, getClip: () => ({ duration: 1.33 }) } } };
  c.GetComponent = () => ({ _target: weapon, _params: {} });

  c._ApplyHeroAttackMotion();
  assert.equal(c._animalSlashActive, true);
  assert.ok(weapon.position.y > HEROES.shiba.weaponMount.position[1], 'weapon lunges forward during strike');
  assert.ok(Math.abs(head.quaternion.z) > 0.1, 'head turns horizontally into forward slash');

  c._stateMachine._currentState.Name = 'idle';
  c._ApplyHeroAttackMotion();
  assert.equal(c._animalSlashActive, false);
  assert.ok(Math.abs(weapon.position.y - HEROES.shiba.weaponMount.position[1]) < 1e-9);
  assert.ok(Math.abs(weapon.rotation.z - HEROES.shiba.weaponMount.rotation[2]) < 1e-6);

  // Robot forward slash branch & mount restore
  const body = new THREE.Bone();
  body.name = 'Body';
  const palmR = new THREE.Bone();
  palmR.name = 'Palm2R';
  const robotWeapon = new THREE.Object3D();
  robotWeapon.position.set(...HEROES.robot.weaponMount.position);
  robotWeapon.rotation.set(...HEROES.robot.weaponMount.rotation);
  palmR.add(robotWeapon);

  c._heroProfile = HEROES.robot;
  c._bones = { Body: body, Palm2R: palmR };
  c._stateMachine = { _currentState: { Name: 'attack' } };
  c._animations = { attack: { action: { time: 0.36, getClip: () => ({ duration: 0.833 }) } } };
  c.GetComponent = () => ({ _target: robotWeapon, _params: {} });

  c._ApplyHeroAttackMotion();
  assert.equal(c._robotSlashActive, true);
  assert.ok(Math.abs(body.quaternion.y) > 0.05, 'robot Body twists cleanly into slash');
  assert.ok(Math.abs(robotWeapon.rotation.x - HEROES.robot.weaponMount.rotation[0]) > 0.3,
    'robot weapon pitches forward from upright rest pose');

  c._stateMachine._currentState.Name = 'idle';
  c._ApplyHeroAttackMotion();
  assert.equal(c._robotSlashActive, false);
  assert.ok(Math.abs(robotWeapon.rotation.x - HEROES.robot.weaponMount.rotation[0]) < 1e-6);
  assert.ok(Math.abs(robotWeapon.rotation.z - HEROES.robot.weaponMount.rotation[2]) < 1e-6);

  // AttackController respects hero attackTiming when BasicCharacterController is attached
  const atkSource = main.match(/class AttackController extends[\s\S]*?(?=\nclass QuestComponent)/)[0];
  let hitCount = 0;
  const AttackCtrl = runInNewContext(atkSource + '\nAttackController;', {
    attack_controller: { AttackController: class { constructor(p) { this._params = p; this._timeElapsed = 0; this._action = null; } } },
    THREE,
  });
  const atk = new AttackCtrl({ timing: 0.7 });
  atk._parent = { _position: { x: 0, z: 0 }, _rotation: new THREE.Quaternion() };
  atk.GetComponent = name => {
    if (name === 'BasicCharacterController') return { _heroProfile: HEROES.robot, _params: { world: { canWalk: () => true } } };
    if (name === 'SpatialGridController') return { FindNearbyEntities: () => [{ entity: { _position: { x: 0, z: 3 }, GetComponent: () => ({ IsAlive: () => true }), Broadcast: () => hitCount++ } }] };
    if (name === 'HealthComponent') return { _params: { strength: 50 } };
    return null;
  };
  atk._OnAnimAction({ action: 'attack', time: 0.2 });
  assert.equal(hitCount, 0);
  atk._OnAnimAction({ action: 'attack', time: 0.38 });
  assert.equal(hitCount, 1, 'robot punch hits at attackTiming=0.36 instead of 0.70');
});
