import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import { MAPS } from "../v2/maps.js";
import { REALM_MOODS, getRealmMood, createSkyGradientDome, applyRealmMood } from "../v2/mood.js";
import {
  NpcSpeechBubbles,
  NpcBubbleManager,
  resolveLabelOverlap,
  DEFAULT_OVERLAP_OPTIONS,
} from "../v2/npc-bubbles.js";

const EXPECTED_REALMS = [
  "village",
  "mountains",
  "desert",
  "dungeon",
  "citadel",
  "foundry",
  "archipelago",
];

function isValidHexColor(value) {
  return Number.isInteger(value) && value >= 0x000000 && value <= 0xffffff;
}

function approxEqual(a, b, eps = 0.02) {
  return Math.abs(a - b) <= eps;
}

test("REALM_MOODS defines complete, valid lighting & sky palettes for all 7 realms", () => {
  assert.deepEqual(Object.keys(REALM_MOODS).sort(), [...EXPECTED_REALMS].sort());
  for (const id of Object.keys(MAPS)) {
    assert.ok(Object.hasOwn(REALM_MOODS, id), `Missing REALM_MOODS entry for map "${id}"`);
  }

  for (const id of EXPECTED_REALMS) {
    const mood = REALM_MOODS[id];
    assert.equal(mood.id, id);

    for (const key of [
      "skyZenith",
      "skyHorizon",
      "skyNadir",
      "fogColor",
      "hemiSky",
      "hemiGround",
      "sunColor",
      "rimColor",
    ]) {
      assert.ok(isValidHexColor(mood[key]), `${id}.${key} must be a valid 24-bit hex color`);
    }

    // Horizon fog seamless match
    assert.equal(mood.fogColor, mood.skyHorizon, `${id}.fogColor must match skyHorizon`);
    assert.ok(Number.isFinite(mood.fogNear) && mood.fogNear > 0, `${id}.fogNear invalid`);
    assert.ok(Number.isFinite(mood.fogFar) && mood.fogFar > mood.fogNear, `${id}.fogFar must exceed fogNear`);

    // Finite positive light intensities
    for (const key of ["hemiIntensity", "sunIntensity", "rimIntensity"]) {
      assert.ok(Number.isFinite(mood[key]) && mood[key] > 0, `${id}.${key} must be positive finite`);
    }

    // Valid 3D vectors and grazing backlight opposite the sun in XZ
    for (const key of ["sunPosition", "rimPosition"]) {
      assert.ok(Array.isArray(mood[key]) && mood[key].length === 3, `${id}.${key} must be [x,y,z]`);
      for (const coord of mood[key]) {
        assert.ok(Number.isFinite(coord), `${id}.${key} coordinate must be finite`);
      }
      assert.ok(mood[key][1] > 0, `${id}.${key} elevation Y must be positive`);
    }
    const xzDot = mood.sunPosition[0] * mood.rimPosition[0] + mood.sunPosition[2] * mood.rimPosition[2];
    assert.ok(xzDot < 0, `${id} rimPosition should backlight opposite sunPosition (xzDot=${xzDot})`);
  }

  // Atmospheric realms have prominent silhouette rim lighting
  for (const darkId of ["dungeon", "citadel", "foundry"]) {
    assert.ok(REALM_MOODS[darkId].rimIntensity >= 0.8, `${darkId} should have strong rimIntensity`);
  }

  // Fallback to village for unknown map IDs
  assert.equal(getRealmMood("unknown-realm"), REALM_MOODS.village);
  assert.equal(getRealmMood(null), REALM_MOODS.village);
});

