/*!
 * AWS × Anime Procedural VFX Pack 2 for Three.js r118.1 (WebGL1 / GLSL ES 1.00 safe).
 * Design inspiration & presets adapted under the MIT License from:
 *   00vchannel/00GameDevs-VFX-Library
 *
 * The MIT License
 * Copyright (c) 2026 00GameDevs (@00vchannel)
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 */
import * as THREE from "./vendor/three/build/three.module.js";

export const ANIME_AWS_ARTS = Object.freeze([
  Object.freeze({
    id: "kms-golden-chains",
    service: "Amazon KMS",
    label: "王之寶庫・金鑰鎖鏈",
    englishLabel: "Gate of KMS Chains",
    color: 0xf59e0b,
    duration: 2.6,
    radius: 28,
    shape: "circle",
    damage: 75,
    effectKey: "golden-chain-rain",
  }),
  Object.freeze({
    id: "shield-rho-aegis",
    service: "AWS Shield Advanced",
    label: "熾天覆七圓環・神盾天穹",
    englishLabel: "Seven Rings of Aegis",
    color: 0xf43f5e,
    duration: 2.8,
    radius: 24,
    shape: "circle",
    centerOnPlayer: true,
    damage: 55,
    effectKey: "aegis-weave",
  }),
  Object.freeze({
    id: "kinesis-stream-slash",
    service: "Amazon Kinesis",
    label: "水呼吸・無限串流斬",
    englishLabel: "Kinesis Stream Slash",
    color: 0x0284c7,
    duration: 2.4,
    radius: 36,
    shape: "corridor",
    halfWidth: 12,
    damage: 80,
    effectKey: "tidal-surge",
  }),
  Object.freeze({
    id: "sqs-unlimited-queue",
    service: "Amazon SQS",
    label: "無限箭製・佇列連彈",
    englishLabel: "Unlimited Queue Volley",
    color: 0xea580c,
    duration: 2.6,
    radius: 34,
    shape: "circle",
    damage: 75,
    effectKey: "celestial-arrow-rain",
  }),
  Object.freeze({
    id: "direct-connect-laser",
    service: "AWS Direct Connect",
    label: "魔貫光殺・光纖專線",
    englishLabel: "Dedicated Fiber Beam",
    color: 0x7e22ce,
    duration: 2.5,
    radius: 68,
    shape: "corridor",
    halfWidth: 6,
    damage: 95,
    effectKey: "radiant-beam",
  }),
  Object.freeze({
    id: "cloudtrail-audit-matrix",
    service: "AWS CloudTrail",
    label: "六眼審計・萬象追蹤陣",
    englishLabel: "CloudTrail Audit Matrix",
    color: 0x0891b2,
    duration: 3.0,
    radius: 38,
    shape: "circle",
    damage: 70,
    effectKey: "arcane-matrix",
  }),
  Object.freeze({
    id: "glacier-deep-archive",
    service: "Amazon S3 Glacier",
    label: "氷河絕域・千年封存",
    englishLabel: "Glacier Deep Archive",
    color: 0x0369a1,
    duration: 2.8,
    radius: 32,
    shape: "circle",
    damage: 75,
    effectKey: "ice-pillar-skill",
  }),
  Object.freeze({
    id: "guardduty-threat-nova",
    service: "Amazon GuardDuty",
    label: "月牙天衝・威脅斷罪",
    englishLabel: "GuardDuty Threat Nova",
    color: 0xdc2626,
    duration: 2.5,
    radius: 60,
    shape: "corridor",
    halfWidth: 13,
    damage: 95,
    effectKey: "dark-annihilation-beam",
  }),
  Object.freeze({
    id: "transit-singularity",
    service: "AWS Transit Gateway",
    label: "萬象天引・星樞中轉",
    englishLabel: "Transit Singularity",
    color: 0x4f46e5,
    duration: 2.8,
    radius: 36,
    shape: "circle",
    damage: 85,
    effectKey: "dark-gravity-sphere",
  }),
  Object.freeze({
    id: "codepipeline-blade-rain",
    service: "AWS CodePipeline",
    label: "萬象一閃・千本部署陣",
    englishLabel: "Thousand Deploy Blades",
    color: 0x10b981,
    duration: 2.6,
    radius: 34,
    shape: "circle",
    damage: 80,
    effectKey: "precision-sword-rain",
  }),
]);

const ART_BY_KEY = new Map(ANIME_AWS_ARTS.map(art => [art.effectKey, art]));
const ART_BY_ID = new Map(ANIME_AWS_ARTS.map(art => [art.id, art]));

