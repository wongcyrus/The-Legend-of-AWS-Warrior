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

import { createConvergenceOrbMaterial, createAnamorphicFlareMaterial, createConvergenceBeamMaterial, createShockwaveRingMaterial } from "./convergence-vfx.js?v=20261228-110";
import { buildBlackFlashGeometry, createBlackFlashMaterial, createMagmaCraterMaterial, createGetsugaCrescentMaterial, createUkiyoWaterWaveMaterial, createGatePortalMaterial, createRhoAiasPetalMaterial, createSpiralBeamMaterial, createFrostPrismMaterial, createAuditRuneMatrixMaterial } from "./anime-magic-vfx.js?v=20261228-113";

export const ANIME_AWS_ARTS = Object.freeze([
  Object.freeze({
    id: "kms-golden-chains",
    service: "Amazon KMS",
    label: "王之寶庫・金鑰鎖鏈",
    englishLabel: "Gate of KMS Chains",
    color: 0xf59e0b,
    duration: 2.6,
    radius: 36,
    shape: "circle",
    damage: 675,
    effectKey: "golden-chain-rain",
  }),
  Object.freeze({
    id: "shield-rho-aegis",
    service: "AWS Shield Advanced",
    label: "熾天覆七圓環・神盾天穹",
    englishLabel: "Seven Rings of Aegis",
    color: 0xf43f5e,
    duration: 2.8,
    radius: 28,
    shape: "corridor",
    halfWidth: 10,
    damage: 450,
    effectKey: "aegis-weave",
  }),
  Object.freeze({
    id: "kinesis-stream-slash",
    service: "Amazon Kinesis",
    label: "水呼吸・無限串流斬",
    englishLabel: "Kinesis Stream Slash",
    color: 0x0284c7,
    duration: 2.4,
    radius: 52,
    shape: "corridor",
    halfWidth: 13,
    damage: 645,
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
    damage: 645,
    effectKey: "celestial-arrow-rain",
  }),
  Object.freeze({
    id: "direct-connect-laser",
    service: "AWS Direct Connect",
    label: "魔貫光殺・光纖專線",
    englishLabel: "Dedicated Fiber Beam",
    color: 0x7e22ce,
    duration: 2.5,
    radius: 92,
    shape: "corridor",
    halfWidth: 8,
    damage: 960,
    effectKey: "radiant-beam",
  }),
  Object.freeze({
    id: "cloudtrail-audit-matrix",
    service: "AWS CloudTrail",
    label: "六眼審計・萬象追蹤陣",
    englishLabel: "CloudTrail Audit Matrix",
    color: 0x0891b2,
    duration: 3.0,
    radius: 34,
    shape: "circle",
    damage: 540,
    effectKey: "arcane-matrix",
  }),
  Object.freeze({
    id: "glacier-deep-archive",
    service: "Amazon S3 Glacier",
    label: "氷河絕域・千年封存",
    englishLabel: "Glacier Deep Archive",
    color: 0x0369a1,
    duration: 2.8,
    radius: 34,
    shape: "circle",
    damage: 570,
    effectKey: "ice-pillar-skill",
  }),
  Object.freeze({
    id: "guardduty-threat-nova",
    service: "Amazon GuardDuty",
    label: "月牙天衝・威脅斷罪",
    englishLabel: "GuardDuty Threat Nova",
    color: 0xdc2626,
    duration: 2.5,
    radius: 72,
    shape: "corridor",
    halfWidth: 14,
    damage: 780,
    effectKey: "dark-annihilation-beam",
  }),
  Object.freeze({
    id: "transit-singularity",
    service: "AWS Transit Gateway",
    label: "萬象天引・星樞中轉",
    englishLabel: "Transit Singularity",
    color: 0x4f46e5,
    duration: 2.8,
    radius: 84,
    shape: "corridor",
    halfWidth: 13,
    damage: 915,
    effectKey: "dark-gravity-sphere",
  }),
  Object.freeze({
    id: "codepipeline-blade-rain",
    service: "AWS CodePipeline",
    label: "萬象一閃・千本部署陣",
    englishLabel: "Thousand Deploy Blades",
    color: 0x10b981,
    duration: 2.6,
    radius: 36,
    shape: "circle",
    damage: 720,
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
    const chainH = Math.max(10, r * 0.42);
    const chainGeo = track(resources, new T.BoxBufferGeometry(chainW, chainH, chainW));
    const hasPortal = typeof createGatePortalMaterial === "function" && typeof T.ShaderMaterial === "function";
    const haloGeo = track(resources, hasPortal
      ? new T.CircleBufferGeometry(Math.max(2.6, r * 0.13), 28)
      : new T.TorusBufferGeometry(Math.max(1.8, r * 0.11), 0.18, 6, 20));
    const groundSealGeo = track(resources, new T.CircleBufferGeometry(r * 0.92, 44));
    const chainMat = makeMat(T, resources, fxColor);
    const haloMat = track(resources, hasPortal
      ? createGatePortalMaterial(T, { primaryColor: 0xf59e0b, rimColor: 0xfff5c0 })
      : makeMat(T, resources, 0xfde047));
    const groundSealMat = track(resources, hasPortal
      ? createGatePortalMaterial(T, { primaryColor: 0xd97706, rimColor: 0xfef08a })
      : makeMat(T, resources, 0xf59e0b, { opacity: 0.65 }));
    const groundSeal = new T.Mesh(groundSealGeo, groundSealMat);
    groundSeal.rotation.x = -Math.PI / 2;
    groundSeal.position.y = 0.16;
    group.add(groundSeal);
    const items = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const dist = r * (0.24 + (i % 4) * 0.20);
      const portalY = 10.5 + (i % 3) * 2.4;
      const chain = new T.Mesh(chainGeo, chainMat);
      chain.position.set(Math.cos(a) * dist, portalY, Math.sin(a) * dist);
      chain.rotation.z = (i % 2 ? 1 : -1) * 0.28;
      chain.rotation.y = a;
      group.add(chain);
      const halo = new T.Mesh(haloGeo, haloMat);
      halo.position.set(Math.cos(a) * dist, portalY + 2.2, Math.sin(a) * dist);
      halo.rotation.x = Math.PI / 2;
      group.add(halo);
      items.push({ chain, halo, portalY, delay: i * 0.032, targetY: 3.4 });
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      chainMat.opacity = fade * 0.94;
      if (haloMat.uniforms) {
        haloMat.uniforms.uTime.value = elapsed;
        haloMat.uniforms.uOpacity.value = fade;
      } else haloMat.opacity = fade * 0.8;
      if (groundSealMat.uniforms) {
        groundSealMat.uniforms.uTime.value = elapsed * 1.2;
        groundSealMat.uniforms.uOpacity.value = fade * 0.88;
      } else groundSealMat.opacity = fade * 0.65;
      groundSeal.rotation.z = -elapsed * 0.9;
      for (const it of items) {
        const local = Math.max(0, Math.min(1, (p - it.delay) / 0.34));
        it.chain.position.y = (it.portalY + 3.5) * (1 - local) + it.targetY * local;
        it.halo.rotation.z = elapsed * 2.2;
      }
    });
  }

  if (key === "aegis-weave") {
    const hasPetal = typeof createRhoAiasPetalMaterial === "function" && typeof T.ShaderMaterial === "function";
    const shieldR = Math.min(8.4, Math.max(5.2, r * 0.28));
    const centerY = shieldR * 0.72 + 0.7;
    const ringGeo = track(resources, hasPetal
      ? new T.CircleBufferGeometry(shieldR, 36)
      : new T.RingBufferGeometry(shieldR * 0.76, shieldR, 6));
    const waveGeo = track(resources, new T.TorusBufferGeometry(shieldR * 0.88, 0.28, 8, 36));
    const coreGeo = track(resources, new T.OctahedronBufferGeometry(1.15, 0));
    const rings = [];
    const ringMats = [];
    for (let i = 0; i < 7; i++) {
      const mat = track(resources, hasPetal
        ? createRhoAiasPetalMaterial(T, { petalColor: i % 2 === 0 ? fxColor : 0x38bdf8, rimColor: 0xffe4ec })
        : makeMat(T, resources, i % 2 === 0 ? fxColor : 0x38bdf8, { opacity: 0.78 }));
      const mesh = new T.Mesh(ringGeo, mat);
      // 7 tightly layered upright Rho Aias petals in front of the caster (+Z), never pointing to the sky
      mesh.position.set(0, centerY, 2.6 + i * 0.58);
      mesh.rotation.set(0, 0, i * 0.45);
      group.add(mesh);
      rings.push(mesh);
      ringMats.push(mat);
    }
    const waves = [];
    for (let i = 0; i < 3; i++) {
      const wMat = makeMat(T, resources, i % 2 === 0 ? 0xffd1e0 : fxColor, { opacity: 0.82 });
      const wave = new T.Mesh(waveGeo, wMat);
      wave.position.set(0, centerY, 4.0 + i * 4.0);
      group.add(wave);
      waves.push({ mesh: wave, mat: wMat, phase: i / 3 });
    }
    const coreMat = makeMat(T, resources, 0xffe4ec, { opacity: 0.88 });
    const core = new T.Mesh(coreGeo, coreMat);
    core.position.set(0, centerY, 2.6);
    group.add(core);
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      const surge = Math.pow(Math.min(1, Math.max(0, (p - 0.16) / 0.68)), 1.3);
      const maxPush = Math.max(6, Math.min(14, r * 0.46));
      const wallOffset = surge * maxPush;
      core.rotation.y = elapsed * 2.2;
      core.rotation.z = elapsed * 1.4;
      core.position.z = 2.6 + wallOffset;
      core.scale?.setScalar?.(0.8 + Math.sin(p * Math.PI) * 0.45);
      coreMat.opacity = fade * 0.85;
      for (let i = 0; i < rings.length; i++) {
        const bloom = Math.min(1, Math.max(0.08, (p - i * 0.032) / 0.18));
        const layerScale = bloom * (0.58 + i * 0.085);
        rings[i].scale?.setScalar?.(layerScale);
        rings[i].position.z = 2.6 + i * 0.62 + wallOffset;
        rings[i].rotation.x = 0;
        rings[i].rotation.z = i * 0.45 + elapsed * (i % 2 === 0 ? 1.25 : -1.25);
        if (ringMats[i].uniforms) {
          ringMats[i].uniforms.uTime.value = elapsed + i * 0.32;
          ringMats[i].uniforms.uOpacity.value = fade * 0.94;
        } else ringMats[i].opacity = fade * 0.75;
      }
      for (const w of waves) {
        const wp = (p * 1.65 + w.phase) % 1;
        w.mesh.position.z = 3.5 + wp * Math.max(12, r - 3.5);
        w.mesh.scale?.setScalar?.(0.75 + wp * 0.58);
        w.mat.opacity = fade * (1 - wp) * 0.85;
      }
    });
  }

  if (key === "tidal-surge") {
    const hasWater = typeof createUkiyoWaterWaveMaterial === "function" && typeof T.ShaderMaterial === "function";
    const arcR = Math.min(12.5, r * 0.38);
    const arcGeo = track(resources, hasWater
      ? new T.TorusBufferGeometry(arcR, 1.35, 10, 40, Math.PI * 1.2)
      : new T.TorusBufferGeometry(arcR, 0.42, 8, 36, Math.PI * 1.15));
    const waveGeo = track(resources, new T.RingBufferGeometry(arcR * 0.52, arcR * 1.08, 36));
    const arcMat = track(resources, hasWater
      ? createUkiyoWaterWaveMaterial(T)
      : makeMat(T, resources, fxColor));
    const waveMat = track(resources, hasWater
      ? createUkiyoWaterWaveMaterial(T)
      : makeMat(T, resources, 0x06b6d4, { opacity: 0.78 }));
    const arcs = [];
    for (let i = 0; i < 3; i++) {
      const mesh = new T.Mesh(arcGeo, arcMat);
      mesh.position.set(0, 2.2 + i * 1.1, 2 + i * 3.5);
      mesh.rotation.x = Math.PI / 2 - 0.25 + i * 0.2;
      mesh.rotation.z = -Math.PI * 0.58;
      group.add(mesh);
      arcs.push(mesh);
    }
    const wave = new T.Mesh(waveGeo, waveMat);
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(0, 0.16, 4);
    group.add(wave);
    return makeEffect(T, resources, group, dur, (p, fade, elapsed, step) => {
      if (arcMat.uniforms) {
        arcMat.uniforms.uTime.value = elapsed;
        arcMat.uniforms.uOpacity.value = fade;
      } else arcMat.opacity = fade * 0.9;
      if (waveMat.uniforms) {
        waveMat.uniforms.uTime.value = elapsed;
        waveMat.uniforms.uOpacity.value = fade * 0.92;
      } else waveMat.opacity = fade * 0.75;
      wave.position.z = 4 + p * (r * 0.78);
      wave.scale?.setScalar?.(0.75 + p * 0.58);
      for (let i = 0; i < arcs.length; i++) {
        arcs[i].position.z = Math.max(0, p * r - i * 4.5);
        arcs[i].rotation.z += step * (2.6 + i * 0.6);
        arcs[i].scale?.setScalar?.(0.88 + Math.sin(p * Math.PI) * 0.35);
      }
    });
  }

  if (key === "celestial-arrow-rain") {
    const scale = Math.max(1, Math.min(2.4, r / 14));
    const shaftGeo = track(resources, new T.CylinderBufferGeometry(0.12 * scale, 0.22 * scale, 5.2 * scale, 5));
    const tipGeo = track(resources, new T.ConeBufferGeometry(0.36 * scale, 1.1 * scale, 5));
    const hasPortal = typeof createGatePortalMaterial === "function" && typeof T.ShaderMaterial === "function";
    const ringGeo = track(resources, hasPortal
      ? new T.CircleBufferGeometry(r * 0.92, 40)
      : new T.RingBufferGeometry(r * 0.72, r * 0.9, 32));
    const arrowMat = makeMat(T, resources, fxColor);
    const tipMat = makeMat(T, resources, 0xfacc15);
    const ringMat = track(resources, hasPortal
      ? createGatePortalMaterial(T, { primaryColor: 0xea580c, rimColor: 0xfef08a })
      : makeMat(T, resources, fxColor, { opacity: 0.65 }));
    const ground = new T.Mesh(ringGeo, ringMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.14;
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
      if (ringMat.uniforms) {
        ringMat.uniforms.uTime.value = elapsed;
        ringMat.uniforms.uOpacity.value = fade * 0.85;
      } else ringMat.opacity = fade * 0.65;
      ground.rotation.z = elapsed * 1.4;
      for (const it of arrows) {
        const local = Math.max(0, Math.min(1, (p - it.delay) / 0.32));
        it.pivot.position.y = 26 * (1 - local) + 1.8 * local;
      }
    });
  }

  if (key === "radiant-beam") {
    const beamLen = Math.max(24, r);
    const hasSpiral = typeof createSpiralBeamMaterial === "function" && typeof T.ShaderMaterial === "function";
    const coreGeo = track(resources, new T.CylinderBufferGeometry(1.5, 2.2, beamLen, 16, 1, true));
    const outerGeo = track(resources, new T.CylinderBufferGeometry(4.2, 5.2, beamLen, 20, 1, true));
    const spiralGeo = track(resources, hasSpiral
      ? new T.RingBufferGeometry(0.68, 1.18, 32)
      : new T.TorusBufferGeometry(5.2, 0.32, 6, 24));
    const coreMat = makeMat(T, resources, 0xfef08a);
    const outerMat = track(resources, hasSpiral
      ? createSpiralBeamMaterial(T, { coreColor: 0xfef08a, spiralColor: fxColor })
      : makeMat(T, resources, fxColor, { opacity: 0.72 }));
    const spiralMat = track(resources, hasSpiral && typeof createShockwaveRingMaterial === "function"
      ? createShockwaveRingMaterial(T, { color: 0xc084fc })
      : makeMat(T, resources, 0xc084fc, { opacity: 0.88 }));
    const core = new T.Mesh(coreGeo, coreMat);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 3.2, beamLen * 0.5);
    group.add(core);
    const outer = new T.Mesh(outerGeo, outerMat);
    outer.rotation.x = Math.PI / 2;
    outer.position.set(0, 3.2, beamLen * 0.5);
    group.add(outer);
    const spirals = [];
    for (let i = 0; i < 6; i++) {
      const s = new T.Mesh(spiralGeo, spiralMat);
      s.position.set(0, 3.2, (i + 0.5) * (beamLen / 6));
      if (hasSpiral) s.scale?.setScalar?.(6.2);
      group.add(s);
      spirals.push(s);
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      const pulse = 0.88 + Math.sin(elapsed * 18) * 0.2;
      coreMat.opacity = fade * 0.96;
      if (outerMat.uniforms) {
        outerMat.uniforms.uTime.value = elapsed;
        outerMat.uniforms.uOpacity.value = fade;
      } else outerMat.opacity = fade * 0.72;
      if (spiralMat.uniforms) {
        spiralMat.uniforms.uAge.value = elapsed;
        spiralMat.uniforms.uPower.value = fade * 1.1;
      } else spiralMat.opacity = fade * 0.85;
      core.scale?.set?.(pulse, 1, pulse);
      outer.scale?.set?.(pulse * 1.15, 1, pulse * 1.15);
      for (let i = 0; i < spirals.length; i++) {
        spirals[i].rotation.z = elapsed * (i % 2 ? 4 : -4);
        spirals[i].scale?.setScalar?.((hasSpiral ? 5.2 : 0.8) + p * (hasSpiral ? 3.5 : 0.9));
      }
    });
  }

  if (key === "arcane-matrix") {
    const hasAuditShader = typeof createAuditRuneMatrixMaterial === "function" && typeof T.ShaderMaterial === "function";
    const outerGeo = track(resources, hasAuditShader
      ? new T.CircleBufferGeometry(r * 0.96, 48)
      : new T.RingBufferGeometry(r * 0.76, r * 0.92, 6));
    const innerGeo = track(resources, new T.RingBufferGeometry(r * 0.42, r * 0.56, 6));
    const runeGeo = track(resources, new T.OctahedronBufferGeometry(0.65, 0));
    const outerMat = track(resources, hasAuditShader
      ? createAuditRuneMatrixMaterial(T, { cyanColor: fxColor, accentColor: 0xe0f2fe })
      : makeMat(T, resources, fxColor));
    const innerMat = makeMat(T, resources, 0x22d3ee, { opacity: 0.78 });
    const runeMat = makeMat(T, resources, 0x7dd3fc);
    const outer = new T.Mesh(outerGeo, outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = 0.16;
    group.add(outer);
    const inner = new T.Mesh(innerGeo, innerMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 2.4;
    group.add(inner);
    const runes = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rune = new T.Mesh(runeGeo, runeMat);
      rune.position.set(Math.cos(a) * r * 0.68, 2.2, Math.sin(a) * r * 0.68);
      group.add(rune);
      runes.push({ mesh: rune, angle: a });
    }
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      if (outerMat.uniforms) {
        outerMat.uniforms.uTime.value = elapsed;
        outerMat.uniforms.uOpacity.value = fade;
      } else outerMat.opacity = fade * 0.9;
      innerMat.opacity = fade * 0.85;
      runeMat.opacity = fade;
      if (!hasAuditShader) outer.rotation.z = elapsed * 1.1;
      inner.rotation.z = -elapsed * 1.9;
      for (const rn of runes) {
        const a = rn.angle + elapsed * 1.5;
        rn.mesh.position.x = Math.cos(a) * r * 0.68;
        rn.mesh.position.z = Math.sin(a) * r * 0.68;
        rn.mesh.position.y = 2.0 + Math.sin(elapsed * 3.5 + rn.angle) * 0.85;
        rn.mesh.rotation.y = elapsed * 3.2;
      }
    });
  }

  if (key === "ice-pillar-skill") {
    const pScale = Math.max(1, Math.min(2.6, r / 12));
    const hasIce = typeof createFrostPrismMaterial === "function" && typeof T.ShaderMaterial === "function";
    const discGeo = track(resources, new T.CircleBufferGeometry(r * 0.94, 36));
    const pillarGeo = track(resources, new T.ConeBufferGeometry(1.25 * pScale, 8.2 * pScale, 5));
    const discMat = track(resources, hasIce && typeof createMagmaCraterMaterial === "function"
      ? createMagmaCraterMaterial(T, { hotColor: 0x38bdf8, coolColor: 0x062c4a })
      : makeMat(T, resources, fxColor, { opacity: 0.55 }));
    const pillarMat = track(resources, hasIce
      ? createFrostPrismMaterial(T)
      : makeMat(T, resources, 0x38bdf8, { opacity: 0.9 }));
    const disc = new T.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.10;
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
    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      if (discMat.uniforms) {
        discMat.uniforms.uTime.value = elapsed;
        discMat.uniforms.uProgress.value = p;
      } else discMat.opacity = fade * 0.45;
      if (pillarMat.uniforms) {
        pillarMat.uniforms.uTime.value = elapsed;
        pillarMat.uniforms.uOpacity.value = fade * 0.94;
      } else pillarMat.opacity = fade * 0.88;
      for (const pl of pillars) {
        const rise = Math.max(0, Math.min(1, (p - pl.delay) / 0.25));
        pl.mesh.position.y = -3 * (1 - rise) + (3.2 * pScale) * rise;
      }
    });
  }

  if (key === "dark-annihilation-beam") {
    const hasGetsuga = typeof createGetsugaCrescentMaterial === "function" && typeof T.ShaderMaterial === "function";
    const waveR = Math.max(11, Math.min(18, r * 0.30));
    const crescentGeo = track(resources, new T.TorusBufferGeometry(waveR, hasGetsuga ? 2.1 : 0.85, 10, 36, Math.PI));
    const coreGeo = track(resources, new T.CylinderBufferGeometry(1.1, 2.2, Math.max(18, r * 0.42), 14, 1, true));
    const cresMat = track(resources, hasGetsuga
      ? createGetsugaCrescentMaterial(T, { coreColor: 0x09020a, edgeColor: 0xff1436 })
      : makeMat(T, resources, fxColor));
    const coreMat = track(resources, hasGetsuga && typeof createSpiralBeamMaterial === "function"
      ? createSpiralBeamMaterial(T, { coreColor: 0xff1e42, spiralColor: 0x16031c })
      : makeMat(T, resources, 0x09040e, { opacity: 0.72 }));
    const crescents = [];
    for (let i = 0; i < 4; i++) {
      const c = new T.Mesh(crescentGeo, cresMat);
      c.position.y = 4.2;
      c.rotation.z = (i - 1.5) * 0.26;
      group.add(c);
      crescents.push(c);
    }
    const core = new T.Mesh(coreGeo, coreMat);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 3.8, r * 0.22);
    group.add(core);

    let flashBolts = null;
    if (hasGetsuga && typeof buildBlackFlashGeometry === "function" && typeof createBlackFlashMaterial === "function") {
      const bfGeo = track(resources, buildBlackFlashGeometry(T));
      const bfMat = track(resources, createBlackFlashMaterial(T, { coreColor: 0x05010a, edgeColor: 0xff0d32, flareColor: 0xffc88a }));
      flashBolts = new T.Mesh(bfGeo, bfMat);
      flashBolts.position.set(0, 4.5, 4);
      flashBolts.scale?.setScalar?.(7.2);
      group.add(flashBolts);
    }

    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      if (cresMat.uniforms) {
        cresMat.uniforms.uTime.value = elapsed;
        cresMat.uniforms.uOpacity.value = fade;
      } else cresMat.opacity = fade * 0.95;
      if (coreMat.uniforms) {
        coreMat.uniforms.uTime.value = elapsed * 1.4;
        coreMat.uniforms.uOpacity.value = fade * 0.85;
      } else coreMat.opacity = fade * 0.72;
      core.scale?.set?.(0.75 + p * 0.85, 1, 0.75 + p * 0.85);
      for (let i = 0; i < crescents.length; i++) {
        crescents[i].position.z = p * r - i * 4.4;
        crescents[i].scale?.setScalar?.(0.85 + p * 0.72);
      }
      if (flashBolts) {
        flashBolts.position.z = Math.min(r, p * r + 3);
        if (flashBolts.material?.uniforms?.uAge) flashBolts.material.uniforms.uAge.value = p;
      }
    });
  }

  if (key === "dark-gravity-sphere") {
    // 萬象天引・星樞中轉 (Transit Singularity — AWS Transit Gateway):
    // Distinct Indigo-Cyan Star-Hub Wormhole with 6 radial Transit-Spoke beams,
    // dual tilted Saturn accretion rings, and orbiting data-packet star nodes (zero Hollow Purple duplication).
    const hasWormhole = typeof createAuditRuneMatrixMaterial === "function" && typeof T.ShaderMaterial === "function";
    const travelRange = Math.max(48, r);
    const hubRad = Math.min(7.8, Math.max(5.4, travelRange * 0.095));
    const coreGeo = track(resources, new T.SphereBufferGeometry(hubRad * 0.62, 20, 14));
    const haloGeo = track(resources, new T.CircleBufferGeometry(hubRad * 1.95, 48));
    const ringGeo = track(resources, typeof createShockwaveRingMaterial === "function"
      ? new T.RingBufferGeometry(0.68, 1.18, 40)
      : new T.TorusBufferGeometry(hubRad * 1.5, 0.28, 8, 32));
    const spokeGeo = track(resources, new T.CylinderBufferGeometry(0.28, 0.55, hubRad * 2.6, 8, 1, true));
    const nodeGeo = track(resources, new T.OctahedronBufferGeometry(0.75, 0));

    const coreMat = makeMat(T, resources, 0x070a24, { opacity: 0.96 });
    const haloMat = track(resources, hasWormhole
      ? createAuditRuneMatrixMaterial(T, { cyanColor: 0x4f46e5, accentColor: 0x38bdf8 })
      : makeMat(T, resources, 0x4f46e5, { opacity: 0.85 }));
    const ringMatA = track(resources, typeof createShockwaveRingMaterial === "function"
      ? createShockwaveRingMaterial(T, { color: 0x38bdf8 })
      : makeMat(T, resources, 0x38bdf8, { opacity: 0.9 }));
    const ringMatB = track(resources, typeof createShockwaveRingMaterial === "function"
      ? createShockwaveRingMaterial(T, { color: 0x818cf8 })
      : makeMat(T, resources, 0x818cf8, { opacity: 0.85 }));
    const spokeMat = track(resources, typeof createSpiralBeamMaterial === "function"
      ? createSpiralBeamMaterial(T, { coreColor: 0x38bdf8, spiralColor: 0x4338ca })
      : makeMat(T, resources, 0x60a5fa, { opacity: 0.85 }));
    const nodeMat = makeMat(T, resources, 0x7dd3fc, { opacity: 0.95 });

    const zStart = 5.5;
    const baseY = 6.0;
    const hubGroup = new T.Group();
    hubGroup.position.set(0, baseY, zStart);
    group.add(hubGroup);

    const core = new T.Mesh(coreGeo, coreMat);
    hubGroup.add(core);

    const halo = new T.Mesh(haloGeo, haloMat);
    hubGroup.add(halo);

    const ringA = new T.Mesh(ringGeo, ringMatA);
    ringA.rotation.x = Math.PI / 2.25;
    ringA.scale?.setScalar?.(hubRad * 1.55);
    hubGroup.add(ringA);

    const ringB = new T.Mesh(ringGeo, ringMatB);
    ringB.rotation.x = -Math.PI / 2.4;
    ringB.rotation.y = 0.55;
    ringB.scale?.setScalar?.(hubRad * 1.9);
    hubGroup.add(ringB);

    const spokes = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spoke = new T.Mesh(spokeGeo, spokeMat);
      spoke.rotation.z = a;
      spoke.position.set(Math.sin(a) * hubRad * 1.15, -Math.cos(a) * hubRad * 1.15, 0);
      hubGroup.add(spoke);
      spokes.push(spoke);
    }

    const nodes = [];
    for (let i = 0; i < 12; i++) {
      const m = new T.Mesh(nodeGeo, nodeMat);
      hubGroup.add(m);
      nodes.push({ mesh: m, angle: (i / 12) * Math.PI * 2, band: (i % 3) + 1 });
    }

    return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
      const charge = Math.min(1, p / 0.22);
      const flight = Math.max(0, Math.min(1, (p - 0.18) / 0.68));
      const flightEase = Math.pow(flight, 1.18);
      const zPos = zStart + flightEase * travelRange;
      const pulse = (0.45 + charge * 0.62 + flightEase * 0.22) * (1 + Math.sin(elapsed * 14) * 0.06);

      hubGroup.position.set(0, baseY, zPos);
      hubGroup.scale?.setScalar?.(pulse);
      halo.rotation.z = elapsed * 2.8;
      ringA.rotation.z = elapsed * 4.2;
      ringB.rotation.z = -elapsed * 3.4;

      coreMat.opacity = fade * 0.96;
      if (haloMat.uniforms) {
        haloMat.uniforms.uTime.value = elapsed * 1.3;
        haloMat.uniforms.uOpacity.value = fade;
      } else haloMat.opacity = fade * 0.85;
      if (ringMatA.uniforms) {
        ringMatA.uniforms.uAge.value = elapsed;
        ringMatA.uniforms.uPower.value = fade * 1.15;
      } else ringMatA.opacity = fade * 0.9;
      if (ringMatB.uniforms) {
        ringMatB.uniforms.uAge.value = elapsed + 0.4;
        ringMatB.uniforms.uPower.value = fade * 1.05;
      } else ringMatB.opacity = fade * 0.85;
      if (spokeMat.uniforms) {
        spokeMat.uniforms.uTime.value = elapsed * 1.8;
        spokeMat.uniforms.uOpacity.value = fade * 0.92;
      } else spokeMat.opacity = fade * 0.85;
      nodeMat.opacity = fade * 0.95;

      for (let i = 0; i < spokes.length; i++) {
        spokes[i].rotation.z = (i / 6) * Math.PI * 2 + elapsed * 1.6;
      }
      for (const nd of nodes) {
        const a = nd.angle + elapsed * (2.6 + nd.band * 0.7);
        const dist = hubRad * (1.1 + nd.band * 0.42) * (1.15 - flight * 0.35);
        nd.mesh.position.set(Math.cos(a) * dist, Math.sin(a) * dist * 0.65, Math.sin(a * 2) * 1.6);
        nd.mesh.rotation.y = elapsed * 5;
      }
    });
  }

  // Default: "precision-sword-rain" (萬象一閃・千本部署陣 — AWS CodePipeline Senbonzakura Tornado)
  const bScale = Math.max(1, Math.min(2.2, r / 14));
  const hasPortal = typeof createGatePortalMaterial === "function" && typeof T.ShaderMaterial === "function";
  const bladeGeo = track(resources, new T.BoxBufferGeometry(0.24 * bScale, 3.6 * bScale, 0.10 * bScale));
  const ringGeo = track(resources, hasPortal
    ? new T.CircleBufferGeometry(r * 0.92, 44)
    : new T.RingBufferGeometry(r * 0.72, r * 0.9, 32));
  const bladeMat = makeMat(T, resources, fxColor);
  const glintMat = makeMat(T, resources, 0xa7f3d0);
  const ringMat = track(resources, hasPortal
    ? createGatePortalMaterial(T, { primaryColor: 0x10b981, rimColor: 0xa7f3d0 })
    : makeMat(T, resources, 0x22c55e, { opacity: 0.78 }));
  const ring = new T.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.16;
  group.add(ring);
  const blades = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const band = i % 4;
    const dist = r * (0.24 + band * 0.21);
    const blade = new T.Mesh(bladeGeo, i % 3 === 0 ? glintMat : bladeMat);
    blade.rotation.z = Math.PI * 0.34;
    blade.rotation.y = -a;
    blade.position.set(Math.cos(a) * dist, 1.5 + (i % 6) * 2.2, Math.sin(a) * dist);
    group.add(blade);
    blades.push({ mesh: blade, baseAngle: a, dist, baseY: 1.5 + (i % 6) * 2.2, speed: 2.8 + band * 0.65 });
  }
  return makeEffect(T, resources, group, dur, (p, fade, elapsed) => {
    bladeMat.opacity = fade * 0.95;
    glintMat.opacity = fade;
    if (ringMat.uniforms) {
      ringMat.uniforms.uTime.value = elapsed * 1.4;
      ringMat.uniforms.uOpacity.value = fade * 0.88;
    } else ringMat.opacity = fade * 0.72;
    ring.rotation.z = elapsed * 1.8;
    const funnel = 0.65 + Math.sin(p * Math.PI) * 0.45;
    for (const bl of blades) {
      const a = bl.baseAngle + elapsed * bl.speed;
      const rad = bl.dist * funnel;
      const y = ((bl.baseY + elapsed * 9.5) % 16) + 1.2;
      bl.mesh.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
      bl.mesh.rotation.y = -a;
    }
  });
}
