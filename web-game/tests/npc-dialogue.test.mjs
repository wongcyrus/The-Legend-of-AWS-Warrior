import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  assert.equal(guides.length, 13);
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
    /wounded|Return to village|Sunspire Oasis/i,
  );
  assert.match(
    buildContextGreeting(persona, { hasKey: true, mp: 90 }),
    /90 MP.*Ultimate/i,
  );
  assert.match(
    buildContextGreeting(persona, { hasKey: true, hasQuest: true, lastFailed: true, questTitle: 'SQS Basics' }),
    /SQS Basics.*S3 error log/i,
  );
  assert.match(
    buildContextGreeting(persona, { hasKey: true, visited: true, routeHint: 'Travel to Sunspire Desert.' }),
    /already shines green[\s\S]*Travel to Sunspire Desert\./i,
  );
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
    keys: memoryStorage({ api_key: 'k1' }),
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

test('game-v2.html #npc-dialog and #npc-bubbles follow modern dialog accessibility and zero-double-scroll layout', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');
  const dialogTag = html.match(/<dialog id="npc-dialog"[^>]*>/)[0];
  assert.match(dialogTag, /closedby="any"/);
  assert.doesNotMatch(dialogTag, /role="dialog"|aria-modal/);
  assert.match(html, /id="npc-bubbles"/);
  assert.match(html, /id="npc-accept-mission"/);
  assert.match(html, /id="npc-chat-btn"/);
  assert.match(html, /id="npc-directions-btn"/);
  assert.match(css, /#npc-bubbles\s*\{/);
  assert.match(css, /\.npc-dialogue-body\s*\{[^}]*overscroll-behavior:\s*contain/);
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