test("createSkyGradientDome builds Three.js r118 vertex-colored dome and updates in-place with zero reallocation", () => {
  const dome = createSkyGradientDome(THREE, REALM_MOODS.village, 620);
  assert.ok(dome.isMesh);
  assert.equal(dome.material.vertexColors, true);
  assert.equal(dome.material.side, THREE.BackSide);
  assert.equal(dome.material.depthWrite, false);
  assert.equal(dome.material.fog, false);
  assert.equal(dome.frustumCulled, false);
  assert.equal(dome.castShadow, false);
  assert.equal(dome.receiveShadow, false);

  const posAttr = dome.geometry.attributes.position;
  const colorAttr = dome.geometry.attributes.color;
  assert.ok(posAttr && posAttr.count > 100);
  assert.ok(colorAttr && colorAttr.count === posAttr.count);

  const findVertexByY = predicate => {
    for (let i = 0; i < posAttr.count; i++) {
      if (predicate(posAttr.getY(i))) return i;
    }
    return -1;
  };

  const zenithIdx = findVertexByY(y => y > 619);
  const horizonIdx = findVertexByY(y => Math.abs(y) < 1);
  const nadirIdx = findVertexByY(y => y < -619);
  assert.ok(zenithIdx >= 0 && horizonIdx >= 0 && nadirIdx >= 0);

  const expectedZenith = new THREE.Color(REALM_MOODS.village.skyZenith);
  const expectedHorizon = new THREE.Color(REALM_MOODS.village.skyHorizon);
  const expectedNadir = new THREE.Color(REALM_MOODS.village.skyNadir);

  assert.ok(approxEqual(colorAttr.getX(zenithIdx), expectedZenith.r));
  assert.ok(approxEqual(colorAttr.getY(zenithIdx), expectedZenith.g));
  assert.ok(approxEqual(colorAttr.getZ(zenithIdx), expectedZenith.b));

  assert.ok(approxEqual(colorAttr.getX(horizonIdx), expectedHorizon.r));
  assert.ok(approxEqual(colorAttr.getY(horizonIdx), expectedHorizon.g));
  assert.ok(approxEqual(colorAttr.getZ(horizonIdx), expectedHorizon.b));

  assert.ok(approxEqual(colorAttr.getX(nadirIdx), expectedNadir.r));
  assert.ok(approxEqual(colorAttr.getY(nadirIdx), expectedNadir.g));
  assert.ok(approxEqual(colorAttr.getZ(nadirIdx), expectedNadir.b));

  // In-place updateMood reuses the exact same geometry, attribute, and typed array
  const originalGeo = dome.geometry;
  const originalColorAttr = dome.geometry.attributes.color;
  const originalArray = originalColorAttr.array;

  dome.userData.updateMood(REALM_MOODS.dungeon);
  assert.equal(dome.geometry, originalGeo);
  assert.equal(dome.geometry.attributes.color, originalColorAttr);
  assert.equal(dome.geometry.attributes.color.array, originalArray);
  assert.equal(dome.userData.mood.id, "dungeon");

  const dungeonZenith = new THREE.Color(REALM_MOODS.dungeon.skyZenith);
  const dungeonHorizon = new THREE.Color(REALM_MOODS.dungeon.skyHorizon);
  assert.ok(approxEqual(colorAttr.getX(zenithIdx), dungeonZenith.r));
  assert.ok(approxEqual(colorAttr.getY(zenithIdx), dungeonZenith.g));
  assert.ok(approxEqual(colorAttr.getZ(zenithIdx), dungeonZenith.b));
  assert.ok(approxEqual(colorAttr.getX(horizonIdx), dungeonHorizon.r));
  assert.ok(approxEqual(colorAttr.getY(horizonIdx), dungeonHorizon.g));
  assert.ok(approxEqual(colorAttr.getZ(horizonIdx), dungeonHorizon.b));
});

