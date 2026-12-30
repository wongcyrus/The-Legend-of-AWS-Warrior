import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { FBXLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/GLTFLoader.js";
import { SkeletonUtils } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/utils/SkeletonUtils.js";
import {
  getHeroProfile,
  selectAnimationClip,
  computeAnimalAttackSlash,
  computeRobotAttackSlash,
} from "./heroes.js?v=20261217-mp-sync-32";
import {
  SPELLS,
  COMBO_ARTS,
  COMBO_COVERAGE,
  FULL_RELEASE_RANGE,
} from "./magic.js?v=20261229-150";
import { WEAPONS, FINISHES } from "./adventure.js?v=20261217-mp-sync-32";
import { SHIELDS } from "./shields.js?v=20261217-mp-sync-32";
import { MagicEffects } from "./magic-effects.js?v=20261229-150";
import { MP_EMOTES } from "./multiplayer-client.js?v=20261229-150";
import { applyHeroColorTint } from "./character-setup.js?v=20261229-132";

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

function disposeObjectSubtree(root, { disposeGeometry = true, disposeMaterial = true } = {}) {
  if (!root || (!disposeGeometry && !disposeMaterial)) return;
  root.traverse?.(node => {
    if (node.isMesh) {
      if (disposeGeometry) {
        node.geometry?.dispose?.();
      }
      if (disposeMaterial) {
        for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
          mat?.dispose?.();
        }
      }
    }
  });
}

function cloneEquipmentMesh(template) {
  const mesh = template?.clone?.(true) || template;
  mesh?.traverse?.(node => {
    if (!node.isMesh || !node.material) return;
    if (Array.isArray(node.material)) {
      node.material = node.material.map(m => (m?.clone ? m.clone() : m));
    } else if (node.material?.clone) {
      node.material = node.material.clone();
    }
  });
  return mesh;
}

export class RemotePlayerManager {
  constructor(
    scene,
    {
      low = () => false,
      cpuSkinning = () => false,
      fbxLoaderFactory = null,
      maxVisiblePeers = null,
      cullDistance = 95,
      onImpact = null,
      meleeVfx = null,
      domainExpansion = null,
    } = {},
  ) {
    this.scene = scene;
    this.players = new Map();
    this._heroCache = new Map();
    this._equipmentCache = new Map();
    this._pendingWaves = [];
    this._fbxLoaderFactory = fbxLoaderFactory;
    this._low = typeof low === "function" ? low : () => Boolean(low);
    this._onImpact = typeof onImpact === "function" ? onImpact : null;
    this._meleeVfx = meleeVfx || null;
    this._domainExpansion = domainExpansion || null;
    this._maxVisiblePeers = Number.isFinite(Number(maxVisiblePeers)) && Number(maxVisiblePeers) > 0
      ? Number(maxVisiblePeers)
      : null;
    this._cullDistance = Number.isFinite(Number(cullDistance)) && Number(cullDistance) > 0
      ? Number(cullDistance)
      : 95;
    this.visiblePeerCount = 0;
    this.loadedModelCount = 0;
    this.magicEffects = new MagicEffects(scene, { low, cpuSkinning, maxActive: 80, domainExpansion: this._domainExpansion });
  }

  _countLoadedOrLoadingModels() {
    let count = 0;
    for (const e of this.players.values()) {
      if (e.model || e._loadingModel) count += 1;
    }
    return count;
  }

  _ensureNameplate(entry) {
    if (entry.nameplate) return entry.nameplate;
    const profile = getHeroProfile(entry.heroId);
    entry.nameplate = makeNameplateSprite(entry.name, profile.shortLabel);
    entry.nameplate.position.set(entry.x, (entry.y || 0) + 7.6, entry.z);
    this.scene.add(entry.nameplate);
    return entry.nameplate;
  }

  _disposeNameplate(entry) {
    if (!entry.nameplate) return;
    this.scene.remove(entry.nameplate);
    entry.nameplate.material?.map?.dispose?.();
    entry.nameplate.material?.dispose?.();
    entry.nameplate = null;
  }

  _disposeEntryVisuals(entry) {
    entry.loadToken = (entry.loadToken || 0) + 1;
    entry._loadingModel = false;
    this._disposeVisualModel(entry);
    this._disposeNameplate(entry);
  }

