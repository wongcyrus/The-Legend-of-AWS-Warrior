function setShadowFlags(root) {
  root.traverse?.(node => {
    if (node.isMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });
}

function quatTuple(THREE, eulerX, eulerY, eulerZ) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(eulerX, eulerY, eulerZ, "XYZ"));
  return [q.x, q.y, q.z, q.w];
}

function quatYXZ(THREE, eulerY, eulerX, eulerZ) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(eulerX, eulerY, eulerZ, "YXZ"));
  return [q.x, q.y, q.z, q.w];
}

export function createDaodunCoatTexture(THREE) {
  if (typeof document === "undefined" || !THREE.CanvasTexture) return null;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const frontU = 0.25; // Three.js SphereGeometry places +Z at u = 0.25

  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (edge0, edge1, x) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };

  for (let py = 0; py < size; py++) {
    const v = py / (size - 1); // 0 = top (+Y crown), 1 = bottom (-Y belly)
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);
      let du = Math.abs(u - frontU);
      if (du > 0.5) du = 1 - du;

      // Baked golden-bread top coat fading smoothly into creamy lower face & belly
      const crownShade = smooth(0.0, 0.36, v);
      const topR = lerp(196, 224, crownShade);
      const topG = lerp(118, 158, crownShade);
      const topB = lerp(52, 82, crownShade);

      // Front face cream mask dips lower on sides and rises gently toward snout center
      const faceMaskWidth = smooth(0.24, 0.0, du);
      const creamBoundary = 0.56 - 0.11 * faceMaskWidth;
      const creamBlend = smooth(creamBoundary - 0.09, creamBoundary + 0.09, v);

      let r = lerp(topR, 245, creamBlend);
      let g = lerp(topG, 232, creamBlend);
      let b = lerp(topB, 206, creamBlend);

      // Subtle warm brow contour above eyes on front (+Z)
      const browDist = Math.hypot((du - 0.068) / 0.048, (v - 0.36) / 0.055);
      if (browDist < 1) {
        const w = (1 - browDist) * (1 - browDist) * 0.28;
        r = lerp(r, 240, w);
        g = lerp(g, 212, w);
        b = lerp(b, 174, w);
      }

      // Soft rosy-russet cheek blush smudges below eyes matching meme look
      const blushDist = Math.hypot((du - 0.11) / 0.075, (v - 0.54) / 0.11);
      if (blushDist < 1) {
        const w = (1 - blushDist) * (1 - blushDist) * 0.45;
        r = lerp(r, 178, w);
        g = lerp(g, 96, w);
        b = lerp(b, 70, w);
      }

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  texture.needsUpdate = true;
  return texture;
}

export function buildChefKnife(THREE) {
  const knife = new THREE.Group();
  knife.name = "DaodunChefKnife";

  const handleMat = new THREE.MeshStandardMaterial({ color: 0x201c1a, roughness: 0.65, metalness: 0.08 });
  const rivetMat = new THREE.MeshStandardMaterial({ color: 0xd9e1e8, roughness: 0.25, metalness: 0.85 });
  const bolsterMat = new THREE.MeshStandardMaterial({ color: 0xb9c3cc, roughness: 0.28, metalness: 0.88 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xe6edf4, roughness: 0.18, metalness: 0.82 });

  // Black ergonomic handle centered so fist grips around y = 0
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.88, 0.28), handleMat);
  handle.position.set(0, -0.05, 0);
  knife.add(handle);

  const pommel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.32), handleMat);
  pommel.position.set(0, -0.49, 0.02);
  knife.add(pommel);

  // Three metallic handle rivets on both flat sides
  for (const ry of [-0.26, -0.04, 0.18]) {
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.20, 10), rivetMat);
    rivet.rotation.z = Math.PI / 2;
    rivet.position.set(0, ry, 0);
    knife.add(rivet);
  }

  // Steel bolster collar separating handle from wide chef blade
  const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.12, 0.42), bolsterMat);
  bolster.position.set(0, 0.42, 0.07);
  knife.add(bolster);

  // Wide curved-belly stainless chef's knife blade extruded in YZ, rotated so flat faces +/-X
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.14, 0.46);
  bladeShape.lineTo(-0.14, 2.55);
  bladeShape.quadraticCurveTo(0.08, 2.38, 0.28, 1.98);
  bladeShape.quadraticCurveTo(0.56, 1.38, 0.54, 0.46);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.014,
    bevelThickness: 0.016,
  });
  bladeGeo.translate(0, 0, -0.03);
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.rotation.y = -Math.PI / 2;
  knife.add(blade);

  setShadowFlags(knife);
  return knife;
}

