import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MultiplayerClient,
  MP_PREF_KEY,
  MP_NAME_KEY,
  MP_ROOM_KEY,
  sanitizeRoomInput,
  isStandaloneUrlOverride,
  MultiplayerFaultGuard,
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
  for (const needle of ['id="mp-button"', 'id="mp-dialog"', 'id="mp-emotes"', 'id="mp-toasts"', 'id="mp-room-select"', 'id="mp-room-locked"']) {
    assert.ok(html.includes(needle), `Missing Co-op UI element ${needle} in game-v2.html`);
  }
});

test("MultiplayerClient handles fetchStatus room modes, 4408 AFK pause/resume, hidden-tab timer, and 403 schedule gate", async () => {
  const storage = memStorage({
    api_key: "key-abc",
    [MP_ROOM_KEY]: "old-room",
  });
  let fetchMode = "locked";
  let joinStatus = 200;
  let fetchCalls = 0;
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
    send() {}
    emitClose(code) {
      this.readyState = 3;
      for (const fn of this._listeners.close || []) fn({ code });
    }
    close(code = 1000) {
      this.emitClose(code);
    }
  }

  let latestConfig = null;
  let latestStatus = "";
  const client = new MultiplayerClient({
    baseUrl: "https://example.invalid/Prod/",
    enabled: true,
    examMode: false,
    hiddenPauseMs: 40,
    storage,
    fetchImpl: async url => {
      fetchCalls += 1;
      if (url.includes("/mp/status")) {
        if (fetchMode === "locked") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              enabled: true,
              open: true,
              roomSelectionMode: "locked",
              allowedRooms: ["cloudlands"],
              rooms: [{ roomId: "cloudlands", state: "RUNNING", active: true }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            enabled: true,
            open: true,
            roomSelectionMode: "picker",
            allowedRooms: ["cloudlands", "section-b"],
            rooms: [
              { roomId: "cloudlands", state: "RUNNING", active: true },
              { roomId: "section-b", state: "NONE", active: false },
            ],
          }),
        };
      }
      if (joinStatus === 403) {
        return {
          ok: false,
          status: 403,
          json: async () => ({ error: "Co-op multiplayer is open 08:00-22:00 UTC+08:00.", closed: true }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          roomId: "cloudlands",
          microvmId: "mvm-1",
          wsUrl: "wss://mvm-1.microvms.us-east-1.amazonaws.com/mp",
          protocols: ["lambda-microvms"],
          joinTicket: "t.sig",
          playerId: "p1",
          displayName: "Hero",
        }),
      };
    },
    WebSocketImpl: MockWs,
    callbacks: {
      onServerConfig: cfg => { latestConfig = cfg; },
      onStatus: msg => { latestStatus = msg; },
    },
  });

  // 1. Locked mode heals stale localStorage room back to cloudlands.
  await client.fetchStatus();
  assert.equal(latestConfig.roomSelectionMode, "locked");
  assert.equal(storage.getItem(MP_ROOM_KEY), "cloudlands");

  // 2. Picker mode preserves allowed rooms list.
  fetchMode = "picker";
  await client.fetchStatus();
  assert.deepEqual(latestConfig.allowedRooms, ["cloudlands", "section-b"]);

  // 3. Connect and receive 4408 idle timeout -> sets idlePaused without scheduling reconnect.
  await client.connect({ mapId: "village" });
  await new Promise(r => setTimeout(r, 10));
  const callsBeforeIdleClose = fetchCalls;
  wsInstances[0].emitClose(4408);
  assert.equal(client.idlePaused, true);
  assert.match(latestStatus, /inactivity/i);

  // Resume from idle reconnects cleanly.
  assert.equal(client.resumeFromIdle({ mapId: "village" }), true);
  await new Promise(r => setTimeout(r, 15));
  assert.equal(fetchCalls, callsBeforeIdleClose + 1);
  assert.equal(client.idlePaused, false);

  // Hidden-tab timer pauses active connection after hiddenPauseMs and visibility regain resumes.
  client.welcomed = true;
  wsInstances[1].readyState = 1;
  client.handleVisibilityChange(true, () => ({ mapId: "village" }));
  await new Promise(r => setTimeout(r, 65));
  assert.equal(client.idlePaused, true);
  const callsBeforeWake = fetchCalls;
  client.handleVisibilityChange(false, () => ({ mapId: "village" }));
  await new Promise(r => setTimeout(r, 15));
  assert.equal(fetchCalls, callsBeforeWake + 1);

  // 4. 403 schedule-closed stops reconnect loop cleanly.
  joinStatus = 403;
  await client.connect({ mapId: "village" });
  assert.equal(client.closedBySchedule, true);
  assert.equal(client._reconnectTimer, null);
  client.disconnect();
});

