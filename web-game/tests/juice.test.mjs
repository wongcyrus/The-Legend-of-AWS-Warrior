import assert from "node:assert/strict";
import test from "node:test";
import {
  CombatJuice,
  LandingDustPool,
  AdaptiveResolution,
  HITSTOP_PRESETS,
  COMBO_POLARITIES,
} from "../v2/juice.js";
import { CombatFeedback, showHitConfirm, HIT_CONFIRM_TYPES } from "../v2/feedback.js";

function createMockThree() {
  const counts = { ringGeo: 0, sphereGeo: 0, material: 0, mesh: 0, group: 0 };
  class Geo {
    constructor(kind, ...args) {
      this.kind = kind;
      this.args = args;
      this.disposed = false;
      counts[kind]++;
    }
    dispose() { this.disposed = true; }
  }
  class MeshBasicMaterial {
    constructor(opts = {}) {
      counts.material++;
      this.opacity = opts.opacity ?? 1;
      this.transparent = Boolean(opts.transparent);
      this.depthWrite = opts.depthWrite ?? true;
      this.side = opts.side ?? 0;
      this.color = {
        hex: opts.color ?? 0xffffff,
        setHex(h) { this.hex = h; },
      };
      this.disposed = false;
    }
    dispose() { this.disposed = true; }
  }
  class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setScalar(s) { this.x = s; this.y = s; this.z = s; return this; }
  }
  class Object3D {
    constructor(kind) {
      counts[kind]++;
      this.visible = true;
      this.position = new Vec3();
      this.scale = new Vec3(1, 1, 1);
      this.rotation = { x: 0, y: 0, z: 0 };
      this.children = [];
    }
    add(child) { this.children.push(child); }
    remove(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
    }
  }
  class Mesh extends Object3D {
    constructor(geometry, material) {
      super("mesh");
      this.geometry = geometry;
      this.material = material;
    }
  }
  class Group extends Object3D {
    constructor() { super("group"); }
  }
  return {
    counts,
    THREE: {
      RingGeometry: class extends Geo { constructor(...a) { super("ringGeo", ...a); } },
      SphereGeometry: class extends Geo { constructor(...a) { super("sphereGeo", ...a); } },
      MeshBasicMaterial,
      Mesh,
      Group,
      DoubleSide: 2,
    },
  };
}

test("CombatJuice hitstop dilates time, preserves max duration, and bypasses when reducedMotion is true", () => {
  const juice = new CombatJuice({ reducedMotion: false });
  assert.equal(juice.stepTime(0.016), 0.016, "no hitstop returns rawDt unchanged");

  // Trigger heavy hitstop (50ms at 0.05x)
  assert.equal(juice.triggerHitstop(HITSTOP_PRESETS.heavy, 0.05), true);
  assert.equal(juice.isHitstopActive(), true);

  // Shorter hitstop (35ms) must NOT shorten active 50ms remaining window
  juice.triggerHitstop(HITSTOP_PRESETS.light, 0.05);
  const dt1 = juice.stepTime(0.02); // 20ms active, 30ms left
  assert.ok(Math.abs(dt1 - 0.02 * 0.05) < 1e-9, `expected 0.001s during hitstop, got ${dt1}`);
  assert.equal(juice.isHitstopActive(), true);

  // Extending with Cloud Art hitstop (65ms) raises remaining time to 65ms
  juice.triggerHitstop(HITSTOP_PRESETS.art, 0.05);
  const dt2 = juice.stepTime(0.05); // 50ms active, 15ms left
  assert.ok(Math.abs(dt2 - 0.05 * 0.05) < 1e-9, `expected 0.0025s during extended hitstop, got ${dt2}`);
  assert.equal(juice.isHitstopActive(), true);

  // Partial overlap frame: 15ms dilated + 5ms normal
  const dt3 = juice.stepTime(0.02);
  assert.ok(Math.abs(dt3 - (0.015 * 0.05 + 0.005)) < 1e-9, `expected partial-frame blend, got ${dt3}`);
  assert.equal(juice.isHitstopActive(), false);
  assert.equal(juice.stepTime(0.016), 0.016, "returns full rawDt once hitstop expires");

  // reducedMotion makes hitstop a complete no-op (scale = 1)
  const reduced = new CombatJuice({ reducedMotion: true });
  assert.equal(reduced.triggerHitstop(65, 0.05), false);
  assert.equal(reduced.isHitstopActive(), false);
  assert.equal(reduced.stepTime(0.016), 0.016);
});

