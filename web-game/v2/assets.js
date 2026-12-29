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

const KIT_DIRS = Object.freeze([
  "./v2/assets/kenney",
  "./v2/assets/kenney-castle",
  "./v2/assets/kenney-space-station",
  "./v2/assets/kenney-pirate",
]);

function gltfUsesImageBitmap() {
  return typeof createImageBitmap !== "undefined" &&
    typeof navigator !== "undefined" &&
    /Firefox/.test(navigator.userAgent) === false;
}

function resolveKitColormapUrl(modelUrl) {
  if (typeof modelUrl !== "string") return null;
  for (const dir of KIT_DIRS) {
    if (modelUrl.startsWith(dir + "/")) return `${dir}/Textures/colormap.png`;
  }
  return null;
}

function normalizeColormapKey(url) {
  if (typeof url !== "string") return "";
  try {
    if (typeof location !== "undefined" && location?.href) {
      return new URL(url, location.href).href;
    }
  } catch {
    // Fallback for non-browser unit tests.
  }
  return url;
}

function decodeImageToCanvas(blob) {
  return new Promise((resolve, reject) => {
    if (typeof Image === "undefined" || typeof document === "undefined") {
      reject(new Error("Image/DOM unavailable"));
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.crossOrigin = "anonymous";
    const finish = () => {
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      if (w <= 0 || h <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Decoded colormap image has zero dimensions"));
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("2D canvas context unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas);
    };
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Image decode error"));
    };
    img.src = objectUrl;
  });
}

export function ensureTexturesReady(root) {
  if (!root || typeof root.traverse !== "function") return;
  root.traverse(node => {
    if (!node?.material) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      for (const value of Object.values(mat)) {
        if (!value?.isTexture) continue;
        const img = value.image;
        if (img && typeof img.complete === "boolean") {
          if (img.complete && (img.naturalWidth || img.width || 0) > 0) {
            value.needsUpdate = true;
          } else if (!value.userData?._readyHooked && typeof img.addEventListener === "function") {
            value.userData = value.userData || {};
            value.userData._readyHooked = true;
            img.addEventListener("load", () => {
              value.needsUpdate = true;
              mat.needsUpdate = true;
            }, { once: true });
          }
        } else if (img && (img.width || 0) > 0 && (img.height || 0) > 0) {
          value.needsUpdate = true;
        }
      }
    }
  });
}

async function runWithConcurrency(items, limit, worker) {
  const queue = [...items];
  const results = new Array(queue.length);
  let nextIdx = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), queue.length) }, async () => {
    while (nextIdx < queue.length) {
      const idx = nextIdx++;
      results[idx] = await worker(queue[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export class Assets {
  constructor() {
    this.models = new Map();
    this._sharedColormaps = new Map();
    this.manager = new THREE.LoadingManager();
    this.manager.addHandler(/Textures\/colormap\.png(?:\?.*)?$/i, {
      load: (url, onLoad, _onProgress, onError) => {
        const useBitmapBranch = gltfUsesImageBitmap();
        this.loadSharedColormap(url).then(entry => {
          onLoad?.(useBitmapBranch ? entry.canvas : entry.texture);
        }, err => {
          onError?.(err);
        });
      },
    });
    this.gltf = new GLTFLoader(this.manager);
    this.fbx = new FBXLoader();
  }

  loadSharedColormap(url) {
    const key = normalizeColormapKey(url);
    if (this._sharedColormaps.has(key)) return this._sharedColormaps.get(key);
    const promise = (async () => {
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const fetchOpts = attempt > 0 ? { cache: "reload" } : undefined;
          const res = await fetch(url, fetchOpts);
          if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
          const blob = await res.blob();
          if (!blob || blob.size === 0) throw new Error(`Empty colormap blob for ${url}`);
          const canvas = await decodeImageToCanvas(blob);
          const texture = new THREE.CanvasTexture(canvas);
          texture.name = "colormap";
          texture.flipY = false;
          texture.encoding = THREE.sRGBEncoding;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.needsUpdate = true;
          return { canvas, texture };
        } catch (err) {
          lastErr = err;
          if (attempt < 2) {
            await new Promise(r => setTimeout(r, attempt === 0 ? 250 : 600));
          }
        }
      }
      this._sharedColormaps.delete(key);
      throw lastErr || new Error(`Could not load colormap ${url}`);
    })();
    this._sharedColormaps.set(key, promise);
    return promise;
  }

  async preload(onProgress = null) {
    const tasks = [
      ...TOWN_MODELS.map(name => ({ name, url: `./v2/assets/kenney/${name}.glb` })),
      ...["Grass", "Flowers", "Bush_1"].map(name => ({ name, url: `./resources/nature/FBX/${name}.fbx` })),
    ];
    const total = tasks.length + 1;
    let done = 0;
    const report = () => { if (typeof onProgress === "function") onProgress(done, total); };
    report();
    await this.loadSharedColormap("./v2/assets/kenney/Textures/colormap.png").catch(() => null);
    done++;
    report();
    await runWithConcurrency(tasks, 8, async task => {
      await this.load(task.name, task.url);
      done++;
      report();
    });
  }

  load(name, url) {
    if (!this.models.has(name)) {
      const loader = url.endsWith(".glb") ? this.gltf : this.fbx;
      const colormapUrl = url.endsWith(".glb") ? resolveKitColormapUrl(url) : null;
      const attemptLoad = attempt => new Promise((resolve, reject) => {
        loader.load(url, async result => {
          try {
            const model = result.scene || result;
            const sharedEntry = colormapUrl
              ? await this.loadSharedColormap(colormapUrl).catch(() => null)
              : null;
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
              } else if (sharedEntry?.texture) {
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                for (const mat of mats) {
                  if (!mat) continue;
                  if (mat.map && mat.map !== sharedEntry.texture &&
                      (mat.map.name === "colormap" || mat.name === "colormap")) {
                    const oldMap = mat.map;
                    mat.map = sharedEntry.texture;
                    mat.needsUpdate = true;
                    oldMap.dispose?.();
                  } else if (!mat.map && mat.name === "colormap") {
                    mat.map = sharedEntry.texture;
                    mat.needsUpdate = true;
                  }
                }
              }
            });
            ensureTexturesReady(model);
            resolve(model);
          } catch (err) {
            reject(err);
          }
        }, undefined, () => {
          if (attempt < 2) {
            setTimeout(() => attemptLoad(attempt + 1).then(resolve, reject), attempt === 0 ? 250 : 600);
          } else {
            reject(new Error(`Could not load ${name}. Reload to try again.`));
          }
        });
      });
      this.models.set(name, attemptLoad(0));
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

  async prepareBiomeKit(mapId, onProgress = null) {
    const kit = BIOME_KITS[mapId];
    if (!kit) return;
    const total = kit.models.length + 1;
    let done = 0;
    const report = () => { if (typeof onProgress === "function") onProgress(done, total); };
    report();
    await this.loadSharedColormap(`${kit.dir}/Textures/colormap.png`).catch(() => null);
    done++;
    report();
    await runWithConcurrency(kit.models, 8, async name => {
      await this.load(kit.prefix + name, `${kit.dir}/${name}.glb`);
      done++;
      report();
    });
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
