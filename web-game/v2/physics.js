import { BUILDINGS, LAKE, RUIN_WALLS, CHESTS } from "./layout.js?v=20261222-62";

const PLAYER_RADIUS = 1.3;
const PLAYER_HALF_HEIGHT = 1.2;
const PLAYER_CENTER_Y_OFFSET = PLAYER_HALF_HEIGHT + PLAYER_RADIUS; // 2.5u from feet to capsule center
const SKIN_WIDTH = 0.08;
export const RAPIER_JUMP_VELOCITY = 28;
export const RAPIER_GRAVITY = 56;

export function buildConeHullVertices(width, height, depth, segments = 7, rotateY = 0) {
  const base = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2 + rotateY;
    const vx = Math.sin(theta);
    const vz = Math.cos(theta);
    base.push([vx, vz]);
    if (vx < minX) minX = vx;
    if (vx > maxX) maxX = vx;
    if (vz < minZ) minZ = vz;
    if (vz > maxZ) maxZ = vz;
  }
  const cx = -(minX + maxX) / 2;
  const cz = -(minZ + maxZ) / 2;
  const sx = width / Math.max(maxX - minX, 0.001);
  const sz = depth / Math.max(maxZ - minZ, 0.001);
  const verts = new Float32Array((segments + 1) * 3);
  // Apex at top of cone (matches Three.js ConeGeometry translate + scale)
  verts[0] = cx * sx;
  verts[1] = height;
  verts[2] = cz * sz;
  for (let i = 0; i < segments; i++) {
    verts[(i + 1) * 3] = (base[i][0] + cx) * sx;
    verts[(i + 1) * 3 + 1] = -0.2;
    verts[(i + 1) * 3 + 2] = (base[i][1] + cz) * sz;
  }
  return verts;
}

let rapierPromise = null;
let rapierModule = null;

export async function loadRapier() {
  if (rapierModule) return rapierModule;
  if (!rapierPromise) {
    rapierPromise = import("./vendor/rapier/rapier.js").then(async mod => {
      const RAPIER = mod.default || mod;
      await RAPIER.init();
      rapierModule = RAPIER;
      return RAPIER;
    });
  }
  return rapierPromise;
}

