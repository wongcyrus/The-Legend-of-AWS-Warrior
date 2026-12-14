import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import {
  MagicWallet,
  MagicCombat,
  SPELLS,
  COMBO_ARTS,
  comboArtFor,
  spellDamage,
  CLOUD_ART_CATALOG,
  buildCloudArtCatalog,
  availableCloudArts,
  canonicalSpellKey,
} from '../v2/magic.js';
import { MONSTERS, SUPER_MONSTERS, superMonsterProfile, monsterFor } from '../v2/monsters.js';
import { MAPS } from '../v2/maps.js';

const walletData = (balance = 20, revision = 1) => ({ balance, max: 100, earned: 100, spent: 100 - balance, revision });
const success = data => ({ ok: true, json: async () => data });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
function walletHarness(fetcher, uuid = randomUUID) {
  let key = 'student-one', effects = 0, ready = true;
  const wallet = new MagicWallet({ baseUrl: 'https://example.test/api/', readKey: () => key, fetcher, uuid });
  return { wallet, key(value) { key = value; }, ready(value) { ready = value; },
    get effects() { return effects; },
    cast(spell = 'lightning', level = 1) {
      return wallet.cast({ spell, level, valid: () => ready,
        execute: pay => { if (!pay(SPELLS[spell].cost)) return false; effects++; return true; } });
    } };
}
const authorization = (request, wallet = walletData(9, 2)) => ({
  ...JSON.parse(request.body), cost: SPELLS[JSON.parse(request.body).spell].cost, wallet,
});

test('MP loads only from the server with the masked key header, never reading accrual or saved balances', async () => {
  const requests = [];
  const h = walletHarness(async (url, request) => {
    requests.push({ url, request });
    return success(walletData());
  });
  assert.equal(h.wallet.wallet, null);
  assert.equal(await h.cast(), false);
  assert.equal(requests.length, 0);
  assert.equal(await h.wallet.refresh(), true);
  assert.equal(h.wallet.wallet.balance, 20);
  assert.equal(requests[0].url.pathname, '/api/voice/wallet');
  assert.equal(requests[0].url.search, '');
  assert.equal(requests[0].request.headers['x-api-key'], 'student-one');
  assert.equal(requests[0].request.cache, 'no-store');
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../v2/magic.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main + source, /MagicBadges|MAGIC_SPENT_KEY|magicTesting|magicTest|unlimited|Free test cast/);
  assert.doesNotMatch(source, /localStorage|readServices|storage\.setItem/);
  assert.match(main, /refreshVoiceWallet\(\)/);
});

test('combined authorization retries the same selection and charges one payment before simultaneous effects', async () => {
  const posts = [];
  let effects = 0;
  const h = walletHarness(async (url, request) => {
    if (request.method === 'GET') return success(walletData(100));
    posts.push(JSON.parse(request.body));
    if (posts.length === 1) throw new TypeError('lost response');
    return success({ ...posts.at(-1), cost: 87, wallet: walletData(13, 2) });
  });
  await h.wallet.refresh();
  const run = spells => h.wallet.cast({ spells, valid: () => true,
    execute: pay => { assert.equal(pay(87), true); assert.equal(pay(87), false); effects++; return true; } });
  assert.equal(await run(Object.keys(SPELLS)), false);
  assert.equal(await run(['frost']), false);
  assert.equal(posts.length, 1);
  assert.equal(await run(Object.keys(SPELLS).reverse()), true);
  assert.deepEqual(posts[0], posts[1]);
  assert.equal(effects, 1);
  assert.equal(h.wallet.wallet.balance, 13);
});

test('five-spell ultimate reserves total cost once and casts only deployment with maximum cooldown', () => {
  const h = harness();
  const ids = Object.keys(SPELLS);
  let payments = 0;
  const pay = cost => { payments++; assert.equal(cost, 87); return true; };
  assert.equal(h.magic.castCombination(ids, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => false), false);
  assert.equal(h.hits.length, 0);
  assert.equal(h.magic.castCombination(ids, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, pay), true);
  assert.equal(payments, 1);
  assert.equal(h.magic.clones.length, 0);
  assert.equal(h.magic.fields.length, 0);
  assert.equal(h.magic.anchor, null);
  assert.deepEqual(h.effects.map(([kind]) => kind), ['release-boundary']);
  assert.equal(h.hits.length, 0);
  assert.ok(h.magic.release);
  assert.equal(h.magic.cooldown, 60);
  assert.equal(h.magic.castCombination(ids, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, pay), false);
  assert.equal(payments, 1);
});

test('deployment waves execute only when reaching targets within 128 units, respecting walls', () => {
  const targets = [{ id: 'ordinary', x: 0, z: 80 }, { id: 'boss', x: 128, z: 0, boss: true },
    { id: 'outside', x: 0, z: 128.01 }, { id: 'wall', x: -80, z: 0 }];
  const h = harness(targets), defeated = [];
  h.magic.clear = (from, target) => target.id !== 'wall';
  h.magic.waveClear = h.magic.clear;
  h.magic.defeat = target => defeated.push(target.id);
  h.magic.castCombination(Object.keys(SPELLS), 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  h.magic.update(0.69);
  assert.deepEqual(defeated, []);
  h.magic.update(0.01);
  assert.deepEqual(defeated, []);
  h.magic.update(0.6);
  assert.deepEqual(defeated, [], 'targets outside the expanding ring are not hit early');
  h.magic.update(0.16);
  assert.deepEqual(defeated, ['ordinary']);
  h.magic.update(0.46);
  assert.deepEqual(defeated, ['ordinary', 'boss']);
  h.magic.update(3.6);
  assert.equal(defeated.length, 6);
  assert.ok(defeated.every(id => ['ordinary', 'boss'].includes(id)));
  assert.equal(h.effects.filter(([kind]) => kind === 'release-wave').length, 12);
  assert.equal(h.magic.release, null);
  h.magic.cooldown = 0;
  h.magic.castCombination(Object.keys(SPELLS), 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  h.magic.clearProjectiles();
  h.magic.update(6);
  assert.equal(defeated.length, 6);
  h.magic.cooldown = 0;
  h.magic.castCombination(['lightning', 'frost'], 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  assert.equal(h.magic.release, null);
});

test('all immediate and delayed hits from a cast share one grading batch, but new casts get a fresh batch', () => {
  const h = harness();
  const batches = [];
  h.magic.damage = (target, value, batch) => batches.push(batch);
  h.magic.defeat = (target, batch) => batches.push(batch);
  h.magic.castCombination(Object.keys(SPELLS), 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  for (let i = 0; i < 8; i++) h.magic.update(1);
  assert.equal(batches.length, 3, 'only the three ultimate waves hit, without component spell damage');
  assert.ok(batches.every(batch => batch === batches[0]));
  const previous = batches[0];
  h.magic.cooldown = 0;
  h.cast('lightning');
  assert.notEqual(batches.at(-1), previous);
});

test('a later kill from the same cast cannot repeat a completed or failed AJAX check', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: { getItem: () => 'same-account' }, MARKS_RESET_KEY: 'reset',
    document: { getElementById: () => ({}) }, URL,
  });
  let calls = 0;
  const game = { api: { quest: { filter: 'task' }, gradeQuest: async () => {
    calls++;
    if (calls === 2) throw new Error('network failure');
    return { isSuccess: false };
  } }, progress: { version: 1 }, status() {}, showQuest() {}, sound: { play() {} } };
  const first = {};
  await Game.prototype.grade.call(game, first);
  await Game.prototype.grade.call(game, first);
  assert.equal(calls, 1);
  const second = {};
  await Game.prototype.grade.call(game, second);
  await Game.prototype.grade.call(game, second);
  assert.equal(calls, 2);
  await Game.prototype.grade.call(game, {});
  await Game.prototype.grade.call(game);
  assert.equal(calls, 4, 'new spells and ordinary melee kills can retry');
});

test('late grader failures cannot overwrite a changed account or reset progress display', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  for (const change of ['account', 'reset', 'version', 'loading']) {
    const values = { api_key: 'first', reset: 'old' }, pending = deferred(), messages = [];
    const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
      localStorage: { getItem: name => values[name] }, MARKS_RESET_KEY: 'reset',
    });
    const game = { api: { quest: { filter: 'task' }, gradeQuest: () => pending.promise },
      progress: { version: 1 }, status: text => messages.push(text) };
    const request = Game.prototype.grade.call(game, {});
    if (change === 'account') values.api_key = 'second';
    if (change === 'reset') values.reset = 'new';
    if (change === 'version') game.progress.version++;
    if (change === 'loading') game.progressChanging = true;
    pending.reject(new Error('old request failed'));
    await request;
    assert.equal(messages.length, 1, change);
    assert.doesNotMatch(messages[0], /old request failed/);
  }
});

