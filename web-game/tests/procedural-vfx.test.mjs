import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function makeThreeMock() {
  const disposed = [];
  class Vec {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; }
    setScalar(s) { this.x = s; this.y = s; this.z = s; }
  }
  class Group {
    constructor() { this.children = []; this.position = new Vec(); this.rotation = new Vec(); this.scale = new Vec(1, 1, 1); this.parent = null; }
    add(child) { child.parent = this; this.children.push(child); }
    remove(child) { this.children = this.children.filter(c => c !== child); child.parent = null; }
  }
  class Mesh extends Group {
    constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; }
  }
  class Disposable {
    dispose() { disposed.push(this); }
  }
  class Color { constructor(hex) { this.hex = hex; } }
  return {
    disposed,
    DoubleSide: 2,
    AdditiveBlending: 2,
    Color,
    Group,
    Mesh,
    CircleBufferGeometry: class extends Disposable {},
    TorusBufferGeometry: class extends Disposable {},
    RingBufferGeometry: class extends Disposable {},
    IcosahedronBufferGeometry: class extends Disposable {},
    CylinderBufferGeometry: class extends Disposable {},
    BoxBufferGeometry: class extends Disposable {},
    ShaderMaterial: class extends Disposable { constructor(opts) { super(); Object.assign(this, opts); } },
    MeshBasicMaterial: class extends Disposable { constructor(opts) { super(); Object.assign(this, opts); } },
  };
}

function loadFactories(THREE) {
  const src = readFileSync(new URL('../v2/procedural-vfx.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '')
    .replace(/export function /g, 'function ');
  return runInNewContext(
    src + '\n({ createAstralGateFx, createPrismParryFx, createThunderStrikeFx });',
    { THREE, Math, Number },
  );
}

test('procedural-vfx.js contains zero post-r118 or legacy Geometry APIs', () => {
  const src = readFileSync(new URL('../v2/procedural-vfx.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /SRGBColorSpace|ColorManagement|NoToneMapping/);
  assert.doesNotMatch(src, /new T\.(?:Box|Plane|Cylinder|Torus|Ring|Sphere|Icosahedron|Cone|Circle)Geometry\(/);
  assert.match(src, /MIT License/);
  assert.match(src, /00vchannel\/00GameDevs-VFX-Library/);
});

test('all 3 procedural VFX factories construct, animate, complete, and dispose cleanly', () => {
  const THREE = makeThreeMock();
  const { createAstralGateFx, createPrismParryFx, createThunderStrikeFx } = loadFactories(THREE);

  // 1. Continuous Astral Gate
  const gate = createAstralGateFx({ color: 0x38bdf8, radius: 3.2, THREE });
  assert.ok(gate.group.children.length >= 3);
  assert.equal(gate.update(0.25), true);
  assert.equal(gate.update(0.5), true);
  const beforeGateDispose = THREE.disposed.length;
  gate.dispose();
  assert.ok(THREE.disposed.length > beforeGateDispose);
  assert.equal(gate.update(0.1), false);

  // 2. One-shot Prism Parry
  const parry = createPrismParryFx({ color: 0x8c4fff, radius: 2.0, duration: 0.65, THREE });
  assert.ok(parry.group.children.length >= 2);
  assert.equal(parry.update(0.2), true);
  assert.equal(parry.update(0.5), false);
  const beforeParryDispose = THREE.disposed.length;
  parry.dispose();
  assert.ok(THREE.disposed.length > beforeParryDispose);

  // 3. One-shot Thunder Strike
  const strike = createThunderStrikeFx({ color: 0xffb400, radius: 4.0, height: 22, duration: 0.55, THREE });
  assert.ok(strike.group.children.length >= 8);
  assert.equal(strike.update(0.2), true);
  assert.equal(strike.update(0.4), false);
  const beforeStrikeDispose = THREE.disposed.length;
  strike.dispose();
  assert.ok(THREE.disposed.length > beforeStrikeDispose);
});
