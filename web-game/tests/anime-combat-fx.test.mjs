import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import { AnimeCombatFxManager, IMPACT_FRAME_STYLES } from "../v2/anime-combat-fx.js";

function mockDocument() {
  const created = new Map();
  const makeEl = (tag) => {
    const classes = new Set();
    const styles = new Map();
    return {
      tag,
      id: "",
      className: "",
      dataset: {},
      style: {
        opacity: "0",
        setProperty(k, v) { styles.set(k, v); },
        getPropertyValue(k) { return styles.get(k) || ""; },
      },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      setAttribute() {},
    };
  };
  return {
    body: {
      appendChild(el) { if (el.id) created.set(el.id, el); },
    },
    getElementById(id) { return created.get(id) || null; },
    createElement(tag) { return makeEl(tag); },
  };
}

test("AnimeCombatFxManager drives impact frames, speedlines, dodge afterimages, parry glints, hero aura & weapon enchant", () => {
  const scene = new THREE.Scene();
  const doc = mockDocument();
  const fx = new AnimeCombatFxManager(THREE, scene, { documentRef: doc });

  // Impact frames & speedlines activate and expire cleanly
  assert.equal(fx.triggerImpactFrame("crimson", 0.05), true);
  assert.equal(doc.getElementById("anime-impact-frame").classList.contains("is-active"), true);
  assert.equal(doc.getElementById("anime-impact-frame").dataset.style, "crimson");
  fx.update(0.06);
  assert.equal(doc.getElementById("anime-impact-frame").classList.contains("is-active"), false);

  assert.equal(fx.triggerSpeedlines(0.4, "#fde047"), true);
  assert.equal(doc.getElementById("anime-speedlines").classList.contains("is-active"), true);
  fx.update(0.5);
  assert.equal(doc.getElementById("anime-speedlines").classList.contains("is-active"), false);

  // Dodge afterimages pool & decay
  const ghost = fx.spawnDodgeAfterimage({ x: 1, y: 0, z: 2, yaw: 0.5, color: 0x38bdf8 });
  assert.equal(ghost.active, true);
  assert.equal(ghost.group.visible, true);
  fx.update(0.4);
  assert.equal(ghost.active, false);
  assert.equal(ghost.group.visible, false);

  // Parry glint star & telegraph fill
  const glint = fx.spawnParryGlint({ x: 0, y: 4, z: 5 });
  assert.equal(glint.active, true);
  fx.updateTelegraphFill({ visible: true, x: 0, y: 0.2, z: 5, radius: 6, progress: 0.85, parryWindow: true });
  assert.equal(fx._telegraphFill.mesh.visible, true);
  fx.update(0.4);
  assert.equal(glint.active, false);

  // Hero Power Aura shows at MP >= 87 and hides at low MP
  fx.updateHeroAura(0.2, { pos: { x: 0, y: 0, z: 0 }, mpBalance: 90, armedRank: "B" });
  assert.equal(fx._heroAura.mesh.visible, true);
  fx.updateWeaponEnchant(0.1, { pos: { x: 0, y: 0, z: 0 }, yaw: 0, armedColor: 0xb537f2, active: true });
  assert.equal(fx._weaponEnchant.group.visible, true);

  fx.dispose();
  assert.equal(fx._heroAura.mesh.visible, false);
  assert.ok(Object.keys(IMPACT_FRAME_STYLES).length >= 4);
});

test("AnimeCombatFxManager respects prefers-reduced-motion and lowQuality guards", () => {
  const scene = new THREE.Scene();
  const doc = mockDocument();
  const fx = new AnimeCombatFxManager(THREE, scene, {
    lowQuality: () => true,
    reducedMotion: () => true,
    documentRef: doc,
  });

  assert.equal(fx.triggerImpactFrame("bw"), false);
  assert.equal(fx.triggerSpeedlines(0.5), false);
  assert.equal(fx.spawnDodgeAfterimage({ x: 0, y: 0, z: 0 }), null);
  fx.updateHeroAura(0.2, { pos: { x: 0, y: 0, z: 0 }, mpBalance: 100, armedRank: "EX" });
  assert.equal(fx._heroAura.mesh.visible, false);
  fx.updateWeaponEnchant(0.1, { pos: { x: 0, y: 0, z: 0 }, active: true });
  assert.equal(fx._weaponEnchant.group.visible, false);
  fx.dispose();
});