test('wallet failures fail closed without inventing MP', async () => {
  for (const fetcher of [
    async () => ({ ok: false, status: 403 }),
    async () => ({ ok: false, status: 503 }),
    async () => { throw new TypeError('offline'); },
    async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); },
    async () => success({ ...walletData(), balance: 101 }),
    async () => success({ ...walletData(), revision: -1 }),
    async () => success({ balance: 10 }),
  ]) {
    const h = walletHarness(fetcher);
    assert.equal(await h.wallet.refresh(), false);
    assert.equal(h.wallet.wallet, null);
    assert.equal(h.wallet.checking, 0);
    assert.ok(h.wallet.error);
    assert.equal(await h.cast(), false);
    assert.equal(h.effects, 0);
  }
});

test('cast checks validity and affordability before reserving; double clicks cannot double pay or apply', async () => {
  const response = deferred(), requests = [];
  const h = walletHarness(async (url, request) => {
    if (request.method === 'GET') return success(walletData(12));
    requests.push(request);
    return response.promise;
  });
  await h.wallet.refresh();
  h.ready(false);
  assert.equal(await h.cast(), false);
  h.ready(true);
  assert.equal(await h.cast('frost', 3), false);
  for (const level of [0, 4, 1.5, '1']) assert.equal(await h.cast('lightning', level), false);
  assert.equal(await h.cast('constructor'), false);
  assert.equal(requests.length, 0);
  const cast = h.cast();
  assert.equal(h.wallet.busy, true);
  assert.equal(h.effects, 0);
  assert.equal(await h.cast(), false);
  assert.equal(await h.cast('frost'), false);
  assert.equal(requests.length, 1);
  assert.match(JSON.parse(requests[0].body).requestId, /^[0-9a-f-]{36}$/);
  response.resolve(success(authorization(requests[0], walletData(1, 2))));
  assert.equal(await cast, true);
  assert.equal(h.effects, 1);
  assert.equal(h.wallet.wallet.balance, 1);
  assert.equal(h.wallet.busy, false);
});

test('uncertain reservations reuse the request ID, while confirmed rejections do not execute', async () => {
  for (const failure of ['network', '503', 'json', 'authorization']) {
    const requests = [];
    const h = walletHarness(async (url, request) => {
      if (request.method === 'GET') return success(walletData());
      requests.push(request);
      if (requests.length > 1) return success(authorization(request));
      if (failure === 'network') throw new TypeError('lost response');
      if (failure === '503') return { ok: false, status: 503 };
      if (failure === 'json') return { ok: true, json: async () => { throw new SyntaxError('invalid JSON'); } };
      return success({ wallet: walletData(9, 2) });
    });
    await h.wallet.refresh();
    assert.equal(await h.cast(), false);
    assert.equal(h.effects, 0);
    assert.ok(h.wallet.pending);
    assert.equal(await h.cast('frost'), false);
    assert.equal(await h.cast('lightning', 2), false);
    assert.equal(requests.length, 1);
    assert.equal(await h.cast(), true);
    assert.equal(requests[0].body, requests[1].body);
    assert.equal(h.effects, 1);
    assert.equal(h.wallet.pending, null);
  }
  for (const status of [403, 409, 429]) {
    const h = walletHarness(async (url, request) => request.method === 'GET'
      ? success(walletData()) : { ok: false, status });
    await h.wallet.refresh();
    assert.equal(await h.cast(), false);
    assert.equal(h.effects, 0);
    assert.equal(h.wallet.pending, null);
    assert.ok(h.wallet.error);
  }
});

test('a paid reservation waits for valid gameplay and cannot replay its local effect', async () => {
  const pending = deferred();
  let post;
  const h = walletHarness(async (url, request) => {
    if (request.method === 'GET') return success(walletData());
    post = request;
    return pending.promise;
  }, () => 'fixed-test-id');
  await h.wallet.refresh();
  const cast = h.cast();
  h.ready(false);
  pending.resolve(success(authorization(post)));
  assert.equal(await cast, false);
  assert.equal(h.wallet.pending.authorized, true);
  assert.equal(h.effects, 0);
  h.ready(true);
  assert.equal(await h.cast(), true);
  assert.equal(h.effects, 1);
  assert.equal(await h.cast(), false);
  assert.equal(h.effects, 1);
});

test('key changes clear wallet, pending IDs and effects cache and ignore stale success and errors', async () => {
  for (const rejection of [false, true]) {
    const pending = deferred();
    let post;
    const h = walletHarness(async (url, request) => {
      if (request.method === 'GET') return success(walletData());
      post = request; return pending.promise;
    });
    await h.wallet.refresh();
    const cast = h.cast();
    h.key('student-two');
    await h.wallet.refresh();
    assert.equal(h.wallet.pending, null);
    assert.equal(h.wallet.applied.size, 0);
    if (rejection) pending.reject(new TypeError('old account failure'));
    else pending.resolve(success(authorization(post)));
    assert.equal(await cast, false);
    assert.equal(h.effects, 0);
    assert.equal(h.wallet.error, '');
    assert.equal(h.wallet.wallet.balance, 20);
  }
  const pending = deferred();
  const h = walletHarness(() => pending.promise);
  const request = h.wallet.refresh();
  h.key('');
  pending.resolve(success(walletData()));
  assert.equal(await request, false);
  assert.equal(h.wallet.wallet, null);
  assert.equal(h.wallet.checking, 0);
});

test('wallet revisions cannot roll back newer GET or cast results, including cached idempotent responses', async () => {
  const older = deferred(), newer = deferred();
  let gets = 0;
  const h = walletHarness(async (url, request) => {
    if (request.method === 'GET') return ++gets === 1 ? older.promise : newer.promise;
    return success(authorization(request, walletData(9, 2)));
  });
  const first = h.wallet.refresh(), second = h.wallet.refresh();
  newer.resolve(success(walletData(15, 5)));
  assert.equal(await second, true);
  older.resolve(success(walletData(10, 1)));
  assert.equal(await first, true);
  assert.equal(h.wallet.wallet.balance, 15);
  assert.equal(await h.cast(), true);
  assert.equal(h.wallet.wallet.balance, 15);
  assert.equal(h.wallet.wallet.revision, 5);
});

test('stale failed refreshes cannot erase a newer wallet and key changes also protect delayed JSON parsing', async () => {
  const old = deferred(), current = deferred();
  let count = 0;
  const h = walletHarness(() => ++count === 1 ? old.promise : current.promise);
  const first = h.wallet.refresh(), second = h.wallet.refresh();
  current.resolve(success(walletData(15, 5)));
  await second;
  old.reject(new TypeError('old failure'));
  await first;
  assert.equal(h.wallet.wallet.balance, 15);
  assert.equal(h.wallet.error, '');
  const json = deferred();
  const other = walletHarness(async () => ({ ok: true, json: () => json.promise }));
  const loading = other.wallet.refresh();
  await new Promise(resolve => setImmediate(resolve));
  other.key('changed-before-json');
  json.resolve(walletData(15, 5));
  assert.equal(await loading, false);
  assert.equal(other.wallet.wallet, null);
});

test('cast authorization must match the request and a synchronous one-use payment is required', async () => {
  for (const invalid of [
    { requestId: 'another-id' }, { spell: 'fireball' }, { level: 2 }, { cost: 0 },
    { wallet: { ...walletData(), balance: 101 } },
  ]) {
    let post;
    const h = walletHarness(async (url, request) => {
      if (request.method === 'GET') return success(walletData());
      post = request; return success({ ...authorization(request), ...invalid });
    });
    await h.wallet.refresh();
    assert.equal(await h.cast(), false);
    assert.equal(h.effects, 0);
    assert.equal(h.wallet.pending.requestId, JSON.parse(post.body).requestId);
  }
  const h = harness();
  assert.equal(h.cast('fireball', 1, () => Promise.resolve(true)), false);
  assert.equal(h.magic.clones.length, 0);
  assert.equal(h.magic.cooldown, 0);
});