test("Standalone URL overrides, MultiplayerFaultGuard 3-fault trip/reset, admin kill-switch, and standalone links", async () => {
  assert.equal(isStandaloneUrlOverride("?solo=1"), true);
  assert.equal(isStandaloneUrlOverride("?foo=bar&mp=0"), true);
  assert.equal(isStandaloneUrlOverride("?coop=false"), true);
  assert.equal(isStandaloneUrlOverride("?room=cloudlands"), false);

  let trips = 0;
  let clock = 1000;
  const guard = new MultiplayerFaultGuard({
    maxFaults: 3,
    windowMs: 60_000,
    nowFn: () => clock,
    onTrip: () => { trips += 1; },
  });
  assert.equal(guard.run("ok", () => 42, -1), 42);
  assert.equal(guard.run("e1", () => { throw new Error("f1"); }, "fb1"), "fb1");
  assert.equal(guard.tripped, false);
  clock += 1000;
  assert.equal(guard.run("e2", () => { throw new Error("f2"); }, "fb2"), "fb2");
  assert.equal(guard.tripped, false);
  clock += 1000;
  assert.equal(guard.run("e3", () => { throw new Error("f3"); }, "fb3"), "fb3");
  assert.equal(guard.tripped, true);
  assert.equal(trips, 1);

  let calledWhenTripped = false;
  assert.equal(guard.run("after", () => { calledWhenTripped = true; return 99; }, "tripped-fb"), "tripped-fb");
  assert.equal(calledWhenTripped, false);

  guard.reset();
  assert.equal(guard.tripped, false);
  assert.equal(guard.run("recovered", () => 7, 0), 7);

  // Admin kill-switch over /mp/status and /mp/join sets disabledByAdmin and stops reconnects.
  const storage = memStorage({ api_key: "key-admin-check" });
  const notices = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.invalid/Prod/",
    enabled: true,
    storage,
    fetchImpl: async url => {
      if (url.includes("/mp/status")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            enabled: false,
            standalone: true,
            notice: "Maintenance solo mode active.",
            roomSelectionMode: "locked",
            allowedRooms: ["cloudlands"],
          }),
        };
      }
      return {
        ok: false,
        status: 403,
        json: async () => ({
          error: "Maintenance solo mode active.",
          disabledByAdmin: true,
          standalone: true,
        }),
      };
    },
    WebSocketImpl: class {},
    callbacks: {
      onStatus: msg => notices.push(msg),
    },
  });

  await client.fetchStatus();
  assert.equal(client.disabledByAdmin, true);
  assert.equal(notices.at(-1), "Maintenance solo mode active.");
  assert.equal(await client.connect({ mapId: "village" }), false);
  assert.equal(client.disabledByAdmin, true);
  assert.equal(client._reconnectTimer, null);

  const gameHtml = readFileSync(new URL("../game-v2.html", import.meta.url), "utf8");
  const tasksHtml = readFileSync(new URL("../tasks.html", import.meta.url), "utf8");
  assert.ok(tasksHtml.includes('href="./?solo=1"'), "tasks.html must link Play V2 (Solo Mode)");
  assert.ok(gameHtml.includes('href="./tasks.html"'), "game-v2.html #mp-dialog must link Standalone Tasks Portal");
});
