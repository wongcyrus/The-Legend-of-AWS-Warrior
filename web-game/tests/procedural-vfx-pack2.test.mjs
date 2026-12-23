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
  class Disposable { dispose() { disposed.push(this); } }
  return {
    disposed,
    DoubleSide: 2,
    AdditiveBlending: 2,
    NormalBlending: 1,
    Group,
    Mesh,
    BoxBufferGeometry: class extends Disposable {},
    CylinderBufferGeometry: class extends Disposable {},
    ConeBufferGeometry: class extends Disposable {},
    TorusBufferGeometry: class extends Disposable {},
    RingBufferGeometry: class extends Disposable {},
    SphereBufferGeometry: class extends Disposable {},
    OctahedronBufferGeometry: class extends Disposable {},
    PlaneBufferGeometry: class extends Disposable {},
    CircleBufferGeometry: class extends Disposable {},
    IcosahedronBufferGeometry: class extends Disposable {},
    MeshBasicMaterial: class extends Disposable { constructor(opts) { super(); Object.assign(this, opts); } },
  };
}

function loadPack(THREE) {
  const src = readFileSync(new URL('../v2/procedural-vfx-pack2.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '')
    .replace(/export const /g, 'const ')
    .replace(/export function /g, 'function ');
  return runInNewContext(src + '\n({ ANIME_AWS_ARTS, createAnimeAwsVfx });', { THREE, Math, Number, Map, Object });
}

test('procedural-vfx-pack2.js uses only Three.js r118.1 BufferGeometry APIs and includes MIT attribution', () => {
  const src = readFileSync(new URL('../v2/procedural-vfx-pack2.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /SRGBColorSpace|ColorManagement|NoToneMapping/);
  assert.doesNotMatch(src, /new T\.(?:Box|Plane|Cylinder|Torus|Ring|Sphere|Icosahedron|Cone|Circle|Octahedron)Geometry\(/);
  assert.match(src, /MIT License/);
  assert.match(src, /00vchannel\/00GameDevs-VFX-Library/);
});

test('all 10 ANIME_AWS_ARTS construct, animate, complete, and dispose cleanly', () => {
  const THREE = makeThreeMock();
  const { ANIME_AWS_ARTS, createAnimeAwsVfx } = loadPack(THREE);
  assert.equal(ANIME_AWS_ARTS.length, 10);

  const expectedIds = new Set([
    'kms-golden-chains',
    'shield-rho-aegis',
    'kinesis-stream-slash',
    'sqs-unlimited-queue',
    'direct-connect-laser',
    'cloudtrail-audit-matrix',
    'glacier-deep-archive',
    'guardduty-threat-nova',
    'transit-singularity',
    'codepipeline-blade-rain',
  ]);
  const actualIds = new Set(ANIME_AWS_ARTS.map(a => a.id));
  assert.deepEqual(actualIds, expectedIds);

  for (const art of ANIME_AWS_ARTS) {
    assert.ok(art.service && art.label && art.englishLabel && art.color && art.duration && art.radius && art.effectKey);
    const fx = createAnimeAwsVfx(art.effectKey, { color: art.color, radius: art.radius, duration: art.duration, THREE });
    assert.ok(fx.group.children.length > 0, `empty group for ${art.id}`);
    assert.equal(fx.update(0.25), true, `should stay alive for ${art.id}`);
    assert.equal(fx.update(art.duration), false, `should complete after duration for ${art.id}`);
    const before = THREE.disposed.length;
    fx.dispose();
    assert.ok(THREE.disposed.length > before, `dispose should free resources for ${art.id}`);
    assert.equal(fx.update(0.1), false);
  }
});