test('MP UI exposes authoritative balance and disables unaffordable, checking and cooldown actions', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const nodes = Object.fromEntries(['mp-value', 'mp-bar', 'magic-badges', 'magic-cast']
    .map(id => [id, { style: {}, disabled: false, textContent: '' }]));
  const levels = [1, 2, 3].map(level => ({ dataset: { magicLevel: String(level) } }));
  const spells = Object.keys(SPELLS).map(spell => ({ dataset: { spell } }));
  const attributes = {};
  const meter = { setAttribute: (name, value) => { attributes[name] = value; } };
  const document = { getElementById: id => nodes[id], querySelector: () => meter,
    querySelectorAll: selector => selector === '[data-spell]' ? spells : levels };
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', { document, SPELLS });
  const voiceWallet = { syncKey() {}, wallet: walletData(2), checking: 0, busy: false, pending: null };
  const game = { ready: true, spell: 'lightning', magicLevel: 1, magic: { cooldown: 0 }, voiceWallet };
  const update = () => Game.prototype.updateMagicUI.call(game);
  update();
  assert.equal(nodes['mp-value'].textContent, '2 / 100');
  assert.equal(nodes['mp-bar'].style.width, '2%');
  assert.equal(attributes['aria-valuenow'], '2');
  assert.equal(nodes['magic-cast'].disabled, true);
  voiceWallet.wallet = walletData(20);
  update();
  assert.equal(nodes['magic-cast'].disabled, false);
  assert.match(nodes['magic-cast'].textContent, /12 MP/);
  voiceWallet.checking = 1;
  update();
  assert.equal(nodes['magic-cast'].disabled, true);
  assert.match(nodes['magic-cast'].textContent, /Checking MP/);
  voiceWallet.checking = 0;
  game.magic.cooldown = 1.2;
  update();
  assert.equal(nodes['magic-cast'].disabled, true);
  assert.match(nodes['magic-cast'].textContent, /Cooldown 1.2s/);
  game.magic.cooldown = 0;
  voiceWallet.busy = true;
  update();
  assert.match(nodes['magic-cast'].textContent, /Reserving MP/);
  voiceWallet.busy = false;
  voiceWallet.wallet = walletData(0, 3);
  voiceWallet.pending = { spell: 'lightning', level: 1 };
  update();
  assert.equal(nodes['magic-cast'].disabled, false, 'a charged retry can finish even with no MP left');
  assert.equal(spells[1].disabled, true);
  voiceWallet.wallet = null;
  voiceWallet.pending = null;
  update();
  assert.equal(nodes['mp-bar'].style.width, '0%');
  assert.equal(nodes['magic-cast'].disabled, true);
  assert.match(main, /localStorage\.setItem\("api_key", key\);[\s\S]*?refreshVoiceWallet\(\);[\s\S]*?dispatchEvent\(new Event\("voice-owner-changed"\)\)/);
});

function harness(targets = [{ id: 'a', x: 0, z: 8 }], power = () => 50) {
  const hits = [], slows = [], pushes = [], effects = [], paid = [];
  let blocked = false;
  const magic = new MagicCombat({
    power,
    targets: () => targets,
    canWalk: (x, z) => !blocked || z < 5,
    clear: () => !blocked,
    damage: (target, value) => hits.push({ id: target.id, value }),
    slow: (target, duration) => slows.push({ id: target.id, duration }),
    push: (target, from, distance) => pushes.push({ id: target.id, distance }),
    effect: (...args) => effects.push(args),
  });
  return { magic, hits, slows, pushes, effects, paid, block() { blocked = true; },
    cast(id, level = 1, pay = cost => { paid.push(cost); return true; }) {
      return magic.cast(id, level, { x: 0, z: 0 }, { x: 0, z: 1 }, pay);
    } };
}

test('five fixed-cost cloud arts replace legacy labels, preserving saved IDs and Power scaling', () => {
  assert.equal(Object.keys(SPELLS).length, 5);
  for (const [id, spell] of Object.entries(SPELLS)) {
    assert.match(spell.label, /・/);
    for (const level of [1, 2, 3]) {
      const h = harness();
      assert.equal(h.cast(id, level), true);
      assert.deepEqual(h.paid, [spell.cost]);
      assert.equal(h.magic.cooldown, spell.cooldown);
      assert.equal(h.cast(id), false);
      h.magic.update(spell.cooldown);
      assert.equal(h.cast(id), true);
      assert.equal(spellDamage(id, level, 100), spell.damage * 2);
    }
  }
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /data-magic-level|Choose I, II or III/);
});

test('invalid input, denied payments, directional misses, walls and three-target chain limits', () => {
  for (const id of ['__proto__', 'constructor', 'unknown']) assert.equal(harness().cast(id), false);
  for (const level of [0, 4, NaN, 1.5]) assert.equal(harness().cast('lightning', level), false);
  const h = harness();
  assert.equal(h.cast('fireball', 1, () => false), false);
  assert.equal(h.magic.cooldown, 0);
  assert.equal(h.magic.clones.length, 0);
  const targets = [{ id: 'a', x: 0, z: 8 }, { id: 'b', x: 2, z: 10 },
    { id: 'c', x: -3, z: 12 }, { id: 'behind', x: 0, z: -9 }];
  for (const level of [1, 2, 3]) {
    const chain = harness(targets);
    chain.cast('lightning', level);
    assert.equal(chain.hits.length, 3);
    assert.equal(new Set(chain.hits.map(hit => hit.id)).size, 3);
  }
  const miss = harness([{ id: 'behind', x: 0, z: -8 }]);
  assert.equal(miss.cast('lightning'), true);
  assert.equal(miss.hits.length, 0);
  assert.deepEqual(miss.paid, [12]);
  for (const id of Object.keys(SPELLS)) {
    const wall = harness();
    wall.block();
    wall.cast(id);
    wall.magic.update(2);
    assert.equal(wall.hits.length, 0, id);
  }
});

test('cloud arts have distinct persistent, delayed, chained and defensive behavior', () => {
  const targets = [{ id: 'front', x: 0, z: 8 }, { id: 'side', x: 8, z: 0 },
    { id: 'back', x: 0, z: -8 }];
  for (const id of Object.keys(SPELLS)) {
    const h = harness(targets);
    h.cast(id, 3);
    assert.deepEqual(h.paid, [SPELLS[id].cost]);
    assert.equal(h.cast(id === 'shockwave' ? 'lightning' : 'shockwave'), false);
    assert.deepEqual(h.paid, [SPELLS[id].cost]);
  }
  const distant = harness([{ id: 'far', x: 0, z: 78 }]);
  distant.cast('lightning');
  assert.deepEqual(distant.hits, [{ id: 'far', value: 320 }]);
  const chain = harness([{ id: 'a', x: 0, z: 8 }, { id: 'b', x: 1, z: 28 }, { id: 'c', x: 2, z: 48 }]);
  chain.cast('lightning', 3);
  assert.deepEqual(chain.hits.map(hit => hit.value), [320, 160, 80]);
  const blast = harness([{ id: 'a', x: 0, z: 8 }, { id: 'b', x: 3, z: 8 }]);
  blast.cast('fireball');
  blast.magic.update(1);
  assert.ok(blast.hits.length >= 3);
  assert.ok(blast.hits.every(hit => hit.value === 60));
  const frost = harness([...targets, { id: 'approaching', x: 0, z: 17 }]);
  frost.cast('frost');
  assert.equal(frost.hits.length, 0);
  for (let i = 0; i < 6; i++) frost.magic.update(1);
  assert.equal(frost.hits.filter(hit => hit.id === 'front').reduce((sum, hit) => sum + hit.value, 0), 600);
  assert.equal(frost.hits.some(hit => hit.id === 'approaching'), false);
  assert.equal(frost.slows.length, 18);
  assert.equal(frost.magic.fields.length, 0);
  const storm = harness([...targets, { id: 'spread', x: 14, z: 0 }]);
  storm.cast('storm');
  storm.magic.update(0.1);
  assert.equal(storm.hits.length, 3);
  storm.magic.update(0.1);
  assert.equal(storm.hits.length, 3, 'ward cannot hit an intruder twice');
  assert.equal(storm.magic.incomingDamage(21, { x: 0, z: 0 }, 100, 100), 11);
  assert.equal(storm.magic.incomingDamage(21, { x: 20, z: 0 }, 100, 100), 21);
  assert.equal(storm.pushes.length, 3);
  const escape = harness([...targets, { id: 'far', x: 14, z: 0 }]);
  escape.cast('shockwave');
  assert.equal(escape.hits.length, 0);
  assert.ok(escape.magic.anchor);
  assert.equal(escape.magic.cooldown, 60);
});

