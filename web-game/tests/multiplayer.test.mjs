import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MultiplayerClient,
  MP_PREF_KEY,
  MP_NAME_KEY,
  MP_ROOM_KEY,
  sanitizeRoomInput,
} from "../v2/multiplayer-client.js";
import { drawMinimap } from "../v2/minimap.js";
import { MAPS } from "../v2/maps.js";

function memStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

test("MultiplayerClient enforces examMode / disabled flags and sanitizes room codes", () => {
  const storage = memStorage({ api_key: "key-1" });
  const examClient = new MultiplayerClient({ baseUrl: "https://example.invalid/Prod/", enabled: true, examMode: true, storage });
  assert.equal(examClient.isPreferenceEnabled(), false);

  const disabledClient = new MultiplayerClient({ baseUrl: "https://example.invalid/Prod/", enabled: false, storage });
  assert.equal(disabledClient.isPreferenceEnabled(), false);

  assert.equal(sanitizeRoomInput("Room One!"), "cloudlands");
  assert.equal(sanitizeRoomInput("  IT114-Lab1 "), "it114-lab1");
});

test("MultiplayerClient joins MicroVM via API Gateway, passes protocols, sends hello, throttles state, and forwards kill contributors", async () => {
  const storage = memStorage({
    api_key: "secret-student-key",
    [MP_NAME_KEY]: "Alice",
    [MP_ROOM_KEY]: "section-a",
  });
  const fetchCalls = [];
  const wsSent = [];
  const wsInstances = [];

  class MockWs {
    static OPEN = 1;
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 1;
      this._listeners = {};
      wsInstances.push(this);
      queueMicrotask(() => {
        for (const fn of this._listeners.open || []) fn();
      });
    }
    addEventListener(type, fn) {
      (this._listeners[type] ||= []).push(fn);
    }
    send(raw) {
      wsSent.push(JSON.parse(raw));
    }
    emitMessage(payload) {
      for (const fn of this._listeners.message || []) fn({ data: JSON.stringify(payload) });
    }
    close(code = 1000) {
      this.readyState = 3;
      for (const fn of this._listeners.close || []) fn({ code });
    }
  }

  let killedPayload = null;
  let welcomed = false;
  const client = new MultiplayerClient({
    baseUrl: "https://example.invalid/Prod/",
    enabled: true,
    examMode: false,
    storage,
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          roomId: "section-a",
          microvmId: "mvm-99",
          wsUrl: "wss://mvm-99.microvms.us-east-1.amazonaws.com/mp",
          protocols: [
            "lambda-microvms",
            "lambda-microvms.authentication.jwe-token-abc",
            "lambda-microvms.port.8080",
          ],
          joinTicket: "ticket-body.ticket-sig",
          playerId: "p123",
          displayName: "Alice",
        }),
      };
    },
    WebSocketImpl: MockWs,
    callbacks: {
      onWelcome: () => { welcomed = true; },
      onMonsterKilled: evt => { killedPayload = evt; },
    },
  });

  const ok = await client.connect({ mapId: "village", hero: "daodun", x: 10, z: 20, yaw: 1.2 });
  assert.equal(ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, "https://example.invalid/Prod/mp/join");
  assert.equal(fetchCalls[0].init.headers["x-api-key"], "secret-student-key");
  assert.deepEqual(JSON.parse(fetchCalls[0].init.body), { roomId: "section-a", displayName: "Alice" });

  await new Promise(r => setTimeout(r, 10));
  assert.equal(wsInstances.length, 1);
  assert.equal(wsInstances[0].url, "wss://mvm-99.microvms.us-east-1.amazonaws.com/mp");
  assert.deepEqual(wsInstances[0].protocols, [
    "lambda-microvms",
    "lambda-microvms.authentication.jwe-token-abc",
    "lambda-microvms.port.8080",
  ]);
  assert.equal(wsSent[0].type, "hello");
  assert.equal(wsSent[0].joinTicket, "ticket-body.ticket-sig");

  wsInstances[0].emitMessage({
    type: "welcome",
    playerId: "p123",
    displayName: "Alice",
    roomId: "section-a",
    mapId: "village",
    players: [{ id: "p123", name: "Alice" }, { id: "peer1", name: "Bob" }],
    monsters: [],
  });
  assert.equal(welcomed, true);
  assert.equal(client.isCoopActive(), true);
  assert.equal(client.onlinePlayers.size, 2);

  // Throttling: immediate first send, skip within 100ms, allow immediately on hero swap.
  assert.equal(client.sendState({ mapId: "village", x: 1, z: 2, yaw: 0, hero: "daodun", weapon: "Sword", shield: "Shield_Round", finish: "plain", state: "walk" }, 1000), true);
  assert.equal(client.sendState({ mapId: "village", x: 2, z: 2, yaw: 0, hero: "daodun", weapon: "Sword", shield: "Shield_Round", finish: "plain", state: "walk" }, 1040), false);
  assert.equal(client.sendState({ mapId: "village", x: 2, z: 2, yaw: 0, hero: "fox", weapon: "Sword", shield: "Shield_Round", finish: "plain", state: "walk" }, 1050), true);
  assert.equal(client.sendState({ mapId: "village", x: 3, z: 3, yaw: 0, hero: "fox", weapon: "Sword", shield: "Shield_Round", finish: "plain", state: "walk" }, 1160), true);

  assert.equal(client.sendMonsterHit({ mapId: "village", monsterId: 24, damage: 120, kind: "melee" }), true);
  wsInstances[0].emitMessage({
    type: "monster_killed",
    mapId: "village",
    monsterId: 24,
    boss: true,
    contributors: ["p123", "peer1"],
  });
  assert.deepEqual(killedPayload.contributors, ["p123", "peer1"]);
  assert.equal(killedPayload.boss, true);

  client.setPreferenceEnabled(false);
  assert.equal(storage.getItem(MP_PREF_KEY), "false");
  client.disconnect();
  assert.equal(client.isCoopActive(), false);
  assert.equal(client.onlinePlayers.size, 0);
});

test("drawMinimap plots remote classmates alongside local player and HTML contains Co-op controls", () => {
  const fills = [];
  const ctx = {
    set fillStyle(v) { fills.push(v); },
    get fillStyle() { return fills[fills.length - 1]; },
    strokeStyle: "",
    lineWidth: 1,
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    ellipse() {},
    arc() {},
    fill() {},
  };
  drawMinimap(ctx, MAPS.village, [], { x: 0, z: 0 }, null, [{ id: "peer", x: 15, z: -20 }]);
  assert.ok(fills.includes("#5cf2ff"), "Minimap must render remote peer marker in #5cf2ff");
  assert.ok(fills.includes("#ffffff"), "Minimap must render local player in #ffffff");

  const html = readFileSync(new URL("../game-v2.html", import.meta.url), "utf8");
  for (const needle of ['id="mp-button"', 'id="mp-dialog"', 'id="mp-emotes"', 'id="mp-toasts"']) {
    assert.ok(html.includes(needle), `Missing Co-op UI element ${needle} in game-v2.html`);
  }
});
