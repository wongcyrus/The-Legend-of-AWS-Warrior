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