test('clones recheck living targets, reach and obstacles; fields and anchors clear safely on travel or death', () => {
  const targets = [{ id: 'a', x: 0, z: 8 }];
  const h = harness(targets);
  h.cast('fireball', 3);
  targets[0].z = 100;
  h.magic.update(3.2);
  assert.equal(h.hits.length, 0);
  assert.equal(h.magic.clones.length, 0);
  h.magic.update(60);
  targets[0].z = 8;
  h.cast('fireball');
  h.magic.cooldown = 0;
  h.cast('frost');
  h.magic.cooldown = 0;
  h.cast('shockwave');
  h.magic.clearProjectiles();
  assert.equal(h.magic.clones.length, 0);
  assert.equal(h.magic.fields.length, 0);
  assert.equal(h.magic.anchor, null);
  h.magic.update(5);
  assert.equal(h.hits.length, 0);
  const cooldown = h.magic.cooldown;
  h.magic.update(NaN);
  h.magic.update(-1);
  assert.equal(h.magic.cooldown, cooldown);
});

test('army always spawns five forward shadows with three strikes each, including empty casts', () => {
  const h = harness([]);
  h.cast('fireball');
  const shadows = [...h.magic.clones];
  assert.equal(shadows.length, 5);
  h.magic.update(3.2);
  assert.ok(shadows.every(shadow => shadow.strikes === 3 && shadow.done && shadow.z > 20));
  assert.equal(h.effects.filter(([kind]) => kind === 'seal').length, 15);
  assert.equal(h.magic.clones.length, 0);
  const blocked = harness();
  blocked.block();
  blocked.cast('fireball');
  const stopped = [...blocked.magic.clones];
  blocked.magic.update(3.2);
  assert.ok(stopped.every(shadow => shadow.z < 5));
  assert.equal(blocked.hits.length, 0);
});

test('recovery requires windup, catches one low-HP or lethal hit, expires and fails closed at blocked anchors', () => {
  const h = harness();
  const recalls = [];
  h.magic.recover = (anchor, health) => { recalls.push({ anchor, health }); return true; };
  h.cast('shockwave');
  assert.equal(h.magic.incomingDamage(200, { x: 5, z: 5 }, 100, 100), 200);
  h.magic.update(1);
  assert.equal(h.magic.incomingDamage(10, { x: 5, z: 5 }, 100, 100), 10);
  assert.equal(h.magic.incomingDamage(200, { x: 5, z: 5 }, 100, 100), 0);
  assert.equal(recalls[0].health, 35);
  assert.equal(recalls[0].anchor.x, 0);
  assert.equal(h.magic.anchor, null);
  assert.equal(h.magic.incomingDamage(200, { x: 5, z: 5 }, 35, 100), 200);
  h.magic.update(60);
  h.cast('shockwave');
  h.magic.update(13);
  assert.equal(h.magic.anchor, null);
  h.magic.update(60);
  h.cast('shockwave');
  h.magic.update(1);
  h.magic.canWalk = () => false;
  assert.equal(h.magic.incomingDamage(200, { x: 5, z: 5 }, 100, 100), 200);
  h.magic.canWalk = () => true;
  h.magic.recover = () => false;
  assert.equal(h.magic.incomingDamage(200, { x: 5, z: 5 }, 100, 100), 200);
});

test('Cross-Region recovery heals alone but does not add healing to fused combinations', () => {
  const h = harness();
  let healedLevel = null;
  h.magic.heal = level => { healedLevel = level; return true; };
  h.cast('shockwave', 2);
  assert.equal(healedLevel, 2, 'shockwave cast invokes heal with magic level');
  assert.ok(h.magic.anchor, 'anchor is placed');
  assert.equal(h.magic.cooldown, 60);

  let comboHeals = 0;
  const combo = harness();
  combo.magic.heal = () => { comboHeals++; return true; };
  combo.magic.castCombination(['lightning', 'shockwave'], 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
  assert.equal(comboHeals, 0, 'Edge Flash replaces the component recovery spell');
  assert.equal(combo.magic.anchor, null);
});

test('game announces the fused move without claiming component recovery healing', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: { getElementById: () => null }, SPELLS, comboArtFor,
    THREE: { Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } applyQuaternion() { return this; } } },
  });
  const combat = harness(), notices = [], spoken = [];
  const game = {
    selectedSpells: ['lightning', 'fireball', 'shockwave'], magicLevel: 1, map: {},
    infinitiveMagic: true, magic: combat.magic, voiceWallet: {},
    player: { _position: { clone: () => ({ x: 0, z: 0 }) }, _rotation: {} },
    canCastMagic: () => true, guard: { release() {} },
    sound: { play() {}, speakAttack: text => spoken.push(text) },
    magicStatus: text => notices.push(text), updateMagicUI() {},
  };
  assert.equal(await Game.prototype.castMagic.call(game), true);
  assert.deepEqual(combat.effects.map(([kind]) => kind), ['susanoo-mecha']);
  assert.deepEqual(spoken, [comboArtFor(game.selectedSpells).label]);
  assert.doesNotMatch(notices.at(-1), /HP recovered/);
  game.selectedSpells = ['shockwave'];
  assert.equal(await Game.prototype.castMagic.call(game), true);
  assert.match(notices.at(-1), /HP recovered/);
  assert.ok(combat.magic.anchor);
});

test('domain applies shorter boss control and ward expires without leaving protection', () => {
  const h = harness([{ id: 'boss', x: 0, z: 8, boss: true }]);
  h.cast('frost');
  h.magic.update(1);
  assert.equal(h.slows[0].duration, 0.25);
  h.magic.clearProjectiles();
  h.magic.cooldown = 0;
  h.cast('storm');
  h.magic.update(1);
  assert.equal(h.pushes[0].distance, 1);
  h.magic.update(8);
  assert.equal(h.magic.incomingDamage(20, { x: 0, z: 0 }, 100, 100), 20);
});

test('each expedition upgrades its last spawn without changing ordinary models or base stats', () => {
  for (const map of Object.values(MAPS).filter(map => map.id !== 'village')) {
    const name = monsterFor(map.id, map.enemies.length - 1);
    const profile = superMonsterProfile(name, map.id);
    assert.equal(profile.label, SUPER_MONSTERS[map.id].label);
    assert.ok(profile.health > MONSTERS[name].health);
    assert.ok(profile.damage > MONSTERS[name].damage);
    assert.equal(profile.scale, MONSTERS[name].scale * 1.65 * 2);
    assert.ok(profile.windup > MONSTERS[name].windup);
  }
  assert.equal(superMonsterProfile('Yeti', 'village'), null);
  assert.equal(superMonsterProfile('constructor', 'mountains'), null);
});

test('magic game actions reject blocked states before spending and use normal damage events', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: { querySelector: () => false },
  });
  const notices = [];
  const game = { ready: false, magic: {}, magicStatus: message => notices.push(message),
    player: { GetComponent: () => ({ IsAlive: () => true }) } };
  assert.equal(Game.prototype.canCastMagic.call(game), false);
  assert.ok(notices.at(-1).length > 10);
  for (const key of ['traveling', 'progressChanging', 'readingService', 'talking']) {
    game.ready = true; game[key] = true;
    assert.equal(Game.prototype.canCastMagic.call(game), false);
    game[key] = false;
  }
  assert.match(main, /target\.actor\.Broadcast\(\{ topic: "health.damage", value, attacker: this.player, gradingBatch \}\)/);
  assert.match(main, /event.code === "KeyX"[\s\S]*?!event.repeat[\s\S]*?castMagic/);
  assert.match(main, /controller\.magicSlow = 0/);
});

