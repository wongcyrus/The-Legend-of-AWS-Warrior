import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { MAPS } from '../v2/maps.js';
import { allMapGuides, GuideRotation } from '../v2/guide-rotation.js';
import {
  NPC_PERSONAS,
  getNpcPersona,
  buildContextGreeting,
  pickSmallTalkLine,
  pickAmbientLine,
} from '../v2/npc-dialogue.js';
import { NpcSpeechBubbles } from '../v2/npc-bubbles.js';
import { GameApi } from '../v2/api.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: k => { delete data[k]; },
  };
}

test('all 13 map guides have distinct NPC personas, contextual greetings, and curated small talk', () => {
  const guides = allMapGuides(MAPS);
  assert.equal(guides.length, 22);
  for (const g of guides) {
    assert.ok(Object.hasOwn(NPC_PERSONAS, g.key), `Missing NPC persona for ${g.key}`);
    const persona = getNpcPersona(g.mapId, g.name);
    assert.ok(Array.isArray(persona.smallTalk) && persona.smallTalk.length >= 3);
    assert.ok(Array.isArray(persona.ambientLines) && persona.ambientLines.length >= 2);
    assert.ok(pickSmallTalkLine(g.mapId, g.name, 0).length > 10);
    assert.ok(pickAmbientLine(g.mapId, g.name, { seed: 1 }).length > 5);
  }

  const persona = getNpcPersona('village', 'Village keeper');
  assert.match(
    buildContextGreeting(persona, { hasKey: true, awsStatus: 'expired' }),
    /expired/i,
  );
  assert.match(
    buildContextGreeting(persona, { hasKey: true, hpRatio: 0.25 }),
    /wounded|Cloudhaven|Sunspire Oasis/i,
  );
  assert.match(
    buildContextGreeting(persona, { hasKey: true, mp: 90 }),
    /90 MP.*Global Deployment/i,
  );
  assert.match(
    buildContextGreeting(persona, { hasKey: true, hasQuest: true, lastFailed: true, questTitle: 'SQS Basics' }),
    /SQS Basics.*S3 report/i,
  );
  const visitedWithCooldown = buildContextGreeting(persona, {
    hasKey: true,
    visited: true,
    cooldownMinutes: 29,
    routeHint: 'Travel to Sunspire Desert.',
  });
  assert.match(visitedWithCooldown, /~29m.*travel to Sunspire Desert\./i);
  assert.doesNotMatch(visitedWithCooldown, /Next mission lead|Suggestion:/i);
});

test('NpcSpeechBubbles renders nearby ambient bubbles, enforces cooldowns, and clears on pause', () => {
  const prevDoc = globalThis.document;
  const created = [];
  const container = {
    appendChild(el) { created.push(el); el.removed = false; },
  };
  globalThis.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: '',
        textContent: '',
        hidden: false,
        style: {},
        removed: false,
        remove() { this.removed = true; },
      };
    },
  };
  try {
    const bubbles = new NpcSpeechBubbles(container);
    const guide = {
      Active: true,
      _position: { x: 10, y: 0, z: 3 },
      guideInfo: { mapId: 'village', name: 'Village keeper' },
    };

    bubbles.update(0.1, {
      guides: [guide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 400, y: 200, z: 0.2 }),
    });
    assert.equal(created.length, 1);
    assert.ok(bubbles.active);
    assert.equal(created[0].removed, false);

    // Pausing removes active bubble cleanly
    bubbles.update(0.1, { paused: true });
    assert.equal(bubbles.active, null);
    assert.equal(created[0].removed, true);

    // Within 18s cooldown, the same NPC does not immediately re-pop
    bubbles.update(1.0, {
      guides: [guide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 400, y: 200, z: 0.2 }),
    });
    assert.equal(created.length, 1);

    // After 18s cooldown expires, a new bubble appears
    bubbles.clockSeconds += 19;
    bubbles.update(0.1, {
      guides: [guide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 400, y: 200, z: 0.2 }),
    });
    assert.equal(created.length, 2);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('GuideRotation.syncFromServer and GameApi.requestQuest enforce DB-backed NPC IDs', async () => {
  const rot = new GuideRotation({ storage: memoryStorage(), maps: MAPS });
  rot.selectAccount('k1', '');
  const synced = rot.syncFromServer(['village:Village keeper', 'unknown:bad_npc']);
  assert.equal(synced.count, 1);
  assert.equal(rot.isVisited('village', 'Village keeper'), true);
  assert.equal(rot.isVisited('unknown', 'bad_npc'), false);

  const sentFrames = [];
  class FakeWS {
    constructor() {
      this.readyState = 1;
      this.listeners = { open: [], message: [], error: [], close: [] };
      setTimeout(() => this.listeners.open.forEach(fn => fn()), 0);
    }
    addEventListener(type, fn) { this.listeners[type]?.push(fn); }
    removeEventListener(type, fn) {
      this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn);
    }
    send(raw) {
      const frame = JSON.parse(raw);
      sentFrames.push(frame);
      const reply = frame.npc === 'village:Village keeper'
        ? {
            status: 'NPC_VISITED',
            npc: 'village:Village keeper',
            visited_npcs: ['village:Village keeper'],
            message: 'Already completed with Village keeper.',
          }
        : {
            status: 'OK',
            npc: frame.npc,
            task_id: '002_s3_static',
            filter: 'stateful:sample:002_s3_static',
            task_description: 'Create S3 bucket.',
            visited_npcs: ['village:Village keeper'],
          };
      this.listeners.message.forEach(fn => fn({
        data: JSON.stringify({ type: 'game_status', request_id: frame.requestId, data: reply }),
      }));
    }
  }
  FakeWS.OPEN = 1;

  const client = new GameApi({
    baseUrl: 'https://example.com/Prod/',
    wsUrl: 'wss://example.com/ws',
    storage: memoryStorage(),
    keys: memoryStorage(),
    getToken: () => 'k1',
    WebSocketCtor: FakeWS,
  });

  const blocked = await client.requestQuest('village:Village keeper');
  assert.equal(blocked.npcVisited, true);
  assert.deepEqual(blocked.visitedNpcs, ['village:Village keeper']);
  assert.equal(sentFrames[0].npc, 'village:Village keeper');

  const ok = await client.requestQuest('mountains:Mountain ranger');
  assert.equal(ok.task.npc, 'mountains:Mountain ranger');
  assert.deepEqual(ok.visitedNpcs, ['village:Village keeper']);
  assert.equal(client.quest.npc, 'mountains:Mountain ranger');
});