test("applyRealmMood configures background, fog, hemi, sun, non-shadow rim light, and reusable skyDome", () => {
  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0.5);
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.castShadow = true;
  scene.add(hemi, sun, sun.target);

  const rig = { hemi, sun };
  const first = applyRealmMood(THREE, scene, "foundry", rig);

  assert.equal(first.mood.id, "foundry");
  assert.equal(scene.background.getHex(), REALM_MOODS.foundry.fogColor);
  assert.equal(scene.fog.color.getHex(), REALM_MOODS.foundry.skyHorizon);
  assert.equal(scene.fog.near, REALM_MOODS.foundry.fogNear);
  assert.equal(scene.fog.far, REALM_MOODS.foundry.fogFar);

  assert.equal(hemi.color.getHex(), REALM_MOODS.foundry.hemiSky);
  assert.equal(hemi.groundColor.getHex(), REALM_MOODS.foundry.hemiGround);
  assert.equal(hemi.intensity, REALM_MOODS.foundry.hemiIntensity);

  assert.equal(sun.color.getHex(), REALM_MOODS.foundry.sunColor);
  assert.equal(sun.intensity, REALM_MOODS.foundry.sunIntensity);
  assert.deepEqual(sun.position.toArray(), [...REALM_MOODS.foundry.sunPosition]);

  assert.ok(first.rim && first.rim.isDirectionalLight);
  assert.equal(first.rim.castShadow, false);
  assert.equal(first.rim.color.getHex(), REALM_MOODS.foundry.rimColor);
  assert.equal(first.rim.intensity, REALM_MOODS.foundry.rimIntensity);
  assert.deepEqual(first.rim.position.toArray(), [...REALM_MOODS.foundry.rimPosition]);

  assert.ok(first.skyDome && first.skyDome.isMesh);
  assert.equal(rig.rim, first.rim);
  assert.equal(rig.skyDome, first.skyDome);
  const childCountAfterFirst = scene.children.length;

  // Switching realms updates existing rim & skyDome in-place with zero extra scene nodes
  const second = applyRealmMood(THREE, scene, "archipelago", rig);
  assert.equal(second.mood.id, "archipelago");
  assert.equal(second.rim, first.rim);
  assert.equal(second.skyDome, first.skyDome);
  assert.equal(scene.children.length, childCountAfterFirst);
  assert.equal(scene.background.getHex(), REALM_MOODS.archipelago.skyHorizon);
  assert.equal(scene.fog.color.getHex(), REALM_MOODS.archipelago.skyHorizon);
  assert.equal(second.rim.castShadow, false);
  assert.equal(second.rim.color.getHex(), REALM_MOODS.archipelago.rimColor);
  assert.equal(second.skyDome.userData.mood.id, "archipelago");

  // Unknown realm ID falls back cleanly to village
  const fallback = applyRealmMood(THREE, scene, "nonexistent", rig);
  assert.equal(fallback.mood.id, "village");
  assert.equal(scene.fog.color.getHex(), REALM_MOODS.village.skyHorizon);
});

test("resolveLabelOverlap preserves non-overlapping labels and keeps input immutable", () => {
  const input = [
    { id: "a", x: 200, y: 260, width: 140, height: 36 },
    { id: "b", x: 520, y: 260, width: 140, height: 36 },
    { id: "c", x: 200, y: 420, width: 140, height: 36 },
  ];
  const snapshot = JSON.stringify(input);
  const out = resolveLabelOverlap(input, { viewportHeight: 720 });

  assert.equal(JSON.stringify(input), snapshot, "input must not be mutated");
  assert.equal(out.length, 3);
  for (let i = 0; i < input.length; i++) {
    assert.equal(out[i].id, input[i].id);
    assert.equal(out[i].x, input[i].x);
    assert.equal(out[i].y, input[i].y);
    assert.equal(out[i].shifted, false);
    assert.equal(out[i].occludedByHero, false);
    assert.equal(out[i].opacity, 1);
  }
  assert.deepEqual(resolveLabelOverlap([]), []);
  assert.deepEqual(resolveLabelOverlap(null), []);
});

test("resolveLabelOverlap stacks overlapping labels upward without collisions and respects viewport margins", () => {
  const gap = 8;
  const items = [
    { id: "top", x: 400, y: 310, width: 160, height: 40 },
    { id: "mid", x: 420, y: 320, width: 160, height: 40 },
    { id: "bot", x: 410, y: 330, width: 160, height: 40 },
  ];
  const out = resolveLabelOverlap(items, { viewportHeight: 720, gap, topMargin: 64, bottomMargin: 96 });
  const byId = Object.fromEntries(out.map(item => [item.id, item]));

  // Bottom-most stays anchored at 330; mid and top stack upward cleanly with >= gap separation
  assert.equal(byId.bot.y, 330);
  assert.equal(byId.mid.y, 330 - 40 - gap);
  assert.equal(byId.top.y, 330 - 40 - gap - 40 - gap);

  // Pairwise non-overlap check
  const sorted = [...out].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    const upper = sorted[i - 1];
    const lower = sorted[i];
    assert.ok(upper.y <= lower.y - lower.height - gap + 1e-6, "stacked labels must not collide");
    assert.ok(upper.y - upper.height >= 64, "top edge must stay >= topMargin");
  }

  // Pushing near top margin never crosses topMargin
  const highStack = [
    { id: "h1", x: 300, y: 120, width: 140, height: 40 },
    { id: "h2", x: 300, y: 118, width: 140, height: 40 },
    { id: "h3", x: 300, y: 115, width: 140, height: 40 },
  ];
  const clamped = resolveLabelOverlap(highStack, { viewportHeight: 720, topMargin: 64, bottomMargin: 96 });
  for (const item of clamped) {
    assert.ok(item.y - item.height >= 64, `label ${item.id} crossed topMargin (top=${item.y - item.height})`);
  }

  // Bottom margin clamping keeps labels above bottom controls
  const low = resolveLabelOverlap([{ id: "low", x: 300, y: 710, width: 120, height: 32 }], {
    viewportHeight: 720,
    bottomMargin: 96,
  });
  assert.equal(low[0].y, 720 - 96);

  // Priority keeps higher-priority label anchored even if slightly higher on screen
  const prioritized = resolveLabelOverlap(
    [
      { id: "boss", x: 500, y: 290, width: 180, height: 36, priority: 10 },
      { id: "minion", x: 505, y: 300, width: 140, height: 36, priority: 1 },
    ],
    { viewportHeight: 720, gap: 8 },
  );
  const pById = Object.fromEntries(prioritized.map(i => [i.id, i]));
  assert.equal(pById.boss.y, 290);
  assert.equal(pById.minion.y, 290 - 36 - 8);
});

