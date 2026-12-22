import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { instances, normalized } from "./assets.js?v=20261027-maps-1";
import { mapScenery } from "./maps.js?v=20261027-maps-1";
import { servicePlaque } from "./aws-world.js?v=20261031-voice-counts-2";
import { CLOUD_REGIONS, AWS_LANDMARKS } from "./aws-theme.js?v=20261028-voice-1";

export function buildGates(world) {
  for (const gate of world.map.gates) {
    const stone = world.material(0x5f686a);
    for (const side of [-4.3, 4.3]) {
      world.mesh(new THREE.BoxGeometry(1.2, 10, 1.4), stone, gate.x + side, 5, gate.z).castShadow = true;
    }
    world.mesh(new THREE.BoxGeometry(10, 1.2, 1.4), stone, gate.x, 10, gate.z);
    const portal = world.mesh(new THREE.TorusGeometry(3.2, 0.18, 8, 32),
      new THREE.MeshBasicMaterial({ color: gate.color }), gate.x, 4.6, gate.z);
    world.animated.push({ object: portal, type: "glow" });
    const circle = world.mesh(new THREE.RingGeometry(3, 4, 32),
      new THREE.MeshBasicMaterial({ color: gate.color, transparent: true, opacity: 0.55,
        side: THREE.DoubleSide, depthWrite: false }), gate.x, 0.08, gate.z);
    circle.rotation.x = -Math.PI / 2;
    world.sign(gate.x - 7, gate.z - 4, gate.label);
    const theme = CLOUD_REGIONS[gate.to];
    servicePlaque(world, world.scene, theme.service,
      { x: gate.x, y: 12.2, z: gate.z, width: 9, subtitle: theme.subtitle });
  }
}

export function buildExpedition(world) {
  const map = world.map;
  const ground = world.mesh(new THREE.PlaneGeometry(map.limit * 2 + 40, map.limit * 2 + 40),
    world.material(map.ground), 0, -0.08, 0);
  ground.rotation.x = -Math.PI / 2;
  if (map.id === "dungeon") {
    const floor = new THREE.Mesh(new THREE.BoxGeometry(9.7, 0.12, 9.7), world.material(0x586171));
    const tiles = [];
    for (let x = -140; x <= 140; x += 10) {
      for (let z = -140; z <= 140; z += 10) tiles.push({ x, z, scale: 1 });
    }
    instances(world.scene, floor, tiles, false);
    const stone = world.material(0x4c5363);
    for (const b of map.obstacles) {
      world.mesh(new THREE.BoxGeometry(b.width, b.height, b.depth), stone,
        b.x, b.height / 2, b.z).castShadow = true;
    }
    for (const x of [-96, 0, 96]) {
      for (const z of [-96, 0, 96]) {
        const crystal = world.mesh(new THREE.OctahedronGeometry(1.2),
          world.material(0x8b9bff, { emissive: 0x4959ac, emissiveIntensity: 0.8 }), x + 24, 5, z - 24);
        world.animated.push({ object: crystal, type: "crystal", offset: x + z });
        const lamp = world.mesh(new THREE.SphereGeometry(0.5, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0x9bddff }), x - 24, 6, z - 24);
        world.animated.push({ object: lamp, type: "glow" });
      }
    }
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
  const path = world.mesh(new THREE.PlaneGeometry(14, map.limit * 2),
    world.material(map.id === "desert" ? 0xb99a64 : 0xb0b9ba), 0, 0.015, 0);
  path.rotation.x = -Math.PI / 2;
  const cross = world.mesh(new THREE.PlaneGeometry(map.limit * 1.7, 12),
    path.material, 0, 0.02, -70);
  cross.rotation.x = -Math.PI / 2;
  const obstacleMaterial = world.material(map.id === "desert" ? 0xb7894e : 0x657680);
  for (const b of map.obstacles) {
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
    if (map.id === "mountains") {
      const snow = world.mesh(new THREE.ConeGeometry(1, b.height * 0.35, 7),
        world.material(0xe4edf0), b.x, b.height * 0.825, b.z);
      snow.scale.set(b.width * 0.2, 1, b.depth * 0.2);
    }
  }
  const scenery = mapScenery(map).filter(point =>
    !AWS_LANDMARKS[map.id].some(landmark => Math.hypot(point.x - landmark.x, point.z - landmark.z) < 9));
  world.scenery.trees = map.id === "mountains" ? scenery.filter((_, i) => i % 3 === 0) : [];
  instances(world.scene, normalized(world.models["rock-small"], map.id === "desert" ? 1.2 : 2), scenery);
  if (map.id === "mountains") {
    instances(world.scene, normalized(world.models["tree-high"], 12), world.scenery.trees);
  } else {
    instances(world.detail, normalized(world.models.Bush_1, 1), scenery.filter((_, i) => i % 4 === 0), false);
  }
  const peaks = [];
  for (let i = 0; i < 28; i++) {
    const angle = i * Math.PI * 2 / 28;
    peaks.push({ x: Math.sin(angle) * (map.limit + 50), z: Math.cos(angle) * (map.limit + 50),
      scale: 1 + i % 3 * 0.3, rotation: angle });
  }
  instances(world.scene, new THREE.Mesh(new THREE.ConeGeometry(30, 80, 5), obstacleMaterial), peaks, false);
  world.sign(-12, map.spawn[1] - 25, map.id === "mountains" ? "FOLLOW THE FROSTPEAK TRAIL" : "EXPLORE THE SUNSPIRE TOMBS");
}

