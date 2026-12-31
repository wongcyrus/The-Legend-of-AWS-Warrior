import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { GameApi, QUEST_KEY, MARKS_RESET_KEY } from '../v2/api.js';
import { renderMarkdown, classifyInlineCode } from '../v2/markdown.js';
import { MAPS, isMapWalkable } from '../v2/maps.js';
import { GuideRotation, allMapGuides } from '../v2/guide-rotation.js';
import { clearShot } from '../v2/monsters.js';
import { createRenderer, WebGLUnavailableError } from '../v2/renderer.js';
import { findMeleeTargets, findMovementBlockers, MELEE_RANGE } from '../v2/combat.js';
import { GuidePatrol, GUIDE_ROAM_RADIUS, GUIDE_WALK_SPEED } from '../v2/guides.js';
import { findMonsterSpawn, MonsterRespawns } from '../v2/spawning.js';
import { spatial_hash_grid } from '../src/spatial-hash-grid.js';
import {
  BUILDINGS, GUIDES, ENEMY_SPAWNS, LAKE, PLAYER_SPAWN, WORLD_LIMIT,
  seededRandom, createScenery, isPath, isWalkable, regionAt,
} from '../v2/layout.js';

function storage(initial = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
}

const PY_QUEST_KEY = `${QUEST_KEY}:python:sample`;

function makeWsCtor(handler) {
  return class FakeWs {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this._listeners = {};
      queueMicrotask(() => {
        this.readyState = 1;
        for (const fn of this._listeners.open || []) fn();
      });
    }
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
    removeEventListener(type, fn) {
      this._listeners[type] = (this._listeners[type] || []).filter(f => f !== fn);
    }
    close() { this.readyState = 3; }
    send(raw) {
      const frame = JSON.parse(raw);
      const reply = payload => {
        for (const fn of [...(this._listeners.message || [])]) {
          fn({ data: JSON.stringify(payload) });
        }
      };
      const fail = () => {
        for (const fn of [...(this._listeners.error || [])]) fn(new Error('WS error'));
      };
      Promise.resolve(handler(frame, reply, fail)).catch(fail);
    }
  };
}

function api(wsHandler, initial = {}, fetcher = undefined, token = 'example-jwt') {
  let currentToken = token;
  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    storage: storage(initial),
    keys: storage(),
    getToken: () => currentToken,
    fetcher,
    WebSocketCtor: makeWsCtor(wsHandler),
  });
  client.setToken = next => { currentToken = next; };
  return client;
}

const task = { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic', instruction: 'Create SQS queue.' };
const response = body => ({ ok: true, json: async () => body });

test('talking without signing in opens a clear reminder instead of contacting the NPC or reopening a saved task', () => {
  const keys = storage();
  let currentToken = null;
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: keys,
    getStoredTokens: () => (currentToken ? { idToken: currentToken } : null),
  });
  let reminders = 0, requests = 0, instructions = 0, status;
  const guide = { Broadcast: () => { requests++; } };
  const game = {
    getAuthToken: Game.prototype.getAuthToken,
    api: { quest: null }, nearbyGuide: () => guide, renderer: { domElement: { focus() {} } },
    status: message => { status = message; }, showKeyDialog: message => {
      reminders++;
      assert.match(message, /Sign in first/);
    }, showInstructions: () => { instructions++; },
  };
  for (const tok of [null, '', '   ']) {
    currentToken = tok;
    Game.prototype.talkToGuide.call(game);
  }
  assert.equal(reminders, 3);
  assert.equal(requests, 0);
  game.api.quest = task;
  game.nearbyGuide = () => null;
  Game.prototype.talkToGuide.call(game);
  assert.equal(reminders, 3);
  assert.equal(instructions, 0);
  assert.match(status, /Mission details/);
  game.nearbyGuide = () => guide;
  Game.prototype.talkToGuide.call(game);
  assert.equal(reminders, 4);
  assert.equal(instructions, 0);
  game.api.quest = null;
  game.nearbyGuide = () => null;
  Game.prototype.talkToGuide.call(game);
  assert.match(status, /Walk closer/);
  assert.equal(reminders, 4);
  currentToken = 'example-jwt';
  game.nearbyGuide = () => guide;
  Game.prototype.talkToGuide.call(game);
  assert.equal(requests, 1);
  game.api.quest = task;
  Game.prototype.talkToGuide.call(game);
  assert.equal(instructions, 1);
});

test('the account dialog focuses Sign In or AWS credentials, clears held movement and dodge, and safely reuses an open dialog', () => {
  const keys = storage();
  let currentToken = '';
  let currentUser = null;
  let opened = 0, signInFocused = 0, credFocused = 0;
  const dialog = { open: false, showModal() { this.open = true; opened++; } };
  const signInBtn = { hidden: false, focus: () => { signInFocused++; } };
  const signOutBtn = { hidden: true };
  const credInput = { value: '', focus: () => { credFocused++; } };
  const emailEl = { textContent: '' };
  const submitBtn = { hidden: true };
  const help = {};
  const document = {
    getElementById: id => ({
      'key-dialog': dialog,
      'auth-signin-btn': signInBtn,
      'auth-signout-btn': signOutBtn,
      'auth-account-email': emailEl,
      'aws-credentials': credInput,
      'save-key-submit': submitBtn,
      'key-help': help,
    })[id],
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: keys,
    document,
    getStoredTokens: () => (currentToken ? { idToken: currentToken } : null),
    getCurrentUser: () => currentUser,
  });
  const held = { forward: true, backward: false, space: true };
  const game = {
    getAuthToken: Game.prototype.getAuthToken,
    dodge: { remaining: 0.2 }, guard: { held: true, release() { this.held = false; } },
    player: { GetComponent: () => ({ _keys: held }) },
  };
  Game.prototype.showKeyDialog.call(game, 'Sign in first.');
  assert.equal(help.textContent, 'Sign in first.');
  assert.equal(emailEl.textContent, 'Not signed in');
  assert.equal(signInBtn.hidden, false);
  assert.equal(signOutBtn.hidden, true);
  assert.equal(submitBtn.hidden, true);
  assert.equal(game.dodge.remaining, 0);
  assert.equal(game.guard.held, false);
  assert.ok(Object.values(held).every(value => value === false));
  assert.equal(opened, 1);
  assert.equal(signInFocused, 1);

  currentToken = 'example-jwt';
  currentUser = { email: 'alice@example.edu', isTeacher: false };
  Game.prototype.showKeyDialog.call(game);
  assert.match(help.textContent, /Sign in with your approved account/);
  assert.equal(emailEl.textContent, 'Signed in as alice@example.edu');
  assert.equal(signInBtn.hidden, true);
  assert.equal(signOutBtn.hidden, false);
  assert.equal(submitBtn.hidden, false);
  assert.equal(opened, 1);
  assert.equal(credFocused, 1);
});

test('V2 displays both supplied logos from the shared branding directory with accessible image labels', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  for (const name of ['hkiit-logo.png', 'it114115-logo.png']) {
    assert.ok(existsSync(new URL('../resources/branding/' + name, import.meta.url)));
    assert.equal(existsSync(new URL('../' + name, import.meta.url)), false);
    assert.match(html, new RegExp(`<img src="\\./resources/branding/${name.replace('.', '\\.')}" alt="[^"]+" width="\\d+" height="\\d+">`));
  }
});

test('the game title uses the supplied 2025 AWS logo SVG while keeping Warrior as text', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const svgUrl = new URL('../resources/branding/aws-logo.svg', import.meta.url);
  assert.ok(existsSync(svgUrl));
  assert.equal(existsSync(new URL('../resources/branding/aws-logo.webp', import.meta.url)), false);
  const svg = readFileSync(svgUrl, 'utf8');
  assert.match(svg, /fill="#ff6200"/);
  assert.match(svg, /fill="#161d26"/);
  assert.match(html, /<h1><img class="aws-title-logo" src="\.\/resources\/branding\/aws-logo\.svg" alt="AWS" width="713" height="476"> Warrior /);
  assert.match(html, /<title>AWS Warrior - V2<\/title>/);
  assert.match(html, /Warrior <span>V2<\/span>/);
  assert.doesNotMatch(html, /\bbeta\b/i);
});

test('V2 versions the entry point and new combat dependency to avoid stale cached exports', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(html, /src="\.\/v2\/main\.js\?v=[^"]+" type="module"/);
  assert.match(main, /import \{ findMeleeTargets, findMovementBlockers \} from "\.\/combat\.js\?v=[^"]+";/);
});

test('Adventure rewards panel is removed without removing weapons or village progress', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /Adventure rewards|adventure-journal|weapon-finish/);
  assert.doesNotMatch(main, /getElementById\("weapon-finish"\)/);
  assert.match(html, /id="village-progress"/);
  assert.match(html, /id="weapon-bar"/);
  assert.match(main, /Sword: "1", Axe: "2", Unarmed: "0"/);
});

test('V2 ignores mouse picking and only a non-repeated E outside a dialog requests a task', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class BasicCharacterControllerInput[\s\S]*?(?=\nclass SpatialGridController)/)[0];
  const movement = [];
  let interactions = 0, jumps = 0, prevented = 0;
  const Input = runInNewContext(source + '\nBasicCharacterControllerInput;', {
    player_input: {
      BasicCharacterControllerInput: class {
        constructor() { this._keys = { space: false }; }
        _onMouseUp() { assert.fail('V2 must not invoke the Classic mouse picker'); }
        _onKeyDown(event) { movement.push(event.code); }
        _onKeyUp() {}
      },
    },
  });
  const input = new Input();
  input._params = { game: { talkToGuide: () => { interactions++; }, tryJump: () => { jumps++; }, guard: { release() {} } } };
  for (const button of [0, 1, 2]) {
    input._onMouseUp({ button, target: { closest: () => null } });
  }
  assert.equal(interactions, 0);
  const press = (code, { repeat = false, closest = () => null } = {}) => input._onKeyDown({
    code, repeat, target: { closest }, preventDefault: () => { prevented++; },
  });
  press('KeyG');
  assert.equal(interactions, 1);
  assert.equal(prevented, 1);
  press('KeyG', { repeat: true });
  for (const tag of ['input', 'select', 'dialog']) {
    press('KeyG', { closest: selector => selector.includes(tag) ? {} : null });
  }
  assert.equal(interactions, 1);
  press('KeyG', { closest: selector => selector.includes('button') ? {} : null });
  assert.equal(interactions, 2);
  press('KeyW');
  press('Space');
  press('KeyJ');
  assert.ok(movement.includes('KeyW'));
  assert.equal(jumps, 1);
  assert.equal(input._keys.space, true);
  input._onKeyUp({ code: 'KeyJ' });
  assert.equal(input._keys.space, false);
  assert.doesNotMatch(main, /PickableComponent|pickerPanel|intersectObjects/);
});

test('guides wander within their home area without crossing blocked terrain', () => {
  const canStep = (x, z) => x >= 0 && z >= 0;
  const patrol = new GuidePatrol({ home: { x: 2, z: 2 }, canStep, random: seededRandom(42) });
  let moved = false;
  for (let i = 0; i < 3000; i++) {
    const before = patrol.position;
    patrol.update(0.1);
    assert.ok(canStep(patrol.position.x, patrol.position.z));
    assert.ok(Math.hypot(patrol.position.x - 2, patrol.position.z - 2) <= GUIDE_ROAM_RADIUS + 0.001);
    assert.ok(Math.hypot(patrol.position.x - before.x, patrol.position.z - before.z) <= GUIDE_WALK_SPEED * 0.1 + 0.001);
    moved ||= patrol.walking;
  }
  assert.ok(moved);
});

test('guides pause during interaction and resume the same route afterward', () => {
  const patrol = new GuidePatrol({ home: { x: 0, z: 0 }, canStep: () => true, random: () => 0 });
  patrol.wait = 0;
  patrol.update(0.1);
  const before = { ...patrol.position };
  const target = patrol.target;
  for (let i = 0; i < 50; i++) patrol.update(0.1, true);
  assert.deepEqual(patrol.position, before);
  assert.equal(patrol.walking, false);
  assert.equal(patrol.target, target);
  patrol.update(0.1);
  assert.notDeepEqual(patrol.position, before);
  assert.equal(patrol.walking, true);
});

test('guides stop at newly blocked steps and never jump after long frames', () => {
  let blocked = false;
  const patrol = new GuidePatrol({ home: { x: 0, z: 0 }, canStep: () => !blocked, random: () => 0 });
  patrol.wait = 0;
  patrol.update(10);
  assert.ok(Math.hypot(patrol.position.x, patrol.position.z) <= GUIDE_WALK_SPEED * 0.1 + 0.001);
  blocked = true;
  const before = { ...patrol.position };
  patrol.update(0.1);
  assert.deepEqual(patrol.position, before);
  assert.equal(patrol.walking, false);
  assert.equal(patrol.target, null);
});

test('replacement monsters spawn randomly on walkable land away from the village and actors', () => {
  const player = { x: 90, z: -85 }, occupied = [{ x: -110, z: -80 }];
  const scenery = createScenery();
  const canWalk = (x, z) => isWalkable(x, z, 1.5, scenery.trees);
  const random = seededRandom(123);
  const positions = new Set();
  for (let i = 0; i < 100; i++) {
    const point = findMonsterSpawn({ canWalk, player, occupied, random });
    assert.ok(point);
    assert.ok(canWalk(point.x, point.z));
    assert.ok(Math.abs(point.x) >= 62 || Math.abs(point.z) >= 50);
    assert.ok(Math.hypot(point.x - player.x, point.z - player.z) >= 45);
    assert.ok(Math.hypot(point.x - occupied[0].x, point.z - occupied[0].z) >= 10);
    positions.add(JSON.stringify(point));
  }
  assert.equal(positions.size, 100);
});

test('unsafe spawn attempts are bounded instead of creating monsters in blocked terrain', () => {
  let attempts = 0;
  assert.equal(findMonsterSpawn({
    canWalk: () => { attempts++; return false; },
    player: { x: 0, z: 0 }, occupied: [], random: () => 1,
  }), null);
  assert.equal(attempts, 100);
});

test('monster replenishment waits, deduplicates deaths and retries when no safe position exists', () => {
  const queue = new MonsterRespawns(() => 0);
  const monster = {};
  queue.schedule(monster);
  queue.schedule(monster);
  assert.equal(queue.pending.size, 1);
  queue.update(7, () => assert.fail('Respawned before its delay'));
  let attempts = 0;
  queue.update(1, () => { attempts++; return false; });
  assert.equal(attempts, 1);
  assert.equal(queue.pending.size, 1);
  queue.update(0.5, () => assert.fail('Retried without waiting'));
  queue.update(0.5, actor => { assert.equal(actor, monster); return true; });
  assert.equal(queue.pending.size, 0);
  queue.schedule(monster);
  assert.equal(queue.pending.size, 1);
});

test('melee reaches monsters across V2 grid boundaries at collision distance', () => {
  for (const [x, z] of [[0, 85.5], [0, 87], [-85.5, 0], [87, -85.5]]) {
    for (const [dx, dz] of [[0, -4.2], [4.2, 0], [0, 4.2], [-4.2, 0]]) {
      const grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
      const attacker = { _position: { x, z } };
      const target = { _position: { x: x + dx, z: z + dz } };
      for (const actor of [attacker, target]) {
        grid.NewClient([actor._position.x, actor._position.z], [1, 1]).entity = actor;
      }
      assert.deepEqual(findMeleeTargets(grid, attacker).map(client => client.entity), [target]);
    }
  }
});

