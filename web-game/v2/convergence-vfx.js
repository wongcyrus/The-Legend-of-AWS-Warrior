/**
 * Shibuya Rumble Hollow Purple / Lapse Blue / Reversal Red Convergence Shader Pack
 * ported to Three.js r118.1 (WebGL1 / GLSL ES 1.00 — zero inverse(), sampler3D, or fwidth).
 *
 * Powers:
 *  - singularity           (赫式・毫秒爆裂 / Dynamo Singularity — full Blue+Red->Hollow Purple launch)
 *  - transit-singularity   (萬象天引・星樞中轉 / Transit Singularity — gravitational convergence)
 *  - planetary-devastation (地爆天星・資料湖封印 / Lake Formation Planetary Devastation core)
 *  - omniscience           (天照・全知之眼 / CloudWatch Omniscience dark singularity eye)
 */

const GLSL_NOISE3 = `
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

  vec4 gasSample(vec3 p) {
    float a = vnoise3(p);
    float b = vnoise3(p * 1.87 + vec3(11.3, 5.7, 2.9));
    float c = vnoise3(p * 1.43 + vec3(3.1, 17.2, 9.4));
    float d = vnoise3(p * 2.29 + vec3(7.4, 2.3, 15.1));
    return vec4(a, b, c, d) - 0.5;
  }

  mat2 rot2(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, s, -s, c);
  }
`;

