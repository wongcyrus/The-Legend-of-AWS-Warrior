import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { instances, normalized } from "./assets.js?v=20261229-128";
import { mapScenery, evaluateSurfaceHeight, isInsidePlatformOrRampFootprint } from "./maps.js?v=20261228-111";
import { AWS_LANDMARKS } from "./aws-theme.js?v=20261222-58";

function gateBanner(world, gate) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const accent = `#${(gate.color ?? 0x38bdf8).toString(16).padStart(6, "0")}`;
  ctx.fillStyle = "#141f2d";
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 120);
  ctx.textAlign = "center";
  ctx.fillStyle = accent;
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("REALM PORTAL · WALK THROUGH", 256, 38, 480);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px sans-serif";
  ctx.fillText(gate.label || gate.to.toUpperCase(), 256, 92, 480);
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const banner = world.mesh(new THREE.PlaneGeometry(9.6, 2.4), material, gate.x, 12.0, gate.z);
  banner.userData.gateBanner = gate.to;
  world.animated?.push({ object: banner, type: "billboard" });
}

const PLATFORM_PALETTES = {
  timber: { deck: 0xa47a4c, plinth: 0x6f5134, trim: 0x523a24, accent: 0xe6b86e, roughness: 0.86, metalness: 0.04, emissiveIntensity: 0.22 },
  stone: { deck: 0x8f9489, plinth: 0x676b63, trim: 0xadb3a6, accent: 0x73d8d4, roughness: 0.9, metalness: 0.06, emissiveIntensity: 0.35 },
  ice: { deck: 0x9fc2d4, plinth: 0x647d8c, trim: 0xe2f0f7, accent: 0x88d9ff, roughness: 0.55, metalness: 0.14, emissiveIntensity: 0.4 },
  sandstone: { deck: 0xd4ad6a, plinth: 0xa67c42, trim: 0xe8cc96, accent: 0xffc475, roughness: 0.88, metalness: 0.04, emissiveIntensity: 0.25 },
  vault: { deck: 0x525c70, plinth: 0x353c4c, trim: 0x737f99, accent: 0x9e8cff, roughness: 0.78, metalness: 0.18, emissiveIntensity: 0.45 },
  citadel: { deck: 0x7e8894, plinth: 0x4f5864, trim: 0xa7b2bf, accent: 0xf4a261, roughness: 0.76, metalness: 0.22, emissiveIntensity: 0.32 },
  foundry: { deck: 0x3b4863, plinth: 0x242c3f, trim: 0x607399, accent: 0x72efdd, emissiveAccent: 0x168aad, roughness: 0.48, metalness: 0.45, emissiveIntensity: 0.75 },
  pier: { deck: 0xb08658, plinth: 0x6e5135, trim: 0xd4b483, accent: 0x56cfe1, roughness: 0.84, metalness: 0.05, emissiveIntensity: 0.3 },
};