test('cloud art visuals reduce detail, expire, remain bounded and dispose shared materials once', () => {
  class Resource {
    constructor(options) { Object.assign(this, options); if (typeof options === 'number') this.size = options; this.disposed = 0; }
    dispose() { this.disposed++; }
    clone() { return new Resource({ ...this, disposed: 0 }); }
    setFromPoints() { return this; }
  }
  class Object3D {
    constructor(geometry, material) {
      Object.assign(this, { geometry, material, rotation: {},
        position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        scale: { setScalar() {}, set(x, y, z) { this.x = x; this.y = y; this.z = z; } } });
      this.children = [];
    }
    add(item) { this.children.push(item); }
    traverse(fn) { fn(this); this.children.forEach(item => item.traverse(fn)); }
  }
  const scene = { add(object) { object.parent = this; }, remove(object) { object.parent = null; } };
  const THREE = {
    MeshBasicMaterial: Resource, LineBasicMaterial: Resource, BufferGeometry: Resource,
    SphereGeometry: Resource, RingGeometry: Resource, TubeGeometry: Resource,
    BoxGeometry: Resource, OctahedronGeometry: Resource,
    CatmullRomCurve3: class {}, Mesh: Object3D, Line: Object3D, Group: Object3D,
    Vector3: class {}, DoubleSide: 2, AdditiveBlending: 2,
  };
  const source = readFileSync(new URL('../v2/magic-effects.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace('export class', 'class');
  const MagicEffects = runInNewContext(source + '\nMagicEffects;', { THREE, SPELLS });
  const playerTarget = { position: { x: 4, y: 0, z: 6 } };
  const effects = new MagicEffects(scene);
  const from = { x: 0, z: 0 }, to = { x: 0, z: 5, range: 10 };
  for (const id of ['lightning', 'domain', 'ward', 'clone', 'anchor', 'recall', 'seal', 'cast', 'release-boundary',
    'blade-barrage', 'singularity', 'almighty-push', 'omniscience', 'edge-flash', 'titan-meteor',
    'susanoo-mecha', 'malevolent-shrine', 'planetary-devastation', 'time-rewind', 'aurora-excalibur', 'infinite-void'])
    effects.spawn(id, from, { ...to, duration: 2 });
  effects.character = () => ({ _target: playerTarget });
  const objects = [], resources = new Set();
  for (const effect of effects.active) {
    objects.push(effect.object);
    effect.object.traverse(item => {
      if (item.geometry) resources.add(item.geometry);
      if (item.material) resources.add(item.material);
    });
  }
  effects.update(0.8);
  assert.ok(playerTarget.position.y > 15, 'almighty-push lifts the main character high into the sky');
  const pushEffect = effects.active.find(e => e.kind === 'almighty-push');
  const pushDome = pushEffect.object.children.find(c => c.userData?.pushDome === 1);
  assert.ok(pushDome.position.y > 18, 'almighty-push sphere originates from the flying character in the sky');
  const meteorEffect = effects.active.find(e => e.kind === 'titan-meteor');
  const rock = meteorEffect.object.children.find(c => c.userData?.meteor === 1);
  assert.equal(rock.position.x, 0, 'titan-meteor rock drops straight down from the sky');
  assert.ok(rock.position.y > 10 && rock.position.y < 36, 'titan-meteor rock descends from sky height');
  const amaterasuEffect = effects.active.find(e => e.kind === 'omniscience');
  const blackFlames = amaterasuEffect.object.children.filter(c => c.userData?.blackFlame !== undefined);
  assert.ok(blackFlames.length >= 20 && blackFlames.every(f => f.material.color === 0x050208 || f.material.color === 0x12061a),
    'omniscience Amaterasu flames are pitch-black fire');
  const singularityEffect = effects.active.find(e => e.kind === 'singularity');
  const purpleSphere = singularityEffect.object.children.find(c => c.userData?.core === true);
  assert.ok(purpleSphere.position.z > 7,
    'singularity giant Hollow Purple sphere shoots forward across the map');
  const chibakuEffect = effects.active.find(e => e.kind === 'planetary-devastation');
  const chibakuPlanet = chibakuEffect.object.children.find(c => c.userData?.chibakuPlanet === 2);
  const chibakuRocks = chibakuEffect.object.children.filter(c => c.userData?.chibakuRock !== undefined);
  assert.ok(chibakuPlanet.geometry.size >= 14 && chibakuRocks.length === 18 && chibakuRocks.every(r => r.geometry.size >= 6.8),
    'planetary-devastation forms a colossal stone planetoid and large boulders');
  const releaseBoundary = effects.active.find(e => e.kind === 'release-boundary');
  const destroyPillars = releaseBoundary.object.children.filter(c => c.userData?.destroyPillar !== undefined);
  const destroyDebris = releaseBoundary.object.children.filter(c => c.userData?.destroyDebris !== undefined);
  assert.ok(destroyPillars.length === 24 && destroyDebris.length === 24,
    'global deployment release-boundary renders destruction pillars and erupting debris across the coverage area');
  const excaliburEffect = effects.active.find(e => e.kind === 'aurora-excalibur');
  const excaliburSword = excaliburEffect.object.children.find(c => c.userData?.excaliburSword === true);
  assert.ok(excaliburSword && excaliburSword.rotation.x > 1.0,
    'aurora-excalibur cuts down from the sky with a holy light sword');
  effects.character = () => null;
  effects.spawnRumblingFormation({ x: 0, z: 0 }, { x: 0, z: 1 });
  assert.equal(releaseBoundary.rumbling, true, 'spawnRumblingFormation activates The Rumbling on release-boundary');
  effects.character = () => ({ _target: playerTarget });
  effects.update(2.2);
  assert.equal(playerTarget.position.y, 0, 'main character returns to ground when almighty-push ends');
  assert.equal(effects.active.length, 0);
  for (const object of objects) assert.equal(object.parent, null);
  for (const resource of resources) assert.equal(resource.disposed, 1);
  for (let i = 0; i < 45; i++) effects.spawn('domain', { x: 0, z: 0 }, to, 1);
  assert.equal(effects.active.length, 40);
  effects.clear();
  assert.equal(effects.active.length, 0);

  effects.spawn('domain', from, to);
  const reduced = new MagicEffects(scene, { low: () => true });
  reduced.spawn('domain', from, to);
  assert.ok(reduced.active[0].object.children.length < effects.active[0].object.children.length);
  effects.update(NaN);
  assert.equal(effects.active[0].age, 0);
  effects.clear();
  reduced.clear();
});

test('game casts are server-reserved even when old testing flags are supplied', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: { querySelector: () => false, getElementById: () => null }, SPELLS,
    THREE: { Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } applyQuaternion() { return this; } } },
    location: { search: '?magicTest=1' },
  });
  let requests = 0;
  const combat = harness();
  const wallet = walletHarness(async (url, request) => {
    requests++;
    return success(request.method === 'GET' ? walletData() : authorization(request));
  });
  await wallet.wallet.refresh();
  const game = {
    magicTesting: true, ready: true, magic: combat.magic, dodge: { active: false },
    spell: 'lightning', magicLevel: 1, map: {},
    player: { _position: { clone: () => ({ x: 0, z: 0 }) }, GetComponent: () => ({
      IsAlive: () => true, _stateMachine: { _currentState: { Name: 'idle' } },
    }) },
    voiceWallet: wallet.wallet, canCastMagic: Game.prototype.canCastMagic,
    guard: { release() {} }, sound: { play() {}, speakAttack() {} }, updateMagicUI() {}, magicStatus() {},
  };
  assert.equal(await Game.prototype.castMagic.call(game), true);
  assert.equal(combat.magic.cooldown, SPELLS.lightning.cooldown);
  assert.equal(wallet.wallet.wallet.balance, 9);
  assert.equal(await Game.prototype.castMagic.call(game), false);
  assert.equal(requests, 2);
  game.magic.cooldown = 0;
  game.dodge.active = true;
  assert.equal(await Game.prototype.castMagic.call(game), false);
  assert.equal(requests, 2);
});

test('hidden Control+Alt/Option+M toggles free cooldown-free casts without changing the wallet', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  let dialog = false;
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: { querySelector: () => dialog, getElementById: () => null }, SPELLS,
    THREE: { Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } applyQuaternion() { return this; } } },
  });
  const combat = harness(), notices = [];
  let requests = 0, prevented = 0;
  const game = {
    infinitiveMagic: false, ready: true, magic: combat.magic, dodge: { active: false },
    spell: 'lightning', magicLevel: 3, map: {},
    player: { _position: { clone: () => ({ x: 0, z: 0 }) }, GetComponent: () => ({
      IsAlive: () => true, _stateMachine: { _currentState: { Name: 'idle' } },
    }) },
    voiceWallet: { wallet: walletData(0), cast: async () => { requests++; return false; } },
    canCastMagic: Game.prototype.canCastMagic,
    guard: { release() {} }, sound: { play() {}, speakAttack() {} }, updateMagicUI() {}, magicStatus: message => notices.push(message),
  };
  const event = { code: 'KeyM', ctrlKey: true, altKey: true, preventDefault() { prevented++; } };
  for (const overrides of [{ repeat: true }, { isComposing: true }, { metaKey: true }, { shiftKey: true },
    { ctrlKey: false }, { altKey: false }, { code: 'KeyX' }, { target: { closest: () => true } }]) {
    Game.prototype.toggleInfinitiveMagic.call(game, { ...event, ...overrides });
    assert.equal(game.infinitiveMagic, false);
  }
  dialog = true;
  Game.prototype.toggleInfinitiveMagic.call(game, event);
  assert.equal(game.infinitiveMagic, false);
  dialog = false;
  for (const field of ['busy', 'pending']) {
    game.voiceWallet[field] = true;
    Game.prototype.toggleInfinitiveMagic.call(game, event);
    assert.equal(game.infinitiveMagic, false);
    game.voiceWallet[field] = false;
  }
  game.magic.cooldown = 6;
  Game.prototype.toggleInfinitiveMagic.call(game, event);
  assert.equal(game.infinitiveMagic, true);
  assert.equal(game.magic.cooldown, 0);
  assert.match(notices.at(-1), /Infinitive Magic Mode enabled/);
  const wallet = JSON.stringify(game.voiceWallet.wallet);
  for (const spell of Object.keys(SPELLS)) {
    game.spell = spell;
    assert.equal(await Game.prototype.castMagic.call(game), true);
    assert.equal(game.magic.cooldown, 0);
  }
  assert.equal(requests, 0);
  assert.equal(JSON.stringify(game.voiceWallet.wallet), wallet);
  game.dodge.active = true;
  assert.equal(await Game.prototype.castMagic.call(game), false);
  game.dodge.active = false;
  game.traveling = true;
  assert.equal(await Game.prototype.castMagic.call(game), false);
  game.traveling = false;
  Game.prototype.toggleInfinitiveMagic.call(game, event);
  assert.equal(game.infinitiveMagic, false);
  assert.equal(await Game.prototype.castMagic.call(game), false);
  assert.equal(requests, 1);
  assert.ok(prevented >= 2);
  assert.match(main, /this\.infinitiveMagic = false/);
  const save = main.match(/  saveCheckpoint\(\) \{[\s\S]*?(?=\n  restoreCheckpoint)/)[0];
  assert.doesNotMatch(save, /infinitiveMagic/);
});

