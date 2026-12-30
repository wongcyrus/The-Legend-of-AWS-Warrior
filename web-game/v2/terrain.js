/**
 * Deformable 3D Heightfield Terrain for The Legend of AWS Warrior V2.
 *
 * Replaces static 2-triangle ground planes with a real vertex-deformable heightfield
 * synchronized with Rapier3D's Heightfield collider so magic impacts (downward angled
 * beams, ground-grazing slashes, meteors, and domain shockwaves) physically carve
 * walkable 3D craters and trenches with raised ejecta rims, charred/molten vertex
 * shading, and automatic recovery back to original ground.
 */

export const MAX_CRATER_DEPTH = 5.2;
export const MAX_RIM_HEIGHT = 1.6;
export const CRATER_HOLD_SECONDS = 32;
export const CRATER_HEAL_SECONDS = 6;
const EMBER_COOL_SECONDS = 6.5;
const HEAL_PHYSICS_SYNC_INTERVAL = 0.25;

// Base ground uses Three.js r118 Material(hex) space to stay seamless with outer horizon skirts;
// crater bedrock/rim/ember are converted sRGB -> Linear so sRGBEncoding + ACES tone-mapping
// renders deep, dramatic, high-contrast dark charred craters and vivid molten fissures!
function srgbHexToLinearRgb(hex) {
  const toLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const n = Number(hex) || 0;
  return [
    toLin(((n >> 16) & 255) / 255),
    toLin(((n >> 8) & 255) / 255),
    toLin((n & 255) / 255),
  ];
}

const REALM_CRATER_PALETTES = {
  village:     { ground: 0x738e49, bedrock: 0x1c140e, rim: 0x453523, ember: 0xd9380a },
  mountains:   { ground: 0xd8e2e6, bedrock: 0x17202c, rim: 0x52677a, ember: 0x0ea5e9 },
  desert:      { ground: 0xe3c283, bedrock: 0x26180c, rim: 0x6b4724, ember: 0xea3c08 },
  dungeon:     { ground: 0x3f4552, bedrock: 0x0e1017, rim: 0x2e3442, ember: 0xc2320a },
  citadel:     { ground: 0x9fa8b2, bedrock: 0x181c24, rim: 0x414854, ember: 0xd94e06 },
  foundry:     { ground: 0x3a4257, bedrock: 0x0b0f1c, rim: 0x253147, ember: 0xf9550c },
  archipelago: { ground: 0xeed9a6, bedrock: 0x2b2013, rim: 0x735b36, ember: 0xd96b06 },
};