const ORB_VERTEX_SHADER = `
  varying vec3 vWorldPos;
  varying vec3 vCenter;
  varying float vScale;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    // Exact world-space radius regardless of SphereGeometry radius or mesh.scale!
    vScale = max(0.001, length((modelMatrix * vec4(position, 0.0)).xyz));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

function buildOrbFragmentShader(slices) {
  return `
    ${GLSL_NOISE3}
    uniform float uTime;
    uniform float uVariant;     // 0 = blue, 1 = red, 2 = hollow purple
    uniform float uCompression; // 0..1 merge compression
    uniform float uPulse;
    uniform float uRupture;     // 0..1 blast rupture tear
    uniform float uOpacity;
    varying vec3 vWorldPos;
    varying vec3 vCenter;
    varying float vScale;

    vec4 renderHollowPurple(vec3 nearest, vec3 ray, float d, float jitter) {
      float t = uTime * 1.32;
      vec3 skin = nearest - ray * sqrt(max(0.0, 1.0 - d * d));
      vec3 uv = skin;
      uv.xy = rot2(0.57 * t + 0.59 * skin.z) * uv.xy;

      vec4 curl = gasSample(uv * 1.25 + vec3(0.14 * t, -0.22 * t, 0.36 * t));
      vec4 fine = gasSample(uv * 2.9 + curl.zwy * 0.72 - vec3(0.32 * t, 0.35 * t, 0.18 * t));

      float rough = 0.25 * curl.w + 0.10 * fine.x + 0.03 * smoothstep(0.75, 0.98, skin.y);
      float rim = d + rough;
      float shell = 1.0 - smoothstep(0.95, 1.05, rim);
      float glass = smoothstep(0.56, 0.92, rim);
      float edge = exp(-36.0 * abs(rim - 0.93));

      vec3 refractUV = nearest + 0.20 * glass * (curl.yzx + 0.35 * fine.xyz);
      float chord = sqrt(max(0.0, 1.12 - d * d));
      float stepSize = chord * 2.0 / ${slices}.0;
      vec3 radiance = vec3(0.0);
      float transmission = 1.0;

      for (int i = 0; i < ${slices}; i++) {
        float z = (float(i) + 0.5 + jitter * 0.55) * stepSize - chord;
        vec3 p = refractUV + ray * z;
        float r = length(p);
        p.xy = rot2(0.75 * t + (0.9 + uCompression * 2.25) * (1.0 - r) + 0.75 * p.z) * p.xy;

        vec4 a = gasSample(1.15 * p + vec3(0.16 * t, 0.12 * t, -0.24 * t));
        vec4 b = gasSample(2.45 * p + 0.82 * a.ywz - vec3(0.24 * t, -0.32 * t, 0.18 * t));

        float lane = p.x + 0.88 * a.x + 0.42 * b.z;
        float signMix = smoothstep(-0.24, 0.24, lane);
        float seam = exp(-16.0 * abs(lane + 0.20 * a.z));
        float warp = r + 0.22 * a.w + 0.11 * b.x;
        float density = 1.0 - smoothstep(0.66, 1.04, warp);
        float plate = exp(-16.0 * abs(warp - 0.70));
        float fold = exp(-12.0 * abs(p.y + 0.68 * a.z + 0.50 * b.w + 0.30 * lane));
        float sigma = (0.72 + 3.1 * plate + 1.45 * fold) * density;
        float opacity = 1.0 - exp(-stepSize * sigma);

        // Counter-rotating Lapse Blue & Reversal Red poles folding into Hollow Purple!
        vec3 pole = mix(vec3(0.02, 0.16, 1.48), vec3(1.62, 0.03, 0.14), signMix);
        vec3 pool = mix(pole, vec3(0.95, 0.05, 0.76), uCompression * 0.68);
        float inside = 1.0 - smoothstep(0.20, 0.84, warp);

        vec3 light = pool * (0.04 + 0.32 * inside + 0.14 * plate + 0.09 * fold);
        light += seam * (0.18 + fold) * mix(vec3(1.25, 0.12, 1.68), pole, 0.72);
        light += pole * plate * fold * 1.45;

        radiance += transmission * opacity * light;
        transmission *= 1.0 - opacity;
      }

      // Blazing reaction heart + dark obsidian ink rim + fracture lightning filaments
      vec3 field = nearest + 0.17 * fine.zxy + 0.30 * curl.wzy;
      float radius = length(field);
      float plume = exp(-20.0 * abs(dot(uv, vec3(0.91, 0.39, 0.2)) + 0.72 * curl.w + 0.40 * fine.y));
      float cleft = abs(rim - 0.60 - 0.16 * uv.y + 0.52 * curl.z + 0.22 * fine.x);
      float shear = smoothstep(0.01, 0.20, curl.w + 0.52 * fine.w);
      float filament = exp(-38.0 * cleft);
      float band = exp(-12.0 * cleft);

      float heart = exp(-(46.0 - 8.0 * uPulse) * radius * radius);
      float penumbra = exp(-6.8 * radius * radius);
      radiance += vec3(3.1, 1.75, 2.55) * heart + vec3(1.05, 0.05, 0.42) * penumbra;
      radiance += vec3(1.75, 0.42, 1.85) * plume * exp(-6.2 * d * d);

      vec3 fracture = mix(vec3(0.04, 0.20, 1.55), vec3(1.48, 0.04, 0.24), smoothstep(-0.28, 0.34, uv.x + 0.45 * uv.y + curl.x));
      radiance = mix(radiance, vec3(0.03, 0.005, 0.11), band * (1.0 - shear) * 0.90);
      radiance += fracture * (0.82 * filament + 0.34 * band) * shear;

      // Dark violet obsidian glass shell cap gives crisp silhouette even on bright daytime maps!
      vec3 cap = mix(vec3(0.025, 0.004, 0.12), vec3(0.14, 0.015, 0.46), smoothstep(-0.45, 0.45, curl.x + 0.5 * fine.w));
      radiance = mix(radiance, cap, glass * 0.84);

      float crest = smoothstep(-0.02, 0.18, curl.y + 0.72 * fine.y);
      float broken = exp(-15.0 * abs(rim - 0.83 + 0.22 * curl.y));
      vec3 glint = mix(vec3(0.14, 0.44, 1.95), vec3(1.75, 0.06, 0.36), smoothstep(-0.35, 0.42, uv.x + curl.x));
      radiance += glint * (edge * 0.52 + broken * 0.48) * (0.35 + 0.65 * crest);

      // Blast rupture tearing open from center outward during detonation phase
      float alpha = clamp(shell * (1.0 - transmission * 0.35 + glass * 0.65 + heart * 0.6), 0.0, 1.0);
      if (uRupture > 0.001) {
        float wall = rim + 0.42 * curl.x + 0.22 * fine.y + 0.06 * sin(14.0 * uv.x + 5.0 * uv.y);
        float front = wall - uRupture * 1.18;
        float yarn = exp(-14.0 * abs(front)) * (0.35 + crest);
        radiance += glint * yarn * uRupture * 1.8;
        alpha *= smoothstep(-0.10, 0.18, front);
      }

      return vec4(radiance, clamp(alpha * uOpacity, 0.0, 0.98));
    }

    vec4 renderPoleOrb(vec3 nearest, vec3 ray, float d, float jitter, float hot) {
      float dir = hot > 0.5 ? 1.0 : -1.0;
      float t = dir * uTime * 1.35 + 0.53 * hot;
      vec3 baseCol = mix(vec3(0.01, 0.08, 0.32), vec3(0.36, 0.01, 0.03), hot);
      vec3 edgeCol = mix(vec3(0.04, 0.62, 1.55), vec3(1.65, 0.06, 0.10), hot);

      vec3 radiance = vec3(0.0);
      float absorb = 0.0;
      float stepLength = 2.4 / ${slices}.0;

      for (int i = 0; i < ${slices}; i++) {
        float along = (float(i) + 0.5 + jitter * 0.72) * stepLength - 1.2;
        vec3 p = nearest + ray * along;
        float radius = length(p);
        p.xy = rot2(t * 1.35 + radius * 1.8 + 0.38 * p.z) * p.xy;

        vec4 cloud = gasSample(p * 1.05 + vec3(t * 0.24, -t * 0.06, -t * 0.34));
        vec4 curl = gasSample(p * 2.2 + cloud.xyz * 0.85 + vec3(0.0, t * 0.55, 0.0));

        float rough = 0.62 * cloud.w + 0.42 * curl.z;
        float r = radius + rough * 0.72;
        float inner = 1.0 - smoothstep(0.08, 0.84, r);
        float shell = exp(-11.0 * abs(r - 0.75));
        float outer = smoothstep(0.16, 0.92, r) * (1.0 - smoothstep(0.60, 1.32, r));
        float filament = exp(-12.0 * abs(cloud.y + 0.46 * curl.w)) * outer;
        float weight = max(0.0, 1.0 - smoothstep(1.12, 1.42, radius));

        float gasMass = weight * (inner * 2.3 + shell * 1.65 + outer * (0.65 + rough));
        float a = 1.0 - exp(-stepLength * gasMass * 2.1);

        vec3 tint = mix(edgeCol, baseCol, smoothstep(0.18, 0.96, r));
        vec3 light = tint * (0.18 + inner * 1.9 + outer * (0.35 + rough * 1.3) + 0.82 * filament);
        light += edgeCol * (filament * filament * 4.5 + shell * smoothstep(0.02, 0.22, curl.z));
        float flame = exp(-28.0 * r * r);
        light += mix(vec3(0.45, 0.85, 1.55), vec3(1.85, 0.65, 0.42), hot) * flame;

        radiance += light * a * (1.0 - absorb);
        absorb += a * (1.0 - absorb);
      }

      // Grazing magnetic filaments & blazing core
      vec3 skin = nearest - ray * sqrt(max(0.0, 0.88 - d * d));
      skin.xy = rot2(1.3 * t + 1.6 * d + 0.3 * skin.z) * skin.xy;
      vec4 burr = gasSample(skin * 1.3 + vec3(0.42 * t, 0.27 * t, -0.55 * t));
      float curl = d + burr.x * 0.45;
      float halo = exp(-18.0 * abs(curl - 0.84));
      float falloff = 1.0 - smoothstep(1.05, 1.38, d);
      vec3 arc = mix(vec3(0.06, 0.88, 1.85), vec3(2.1, 0.08, 0.08), hot);
      radiance += arc * halo * 0.75 * falloff;

      float bright = exp(-24.0 * d * d);
      radiance += mix(vec3(0.35, 0.92, 1.35), vec3(2.4, 0.45, 0.35), hot) * bright;

      float alpha = clamp(max(absorb, halo * 0.72 * falloff) * uOpacity, 0.0, 0.98);
      return vec4(radiance, alpha);
    }

    void main() {
      vec3 eye = (cameraPosition - vCenter) / vScale;
      vec3 hit = (vWorldPos - vCenter) / vScale;
      vec3 ray = normalize(hit - eye);
      float d = length(cross(eye, ray));
      if (d > 1.35) discard;

      float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00583)))) - 0.5;
      vec3 nearest = eye - dot(eye, ray) * ray;

      vec4 field;
      if (uVariant > 1.5) {
        if (d > 1.24) discard;
        field = renderHollowPurple(nearest, ray, d, jitter);
      } else {
        field = renderPoleOrb(nearest, ray, d, jitter, step(0.5, uVariant));
      }
      if (field.a < 0.02) discard;
      gl_FragColor = field;
    }
  `;
}

// Shibuya Rumble anamorphic cross-light lens flare halo (eo())
const FLARE_VERTEX_SHADER = `
  uniform float uRadius;
  varying vec2 vUv;
  void main() {
    vUv = position.xy;
    vec4 centerMv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    centerMv.xy += position.xy * uRadius;
    gl_Position = projectionMatrix * centerMv;
  }