function buildRampWedgeGeometry(width, length, yStart, yEnd) {
  const hw = width / 2;
  const hl = length / 2;
  const y0 = Math.max(0, Number(yStart) || 0);
  const y1 = Math.max(y0, Number(yEnd) || 0);

  const bl0 = [-hw, 0, -hl];
  const br0 = [hw, 0, -hl];
  const tl0 = [-hw, y0, -hl];
  const tr0 = [hw, y0, -hl];
  const bl1 = [-hw, 0, hl];
  const br1 = [hw, 0, hl];
  const tl1 = [-hw, y1, hl];
  const tr1 = [hw, y1, hl];

  const verts = [];
  const pushTri = (a, b, c) => { verts.push(...a, ...b, ...c); };

  // 1. Sloped top deck (first 6 vertices -> materialIndex 0: deck)
  pushTri(tl0, tl1, tr1);
  pushTri(tl0, tr1, tr0);

  // 2. Solid sides, back, optional front, and watertight bottom (-> materialIndex 1: plinth)
  // Back face (+Z)
  pushTri(bl1, br1, tr1);
  pushTri(bl1, tr1, tl1);

  // Left side skirt (-X)
  pushTri(bl0, bl1, tl1);
  if (y0 > 1e-4) pushTri(bl0, tl1, tl0);

  // Right side skirt (+X)
  pushTri(br0, tr1, br1);
  if (y0 > 1e-4) pushTri(br0, tr0, tr1);

  // Front face (-Z) when elevated start (e.g. switchback second-tier ramp)
  if (y0 > 1e-4) {
    pushTri(bl0, tl0, tr0);
    pushTri(bl0, tr0, br0);
  }

  // Bottom face (-Y) for watertight closure
  pushTri(bl0, br0, br1);
  pushTri(bl0, br1, bl1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
  const totalVerts = verts.length / 3;
  if (typeof geometry.addGroup === "function") {
    geometry.addGroup(0, 6, 0);
    geometry.addGroup(6, totalVerts - 6, 1);
  }
  geometry.computeVertexNormals?.();
  return geometry;
}

export function buildPlatformsAndRamps(world, map = world?.map) {
  if (!world?.scene || !map) return null;
  const platforms = Array.isArray(map.platforms) ? map.platforms : [];
  const ramps = Array.isArray(map.ramps) ? map.ramps : [];
  if (!platforms.length && !ramps.length) return null;

  const root = new THREE.Group();
  root.name = "platforms-and-ramps";
  root.userData = { structural: true, destructible: true };
  world.scene.add(root);

  const paletteCache = new Map();
  const getMats = style => {
    const key = PLATFORM_PALETTES[style] ? style : "stone";
    if (!paletteCache.has(key)) {
      const p = PLATFORM_PALETTES[key];
      paletteCache.set(key, {
        deck: world.material(p.deck, { roughness: p.roughness, metalness: p.metalness }),
        plinth: world.material(p.plinth, { roughness: Math.min(1, p.roughness + 0.08), metalness: p.metalness * 0.8 }),
        trim: world.material(p.trim, { roughness: Math.max(0.3, p.roughness - 0.1), metalness: Math.min(0.6, p.metalness + 0.1) }),
        accent: world.material(p.accent, {
          roughness: 0.35,
          metalness: 0.25,
          emissive: p.emissiveAccent ?? p.accent,
          emissiveIntensity: p.emissiveIntensity ?? 0.35,
        }),
      });
    }
    return paletteCache.get(key);
  };

  const addBox = (w, h, d, mat, x, y, z, parent, cast = true) => {
    const m = world.mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent);
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  };

  const builtPlatforms = [];
  for (const p of platforms) {
    p.destroyed = false;
    const mats = getMats(p.style);
    const pGroup = new THREE.Group();
    pGroup.position.set(p.x, 0, p.z);
    pGroup.userData = { platformId: p.id, structural: true, destructible: p.destructible !== false, solid: p.solid !== false };
    root.add(pGroup);

    const thickness = Number.isFinite(p.thickness) ? p.thickness : 0.8;
    if (p.solid !== false) {
      const deckH = Math.min(0.4, p.y);
      addBox(p.width, deckH, p.depth, mats.deck, 0, p.y - deckH / 2, 0, pGroup, true);
      if (p.y > deckH) {
        const plinthH = p.y - deckH;
        addBox(Math.max(0.5, p.width - 0.3), plinthH, Math.max(0.5, p.depth - 0.3), mats.plinth, 0, plinthH / 2, 0, pGroup, true);
      }
      // Contrasting bevel/trim curb framing the top deck
      addBox(p.width + 0.16, 0.22, 0.28, mats.trim, 0, p.y - 0.08, p.depth / 2, pGroup, true);
      addBox(p.width + 0.16, 0.22, 0.28, mats.trim, 0, p.y - 0.08, -p.depth / 2, pGroup, true);
      addBox(0.28, 0.22, p.depth + 0.16, mats.trim, p.width / 2, p.y - 0.08, 0, pGroup, true);
      addBox(0.28, 0.22, p.depth + 0.16, mats.trim, -p.width / 2, p.y - 0.08, 0, pGroup, true);
      // Crisp edge lighting/accent strip under lip
      addBox(p.width + 0.06, 0.1, 0.12, mats.accent, 0, p.y - 0.28, p.depth / 2 - 0.04, pGroup, false);
      addBox(p.width + 0.06, 0.1, 0.12, mats.accent, 0, p.y - 0.28, -(p.depth / 2 - 0.04), pGroup, false);
      addBox(0.12, 0.1, p.depth + 0.06, mats.accent, p.width / 2 - 0.04, p.y - 0.28, 0, pGroup, false);
      addBox(0.12, 0.1, p.depth + 0.06, mats.accent, -(p.width / 2 - 0.04), p.y - 0.28, 0, pGroup, false);
    } else {
      // Floating / walkable-underneath overpass deck slab + underside glow + 4 thin corner pillars
      addBox(p.width, thickness, p.depth, mats.deck, 0, p.y - thickness / 2, 0, pGroup, true);
      addBox(p.width + 0.16, 0.22, 0.28, mats.trim, 0, p.y - 0.08, p.depth / 2, pGroup, true);
      addBox(p.width + 0.16, 0.22, 0.28, mats.trim, 0, p.y - 0.08, -p.depth / 2, pGroup, true);
      addBox(0.28, 0.22, p.depth + 0.16, mats.trim, p.width / 2, p.y - 0.08, 0, pGroup, true);
      addBox(0.28, 0.22, p.depth + 0.16, mats.trim, -p.width / 2, p.y - 0.08, 0, pGroup, true);
      // Underside glow/trim panel signaling pass-under clearance
      addBox(Math.max(0.5, p.width - 0.7), 0.14, Math.max(0.5, p.depth - 0.7), mats.accent, 0, p.y - thickness - 0.04, 0, pGroup, false);
      const pillarH = Math.max(0.2, p.y - thickness);
      const px = Math.max(0.4, p.width / 2 - 0.5);
      const pz = Math.max(0.4, p.depth / 2 - 0.5);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(0.55, pillarH, 0.55, mats.trim, sx * px, pillarH / 2, sz * pz, pGroup, true);
          addBox(0.85, 0.3, 0.85, mats.plinth, sx * px, 0.15, sz * pz, pGroup, false);
        }
      }
    }
    builtPlatforms.push(pGroup);
    if (p.destructible !== false) {
      world.registerDestructibleObject?.("platform", pGroup, {
        x: p.x,
        y: 0,
        z: p.z,
        radius: Math.max(p.width, p.depth) * 0.55,
        halfW: p.width / 2,
        halfD: p.depth / 2,
        height: p.y,
        source: p,
        syncId: `plat:${p.id}`,
        collidable: false,
      });
    }
  }

  const builtRamps = [];
  for (const r of ramps) {
    r.destroyed = false;
    const mats = getMats(r.style);
    const rGroup = new THREE.Group();
    rGroup.position.set(r.x, 0, r.z);
    rGroup.rotation.y = r.dir === "S" ? 0 : r.dir === "N" ? Math.PI : r.dir === "E" ? Math.PI / 2 : -Math.PI / 2;
    rGroup.userData = { rampId: r.id, structural: true, destructible: r.destructible !== false };
    root.add(rGroup);

    const wedgeGeo = buildRampWedgeGeometry(r.width, r.length, r.yStart, r.yEnd);
    const wedgeMat = typeof wedgeGeo.addGroup === "function" ? [mats.deck, mats.plinth] : mats.deck;
    const wedge = world.mesh(wedgeGeo, wedgeMat, 0, 0, 0, rGroup);
    wedge.castShadow = true;
    wedge.receiveShadow = true;

    // Side curb rails + accent edge lighting strips along sloped edges
    const dy = r.yEnd - r.yStart;
    const slopeLen = Math.hypot(r.length, dy);
    const pitch = Math.atan2(dy, r.length);
    const midY = (r.yStart + r.yEnd) / 2;
    const railX = Math.max(0.3, r.width / 2 - 0.16);
    for (const side of [-1, 1]) {
      const rail = addBox(0.32, 0.34, slopeLen, mats.trim, side * railX, midY + 0.12, 0, rGroup, true);
      rail.rotation.x = -pitch;
      const strip = addBox(0.14, 0.08, slopeLen, mats.accent, side * railX, midY + 0.3, 0, rGroup, false);
      strip.rotation.x = -pitch;
    }

    // Subtle horizontal tread strips across the ramp slope for instant visual readability
    const treadCount = Math.max(3, Math.floor(r.length / 2));
    for (let i = 1; i < treadCount; i++) {
      const t = i / treadCount;
      const tz = -r.length / 2 + t * r.length;
      const ty = r.yStart + t * dy + 0.025;
      const tread = addBox(Math.max(1, r.width - 0.9), 0.05, 0.22, mats.trim, 0, ty, tz, rGroup, false);
      tread.rotation.x = -pitch;
    }

    builtRamps.push(rGroup);
    if (r.destructible !== false) {
      const ns = r.dir === "N" || r.dir === "S";
      const halfW = (ns ? r.width : r.length) / 2;
      const halfD = (ns ? r.length : r.width) / 2;
      world.registerDestructibleObject?.("ramp", rGroup, {
        x: r.x,
        y: 0,
        z: r.z,
        radius: Math.max(r.width, r.length) * 0.55,
        halfW,
        halfD,
        height: Math.max(Number(r.yStart) || 0, Number(r.yEnd) || 0),
        source: r,
        syncId: `ramp:${r.id}`,
        collidable: false,
      });
    }
  }

  // Add matching intermediate stepping ledges across every ramp-less multi-tier platform gap so every high platform is effortless to climb
  const rampBox = r => {
    const horiz = r.dir === "E" || r.dir === "W";
    const hx = (horiz ? r.length : r.width) / 2;
    const hz = (horiz ? r.width : r.length) / 2;
    return { minX: r.x - hx, maxX: r.x + hx, minZ: r.z - hz, maxZ: r.z + hz, yEnd: r.yEnd };
  };
  const platBox = p => ({ minX: p.x - p.width / 2, maxX: p.x + p.width / 2, minZ: p.z - p.depth / 2, maxZ: p.z + p.depth / 2 });
  const gapBetween = (a, b) => Math.hypot(
    Math.max(0, a.minX - b.maxX, b.minX - a.maxX),
    Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ),
  );
  const rampBoxes = ramps.map(rampBox);
  const builtStepKeys = new Set();
  for (const p of platforms) {
    const pb = platBox(p);
    const hasDirectRamp = rampBoxes.some(rb => gapBetween(rb, pb) < 0.35 && Math.abs(rb.yEnd - p.y) < 0.35);
    if (hasDirectRamp) continue;
    for (const other of platforms) {
      if (other === p || other.y >= p.y - 0.5) continue;
      const lb = platBox(other);
      const g = gapBetween(lb, pb);
      if (g < 2.2 || g > 7.5) continue;
      const key = `${other.id}->${p.id}`;
      if (builtStepKeys.has(key)) continue;
      builtStepKeys.add(key);
      const dxGap = Math.max(0, pb.minX - lb.maxX, lb.minX - pb.maxX);
      const dzGap = Math.max(0, pb.minZ - lb.maxZ, lb.minZ - pb.maxZ);
      const midX = dxGap >= dzGap
        ? (pb.minX >= lb.maxX ? (lb.maxX + pb.minX) / 2 : (pb.maxX + lb.minX) / 2)
        : (Math.max(lb.minX, pb.minX) + Math.min(lb.maxX, pb.maxX)) / 2;
      const midZ = dzGap > dxGap
        ? (pb.minZ >= lb.maxZ ? (lb.maxZ + pb.minZ) / 2 : (pb.maxZ + lb.minZ) / 2)
        : (Math.max(lb.minZ, pb.minZ) + Math.min(lb.maxZ, pb.maxZ)) / 2;
      const midY = Math.round(((other.y + p.y) * 0.5) * 20) / 20;
      const stepW = dxGap >= dzGap ? Math.min(4.2, Math.max(2.6, dxGap - 0.6)) : 4.0;
      const stepD = dzGap > dxGap ? Math.min(4.2, Math.max(2.6, dzGap - 0.6)) : 4.0;
      const mats = getMats(p.style);
      const sGroup = new THREE.Group();
      sGroup.position.set(midX, 0, midZ);
      sGroup.userData = { stepBridgeFor: p.id, fromPlatform: other.id, structural: true };
      root.add(sGroup);
      if (p.solid === false) {
        addBox(stepW, 0.55, stepD, mats.deck, 0, midY - 0.275, 0, sGroup, true);
        addBox(stepW - 0.4, 0.12, stepD - 0.4, mats.accent, 0, midY - 0.6, 0, sGroup, false);
      } else {
        addBox(stepW, 0.35, stepD, mats.deck, 0, midY - 0.175, 0, sGroup, true);
        addBox(Math.max(0.6, stepW - 0.3), midY - 0.35, Math.max(0.6, stepD - 0.3), mats.plinth, 0, (midY - 0.35) / 2, 0, sGroup, true);
        addBox(stepW + 0.12, 0.12, stepD + 0.12, mats.accent, 0, midY - 0.35, 0, sGroup, false);
      }
      world.registerDestructibleObject?.("platform", sGroup, {
        x: midX,
        y: p.solid === false ? Math.max(0, midY - 0.6) : 0,
        z: midZ,
        radius: Math.max(stepW, stepD) * 0.6,
        collidable: true,
        halfW: stepW / 2,
        halfD: stepD / 2,
        height: p.solid === false ? 0.6 : midY,
      });
    }
  }

  return { group: root, platforms: builtPlatforms, ramps: builtRamps };
}