function buildSculptedLoafGeometry(THREE) {
  const SphereCtor = THREE.SphereBufferGeometry || THREE.SphereGeometry;
  let geo = new SphereCtor(1, 36, 28);
  if (!geo.attributes?.position && THREE.BufferGeometry) {
    geo = new THREE.BufferGeometry().fromGeometry(geo);
  }
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Chubby baked-bread Shiba loaf proportions facing +Z
    x *= 1.66;
    y *= 1.18;
    z *= 1.72;

    // Softly flatten underside like a cozy frog-loaf sitting low
    if (y < -0.45) {
      y = -0.45 + (y + 0.45) * 0.56;
    }

    // Fuller plump cheeks / belly near lower equator
    if (y > -0.75 && y < 0.25) {
      const bellyBoost = 1 + 0.12 * Math.cos(((y + 0.25) / 0.5) * (Math.PI / 2));
      x *= bellyBoost;
    }

    // Subtle forward face / muzzle volume at +Z
    if (z > 0.25) {
      const zNorm = Math.min(1, (z - 0.25) / 1.47);
      const yMask = Math.exp(-Math.pow((y + 0.12) / 0.65, 2));
      z += 0.16 * zNorm * yMask;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildFrogFoot(THREE, sideSign, tanMat, clawMat) {
  const pivot = new THREE.Group();
  const pad = new THREE.Mesh(new THREE.SphereGeometry(0.30, 14, 10), tanMat);
  pad.scale.set(1.25, 0.34, 1.35);
  pivot.add(pad);

  for (const [angle, len] of [[-0.45, 0.42], [0, 0.48], [0.45, 0.40]]) {
    const toePivot = new THREE.Group();
    toePivot.rotation.y = angle + sideSign * 0.18;
    const toe = new THREE.Mesh(new THREE.ConeGeometry(0.09, len, 8), clawMat);
    toe.rotation.x = Math.PI / 2;
    toe.scale.set(1, 1, 0.45);
    toe.position.set(0, -0.02, 0.28 + len * 0.4);
    toePivot.add(toe);
    pivot.add(toePivot);
  }
  return pivot;
}

function buildArmWithFist(THREE, sideSign, tanMat, creamMat, handName) {
  const armPivot = new THREE.Group();
  const limb = new THREE.Mesh(new THREE.SphereGeometry(0.30, 14, 12), tanMat);
  limb.scale.set(1.95, 0.72, 0.74);
  limb.position.set(sideSign * 0.40, 0, 0);
  armPivot.add(limb);

  const fistGroup = new THREE.Group();
  fistGroup.position.set(sideSign * 0.82, 0, 0.02);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), creamMat);
  palm.scale.set(1.05, 0.96, 1.0);
  fistGroup.add(palm);

  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), creamMat);
    finger.scale.set(1.15, 0.82, 1.05);
    finger.position.set(sideSign * 0.08, -0.10 + i * 0.068, 0.18);
    fistGroup.add(finger);
  }
  armPivot.add(fistGroup);

  const handBone = new THREE.Bone();
  handBone.name = handName;
  handBone.position.set(sideSign * 0.86, 0, 0.04);
  armPivot.add(handBone);

  return armPivot;
}

function buildRoundedEar(THREE, sideSign, tanMat, innerMat) {
  const ear = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), tanMat);
  outer.scale.set(1.08, 0.85, 0.52);
  ear.add(outer);

  const inner = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 10), innerMat);
  inner.scale.set(0.92, 0.72, 0.42);
  inner.position.set(0, -0.02, 0.09);
  ear.add(inner);

  ear.position.set(sideSign * 0.94, 0.90, 0.58);
  ear.rotation.set(0.28, sideSign * -0.42, sideSign * -0.46);
  return ear;
}

