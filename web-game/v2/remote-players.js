import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { FBXLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/GLTFLoader.js";
import { SkeletonUtils } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/utils/SkeletonUtils.js";
import { getHeroProfile, selectAnimationClip } from "./heroes.js?v=20261214-mp-coop-1";
import { SPELLS, COMBO_COVERAGE } from "./magic.js?v=20261214-mp-coop-1";
import { MP_EMOTES } from "./multiplayer-client.js?v=20261214-mp-coop-1";

function shortestAngleLerp(current, target, alpha) {
  const diff = ((((target - current) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return current + diff * alpha;
}

function makeNameplateSprite(name, heroBadge = "") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(13, 29, 34, 0.88)";
  ctx.strokeStyle = "#5cf2ff";
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(18, 14, 476, 84, 18);
  } else {
    ctx.rect(18, 14, 476, 84);
  }
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#e8fcff";
  ctx.font = "bold 34px system-ui, sans-serif";
  const label = heroBadge ? `${heroBadge} ${name}` : name;
  ctx.fillText(label.slice(0, 22), 256, 67);

  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    fog: false,
  }));
  sprite.scale.set(8.5, 1.85, 1);
  return sprite;
}

function makeEmoteSprite(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(18, 39, 44, 0.94)";
  ctx.strokeStyle = "#ffd381";
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(24, 12, 464, 72, 20);
  } else {
    ctx.rect(24, 12, 464, 72);
  }
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff4d2";
  ctx.font = "bold 30px system-ui, sans-serif";
  ctx.fillText(text.slice(0, 24), 256, 58);

  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    fog: false,
  }));
  sprite.scale.set(7.5, 1.4, 1);
  return sprite;
}

export class RemotePlayerManager {
  constructor(scene) {
    this.scene = scene;
    this.players = new Map();
    this._heroCache = new Map();
    this._activeEffects = [];
  }

  _loadHeroAsset(heroId) {
    const profile = getHeroProfile(heroId);
    if (profile.format === "procedural") {
      return Promise.resolve({ profile, template: null, rawClips: [] });
    }
    if (this._heroCache.has(profile.id)) {
      return this._heroCache.get(profile.id);
    }

    const promise = (async () => {
      if (profile.format === "glb") {
        const loader = new GLTFLoader();
        const gltf = await new Promise((resolve, reject) => loader.load(profile.model, resolve, undefined, reject));
        const template = gltf.scene || gltf;
        return { profile, template, rawClips: gltf.animations || [] };
      }
      const loader = new FBXLoader();
      loader.setPath(profile.path || "./resources/guard/");
      const load = file => new Promise((resolve, reject) => loader.load(file, resolve, undefined, reject));
      const fbxName = profile.model.split("/").pop();
      const [model, ...animEntries] = await Promise.all([
        load(fbxName),
        ...Object.entries(profile.animations || {}).map(async ([state, file]) => [state, await load(file)]),
      ]);
      const animMap = {};
      for (const [state, anim] of animEntries) {
        if (anim?.animations?.[0]) animMap[state] = anim.animations[0];
      }
      return { profile, template: model, animMap };
    })().catch(error => {
      this._heroCache.delete(profile.id);
      throw error;
    });

    this._heroCache.set(profile.id, promise);
    return promise;
  }