test('melee excludes its attacker and actors beyond actual weapon reach', () => {
  const grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
  const attacker = { _position: { x: 0, z: 0 } };
  const target = { _position: { x: MELEE_RANGE, z: 0 } };
  const far = { _position: { x: MELEE_RANGE + 0.1, z: 0 } };
  const diagonal = { _position: { x: MELEE_RANGE, z: MELEE_RANGE } };
  for (const actor of [attacker, target, far, diagonal]) {
    grid.NewClient([actor._position.x, actor._position.z], [1, 1]).entity = actor;
  }
  assert.deepEqual(findMeleeTargets(grid, attacker).map(client => client.entity), [target]);
});

test('close-range monsters at collision or melee standoff distance are hit reliably and consecutive swings reset timing', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class SpatialGridController[\s\S]*?(?=\nclass QuestComponent)/)[0];
  const { SpatialGridController, AttackController } = runInNewContext(
    source + '\n({ SpatialGridController, AttackController });',
    {
      spatial_grid_controller: { SpatialGridController: class { FindNearbyEntities() { return []; } } },
      attack_controller: { AttackController: class { constructor(p) { this._params = p; this._timeElapsed = 0; this._action = null; } } },
      WEAPONS: { Sword: { damage: 1.2, speed: 1.35 } },
      findMeleeTargets,
      clearShot: () => true,
      THREE: {
        Vector3: class {
          constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
          applyQuaternion() { return this; }
          lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
          normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
        },
      },
    }
  );

  const grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
  const player = {
    _position: { x: 0, z: 0 },
    _rotation: {},
    GetComponent(name) {
      if (name === 'EquipWeapon') return { Name: 'Sword' };
      if (name === 'BasicCharacterController') return { _params: { world: { canWalk: () => true } } };
      return null;
    },
  };
  const closeOffCenterMonster = {
    _position: { x: 2.6, z: 2.2 }, // distance ~3.4, ~40 deg off-center (previously missed by dot >= 0.9!)
    GetComponent(name) {
      if (name === 'HealthComponent') return { IsAlive: () => true };
      if (name === 'NPCController') return { profile: { range: 6, reach: 5.5 } };
      return null;
    },
    Broadcast(msg) { hits.push({ target: 'close', value: msg.value }); },
  };
  const standoffYeti = {
    _position: { x: 0, z: 7.2 }, // Yeti attacks from 7.0; player must be able to counter-hit it!
    GetComponent(name) {
      if (name === 'HealthComponent') return { IsAlive: () => true };
      if (name === 'NPCController') return { profile: { range: 7, reach: 7 } };
      return null;
    },
    Broadcast(msg) { hits.push({ target: 'yeti', value: msg.value }); },
  };
  for (const actor of [player, closeOffCenterMonster, standoffYeti]) {
    grid.NewClient([actor._position.x, actor._position.z], [1, 1]).entity = actor;
  }

  const gridCtrl = new SpatialGridController();
  gridCtrl._parent = player;
  gridCtrl._grid = grid;

  let hits = [];
  const attackCtrl = new AttackController({ timing: 0.7 });
  attackCtrl._parent = player;
  attackCtrl.GetComponent = name => {
    if (name === 'SpatialGridController') return gridCtrl;
    if (name === 'HealthComponent') return { _params: { strength: 50 } };
    return null;
  };

  // First swing crosses timing 0.7 -> hits both the close off-center monster and the standoff Yeti
  attackCtrl._OnAnimAction({ action: 'attack', time: 0.2 });
  attackCtrl._OnAnimAction({ action: 'attack', time: 0.75 });
  assert.equal(hits.length, 2);

  // Consecutive swing (holding Space or immediate re-swing where action stays 'attack' and time resets to 0.1)
  hits = [];
  attackCtrl._OnAnimAction({ action: 'attack', time: 0.1 });
  attackCtrl._OnAnimAction({ action: 'attack', time: 0.75 });
  assert.equal(hits.length, 2);
});

function context(extensions = {}) {
  return { getExtension: name => extensions[name] || null };
}

test('movement lets overlapping actors separate without allowing deeper penetration or missed grid-boundary collisions', () => {
  for (const [x, z] of [[0, 85.5], [0, 87], [-85.5, 0], [87, -85.5]]) {
    const grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
    const actor = { _position: { x, z } };
    const other = { _position: { x, z: z - 3.5 }, GetComponent: () => ({ IsAlive: () => true }) };
    grid.NewClient([x, z], [1, 1]).entity = actor;
    grid.NewClient([x, z - 3.5], [1, 1]).entity = other;
    assert.deepEqual(findMovementBlockers(grid, actor, { x, z: z + 0.1 }), []);
    assert.deepEqual(findMovementBlockers(grid, actor, { x, z: z - 0.1 }), [other]);
    assert.deepEqual(findMovementBlockers(grid, actor, { x: x + 0.1, z }), []);
    assert.deepEqual(findMovementBlockers(grid, actor, { x, z: z + 1 }), []);
    assert.deepEqual(findMovementBlockers(grid, actor, { x, z: z + 0.4 }, { x, z: z + 1 }), [other]);
    other.GetComponent = () => ({ IsAlive: () => false });
    assert.deepEqual(findMovementBlockers(grid, actor, { x, z: z - 0.1 }), []);
    other.GetComponent = () => undefined;
    assert.deepEqual(findMovementBlockers(grid, actor, { x, z: z - 0.1 }), [other]);
  }
});

test('movement blocks entry into a new actor, allows escape from exact overlap and respects a second blocker', () => {
  const grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
  const actor = { _position: { x: 0, z: 0 } };
  const other = { _position: { x: 0, z: -4.1 }, GetComponent: () => undefined };
  const client = grid.NewClient([0, -4.1], [1, 1]);
  client.entity = other;
  assert.deepEqual(findMovementBlockers(grid, actor, { x: 0, z: -0.2 }), [other]);
  other._position.z = 0;
  client.position = [0, 0]; grid.UpdateClient(client);
  assert.deepEqual(findMovementBlockers(grid, actor, { x: 0, z: 0.1 }), []);
  const second = { _position: { x: 0, z: 4.1 }, GetComponent: () => undefined };
  grid.NewClient([0, 4.1], [1, 1]).entity = second;
  assert.deepEqual(findMovementBlockers(grid, actor, { x: 0, z: 0.2 }), [second]);
});

test('V2 player and NPC movement use overlap escape while retaining terrain collisions', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  for (const [name, next, namespace] of [
    ['BasicCharacterController', 'BasicCharacterControllerInput', 'player_entity'],
    ['NPCController', 'EnemyAttackController', 'npc_entity'],
  ]) {
    const source = main.match(new RegExp(`class ${name} extends[\\s\\S]*?(?=\\nclass ${next})`))[0];
    const Controller = runInNewContext(source + `\n${name};`, {
      [namespace]: { [name]: class { _FindIntersections() { assert.fail('Inherited collision locks overlaps'); } } },
      findMovementBlockers, clearShot,
    });
    const controller = new Controller();
    const actor = { _position: { x: 0, z: 0 } };
    const other = { _position: { x: 0, z: -3.5 }, GetComponent: () => undefined };
    controller._parent = actor;
    controller._params = {
      world: { canWalk: () => true }, game: { grid: { FindNear: () => [{ entity: other }] } },
    };
    assert.equal(controller._FindIntersections({ x: 0, z: 0.1 }).length, 0);
    assert.equal(controller._FindIntersections({ x: 0, z: -0.1 }).length, 1);
    controller._params.world.canWalk = () => false;
    assert.equal(controller._FindIntersections({ x: 0, z: 0.1 }).length, 1);
    controller._params.world.canWalk = (x, z) => z < 2 || z > 3;
    assert.equal(controller._FindIntersections({ x: 0, z: 4 }).length, 1,
      'a clear destination beyond a wall must not allow tunnelling');
    let velocityReset = false, syncedRotation = null;
    controller._velocity = { set(x, y, z) { velocityReset = x === 0 && y === 0 && z === 0; } };
    controller._target = { position: { y: 0 }, quaternion: { id: `${name}-quat` }, lookAt() {} };
    actor.SetQuaternion = q => { syncedRotation = q; };
    assert.equal(controller._FindIntersections({ x: 0, z: 4 }).length, 1);
    assert.equal(velocityReset, true);
    assert.equal(syncedRotation, controller._target.quaternion);
    if (name === 'NPCController') {
      syncedRotation = null;
      controller.profile = { ranged: true };
      controller._input = { _keys: { forward: true } };
      controller._FindPlayer = () => ({ length: () => 1 });
      controller.FindEntity = () => ({ _position: { x: 5, z: 8 } });
      controller._OnAIWalk(0.016);
      assert.equal(syncedRotation, controller._target.quaternion);
    }
  }
});

test('renderer uses the default GPU preference and passes the context to Three.js', () => {
  const gl = context();
  const canvas = { getContext(name, options) {
    assert.equal(name, 'webgl2');
    assert.equal(options.powerPreference, 'default');
    return gl;
  } };
  class Renderer {
    constructor(options) { this.options = options; }
  }
  const result = createRenderer(Renderer, () => canvas);
  assert.equal(result.renderer.options.context, gl);
  assert.equal(result.renderer.options.canvas, canvas);
  assert.equal(result.compatibilityMode, false);
});

test('renderer retries antialiasing failures with a fresh canvas and compatibility mode', () => {
  const canvases = [];
  class Renderer {}
  const result = createRenderer(Renderer, () => {
    const canvas = { getContext: (_, options) => options.antialias ? null : context() };
    canvases.push(canvas);
    return canvas;
  });
  assert.equal(canvases.length, 2);
  assert.notEqual(canvases[0], canvases[1]);
  assert.equal(result.compatibilityMode, true);
});

test('renderer supports WebGL 1 only when instanced rendering is available', () => {
  const calls = [];
  class Renderer {}
  const result = createRenderer(Renderer, () => ({
    getContext(name) {
      calls.push(name);
      return name === 'webgl' ? context({ ANGLE_instanced_arrays: {} }) : null;
    },
  }));
  assert.deepEqual(calls, ['webgl2', 'webgl2', 'webgl']);
  assert.equal(result.compatibilityMode, true);
});

test('unsupported WebGL produces an actionable error without constructing a renderer', () => {
  for (const getContext of [
    () => null,
    () => { throw new Error('GPU unavailable'); },
    name => name === 'webgl2' ? null : context(),
  ]) {
    let constructed = 0;
    assert.throws(() => createRenderer(class {
      constructor() { constructed++; }
    }, () => ({ getContext })), WebGLUnavailableError);
    assert.equal(constructed, 0);
  }
});

test('failed renderer initialization releases its context before retrying', () => {
  let released = 0;
  let attempts = 0;
  class Renderer {
    constructor() {
      if (++attempts === 1) throw new Error('Initialization failed');
    }
  }
  const result = createRenderer(Renderer, () => ({
    getContext: () => context({ WEBGL_lose_context: { loseContext() { released++; } } }),
  }));
  assert.equal(released, 1);
  assert.equal(attempts, 2);
  assert.equal(result.compatibilityMode, true);
});

test('world generation is deterministic, varied, and clear of paths and landmarks', () => {
  const first = createScenery();
  assert.deepEqual(first, createScenery());
  assert.notDeepEqual(first, createScenery(8));
  for (const [name, placements] of Object.entries(first)) {
    assert.ok(placements.length > 30, `${name} is underpopulated`);
    for (const p of placements) {
      assert.ok(isWalkable(p.x, p.z, 5));
      assert.equal(isPath(p.x, p.z, 9), false);
    }
  }
  const random = seededRandom();
  assert.ok(Array.from({ length: 100 }, random).every(n => n >= 0 && n < 1));
});

test('player, guides and enemies spawn on walkable terrain', () => {
  assert.ok(isWalkable(...PLAYER_SPAWN));
  for (const guide of GUIDES) assert.ok(isWalkable(guide.x, guide.z), guide.name);
  for (const point of ENEMY_SPAWNS) assert.ok(isWalkable(...point), `${point}`);
});

test('buildings, water and world edges block movement, but the bridge stays open', () => {
  for (const building of BUILDINGS) assert.equal(isWalkable(building.x, building.z), false);
  assert.equal(isWalkable(LAKE.x + 12, LAKE.z), false);
  assert.equal(isWalkable(LAKE.x, LAKE.z), true);
  assert.equal(isWalkable(WORLD_LIMIT, 0), false);
  assert.equal(isWalkable(-WORLD_LIMIT, 0), false);
  assert.equal(isWalkable(0, WORLD_LIMIT), false);
});

test('map regions have distinct names', () => {
  assert.equal(regionAt(0, 20), 'Cloudhaven Village');
  assert.equal(regionAt(90, -85), 'The Crystal Ruins');
  assert.equal(regionAt(78, 56), 'Mirrorwater Lake');
  assert.equal(regionAt(-90, -80), 'Whispering Forest');
});

test('tree trunks block actors without blocking their surrounding clearings', () => {
  const trees = [{ x: -90, z: -80, scale: 1 }];
  assert.equal(isWalkable(-90, -80, 1.5, trees), false);
  assert.equal(isWalkable(-88, -80, 1.5, trees), false);
  assert.equal(isWalkable(-84, -80, 1.5, trees), true);
});

test('V2 isolates quest storage per Python lab pack', async () => {
  const client = api((frame, reply) => {
    reply({
      type: 'game_status',
      request_id: frame.requestId,
      data: { status: 'OK', task_id: task.name, filter: task.filter, task_description: task.instruction },
    });
  });
  await client.requestQuest();
  assert.deepEqual(client.quest, task);
  assert.deepEqual(JSON.parse(client.storage.getItem(PY_QUEST_KEY)), task);
});

test('default fetch uses the global receiver required by browsers for REST requests', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async function (url, options) {
    assert.equal(this, globalThis);
    assert.equal(url.pathname, '/Prod/grader-options');
    assert.equal(options.headers.Authorization, 'Bearer example-jwt');
    assert.equal(options.headers['x-api-key'], undefined);
    return response({ backends: [{ id: 'python', sources: [{ id: 'sample' }] }], defaultSource: 'sample' });
  });
  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    storage: storage(),
    keys: storage(),
    getToken: () => 'example-jwt',
  });
  const opts = await client.fetchGraderOptions();
  assert.equal(opts.backends[0].id, 'python');
  assert.equal(fetch.mock.callCount(), 1);
});

test('missing tokens never trigger a WebSocket request', async () => {
  const client = api(() => assert.fail('Unexpected WS request'));
  client.setToken('');
  await assert.rejects(client.requestQuest(), /Sign in/);
});

test('passing a quest clears V2 quest state', async () => {
  const client = api((frame, reply) => {
    reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED', message: 'Passed!' } });
  }, { [PY_QUEST_KEY]: JSON.stringify(task) });
  await client.gradeQuest();
  assert.equal(client.quest, null);
});

test('failed grading retains the same instructions and filter for the next monster kill', async () => {
  let calls = 0;
  const client = api((frame, reply) => {
    calls++;
    if (frame.intent === 'start') {
      reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'OK', task_id: task.name, filter: task.filter, task_description: task.instruction } });
    } else if (calls === 2) {
      reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'FAILED', message: 'Check failed' } });
    } else {
      reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED', message: 'Passed' } });
    }
  });
  await client.requestQuest();
  const res1 = await client.gradeQuest();
  assert.equal(res1.isSuccess, false);
  assert.equal(client.quest.name, task.name);
  assert.equal(client.quest.filter, task.filter);
  const res2 = await client.gradeQuest();
  assert.equal(res2.isSuccess, true);
  assert.equal(client.quest, null);
  assert.equal(calls, 3);
});

test('completing every task clears V2 quest state without suggesting another task', async () => {
  const client = api((frame, reply) => {
    reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED', message: 'You have completed all tasks!' } });
  }, { [PY_QUEST_KEY]: JSON.stringify(task) });
  assert.deepEqual(await client.requestQuest(), { completed: true, message: 'You have completed all tasks!' });
  assert.equal(client.quest, null);
});