export function buildGates(world) {
  for (const gate of world.map.gates) {
    const baseY = Number.isFinite(gate.y) ? gate.y : evaluateSurfaceHeight(world.map, gate.x, gate.z, 20).y;
    const stone = world.material(0x5f686a);
    for (const side of [-4.3, 4.3]) {
      world.mesh(new THREE.BoxGeometry(1.2, 10, 1.4), stone, gate.x + side, baseY + 5, gate.z).castShadow = true;
      world.registerSolidProp?.({ x: gate.x + side, z: gate.z, y: baseY, halfW: 0.6, halfD: 0.7, height: 9.4, kind: "gate-pillar" });
    }
    world.mesh(new THREE.BoxGeometry(10, 1.2, 1.4), stone, gate.x, baseY + 10, gate.z);
    world.registerSolidProp?.({ x: gate.x, z: gate.z, y: baseY + 9.4, halfW: 5.0, halfD: 0.7, height: 1.2, kind: "gate-lintel" });
    const portal = world.mesh(new THREE.TorusGeometry(3.2, 0.18, 8, 32),
      new THREE.MeshBasicMaterial({ color: gate.color }), gate.x, baseY + 4.6, gate.z);
    world.animated.push({ object: portal, type: "glow" });
    const circle = world.mesh(new THREE.RingGeometry(3, 4, 32),
      new THREE.MeshBasicMaterial({ color: gate.color, transparent: true, opacity: 0.55,
        side: THREE.DoubleSide, depthWrite: false }), gate.x, baseY + 0.08, gate.z);
    circle.rotation.x = -Math.PI / 2;
    world.sign(gate.x - 7, gate.z - 4, gate.label, false);
    gateBanner(world, gate);
  }
}

