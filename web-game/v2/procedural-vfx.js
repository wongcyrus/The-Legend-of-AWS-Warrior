/*!
 * Procedural VFX ported for Three.js r118.1 (WebGL1 / GLSL ES 1.00 safe).
 * Design inspiration & presets adapted under the MIT License from:
 *   00vchannel/00GameDevs-VFX-Library
 *   - effects/portals/astral-gate.js     (Gate of Astral Tracery / 星紋之門)
 *   - effects/shields/prism-parry.js     (Prism Parry barrier burst)
 *   - effects/explosions/thunder-strike.js (Vortex Lightning Strike / 渦雷落擊)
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

function trackResource(list, item) {
  if (item) list.push(item);
  return item;
}

function disposeTracked(resources, group) {
  for (const res of resources) {
    try {
      res?.dispose?.();
    } catch {
      // Ignore double-dispose or minimal mock errors.
    }
  }
  resources.length = 0;
  if (group?.parent?.remove) {
    group.parent.remove(group);
  }
}

function makeColor(T, hex) {
  if (typeof T?.Color === "function") {
    const c = new T.Color(hex);
    return new Float32Array([c.r, c.g, c.b]);
  }
  return [1, 1, 1];
}

/**
 * Astral Gate — continuous swirling procedural shader portal disc + dual energy rings.
 * Returns { group, update(dt), dispose() }.
 */