test('a marks reset clears the old quest in another V2 tab on its next access', async () => {
  const client = api(() => assert.fail('Unexpected request'), { [PY_QUEST_KEY]: JSON.stringify(task) });
  client.keys.setItem(MARKS_RESET_KEY, 'reset-1');
  assert.equal(client.quest, null);
  assert.equal(client.storage.getItem(PY_QUEST_KEY), null);
  assert.equal(await client._resolveToken(), 'example-jwt');
});

test('quests accepted after a marks reset remain active', async () => {
  const client = api((frame, reply) => {
    reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'OK', task_id: task.name, filter: task.filter, task_description: task.instruction } });
  }, { [PY_QUEST_KEY]: JSON.stringify(task) });
  client.keys.setItem(MARKS_RESET_KEY, 'reset-1');
  await client.requestQuest();
  assert.deepEqual(client.quest, task);
});

test('a pending guide response cannot restore a quest after changing accounts', async () => {
  let finish;
  const client = api((frame, reply) => { finish = () => reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'OK', task_id: task.name, filter: task.filter, task_description: task.instruction } }); });
  const pending = client.requestQuest();
  await new Promise(r => setTimeout(r, 5));
  client.setToken('another-example-jwt');
  finish();
  await assert.rejects(pending, /signed-in account changed/);
  assert.equal(client.quest, null);
});

test('a pending guide response cannot restore a quest after marks were reset', async () => {
  let finish;
  const client = api((frame, reply) => { finish = () => reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'OK', task_id: task.name, filter: task.filter, task_description: task.instruction } }); });
  const pending = client.requestQuest();
  await new Promise(r => setTimeout(r, 5));
  client.keys.setItem(MARKS_RESET_KEY, 'reset-1');
  finish();
  await assert.rejects(pending, /marks were reset/);
  assert.equal(client.quest, null);
});

test('a pending grade cannot report old success or clear a new quest after reset', async () => {
  let finish;
  const client = api((frame, reply) => { finish = () => reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED' } }); },
    { [PY_QUEST_KEY]: JSON.stringify(task) });
  const pending = client.gradeQuest();
  await new Promise(r => setTimeout(r, 5));
  client.keys.setItem(MARKS_RESET_KEY, 'reset-1');
  assert.equal(client.quest, null);
  client.storage.setItem(PY_QUEST_KEY, JSON.stringify(task));
  finish();
  await assert.rejects(pending, /marks were reset/);
  assert.deepEqual(client.quest, task);
  assert.equal(client.grading, null);
});

test('an old grading response cannot clear a newly accepted quest', async () => {
  let finish;
  const client = api((frame, reply) => { finish = () => reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED' } }); },
    { [PY_QUEST_KEY]: JSON.stringify(task) });
  const pending = client.gradeQuest();
  await new Promise(r => setTimeout(r, 5));
  const next = { ...task, filter: 'stateful:sample:002_next' };
  client.storage.setItem(PY_QUEST_KEY, JSON.stringify(next));
  finish();
  await pending;
  assert.deepEqual(client.quest, next);
});

test('simultaneous monster kills share one in-flight grading request', async () => {
  let calls = 0;
  const client = api((frame, reply) => {
    calls++;
    reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'FAILED', message: 'Not yet' } });
  }, { [PY_QUEST_KEY]: JSON.stringify(task) });
  const first = client.gradeQuest();
  assert.equal(first, client.gradeQuest());
  await first;
  assert.equal(calls, 1);
});

test('a grading response cannot clear the quest after changing accounts', async () => {
  let finish;
  const client = api((frame, reply) => { finish = () => reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED' } }); },
    { [PY_QUEST_KEY]: JSON.stringify(task) });
  const pending = client.gradeQuest();
  await new Promise(r => setTimeout(r, 5));
  client.setToken('another-example-jwt');
  finish();
  await pending;
  assert.deepEqual(client.quest, task);
});

test('WS errors preserve the quest for retry', async () => {
  for (const handler of [
    (_frame, _reply, fail) => fail(),
    (frame, reply) => reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'ERROR', message: 'Backend down' } }),
  ]) {
    const client = api(handler, { [PY_QUEST_KEY]: JSON.stringify(task) });
    await assert.rejects(client.gradeQuest());
    assert.deepEqual(client.quest, task);
    assert.equal(client.grading, null);
  }
});

test('timed-out REST requests abort cleanly without losing the active quest', async () => {
  const client = api(
    () => {},
    { [PY_QUEST_KEY]: JSON.stringify(task) },
    (_, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('Aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }),
  );
  await assert.rejects(client.request('grader-options', {}, 5), /timed out/);
  assert.deepEqual(client.quest, task);
});

test('invalid quest responses and corrupt saved state fail safely', async () => {
  const client = api((frame, reply) => {
    reply({ type: 'game_status', request_id: frame.requestId, data: { status: 'OK', task_id: '', task_description: '' } });
  }, { [PY_QUEST_KEY]: '{invalid' });
  assert.equal(client.quest, null);
  await assert.rejects(client.requestQuest(), /No task instructions/);
});

test('no active quest means no grading request', async () => {
  const client = api(() => assert.fail('Unexpected WS request'));
  assert.equal(await client.gradeQuest(), null);
});

test('legacy game.html redirects to V2 and V2 assets include their licenses', () => {
  const classic = readFileSync(new URL('../game.html', import.meta.url), 'utf8');
  const beta = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(classic, /game-v2\.html/);
  assert.match(beta, /src="\.\/v2\/main\.js\?v=[^"]+"/);
  assert.doesNotMatch(beta, /Play Classic/);
  assert.doesNotMatch(beta, /id="grader-backend"/);
  assert.match(beta, /id="sound-button"/);
  assert.match(beta, /id="sound-volume"/);
  assert.match(beta, /<dialog id="task-dialog"/);
  assert.match(beta, /id="task-instructions"/);
  assert.match(beta, /id="conversation-button"/);
  assert.match(beta, /id="task-instructions"[^>]*role="region"/);
  assert.doesNotMatch(beta, /id="grade-button"|Retry quest grading/);
  assert.doesNotMatch(beta, /id="talk-button"/);
  assert.match(beta, /<kbd>G<\/kbd>\s*(?:<span[^>]*>)?Get task/);
  assert.doesNotMatch(beta, /Open chest/);
  assert.doesNotMatch(beta, /click them/i);
  const models = fileURLToPath(new URL('../v2/assets/kenney/', import.meta.url));
  const files = readdirSync(models).filter(name => name.endsWith('.glb'));
  assert.equal(files.length, 26);
  for (const file of files) {
    const bytes = readFileSync(`${models}/${file}`);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(4), 2);
    const length = bytes.readUInt32LE(12);
    const metadata = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    for (const image of metadata.images || []) {
      if (image.uri) assert.ok(existsSync(`${models}/${image.uri}`));
    }
  }
  assert.match(readFileSync(`${models}/License.txt`, 'utf8'), /Creative Commons Zero/);
});

test('GameApi WebSocket mode handles RUNNING updates, Turn 1 OK, and auto-reconnect on Turn 2', async () => {
  const sockets = [];
  class FakeWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.listeners = new Map();
      sockets.push(this);
      queueMicrotask(() => {
        this.readyState = FakeWebSocket.OPEN;
        this.emit('open', {});
      });
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      this.listeners.set(type, (this.listeners.get(type) || []).filter(cb => cb !== fn));
    }
    emit(type, evt) {
      for (const fn of [...(this.listeners.get(type) || [])]) fn(evt);
    }
    send(raw) {
      const msg = JSON.parse(raw);
      const rid = msg.requestId;
      queueMicrotask(() => {
        if (sockets.length === 1) {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: rid,
              data: { status: 'RUNNING', message: 'Deploying setup stack...' },
            }),
          });
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: rid,
              data: {
                status: 'OK',
                task_id: '104_secretsmanager_beginner',
                filter: 'stateful:game01:104_secretsmanager_beginner',
                task_description: 'Create secret my-secret.',
              },
            }),
          });
        } else {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: rid,
              data: { status: 'RUNNING', message: 'Validating AWS resources...' },
            }),
          });
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: rid,
              data: {
                status: 'COMPLETED',
                task_id: '104_secretsmanager_beginner',
                report_url: '',
              },
            }),
          });
        }
      });
    }
  }

  const statusUpdates = [];
  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'game01',
    onStatus: msg => statusUpdates.push(msg),
    storage: storage(),
    keys: storage(),
    getToken: () => 'test-jwt',
    fetcher: () => assert.fail('Should not use REST in WS mode'),
    WebSocketCtor: FakeWebSocket,
  });

  const turn1 = await client.requestQuest();
  assert.equal(turn1.task.name, '104_secretsmanager_beginner');
  assert.equal(turn1.task.filter, 'stateful:game01:104_secretsmanager_beginner');
  assert.match(statusUpdates[0], /Deploying setup stack/);

  // Simulate API Gateway 10-minute idle disconnect before student finishes in AWS Console
  sockets[0].readyState = FakeWebSocket.CLOSED;
  const turn2 = await client.gradeQuest();
  assert.equal(sockets.length, 2);
  assert.equal(turn2.isSuccess, true);
  assert.equal(client.quest, null);
  assert.match(statusUpdates[1], /Validating AWS resources/);
});

test('GameApi switches between multiple Python lab packs and reconciles disabled sources', async () => {
  const keys = storage({
    'aws-warrior:python-source': 'game99',
  });
  const sess = storage();
  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    storage: sess,
    keys,
    getToken: () => 'test-jwt',
    fetcher: async url => {
      assert.match(String(url), /\/Prod\/grader-options$/);
      return response({
        backends: [
          {
            id: 'python',
            label: 'Stateful Python',
            wsPath: '/ws',
            sources: [
              { id: 'game01', label: 'Pack 1' },
              { id: 'game02', label: 'Pack 2' },
            ],
          },
        ],
        defaultBackend: 'python',
        defaultSource: 'game01',
      });
    },
  });

  // Saved game99 is missing -> fetchGraderOptions falls back to game01.
  const opts = await client.fetchGraderOptions();
  assert.equal(opts.backends.length, 1);
  assert.equal(client.backend, 'python');
  assert.equal(client.game, 'game01');
  assert.equal(client.activeWsUrl, 'wss://example.com/ws');
  assert.equal(client.questStorageKey, `${QUEST_KEY}:python:game01`);

  // Switching source zip isolates quest cache per source pack.
  client.setSource({ source: 'game02' });
  assert.equal(client.questStorageKey, `${QUEST_KEY}:python:game02`);
});

test('GameApi surfaces WS setup failure without saving a broken quest and supports reset/skip', async () => {
  const keys = storage({ api_key: 'k1' });
  const sess = storage();
  const sent = [];

  class FakeSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      this.listeners = new Map();
      queueMicrotask(() => this.emit('open', {}));
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter(item => item !== fn));
    }
    emit(type, evt) {
      for (const fn of [...(this.listeners.get(type) || [])]) fn(evt);
    }
    send(raw) {
      const frame = JSON.parse(raw);
      sent.push(frame);
      const reply = frame.action === 'talk'
        ? { status: 'FAILED', task_id: '101_rds', message: 'CloudFormation setup failed (ROLLBACK_COMPLETE)' }
        : frame.action === 'reset'
          ? { status: 'RESET', task_id: frame.task_id, message: 'Task reset.' }
          : { status: 'OK', task_id: frame.task_id, message: 'Task skipped.' };
      queueMicrotask(() => this.emit('message', {
        data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: reply }),
      }));
    }
    close() { this.readyState = 3; }
  }

  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    backend: 'python',
    storage: sess,
    keys,
    getToken: () => 'jwt-1',
    WebSocketCtor: FakeSocket,
  });

  const setupFail = await client.requestQuest();
  assert.equal(sent[0].token, 'jwt-1');
  assert.equal(sent[0].api_key, undefined);
  assert.equal(setupFail.failed, true);
  assert.equal(setupFail.taskId, '101_rds');
  assert.match(setupFail.message, /ROLLBACK_COMPLETE/);
  assert.equal(client.quest, null);

  const resetRes = await client.resetQuest('101_rds');
  assert.equal(resetRes.status, 'RESET');
  assert.equal(sent.at(-1).action, 'reset');
  assert.equal(sent.at(-1).task_id, '101_rds');

  const skipRes = await client.skipQuest('101_rds');
  assert.equal(skipRes.status, 'OK');
  assert.equal(sent.at(-1).action, 'skip');
  assert.equal(sent.at(-1).task_id, '101_rds');
});

test('renderMarkdown formats task instructions safely without breaking snake_case identifiers', () => {
  const md = [
    '# Create an Amazon SQS Queue',
    '',
    'Create a queue named `aws-game_test_123` with **Standard** type and `visibility_timeout` = *30s*.',
    '',
    '## Steps',
    '1. Open [AWS Console](https://console.aws.amazon.com/sqs/)',
    '2. Run command:',
    '',
    '```bash',
    'aws sqs create-queue --queue-name aws-game_test_123',
    '```',
    '',
    '| Key | Value |',
    '| --- | --- |',
    '| DelaySeconds | `0` |',
    '',
    '- <script>alert(1)</script>',
    '- [bad](javascript:alert(1))',
  ].join('\n');

  const html = renderMarkdown(md);
  assert.match(html, /<h1>Create an Amazon SQS Queue<\/h1>/);
  assert.match(html, /<h2>Steps<\/h2>/);
  assert.match(html, /<code>aws-game_test_123<\/code>/);
  assert.doesNotMatch(html, /<em>test<\/em>/);
  assert.match(html, /<strong>Standard<\/strong>/);
  assert.match(html, /<em>30s<\/em>/);
  assert.match(html, /<a href="https:\/\/console\.aws\.amazon\.com\/sqs\/" target="_blank" rel="noopener noreferrer">AWS Console<\/a>/);
  assert.match(html, /<pre><code class="language-bash">aws sqs create-queue --queue-name aws-game_test_123<\/code><\/pre>/);
  assert.match(html, /<table><thead><tr><th>Key<\/th><th>Value<\/th><\/tr><\/thead><tbody><tr><td>DelaySeconds<\/td><td><code>0<\/code><\/td><\/tr><\/tbody><\/table>/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /javascript:/);
});

test('GameApi sends talk intent for start vs grade and resumes failed check-phase tasks defensively', async () => {
  const keys = storage({ api_key: 'k1' });
  const sess = storage();
  const sent = [];

  class FakeSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      this.listeners = new Map();
      queueMicrotask(() => this.emit('open', {}));
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter(item => item !== fn));
    }
    emit(type, evt) {
      for (const fn of [...(this.listeners.get(type) || [])]) fn(evt);
    }
    send(raw) {
      const frame = JSON.parse(raw);
      sent.push(frame);
      const reply = frame.intent === 'start'
        ? {
          status: 'FAILED',
          task_id: '001_sqs_queue_basic',
          current_phase: 'check',
          task_description: '# Create SQS Queue\nCreate `q-1`.',
          message: "Validation failed in 'check' (TESTS_FAILED).",
        }
        : { status: 'COMPLETED', task_id: '001_sqs_queue_basic', message: 'Validation passed!' };
      queueMicrotask(() => this.emit('message', {
        data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: reply }),
      }));
    }
    close() { this.readyState = 3; }
  }

  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    backend: 'python',
    storage: sess,
    keys,
    getToken: () => 'jwt-1',
    WebSocketCtor: FakeSocket,
  });

  const resumed = await client.requestQuest();
  assert.equal(sent.at(-1).intent, 'start');
  assert.equal(resumed.failed, undefined);
  assert.equal(resumed.task.name, '001_sqs_queue_basic');
  assert.match(resumed.task.instruction, /Create SQS Queue/);

  const graded = await client.gradeQuest();
  assert.equal(sent.at(-1).intent, 'grade');
  assert.equal(graded.isSuccess, true);
  assert.equal(client.quest, null);
});