function buildCitadel(world) {
  const map = world.map;
  // Stone courtyard roads
  const road = world.material(0x88919b);
  const ns = world.mesh(new THREE.PlaneGeometry(14, map.limit * 2), road, 0, 0.015, 0);
  ns.rotation.x = -Math.PI / 2;
  const ew = world.mesh(new THREE.PlaneGeometry(map.limit * 1.6, 12), road, 0, 0.02, -30);
  ew.rotation.x = -Math.PI / 2;
  const plaza = world.mesh(new THREE.CircleGeometry(24, 32), world.material(0x9aa3ad), 0, 0.025, 45);
  plaza.rotation.x = -Math.PI / 2;

  // Castle keeps & towers on every obstacle footprint
  for (const b of map.obstacles) {
    const base = normalized(world.models["castle:tower-square-base"], b.height * 0.65);
    base.position.set(b.x, 0, b.z);
    const baseSize = new THREE.Box3().setFromObject(base).getSize(new THREE.Vector3());
    base.scale.x *= b.width / Math.max(baseSize.x, 0.01);
    base.scale.z *= b.depth / Math.max(baseSize.z, 0.01);
    world.scene.add(base);
    const roof = normalized(world.models["castle:tower-square-top-roof-high"], b.height * 0.45);
    roof.position.set(b.x, b.height * 0.65, b.z);
    const roofSize = new THREE.Box3().setFromObject(roof).getSize(new THREE.Vector3());
    roof.scale.x *= (b.width * 1.05) / Math.max(roofSize.x, 0.01);
    roof.scale.z *= (b.depth * 1.05) / Math.max(roofSize.z, 0.01);
    world.scene.add(roof);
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
  instances(world.scene, normalized(world.models["castle:wall"], 16), wallSegs, false);
  const corners = [
    { x: -edge, z: -edge, scale: 1 }, { x: edge, z: -edge, scale: 1 },
    { x: -edge, z: edge, scale: 1 }, { x: edge, z: edge, scale: 1 },
  ];
  instances(world.scene, normalized(world.models["castle:tower-hexagon-base"], 30), corners, false);
  instances(world.scene, normalized(world.models["castle:tower-hexagon-roof"], 16),
    corners.map(c => ({ ...c, y: 28 })), false);

  // Scenery (trees, rocks, banners) — single instanced pass each
  const scenery = mapScenery(map).filter(pt =>
    !AWS_LANDMARKS[map.id].some(lm => Math.hypot(pt.x - lm.x, pt.z - lm.z) < 9));
  world.scenery.trees = scenery.filter((_, i) => i % 4 === 0);
  instances(world.scene, normalized(world.models["castle:tree-large"], 12), world.scenery.trees);
  instances(world.scene, normalized(world.models["castle:rocks-small"], 2.4), scenery.filter((_, i) => i % 4 === 1));
  instances(world.scene, normalized(world.models["castle:flag-banner-long"], 9),
    [[-14, 155], [14, 155], [-26, 45], [26, 45], [-24, -100], [24, -100]].map(([x, z]) => ({ x, z, scale: 1 })), false);
  world.sign(-12, map.spawn[1] - 25, "GUARD THE IAM CITADEL");
}

function buildFoundry(world) {
  const map = world.map;
  // Instanced sci-fi deck grid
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

  // Hologram planet display centerpiece (floating animated!)
  const holo = normalized(world.models["station:table-display-planet"], 14);
  holo.position.set(0, 0, -45);
  world.scene.add(holo);
  world.animated.push({ object: holo, type: "glow" });

  // Modular AI server bays on obstacles
  for (const b of map.obstacles) {
    const bay = normalized(world.models["station:structure"], b.height * 0.7);
    bay.position.set(b.x, 0, b.z);
    const baySize = new THREE.Box3().setFromObject(bay).getSize(new THREE.Vector3());
    bay.scale.x *= b.width / Math.max(baySize.x, 0.01);
    bay.scale.z *= b.depth / Math.max(baySize.z, 0.01);
    world.scene.add(bay);
    const screen = normalized(world.models["station:display-wall-wide"], 10);
    screen.position.set(b.x, 2, b.z + b.depth / 2 + 0.8);
    world.scene.add(screen);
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
  instances(world.scene, normalized(world.models["station:container-tall"], 32), pylons, false);
  for (const [x, z] of [[-52, 60], [52, 60], [-60, -85], [60, -85]]) {
    const crystal = world.mesh(new THREE.OctahedronGeometry(2.2, 0),
      world.material(0x72efdd, { emissive: 0x168aad, emissiveIntensity: 0.9 }), x, 6, z);
    world.animated.push({ object: crystal, type: "crystal", offset: x + z });
  }

  const scenery = mapScenery(map).filter(pt =>
    !AWS_LANDMARKS[map.id].some(lm => Math.hypot(pt.x - lm.x, pt.z - lm.z) < 9));
  world.scenery.trees = [];
  instances(world.scene, normalized(world.models["station:container-wide"], 5.5), scenery.filter((_, i) => i % 5 === 0));
  instances(world.scene, normalized(world.models["station:computer-system"], 4.5), scenery.filter((_, i) => i % 5 === 1));
  instances(world.scene, normalized(world.models["station:rocks"], 3), scenery.filter((_, i) => i % 5 === 2), false);
  world.sign(-12, map.spawn[1] - 25, "ENTER THE BEDROCK FOUNDRY");
}

function buildArchipelago(world) {
  const map = world.map;
  // Surrounding ocean horizon plane
  const sea = world.mesh(new THREE.PlaneGeometry(1400, 1400),
    world.material(0x1f8fa8, { roughness: 0.28, metalness: 0.22 }), 0, -0.35, 0);
  sea.rotation.x = -Math.PI / 2;
  // Wooden pier roads crossing the central sandbar
  const boardwalk = world.material(0x9b764e);
  const ns = world.mesh(new THREE.PlaneGeometry(14, map.limit * 2), boardwalk, 0, 0.02, 0);
  ns.rotation.x = -Math.PI / 2;
  const ew = world.mesh(new THREE.PlaneGeometry(map.limit * 1.5, 11), boardwalk, 0, 0.02, -35);
  ew.rotation.x = -Math.PI / 2;

  // Lighthouse / watchtower fortresses on obstacles
  for (const [idx, b] of map.obstacles.entries()) {
    const tower = normalized(world.models[idx % 2 === 0 ? "pirate:tower-complete-large" : "pirate:tower-watch"], b.height * 1.15);
    tower.position.set(b.x, 0, b.z);
    world.scene.add(tower);
    const rock = normalized(world.models[idx % 2 === 0 ? "pirate:rocks-sand-a" : "pirate:rocks-sand-b"], b.height * 0.45);
    rock.position.set(b.x + 8, 0, b.z + 8);
    world.scene.add(rock);
  }

  // Harbor ships moored just offshore (zero collision cost, huge visual drama!)
  const ships = [
    { name: "pirate:ship-large", x: -map.limit - 32, z: 30, rot: 0.3, h: 28 },
    { name: "pirate:ship-pirate-medium", x: map.limit + 32, z: -20, rot: -2.4, h: 24 },
    { name: "pirate:ship-large", x: -70, z: -map.limit - 36, rot: 1.5, h: 26 },
    { name: "pirate:boat-row-small", x: map.limit + 16, z: 85, rot: -0.6, h: 4.5 },
  ];
  for (const s of ships) {
    const model = normalized(world.models[s.name], s.h);
    model.position.set(s.x, -0.25, s.z);
    model.rotation.y = s.rot;
    world.scene.add(model);
  }

  // Instanced palm trees, coastal rocks, docks & supply crates
  const scenery = mapScenery(map).filter(pt =>
    !AWS_LANDMARKS[map.id].some(lm => Math.hypot(pt.x - lm.x, pt.z - lm.z) < 9));
  world.scenery.trees = scenery.filter((_, i) => i % 3 === 0);
  instances(world.scene, normalized(world.models["pirate:palm-detailed-straight"], 13), world.scenery.trees.filter((_, i) => i % 2 === 0));
  instances(world.scene, normalized(world.models["pirate:palm-detailed-bend"], 12), world.scenery.trees.filter((_, i) => i % 2 === 1));
  instances(world.scene, normalized(world.models["pirate:rocks-sand-a"], 3.5), scenery.filter((_, i) => i % 3 === 1), false);
  instances(world.scene, normalized(world.models["pirate:crate"], 2.4), scenery.filter((_, i) => i % 9 === 2), false);
  instances(world.scene, normalized(world.models["pirate:flag-high-pennant"], 11),
    [[-12, 175], [12, 175], [-30, -35], [30, -35]].map(([x, z]) => ({ x, z, scale: 1 })), false);
  world.sign(-12, map.spawn[1] - 25, "SAIL THE EDGE ARCHIPELAGO");
}
