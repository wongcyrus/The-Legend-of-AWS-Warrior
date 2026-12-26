/**
 * Per-realm atmospheric mood palettes, procedural vertex-colored sky gradient dome,
 * and grazing character rim-lighting rig for AWS Warrior (Three.js r118 compatible).
 */

export const REALM_MOODS = Object.freeze({
  village: Object.freeze({
    id: "village",
    skyZenith: 0x3e8ed0,
    skyHorizon: 0xc8e4ec,
    skyNadir: 0x6c8856,
    fogColor: 0xc8e4ec,
    fogNear: 105,
    fogFar: 320,
    hemiSky: 0xfff3d8,
    hemiGround: 0x5a734a,
    hemiIntensity: 0.78,
    sunColor: 0xffe2b3,
    sunIntensity: 1.15,
    sunPosition: Object.freeze([-55, 95, 40]),
    rimColor: 0xffd27d,
    rimIntensity: 0.55,
    rimPosition: Object.freeze([55, 42, -45]),
  }),
  mountains: Object.freeze({
    id: "mountains",
    skyZenith: 0x2f6fa8,
    skyHorizon: 0xc9dfee,
    skyNadir: 0x7c909c,
    fogColor: 0xc9dfee,
    fogNear: 90,
    fogFar: 290,
    hemiSky: 0xe3f3ff,
    hemiGround: 0x6b7f8e,
    hemiIntensity: 0.8,
    sunColor: 0xfff2dc,
    sunIntensity: 1.15,
    sunPosition: Object.freeze([-60, 90, 45]),
    rimColor: 0x9be7ff,
    rimIntensity: 0.6,
    rimPosition: Object.freeze([60, 46, -48]),
  }),
  desert: Object.freeze({
    id: "desert",
    skyZenith: 0x3a84b8,
    skyHorizon: 0xf2cfa0,
    skyNadir: 0xc19b64,
    fogColor: 0xf2cfa0,
    fogNear: 110,
    fogFar: 340,
    hemiSky: 0xffebd0,
    hemiGround: 0xa68352,
    hemiIntensity: 0.78,
    sunColor: 0xffd999,
    sunIntensity: 1.22,
    sunPosition: Object.freeze([-62, 102, 34]),
    rimColor: 0xffc86b,
    rimIntensity: 0.58,
    rimPosition: Object.freeze([62, 44, -38]),
  }),
  dungeon: Object.freeze({
    id: "dungeon",
    skyZenith: 0x161b33,
    skyHorizon: 0x2b3654,
    skyNadir: 0x181f2e,
    fogColor: 0x2b3654,
    fogNear: 55,
    fogFar: 185,
    hemiSky: 0x8ea6e8,
    hemiGround: 0x3b3556,
    hemiIntensity: 0.72,
    sunColor: 0xc4d8ff,
    sunIntensity: 0.82,
    sunPosition: Object.freeze([-48, 86, 42]),
    rimColor: 0x5ce6e6,
    rimIntensity: 0.92,
    rimPosition: Object.freeze([52, 40, -46]),
  }),
  citadel: Object.freeze({
    id: "citadel",
    skyZenith: 0x24304d,
    skyHorizon: 0x526280,
    skyNadir: 0x323b4c,
    fogColor: 0x526280,
    fogNear: 80,
    fogFar: 275,
    hemiSky: 0xbfd0f2,
    hemiGround: 0x4c485a,
    hemiIntensity: 0.76,
    sunColor: 0xffe0b2,
    sunIntensity: 0.98,
    sunPosition: Object.freeze([-54, 88, 38]),
    rimColor: 0xffc966,
    rimIntensity: 0.85,
    rimPosition: Object.freeze([56, 44, -44]),
  }),
  foundry: Object.freeze({
    id: "foundry",
    skyZenith: 0x161c38,
    skyHorizon: 0x2e3b61,
    skyNadir: 0x1c233a,
    fogColor: 0x2e3b61,
    fogNear: 82,
    fogFar: 280,
    hemiSky: 0x8dd6ff,
    hemiGround: 0x3b3554,
    hemiIntensity: 0.74,
    sunColor: 0xffd6a5,
    sunIntensity: 0.94,
    sunPosition: Object.freeze([-52, 92, 40]),
    rimColor: 0x4ff2d8,
    rimIntensity: 0.9,
    rimPosition: Object.freeze([56, 42, -44]),
  }),
  archipelago: Object.freeze({
    id: "archipelago",
    skyZenith: 0x2482c8,
    skyHorizon: 0xa9e0f2,
    skyNadir: 0x4ea5b8,
    fogColor: 0xa9e0f2,
    fogNear: 100,
    fogFar: 315,
    hemiSky: 0xe8f9ff,
    hemiGround: 0x859978,
    hemiIntensity: 0.82,
    sunColor: 0xffe9be,
    sunIntensity: 1.18,
    sunPosition: Object.freeze([-58, 98, 36]),
    rimColor: 0xffd97d,
    rimIntensity: 0.58,
    rimPosition: Object.freeze([58, 44, -40]),
  }),
});