`;

const FLARE_FRAGMENT_SHADER = `
  uniform vec3 uTint;
  uniform float uPower;
  uniform float uRays;
  varying vec2 vUv;
  void main() {
    float d = length(vUv);
    float falloff = 1.0 - smoothstep(0.24, 1.0, d);
    float crossLight = exp(-72.0 * abs(vUv.y)) * exp(-2.6 * abs(vUv.x))
                     + 0.28 * exp(-105.0 * abs(vUv.x)) * exp(-4.5 * abs(vUv.y));
    float f = uPower * falloff * (exp(-4.4 * d) + uRays * crossLight);
    vec3 col = uTint * f + vec3(0.95, 0.86, 1.0) * max(f - 0.65, 0.0);
    float alpha = clamp(f * 0.85, 0.0, 0.94);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Shibuya Rumble twisted turbulent Hollow Purple beam trail (O())
const BEAM_VERTEX_SHADER = `
  uniform float uTime;
  varying vec3 vLocal;
  void main() {
    float s = position.y + 0.5;
    vLocal = vec3(position.x, s, position.z);
    float k = 0.16 + 0.84 * s + 0.14 * sin(s * 6.3 + 1.7);
    k *= 0.92 + 0.08 * sin(uv.x * 37.699 + s * 21.0 - uTime * 9.0);
    vec3 p = vec3(position.x * k, position.y, position.z * k);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const BEAM_FRAGMENT_SHADER = `
  ${GLSL_NOISE3}
  uniform vec3 uShade;
  uniform vec3 uHeat;
  uniform float uTime;
  uniform float uWeight;
  varying vec3 vLocal;
  void main() {
    float s = vLocal.y;
    float angle = 2.4 * s - uTime * 5.2;
    vec2 radial = rot2(angle) * vLocal.xz;
    vec3 uvw = vec3(radial * 1.45, s * 1.65 - 1.45 * uTime);
    vec4 flow = gasSample(uvw);
    vec4 jet = gasSample(uvw * vec3(1.65, 1.65, 1.25) + flow.yzw * 0.60) + 0.5;
    float veins = abs(flow.x + 0.48 * (jet.y - 0.5));
    float streak = exp(-20.0 * veins);
    float smoke = smoothstep(0.30, 0.82, jet.y + flow.z * 0.85);
    float a = smoothstep(0.02, 0.48, s + flow.z * 0.35) * smoothstep(0.04, 0.72, 1.0 - s + flow.y * 0.35 + 0.25);
    vec3 tint = mix(uShade, uHeat, 0.22 + smoke * 0.78);
    vec3 col = tint * (0.38 + smoke * 0.85 + 1.1 * streak) + vec3(0.92, 0.58, 1.35) * streak * streak;
    float alpha = clamp(uWeight * a * (0.48 + smoke * 0.44 + 0.28 * streak), 0.0, 0.90);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Shibuya Rumble cracked plasma shockwave ring (ei())
const RING_VERTEX_SHADER = `
  varying vec2 vP;
  void main() {
    vP = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT_SHADER = `
  ${GLSL_NOISE3}
  uniform vec3 uInk;
  uniform float uAge;
  uniform float uPower;
  varying vec2 vP;
  void main() {
    vec3 curl = gasSample(vec3(vP * 2.1, uAge * 1.15)).xyz;
    float d = length(vP) - 1.0 + 0.045 * curl.x;
    float line = 1.0 - smoothstep(0.012, 0.042, abs(d));
    float glint = smoothstep(-0.14, 0.20, curl.z);
    vec3 edge = mix(uInk * 1.65, vec3(1.85, 1.72, 2.0), 0.55 * glint);
    float mist = smoothstep(-0.08, 0.16, curl.y) * exp(-12.0 * abs(d + 0.042));
    float echo = exp(-52.0 * abs(d + 0.14 + 0.048 * curl.y));
    float arc = smoothstep(0.16, 0.90, abs(dot(vP, vec2(cos(uAge * 6.0), sin(uAge * 6.0)))));
    float halo = 0.60 * exp(-18.0 * abs(d));
    float fade = 1.0 - smoothstep(0.05, 0.16, abs(d + 0.08) - 0.08);
    vec3 light = uInk * (mist * 0.42 + echo * arc + halo) + edge * line;
    float alpha = clamp(uPower * fade * (0.55 + line * 0.45), 0.0, 0.95);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(light, alpha);
  }
`;

export function createConvergenceOrbMaterial(THREE, { variant = "purple", lowQuality = false } = {}) {
  const variantCode = variant === "blue" ? 0 : variant === "red" ? 1 : 2;
  const fallbackColor = variantCode === 0 ? 0x00c8ff : variantCode === 1 ? 0xff1e42 : 0xb537f2;
  if (typeof THREE.ShaderMaterial !== "function") {
    return new THREE.MeshBasicMaterial({
      color: fallbackColor,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
  }
  const slices = lowQuality ? 5 : 8;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uVariant: { value: variantCode },
      uCompression: { value: 0.5 },
      uPulse: { value: 0.5 },
      uRupture: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: ORB_VERTEX_SHADER,
    fragmentShader: buildOrbFragmentShader(slices),
  });
}

export function createAnamorphicFlareMaterial(THREE, { color = 0xc832ff, radius = 14, rays = 0.65 } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
  }
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uTint: { value: new THREE.Color(color) },
      uPower: { value: 0.9 },
      uRays: { value: rays },
      uRadius: { value: radius },
    },
    vertexShader: FLARE_VERTEX_SHADER,
    fragmentShader: FLARE_FRAGMENT_SHADER,
  });
}

export function createConvergenceBeamMaterial(THREE, { shadeColor = 0x300478, heatColor = 0xe124ff } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color: heatColor,
      transparent: true,
      opacity: 0.72,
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
      uShade: { value: new THREE.Color(shadeColor) },
      uHeat: { value: new THREE.Color(heatColor) },
      uTime: { value: 0 },
      uWeight: { value: 0 },
    },
    vertexShader: BEAM_VERTEX_SHADER,
    fragmentShader: BEAM_FRAGMENT_SHADER,
  });
}

export function createShockwaveRingMaterial(THREE, { color = 0xb84aff } = {}) {
  if (typeof THREE.ShaderMaterial !== "function" || typeof THREE.Color !== "function") {
    return new THREE.MeshBasicMaterial({
      color,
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
      uInk: { value: new THREE.Color(color) },
      uAge: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: RING_VERTEX_SHADER,
    fragmentShader: RING_FRAGMENT_SHADER,
  });
}

/**
 * Updates a Shibuya-style Hollow Purple convergence effect inside MagicEffects.
 */
export function stepHollowPurpleSingularity(effect, dt) {
  const age = effect.age;
  const dur = Math.max(0.5, effect.duration || 2.5);
  const mergeDur = Math.min(0.68, dur * 0.28);
  const merge = Math.min(1, age / mergeDur);
  const smoothMerge = merge * merge * (3 - 2 * merge);
  const launchStart = mergeDur * 0.82;
  const ruptureStart = dur * 0.76;

  const flight = Math.max(0, Math.min(1, (age - launchStart) / Math.max(0.15, ruptureStart - launchStart)));
  const flightEase = Math.pow(flight, 1.28);
  const rupture = Math.max(0, Math.min(1, (age - ruptureStart) / Math.max(0.12, dur - ruptureStart)));

  const zStart = 5.5;
  const zPos = zStart + flightEase * effect.radius;
  const baseY = 6.8;

  const orbRadius = (1 - smoothMerge) * 10.5;
  const orbAngle = age * 7.2 + smoothMerge * 2.4;
  const orbAlpha = Math.max(0, Math.min(1, age / 0.12) * (1 - Math.max(0, (merge - 0.68) / 0.32)));

  const coreGrow = Math.max(0, (merge - 0.42) / 0.58);
  const coreScale = (0.14 + coreGrow * 0.92 + flightEase * 0.28 + rupture * 0.55) * (1 + Math.sin(age * 20) * 0.05);
  const coreAlpha = coreGrow > 0.01 ? Math.min(1, coreGrow * 1.6) * (1 - rupture * 0.88) : 0;

  effect.object.children.forEach(item => {
    const ud = item.userData || {};
    if (ud.orb) {
      const a = orbAngle + (ud.orb > 0 ? 0 : Math.PI);
      item.position?.set?.(Math.cos(a) * orbRadius, baseY + Math.sin(a) * orbRadius * 0.42, zStart);
      const s = Math.max(0.01, (0.35 + 0.65 * Math.min(1, age / 0.16)) * (1 - smoothMerge * 0.48));
      item.scale?.setScalar?.(s);
      item.visible = orbAlpha > 0.01;
      if (item.material?.uniforms) {
        item.material.uniforms.uTime.value = age;
        item.material.uniforms.uOpacity.value = orbAlpha;
      } else if (item.material) {
        item.material.opacity = 0.92 * orbAlpha;
      }
    } else if (ud.orbFlare) {
      const a = orbAngle + (ud.orbFlare > 0 ? 0 : Math.PI);
      item.position?.set?.(Math.cos(a) * orbRadius, baseY + Math.sin(a) * orbRadius * 0.42, zStart);
      item.visible = orbAlpha > 0.01;
      if (item.material?.uniforms) {
        item.material.uniforms.uPower.value = orbAlpha * 1.15;
      }
    } else if (ud.core) {
      item.position?.set?.(0, baseY, zPos);
      item.scale?.setScalar?.(Math.max(0.01, coreScale));
      item.visible = coreAlpha > 0.01;
      if (item.rotation) item.rotation.y = (item.rotation.y || 0) + dt * 2.2;
      if (item.material?.uniforms) {
        item.material.uniforms.uTime.value = age;
        item.material.uniforms.uCompression.value = smoothMerge;
        item.material.uniforms.uPulse.value = 0.55 + 0.45 * Math.sin(age * 9.5);
        item.material.uniforms.uRupture.value = rupture;
        item.material.uniforms.uOpacity.value = coreAlpha;
      } else if (item.material) {
        item.material.opacity = 0.92 * coreAlpha;
      }
    } else if (ud.purpleFlare) {
      item.position?.set?.(0, baseY, zPos);
      item.visible = coreAlpha > 0.01;
      if (item.material?.uniforms) {
        item.material.uniforms.uPower.value = (0.75 + 0.55 * flight + 0.9 * (rupture > 0 ? (1 - rupture) : 0)) * coreAlpha;
        item.material.uniforms.uRadius.value = 13.5 * (0.7 + 0.5 * coreScale);
      }
    } else if (ud.purpleShock) {
      item.position?.set?.(0, baseY, zPos);
      const shockScale = 7.4 * coreScale * (1.18 + 0.42 * flight + 0.85 * rupture);
      item.scale?.setScalar?.(Math.max(0.01, shockScale));
      item.visible = coreAlpha > 0.01;
      if (item.material?.uniforms) {
        item.material.uniforms.uAge.value = age;
        item.material.uniforms.uPower.value = (0.85 + 0.5 * flight) * coreAlpha;
      }
    } else if (ud.purpleBeam) {
      const tailZ = Math.max(zStart, zPos - 52);
      const beamLen = Math.max(0.1, zPos - tailZ);
      item.position?.set?.(0, baseY, (tailZ + zPos) * 0.5);
      item.scale?.set?.(5.6 * (0.8 + 0.35 * flight), beamLen, 5.6 * (0.8 + 0.35 * flight));
      const beamWeight = flight > 0.02 ? Math.min(1, flight * 3.5) * (1 - rupture) : 0;
      item.visible = beamWeight > 0.01;
      if (item.material?.uniforms) {
        item.material.uniforms.uTime.value = age;
        item.material.uniforms.uWeight.value = beamWeight * 0.95;
      } else if (item.material) {
        item.material.opacity = 0.72 * beamWeight;
      }
    } else if (ud.gyro) {
      item.position?.set?.(0, baseY, zPos);
      if (item.rotation) item.rotation.z += dt * 4 * ud.gyro;
      item.scale?.setScalar?.(Math.max(0.01, coreScale * 0.92));
      item.visible = coreAlpha > 0.01;
    } else if (ud.wakeZ !== undefined) {
      const passed = zPos >= ud.wakeZ;
      item.visible = passed;
      if (passed) {
        const wakeAge = Math.max(0, (zPos - ud.wakeZ) / Math.max(1, effect.radius * 0.35));
        const fade = Math.max(0, 1 - wakeAge);
        item.scale?.setScalar?.(1.0 + wakeAge * 0.65);
        if (item.material?.uniforms) {
          item.material.uniforms.uAge.value = age + ud.wakeZ * 0.05;
          item.material.uniforms.uPower.value = fade * 0.95;
        } else if (item.material) {
          item.material.opacity = fade * 0.75;
        }
      }
    }
  });
}