export function buildExpedition(world) {
  const map = world.map;
  const hasDeformable = Boolean(world.buildRealmGround?.(map) && world.terrain);
  if (!hasDeformable) {
    const ground = world.mesh(new THREE.PlaneGeometry(map.limit * 2 + 40, map.limit * 2 + 40),
      world.material(map.ground), 0, -0.08, 0);
    ground.rotation.x = -Math.PI / 2;
  }
  buildPlatformsAndRamps(world, map);
  if (map.id === "dungeon") {
    if (!hasDeformable) {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(9.7, 0.12, 9.7), world.material(0x586171));
      const tiles = [];
      for (let x = -140; x <= 140; x += 10) {
        for (let z = -140; z <= 140; z += 10) tiles.push({ x, z, scale: 1 });
      }
      instances(world.scene, floor, tiles, false);
    }
    const stone = world.material(0x4c5363);
    for (const [idx, b] of map.obstacles.entries()) {
      const wall = world.mesh(new THREE.BoxGeometry(b.width, b.height, b.depth), stone,
        b.x, b.height / 2, b.z);
      wall.castShadow = true;
      // Keep outer perimeter walls indestructible; make interior dividers destructible visually.
      if (Math.abs(b.x) < 145 && Math.abs(b.z) < 145) {
        world.registerDestructibleObject?.("wall", wall, { x: b.x, z: b.z, radius: Math.max(b.width, b.depth) * 0.5, source: b, syncId: `o:${idx}` });
      }
    }
    for (const x of [-96, 0, 96]) {
      for (const z of [-96, 0, 96]) {
        const crystal = world.mesh(new THREE.OctahedronGeometry(1.2),
          world.material(0x8b9bff, { emissive: 0x4959ac, emissiveIntensity: 0.8 }), x + 24, 5, z - 24);
        world.animated.push({ object: crystal, type: "crystal", offset: x + z });
        world.registerDestructibleObject?.("crystal", crystal, { x: x + 24, z: z - 24, y: 2.8, radius: 2, collidable: true, collisionRadius: 1.2, height: 2.6 });
        const lamp = world.mesh(new THREE.SphereGeometry(0.5, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0x9bddff }), x - 24, 6, z - 24);
        world.animated.push({ object: lamp, type: "glow" });
        world.registerDestructibleObject?.("lantern", lamp, { x: x - 24, z: z - 24, y: 4, radius: 1.5 });
      }
    }
    // Glowing purple rune inlay on top of the 12x12x3 Ancient Vault Altar (0, -110) + front access step outside its z=-104 edge
    const altarTrim = world.mesh(new THREE.BoxGeometry(7.6, 0.16, 5.6),
      world.material(0x9e8cff, { emissive: 0x4c3aa6, emissiveIntensity: 0.55 }), 0, 3.04, -110);
    world.registerDestructibleObject?.("altar", altarTrim, { x: 0, z: -110, y: 3, radius: 4.5, collidable: false });
    const altarStep = new THREE.Group();
    altarStep.position.set(0, 0, -102.6);
    world.mesh(new THREE.BoxGeometry(5.2, 1.5, 2.8), world.material(0x68748c, { roughness: 0.8 }), 0, 0.75, 0, altarStep).castShadow = true;
    world.mesh(new THREE.BoxGeometry(5.3, 0.14, 2.9), world.material(0x9e8cff, { emissive: 0x4c3aa6, emissiveIntensity: 0.4 }), 0, 1.46, 0, altarStep);
    world.scene.add(altarStep);
    world.registerDestructibleObject?.("platform", altarStep, {
      x: 0, z: -102.6, radius: 3.0, collidable: true, halfW: 2.6, halfD: 1.4, height: 1.5,
    });
    world.sign(-12, 102, "NINE CHAMBERS / AWS TASKS CONTINUE");
    return;
  }
  if (map.id === "citadel") {
    buildCitadel(world);
    return;
  }
  if (map.id === "foundry") {
    buildFoundry(world);
    return;
  }
  if (map.id === "archipelago") {
    buildArchipelago(world);
    return;
  }
  if (!hasDeformable) {
    const path = world.mesh(new THREE.PlaneGeometry(14, map.limit * 2),
      world.material(map.id === "desert" ? 0xb99a64 : 0xb0b9ba), 0, 0.015, 0);
    path.rotation.x = -Math.PI / 2;
    const cross = world.mesh(new THREE.PlaneGeometry(map.limit * 1.7, 12),
      path.material, 0, 0.02, -70);
    cross.rotation.x = -Math.PI / 2;
  }
  const obstacleMaterial = world.material(map.id === "desert" ? 0xb7894e : 0x657680);
  for (const [idx, b] of map.obstacles.entries()) {
    const geometry = new THREE.ConeGeometry(1, b.height, map.id === "desert" ? 4 : 7);
    if (map.id === "desert") geometry.rotateY(Math.PI / 4);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    const width = bounds.max.x - bounds.min.x, depth = bounds.max.z - bounds.min.z;
    geometry.translate(-(bounds.min.x + bounds.max.x) / 2, 0, -(bounds.min.z + bounds.max.z) / 2);
    const obstacle = world.mesh(geometry,
      obstacleMaterial, b.x, b.height / 2, b.z);
    obstacle.scale.set(b.width / width, 1, b.depth / depth);
    obstacle.castShadow = true;
    world.registerDestructibleObject?.("obstacle", obstacle, { x: b.x, z: b.z, radius: Math.max(b.width, b.depth) * 0.5, source: b, syncId: `o:${idx}` });
    if (map.id === "mountains") {
      const snow = world.mesh(new THREE.ConeGeometry(1, b.height * 0.35, 7),
        world.material(0xe4edf0), b.x, b.height * 0.825, b.z);
      snow.scale.set(b.width * 0.2, 1, b.depth * 0.2);
      world.registerDestructibleObject?.("obstacle", snow, { x: b.x, z: b.z, y: b.height * 0.7, radius: Math.max(b.width, b.depth) * 0.5, source: b, syncId: `o:${idx}` });
    }
  }
  const scenery = mapScenery(map).filter(point =>
    !AWS_LANDMARKS[map.id].some(landmark => Math.hypot(point.x - landmark.x, point.z - landmark.z) < 9) &&
    !isInsidePlatformOrRampFootprint(map, point.x, point.z, 4.5));
  world.scenery.trees = map.id === "mountains" ? scenery.filter((_, i) => i % 3 === 0) : [];
  const rockMeshes = instances(world.scene, normalized(world.models["rock-small"], map.id === "desert" ? 1.6 : 2), scenery);
  const rockBaseH = map.id === "desert" ? 1.40 : 1.85;
  const rockBaseR = map.id === "desert" ? 0.90 : 1.10;
  world.registerDestructibles?.("rock", scenery, rockMeshes, {
    collidable: true,
    radius: map.id === "desert" ? 1.4 : 1.5,
    collisionRadius: p => rockBaseR * (p.scale || 1),
    height: p => rockBaseH * (p.scale || 1),
  });
  if (map.id === "mountains") {
    for (const p of world.scenery.trees) {
      const s = p.scale || 0.6;
      p.colliderHeight = 12 * s;
      p.colliderRadius = Math.max(0.35, 0.65 * s);
    }
    const treeMeshes = instances(world.scene, normalized(world.models["tree-high"], 12), world.scenery.trees);
    world.registerDestructibles?.("tree", world.scenery.trees, treeMeshes, { collidable: true, radius: 2.0 });
  } else {
    const bushes = scenery.filter((_, i) => i % 4 === 0);
    const bushMeshes = instances(world.detail, normalized(world.models.Bush_1, 1), bushes, false);
    world.registerDestructibles?.("bush", bushes, bushMeshes, { radius: 1.1 });
  }
  const peaks = [];
  for (let i = 0; i < 28; i++) {
    const angle = i * Math.PI * 2 / 28;
    const s = Math.sin(angle), c = Math.cos(angle);
    const ring = (map.limit + 54) / Math.max(Math.abs(s), Math.abs(c));
    peaks.push({ x: s * ring, z: c * ring,
      scale: 1 + i % 3 * 0.3, rotation: angle });
  }
  const peakMaterial = world.material(map.id === "desert" ? 0xb7894e : 0x657680);
  const peakMeshes = instances(world.scene, new THREE.Mesh(new THREE.ConeGeometry(30, 80, 5), peakMaterial), peaks, false);
  world.registerDestructibles?.("obstacle", peaks, peakMeshes, { radius: 18 });
  world.sign(-12, map.spawn[1] - 25, map.id === "mountains" ? "FOLLOW THE FROSTPEAK TRAIL" : "EXPLORE THE SUNSPIRE TOMBS");
}