function hexToRgb(hex) {
  const n = Number(hex) || 0;
  return [
    ((n >> 16) & 255) / 255,
    ((n >> 8) & 255) / 255,
    (n & 255) / 255,
  ];
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

// Distance from point (px, pz) to an oriented rectangle centered at (cx, cz) with width/length rotated by angle (radians)
function inRotatedRect(px, pz, cx, cz, width, length, angle = 0) {
  const dx = px - cx;
  const dz = pz - cz;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Three.js PlaneGeometry rotated (-PI/2, 0, angle) maps local (x, y) -> world (x*c + y*s, -x*s + y*c)
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= width * 0.5 && Math.abs(lz) <= length * 0.5;
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function hash2D(x, z) {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Builds 4 horizon ground/ocean strips surrounding [-halfExtent, +halfExtent] out to ±outerHalf,
 * leaving a clean opening over the deformable heightfield so deep craters are never occluded.
 */
export function buildTerrainOuterSkirt(THREE, parent, material, halfExtent, outerHalf = 700, y = -0.08) {
  if (!THREE || !parent || !material || outerHalf <= halfExtent) return null;
  const group = new THREE.Group();
  const stripDepth = outerHalf - halfExtent;
  const fullWidth = outerHalf * 2;
  const innerSpan = halfExtent * 2;
  const addStrip = (w, d, cx, cz) => {
    const geo = new THREE.PlaneGeometry(w, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(cx, y, cz);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  // North (-Z) and South (+Z) full-width strips
  addStrip(fullWidth, stripDepth, 0, -(halfExtent + stripDepth * 0.5));
  addStrip(fullWidth, stripDepth, 0, +(halfExtent + stripDepth * 0.5));
  // West (-X) and East (+X) side strips filling the center band
  addStrip(stripDepth, innerSpan, -(halfExtent + stripDepth * 0.5), 0);
  addStrip(stripDepth, innerSpan, +(halfExtent + stripDepth * 0.5), 0);
  parent.add(group);
  return group;
}

export class DeformableTerrain {
  constructor(THREE, map, {
    low = false,
    segments = null,
    isProtected = null,
    secretPath = null,
  } = {}) {
    this.THREE = THREE;
    this.map = map || { id: "village", limit: 165, ground: 0x738e49 };
    this.mapId = this.map.id || "village";
    this.isProtected = typeof isProtected === "function" ? isProtected : () => false;
    this.secretPath = secretPath;

    const limit = Number(this.map.limit) || 165;
    this.halfExtent = limit + 20;
    this.size = this.halfExtent * 2;
    this.segments = Number.isInteger(segments) && segments >= 16 ? segments : (low ? 80 : 112);
    this.stride = this.segments + 1;
    this.cellSize = this.size / this.segments;
    this.vertexCount = this.stride * this.stride;

    this.heights = new Float32Array(this.vertexCount);
    this.scorch = new Float32Array(this.vertexCount);
    this.ember = new Float32Array(this.vertexCount);
    this.holdTimer = new Float32Array(this.vertexCount);
    this.baseColors = new Float32Array(this.vertexCount * 3);
    this.colors = new Float32Array(this.vertexCount * 3);
    this._rapierHeights = new Float32Array(this.vertexCount);
    this._activeIndices = new Set();

    this.physicsVersion = 0;
    this._healSyncAccum = 0;
    this._healDirtyPhysics = false;
    this._dirtyMesh = false;

    const pal = REALM_CRATER_PALETTES[this.mapId] || REALM_CRATER_PALETTES.village;
    this._groundRgb = hexToRgb(this.map.ground ?? pal.ground);
    this._bedrockRgb = srgbHexToLinearRgb(pal.bedrock);
    this._rimRgb = srgbHexToLinearRgb(pal.rim);
    this._emberRgb = srgbHexToLinearRgb(pal.ember);

    this._bakeBaseColors();
    this.colors.set(this.baseColors);

    this.geometry = null;
    this.material = null;
    this.mesh = null;
    this._buildMesh();
  }

  _vertexCoords(cx, rz) {
    return [
      -this.halfExtent + cx * this.cellSize,
      -this.halfExtent + rz * this.cellSize,
    ];
  }

  _bakeBaseColors() {
    const id = this.mapId;
    const limit = Number(this.map.limit) || 165;
    const base = this._groundRgb;
    const roadVillage = hexToRgb(0xc1ac7c);
    const secretVillage = hexToRgb(0x9b9767);
    const squareVillage = hexToRgb(0xcdbb94);
    const trailDesert = hexToRgb(0xb99a64);
    const trailSnow = hexToRgb(0xb0b9ba);
    const tileLight = hexToRgb(0x586171);
    const tileDark = hexToRgb(0x4b5362);
    const citadelRoad = hexToRgb(0x88919b);
    const citadelPlaza = hexToRgb(0x9aa3ad);
    const foundryDeck = hexToRgb(0x2d3850);
    const foundryLine = hexToRgb(0x3f5173);
    const foundryCore = hexToRgb(0x22304c);
    const foundryCyan = hexToRgb(0x2da9d6);
    const boardwalk = hexToRgb(0x9b764e);

    for (let rz = 0; rz < this.stride; rz++) {
      for (let cx = 0; cx < this.stride; cx++) {
        const idx = rz * this.stride + cx;
        const [x, z] = this._vertexCoords(cx, rz);
        let rgb = base;

        if (id === "village") {
          const onRoad =
            inRotatedRect(x, z, 0, 0, 10, 310, 0) ||
            inRotatedRect(x, z, 0, 0, 142, 10, 0) ||
            inRotatedRect(x, z, -68, -51, 9, 172, Math.atan2(1, 0.75)) ||
            inRotatedRect(x, z, 65, -55, 9, 170, -Math.atan2(1, 0.85)) ||
            inRotatedRect(x, z, -68, 51, 9, 172, -Math.atan2(1, 0.75)) ||
            inRotatedRect(x, z, 65, 51, 9, 170, Math.atan2(1, 0.785));
          if (Math.hypot(x, z) <= 23.5) {
            rgb = squareVillage;
          } else if (onRoad) {
            rgb = roadVillage;
          } else if (Array.isArray(this.secretPath) && this.secretPath.length === 2) {
            const [a, b] = this.secretPath;
            if (distToSegment(x, z, a.x, a.z, b.x, b.z) <= 2.2) rgb = secretVillage;
          }
        } else if (id === "mountains" || id === "desert") {
          const trail = id === "desert" ? trailDesert : trailSnow;
          if ((Math.abs(x) <= 7.5 && Math.abs(z) <= limit) ||
              (Math.abs(z + 70) <= 6.5 && Math.abs(x) <= limit * 0.85)) {
            rgb = trail;
          }
        } else if (id === "dungeon") {
          if (Math.abs(x) <= 145 && Math.abs(z) <= 145) {
            const tx = Math.floor((x + 150) / 10);
            const tz = Math.floor((z + 150) / 10);
            rgb = ((tx + tz) & 1) === 0 ? tileLight : tileDark;
          }
        } else if (id === "citadel") {
          if (Math.hypot(x, z - 45) <= 24.5) {
            rgb = citadelPlaza;
          } else if ((Math.abs(x) <= 7.5 && Math.abs(z) <= limit) ||
              (Math.abs(z + 30) <= 6.5 && Math.abs(x) <= limit * 0.8)) {
            rgb = citadelRoad;
          }
        } else if (id === "foundry") {
          const d0 = Math.hypot(x, z);
          if (d0 <= 22.5) {
            rgb = Math.abs(d0 - 20.5) <= 1.8 ? foundryCyan : foundryCore;
          } else if (Math.abs(x) <= 15.5 || Math.abs(z) <= 15.5) {
            const onSeam = Math.abs(((x % 20) + 20) % 20 - 10) < 1.2 || Math.abs(((z % 20) + 20) % 20 - 10) < 1.2;
            rgb = onSeam ? foundryLine : foundryDeck;
          }
        } else if (id === "archipelago") {
          if ((Math.abs(x) <= 7.5 && Math.abs(z) <= limit) ||
              (Math.abs(z + 35) <= 6.0 && Math.abs(x) <= limit * 0.75)) {
            rgb = boardwalk;
          }
        }

        // Subtle organic micro-variation (±3%) so sculpted crater faces read clearly under lighting
        const micro = 0.97 + hash2D(cx * 0.73, rz * 0.91) * 0.06;
        const o = idx * 3;
        this.baseColors[o] = clamp(rgb[0] * micro, 0, 1);
        this.baseColors[o + 1] = clamp(rgb[1] * micro, 0, 1);
        this.baseColors[o + 2] = clamp(rgb[2] * micro, 0, 1);
      }
    }
  }

  _buildMesh() {
    const THREE = this.THREE;
    if (!THREE || typeof THREE.PlaneBufferGeometry !== "function" || typeof THREE.BufferAttribute !== "function") {
      return;
    }
    const geo = new THREE.PlaneBufferGeometry(this.size, this.size, this.segments, this.segments);
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute("color", new THREE.BufferAttribute(this.colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0, 0);
    mesh.receiveShadow = true;
    mesh.userData = { deformableTerrain: true };

    this.geometry = geo;
    this.material = mat;
    this.mesh = mesh;
  }

  _updateVertexColor(idx) {
    const o = idx * 3;
    const h = this.heights[idx];
    const s = this.scorch[idx];
    const e = this.ember[idx];
    let r = this.baseColors[o];
    let g = this.baseColors[o + 1];
    let b = this.baseColors[o + 2];

    if (h > 0.05) {
      // Raised ejecta rim: dark churned subsoil mixed with base ground for unmistakable crater silhouette
      const rimMix = clamp(h / (MAX_RIM_HEIGHT * 0.7), 0, 1) * 0.72;
      r = r * (1 - rimMix) + this._rimRgb[0] * rimMix;
      g = g * (1 - rimMix) + this._rimRgb[1] * rimMix;
      b = b * (1 - rimMix) + this._rimRgb[2] * rimMix;
    }
    if (s > 0.005 || h < -0.04) {
      const depthFactor = clamp(-h / 2.0, 0, 1);
      const darkMix = clamp(Math.max(s * 0.90, depthFactor * 0.96), 0, 0.97);
      r = r * (1 - darkMix) + this._bedrockRgb[0] * darkMix;
      g = g * (1 - darkMix) + this._bedrockRgb[1] * darkMix;
      b = b * (1 - darkMix) + this._bedrockRgb[2] * darkMix;
    }
    if (e > 0.01 && h < -0.9) {
      // Glowing molten/arcane core strictly in the deep center fissures (contrasts sharply against dark charred walls!)
      const heat = clamp(e * clamp((-h - 1.1) / 2.2, 0, 1) * 0.72, 0, 0.75);
      r = r * (1 - heat) + this._emberRgb[0] * heat;
      g = g * (1 - heat) + this._emberRgb[1] * heat;
      b = b * (1 - heat) + this._emberRgb[2] * heat;
    }

    this.colors[o] = clamp(r, 0, 1);
    this.colors[o + 1] = clamp(g, 0, 1);
    this.colors[o + 2] = clamp(b, 0, 1);
  }

  _syncVertexToGeometry(idx) {
    if (!this.geometry) return;
    const pos = this.geometry.attributes?.position;
    if (pos) pos.setY(idx, this.heights[idx]);
  }

  _commitGeometryChanges() {
    if (!this.geometry) return;
    const pos = this.geometry.attributes?.position;
    const col = this.geometry.attributes?.color;
    if (pos) pos.needsUpdate = true;
    if (col) col.needsUpdate = true;
    this.geometry.computeVertexNormals?.();
    this._dirtyMesh = false;
  }

  /**
   * Returns exact bilinearly interpolated height at world (x, z). O(1).
   */
  getHeightAt(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || this._activeIndices.size === 0) return 0;
    const gx = (x + this.halfExtent) / this.cellSize;
    const gz = (z + this.halfExtent) / this.cellSize;
    if (gx < 0 || gz < 0 || gx > this.segments || gz > this.segments) return 0;

    const x0 = Math.min(this.segments - 1, Math.floor(gx));
    const z0 = Math.min(this.segments - 1, Math.floor(gz));
    const fx = clamp(gx - x0, 0, 1);
    const fz = clamp(gz - z0, 0, 1);

    const i00 = z0 * this.stride + x0;
    const i10 = i00 + 1;
    const i01 = i00 + this.stride;
    const i11 = i01 + 1;

    const h0 = this.heights[i00] + (this.heights[i10] - this.heights[i00]) * fx;
    const h1 = this.heights[i01] + (this.heights[i11] - this.heights[i01]) * fx;
    return h0 + (h1 - h0) * fz;
  }

  /**
   * Returns column-major Float32Array matching Rapier3D's ColliderDesc.heightfield(nrows, ncols, heights, scale).
   * Verified empirically: rapierIndex = colX * stride + rowZ.
   */
  getRapierHeights() {
    const stride = this.stride;
    const src = this.heights;
    const dst = this._rapierHeights;
    for (let rz = 0; rz < stride; rz++) {
      const rowOff = rz * stride;
      for (let cx = 0; cx < stride; cx++) {
        dst[cx * stride + rz] = src[rowOff + cx];
      }
    }
    return dst;
  }

  /**
   * Relaxes steep steps between neighboring vertices inside the modified bounding box
   * so stacked/overlapping craters NEVER exceed ~29 deg (< 38 deg Rapier climb limit).
   */
  _relaxSlopes(minCx, maxCx, minRz, maxRz) {
    const maxStep = this.cellSize * 0.54; // atan(0.54) ≈ 28.4 deg < 38 deg MAX_CLIMB_ANGLE_RAD
    const x0 = Math.max(1, minCx - 1);
    const x1 = Math.min(this.segments - 1, maxCx + 1);
    const z0 = Math.max(1, minRz - 1);
    const z1 = Math.min(this.segments - 1, maxRz + 1);
    for (let pass = 0; pass < 3; pass++) {
      for (let rz = z0; rz <= z1; rz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const idx = rz * this.stride + cx;
          const h = this.heights[idx];
          if (h === 0 && !this._activeIndices.has(idx)) continue;
          const n1 = this.heights[idx - 1];
          const n2 = this.heights[idx + 1];
          const n3 = this.heights[idx - this.stride];
          const n4 = this.heights[idx + this.stride];
          const minN = Math.min(n1, n2, n3, n4);
          const maxN = Math.max(n1, n2, n3, n4);
          let clamped = h;
          if (clamped < maxN - maxStep) clamped = maxN - maxStep;
          if (clamped > minN + maxStep) clamped = minN + maxStep;
          if (clamped !== h) {
            this.heights[idx] = clamped;
            this._activeIndices.add(idx);
            this._syncVertexToGeometry(idx);
            this._updateVertexColor(idx);
          }
        }
      }
    }
  }

  /**
   * Carves a circular crater bowl with a raised ejecta rim, respecting climbable slope limits
   * (max slope <= ~28 deg), optional caster safe footing (so no spell drops the caster into a hole
   * under their own feet), and protected landmarks (gates, lake, intact structures).
   */
  carveCrater(cx, cz, radius, depth, { ember = 1.0, rimScale = 1.0, safeCenter = null } = {}) {
    if (!Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(radius) || radius < 2.2) {
      return { carvedCount: 0, maxDepth: 0, impactX: cx, impactZ: cz };
    }
    const rEff = clamp(radius, 3.5, 26.0);
    // Keep depth / radius <= 0.32 and relax vertex slopes so walls stay <= ~28 deg (100% climbable!)
    const dEff = clamp(Math.min(Number(depth) || 2.0, rEff * 0.32, MAX_CRATER_DEPTH), 0.5, MAX_CRATER_DEPTH);
    const rimH = Math.min(MAX_RIM_HEIGHT * 0.75, dEff * 0.18 * rimScale);
    const outerR = rEff * 1.45;
    const hasSafe = Boolean(
      safeCenter && Number.isFinite(safeCenter.x) && Number.isFinite(safeCenter.z) &&
      Number(safeCenter.radius) > 0,
    );
    const safeX = hasSafe ? Number(safeCenter.x) : 0;
    const safeZ = hasSafe ? Number(safeCenter.z) : 0;
    const safeR = hasSafe ? Number(safeCenter.radius) : 0;

    const minCx = Math.max(1, Math.floor((cx - outerR + this.halfExtent) / this.cellSize));
    const maxCx = Math.min(this.segments - 1, Math.ceil((cx + outerR + this.halfExtent) / this.cellSize));
    const minRz = Math.max(1, Math.floor((cz - outerR + this.halfExtent) / this.cellSize));
    const maxRz = Math.min(this.segments - 1, Math.ceil((cz + outerR + this.halfExtent) / this.cellSize));

    let carvedCount = 0;
    let deepest = 0;

    for (let rz = minRz; rz <= maxRz; rz++) {
      for (let cxIdx = minCx; cxIdx <= maxCx; cxIdx++) {
        const [vx, vz] = this._vertexCoords(cxIdx, rz);
        const dx = vx - cx;
        const dz = vz - cz;
        const dist = Math.hypot(dx, dz);
        if (dist > outerR) continue;
        if (this.isProtected(vx, vz)) continue;
        let safeScale = 1.0;
        if (hasSafe) {
          const sd = Math.hypot(vx - safeX, vz - safeZ);
          if (sd <= safeR) continue;
          if (sd < safeR + 4.0) {
            safeScale = smoothstep01((sd - safeR) / 4.0);
          }
        }

        const u = dist / rEff;
        const ang = Math.atan2(dz, dx);
        const organic = 1 + 0.09 * Math.sin(ang * 5 + cx * 0.3) * Math.cos(ang * 3 - cz * 0.25);

        let delta = 0;
        let scorchAdd = 0;
        let emberAdd = 0;
        if (u < 1.0) {
          const bowl = -dEff * Math.pow(1 - u * u, 1.2) * organic * safeScale;
          delta += bowl;
          scorchAdd = Math.pow(1 - u, 0.75) * safeScale;
          emberAdd = Math.pow(Math.max(0, 1 - u * 1.25), 1.4) * ember * safeScale;
        }
        if (u > 0.80 && u < 1.45 && rimH > 0.05) {
          const rim = rimH * Math.exp(-Math.pow((u - 1.12) / 0.24, 2)) * organic * safeScale;
          delta += rim;
          scorchAdd = Math.max(scorchAdd, 0.35 * Math.exp(-Math.pow((u - 1.08) / 0.26, 2)) * safeScale);
        }

        if (Math.abs(delta) < 0.03 && scorchAdd < 0.05) continue;

        const idx = rz * this.stride + cxIdx;
        const prevH = this.heights[idx];
        // Deepen bowls cumulatively up to -MAX_CRATER_DEPTH; raise rims only where ground isn't already deep pit
        let nextH = prevH;
        if (delta < 0) {
          nextH = Math.max(-MAX_CRATER_DEPTH, Math.min(prevH + delta * 0.55, delta));
        } else if (prevH > -0.6) {
          nextH = Math.min(MAX_RIM_HEIGHT, Math.max(prevH, delta));
        }

        this.heights[idx] = nextH;
        this.scorch[idx] = Math.min(1, Math.max(this.scorch[idx], scorchAdd));
        this.ember[idx] = Math.min(1, Math.max(this.ember[idx], emberAdd));
        this.holdTimer[idx] = CRATER_HOLD_SECONDS;
        this._activeIndices.add(idx);
        this._syncVertexToGeometry(idx);
        this._updateVertexColor(idx);
        carvedCount++;
        if (-nextH > deepest) deepest = -nextH;
      }
    }

    if (carvedCount > 0) {
      this._relaxSlopes(minCx, maxCx, minRz, maxRz);
      this._commitGeometryChanges();
      this.physicsVersion++;
    }
    return { carvedCount, maxDepth: deepest, impactX: cx, impactZ: cz };
  }

  /**
   * Flattens any existing depressed craters inside a circular zone back to ground level (y = 0).
   * Invoked when a Domain Expansion opens its flat pocket-dimension mirror/lacquer floor so the
   * player and monsters NEVER sink beneath the domain floor into an old crater underneath.
   */
  flattenRadius(cx, cz, radius) {
    if (!Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(radius) || radius <= 0 || this._activeIndices.size === 0) {
      return 0;
    }
    const rSq = radius * radius;
    let changed = 0;
    for (const idx of Array.from(this._activeIndices)) {
      const rz = Math.floor(idx / this.stride);
      const cxIdx = idx - rz * this.stride;
      const [vx, vz] = this._vertexCoords(cxIdx, rz);
      const dx = vx - cx;
      const dz = vz - cz;
      if (dx * dx + dz * dz > rSq) continue;
      if (this.heights[idx] !== 0 || this.scorch[idx] !== 0 || this.ember[idx] !== 0) {
        this.heights[idx] = 0;
        this.scorch[idx] = 0;
        this.ember[idx] = 0;
        this.holdTimer[idx] = 0;
        this._activeIndices.delete(idx);
        this._syncVertexToGeometry(idx);
        this._updateVertexColor(idx);
        changed++;
      }
    }
    if (changed > 0) {
      this._commitGeometryChanges();
      this.physicsVersion++;
    }
    return changed;
  }

  /**
   * High-level circular blast carver invoked by World.destroyInRadius().
   * - Domain Expansions & non-excavating arcane/ice/clone spells never dig pits beneath flat VFX floors.
   * - Self-centered radial shockwaves (almighty-push, susanoo-mecha, release-wave) preserve a safe
   *   footing under the caster and carve an outer ring of impact craters around them.
   * - Offset meteor/gravity impacts (titan-meteor, planetary-devastation, etc.) carve one iconic
   *   central crater at impact without spawning a back-side satellite crater under the caster's feet.
   */
  carveBlast(cx, cz, radius, power = 2, { spell = "", safeCenter = null } = {}) {
    const NO_CARVE_SPELLS = new Set([
      "shockwave", "storm", "fireball", "frost", "domain",
      "malevolent-shrine", "infinite-void",
      "cloudtrail-audit-matrix", "glacier-deep-archive", "omniscience", "time-rewind",
    ]);
    if (NO_CARVE_SPELLS.has(spell)) {
      return { carvedCount: 0, maxDepth: 0, impactX: cx, impactZ: cz };
    }
    const p = Number(power) || 1;
    const baseDepth = p >= 3 ? 4.6 : p >= 2 ? 3.2 : 1.5;

    // Self-centered radial shockwaves: keep safe footing under caster & blast craters in an outward ring!
    const RADIAL_RING_SPELLS = new Set(["almighty-push", "susanoo-mecha", "release-wave"]);
    if (RADIAL_RING_SPELLS.has(spell)) {
      const casterSafe = safeCenter || { x: cx, z: cz, radius: spell === "release-wave" ? 9.5 : 7.5 };
      const ringCount = spell === "release-wave" ? 6 : 4;
      const ringDist = clamp(radius * 0.52, 13.5, 38);
      const subR = clamp(radius * 0.19, 6.5, 13.0);
      const seed = (Math.abs(Math.round(cx * 3 + cz * 7)) % 360) * (Math.PI / 180);
      let totalCarved = 0;
      let maxD = 0;
      for (let i = 0; i < ringCount; i++) {
        const a = seed + (i / ringCount) * Math.PI * 2;
        const sub = this.carveCrater(
          cx + Math.cos(a) * ringDist,
          cz + Math.sin(a) * ringDist,
          subR,
          baseDepth * 0.82,
          { ember: 0.95, safeCenter: casterSafe },
        );
        totalCarved += sub.carvedCount;
        if (sub.maxDepth > maxD) maxD = sub.maxDepth;
      }
      return { carvedCount: totalCarved, maxDepth: maxD, impactX: cx, impactZ: cz };
    }

    // Forward-offset impact craters (titan-meteor, planetary-devastation, sqs-unlimited-queue, etc.):
    // Single iconic crater right at impact (never spawns a back-side satellite crater under caster!)
    const craterRadius = spell === "titan-meteor" || spell === "planetary-devastation"
      ? clamp(radius * 0.70, 6.0, 16.5)
      : clamp(radius * 0.45, 4.5, 13.5);
    const craterDepth = spell === "titan-meteor" || spell === "planetary-devastation"
      ? Math.max(baseDepth, 4.4)
      : baseDepth;
    return this.carveCrater(cx, cz, craterRadius, craterDepth, {
      ember: p >= 2 ? 1.0 : 0.65,
      safeCenter,
    });
  }

  /**
   * Carves a ground impact crater (when aiming downward from elevation) or a sculpted linear
   * blast trench/furrow (when firing ground-level beams/slashes). Never carves ground when
   * shooting upward into the sky.
   */
  carveCorridor(origin, forward, range, halfWidth, power = 2, { spell = "" } = {}) {
    const ox = Number(origin?.x), oz = Number(origin?.z);
    if (!Number.isFinite(ox) || !Number.isFinite(oz) || !Number.isFinite(range) || range <= 0) {
      return { carvedCount: 0, maxDepth: 0, impactX: ox || 0, impactZ: oz || 0 };
    }
    const oy = Number.isFinite(Number(origin?.y)) ? Number(origin.y) : 0;
    const fyRaw = Number.isFinite(Number(forward?.y)) ? Number(forward.y) : 0;
    const len3 = Math.hypot(forward?.x ?? 0, fyRaw, forward?.z ?? 0) || 1;
    const fx3 = (forward?.x ?? 0) / len3;
    const fy = fyRaw / len3;
    const fz3 = (forward?.z ?? 1) / len3;

    // Shooting upward into the sky -> never scar the ground
    if (fy > 0.10) {
      return { carvedCount: 0, maxDepth: 0, impactX: ox, impactZ: oz };
    }

    const p = Number(power) || 1;
    const depth = p >= 3 ? 3.8 : p >= 2 ? 2.3 : 1.1;
    const lenH = Math.hypot(forward?.x ?? 0, forward?.z ?? 0) || 1;
    const fx = (forward?.x ?? 0) / lenH;
    const fz = (forward?.z ?? 1) / lenH;

    // Case 1: Shooting DOWNWARD from elevation (e.g., mountain peak / pyramid / airborne aim)
    if (oy > 2.5 && fy < -0.05) {
      const tHit = oy / (-fy);
      if (tHit > range + 10) {
        return { carvedCount: 0, maxDepth: 0, impactX: ox, impactZ: oz };
      }
      const hitX = ox + fx3 * tHit;
      const hitZ = oz + fz3 * tHit;
      const impactRadius = clamp(Math.max(halfWidth * 0.95, 6.5), 5.5, 18.0);
      const impact = this.carveCrater(hitX, hitZ, impactRadius, Math.min(MAX_CRATER_DEPTH, depth * 1.25), { ember: 1.0 });
      // Also gouge a short skid trench forward from the ground pierce point
      const skidLen = clamp(Math.min(range - tHit, 22), 6, 22);
      const trench = this._carveLinearTrench(hitX, hitZ, fx, fz, 0, skidLen, clamp(halfWidth * 0.62, 3.8, 9.5), depth * 0.85);
      return {
        carvedCount: impact.carvedCount + trench.carvedCount,
        maxDepth: Math.max(impact.maxDepth, trench.maxDepth),
        impactX: hitX,
        impactZ: hitZ,
      };
    }

    // Elevated horizontal beam stays high above ground -> no ground scar
    if (oy > 4.0) {
      return { carvedCount: 0, maxDepth: 0, impactX: ox, impactZ: oz };
    }

    // Case 2: Ground-level beam/slash -> carve dramatic scorched trench starting cleanly ahead of hero's toes
    const trenchW = clamp(Math.max(halfWidth * 0.62, spell === "lightning" ? 3.2 : 4.2), 3.2, 10.5);
    const startAlong = Math.max(6.5, trenchW * 1.12);
    const endAlong = Math.min(range, 76);
    if (endAlong <= startAlong + 2) {
      return { carvedCount: 0, maxDepth: 0, impactX: ox, impactZ: oz };
    }
    const res = this._carveLinearTrench(ox, oz, fx, fz, startAlong, endAlong, trenchW, depth);
    return {
      ...res,
      impactX: ox + fx * Math.min(endAlong, startAlong + 16),
      impactZ: oz + fz * Math.min(endAlong, startAlong + 16),
    };
  }

  _carveLinearTrench(ox, oz, fx, fz, startAlong, endAlong, halfWidth, depth) {
    const wEff = clamp(halfWidth, 3.2, 11.0);
    const dEff = clamp(Math.min(depth, wEff * 0.42, MAX_CRATER_DEPTH), 0.45, MAX_CRATER_DEPTH);
    const rimH = Math.min(MAX_RIM_HEIGHT, dEff * 0.24);
    const outerW = wEff * 1.45;

    const sx = ox + fx * startAlong;
    const sz = oz + fz * startAlong;
    const ex = ox + fx * endAlong;
    const ez = oz + fz * endAlong;
    const pad = outerW + 4;

    const minX = Math.min(sx, ex) - pad;
    const maxX = Math.max(sx, ex) + pad;
    const minZ = Math.min(sz, ez) - pad;
    const maxZ = Math.max(sz, ez) + pad;

    const minCx = Math.max(1, Math.floor((minX + this.halfExtent) / this.cellSize));
    const maxCx = Math.min(this.segments - 1, Math.ceil((maxX + this.halfExtent) / this.cellSize));
    const minRz = Math.max(1, Math.floor((minZ + this.halfExtent) / this.cellSize));
    const maxRz = Math.min(this.segments - 1, Math.ceil((maxZ + this.halfExtent) / this.cellSize));

    const span = Math.max(1, endAlong - startAlong);
    let carvedCount = 0;
    let deepest = 0;

    for (let rz = minRz; rz <= maxRz; rz++) {
      for (let cxIdx = minCx; cxIdx <= maxCx; cxIdx++) {
        const [vx, vz] = this._vertexCoords(cxIdx, rz);
        const dx = vx - ox;
        const dz = vz - oz;
        const along = dx * fx + dz * fz;
        if (along < startAlong - wEff || along > endAlong + wEff) continue;

        const lateral = Math.abs(dx * fz - dz * fx);
        // Capsule-style end distance at start and end of trench
        let radialDist = lateral;
        if (along < startAlong) {
          radialDist = Math.hypot(lateral, startAlong - along);
        } else if (along > endAlong) {
          radialDist = Math.hypot(lateral, along - endAlong);
        }
        if (radialDist > outerW) continue;
        if (this.isProtected(vx, vz)) continue;

        const u = radialDist / wEff;
        const endTaper = smoothstep01((along - (startAlong - wEff * 0.5)) / (wEff * 0.9)) *
          smoothstep01(((endAlong + wEff * 0.5) - along) / (wEff * 0.9));
        const alongWave = 1 + 0.10 * Math.sin(along * 0.35 + vx * 0.15);

        let delta = 0;
        let scorchAdd = 0;
        let emberAdd = 0;
        if (u < 1.0) {
          delta += -dEff * Math.pow(1 - u * u, 1.3) * endTaper * alongWave;
          scorchAdd = Math.pow(1 - u, 0.75) * endTaper;
          emberAdd = Math.pow(Math.max(0, 1 - u * 1.25), 1.3) * endTaper;
        }
        if (u > 0.78 && u < 1.45 && rimH > 0.05) {
          delta += rimH * Math.exp(-Math.pow((u - 1.08) / 0.20, 2)) * endTaper * alongWave;
          scorchAdd = Math.max(scorchAdd, 0.35 * Math.exp(-Math.pow((u - 1.04) / 0.22, 2)) * endTaper);
        }
        if (Math.abs(delta) < 0.03 && scorchAdd < 0.05) continue;

        const idx = rz * this.stride + cxIdx;
        const prevH = this.heights[idx];
        let nextH = prevH;
        if (delta < 0) {
          nextH = Math.max(-MAX_CRATER_DEPTH, Math.min(prevH + delta * 0.5, delta));
        } else if (prevH > -0.6) {
          nextH = Math.min(MAX_RIM_HEIGHT, Math.max(prevH, delta));
        }

        this.heights[idx] = nextH;
        this.scorch[idx] = Math.min(1, Math.max(this.scorch[idx], scorchAdd));
        this.ember[idx] = Math.min(1, Math.max(this.ember[idx], emberAdd));
        this.holdTimer[idx] = CRATER_HOLD_SECONDS;
        this._activeIndices.add(idx);
        this._syncVertexToGeometry(idx);
        this._updateVertexColor(idx);
        carvedCount++;
        if (-nextH > deepest) deepest = -nextH;
      }
    }

    if (carvedCount > 0) {
      this._relaxSlopes(minCx, maxCx, minRz, maxRz);
      this._commitGeometryChanges();
      this.physicsVersion++;
    }
    return { carvedCount, maxDepth: deepest, length: span };
  }

  /**
   * Cools glowing molten embers and automatically heals carved craters back to y = 0
   * after CRATER_HOLD_SECONDS, keeping Rapier physics smoothly synchronized.
   */
  update(dt) {
    if (!dt || this._activeIndices.size === 0) return false;
    const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
    let meshChanged = false;
    let heightChanged = false;
    const healRate = 1 / CRATER_HEAL_SECONDS;
    const emberCoolRate = 1 / EMBER_COOL_SECONDS;

    for (const idx of this._activeIndices) {
      let vertChanged = false;
      if (this.ember[idx] > 0) {
        this.ember[idx] = Math.max(0, this.ember[idx] - step * emberCoolRate);
        vertChanged = true;
      }
      if (this.holdTimer[idx] > 0) {
        this.holdTimer[idx] = Math.max(0, this.holdTimer[idx] - step);
      } else {
        // Smoothly heal height & scorch back toward original ground
        const h = this.heights[idx];
        const s = this.scorch[idx];
        const hDelta = MAX_CRATER_DEPTH * healRate * step;
        const sDelta = healRate * step;
        const nextH = Math.abs(h) <= hDelta ? 0 : h - Math.sign(h) * hDelta;
        const nextS = s <= sDelta ? 0 : s - sDelta;
        if (nextH !== h) {
          this.heights[idx] = nextH;
          this._syncVertexToGeometry(idx);
          heightChanged = true;
          vertChanged = true;
        }
        if (nextS !== s) {
          this.scorch[idx] = nextS;
          vertChanged = true;
        }
        if (nextH === 0 && nextS === 0 && this.ember[idx] === 0) {
          this._activeIndices.delete(idx);
        }
      }
      if (vertChanged) {
        this._updateVertexColor(idx);
        meshChanged = true;
      }
    }

    if (meshChanged) {
      if (heightChanged) {
        this._commitGeometryChanges();
        this._healDirtyPhysics = true;
      } else if (this.geometry?.attributes?.color) {
        this.geometry.attributes.color.needsUpdate = true;
      }
    }

    if (this._healDirtyPhysics) {
      this._healSyncAccum += step;
      if (this._healSyncAccum >= HEAL_PHYSICS_SYNC_INTERVAL || this._activeIndices.size === 0) {
        this._healSyncAccum = 0;
        this._healDirtyPhysics = false;
        this.physicsVersion++;
      }
    }
    return meshChanged;
  }

  get activeVertexCount() {
    return this._activeIndices.size;
  }

  dispose() {
    this.geometry?.dispose?.();
    this.material?.dispose?.();
    this.geometry = null;
    this.material = null;
    this.mesh = null;
    this._activeIndices.clear();
  }
}