test('super monster nameplates show name and health, reuse textures and hide for ordinary or dead monsters', () => {
  const text = [], sprites = [];
  const ctx = { clearRect() {}, fillRect() {}, strokeRect() {}, fillText(value) { text.push(value); } };
  const document = { createElement: () => ({ getContext: () => ctx }) };
  const THREE = {
    CanvasTexture: class { constructor(image) { this.image = image; } },
    SpriteMaterial: class { constructor(options) { Object.assign(this, options); } },
    Sprite: class {
      constructor(material) {
        this.material = material; this.userData = {};
        this.position = { copy() {} }; this.scale = { set() {} };
        sprites.push(this);
      }
    },
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Attack = runInNewContext(main.match(/class EnemyAttackController[\s\S]*?(?=\nclass HealthComponent)/)[0] +
    '\nEnemyAttackController;', { document, THREE, entity: { Component: class {} } });
  const attack = new Attack({ scene: { add() {} } });
  attack._parent = { _position: {} };
  const controller = { elite: true, _target: { visible: true }, profile: { label: 'Frostpeak Titan' } };
  const health = { _health: 540, _maxHealth: 540, IsAlive() { return this._health > 0; } };
  attack.updateSuperLabel(controller, health);
  assert.ok(text.includes('SUPER MONSTER'));
  assert.ok(text.includes('Frostpeak Titan'));
  assert.ok(text.includes('540 / 540 HP'));
  const drawn = text.length;
  attack.updateSuperLabel(controller, health);
  assert.equal(text.length, drawn);
  health._health = 100;
  attack.updateSuperLabel(controller, health);
  assert.ok(text.includes('100 / 540 HP'));
  health._health = 0;
  attack.updateSuperLabel(controller, health);
  assert.equal(attack.superLabel.visible, false);
  health._health = 360; health._maxHealth = 360;
  controller.profile.label = 'Sunspire Overlord';
  attack.updateSuperLabel(controller, health);
  assert.equal(attack.superLabel.visible, true);
  assert.ok(text.includes('Sunspire Overlord'));
  assert.equal(sprites.length, 1);
  controller.elite = false;
  attack.updateSuperLabel(controller, health);
  assert.equal(attack.superLabel.visible, false);
});

test('setupMagic recovery rejects occupied anchors and castMagic reports empty spell selection', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const { findMovementBlockers } = await import('../v2/combat.js');
  const healthText = {};
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    MagicEffects: class {},
    MagicCombat: class { constructor(options) { Object.assign(this, options); } },
    findMovementBlockers,
    THREE: { Vector3: class { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } } },
    document: { getElementById: () => healthText },
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: '', platform: '', maxTouchPoints: 0 },
  });
  const blocker = { _position: { x: 10, z: 10 }, GetComponent: () => ({ IsAlive: () => true }) };
  const controller = {
    _target: { position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; },
      clone: () => ({ add: () => ({}) }) } },
    _velocity: { set() {} },
  };
  const health = { _health: 10, _maxHealth: 100, _UpdateUI() {} };
  const notices = [];
  const game = {
    scene: {},
    grid: { FindNear: () => [{ entity: blocker }] },
    player: {
      _position: { x: 0, z: 0 },
      SetPosition() {},
      GetComponent: name => name === 'BasicCharacterController' ? controller : health,
    },
    dodge: { remaining: 0.2 },
    guard: { release() {} },
    feedback: { show() {} },
    sound: { play() {} },
    canCastMagic: () => true,
    selectedSpells: [],
    magicStatus: msg => notices.push(msg),
  };
  Game.prototype.setupMagic.call(game);
  assert.equal(game.magic.recover({ x: 10, z: 12 }, 35), false, 'occupied recovery anchor must fail closed');
  assert.equal(health._health, 10);
  blocker._position = { x: 25, z: 25 };
  assert.equal(game.magic.recover({ x: 10, z: 12 }, 35), true);
  assert.equal(health._health, 35);
  assert.equal(game.magic.heal(1), true, 'game.magic.heal restores HP');
  assert.equal(health._health, 70, 'restores 35% of max health on level 1');
  assert.equal(healthText.textContent, '70 / 100', 'updates health-value element');
  assert.equal(controller._target.position.x, 10);
  assert.equal(controller._target.position.z, 12);
  assert.equal(await Game.prototype.castMagic.call(game), false);
  assert.match(notices.at(-1), /Select at least one cloud art/);
});

test('cloud art synergies trigger Cold-Start Surge in storage domains and VPC Peered Fleet knockback', () => {
  const domainTargets = [
    { id: 'front1', x: 0, z: 6 },
    { id: 'front2', x: 1, z: 8 },
    { id: 'front3', x: -1, z: 10 },
    { id: 'rearDomain', x: 0, z: -10 },
    { id: 'sideDomain', x: 12, z: 0 },
  ];
  const surge = harness(domainTargets);
  assert.equal(surge.cast('frost'), true);
  surge.magic.cooldown = 0;
  assert.equal(surge.cast('lightning'), true);
  assert.equal(surge.hits.length, 5, 'Cold-Start Surge arcs to all enemies inside the Storage domain');
  assert.ok(surge.hits.some(hit => hit.id === 'rearDomain' && hit.value === 160));
  assert.ok(surge.hits.some(hit => hit.id === 'sideDomain' && hit.value === 160));
  assert.equal(surge.slows.length, 2);

  const fleetTargets = [{ id: 'wide', x: 5.8, z: 8 }];
  const peered = harness(fleetTargets);
  assert.equal(peered.cast('storm'), true);
  peered.magic.cooldown = 0;
  assert.equal(peered.cast('fireball'), true);
  assert.ok(peered.magic.clones.every(clone => clone.peered === true));
  peered.magic.update(3.2);
  assert.ok(peered.hits.some(hit => hit.id === 'wide'), 'peered clones reach wider targets');
  assert.ok(peered.pushes.some(push => push.id === 'wide' && push.distance === 2.5));

});

test('every two-, three-, and four-spell selection casts one fused move without component effects', () => {
  for (const combo of COMBO_ARTS) {
    const matched = comboArtFor(combo.requires);
    assert.equal(matched?.id, combo.id, `${combo.requires.join('+')} matches ${combo.id}`);
    assert.equal(matched?.requires.length, combo.requires.length);
    const h = harness([{ id: 'target', x: 0, z: 18 }]);
    let heals = 0;
    h.magic.heal = () => { heals++; return true; };
    const pay = cost => { h.paid.push(cost); return true; };
    const ids = [...combo.requires].reverse();
    assert.equal(h.magic.castCombination(ids, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => false), false);
    assert.equal(h.effects.length, 0, 'failed payment cannot spawn a move');
    assert.equal(h.magic.castCombination(ids, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, pay), true);
    assert.deepEqual(h.effects.map(([kind]) => kind), [combo.id], `${combo.requires.join('+')} produces only ${combo.id}`);
    assert.equal(h.magic.combos.length, 1);
    assert.equal(h.magic.fields.length, 0);
    assert.equal(h.magic.clones.length, 0);
    assert.equal(h.magic.anchor, null);
    assert.equal(h.magic.release, null);
    assert.equal(heals, 0);
    assert.equal(h.hits.length, 0, 'component spells cannot deal immediate damage');
    assert.deepEqual(h.paid, [ids.reduce((sum, id) => sum + SPELLS[id].cost, 0)]);
    assert.equal(h.magic.cooldown, Math.max(...ids.map(id => SPELLS[id].cooldown)));
    assert.equal(h.magic.castCombination(ids, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, pay), false);
    assert.equal(h.paid.length, 1, 'cooldown rejects a second cast without charging');
    h.magic.update(1.5);
    h.magic.update(1.5);
    assert.ok(h.hits.length > 0, `${combo.id} deals combo damage`);
  }
  assert.equal(comboArtFor(Object.keys(SPELLS)), null, '5-spell ultimate remains Global Deployment');
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(main, /combo \? combo\.label :/, 'combo arts speak only the combo art name without repeating combination elements');
  assert.match(main, /effect\.kind === "avatar" \|\| effect\.kind === "titan" \|\| effect\.kind === "release-boundary"/,
    'updateCamera zooms out for both Global Deployment avatars and The Rumbling titans');
  assert.match(main, /if \(!fullRelease && !comboFraming && charY <= 0\)/,
    'updateCamera skips obstacle box clamping when zooming out for ultimates and combos');
});