test("CombatJuice damped spring camera recoil decays, alternates combo polarity, and scales landing dip", () => {
  const juice = new CombatJuice({ reducedMotion: false });

  // Alternating combo polarity cycle: [+0.94, -0.86, +0.24]
  const rolls = [];
  for (let i = 0; i < 4; i++) {
    juice.triggerCameraKick({ amp: 0.55, pitch: 0.014, roll: 0.012 });
    const sample = juice.sampleCameraOffset(0);
    rolls.push(sample.roll);
  }
  assert.ok(Math.abs(rolls[0] - 0.012 * COMBO_POLARITIES[0]) < 1e-9);
  assert.ok(Math.abs(rolls[1] - 0.012 * COMBO_POLARITIES[1]) < 1e-9);
  assert.ok(Math.abs(rolls[2] - 0.012 * COMBO_POLARITIES[2]) < 1e-9);
  assert.ok(Math.abs(rolls[3] - 0.012 * COMBO_POLARITIES[0]) < 1e-9, "polarity wraps cleanly after 3 hits");
  assert.ok(rolls[0] > 0 && rolls[1] < 0 && rolls[2] > 0, "combo polarity flips sign between hit 1 and hit 2");

  // Exact damped cosine formula amp * exp(-18*t) * cos(29*t) and decay to zero
  juice.triggerCameraKick({ amp: 0.6, pitch: 0.014, roll: 0.012, polarity: 1 });
  const t1 = juice.sampleCameraOffset(0.016);
  const expectedW1 = Math.exp(-18 * 0.016) * Math.cos(29 * 0.016);
  assert.ok(Math.abs(t1.zKick - 0.6 * expectedW1) < 1e-9);
  assert.ok(Math.abs(t1.pitch - 0.014 * expectedW1) < 1e-9);
  assert.ok(Math.abs(t1.roll - 0.012 * expectedW1) < 1e-9);

  const t2 = juice.sampleCameraOffset(0.12);
  assert.ok(Math.abs(t2.zKick) < Math.abs(t1.zKick), "spring recoil envelope decays over time");

  const settled = juice.sampleCameraOffset(0.4);
  assert.deepEqual(settled, { zKick: 0, yDip: 0, pitch: 0, yaw: 0, roll: 0 }, "settled spring zeros out cleanly");

  // Landing dip ignores tiny hops <= 1.5u and scales proportionally for taller drops
  assert.equal(juice.triggerLandingDip(1.2), false);
  assert.equal(juice.sampleCameraOffset(0.016).yDip, 0);

  assert.equal(juice.triggerLandingDip(2.5), true);
  const smallDip = juice.sampleCameraOffset(0).yDip;
  assert.ok(smallDip < 0, `landing dip should shift camera downward, got ${smallDip}`);

  assert.equal(juice.triggerLandingDip(6.8), true);
  const bigDip = juice.sampleCameraOffset(0).yDip;
  assert.ok(bigDip < smallDip, `taller drop (${bigDip}) should dip further than smaller drop (${smallDip})`);

  // reducedMotion zeros out all camera offsets
  juice.setReducedMotion(true);
  assert.equal(juice.triggerCameraKick({ amp: 0.8 }), false);
  assert.equal(juice.triggerLandingDip(7.0), false);
  assert.deepEqual(juice.sampleCameraOffset(0.016), { zKick: 0, yDip: 0, pitch: 0, yaw: 0, roll: 0 });
});