  _characterAdapter(playerId) {
    const self = this;
    return {
      get _target() {
        return self.players.get(playerId)?.model || null;
      },
      get _animations() {
        return self.players.get(playerId)?.clipMap || {};
      },
    };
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

  _loadEquipmentAsset(itemName) {
    if (this._equipmentCache.has(itemName)) {
      return this._equipmentCache.get(itemName);
    }
    const promise = new Promise((resolve, reject) => {
      const loader = typeof this._fbxLoaderFactory === "function"
        ? this._fbxLoaderFactory()
        : new FBXLoader(new THREE.LoadingManager());
      loader.setPath?.("./resources/weapons/FBX/");
      loader.load(
        `${itemName}.fbx`,
        model => resolve(model),
        undefined,
        err => reject(err || new Error(`Failed loading ${itemName}.fbx`)),
      );
    }).catch(error => {
      this._equipmentCache.delete(itemName);
      throw error;
    });
    this._equipmentCache.set(itemName, promise);
    return promise;
  }

  _applyFinish(mesh, finishId) {
    const color = Object.hasOwn(FINISHES, finishId) ? FINISHES[finishId].color : null;
    mesh?.traverse?.(object => {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!material?.color) continue;
        material.userData ||= {};
        if (!material.userData.originalColor || typeof material.userData.originalColor.r !== "number") {
          material.userData.originalColor = {
            r: Number.isFinite(material.color.r) ? material.color.r : 1,
            g: Number.isFinite(material.color.g) ? material.color.g : 1,
            b: Number.isFinite(material.color.b) ? material.color.b : 1,
          };
        }
        const orig = material.userData.originalColor;
        if (color === null) material.color.setRGB(orig.r, orig.g, orig.b);
        else material.color.setHex(color);
      }
    });
  }

  _applyEquipmentTransform(mesh, bone, modelRoot, profile, { isShield = false, isCustomWeapon = false } = {}) {
    if (!mesh) return;
    const baseScale = 0.25;
    if (profile?.format === "glb" || profile?.format === "procedural") {
      if (isCustomWeapon && profile.customWeaponMount) {
        const custom = profile.customWeaponMount;
        mesh.scale?.setScalar?.(custom.scale ?? 1.0);
        if (custom.position) mesh.position?.set?.(...custom.position);
        if (custom.rotation) mesh.rotation?.set?.(...custom.rotation);
        return;
      }
      modelRoot?.updateMatrixWorld?.(true);
      bone?.updateWorldMatrix?.(true, false);
      const fallbackScale = profile.format === "glb" ? 135 : 1;
      const worldScale = bone?.getWorldScale
        ? Math.max(...bone.getWorldScale(new THREE.Vector3()).toArray(), 1e-6)
        : fallbackScale;
      const mount = isShield ? profile.shieldMount : profile.weaponMount;
      const localScale = (baseScale * 0.035 * (mount?.scaleMultiplier ?? 1)) / worldScale;
      mesh.scale?.setScalar?.(localScale);
      if (mount?.position) mesh.position?.set?.(...mount.position);
      if (mount?.rotation) mesh.rotation?.set?.(...mount.rotation);
      return;
    }
    mesh.scale?.setScalar?.(baseScale);
    mesh.position?.set?.(0, 0, 0);
    if (isShield) {
      mesh.rotation?.set?.(Math.PI / 2, 0, Math.PI / 2);
    } else {
      mesh.rotation?.set?.(0, 0, 0);
      mesh.rotateY?.(Math.PI);
      mesh.rotateX?.(-Math.PI / 3);
      mesh.rotateY?.(-1);
    }
  }

  _disposeEquipmentSlot(entry, slot) {
    const tokenKey = `${slot}Token`;
    const meshKey = `${slot}Mesh`;
    const mountedKey = `${slot}MountedKey`;
    const pendingKey = `${slot}PendingKey`;
    entry[tokenKey] = (entry[tokenKey] || 0) + 1;
    entry[pendingKey] = "";
    const mesh = entry[meshKey];
    if (mesh) {
      mesh.parent?.remove?.(mesh);
      const ownGeometry = slot === "weapon" && Boolean(entry.isCustomWeapon);
      disposeObjectSubtree(mesh, { disposeGeometry: ownGeometry, disposeMaterial: true });
      entry[meshKey] = null;
    }
    entry[mountedKey] = "";
    if (slot === "weapon") {
      entry.isCustomWeapon = false;
      entry._animalSlashActive = false;
      entry._robotSlashActive = false;
    } else if (slot === "shield") {
      entry.shieldNormal = null;
      entry._shieldGuardActive = false;
    }
  }

  _mountEquipmentSlot(entry, slot, itemName, profile, anchorBoneName, isValid, isCustomFn) {
    const meshKey = `${slot}Mesh`;
    const mountedKey = `${slot}MountedKey`;
    const pendingKey = `${slot}PendingKey`;
    const tokenKey = `${slot}Token`;
    const isShield = slot === "shield";

    if (!entry.model || !entry.bones) return;
    if (!isValid) {
      this._disposeEquipmentSlot(entry, slot);
      return;
    }

    const bone = entry.bones[anchorBoneName]
      || (isShield ? entry.bones.LeftHand : entry.bones.RightHandIndex1)
      || null;
    if (!bone) {
      this._disposeEquipmentSlot(entry, slot);
      return;
    }

    const desiredKey = `${entry.heroId}|${itemName}`;
    if (entry[mountedKey] === desiredKey && entry[meshKey]) {
      entry[pendingKey] = "";
      if (entry[meshKey].parent !== bone) {
        entry[meshKey].parent?.remove?.(entry[meshKey]);
        this._applyEquipmentTransform(entry[meshKey], bone, entry.model, profile, {
          isShield,
          isCustomWeapon: !isShield && Boolean(entry.isCustomWeapon),
        });
        bone.add(entry[meshKey]);
      }
      this._applyFinish(entry[meshKey], entry.finish);
      return;
    }
    if (entry[pendingKey] === desiredKey) {
      return;
    }

    this._disposeEquipmentSlot(entry, slot);
    const token = (entry[tokenKey] = (entry[tokenKey] || 0) + 1);
    entry[pendingKey] = desiredKey;

    if (!isShield && isCustomFn()) {
      entry[pendingKey] = "";
      const customMesh = profile.buildDefaultWeapon(THREE);
      customMesh.traverse?.(obj => {
        obj.castShadow = false;
        obj.receiveShadow = true;
      });
      entry.isCustomWeapon = true;
      this._applyEquipmentTransform(customMesh, bone, entry.model, profile, {
        isShield: false,
        isCustomWeapon: true,
      });
      this._applyFinish(customMesh, entry.finish);
      bone.add(customMesh);
      entry[meshKey] = customMesh;
      entry[mountedKey] = desiredKey;
      return;
    }

    this._loadEquipmentAsset(itemName)
      .then(template => {
        if (token !== entry[tokenKey] || !this.players.has(entry.id) || !entry.model) return;
        entry[pendingKey] = "";
        const targetBone = entry.bones?.[anchorBoneName]
          || (isShield ? entry.bones?.LeftHand : entry.bones?.RightHandIndex1)
          || null;
        if (!targetBone) return;
        const mesh = cloneEquipmentMesh(template);
        mesh.traverse?.(obj => {
          obj.castShadow = false;
          obj.receiveShadow = true;
        });
        if (isShield) {
          let normal = { x: 0, y: 0, z: 1 };
          if (typeof THREE?.Box3 === "function" && typeof THREE?.Vector3 === "function") {
            try {
              const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());
              if (size) {
                normal = size.x < size.y && size.x < size.z
                  ? { x: 1, y: 0, z: 0 }
                  : size.y < size.z
                    ? { x: 0, y: 1, z: 0 }
                    : { x: 0, y: 0, z: 1 };
              }
            } catch {
              normal = { x: 0, y: 0, z: 1 };
            }
          }
          entry.shieldNormal = normal;
        } else {
          entry.isCustomWeapon = false;
        }
        this._applyEquipmentTransform(mesh, targetBone, entry.model, profile, {
          isShield,
          isCustomWeapon: false,
        });
        this._applyFinish(mesh, entry.finish);
        targetBone.add(mesh);
        entry[meshKey] = mesh;
        entry[mountedKey] = desiredKey;
      })
      .catch(() => {
        if (token === entry[tokenKey]) entry[pendingKey] = "";
      });
  }

  _syncEquipment(entry) {
    if (!entry?.model || !entry?.bones) return;
    const profile = getHeroProfile(entry.heroId);
    const weaponValid = Boolean(entry.weapon && entry.weapon !== "Unarmed" && Object.hasOwn(WEAPONS, entry.weapon));
    const shieldValid = Boolean(entry.shield && entry.shield !== "None" && Object.hasOwn(SHIELDS, entry.shield));
    this._mountEquipmentSlot(
      entry,
      "weapon",
      entry.weapon,
      profile,
      profile.weaponAnchor || "RightHandIndex1",
      weaponValid,
      () => entry.weapon === "Sword" && typeof profile.buildDefaultWeapon === "function",
    );
    this._mountEquipmentSlot(
      entry,
      "shield",
      entry.shield,
      profile,
      profile.shieldAnchor || "LeftHand",
      shieldValid,
      () => false,
    );
  }

  _applySlashMotion(entry, profile) {
    const weapon = entry.weaponMesh;
    const head = entry.bones?.Head;
    const palm = entry.bones?.[profile?.weaponAnchor || "Palm2R"];
    const action = entry.animations?.attack;
    const duration = action?.getClip?.()?.duration || 0;
    const restoreWeapon = anchorBone => {
      if (weapon && !entry.isCustomWeapon && weapon.parent === anchorBone && profile?.weaponMount) {
        if (profile.weaponMount.position) weapon.position?.set?.(...profile.weaponMount.position);
        if (profile.weaponMount.rotation) weapon.rotation?.set?.(...profile.weaponMount.rotation);
      }
    };

    if (profile?.animalAttackSlash && entry.activeState === "attack" && action && duration > 0 &&
        typeof computeAnimalAttackSlash === "function" &&
        typeof THREE?.Quaternion === "function" && typeof THREE?.Vector3 === "function") {
      const slash = computeAnimalAttackSlash(action.time / duration);
      if (head?.quaternion?.multiply) {
        const qHeadYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.headYaw);
        const qHeadPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slash.headPitch);
        head.quaternion.multiply(qHeadYaw).multiply(qHeadPitch);
      }
      if (weapon && !entry.isCustomWeapon && weapon.parent === head && profile.weaponMount &&
          weapon.quaternion?.copy && typeof THREE?.Euler === "function") {
        const basePos = profile.weaponMount.position || [0, 0, 0];
        const baseRot = profile.weaponMount.rotation || [0, 0, 0];
        const baseQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(baseRot[0], baseRot[1], baseRot[2], "XYZ"),
        );
        const qWeaponYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.weaponYaw);
        const qWeaponPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slash.weaponPitch);
        weapon.quaternion.copy(qWeaponYaw).multiply(qWeaponPitch).multiply(baseQuat);
        weapon.position?.set?.(basePos[0], basePos[1] + slash.weaponLunge, basePos[2]);
        entry._animalSlashActive = true;
      }
      return;
    }

    if (profile?.robotAttackSlash && entry.activeState === "attack" && action && duration > 0 &&
        typeof computeRobotAttackSlash === "function" &&
        typeof THREE?.Quaternion === "function" && typeof THREE?.Vector3 === "function") {
      const slash = computeRobotAttackSlash(action.time / duration);
      const body = entry.bones?.Body;
      if (body?.quaternion?.multiply && slash.bodyTwist) {
        const qBodyTwist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), slash.bodyTwist);
        body.quaternion.multiply(qBodyTwist);
      }
      if (weapon && !entry.isCustomWeapon && weapon.parent === palm && profile.weaponMount &&
          weapon.quaternion?.copy && typeof THREE?.Euler === "function") {
        const baseRot = profile.weaponMount.rotation || [0, 0, 0];
        const baseQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(baseRot[0], baseRot[1], baseRot[2], "XYZ"),
        );
        const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slash.pitchForward);
        const qSweep = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.sweepYaw);
        weapon.quaternion.copy(qSweep).multiply(qPitch).multiply(baseQuat);
        entry._robotSlashActive = true;
      }
      return;
    }

    if (entry._animalSlashActive) {
      entry._animalSlashActive = false;
      restoreWeapon(head);
    }
    if (entry._robotSlashActive) {
      entry._robotSlashActive = false;
      restoreWeapon(palm);
    }
  }

  _applyShieldGuard(entry, profile) {
    const shieldMesh = entry.shieldMesh;
    if (!shieldMesh) return;
    const hand = shieldMesh.parent;
    if (entry.targetState === "block" && hand && entry.model) {
      const dist = profile?.guardDistance ?? 1.4;
      const side = profile?.guardSideOffset ?? 0.6;
      const guardY = profile?.guardY ?? 3;
      const fx = Math.sin(entry.yaw);
      const fz = Math.cos(entry.yaw);
      const px = entry.x + fx * dist + fz * side;
      const py = (entry.y || 0) + guardY;
      const pz = entry.z + fz * dist - fx * side;
      entry.model.updateMatrixWorld?.(true);
      hand.updateWorldMatrix?.(true, false);
      if (typeof THREE?.Vector3 === "function" && typeof hand.worldToLocal === "function") {
        shieldMesh.position?.copy?.(hand.worldToLocal(new THREE.Vector3(px, py, pz)));
      }
      if (typeof hand.getWorldQuaternion === "function" &&
          typeof THREE?.Quaternion === "function" && typeof THREE?.Vector3 === "function") {
        const parentQuat = new THREE.Quaternion();
        hand.getWorldQuaternion(parentQuat);
        const normal = entry.shieldNormal
          ? new THREE.Vector3(entry.shieldNormal.x, entry.shieldNormal.y, entry.shieldNormal.z)
          : new THREE.Vector3(0, 0, 1);
        const forward = new THREE.Vector3(fx, 0, fz);
        const targetQuat = new THREE.Quaternion().setFromUnitVectors(normal, forward);
        shieldMesh.quaternion?.copy?.(parentQuat.inverse().multiply(targetQuat));
      }
      entry._shieldGuardActive = true;
      return;
    }
    if (entry._shieldGuardActive) {
      entry._shieldGuardActive = false;
      if ((profile?.format === "glb" || profile?.format === "procedural") && profile?.shieldMount) {
        if (profile.shieldMount.position) shieldMesh.position?.set?.(...profile.shieldMount.position);
        if (profile.shieldMount.rotation) shieldMesh.rotation?.set?.(...profile.shieldMount.rotation);
      } else {
        shieldMesh.position?.set?.(0, 0, 0);
        shieldMesh.rotation?.set?.(Math.PI / 2, 0, Math.PI / 2);
      }
    }
  }

  _instantiateHero(entry, heroId) {
    const token = (entry.loadToken = (entry.loadToken || 0) + 1);
    entry.heroId = getHeroProfile(heroId).id;
    entry._loadingModel = true;

    this._loadHeroAsset(entry.heroId)
      .then(asset => {
        if (token !== entry.loadToken || !this.players.has(entry.id)) {
          if (token === entry.loadToken) entry._loadingModel = false;
          return;
        }
        entry._loadingModel = false;
        this._disposeVisualModel(entry);

        const { profile } = asset;
        let model;
        let mixer;
        const animations = {};
        const clipMap = {};

        if (profile.format === "procedural") {
          const built = profile.buildModel(THREE);
          model = built.model;
          mixer = new THREE.AnimationMixer(model);
          for (const [key, patterns] of Object.entries(profile.clips || {})) {
            const clip = selectAnimationClip(built.clips || [], patterns);
            if (clip) {
              const clonedClip = clip.clone();
              animations[key] = mixer.clipAction(clonedClip);
              clipMap[key] = { clip: clonedClip };
            }
          }
        } else {
          model = SkeletonUtils.clone(asset.template);
          mixer = new THREE.AnimationMixer(model);
          if (profile.format === "glb") {
            for (const [key, patterns] of Object.entries(profile.clips || {})) {
              const clip = selectAnimationClip(asset.rawClips || [], patterns);
              if (clip) {
                const clonedClip = clip.clone();
                animations[key] = mixer.clipAction(clonedClip);
                clipMap[key] = { clip: clonedClip };
              }
            }
          } else {
            for (const [key, clip] of Object.entries(asset.animMap || {})) {
              const clonedClip = clip.clone();
              animations[key] = mixer.clipAction(clonedClip);
              clipMap[key] = { clip: clonedClip };
            }
          }
        }

        const bones = {};
        const registerBone = bone => {
          if (!bone) return;
          if (bone.name) bones[bone.name] = bone;
          if (bone.userData?.name) bones[bone.userData.name] = bone;
        };

        model.scale.setScalar(profile.scale);
        model.traverse(node => {
          node.castShadow = false;
          node.receiveShadow = true;
          if (node.isBone) registerBone(node);
          if (node.isSkinnedMesh && node.skeleton?.bones) {
            for (const bone of node.skeleton.bones) registerBone(bone);
          }
          for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
            if (mat?.map) mat.map.encoding = THREE.sRGBEncoding;
          }
        });

        model.position.set(entry.x, (entry.y || 0) + (profile.yOffset || 0), entry.z);
        model.rotation.set(0, entry.yaw, 0);
        model.visible = !entry._culled;
        this.scene.add(model);
        model.updateMatrixWorld?.(true);

        entry.model = model;
        entry.ownsModelResources = profile.format === "procedural";
        entry.bones = bones;
        entry.clipMap = clipMap;
        entry.mixer = mixer;
        entry.animations = animations;
        entry.activeAction = animations.idle || Object.values(animations)[0] || null;
        entry.activeState = "idle";
        entry.activeAction?.reset?.().play?.();
        if (typeof applyHeroColorTint === "function") applyHeroColorTint(model, entry.heroColor || null);
        this._syncEquipment(entry);
      })
      .catch(() => {
        if (token === entry.loadToken) entry._loadingModel = false;
        // Ignore model load failures for remote classmates; nameplate still renders.
      });
  }

  _disposeVisualModel(entry) {
    this._disposeEquipmentSlot(entry, "weapon");
    this._disposeEquipmentSlot(entry, "shield");
    if (entry.mixer) {
      entry.mixer.stopAllAction?.();
      if (entry.model) entry.mixer.uncacheRoot?.(entry.model);
      entry.mixer = null;
    }
    if (entry.model) {
      this.scene.remove(entry.model);
      if (entry.ownsModelResources) {
        disposeObjectSubtree(entry.model, { disposeGeometry: true, disposeMaterial: true });
      }
      entry.model = null;
    }
    entry.ownsModelResources = false;
    entry.bones = null;
    entry.clipMap = {};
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
    const nextWeapon = data.weapon || "Sword";
    const nextShield = data.shield || "Shield_Round";
    const nextFinish = Object.hasOwn(FINISHES, data.finish) ? data.finish : "plain";
    const nextColor = typeof data.heroColor === "string" && /^#[0-9a-fA-F]{6}$/.test(data.heroColor)
      ? data.heroColor.toLowerCase()
      : null;

    if (!entry) {
      entry = {
        id,
        name: nextName,
        heroId: nextHero,
        heroColor: nextColor,
        weapon: nextWeapon,
        shield: nextShield,
        finish: nextFinish,
        x: Number(data.x) || 0,
        y: Number(data.y) || 0,
        z: Number(data.z) || 0,
        yaw: Number(data.yaw) || 0,
        targetX: Number(data.x) || 0,
        targetY: Number(data.y) || 0,
        targetZ: Number(data.z) || 0,
        targetYaw: Number(data.yaw) || 0,
        targetState: data.state || "idle",
        hp: Number(data.hp) || 100,
        maxHp: Number(data.maxHp) || 100,
        attackRemaining: 0,
        emoteRemaining: 0,
        model: null,
        bones: null,
        clipMap: {},
        weaponMesh: null,
        shieldMesh: null,
        weaponMountedKey: "",
        shieldMountedKey: "",
        weaponPendingKey: "",
        shieldPendingKey: "",
        weaponToken: 0,
        shieldToken: 0,
        isCustomWeapon: false,
        ownsModelResources: false,
        shieldNormal: null,
        _animalSlashActive: false,
        _robotSlashActive: false,
        _shieldGuardActive: false,
        mixer: null,
        animations: {},
        activeAction: null,
        activeState: "idle",
        nameplate: null,
        emoteSprite: null,
        _loadingModel: false,
        _culled: false,
      };
      this.players.set(id, entry);
      const maxVisible = this._maxVisiblePeers ?? (this._low() ? 12 : 20);
      if (this._countLoadedOrLoadingModels() < maxVisible) {
        this._ensureNameplate(entry);
        this._instantiateHero(entry, nextHero);
      } else {
        entry._culled = true;
      }
      return entry;
    }

    const metaChanged = entry.name !== nextName || entry.heroId !== nextHero;
    if (metaChanged) {
      entry.name = nextName;
      if (entry.nameplate) {
        this._disposeNameplate(entry);
        this._ensureNameplate(entry);
      }
    }

    const equipChanged = entry.weapon !== nextWeapon || entry.shield !== nextShield || entry.finish !== nextFinish;
    entry.weapon = nextWeapon;
    entry.shield = nextShield;
    entry.finish = nextFinish;

    const colorChanged = entry.heroColor !== nextColor;
    entry.heroColor = nextColor;
    if (entry.heroId !== nextHero) {
      if (entry.model || entry._loadingModel) {
        this._instantiateHero(entry, nextHero);
      } else {
        entry.heroId = nextHero;
      }
    } else {
      if (colorChanged && entry.model && typeof applyHeroColorTint === "function") {
        applyHeroColorTint(entry.model, nextColor);
      }
      if (equipChanged && entry.model) {
        this._syncEquipment(entry);
      }
    }

    if (Number.isFinite(Number(data.x))) entry.targetX = Number(data.x);
    if (data.y !== undefined && data.y !== null && Number.isFinite(Number(data.y))) entry.targetY = Number(data.y);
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

  triggerAttack(playerId, yaw = null, weapon = null) {
    const entry = this.players.get(playerId);
    if (!entry) return;
    if (Number.isFinite(Number(yaw))) entry.targetYaw = Number(yaw);
    entry.attackRemaining = 0.6;
    if (this._meleeVfx?.spawnSwing && entry.visible !== false) {
      const profile = getHeroProfile(entry.heroId);
      const weaponName = weapon || entry.weapon || "Sword";
      this._meleeVfx.spawnSwing({
        actorId: `remote:${playerId}`,
        x: entry.x,
        y: entry.y || 0,
        z: entry.z,
        yaw: Number.isFinite(Number(yaw)) ? Number(yaw) : entry.yaw,
        heightOffset: profile?.guardY ?? 2.0,
        weapon: weaponName,
        weaponMeta: WEAPONS[weaponName] || null,
        finish: entry.finish || "plain",
      });
    }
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
    entry.emoteSprite.position.set(entry.x, (entry.y || 0) + 9.8, entry.z);
    entry.emoteRemaining = 3.5;
    this.scene.add(entry.emoteSprite);
  }

  triggerMagic({
    playerId = null,
    spells = [],
    comboId = null,
    rumbling = false,
    level = 1,
    origin = { x: 0, z: 0 },
    yaw = 0,
    dy = 0,
  } = {}) {
    const entry = playerId ? this.players.get(playerId) : null;
    const ox = Number.isFinite(Number(origin?.x)) ? Number(origin.x) : (entry?.x ?? 0);
    const oy = origin?.y !== undefined && origin?.y !== null && Number.isFinite(Number(origin.y))
      ? Number(origin.y)
      : (entry?.y ?? 0);
    const oz = Number.isFinite(Number(origin?.z)) ? Number(origin.z) : (entry?.z ?? 0);
    const facingYaw = Number.isFinite(Number(yaw)) ? Number(yaw) : (entry?.yaw ?? 0);
    const aimDy = Number.isFinite(Number(dy)) ? Math.max(-0.92, Math.min(0.92, Number(dy))) : 0;
    if (entry) {
      if (Number.isFinite(Number(yaw))) entry.targetYaw = facingYaw;
      entry.attackRemaining = Math.max(entry.attackRemaining, 0.45);
    }

    const horizCos = Math.sqrt(Math.max(0.04, 1 - aimDy * aimDy));
    const forward = { x: Math.sin(facingYaw) * horizCos, y: aimDy, z: Math.cos(facingYaw) * horizCos };
    const ownerId = playerId || "remote";
    const character = playerId ? this._characterAdapter(playerId) : null;
    const safeLevel = Math.max(1, Math.min(3, Math.round(Number(level) || 1)));
    const ids = Array.isArray(spells) ? spells : [];

    // 5-Art Ultimate: Global Deployment or Hyperscale Rumbling
    if (ids.length >= 5) {
      const release = { x: ox, y: oy, z: oz, age: 0, strikes: 0, heading: facingYaw };
      this.magicEffects.spawn(
        "release-boundary",
        release,
        {
          range: FULL_RELEASE_RANGE,
          duration: 6,
          color: SPELLS.storm.color,
          ownerId,
          rumbling: Boolean(rumbling),
        },
        1,
      );
      if (rumbling) {
        this.magicEffects.spawnRumblingFormation(release, forward, { ownerId, character });
      } else {
        this.magicEffects.spawnAvatarFormation(release, forward, { ownerId, character });
      }
      this._pendingWaves.push({
        age: 0,
        x: ox,
        y: oy,
        z: oz,
        heading: facingYaw,
        ownerId,
        fired: 0,
        activeWaves: [],
      });
      return;
    }

    // 2/3/4-Art Awakening Combo
    if (comboId && Object.hasOwn(COMBO_COVERAGE, comboId)) {
      const spec = COMBO_COVERAGE[comboId];
      const comboDef = COMBO_ARTS.find(c => c.id === comboId);
      const color = comboDef?.color || SPELLS[ids[0]]?.color || 0x5cf2ff;
      const center = spec.offset
        ? { x: ox + forward.x * spec.offset, y: oy, z: oz + forward.z * spec.offset }
        : { x: ox, y: oy, z: oz };
      this.magicEffects.spawn("cast", { x: ox, y: oy, z: oz }, { color, ownerId }, safeLevel);
      this.magicEffects.spawn(
        comboId,
        center,
        {
          ...(spec.shape === "corridor" ? { dx: forward.x, dy: forward.y, dz: forward.z, halfWidth: spec.halfWidth } : {}),
          range: spec.range,
          duration: spec.duration,
          color,
          ownerId,
          character,
        },
        safeLevel,
      );
      if (this._onImpact) {
        const dPower = spec.destructionLevel ?? 2;
        if (spec.shape === "corridor") {
          this._onImpact({
            shape: "corridor",
            origin: center,
            forward,
            range: spec.range,
            halfWidth: spec.halfWidth,
            power: dPower,
            spell: comboId,
            ownerId,
          });
        } else {
          this._onImpact({
            shape: "circle",
            x: center.x,
            y: center.y,
            z: center.z,
            radius: spec.range,
            power: dPower,
            spell: comboId,
            ownerId,
          });
        }
      }
      return;
    }

    // Single Base Spell
    const spellId = Object.hasOwn(SPELLS, ids[0]) ? ids[0] : "lightning";
    const spell = SPELLS[spellId];
    this.magicEffects.spawn("cast", { x: ox, y: oy, z: oz }, { color: spell.color, ownerId }, safeLevel);

    if (spellId === "lightning") {
      this.magicEffects.spawn(
        "lightning",
        { x: ox, y: oy, z: oz },
        {
          x: ox + forward.x * spell.range,
          y: oy,
          z: oz + forward.z * spell.range,
          color: spell.color,
          ownerId,
        },
        safeLevel,
      );
      this._onImpact?.({
        shape: "circle",
        x: ox + forward.x * spell.range,
        y: oy,
        z: oz + forward.z * spell.range,
        radius: 4,
        spell: "lightning",
        ownerId,
      });
    } else if (spellId === "fireball") {
      for (const side of [-3, 3]) {
        const cloneOrigin = {
          x: ox + forward.z * side,
          y: oy,
          z: oz - forward.x * side,
          dx: forward.x,
          dz: forward.z,
        };
        this.magicEffects.spawn("clone", cloneOrigin, { duration: 3.2, ownerId, character }, 1);
      }
      this.magicEffects.spawn(
        "seal",
        { x: ox + forward.x * 6, y: oy, z: oz + forward.z * 6 },
        { range: Math.min(18, spell.range), color: spell.color, ownerId },
        safeLevel,
      );
      this._onImpact?.({
        shape: "circle",
        x: ox + forward.x * 6,
        y: oy,
        z: oz + forward.z * 6,
        radius: Math.min(18, spell.range),
        spell: "fireball",
        ownerId,
      });
    } else if (spellId === "frost") {
      this.magicEffects.spawn(
        "domain",
        { x: ox, y: oy, z: oz },
        { range: spell.range, duration: 6, color: spell.color, ownerId },
        1,
      );
      this._onImpact?.({
        shape: "circle",
        x: ox,
        y: oy,
        z: oz,
        radius: spell.range,
        spell: "frost",
        ownerId,
      });
    } else if (spellId === "storm") {
      this.magicEffects.spawn(
        "ward",
        { x: ox, y: oy, z: oz },
        { range: spell.range, duration: 8, color: spell.color, ownerId },
        1,
      );
    } else if (spellId === "shockwave") {
      this.magicEffects.spawn(
        "anchor",
        { x: ox, y: oy, z: oz },
        { range: 3, duration: 13, color: spell.color, ownerId },
        1,
      );
      this.magicEffects.spawn(
        "recall",
        { x: ox, y: oy, z: oz },
        { range: 6, color: spell.color, ownerId },
        1,
      );
    }
  }

  update(dt, viewerPos = null) {
    const safeDt = Math.max(0, Number(dt) || 0);
    const blend = 1 - Math.exp(-12 * safeDt);
    const blendY = 1 - Math.exp(-16 * safeDt);
    const maxVisible = this._maxVisiblePeers ?? (this._low() ? 12 : 20);
    const cullDistSq = this._cullDistance * this._cullDistance;
    const nameplateDistSq = 75 * 75;
    const hasViewer = viewerPos && Number.isFinite(Number(viewerPos.x)) && Number.isFinite(Number(viewerPos.z));
    const vx = hasViewer ? Number(viewerPos.x) : 0;
    const vz = hasViewer ? Number(viewerPos.z) : 0;

    // 1. Update positions and compute visibility priority for all peers so
    //    minimap dots and pop-in positions remain accurate even when culled.
    const ranked = [];
    for (const entry of this.players.values()) {
      entry.x += (entry.targetX - entry.x) * blend;
      entry.z += (entry.targetZ - entry.z) * blend;
      const curY = Number(entry.y) || 0;
      const tgtY = Number(entry.targetY) || 0;
      if (Math.abs(tgtY - curY) > 15) {
        entry.y = tgtY;
      } else {
        entry.y = curY + (tgtY - curY) * blendY;
      }
      entry.yaw = shortestAngleLerp(entry.yaw, entry.targetYaw, blend);
      if (entry.attackRemaining > 0) {
        entry.attackRemaining = Math.max(0, entry.attackRemaining - safeDt);
      }
      const dx = hasViewer ? entry.x - vx : 0;
      const dz = hasViewer ? entry.z - vz : 0;
      const distSq = hasViewer ? (dx * dx + dz * dz) : 0;
      // Slightly prioritize actively attacking peers within range
      const score = entry.attackRemaining > 0 ? distSq * 0.5 : distSq;
      ranked.push({ entry, distSq, score });
    }

    if (ranked.length > maxVisible) {
      ranked.sort((a, b) => a.score - b.score);
    }

    let visibleCount = 0;
    const maxLoadedModels = maxVisible + 6;
    for (let idx = 0; idx < ranked.length; idx += 1) {
      const { entry, distSq } = ranked[idx];
      const withinBudget = idx < maxVisible;
      const withinRange = !hasViewer || distSq <= cullDistSq;
      const isVisible = withinBudget && withinRange;
      entry._culled = !isVisible;
      if (isVisible) {
        visibleCount += 1;
        if (!entry.model && !entry._loadingModel) {
          this._ensureNameplate(entry);
          this._instantiateHero(entry, entry.heroId);
        }
      }

      if (entry.model) {
        entry.model.visible = isVisible;
        if (isVisible) {
          const profile = getHeroProfile(entry.heroId);
          const modelY = (entry.y || 0) + (profile.yOffset || 0);
          if (typeof entry.model.position?.set === "function") {
            entry.model.position.set(entry.x, modelY, entry.z);
          } else {
            entry.model.position.x = entry.x;
            entry.model.position.y = modelY;
            entry.model.position.z = entry.z;
          }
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
          entry.mixer?.update?.(safeDt);
          this._applySlashMotion(entry, profile);
          this._applyShieldGuard(entry, profile);
        }
      }

      if (entry.nameplate) {
        const showNameplate = isVisible && (!hasViewer || distSq <= nameplateDistSq);
        entry.nameplate.visible = showNameplate;
        if (showNameplate) {
          entry.nameplate.position.set(entry.x, (entry.y || 0) + 7.6, entry.z);
        }
      }
      if (entry.emoteSprite) {
        entry.emoteRemaining -= safeDt;
        if (entry.emoteRemaining <= 0) {
          this.scene.remove(entry.emoteSprite);
          entry.emoteSprite.material?.map?.dispose?.();
          entry.emoteSprite.material?.dispose?.();
          entry.emoteSprite = null;
        } else {
          entry.emoteSprite.visible = isVisible;
          if (isVisible) {
            entry.emoteSprite.position.set(entry.x, (entry.y || 0) + 9.8, entry.z);
            entry.emoteSprite.material.opacity = Math.min(1, entry.emoteRemaining);
          }
        }
      }
    }
    this.visiblePeerCount = visibleCount;

    // Hysteresis disposal: if total loaded 3D models exceeds maxLoadedModels (visible + 6),
    // dispose the farthest culled peers' meshes/nameplates to keep browser JS heap flat
    // even with 100-200 classmates in one room.
    let loadedCount = this._countLoadedOrLoadingModels();
    if (loadedCount > maxLoadedModels) {
      for (let idx = ranked.length - 1; idx >= 0 && loadedCount > maxLoadedModels; idx -= 1) {
        const { entry } = ranked[idx];
        if (!entry._culled) continue;
        if (entry.model || entry._loadingModel || entry.nameplate) {
          this._disposeEntryVisuals(entry);
          loadedCount -= 1;
        }
      }
    }
    this.loadedModelCount = loadedCount;

    for (let i = this._pendingWaves.length - 1; i >= 0; i -= 1) {
      const seq = this._pendingWaves[i];
      seq.age += safeDt;
      while (seq.fired < 3 && seq.age >= 0.7 + seq.fired * 1.6) {
        const wave = { x: seq.x, y: seq.y || 0, z: seq.z, age: 0, radius: 0 };
        seq.activeWaves.push(wave);
        seq.fired += 1;
        this._onImpact?.({
          shape: "circle",
          x: wave.x,
          y: wave.y,
          z: wave.z,
          radius: FULL_RELEASE_RANGE,
          spell: "release-wave",
          ownerId: seq.ownerId,
        });
        for (let q = 0; q < 4; q += 1) {
          this.magicEffects.spawn(
            "release-wave",
            wave,
            {
              range: FULL_RELEASE_RANGE,
              heading: seq.heading + q * Math.PI / 2,
              color: q % 2 ? SPELLS.storm.color : SPELLS.lightning.color,
              duration: 1.4,
            },
            1,
          );
        }
      }
      for (const wave of seq.activeWaves) {
        wave.age += safeDt;
        wave.radius = Math.min(FULL_RELEASE_RANGE, (wave.age / 1.4) * FULL_RELEASE_RANGE);
      }
      if (seq.fired >= 3 && seq.activeWaves.every(w => w.age >= 1.4)) {
        this._pendingWaves.splice(i, 1);
      }
    }

    this.magicEffects.update(safeDt);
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
    this._pendingWaves.length = 0;
    this.magicEffects.clear();
  }
}