test("resolveLabelOverlap flags occludedByHero with 0.32 opacity when overlapping heroBox", () => {
  const heroBox = { x: 640, y: 360, halfW: 50, halfH: 70 };
  const items = [
    { id: "npc-behind-hero", x: 650, y: 340, width: 180, height: 40 },
    { id: "npc-clear", x: 240, y: 240, width: 180, height: 40 },
    { id: "hero-self", x: 640, y: 330, width: 120, height: 30, isHero: true },
    { id: "hero-optout", x: 640, y: 350, width: 120, height: 30, isOccludingHero: false },
  ];
  const out = resolveLabelOverlap(items, { viewportHeight: 720, heroBox });
  const byId = Object.fromEntries(out.map(i => [i.id, i]));

  assert.equal(byId["npc-behind-hero"].occludedByHero, true);
  assert.equal(byId["npc-behind-hero"].opacity, DEFAULT_OVERLAP_OPTIONS.occludedOpacity);
  assert.equal(byId["npc-clear"].occludedByHero, false);
  assert.equal(byId["npc-clear"].opacity, 1);
  assert.equal(byId["hero-self"].occludedByHero, false);
  assert.equal(byId["hero-self"].opacity, 1);
  assert.equal(byId["hero-optout"].occludedByHero, false);
  assert.equal(byId["hero-optout"].opacity, 1);
});

test("NpcSpeechBubbles integrates resolveLabelOverlap for hero occlusion and extraLabels dodging", () => {
  assert.equal(NpcBubbleManager, NpcSpeechBubbles);

  const prevDoc = globalThis.document;
  const created = [];
  const container = {
    appendChild(el) {
      created.push(el);
      el.removed = false;
    },
  };
  globalThis.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: "",
        textContent: "",
        hidden: false,
        offsetWidth: 180,
        offsetHeight: 40,
        style: {},
        removed: false,
        remove() {
          this.removed = true;
        },
      };
    },
  };

  try {
    const bubbles = new NpcSpeechBubbles(container);
    const guide = {
      Active: true,
      _position: { x: 10, y: 0, z: 3 },
      guideInfo: { mapId: "village", name: "Village keeper" },
    };

    bubbles.showForGuide(guide, "Welcome to Cloudlands Village!", { duration: 4.0 });
    const el = created[0];

    // Overlapping heroScreenBox dims bubble to 0.32 and adds is-hero-occluded class
    bubbles.update(0.1, {
      guides: [guide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 640, y: 340, z: 0.2 }),
      heroScreenBox: { x: 640, y: 360, halfW: 50, halfH: 70 },
    });
    assert.equal(el.style.opacity, "0.32");
    assert.match(el.className, /\bis-hero-occluded\b/);

    // Moving hero away restores full opacity and removes is-hero-occluded
    bubbles.update(0.1, {
      guides: [guide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 640, y: 340, z: 0.2 }),
      heroScreenBox: { x: 200, y: 360, halfW: 50, halfH: 70 },
    });
    assert.equal(el.style.opacity, "1");
    assert.doesNotMatch(el.className, /\bis-hero-occluded\b/);

    // Overlapping an existing enemy nameplate pushes the NPC bubble upward cleanly
    bubbles.update(0.1, {
      guides: [guide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 640, y: 340, z: 0.2 }),
      extraLabels: [{ id: "enemy-hp", x: 640, y: 340, width: 160, height: 32 }],
    });
    assert.equal(el.style.transform, "translate(640px, 300px) translate(-50%, -100%)");
  } finally {
    globalThis.document = prevDoc;
  }
});