test('Ctrl+Alt+M gives visible HUD feedback, avoids top-bar focus traps, and allows free casting at 0 MP', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  // 1. Capture-phase window listener & top-bar control blur/canvas-refocus guarantees
  assert.match(main, /window\.addEventListener\("keydown",\s*event\s*=>\s*this\.toggleInfinitiveMagic\(event\),\s*true\)/);
  assert.match(main, /voiceSelect\.onchange\s*=\s*\(\)\s*=>\s*\{[\s\S]*?voiceSelect\.blur\?\.\(\);[\s\S]*?this\.renderer\?\.domElement\?\.focus\?\.\(\);/);
  assert.match(main, /quality\.onchange\s*=\s*\(\)\s*=>\s*\{[\s\S]*?quality\.blur\?\.\(\);[\s\S]*?this\.renderer\?\.domElement\?\.focus\?\.\(\);/);
  assert.match(main, /soundVolume\.onchange\s*=\s*\(\)\s*=>\s*\{[\s\S]*?soundVolume\.blur\?\.\(\);[\s\S]*?this\.renderer\?\.domElement\?\.focus\?\.\(\);/);

  // 2. Runtime behavior: visible MP/HUD/status feedback, toggleSpell during wallet checking, and 0-MP 0-cooldown casting
  const mpClasses = new Set();
  const castClasses = new Set();
  const nodes = {
    'mp-value': { textContent: '' },
    'mp-bar': {
      style: {},
      classList: {
        toggle: (c, f) => (f ? mpClasses.add(c) : mpClasses.delete(c)),
        contains: c => mpClasses.has(c),
      },
    },
    'magic-badges': { textContent: '' },
    'magic-selection': { textContent: '' },
    'magic-cast': {
      disabled: true, textContent: '', title: '',
      classList: {
        toggle: (c, f) => (f ? castClasses.add(c) : castClasses.delete(c)),
        contains: c => castClasses.has(c),
      },
    },
    'manual-cast-status': { textContent: '' },
    'status': { textContent: '' },
  };
  const spellButtons = Object.keys(SPELLS).map(id => ({
    dataset: { spell: id },
    disabled: true,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
  }));
  const document = {
    getElementById: id => nodes[id] || null,
    querySelector: () => null,
    querySelectorAll: sel => (sel === '[data-spell]' ? spellButtons : []),
  };
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document, SPELLS, comboArtFor,
    THREE: { Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } applyQuaternion() { return this; } } },
  });
  const combat = harness();
  const sounds = [], feedbacks = [];
  let walletCastCalls = 0;
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    infinitiveMagic: false,
    ready: true,
    magic: combat.magic,
    dodge: { active: false },
    spell: 'lightning',
    selectedSpells: ['lightning'],
    magicLevel: 1,
    map: {},
    player: {
      _position: { x: 1, y: 0, z: 2, clone() { return { x: 1, y: 0, z: 2 }; } },
      _rotation: {},
      GetComponent: () => ({ IsAlive: () => true, _stateMachine: { _currentState: { Name: 'idle' } } }),
    },
    voiceWallet: {
      syncKey() {},
      wallet: walletData(0),
      checking: 1,
      busy: false,
      pending: null,
      error: '',
      cast: async () => { walletCastCalls++; return false; },
    },
    guard: { release() {} },
    sound: { play: name => sounds.push(name), speakAttack() {} },
    feedback: { show: (...args) => feedbacks.push(args) },
    saveCheckpoint() {},
  });

  // Enable via Ctrl+Alt+M (even while voiceWallet.checking === 1)
  let prevented = 0;
  game.toggleInfinitiveMagic({ code: 'KeyM', ctrlKey: true, altKey: true, preventDefault() { prevented++; } });
  assert.equal(game.infinitiveMagic, true);
  assert.equal(prevented, 1);
  assert.equal(nodes['mp-value'].textContent, '∞ / 100');
  assert.equal(nodes['mp-bar'].style.width, '100%');
  assert.equal(mpClasses.has('is-infinitive'), true);
  assert.equal(nodes['magic-badges'].textContent, 'Infinitive Magic Mode');
  assert.equal(nodes['magic-cast'].disabled, false);
  assert.equal(nodes['magic-cast'].textContent, 'Cast: free (X)');
  assert.match(nodes['status'].textContent, /Infinitive Magic Mode enabled/);
  assert.equal(sounds.includes('uiClick'), true);
  assert.equal(feedbacks.length, 1);
  assert.equal(feedbacks[0][1], 'INFINITIVE MAGIC ON');

  // Spell toggling works while checking > 0 in Infinitive Magic Mode
  assert.equal(game.toggleSpell('fireball'), true);
  assert.deepEqual(Array.from(game.selectedSpells), ['lightning', 'fireball']);

  // Free casting works twice back-to-back with 0 MP and 0 cooldown
  assert.equal(await game.castMagic(), true);
  assert.equal(game.magic.cooldown, 0);
  assert.equal(await game.castMagic(), true);
  assert.equal(game.magic.cooldown, 0);
  assert.equal(walletCastCalls, 0);

  // Toggling off restores normal 0 / 100 MP HUD & disables cast button
  game.voiceWallet.checking = 0;
  game.toggleInfinitiveMagic({ code: 'KeyM', ctrlKey: true, altKey: true, preventDefault() { prevented++; } });
  assert.equal(game.infinitiveMagic, false);
  assert.equal(nodes['mp-value'].textContent, '0 / 100');
  assert.equal(nodes['mp-bar'].style.width, '0%');
  assert.equal(mpClasses.has('is-infinitive'), false);
  assert.equal(nodes['magic-cast'].disabled, true);
  assert.match(nodes['status'].textContent, /Infinitive Magic Mode disabled/);
});