test('GameApi persists lastLogUrl and lastCheckMessage on failed check and resume, then clears on pass', async () => {
  const keys = storage({ api_key: 'k1' });
  const sess = storage();
  let mode = 'resume_failed';

  class FakeSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      this.listeners = new Map();
      queueMicrotask(() => this.emit('open', {}));
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter(item => item !== fn));
    }
    emit(type, evt) {
      for (const fn of [...(this.listeners.get(type) || [])]) fn(evt);
    }
    send(raw) {
      const frame = JSON.parse(raw);
      let reply;
      if (frame.intent === 'start') {
        reply = {
          status: 'OK',
          task_id: '001_sqs_queue_basic',
          current_phase: 'check',
          task_description: '# SQS Queue\nCreate `q-1`.',
          report_url: mode === 'resume_failed' ? 'https://bucket.s3.amazonaws.com/fail-prev.html' : '',
        };
      } else if (mode === 'fail_grade') {
        reply = {
          status: 'FAILED',
          task_id: '001_sqs_queue_basic',
          current_phase: 'check',
          message: "Validation failed in 'check' (TESTS_FAILED).",
          report_url: 'https://bucket.s3.amazonaws.com/fail-new.html',
        };
      } else {
        reply = { status: 'COMPLETED', task_id: '001_sqs_queue_basic', message: 'Validation passed!' };
      }
      queueMicrotask(() => this.emit('message', {
        data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: reply }),
      }));
    }
    close() { this.readyState = 3; }
  }

  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    backend: 'python',
    storage: sess,
    keys,
    getToken: () => 'jwt-1',
    WebSocketCtor: FakeSocket,
  });

  const resumed = await client.requestQuest();
  assert.equal(resumed.task.lastLogUrl, 'https://bucket.s3.amazonaws.com/fail-prev.html');
  assert.equal(client.quest.lastLogUrl, 'https://bucket.s3.amazonaws.com/fail-prev.html');

  mode = 'fail_grade';
  const failed = await client.gradeQuest();
  assert.equal(failed.isSuccess, false);
  assert.equal(client.quest.lastLogUrl, 'https://bucket.s3.amazonaws.com/fail-new.html');
  assert.match(client.quest.lastCheckMessage, /TESTS_FAILED/);

  mode = 'pass_grade';
  const passed = await client.gradeQuest();
  assert.equal(passed.isSuccess, true);
  assert.equal(client.quest, null);
});

test('Game.prototype.grade re-opens question dialog with safe S3 unit test error log link when check fails', async () => {
  const keys = storage({ api_key: 'k1', marks_reset: 'r1' });
  const makeEl = () => {
    const classes = new Set();
    return {
      hidden: true,
      textContent: '',
      innerHTML: '',
      href: '',
      dataset: {},
      scrollTop: 0,
      classes,
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) classes.delete(name);
            else classes.add(name);
          } else if (force) {
            classes.add(name);
          } else {
            classes.delete(name);
          }
        },
        contains(name) { return classes.has(name); },
      },
    };
  };
  const els = {
    'task-dialog': { open: false, dataset: {}, showModal() { this.open = true; }, close() { this.open = false; } },
    'task-instructions': makeEl(),
    'reader-kind': makeEl(),
    'task-title': makeEl(),
    'task-help': makeEl(),
    'task-check-banner': makeEl(),
    'task-check-message': makeEl(),
    'task-check-log': makeEl(),
    'task-marks-link': makeEl(),
    'reset-task': makeEl(),
    'skip-task': makeEl(),
    'result-link': makeEl(),
    'quest-card': makeEl(),
    'quest-title': makeEl(),
    'quest-description': makeEl(),
    'quest-state': makeEl(),
    'instructions-button': makeEl(),
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
    'mission-services': { ...makeEl(), replaceChildren() {}, childElementCount: 0 },
  };
  const document = {
    getElementById: id => els[id] || makeEl(),
    querySelector: sel => (sel === '.quest-card' ? els['quest-card'] : null),
    createElement: () => makeEl(),
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: keys,
    document,
    MARKS_RESET_KEY: 'marks_reset',
    renderMarkdown: text => `<p>${text}</p>`,
    missionServices: () => [],
    AWS_SERVICES: {},
    URL,
    setTimeout: () => 1,
    clearTimeout: () => {},
  });

  const quest = { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic', instruction: 'Create queue q-1' };
  const game = {
    getAuthIdentity: () => 'student@example.edu',
    api: {
      quest,
      activeWsUrl: 'wss://example.com/ws',
      grading: null,
      gradeQuest: async () => ({
        isSuccess: false,
        logUrl: 'https://s3.amazonaws.com/test/report.html',
        message: "Validation failed in 'check' (TESTS_FAILED).",
      }),
    },
    progress: { version: 1 },
    progressChanging: false,
    sound: { play() {} },
    guard: { release() {} },
    dodge: { remaining: 0 },
    status: () => {},
    setQuestCardState: Game.prototype.setQuestCardState,
    showMissionBanner: Game.prototype.showMissionBanner,
    showQuest: Game.prototype.showQuest,
    showInstructions: Game.prototype.showInstructions,
    showReader: Game.prototype.showReader,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
  };

  await Game.prototype.grade.call(game);
  assert.equal(els['task-dialog'].open, true);
  assert.equal(els['reader-kind'].textContent, 'CHECK FAILED · REVIEW TASK & TEST LOG');
  assert.equal(els['task-check-banner'].hidden, false);
  assert.equal(els['task-check-banner'].classList.contains('is-pass'), false);
  assert.match(els['task-check-message'].textContent, /TESTS_FAILED/);
  assert.equal(els['task-check-log'].hidden, false);
  assert.equal(els['task-check-log'].href, 'https://s3.amazonaws.com/test/report.html');
  assert.equal(els['task-check-log'].textContent, 'View Report');
  assert.equal(els['task-marks-link'].hidden, true);
  assert.equal(els['result-link'].hidden, false);
  assert.equal(els['result-link'].href, 'https://s3.amazonaws.com/test/report.html');
  assert.equal(els['quest-state'].textContent, 'NEEDS FIX ✕');
  assert.equal(els['quest-card'].classList.contains('state-failed'), true);
  assert.equal(els['mission-result-banner'].hidden, false);
  assert.equal(els['mission-result-banner'].classList.contains('is-fail'), true);
  assert.equal(els['mission-result-badge'].textContent, 'NEEDS FIX ✕');
  assert.equal(els['mission-result-open'].hidden, false);
  assert.equal(els['mission-result-open'].textContent, 'Open Task');
  assert.equal(els['mission-result-link'].hidden, false);
  assert.equal(els['mission-result-link'].textContent, 'View Report');
  assert.equal(els['mission-result-link'].href, 'https://s3.amazonaws.com/test/report.html');
  assert.notEqual(els['mission-result-open'].textContent, els['mission-result-link'].textContent);
  assert.match(els['task-instructions'].innerHTML, /Create queue q-1/);

  // Unsafe javascript: URLs must be rejected and hidden.
  game.api.gradeQuest = async () => ({ isSuccess: false, logUrl: 'javascript:alert(1)', message: 'Check failed' });
  await Game.prototype.grade.call(game);
  assert.equal(els['task-check-log'].hidden, true);
  assert.equal(els['result-link'].hidden, true);
  assert.equal(els['mission-result-link'].hidden, true);
});

test('Game.prototype.grade opens Mission Passed dialog, marks link, banner, and PASSED card state when check succeeds', async () => {
  const keys = storage({ api_key: 'k1', marks_reset: 'r1' });
  const makeEl = () => {
    const classes = new Set();
    return {
      hidden: true,
      textContent: '',
      innerHTML: '',
      href: '',
      dataset: {},
      scrollTop: 0,
      classes,
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) classes.delete(name);
            else classes.add(name);
          } else if (force) {
            classes.add(name);
          } else {
            classes.delete(name);
          }
        },
        contains(name) { return classes.has(name); },
      },
    };
  };
  const els = {
    'task-dialog': { open: false, dataset: {}, showModal() { this.open = true; }, close() { this.open = false; } },
    'task-instructions': makeEl(),
    'reader-kind': makeEl(),
    'task-title': makeEl(),
    'task-help': makeEl(),
    'task-check-banner': makeEl(),
    'task-check-message': makeEl(),
    'task-check-log': makeEl(),
    'task-marks-link': makeEl(),
    'reset-task': makeEl(),
    'skip-task': makeEl(),
    'result-link': makeEl(),
    'quest-card': makeEl(),
    'quest-title': makeEl(),
    'quest-description': makeEl(),
    'quest-state': makeEl(),
    'instructions-button': makeEl(),
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
    'mission-services': { ...makeEl(), replaceChildren() {}, childElementCount: 0 },
  };
  const document = {
    getElementById: id => els[id] || makeEl(),
    querySelector: sel => (sel === '.quest-card' ? els['quest-card'] : null),
    createElement: () => makeEl(),
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: keys,
    document,
    MARKS_RESET_KEY: 'marks_reset',
    renderMarkdown: text => `<p>${text}</p>`,
    missionServices: () => [],
    AWS_SERVICES: {},
    URL,
    setTimeout: () => 1,
    clearTimeout: () => {},
  });

  const passedFilters = [];
  const quest = { name: '104_secretsmanager_beginner', filter: 'stateful:sample:104_secretsmanager_beginner', instruction: 'Create secret' };
  const game = {
    getAuthIdentity: () => 'student@example.edu',
    api: {
      quest,
      activeWsUrl: 'wss://example.com/ws',
      grading: null,
      gradeQuest: async () => {
        game.api.quest = null;
        return {
          isSuccess: true,
          logUrl: 'https://s3.amazonaws.com/test/pass-report.html',
          message: 'All grading checks passed!',
        };
      },
    },
    progress: {
      version: 1,
      data: { finish: 'plain' },
      unlocked: () => false,
      pass: filter => passedFilters.push(filter),
      selectFinish: finish => { game.progress.data.finish = finish; },
    },
    progressChanging: false,
    sound: { play() {} },
    guard: { release() {} },
    dodge: { remaining: 0 },
    status: () => {},
    updateAdventure: () => {},
    saveCheckpoint: () => {},
    setQuestCardState: Game.prototype.setQuestCardState,
    showMissionBanner: Game.prototype.showMissionBanner,
    showQuest: Game.prototype.showQuest,
    showInstructions: Game.prototype.showInstructions,
    showReader: Game.prototype.showReader,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
  };

  await Game.prototype.grade.call(game);
  assert.deepEqual(passedFilters, ['stateful:sample:104_secretsmanager_beginner']);
  assert.equal(game.progress.data.finish, 'verdant');
  assert.equal(els['task-dialog'].open, true);
  assert.equal(els['task-dialog'].dataset.kind, 'pass');
  assert.equal(els['reader-kind'].textContent, 'MISSION PASSED · MARKS SAVED');
  assert.equal(els['task-check-banner'].hidden, false);
  assert.equal(els['task-check-banner'].classList.contains('is-pass'), true);
  assert.match(els['task-check-message'].textContent, /All grading checks passed/);
  assert.equal(els['task-check-log'].hidden, false);
  assert.equal(els['task-check-log'].href, 'https://s3.amazonaws.com/test/pass-report.html');
  assert.equal(els['task-check-log'].textContent, 'View Test Report');
  assert.equal(els['task-marks-link'].hidden, false);
  assert.equal(els['reset-task'].hidden, true);
  assert.equal(els['skip-task'].hidden, true);
  assert.equal(els['task-help'].hidden, true);
  assert.equal(els['quest-state'].textContent, 'PASSED ✓');
  assert.equal(els['quest-card'].classList.contains('state-passed'), true);
  assert.equal(els['mission-result-banner'].hidden, false);
  assert.equal(els['mission-result-banner'].classList.contains('is-pass'), true);
  assert.equal(els['mission-result-badge'].textContent, 'PASSED ✓');
  assert.equal(els['mission-result-open'].hidden, false);
  assert.equal(els['mission-result-open'].textContent, 'Open Result');
  assert.equal(els['mission-result-link'].hidden, false);
  assert.equal(els['mission-result-link'].textContent, 'View My Marks');
  assert.notEqual(els['mission-result-open'].textContent, els['mission-result-link'].textContent);
  assert.match(els['mission-result-title'].textContent, /104 secretsmanager beginner/);
});

test('Game.prototype.showQuest renders metadata pills and structured title on the quest card', () => {
  const children = [];
  const makeEl = () => {
    const classes = new Set();
    return {
      hidden: true,
      textContent: '',
      innerHTML: '',
      href: '',
      dataset: {},
      className: '',
      classes,
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        toggle(name, force) {
          if (force) classes.add(name);
          else classes.delete(name);
        },
        contains(name) { return classes.has(name); },
      },
    };
  };
  const metaEl = {
    ...makeEl(),
    replaceChildren() { children.length = 0; },
    appendChild(child) { children.push(child); },
    get childElementCount() { return children.length; },
  };
  const els = {
    'task-dialog': { open: false, dataset: {}, close() { this.open = false; } },
    'quest-card': makeEl(),
    'quest-title': makeEl(),
    'quest-description': makeEl(),
    'quest-state': makeEl(),
    'quest-meta': metaEl,
    'instructions-button': makeEl(),
    'result-link': makeEl(),
    'mission-services': { ...makeEl(), replaceChildren() {}, childElementCount: 0 },
  };
  const document = {
    getElementById: id => els[id] || makeEl(),
    querySelector: sel => (sel === '.quest-card' ? els['quest-card'] : null),
    createElement: () => makeEl(),
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage(),
    document,
    MARKS_RESET_KEY: 'marks_reset',
    renderMarkdown: text => `<p>${text}</p>`,
    missionServices: () => [],
    AWS_SERVICES: {},
    URL,
    setTimeout: () => 1,
    clearTimeout: () => {},
  });

  const game = {
    api: {
      quest: {
        name: '003_lambda_dynamodb_debug',
        title: 'Debug Lambda DynamoDB Writer',
        category: 'Compute & Serverless',
        taskType: 'debug',
        difficulty: 'intermediate',
        estimatedMinutes: 20,
        services: ['lambda', 'dynamodb'],
      },
    },
    setQuestCardState: Game.prototype.setQuestCardState,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
  };

  Game.prototype.showQuest.call(game);
  assert.equal(els['quest-title'].textContent, 'Debug Lambda DynamoDB Writer');
  assert.equal(metaEl.hidden, false);
  assert.deepEqual(children.map(c => c.textContent), [
    'Compute & Serverless',
    'DEBUG',
    'intermediate',
    '~20m',
  ]);

  game.api.quest = null;
  Game.prototype.showQuest.call(game);
  assert.equal(metaEl.hidden, true);
  assert.equal(children.length, 0);
});

test('all four world maps place at least 3 distinct walkable NPC guides', () => {
  for (const map of Object.values(MAPS)) {
    assert.ok(Array.isArray(map.guides) && map.guides.length >= 3, `${map.id} must have >= 3 guides`);
    const names = new Set();
    for (const guide of map.guides) {
      assert.ok(!names.has(guide.name), `Duplicate guide name ${guide.name} on ${map.id}`);
      names.add(guide.name);
      assert.equal(
        isMapWalkable(map, guide.x, guide.z, 2),
        true,
        `Guide ${guide.name} (${guide.x}, ${guide.z}) on ${map.id} must be walkable`,
      );
    }
  }
  assert.equal(allMapGuides(MAPS).length, 22);
});

