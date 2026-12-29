export const CHARACTER_SETUP_STORAGE_KEY = "aws_warrior_character_v2";

export const HERO_COLOR_PRESETS = Object.freeze([
  Object.freeze({ id: "original", label: "Original", hex: null, swatch: "#d7d2c8" }),
  Object.freeze({ id: "gold", label: "Golden", hex: "#ffd27d", swatch: "#ffd27d" }),
  Object.freeze({ id: "ice", label: "Ice Blue", hex: "#9ad8ff", swatch: "#9ad8ff" }),
  Object.freeze({ id: "mint", label: "Mint", hex: "#9be8b0", swatch: "#9be8b0" }),
  Object.freeze({ id: "rose", label: "Rose", hex: "#ffb3c6", swatch: "#ffb3c6" }),
  Object.freeze({ id: "lavender", label: "Lavender", hex: "#c8b4ff", swatch: "#c8b4ff" }),
  Object.freeze({ id: "ember", label: "Ember", hex: "#ffb085", swatch: "#ffb085" }),
  Object.freeze({ id: "slate", label: "Slate", hex: "#b9c6d4", swatch: "#b9c6d4" }),
]);

const PRESET_MAP = new Map(HERO_COLOR_PRESETS.map(preset => [preset.id, preset]));

export function colorPresetById(id) {
  return PRESET_MAP.get(String(id || "").trim().toLowerCase()) || HERO_COLOR_PRESETS[0];
}

export function normalizeCharacterName(raw) {
  if (raw === null || raw === undefined) return "";
  const cleaned = String(raw).replace(/\s+/g, " ").trim();
  if (cleaned.length < 2 || cleaned.length > 20) return "";
  return cleaned;
}

export function loadCharacterProfile(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== "function") return null;
  try {
    const raw = storage.getItem(CHARACTER_SETUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const name = normalizeCharacterName(parsed.name);
    const heroId = typeof parsed.heroId === "string" && parsed.heroId.trim() ? parsed.heroId.trim() : "daodun";
    const colorId = colorPresetById(parsed.colorId).id;
    return { name, heroId, colorId };
  } catch {
    return null;
  }
}