export class WorldPhysics {
  constructor(RAPIER, map, { trees = [], spawn = [0, 20], destructibles = [], solidProps = [], buildings = BUILDINGS, ruinWalls = RUIN_WALLS } = {}) {
    this.RAPIER = RAPIER;
    this.map = map;
    this.world = new RAPIER.World({ x: 0, y: -RAPIER_GRAVITY, z: 0 });
    this.controller = this.world.createCharacterController(SKIN_WIDTH);
    this.controller.enableAutostep(1.6, 0.6, true);
    this.controller.enableSnapToGround(0.5);
    this.controller.setSlideEnabled(true);
    this.controller.setMaxSlopeClimbAngle((35 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((38 * Math.PI) / 180);

    this._tracked = [];
    this._fountainDestroyed = false;

    this._buildStaticWorld(map, trees, destructibles, solidProps, buildings, ruinWalls);

    const sx = Number(spawn?.[0]) || 0;
    const sz = Number(spawn?.[1]) || 0;
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(sx, PLAYER_CENTER_Y_OFFSET, sz);
    this.playerBody = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS);
    this.playerCollider = this.world.createCollider(colDesc, this.playerBody);
    this.feetPosition = { x: sx, y: 0, z: sz };
    this.grounded = true;
    this.vy = 0;
  }

  _addStaticCollider(desc, isDestroyed = null) {
    const collider = this.world.createCollider(desc);
    if (typeof isDestroyed === "function") {
      const destroyed = Boolean(isDestroyed());
      if (destroyed) collider.setEnabled(false);
      this._tracked.push({ collider, isDestroyed, enabled: !destroyed });
    }
    return collider;
  }

  _buildStaticWorld(map, trees, destructibles, solidProps = [], buildings = BUILDINGS, ruinWalls = RUIN_WALLS) {
    const RAPIER = this.RAPIER;
    const limit = map?.limit || 165;

    // Ground slab with top at y = 0
    this._addStaticCollider(
      RAPIER.ColliderDesc.cuboid(limit + 40, 1.0, limit + 40).setTranslation(0, -1.0, 0),
    );

    // Outer perimeter containment walls
    const wallH = 30;
    const wallT = 2;
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(limit + 4, wallH, wallT).setTranslation(0, wallH, -limit - wallT));
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(limit + 4, wallH, wallT).setTranslation(0, wallH, limit + wallT));
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(wallT, wallH, limit + 4).setTranslation(-limit - wallT, wallH, 0));
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(wallT, wallH, limit + 4).setTranslation(limit + wallT, wallH, 0));

    if (map?.id === "village") {
      // Houses (walkable flat top at y = 8.0)
      for (const b of buildings) {
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(8.0, 4.0, 8.0).setTranslation(b.x, 4.0, b.z),
          () => Boolean(b.destroyed),
        );
      }

      // Central fountain (walkable rim at y = 1.5)
      this._addStaticCollider(
        RAPIER.ColliderDesc.cylinder(0.75, 4.3).setTranslation(0, 0.75, -7),
        () => Boolean(this._fountainDestroyed),
      );

      // Jumpable village props: market stalls, bench, cart (linked to world.destructibles if present)
      const findDestructible = (kind, x, z) => destructibles.find(
        e => e.kind === kind && Math.hypot(e.x - x, e.z - z) < 2,
      );
      const villageProps = [
        { kind: "stall", x: -15, z: 10, hx: 2.8, hy: 2.0, hz: 2.2 }, // top y = 4.0
        { kind: "stall", x: 17, z: 13, hx: 2.8, hy: 2.0, hz: 2.2 },  // top y = 4.0
        { kind: "stall", x: -13, z: 17, hx: 1.8, hy: 1.1, hz: 1.8 }, // bench top y = 2.2
        { kind: "cart", x: 37, z: -11, hx: 2.4, hy: 1.5, hz: 2.0 },  // cart top y = 3.0
      ];
      for (const prop of villageProps) {
        const entry = findDestructible(prop.kind, prop.x, prop.z);
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(prop.hx, prop.hy, prop.hz).setTranslation(prop.x, prop.hy, prop.z),
          entry ? () => Boolean(entry.destroyed) : null,
        );
      }

      // Ruin walls (walkable top at y = 10.0)
      for (const wall of ruinWalls) {
        const hx = wall.rotation === 0 ? 5.0 : 0.8;
        const hz = wall.rotation === 0 ? 0.8 : 5.0;
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(hx, 5.0, hz).setTranslation(wall.x, 5.0, wall.z),
          () => Boolean(wall.destroyed),
        );
      }

      // Treasure chests (walkable top at y = 1.8)
      for (const chest of CHESTS) {
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(1.4, 0.9, 1.4).setTranslation(chest.x, 0.9, chest.z),
        );
      }

      // Lake barrier on left & right halves of the ellipse, keeping the bridge (x = LAKE.x ± 3) completely open
      const bridgeHalfW = 3.2;
      const sideW = Math.max(2, LAKE.rx - bridgeHalfW);
      const lakeHalfZ = LAKE.rz * 0.82;
      this._addStaticCollider(
        RAPIER.ColliderDesc.cuboid(sideW / 2, 6, lakeHalfZ).setTranslation(LAKE.x - bridgeHalfW - sideW / 2, 6, LAKE.z),
      );
      this._addStaticCollider(
        RAPIER.ColliderDesc.cuboid(sideW / 2, 6, lakeHalfZ).setTranslation(LAKE.x + bridgeHalfW + sideW / 2, 6, LAKE.z),
      );
    } else if (Array.isArray(map?.obstacles)) {
      const isMountain = map.id === "mountains";
      const isPyramid = map.id === "desert";
      for (const b of map.obstacles) {
        const height = Math.max(3, b.height || 13);
        const halfH = height / 2;
        let desc = null;
        if ((isMountain || isPyramid) && typeof RAPIER.ColliderDesc.convexHull === "function") {
          const verts = buildConeHullVertices(b.width, height, b.depth, isPyramid ? 4 : 7, isPyramid ? Math.PI / 4 : 0);
          desc = RAPIER.ColliderDesc.convexHull(verts);
          if (desc) desc.setTranslation(b.x, 0, b.z);
        }
        if (!desc) {
          desc = RAPIER.ColliderDesc.cuboid(b.width / 2, halfH, b.depth / 2).setTranslation(b.x, halfH, b.z);
        }
        this._addStaticCollider(desc, () => Boolean(b.destroyed));
      }
    }

    // Tree trunks (destructible & recoverable)
    for (const tree of trees || []) {
      const trunkR = map?.id === "village"
        ? Math.max(0.8, 0.6 + (tree.scale || 1) * 0.6)
        : Math.max(0.6, 0.5 + (tree.scale || 0.6) * 0.6);
      this._addStaticCollider(
        RAPIER.ColliderDesc.cylinder(5.0, trunkR).setTranslation(tree.x, 5.0, tree.z),
        () => Boolean(tree.destroyed),
      );
    }

    // Solid static props across all maps (skip village stalls/bench/cart already built with custom heights above)
    const customHeights = {
      fence: 1.5, lantern: 3.5, pillar: 4.0, crystal: 3.0, rock: 1.4,
      "arch-pier": 5.0, "gate-pillar": 5.0, holo: 3.5, container: 2.5,
      computer: 2.2, crate: 1.2,
    };
    for (const prop of solidProps || []) {
      if (map?.id === "village" && (prop.kind === "stall" || prop.kind === "cart")) continue;
      const halfH = customHeights[prop.kind] ?? 2.0;
      const desc = Number.isFinite(prop.halfW) && Number.isFinite(prop.halfD)
        ? RAPIER.ColliderDesc.cuboid(prop.halfW, halfH, prop.halfD).setTranslation(prop.x, halfH, prop.z)
        : RAPIER.ColliderDesc.cylinder(halfH, Math.max(0.4, Number(prop.collisionRadius ?? prop.radius) || 1.2)).setTranslation(prop.x, halfH, prop.z);
      const trackDestructible = prop.kind !== "gate-pillar";
      this._addStaticCollider(
        desc,
        trackDestructible ? () => Boolean(prop.destroyed || prop.parentEntry?.destroyed) : null,
      );
    }
  }

  syncDestructibles(world = null) {
    if (world) this._fountainDestroyed = Boolean(world.fountainDestroyed);
    let changed = false;
    for (let i = 0; i < this._tracked.length; i++) {
      const item = this._tracked[i];
      const shouldEnable = !item.isDestroyed();
      if (item.enabled !== shouldEnable) {
        item.enabled = shouldEnable;
        item.collider.setEnabled(shouldEnable);
        item.collider.setSensor(!shouldEnable);
        changed = true;
      }
    }
    if (changed) this.world.step();
  }

  setPlayerFeetPosition(x, y = 0, z = 0) {
    const fx = Number(x) || 0;
    const fy = Math.max(0, Number(y) || 0);
    const fz = Number(z) || 0;
    this.feetPosition.x = fx;
    this.feetPosition.y = fy;
    this.feetPosition.z = fz;
    this.playerBody.setTranslation({ x: fx, y: fy + PLAYER_CENTER_Y_OFFSET, z: fz }, true);
    this.world.step();
  }

  startJump(velocity = RAPIER_JUMP_VELOCITY) {
    if (!this.grounded) return false;
    this.vy = velocity;
    this.grounded = false;
    return true;
  }

  resetJump() {
    this.vy = 0;
    this.grounded = this.feetPosition.y <= 0.05;
  }

  movePlayer(dx, dz, dt, world = null) {
    this.syncDestructibles(world);
    const stepDt = Math.max(0, Math.min(0.05, Number(dt) || 0));
    if (stepDt > 0) {
      if (this.grounded && this.vy <= 0) {
        // Gentle downward bias keeps ground-snap & slopes locked cleanly
        this.vy = -2.0;
      } else {
        this.vy -= RAPIER_GRAVITY * stepDt;
      }
    }
    const desired = {
      x: Number(dx) || 0,
      y: stepDt > 0 ? this.vy * stepDt : 0,
      z: Number(dz) || 0,
    };

    const flags = this.RAPIER?.QueryFilterFlags?.EXCLUDE_SENSORS ?? undefined;
    this.controller.computeColliderMovement(this.playerCollider, desired, flags);
    const moved = this.controller.computedMovement();
    const cur = this.playerBody.translation();
    const nextX = cur.x + moved.x;
    const nextY = Math.max(PLAYER_CENTER_Y_OFFSET, cur.y + moved.y);
    const nextZ = cur.z + moved.z;

    this.playerBody.setNextKinematicTranslation({ x: nextX, y: nextY, z: nextZ });
    this.world.step();

    const finalT = this.playerBody.translation();
    const grounded = Boolean(this.controller.computedGrounded()) || finalT.y <= PLAYER_CENTER_Y_OFFSET + 0.05;
    if (grounded && this.vy <= 0) {
      this.vy = 0;
      this.grounded = true;
    } else {
      if (!grounded && desired.y > 0 && moved.y < desired.y * 0.25) {
        // Hit a ceiling/overhang while rising
        this.vy = 0;
      }
      this.grounded = grounded;
    }

    this.feetPosition.x = finalT.x;
    this.feetPosition.y = Math.max(0, finalT.y - PLAYER_CENTER_Y_OFFSET);
    this.feetPosition.z = finalT.z;

    return {
      x: this.feetPosition.x,
      y: this.feetPosition.y,
      z: this.feetPosition.z,
      grounded: this.grounded,
      vy: this.vy,
    };
  }

  dispose() {
    try { this.world?.free?.(); } catch {}
    this.world = null;
    this.controller = null;
    this.playerBody = null;
    this.playerCollider = null;
    this._tracked.length = 0;
  }
}
