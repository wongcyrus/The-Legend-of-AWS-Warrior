/**
 * Anime Magic VFX Shader Pack for The Legend of AWS Warrior V2.
 *
 * Ports and unifies signature anime magic techniques for Three.js r118.1
 * (100% WebGL1 / GLSL ES 1.00 — zero inverse(), sampler3D, or fwidth()):
 *  1. Shibuya Black Flash branching jagged lightning bolts (io()) -> lightning, edge-flash, guardduty
 *  2. Shibuya Maximum Meteor molten cracked basalt + magma crater (sc()/cc()) -> titan-meteor
 *  3. Bleach Getsuga Tensho sumi-e black-crimson crescent wave -> guardduty-threat-nova, edge-flash
 *  4. Demon Slayer Ukiyo-e Water Breathing wave ribbon -> kinesis-stream-slash
 *  5. Fate Gate of Babylon liquid-gold ripple portal -> kms-golden-chains, sqs, blade-barrage, codepipeline
 *  6. Fate Rho Aias hexagonal rose-gold barrier -> shield-rho-aegis, ward
 *  7. DBZ Special Beam Cannon / Excalibur spiral plasma beam -> direct-connect-laser, aurora-excalibur
 *  8. Crystalline Glacier Frost Prism + Shibuya Shadow Summon Pool -> glacier-deep-archive, clone
 */

const GLSL_NOISE = `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float hash31(vec3 p) {
    p = fract(p * vec3(0.1031, 0.11369, 0.13787));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i);
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
  }
`;