function buildDaodunClips(THREE) {
  const idle = new THREE.AnimationClip("Idle", 2.0, [
    new THREE.VectorKeyframeTrack("Body.position", [0, 1.0, 2.0], [0, 1.24, 0, 0, 1.32, 0, 0, 1.24, 0]),
    new THREE.VectorKeyframeTrack("Body.scale", [0, 1.0, 2.0], [1, 1, 1, 1.03, 0.96, 1.03, 1, 1, 1]),
    new THREE.QuaternionKeyframeTrack(
      "RightArm.quaternion",
      [0, 1.0, 2.0],
      [...quatTuple(THREE, 0, 0, -0.05), ...quatTuple(THREE, 0.08, 0, 0.06), ...quatTuple(THREE, 0, 0, -0.05)],
    ),
    new THREE.QuaternionKeyframeTrack(
      "LeftArm.quaternion",
      [0, 1.0, 2.0],
      [...quatTuple(THREE, 0, 0, 0.05), ...quatTuple(THREE, 0.08, 0, -0.06), ...quatTuple(THREE, 0, 0, 0.05)],
    ),
    new THREE.QuaternionKeyframeTrack(
      "Tail.quaternion",
      [0, 0.5, 1.0, 1.5, 2.0],
      [
        ...quatTuple(THREE, 0, -0.18, 0),
        ...quatTuple(THREE, 0, 0.18, 0),
        ...quatTuple(THREE, 0, -0.18, 0),
        ...quatTuple(THREE, 0, 0.18, 0),
        ...quatTuple(THREE, 0, -0.18, 0),
      ],
    ),
  ]);

  const walk = new THREE.AnimationClip("Walk", 0.7, [
    new THREE.VectorKeyframeTrack("Body.position", [0, 0.175, 0.35, 0.525, 0.7], [0, 1.24, 0, 0, 1.54, 0.04, 0, 1.24, 0, 0, 1.54, 0.04, 0, 1.24, 0]),
    new THREE.QuaternionKeyframeTrack(
      "Body.quaternion",
      [0, 0.175, 0.35, 0.525, 0.7],
      [
        ...quatTuple(THREE, 0.05, 0, 0.08),
        ...quatTuple(THREE, 0.10, 0, 0),
        ...quatTuple(THREE, 0.05, 0, -0.08),
        ...quatTuple(THREE, 0.10, 0, 0),
        ...quatTuple(THREE, 0.05, 0, 0.08),
      ],
    ),
    new THREE.VectorKeyframeTrack("RightFoot.position", [0, 0.175, 0.35, 0.7], [-1.06, 0.12, 0.86, -1.06, 0.34, 1.08, -1.06, 0.12, 0.86, -1.06, 0.12, 0.86]),
    new THREE.VectorKeyframeTrack("LeftFoot.position", [0, 0.35, 0.525, 0.7], [1.06, 0.12, 0.86, 1.06, 0.12, 0.86, 1.06, 0.34, 1.08, 1.06, 0.12, 0.86]),
  ]);

  const run = new THREE.AnimationClip("Run", 0.44, [
    new THREE.VectorKeyframeTrack("Body.position", [0, 0.22, 0.44], [0, 1.24, 0, 0, 1.72, 0.08, 0, 1.24, 0]),
    new THREE.QuaternionKeyframeTrack(
      "Body.quaternion",
      [0, 0.22, 0.44],
      [...quatTuple(THREE, 0.16, 0, 0), ...quatTuple(THREE, 0.24, 0, 0), ...quatTuple(THREE, 0.16, 0, 0)],
    ),
    new THREE.QuaternionKeyframeTrack(
      "RightArm.quaternion",
      [0, 0.22, 0.44],
      [...quatTuple(THREE, -0.25, 0, -0.22), ...quatTuple(THREE, 0.30, 0, 0.18), ...quatTuple(THREE, -0.25, 0, -0.22)],
    ),
    new THREE.QuaternionKeyframeTrack(
      "LeftArm.quaternion",
      [0, 0.22, 0.44],
      [...quatTuple(THREE, 0.25, 0, 0.22), ...quatTuple(THREE, -0.20, 0, -0.15), ...quatTuple(THREE, 0.25, 0, 0.22)],
    ),
    new THREE.VectorKeyframeTrack("RightFoot.position", [0, 0.22, 0.44], [-1.06, 0.12, 0.86, -1.06, 0.38, 1.15, -1.06, 0.12, 0.86]),
    new THREE.VectorKeyframeTrack("LeftFoot.position", [0, 0.22, 0.44], [1.06, 0.12, 0.86, 1.06, 0.38, 1.15, 1.06, 0.12, 0.86]),
  ]);

  const attack = new THREE.AnimationClip("Attack", 1.0, [
    new THREE.VectorKeyframeTrack("Body.position", [0, 0.24, 0.48, 0.72, 1.0], [
      0, 1.24, 0,
      0, 1.40, -0.22,
      0, 1.54, 0.64,
      0, 1.44, 0.50,
      0, 1.24, 0,
    ]),
    new THREE.QuaternionKeyframeTrack(
      "Body.quaternion",
      [0, 0.24, 0.48, 0.72, 1.0],
      [
        ...quatYXZ(THREE, 0, 0, 0),
        ...quatYXZ(THREE, -0.46, -0.10, 0),
        ...quatYXZ(THREE, 0.42, 0.08, 0),
        ...quatYXZ(THREE, 0.36, 0.06, 0),
        ...quatYXZ(THREE, 0, 0, 0),
      ],
    ),
    new THREE.QuaternionKeyframeTrack(
      "RightArm.quaternion",
      [0, 0.24, 0.44, 0.62, 0.76, 1.0],
      [
        ...quatYXZ(THREE, 0, 0, 0),
        ...quatYXZ(THREE, -0.42, -0.24, 0.12),
        ...quatYXZ(THREE, 0.18, 1.32, -0.06),
        ...quatYXZ(THREE, 0.76, 1.26, -0.18),
        ...quatYXZ(THREE, 0.64, 1.05, -0.14),
        ...quatYXZ(THREE, 0, 0, 0),
      ],
    ),
    new THREE.QuaternionKeyframeTrack(
      "LeftArm.quaternion",
      [0, 0.24, 0.56, 1.0],
      [
        ...quatYXZ(THREE, 0, 0, 0),
        ...quatYXZ(THREE, -0.32, 0.08, 0.08),
        ...quatYXZ(THREE, 0.42, 0.06, -0.12),
        ...quatYXZ(THREE, 0, 0, 0),
      ],
    ),
  ]);

  const death = new THREE.AnimationClip("Death", 0.85, [
    new THREE.VectorKeyframeTrack("Body.position", [0, 0.25, 0.85], [0, 1.24, 0, 0, 1.75, -0.25, 0, 1.15, -0.35]),
    new THREE.QuaternionKeyframeTrack(
      "Body.quaternion",
      [0, 0.25, 0.85],
      [...quatTuple(THREE, 0, 0, 0), ...quatTuple(THREE, -0.9, 0, 0), ...quatTuple(THREE, -2.9, 0, 0.12)],
    ),
    new THREE.VectorKeyframeTrack("RightFoot.position", [0, 0.45, 0.85], [-1.06, 0.12, 0.86, -1.06, 0.65, 0.6, -1.06, 0.72, 0.45]),
    new THREE.VectorKeyframeTrack("LeftFoot.position", [0, 0.45, 0.85], [1.06, 0.12, 0.86, 1.06, 0.65, 0.6, 1.06, 0.72, 0.45]),
  ]);

  return [idle, walk, run, attack, death];
}

