import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/FBXLoader.js";

export const TOWN_MODELS = [
  "wall", "wall-door", "wall-window-shutters", "wall-wood", "roof-gable",
  "roof-gable-end", "chimney", "fountain-round-detail", "stall-red",
  "stall-green", "stall-bench", "cart", "fence", "fence-broken", "lantern",
  "banner-red", "banner-green", "wall-broken", "wall-arch", "pillar-stone",
  "tree", "tree-high", "tree-crooked", "tree-high-round", "rock-large", "rock-small",
];

// Lazy-loaded per-biome CC0-1.0 Kenney kits (0 KB on initial page boot!).
export const BIOME_KITS = Object.freeze({
  citadel: {
    dir: "./v2/assets/kenney-castle",
    prefix: "castle:",
    models: [
      "gate", "wall", "wall-corner", "tower-square-base",
      "tower-square-top-roof-high", "tower-hexagon-base", "tower-hexagon-roof",
      "flag-banner-long", "rocks-large", "rocks-small", "tree-large",
      "bridge-straight",
    ],
  },
  foundry: {
    dir: "./v2/assets/kenney-space-station",
    prefix: "station:",
    models: [
      "structure", "structure-panel", "computer-wide", "computer-system",
      "display-wall-wide", "container-tall", "container-wide",
      "table-display-planet", "wall-pillar", "pipe", "rocks", "floor-panel",
    ],
  },
  archipelago: {
    dir: "./v2/assets/kenney-pirate",
    prefix: "pirate:",
    models: [
      "ship-large", "ship-pirate-medium", "boat-row-small",
      "tower-complete-large", "tower-watch", "structure-platform-dock",
      "palm-detailed-straight", "palm-detailed-bend",
      "rocks-sand-a", "rocks-sand-b", "crate", "barrel", "flag-high-pennant",
    ],
  },
});

export class Assets {
  constructor() {
    this.models = new Map();
    this.gltf = new GLTFLoader();
    this.fbx = new FBXLoader();
  }

  async preload() {
    await Promise.all([
      ...TOWN_MODELS.map(name => this.load(name, `./v2/assets/kenney/${name}.glb`)),
      ...["Grass", "Flowers", "Bush_1"].map(name =>
        this.load(name, `./resources/nature/FBX/${name}.fbx`)),
    ]);
  }

  load(name, url) {
    if (!this.models.has(name)) {
      const loader = url.endsWith(".glb") ? this.gltf : this.fbx;
      this.models.set(name, new Promise((resolve, reject) => {
        loader.load(url, result => {
          const model = result.scene || result;
          model.traverse(child => {
            if (!child.isMesh) return;
            child.castShadow = true;
            child.receiveShadow = true;
            if (url.endsWith(".fbx")) {
              const convert = material => new THREE.MeshStandardMaterial({
                color: material.color,
                map: material.map,
                vertexColors: material.vertexColors,
                roughness: 0.95,
              });
              child.material = Array.isArray(child.material)
                ? child.material.map(convert) : convert(child.material);
            }
          });
          resolve(model);
        }, undefined, () => reject(new Error(`Could not load ${name}. Reload to try again.`)));
      }));
    }
    return this.models.get(name);
  }

  async templates() {
    return Object.fromEntries(await Promise.all(
      [...this.models].map(async ([name, promise]) => [name, await promise])
    ));
  }

  hasBiomeKit(mapId) {
    const kit = BIOME_KITS[mapId];
    if (!kit) return true;
    return kit.models.every(name => this.models.has(kit.prefix + name));
  }

  async prepareBiomeKit(mapId) {
    const kit = BIOME_KITS[mapId];
    if (!kit) return;
    await Promise.all(kit.models.map(name =>
      this.load(kit.prefix + name, `${kit.dir}/${name}.glb`)));
  }
}

export function normalized(model, height) {
  const root = new THREE.Group();
  const copy = model.clone(true);
  const bounds = new THREE.Box3().setFromObject(copy);
  const size = bounds.getSize(new THREE.Vector3());
  copy.position.sub(new THREE.Vector3(
    (bounds.min.x + bounds.max.x) / 2, bounds.min.y, (bounds.min.z + bounds.max.z) / 2
  ));
  root.add(copy);
  root.scale.setScalar(height / Math.max(size.y, 0.01));
  root.updateMatrixWorld(true);
  return root;
}

export function instances(parent, model, placements, shadows = true) {
  model.updateMatrixWorld(true);
  const transform = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const meshes = [];
  model.traverse(child => {
    if (!child.isMesh) return;
    const geometry = child.geometry.isBufferGeometry ? child.geometry.clone() :
      new THREE.BufferGeometry().fromGeometry(child.geometry);
    // Clone material(s) so InstancedMesh never shares a THREE.Material with regular THREE.Mesh
    // (Three r118 caches USE_INSTANCING per Material instance and crashes/corrupts if shared).
    const material = Array.isArray(child.material)
      ? child.material.map(m => (typeof m?.clone === "function" ? m.clone() : m))
      : (typeof child.material?.clone === "function" ? child.material.clone() : child.material);
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    // Three r118 has no InstancedMesh.dispose; let geometry disposal release its instance buffer.
    geometry.setAttribute("mapInstanceMatrix", mesh.instanceMatrix);
    placements.forEach((placement, index) => {
      transform.position.set(placement.x, placement.y || 0, placement.z);
      transform.rotation.set(0, placement.rotation || 0, 0);
      transform.scale.setScalar(placement.scale || 1);
      transform.updateMatrix();
      matrix.multiplyMatrices(transform.matrix, child.matrixWorld);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.needsUpdate = true;
    parent.add(mesh);
    meshes.push(mesh);
  });
  return meshes;
}