test("LandingDustPool pre-allocates pooled meshes with zero per-frame allocations and expires cleanly", () => {
  // Safe no-op without THREE
  const headless = new CombatJuice();
  assert.equal(headless.spawnLandingDust({}, 0, 0, 0, 1), false);
  assert.equal(headless.spawnDashDust({}, 0, 0, 0, 1, 0), false);
  headless.updateDust(0.016);

  const { THREE, counts } = createMockThree();
  const pool = new LandingDustPool(THREE, { poolSize: 3, puffsPerBurst: 6 });
  assert.equal(counts.ringGeo, 1, "shared RingGeometry allocated once");
  assert.equal(counts.sphereGeo, 1, "shared SphereGeometry allocated once");
  assert.equal(counts.group, 3);
  assert.equal(counts.mesh, 3 * (1 + 6), "1 ring + 6 dust puffs per slot");

  const scene = {
    children: [],
    add(o) { this.children.push(o); },
    remove(o) { this.children = this.children.filter(c => c !== o); },
  };
  const snapCounts = { ...counts };

  // Spawn more bursts than poolSize (5 > 3) to verify zero new allocations & clean slot recycling
  assert.equal(pool.spawnLandingDust(scene, 10, 0, -5, 1.4), true);
  assert.equal(pool.spawnDashDust(scene, 12, 2, -4, 1, 0), true);
  assert.equal(pool.spawnLandingDust(scene, 0, 4, 0, 0.8), true);
  assert.equal(pool.activeCount, 3);
  assert.equal(pool.spawnDashDust(scene, 5, 0, 5, 0, -1), true);
  assert.equal(pool.activeCount, 3, "pool recycles oldest slot at capacity");
  assert.deepEqual(counts, snapCounts, "spawning bursts allocates zero geometries, materials, or meshes");

  // Update advances puffs and expires slots cleanly
  pool.updateDust(0.1);
  assert.equal(pool.activeCount, 3);
  pool.updateDust(0.6);
  assert.equal(pool.activeCount, 0, "all dust bursts deactivate after duration");
  assert.ok(scene.children.every(g => g.visible === false));
  assert.deepEqual(counts, snapCounts, "updating dust allocates zero Three.js objects");

  pool.dispose();
});

test("CombatJuice procedural hit-flinch alternates left/right and decays over 0.18s; sprint banking clamps cleanly", () => {
  const juice = new CombatJuice({ reducedMotion: false });

  // Rapid consecutive hits alternate left/right roll sign
  assert.equal(juice.triggerHitFlinch("goblin-1", 1, 1), true);
  const f1 = juice.getHitFlinch("goblin-1", 0);
  assert.ok(f1.roll > 0 && f1.pitch < 0, `expected initial positive roll and negative pitch, got ${JSON.stringify(f1)}`);

  assert.equal(juice.triggerHitFlinch("goblin-1", 1, 1), true);
  const f2 = juice.getHitFlinch("goblin-1", 0);
  assert.ok(f2.roll < 0, `rapid second hit must flip roll sign, got ${f2.roll}`);

  assert.equal(juice.triggerHitFlinch("goblin-1", 1, 1), true);
  const f3 = juice.getHitFlinch("goblin-1", 0);
  assert.ok(f3.roll > 0, `rapid third hit must flip roll back positive, got ${f3.roll}`);

  // Exponential decay over 0.18s
  const mid = juice.getHitFlinch("goblin-1", 0.08);
  assert.ok(Math.abs(mid.roll) > 0 && Math.abs(mid.roll) < Math.abs(f3.roll));
  assert.ok(Math.abs(mid.pitch) > 0 && Math.abs(mid.pitch) < Math.abs(f3.pitch));
  const done = juice.getHitFlinch("goblin-1", 0.12);
  assert.deepEqual(done, { pitch: 0, roll: 0 }, "hit-flinch completes cleanly after 0.18s");

  // Sprint banking clamps roll to ±0.14 rad and forward pitch to 0.08 rad
  let bank = null;
  for (let i = 0; i < 40; i++) {
    bank = juice.computeSprintBank(10, true, 0.02);
  }
  assert.ok(bank.roll > 0.13 && bank.roll <= 0.14, `expected positive sprint bank clamped <= 0.14, got ${bank.roll}`);
  assert.ok(bank.pitch > 0.075 && bank.pitch <= 0.08, `expected forward sprint pitch ~0.08, got ${bank.pitch}`);

  for (let i = 0; i < 40; i++) {
    bank = juice.computeSprintBank(-10, true, 0.02);
  }
  assert.ok(bank.roll < -0.13 && bank.roll >= -0.14, `expected negative sprint bank clamped >= -0.14, got ${bank.roll}`);

  // Stopping sprint smoothly returns lean and pitch to 0
  for (let i = 0; i < 60; i++) {
    bank = juice.computeSprintBank(0, false, 0.02);
  }
  assert.equal(bank.roll, 0);
  assert.equal(bank.pitch, 0);

  // reducedMotion returns zeros
  juice.setReducedMotion(true);
  assert.equal(juice.triggerHitFlinch("goblin-2", 1, 1), false);
  assert.deepEqual(juice.getHitFlinch("goblin-2", 0.016), { pitch: 0, roll: 0 });
  assert.deepEqual(juice.computeSprintBank(5, true, 0.05), { roll: 0, pitch: 0 });
});