test('GuideRotation prevents camping the same NPC, encourages exploring other regions, and wraps after all 13 guides', async () => {
  const store = storage();
  const rot = new GuideRotation({ storage: store, maps: MAPS });
  rot.selectAccount('key-1', '');

  assert.equal(rot.isVisited('village', 'Village keeper'), false);
  const first = rot.markVisited('village', 'Village keeper');
  assert.equal(first.wrapped, false);
  assert.equal(rot.isVisited('village', 'Village keeper'), true);

  // Suggests another map after completing a guide in village
  const suggestion = rot.suggestNext({ currentMapId: 'village' });
  assert.ok(suggestion && suggestion.mapId !== 'village');
  assert.match(rot.describeRouteHint(suggestion, 'village'), new RegExp(suggestion.mapName));

  // Verify Game.prototype.talk blocks camping a visited guide without calling requestQuest
  let requestCalls = 0;
  let conversationMsg = '';
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: store,
  });
  const fakeGame = {
    talking: false,
    map: MAPS.village,
    guideRotation: rot,
    api: { quest: null, requestQuest: async () => { requestCalls++; return {}; } },
    status: () => {},
    showConversation: msg => { conversationMsg = msg; },
  };
  await Game.prototype.talk.call(fakeGame, { guideInfo: { mapId: 'village', name: 'Village keeper' } });
  assert.equal(requestCalls, 0);
  assert.match(conversationMsg, /Village keeper/);
  assert.match(conversationMsg, new RegExp(suggestion.mapName));

  // Completing all remaining 12 guides wraps cleanly to a fresh rotation
  for (const g of allMapGuides(MAPS)) {
    if (g.mapId === 'village' && g.name === 'Village keeper') continue;
    rot.markVisited(g.mapId, g.name);
  }
  assert.equal(rot.visited.size, 0);
});

test('renderMarkdown styles AWS resource identifiers distinctly and attaches Copy buttons to tokens and code blocks', () => {
  assert.deepEqual(classifyInlineCode('aws-game-condescending-bhaskara-965-408'), { copyable: true, isResource: true });
  assert.deepEqual(classifyInlineCode('sm-7737'), { copyable: true, isResource: true });
  assert.deepEqual(classifyInlineCode('SECRET_NAME'), { copyable: true, isResource: true });
  assert.deepEqual(classifyInlineCode('secretsmanager:GetSecretValue'), { copyable: true, isResource: true });
  assert.deepEqual(classifyInlineCode('SuperSecret123!'), { copyable: true, isResource: false });
  assert.deepEqual(classifyInlineCode('0'), { copyable: false, isResource: false });

  const md = [
    'Create secret `aws-game-condescending-bhaskara-965-408` with password `SuperSecret123!` and port `3306`.',
    '',
    '```json',
    '{"statusCode": 200}',
    '```',
  ].join('\n');
  const html = renderMarkdown(md);
  assert.match(html, /class="md-code-chip is-resource"><code>aws-game-condescending-bhaskara-965-408<\/code><button type="button" class="md-copy-btn" data-copy-text="aws-game-condescending-bhaskara-965-408"/);
  assert.match(html, /class="md-code-chip"><code>SuperSecret123!<\/code><button type="button" class="md-copy-btn" data-copy-text="SuperSecret123!"/);
  assert.match(html, /class="md-pre-wrap"/);
  assert.match(html, /class="md-copy-btn md-copy-block"/);
});

test('Game.prototype.setTaskFontSize scopes font scaling to #task-instructions and persists cleanly', () => {
  const store = storage();
  const cssVars = {};
  const els = {
    'task-instructions': { style: { setProperty: (k, v) => { cssVars[k] = v; } } },
    'task-font-readout': { textContent: '' },
    'task-font-dec': { disabled: false },
    'task-font-inc': { disabled: false },
    'task-font-reset': { disabled: false },
  };
  const document = { getElementById: id => els[id] || null };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: store,
    document,
  });

  const game = {};
  Game.prototype.setTaskFontSize.call(game, 20);
  assert.equal(cssVars['--task-font-size'], '20px');
  assert.equal(els['task-font-readout'].textContent, '125%');
  assert.equal(store.getItem('aws-warrior:v2:task-font-size'), '20');
  assert.equal(els['task-font-reset'].disabled, false);

  Game.prototype.setTaskFontSize.call(game, 40); // clamped to 28
  assert.equal(cssVars['--task-font-size'], '28px');
  assert.equal(els['task-font-inc'].disabled, true);

  Game.prototype.setTaskFontSize.call(game, 8); // clamped to 12
  assert.equal(cssVars['--task-font-size'], '12px');
  assert.equal(els['task-font-dec'].disabled, true);
});

test('Voice Practice shares --task-font-size and aws-warrior:v2:task-font-size across desktop #voice-desktop-dialog, #service-dialog, and #task-dialog', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  for (const id of [
    'voice-font-dec', 'voice-font-readout', 'voice-font-inc', 'voice-font-reset',
    'service-font-dec', 'service-font-readout', 'service-font-inc', 'service-font-reset',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  const store = storage();
  const taskVars = {};
  const voiceVars = {};
  const serviceVars = {};
  const els = {
    'task-instructions': { style: { setProperty: (k, v) => { taskVars[k] = v; } } },
    'voice-desktop-dialog': { style: { setProperty: (k, v) => { voiceVars[k] = v; } } },
    'service-dialog': { style: { setProperty: (k, v) => { serviceVars[k] = v; } } },
    'task-font-readout': { textContent: '' },
    'task-font-dec': { disabled: false },
    'task-font-inc': { disabled: false },
    'task-font-reset': { disabled: false },
    'voice-font-readout': { textContent: '' },
    'voice-font-dec': { disabled: false },
    'voice-font-inc': { disabled: false },
    'voice-font-reset': { disabled: false },
    'service-font-readout': { textContent: '' },
    'service-font-dec': { disabled: false },
    'service-font-inc': { disabled: false },
    'service-font-reset': { disabled: false },
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: store,
    document: { getElementById: id => els[id] || null },
  });
  const game = {};
  Game.prototype.setTaskFontSize.call(game, 22);
  assert.equal(taskVars['--task-font-size'], '22px');
  assert.equal(voiceVars['--task-font-size'], '22px');
  assert.equal(serviceVars['--task-font-size'], '22px');
  assert.equal(els['task-font-readout'].textContent, '138%');
  assert.equal(els['voice-font-readout'].textContent, '138%');
  assert.equal(els['service-font-readout'].textContent, '138%');
  assert.equal(els['voice-font-reset'].disabled, false);
  assert.equal(els['service-font-reset'].disabled, false);
  assert.equal(store.getItem('aws-warrior:v2:task-font-size'), '22');

  Game.prototype.setTaskFontSize.call(game, 16);
  assert.equal(els['voice-font-reset'].disabled, true);
  assert.equal(els['service-font-reset'].disabled, true);
  assert.equal(els['voice-font-readout'].textContent, '100%');
});

test('mission pass grants HP/Power/XP/MP rewards, persists banner, updates tab title, and restores title on return', async () => {
  const keys = storage({ api_key: 'k-pass' });
  const makeEl = () => {
    const classes = new Set();
    return {
      hidden: true,
      textContent: '',
      href: '',
      dataset: {},
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (x, f) => (f === undefined ? (classes.has(x) ? classes.delete(x) : classes.add(x)) : (f ? classes.add(x) : classes.delete(x))),
        contains: x => classes.has(x),
      },
    };
  };
  const els = {
    'task-dialog': { ...makeEl(), open: false, showModal() { this.open = true; }, close() { this.open = false; } },
    'task-instructions': makeEl(),
    'task-check-banner': makeEl(),
    'task-check-message': makeEl(),
    'task-check-log': makeEl(),
    'task-marks-link': makeEl(),
    'reader-kind': makeEl(),
    'task-title': makeEl(),
    'task-help': makeEl(),
    'result-link': makeEl(),
    'status': makeEl(),
    'quest-state': makeEl(),
    'quest-card': makeEl(),
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-timer': makeEl(),
    'mission-result-notify': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
    'last-result-pill': makeEl(),
    'home-button': makeEl(),
  };
  const document = {
    title: 'AWS Warrior - V2',
    hidden: true,
    getElementById: id => els[id] || makeEl(),
    querySelector: sel => (sel === '.quest-card' ? els['quest-card'] : null),
  };
  let autoHideScheduled = 0;
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: keys,
    document,
    MARKS_RESET_KEY: 'marks_reset',
    renderMarkdown: text => `<p>${text}</p>`,
    URL,
    setTimeout: () => { autoHideScheduled++; return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
  });

  const health = {
    _health: 35,
    _maxHealth: 100,
    _params: { maxHealth: 100, strength: 50, experience: 0 },
    _UpdateUI() { this.updated = true; },
  };
  let xpBroadcast = 0;
  let walletRefreshed = 0;
  const passedList = [];
  const game = {
    getAuthToken: () => 'jwt-pass',
    getAuthIdentity: () => 'student@example.edu',
    api: {
      quest: { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic', instruction: 'Create queue' },
      grading: null,
      activeWsUrl: 'wss://example.com/ws',
      gradeQuest: async ({ onProgress } = {}) => {
        onProgress?.('Running pytest validation...');
        assert.equal(els['mission-result-detail'].textContent, 'Running pytest validation...');
        onProgress?.('Validation passed! Cleaning up CloudFormation stack...');
        assert.equal(els['mission-result-detail'].textContent, 'Validation passed! Cleaning up CloudFormation stack...');
        return {
          isSuccess: true,
          logUrl: 'https://s3.amazonaws.com/bucket/pass.html',
          message: 'Task completed!',
          mpRewarded: 20,
        };
      },
    },
    progress: {
      version: 1,
      data: { finish: 'plain', passed: passedList },
      unlocked: () => false,
      pass: f => passedList.push(f),
      selectFinish: () => {},
    },
    progressChanging: false,
    player: {
      GetComponent: name => (name === 'HealthComponent' ? health : { _keys: {} }),
      Broadcast: msg => { if (msg.topic === 'health.add-experience') xpBroadcast += msg.value; },
    },
    dodge: { remaining: 0 },
    guard: { release() {} },
    sound: { play() {} },
    updateAdventure() {},
    saveCheckpoint() {},
    showQuest() {},
    refreshVoiceWallet() { walletRefreshed++; },
    status: Game.prototype.status,
    onGraderStatus: Game.prototype.onGraderStatus,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
    setQuestCardState: Game.prototype.setQuestCardState,
    setTabTitle: Game.prototype.setTabTitle,
    startGradingClock: Game.prototype.startGradingClock,
    stopGradingClock: Game.prototype.stopGradingClock,
    showMissionBanner: Game.prototype.showMissionBanner,
    applyMissionStats: Game.prototype.applyMissionStats,
    updateLastResultPill: Game.prototype.updateLastResultPill,
    openLastGradeResult: Game.prototype.openLastGradeResult,
    onReturnToTab: Game.prototype.onReturnToTab,
    showReader: Game.prototype.showReader,
  };

  await Game.prototype.grade.call(game, { graded: false });
  assert.equal(health._maxHealth, 120);
  assert.equal(health._health, 120);
  assert.equal(health._params.strength, 55);
  assert.equal(xpBroadcast, 100);
  assert.equal(walletRefreshed, 1);
  assert.equal(autoHideScheduled, 0); // Banner stays pinned until dismissed!
  assert.equal(els['mission-result-banner'].hidden, false);
  assert.equal(els['mission-result-open'].hidden, false);
  assert.equal(els['last-result-pill'].hidden, false);
  assert.match(els['mission-result-detail'].textContent, /\+20 MP/);
  assert.equal(document.title, '✅ PASSED! | AWS Warrior - V2');

  // Returning to the game tab restores the normal title
  document.hidden = false;
  Game.prototype.onReturnToTab.call(game);
  assert.equal(document.title, 'AWS Warrior - V2');
});

test('Game.prototype.talk shows running setup banner with live elapsed timer, streams WS progress, and clears/transitions on all outcomes', async () => {
  const makeEl = () => {
    const classes = new Set();
    return {
      hidden: true,
      textContent: '',
      innerHTML: '',
      href: '',
      dataset: {},
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) classes.delete(name);
            else classes.add(name);
          } else if (force) classes.add(name);
          else classes.delete(name);
        },
        contains(name) { return classes.has(name); },
      },
    };
  };
  const els = {
    'status': makeEl(),
    'quest-card': makeEl(),
    'quest-state': makeEl(),
    'quest-title': makeEl(),
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-timer': makeEl(),
    'mission-result-notify': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
  };
  const document = {
    title: 'AWS Warrior - V2',
    getElementById: id => els[id] || null,
    querySelector: sel => (sel === '.quest-card' ? els['quest-card'] : null),
  };
  const scheduledTimeouts = [];
  let activeIntervals = 0;
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage({ api_key: 'k1' }),
    document,
    URL,
    setTimeout: (fn, ms) => { scheduledTimeouts.push({ fn, ms }); return scheduledTimeouts.length; },
    clearTimeout: () => {},
    setInterval: () => { activeIntervals++; return activeIntervals; },
    clearInterval: () => { activeIntervals = Math.max(0, activeIntervals - 1); },
  });

  let nextHandler = null;
  let requestCalls = 0;
  let instructionsOpened = 0;
  let readerCalls = [];
  let celebrated = 0;
  let conversationCalls = [];
  const sounds = [];
  const game = {
    map: { id: 'village' },
    api: {
      quest: null,
      requestQuest: async (_npcId, opts) => {
        requestCalls++;
        return nextHandler(opts);
      },
    },
    sound: { play(name) { sounds.push(name); } },
    showQuest() {},
    showInstructions() { instructionsOpened++; },
    showReader(...args) { readerCalls.push(args); },
    showConversation(msg) { conversationCalls.push(msg); },
    celebrateAllTasksComplete() { celebrated++; },
    status: Game.prototype.status,
    onGraderStatus: Game.prototype.onGraderStatus,
    _notifyBusyOperation: Game.prototype._notifyBusyOperation,
    setQuestCardState: Game.prototype.setQuestCardState,
    setTabTitle: Game.prototype.setTabTitle,
    startGradingClock: Game.prototype.startGradingClock,
    stopGradingClock: Game.prototype.stopGradingClock,
    showMissionBanner: Game.prototype.showMissionBanner,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
  };

  // 1. Setup success with live RUNNING progress update, sound, Quest Card state, and repeat talk() feedback
  nextHandler = async ({ onProgress }) => {
    assert.equal(sounds.at(-1), 'gradingStart');
    assert.equal(els['quest-state'].textContent, 'SETTING UP...');
    assert.equal(els['quest-title'].textContent, 'Setting up AWS mission...');
    assert.equal(els['quest-card'].classList.contains('state-grading'), true);
    assert.equal(els['mission-result-banner'].hidden, false);
    assert.equal(els['mission-result-banner'].classList.contains('is-grading'), true);
    assert.equal(els['mission-result-badge'].textContent, 'SETTING UP...');
    assert.equal(els['mission-result-title'].textContent, 'Preparing AWS Mission...');
    assert.equal(els['mission-result-timer'].hidden, false);
    assert.equal(activeIntervals, 1);

    // Repeat talk() while setup is in progress (even after banner was hidden) gives feedback without restarting clock or overwriting CFN detail
    onProgress('CloudFormation CREATE_IN_PROGRESS: LabStack (2/5 resources)');
    assert.equal(els['mission-result-detail'].textContent, 'CloudFormation CREATE_IN_PROGRESS: LabStack (2/5 resources)');
    assert.equal(els['status'].textContent, 'CloudFormation CREATE_IN_PROGRESS: LabStack (2/5 resources)');

    const callsBeforeRepeat = requestCalls;
    els['mission-result-banner'].hidden = true;
    await Game.prototype.talk.call(game, { guideInfo: { mapId: 'village', name: 'Elder' } });
    assert.equal(requestCalls, callsBeforeRepeat);
    assert.equal(sounds.at(-1), 'uiClick');
    assert.equal(els['mission-result-banner'].hidden, false);
    assert.equal(els['mission-result-badge'].textContent, 'SETTING UP...');
    assert.equal(activeIntervals, 1); // Clock was never restarted
    assert.equal(els['mission-result-detail'].textContent, 'CloudFormation CREATE_IN_PROGRESS: LabStack (2/5 resources)');
    assert.match(els['status'].textContent, /already running/i);

    return {
      task: { name: '001_sqs_queue_basic', title: 'SQS Basics', filter: 'stateful:sample:001_sqs_queue_basic', instruction: 'Create queue' },
    };
  };
  await Game.prototype.talk.call(game, { guideInfo: { mapId: 'village', name: 'Elder' } });
  assert.equal(instructionsOpened, 1);
  assert.equal(els['mission-result-badge'].textContent, 'MISSION READY');
  assert.equal(els['mission-result-banner'].classList.contains('is-pass'), true);
  assert.equal(els['mission-result-open'].hidden, true);
  assert.equal(els['mission-result-timer'].hidden, true);
  assert.equal(activeIntervals, 0);
  assert.equal(scheduledTimeouts.at(-1).ms, 5000);

  // 2. Setup failed with report URL
  nextHandler = async () => ({
    failed: true,
    taskId: '002_s3_lab',
    message: 'CloudFormation stack ROLLBACK_COMPLETE',
    reportUrl: 'https://s3.amazonaws.com/bucket/setup-fail.html',
  });
  await Game.prototype.talk.call(game, { guideInfo: { mapId: 'village', name: 'Elder' } });
  assert.equal(els['mission-result-badge'].textContent, 'SETUP FAILED ✕');
  assert.equal(els['mission-result-banner'].classList.contains('is-fail'), true);
  assert.equal(els['mission-result-open'].hidden, true);
  assert.equal(els['mission-result-link'].hidden, false);
  assert.equal(els['mission-result-link'].textContent, 'View Report');
  assert.equal(els['mission-result-link'].href, 'https://s3.amazonaws.com/bucket/setup-fail.html');
  assert.equal(activeIntervals, 0);
  assert.equal(readerCalls.length, 1);

  // 3. Setup exception -> SETUP ERROR
  nextHandler = async () => { throw new Error('WebSocket disconnected'); };
  await Game.prototype.talk.call(game, { guideInfo: { mapId: 'village', name: 'Elder' } });
  assert.equal(els['mission-result-badge'].textContent, 'SETUP ERROR ✕');
  assert.equal(els['mission-result-banner'].classList.contains('is-fail'), true);
  assert.match(els['mission-result-detail'].textContent, /WebSocket disconnected/);
  assert.equal(activeIntervals, 0);

  // 4. npcVisited -> clears banner and stops timer
  nextHandler = async () => ({ npcVisited: true, message: 'Already completed with this guide.' });
  await Game.prototype.talk.call(game, { guideInfo: { mapId: 'village', name: 'Elder' } });
  assert.equal(els['mission-result-banner'].hidden, true);
  assert.equal(activeIntervals, 0);
  assert.equal(conversationCalls.length, 1);

  // 5. completed -> clears running banner and invokes celebrateAllTasksComplete
  nextHandler = async () => ({ completed: true, message: 'All tasks done!' });
  await Game.prototype.talk.call(game, { guideInfo: { mapId: 'village', name: 'Elder' } });
  assert.equal(celebrated, 1);
  assert.equal(activeIntervals, 0);
});