  _instantiateHero(entry, heroId) {
    const token = (entry.loadToken = (entry.loadToken || 0) + 1);
    entry.heroId = getHeroProfile(heroId).id;

    this._loadHeroAsset(entry.heroId)
      .then(asset => {
        if (token !== entry.loadToken || !this.players.has(entry.id)) return;
        this._disposeVisualModel(entry);

        const { profile } = asset;
        let model;
        let mixer;
        const animations = {};

        if (profile.format === "procedural") {
          const built = profile.buildModel(THREE);
          model = built.model;
          mixer = new THREE.AnimationMixer(model);
          for (const [key, patterns] of Object.entries(profile.clips || {})) {
            const clip = selectAnimationClip(built.clips || [], patterns);
            if (clip) animations[key] = mixer.clipAction(clip.clone());
          }
          if (typeof profile.buildDefaultWeapon === "function" && entry.weapon !== "Unarmed") {
            let rightHand = null;
            model.traverse(node => {
              if (node.isBone && (node.name === profile.weaponAnchor || node.userData?.name === profile.weaponAnchor)) {
                rightHand = node;
              }
            });
            if (rightHand) {
              const knife = profile.buildDefaultWeapon(THREE);
              const custom = profile.customWeaponMount || {};
              knife.scale?.setScalar?.(custom.scale ?? 1.0);
              if (custom.position) knife.position?.set?.(...custom.position);
              if (custom.rotation) knife.rotation?.set?.(...custom.rotation);
              rightHand.add(knife);
            }
          }
        } else {
          model = SkeletonUtils.clone(asset.template);
          mixer = new THREE.AnimationMixer(model);
          if (profile.format === "glb") {
            for (const [key, patterns] of Object.entries(profile.clips || {})) {
              const clip = selectAnimationClip(asset.rawClips || [], patterns);
              if (clip) animations[key] = mixer.clipAction(clip.clone());
            }
          } else {
            for (const [key, clip] of Object.entries(asset.animMap || {})) {
              animations[key] = mixer.clipAction(clip.clone());
            }
          }
        }

        model.scale.setScalar(profile.scale);
        model.traverse(node => {
          node.castShadow = true;
          node.receiveShadow = true;
          for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
            if (mat?.map) mat.map.encoding = THREE.sRGBEncoding;
          }
        });

        model.position.set(entry.x, profile.yOffset || 0, entry.z);
        model.rotation.set(0, entry.yaw, 0);
        this.scene.add(model);

        entry.model = model;
        entry.mixer = mixer;
        entry.animations = animations;
        entry.activeAction = animations.idle || Object.values(animations)[0] || null;
        entry.activeState = "idle";
        entry.activeAction?.reset?.().play?.();
      })
      .catch(() => {
        // Ignore model load failures for remote classmates; nameplate still renders.
      });
  }

  _disposeVisualModel(entry) {
    if (entry.mixer) {
      entry.mixer.stopAllAction?.();
      if (entry.model) entry.mixer.uncacheRoot?.(entry.model);
      entry.mixer = null;
    }
    if (entry.model) {
      this.scene.remove(entry.model);
      entry.model.traverse(node => {
        if (node.isMesh) {
          node.geometry?.dispose?.();
          for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
            mat?.dispose?.();
          }
        }
      });
      entry.model = null;
    }
    entry.animations = {};
    entry.activeAction = null;
  }

  _disposeEntry(entry) {
    entry.loadToken = (entry.loadToken || 0) + 1;
    this._disposeVisualModel(entry);
    if (entry.nameplate) {
      this.scene.remove(entry.nameplate);
      entry.nameplate.material?.map?.dispose?.();
      entry.nameplate.material?.dispose?.();
      entry.nameplate = null;
    }
    if (entry.emoteSprite) {
      this.scene.remove(entry.emoteSprite);
      entry.emoteSprite.material?.map?.dispose?.();
      entry.emoteSprite.material?.dispose?.();
      entry.emoteSprite = null;
    }
  }

  addOrUpdatePlayer(data, localPlayerId = null) {
    if (!data?.id || data.id === localPlayerId) return null;
    const id = data.id;
    let entry = this.players.get(id);
    const nextHero = getHeroProfile(data.hero).id;
    const nextName = String(data.name || id).slice(0, 20);

    if (!entry) {
      entry = {
        id,
        name: nextName,
        heroId: nextHero,
        weapon: data.weapon || "Sword",
        shield: data.shield || "Shield_Round",
        x: Number(data.x) || 0,
        z: Number(data.z) || 0,
        yaw: Number(data.yaw) || 0,
        targetX: Number(data.x) || 0,
        targetZ: Number(data.z) || 0,
        targetYaw: Number(data.yaw) || 0,
        targetState: data.state || "idle",
        hp: Number(data.hp) || 100,
        maxHp: Number(data.maxHp) || 100,
        attackRemaining: 0,
        emoteRemaining: 0,
        model: null,
        mixer: null,
        animations: {},
        activeAction: null,
        activeState: "idle",
        nameplate: null,
        emoteSprite: null,
      };
      this.players.set(id, entry);
      const profile = getHeroProfile(nextHero);
      entry.nameplate = makeNameplateSprite(nextName, profile.shortLabel);
      entry.nameplate.position.set(entry.x, 7.6, entry.z);
      this.scene.add(entry.nameplate);
      this._instantiateHero(entry, nextHero);
      return entry;
    }

    if (entry.name !== nextName || entry.heroId !== nextHero) {
      entry.name = nextName;
      if (entry.nameplate) {
        this.scene.remove(entry.nameplate);
        entry.nameplate.material?.map?.dispose?.();
        entry.nameplate.material?.dispose?.();
      }
      const profile = getHeroProfile(nextHero);
      entry.nameplate = makeNameplateSprite(nextName, profile.shortLabel);
      this.scene.add(entry.nameplate);
    }

    if (entry.heroId !== nextHero || entry.weapon !== (data.weapon || entry.weapon)) {
      entry.weapon = data.weapon || entry.weapon;
      this._instantiateHero(entry, nextHero);
    }

    entry.shield = data.shield || entry.shield;
    if (Number.isFinite(Number(data.x))) entry.targetX = Number(data.x);
    if (Number.isFinite(Number(data.z))) entry.targetZ = Number(data.z);
    if (Number.isFinite(Number(data.yaw))) entry.targetYaw = Number(data.yaw);
    if (data.state) entry.targetState = data.state;
    if (Number.isFinite(Number(data.hp))) entry.hp = Number(data.hp);
    if (Number.isFinite(Number(data.maxHp))) entry.maxHp = Number(data.maxHp);
    return entry;
  }

  syncPlayers(playersList = [], localPlayerId = null) {
    const incomingIds = new Set();
    for (const p of playersList) {
      if (!p?.id || p.id === localPlayerId) continue;
      incomingIds.add(p.id);
      this.addOrUpdatePlayer(p, localPlayerId);
    }
    for (const id of [...this.players.keys()]) {
      if (!incomingIds.has(id)) {
        this.removePlayer(id);
      }
    }
  }

  removePlayer(playerId) {
    const entry = this.players.get(playerId);
    if (!entry) return;
    this._disposeEntry(entry);
    this.players.delete(playerId);
  }

  triggerAttack(playerId, yaw = null) {
    const entry = this.players.get(playerId);
    if (!entry) return;
    if (Number.isFinite(Number(yaw))) entry.targetYaw = Number(yaw);
    entry.attackRemaining = 0.6;
  }

  triggerEmote(playerId, emoteId) {
    const entry = this.players.get(playerId);
    if (!entry) return;
    const text = MP_EMOTES[emoteId]?.text || String(emoteId || "");
    if (!text) return;
    if (entry.emoteSprite) {
      this.scene.remove(entry.emoteSprite);
      entry.emoteSprite.material?.map?.dispose?.();
      entry.emoteSprite.material?.dispose?.();
    }
    entry.emoteSprite = makeEmoteSprite(text);
    entry.emoteSprite.position.set(entry.x, 9.8, entry.z);
    entry.emoteRemaining = 3.5;
    this.scene.add(entry.emoteSprite);
  }

  triggerMagic({ spells = [], comboId = null, rumbling = false, origin = { x: 0, z: 0 } } = {}) {
    if (this._activeEffects.length >= 4) {
      const oldest = this._activeEffects.shift();
      this.scene.remove(oldest.mesh);
      oldest.mesh.geometry?.dispose?.();
      oldest.mesh.material?.dispose?.();
    }
    let color = 0x5cf2ff;
    if (rumbling) color = 0xff3b1f;
    else if (comboId && COMBO_COVERAGE?.[comboId]?.color) color = COMBO_COVERAGE[comboId].color;
    else if (spells[0] && SPELLS?.[spells[0]]?.color) color = SPELLS[spells[0]].color;

    const maxScale = spells.length >= 5 ? 24 : spells.length >= 2 ? 12 : 6;
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.4, 28),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(Number(origin?.x) || 0, 0.35, Number(origin?.z) || 0);
    this.scene.add(mesh);
    this._activeEffects.push({ mesh, age: 0, duration: 0.9, maxScale });
  }

  update(dt) {
    const blend = 1 - Math.exp(-12 * Math.max(0, dt));
    for (const entry of this.players.values()) {
      entry.x += (entry.targetX - entry.x) * blend;
      entry.z += (entry.targetZ - entry.z) * blend;
      entry.yaw = shortestAngleLerp(entry.yaw, entry.targetYaw, blend);
      if (entry.attackRemaining > 0) {
        entry.attackRemaining = Math.max(0, entry.attackRemaining - dt);
      }

      if (entry.model) {
        entry.model.position.x = entry.x;
        entry.model.position.z = entry.z;
        entry.model.rotation.y = entry.yaw;

        const desired = entry.attackRemaining > 0 ? "attack" : (entry.targetState || "idle");
        const animKey = entry.animations[desired] ? desired :
          desired === "run" && entry.animations.walk ? "walk" : "idle";
        const nextAction = entry.animations[animKey];
        if (nextAction && nextAction !== entry.activeAction) {
          nextAction.reset();
          if (animKey === "death" || animKey === "attack") {
            nextAction.setLoop(THREE.LoopOnce, 1);
            nextAction.clampWhenFinished = true;
          } else {
            nextAction.setLoop(THREE.LoopRepeat, Infinity);
            nextAction.clampWhenFinished = false;
          }
          nextAction.play();
          entry.activeAction?.crossFadeTo?.(nextAction, 0.16, true);
          entry.activeAction = nextAction;
          entry.activeState = animKey;
        }
        entry.mixer?.update?.(dt);
      }

      if (entry.nameplate) {
        entry.nameplate.position.set(entry.x, 7.6, entry.z);
      }
      if (entry.emoteSprite) {
        entry.emoteRemaining -= dt;
        if (entry.emoteRemaining <= 0) {
          this.scene.remove(entry.emoteSprite);
          entry.emoteSprite.material?.map?.dispose?.();
          entry.emoteSprite.material?.dispose?.();
          entry.emoteSprite = null;
        } else {
          entry.emoteSprite.position.set(entry.x, 9.8, entry.z);
          entry.emoteSprite.material.opacity = Math.min(1, entry.emoteRemaining);
        }
      }
    }

    for (let i = this._activeEffects.length - 1; i >= 0; i -= 1) {
      const fx = this._activeEffects[i];
      fx.age += dt;
      if (fx.age >= fx.duration) {
        this.scene.remove(fx.mesh);
        fx.mesh.geometry?.dispose?.();
        fx.mesh.material?.dispose?.();
        this._activeEffects.splice(i, 1);
      } else {
        const t = fx.age / fx.duration;
        fx.mesh.scale.setScalar(1 + t * fx.maxScale);
        fx.mesh.material.opacity = 0.75 * (1 - t);
      }
    }
  }

  getMinimapPositions() {
    const out = [];
    for (const entry of this.players.values()) {
      out.push({ id: entry.id, x: entry.x, z: entry.z });
    }
    return out;
  }

  clear() {
    for (const entry of this.players.values()) {
      this._disposeEntry(entry);
    }
    this.players.clear();
    for (const fx of this._activeEffects) {
      this.scene.remove(fx.mesh);
      fx.mesh.geometry?.dispose?.();
      fx.mesh.material?.dispose?.();
    }
    this._activeEffects.length = 0;
  }
}