export function getRealmMood(mapId) {
  if (mapId && typeof mapId === "object") {
    if (typeof mapId.id === "string" && REALM_MOODS[mapId.id]) {
      return { ...REALM_MOODS[mapId.id], ...mapId };
    }
    return { ...REALM_MOODS.village, ...mapId };
  }
  return REALM_MOODS[mapId] || REALM_MOODS.village;
}

function resolveColorRGB(THREE, hex) {
  if (THREE?.Color) {
    const c = new THREE.Color(hex);
    if (Number.isFinite(c.r) && Number.isFinite(c.g) && Number.isFinite(c.b)) {
      return [c.r, c.g, c.b];
    }
  }
  const n = (Number(hex) || 0) >>> 0;
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

function setColorHex(THREE, target, hex) {
  if (!target) return new THREE.Color(hex);
  if (typeof target.setHex === "function") {
    target.setHex(hex);
    return target;
  }
  if (typeof target.set === "function") {
    target.set(hex);
    return target;
  }
  return THREE?.Color ? new THREE.Color(hex) : hex;
}

function paintSkyDomeColors(THREE, posAttr, colorAttr, radius, mood) {
  const resolved = getRealmMood(mood);
  const [zr, zg, zb] = resolveColorRGB(THREE, resolved.skyZenith);
  const [hr, hg, hb] = resolveColorRGB(THREE, resolved.skyHorizon);
  const [nr, ng, nb] = resolveColorRGB(THREE, resolved.skyNadir);

  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 1;
  const arr = colorAttr.array;
  const count = posAttr.count;

  for (let i = 0; i < count; i++) {
    const y = typeof posAttr.getY === "function" ? posAttr.getY(i) : posAttr.array[i * 3 + 1];
    const ny = Math.max(-1, Math.min(1, y / safeRadius));
    let r;
    let g;
    let b;
    if (ny >= 0) {
      const t = Math.pow(ny, 0.65);
      r = hr + (zr - hr) * t;
      g = hg + (zg - hg) * t;
      b = hb + (zb - hb) * t;
    } else {
      const t = Math.pow(-ny, 0.75);
      r = hr + (nr - hr) * t;
      g = hg + (ng - hg) * t;
      b = hb + (nb - hb) * t;
    }
    const idx = i * 3;
    arr[idx] = r;
    arr[idx + 1] = g;
    arr[idx + 2] = b;
  }
  colorAttr.needsUpdate = true;
}

/**
 * Creates a lightweight, single-draw-call vertex-colored sky gradient dome.
 * Compatible with Three.js r118 (SphereBufferGeometry) and r125+ (SphereGeometry).
 */
export function createSkyGradientDome(THREE, mood = REALM_MOODS.village, radius = 620) {
  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 620;
  const SphereCtor = THREE.SphereBufferGeometry || THREE.SphereGeometry;
  let geometry = new SphereCtor(safeRadius, 24, 14);
  if (!geometry.attributes?.position && THREE.BufferGeometry) {
    geometry = new THREE.BufferGeometry().fromGeometry(geometry);
  }

  const posAttr = geometry.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const AttrCtor = THREE.BufferAttribute || THREE.Float32BufferAttribute;
  const colorAttr = new AttrCtor(colors, 3);
  if (typeof geometry.setAttribute === "function") {
    geometry.setAttribute("color", colorAttr);
  } else if (typeof geometry.addAttribute === "function") {
    geometry.addAttribute("color", colorAttr);
  } else {
    geometry.attributes.color = colorAttr;
  }

  const resolvedMood = getRealmMood(mood);
  paintSkyDomeColors(THREE, posAttr, colorAttr, safeRadius, resolvedMood);

  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const dome = new THREE.Mesh(geometry, material);
  dome.name = "sky-gradient-dome";
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  dome.castShadow = false;
  dome.receiveShadow = false;
  dome.userData = dome.userData || {};
  dome.userData.radius = safeRadius;
  dome.userData.mood = resolvedMood;
  dome.userData.updateMood = nextMood => {
    const next = getRealmMood(nextMood);
    paintSkyDomeColors(THREE, posAttr, colorAttr, safeRadius, next);
    dome.userData.mood = next;
    return dome;
  };

  return dome;
}

/**
 * Applies a realm's complete atmospheric mood (background, fog, hemisphere, sun,
 * grazing rim light with zero shadow overhead, and procedural sky gradient dome).
 */
export function applyRealmMood(THREE, scene, mapId, lightRig = {}) {
  const mood = getRealmMood(mapId);

  if (scene) {
    if (scene.background) {
      scene.background = setColorHex(THREE, scene.background, mood.fogColor);
    } else if (THREE?.Color) {
      scene.background = new THREE.Color(mood.fogColor);
    }

    if (scene.fog) {
      if (scene.fog.color) {
        setColorHex(THREE, scene.fog.color, mood.fogColor);
      } else if (THREE?.Color) {
        scene.fog.color = new THREE.Color(mood.fogColor);
      }
      scene.fog.near = mood.fogNear;
      scene.fog.far = mood.fogFar;
    } else if (THREE?.Fog) {
      scene.fog = new THREE.Fog(mood.fogColor, mood.fogNear, mood.fogFar);
    }
  }

  if (lightRig.hemi) {
    if (lightRig.hemi.color) setColorHex(THREE, lightRig.hemi.color, mood.hemiSky);
    if (lightRig.hemi.groundColor) setColorHex(THREE, lightRig.hemi.groundColor, mood.hemiGround);
    lightRig.hemi.intensity = mood.hemiIntensity;
  }

  if (lightRig.sun) {
    if (lightRig.sun.color) setColorHex(THREE, lightRig.sun.color, mood.sunColor);
    lightRig.sun.intensity = mood.sunIntensity;
    if (lightRig.sun.position?.set && Array.isArray(mood.sunPosition)) {
      lightRig.sun.position.set(mood.sunPosition[0], mood.sunPosition[1], mood.sunPosition[2]);
    }
  }

  let rim = lightRig.rim || null;
  if (!rim && THREE?.DirectionalLight) {
    rim = new THREE.DirectionalLight(mood.rimColor, mood.rimIntensity);
    rim.name = "realm-rim-light";
    rim.castShadow = false;
    if (scene?.add) {
      scene.add(rim);
      if (rim.target) scene.add(rim.target);
    }
  }
  if (rim) {
    if (rim.color) setColorHex(THREE, rim.color, mood.rimColor);
    rim.intensity = mood.rimIntensity;
    rim.castShadow = false;
    if (rim.position?.set && Array.isArray(mood.rimPosition)) {
      rim.position.set(mood.rimPosition[0], mood.rimPosition[1], mood.rimPosition[2]);
    }
    lightRig.rim = rim;
  }

  let skyDome = lightRig.skyDome || null;
  if (!skyDome && THREE && (THREE.SphereBufferGeometry || THREE.SphereGeometry)) {
    skyDome = createSkyGradientDome(THREE, mood);
    if (scene?.add) scene.add(skyDome);
  } else if (skyDome?.userData?.updateMood) {
    skyDome.userData.updateMood(mood);
  }
  if (skyDome) {
    lightRig.skyDome = skyDome;
  }
  lightRig.mood = mood;

  return { mood, skyDome, rim };
}