test('buildCloudArtCatalog exposes 18 unique arts with cheapest recipes, gated by available MP or Free Mode', async () => {
  const catalog = buildCloudArtCatalog();
  assert.equal(catalog.length, 18);
  assert.equal(CLOUD_ART_CATALOG.length, 18);
  assert.equal(new Set(catalog.map(a => a.id)).size, 18);
  assert.equal(catalog.filter(a => a.tier === 'base').length, 5);
  assert.equal(catalog.filter(a => a.tier === 'combo').length, 12);
  assert.equal(catalog.filter(a => a.tier === 'ultimate').length, 1);

  const byId = Object.fromEntries(catalog.map(a => [a.id, a]));
  assert.equal(byId['blade-barrage'].cost, 27);
  assert.equal(byId['almighty-push'].cost, 27);
  assert.equal(byId['susanoo-mecha'].cost, 42);
  assert.equal(byId['aurora-excalibur'].cost, 62);
  assert.equal(byId['infinite-void'].cost, 72);
  assert.equal(byId['global-deployment'].cost, 87);

  for (const art of catalog) {
    if (art.tier === 'combo') assert.equal(comboArtFor(art.spells)?.id, art.id);
    if (art.tier === 'base') assert.equal(art.spells.length, 1);
    if (art.tier === 'ultimate') assert.equal(art.spells.length, 5);
  }

  assert.equal(availableCloudArts(0, false).length, 0);
  assert.equal(availableCloudArts(12, false).length, 1);
  assert.equal(availableCloudArts(27, false).length, 7);
  assert.equal(availableCloudArts(72, false).length, 17);
  assert.equal(availableCloudArts(87, false).length, 18);
  assert.equal(availableCloudArts(0, true).length, 18);

  // Exercise Game.prototype.selectCloudArt, cycleCloudArt, setMagicTab, and castIfSelected
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const nodes = {
    'mp-value': { textContent: '' },
    'mp-bar': { style: {}, classList: { toggle() {} } },
    'magic-badges': { textContent: '' },
    'magic-selection': { textContent: '' },
    'magic-cast': { disabled: true, textContent: '', title: '', classList: { toggle() {} } },
    'status': { textContent: '' },
  };
  const spellButtons = Object.keys(SPELLS).map(id => ({
    dataset: { spell: id },
    attrs: {},
    disabled: false,
    setAttribute(k, v) { this.attrs[k] = v; },
  }));
  const tabButtons = ['ready', 'base', 'combo', 'ultimate'].map(tab => ({
    dataset: { magicTab: tab },
    textContent: tab,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
  }));
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: {
      getElementById: id => nodes[id] || null,
      querySelector: sel => (sel === '[data-magic-tab="ready"]' ? tabButtons[0] : null),
      querySelectorAll: sel => (sel === '[data-spell]' ? spellButtons : sel === '[data-magic-tab]' ? tabButtons : []),
    },
    SPELLS, comboArtFor, CLOUD_ART_CATALOG, availableCloudArts, canonicalSpellKey, FULL_RELEASE_RANGE: 128,
    THREE: { Vector3: class { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } applyQuaternion() { return this; } } },
  });

  const combat = harness();
  let castCalls = 0;
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    infinitiveMagic: false,
    magicTab: 'ready',
    ready: true,
    magic: combat.magic,
    dodge: { active: false },
    spell: 'lightning',
    selectedSpells: ['lightning'],
    voiceWallet: { syncKey() {}, wallet: walletData(35), checking: 0, busy: false, pending: null },
    sound: { play() {}, speakAttack() {} },
    saveCheckpoint() {},
    castMagic() { castCalls++; return true; },
  });

  // At 35 MP: lightning(12), fireball(15), storm(15), frost(20), shockwave(25), blade-barrage(27), almighty-push(27), singularity(32), omniscience(35) => 9 arts
  assert.equal(availableCloudArts(35, false).length, 9);
  game.setMagicTab('combo');
  assert.equal(game.magicTab, 'combo');
  assert.equal(tabButtons[2].attrs['aria-selected'], 'true');
  assert.equal(tabButtons[0].textContent, 'Ready (9)');

  // Selecting an already-selected art with castIfSelected casts immediately
  assert.equal(game.selectCloudArt(byId['blade-barrage'], { castIfSelected: true }), true);
  assert.deepEqual(Array.from(game.selectedSpells), ['lightning', 'fireball']);
  assert.equal(castCalls, 0);
  assert.equal(game.selectCloudArt(byId['blade-barrage'], { castIfSelected: true }), true);
  assert.equal(castCalls, 1);

  // Cycling at 35 MP stays within affordable pool
  assert.equal(game.cycleCloudArt(1), true);
  assert.equal(canonicalSpellKey(game.selectedSpells), canonicalSpellKey(byId['almighty-push'].spells));

  // Infinitive Magic Mode unlocks all 18 arts even at 0 MP
  game.voiceWallet.wallet.balance = 0;
  game.infinitiveMagic = true;
  game.updateMagicUI();
  assert.equal(tabButtons[0].textContent, 'Ready (18)');
  game.selectCloudArt(byId['global-deployment']);
  assert.equal(game.cycleCloudArt(1), true);
  assert.equal(canonicalSpellKey(game.selectedSpells), canonicalSpellKey(catalog[0].spells));
});

test('HealthComponent._UpdateUI ignores enemies so killing monsters via magic never zeroes hero HP bar', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const baseHealthSrc = readFileSync(new URL('../src/health-component.js', import.meta.url), 'utf8')
    .replace(/import\s+\{entity\}\s+from\s+"\.\/entity\.js";\s*/g, '')
    .replace(/export\s+const\s+health_component\s*=/g, 'const health_component =');
  const v2HealthSrc = main.match(/class HealthComponent extends health_component\.HealthComponent[\s\S]*?(?=\nclass EquipWeapon)/)[0];

  const dom = {
    'health-bar': { style: { width: '' } },
    'health-value': { textContent: '' },
    'stats-strength': { innerText: '' },
    'stats-wisdomness': { innerText: '' },
    'stats-benchpress': { innerText: '' },
    'stats-curl': { innerText: '' },
    'stats-experience': { innerText: '' },
    'home-button': { textContent: '', classList: { add() {} } },
  };
  const HealthComponent = runInNewContext(
    `${baseHealthSrc}\n${v2HealthSrc}\nHealthComponent;`,
    {
      entity: { Component: class { constructor() {} InitComponent() {} _RegisterHandler() {} Broadcast() {} FindEntity() { return { GetComponent: () => ({ Spawn() {} }) }; } GetComponent() { return { _target: {} }; } } },
      document: { getElementById: id => dom[id] || null },
      THREE: { Vector3: class { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } add() { return this; } clone() { return new this.constructor(); } } },
    },
  );

  const mockGame = {
    progressChanging: false,
    dodge: { active: false },
    guard: { active: false },
    sound: { play() {} },
    feedback: { show() {}, flash() {} },
    status() {},
  };
  const makeActor = () => ({ _position: new Object({ x: 0, z: 0, clone: () => ({ add: () => ({}) }) }), _rotation: {}, GetComponent: () => null, Broadcast() {} });
  const player = new HealthComponent({
    updateUI: true, health: 100, maxHealth: 100, strength: 50,
    wisdomness: 50, benchpress: 1, curl: 1, experience: 0, level: 1, game: mockGame,
  });
  player._parent = makeActor();
  player.InitComponent();
  assert.equal(dom['health-bar'].style.width, '100%');
  assert.equal(dom['health-value'].textContent, '100 / 100');

  const monster = new HealthComponent({
    health: 480, maxHealth: 480, strength: 16,
    wisdomness: 5, benchpress: 1, curl: 1, experience: 0, level: 1, game: mockGame,
  });
  monster._parent = makeActor();
  monster.InitComponent();
  assert.equal(dom['health-bar'].style.width, '100%', 'spawning enemy must not overwrite hero HP bar');
  assert.equal(dom['health-value'].textContent, '100 / 100');

  // Lethal hit on monster (same path as Ultra Magic defeat / Combo / Base magic)
  monster._OnDamage({ value: 480, attacker: player._parent });
  assert.equal(monster._health, 0);
  assert.equal(player._health, 100);
  assert.equal(dom['health-bar'].style.width, '100%', 'monster death must not zero hero #health-bar');
  assert.equal(dom['health-value'].textContent, '100 / 100', 'monster death must not zero hero #health-value');
});

test('all 18 Cloud Arts strictly damage enemy targets and never harm the player', () => {
  const hitLog = [];
  const enemyTargets = [
    { id: 'enemy-1', x: 0, z: 10, boss: false },
    { id: 'enemy-2', x: 12, z: 18, boss: true },
  ];
  let healCalls = 0;
  let playerHp = 100;
  const combat = new MagicCombat({
    power: () => 50,
    targets: () => enemyTargets,
    canWalk: () => true,
    clear: () => true,
    waveClear: () => true,
    damage: target => { hitLog.push(target.id); assert.notEqual(target.id, 'player'); },
    defeat: target => { hitLog.push(target.id); assert.notEqual(target.id, 'player'); },
    slow: () => {},
    push: () => {},
    effect: () => {},
    recover: () => true,
    heal: () => { healCalls++; playerHp = Math.min(100, playerHp + 35); return true; },
  });

  assert.equal(CLOUD_ART_CATALOG.length, 18);
  let damagingArts = 0;
  for (const art of CLOUD_ART_CATALOG) {
    combat.cooldown = 0;
    combat.clearProjectiles();
    const beforeHits = hitLog.length;
    const beforeHeals = healCalls;
    const ok = art.spells.length > 1
      ? combat.castCombination(art.spells, 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true)
      : combat.cast(art.spells[0], 1, { x: 0, z: 0 }, { x: 0, z: 1 }, () => true);
    assert.equal(ok, true, `${art.id} should cast cleanly`);
    for (let step = 0; step < 70; step++) combat.update(0.1);
    if (art.id === 'shockwave') {
      assert.equal(healCalls, beforeHeals + 1);
    } else {
      damagingArts++;
      assert.ok(hitLog.length > beforeHits, `${art.id} should deal damage to enemy targets`);
    }
    assert.equal(playerHp, 100, `${art.id} must never reduce player HP`);
  }
  assert.equal(damagingArts, 17);
  assert.ok(hitLog.every(id => id.startsWith('enemy-')));
});