test("AdaptiveResolution steps pixelRatio down/up over 30-frame rolling window with 2.0s cooldown and bounds", () => {
  const applied = [];
  const renderer = { setPixelRatio(r) { applied.push(r); } };
  const ar = new AdaptiveResolution({ nativeDpr: 2.0 });
  assert.equal(ar.cap, 1.5, "cap must be Math.min(nativeDpr, 1.5)");
  assert.equal(ar.pixelRatio, 1.5);

  // 29 slow frames: rolling window not yet full -> no step yet
  for (let i = 0; i < 29; i++) {
    const res = ar.recordFrame(28, renderer);
    assert.equal(res.changed, false);
  }
  assert.equal(ar.pixelRatio, 1.5);

  // 30th slow frame (avg = 28ms > 22ms) -> steps down -0.125 to 1.375
  const stepDown1 = ar.recordFrame(28, renderer);
  assert.equal(stepDown1.changed, true);
  assert.equal(stepDown1.pixelRatio, 1.375);
  assert.deepEqual(applied, [1.375]);

  // Next 50 slow frames (~1.4s < 2.0s cooldown): must NOT step again during cooldown!
  for (let i = 0; i < 50; i++) {
    const res = ar.recordFrame(28, renderer);
    assert.equal(res.changed, false, `cooldown should prevent oscillation on frame ${i}`);
  }
  assert.equal(ar.pixelRatio, 1.375);

  // Advance past 2.0s cooldown -> steps down cleanly down to floor 0.75 and never below
  for (let i = 0; i < 600; i++) {
    ar.recordFrame(30, renderer);
  }
  assert.equal(ar.pixelRatio, 0.75, "pixelRatio must never drop below floor 0.75");

  // Feed fast frames (10ms < 14ms) -> steps back up +0.125 after cooldown up to cap 1.5
  let steppedUp = false;
  for (let i = 0; i < 2000; i++) {
    const res = ar.recordFrame(10, renderer);
    if (res.changed && res.pixelRatio > 0.75) steppedUp = true;
  }
  assert.equal(steppedUp, true, "fast frames should step pixelRatio back up");
  assert.equal(ar.pixelRatio, 1.5, "pixelRatio must cap cleanly at Math.min(nativeDpr, 1.5)");

  // Low nativeDpr (1.0) caps at 1.0 instead of upscaling to 1.5
  const lowDpr = new AdaptiveResolution({ nativeDpr: 1.0 });
  assert.equal(lowDpr.cap, 1.0);
  assert.equal(lowDpr.pixelRatio, 1.0);
});