test('game-v2.html uses non-blocking #rpg-dialogue bar (not modal #npc-dialog) and #npc-bubbles', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="npc-dialog"/);
  assert.match(html, /<section id="rpg-dialogue" class="v2-ui rpg-dialogue"/);
  assert.match(html, /id="npc-bubbles"/);
  assert.match(html, /id="rpg-accept-mission"/);
  assert.match(html, /id="rpg-dialogue-next"/);
  assert.doesNotMatch(html, /id="rpg-chat-btn"/);
  assert.doesNotMatch(html, /id="rpg-directions-btn"/);
  assert.match(css, /#npc-bubbles\s*\{/);
  assert.match(css, /\.rpg-dialogue\s*\{[^}]*position:\s*fixed/);
});

test('GuideRotation enforces 30-minute per-guide cooldown alongside server sync', () => {
  const store = memoryStorage();
  const rot = new GuideRotation({ storage: store, maps: MAPS });
  const t0 = 1_700_000_000_000;
  rot.selectAccount('k1', '', t0);
  rot.markVisited('village', 'Village keeper', t0);
  assert.equal(rot.isVisited('village', 'Village keeper', t0 + 1000), true);
  assert.equal(rot.remainingCooldownSeconds('village', 'Village keeper', t0 + 5 * 60 * 1000), 25 * 60);

  // After 30 minutes elapse, the guide unlocks automatically without wrapping all 13 guides
  const tAfter31m = t0 + 31 * 60 * 1000;
  assert.equal(rot.isVisited('village', 'Village keeper', tAfter31m), false);
  assert.equal(rot.remainingCooldownSeconds('village', 'Village keeper', tAfter31m), 0);

  // Server sync with remaining cooldown seconds initializes exact countdown
  rot.syncFromServer(['desert:Desert wayfinder'], { 'desert:Desert wayfinder': 600 }, tAfter31m);
  assert.equal(rot.remainingCooldownSeconds('desert', 'Desert wayfinder', tAfter31m + 60_000), 540);
  assert.equal(rot.isVisited('desert', 'Desert wayfinder', tAfter31m + 601_000), false);
});