function buildCitadel(world) {
  const map = world.map;
  // Stone courtyard roads (baked into deformable terrain when active so craters shatter roads cleanly)
  if (!world.terrain) {
    const road = world.material(0x88919b);
    const ns = world.mesh(new THREE.PlaneGeometry(14, map.limit * 2), road, 0, 0.015, 0);
    ns.rotation.x = -Math.PI / 2;
    const ew = world.mesh(new THREE.PlaneGeometry(map.limit * 1.6, 12), road, 0, 0.02, -30);
    ew.rotation.x = -Math.PI / 2;
    const plaza = world.mesh(new THREE.CircleGeometry(24, 32), world.material(0x9aa3ad), 0, 0.025, 45);
    plaza.rotation.x = -Math.PI / 2;
  }

  // Castle keeps & towers on every obstacle footprint
  const keepStepStoneMat = world.material(0xd6c7ae, { roughness: 0.88, metalness: 0.04 });
  const keepStepTrimMat = world.material(0xb4845a, { roughness: 0.85, metalness: 0.06 });
  for (const [idx, b] of map.obstacles.entries()) {
    const baseH = b.height * 0.65;
    const base = normalized(world.models["castle:tower-square-base"], baseH);
    base.position.set(b.x, 0, b.z);
    const baseSize = new THREE.Box3().setFromObject(base).getSize(new THREE.Vector3());
    base.scale.x *= b.width / Math.max(baseSize.x, 0.01);
    base.scale.z *= b.depth / Math.max(baseSize.z, 0.01);
    world.scene.add(base);
    const roof = normalized(world.models["castle:tower-square-top-roof-high"], b.height * 0.45);
    roof.position.set(b.x, baseH, b.z);
    const roofSize = new THREE.Box3().setFromObject(roof).getSize(new THREE.Vector3());
    roof.scale.x *= (b.width * 1.05) / Math.max(roofSize.x, 0.01);
    roof.scale.z *= (b.depth * 1.05) / Math.max(roofSize.z, 0.01);
    world.scene.add(roof);
    world.registerDestructibleObject?.("tower", base, { x: b.x, z: b.z, radius: Math.max(b.width, b.depth) * 0.55, source: b, syncId: `o:${idx}` });
    const keepEntry = world.destructibles?.[world.destructibles.length - 1] || null;
    world.registerDestructibleObject?.("tower", roof, { x: b.x, z: b.z, y: b.height * 0.6, radius: Math.max(b.width, b.depth) * 0.55, source: b, syncId: `o:${idx}` });

    // Stepped stone buttress ledges along the south (+Z) face so players can jump up onto the keep battlements & roof
    const stepHeights = baseH > 15.0 ? [3.8, 7.6, 11.4, 15.0] : [3.8, 7.6, 11.4];
    const stepW = 5.4;
    const stepD = 4.6;
    const stepZ = b.z + b.depth / 2 + stepD / 2 + 0.1;
    const startX = b.x - ((stepHeights.length - 1) * stepW) / 2;
    for (let si = 0; si < stepHeights.length; si++) {
      const sh = stepHeights[si];
      const sx = startX + si * stepW;
      const stepGroup = new THREE.Group();
      stepGroup.position.set(sx, 0, stepZ);
      const body = new THREE.Mesh(new THREE.BoxGeometry(stepW - 0.15, sh - 0.35, stepD - 0.15), keepStepStoneMat);
      body.position.y = (sh - 0.35) / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      stepGroup.add(body);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.15, 0.35, stepD + 0.15), keepStepTrimMat);
      cap.position.y = sh - 0.175;
      cap.castShadow = true;
      cap.receiveShadow = true;
      stepGroup.add(cap);
      world.scene.add(stepGroup);
      world.registerDestructibleObject?.("tower", stepGroup, {
        x: sx, z: stepZ, radius: stepW * 0.7, source: b, syncId: `o:${idx}`, collidable: false,
      });
      world.registerSolidProp?.({
        x: sx, z: stepZ, y: 0, halfW: stepW / 2, halfD: stepD / 2, height: sh, parentEntry: keepEntry, kind: "keep-step",
      });
    }
  }
  // Outer curtain walls & corner towers (instanced)
  const wallSegs = [];
  const edge = map.limit + 4;
  for (let p = -edge + 24; p <= edge - 24; p += 18) {
    wallSegs.push({ x: p, z: -edge, scale: 1, rotation: 0 });
    if (Math.abs(p) > 22) wallSegs.push({ x: p, z: edge, scale: 1, rotation: 0 });
    wallSegs.push({ x: -edge, z: p, scale: 1, rotation: Math.PI / 2 });
    wallSegs.push({ x: edge, z: p, scale: 1, rotation: Math.PI / 2 });
  }
  const wallMeshes = instances(world.scene, normalized(world.models["castle:wall"], 16), wallSegs, false);
  world.registerDestructibles?.("wall", wallSegs, wallMeshes, { radius: 8 });
  const corners = [
    { x: -edge, z: -edge, scale: 1 }, { x: edge, z: -edge, scale: 1 },
    { x: -edge, z: edge, scale: 1 }, { x: edge, z: edge, scale: 1 },
  ];
  const cornerBaseMeshes = instances(world.scene, normalized(world.models["castle:tower-hexagon-base"], 30), corners, false);
  world.registerDestructibles?.("tower", corners, cornerBaseMeshes, { radius: 10 });
  const cornerRoofMeshes = instances(world.scene, normalized(world.models["castle:tower-hexagon-roof"], 16),
    corners.map(c => ({ ...c, y: 28 })), false);
  world.registerDestructibles?.("tower", corners, cornerRoofMeshes, { radius: 10 });

  // Scenery (trees, rocks, banners) — single instanced pass each
  const scenery = mapScenery(map).filter(pt =>
    !AWS_LANDMARKS[map.id].some(lm => Math.hypot(pt.x - lm.x, pt.z - lm.z) < 9) &&
    !isInsidePlatformOrRampFootprint(map, pt.x, pt.z, 4.5));
  world.scenery.trees = scenery.filter((_, i) => i % 4 === 0);
  for (const p of world.scenery.trees) {
    const s = p.scale || 0.6;
    p.colliderHeight = 12 * s;
    p.colliderRadius = Math.max(0.4, 1.15 * s);
  }
  const treeMeshes = instances(world.scene, normalized(world.models["castle:tree-large"], 12), world.scenery.trees);
  world.registerDestructibles?.("tree", world.scenery.trees, treeMeshes, { collidable: true, radius: 2.0 });
  const rocks = scenery.filter((_, i) => i % 4 === 1);
  const rockMeshes = instances(world.scene, normalized(world.models["castle:rocks-small"], 2.4), rocks);
  world.registerDestructibles?.("rock", rocks, rockMeshes, {
    collidable: true,
    radius: 1.5,
    collisionRadius: p => 2.35 * (p.scale || 1),
    height: p => 2.4 * (p.scale || 1),
  });
  const banners = [[-14, 155], [14, 155], [-26, 45], [26, 45], [-24, -100], [24, -100]].map(([x, z]) => ({ x, z, scale: 1 }));
  const bannerMeshes = instances(world.scene, normalized(world.models["castle:flag-banner-long"], 9), banners, false);
  world.registerDestructibles?.("banner", banners, bannerMeshes, { radius: 2 });
  world.sign(-12, map.spawn[1] - 25, "GUARD THE IAM CITADEL");
}