// ---------------------------------------------------------------------------
// 1. Shibuya Rumble Black Flash Branching Jagged Lightning Bolts (io())
// ---------------------------------------------------------------------------
export function buildBlackFlashGeometry(THREE) {
  const positions = [];
  const uvs = [];
  const indices = [];

  function addBolt(sx, sy, angle, len, halfW, seed, canBranch) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const steps = canBranch ? 10 : 5;
    let prevBase = 0;
    for (let h = 0; h <= steps; h++) {
      const g = Math.sin(seed + 17 * h + 1.2 * Math.cos(11 * h + seed));
      const t = (h + 0.31 * Math.cos(seed * 4 + h * 3) * Math.sin(Math.PI * h / steps)) / steps;
      const off = g * Math.sin(Math.PI * t) * len * 0.145;
      const px = sx + c * t * len + s * off;
      const py = sy + s * t * len - c * off;
      const w = halfW * (1 - t * 0.86) * (0.9 + 0.2 * Math.cos(h * 7 + seed));
      const base = positions.length / 3;
      positions.push(px + s * w, py - c * w, 0, px - s * w, py + c * w, 0);
      uvs.push(t, -1, t, 1);
      if (h > 0) {
        indices.push(prevBase, prevBase + 1, base, base, prevBase + 1, base + 1);
      }
      prevBase = base;
      if (canBranch && (h === 2 + (seed % 3) || h === 6 + (seed % 2))) {
        const dir = h < 5 ? 1 : -1;
        addBolt(px, py, angle + dir * (0.56 + 0.28 * Math.cos(seed)), len * (0.38 + 0.14 * g), w * 0.65, seed + h, false);
      }
    }
  }

  for (let i = 0; i < 8; i++) {
    const ang = i * Math.PI * 0.25 + 0.26 * Math.sin(21 * i) + 0.12;
    const stretch = Math.abs(Math.cos(ang));
    addBolt(0, 0, ang, 0.92 + stretch * 1.35 + 0.32 * Math.sin(i * 11), 0.085 + 0.048 * stretch, i * 13, true);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const BLACK_FLASH_VERTEX_SHADER = `
  uniform float uAge;
  uniform float uDrive;
  varying vec2 vBand;
  void main() {
    vec3 p = position;
    p.x += uDrive * length(p.xy) * (0.28 + 0.30 * uAge);
    p.y += 0.045 * sin(p.x * 13.0 + uAge * 10.0) * uv.x;
    vBand = uv;
    vec4 centerMv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float worldScale = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
    centerMv.xy += p.xy * worldScale;
    gl_Position = projectionMatrix * centerMv;
  }
`;

const BLACK_FLASH_FRAGMENT_SHADER = `
  uniform float uAge;
  uniform vec3 uCoreColor;
  uniform vec3 uEdgeColor;
  uniform vec3 uFlareColor;
  varying vec2 vBand;
  void main() {
    float d = abs(vBand.y);
    float edge = smoothstep(0.42, 0.62, d);
    float light = exp(-10.0 * abs(d - 0.56)) * exp(-uAge * 4.5);
    vec3 c = mix(uCoreColor, uEdgeColor, edge);
    float fade = (1.0 - smoothstep(0.62, 1.0, uAge)) * (1.0 - smoothstep(0.68, 1.0, d));
    if (fade < 0.01) discard;
    gl_FragColor = vec4(c + light * uFlareColor, clamp(fade, 0.0, 0.96));
  }
`;

export function createBlackFlashMaterial(THREE, {
  coreColor = 0x06020a,
  edgeColor = 0xff0d32,
  flareColor = 0xffd89e,
} = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uAge: { value: 0 },
      uDrive: { value: 0.25 },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uEdgeColor: { value: new THREE.Color(edgeColor) },
      uFlareColor: { value: new THREE.Color(flareColor) },
    },
    vertexShader: BLACK_FLASH_VERTEX_SHADER,
    fragmentShader: BLACK_FLASH_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 2. Shibuya Maximum Meteor Molten Cracked Basalt Crust Shader (cc() / sc())
// ---------------------------------------------------------------------------
const METEOR_VERTEX_SHADER = `
  uniform float uTime;
  varying vec3 vLocal;
  varying vec3 vNormalDir;
  void main() {
    vLocal = position;
    vNormalDir = normalize(normal);
    float bulge = 1.0 + 0.045 * sin(position.x * 2.4 + uTime * 3.0) * cos(position.y * 2.1 - uTime * 2.5);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position * bulge, 1.0);
  }
`;

const METEOR_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vLocal;
  varying vec3 vNormalDir;
  void main() {
    vec3 p = normalize(vLocal) * 2.8;
    float n1 = vnoise3(p + vec3(0.0, -uTime * 0.35, 0.0)) - 0.5;
    float n2 = vnoise3(p * 2.6 + vec3(n1 * 1.4) + vec3(uTime * 0.25, 0.0, -uTime * 0.2)) - 0.5;
    float cracks = abs(n1 + 0.45 * n2);
    float magma = 1.0 - smoothstep(0.03, 0.14, cracks);
    float glow = exp(-12.0 * cracks);
    float pulse = 0.78 + 0.22 * sin(uTime * 7.5 + n1 * 8.0);

    vec3 basalt = vec3(0.08, 0.045, 0.055) + vec3(0.06, 0.035, 0.03) * max(0.0, vNormalDir.y);
    vec3 lava = mix(vec3(1.55, 0.16, 0.02), vec3(2.1, 1.25, 0.24), smoothstep(0.25, 0.92, magma + n2 * 0.4));
    vec3 col = mix(basalt, lava, clamp(magma * 0.95 + glow * 0.38, 0.0, 1.0)) * pulse;
    col += vec3(1.6, 0.38, 0.04) * pow(1.0 - abs(vNormalDir.z), 2.2) * 0.55;
    gl_FragColor = vec4(col, clamp(uOpacity, 0.0, 0.98));
  }
`;

export function createMoltenMeteorMaterial(THREE) {
  if (typeof THREE.ShaderMaterial !== "function") {
    return new THREE.MeshBasicMaterial({
      color: 0xd95b26,
      transparent: true,
      opacity: 0.96,
      depthWrite: true,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.98 },
    },
    vertexShader: METEOR_VERTEX_SHADER,
    fragmentShader: METEOR_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 3. Fractured Glowing Magma / Energy Ground Crater Shader (sc())
// ---------------------------------------------------------------------------
const CRATER_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CRATER_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uProgress;
  uniform vec3 uHotColor;
  uniform vec3 uCoolColor;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float ang = atan(vUv.y, vUv.x);
    float n1 = vnoise2(vUv * 4.5 + vec2(uTime * 0.2, -uTime * 0.15)) - 0.5;
    float n2 = vnoise2(vec2(ang * 3.2, r * 6.5 - uTime * 0.8)) - 0.5;
    float radialCracks = abs(sin(ang * 7.0 + n1 * 5.0));
    float ringCrack = abs(r - (0.35 + 0.55 * uProgress) + n1 * 0.14);

    float vein = (1.0 - smoothstep(0.04, 0.18, radialCracks)) * smoothstep(0.08, 0.45, r);
    float shock = exp(-18.0 * ringCrack);
    float core = exp(-4.8 * r * r);
    float edgeMask = 1.0 - smoothstep(0.72, 1.0, r);

    vec3 crust = mix(vec3(0.05, 0.025, 0.03), uCoolColor, 0.35 + 0.35 * n2);
    vec3 heat = uHotColor * (1.25 * vein + 1.65 * shock + 1.15 * core);
    vec3 col = mix(crust, heat, clamp(vein + shock + core * 0.85, 0.0, 1.0));
    float alpha = clamp((0.68 * edgeMask + 0.32 * shock) * (1.0 - smoothstep(0.76, 1.0, uProgress)), 0.0, 0.94);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createMagmaCraterMaterial(THREE, { hotColor = 0xff6218, coolColor = 0x3b120c } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: hotColor,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uHotColor: { value: new THREE.Color(hotColor) },
      uCoolColor: { value: new THREE.Color(coolColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: CRATER_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 4. Bleach Getsuga Tensho / Flame Breathing Sumi-e Crescent Wave Shader
// ---------------------------------------------------------------------------
const CRESCENT_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CRESCENT_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uCoreColor;
  uniform vec3 uEdgeColor;
  varying vec2 vUv;
  void main() {
    // vUv.x = along arc (0..1), vUv.y = across blade width (0..1)
    float x = vUv.x;
    float y = vUv.y * 2.0 - 1.0;
    float n1 = vnoise2(vec2(x * 8.0 - uTime * 4.5, y * 4.5)) - 0.5;
    float n2 = vnoise2(vec2(x * 18.0 - uTime * 8.0, y * 9.0 + n1 * 2.0)) - 0.5;

    float tip = smoothstep(0.0, 0.22, x) * (1.0 - smoothstep(0.78, 1.0, x));
    float brush = y + 0.16 * n1 + 0.08 * n2;
    float body = 1.0 - smoothstep(0.55, 0.96, abs(brush));
    float coreBand = 1.0 - smoothstep(0.08, 0.42, abs(brush + 0.12));
    float rimGlow = exp(-9.0 * abs(abs(brush) - 0.52));
    float fibre = pow(0.5 + 0.5 * sin(38.0 * brush + x * 12.0 - uTime * 10.0), 3.0);

    vec3 col = mix(uEdgeColor, uCoreColor, coreBand * 0.92);
    col += uEdgeColor * (rimGlow * 0.85 + fibre * 0.55 * (1.0 - coreBand));
    col += vec3(1.5, 1.25, 1.0) * exp(-18.0 * abs(brush - 0.36)) * 0.7;

    float alpha = clamp((body * 0.88 + rimGlow * 0.55) * tip * uOpacity, 0.0, 0.96);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createGetsugaCrescentMaterial(THREE, { coreColor = 0x0a0208, edgeColor = 0xff1a38 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uEdgeColor: { value: new THREE.Color(edgeColor) },
    },
    vertexShader: CRESCENT_VERTEX_SHADER,
    fragmentShader: CRESCENT_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 5. Demon Slayer Ukiyo-e Water Breathing Wave Ribbon Shader
// ---------------------------------------------------------------------------
const WATER_WAVE_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float x = vUv.x;
    float y = vUv.y * 2.0 - 1.0;
    float flow = x * 5.5 - uTime * 4.2;
    float n1 = vnoise2(vec2(flow, y * 3.8)) - 0.5;
    float n2 = vnoise2(vec2(flow * 2.3 + n1 * 1.6, y * 7.2)) - 0.5;

    float waveY = y + 0.18 * sin(flow * 2.4) + 0.14 * n1;
    float tip = smoothstep(0.0, 0.18, x) * (1.0 - smoothstep(0.82, 1.0, x));
    float body = 1.0 - smoothstep(0.62, 0.98, abs(waveY));

    // Classic Japanese ukiyo-e woodblock bands: deep Prussian indigo -> cerulean -> white seafoam crests + black sumi-e ink outline!
    float deepBand = smoothstep(-0.65, 0.15, waveY);
    float foam = smoothstep(0.24, 0.52, waveY + 0.22 * n2) * (1.0 - smoothstep(0.55, 0.88, waveY));
    float curlLine = 1.0 - smoothstep(0.02, 0.08, abs(sin(flow * 3.2 + waveY * 5.0) - 0.65));
    float inkOutline = (1.0 - smoothstep(0.03, 0.11, abs(abs(waveY) - 0.72))) * 0.9;

    vec3 indigo = vec3(0.04, 0.22, 0.58);
    vec3 cerulean = vec3(0.06, 0.68, 0.95);
    vec3 whiteFoam = vec3(0.95, 0.99, 1.0);
    vec3 ink = vec3(0.02, 0.04, 0.09);

    vec3 col = mix(indigo, cerulean, deepBand);
    col = mix(col, whiteFoam, clamp(foam + curlLine * 0.65, 0.0, 1.0));
    col = mix(col, ink, inkOutline);

    float alpha = clamp((body * 0.92 + inkOutline * 0.6) * tip * uOpacity, 0.0, 0.96);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createUkiyoWaterWaveMaterial(THREE) {
  if (typeof THREE.ShaderMaterial !== "function") {
    return new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: CRESCENT_VERTEX_SHADER,
    fragmentShader: WATER_WAVE_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 6. Fate Gate of Babylon Liquid-Gold Ripple Portal Shader
// ---------------------------------------------------------------------------
const PORTAL_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uPrimaryColor;
  uniform vec3 uRimColor;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float ang = atan(vUv.y, vUv.x);
    float swirl = ang + r * 3.8 - uTime * 3.6;
    float ripple = 0.5 + 0.5 * sin(r * 22.0 - uTime * 8.5 + 0.6 * sin(swirl * 3.0));
    float n = vnoise2(vec2(cos(swirl), sin(swirl)) * 2.5 + r * 3.0);
    float rim = exp(-16.0 * abs(r - 0.86));
    float innerRing = exp(-24.0 * abs(r - 0.54));
    float core = exp(-4.2 * r * r);
    float mask = 1.0 - smoothstep(0.86, 1.0, r);

    vec3 col = mix(uPrimaryColor * 0.55, uPrimaryColor * 1.25, ripple * 0.7 + n * 0.3);
    col += uRimColor * (rim * 1.45 + innerRing * 0.75 + core * 1.2);
    float alpha = clamp((mask * (0.58 + 0.38 * ripple) + rim * 0.65) * uOpacity, 0.0, 0.96);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createGatePortalMaterial(THREE, { primaryColor = 0xf59e0b, rimColor = 0xfff3b0 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uPrimaryColor: { value: new THREE.Color(primaryColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: PORTAL_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 7. Fate Rho Aias 7-Petal Hexagonal Energy Barrier Shader
// ---------------------------------------------------------------------------
const RHO_AIAS_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uPetalColor;
  uniform vec3 uRimColor;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float ang = atan(vUv.y, vUv.x);
    // 7-petal flower contour!
    float petalEdge = 0.82 + 0.14 * cos(ang * 7.0 + uTime * 1.4);
    if (r > petalEdge) discard;

    // Hexagonal energy lattice inside the shield
    vec2 h = abs(fract(vUv * 5.2 + vec2(0.0, uTime * 0.25)) - 0.5);
    float hexLine = 1.0 - smoothstep(0.02, 0.07, abs(max(h.x * 0.866 + h.y * 0.5, h.y) - 0.44));
    float border = exp(-22.0 * abs(r - petalEdge + 0.03));
    float innerRing = exp(-28.0 * abs(r - 0.42));
    float wave = 0.5 + 0.5 * sin(r * 16.0 - uTime * 6.0);

    vec3 col = mix(uPetalColor * 0.65, uRimColor, clamp(border + hexLine * 0.45 + innerRing * 0.6, 0.0, 1.0));
    float alpha = clamp((0.28 + 0.22 * wave + 0.45 * hexLine + 0.78 * border + 0.42 * innerRing) * uOpacity, 0.0, 0.94);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createRhoAiasPetalMaterial(THREE, { petalColor = 0xf43f5e, rimColor = 0xffd1e0 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: petalColor,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uPetalColor: { value: new THREE.Color(petalColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: RHO_AIAS_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 8. DBZ Special Beam Cannon Spiral Plasma Beam + Glacier Frost Prism + Shadow Pool
// ---------------------------------------------------------------------------
const SPIRAL_BEAM_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uCoreColor;
  uniform vec3 uSpiralColor;
  varying vec2 vUv;
  void main() {
    float along = vUv.y;
    float around = vUv.x * 6.2831853;
    float n = vnoise2(vec2(around * 1.4, along * 10.0 - uTime * 14.0)) - 0.5;
    float helix1 = pow(0.5 + 0.5 * sin(around * 2.0 + along * 28.0 - uTime * 22.0 + n * 2.5), 4.0);
    float helix2 = pow(0.5 + 0.5 * sin(-around * 2.0 + along * 20.0 - uTime * 16.0), 5.0);
    float ends = smoothstep(0.0, 0.08, along) * (1.0 - smoothstep(0.92, 1.0, along));

    vec3 col = mix(uSpiralColor * 0.85, uCoreColor, clamp(helix1 * 0.85 + helix2 * 0.55 + 0.25, 0.0, 1.0));
    float alpha = clamp((0.35 + 0.65 * helix1 + 0.45 * helix2) * ends * uOpacity, 0.0, 0.96);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createSpiralBeamMaterial(THREE, { coreColor = 0xfef08a, spiralColor = 0x7e22ce } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: spiralColor,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uSpiralColor: { value: new THREE.Color(spiralColor) },
    },
    vertexShader: CRESCENT_VERTEX_SHADER,
    fragmentShader: SPIRAL_BEAM_FRAGMENT_SHADER,
  });
}

const FROST_PRISM_VERTEX_SHADER = `
  varying vec3 vNormalDir;
  varying vec3 vLocal;
  void main() {
    vNormalDir = normalize(normalMatrix * normal);
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FROST_PRISM_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormalDir;
  varying vec3 vLocal;
  void main() {
    float fresnel = pow(1.0 - abs(vNormalDir.z), 2.0);
    float vein = vnoise3(vLocal * 1.1 + vec3(0.0, uTime * 0.4, 0.0));
    float crack = exp(-14.0 * abs(vein - 0.5));
    vec3 deepIce = vec3(0.04, 0.38, 0.72);
    vec3 brightIce = vec3(0.62, 0.94, 1.0);
    vec3 col = mix(deepIce, brightIce, clamp(fresnel * 0.85 + crack * 0.65, 0.0, 1.0));
    float alpha = clamp((0.52 + 0.42 * fresnel + 0.25 * crack) * uOpacity, 0.0, 0.94);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createFrostPrismMaterial(THREE) {
  if (typeof THREE.ShaderMaterial !== "function") {
    return new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.92 },
    },
    vertexShader: FROST_PRISM_VERTEX_SHADER,
    fragmentShader: FROST_PRISM_FRAGMENT_SHADER,
  });
}