test('celebrateAllTasksComplete triggers victory sound, 3D burst, banner, and victory reader dialog', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    THREE: {
      Vector3: class {
        constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
        clone() { return new this.constructor(this.x, this.y, this.z); }
        add(v) { return new this.constructor(this.x + v.x, this.y + v.y, this.z + v.z); }
      },
    },
  });

  const calls = [];
  const fakeGame = {
    api: { game: 'sample', graderOptions: { backends: [{ id: 'python', sources: [{ id: 'sample', label: 'AWS Sample Pack' }] }] } },
    player: { _position: { clone() { return { add() { return { x: 0, y: 10, z: 0 }; } }; } } },
    manager: {
      Get(name) {
        if (name !== 'level-up-spawner') return null;
        return { GetComponent: () => ({ Spawn: () => calls.push('spawn') }) };
      },
    },
    feedback: { show: (_p, text) => calls.push(`float:${text}`) },
    sound: { play: s => calls.push(`sound:${s}`) },
    showQuest: v => calls.push(`quest:${v}`),
    status: s => calls.push(`status:${s}`),
    setQuestCardState: s => calls.push(`card:${s}`),
    setTabTitle: t => calls.push(`title:${t}`),
    showMissionBanner: (_k, badge, title, detail) => calls.push(`banner:${badge}:${title}:${detail}`),
    showReader: (title, body, kind, opts) => calls.push(`reader:${title}:${kind}:${opts?.eyebrow}:${opts?.checkMessage}`),
    _safeHttpUrl: u => u || '',
    _activePackDisplayName() { return Game.prototype._activePackDisplayName.call(this); },
  };

  Game.prototype.celebrateAllTasksComplete.call(fakeGame, {
    completedCount: 3,
    totalTasks: 3,
    totalScore: 75,
    rewardSummary: 'Rewards: Full HP restored · +20 MP',
  });

  assert.equal(fakeGame._packAllCompleted, true);
  assert.ok(calls.includes('spawn'));
  assert.ok(calls.includes('sound:missionPass'));
  assert.ok(calls.includes('quest:true'));
  assert.ok(calls.some(c => c.startsWith('float:LAB PACK MASTERED!')));
  assert.ok(calls.some(c => c.startsWith('banner:PACK COMPLETE 🏆:AWS Sample Pack Complete!:3 / 3 tasks completed · 75 total marks')));
  assert.ok(calls.some(c => c.startsWith('reader:Lab Pack Mastered!:pass:ALL MISSIONS COMPLETE 🏆:AWS Sample Pack: 3 / 3 tasks completed · 75 total marks')));
});

test('destructive Reset/Skip buttons are separated from Close and confirmPlayerAction enforces typed RESET guard', async () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(html, /<div class="dialog-actions task-dialog-actions">[\s\S]*?<div class="task-danger-actions">[\s\S]*?id="reset-task"[^>]*danger-btn[\s\S]*?id="skip-task"[^>]*danger-btn[\s\S]*?<\/div>[\s\S]*?<div class="task-primary-actions">[\s\S]*?id="close-task"[^>]*primary-close-btn/);
  const confirmTag = html.match(/<dialog id="confirm-dialog"[^>]*>/)[0];
  assert.doesNotMatch(confirmTag, /role="dialog"|aria-modal/);
  assert.match(main, /async resetInGameMarks\(\)[\s\S]*?confirmPlayerAction\([\s\S]*?requireWord:\s*"RESET"/);

  const makeEl = () => ({
    textContent: '',
    value: '',
    placeholder: '',
    hidden: false,
    disabled: false,
    open: false,
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn);
    },
    emit(type) { (this.listeners[type] || []).forEach(fn => fn()); },
    showModal() { this.open = true; },
    close() { this.open = false; this.emit('close'); },
    focus() {},
  });
  const els = {
    'confirm-dialog': makeEl(),
    'confirm-dialog-eyebrow': makeEl(),
    'confirm-dialog-title': makeEl(),
    'confirm-dialog-message': makeEl(),
    'confirm-dialog-guard': makeEl(),
    'confirm-dialog-input-label': makeEl(),
    'confirm-dialog-input': makeEl(),
    'confirm-dialog-ok': makeEl(),
    'confirm-dialog-cancel': makeEl(),
  };
  const doc = { getElementById: id => els[id] || null };
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: doc,
  });
  const fakeGame = { sound: { play() {} } };

  // Cancel returns false without confirming
  const pCancel = Game.prototype.confirmPlayerAction.call(fakeGame, {
    title: 'Reset task?',
    requireWord: 'RESET',
  });
  assert.equal(els['confirm-dialog'].open, true);
  assert.equal(els['confirm-dialog-guard'].hidden, false);
  assert.equal(els['confirm-dialog-ok'].disabled, true);
  els['confirm-dialog-cancel'].emit('click');
  assert.equal(await pCancel, false);
  assert.equal(els['confirm-dialog'].open, false);

  // Confirm stays disabled until RESET is typed
  const pOk = Game.prototype.confirmPlayerAction.call(fakeGame, {
    title: 'Reset all marks?',
    requireWord: 'RESET',
  });
  els['confirm-dialog-input'].value = 'wrong';
  els['confirm-dialog-input'].emit('input');
  assert.equal(els['confirm-dialog-ok'].disabled, true);
  els['confirm-dialog-ok'].emit('click');
  assert.equal(els['confirm-dialog'].open, true);

  els['confirm-dialog-input'].value = 'reset';
  els['confirm-dialog-input'].emit('input');
  assert.equal(els['confirm-dialog-ok'].disabled, false);
  els['confirm-dialog-ok'].emit('click');
  assert.equal(await pOk, true);
  assert.equal(els['confirm-dialog'].open, false);
});