test("CombatFeedback hit-confirm reticle and emphasized damage numbers work cleanly with and without DOM", () => {
  // Graceful no-op when #hit-confirm is absent
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({ style: {}, className: "", remove() {} }),
    getElementById: () => null,
  };
  try {
    const fbNoDom = new CombatFeedback({ appendChild() {} });
    assert.equal(fbNoDom.showHitConfirm("strike"), false);
    assert.equal(showHitConfirm("parry"), false);
  } finally {
    globalThis.document = prevDoc;
  }

  // With #hit-confirm element and WAAPI animate mock
  const animations = [];
  const createdElements = [];
  const hitConfirmEl = {
    className: "hit-confirm",
    textContent: "",
    offsetWidth: 0,
    dataset: {},
    animate(keyframes, opts) {
      const anim = { keyframes, opts, cancelled: false, cancel() { this.cancelled = true; } };
      animations.push(anim);
      return anim;
    },
  };
  globalThis.document = {
    createElement: () => {
      const el = { style: {}, className: "", textContent: "", hidden: false, remove() { this.removed = true; } };
      createdElements.push(el);
      return el;
    },
    getElementById: id => (id === "hit-confirm" ? hitConfirmEl : null),
  };

  try {
    const fb = new CombatFeedback({ appendChild() {} }, { reducedMotion: false });
    const pt = { x: 1, y: 2, z: 3, clone() { return { ...this }; } };

    // Hit-confirm types & spring-pop WAAPI keyframes (1.4 -> 0.85 -> 1)
    assert.equal(fb.showHitConfirm("strike"), true);
    assert.match(hitConfirmEl.className, /\bis-active\b/);
    assert.match(hitConfirmEl.className, /\bis-strike\b/);
    assert.equal(hitConfirmEl.textContent, "");
    assert.equal(animations.length, 1);
    assert.equal(animations[0].keyframes[0].scale, "1.4");
    assert.equal(animations[0].keyframes[1].scale, "0.85");
    assert.equal(animations[0].keyframes[2].scale, "1");

    // Parry badge with custom localized label cancels previous anim
    assert.equal(fb.showHitConfirm("parry", "完美格擋!"), true);
    assert.equal(animations[0].cancelled, true);
    assert.match(hitConfirmEl.className, /\bis-parry\b/);
    assert.equal(hitConfirmEl.textContent, "完美格擋!");

    // Break & KO defaults
    assert.equal(fb.showHitConfirm("break"), true);
    assert.equal(hitConfirmEl.textContent, HIT_CONFIRM_TYPES.break.defaultLabel);
    assert.equal(fb.showHitConfirm("ko"), true);
    assert.match(hitConfirmEl.className, /\bis-ko\b/);
    assert.equal(hitConfirmEl.textContent, "KO");

    // Expires cleanly on update
    fb.update(0.7, () => ({ x: 100, y: 200, z: 0 }));
    assert.equal(hitConfirmEl.className, "hit-confirm");
    assert.equal(hitConfirmEl.textContent, "");

    // Reduced-motion skips WAAPI scale spring animation
    const fbReduced = new CombatFeedback({ appendChild() {} }, { reducedMotion: true });
    const animCountBefore = animations.length;
    assert.equal(fbReduced.showHitConfirm("parry"), true);
    assert.equal(animations.length, animCountBefore, "reducedMotion must skip spring-pop animation");
    assert.match(hitConfirmEl.className, /\bis-reduced-motion\b/);

    // Damage number emphasis classes (crit / art / parry)
    fb.show(pt, "120", "#ffe0a0", { crit: true });
    fb.showDamage(pt, 240, "art");
    fb.showDamage(pt, "PARRY!", { parry: true });
    fb.show(pt, "35");

    assert.equal(createdElements[0].className, "damage-number is-crit");
    assert.equal(createdElements[1].className, "damage-number is-art");
    assert.equal(createdElements[1].style.color, "#7ddaff");
    assert.equal(createdElements[2].className, "damage-number is-parry");
    assert.equal(createdElements[3].className, "damage-number");

    // Pop-in scale applied on emphasized damage numbers during first frames
    fb.update(0.02, () => ({ x: 50, y: 60, z: 0 }));
    assert.match(createdElements[0].style.transform, /scale\(/, "emphasized crit number gets pop-in scale");
    assert.doesNotMatch(createdElements[3].style.transform, /scale\(/, "plain number keeps clean transform");
  } finally {
    globalThis.document = prevDoc;
  }
});