export function buildDaodunHero(THREE) {
  const model = new THREE.Group();
  model.name = "DaodunHero";

  const coatTex = createDaodunCoatTexture(THREE);
  const loafMat = new THREE.MeshStandardMaterial({
    color: coatTex ? 0xffffff : 0xd9984c,
    map: coatTex || null,
    roughness: 0.78,
    metalness: 0.04,
  });
  const tanMat = new THREE.MeshStandardMaterial({ color: 0xcf893f, roughness: 0.76, metalness: 0.04 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf4e6cc, roughness: 0.82, metalness: 0.02 });
  const earInnerMat = new THREE.MeshStandardMaterial({ color: 0x4b301f, roughness: 0.88 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x191412, roughness: 0.22, metalness: 0.05 });
  const whiteEyeMat = new THREE.MeshStandardMaterial({ color: 0xfefcf8, roughness: 0.25 });
  const clawMat = new THREE.MeshStandardMaterial({ color: 0xdab284, roughness: 0.7 });

  const body = new THREE.Group();
  body.name = "Body";
  body.position.set(0, 1.24, 0);
  model.add(body);

  // Main chubby oval bread-loaf Shiba body
  const loaf = new THREE.Mesh(buildSculptedLoafGeometry(THREE), loafMat);
  body.add(loaf);

  // Soft back frog haunches flanking lower rear
  for (const side of [-1, 1]) {
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), tanMat);
    haunch.scale.set(1.05, 0.72, 1.15);
    haunch.position.set(side * 1.16, -0.45, -0.48);
    body.add(haunch);
  }

  // Plump cream muzzle & cheek cushions proud on front (+Z)
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.52, 18, 14), creamMat);
  snout.scale.set(1.24, 0.74, 0.94);
  snout.position.set(0, -0.22, 1.62);
  body.add(snout);

  for (const side of [-1, 1]) {
    const jowl = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), creamMat);
    jowl.scale.set(1.16, 0.84, 0.90);
    jowl.position.set(side * 0.36, -0.28, 1.50);
    body.add(jowl);
  }

  // Glossy black rounded dog nose at tip of snout
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), darkMat);
  nose.scale.set(1.26, 0.86, 0.88);
  nose.position.set(0, -0.09, 2.08);
  body.add(nose);

  // Subtle Doge smirk curves under snout
  for (const side of [-1, 1]) {
    const smirk = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.030, 8, 12, Math.PI * 0.72), darkMat);
    smirk.position.set(side * 0.15, -0.29, 1.95);
    smirk.rotation.set(Math.PI * 0.85, side * 0.25, side * 0.32);
    body.add(smirk);
  }

  // Expressive glossy Doge eyes placed cleanly outside the sculpted loaf surface
  for (const side of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.48, 0.20, 1.73);
    eyeGroup.rotation.set(-0.14, side * 0.26, 0);

    const rim = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), earInnerMat);
    rim.scale.set(1.10, 1.02, 0.56);
    eyeGroup.add(rim);

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), whiteEyeMat);
    sclera.scale.set(1.06, 0.98, 0.54);
    sclera.position.set(side * 0.02, 0, 0.045);
    eyeGroup.add(sclera);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.172, 12, 10), darkMat);
    pupil.scale.set(0.95, 1.0, 0.58);
    pupil.position.set(-side * 0.032, 0.005, 0.068);
    eyeGroup.add(pupil);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.050, 8, 8), whiteEyeMat);
    glint.position.set(0.042, 0.062, 0.145);
    eyeGroup.add(glint);

    body.add(eyeGroup);
  }

  // Low-set rounded Shiba ears tucked onto top-side of loaf
  body.add(buildRoundedEar(THREE, -1, tanMat, earInnerMat));
  body.add(buildRoundedEar(THREE, 1, tanMat, earInnerMat));

  // Cute curled Shiba tail at rear (-Z)
  const tailPivot = new THREE.Group();
  tailPivot.name = "Tail";
  tailPivot.position.set(0, 0.34, -1.56);
  const tailCurl = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.12, 10, 16, Math.PI * 1.45), tanMat);
  tailCurl.rotation.set(0.35, Math.PI / 2, 0);
  tailCurl.position.set(0, 0.18, -0.10);
  tailPivot.add(tailCurl);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), creamMat);
  tailTip.position.set(0, 0.36, -0.02);
  tailPivot.add(tailTip);
  body.add(tailPivot);

  // Stubby horizontal arms with RightHand (-X, Knife) & LeftHand (+X, Shield) Bones
  const rightArm = buildArmWithFist(THREE, -1, tanMat, creamMat, "RightHand");
  rightArm.name = "RightArm";
  rightArm.position.set(-1.46, -0.06, 0.22);
  body.add(rightArm);

  const leftArm = buildArmWithFist(THREE, 1, tanMat, creamMat, "LeftHand");
  leftArm.name = "LeftArm";
  leftArm.position.set(1.46, -0.06, 0.22);
  body.add(leftArm);

  // Webbed 3-toed frog feet planted at bottom corners of loaf
  const rightFoot = buildFrogFoot(THREE, -1, tanMat, clawMat);
  rightFoot.name = "RightFoot";
  rightFoot.position.set(-1.06, 0.12, 0.86);
  model.add(rightFoot);

  const leftFoot = buildFrogFoot(THREE, 1, tanMat, clawMat);
  leftFoot.name = "LeftFoot";
  leftFoot.position.set(1.06, 0.12, 0.86);
  model.add(leftFoot);

  setShadowFlags(model);
  return { model, clips: buildDaodunClips(THREE) };
}