function track(resources, res) {
  if (res) resources.push(res);
  return res;
}

function makeMat(T, resources, color, extra = {}) {
  return track(resources, new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: T.NormalBlending,
    fog: false,
    toneMapped: false,
    side: T.DoubleSide,
    ...extra,
  }));
}

function makeEffect(T, resources, group, duration, onTick) {
  let elapsed = 0;
  let disposed = false;
  const safeDuration = Math.max(0.05, Number(duration) || 2.2);

  return {
    group,
    update(dt = 0) {
      if (disposed) return false;
      const step = Math.max(0, Number(dt) || 0);
      elapsed += step;
      const p = Math.min(1, elapsed / safeDuration);
      const fade = p < 0.7 ? 1 : Math.max(0, (1 - p) / 0.3);
      onTick(p, fade, elapsed, step);
      return p < 1;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const r of resources) {
        try { r?.dispose?.(); } catch { /* ignore */ }
      }
      resources.length = 0;
      if (group?.parent?.remove) group.parent.remove(group);
    },
  };
}

export function createAnimeAwsVfx(effectKey, { color, radius = 6, duration = 2.2, THREE: T = THREE } = {}) {
  const art = ART_BY_KEY.get(effectKey) || ART_BY_ID.get(effectKey) || ANIME_AWS_ARTS[0];
  const key = art.effectKey;
  const fxColor = color !== undefined ? color : art.color;
  const r = Math.max(1, Number(radius) || art.radius || 6);
  const dur = Math.max(0.1, Number(duration) || art.duration || 2.2);
  const group = new T.Group();
  const resources = [];

  if (key === "golden-chain-rain") {
    const chainW = Math.max(0.28, Math.min(0.65, r * 0.02));
    const chainH = Math.max(12, r * 0.72);
    const chainGeo = track(resources, new T.BoxBufferGeometry(chainW, chainH, chainW));
    const haloGeo = track(resources, new T.TorusBufferGeometry(Math.max(1.8, r * 0.11), 0.18, 6, 20));
    const chainMat = makeMat(T, resources, fxColor);
    const haloMat = makeMat(T, resources, 0xfde047);
    const items = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const dist = r * (0.24 + (i % 4) * 0.22);
      const chain = new T.Mesh(chainGeo, chainMat);
      chain.position.set(Math.cos(a) * dist, 18 + (i % 4) * 3.5, Math.sin(a) * dist);
      chain.rotation.z = (i % 2 ? 1 : -1) * 0.28;
      chain.rotation.y = a;
      group.add(chain);
      const halo = new T.Mesh(haloGeo, haloMat);
      halo.position.set(Math.cos(a) * dist, chainH * 0.7, Math.sin(a) * dist);
      halo.rotation.x = Math.PI / 2;
      group.add(halo);
      items.push({ chain, halo, delay: i * 0.035, targetY: 2.6 });
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      chainMat.opacity = fade * 0.92;
      haloMat.opacity = fade * 0.8;
      for (const it of items) {
        const local = Math.max(0, Math.min(1, (p - it.delay) / 0.36));
        it.chain.position.y = (chainH + 10) * (1 - local) + it.targetY * local;
        it.halo.rotation.z = elapsed * 2.2;
      }
    });
  }

  if (key === "aegis-weave") {
    const ringGeo = track(resources, new T.RingBufferGeometry(r * 0.5, r * 0.62, 6));
    const coreGeo = track(resources, new T.IcosahedronBufferGeometry(r * 0.32, 0));
    const rings = [];
    const ringMats = [];
    for (let i = 0; i < 7; i++) {
      const mat = makeMat(T, resources, i % 2 === 0 ? fxColor : 0x38bdf8, { opacity: 0.78 });
      const mesh = new T.Mesh(ringGeo, mat);
      mesh.position.set(0, 1.4 + i * 0.55, 0);
      mesh.rotation.x = Math.PI / 2 - 0.18 * (i - 3) * 0.25;
      group.add(mesh);
      rings.push(mesh);
      ringMats.push(mat);
    }
    const coreMat = makeMat(T, resources, 0xfda4af, { opacity: 0.58 });
    const core = new T.Mesh(coreGeo, coreMat);
    core.position.y = 2.6;
    group.add(core);
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      core.rotation.y = elapsed * 1.5;
      core.scale?.setScalar?.(0.75 + Math.sin(p * Math.PI) * 0.55);
      coreMat.opacity = fade * 0.45;
      for (let i = 0; i < rings.length; i++) {
        const spread = 0.55 + p * (0.45 + i * 0.08);
        rings[i].scale?.setScalar?.(spread);
        rings[i].rotation.z = elapsed * (i % 2 === 0 ? 1.8 : -1.8);
        ringMats[i].opacity = fade * 0.72;
      }
    });
  }

  if (key === "tidal-surge") {
    const arcR = Math.min(12, r * 0.36);
    const arcGeo = track(resources, new T.TorusBufferGeometry(arcR, 0.42, 8, 36, Math.PI * 1.15));
    const waveGeo = track(resources, new T.RingBufferGeometry(arcR * 0.55, arcR * 1.05, 32));
    const arcMat = makeMat(T, resources, fxColor);
    const waveMat = makeMat(T, resources, 0x06b6d4, { opacity: 0.78 });
    const arcs = [];
    for (let i = 0; i < 3; i++) {
      const mesh = new T.Mesh(arcGeo, arcMat);
      mesh.position.set(0, 1.6 + i * 0.85, 2 + i * 3.5);
      mesh.rotation.x = Math.PI / 2 - 0.25 + i * 0.2;
      mesh.rotation.z = -Math.PI * 0.58;
      group.add(mesh);
      arcs.push(mesh);
    }
    const wave = new T.Mesh(waveGeo, waveMat);
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(0, 0.14, 4);
    group.add(wave);
    return makeEffect(T, resources, group, dur, (p, fade, elapsed, step) => {
      arcMat.opacity = fade * 0.9;
      waveMat.opacity = fade * 0.75;
      wave.position.z = 4 + p * (r * 0.78);
      wave.scale?.setScalar?.(0.75 + p * 0.55);
      for (let i = 0; i < arcs.length; i++) {
        arcs[i].position.z = Math.max(0, p * r - i * 4.5);
        arcs[i].rotation.z += step * (2.6 + i * 0.6);
        arcs[i].scale?.setScalar?.(0.85 + Math.sin(p * Math.PI) * 0.35);
      }
    });
  }

  if (key === "celestial-arrow-rain") {
    const scale = Math.max(1, Math.min(2.4, r / 14));
    const shaftGeo = track(resources, new T.CylinderBufferGeometry(0.12 * scale, 0.22 * scale, 5.2 * scale, 5));
    const tipGeo = track(resources, new T.ConeBufferGeometry(0.36 * scale, 1.1 * scale, 5));
    const ringGeo = track(resources, new T.RingBufferGeometry(r * 0.72, r * 0.9, 32));
    const arrowMat = makeMat(T, resources, fxColor);
    const tipMat = makeMat(T, resources, 0xfacc15);
    const ringMat = makeMat(T, resources, fxColor, { opacity: 0.65 });
    const ground = new T.Mesh(ringGeo, ringMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.1;
    group.add(ground);
    const arrows = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const dist = r * (0.16 + (i % 4) * 0.22);
      const pivot = new T.Group();
      const shaft = new T.Mesh(shaftGeo, arrowMat);
      const tip = new T.Mesh(tipGeo, tipMat);
      tip.position.y = -2.8 * scale;
      tip.rotation.x = Math.PI;
      pivot.add(shaft);
      pivot.add(tip);
      pivot.position.set(Math.cos(a) * dist, 24, Math.sin(a) * dist);
      pivot.rotation.z = 0.18;
      group.add(pivot);
      arrows.push({ pivot, delay: (i % 9) * 0.05 });
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      arrowMat.opacity = fade * 0.95;
      tipMat.opacity = fade;
      ringMat.opacity = fade * 0.65;
      ground.rotation.z = elapsed * 1.4;
      for (const it of arrows) {
        const local = Math.max(0, Math.min(1, (p - it.delay) / 0.32));
        it.pivot.position.y = 26 * (1 - local) + 1.8 * local;
      }
    });
  }

  if (key === "radiant-beam") {
    const beamLen = Math.max(24, r);
    const coreGeo = track(resources, new T.CylinderBufferGeometry(1.4, 2.2, beamLen, 12));
    const outerGeo = track(resources, new T.CylinderBufferGeometry(3.6, 4.6, beamLen, 12));
    const spiralGeo = track(resources, new T.TorusBufferGeometry(5.2, 0.32, 6, 24));
    const coreMat = makeMat(T, resources, 0xe879f9);
    const outerMat = makeMat(T, resources, fxColor, { opacity: 0.72 });
    const spiralMat = makeMat(T, resources, 0xc084fc, { opacity: 0.88 });
    const core = new T.Mesh(coreGeo, coreMat);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 2.8, beamLen * 0.5);
    group.add(core);
    const outer = new T.Mesh(outerGeo, outerMat);
    outer.rotation.x = Math.PI / 2;
    outer.position.set(0, 2.8, beamLen * 0.5);
    group.add(outer);
    const spirals = [];
    for (let i = 0; i < 6; i++) {
      const s = new T.Mesh(spiralGeo, spiralMat);
      s.position.set(0, 2.8, (i + 0.5) * (beamLen / 6));
      group.add(s);
      spirals.push(s);
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      const pulse = 0.88 + Math.sin(elapsed * 18) * 0.2;
      coreMat.opacity = fade * 0.96;
      outerMat.opacity = fade * 0.72;
      spiralMat.opacity = fade * 0.85;
      core.scale?.set?.(pulse, 1, pulse);
      outer.scale?.set?.(pulse * 1.15, 1, pulse * 1.15);
      for (let i = 0; i < spirals.length; i++) {
        spirals[i].rotation.z = elapsed * (i % 2 ? 4 : -4);
        spirals[i].scale?.setScalar?.(0.8 + p * 0.9);
      }
    });
  }

  if (key === "arcane-matrix") {
    const outerGeo = track(resources, new T.RingBufferGeometry(r * 0.76, r * 0.92, 6));
    const innerGeo = track(resources, new T.RingBufferGeometry(r * 0.42, r * 0.56, 4));
    const runeGeo = track(resources, new T.OctahedronBufferGeometry(0.42, 0));
    const outerMat = makeMat(T, resources, fxColor);
    const innerMat = makeMat(T, resources, 0x22d3ee);
    const runeMat = makeMat(T, resources, 0x38bdf8);
    const outer = new T.Mesh(outerGeo, outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = 0.12;
    group.add(outer);
    const inner = new T.Mesh(innerGeo, innerMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.18;
    group.add(inner);
    const runes = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rune = new T.Mesh(runeGeo, runeMat);
      rune.position.set(Math.cos(a) * r * 0.68, 1.8, Math.sin(a) * r * 0.68);
      group.add(rune);
      runes.push({ mesh: rune, angle: a });
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      outerMat.opacity = fade * 0.9;
      innerMat.opacity = fade * 0.85;
      runeMat.opacity = fade;
      outer.rotation.z = elapsed * 1.1;
      inner.rotation.z = -elapsed * 1.9;
      for (const rn of runes) {
        const a = rn.angle + elapsed * 1.5;
        rn.mesh.position.x = Math.cos(a) * r * 0.68;
        rn.mesh.position.z = Math.sin(a) * r * 0.68;
        rn.mesh.position.y = 1.6 + Math.sin(elapsed * 3.5 + rn.angle) * 0.65;
        rn.mesh.rotation.y = elapsed * 3.2;
      }
    });
  }

  if (key === "ice-pillar-skill") {
    const pScale = Math.max(1, Math.min(2.6, r / 12));
    const discGeo = track(resources, new T.CircleBufferGeometry(r * 0.94, 32));
    const pillarGeo = track(resources, new T.ConeBufferGeometry(1.1 * pScale, 7.5 * pScale, 5));
    const discMat = makeMat(T, resources, fxColor, { opacity: 0.55 });
    const pillarMat = makeMat(T, resources, 0x38bdf8, { opacity: 0.9 });
    const disc = new T.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.08;
    group.add(disc);
    const pillars = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dist = r * (0.28 + (i % 3) * 0.28);
      const mesh = new T.Mesh(pillarGeo, pillarMat);
      mesh.position.set(Math.cos(a) * dist, -3, Math.sin(a) * dist);
      mesh.rotation.z = (i % 2 ? 1 : -1) * 0.14;
      group.add(mesh);
      pillars.push({ mesh, delay: i * 0.03 });
    }
    return makeEffect(T, resources, group, dur, (p, fade) => {
      discMat.opacity = fade * 0.45;
      pillarMat.opacity = fade * 0.88;
      for (const pl of pillars) {
        const rise = Math.max(0, Math.min(1, (p - pl.delay) / 0.25));
        pl.mesh.position.y = -3 * (1 - rise) + (3.2 * pScale) * rise;
      }
    });
  }

  if (key === "dark-annihilation-beam") {
    const waveR = Math.max(10, Math.min(18, r * 0.28));
    const crescentGeo = track(resources, new T.TorusBufferGeometry(waveR, 0.85, 8, 32, Math.PI));
    const coreGeo = track(resources, new T.CylinderBufferGeometry(1.4, 2.8, Math.max(18, r * 0.45), 10));
    const cresMat = makeMat(T, resources, fxColor);
    const coreMat = makeMat(T, resources, 0x09040e, { opacity: 0.92 });
    const crescents = [];
    for (let i = 0; i < 4; i++) {
      const c = new T.Mesh(crescentGeo, cresMat);
      c.position.y = 3.2;
      c.rotation.z = (i - 1.5) * 0.28;
      group.add(c);
      crescents.push(c);
    }
    const core = new T.Mesh(coreGeo, coreMat);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 3.2, r * 0.25);
    group.add(core);
    return makeEffect(T, resources, group, dur, (p, fade) => {
      cresMat.opacity = fade * 0.95;
      coreMat.opacity = fade * 0.85;
      core.scale?.set?.(0.75 + p * 1.15, 1, 0.75 + p * 1.15);
      for (let i = 0; i < crescents.length; i++) {
        crescents[i].position.z = p * r - i * 4.2;
        crescents[i].scale?.setScalar?.(0.85 + p * 0.7);
      }
    });
  }

  if (key === "dark-gravity-sphere") {
    const sphereGeo = track(resources, new T.SphereBufferGeometry(r * 0.34, 16, 16));
    const ringGeo = track(resources, new T.TorusBufferGeometry(r * 0.72, 0.16, 8, 32));
    const debrisGeo = track(resources, new T.BoxBufferGeometry(0.35, 0.35, 0.35));
    const sphereMat = makeMat(T, resources, 0x0f0720, { opacity: 0.94 });
    const ringMat = makeMat(T, resources, fxColor);
    const debrisMat = makeMat(T, resources, 0xa78bfa);
    const sphere = new T.Mesh(sphereGeo, sphereMat);
    sphere.position.y = 3.2;
    group.add(sphere);
    const ringA = new T.Mesh(ringGeo, ringMat);
    ringA.position.y = 3.2;
    ringA.rotation.x = Math.PI / 2 - 0.35;
    group.add(ringA);
    const ringB = new T.Mesh(ringGeo, ringMat);
    ringB.position.y = 3.2;
    ringB.rotation.x = Math.PI / 2 + 0.35;
    group.add(ringB);
    const orbs = [];
    for (let i = 0; i < 10; i++) {
      const m = new T.Mesh(debrisGeo, debrisMat);
      group.add(m);
      orbs.push({ mesh: m, angle: (i / 10) * Math.PI * 2, yOff: ((i % 3) - 1) * 0.9 });
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      const pulse = 0.8 + Math.sin(elapsed * 8) * 0.16;
      sphere.scale?.setScalar?.(pulse * (0.6 + p * 0.55));
      sphereMat.opacity = fade * 0.9;
      ringMat.opacity = fade * 0.9;
      debrisMat.opacity = fade;
      ringA.rotation.z = elapsed * 2.4;
      ringB.rotation.z = -elapsed * 2.8;
      const pull = r * (0.95 - p * 0.55);
      for (const ob of orbs) {
        const a = ob.angle + elapsed * 3.1;
        ob.mesh.position.set(Math.cos(a) * pull, 3.2 + ob.yOff, Math.sin(a) * pull);
        ob.mesh.rotation.x += 0.08;
        ob.mesh.rotation.y += 0.06;
      }
    });
  }

  // Default: "precision-sword-rain" (AWS CodePipeline)
  const bScale = Math.max(1, Math.min(2.4, r / 14));
  const bladeGeo = track(resources, new T.BoxBufferGeometry(0.28 * bScale, 4.4 * bScale, 0.12 * bScale));
  const ringGeo = track(resources, new T.RingBufferGeometry(r * 0.72, r * 0.9, 32));
  const bladeMat = makeMat(T, resources, fxColor);
  const ringMat = makeMat(T, resources, 0x22c55e, { opacity: 0.78 });
  const ring = new T.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.1;
  group.add(ring);
  const blades = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const dist = r * (0.16 + (i % 4) * 0.22);
    const blade = new T.Mesh(bladeGeo, bladeMat);
    blade.position.set(Math.cos(a) * dist, 24, Math.sin(a) * dist);
    group.add(blade);
    blades.push({ mesh: blade, delay: (i % 10) * 0.045 });
  }
  return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
    bladeMat.opacity = fade * 0.95;
    ringMat.opacity = fade * 0.72;
    ring.rotation.z = elapsed * 1.6;
    for (const bl of blades) {
      const local = Math.max(0, Math.min(1, (p - bl.delay) / 0.3));
      bl.mesh.position.y = 24 * (1 - local) + 2.0 * local;
    }
  });
}
