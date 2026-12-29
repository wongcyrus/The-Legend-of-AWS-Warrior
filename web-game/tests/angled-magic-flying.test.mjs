import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  SPELLS,
  COMBO_ARTS,
  MagicCombat,
  inCorridor,
  resolveMagicAimDirection,
  rankLockableTargets,
  cycleLockedTarget,
} from "../v2/magic.js";
import {
  MONSTERS,
  FLYING_MONSTER_KINDS,
  isFlyingMonsterInMap,
  flyingAltitudeFor,
  monsterFor,
} from "../v2/monsters.js";

test("explicit target lock aims precisely at chosen target (Click/Tab/Q) and never randomly snaps when unlocked", () => {
  const flyer = { id: "wyvern-1", x: 2, y: 14, z: 24, flying: true };
  const sideMob = { id: "wolf-2", x: -18, y: 0, z: 20, flying: false };
  const behindMob = { id: "yeti-3", x: 0, y: 0, z: -25, flying: false };

  // 1. Unlocked default: NEVER randomly grabs a target even when one is right in front
  const unlocked = resolveMagicAimDirection({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [flyer], { cameraPitch: 0.65 });
  assert.equal(unlocked.lockedTarget, null, "unlocked free-aim must not randomly snap onto an enemy");
  assert.equal(unlocked.y, 0, "default unlocked cast fires level");

  // 2. Explicit locked target -> exact 3D yaw + upward pitch toward wyvern
  const upAim = resolveMagicAimDirection({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [], { lockedTarget: flyer });
  assert.equal(upAim.lockedTarget?.id, "wyvern-1", "explicitly locks onto chosen flying wyvern");
  assert.ok(upAim.y > 0.45 && upAim.pitch > 0.45, `aim should pitch upward (got y=${upAim.y}, pitch=${upAim.pitch})`);

  // 3. Mountain peak caster (y=38) locked onto valley monster (y=0) -> exact downward pitch
  const valleyMob = { id: "yeti-1", x: 0, y: 0, z: 45, flying: false };
  const downAim = resolveMagicAimDirection({ x: 0, y: 38, z: 0 }, { x: 0, z: 1 }, [], { lockedTarget: valleyMob });
  assert.equal(downAim.lockedTarget?.id, "yeti-1", "locks onto valley monster below mountain peak");
  assert.ok(downAim.y < -0.55 && downAim.pitch < -0.6, `aim should pitch downward (got y=${downAim.y}, pitch=${downAim.pitch})`);

  // 4. Tab cycling + ranking prefers enemies in front before behind and wraps cleanly
  const ranked = rankLockableTargets({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [behindMob, sideMob, flyer]);
  assert.equal(ranked[0].id, "wyvern-1", "Q lock prefers forward enemy first");
  assert.equal(ranked[2].id, "yeti-3", "enemy behind hero ranks last");
  const c1 = cycleLockedTarget(null, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [behindMob, sideMob, flyer], 1);
  const c2 = cycleLockedTarget(c1.id, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [behindMob, sideMob, flyer], 1);
  const c3 = cycleLockedTarget(c2.id, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [behindMob, sideMob, flyer], 1);
  const cWrap = cycleLockedTarget(c3.id, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [behindMob, sideMob, flyer], 1);
  assert.deepEqual([c1.id, c2.id, c3.id, cWrap.id], ["wyvern-1", "wolf-2", "yeti-3", "wyvern-1"], "Tab cycles cleanly and wraps");
  const cRev = cycleLockedTarget(c1.id, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [behindMob, sideMob, flyer], -1);
  assert.equal(cRev.id, "yeti-3", "Shift+Tab cycles in reverse");

  // 5. Camera-pitch free-aim when unlocked
  const upFree = resolveMagicAimDirection({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [], { cameraPitch: 0.2 });
  assert.ok(upFree.y > 0.3, `low upward-looking camera angles shots UP (got y=${upFree.y})`);
  const downFree = resolveMagicAimDirection({ x: 0, y: 38, z: 0 }, { x: 0, z: 1 }, [], { cameraPitch: 1.2 });
  assert.ok(downFree.y < -0.35, `high downward-looking camera angles shots DOWN (got y=${downFree.y})`);
});

test("3D angled magic easily hits & kills flying monsters overhead and valley monsters below peaks", () => {
  const hits = [];
  const effects = [];
  const flyer = { id: "sky-wyvern", x: 0, y: 14, z: 26, flying: true };
  const valley = { id: "valley-yeti", x: 0, y: 0, z: 42, flying: false };
  const offSide = { id: "off-side", x: 35, y: 14, z: 26, flying: true };
  let activeTargets = [flyer, offSide];

  const magic = new MagicCombat({
    targets: () => activeTargets,
    canWalk: () => true,
    clear: () => true,
    damage: (t, v) => hits.push({ id: t.id, v }),
    slow: () => {},
    push: () => {},
    effect: (kind, from, to) => effects.push({ kind, from, to }),
    power: () => 60,
  });

  // Upward 3D corridor check directly using explicit lockedTarget
  const upDir = resolveMagicAimDirection({ x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [], { lockedTarget: flyer });
  assert.equal(inCorridor({ x: 0, y: 0, z: 0 }, upDir, flyer, { maxZ: 90, halfWidth: 8 }), true, "3D upward beam hits flying wyvern at y=14");
  assert.equal(inCorridor({ x: 0, y: 0, z: 0 }, upDir, offSide, { maxZ: 90, halfWidth: 8 }), false, "3D upward beam misses off-side flyer");

  // 1. Direct Connect Laser angled UP from ground hits flying wyvern at y=14
  const laser = COMBO_ARTS.find(c => c.id === "direct-connect-laser");
  magic.spawnCombo(laser, { x: 0, y: 0, z: 0 }, upDir, {});
  assert.ok(effects.at(-1).to.dy > 0.4, "spawnCombo forwards 3D dy to VFX");
  magic.update(2.6);
  assert.ok(hits.some(h => h.id === "sky-wyvern"), "angled Direct Connect Laser hits flying wyvern at y=14");
  assert.ok(!hits.some(h => h.id === "off-side"), "laser does not hit off-side target");

  // 2. Lightning strikes flying wyvern at y=14 from ground
  hits.length = 0;
  magic.cooldown = 0;
  magic.cast("lightning", 1, { x: 0, y: 0, z: 0 }, upDir, () => true);
  assert.ok(hits.some(h => h.id === "sky-wyvern"), "Event-Driven Lambda lightning hits flying wyvern at y=14");

  // 3. Sky-drop / domain (Titan Meteor, Glacier Deep Archive) also kills flying monsters at y=14
  hits.length = 0;
  const meteor = COMBO_ARTS.find(c => c.id === "titan-meteor");
  magic.spawnCombo(meteor, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, {});
  magic.update(1.5);
  assert.ok(hits.some(h => h.id === "sky-wyvern"), "Bedrock Titan Meteor hits flying wyvern overhead");

  // 4. Climbing to mountain peak (y=38) and shooting DOWN at valley monster (y=0)
  hits.length = 0;
  activeTargets = [valley];
  const downDir = resolveMagicAimDirection({ x: 0, y: 38, z: 0 }, { x: 0, z: 1 }, [], { lockedTarget: valley });
  assert.equal(inCorridor({ x: 0, y: 38, z: 0 }, downDir, valley, { maxZ: 112, halfWidth: 12 }), true, "3D downward beam hits valley monster 38u below");
  const excalibur = COMBO_ARTS.find(c => c.id === "aurora-excalibur");
  magic.spawnCombo(excalibur, { x: 0, y: 38, z: 0 }, downDir, {});
  magic.update(2.0);
  assert.ok(hits.some(h => h.id === "valley-yeti"), "downward Aurora Excalibur from mountain peak hits valley monster at y=0");
});

test("MagicEffects tilts angled 3D forward beams up/down and spawns them at casterY", () => {
  class Resource {
    constructor(o) { Object.assign(this, o); }
    dispose() {}
    clone() { return new Resource({ ...this }); }
  }
  class Object3D {
    constructor(geometry, material) {
      Object.assign(this, {
        geometry, material,
        rotation: { x: 0, y: 0, z: 0, order: "XYZ", set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        scale: { x: 1, y: 1, z: 1, setScalar() {}, set() {}, multiplyScalar() {} },
      });
      this.children = [];
    }
    add(item) { this.children.push(item); }
    traverse(fn) { fn(this); this.children.forEach(item => item.traverse(fn)); }
    updateMatrixWorld() {}
  }
  const THREE = {
    MeshBasicMaterial: Resource, BufferGeometry: Resource, SphereGeometry: Resource,
    RingGeometry: Resource, TubeGeometry: Resource, BoxGeometry: Resource, OctahedronGeometry: Resource,
    CatmullRomCurve3: class { constructor(pts) { this.pts = pts; } },
    Mesh: Object3D, Group: Object3D,
    Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    DoubleSide: 2,
  };
  const ANIME_AWS_ARTS = [
    { id: "direct-connect-laser", effectKey: "radiant-beam", radius: 92, duration: 2.5, color: 0x7e22ce },
    { id: "kinesis-stream-slash", effectKey: "tidal-surge", radius: 52, duration: 2.4, color: 0x0284c7 },
  ];
  const createAnimeAwsVfx = () => ({ group: new Object3D(), update() { return false; }, dispose() {} });
  const fxSource = readFileSync(new URL("../v2/magic-effects.js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace("export class", "class");
  const MagicEffects = runInNewContext(fxSource + "\nMagicEffects;", { THREE, SPELLS, ANIME_AWS_ARTS, createAnimeAwsVfx });
  const effects = new MagicEffects({ add() {}, remove() {} });

  // Shooting UP (+30 deg) tilts rotation.x NEGATIVE in Three.js YXZ right-handed coords
  const laserUp = effects.spawn("direct-connect-laser", { x: 0, y: 0, z: 0 }, { dx: 0, dy: 0.5, dz: 0.866, range: 92, duration: 2.5 });
  assert.equal(laserUp.group.rotation.order, "YXZ");
  assert.ok(laserUp.group.rotation.x < -0.45, `upward laser must pitch +Z upward via negative rotation.x (got ${laserUp.group.rotation.x})`);

  // Shooting DOWN (-35 deg) from y=38 mountain peak anchors at y=38 and tilts rotation.x POSITIVE
  effects.spawn("aurora-excalibur", { x: 0, y: 38, z: 0, dx: 0, dy: -0.57, dz: 0.82 }, { dx: 0, dy: -0.57, dz: 0.82, range: 112, duration: 3.2 });
  const exDown = effects.active.at(-1);
  assert.equal(exDown.object.position.y, 38, "angled downward Aurora Excalibur originates at caster peak y=38");
  assert.equal(exDown.object.rotation.order, "YXZ");
  assert.ok(exDown.object.rotation.x > 0.5, `downward beam must pitch +Z downward via positive rotation.x (got ${exDown.object.rotation.x})`);
});

test("first map (village) has ZERO flying monsters while all 6 expedition realms (maps 2–7) spawn high-altitude flyers", () => {
  // No monster in MONSTERS may ever fly in village
  for (const kind of Object.keys(MONSTERS)) {
    assert.equal(isFlyingMonsterInMap(kind, "village"), false, `${kind} must NEVER fly in village`);
    assert.equal(flyingAltitudeFor(kind, "village"), 0, `${kind} flyAltitude must be 0 in village`);
  }
  // Village roster itself contains zero flying monster kinds
  const villageRoster = Array.from({ length: 24 }, (_, i) => monsterFor("village", i));
  assert.equal(villageRoster.filter(k => FLYING_MONSTER_KINDS.has(k)).length, 0, "village roster must contain zero flying monster species");

  // All 6 expedition realms (maps 2–7) spawn high-altitude flying monsters (>= 9.5u)
  for (const mapId of ["mountains", "desert", "dungeon", "citadel", "foundry", "archipelago"]) {
    const roster = Array.from({ length: 15 }, (_, i) => monsterFor(mapId, i));
    const flyers = roster.filter(k => isFlyingMonsterInMap(k, mapId));
    assert.ok(flyers.length >= 2, `${mapId} must spawn at least 2 flying monsters (got ${flyers.length})`);
    for (const f of flyers) {
      const alt = flyingAltitudeFor(f, mapId, false);
      assert.ok(alt >= 9.5 && alt <= 16, `${mapId}:${f} cruise altitude should be 9.5–16u (got ${alt})`);
    }
  }
});