test('Game.prototype.resetTask and skipTask show cleanup progress banner, stream WS updates, and finish cleanly', async () => {
  const makeEl = () => {
    const classes = new Set();
    return {
      hidden: true,
      disabled: false,
      textContent: '',
      href: '',
      dataset: {},
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        contains(name) { return classes.has(name); },
      },
    };
  };
  const taskDialog = { open: true, close() { this.open = false; } };
  const els = {
    'status': makeEl(),
    'quest-card': makeEl(),
    'quest-state': makeEl(),
    'quest-title': makeEl(),
    'reset-task': makeEl(),
    'skip-task': makeEl(),
    'task-dialog': taskDialog,
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-timer': makeEl(),
    'mission-result-notify': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
  };
  const document = {
    title: 'AWS Warrior - V2',
    getElementById: id => els[id] || null,
    querySelector: sel => (sel === '.quest-card' ? els['quest-card'] : null),
  };
  const timeouts = [];
  let activeIntervals = 0;
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage({ api_key: 'k1' }),
    document,
    URL,
    setTimeout: (_fn, ms) => { timeouts.push(ms); return timeouts.length; },
    clearTimeout: () => {},
    setInterval: () => { activeIntervals++; return activeIntervals; },
    clearInterval: () => { activeIntervals = Math.max(0, activeIntervals - 1); },
  });

  let resetHandler = null;
  let skipHandler = null;
  const sounds = [];
  const game = {
    api: {
      quest: { name: '003_vpc_lab' },
      resetQuest: async (_id, opts) => resetHandler(opts),
      skipQuest: async (_id, opts) => skipHandler(opts),
    },
    sound: { play(name) { sounds.push(name); } },
    confirmPlayerAction: async () => true,
    showQuest() {},
    updateLastResultPill() {},
    status: Game.prototype.status,
    onGraderStatus: Game.prototype.onGraderStatus,
    _notifyBusyOperation: Game.prototype._notifyBusyOperation,
    setQuestCardState: Game.prototype.setQuestCardState,
    setTabTitle: Game.prototype.setTabTitle,
    startGradingClock: Game.prototype.startGradingClock,
    stopGradingClock: Game.prototype.stopGradingClock,
    showMissionBanner: Game.prototype.showMissionBanner,
  };

  // 1. resetTask streams cleanup updates, sets Quest Card CLEANING UP..., and closes modal immediately
  resetHandler = async ({ onProgress }) => {
    assert.equal(taskDialog.open, false);
    assert.equal(sounds.at(-1), 'gradingStart');
    assert.equal(els['quest-state'].textContent, 'CLEANING UP...');
    assert.equal(els['quest-title'].textContent, 'Cleaning up AWS mission...');
    assert.equal(els['quest-card'].classList.contains('state-grading'), true);
    assert.equal(els['mission-result-banner'].hidden, false);
    assert.equal(els['mission-result-banner'].classList.contains('is-grading'), true);
    assert.equal(els['mission-result-badge'].textContent, 'CLEANING UP...');
    assert.equal(els['mission-result-title'].textContent, 'Resetting Mission & Cleaning AWS');
    assert.equal(els['mission-result-timer'].hidden, false);
    assert.equal(activeIntervals, 1);

    onProgress('Deleting CloudFormation stack LabStack-003...');
    assert.equal(els['mission-result-detail'].textContent, 'Deleting CloudFormation stack LabStack-003...');
    return { message: 'Task reset and AWS cleanup initiated.' };
  };
  await Game.prototype.resetTask.call(game);
  assert.equal(els['mission-result-badge'].textContent, 'RESET COMPLETE');
  assert.equal(els['mission-result-banner'].classList.contains('is-pass'), true);
  assert.equal(els['mission-result-open'].hidden, true);
  assert.equal(els['mission-result-timer'].hidden, true);
  assert.equal(activeIntervals, 0);
  assert.equal(timeouts.at(-1), 5000);
  assert.equal(els['reset-task'].disabled, false);

  // 2. skipTask streams cleanup updates and shows MISSION SKIPPED
  taskDialog.open = true;
  skipHandler = async ({ onProgress }) => {
    assert.equal(taskDialog.open, false);
    assert.equal(els['mission-result-badge'].textContent, 'CLEANING UP...');
    assert.equal(els['mission-result-title'].textContent, 'Skipping Mission & Cleaning AWS');
    onProgress('Cleaning up stack before skipping...');
    assert.equal(els['mission-result-detail'].textContent, 'Cleaning up stack before skipping...');
    return { message: 'Task skipped.' };
  };
  await Game.prototype.skipTask.call(game);
  assert.equal(els['mission-result-badge'].textContent, 'MISSION SKIPPED');
  assert.equal(els['mission-result-banner'].classList.contains('is-pass'), true);
  assert.equal(activeIntervals, 0);
  assert.equal(timeouts.at(-1), 5000);

  // 3. skipTask error shows SKIP ERROR banner and stops timer
  skipHandler = async () => { throw new Error('Cleanup timed out'); };
  await Game.prototype.skipTask.call(game);
  assert.equal(els['mission-result-badge'].textContent, 'SKIP ERROR ✕');
  assert.equal(els['mission-result-banner'].classList.contains('is-fail'), true);
  assert.match(els['mission-result-detail'].textContent, /Cleanup timed out/);
  assert.equal(activeIntervals, 0);
});

test('GameApi forwards RUNNING WS frames to onProgress during setup, grade, reset, and skip', async () => {
  const keys = storage({ api_key: 'k-progress' });
  const session = storage();
  const sentFrames = [];
  class MockSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      this.listeners = {};
      queueMicrotask(() => this.emit('open', {}));
    }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter(f => f !== fn); }
    emit(ev, payload) { for (const fn of [...(this.listeners[ev] || [])]) fn(payload); }
    send(raw) {
      const frame = JSON.parse(raw);
      sentFrames.push(frame);
      queueMicrotask(() => {
        if (frame.action === 'talk' && frame.intent === 'start') {
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'RUNNING', message: 'CFN CREATE_IN_PROGRESS' } }) });
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'STARTED', task_id: '001_demo', task_description: 'Do task' } }) });
        } else if (frame.action === 'talk' && frame.intent === 'grade') {
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'RUNNING', message: 'Running pytest checks...' } }) });
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'RUNNING', message: 'Cleaning up lab stack...' } }) });
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'COMPLETED', message: 'Passed!' } }) });
        } else if (frame.action === 'reset') {
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'RUNNING', message: 'Deleting stack...' } }) });
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'RESET', message: 'Reset done' } }) });
        } else if (frame.action === 'skip') {
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'RUNNING', message: 'Cleaning before skip...' } }) });
          this.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: { status: 'OK', message: 'Skipped' } }) });
        }
      });
    }
  }

  const statuses = [];
  const api = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    keys,
    getToken: () => 'jwt-progress',
    storage: session,
    onStatus: msg => statuses.push(msg),
    WebSocketCtor: MockSocket,
  });

  const setupProgress = [];
  await api.requestQuest('village:Elder', { onProgress: msg => setupProgress.push(msg) });
  assert.deepEqual(setupProgress, ['CFN CREATE_IN_PROGRESS']);

  const gradeProgress = [];
  await api.gradeQuest({ onProgress: msg => gradeProgress.push(msg) });
  assert.deepEqual(gradeProgress, ['Running pytest checks...', 'Cleaning up lab stack...']);

  const resetProgress = [];
  await api.resetQuest('001_demo', { onProgress: msg => resetProgress.push(msg) });
  assert.deepEqual(resetProgress, ['Deleting stack...']);

  const skipProgress = [];
  await api.skipQuest('001_demo', { onProgress: msg => skipProgress.push(msg) });
  assert.deepEqual(skipProgress, ['Cleaning before skip...']);

  assert.deepEqual(statuses, [
    'CFN CREATE_IN_PROGRESS',
    'Running pytest checks...',
    'Cleaning up lab stack...',
    'Deleting stack...',
    'Cleaning before skip...',
  ]);
});

test('NPC interaction entry points are strictly locked and task button is disabled during setup, cleanup, and grading', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /<button type="button" data-control-action="task"/);

  const makeEl = () => {
    const classes = new Set();
    const attrs = new Map();
    return {
      hidden: false,
      disabled: false,
      textContent: '',
      innerHTML: '<kbd>G</kbd> Get task',
      setAttribute(k, v) { attrs.set(k, v); },
      removeAttribute(k) { attrs.delete(k); },
      getAttribute(k) { return attrs.get(k); },
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        contains(name) { return classes.has(name); },
      },
    };
  };

  const taskBtn = makeEl();
  const els = {
    'status': makeEl(),
    'rpg-dialogue': { hidden: true },
    'mission-result-banner': makeEl(),
    'mission-result-detail': makeEl(),
  };
  els['mission-result-detail'].textContent = 'CloudFormation CREATE_IN_PROGRESS: Stack (3/5)';
  const document = {
    getElementById: id => els[id] || null,
    querySelector: sel => (sel === 'button[data-control-action="task"]' || sel === '[data-control-action="task"]' ? taskBtn : null),
  };

  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage({ api_key: 'k1' }),
    document,
  });

  let talkCalls = 0;
  let openDialogCalls = 0;
  let bannerCalls = 0;
  let clockStarts = 0;
  let broadcasts = 0;
  const sounds = [];
  const guide = {
    guideInfo: { mapId: 'village', name: 'Elder' },
    Broadcast() { broadcasts++; },
  };
  const game = {
    api: { quest: null, grading: null },
    map: { id: 'village' },
    talking: false,
    _cleaningUp: false,
    _gradingActive: false,
    sound: { play(name) { sounds.push(name); } },
    guideRotation: { isVisited: () => true },
    nearbyGuide: () => guide,
    talk() { talkCalls++; },
    openNpcDialog() { openDialogCalls++; els['rpg-dialogue'].hidden = false; },
    showMissionBanner() { bannerCalls++; },
    startGradingClock() { clockStarts++; },
    status: Game.prototype.status,
    _activeAwsOperation: Game.prototype._activeAwsOperation,
    _notifyBusyOperation: Game.prototype._notifyBusyOperation,
    updateBusyControls: Game.prototype.updateBusyControls,
    interactWithGuide: Game.prototype.interactWithGuide,
    talkToGuide: Game.prototype.talkToGuide,
  };

  for (const [mode, setFlag, expectedLabel, expectedMsg] of [
    ['setup', () => { game.talking = true; }, 'Setting up...', /setup is already running/i],
    ['cleanup', () => { game.talking = false; game._cleaningUp = true; }, 'Cleaning up...', /cleanup is already running/i],
    ['grading', () => { game._cleaningUp = false; game.api.grading = Promise.resolve(); }, 'Grading...', /grading is already running/i],
  ]) {
    setFlag();
    game.updateBusyControls();
    assert.equal(taskBtn.disabled, true, `${mode} disables task button`);
    assert.equal(taskBtn.getAttribute('aria-disabled'), 'true');
    assert.equal(taskBtn.innerHTML, `<kbd>G</kbd> ${expectedLabel}`);

    // Hide banner to verify busy notification un-hides it without restarting clock or calling showMissionBanner
    els['mission-result-banner'].hidden = true;
    game.interactWithGuide(guide);
    assert.equal(talkCalls, 0, `${mode} blocks interactWithGuide -> talk`);
    assert.equal(openDialogCalls, 0, `${mode} blocks interactWithGuide -> openNpcDialog`);
    assert.equal(els['rpg-dialogue'].hidden, true);
    assert.equal(bannerCalls, 0, `${mode} never re-calls showMissionBanner`);
    assert.equal(clockStarts, 0, `${mode} never restarts startGradingClock`);
    assert.equal(els['mission-result-banner'].hidden, false, `${mode} un-hides banner`);
    assert.equal(els['mission-result-detail'].textContent, 'CloudFormation CREATE_IN_PROGRESS: Stack (3/5)');
    assert.match(els['status'].textContent, expectedMsg);
    assert.equal(sounds.at(-1), 'uiClick');

    // talkToGuide is also completely blocked
    game.talkToGuide();
    assert.equal(broadcasts, 0, `${mode} blocks talkToGuide -> guide.Broadcast`);
    assert.equal(talkCalls, 0);
    assert.equal(bannerCalls, 0);
    assert.equal(clockStarts, 0);
  }

  // When idle, task button is re-enabled and restored to original markup
  game.talking = false;
  game._cleaningUp = false;
  game.api.grading = null;
  game._gradingActive = false;
  game.updateBusyControls();
  assert.equal(taskBtn.disabled, false);
  assert.equal(taskBtn.getAttribute('aria-disabled'), undefined);
  assert.equal(taskBtn.innerHTML, '<kbd>G</kbd> Get task');
});

