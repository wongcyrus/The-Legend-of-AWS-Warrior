/**
 * Shibuya Rumble-style Domain Expansion VFX engine for The Legend of AWS Warrior V2.
 *
 * Implements all three signature Domain Expansion realms:
 *  - "infinite-void"     (mode 0): Cosmic Void, gravitational-lens black hole with
 *                                  blazing photon ring, mirror water floor, warp starlight.
 *  - "malevolent-shrine" (mode 1): Blood abyss sky, reflective dark lacquer floor with
 *                                  sheared glowing crimson rifts, rising shrine gate,
 *                                  sweeping anime razor slashes, rising embers.
 *  - "domain"            (mode 2): S3 Infinite Storage Emerald-Gold Eclipse sanctuary,
 *                                  eclipsed moon corona, aurora veil, mirror basin floor,
 *                                  rising obsidian-emerald monoliths & light motes.
 *
 * Fully WebGL1 / GLSL ES 1.00 compatible (Three.js r118.1 — zero sampler3D or fwidth).
 */

export const DOMAIN_KINDS = Object.freeze(["infinite-void", "malevolent-shrine", "domain"]);

export const DOMAIN_STYLE_MAP = Object.freeze({
  "infinite-void": 0,
  "malevolent-shrine": 1,
  domain: 2,
});

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(v) {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

// Shared WebGL1-safe 3D procedural noise + Shibuya Rumble horizon / cavity / eclipse shaders
const GLSL_NOISE_AND_HORIZON = `
  uniform float uClock;
  uniform float uWake;
  uniform float uBeat;
  uniform float uMode; // 0 = infinite-void, 1 = malevolent-shrine, 2 = domain (S3 eclipse)
  uniform float uRadius;
  uniform vec3 uCenter;
  uniform vec3 uAxis;

  float hash31(vec3 p) {
    p = fract(p * vec3(0.1031, 0.11369, 0.13787));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.11369, 0.13787));
    p += dot(p, p.yxz + 19.19);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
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
    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  vec4 gasSample(vec3 p) {
    float a = vnoise3(p);
    float b = vnoise3(p * 1.93 + vec3(13.7, 7.1, 3.3));
    float c = vnoise3(p * 1.41 + vec3(4.2, 19.4, 11.8));
    float d = vnoise3(p * 2.37 + vec3(8.5, 2.9, 17.6));
    return vec4(a, b, c, d) - 0.5;
  }

  vec3 voidEye() {
    return normalize(vec3(uAxis.x, 0.22, uAxis.z));
  }

  float voidRadius() {
    return 0.195 * (0.42 + 0.58 * uWake + 0.055 * uBeat);
  }

  vec3 stars(vec3 p) {
    vec3 a = floor(p);
    vec3 b = fract(p) - 0.5;
    vec3 h = hash33(a);
    float k = length((b + 0.30 * h - 0.15) * vec3(0.96, 0.88, 1.0));
    float point = 1.0 - smoothstep(0.015, 0.095, k);
    float hot = smoothstep(0.66, 0.99, h.x);
    float pulse = 0.82 + 0.18 * sin(h.y * 90.0 + uClock * 3.4);
    return mix(vec3(0.38, 0.72, 1.0), vec3(0.95, 0.52, 1.0), h.z) * point * hot * pulse;
  }

  // Shibuya Rumble's gravitational-lens black hole + photon ring (cavity())
  vec3 cavity(vec3 d, vec3 space) {
    vec3 eye = voidEye();
    vec3 side = normalize(cross(eye, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(side, eye);
    vec2 uv = vec2(dot(d, side), dot(d, up));
    float forward = dot(d, eye);
    uv = mat2(0.984, -0.178, 0.178, 0.984) * uv;
    float rad = length(uv);
    float scale = max(0.05, voidRadius());
    float r = rad / scale;
    vec2 at = uv / scale;

    vec3 ray = d + (0.28 + 0.26 * uBeat) * eye / (0.53 + r * r);
    vec3 dust = stars(ray * 56.0) + stars(ray * 24.0) * 1.65;

    vec2 sweep = vec2(at.x, at.y * (1.12 + abs(at.x) * 0.68));
    float t = uClock * 0.30;
    vec3 p = vec3(sweep * 0.52, t * 0.28);
    vec4 gas1 = gasSample(p + vec3(-t, 0.0, 0.0));
    vec4 lace = gasSample(p * 3.6 + gas1.yzw * 0.7 - vec3(t, 0.0, 0.0));

    float h = at.y - 0.13 * gas1.w - 0.04 * lace.y;
    float ring = (r + 0.015 * lace.x + 0.012 * gas1.z) - 1.0;
    float rim = exp(-54.0 * abs(ring)) * (0.72 + 0.62 * gas1.y + 0.52 * lace.x);
    float curl = exp(-10.0 * abs(ring - 0.065 - 0.12 * gas1.y));
    float refraction = exp(-4.8 * abs(h - 0.71 * exp(-0.84 * at.x * at.x)));
    float bend = h + (0.78 + 0.30 * uBeat) * exp(-0.58 * at.x * at.x);

    vec2 radial = at / max(0.01, r);
    vec2 spin = vec2(cos(uClock * 1.9), sin(uClock * 1.9));
    float arc = dot(radial, spin);
    float fold = r - 1.24 - 0.19 * arc - 0.09 * gas1.y - 0.04 * lace.w;
    float thread = exp(-34.0 * abs(fold)) * (0.42 + 0.76 * arc + 0.48 * gas1.z);
    float film = exp(-6.2 * abs(fold)) * (0.28 + 0.46 * lace.w + 0.70 * gas1.y);
    float belt = exp(-12.0 * abs(bend)) * exp(-0.46 * abs(at.x));
    float veins = exp(-44.0 * abs(bend + 0.14 * gas1.x + 0.04 * lace.z)) * exp(-0.52 * abs(at.x));
    float cloud = exp(-2.3 * abs(h)) * exp(-0.36 * abs(at.x)) * max(0.0, 0.30 + gas1.z + 0.65 * lace.w);

    vec3 hue = mix(vec3(0.04, 0.28, 0.96), vec3(0.58, 0.08, 0.96), smoothstep(-0.72, 1.32, at.x));
    vec3 volume = hue * (0.55 * refraction + cloud * 0.68 + 0.65 * curl + 2.35 * belt + 3.4 * veins);
    volume += mix(hue, vec3(0.68, 0.84, 1.0), 0.30) * (1.25 * max(0.0, thread) + film * 0.62) * (0.90 + 0.55 * uBeat);

    float core = smoothstep(0.92, 0.995, r);
    vec3 light = volume * smoothstep(0.80, 1.04, r) + vec3(0.66, 1.18, 2.55) * rim;
    float edge = smoothstep(0.18, 0.90, forward);
    return mix(space + dust, vec3(0.002, 0.001, 0.010), edge * (1.0 - core)) + edge * light * (0.92 + 0.48 * uBeat);
  }

  // Shibuya Rumble's eclipse sky (violetSky()) adapted for Amazon S3 Emerald-Gold Sanctuary
  vec3 eclipseSky(vec3 d, vec4 mist) {
    float h = abs(d.y);
    vec3 moon = normalize(vec3(uAxis.x, 0.215, uAxis.z));
    float r = length(d - moon);
    vec4 curtain = gasSample(vec3(d.xz * 2.8 + mist.wx * 0.26, d.y * 0.52 - uClock * 0.10));
    float veil = exp(-h * 7.8) * (0.88 + mist.y + curtain.x);
    float rain = exp(-h * (5.2 + 8.0 * curtain.w)) * smoothstep(-0.14, 0.34, curtain.y + mist.w * 0.42);

    vec3 dusk = vec3(0.008, 0.024, 0.036) + vec3(0.04, 0.32, 0.26) * veil;
    dusk += vec3(0.12, 0.58, 0.44) * rain * (0.72 + 0.36 * uBeat);
    vec3 halo = vec3(0.10, 0.85, 0.56) * exp(-12.0 * abs(r - 0.145));
    float rim = exp(-210.0 * abs(r - 0.146)) * (1.0 + 0.72 * uBeat);
    float spray = exp(-h * 22.0) * smoothstep(-0.08, 0.36, mist.y + curtain.w);
    dusk += vec3(0.42, 0.36, 0.12) * spray;

    vec3 disc = vec3(0.005, 0.012, 0.018) + vec3(0.03, 0.16, 0.12) * smoothstep(0.05, 0.145, r);
    vec3 sky = mix(disc, dusk + halo, smoothstep(0.140, 0.146, r)) + rim * vec3(1.45, 1.18, 0.48);
    float cloud = exp(-abs(d.y - 0.072 - 0.10 * mist.x - 0.05 * curtain.z) * 26.0);
    return mix(sky, vec3(0.03, 0.14, 0.12), cloud * 0.78) + stars(d * 34.0) * smoothstep(0.08, 0.42, h) * 0.65;
  }

  vec3 horizon(vec3 d) {
    if (uMode > 1.5) {
      vec4 mist = gasSample(d * vec3(0.75, 3.2, 0.75) + vec3(0.02, -0.035, 0.028) * uClock);
      return eclipseSky(d, mist);
    }
    if (uMode > 0.5) {
      // Malevolent Shrine: obsidian abyss with blood-crimson horizon vapor
      float low = exp(-abs(d.y) * 14.0);
      vec4 mist = gasSample(d * vec3(0.85, 3.4, 0.85) + vec3(0.022, -0.04, 0.028) * uClock);
      float line = abs(d.y - 0.045 - 0.16 * mist.w - 0.055 * mist.y);
      vec3 base = vec3(0.016, 0.004, 0.010) + vec3(0.055, 0.012, 0.020) * low * (0.58 + mist.y);
      vec3 blood = vec3(0.86, 0.045, 0.065) * exp(-18.0 * line) * low * (0.55 + mist.z) * (0.75 + 0.85 * uBeat);
      vec3 emberGlow = vec3(0.32, 0.02, 0.03) * exp(-abs(d.y) * 4.5) * max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), uAxis));
      return base + blood + emberGlow;
    }
    // Infinite Void: deep cosmos + dual nebulae + gravitational-lens black hole
    float t = uClock * 0.09;
    vec3 point = vec3(d.x, abs(d.y), d.z);
    vec4 tide = gasSample(point * vec3(0.95, 1.8, 0.95) + vec3(t, 0.13, -t * 0.4));
    vec4 curl = gasSample(point * vec3(2.2, 5.4, 2.2) + tide.xyz * 0.45 - vec3(t * 0.25, t * 0.50, 0.07));
    float band = abs(point.y - 0.08 * tide.y - 0.036 * curl.x);
    float cloud = smoothstep(-0.04, 0.22, tide.x + 0.60 * curl.z + 0.08);
    float base = exp(-band * 6.8) * (0.14 + 0.86 * cloud);
    vec3 ink = vec3(0.003, 0.004, 0.014);
    float orbit = abs(dot(point, vec3(-0.36, 0.89, 0.28)) - 0.21 - 0.24 * tide.w - 0.06 * curl.x);
    float rim = exp(-7.2 * orbit) * cloud * (0.40 + 1.05 * tide.w);
    vec3 nebula = mix(vec3(0.02, 0.14, 0.52), vec3(0.42, 0.04, 0.58), smoothstep(-0.18, 0.24, curl.w + tide.z));
    return cavity(point, ink + nebula * rim + vec3(0.024, 0.16, 0.34) * base);
  }
`;

// Sky dome shader (infinite depth behind everything inside the domain)
const SKY_VERTEX_SHADER = `
  varying vec3 vRay;
  void main() {
    vRay = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.99995;
  }
`;

const SKY_FRAGMENT_SHADER = `
  ${GLSL_NOISE_AND_HORIZON}
  varying vec3 vRay;
  void main() {
    vec3 d = normalize(vRay);
    vec3 col = horizon(d) * smoothstep(0.0, 0.25, uWake);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Reflective mirror water / lacquer floor shader (er() floor)
const FLOOR_VERTEX_SHADER = `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLOOR_FRAGMENT_SHADER = `
  ${GLSL_NOISE_AND_HORIZON}
  uniform vec3 uFeet[6];
  uniform int uFootCount;
  uniform vec4 uRifts[6]; // xy = dir, z = reach, w = birthClock
  varying vec3 vWorld;

  void main() {
    vec2 xz = vWorld.xz - uCenter.xz;
    vec3 uvw = vec3(xz * 0.065, uClock * 0.09);
    vec4 rain = gasSample(uvw);
    vec4 grit = gasSample(uvw * 4.4 + rain.zyx * 0.35);
    vec2 n = rain.yz + 0.36 * grit.yz;

    float ripple = 0.0;
    float shade = 1.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uFootCount) break;
      vec2 delta = vWorld.xz - uFeet[i].xz;
      float life = exp(-max(0.0, uFeet[i].y - vWorld.y) * 0.45);
      float r = length(delta);
      float phase = sin(3.6 * r - uClock * 7.2 + grit.w * 0.9);
      n += life * 0.34 * phase * delta / max(0.35, r) * exp(-0.22 * r);
      ripple += life * (exp(-r * 0.30) * pow(max(0.0, phase), 5.0) + 0.22 * exp(-0.28 * r * r));
      shade *= 1.0 - 0.55 * life * exp(-0.45 * r * r);
    }

    vec3 normal = normalize(vec3(n.x * 0.20, 1.0, n.y * 0.20));
    vec3 dir = normalize(vWorld - cameraPosition);
    vec3 refl = reflect(dir, normal);
    vec3 c = horizon(refl) * 0.92;

    float distCenter = length(xz);
    float rNorm = distCenter / max(1.0, uRadius);
    // Crisp glowing Domain Perimeter Ring right at r = uRadius (exact 1:1 damage boundary)
    float outerRim = exp(-42.0 * abs(rNorm - 0.985));
    float innerRim = exp(-18.0 * abs(rNorm - 0.93));
    float ringGlow = outerRim * 1.45 + innerRim * 0.55;

    if (uMode < 0.5) {
      // Infinite Void mirror water
      c += vec3(0.09, 0.28, 0.78) * (0.26 * exp(-distCenter * 0.025) * (0.35 + rain.x) + 0.65 * ripple);
      c += (vec3(0.32, 0.68, 1.65) * outerRim + vec3(0.45, 0.25, 1.25) * innerRim) * (0.75 + 0.50 * uBeat);
      c += vec3(0.03, 0.04, 0.12) * pow(1.0 - max(0.0, -dir.y), 5.0);
    } else if (uMode < 1.5) {
      // Malevolent Shrine dark lacquer floor + sheared crimson slash rifts
      c += vec3(0.36, 0.02, 0.04) * ripple + (vec3(1.65, 0.10, 0.12) * outerRim + vec3(0.85, 0.04, 0.06) * innerRim) * (0.78 + 0.55 * uBeat);
      float seam = 0.0;
      float hot = 0.0;
      for (int i = 0; i < 6; i++) {
        vec4 cut = uRifts[i];
        if (cut.z <= 0.0) continue;
        float along = abs(dot(xz, cut.xy));
        float age = uClock - cut.w - along * 0.008;
        float edge = abs(dot(xz, vec2(cut.y, -cut.x)) + 0.35 * grit.x + 0.18 * rain.z);
        float mask = smoothstep(-0.04, 0.06, age) * (1.0 - smoothstep(cut.z * 0.78, cut.z, along));
        float ink = (1.0 - smoothstep(0.08, 0.48, edge)) * mask;
        float ember = (1.0 - smoothstep(0.04, 0.28, edge)) * mask * exp(-max(0.0, age) * 1.45);
        seam = max(seam, ink);
        hot = max(hot, ember);
      }
      c = mix(c, vec3(0.004, 0.001, 0.002), seam * 0.92);
      c += vec3(2.2, 0.14, 0.10) * hot + vec3(1.6, 1.35, 1.15) * hot * hot;
    } else {
      // S3 Emerald-Gold Eclipse reflective water basin
      c += vec3(0.04, 0.42, 0.30) * (0.24 * exp(-distCenter * 0.028) * (0.4 + rain.x) + 0.65 * ripple);
      c += vec3(0.28, 0.92, 0.56) * ringGlow * (0.65 + 0.40 * uBeat);
      c += vec3(1.05, 0.80, 0.22) * outerRim * 0.75;
    }

    c *= shade * smoothstep(0.0, 0.22, uWake);
    // Floor terminates cleanly at exact uRadius so the visual domain matches the damage range 1:1
    float edgeFade = 1.0 - smoothstep(0.975, 1.002, rNorm);
    gl_FragColor = vec4(c, clamp(edgeFade * smoothstep(0.0, 0.20, uWake), 0.0, 1.0));
  }
`;

// Translucent glowing Interior Domain Boundary Dome at exact r = uRadius
const INTERIOR_BARRIER_VERTEX_SHADER = `
  varying vec3 vUnit;
  void main() {
    vUnit = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const INTERIOR_BARRIER_FRAGMENT_SHADER = `
  ${GLSL_NOISE_AND_HORIZON}
  varying vec3 vUnit;
  void main() {
    float h = max(0.0, vUnit.y);
    float baseCurtain = exp(-14.0 * h);
    float groundRing = exp(-72.0 * h);
    vec3 uvw = vUnit * 4.2 - vec3(0.0, 0.35 * uClock, 0.0);
    vec4 n1 = gasSample(uvw);
    vec4 n2 = gasSample(uvw * 2.6 + n1.xyz * 0.6);
    float vein = exp(-26.0 * abs(n1.x + 0.55 * n2.y)) * smoothstep(0.0, 0.35, 1.0 - h);
    float ang = atan(vUnit.z, vUnit.x);
    float ribs = pow(0.5 + 0.5 * cos(ang * 16.0 + uClock * (uMode < 0.5 ? 0.35 : -0.45)), 12.0) * exp(-4.8 * h);

    vec3 tint = uMode > 1.5
      ? vec3(0.14, 0.96, 0.62)
      : uMode > 0.5
        ? vec3(1.35, 0.09, 0.12)
        : vec3(0.38, 0.58, 1.45);
    vec3 hot = uMode > 1.5
      ? vec3(1.0, 0.88, 0.45)
      : uMode > 0.5
        ? vec3(1.65, 0.72, 0.55)
        : vec3(0.85, 0.92, 1.55);

    float pulse = 0.85 + 0.45 * uBeat;
    vec3 col = tint * (baseCurtain * 0.62 + vein * 0.24 + ribs * 0.42) * pulse + hot * groundRing * 1.15 * pulse;
    float alpha = clamp((baseCurtain * 0.52 + groundRing * 0.85 + vein * 0.16 + ribs * 0.28) * smoothstep(0.0, 0.25, uWake), 0.0, 0.92);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Expanding Obsidian Barrier Dome Shader (cr())
const BARRIER_VERTEX_SHADER = `
  varying vec3 vPoint;
  varying vec3 vRay;
  void main() {
    vPoint = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vRay = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BARRIER_FRAGMENT_SHADER = `
  ${GLSL_NOISE_AND_HORIZON}
  varying vec3 vPoint;
  varying vec3 vRay;
  void main() {
    vec3 uvw = vPoint * 1.65 - vec3(0.03, 0.22, 0.04) * uClock;
    vec4 a = gasSample(uvw);
    vec4 b = gasSample(uvw * 3.2 + a.xyz * 0.85);
    float rim = pow(1.0 - abs(dot(normalize(vPoint), normalize(vRay))), 2.1);
    float mist = smoothstep(-0.18, 0.22, a.z + 0.62 * b.x);
    float cut = abs(vPoint.y + 0.68 * a.x + 0.36 * b.x);
    float crossing = exp(-28.0 * cut);
    float lightning = exp(-52.0 * abs(a.y + 0.46 * b.w));

    vec3 light = uMode > 1.5
      ? vec3(0.08, 0.95, 0.58)
      : uMode > 0.5
        ? vec3(1.18, 0.06, 0.04)
        : vec3(0.32, 0.14, 1.25);

    // Pitch-black obsidian barrier skin cracked by glowing domain veins
    float energy = 0.04 + 0.12 * mist + rim * 0.68 + 0.62 * crossing + 0.36 * lightning;
    vec3 col = mix(vec3(0.010, 0.008, 0.020), light * (1.15 + uBeat * 0.65), clamp(energy, 0.0, 1.0));
    float shellAlpha = smoothstep(0.0, 0.09, uWake) * (0.82 + 0.16 * mist);
    gl_FragColor = vec4(col, clamp(shellAlpha, 0.0, 0.96));
  }
`;

// Shibuya Rumble's Malevolent Shrine razor slash ribbon shader (N())
const SHRINE_SLASH_VERTEX_SHADER = `
  uniform float uSpan;
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    float rise = 0.18 * (1.0 - vUv.x * vUv.x);
    vec3 p = vec3(0.5 * vUv.x * uSpan, vUv.y * (0.14 * uSpan) * (0.28 + 0.72 * (1.0 - vUv.x * vUv.x)), (rise - 0.11) * uSpan);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const SHRINE_SLASH_FRAGMENT_SHADER = `
  uniform float uAge;
  uniform float uPower;
  uniform float uSweep;
  varying vec2 vUv;
  void main() {
    float t = vUv.x;
    float d = vUv.y;
    float wobble = 0.03 * sin(t * 14.0 + uAge * 18.0);
    float taper = 1.0 - smoothstep(0.68, 1.0, abs(t));
    float edge = abs(d + wobble);
    float line = 1.0 - smoothstep(0.02, 0.09, edge);
    float razor = 1.0 - smoothstep(0.04, 0.20, edge);
    float vapor = exp(-4.8 * abs(d + wobble * 2.0)) * (1.0 - smoothstep(0.35, 0.96, abs(d)));
    float trace = 1.0 - smoothstep(0.01, 0.05, abs(edge - 0.26));

    vec3 crimson = vec3(1.85, 0.04, 0.08);
    vec3 white = vec3(2.2, 1.85, 1.80);
    vec3 col = crimson * (0.88 * razor + 0.72 * vapor + 0.85 * trace) + white * line;
    float op = clamp(razor + line + 0.85 * vapor + 0.28 * trace, 0.0, 1.0);

    float tip = sign(uSweep) * t - 1.0 + 2.0 * abs(uSweep);
    float open = 1.0 - smoothstep(0.0, 0.34, tip);
    col += abs(uSweep) * white * razor * exp(-8.0 * abs(tip));
    gl_FragColor = vec4(col, clamp(op * taper * uPower * open, 0.0, 0.95));
  }
`;

// Rising embers / warp starlight streaks (tr() ported without InstancedBufferGeometry dependency)
const STREAK_VERTEX_SHADER = `
  attribute vec4 aSeed; // x = angle, y = radiusFrac, z = phaseOffset, w = speedFrac
  uniform float uClock;
  uniform float uWake;
  uniform float uBeat;
  uniform float uMode;
  uniform float uRadius;
  uniform vec3 uAxis;
  varying float vLight;
  varying float vSeed;

  void main() {
    float k = aSeed.w;
    vSeed = aSeed.x;
    float phase = fract(aSeed.z + uClock * (uMode < 0.5 ? (0.16 + 0.24 * k) : (0.18 + 0.28 * k)));
    float ang = aSeed.x + (uMode < 0.5 ? uClock * 0.14 * (0.5 - k) : 0.0);
    float rad = uRadius * (0.10 + 0.86 * aSeed.y);

    vec3 pos;
    if (uMode < 0.5) {
      // Infinite Void: celestial starlight orbiting strictly inside the uRadius domain dome
      float y = 2.0 + 34.0 * fract(aSeed.z * 3.7 + phase * 0.45);
      pos = vec3(cos(ang) * rad, y, sin(ang) * rad);
    } else {
      // Shrine embers / S3 data motes rising cleanly inside the uRadius domain perimeter
      float y = 0.4 + phase * (16.0 + 16.0 * k);
      float sway = min(1.2, max(0.0, uRadius * 0.97 - rad));
      pos = vec3(cos(ang) * rad + sin(uClock * 1.4 + aSeed.x) * sway, y, sin(ang) * rad);
    }

    float fade = sin(phase * 3.14159265);
    vLight = fade * uWake * (0.45 + 0.55 * k) * (0.82 + 0.18 * sin(aSeed.x * 7.0 + uClock * 5.0)) * (1.0 + uBeat * 0.55);

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(4.0, -mv.z);
    gl_PointSize = clamp((uMode < 0.5 ? 210.0 : 175.0) * (0.45 + 0.95 * k) * (1.0 + uBeat * 0.45) / dist, 2.5, 22.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const STREAK_FRAGMENT_SHADER = `
  uniform float uMode;
  varying float vLight;
  varying float vSeed;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    // Stretch vertically for anime light streak / ember look
    vec2 sc = vec2(c.x * 2.1, c.y * 0.85);
    float d = dot(sc, sc);
    if (d > 1.0) discard;
    float flare = exp(-5.5 * d);
    float a = vLight * (0.55 * (1.0 - smoothstep(0.05, 1.0, d)) + flare);
    vec3 col;
    if (uMode < 0.5) {
      col = mix(vec3(0.28, 0.52, 1.6), vec3(1.95, 1.55, 2.1), flare);
    } else if (uMode < 1.5) {
      col = mix(vec3(1.8, 0.08, 0.04), vec3(2.2, 0.85, 0.35), flare);
    } else {
      col = mix(vec3(0.08, 1.35, 0.82), vec3(1.75, 1.45, 0.55), flare);
    }
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
  }
`;

function createDomainUniforms(THREE, { mode, radius, center, axis }) {
  return {
    uClock: { value: 0 },
    uWake: { value: 0 },
    uBeat: { value: 0 },
    uMode: { value: mode },
    uRadius: { value: radius },
    uCenter: { value: center.clone() },
    uAxis: { value: axis.clone() },
    uFeet: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -999, 0)) },
    uFootCount: { value: 0 },
    uRifts: { value: Array.from({ length: 6 }, () => new THREE.Vector4(1, 0, 0, 0)) },
  };
}

function buildStreakPoints(THREE, uniforms, count) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  let s = 918273;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = i * 2.3999632 + rand() * 0.4;
    seeds[i * 4 + 1] = Math.sqrt(rand());
    seeds[i * 4 + 2] = rand();
    seeds[i * 4 + 3] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: STREAK_VERTEX_SHADER,
    fragmentShader: STREAK_FRAGMENT_SHADER,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  return pts;
}

function buildShrineGate(THREE) {
  const gate = new THREE.Group();
  const darkMat = new THREE.MeshBasicMaterial({
    color: 0x120408,
    transparent: true,
    opacity: 0.98,
    fog: false,
    toneMapped: false,
  });
  const crimsonMat = new THREE.MeshBasicMaterial({
    color: 0x99121e,
    transparent: true,
    opacity: 0.98,
    fog: false,
    toneMapped: false,
  });
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xff263b,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.rotation.y = ry;
    m.rotation.z = rz;
    gate.add(m);
    return m;
  };

  // Stepped obsidian dais
  add(new THREE.BoxGeometry(24, 2.2, 11), darkMat, 0, 1.1, 0);
  add(new THREE.BoxGeometry(19, 1.8, 8.5), darkMat, 0, 2.8, 0);

  // Twin monumental pillars + inner columns
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(2.2, 19, 2.2), crimsonMat, s * 6.8, 12.2, 0);
    add(new THREE.BoxGeometry(2.8, 2.4, 2.8), darkMat, s * 6.8, 3.8, 0);
    add(new THREE.BoxGeometry(1.1, 13.5, 1.1), darkMat, s * 3.6, 9.6, -1.2);
  }

  // Lower & upper crossbeams (nuki + kasagi) with upturned anime roof eaves
  add(new THREE.BoxGeometry(18.5, 1.5, 2.1), crimsonMat, 0, 17.0, 0);
  add(new THREE.BoxGeometry(22.5, 2.4, 3.8), darkMat, 0, 21.6, 0);
  add(new THREE.BoxGeometry(26.0, 1.2, 4.4), crimsonMat, 0, 23.1, 0);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(4.4, 1.3, 4.0), darkMat, s * 13.8, 23.6, 0, 0, 0, s * 0.28);
    add(new THREE.BoxGeometry(3.8, 0.7, 4.3), crimsonMat, s * 14.0, 24.4, 0, 0, 0, s * 0.30);
  }

  // Central shrine sanctuary & glowing crimson eye core
  add(new THREE.BoxGeometry(7.2, 8.2, 4.2), darkMat, 0, 7.6, -1.6);
  add(new THREE.BoxGeometry(10.5, 1.8, 5.8), crimsonMat, 0, 12.4, -1.6);
  const core = add(new THREE.OctahedronGeometry(2.4), emberMat, 0, 10.6, 0.8);
  core.userData = { shrineCore: true };
  const halo = add(new THREE.RingGeometry(3.2, 4.1, 24), emberMat, 0, 10.6, 0.9);
  halo.material = emberMat.clone();
  halo.material.side = THREE.DoubleSide;
  halo.userData = { shrineHalo: true };

  return gate;
}

function buildShrineSlashMesh(THREE) {
  const uniforms = {
    uSpan: { value: 18 },
    uAge: { value: 0 },
    uPower: { value: 0 },
    uSweep: { value: 1 },
  };
  const geo = new THREE.PlaneGeometry(1, 1, 28, 4);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: SHRINE_SLASH_VERTEX_SHADER,
    fragmentShader: SHRINE_SLASH_FRAGMENT_SHADER,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;
  return { mesh, uniforms };
}

function buildS3Monoliths(THREE, radius, count) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshBasicMaterial({
    color: 0x071a16,
    transparent: true,
    opacity: 0.94,
    fog: false,
    toneMapped: false,
  });
  const edgeMat = new THREE.MeshBasicMaterial({
    color: 0x18e090,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const goldMat = new THREE.MeshBasicMaterial({
    color: 0xffb830,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = radius * (0.86 + (i % 3) * 0.04);
    const h = 8.5 + (i % 4) * 3.4;
    const pillar = new THREE.Group();
    pillar.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    pillar.rotation.y = -a;
    pillar.userData = { monolithBaseY: 0, monolithPhase: i * 1.17, monolithHeight: h };

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, h, 1.2), bodyMat);
    body.position.set(0, h * 0.5, 0);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.32, h * 0.92, 1.38), i % 3 === 0 ? goldMat : edgeMat);
    strip.position.set(0, h * 0.5, 0);
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(1.15), i % 2 === 0 ? edgeMat : goldMat);
    cap.position.set(0, h + 1.5, 0);
    cap.userData = { monolithCap: true };

    pillar.add(body, strip, cap);
    group.add(pillar);
  }
  return group;
}

export class DomainExpansionManager {
  constructor(THREE, scene, {
    lowQuality = () => false,
    reducedMotion = () => false,
  } = {}) {
    this.THREE = THREE;
    this.scene = scene;
    this._lowQuality = typeof lowQuality === "function" ? lowQuality : () => Boolean(lowQuality);
    this._reducedMotion = typeof reducedMotion === "function" ? reducedMotion : () => Boolean(reducedMotion);
    this.active = [];
    this._activeState = { active: false, kind: null, mix: 0, worldHidden: false, center: null, radius: 0 };
  }

  isSupportedKind(kind) {
    return Object.hasOwn(DOMAIN_STYLE_MAP, kind);
  }

  /**
   * Spawns a full Shibuya Rumble Domain Expansion for "infinite-void", "malevolent-shrine", or "domain".
   */
  spawn(kind, from = {}, to = {}) {
    if (!this.isSupportedKind(kind) || !this.THREE || !this.scene) return null;
    if (typeof this.THREE.ShaderMaterial !== "function" || typeof this.THREE.Vector3 !== "function") {
      return null;
    }

    const THREE = this.THREE;
    const ownerId = to?.ownerId || "local";
    // Replace any existing domain owned by the same caster to avoid overlapping realities
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (this.active[i].ownerId === ownerId) {
        this._disposeDomain(this.active[i]);
        this.active.splice(i, 1);
      }
    }

    const mode = DOMAIN_STYLE_MAP[kind];
    const radius = Math.max(18, Number(to?.range) || (kind === "domain" ? 28 : 36));
    const duration = Math.max(2.6, Number(to?.duration) || (kind === "domain" ? 6.0 : kind === "infinite-void" ? 4.8 : 4.6));
    const cx = Number(from?.x) || 0;
    const cy = Number(from?.y) || 0;
    const cz = Number(from?.z) || 0;
    const center = new THREE.Vector3(cx, cy, cz);

    // Default axis points along cast direction or forward (+Z); locked to camera view on first update if local
    const dx = Number(to?.dx ?? from?.dx ?? 0);
    const dz = Number(to?.dz ?? from?.dz ?? 1);
    const len = Math.hypot(dx, dz) || 1;
    const axis = new THREE.Vector3(dx / len, 0, dz / len);

    const uniforms = createDomainUniforms(THREE, { mode, radius, center, axis });

    // 1. Interior Reality Group (sky dome + reflective floor + streaks + centerpiece)
    const root = new THREE.Group();
    root.position.set(cx, cy, cz);
    root.visible = false;

    const skyMat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 44, 24), skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    root.add(sky);

    const floorGeo = new THREE.CircleGeometry(radius, 72);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: true,
      fog: false,
      vertexShader: FLOOR_VERTEX_SHADER,
      fragmentShader: FLOOR_FRAGMENT_SHADER,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, 0.04, 0);
    floor.renderOrder = -5;
    floor.frustumCulled = false;
    root.add(floor);

    // Translucent glowing interior boundary dome wall at exact r = radius
    const interiorWallGeo = new THREE.SphereGeometry(radius, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const interiorWallMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: INTERIOR_BARRIER_VERTEX_SHADER,
      fragmentShader: INTERIOR_BARRIER_FRAGMENT_SHADER,
    });
    const interiorWall = new THREE.Mesh(interiorWallGeo, interiorWallMat);
    interiorWall.position.set(0, 0, 0);
    interiorWall.renderOrder = 4;
    interiorWall.frustumCulled = false;
    root.add(interiorWall);

    const streakCount = this._lowQuality() ? 56 : 120;
    const streaks = buildStreakPoints(THREE, uniforms, streakCount);
    root.add(streaks);

    // Style-specific architectural centerpiece
    let shrineGate = null;
    let shrineSlashes = null;
    let monoliths = null;

    if (mode === 1) {
      shrineGate = buildShrineGate(THREE);
      shrineGate.position.set(axis.x * (radius * 0.68), -24, axis.z * (radius * 0.68));
      shrineGate.rotation.y = Math.atan2(-axis.x, -axis.z);
      root.add(shrineGate);

      const slashCount = this._lowQuality() ? 5 : 10;
      shrineSlashes = Array.from({ length: slashCount }, () => {
        const s = buildShrineSlashMesh(THREE);
        root.add(s.mesh);
        return {
          ...s,
          active: false,
          age: 0,
          life: 0.24,
          sweepDir: 1,
        };
      });
    } else if (mode === 2) {
      monoliths = buildS3Monoliths(THREE, radius, this._lowQuality() ? 6 : 10);
      root.add(monoliths);
    }

    this.scene.add(root);

    // 2. Outside Expanding Obsidian Barrier Shell (cr())
    const barrierGeo = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const barrierMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      vertexShader: BARRIER_VERTEX_SHADER,
      fragmentShader: BARRIER_FRAGMENT_SHADER,
    });
    const outside = new THREE.Mesh(barrierGeo, barrierMat);
    outside.position.set(cx, cy, cz);
    outside.scale.setScalar(radius * 0.18);
    outside.renderOrder = 15;
    outside.frustumCulled = false;
    this.scene.add(outside);

    const entry = {
      kind,
      mode,
      ownerId,
      radius,
      duration,
      windUp: 0.55,
      fadeOut: 0.48,
      age: 0,
      mix: 0,
      pulseIndex: 0,
      pulseInterval: mode === 1 ? 0.46 : 0.78,
      nextPulseAt: 0.45,
      axisLocked: ownerId !== "local",
      center,
      axis,
      uniforms,
      root,
      floor,
      interiorWall,
      outside,
      shrineGate,
      shrineSlashes,
      monoliths,
    };

    this.active.push(entry);
    return entry;
  }

  _triggerDomainPulse(entry) {
    entry.pulseIndex++;
    entry.uniforms.uBeat.value = 1.0;

    if (entry.mode === 1) {
      // Shear a new glowing crimson rift across the dark lacquer floor (strictly within entry.radius)
      const riftSlot = (entry.pulseIndex - 1) % entry.uniforms.uRifts.value.length;
      const angle = Math.atan2(entry.axis.x, entry.axis.z) + entry.pulseIndex * 2.399963;
      const reach = entry.radius * (0.68 + 0.28 * ((entry.pulseIndex % 3) / 2));
      entry.uniforms.uRifts.value[riftSlot].set(Math.sin(angle), Math.cos(angle), reach, entry.age);

      // Fire a barrage of Shibuya Rumble razor slashes spanning the full arena inside entry.radius
      if (entry.shrineSlashes) {
        const count = entry.shrineSlashes.length;
        for (let i = 0; i < count; i++) {
          const s = entry.shrineSlashes[i];
          const a = (i / count) * Math.PI * 2 + entry.pulseIndex * 1.13;
          const span = Math.min(entry.radius * 0.55, 14 + (i % 3) * 6);
          const maxDist = Math.max(4, entry.radius * 0.96 - span * 0.5);
          const dist = Math.min(maxDist, entry.radius * (0.16 + 0.64 * ((i * 0.618) % 1)));
          s.active = true;
          s.age = -i * 0.022;
          s.life = 0.24 + (i % 2) * 0.06;
          s.sweepDir = i % 2 === 0 ? 1 : -1;
          s.uniforms.uSpan.value = span;
          s.mesh.position.set(Math.cos(a) * dist, 2.2 + (i % 4) * 2.8, Math.sin(a) * dist);
          s.mesh.rotation.x = ((i % 3) - 1) * 0.35;
          s.mesh.rotation.y = a + 0.9;
          s.mesh.rotation.z = (i % 2 === 0 ? 1 : -1) * (0.28 + (i % 3) * 0.24);
        }
      }
    }
  }

  update(dt, { viewerPos = null, camera = null, actors = null } = {}) {
    const step = Math.max(0, Math.min(0.1, Number(dt) || 0));
    if (!this.active.length) {
      this._activeState = { active: false, kind: null, mix: 0, worldHidden: false, center: null, radius: 0 };
      return this._activeState;
    }

    const reduced = this._reducedMotion();

    // Update each active domain
    for (let i = this.active.length - 1; i >= 0; i--) {
      const d = this.active[i];
      d.age += step;
      if (d.age >= d.duration) {
        this._disposeDomain(d);
        this.active.splice(i, 1);
        continue;
      }

      // Lock local domain's centerpiece axis (Black Hole / Shrine / Eclipse) to camera look direction on first frame
      if (!d.axisLocked && camera?.position) {
        const lookX = d.center.x - camera.position.x;
        const lookZ = d.center.z - camera.position.z;
        const len = Math.hypot(lookX, lookZ);
        if (len > 0.25) {
          d.axis.set(lookX / len, 0, lookZ / len);
          d.uniforms.uAxis.value.copy(d.axis);
          if (d.shrineGate) {
            const gateDist = d.radius * 0.68;
            d.shrineGate.position.x = d.axis.x * gateDist;
            d.shrineGate.position.z = d.axis.z * gateDist;
            d.shrineGate.rotation.y = Math.atan2(-d.axis.x, -d.axis.z);
          }
        }
        d.axisLocked = true;
      }

      const openMix = smoothstep01((d.age - 0.02) / (0.85 * d.windUp));
      const closeMix = smoothstep01((d.duration - d.age) / d.fadeOut);
      d.mix = openMix * closeMix;

      d.uniforms.uClock.value = d.age;
      d.uniforms.uWake.value = d.mix;
      d.uniforms.uBeat.value *= Math.exp(-step * 6.5);

      if (d.age >= d.nextPulseAt && d.age < d.duration - d.fadeOut) {
        this._triggerDomainPulse(d);
        d.nextPulseAt = d.age + d.pulseInterval;
      }

      // Expanding obsidian barrier dome scale (0.18 -> 1.00 * radius, matching floor & damage radius 1:1)
      d.outside.scale.setScalar(d.radius * (0.18 + 0.82 * d.mix));

      // Update actor foot ripples on mirror floor (strictly within d.radius)
      let footCount = 0;
      if (Array.isArray(actors)) {
        for (let a = 0; a < actors.length && footCount < 6; a++) {
          const p = actors[a];
          if (!p) continue;
          const dist = Math.hypot((p.x || 0) - d.center.x, (p.z || 0) - d.center.z);
          if (dist <= d.radius) {
            d.uniforms.uFeet.value[footCount++].set(p.x || 0, p.y || 0, p.z || 0);
          }
        }
      } else if (viewerPos) {
        d.uniforms.uFeet.value[footCount++].set(viewerPos.x || 0, viewerPos.y || 0, viewerPos.z || 0);
      }
      d.uniforms.uFootCount.value = footCount;

      // Animate Malevolent Shrine rising gate & razor slashes
      if (d.shrineGate) {
        const rise = smoothstep01((d.age - 0.25) / 0.62);
        const sink = smoothstep01((d.age - (d.duration - 0.55)) / 0.50);
        const settle = Math.max(0, d.age - 0.82);
        const tremor = reduced ? 0 : Math.sin(settle * 24) * Math.exp(-settle * 8) * 0.45;
        d.shrineGate.position.y = -24 + 24 * (rise - sink) + tremor;
        d.shrineGate.visible = rise > sink + 0.005;
        d.shrineGate.children.forEach(c => {
          if (c.userData?.shrineCore) {
            c.rotation.y += step * 2.4;
            const s = 1 + 0.14 * d.uniforms.uBeat.value;
            c.scale.set(s, s, s);
          } else if (c.userData?.shrineHalo) {
            c.rotation.z -= step * 3.2;
          }
        });
      }

      if (d.shrineSlashes) {
        for (const s of d.shrineSlashes) {
          if (!s.active) {
            s.mesh.visible = false;
            continue;
          }
          s.age += step;
          if (s.age < 0) {
            s.mesh.visible = false;
            continue;
          }
          if (s.age >= s.life) {
            s.active = false;
            s.mesh.visible = false;
            continue;
          }
          const prog = s.age / s.life;
          s.mesh.visible = true;
          s.uniforms.uAge.value = s.age;
          s.uniforms.uPower.value = 1.45 * (1 - prog * prog);
          s.uniforms.uSweep.value = s.sweepDir * Math.min(1, prog * 2.4);
        }
      }

      // Animate S3 Eclipse monoliths rising around perimeter
      if (d.monoliths) {
        const rise = smoothstep01((d.age - 0.18) / 0.55) * closeMix;
        d.monoliths.rotation.y += step * (reduced ? 0.04 : 0.14);
        d.monoliths.children.forEach(p => {
          const h = p.userData?.monolithHeight || 10;
          const bob = reduced ? 0 : Math.sin(d.age * 2.6 + (p.userData?.monolithPhase || 0)) * 0.45;
          p.position.y = -h * (1 - rise) + bob * rise;
          p.children.forEach(c => {
            if (c.userData?.monolithCap) c.rotation.y += step * 2.8;
          });
        });
      }
    }

    // Choose dominant domain enveloping the viewer (Shibuya Rumble dr() rule)
    let dominant = null;
    let bestScore = 0;
    for (const d of this.active) {
      const isLocalOwner = d.ownerId === "local";
      const inside = !viewerPos || isLocalOwner ||
        Math.hypot((viewerPos.x || 0) - d.center.x, (viewerPos.z || 0) - d.center.z) < d.radius * 1.05;
      if (!inside) continue;
      const score = d.mix * (isLocalOwner ? 1.75 : 1.0);
      if (score >= bestScore) {
        bestScore = score;
        dominant = d;
      }
    }

    const insideReality = Boolean(dominant && dominant.mix >= 0.36);
    for (const d of this.active) {
      if (d === dominant && insideReality) {
        d.root.visible = true;
        d.outside.visible = false;
      } else {
        d.root.visible = false;
        d.outside.visible = d.mix > 0.005;
      }
    }

    this._activeState = {
      active: this.active.length > 0,
      kind: dominant?.kind || null,
      mix: dominant?.mix || 0,
      worldHidden: insideReality,
      center: dominant ? { x: dominant.center.x, y: dominant.center.y, z: dominant.center.z } : null,
      radius: dominant ? dominant.radius : 0,
    };
    return this._activeState;
  }

  _disposeDomain(entry) {
    entry.root?.parent?.remove?.(entry.root);
    entry.outside?.parent?.remove?.(entry.outside);
    entry.outside?.geometry?.dispose?.();
    entry.outside?.material?.dispose?.();
    const disposedGeos = new Set();
    const disposedMats = new Set();
    entry.root?.traverse?.(obj => {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      if (obj.material && !disposedMats.has(obj.material)) {
        disposedMats.add(obj.material);
        obj.material.dispose?.();
      }
    });
  }

  clear() {
    for (const d of this.active) this._disposeDomain(d);
    this.active.length = 0;
    this._activeState = { active: false, kind: null, mix: 0, worldHidden: false, center: null, radius: 0 };
  }

  dispose() {
    this.clear();
  }
}