export function saveCharacterProfile({ name = "", heroId = "daodun", colorId = "original" } = {}, storage = globalThis.localStorage) {
  const profile = {
    name: normalizeCharacterName(name),
    heroId: typeof heroId === "string" && heroId.trim() ? heroId.trim() : "daodun",
    colorId: colorPresetById(colorId).id,
  };
  try {
    if (storage && typeof storage.setItem === "function") {
      storage.setItem(CHARACTER_SETUP_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  return profile;
}

function cloneAndTintMaterial(mat, tintColor) {
  if (!mat || !mat.color) return mat;
  let target = mat;
  const hasValidBase = target.userData?._tintCloned &&
    typeof target.userData?._baseColor?.r === "number" &&
    typeof target.userData?._baseColor?.g === "number" &&
    typeof target.userData?._baseColor?.b === "number";
  if (!hasValidBase) {
    if (!target.userData?._tintCloned && typeof mat.clone === "function") {
      target = mat.clone();
    }
    const r = Number.isFinite(target.color?.r) ? target.color.r : 1;
    const g = Number.isFinite(target.color?.g) ? target.color.g : 1;
    const b = Number.isFinite(target.color?.b) ? target.color.b : 1;
    target.userData = { ...(target.userData || {}) };
    target.userData._tintCloned = true;
    // Store plain RGB numbers (never a THREE.Color) so Material.clone()'s
    // JSON.parse(JSON.stringify(userData)) can never corrupt _baseColor!
    target.userData._baseColor = { r, g, b };
  }
  const base = target.userData._baseColor;
  if (typeof target.color.setRGB === "function") {
    target.color.setRGB(base.r, base.g, base.b);
  } else if (typeof target.color.copy === "function") {
    target.color.copy(base);
  } else {
    target.color.r = base.r;
    target.color.g = base.g;
    target.color.b = base.b;
  }
  if (tintColor && typeof tintColor.r === "number") {
    if (typeof target.color.multiply === "function") {
      target.color.multiply(tintColor);
    } else {
      target.color.r *= tintColor.r;
      target.color.g *= tintColor.g;
      target.color.b *= tintColor.b;
    }
  }
  return target;
}

function parseHexToColor(hex, sampleColor) {
  if (!hex || typeof hex !== "string") return null;
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  const num = parseInt(match[1], 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  if (sampleColor && typeof sampleColor.clone === "function") {
    const c = sampleColor.clone();
    if (typeof c.setRGB === "function") {
      c.setRGB(r, g, b);
    } else {
      c.r = r;
      c.g = g;
      c.b = b;
    }
    return c;
  }
  return { r, g, b };
}

export function applyHeroColorTint(rootObject, colorHex = null) {
  if (!rootObject || typeof rootObject.traverse !== "function") return;
  let cachedTint = null;
  let tintResolved = false;

  rootObject.traverse(node => {
    if (!node?.isMesh || !node.material) return;
    if (!tintResolved) {
      const sample = Array.isArray(node.material)
        ? node.material.find(m => m?.color)?.color
        : node.material.color;
      cachedTint = parseHexToColor(colorHex, sample);
      tintResolved = true;
    }
    if (Array.isArray(node.material)) {
      node.material = node.material.map(m => cloneAndTintMaterial(m, cachedTint));
    } else {
      node.material = cloneAndTintMaterial(node.material, cachedTint);
    }
  });
}

export function createCharacterSetupModal({
  heroes = {},
  initialProfile = null,
  validateName = null,
  onConfirm = null,
  onCancel = null,
} = {}) {
  const noop = {
    open() {},
    close() {},
    isOpen: () => false,
    dispose() {},
  };
  if (typeof document === "undefined" || !document?.createElement) {
    return noop;
  }

  const heroList = Object.values(heroes || {});
  const dialog = document.createElement("dialog");
  dialog.className = "v2-ui character-setup-dialog";

  const form = document.createElement("form");
  form.method = "dialog";
  form.className = "character-setup-form";
  dialog.appendChild(form);

  const heading = document.createElement("h2");
  heading.textContent = "Choose Your Warrior";
  form.appendChild(heading);

  const previewWrap = document.createElement("div");
  previewWrap.className = "character-setup-preview";
  const previewCanvas = document.createElement("canvas");
  previewCanvas.className = "character-setup-preview-canvas";
  previewCanvas.width = 260;
  previewCanvas.height = 180;
  const previewLabel = document.createElement("span");
  previewLabel.className = "character-setup-preview-label";
  previewWrap.appendChild(previewCanvas);
  previewWrap.appendChild(previewLabel);
  form.appendChild(previewWrap);

  const nameLabel = document.createElement("label");
  nameLabel.className = "character-setup-label";
  nameLabel.textContent = "Display Name";
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.maxLength = 20;
  nameInput.placeholder = "Enter your name";
  nameInput.autocomplete = "off";
  nameLabel.appendChild(nameInput);
  const nameHint = document.createElement("small");
  nameHint.className = "character-setup-hint";
  nameHint.textContent = "2–20 characters";
  nameLabel.appendChild(nameHint);
  form.appendChild(nameLabel);

  const heroTitle = document.createElement("div");
  heroTitle.className = "character-setup-label";
  heroTitle.textContent = "Hero";
  form.appendChild(heroTitle);

  const heroGrid = document.createElement("div");
  heroGrid.className = "character-setup-heroes";
  form.appendChild(heroGrid);

  const colorTitle = document.createElement("div");
  colorTitle.className = "character-setup-label";
  colorTitle.textContent = "Color Tint";
  form.appendChild(colorTitle);

  const colorGrid = document.createElement("div");
  colorGrid.className = "character-setup-colors";
  form.appendChild(colorGrid);

  const actions = document.createElement("div");
  actions.className = "character-setup-actions";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "character-setup-cancel";
  cancelBtn.textContent = "Cancel";
  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "character-setup-submit";
  submitBtn.textContent = "Start Game";
  actions.appendChild(cancelBtn);
  actions.appendChild(submitBtn);
  form.appendChild(actions);

  let selectedHeroId = initialProfile?.heroId || heroList[0]?.id || "daodun";
  let selectedColorId = colorPresetById(initialProfile?.colorId).id;
  let editingMode = false;
  let priorProfile = null;
  let activePreview = null;

  // Live 3D rotating hero preview state (lazily initialized, safe without WebGL).
  let threePromise = null;
  let previewThree = null;
  let previewRenderer = null;
  let previewScene = null;
  let previewCamera = null;
  let previewPivot = null;
  let previewModel = null;
  let previewRaf = 0;
  let previewToken = 0;
  let previewDisposed = false;
  const previewCache = new Map();

  function updatePreviewLabel(loading = false) {
    const hero = heroes?.[selectedHeroId] || heroList.find(h => h.id === selectedHeroId);
    const label = hero?.badge || hero?.label || selectedHeroId;
    previewLabel.textContent = loading ? `Loading ${label}...` : label;
  }

  function loadThreeModules() {
    if (!threePromise) {
      threePromise = (async () => {
        const THREE = await import("./vendor/three/build/three.module.js");
        const { GLTFLoader } = await import("./vendor/three/examples/jsm/loaders/GLTFLoader.js");
        const { FBXLoader } = await import("./vendor/three/examples/jsm/loaders/FBXLoader.js");
        return { THREE, GLTFLoader, FBXLoader };
      })().catch(() => null);
    }
    return threePromise;
  }

  function stopPreviewLoop() {
    if (previewRaf && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(previewRaf);
    }
    previewRaf = 0;
  }

  function teardownPreviewRenderer() {
    stopPreviewLoop();
    previewToken += 1;
    if (previewRenderer) {
      try { previewRenderer.dispose?.(); } catch { /* ignore */ }
      previewRenderer = null;
    }
    previewScene = null;
    previewCamera = null;
    previewPivot = null;
    previewModel = null;
  }

  async function ensurePreviewScene() {
    if (previewDisposed || previewRenderer) return Boolean(previewRenderer);
    try {
      const mods = await loadThreeModules();
      if (!mods || previewDisposed || !isOpen()) return false;
      previewThree = mods;
      const { THREE } = mods;
      const width = previewCanvas.clientWidth || previewCanvas.width || 260;
      const height = previewCanvas.clientHeight || previewCanvas.height || 180;
      const renderer = new THREE.WebGLRenderer({ canvas: previewCanvas, alpha: true, antialias: true });
      renderer.setPixelRatio?.(Math.min(window?.devicePixelRatio || 1, 2));
      renderer.setSize?.(width, height, false);
      if ("outputEncoding" in renderer && THREE.sRGBEncoding) {
        renderer.outputEncoding = THREE.sRGBEncoding;
      }

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, width / Math.max(1, height), 0.1, 100);
      camera.position.set(0, 1.85, 5.2);
      camera.lookAt(0, 1.05, 0);

      scene.add(new THREE.HemisphereLight(0xf6f9ff, 0x26333c, 1.05));
      const key = new THREE.DirectionalLight(0xffe7c2, 1.25);
      key.position.set(3, 6, 4);
      scene.add(key);

      const disc = new THREE.Mesh(
        new THREE.CylinderBufferGeometry(1.15, 1.28, 0.14, 32),
        new THREE.MeshStandardMaterial({ color: 0x16242b, roughness: 0.72, metalness: 0.25 }),
      );
      disc.position.y = -0.07;
      scene.add(disc);

      const pivot = new THREE.Group();
      scene.add(pivot);

      previewRenderer = renderer;
      previewScene = scene;
      previewCamera = camera;
      previewPivot = pivot;
      startPreviewLoop();
      return true;
    } catch {
      return false;
    }
  }

  function startPreviewLoop() {
    if (previewRaf || !previewRenderer || !previewScene || !previewCamera) return;
    const tick = () => {
      if (previewDisposed || !isOpen() || !previewRenderer) {
        previewRaf = 0;
        return;
      }
      if (previewPivot) {
        previewPivot.rotation.y += 0.012;
      }
      try {
        previewRenderer.render(previewScene, previewCamera);
      } catch {
        previewRaf = 0;
        return;
      }
      if (typeof requestAnimationFrame === "function") {
        previewRaf = requestAnimationFrame(tick);
      }
    };
    if (typeof requestAnimationFrame === "function") {
      previewRaf = requestAnimationFrame(tick);
    } else {
      tick();
    }
  }

  function frameModelOnPedestal(THREE, model) {
    const wrapper = new THREE.Group();
    wrapper.add(model);
    wrapper.updateMatrixWorld?.(true);
    const box = new THREE.Box3().setFromObject(wrapper);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const targetHeight = 2.05;
    const maxDim = Math.max(size.y, 0.001);
    const scale = targetHeight / maxDim;
    model.scale.multiplyScalar(scale);
    wrapper.updateMatrixWorld?.(true);
    const scaledBox = new THREE.Box3().setFromObject(wrapper);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    model.position.x -= scaledCenter.x;
    model.position.z -= scaledCenter.z;
    model.position.y -= scaledBox.min.y;
    return wrapper;
  }

  async function loadHeroPreview(heroId) {
    if (previewCache.has(heroId)) return previewCache.get(heroId);
    const hero = heroes?.[heroId] || heroList.find(h => h.id === heroId);
    if (!hero || !previewThree) return null;
    const { THREE, GLTFLoader, FBXLoader } = previewThree;
    const promise = (async () => {
      let rawModel = null;
      if (hero.format === "procedural" && typeof hero.buildModel === "function") {
        const built = hero.buildModel(THREE);
        rawModel = built?.model || built || null;
      } else if (hero.format === "glb" && hero.model) {
        const loader = new GLTFLoader();
        const gltf = await new Promise((resolve, reject) => loader.load(hero.model, resolve, undefined, reject));
        rawModel = gltf?.scene || gltf || null;
      } else if (hero.model) {
        const loader = new FBXLoader();
        if (hero.path) loader.setPath(hero.path);
        const fileName = hero.path ? hero.model.split("/").pop() : hero.model;
        rawModel = await new Promise((resolve, reject) => loader.load(fileName, resolve, undefined, reject));
      }
      if (!rawModel) return null;
      return frameModelOnPedestal(THREE, rawModel);
    })().catch(() => {
      previewCache.delete(heroId);
      return null;
    });
    previewCache.set(heroId, promise);
    return promise;
  }

  async function refreshPreview() {
    updatePreviewLabel(true);
    const token = ++previewToken;
    const ready = await ensurePreviewScene();
    if (!ready || token !== previewToken || previewDisposed || !isOpen()) {
      if (token === previewToken) updatePreviewLabel(false);
      return;
    }
    const model = await loadHeroPreview(selectedHeroId);
    if (token !== previewToken || previewDisposed || !isOpen() || !previewPivot) return;
    if (previewModel && previewModel.parent === previewPivot) {
      previewPivot.remove(previewModel);
    }
    previewModel = model;
    if (model) {
      applyHeroColorTint(model, colorPresetById(selectedColorId).hex);
      previewPivot.add(model);
    }
    updatePreviewLabel(false);
  }

  function applyTintToPreview() {
    if (previewModel) {
      applyHeroColorTint(previewModel, colorPresetById(selectedColorId).hex);
    }
  }

  const heroButtons = new Map();
  for (const hero of heroList) {
    if (!hero?.id) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "character-setup-hero-btn";
    btn.textContent = hero.badge || hero.label || hero.id;
    btn.dataset.heroId = hero.id;
    btn.addEventListener("click", () => {
      selectedHeroId = hero.id;
      syncSelection();
      refreshPreview();
      activePreview?.({
        heroId: selectedHeroId,
        colorId: selectedColorId,
        colorHex: colorPresetById(selectedColorId).hex,
      });
    });
    heroButtons.set(hero.id, btn);
    heroGrid.appendChild(btn);
  }

  const colorButtons = new Map();
  for (const preset of HERO_COLOR_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "character-setup-swatch-btn";
    btn.dataset.colorId = preset.id;
    const dot = document.createElement("span");
    dot.className = "character-setup-swatch-dot";
    dot.style.background = preset.swatch;
    const text = document.createElement("span");
    text.textContent = preset.label;
    btn.appendChild(dot);
    btn.appendChild(text);
    btn.addEventListener("click", () => {
      selectedColorId = preset.id;
      syncSelection();
      applyTintToPreview();
      activePreview?.({
        heroId: selectedHeroId,
        colorId: selectedColorId,
        colorHex: preset.hex,
      });
    });
    colorButtons.set(preset.id, btn);
    colorGrid.appendChild(btn);
  }

  function syncSelection() {
    for (const [id, btn] of heroButtons.entries()) {
      btn.classList.toggle("is-selected", id === selectedHeroId);
      btn.setAttribute("aria-pressed", id === selectedHeroId ? "true" : "false");
    }
    for (const [id, btn] of colorButtons.entries()) {
      btn.classList.toggle("is-selected", id === selectedColorId);
      btn.setAttribute("aria-pressed", id === selectedColorId ? "true" : "false");
    }
  }

  function checkNameInput(rawValue) {
    const raw = String(rawValue || "").trim();
    if (!raw) return { ok: true, name: "", error: "" };
    if (typeof validateName === "function") {
      const res = validateName(raw);
      if (res && typeof res === "object") {
        if (!res.ok) return { ok: false, name: "", error: res.error || "Enter 2–20 characters" };
        const norm = normalizeCharacterName(res.normalized ?? raw);
        return norm
          ? { ok: true, name: norm, error: "" }
          : { ok: false, name: "", error: "Enter 2–20 characters" };
      }
    }
    const norm = normalizeCharacterName(raw);
    return norm
      ? { ok: true, name: norm, error: "" }
      : { ok: false, name: "", error: "Enter 2–20 characters" };
  }

  function updateNameHint() {
    const raw = String(nameInput.value || "").trim();
    if (!raw) {
      nameHint.textContent = "2–20 characters";
      nameHint.classList.remove("is-invalid");
      return true;
    }
    const checked = checkNameInput(raw);
    nameHint.textContent = checked.ok ? "Looks good!" : (checked.error || "Enter 2–20 characters");
    nameHint.classList.toggle("is-invalid", !checked.ok);
    return checked.ok;
  }

  function handleCancel() {
    if (editingMode && priorProfile) {
      activePreview?.({
        heroId: priorProfile.heroId,
        colorId: priorProfile.colorId,
        colorHex: colorPresetById(priorProfile.colorId).hex,
      });
    }
    close();
    onCancel?.(priorProfile);
  }

  nameInput.addEventListener("input", updateNameHint);
  cancelBtn.addEventListener("click", handleCancel);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    handleCancel();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const checked = checkNameInput(nameInput.value);
    if (!checked.ok) {
      updateNameHint();
      nameInput.focus?.();
      return;
    }
    const profile = {
      name: checked.name,
      heroId: selectedHeroId,
      colorId: selectedColorId,
      colorHex: colorPresetById(selectedColorId).hex,
    };
    close();
    onConfirm?.(profile);
  });

  document.body?.appendChild?.(dialog);

  function open({ profile = null, editing = false, onPreview = null } = {}) {
    editingMode = Boolean(editing);
    activePreview = typeof onPreview === "function" ? onPreview : null;
    const source = profile || initialProfile || {};
    selectedHeroId = source.heroId || heroList[0]?.id || "daodun";
    selectedColorId = colorPresetById(source.colorId).id;
    nameInput.value = source.name || "";
    priorProfile = {
      name: nameInput.value,
      heroId: selectedHeroId,
      colorId: selectedColorId,
    };
    submitBtn.textContent = editingMode ? "Save" : "Start Game";
    cancelBtn.style.display = editingMode ? "" : "none";
    syncSelection();
    updateNameHint();
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "open");
    }
    refreshPreview();
  }

  function close() {
    teardownPreviewRenderer();
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function isOpen() {
    return Boolean(dialog.open || dialog.hasAttribute?.("open"));
  }

  function dispose() {
    previewDisposed = true;
    close();
    previewCache.clear();
    dialog.remove?.();
  }

  return { open, close, isOpen, dispose };
}
