import { BUILDINGS, LAKE, RUIN_WALLS } from "./layout.js?v=20261222-62";

function quatFromY(rotY) {
  const half = (Number(rotY) || 0) / 2;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

const PLAYER_RADIUS = 1.3;
const PLAYER_HALF_HEIGHT = 1.2;
const PLAYER_CENTER_Y_OFFSET = PLAYER_HALF_HEIGHT + PLAYER_RADIUS; // 2.5u from feet to capsule center
const SKIN_WIDTH = 0.08;
const COYOTE_TIME = 0.10;
const JUMP_BUFFER_TIME = 0.10;
const MAX_CLIMB_ANGLE_RAD = (38 * Math.PI) / 180;
const MIN_SLIDE_ANGLE_RAD = (40 * Math.PI) / 180;
const MIN_WALKABLE_NY = Math.cos(MAX_CLIMB_ANGLE_RAD);
export const RAPIER_JUMP_VELOCITY = 28;
export const RAPIER_GRAVITY = 56;
export const RAPIER_JUMP_CUT_GRAVITY_MULT = 1.85;

export function buildRampHullVertices(ramp) {
  const hw = (Number(ramp.width) || 0) / 2;
  const hl = (Number(ramp.length) || 0) / 2;
  const y0 = Number(ramp.yStart) || 0;
  const y1 = Number(ramp.yEnd) || 0;
  const yBase = Math.min(0, y0, y1);
  if (hw <= 0 || hl <= 0 || (y0 <= yBase + 1e-4 && y1 <= yBase + 1e-4)) return null;

  // dir = climb direction: N=-Z, S=+Z, E=+X, W=-X; width perpendicular, length along dir
  let fx = 0, fz = -1, rx = 1, rz = 0;
  if (ramp.dir === "S") { fx = 0; fz = 1; rx = 1; rz = 0; }
  else if (ramp.dir === "E") { fx = 1; fz = 0; rx = 0; rz = 1; }
  else if (ramp.dir === "W") { fx = -1; fz = 0; rx = 0; rz = 1; }

  const sLx = -fx * hl - rx * hw, sLz = -fz * hl - rz * hw;
  const sRx = -fx * hl + rx * hw, sRz = -fz * hl + rz * hw;
  const eLx = fx * hl - rx * hw, eLz = fz * hl - rz * hw;
  const eRx = fx * hl + rx * hw, eRz = fz * hl + rz * hw;

  const pts = [
    sLx, yBase, sLz,
    sRx, yBase, sRz,
    eLx, yBase, eLz,
    eRx, yBase, eRz,
  ];
  if (y0 > yBase + 1e-4) {
    pts.push(sLx, y0, sLz, sRx, y0, sRz);
  }
  if (y1 > yBase + 1e-4) {
    pts.push(eLx, y1, eLz, eRx, y1, eRz);
  }
  return new Float32Array(pts);
}

export function buildHouseRoofHullVertices(rotation = 0, {
  baseY = 7.8,
  ridgeY = 15.6,
  minX = -8.6,
  maxX = 8.8,
  halfZ = 8.6,
} = {}) {
  // Matches roof-gable-end.glb at house scale 8 + roof scale (2, 1.6, 2) = world (16, 12.8, 16)
  // Hip on -X, vertical gable wall on +X, ridge along x in [0, maxX] at z = 0; slope >= 42° (> MIN_SLIDE_ANGLE_RAD)
  const local = [
    [minX, baseY, -halfZ],
    [minX, baseY, halfZ],
    [maxX, baseY, -halfZ],
    [maxX, baseY, halfZ],
    [0, ridgeY, 0],
    [maxX, ridgeY, 0],
  ];
  const rot = Number(rotation) || 0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const verts = new Float32Array(local.length * 3);
  for (let i = 0; i < local.length; i++) {
    const [lx, ly, lz] = local[i];
    // Three.js rotation.y: x' = x*cos + z*sin, z' = -x*sin + z*cos
    verts[i * 3] = lx * c + lz * s;
    verts[i * 3 + 1] = ly;
    verts[i * 3 + 2] = -lx * s + lz * c;
  }
  return verts;
}

export function buildPyramidRoofHullVertices(width, depth, baseY, apexY) {
  const hw = (Number(width) || 0) / 2;
  const hd = (Number(depth) || 0) / 2;
  const y0 = Number(baseY) || 0;
  const y1 = Number(apexY) || y0;
  if (hw <= 0 || hd <= 0 || y1 <= y0 + 1e-4) return null;
  return new Float32Array([
    -hw, y0, -hd,
    -hw, y0, hd,
    hw, y0, -hd,
    hw, y0, hd,
    0, y1, 0,
  ]);
}

export function buildConeHullVertices(width, height, depth, segments = 7, rotateY = 0, topRadius = 0) {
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
  const capR = Math.max(0, Number(topRadius) || 0);
  const topCount = capR > 0 ? segments : 1;
  const verts = new Float32Array((segments + topCount) * 3);
  if (capR > 0) {
    // Tiny flat summit crown so players who climb the slope can stand steadily on the very peak
    for (let i = 0; i < segments; i++) {
      verts[i * 3] = cx * sx + base[i][0] * capR;
      verts[i * 3 + 1] = height;
      verts[i * 3 + 2] = cz * sz + base[i][1] * capR;
    }
  } else {
    // Pointed apex at top of cone (matches Three.js ConeGeometry translate + scale)
    verts[0] = cx * sx;
    verts[1] = height;
    verts[2] = cz * sz;
  }
  for (let i = 0; i < segments; i++) {
    verts[(topCount + i) * 3] = (base[i][0] + cx) * sx;
    verts[(topCount + i) * 3 + 1] = -0.2;
    verts[(topCount + i) * 3 + 2] = (base[i][1] + cz) * sz;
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
  constructor(RAPIER, map, { trees = [], spawn = [0, 20], destructibles = [], solidProps = [], buildings = BUILDINGS, ruinWalls = RUIN_WALLS, terrain = null } = {}) {
    this.RAPIER = RAPIER;
    this.map = map;
    this.world = new RAPIER.World({ x: 0, y: -RAPIER_GRAVITY, z: 0 });
    this.controller = this.world.createCharacterController(SKIN_WIDTH);
    this.controller.enableAutostep(1.6, 0.6, true);
    this.controller.enableSnapToGround(0.8);
    this.controller.setSlideEnabled(true);
    const climbableSlopes = map?.id === "desert" || map?.id === "mountains";
    this._maxClimbAngle = climbableSlopes ? (60 * Math.PI) / 180 : MAX_CLIMB_ANGLE_RAD;
    this._minSlideAngle = climbableSlopes ? (62 * Math.PI) / 180 : MIN_SLIDE_ANGLE_RAD;
    this._minWalkableNy = Math.cos(this._maxClimbAngle);
    this.controller.setMaxSlopeClimbAngle(this._maxClimbAngle);
    this.controller.setMinSlopeSlideAngle(this._minSlideAngle);

    this._tracked = [];
    this._fountainDestroyed = false;
    this._terrain = terrain || null;
    this._terrainVersion = -1;
    this._groundCollider = null;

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
    this._coyoteTimer = COYOTE_TIME;
    this._jumpBufferTimer = 0;
    this._jumpBufferVelocity = RAPIER_JUMP_VELOCITY;
    this._jumpHeld = true;
    this._airPeakY = 0;
    this._ledgeHighY = 0;
    this._rollOffTimer = 0;
    this._lastLandingDrop = 0;
    this._steepSlideNormal = null;
    this.world.step();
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

  _minTerrainY() {
    return this._terrain ? -8.5 : 0;
  }

  _rebuildGroundCollider(limit = this.map?.limit || 165) {
    if (!this.world || !this.RAPIER) return;
    if (this._groundCollider) {
      try { this.world.removeCollider(this._groundCollider, true); } catch {}
      this._groundCollider = null;
    }
    const t = this._terrain;
    if (t && typeof this.RAPIER.ColliderDesc.heightfield === "function" && typeof t.getRapierHeights === "function") {
      const desc = this.RAPIER.ColliderDesc.heightfield(
        t.segments,
        t.segments,
        t.getRapierHeights(),
        { x: t.size, y: 1.0, z: t.size },
      );
      this._groundCollider = this.world.createCollider(desc);
      this._terrainVersion = t.physicsVersion;
    } else {
      // Flat ground slab with top at y = 0
      this._groundCollider = this.world.createCollider(
        this.RAPIER.ColliderDesc.cuboid(limit + 40, 1.0, limit + 40).setTranslation(0, -1.0, 0),
      );
    }
  }

  _buildStaticWorld(map, trees, destructibles, solidProps = [], buildings = BUILDINGS, ruinWalls = RUIN_WALLS) {
    const RAPIER = this.RAPIER;
    const limit = map?.limit || 165;

    // Ground heightfield (deformable craters/trenches) or flat slab fallback
    this._rebuildGroundCollider(limit);
    if (this._terrain) {
      // Deep bedrock safety slab well below max crater depth (-5.2u)
      this._addStaticCollider(
        RAPIER.ColliderDesc.cuboid(limit + 40, 1.0, limit + 40).setTranslation(0, -14.0, 0),
      );
    }

    // Outer perimeter containment walls (extended below y=0 when deformable terrain is active)
    const wallH = this._terrain ? 37 : 30;
    const wallCenterY = this._terrain ? 23 : 30;
    const wallT = 2;
    const perimeterLimit = map?.id === "citadel" ? limit - 2.1 : limit;
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(perimeterLimit + 4, wallH, wallT).setTranslation(0, wallCenterY, -perimeterLimit - wallT));
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(perimeterLimit + 4, wallH, wallT).setTranslation(0, wallCenterY, perimeterLimit + wallT));
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(wallT, wallH, perimeterLimit + 4).setTranslation(-perimeterLimit - wallT, wallCenterY, 0));
    this._addStaticCollider(RAPIER.ColliderDesc.cuboid(wallT, wallH, perimeterLimit + 4).setTranslation(perimeterLimit + wallT, wallCenterY, 0));
    if (map?.id === "citadel") {
      const cornerPos = limit + 4;
      for (const [cx, cz] of [[-cornerPos, -cornerPos], [cornerPos, -cornerPos], [-cornerPos, cornerPos], [cornerPos, cornerPos]]) {
        this._addStaticCollider(RAPIER.ColliderDesc.cylinder(15.0, 9.8).setTranslation(cx, 15.0, cz));
      }
    }

    if (map?.id === "village") {
      // Houses: solid walls (0..8.0) + pitched hip-and-gable roof hull (7.8..15.6, >=42° slope)
      // Matches roof-gable-end.glb visual outer envelope so jumping onto a house slides cleanly off instead of clipping inside!
      for (const b of buildings) {
        const isDestroyed = () => Boolean(b.destroyed);
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(8.0, 4.0, 8.0).setTranslation(b.x, 4.0, b.z),
          isDestroyed,
        );
        let roofDesc = null;
        if (typeof RAPIER.ColliderDesc.convexHull === "function") {
          const verts = buildHouseRoofHullVertices(b.rotation || 0);
          roofDesc = RAPIER.ColliderDesc.convexHull(verts);
          if (roofDesc) roofDesc.setTranslation(b.x, 0, b.z);
        }
        if (!roofDesc) {
          roofDesc = RAPIER.ColliderDesc.cuboid(8.6, 3.9, 8.6).setTranslation(b.x, 11.7, b.z);
        }
        this._addStaticCollider(roofDesc, isDestroyed);
      }

      // Central fountain: 2-tier cylinder matching fountain-round-detail.glb (scale=4.2):
      // outer basin rim (r=4.2, H=1.20) + center spire (r=1.62, H=2.02)
      const isFountainDestroyed = () => Boolean(this._fountainDestroyed);
      this._addStaticCollider(
        RAPIER.ColliderDesc.cylinder(0.60, 4.2).setTranslation(0, 0.60, -7),
        isFountainDestroyed,
      );
      this._addStaticCollider(
        RAPIER.ColliderDesc.cylinder(1.01, 1.62).setTranslation(0, 1.01, -7),
        isFountainDestroyed,
      );

      // Jumpable village props: market stalls, bench, cart (linked to world.destructibles if present)
      const findDestructible = (kind, x, z) => destructibles.find(
        e => e.kind === kind && Math.hypot(e.x - x, e.z - z) < 2,
      );
      const villageProps = [
        { kind: "stall", x: -15, z: 10, hx: 2.5, hy: 3.09, hz: 2.5, rotY: 0 },        // canopy top y = 6.18
        { kind: "stall", x: 17, z: 13, hx: 2.5, hy: 3.09, hz: 2.5, rotY: 0 },         // canopy top y = 6.18
        { kind: "stall", x: -13, z: 17, hx: 1.88, hy: 0.45, hz: 0.52, rotY: 0 },      // bench seat top y = 0.90
        { kind: "cart", x: 36.80, z: -10.84, hx: 2.01, hy: 1.205, hz: 3.02, rotY: -0.4 }, // rotated cart top y = 2.41
      ];
      for (const prop of villageProps) {
        const entry = findDestructible(prop.kind, prop.x, prop.z);
        const desc = RAPIER.ColliderDesc.cuboid(prop.hx, prop.hy, prop.hz).setTranslation(prop.x, prop.hy, prop.z);
        if (Math.abs(prop.rotY || 0) > 1e-4 && typeof desc.setRotation === "function") {
          desc.setRotation(quatFromY(prop.rotY));
        }
        this._addStaticCollider(desc, entry ? () => Boolean(entry.destroyed) : null);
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

      // Lake barrier on left & right halves of the ellipse, keeping the bridge (x = LAKE.x ± 3) open,
      // plus wooden bridge railings (x = 75 and 81, z = 30..82, H = 2.3)
      const bridgeHalfW = 3.2;
      const sideW = Math.max(2, LAKE.rx - bridgeHalfW);
      const lakeHalfZ = LAKE.rz * 0.82;
      this._addStaticCollider(
        RAPIER.ColliderDesc.cuboid(sideW / 2, 6, lakeHalfZ).setTranslation(LAKE.x - bridgeHalfW - sideW / 2, 6, LAKE.z),
      );
      this._addStaticCollider(
        RAPIER.ColliderDesc.cuboid(sideW / 2, 6, lakeHalfZ).setTranslation(LAKE.x + bridgeHalfW + sideW / 2, 6, LAKE.z),
      );
      for (const railSide of [-3, 3]) {
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(0.15, 1.15, 26).setTranslation(LAKE.x + railSide, 1.15, LAKE.z),
        );
      }
    } else if (Array.isArray(map?.obstacles)) {
      const isMountain = map.id === "mountains";
      const isPyramid = map.id === "desert";
      const isCitadel = map.id === "citadel";
      const isFoundry = map.id === "foundry";
      const isArchipelago = map.id === "archipelago";
      for (let idx = 0; idx < map.obstacles.length; idx++) {
        const b = map.obstacles[idx];
        const height = Math.max(3, b.height || 13);
        const isDestroyed = () => Boolean(b.destroyed);
        if (isCitadel) {
          // Matches castle:tower-square-base (0..0.65h) + castle:tower-square-top-roof-high (0.65h..1.10h, 1.05x footprint)
          const baseH = height * 0.65;
          this._addStaticCollider(
            RAPIER.ColliderDesc.cuboid(b.width / 2, baseH / 2, b.depth / 2).setTranslation(b.x, baseH / 2, b.z),
            isDestroyed,
          );
          let spireDesc = null;
          if (typeof RAPIER.ColliderDesc.convexHull === "function") {
            const verts = buildPyramidRoofHullVertices(b.width * 1.05, b.depth * 1.05, baseH - 0.2, height * 1.12);
            if (verts) {
              spireDesc = RAPIER.ColliderDesc.convexHull(verts);
              if (spireDesc) spireDesc.setTranslation(b.x, 0, b.z);
            }
          }
          if (!spireDesc) {
            const spireH = height * 0.47;
            spireDesc = RAPIER.ColliderDesc.cuboid(b.width * 0.525, spireH / 2, b.depth * 0.525)
              .setTranslation(b.x, baseH + spireH / 2, b.z);
          }
          this._addStaticCollider(spireDesc, isDestroyed);
          continue;
        }
        if (isFoundry) {
          // Matches normalized(station:structure, b.height * 0.7): 4 corner legs (10% x 10% x 90%h) + overhead tabletop slab (90%..100%h)
          // so players can walk freely inside/underneath the giant table structures!
          const bayH = height * 0.70;
          const legW = Math.max(1.2, b.width * 0.10);
          const legD = Math.max(1.2, b.depth * 0.10);
          const legH = bayH * 0.90;
          const ox = b.width / 2 - legW / 2;
          const oz = b.depth / 2 - legD / 2;
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              this._addStaticCollider(
                RAPIER.ColliderDesc.cuboid(legW / 2, legH / 2, legD / 2)
                  .setTranslation(b.x + sx * ox, legH / 2, b.z + sz * oz),
                isDestroyed,
              );
            }
          }
          const topH = Math.max(0.6, bayH * 0.10);
          this._addStaticCollider(
            RAPIER.ColliderDesc.cuboid(b.width / 2, topH / 2, b.depth / 2)
              .setTranslation(b.x, bayH - topH / 2, b.z),
            isDestroyed,
          );
          continue;
        }
        if (isArchipelago) {
          // Matches cylindrical normalized(tower-complete-large | tower-watch, b.height * 1.15) with zero protruding square corners
          const towerH = height * 1.15;
          const isWatch = idx % 2 === 1;
          const radius = isWatch ? Math.max(b.width, b.depth) * 0.50 : towerH * 0.175;
          this._addStaticCollider(
            RAPIER.ColliderDesc.cylinder(towerH / 2, radius).setTranslation(b.x, towerH / 2, b.z),
            isDestroyed,
          );
          continue;
        }
        const halfH = height / 2;
        let desc = null;
        if ((isMountain || isPyramid) && typeof RAPIER.ColliderDesc.convexHull === "function") {
          const verts = buildConeHullVertices(b.width, height, b.depth, isPyramid ? 4 : 7, isPyramid ? Math.PI / 4 : 0, 1.5);
          desc = RAPIER.ColliderDesc.convexHull(verts);
          if (desc) desc.setTranslation(b.x, 0, b.z);
        }
        if (!desc) {
          desc = RAPIER.ColliderDesc.cuboid(b.width / 2, halfH, b.depth / 2).setTranslation(b.x, halfH, b.z);
        }
        this._addStaticCollider(desc, isDestroyed);
      }
    }

    // Tree trunks (destructible & recoverable; exact per-tree height/radius/bent-palm offset when supplied)
    for (const tree of trees || []) {
      const trunkR = Number.isFinite(tree.colliderRadius)
        ? tree.colliderRadius
        : (map?.id === "village"
          ? Math.max(0.8, 0.6 + (tree.scale || 1) * 0.6)
          : Math.max(0.4, 0.5 + (tree.scale || 0.6) * 0.6));
      const halfH = Number.isFinite(tree.colliderHeight) && tree.colliderHeight > 0
        ? tree.colliderHeight / 2
        : (map?.id === "village" ? 7.0 : Math.max(1.8, (tree.scale || 0.6) * 6.0));
      const tx = Number.isFinite(tree.colliderX) ? tree.colliderX : tree.x;
      const tz = Number.isFinite(tree.colliderZ) ? tree.colliderZ : tree.z;
      this._addStaticCollider(
        RAPIER.ColliderDesc.cylinder(halfH, trunkR).setTranslation(tx, halfH, tz),
        () => Boolean(tree.destroyed),
      );
    }

    // Platforms (solid plinths or elevated pass-under slabs with 4 thin corner pillars)
    for (const p of map?.platforms || []) {
      const topY = Number(p.y) || 0;
      const w = Number(p.width) || 0;
      const d = Number(p.depth) || 0;
      if (topY <= 0 || w <= 0 || d <= 0) continue;
      const isDestroyed = p.destructible === true ? () => Boolean(p.destroyed) : null;
      if (p.solid !== false) {
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(w / 2, topY / 2, d / 2).setTranslation(p.x, topY / 2, p.z),
          isDestroyed,
        );
      } else {
        const thickness = Math.min(topY, Math.max(0.2, Number(p.thickness) || 0.8));
        this._addStaticCollider(
          RAPIER.ColliderDesc.cuboid(w / 2, thickness / 2, d / 2).setTranslation(p.x, topY - thickness / 2, p.z),
          isDestroyed,
        );
        const pillarH = topY - thickness;
        if (pillarH > 0.1) {
          const pillarHalfH = pillarH / 2;
          const pillarHalfW = 0.35;
          const ox = Math.max(0, w / 2 - 0.5);
          const oz = Math.max(0, d / 2 - 0.5);
          const corners = [
            [p.x - ox, p.z - oz],
            [p.x + ox, p.z - oz],
            [p.x - ox, p.z + oz],
            [p.x + ox, p.z + oz],
          ];
          for (const [cx, cz] of corners) {
            this._addStaticCollider(
              RAPIER.ColliderDesc.cuboid(pillarHalfW, pillarHalfH, pillarHalfW).setTranslation(cx, pillarHalfH, cz),
              isDestroyed,
            );
          }
        }
      }
    }

    // Ramps (watertight 6-vertex wedge or 8-vertex solid wedge plinth via convexHull)
    for (const ramp of map?.ramps || []) {
      const verts = buildRampHullVertices(ramp);
      if (!verts || typeof RAPIER.ColliderDesc.convexHull !== "function") continue;
      const desc = RAPIER.ColliderDesc.convexHull(verts);
      if (!desc) continue;
      desc.setTranslation(ramp.x, 0, ramp.z);
      const isDestroyed = ramp.destructible === true ? () => Boolean(ramp.destroyed) : null;
      this._addStaticCollider(desc, isDestroyed);
    }

    // Solid static props across all maps (skip village stalls/bench/cart already built with custom heights above)
    const customHeights = {
      fence: 1.14, lantern: 5.6, pillar: 4.0, crystal: 4.0, rock: 1.75,
      "arch-pier": 6.0, "gate-pillar": 4.7, "gate-lintel": 0.6, holo: 1.75, "holo-orb": 5.25,
      container: 2.75, computer: 2.25, crate: 1.2, banner: 5.5,
    };
    for (const prop of solidProps || []) {
      if (map?.id === "village" && (prop.kind === "stall" || prop.kind === "cart")) continue;
      const halfH = Number.isFinite(prop.height) && prop.height > 0
        ? prop.height / 2
        : (customHeights[prop.kind] ?? 2.0);
      const baseY = Number(prop.y) || 0;
      const isBox = Number.isFinite(prop.halfW) && Number.isFinite(prop.halfD);
      const desc = isBox
        ? RAPIER.ColliderDesc.cuboid(prop.halfW, halfH, prop.halfD).setTranslation(prop.x, baseY + halfH, prop.z)
        : RAPIER.ColliderDesc.cylinder(halfH, Math.max(0.35, Number(prop.collisionRadius ?? prop.radius) || 1.2)).setTranslation(prop.x, baseY + halfH, prop.z);
      const rotY = Number(prop.rotationY) || 0;
      if (isBox && Math.abs(rotY) > 1e-4 && typeof desc.setRotation === "function") {
        desc.setRotation(quatFromY(rotY));
      }
      const trackDestructible = prop.kind !== "gate-pillar" && prop.kind !== "gate-lintel";
      this._addStaticCollider(
        desc,
        trackDestructible ? () => Boolean(prop.destroyed || prop.parentEntry?.destroyed) : null,
      );
    }
  }

  _staticQueryFlags() {
    const Q = this.RAPIER?.QueryFilterFlags;
    if (!Q) return undefined;
    return (Q.EXCLUDE_SENSORS ?? 0) | (Q.EXCLUDE_KINEMATIC ?? 0);
  }

  _castDown(x, z, originY, maxDist = 48) {
    if (!this.world || !this.RAPIER) {
      return { y: 0, ny: 1, nx: 0, nz: 0, hit: false, insideSolid: false };
    }
    const ray = new this.RAPIER.Ray(
      { x: Number(x) || 0, y: originY, z: Number(z) || 0 },
      { x: 0, y: -1, z: 0 },
    );
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, this._staticQueryFlags());
    if (!hit) {
      return { y: 0, ny: 1, nx: 0, nz: 0, hit: false, insideSolid: false };
    }
    const toi = hit.timeOfImpact ?? hit.toi ?? 0;
    const nx = hit.normal?.x ?? 0;
    const ny = hit.normal?.y ?? 0;
    const nz = hit.normal?.z ?? 0;
    const insideSolid = toi <= 1e-5 && Math.hypot(nx, ny, nz) < 0.01;
    const rawY = originY - toi;
    const y = Math.abs(rawY) < 1e-4 ? 0 : rawY;
    return { y, ny, nx, nz, hit: true, insideSolid };
  }

  querySurface(x, z, fromY = 0, maxDist = 48) {
    const originY = (Number(fromY) || 0) + 3.2;
    const res = this._castDown(x, z, originY, maxDist);
    return { y: res.y, ny: res.ny, nx: res.nx, nz: res.nz, hit: res.hit };
  }

  probeStep(from, to, maxStepUp = 1.6, maxJumpH = 6.5) {
    const fx = Number(from?.x) || 0;
    const fromY = Number(from?.y) || 0;
    const fz = Number(from?.z) || 0;
    const tx = Number(to?.x) || 0;
    const tz = Number(to?.z) || 0;

    const isHorizontalBlocked = checkY => {
      if (!this.world || !this.RAPIER) return false;
      const dx = tx - fx;
      const dz = tz - fz;
      const dist = Math.hypot(dx, dz);
      if (dist <= 1e-4) return false;
      const ray = new this.RAPIER.Ray(
        { x: fx, y: checkY, z: fz },
        { x: dx / dist, y: 0, z: dz / dist },
      );
      const hit = this.world.castRay(ray, dist, true, this._staticQueryFlags());
      if (!hit) return false;
      const toi = hit.timeOfImpact ?? hit.toi ?? 0;
      return toi < dist - 0.05;
    };

    const walk = this._castDown(tx, tz, fromY + 3.2, 48);
    if (walk.insideSolid || (walk.hit && walk.ny < 0.01)) {
      // Target is inside a solid at walking height; probe from above maxJumpH to see if it's a jumpable ledge
      const jump = this._castDown(tx, tz, fromY + maxJumpH + 0.8, maxJumpH + 4);
      if (jump.hit && !jump.insideSolid && jump.ny >= this._minWalkableNy) {
        const dy = jump.y - fromY;
        if (dy > maxStepUp && dy <= maxJumpH && !isHorizontalBlocked(jump.y + 1.0)) {
          return { status: "jumpable", y: jump.y, dy, ny: jump.ny };
        }
        if (dy >= -1.2 && dy <= maxStepUp && !isHorizontalBlocked(Math.max(fromY, jump.y) + 1.0)) {
          return { status: "walkable", y: jump.y, dy, ny: jump.ny };
        }
      }
      return { status: "blocked", y: fromY, dy: 0, ny: 0 };
    }

    if (walk.hit && walk.ny < this._minWalkableNy) {
      return { status: "blocked", y: walk.y, dy: walk.y - fromY, ny: walk.ny };
    }

    const targetY = walk.hit ? walk.y : 0;
    const dy = targetY - fromY;
    const ny = walk.hit ? walk.ny : 1;

    if (isHorizontalBlocked(Math.max(fromY, targetY) + 1.0)) {
      return { status: "blocked", y: targetY, dy, ny };
    }

    if (dy < -1.2) return { status: "drop", y: targetY, dy, ny };
    if (dy <= maxStepUp) return { status: "walkable", y: targetY, dy, ny };
    if (dy <= maxJumpH) return { status: "jumpable", y: targetY, dy, ny };
    return { status: "blocked", y: targetY, dy, ny };
  }

  castCameraRay(origin, target) {
    if (!this.world || !this.RAPIER || !origin || !target) return null;
    const ox = Number(origin.x) || 0;
    const oy = Number(origin.y) || 0;
    const oz = Number(origin.z) || 0;
    const dx = (Number(target.x) || 0) - ox;
    const dy = (Number(target.y) || 0) - oy;
    const dz = (Number(target.z) || 0) - oz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 1e-4) return null;
    const ray = new this.RAPIER.Ray(
      { x: ox, y: oy, z: oz },
      { x: dx / dist, y: dy / dist, z: dz / dist },
    );
    const hit = this.world.castRay(ray, dist, true, this._staticQueryFlags());
    if (!hit) return null;
    const toi = hit.timeOfImpact ?? hit.toi;
    if (!Number.isFinite(toi) || toi > dist) return null;
    return Math.max(0, Math.min(1, toi / dist));
  }

  syncTerrain(world = null) {
    const terrain = world?.terrain || this._terrain;
    if (!terrain || !this.world || !this.RAPIER) return false;
    if (this._terrain !== terrain) this._terrain = terrain;
    if (terrain.physicsVersion === this._terrainVersion) return false;
    this._rebuildGroundCollider(this.map?.limit || 165);
    this.world.step();
    if (this.playerBody && this.feetPosition) {
      const localY = terrain.getHeightAt(this.feetPosition.x, this.feetPosition.z);
      if (this.feetPosition.y < localY - 0.02) {
        // Terrain healed upward under the player -> smoothly lift player onto rising ground
        this.feetPosition.y = localY;
        this.playerBody.setTranslation(
          { x: this.feetPosition.x, y: localY + PLAYER_CENTER_Y_OFFSET, z: this.feetPosition.z },
          true,
        );
        this.world.step();
      } else if (this.grounded && this.feetPosition.y <= 1.8 && this.feetPosition.y > localY + 0.18) {
        // Crater just carved directly beneath the player -> let gravity drop them cleanly into it
        this.grounded = false;
        this._coyoteTimer = 0;
        this._airPeakY = this.feetPosition.y;
      }
    }
    return true;
  }

  syncDestructibles(world = null) {
    this.syncTerrain(world);
    if (world) this._fountainDestroyed = Boolean(world.fountainDestroyed);
    let changed = false;
    let disabledNearPlayer = false;
    for (let i = 0; i < this._tracked.length; i++) {
      const item = this._tracked[i];
      const shouldEnable = !item.isDestroyed();
      if (item.enabled !== shouldEnable) {
        item.enabled = shouldEnable;
        item.collider.setEnabled(shouldEnable);
        item.collider.setSensor(!shouldEnable);
        changed = true;
        if (!shouldEnable) {
          const t = item.collider.translation?.();
          if (!t || (Math.hypot(t.x - this.feetPosition.x, t.z - this.feetPosition.z) <= 25 &&
              t.y <= this.feetPosition.y + 4)) {
            disabledNearPlayer = true;
          }
        }
      }
    }
    if (changed) {
      this.world.step();
      if (disabledNearPlayer && this.feetPosition.y > 0.05) {
        this.grounded = false;
        this._coyoteTimer = 0;
        this._airPeakY = this.feetPosition.y;
      }
    }
  }

  setPlayerFeetPosition(x, y = 0, z = 0) {
    const fx = Number(x) || 0;
    const rawY = Number(y) || 0;
    const minFloor = this._minTerrainY();
    const fy = rawY < minFloor - 4 ? 0 : Math.max(minFloor, rawY);
    const fz = Number(z) || 0;
    this.feetPosition.x = fx;
    this.feetPosition.y = fy;
    this.feetPosition.z = fz;
    this._airPeakY = fy;
    this._ledgeHighY = fy;
    this._rollOffTimer = 0;
    this.playerBody.setTranslation({ x: fx, y: fy + PLAYER_CENTER_Y_OFFSET, z: fz }, true);
    this.world.step();
  }

  setJumpHeld(held) {
    this._jumpHeld = Boolean(held);
  }

  consumeLandingDrop() {
    const drop = this._lastLandingDrop;
    this._lastLandingDrop = 0;
    return drop;
  }

  startJump(velocity = RAPIER_JUMP_VELOCITY) {
    const v = Number(velocity) || RAPIER_JUMP_VELOCITY;
    if (this.grounded || this._coyoteTimer > 0) {
      this.vy = v;
      this.grounded = false;
      this._coyoteTimer = 0;
      this._jumpBufferTimer = 0;
      this._airPeakY = this.feetPosition.y;
      this._ledgeHighY = this.feetPosition.y;
      this._rollOffTimer = 0;
      return true;
    }
    this._jumpBufferTimer = JUMP_BUFFER_TIME;
    this._jumpBufferVelocity = v;
    return false;
  }

  resetJump(y = undefined) {
    this.vy = 0;
    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this._steepSlideNormal = null;
    if (y !== undefined && Number.isFinite(Number(y))) {
      this.setPlayerFeetPosition(this.feetPosition.x, Number(y), this.feetPosition.z);
    }
    const surf = this.querySurface(this.feetPosition.x, this.feetPosition.z, this.feetPosition.y, 64);
    const localGroundY = this._terrain ? this._terrain.getHeightAt(this.feetPosition.x, this.feetPosition.z) : 0;
    const onSurface = Math.abs(this.feetPosition.y - localGroundY) <= 0.12 ||
      (surf.hit && surf.ny >= this._minWalkableNy && Math.abs(this.feetPosition.y - surf.y) <= 0.25);
    this.grounded = onSurface;
    this._airPeakY = this.feetPosition.y;
    this._ledgeHighY = this.feetPosition.y;
    this._rollOffTimer = 0;
    this._lastLandingDrop = 0;
    if (onSurface) this._coyoteTimer = COYOTE_TIME;
  }

  movePlayer(dx, dz, dt, world = null, opts = null) {
    this.syncDestructibles(world);
    const stepDt = Math.max(0, Math.min(0.05, Number(dt) || 0));
    const wasGrounded = this.grounded;
    const startY = this.feetPosition.y;
    const jumpHeld = typeof opts === "boolean"
      ? opts
      : (opts && typeof opts.jumpHeld === "boolean" ? opts.jumpHeld : this._jumpHeld);

    if (stepDt > 0) {
      if (this._jumpBufferTimer > 0) {
        this._jumpBufferTimer = Math.max(0, this._jumpBufferTimer - stepDt);
      }
      if (!this.grounded && this._coyoteTimer > 0) {
        this._coyoteTimer = Math.max(0, this._coyoteTimer - stepDt);
      }
    }

    if (this.grounded && this._jumpBufferTimer > 0) {
      this.vy = this._jumpBufferVelocity;
      this.grounded = false;
      this._coyoteTimer = 0;
      this._jumpBufferTimer = 0;
      this._airPeakY = this.feetPosition.y;
    }

    if (stepDt > 0) {
      if (this.grounded && this.vy <= 0) {
        // Gentle downward bias keeps ground-snap & slopes locked cleanly
        this.vy = -2.0;
      } else {
        const gravityMult = this.vy > 0 && !jumpHeld ? RAPIER_JUMP_CUT_GRAVITY_MULT : 1;
        this.vy -= RAPIER_GRAVITY * gravityMult * stepDt;
      }
    }

    // Disable ground-snap & mid-air autostep during jumps so airborne arcs never magically step up onto tall ledges
    if (this.vy > 0) {
      this.controller.disableSnapToGround();
      this.controller.disableAutostep();
    } else if (this.grounded || this._coyoteTimer > 0) {
      this.controller.enableSnapToGround(0.8);
      this.controller.enableAutostep(1.6, 0.6, true);
    } else {
      this.controller.disableSnapToGround();
      this.controller.disableAutostep();
    }

    const slideX = this._steepSlideNormal && stepDt > 0 ? this._steepSlideNormal.x * 16 * stepDt : 0;
    const slideZ = this._steepSlideNormal && stepDt > 0 ? this._steepSlideNormal.z * 16 * stepDt : 0;
    const desired = {
      x: (Number(dx) || 0) + slideX,
      y: stepDt > 0 ? this.vy * stepDt : 0,
      z: (Number(dz) || 0) + slideZ,
    };

    const flags = this.RAPIER?.QueryFilterFlags?.EXCLUDE_SENSORS ?? undefined;
    this.controller.computeColliderMovement(this.playerCollider, desired, flags);
    const moved = this.controller.computedMovement();

    // Inspect contact normals: slopes steeper than MAX_CLIMB_ANGLE_RAD (e.g. pitched house roofs, mountains)
    // must NOT count as walkable ground — slide cleanly downhill instead of sticking!
    let hasWalkableContact = false;
    let steepNormal = null;
    const colCount = typeof this.controller.numComputedCollisions === "function"
      ? this.controller.numComputedCollisions()
      : 0;
    for (let i = 0; i < colCount; i++) {
      const col = this.controller.computedCollision(i);
      const n = col?.normal1;
      if (!n) continue;
      if (n.y >= this._minWalkableNy) {
        hasWalkableContact = true;
      } else if (n.y >= 0.35) {
        const horizLen = Math.hypot(n.x, n.z);
        if (horizLen > 1e-4 && !steepNormal) {
          steepNormal = { x: n.x / horizLen, z: n.z / horizLen };
        }
      }
    }

    const cur = this.playerBody.translation();
    const nextX = cur.x + moved.x;
    const rawNextY = cur.y + moved.y;
    const nextZ = cur.z + moved.z;

    const minFloor = this._minTerrainY();
    let nextY = Math.max(minFloor + PLAYER_CENTER_Y_OFFSET, rawNextY);
    if (rawNextY - PLAYER_CENTER_Y_OFFSET < minFloor - 5) {
      const safe = this.querySurface(nextX, nextZ, 20, 64);
      const safeFloor = safe.hit ? Math.max(minFloor, safe.y) : 0;
      nextY = safeFloor + PLAYER_CENTER_Y_OFFSET;
      this.vy = 0;
    }

    this.playerBody.setNextKinematicTranslation({ x: nextX, y: nextY, z: nextZ });
    this.world.step();

    const finalT = this.playerBody.translation();
    if (finalT.y - PLAYER_CENTER_Y_OFFSET < minFloor - 5) {
      const safe = this.querySurface(finalT.x, finalT.z, 20, 64);
      const safeY = safe.hit ? Math.max(minFloor, safe.y) : 0;
      this.playerBody.setTranslation({ x: finalT.x, y: safeY + PLAYER_CENTER_Y_OFFSET, z: finalT.z }, true);
      this.world.step();
      if (!wasGrounded) {
        this._lastLandingDrop = Math.max(0, Math.max(this._airPeakY, startY) - safeY);
      }
      this._airPeakY = safeY;
      this._ledgeHighY = safeY;
      this._rollOffTimer = 0;
      this.vy = 0;
      this.grounded = true;
      this._coyoteTimer = COYOTE_TIME;
      this._steepSlideNormal = null;
      this.feetPosition.x = finalT.x;
      this.feetPosition.y = safeY;
      this.feetPosition.z = finalT.z;
      return {
        x: this.feetPosition.x,
        y: this.feetPosition.y,
        z: this.feetPosition.z,
        grounded: this.grounded,
        vy: this.vy,
      };
    }

    const landedY = Math.max(minFloor, finalT.y - PLAYER_CENTER_Y_OFFSET);
    const localGroundY = this._terrain ? this._terrain.getHeightAt(finalT.x, finalT.z) : 0;
    const atGroundPlane = this.vy <= 0 && finalT.y <= localGroundY + PLAYER_CENTER_Y_OFFSET + 0.06;
    const rawGrounded = Boolean(this.controller.computedGrounded());
    const onSteepOnly = this.vy <= 0 && rawGrounded && !atGroundPlane && !hasWalkableContact && Boolean(steepNormal);
    const grounded = atGroundPlane || (rawGrounded && !onSteepOnly);
    this._steepSlideNormal = onSteepOnly ? steepNormal : null;
    if (grounded && this.vy <= 0) {
      if (!wasGrounded) {
        this._lastLandingDrop = Math.max(0, Math.max(this._airPeakY, startY) - landedY);
      }
      this._airPeakY = landedY;
      if (wasGrounded && landedY < startY - 0.05) {
        this._rollOffTimer += stepDt;
        if (this._rollOffTimer >= 0.15) {
          this._ledgeHighY = landedY;
        }
      } else {
        this._ledgeHighY = landedY;
        this._rollOffTimer = 0;
      }
      this.vy = 0;
      this.grounded = true;
      this._coyoteTimer = COYOTE_TIME;
      if (this._jumpBufferTimer > 0) {
        this.vy = this._jumpBufferVelocity;
        this.grounded = false;
        this._coyoteTimer = 0;
        this._jumpBufferTimer = 0;
        this._airPeakY = landedY;
        this._ledgeHighY = landedY;
        this._rollOffTimer = 0;
      }
    } else {
      if (onSteepOnly) {
        this.vy = Math.min(this.vy, -8);
        this._coyoteTimer = 0;
      } else if (!grounded && desired.y > 0 && moved.y < desired.y * 0.25) {
        // Hit a ceiling/overhang while rising
        this.vy = 0;
      }
      this.grounded = grounded;
      if (!this.grounded) {
        this._airPeakY = wasGrounded
          ? Math.max(this._ledgeHighY, startY, landedY)
          : Math.max(this._airPeakY, startY, landedY);
        this._rollOffTimer = 0;
      } else {
        if (!wasGrounded) {
          this._lastLandingDrop = Math.max(0, Math.max(this._airPeakY, startY) - landedY);
        }
        this._airPeakY = landedY;
        this._ledgeHighY = landedY;
        this._rollOffTimer = 0;
      }
    }

    this.feetPosition.x = finalT.x;
    this.feetPosition.y = landedY;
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
    this._terrain = null;
    this._groundCollider = null;
    try { this.world?.free?.(); } catch {}
    this.world = null;
    this.controller = null;
    this.playerBody = null;
    this.playerCollider = null;
    this._tracked.length = 0;
  }
}