export function createAstralGateFx({ color = 0x38bdf8, radius = 3.2, THREE: T = THREE } = {}) {
  const group = new T.Group();
  const resources = [];
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: makeColor(T, color) },
    uAccent: { value: makeColor(T, 0xc1b8ff) },
  };

  // Swirling star-tracery portal disc (GLSL ES 1.00 / WebGL1 safe).
  const discGeo = trackResource(resources, new T.CircleBufferGeometry(radius * 0.94, 48));
  const discMat = trackResource(resources, new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: [
      "varying vec2 vUv;",
      "void main() {",
      "  vUv = uv * 2.0 - 1.0;",
      "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
      "}",
    ].join("\n"),
    fragmentShader: [
      "precision mediump float;",
      "uniform float uTime;",
      "uniform vec3 uColor;",
      "uniform vec3 uAccent;",
      "varying vec2 vUv;",
      "void main() {",
      "  float r = length(vUv);",
      "  if (r > 1.0) discard;",
      "  float a = atan(vUv.y, vUv.x);",
      "  float swirl = sin(a * 6.0 - uTime * 2.6 + r * 9.0) * 0.5 + 0.5;",
      "  float rings = sin(r * 18.0 - uTime * 3.8) * 0.5 + 0.5;",
      "  float rim = smoothstep(0.55, 0.98, r) * (1.0 - smoothstep(0.98, 1.0, r));",
      "  float core = (1.0 - smoothstep(0.0, 0.72, r)) * 0.35;",
      "  float tracery = swirl * rings * (1.0 - r * 0.45) * 0.55;",
      "  vec3 col = mix(uColor, uAccent, swirl * 0.55 + rim * 0.4);",
      "  float alpha = clamp(core + tracery + rim * 0.85, 0.0, 0.88);",
      "  gl_FragColor = vec4(col, alpha);",
      "}",
    ].join("\n"),
  }));
  const disc = new T.Mesh(discGeo, discMat);
  group.add(disc);

  // Outer counter-rotating astral energy ring.
  const outerGeo = trackResource(resources, new T.TorusBufferGeometry(radius * 1.02, Math.max(0.06, radius * 0.03), 8, 48));
  const outerMat = trackResource(resources, new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const outerRing = new T.Mesh(outerGeo, outerMat);
  group.add(outerRing);

  // Inner tilted rune ring.
  const innerGeo = trackResource(resources, new T.RingBufferGeometry(radius * 0.74, radius * 0.82, 32));
  const innerMat = trackResource(resources, new T.MeshBasicMaterial({
    color: 0xc1b8ff,
    transparent: true,
    opacity: 0.55,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const innerRing = new T.Mesh(innerGeo, innerMat);
  group.add(innerRing);

  let elapsed = 0;
  let disposed = false;

  function update(dt = 0) {
    if (disposed) return false;
    const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
    elapsed += step;
    uniforms.uTime.value = elapsed;
    outerRing.rotation.z = elapsed * 0.9;
    innerRing.rotation.z = -elapsed * 1.35;
    innerRing.scale?.setScalar?.(0.96 + Math.sin(elapsed * 2.4) * 0.04);
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeTracked(resources, group);
  }

  return { group, update, dispose };
}

/**
 * Prism Parry — expanding faceted prism/hex barrier burst with fading shader glow.
 * Returns { group, update(dt): boolean, dispose() }.
 */
export function createPrismParryFx({ color = 0x8c4fff, radius = 2.0, duration = 0.65, THREE: T = THREE } = {}) {
  const group = new T.Group();
  const resources = [];
  const uniforms = {
    uProgress: { value: 0 },
    uColor: { value: makeColor(T, color) },
  };

  // Faceted prism shell with fading fresnel-style shader glow.
  const shellGeo = trackResource(resources, new T.IcosahedronBufferGeometry(radius, 0));
  const shellMat = trackResource(resources, new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    wireframe: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: [
      "varying vec3 vNormal;",
      "varying vec3 vViewDir;",
      "void main() {",
      "  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);",
      "  vNormal = normalize(normalMatrix * normal);",
      "  vViewDir = normalize(-mvPos.xyz);",
      "  gl_Position = projectionMatrix * mvPos;",
      "}",
    ].join("\n"),
    fragmentShader: [
      "precision mediump float;",
      "uniform float uProgress;",
      "uniform vec3 uColor;",
      "varying vec3 vNormal;",
      "varying vec3 vViewDir;",
      "void main() {",
      "  float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);",
      "  float fade = 1.0 - uProgress;",
      "  vec3 col = mix(uColor, vec3(1.0, 0.96, 1.0), fresnel * 0.65);",
      "  float alpha = clamp((0.18 + fresnel * 0.85) * fade * fade, 0.0, 0.92);",
      "  gl_FragColor = vec4(col, alpha);",
      "}",
    ].join("\n"),
  }));
  const shell = new T.Mesh(shellGeo, shellMat);
  group.add(shell);

  // Expanding horizontal hex shock ring.
  const ringGeo = trackResource(resources, new T.RingBufferGeometry(radius * 0.82, radius * 1.0, 6));
  const ringMat = trackResource(resources, new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const ring = new T.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);

  let elapsed = 0;
  let disposed = false;
  const safeDuration = Math.max(0.05, Number(duration) || 0.65);

  function update(dt = 0) {
    if (disposed) return false;
    const step = Math.max(0, Number(dt) || 0);
    elapsed += step;
    const p = Math.min(1, elapsed / safeDuration);
    uniforms.uProgress.value = p;
    const scale = 0.55 + p * 0.95;
    shell.scale?.setScalar?.(scale);
    shell.rotation.y = p * 1.8;
    ring.scale?.setScalar?.(0.7 + p * 1.25);
    ring.rotation.z = -p * 1.2;
    ringMat.opacity = (1 - p) * 0.9;
    return p < 1;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeTracked(resources, group);
  }

  return { group, update, dispose };
}

/**
 * Thunder Strike — sky-to-ground jagged plasma bolts + ground shock ring + electric sparks.
 * Returns { group, update(dt): boolean, dispose() }.
 */
export function createThunderStrikeFx({ color = 0xffb400, radius = 4.0, height = 22, duration = 0.55, THREE: T = THREE } = {}) {
  const group = new T.Group();
  const resources = [];

  // Primary vertical plasma core.
  const coreGeo = trackResource(resources, new T.CylinderBufferGeometry(0.18, 0.55, height, 6));
  const coreMat = trackResource(resources, new T.MeshBasicMaterial({
    color: 0xfff7d6,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const core = new T.Mesh(coreGeo, coreMat);
  core.position.y = height * 0.5;
  group.add(core);

  // Three jagged outer lightning segments for silhouette energy.
  const bolts = [];
  const boltGeo = trackResource(resources, new T.BoxBufferGeometry(0.28, height * 0.42, 0.28));
  const boltMat = trackResource(resources, new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  for (let i = 0; i < 3; i++) {
    const seg = new T.Mesh(boltGeo, boltMat);
    const angle = (i / 3) * Math.PI * 2;
    seg.position.set(
      Math.cos(angle) * 0.55,
      height * (0.2 + i * 0.28),
      Math.sin(angle) * 0.55,
    );
    seg.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.34;
    seg.rotation.y = angle;
    group.add(seg);
    bolts.push(seg);
  }

  // Expanding ground shock ring.
  const ringGeo = trackResource(resources, new T.RingBufferGeometry(radius * 0.55, radius * 0.85, 24));
  const ringMat = trackResource(resources, new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const ring = new T.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  group.add(ring);

  // Electric impact sparks.
  const sparks = [];
  const sparkGeo = trackResource(resources, new T.BoxBufferGeometry(0.22, 0.22, 0.22));
  const sparkMat = trackResource(resources, new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const spark = new T.Mesh(sparkGeo, sparkMat);
    spark.position.set(0, 0.3, 0);
    group.add(spark);
    sparks.push({
      mesh: spark,
      vx: Math.cos(angle) * (radius * 1.4),
      vy: 4.5 + (i % 3) * 2.2,
      vz: Math.sin(angle) * (radius * 1.4),
    });
  }

  let elapsed = 0;
  let disposed = false;
  const safeDuration = Math.max(0.05, Number(duration) || 0.55);

  function update(dt = 0) {
    if (disposed) return false;
    const step = Math.max(0, Number(dt) || 0);
    elapsed += step;
    const p = Math.min(1, elapsed / safeDuration);
    const fade = 1 - p;

    coreMat.opacity = fade * 0.95;
    core.scale?.set?.(1 + p * 0.9, 1, 1 + p * 0.9);

    boltMat.opacity = fade * (0.6 + 0.4 * Math.abs(Math.sin(elapsed * 42)));
    for (let i = 0; i < bolts.length; i++) {
      bolts[i].rotation.y += step * (i % 2 === 0 ? 5.5 : -5.5);
    }

    ring.scale?.setScalar?.(0.35 + p * 1.2);
    ringMat.opacity = fade * 0.92;

    sparkMat.opacity = fade;
    for (const s of sparks) {
      s.mesh.position.x = s.vx * p * 0.8;
      s.mesh.position.y = Math.max(0.1, 0.3 + s.vy * p - 6.5 * p * p);
      s.mesh.position.z = s.vz * p * 0.8;
      s.mesh.rotation.x += step * 8;
      s.mesh.rotation.y += step * 6;
    }

    return p < 1;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeTracked(resources, group);
  }

  return { group, update, dispose };
}