test('Entity-shaped guides without .Active keep #rpg-dialogue and NpcSpeechBubbles working', () => {
  const prevDoc = globalThis.document;
  const created = [];
  const container = {
    appendChild(el) { created.push(el); el.removed = false; },
  };
  globalThis.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: '',
        textContent: '',
        hidden: false,
        style: {},
        removed: false,
        remove() { this.removed = true; },
      };
    },
  };
  try {
    const bubbles = new NpcSpeechBubbles(container);
    const parent = { _entities: [] };
    const entityGuide = {
      _parent: parent,
      _position: { x: 10, y: 0, z: 3 },
      guideInfo: { mapId: 'village', name: 'Village keeper' },
    };
    parent._entities.push(entityGuide);

    bubbles.update(0.1, {
      guides: [entityGuide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 400, y: 200, z: 0.2 }),
    });
    assert.equal(created.length, 1);
    assert.ok(bubbles.active);

    // Next frame keeps bubble alive when entity remains active in EntityManager._entities
    bubbles.update(0.1, {
      guides: [entityGuide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 400, y: 200, z: 0.2 }),
    });
    assert.ok(bubbles.active);
    assert.equal(created[0].removed, false);

    // Removing from EntityManager._entities (or clearing guideInfo) deactivates & clears bubble
    parent._entities.length = 0;
    bubbles.update(0.1, {
      guides: [entityGuide],
      playerPosition: { x: 12, z: 5 },
      project: () => ({ x: 400, y: 200, z: 0.2 }),
    });
    assert.equal(bubbles.active, null);
    assert.equal(created[0].removed, true);
  } finally {
    globalThis.document = prevDoc;
  }

  const mainSource = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(mainSource, /!this\._npcDialogGuide\?\.Active\b/);
  assert.match(mainSource, /guide\?\.Active !== false/);
});

test('interactWithGuide skips chat bar when NPC has mission and opens chat only when guide cannot provide mission', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const box = { hidden: true };
  const doc = { getElementById: id => (id === 'rpg-dialogue' ? box : null) };
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: memoryStorage(),
    document: doc,
  });

  const guide = { guideInfo: { mapId: 'village', name: 'Village keeper' } };
  let talkCalls = 0, openCalls = 0, cycleCalls = 0, closeCalls = 0;
  const ctx = {
    getAuthToken: () => 'test-token',
    api: { quest: null },
    map: { id: 'village' },
    _packAllCompleted: false,
    _npcDialogGuide: null,
    guideRotation: { isVisited: () => false },
    talk() { talkCalls++; },
    openNpcDialog(g) { openCalls++; box.hidden = false; this._npcDialogGuide = g; },
    cycleNpcSmallTalk() { cycleCalls++; },
    closeNpcDialogue() { closeCalls++; box.hidden = true; },
    showInstructions() {},
    showKeyDialog() {},
    status() {},
  };

  // Golden guide with available mission goes straight to talk() with no chat bar
  Game.prototype.interactWithGuide.call(ctx, guide);
  assert.equal(talkCalls, 1);
  assert.equal(openCalls, 0);
  assert.equal(closeCalls, 1);

  // Visited / cooldown guide opens #rpg-dialogue and cycles tips on repeat press, without talk()
  ctx.guideRotation = { isVisited: () => true };
  Game.prototype.interactWithGuide.call(ctx, guide);
  assert.equal(talkCalls, 1);
  assert.equal(openCalls, 1);
  assert.equal(box.hidden, false);

  Game.prototype.interactWithGuide.call(ctx, guide);
  assert.equal(cycleCalls, 1);
  assert.equal(talkCalls, 1);

  // Completed pack also routes any guide to #rpg-dialogue instead of talk()
  box.hidden = true;
  ctx._npcDialogGuide = null;
  ctx.guideRotation = { isVisited: () => false };
  ctx._packAllCompleted = true;
  Game.prototype.interactWithGuide.call(ctx, guide);
  assert.equal(openCalls, 2);
  assert.equal(talkCalls, 1);
});