function buildFoundry(world) {
  const map = world.map;
  // Instanced sci-fi deck grid
  if (!world.terrain) {
    const deck = normalized(world.models["station:floor-panel"], 0.4);
    const tiles = [];
    for (let x = -180; x <= 180; x += 20) {
      for (let z = -180; z <= 180; z += 20) {
        if (Math.abs(x) < 15 || Math.abs(z) < 15) tiles.push({ x, z, scale: 1 });
      }
    }
    instances(world.scene, deck, tiles, false);
    const core = world.mesh(new THREE.CircleGeometry(22, 32), world.material(0x22304c), 0, 0.03, 0);
    core.rotation.x = -Math.PI / 2;
  }

  // Hologram planet display centerpiece (2-tier cylindrical fit: beveled console deck r=8.4 H=3.5 + floating planet y=6.8..14.0 r=4.5)
  const holo = normalized(world.models["station:table-display-planet"], 14);
  holo.position.set(0, 0, -45);
  world.scene.add(holo);
  world.animated.push({ object: holo, type: "glow" });
  world.registerDestructibleObject?.("holo", holo, { x: 0, z: -45, y: 0, radius: 9, collidable: true, collisionRadius: 8.4, height: 3.5 });
  const holoEntry = world.destructibles?.[world.destructibles.length - 1] || null;
  world.registerSolidProp?.({ x: 0, z: -45, y: 6.8, collisionRadius: 4.5, height: 7.2, parentEntry: holoEntry, kind: "holo-orb" });
  // Glowing access step right in front of the Hologram Console Deck (0, -37.2, y=3.5) for effortless 0 -> 1.75 -> 3.5 boarding
  const holoStep = new THREE.Group();
  holoStep.position.set(0, 0, -35.0);
  world.mesh(new THREE.BoxGeometry(4.6, 1.75, 2.6), world.material(0x3b4863, { roughness: 0.5, metalness: 0.4 }), 0, 0.875, 0, holoStep).castShadow = true;
  world.mesh(new THREE.BoxGeometry(4.7, 0.16, 2.7), world.material(0x72efdd, { emissive: 0x168aad, emissiveIntensity: 0.7 }), 0, 1.7, 0, holoStep);
  world.scene.add(holoStep);
  world.registerDestructibleObject?.("platform", holoStep, {
    x: 0, z: -35.0, radius: 2.8, collidable: true, halfW: 2.3, halfD: 1.3, height: 1.75,
  });

  // Modular AI server bays on obstacles
  const bayStepBodyMat = world.material(0x3b4863, { roughness: 0.5, metalness: 0.4 });
  const bayStepGlowMat = world.material(0x72efdd, { emissive: 0x168aad, emissiveIntensity: 0.65 });
  for (const [idx, b] of map.obstacles.entries()) {
    const bayH = b.height * 0.7;
    const bay = normalized(world.models["station:structure"], bayH);
    bay.position.set(b.x, 0, b.z);
    const baySize = new THREE.Box3().setFromObject(bay).getSize(new THREE.Vector3());
    bay.scale.x *= b.width / Math.max(baySize.x, 0.01);
    bay.scale.z *= b.depth / Math.max(baySize.z, 0.01);
    world.scene.add(bay);
    world.registerDestructibleObject?.("building", bay, { x: b.x, z: b.z, radius: Math.max(b.width, b.depth) * 0.55, source: b, syncId: `o:${idx}` });
    const bayEntry = world.destructibles?.[world.destructibles.length - 1] || null;
    const screen = normalized(world.models["station:display-wall-wide"], 10);
    screen.position.set(b.x, 2, b.z + b.depth / 2 + 0.8);
    world.scene.add(screen);
    world.registerDestructibleObject?.("computer", screen, {
      x: b.x, z: b.z + b.depth / 2 + 0.8, y: 2.0, radius: 6.5, collidable: true, halfW: 6.51, halfD: 4.17, height: 10.0,
    });

    // Stepped sci-fi access pads along the east (+X) side of each bay so players can jump up onto the tabletop roof
    const stepHeights = [];
    for (let y = 3.5; y < bayH - 1.5; y += 3.5) stepHeights.push(Number(y.toFixed(2)));
    const stepW = 4.6;
    const stepD = 4.8;
    const stepX = b.x + b.width / 2 + stepW / 2 + 0.2;
    const startZ = b.z + ((stepHeights.length - 1) * stepD) / 2;
    for (let si = 0; si < stepHeights.length; si++) {
      const sh = stepHeights[si];
      const sz = startZ - si * stepD;
      const sGroup = new THREE.Group();
      sGroup.position.set(stepX, 0, sz);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(stepW - 0.15, 0.55, stepD - 0.15), bayStepBodyMat);
      pad.position.y = sh - 0.275;
      pad.castShadow = true;
      pad.receiveShadow = true;
      sGroup.add(pad);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.05, 0.14, stepD + 0.05), bayStepGlowMat);
      rim.position.y = sh - 0.07;
      sGroup.add(rim);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.6, sh - 0.4, 0.6), bayStepBodyMat);
      strut.position.y = (sh - 0.4) / 2;
      strut.castShadow = true;
      sGroup.add(strut);
      world.scene.add(sGroup);
      world.registerDestructibleObject?.("building", sGroup, {
        x: stepX, z: sz, radius: stepW * 0.7, source: b, syncId: `o:${idx}`, collidable: false,
      });
      world.registerSolidProp?.({
        x: stepX, z: sz, y: 0, halfW: stepW / 2, halfD: stepD / 2, height: sh, parentEntry: bayEntry, kind: "bay-step",
      });
    }
  }

  // Horizon pylons & floating data crystals
  const pylons = [];
  for (let i = 0; i < 24; i++) {
    const angle = i * Math.PI * 2 / 24;
    pylons.push({
      x: Math.sin(angle) * (map.limit + 40),
      z: Math.cos(angle) * (map.limit + 40),
      scale: 1 + (i % 3) * 0.25,
      rotation: angle,
    });
  }
  const pylonMeshes = instances(world.scene, normalized(world.models["station:container-tall"], 32), pylons, false);
  world.registerDestructibles?.("pylon", pylons, pylonMeshes, { radius: 8 });
  for (const [x, z] of [[-52, 60], [52, 60], [-60, -85], [60, -85]]) {
    const crystal = world.mesh(new THREE.OctahedronGeometry(2.2, 0),
      world.material(0x72efdd, { emissive: 0x168aad, emissiveIntensity: 0.9 }), x, 6, z);
    world.animated.push({ object: crystal, type: "crystal", offset: x + z });
    world.registerDestructibleObject?.("crystal", crystal, { x, z, y: 1.8, radius: 2.5, collidable: true, collisionRadius: 2.1, height: 4.4 });
  }

  const scenery = mapScenery(map).filter(pt =>
    !AWS_LANDMARKS[map.id].some(lm => Math.hypot(pt.x - lm.x, pt.z - lm.z) < 9) &&
    !isInsidePlatformOrRampFootprint(map, pt.x, pt.z, 4.5));
  world.scenery.trees = [];
  const containers = scenery.filter((_, i) => i % 5 === 0);
  const containerMeshes = instances(world.scene, normalized(world.models["station:container-wide"], 4.0), containers);
  world.registerDestructibles?.("container", containers, containerMeshes, {
    collidable: true,
    radius: 2.2,
    collisionRadius: p => 1.75 * (p.scale || 1),
    height: p => 4.0 * (p.scale || 1),
  });
  const computers = scenery.filter((_, i) => i % 5 === 1);
  const computerMeshes = instances(world.scene, normalized(world.models["station:computer-system"], 4.5), computers);
  world.registerDestructibles?.("computer", computers, computerMeshes, {
    collidable: true,
    radius: 1.8,
    halfW: p => 3.37 * (p.scale || 1),
    halfD: p => 2.61 * (p.scale || 1),
    height: p => 4.5 * (p.scale || 1),
    rotationY: p => p.rotation || 0,
  });
  const foundryRocks = scenery.filter((_, i) => i % 5 === 2);
  const foundryRockMeshes = instances(world.scene, normalized(world.models["station:rocks"], 3), foundryRocks, false);
  world.registerDestructibles?.("rock", foundryRocks, foundryRockMeshes, {
    collidable: true,
    radius: 1.6,
    collisionRadius: p => 4.1 * (p.scale || 1),
    height: p => 3.0 * (p.scale || 1),
  });
  world.sign(-12, map.spawn[1] - 25, "ENTER THE BEDROCK FOUNDRY");
}

