/**
 * Anime melee attack VFX system inspired by Shibuya Rumble's sumi-e brush slashes,
 * starburst ink-and-spark impacts, 3-hit combo polarities, and crossed parry arcs.
 *
 * Designed for Three.js r118.1 (WebGL1-safe GLSL ES 1.00, zero sampler3D or fwidth
 * dependencies) with object pooling for zero per-swing GC pressure.
 */

export const MELEE_COMBO_WINDOW_SEC = 1.45;
export const MELEE_SLASH_SEGMENTS = 24;

export const MELEE_FINISH_COLORS = Object.freeze({
  plain: 0x3ec6ff,
  verdant: 0x10d680,
  gold: 0xffa61e,
  crystal: 0x22d0ff,
});

export const MELEE_COMBO_PROFILES = Object.freeze([
  // Hit 1: crisp right-to-left diagonal anime slash
  Object.freeze({
    index: 0,
    side: 1,
    tilt: 0.38,
    scale: 1.0,
    duration: 0.23,
    sweepSpan: 3.45,
    finisher: false,
    crossArc: false,
  }),
  // Hit 2: reverse left-to-right diagonal slash
  Object.freeze({
    index: 1,
    side: -1,
    tilt: -0.44,
    scale: 1.08,
    duration: 0.22,
    sweepSpan: 3.65,
    finisher: false,
    crossArc: false,
  }),
  // Hit 3: wide golden finisher cleave + vertical counter-slash
  Object.freeze({
    index: 2,
    side: 1,
    tilt: 0.10,
    scale: 1.26,
    duration: 0.27,
    sweepSpan: 4.05,
    finisher: true,
    crossArc: true,
  }),
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function resolveWeaponVfxStyle(weaponName = "Sword", weaponMeta = null, finish = "plain") {
  const name = String(weaponName || "Sword");
  const style = weaponMeta?.style || "";
  const sound = weaponMeta?.sound || "";
  const isHeavy = style === "heavy" || sound === "axe" || sound === "hammer" ||
    /Big|Claymore|Double|Axe|Hammer/i.test(name);
  const isQuick = style === "quick" || style === "light" || /Dagger|Unarmed/i.test(name);
  const isLong = style === "long reach" || /Spear|Scythe/i.test(name);
  const isGolden = name === "Sword_Golden" || finish === "gold";

  const baseReach = Number(weaponMeta?.reach) || (isLong ? 7.2 : isHeavy ? 6.2 : isQuick ? 4.5 : 5.5);
  // Scale world-unit radius cleanly to project boldly in front of the hero from third-person camera
  const radius = clamp(baseReach * 0.72, 3.15, 5.65);
  const widthScale = isHeavy ? 1.48 : isQuick ? 1.05 : isLong ? 1.24 : 1.22;
  const speedScale = isHeavy ? 1.18 : isQuick ? 0.84 : 1.0;

  let color = MELEE_FINISH_COLORS[finish] ?? MELEE_FINISH_COLORS.plain;
  if (finish === "plain") {
    if (name === "Sword_Golden") color = 0xffa820;
    else if (name === "Scythe") color = 0xb668ff;
    else if (sound === "hammer") color = 0xff8c24;
    else if (sound === "axe") color = 0xff5232;
  }

  return {
    radius,
    widthScale,
    speedScale,
    color,
    isHeavy,
    isQuick,
    isLong,
    isGolden,
  };
}

// WebGL1-safe GLSL ES 1.00 sumi-e anime brush ribbon shader (cloned from Shibuya Rumble rm())
const BRUSH_VERTEX_SHADER = `
  attribute vec2 aStrength;
  varying vec2 vUv;
  varying vec2 vStrength;
  varying float vDist;
  void main() {
    vUv = uv;
    vStrength = aStrength;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vDist = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BRUSH_FRAGMENT_SHADER = `
  uniform vec3 uColor;
  uniform float uMode;
  uniform float uWipe;
  varying vec2 vUv;
  varying vec2 vStrength;
  varying float vDist;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    float x = vUv.x;
    float y = vUv.y;

    // Animated heel-to-tip slash draw wipe
    float wipeEdge = smoothstep(uWipe + 0.08, uWipe - 0.14, x);
    if (wipeEdge <= 0.002) discard;

    // Procedural 3-channel brush grain replacing WebGL2 sampler3D
    float n1 = vnoise(vec2(x * 7.5, y * 4.8 + 1.3)) - 0.5;
    float n2 = vnoise(vec2(x * 16.0 + 3.1, y * 9.5 + 0.7)) - 0.5;
    float n3 = vnoise(vec2(x * 4.2 + 1.7, y * 2.6 + 5.2)) - 0.5;

    float brush = y + 0.11 * n2 + 0.07 * n3 + 0.055 * sin(12.0 * x + n1 * 3.0);
    float tip = smoothstep(0.0, 0.24, x) * (1.0 - smoothstep(0.76, 1.0, x));
    float rim = 1.0 - smoothstep(0.045, 0.21, abs(brush - 0.44));
    float blade = 1.0 - smoothstep(0.055, 0.26, abs(brush + 0.43));
    float fibre = 0.5 + 0.5 * sin(50.0 * brush + 7.0 * x + n2 * 5.0);
    float split = pow(fibre, 4.0) * smoothstep(-0.14, 0.28, n1 + 0.12);
    float inner = 1.0 - smoothstep(0.09, 0.47, abs(brush - 0.09));
    float dry = smoothstep(-0.42, -0.02, n3 + tip * 0.22 - abs(y) * 0.18);
    float edge = 1.0 - smoothstep(0.72, 1.0, abs(y));

    float a = (rim * 0.72 + blade * 0.42 + split * 0.92 + inner * 0.56) * edge * dry;
    float sheen = clamp(0.10 + rim * 0.54 + split * 0.20, 0.0, 1.0);
    vec3 ivory = mix(uColor * 1.18, vec3(1.16, 1.18, 1.22), sheen * 0.58);

    // Deep sumi-e ink outline guarantees crisp readability against bright daylight terrain
    vec3 inkDark = vec3(0.03, 0.035, 0.055);
    vec3 tint = mix(inkDark, ivory, min(1.0, 1.85 * rim + blade + split * 1.65));

    if (uMode > 0.5) {
      // Finisher / Heavy / Parry blazing gold-amber core & halo
      float core = 1.0 - smoothstep(0.02, 0.19, abs(brush));
      float halo = exp(-3.6 * abs(brush));
      vec3 finColor = mix(vec3(1.55, 0.72, 0.14), uColor * 1.25, 0.28);
      tint = mix(inkDark, finColor * (0.58 + halo) + vec3(1.35, 1.22, 0.95) * core, clamp(0.32 + halo * 0.85 + core, 0.0, 1.0));
      a = max(a, (0.90 * core + 0.48 * halo) * edge);
    } else {
      // Razor steel highlight along leading edge
      float steel = 1.0 - smoothstep(0.04, 0.15, abs(brush - 0.43));
      tint = mix(tint, vec3(1.35, 1.38, 1.44), steel);
      a = max(a, 0.94 * steel * edge);
    }

    // Subtle crisp ink rim on the very outer boundary
    float inkBand = (1.0 - smoothstep(0.02, 0.12, abs(abs(brush) - 0.68))) * edge * 0.72;
    tint = mix(tint, inkDark, inkBand * (1.0 - rim));
    a = max(a, inkBand * 0.78);

    float fade = vStrength.x * tip * wipeEdge * smoothstep(0.45, 1.8, vDist);
    gl_FragColor = vec4(tint, clamp(a * fade, 0.0, 0.94));
  }
`;

// WebGL1-safe starburst ink-and-spark impact shader (cloned from Shibuya Rumble am() + im())
const IMPACT_VERTEX_SHADER = `
  attribute vec4 aInk;
  varying vec4 vInk;
  void main() {
    vInk = aInk;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const IMPACT_FRAGMENT_SHADER = `
  uniform float uCoverage;
  uniform vec3 uWash;
  varying vec4 vInk;
  void main() {
    vec3 rim = vInk.rgb * mix(uWash, vec3(1.0), 0.12 + 0.66 * uCoverage * uCoverage);
    gl_FragColor = vec4(rim, clamp(vInk.a * uCoverage, 0.0, 0.96));
  }
`;

/**
 * Deterministic PRNG so impact starburst geometry is identical and reproducible.
 */
function createRng(seed = 1337) {
  let s = seed >>> 0;
  return (lo, hi) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return lo + (s / 0x100000000) * (hi - lo);
  };
}

/**
 * Build the shared 3D starburst impact geometry with two draw ranges:
 *   - standard: 39 golden-angle radial anime ink spikes + white-hot inner spears (am())
 *   - heavy: core burst + 4 curving multi-layered anime flame-lash crescents (im())
 */
export function buildImpactStarburstGeometry(THREE) {
  const positions = [];
  const inks = [];
  const rand = createRng(20261228);

  function addSpike(angle, innerR, outerR, seedIdx, zSlope, halfW, rgb, alpha, zOff) {
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    function pushV(r, t, dz, vertAlpha) {
      const z = r * zSlope + Math.sin(r * 3.71 + seedIdx) * 0.09;
      const y = s * r - c * t;
      positions.push(c * r + s * t, y > 0 ? y * 0.64 : y, z + dz + zOff);
      inks.push(rgb[0], rgb[1], rgb[2], vertAlpha * alpha);
    }
    const midR = innerR + (outerR - innerR) * 0.28;
    const tipMid = outerR * 0.73;
    pushV(innerR, 0, 0, 0.42);
    pushV(midR, halfW, 0, 1.0);
    pushV(midR, -halfW * 0.87, 0, 1.0);

    pushV(midR, halfW, 0, 1.0);
    pushV(midR, -halfW * 0.87, 0, 1.0);
    pushV(outerR, -halfW * 0.38, 0.05, 0.25);

    pushV(tipMid, -halfW * 0.61, 0.015, 0.72);
    pushV(midR, halfW * 0.25, 0, 0.94);
    pushV(outerR * 1.08, -halfW * 0.91, 0.06, 0.0);
  }

  let coreVertCount = 0;
  for (let i = 0; i < 39; i++) {
    if (i === 14) coreVertCount = positions.length / 3;
    const angle = i * 2.3999632;
    const outerR = rand(0.40, 0.96) + (i % 7 === 0 ? 0.28 : 0);
    const inkDark = [0.012, 0.016, 0.028];
    const halfW = rand(0.026, 0.092);
    const zSlope = rand(-0.38, 0.72);
    const innerR = rand(0.075, 0.26);

    addSpike(angle, innerR, outerR, i, zSlope, halfW, inkDark, 0.96, 0);
    addSpike(angle + 0.017, innerR + 0.026, outerR * 0.88, i, zSlope, halfW * 0.56, [1.55, 1.38, 1.18], 1.0, 0.03);
    if (i % 2 === 1) {
      addSpike(angle + 0.11, outerR * 0.79, outerR * 1.14, i, zSlope, halfW * 0.36, inkDark, 0.90, 0);
    }
  }
  const standardRange = { start: 0, count: positions.length / 3 };

  // Heavy / Finisher / Crit burst: compact core + 4 curving flame-lash crescents (im())
  const heavyStart = positions.length / 3;
  for (let i = 0; i < coreVertCount * 3; i++) positions.push(positions[i] * 0.78);
  for (let i = 0; i < coreVertCount * 4; i++) inks.push(inks[i]);

  const inkBlack = [0.012, 0.014, 0.026];
  const fieryMid = [1.58, 0.46, 0.06];
  const coreWhite = [1.65, 1.50, 1.30];

  function addCurvedLash(dx, dy, bend) {
    function addRibbonLayer(t0, t1, offset, halfW, rgb, alpha) {
      function emit(step, side) {
        const p = step / 6;
        const m = t0 + p * (t1 - t0);
        const bulge = Math.sin(Math.PI * p);
        const g = offset + side * halfW * bulge * (step === 4 ? 0.42 : 1.0);
        const rad = 0.14 + m * (1.46 - 0.60 * m) + g;
        positions.push(dx * rad, dy * rad, 0.12 - bend * m * m + g * 0.48);
        inks.push(rgb[0], rgb[1], rgb[2], alpha * (0.28 + 0.72 * bulge));
      }
      for (let step = 0; step < 6; step++) {
        emit(step, -1);
        emit(step, 1);
        emit(step + 1, -1);
        emit(step + 1, -1);
        emit(step, 1);
        emit(step + 1, 1);
      }
    }
    addRibbonLayer(0.03, 1.08, -0.022, 0.095, inkBlack, 0.92);
    addRibbonLayer(0.02, 1.02, 0.0, 0.068, fieryMid, 0.96);
    addRibbonLayer(0.05, 0.80, 0.022, 0.038, coreWhite, 0.90);
    addRibbonLayer(0.42, 1.18, 0.122, 0.015, coreWhite, 0.84);
  }

  addCurvedLash(0.56, -0.60, 1.18);
  addCurvedLash(-0.55, -0.34, 1.26);
  addCurvedLash(0.40, 0.06, 0.86);
  addCurvedLash(-0.49, 0.22, 0.68);
  const heavyRange = { start: heavyStart, count: positions.length / 3 - heavyStart };

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.Float32BufferAttribute(positions, 3);
  const inkAttr = new THREE.Float32BufferAttribute(inks, 4);
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("aInk", inkAttr);
  geometry.setDrawRange(standardRange.start, standardRange.count);

  return { geometry, standardRange, heavyRange };
}

function createRibbonStripMesh(THREE, segments, material) {
  const vertCount = 2 * (segments + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const strengths = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(segments * 6);
  for (let i = 0; i < segments; i++) {
    const base = i * 2;
    const off = i * 6;
    indices[off] = base;
    indices[off + 1] = base + 1;
    indices[off + 2] = base + 2;
    indices[off + 3] = base + 2;
    indices[off + 4] = base + 1;
    indices[off + 5] = base + 3;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  const strAttr = new THREE.BufferAttribute(strengths, 2);
  if (typeof posAttr.setUsage === "function" && THREE.DynamicDrawUsage !== undefined) {
    posAttr.setUsage(THREE.DynamicDrawUsage);
  }
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("uv", uvAttr);
  geometry.setAttribute("aStrength", strAttr);
  if (typeof geometry.setIndex === "function") {
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  if (typeof geometry.setDrawRange === "function") {
    geometry.setDrawRange(0, 0);
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 16;

  return {
    mesh,
    geometry,
    posAttr,
    uvAttr,
    strAttr,
    segments,
    setPoint(idx, x, y, z, rx, ry, rz, u, opacity) {
      const p = idx * 2;
      posAttr.setXYZ(p, x - rx, y - ry, z - rz);
      posAttr.setXYZ(p + 1, x + rx, y + ry, z + rz);
      uvAttr.setXY(p, u, -1);
      uvAttr.setXY(p + 1, u, 1);
      strAttr.setXY(p, opacity, 0);
      strAttr.setXY(p + 1, opacity, 0);
    },
    commit(pointCount) {
      const active = pointCount > 1;
      mesh.visible = active;
      if (active) {
        if (typeof geometry.setDrawRange === "function") {
          geometry.setDrawRange(0, 6 * (pointCount - 1));
        }
        posAttr.needsUpdate = true;
        uvAttr.needsUpdate = true;
        strAttr.needsUpdate = true;
      }
    },
  };
}

function createBrushMaterial(THREE) {
  if (typeof THREE.ShaderMaterial === "function" && typeof THREE.Color === "function") {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(MELEE_FINISH_COLORS.plain) },
        uMode: { value: 0 },
        uWipe: { value: 1 },
      },
      vertexShader: BRUSH_VERTEX_SHADER,
      fragmentShader: BRUSH_FRAGMENT_SHADER,
    });
  }
  return new THREE.MeshBasicMaterial({
    color: MELEE_FINISH_COLORS.plain,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createImpactMaterial(THREE) {
  if (typeof THREE.ShaderMaterial === "function" && typeof THREE.Color === "function") {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCoverage: { value: 0 },
        uWash: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: IMPACT_VERTEX_SHADER,
      fragmentShader: IMPACT_FRAGMENT_SHADER,
    });
  }
  return new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export class MeleeAttackVfxManager {
  constructor(THREE, scene, {
    slashPoolSize = 10,
    impactPoolSize = 8,
    sparkPoolSize = 48,
    lowQuality = () => false,
    reducedMotion = () => false,
  } = {}) {
    this.THREE = THREE;
    this.scene = scene;
    this._lowQuality = typeof lowQuality === "function" ? lowQuality : () => Boolean(lowQuality);
    this._reducedMotion = typeof reducedMotion === "function" ? reducedMotion : () => Boolean(reducedMotion);

    this._clock = 0;
    this._combos = new Map();

    this._slashSlots = [];
    this._impactSlots = [];
    this._sparkSlots = [];
    this._slashCursor = 0;
    this._impactCursor = 0;
    this._sparkCursor = 0;

    this._impactGeo = null;
    this._standardRange = { start: 0, count: 0 };
    this._heavyRange = { start: 0, count: 0 };
    this._sparkGeo = null;

    if (THREE && scene) {
      this._initPools(slashPoolSize, impactPoolSize, sparkPoolSize);
    }
  }

  _initPools(slashPoolSize, impactPoolSize, sparkPoolSize) {
    const THREE = this.THREE;

    for (let i = 0; i < slashPoolSize; i++) {
      const mat = createBrushMaterial(THREE);
      const strip = createRibbonStripMesh(THREE, MELEE_SLASH_SEGMENTS, mat);
      this.scene.add(strip.mesh);
      this._slashSlots.push({
        active: false,
        kind: "arc",
        age: 0,
        duration: 0.23,
        strip,
        material: mat,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        radius: 3.0,
        widthScale: 1.0,
        tilt: 0.38,
        side: 1,
        sweepSpan: 3.45,
        finisher: false,
        color: MELEE_FINISH_COLORS.plain,
      });
    }

    if (typeof THREE.BufferGeometry === "function" && typeof THREE.Float32BufferAttribute === "function") {
      const built = buildImpactStarburstGeometry(THREE);
      this._impactGeo = built.geometry;
      this._standardRange = built.standardRange;
      this._heavyRange = built.heavyRange;
    } else if (typeof THREE.RingGeometry === "function") {
      this._impactGeo = new THREE.RingGeometry(0.4, 1.4, 12);
    }

    for (let i = 0; i < impactPoolSize; i++) {
      const mat = createImpactMaterial(THREE);
      const mesh = new THREE.Mesh(this._impactGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 17;
      if (mesh.rotation && "order" in mesh.rotation) {
        mesh.rotation.order = "YXZ";
      }
      this.scene.add(mesh);
      this._impactSlots.push({
        active: false,
        age: 0,
        duration: 0.145,
        mesh,
        material: mat,
        scale: 1.8,
        side: 1,
        heavy: false,
        color: 0xffffff,
      });
    }

    if (typeof THREE.BoxGeometry === "function") {
      this._sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 1.45);
    } else if (typeof THREE.SphereGeometry === "function") {
      this._sparkGeo = new THREE.SphereGeometry(0.14, 6, 4);
    }

    for (let i = 0; i < sparkPoolSize; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfff0c2,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this._sparkGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 18;
      this.scene.add(mesh);
      this._sparkSlots.push({
        active: false,
        age: 0,
        duration: 0.24,
        mesh,
        material: mat,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        length: 0.7,
        thickness: 1.0,
      });
    }
  }

  /**
   * Advances and returns the 3-hit combo profile (0 -> 1 -> 2 -> 0) for an actor.
   */
  advanceCombo(actorId = "local") {
    const key = String(actorId || "local");
    const prev = this._combos.get(key);
    let nextIdx = 0;
    if (prev && (this._clock - prev.at) <= MELEE_COMBO_WINDOW_SEC) {
      nextIdx = (prev.index + 1) % MELEE_COMBO_PROFILES.length;
    }
    this._combos.set(key, { index: nextIdx, at: this._clock });
    return MELEE_COMBO_PROFILES[nextIdx];
  }

  getComboIndex(actorId = "local") {
    const entry = this._combos.get(String(actorId || "local"));
    if (!entry || (this._clock - entry.at) > MELEE_COMBO_WINDOW_SEC) return 0;
    return entry.index;
  }

  _acquireSlashSlot() {
    if (!this._slashSlots.length) return null;
    for (let i = 0; i < this._slashSlots.length; i++) {
      const idx = (this._slashCursor + i) % this._slashSlots.length;
      if (!this._slashSlots[idx].active) {
        this._slashCursor = (idx + 1) % this._slashSlots.length;
        return this._slashSlots[idx];
      }
    }
    const slot = this._slashSlots[this._slashCursor];
    this._slashCursor = (this._slashCursor + 1) % this._slashSlots.length;
    return slot;
  }

  _acquireImpactSlot() {
    if (!this._impactSlots.length) return null;
    for (let i = 0; i < this._impactSlots.length; i++) {
      const idx = (this._impactCursor + i) % this._impactSlots.length;
      if (!this._impactSlots[idx].active) {
        this._impactCursor = (idx + 1) % this._impactSlots.length;
        return this._impactSlots[idx];
      }
    }
    const slot = this._impactSlots[this._impactCursor];
    this._impactCursor = (this._impactCursor + 1) % this._impactSlots.length;
    return slot;
  }

  _acquireSparkSlot() {
    if (!this._sparkSlots.length) return null;
    for (let i = 0; i < this._sparkSlots.length; i++) {
      const idx = (this._sparkCursor + i) % this._sparkSlots.length;
      if (!this._sparkSlots[idx].active) {
        this._sparkCursor = (idx + 1) % this._sparkSlots.length;
        return this._sparkSlots[idx];
      }
    }
    const slot = this._sparkSlots[this._sparkCursor];
    this._sparkCursor = (this._sparkCursor + 1) % this._sparkSlots.length;
    return slot;
  }

  _configureSlashMaterial(slot, colorHex, isFinisher) {
    const mat = slot.material;
    if (mat?.uniforms) {
      mat.uniforms.uColor.value.setHex(colorHex);
      mat.uniforms.uMode.value = isFinisher ? 1.0 : 0.0;
      mat.uniforms.uWipe.value = 0.08;
    } else if (mat?.color?.setHex) {
      mat.color.setHex(colorHex);
    }
  }

  /**
   * Spawns a sweeping anime sumi-e crescent slash ribbon in front of an attacking character.
   * Combo 3 automatically adds Shibuya Rumble's vertical cross-cleave arc (`x()`).
   */
  spawnSwing({
    actorId = "local",
    x = 0,
    y = 0,
    z = 0,
    yaw = 0,
    heightOffset = 2.0,
    weapon = "Sword",
    weaponMeta = null,
    finish = "plain",
    combo = null,
    scaleMultiplier = 1.0,
  } = {}) {
    if (!this._slashSlots.length) return null;
    const profile = Number.isInteger(combo)
      ? MELEE_COMBO_PROFILES[((combo % 3) + 3) % 3]
      : this.advanceCombo(actorId);
    const style = resolveWeaponVfxStyle(weapon, weaponMeta, finish);
    const reduced = this._reducedMotion();
    const mult = Math.max(0.4, Number(scaleMultiplier) || 1.0);
    const isFinisher = Boolean(profile.finisher || style.isGolden || (style.isHeavy && profile.index === 2));

    const primary = this._acquireSlashSlot();
    if (!primary) return null;
    primary.active = true;
    primary.kind = "arc";
    primary.age = 0;
    primary.duration = (reduced ? 0.16 : profile.duration) * style.speedScale;
    primary.x = Number(x) || 0;
    primary.y = (Number(y) || 0) + (Number(heightOffset) || 2.0);
    primary.z = Number(z) || 0;
    primary.yaw = Number(yaw) || 0;
    primary.radius = style.radius * profile.scale * mult;
    primary.widthScale = style.widthScale * (isFinisher ? 1.16 : 1.0);
    primary.tilt = profile.tilt;
    primary.side = profile.side;
    primary.sweepSpan = profile.sweepSpan;
    primary.finisher = isFinisher;
    primary.color = isFinisher && finish === "plain" ? 0xffb338 : style.color;
    this._configureSlashMaterial(primary, primary.color, primary.finisher);
    this._updateSlashSlot(primary, 0);

    // Hit 3 (Finisher) or Heavy Cleave adds Shibuya's dramatic vertical cross-lash ribbon (x())
    if (!reduced && !this._lowQuality() && (profile.crossArc || style.isHeavy)) {
      const cross = this._acquireSlashSlot();
      if (cross && cross !== primary) {
        cross.active = true;
        cross.kind = "cross";
        cross.age = 0;
        cross.duration = primary.duration * 0.88;
        cross.x = primary.x;
        cross.y = primary.y + 0.15;
        cross.z = primary.z;
        cross.yaw = primary.yaw;
        cross.radius = primary.radius * 0.92;
        cross.widthScale = primary.widthScale * 0.88;
        cross.tilt = profile.side * 0.95;
        cross.side = -profile.side;
        cross.sweepSpan = 4.2;
        cross.finisher = isFinisher;
        cross.color = isFinisher ? 0xff9e2c : style.color;
        this._configureSlashMaterial(cross, cross.color, isFinisher);
        this._updateSlashSlot(cross, 0);
      }
    }

    return { combo: profile.index, finisher: isFinisher, color: primary.color };
  }

  /**
   * Spawns Shibuya Rumble's 3D anime starburst ink-and-spark splash + flying sparks on melee hit.
   */
  spawnImpact({
    x = 0,
    y = 0,
    z = 0,
    yaw = 0,
    color = 0xffe4b8,
    heavy = false,
    crit = false,
    combo = 0,
    guarded = false,
    scale = 1.0,
  } = {}) {
    const px = Number(x) || 0;
    const py = Number(y) || 0;
    const pz = Number(z) || 0;
    const facing = Number(yaw) || 0;
    const side = (Number(combo) || 0) === 1 ? -1 : 1;
    const isHeavyBurst = Boolean(heavy || crit || combo === 2);
    const reduced = this._reducedMotion();

    const slot = this._acquireImpactSlot();
    if (slot) {
      slot.active = true;
      slot.age = 0;
      slot.duration = reduced ? 0.10 : (isHeavyBurst ? 0.175 : 0.145);
      slot.heavy = isHeavyBurst;
      slot.side = side;
      slot.scale = (isHeavyBurst ? 3.35 : guarded ? 2.45 : 2.75) * Math.max(0.5, Number(scale) || 1.0);
      slot.color = crit ? 0xffa822 : guarded ? 0xff9828 : (Number(color) || 0x3ec6ff);

      slot.mesh.position.set(px, py, pz);
      slot.mesh.rotation.x = 0.08;
      slot.mesh.rotation.y = facing + side * (isHeavyBurst ? 0.34 : 0.22);
      slot.mesh.rotation.z = (isHeavyBurst ? 0.22 : 0.42) * side;

      const range = isHeavyBurst ? this._heavyRange : this._standardRange;
      slot.mesh.onBeforeRender = () => {
        if (this._impactGeo && typeof this._impactGeo.setDrawRange === "function" && range.count > 0) {
          this._impactGeo.setDrawRange(range.start, range.count);
        }
      };

      if (slot.material?.uniforms) {
        slot.material.uniforms.uCoverage.value = 1.0;
        slot.material.uniforms.uWash.value.setHex(slot.color);
      } else if (slot.material?.color?.setHex) {
        slot.material.color.setHex(slot.color);
        slot.material.opacity = 0.92;
      }

      slot.mesh.scale.set(slot.scale * 0.85, slot.scale * 0.85, slot.scale * 0.85);
      slot.mesh.visible = true;
    }

    // Directional high-velocity anime sparks (S())
    if (!reduced) {
      const baseCount = guarded ? 18 : isHeavyBurst ? 16 : 11;
      const count = this._lowQuality() ? Math.max(4, Math.floor(baseCount * 0.45)) : baseCount;
      this.spawnSparks({
        x: px,
        y: py,
        z: pz,
        yaw: facing,
        count,
        speed: guarded ? 15.5 : isHeavyBurst ? 13.5 : 10.5,
        color: crit || guarded ? 0xffc652 : color,
      });
    }

    return Boolean(slot);
  }

  /**
   * Spawns Shibuya Rumble's twin crossed golden parry arcs + radiant spark shower (A()).
   */
  spawnParry({ x = 0, y = 0, z = 0, yaw = 0, perfect = true } = {}) {
    const px = Number(x) || 0;
    const py = Number(y) || 0;
    const pz = Number(z) || 0;
    const facing = Number(yaw) || 0;
    const color = perfect ? 0xffb336 : 0x7fd8ff;

    this.spawnImpact({
      x: px,
      y: py,
      z: pz,
      yaw: facing,
      color,
      heavy: perfect,
      crit: perfect,
      guarded: true,
      scale: perfect ? 1.18 : 0.82,
    });

    if (perfect && !this._reducedMotion()) {
      for (const side of [-1, 1]) {
        const slot = this._acquireSlashSlot();
        if (!slot) break;
        slot.active = true;
        slot.kind = "parry";
        slot.age = 0;
        slot.duration = 0.19;
        slot.x = px;
        slot.y = py;
        slot.z = pz;
        slot.yaw = facing;
        slot.radius = 2.65;
        slot.widthScale = 0.82;
        slot.tilt = side * 0.72;
        slot.side = side;
        slot.sweepSpan = 2.2;
        slot.finisher = true;
        slot.color = 0xffae34;
        this._configureSlashMaterial(slot, 0xffae34, true);
        this._updateSlashSlot(slot, 0);
      }
    }

    return true;
  }

  /**
   * Launches directional velocity-stretched spark streaks from a contact point.
   */
  spawnSparks({
    x = 0,
    y = 0,
    z = 0,
    yaw = 0,
    count = 12,
    speed = 11,
    color = 0xffe49e,
  } = {}) {
    if (!this._sparkSlots.length) return 0;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    let spawned = 0;

    for (let i = 0; i < count; i++) {
      const slot = this._acquireSparkSlot();
      if (!slot) break;
      const frac = count > 1 ? i / count : 0.5;
      const golden = (i * 2.3999632 + this._clock * 7.1) % (Math.PI * 2);
      const fwd = (0.35 + 0.75 * ((Math.sin(golden * 3.1) + 1) * 0.5)) * speed;
      const lateral = Math.cos(golden) * speed * 0.78;
      const up = (0.18 + 0.85 * Math.abs(Math.sin(golden * 1.7))) * (speed * 0.62);

      slot.active = true;
      slot.age = 0;
      slot.duration = 0.14 + 0.16 * frac;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = sinY * fwd + cosY * lateral;
      slot.vy = up;
      slot.vz = cosY * fwd - sinY * lateral;
      slot.length = 0.55 + 0.65 * (1 - frac);
      slot.thickness = 0.75 + 0.55 * (i % 3 === 0 ? 1 : 0.45);

      const sparkColor = i % 3 === 0 ? 0xffa220 : color;
      slot.material?.color?.setHex?.(sparkColor);
      if (slot.material) slot.material.opacity = 1.0;

      slot.mesh.position.set(x, y, z);
      slot.mesh.scale.set(slot.thickness, slot.thickness, slot.length);
      slot.mesh.rotation.y = Math.atan2(slot.vx, slot.vz);
      slot.mesh.visible = true;
      spawned++;
    }
    return spawned;
  }

  _updateSlashSlot(slot, progress) {
    const p = clamp(progress, 0, 1);
    const sinY = Math.sin(slot.yaw);
    const cosY = Math.cos(slot.yaw);
    const segs = slot.strip.segments;

    if (slot.material?.uniforms) {
      // Rapid heel-to-tip slash draw wipe in first 36% of swing
      slot.material.uniforms.uWipe.value = clamp(0.18 + p * 2.9, 0.08, 1.35);
    }

    if (slot.kind === "parry") {
      // Twin golden arcs bursting symmetrically left/right from shield (A())
      const ease = 1 - (1 - p) * (1 - p);
      const side = slot.side;
      const nx = side * cosY;
      const nz = -side * sinY;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const d = 0.32 * p + u * (0.38 + 0.52 * ease);
        const d2 = d * d;
        const lat = d * slot.radius * (side > 0 ? 1.12 : 1.02);
        const fwd = (0.72 * d - 0.92 * d2) * slot.radius * 0.68;
        const h = 0.34 * slot.widthScale * (1 - p) * (0.55 + u * 0.65);
        const px = slot.x + nx * lat + sinY * fwd;
        const py = slot.y + side * 0.78 * d * slot.radius * 0.55 + 0.16 * d2 * slot.radius;
        const pz = slot.z + nz * lat + cosY * fwd;
        slot.strip.setPoint(i, px, py, pz, sinY * h, h, cosY * h, u, 1.95 * (1 - p));
      }
      slot.strip.commit(segs + 1);
      return;
    }

    if (slot.kind === "cross") {
      // Secondary vertical / diagonal counter-cleave ribbon on Combo 3 / Heavy (x())
      const ease = 1 - (1 - p) * (1 - p);
      const r = slot.radius * (0.36 + 0.68 * ease);
      const side = slot.side;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = (u - 0.5) * slot.sweepSpan;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const fwd = slot.radius * (0.34 + 0.76 * ease + 0.32 * (1 - cosA));
        const lat = side * r * cosA * 0.45;
        const vy = r * sinA * 0.78;
        const halfW = 0.24 * slot.radius * slot.widthScale * Math.sin(u * Math.PI) * (0.65 + 0.35 * (1 - p));
        const px = slot.x + sinY * fwd + cosY * lat;
        const py = slot.y + vy;
        const pz = slot.z + cosY * fwd - sinY * lat;
        slot.strip.setPoint(i, px, py, pz, sinY * halfW, 0.18 * halfW, cosY * halfW, u, 1.85 * (1 - p));
      }
      slot.strip.commit(segs + 1);
      return;
    }

    // Primary Shibuya Rumble sweeping sumi-e crescent arc (b())
    const ease = 1 - (1 - p) * (1 - p) * (1 - p);
    const arcRadius = slot.radius * (0.48 + 0.86 * ease);
    const dir = slot.side >= 0 ? 1 : -1;
    const opacityBase = (slot.finisher ? 1.92 : 1.58) * (1 - p * p);

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = ((u - 0.5) * dir) * slot.sweepSpan;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const lat = sinT * arcRadius;
      const fwd = slot.radius * (ease * 0.48 + cosT * 0.82 + 0.08);
      const px = slot.x + sinY * fwd + cosY * lat;
      const pz = slot.z + cosY * fwd - sinY * lat;
      const py = slot.y + lat * slot.tilt + (0.08 - 0.16 * cosT) * slot.radius;

      const bell = Math.sin(Math.PI * u);
      const halfW = slot.radius * slot.widthScale * ((0.20 + 0.11 * p) * (0.30 + 0.70 * bell));
      slot.strip.setPoint(
        i,
        px,
        py,
        pz,
        sinY * halfW * 1.15,
        0.54 * halfW,
        cosY * halfW * 1.15,
        u,
        opacityBase,
      );
    }
    slot.strip.commit(segs + 1);
  }

  update(dt) {
    const step = Math.max(0, Math.min(0.1, Number(dt) || 0));
    this._clock += step;

    // 1. Update sweeping anime brush slash ribbons
    for (let i = 0; i < this._slashSlots.length; i++) {
      const slot = this._slashSlots[i];
      if (!slot.active) continue;
      slot.age += step;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.strip.commit(0);
        continue;
      }
      this._updateSlashSlot(slot, slot.age / slot.duration);
    }

    // 2. Update 3D starburst ink-and-spark impacts
    for (let i = 0; i < this._impactSlots.length; i++) {
      const slot = this._impactSlots[i];
      if (!slot.active) continue;
      slot.age += step;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const p = slot.age / slot.duration;
      const cov = 1 - p * p;
      const s = slot.scale * (0.85 + p * 0.78);
      if (slot.heavy) {
        slot.mesh.scale.set(s, s * 0.93, slot.scale * (0.76 + p * 0.62));
      } else {
        slot.mesh.scale.set(s, s * (0.76 - 0.28 * p), s * 0.88);
      }
      if (slot.material?.uniforms) {
        slot.material.uniforms.uCoverage.value = cov;
      } else if (slot.material) {
        slot.material.opacity = 0.92 * cov;
      }
    }

    // 3. Update directional impact sparks
    for (let i = 0; i < this._sparkSlots.length; i++) {
      const slot = this._sparkSlots[i];
      if (!slot.active) continue;
      slot.age += step;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const p = slot.age / slot.duration;
      const drag = Math.exp(-3.4 * step);
      slot.vx *= drag;
      slot.vz *= drag;
      slot.vy -= 18.0 * step;
      slot.x += slot.vx * step;
      slot.y += slot.vy * step;
      slot.z += slot.vz * step;

      slot.mesh.position.set(slot.x, slot.y, slot.z);
      const fade = 1 - p;
      const len = Math.max(0.18, slot.length * (0.35 + 0.85 * fade));
      const thick = Math.max(0.18, slot.thickness * (0.4 + 0.6 * fade));
      slot.mesh.scale.set(thick, thick, len);
      slot.mesh.rotation.y = Math.atan2(slot.vx, slot.vz);
      if (slot.material) {
        slot.material.opacity = fade * fade;
      }
    }
  }

  getActiveCount() {
    let slashes = 0;
    let impacts = 0;
    let sparks = 0;
    for (const s of this._slashSlots) if (s.active) slashes++;
    for (const s of this._impactSlots) if (s.active) impacts++;
    for (const s of this._sparkSlots) if (s.active) sparks++;
    return { slashes, impacts, sparks, total: slashes + impacts + sparks };
  }

  clear() {
    for (const slot of this._slashSlots) {
      slot.active = false;
      slot.strip.commit(0);
    }
    for (const slot of this._impactSlots) {
      slot.active = false;
      slot.mesh.visible = false;
    }
    for (const slot of this._sparkSlots) {
      slot.active = false;
      slot.mesh.visible = false;
    }
    this._combos.clear();
  }

  dispose() {
    this.clear();
    for (const slot of this._slashSlots) {
      this.scene?.remove?.(slot.strip.mesh);
      slot.strip.geometry?.dispose?.();
      slot.material?.dispose?.();
    }
    for (const slot of this._impactSlots) {
      this.scene?.remove?.(slot.mesh);
      slot.material?.dispose?.();
    }
    for (const slot of this._sparkSlots) {
      this.scene?.remove?.(slot.mesh);
      slot.material?.dispose?.();
    }
    this._impactGeo?.dispose?.();
    this._sparkGeo?.dispose?.();
    this._slashSlots.length = 0;
    this._impactSlots.length = 0;
    this._sparkSlots.length = 0;
    this._impactGeo = null;
    this._sparkGeo = null;
  }
}
