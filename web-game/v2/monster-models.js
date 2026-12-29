import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { FBXLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/GLTFLoader.js";
import { SkeletonUtils } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/utils/SkeletonUtils.js";
import { MONSTERS, monsterAnimations } from "./monsters.js?v=20261229-147";

function isGltfProfile(name, profile) {
  const format = profile?.format?.toLowerCase();
  if (format === "gltf") return true;
  if (format === "fbx") return false;
  return /\.(glb|gltf)(\?.*)?$/i.test(profile?.modelPath || name || "");
}

export function applyMonsterTint(root, profile) {
  if (!root || !profile) return root;
  const hasTint = profile.tint != null;
  const hasEmissive = profile.emissive != null;
  if (!hasTint && !hasEmissive) return root;
  const intensity = profile.emissiveIntensity ?? 0.3;
  root.traverse(child => {
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      if (!material) continue;
      if (hasTint && typeof material.color?.setHex === "function") {
        material.color.setHex(profile.tint);
      }
      if (hasEmissive && typeof material.emissive?.setHex === "function") {
        material.emissive.setHex(profile.emissive);
        if ("emissiveIntensity" in material) material.emissiveIntensity = intensity;
      }
    }
  });
  return root;
}

export class MonsterModels {
  constructor(maxConcurrent = 4) {
    this.manager = new THREE.LoadingManager();
    this.pending = new Map();
    this.templates = new Map();
    this._maxConcurrent = Math.max(1, Number(maxConcurrent) || 4);
    this._active = 0;
    this._queue = [];
  }

  _enqueue(task) {
    return new Promise((resolve, reject) => {
      const run = () => {
        this._active++;
        Promise.resolve().then(task).then(resolve, reject).finally(() => {
          this._active--;
          const next = this._queue.shift();
          if (next) next();
        });
      };
      if (this._active < this._maxConcurrent) run();
      else this._queue.push(run);
    });
  }

  ready(names) { return names.every(name => this.templates.has(name)); }

  prepare(names) { return Promise.all([...new Set(names)].map(name => this.load(name))); }

  load(name, profile = MONSTERS?.[name]) {
    if (!this.pending.has(name)) {
      const pending = this._enqueue(() => (isGltfProfile(name, profile)
        ? this._loadGltf(name, profile)
        : this._loadFbx(name, profile)
      )).then(model => {
        this.templates.set(name, model);
        return model;
      }).catch(error => {
        this.pending.delete(name);
        throw error;
      });
      this.pending.set(name, pending);
    }
    return this.pending.get(name);
  }

  _loadFbx(name, profile) {
    const modelPath = profile?.modelPath || `./resources/monsters/FBX/${name}.fbx`;
    const texturePath = profile?.texturePath || `./resources/monsters/Textures/${name}_Texture.png`;
    return Promise.all([
      new Promise((resolve, reject) => new FBXLoader(this.manager).load(
        modelPath, resolve, undefined, reject)),
      new Promise((resolve, reject) => new THREE.TextureLoader(this.manager).load(
        texturePath, resolve, undefined, reject)),
    ]).then(([model, texture]) => {
      monsterAnimations(model.animations, profile);
      texture.encoding = THREE.sRGBEncoding;
      texture.flipY = true;
      model.traverse(child => {
        child.castShadow = child.receiveShadow = true;
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
          if (!material) continue;
          material.map = texture;
          material.side = THREE.DoubleSide;
        }
      });
      return model;
    });
  }

  _loadGltf(name, profile) {
    const modelPath = profile?.modelPath || (/\.(glb|gltf)(\?.*)?$/i.test(name)
      ? `./resources/monsters/GLTF/${name}`
      : `./resources/monsters/GLTF/${name}.glb`);
    const loadTexture = profile?.texturePath
      ? new Promise((resolve, reject) => new THREE.TextureLoader(this.manager).load(
        profile.texturePath, resolve, undefined, reject))
      : Promise.resolve(null);
    return Promise.all([
      new Promise((resolve, reject) => new GLTFLoader(this.manager).load(
        modelPath, resolve, undefined, reject)),
      loadTexture,
    ]).then(([gltf, texture]) => {
      const model = gltf.scene || gltf.scenes?.[0];
      const animations = gltf.animations || [];
      monsterAnimations(animations, profile);
      model.animations = animations;
      if (texture) {
        texture.encoding = THREE.sRGBEncoding;
        texture.flipY = true;
      }
      model.traverse(child => {
        child.castShadow = child.receiveShadow = true;
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
          if (!material) continue;
          if (texture) material.map = texture;
          material.side = THREE.DoubleSide;
        }
      });
      return model;
    });
  }

  create(name, profile = MONSTERS?.[name]) {
    const template = this.templates.get(name);
    const model = SkeletonUtils.clone(template);
    const materials = new Map();
    const clone = material => {
      if (!materials.has(material)) materials.set(material, material.clone());
      return materials.get(material);
    };
    model.traverse(child => {
      if (child.material) child.material = Array.isArray(child.material)
        ? child.material.map(clone) : clone(child.material);
    });
    applyMonsterTint(model, profile);
    return { model, animations: monsterAnimations(template.animations, profile) };
  }

  release(model) {
    model.parent?.remove(model);
    const materials = new Set(), skeletons = new Set();
    model.traverse(child => {
      if (child.skeleton) skeletons.add(child.skeleton);
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
        if (material) materials.add(material);
      }
    });
    materials.forEach(material => material.dispose());
    skeletons.forEach(skeleton => skeleton.boneTexture?.dispose());
  }
}