function buildArchipelago(world) {
  const map = world.map;
  // Surrounding ocean horizon (cutout frame around deformable sandbar so craters are never covered by sea plane)
  if (world.terrain && world.buildOuterOcean) {
    world.buildOuterOcean(world.terrain.halfExtent);
  } else {
    const sea = world.mesh(new THREE.PlaneGeometry(1400, 1400),
      world.material(0x1f8fa8, { roughness: 0.28, metalness: 0.22 }), 0, -0.35, 0);
    sea.rotation.x = -Math.PI / 2;
  }
  if (!world.terrain) {
    // Wooden pier roads crossing the central sandbar
    const boardwalk = world.material(0x9b764e);
    const ns = world.mesh(new THREE.PlaneGeometry(14, map.limit * 2), boardwalk, 0, 0.02, 0);
    ns.rotation.x = -Math.PI / 2;
    const ew = world.mesh(new THREE.PlaneGeometry(map.limit * 1.5, 11), boardwalk, 0, 0.02, -35);
    ew.rotation.x = -Math.PI / 2;
  }

  // Lighthouse / watchtower fortresses on obstacles
  const towerStepDeckMat = world.material(0x9b764e, { roughness: 0.86, metalness: 0.04 });
  const towerStepBeamMat = world.material(0x6e5135, { roughness: 0.9, metalness: 0.04 });
  for (const [idx, b] of map.obstacles.entries()) {
    const towerH = b.height * 1.15;
    const isWatch = idx % 2 === 1;
    const towerR = isWatch ? Math.max(b.width, b.depth) * 0.50 : towerH * 0.175;
    const tower = normalized(world.models[isWatch ? "pirate:tower-watch" : "pirate:tower-complete-large"], towerH);
    tower.position.set(b.x, 0, b.z);
    world.scene.add(tower);
    world.registerDestructibleObject?.("tower", tower, { x: b.x, z: b.z, radius: Math.max(b.width, b.depth) * 0.55, source: b, syncId: `o:${idx}` });
    const towerEntry = world.destructibles?.[world.destructibles.length - 1] || null;
    const rockOff = idx % 2 === 0 ? 5.5 : 10;
    const rockH = b.height * 0.45;
    const isRockA = idx % 2 === 0;
    const rockR = (isRockA ? 0.68 : 0.56) * rockH;
    const rockX = b.x + rockOff;
    const rockZ = b.z + rockOff;
    const rock = normalized(world.models[isRockA ? "pirate:rocks-sand-a" : "pirate:rocks-sand-b"], rockH);
    rock.position.set(rockX, 0, rockZ);
    world.scene.add(rock);
    world.registerDestructibleObject?.("rock", rock, {
      x: rockX, z: rockZ, radius: Math.max(4, rockR), collidable: false,
    });
    const rockEntry = world.destructibles?.[world.destructibles.length - 1] || null;
    // Exact GLB-measured 3-tier stepped colliders so players can jump up each visible sandstone ledge
    const rockTiers = isRockA
      ? [
        { ox: -0.07, oz: 0.05, r: 0.66, h: 0.42 },
        { ox: 0.19, oz: -0.02, r: 0.36, h: 0.68 },
        { ox: -0.12, oz: 0.18, r: 0.34, h: 0.98 },
      ]
      : [
        { ox: 0.08, oz: 0.01, r: 0.54, h: 0.43 },
        { ox: -0.33, oz: 0.18, r: 0.27, h: 0.68 },
        { ox: 0.03, oz: 0.03, r: 0.29, h: 0.98 },
      ];
    for (const t of rockTiers) {
      world.registerSolidProp?.({
        x: rockX + t.ox * rockH,
        z: rockZ + t.oz * rockH,
        y: 0,
        collisionRadius: t.r * rockH,
        height: t.h * rockH,
        parentEntry: rockEntry,
        kind: "rock-step",
      });
    }

    // Spiral wooden watchtower ledges climbing from the 3-tier rock peak up to the tower roof
    const spiralHeights = [];
    for (let y = Math.min(11.6, rockH + 2.8); y < towerH - 2.2; y += 3.5) {
      spiralHeights.push(Number(y.toFixed(2)));
    }
    const baseAngle = Math.PI / 4; // faces the sandstone rock at (+rockOff, +rockOff)
    const stepOrbitR = towerR + 1.9;
    const stepRad = 2.4;
    for (let si = 0; si < spiralHeights.length; si++) {
      const sh = spiralHeights[si];
      const ang = baseAngle + si * 0.68;
      const sx = b.x + Math.cos(ang) * stepOrbitR;
      const sz = b.z + Math.sin(ang) * stepOrbitR;
      const sGroup = new THREE.Group();
      sGroup.position.set(sx, 0, sz);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(stepRad * 1.9, 0.5, stepRad * 1.9), towerStepDeckMat);
      deck.position.y = sh - 0.25;
      deck.castShadow = true;
      deck.receiveShadow = true;
      sGroup.add(deck);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.65, sh - 0.4, 0.65), towerStepBeamMat);
      beam.position.y = (sh - 0.4) / 2;
      beam.castShadow = true;
      sGroup.add(beam);
      world.scene.add(sGroup);
      world.registerDestructibleObject?.("tower", sGroup, {
        x: sx, z: sz, radius: stepRad + 0.5, source: b, syncId: `o:${idx}`, collidable: false,
      });
      world.registerSolidProp?.({
        x: sx, z: sz, y: 0, collisionRadius: stepRad, height: sh, parentEntry: towerEntry, kind: "tower-step",
      });
    }
  }

  // Harbor ships & rowboat moored inside the walkable shoreline with exact GLB-measured deck heights & 2-step gangway boarding docks
  const ships = [
    { name: "pirate:ship-large", x: -194, z: 120, rot: 0, h: 26, halfD: 14.0, isRowboat: false, isLarge: true, dockSide: 1, gangwayZ: -4.2 },
    { name: "pirate:ship-pirate-medium", x: 192, z: 32, rot: 0, h: 22, halfD: 10.0, isRowboat: false, isLarge: false, dockSide: -1, gangwayZ: -1.0 },
    { name: "pirate:ship-large", x: -78, z: -192, rot: Math.PI / 2, h: 26, halfD: 14.0, isRowboat: false, isLarge: true, dockSide: -1, gangwayZ: -4.2 },
    { name: "pirate:boat-row-small", x: 185, z: 95, rot: -0.6, h: 3.4, halfD: 4.8, isRowboat: true, isLarge: false, dockSide: 0, gangwayZ: 0 },
  ];
  const jettyDeckMat = world.material(0x9b764e, { roughness: 0.86, metalness: 0.04 });
  const jettyPostMat = world.material(0x6e5135, { roughness: 0.9, metalness: 0.04 });
  for (const s of ships) {
    const model = normalized(world.models[s.name], s.h);
    model.position.set(s.x, -0.15, s.z);
    model.rotation.y = s.rot;
    world.scene.add(model);
    world.registerDestructibleObject?.("ship", model, {
      x: s.x,
      z: s.z,
      radius: s.h * 0.45,
      collidable: false,
    });
    const shipEntry = world.destructibles?.[world.destructibles.length - 1] || null;
    const sinR = Math.sin(s.rot);
    const cosR = Math.cos(s.rot);
    const toWorld = (lx, lz) => ({ x: s.x + lx * cosR + lz * sinR, z: s.z - lx * sinR + lz * cosR });
    if (s.isRowboat) {
      // Tapered curved inner floorboards (y=1.15) + center wooden bench (y=1.55) so players hop over the low curved hull and stand INSIDE the rowboat
      for (const [lz, r] of [[0, 2.05], [2.25, 1.55], [-2.25, 1.55]]) {
        const pt = toWorld(0, lz);
        world.registerSolidProp?.({
          x: pt.x, z: pt.z, y: 0, collisionRadius: r, height: 1.15, parentEntry: shipEntry, kind: "boat-floor",
        });
      }
      const benchPt = toWorld(0, -0.55);
      world.registerSolidProp?.({
        x: benchPt.x, z: benchPt.z, y: 0, halfW: 1.85, halfD: 0.65, height: 1.55, rotationY: s.rot, parentEntry: shipEntry, kind: "boat-floor",
      });
    } else if (s.isLarge) {
      // Large Galleon (ship-large.glb, H=26): exact GLB main deck y=5.35, tapered bow, stern stairs y=7.15, captain quarterdeck y=8.95
      const zones = [
        [11.2, 2.0, 5.35],
        [7.0, 3.8, 5.35],
        [1.5, 4.9, 5.35],
        [-4.2, 5.0, 5.35],
        [-8.2, 4.5, 7.15],
        [-12.6, 4.7, 8.95],
      ];
      for (const [lz, r, h] of zones) {
        const pt = toWorld(0, lz);
        world.registerSolidProp?.({
          x: pt.x, z: pt.z, y: 0, collisionRadius: r, height: h, parentEntry: shipEntry, kind: "ship-deck",
        });
      }
    } else {
      // Medium Pirate Ship (ship-pirate-medium.glb, H=22): exact GLB main deck y=4.50, tapered bow, stern stairs y=5.95, stern deck y=7.55
      const zones = [
        [8.4, 1.8, 4.50],
        [4.8, 3.5, 4.50],
        [0.4, 4.4, 4.50],
        [-3.8, 4.1, 5.95],
        [-7.8, 4.2, 7.55],
      ];
      for (const [lz, r, h] of zones) {
        const pt = toWorld(0, lz);
        world.registerSolidProp?.({
          x: pt.x, z: pt.z, y: 0, collisionRadius: r, height: h, parentEntry: shipEntry, kind: "ship-deck",
        });
      }
    }
    if (s.dockSide !== 0) {
      // 2-step wooden boarding dock aligned directly with the ship's visible side gangway cutout
      const dockSteps = s.isLarge
        ? [
          { lx: s.dockSide * 8.2, lz: s.gangwayZ, w: 4.4, d: 5.0, h: 4.1 },
          { lx: s.dockSide * 12.6, lz: s.gangwayZ, w: 4.4, d: 5.0, h: 2.1 },
        ]
        : [
          { lx: s.dockSide * 7.3, lz: s.gangwayZ, w: 4.2, d: 4.8, h: 3.3 },
          { lx: s.dockSide * 11.5, lz: s.gangwayZ, w: 4.2, d: 4.8, h: 1.7 },
        ];
      for (const st of dockSteps) {
        const pt = toWorld(st.lx, st.lz);
        const isRot90 = Math.abs(Math.sin(s.rot)) > 0.7;
        const bw = isRot90 ? st.d : st.w;
        const bd = isRot90 ? st.w : st.d;
        const jGroup = new THREE.Group();
        jGroup.position.set(pt.x, 0, pt.z);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.45, bd), jettyDeckMat);
        deck.position.y = st.h - 0.225;
        jGroup.add(deck);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, st.h, 0.45), jettyPostMat);
            post.position.set(sx * (bw * 0.42), st.h * 0.5, sz * (bd * 0.42));
            jGroup.add(post);
          }
        }
        world.scene.add(jGroup);
        world.registerDestructibleObject?.("platform", jGroup, {
          x: pt.x,
          z: pt.z,
          radius: Math.max(bw, bd) * 0.6,
          collidable: true,
          halfW: bw * 0.5,
          halfD: bd * 0.5,
          height: st.h,
        });
      }
    }
  }

  // Instanced palm trees, coastal rocks, docks & supply crates
  const scenery = mapScenery(map).filter(pt =>
    !AWS_LANDMARKS[map.id].some(lm => Math.hypot(pt.x - lm.x, pt.z - lm.z) < 9) &&
    !ships.some(s => Math.hypot(pt.x - s.x, pt.z - s.z) < Math.max(8, s.halfD + 4)) &&
    !isInsidePlatformOrRampFootprint(map, pt.x, pt.z, 4.5));
  world.scenery.trees = scenery.filter((_, i) => i % 3 === 0);
  const palmsStraight = world.scenery.trees.filter((_, i) => i % 2 === 0);
  for (const p of palmsStraight) {
    const s = p.scale || 0.6;
    p.colliderHeight = 13 * s;
    p.colliderRadius = Math.max(0.35, 0.95 * s);
  }
  const palmsStraightMeshes = instances(world.scene, normalized(world.models["pirate:palm-detailed-straight"], 13), palmsStraight);
  world.registerDestructibles?.("palm", palmsStraight, palmsStraightMeshes, { collidable: true, radius: 1.8 });
  const palmsBend = world.scenery.trees.filter((_, i) => i % 2 === 1);
  for (const p of palmsBend) {
    const s = p.scale || 0.6;
    const rot = p.rotation || 0;
    p.colliderHeight = 12 * s;
    p.colliderRadius = Math.max(0.35, 0.95 * s);
    p.colliderX = p.x + Math.cos(rot) * 2.07 * s;
    p.colliderZ = p.z - Math.sin(rot) * 2.07 * s;
  }
  const palmsBendMeshes = instances(world.scene, normalized(world.models["pirate:palm-detailed-bend"], 12), palmsBend);
  world.registerDestructibles?.("palm", palmsBend, palmsBendMeshes, { collidable: true, radius: 1.8 });
  const sandRocks = scenery.filter((_, i) => i % 3 === 1);
  const sandRockMeshes = instances(world.scene, normalized(world.models["pirate:rocks-sand-a"], 3.5), sandRocks, false);
  world.registerDestructibles?.("rock", sandRocks, sandRockMeshes, {
    collidable: true,
    radius: 1.8,
    collisionRadius: p => 2.35 * (p.scale || 1),
    height: p => 3.5 * (p.scale || 1),
  });
  const crates = scenery.filter((_, i) => i % 9 === 2);
  const crateMeshes = instances(world.scene, normalized(world.models["pirate:crate"], 2.4), crates, false);
  world.registerDestructibles?.("crate", crates, crateMeshes, {
    collidable: true,
    radius: 1.4,
    halfW: p => 1.68 * (p.scale || 1),
    halfD: p => 2.04 * (p.scale || 1),
    height: p => 2.4 * (p.scale || 1),
    rotationY: p => p.rotation || 0,
  });
  const pennants = [[-12, 175], [12, 175], [-30, -35], [30, -35]].map(([x, z]) => ({ x, z, scale: 1 }));
  const pennantMeshes = instances(world.scene, normalized(world.models["pirate:flag-high-pennant"], 11), pennants, false);
  world.registerDestructibles?.("banner", pennants, pennantMeshes, {
    collidable: true, radius: 2, offsetX: -2.08, collisionRadius: 0.55, height: 11.0,
  });
  world.sign(-12, map.spawn[1] - 25, "SAIL THE EDGE ARCHIPELAGO");
}