test('talkToGuide opens nearby AWS service voice dialog with G even when a quest is active, when busy, or when sign is closer than a guide', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage({ api_key: 'k1' }),
    document: { getElementById: () => null },
  });

  const shownServices = [];
  let instructionsOpened = 0;
  let guideBroadcasts = 0;
  let busyNotified = 0;
  const makeGuide = (x, z) => ({
    _position: { x, y: 0, z },
    Broadcast() { guideBroadcasts++; },
  });

  let currentGuide = null;
  let currentLandmark = null;
  let lastStatus = '';
  const game = {
    getAuthToken: () => 'jwt-1',
    player: { _position: { x: 0, y: 0, z: 0 } },
    api: { quest: { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic', instruction: 'Create queue' }, grading: null },
    talking: false,
    _cleaningUp: false,
    _gradingActive: false,
    nearbyGuide: () => currentGuide,
    nearbyAwsLandmark: () => currentLandmark,
    showService: svc => shownServices.push(svc),
    showInstructions: () => { instructionsOpened++; },
    status: msg => { lastStatus = msg; },
    _activeAwsOperation: Game.prototype._activeAwsOperation,
    _notifyBusyOperation: () => { busyNotified++; },
    talkToGuide: Game.prototype.talkToGuide,
  };

  // 1. Active quest + standing near AWS sign -> pressing G opens service/voice dialog, NOT task instructions
  currentGuide = null;
  currentLandmark = { service: 's3', x: 5, z: 0 };
  game.talkToGuide();
  assert.deepEqual(shownServices, ['s3']);
  assert.equal(instructionsOpened, 0);

  // 2. Active AWS setup/cleanup/grading + standing near AWS sign -> pressing G still opens voice dialog
  game.talking = true;
  currentLandmark = { service: 'lambda', x: 4, z: 0 };
  game.talkToGuide();
  assert.deepEqual(shownServices, ['s3', 'lambda']);
  assert.equal(busyNotified, 0);
  game.talking = false;

  // 3. Both sign (dist 4) and guide (dist 10) within range -> closer sign wins
  currentGuide = makeGuide(10, 0);
  currentLandmark = { service: 'dynamodb', x: 4, z: 0 };
  game.talkToGuide();
  assert.deepEqual(shownServices, ['s3', 'lambda', 'dynamodb']);
  assert.equal(guideBroadcasts, 0);

  // 4. Guide (dist 4) closer than sign (dist 14) with no quest -> guide wins
  game.api.quest = null;
  currentGuide = makeGuide(4, 0);
  currentLandmark = { service: 'dynamodb', x: 14, z: 0 };
  game.talkToGuide();
  assert.equal(guideBroadcasts, 1);
  assert.equal(shownServices.length, 3);

  // 5. No sign and no guide nearby + active quest -> pressing G does NOT open instructions; hints Mission details
  game.api.quest = { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic', instruction: 'Create queue' };
  currentGuide = null;
  currentLandmark = null;
  game.talkToGuide();
  assert.equal(instructionsOpened, 0);
  assert.equal(lastStatus, 'Walk closer to an NPC guide to talk, or click Mission details on the right to view your active task.');

  // 6. Standing near guide + active quest -> pressing G opens quest instructions
  currentGuide = makeGuide(8, 0);
  game.talkToGuide();
  assert.equal(instructionsOpened, 1);
});

test('per-phase wait-time estimates render in live banner timer, Task Modal, Quest Card, and persist via GameApi', async () => {
  const makeEl = () => {
    const classes = new Set();
    const children = [];
    return {
      hidden: true,
      textContent: '',
      innerHTML: '',
      href: '',
      dataset: {},
      scrollTop: 0,
      children,
      get childElementCount() { return children.length; },
      replaceChildren(...items) { children.length = 0; children.push(...items); },
      appendChild(item) { children.push(item); return item; },
      append(...items) { children.push(...items); },
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) classes.delete(name);
            else classes.add(name);
          } else if (force) classes.add(name);
          else classes.delete(name);
        },
        contains(name) { return classes.has(name); },
      },
    };
  };

  let nowMs = 1_000_000;
  let tickFn = null;
  const els = {
    'status': makeEl(),
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-timer': makeEl(),
    'mission-result-notify': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
    'task-dialog': { open: false, dataset: {}, showModal() { this.open = true; }, close() { this.open = false; } },
    'task-instructions': makeEl(),
    'task-wait-summary': makeEl(),
    'task-check-banner': makeEl(),
    'task-check-message': makeEl(),
    'task-check-log': makeEl(),
    'task-marks-link': makeEl(),
    'reader-kind': makeEl(),
    'task-title': makeEl(),
    'task-help': makeEl(),
    'reset-task': makeEl(),
    'skip-task': makeEl(),
    'result-link': makeEl(),
    'mission-services': makeEl(),
    'quest-meta': makeEl(),
    'quest-title': makeEl(),
    'quest-description': makeEl(),
    'quest-state': makeEl(),
    'instructions-button': makeEl(),
  };
  const document = {
    getElementById: id => els[id] || null,
    createElement: () => makeEl(),
  };

  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage({ api_key: 'k1' }),
    document,
    Date: { now: () => nowMs },
    URL,
    renderMarkdown: text => `<p>${text}</p>`,
    missionServices: () => [],
    AWS_SERVICES: {},
    setInterval: fn => { tickFn = fn; return 1; },
    clearInterval: () => { tickFn = null; },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });

  const game = {
    api: {
      quest: {
        name: '182_kinesis_lambda_mapping_beginner',
        title: 'Kinesis Lambda Mapping',
        category: 'Streaming',
        taskType: 'modify',
        difficulty: 'beginner',
        estimatedMinutes: 20,
        instruction: 'Configure mapping',
        setupSecondsEstimate: 24,
        checkSecondsEstimate: 77,
        checkFailSecondsEstimate: 2,
        cleanupSecondsEstimate: 25,
      },
      activeWsUrl: 'wss://example.com/ws',
      grading: null,
    },
    dodge: { remaining: 0 },
    guard: { release() {} },
    status: Game.prototype.status,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
    formatWaitEstimate: Game.prototype.formatWaitEstimate,
    formatQuestWaitSummary: Game.prototype.formatQuestWaitSummary,
    _renderGradingClock: Game.prototype._renderGradingClock,
    setGradingExpectedSeconds: Game.prototype.setGradingExpectedSeconds,
    startGradingClock: Game.prototype.startGradingClock,
    stopGradingClock: Game.prototype.stopGradingClock,
    showMissionBanner: Game.prototype.showMissionBanner,
    onGraderStatus: Game.prototype.onGraderStatus,
    showQuest: Game.prototype.showQuest,
    showReader: Game.prototype.showReader,
  };

  // 1. Live wait banner: 0s / ~35s -> 12s / ~35s -> 42s (est. ~35s) (never negative!)
  game.showMissionBanner('grading', 'GRADING', 'Checking mission...', 'Validating...', 0, { phase: 'check', expectedSeconds: 35 });
  assert.equal(els['mission-result-timer'].textContent, '0s / ~35s');
  nowMs += 12_000;
  tickFn();
  assert.equal(els['mission-result-timer'].textContent, '12s / ~35s');
  nowMs += 30_000;
  tickFn();
  assert.equal(els['mission-result-timer'].textContent, '42s (est. ~35s)');

  // 2. Dynamic WS RUNNING frame transitioning from check -> cleanup updates badge + estimate cleanly
  game._gradingActive = true;
  game.onGraderStatus('Validation passed! Cleaning up AWS lab resources...', {
    current_phase: 'cleanup',
    expected_seconds: 17,
    cleanup_seconds_estimate: 17,
  });
  assert.equal(els['mission-result-badge'].textContent, 'CLEANING UP...');
  assert.equal(els['mission-result-timer'].textContent, '0s / ~17s');
  game._gradingActive = false;
  game.stopGradingClock();

  // 3. Task Modal & Quest Card wait-time summaries
  game.showQuest(false);
  const metaTexts = els['quest-meta'].children.map(c => c.textContent);
  assert.ok(metaTexts.includes('Setup ~24s · Check ~1m 17s · Cleanup ~25s'), `Unexpected quest meta: ${metaTexts}`);

  game.showReader('Kinesis Lambda Mapping', 'Configure mapping', 'task');
  assert.equal(els['task-wait-summary'].hidden, false);
  assert.equal(els['task-wait-summary'].textContent, 'Est. wait: Setup ~24s · Check ~1m 17s (fail ~2s) · Cleanup ~25s');

  // 4. 1s create-task setup renders "Setup Instant"
  game.api.quest = {
    name: '101_cloudwatch_alarms_beginner',
    instruction: 'Create alarm',
    setupSecondsEstimate: 1,
    checkSecondsEstimate: 3,
    checkFailSecondsEstimate: 2,
    cleanupSecondsEstimate: 57,
  };
  game.showReader('CloudWatch Alarms', 'Create alarm', 'task');
  assert.equal(els['task-wait-summary'].textContent, 'Est. wait: Setup Instant · Check ~3s · Cleanup ~57s');

  // 5. GameApi persists all 4 wait estimates on requestQuest and backfills on fetchStatus
  const keys = storage({ api_key: 'k-wait' });
  const session = storage();
  class WaitMockSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      this.listeners = {};
      queueMicrotask(() => this.emit('open', {}));
    }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter(f => f !== fn); }
    emit(ev, payload) { for (const fn of [...(this.listeners[ev] || [])]) fn(payload); }
    send(raw) {
      const frame = JSON.parse(raw);
      queueMicrotask(() => {
        if (frame.action === 'talk') {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: frame.requestId,
              data: {
                status: 'OK',
                task_id: '001_sqs_queue_basic',
                task_description: 'Create queue',
                setup_seconds_estimate: 1,
                check_seconds_estimate: 4,
                check_fail_seconds_estimate: 2,
                cleanup_seconds_estimate: 18,
              },
            }),
          });
        } else if (frame.action === 'status') {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: frame.requestId,
              data: {
                status: 'IN_PROGRESS',
                task_id: '001_sqs_queue_basic',
                setup_seconds_estimate: 1,
                check_seconds_estimate: 5,
                check_fail_seconds_estimate: 3,
                cleanup_seconds_estimate: 20,
              },
            }),
          });
        }
      });
    }
  }
  const api = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    keys,
    getToken: () => 'jwt-wait',
    storage: session,
    WebSocketCtor: WaitMockSocket,
  });
  const res = await api.requestQuest('village:Elder');
  assert.equal(res.task.setupSecondsEstimate, 1);
  assert.equal(res.task.checkSecondsEstimate, 4);
  assert.equal(res.task.checkFailSecondsEstimate, 2);
  assert.equal(res.task.cleanupSecondsEstimate, 18);

  const st = await api.fetchStatus();
  assert.equal(st.checkSecondsEstimate, 5);
  assert.equal(st.cleanupSecondsEstimate, 20);
  assert.equal(api.quest.checkSecondsEstimate, 5);
  assert.equal(api.quest.cleanupSecondsEstimate, 20);
});

test('GameApi challenge vs detailed guide zero-leakage, unlock_instruction action, and marks UI', async () => {
  const { GameApi } = await import('../v2/api.js');
  const keys = storage({ api_key: 'demo-key' });
  const session = storage();
  const sentActions = [];

  class GuideMockSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      this.listeners = {};
      queueMicrotask(() => this.emit('open', {}));
    }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter(f => f !== fn); }
    emit(ev, payload) { for (const fn of [...(this.listeners[ev] || [])]) fn(payload); }
    send(raw) {
      const frame = JSON.parse(raw);
      sentActions.push(frame.action);
      queueMicrotask(() => {
        if (frame.action === 'talk' && frame.intent === 'start') {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: frame.requestId,
              data: {
                status: 'OK',
                task_id: '003_lambda_dynamodb_debug',
                title: 'Debug Lambda Writer',
                task_description: '# Challenge\nFix `aws-game-writer-123`.',
                challenge_text: '# Challenge\nFix `aws-game-writer-123`.',
                detailed_instruction_text: '',
                has_detailed_instruction: true,
                detailed_instruction_unlocked: false,
                full_marks: 20,
                current_max_marks: 20,
              },
            }),
          });
        } else if (frame.action === 'unlock_instruction') {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: frame.requestId,
              data: {
                status: 'OK',
                task_id: '003_lambda_dynamodb_debug',
                challenge_text: '# Challenge\nFix `aws-game-writer-123`.',
                detailed_instruction_text: '# Detailed Guide\nStep 1: open Lambda `aws-game-writer-123`.',
                has_detailed_instruction: true,
                detailed_instruction_unlocked: true,
                full_marks: 20,
                current_max_marks: 10,
              },
            }),
          });
        } else if (frame.action === 'talk' && frame.intent === 'grade') {
          this.emit('message', {
            data: JSON.stringify({
              type: 'game_status',
              request_id: frame.requestId,
              data: {
                status: 'COMPLETED',
                task_id: '003_lambda_dynamodb_debug',
                points_earned: 10,
                full_marks: 20,
                hint_used: true,
                mp_rewarded: 20,
              },
            }),
          });
        }
      });
    }
  }

  const api = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    game: 'sample',
    keys,
    getToken: () => 'jwt-demo',
    storage: session,
    WebSocketCtor: GuideMockSocket,
  });

  const started = await api.requestQuest('village:Elder');
  assert.equal(started.task.hasDetailedInstruction, true);
  assert.equal(started.task.detailedInstructionUnlocked, false);
  assert.equal(started.task.fullMarks, 20);
  assert.equal(started.task.currentMaxMarks, 20);
  assert.equal(started.task.detailedInstructionText, undefined);

  const unlocked = await api.unlockDetailedInstruction();
  assert.ok(sentActions.includes('unlock_instruction'));
  assert.equal(unlocked.quest.detailedInstructionUnlocked, true);
  assert.equal(unlocked.quest.currentMaxMarks, 10);
  assert.match(unlocked.quest.detailedInstructionText, /Step 1: open Lambda/);
  assert.equal(api.quest.currentMaxMarks, 10);

  const graded = await api.gradeQuest();
  assert.equal(graded.isSuccess, true);
  assert.equal(graded.pointsEarned, 10);
  assert.equal(graded.fullMarks, 20);
  assert.equal(graded.hintUsed, true);
  assert.equal(graded.mpRewarded, 20);

  // Verify HTML & SW cache bump + task-dialog guide controls
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /v2\/style\.css\?v=20261230-173/);
  assert.match(html, /v2\/main\.js\?v=20261230-172/);
  assert.match(html, /id="task-marks-bar"/);
  assert.match(html, /id="unlock-guide-btn"/);
  assert.match(html, /id="task-tab-challenge"/);
  assert.match(html, /id="task-tab-detailed"/);
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /aws-warrior-assets-v20261230-173/);
});