const SHADOW_POOL_FRAGMENT_SHADER = `
  ${GLSL_NOISE}
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uEdgeColor;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float n = vnoise2(vUv * 4.2 + vec2(uTime * 0.7, -uTime * 0.5)) - 0.5;
    float edgeDist = r + 0.14 * n;
    float pool = 1.0 - smoothstep(0.68, 0.94, edgeDist);
    float ripple = exp(-16.0 * abs(fract(edgeDist * 2.4 - uTime * 1.4) - 0.5)) * pool;
    float rim = exp(-18.0 * abs(edgeDist - 0.82));
    vec3 col = mix(vec3(0.02, 0.015, 0.04), uEdgeColor, clamp(rim * 0.95 + ripple * 0.55, 0.0, 1.0));
    float alpha = clamp((pool * 0.82 + rim * 0.75) * uOpacity, 0.0, 0.94);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createShadowPoolMaterial(THREE, { edgeColor = 0xff9900 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uEdgeColor: { value: new THREE.Color(edgeColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: SHADOW_POOL_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 10. SHINRA TENSEI CHROMATIC PRESSURE DOME (almighty-push)
// ---------------------------------------------------------------------------
const DOME_FRESNEL_VERTEX_SHADER = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vLocalPos = normalize(position + vec3(0.0001));
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PRESSURE_DOME_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uInnerColor;
  uniform vec3 uRimColor;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec2 vUv;
  ${GLSL_NOISE}

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    float ndv = abs(dot(N, V));
    float fresnel = pow(1.0 - ndv, 2.1);

    float angle = atan(vLocalPos.z, vLocalPos.x);
    float shear = vnoise2(vec2(angle * 4.0, vLocalPos.y * 6.0 - uTime * 5.2));
    float wave = 0.5 + 0.5 * sin(vLocalPos.y * 18.0 - uTime * 16.0 + shear * 4.0);
    float shockBand = exp(-8.0 * abs(fract(vLocalPos.y * 1.4 - uTime * 2.2) - 0.5));
    float inkEdge = smoothstep(0.55, 0.92, fresnel) * (1.0 - smoothstep(0.92, 1.0, fresnel));

    vec3 col = mix(vec3(0.08, 0.03, 0.18), uInnerColor, 0.45 + 0.55 * wave);
    col = mix(col, uRimColor, clamp(fresnel * 0.95 + shockBand * 0.55, 0.0, 1.0));
    col = mix(col, vec3(0.03, 0.01, 0.08), inkEdge * 0.45);
    float alpha = clamp((0.16 + fresnel * 0.78 + shockBand * 0.28 + shear * 0.12) * uOpacity, 0.0, 0.92);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createPressureDomeMaterial(THREE, { innerColor = 0x7c3aed, rimColor = 0xf3e8ff } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: innerColor,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uInnerColor: { value: new THREE.Color(innerColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
    },
    vertexShader: DOME_FRESNEL_VERTEX_SHADER,
    fragmentShader: PRESSURE_DOME_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 11. CELESTIAL CLOCKWORK DIAL SHADER (time-rewind — Za Warudo / Santen Kesshun)
// ---------------------------------------------------------------------------
const CLOCKWORK_DIAL_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uGoldColor;
  uniform vec3 uInkColor;
  varying vec2 vUv;
  ${GLSL_NOISE}

  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float a = atan(vUv.y, vUv.x);

    // Counter-rotating gear rings
    float gearOuterA = a - uTime * 0.9;
    float gearInnerA = a + uTime * 1.6;
    float outerTeeth = step(0.0, sin(gearOuterA * 24.0)) * 0.038;
    float innerTeeth = step(0.0, sin(gearInnerA * 16.0)) * 0.032;

    float rimOuter = exp(-48.0 * abs(r - (0.91 + outerTeeth)));
    float rimMid = exp(-42.0 * abs(r - 0.74));
    float rimInner = exp(-46.0 * abs(r - (0.48 + innerTeeth)));
    float rimCore = exp(-40.0 * abs(r - 0.16));

    // 12 bold hour marks + 60 fine ticks
    float hourSlot = abs(fract((a / 6.2831853) * 12.0 + 0.5) - 0.5);
    float hourTick = smoothstep(0.11, 0.03, hourSlot) * smoothstep(0.68, 0.73, r) * (1.0 - smoothstep(0.86, 0.91, r));
    float minSlot = abs(fract((a / 6.2831853) * 60.0 + 0.5) - 0.5);
    float minTick = smoothstep(0.18, 0.06, minSlot) * smoothstep(0.82, 0.85, r) * (1.0 - smoothstep(0.89, 0.92, r));

    // Reverse-time expanding pulse wave (moves inward!)
    float rewindWave = exp(-14.0 * abs(fract(r * 2.2 + uTime * 1.15) - 0.5)) * (1.0 - smoothstep(0.88, 1.0, r));

    // Glowing astrolabe 6-point star inside core
    float starR = 0.24 + 0.16 * abs(cos((a - uTime * 0.6) * 3.0));
    float star = exp(-34.0 * abs(r - starR)) * smoothstep(0.08, 0.16, r);

    float goldLine = clamp(rimOuter + rimMid + rimInner + rimCore + hourTick * 1.15 + minTick * 0.65 + star * 0.95 + rewindWave * 0.65, 0.0, 1.4);
    float dialBase = (1.0 - smoothstep(0.86, 0.99, r)) * 0.58;

    vec3 col = mix(uInkColor, uGoldColor, clamp(goldLine, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.98, 0.86), clamp(goldLine - 0.85, 0.0, 1.0));
    float alpha = clamp((dialBase + goldLine * 0.78) * uOpacity, 0.0, 0.96);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createClockworkDialMaterial(THREE, { goldColor = 0xfbbf24, inkColor = 0x140d04 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: goldColor,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uGoldColor: { value: new THREE.Color(goldColor) },
      uInkColor: { value: new THREE.Color(inkColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: CLOCKWORK_DIAL_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 12. SPECTRAL CURSED-FLAME AURA SHELL (susanoo-mecha & Ultimate Hero Power Aura)
// ---------------------------------------------------------------------------
const SPECTRAL_AURA_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uCoreColor;
  uniform vec3 uFlameColor;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec2 vUv;
  ${GLSL_NOISE}

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    float fresnel = pow(1.0 - abs(dot(N, V)), 1.75);

    float angle = atan(vLocalPos.z, vLocalPos.x);
    vec2 fUv = vec2(angle * 3.0, vUv.y * 6.5 - uTime * 3.8);
    float n1 = vnoise2(fUv);
    float n2 = vnoise2(fUv * 2.1 + vec2(1.7, -uTime * 2.4));
    float flame = smoothstep(0.28, 0.86, n1 * 0.65 + n2 * 0.35 + fresnel * 0.45);
    float topFade = 1.0 - smoothstep(0.76, 1.0, vUv.y);
    float botFade = smoothstep(0.0, 0.14, vUv.y);

    vec3 col = mix(vec3(0.03, 0.08, 0.22), uCoreColor, flame);
    col = mix(col, uFlameColor, clamp(fresnel * 0.9 + pow(flame, 2.2) * 0.55, 0.0, 1.0));
    float alpha = clamp((fresnel * 0.72 + flame * 0.42) * topFade * botFade * uOpacity, 0.0, 0.92);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createSpectralAuraMaterial(THREE, { coreColor = 0x0284c7, flameColor = 0xbae6fd } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: coreColor,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uFlameColor: { value: new THREE.Color(flameColor) },
    },
    vertexShader: DOME_FRESNEL_VERTEX_SHADER,
    fragmentShader: SPECTRAL_AURA_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 13. SACRED-GEOMETRY CYBER-RUNE AUDIT MATRIX (cloudtrail-audit-matrix — Six Eyes)
// ---------------------------------------------------------------------------
const AUDIT_RUNE_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uCyanColor;
  uniform vec3 uAccentColor;
  varying vec2 vUv;
  ${GLSL_NOISE}

  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float a = atan(vUv.y, vUv.x);

    // Outer & inner arcane rings
    float ring1 = exp(-48.0 * abs(r - 0.93));
    float ring2 = exp(-44.0 * abs(r - 0.76));
    float ring3 = exp(-42.0 * abs(r - 0.46));

    // Dual counter-rotating sacred hexagrams (Six Eyes geometry)
    float hexA = 0.56 + 0.24 * cos((a + uTime * 0.95) * 6.0);
    float hexB = 0.56 + 0.24 * cos((a - uTime * 0.75 + 0.5236) * 6.0);
    float hexLines = exp(-34.0 * abs(r - hexA)) + exp(-34.0 * abs(r - hexB));

    // Segmented digital cyber-rune ring between r=0.77..0.92
    float segAngle = floor((a + 3.14159265 + uTime * 0.5) * 14.0);
    float runeBit = step(0.42, hash21(vec2(segAngle, floor(r * 24.0))));
    float runeBand = runeBit * smoothstep(0.77, 0.80, r) * (1.0 - smoothstep(0.89, 0.92, r));

    // Rotating audit radar scan beam
    float scanDelta = fract((a - uTime * 2.4) / 6.2831853);
    float scanBeam = pow(1.0 - scanDelta, 6.0) * (1.0 - smoothstep(0.85, 0.98, r));

    // Six Eyes central iris glow
    float iris = exp(-12.0 * r * r);

    float sealBase = (1.0 - smoothstep(0.86, 0.99, r)) * 0.52;
    float glow = clamp(ring1 + ring2 + ring3 + hexLines * 0.85 + runeBand * 0.8 + scanBeam * 0.75 + iris * 0.9, 0.0, 1.5);

    vec3 col = mix(vec3(0.02, 0.06, 0.14), uCyanColor, clamp(glow, 0.0, 1.0));
    col = mix(col, uAccentColor, clamp(scanBeam * 0.55 + iris * 0.7 + max(0.0, glow - 1.0), 0.0, 1.0));
    float alpha = clamp((sealBase + glow * 0.72) * uOpacity, 0.0, 0.95);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createAuditRuneMatrixMaterial(THREE, { cyanColor = 0x06b6d4, accentColor = 0xe0f2fe } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: cyanColor,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uCyanColor: { value: new THREE.Color(cyanColor) },
      uAccentColor: { value: new THREE.Color(accentColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: AUDIT_RUNE_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 14. HEXAGONAL VPC FORCEFIELD DOME SHADER (ward — Private Cloud Barrier)
// ---------------------------------------------------------------------------
const HEX_BARRIER_DOME_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uHexColor;
  uniform vec3 uRimColor;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec2 vUv;

  float hexEdgeDist(vec2 p) {
    p = abs(p);
    return max(dot(p, normalize(vec2(1.0, 1.73205))), p.x);
  }

  float hexLattice(vec2 uv) {
    vec2 r = vec2(1.0, 1.73205);
    vec2 h = r * 0.5;
    vec2 a = mod(uv, r) - h;
    vec2 b = mod(uv - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    return hexEdgeDist(gv);
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    float fresnel = pow(1.0 - abs(dot(N, V)), 1.9);

    vec2 gridUv = vec2(vUv.x * 16.0, vUv.y * 8.0);
    float hd = hexLattice(gridUv);
    float hexLine = smoothstep(0.41, 0.48, hd);
    float scanPulse = exp(-10.0 * abs(fract(vUv.y * 1.5 - uTime * 0.85) - 0.5));
    float baseRim = smoothstep(0.08, 0.0, vUv.y);

    vec3 col = mix(vec3(0.08, 0.04, 0.22), uHexColor, 0.4 + 0.6 * hexLine);
    col = mix(col, uRimColor, clamp(fresnel * 0.88 + scanPulse * 0.45 + baseRim * 0.7, 0.0, 1.0));
    float alpha = clamp((0.18 + hexLine * 0.48 + fresnel * 0.65 + scanPulse * 0.25 + baseRim * 0.4) * uOpacity, 0.0, 0.90);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createHexBarrierDomeMaterial(THREE, { hexColor = 0x8c4fff, rimColor = 0x38bdf8 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: hexColor,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uHexColor: { value: new THREE.Color(hexColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
    },
    vertexShader: DOME_FRESNEL_VERTEX_SHADER,
    fragmentShader: HEX_BARRIER_DOME_FRAGMENT_SHADER,
  });
}

// ---------------------------------------------------------------------------
// 15. TECTONIC MAGMA FISSURE FLOOR SHADER (release-boundary — 5-Art Ultimates)
// ---------------------------------------------------------------------------
const TECTONIC_FISSURE_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uRumbling;
  uniform vec3 uMagmaColor;
  uniform vec3 uBasaltColor;
  varying vec2 vUv;
  ${GLSL_NOISE}

  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float a = atan(vUv.y, vUv.x);

    // 8 radiating tectonic fault lines with jagged noise displacement
    float jitter = (vnoise2(vUv * 8.0 + vec2(uTime * 0.35, -uTime * 0.25)) - 0.5) * 0.28;
    float spokes = abs(sin((a + jitter) * 4.0));
    float crackLine = exp(-18.0 * spokes) * smoothstep(0.06, 0.22, r) * (1.0 - smoothstep(0.84, 1.0, r));

    // Secondary fracture web
    float webNoise = abs(vnoise2(vUv * 9.5 + vec2(0.0, uTime * 0.15)) - 0.5);
    float microCrack = exp(-28.0 * webNoise) * (1.0 - smoothstep(0.75, 0.98, r));

    // Expanding execution pulse ring
    float waveFront = fract(max(0.0, uTime - 0.7) / 1.6);
    float waveRing = exp(-22.0 * abs(r - waveFront)) * step(0.65, uTime);
    float borderRing = exp(-32.0 * abs(r - 0.95));

    float lava = clamp(crackLine * 1.15 + microCrack * 0.65 + waveRing * 1.2 + borderRing * 0.9, 0.0, 1.6);
    vec3 hotTint = mix(uMagmaColor, vec3(1.0, 0.16, 0.08), uRumbling);
    vec3 col = mix(uBasaltColor, hotTint, clamp(lava, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.94, 0.65), clamp(lava - 0.85, 0.0, 1.0));
    float alpha = clamp((0.28 * (1.0 - smoothstep(0.75, 1.0, r)) + lava * 0.72) * uOpacity, 0.0, 0.92);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createTectonicFissureMaterial(THREE, { magmaColor = 0xff7b24, basaltColor = 0x1a0d0a } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: magmaColor,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uRumbling: { value: 0 },
      uMagmaColor: { value: new THREE.Color(magmaColor) },
      uBasaltColor: { value: new THREE.Color(basaltColor) },
    },
    vertexShader: CRATER_VERTEX_SHADER,
    fragmentShader: TECTONIC_FISSURE_FRAGMENT_SHADER,
  });
}