test('Game task dialog marks badge, confirm-guarded unlock, tab switch, and My Marks Guide (-50%) badge', async () => {
  const { renderMarkdown } = await import('../v2/markdown.js');
  const {
    SOURCE_STORAGE_KEY,
    MARKS_RESET_KEY,
    filterMarksBySource,
    resolveActiveLastFailed,
    formatTaskLabel,
    safeHttpUrl,
  } = await import('../v2/account-api.js');
  const makeEl = (id = '') => {
    const classes = new Set();
    const attrs = new Map();
    const children = [];
    return {
      id,
      hidden: false,
      disabled: false,
      textContent: '',
      innerHTML: '',
      scrollTop: 0,
      dataset: {},
      children,
      classList: {
        add: (...cs) => cs.forEach(c => classes.add(c)),
        remove: (...cs) => cs.forEach(c => classes.delete(c)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: c => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      appendChild: child => { children.push(child); return child; },
      append: (...cs) => children.push(...cs),
      replaceChildren: (...cs) => { children.length = 0; children.push(...cs); },
    };
  };
  const els = new Map([
    ['task-marks-bar', makeEl('task-marks-bar')],
    ['task-marks-badge', makeEl('task-marks-badge')],
    ['task-guide-tabs', makeEl('task-guide-tabs')],
    ['task-tab-challenge', makeEl('task-tab-challenge')],
    ['task-tab-detailed', makeEl('task-tab-detailed')],
    ['unlock-guide-btn', makeEl('unlock-guide-btn')],
    ['task-instructions', makeEl('task-instructions')],
    ['marks-summary', makeEl('marks-summary')],
    ['marks-last-failed', makeEl('marks-last-failed')],
    ['marks-empty', makeEl('marks-empty')],
    ['marks-table-wrap', makeEl('marks-table-wrap')],
    ['marks-passed-body', makeEl('marks-passed-body')],
  ]);
  const store = storage({ 'aws-warrior:python-source': 'sample' });
  const doc = {
    getElementById: id => els.get(id) || null,
    createElement: tag => makeEl(tag),
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: store,
    document: doc,
    renderMarkdown,
    SOURCE_STORAGE_KEY,
    MARKS_RESET_KEY,
    filterMarksBySource,
    resolveActiveLastFailed,
    formatTaskLabel,
    _accountSafeHttpUrl: safeHttpUrl,
    getStoredTokens: () => ({ idToken: 'jwt-1' }),
    getCurrentUser: () => ({ email: 'student@example.edu' }),
    getTokenIdentity: () => 'student@example.edu',
    URL,
  });

  const quest = {
    name: '003_lambda_dynamodb_debug',
    filter: 'stateful:sample:003_lambda_dynamodb_debug',
    instruction: '# Challenge\nFix `aws-game-writer-123`.',
    challengeText: '# Challenge\nFix `aws-game-writer-123`.',
    detailedInstructionText: '',
    hasDetailedInstruction: true,
    detailedInstructionUnlocked: false,
    fullMarks: 20,
    currentMaxMarks: 20,
  };
  let confirmPayload = null;
  let confirmAnswer = false;
  let unlockedCalls = 0;
  const game = Object.create(Game.prototype);
  game.api = {
    game: 'sample',
    activeWsUrl: 'wss://example.com/ws',
    get quest() { return quest; },
    unlockDetailedInstruction: async () => {
      unlockedCalls += 1;
      quest.detailedInstructionUnlocked = true;
      quest.currentMaxMarks = 10;
      quest.detailedInstructionText = '# Detailed Guide\nStep 1: open `aws-game-writer-123`.';
      return { quest };
    },
  };
  game.confirmPlayerAction = async opts => {
    confirmPayload = opts;
    return confirmAnswer;
  };
  game.showQuest = () => {};
  game.showInstructions = () => {
    game.updateTaskMarksBar('task', quest);
    game.setTaskGuideTab(game._taskGuideTab || 'challenge');
  };
  game.status = () => {};

  // 1. Locked Challenge Mode shows 100% badge + Unlock button, tabs hidden
  game.updateTaskMarksBar('task', quest);
  assert.equal(els.get('task-marks-bar').hidden, false);
  assert.equal(els.get('task-marks-badge').textContent, 'Challenge Mode · 100% Marks (20 pts)');
  assert.equal(els.get('unlock-guide-btn').hidden, false);
  assert.equal(els.get('task-guide-tabs').hidden, true);

  // 2. Cancelling confirm dialog keeps Challenge Mode locked
  confirmAnswer = false;
  await game.unlockDetailedGuide();
  assert.equal(unlockedCalls, 0);
  assert.match(confirmPayload.message, /Reset task/i);
  assert.match(confirmPayload.message, /10 pts/);

  // 3. Confirming unlock switches to Detailed Guide tab & 50% badge with Copy chips on both tabs
  confirmAnswer = true;
  await game.unlockDetailedGuide();
  assert.equal(unlockedCalls, 1);
  assert.equal(els.get('task-marks-badge').textContent, 'Detailed Guide Unlocked · 50% Max Marks (10 / 20 pts)');
  assert.equal(els.get('unlock-guide-btn').hidden, true);
  assert.equal(els.get('task-guide-tabs').hidden, false);
  assert.equal(els.get('task-tab-detailed').getAttribute('aria-selected'), 'true');
  assert.match(els.get('task-instructions').innerHTML, /Step 1: open/);
  assert.match(els.get('task-instructions').innerHTML, /md-copy-btn/);

  // Switching back to Challenge tab renders challenge markdown with Copy chips
  game.setTaskGuideTab('challenge');
  assert.equal(els.get('task-tab-challenge').getAttribute('aria-selected'), 'true');
  assert.match(els.get('task-instructions').innerHTML, /Fix/);
  assert.match(els.get('task-instructions').innerHTML, /md-copy-btn/);

  // 4. My Marks renders 10 / 20 + Guide (-50%) badge when hint_used is true
  game._marksState = {
    activeSourceId: 'sample',
    sources: [{ id: 'sample', label: 'AWS Sample Pack' }],
    lastFailed: null,
    passed: [
      { test: 'stateful:sample:003_lambda_dynamodb_debug', mark: 10, full_marks: 20, hint_used: true, time: '2026-12-12 09:40:00', logUrl: '' },
      { test: 'stateful:sample:001_sqs_queue_basic', mark: 20, full_marks: 20, hint_used: false, time: '2026-12-12 09:20:00', logUrl: '' },
    ],
  };
  game.renderInGameMarks();
  const rows = els.get('marks-passed-body').children;
  assert.equal(rows.length, 2);
  const guideMarkCell = rows[0].children[1];
  assert.match(guideMarkCell.textContent, /10 \/ 20/);
  assert.equal(guideMarkCell.children[0].className, 'marks-guide-badge');
  assert.equal(guideMarkCell.children[0].textContent, 'Guide (-50%)');
  const fullMarkCell = rows[1].children[1];
  assert.equal(fullMarkCell.textContent, '20');
  assert.equal(fullMarkCell.children.length, 0);
});

test('G interaction enforces strict 12u guide and 7.5u front-of-sign AWS landmark proximity even when a quest is active', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(main, /const landmark = this\.nearbyAwsLandmark\?\.\(\);/,
    '#explore-hint landmark prompt stays synced to the strict front-of-sign G radius');

  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage(),
    document: { getElementById: () => null },
    getStoredTokens: () => ({ idToken: 'jwt-1' }),
    getCurrentUser: () => ({ email: 'student@example.edu' }),
    getTokenIdentity: () => 'student@example.edu',
    AWS_LANDMARKS: {
      forest: [
        { service: 's3', x: 6, z: 0, label: 'Amazon S3' },
        { service: 'lambda', x: 10, z: 0, label: 'AWS Lambda' },
      ],
      village: [],
    },
    BUILDINGS: [{ x: 0, z: -20, rotation: 0 }],
    BUILDING_SERVICES: ['iam'],
    AWS_SERVICES: { s3: { label: 'Amazon S3' }, lambda: { label: 'AWS Lambda' }, iam: { label: 'AWS IAM' } },
  });

  const vec = (x, z) => ({
    x, y: 0, z,
    distanceTo(other) { return Math.hypot(this.x - other.x, this.z - other.z); },
  });
  const facingYaw = yaw => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
  let guideBroadcasts = 0;
  let instructionsOpened = 0;
  const shownServices = [];
  let lastStatus = '';

  const guide = {
    _position: vec(18, 0),
    GetComponent: name => (name === 'QuestComponent' ? {} : null),
    Broadcast: () => { guideBroadcasts++; },
  };
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    player: { _position: vec(0, 0), _rotation: facingYaw(Math.PI / 2) },
    map: { id: 'forest' },
    manager: { Filter: fn => [guide].filter(fn) },
    api: { quest: { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic' }, grading: null },
    renderer: { domElement: { focus() {} } },
    showInstructions: () => { instructionsOpened++; },
    showService: svc => shownServices.push(svc),
    status: msg => { lastStatus = msg; },
  });

  // 1. Facing +X at (0,0): landmark at 6u is detected; turning away (-X) rejects it; 10u away is outside 7.5u
  assert.equal(game.nearbyGuide(), null, 'guide at 18u must be out of 12u range');
  assert.equal(game.nearbyAwsLandmark()?.service, 's3', 'landmark 6u ahead within 7.5u is detected');
  game.player._rotation = facingYaw(-Math.PI / 2);
  assert.equal(game.nearbyAwsLandmark(), null, 'landmark 6u behind player must NOT trigger');
  game.talkToGuide();
  assert.deepEqual(shownServices, [], 'pressing G with back turned to sign must not open service dialog');

  game.player._position = vec(-4, 0);
  game.player._rotation = facingYaw(Math.PI / 2);
  assert.equal(game.nearbyAwsLandmark(), null, 'landmark 10u away is outside 7.5u radius');
  game.talkToGuide();
  assert.equal(instructionsOpened, 0);
  assert.equal(guideBroadcasts, 0);
  assert.equal(lastStatus, 'Walk closer to an NPC guide to talk, or click Mission details on the right to view your active task.');

  // Same with no quest -> shows walk-closer hint
  game.api.quest = null;
  game.talkToGuide();
  assert.equal(lastStatus, 'Walk closer to a character with a golden marker or an AWS sign, then press G.');

  // 1b. Village building plaque only triggers in front of wall within 7.5u, not behind wall
  game.map = { id: 'village' };
  game.player._position = vec(1.6, -13);
  game.player._rotation = facingYaw(0);
  assert.equal(game.nearbyAwsLandmark(), null, 'standing behind building wall must not trigger plaque');
  game.player._position = vec(1.6, -8);
  game.player._rotation = facingYaw(Math.PI);
  assert.equal(game.nearbyAwsLandmark()?.service, 'iam', 'standing in front of building plaque triggers IAM');

  // 2. Guide at 18u vs 12u boundary vs 11u
  game.player._position = vec(0, 0);
  game.player._rotation = facingYaw(Math.PI / 2);
  game.map = { id: 'empty' };
  guide._position = vec(18, 0);
  assert.equal(game.nearbyGuide(), null);
  game.talkToGuide();
  assert.equal(guideBroadcasts, 0);

  guide._position = vec(12, 0);
  assert.equal(game.nearbyGuide(), null, 'guide at exact 12u is outside strict < 12 radius');

  guide._position = vec(11, 0);
  assert.equal(game.nearbyGuide(), guide, 'guide within 12u is detected');
  game.talkToGuide();
  assert.equal(guideBroadcasts, 1);

  // Active quest + guide within 12u -> opens instructions cleanly
  game.api.quest = { name: '001_sqs_queue_basic', filter: 'stateful:sample:001_sqs_queue_basic' };
  game.talkToGuide();
  assert.equal(instructionsOpened, 1);

  // 3. Active quest + AWS sign at 6u facing +X beats guide when sign is strictly closer
  game.map = { id: 'forest' };
  guide._position = vec(2, 0);
  game.player._position = vec(1, 0); // dist to guide(2,0) = 1u, dist to s3(6,0) = 5u -> guide wins
  game.talkToGuide();
  assert.equal(instructionsOpened, 2);
  assert.deepEqual(shownServices, []);

  game.player._position = vec(5, 0); // dist to s3(6,0) = 1u < dist to guide(2,0) = 3u -> AWS sign wins!
  game.talkToGuide();
  assert.deepEqual(shownServices, ['s3']);
  assert.equal(instructionsOpened, 2);
});

test('BasicCharacterController supports faster walk/run acceleration and snappy action jump arc', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /data-control-action="jump"/);
  assert.match(main, /event\.code === "Space"[\s\S]*?tryJump/);
  assert.match(main, /action === "jump"/);

  let observedAcc = 0;
  let observedTimeScale = null;
  class BaseCtrl {
    Update() { observedAcc = this._acceleration.z; }
  }
  const Ctrl = runInNewContext(
    main.match(/class BasicCharacterController extends[\s\S]*?(?=\nclass BasicCharacterControllerInput)/)[0] + '\nBasicCharacterController;',
    {
      player_entity: { BasicCharacterController: BaseCtrl },
      THREE: { MathUtils: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) } },
      clearShot: () => true,
      findMovementBlockers: () => [],
    },
  );
  const ctrl = Object.create(Ctrl.prototype);
  const keys = { forward: true, backward: false, left: false, right: false, shift: false, space: false };
  ctrl._params = { game: { dodge: { active: false }, guard: { active: false }, progressChanging: false, traveling: false, weapon: 'Unarmed', worldEvents: {} } };
  ctrl._acceleration = { y: 0.125, z: 50 };
  ctrl._velocity = { z: 0, set() {} };
  ctrl._target = { position: { x: 0, y: 0, z: 0 }, quaternion: { multiply() {} } };
  ctrl._parent = { _position: { x: 0, y: 0, z: 0 }, SetQuaternion() {} };
  ctrl._stateMachine = { _currentState: { Name: 'walk' } };
  ctrl._animations = { run: { action: { setEffectiveTimeScale: s => { observedTimeScale = s; } } } };
  ctrl.GetComponent = name => (name === 'BasicCharacterControllerInput' ? { _keys: keys } : { _target: { parent: true } });
  ctrl._ApplyHeroAttackMotion = () => {};

  // Walk gets 1.3x boost (50 -> 65)
  ctrl.Update(0.016);
  assert.equal(observedAcc, 65);
  assert.equal(observedTimeScale, 1);

  // Sprint gets 1.3 * 1.23 boost (~80 -> with player-entity 2x shift = 160 -> 32 u/s)
  keys.shift = true;
  ctrl.Update(0.016);
  assert.ok(observedAcc > 79 && observedAcc < 81, `expected ~80 sprint acc, got ${observedAcc}`);
  assert.equal(observedTimeScale, 1.25);

  // Action jump: single jump, no mid-air double jump, reaches peak ~4.3u and lands cleanly at y=0
  assert.equal(ctrl.startJump(), true);
  assert.equal(ctrl.startJump(), false, 'no double-jump mid-air');
  let peakY = 0;
  for (let i = 0; i < 60; i++) {
    ctrl.Update(0.02);
    peakY = Math.max(peakY, ctrl.jumpY);
  }
  assert.ok(peakY > 4.0 && peakY < 5.0, `expected peak ~4.3u, got ${peakY}`);
  assert.equal(ctrl.jumpGrounded, true);
  assert.equal(ctrl.jumpY, 0);
  assert.equal(ctrl._target.position.y, 0);
  assert.equal(ctrl.startJump(), true, 'can jump again after landing');
  ctrl.Update(0.1);
  assert.ok(ctrl.jumpY > 1.5);
  ctrl.resetJump();
  assert.equal(ctrl.jumpY, 0);
  assert.equal(ctrl.jumpGrounded, true);

  // Monster jumping: agile ground monster hops while moving and lands cleanly at y=0
  const Npc = runInNewContext(
    main.match(/class NPCController extends[\s\S]*?(?=\nclass EnemyAttackController)/)[0] + '\nNPCController;',
    { npc_entity: { NPCController: class {} } },
  );
  const npc = Object.create(Npc.prototype);
  npc.kind = 'Frog';
  npc.profile = { hover: 0, bob: false, behavior: 'melee' };
  npc._target = { position: { x: 0, y: 0, z: 0 } };
  npc.jumpY = 0;
  npc.jumpVy = 0;
  npc._jumpCooldown = 0;
  let monsterPeak = 0;
  for (let i = 0; i < 45; i++) {
    npc._stepMonsterJump(0.02, true);
    monsterPeak = Math.max(monsterPeak, npc._target.position.y);
  }
  assert.ok(monsterPeak > 2.0, `expected Frog monster jump peak > 2.0, got ${monsterPeak}`);
  assert.equal(npc.jumpY, 0, 'monster should land cleanly on ground');
});
