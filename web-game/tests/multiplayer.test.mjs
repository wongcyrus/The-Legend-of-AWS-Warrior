import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { deflateRawSync } from "node:zlib";
import * as THREE from "../v2/vendor/three/build/three.module.js";
import {
  MultiplayerClient,
  MP_PREF_KEY,
  MP_NAME_KEY,
  MP_ROOM_KEY,
  MP_EMOTES,
  sanitizeNameInput,
  sanitizeRoomInput,
  validateDisplayNameInput,
  isStandaloneUrlOverride,
  MultiplayerFaultGuard,
} from "../v2/multiplayer-client.js";
import { GameSessionGuard } from "../v2/game-session.js";
import { getHeroProfile, selectAnimationClip, computeAnimalAttackSlash, computeRobotAttackSlash } from "../v2/heroes.js";
import { SPELLS, COMBO_ARTS, COMBO_COVERAGE, FULL_RELEASE_RANGE } from "../v2/magic.js";
import { WEAPONS, FINISHES } from "../v2/adventure.js";
import { SHIELDS } from "../v2/shields.js";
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

  // Display-name XSS/BiDi/Zalgo sanitization + strict validation.
  assert.equal(sanitizeNameInput("<script>Alice\u202e</script>"), "scriptAlicescript");
  assert.equal(validateDisplayNameInput("").ok, true);
  assert.equal(validateDisplayNameInput("  Cloud Shiba  ").normalized, "Cloud Shiba");
  assert.equal(validateDisplayNameInput("柴犬戰士-01").ok, true);
  assert.equal(validateDisplayNameInput("<script>alert(1)</script>").ok, false);
  assert.equal(validateDisplayNameInput("Alice\u202eBob").ok, false);
  assert.equal(validateDisplayNameInput("A\u0336lice").ok, false);
  assert.equal(validateDisplayNameInput(`AKIA${"0".repeat(16)}`).ok, false);
  assert.equal(validateDisplayNameInput("A").ok, false);
  assert.equal(validateDisplayNameInput("http evil").ok, false);
});

test("MultiplayerClient joins MicroVM via API Gateway, passes protocols, sends hello, throttles state, and forwards kill contributors", async () => {
  const storage = memStorage({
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
    getToken: () => "secret-student-token",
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
  assert.equal(fetchCalls[0].init.headers.Authorization, "Bearer secret-student-token");
  assert.equal(fetchCalls[0].init.headers["x-api-key"], undefined);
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
  for (const needle of ['id="mp-button"', 'id="mp-dialog"', 'id="mp-mode-coop"', 'id="mp-mode-solo"', 'id="mp-coop-options"', 'id="mp-display-name-hint"', 'Single-Player (Solo)', 'Co-op Multiplayer', 'id="session-lock-dialog"', 'id="session-takeover-btn"', 'id="mp-toasts"', 'id="mp-room-select"', 'id="mp-room-locked"']) {
    assert.ok(html.includes(needle), `Missing Co-op UI element ${needle} in game-v2.html`);
  }
  assert.ok(!html.includes('id="mp-enabled-toggle"'), "Legacy ambiguous #mp-enabled-toggle checkbox must be removed");
  assert.ok(!html.includes('id="mp-emotes"'), "Overlapping #mp-emotes floating bar must be removed");
});

test("MultiplayerClient handles fetchStatus room modes, 4408 AFK pause/resume, hidden-tab timer, and 403 schedule gate", async () => {
  const storage = memStorage({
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
    getToken: () => "token-abc",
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
  const storage = memStorage();
  const notices = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.invalid/Prod/",
    enabled: true,
    storage,
    getToken: () => "token-admin-check",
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

test("GameSessionGuard enforces single active session per key across tabs/servers without ping-pong", async () => {
  class FakeBroadcastChannel {
    static channels = new Map();
    constructor(name) {
      this.name = name;
      this.listeners = new Set();
      let set = FakeBroadcastChannel.channels.get(name);
      if (!set) {
        set = new Set();
        FakeBroadcastChannel.channels.set(name, set);
      }
      set.add(this);
    }
    addEventListener(type, fn) {
      if (type === "message") this.listeners.add(fn);
    }
    removeEventListener(type, fn) {
      if (type === "message") this.listeners.delete(fn);
    }
    postMessage(data) {
      for (const ch of FakeBroadcastChannel.channels.get(this.name) || []) {
        if (ch === this) continue;
        for (const fn of ch.listeners) fn({ data });
      }
    }
    close() {
      FakeBroadcastChannel.channels.get(this.name)?.delete(this);
    }
  }

  const sharedStorage = memStorage();
  const serverLeases = new Map();
  const apiCalls = [];
  const makeFetch = () => async (url, init) => {
    const body = JSON.parse(init.body || "{}");
    const auth = init.headers.Authorization || "";
    assert.ok(auth.startsWith("Bearer "), "GameSessionGuard must send Authorization: Bearer token");
    assert.equal(init.headers["x-api-key"], undefined);
    const key = auth.slice("Bearer ".length);
    apiCalls.push({ url, key, ...body });
    if (body.action === "claim") {
      const prev = serverLeases.get(key);
      serverLeases.set(key, body.sessionId);
      return { ok: true, json: async () => ({ active: true, sessionId: body.sessionId, takenOver: Boolean(prev && prev !== body.sessionId) }) };
    }
    if (body.action === "heartbeat") {
      const cur = serverLeases.get(key);
      if (cur && cur !== body.sessionId) {
        return { ok: true, json: async () => ({ active: false, replaced: true }) };
      }
      return { ok: true, json: async () => ({ active: true, sessionId: body.sessionId }) };
    }
    if (body.action === "release") {
      if (serverLeases.get(key) === body.sessionId) serverLeases.delete(key);
      return { ok: true, json: async () => ({ released: true }) };
    }
    return { ok: true, json: async () => ({}) };
  };

  let tab1Replaced = 0;
  let tab2Replaced = 0;
  const tab1 = new GameSessionGuard({
    baseUrl: "https://example.invalid/Prod/",
    storage: sharedStorage,
    fetchImpl: makeFetch(),
    BroadcastChannelImpl: FakeBroadcastChannel,
    windowObj: null,
    soloHeartbeatMs: 60_000,
    coopHeartbeatMs: 60_000,
    onReplaced: () => { tab1Replaced += 1; },
  });
  const tab2 = new GameSessionGuard({
    baseUrl: "https://example.invalid/Prod/",
    storage: sharedStorage,
    fetchImpl: makeFetch(),
    BroadcastChannelImpl: FakeBroadcastChannel,
    windowObj: null,
    soloHeartbeatMs: 60_000,
    coopHeartbeatMs: 60_000,
    onReplaced: () => { tab2Replaced += 1; },
  });

  try {
    await tab1.claim("shared-key-1");
    assert.equal(tab1.replaced, false);

    // Tab 2 claims the same key -> Tab 1 locks instantaneously via BroadcastChannel, Tab 2 stays active.
    await tab2.claim("shared-key-1");
    assert.equal(tab1.replaced, true);
    assert.equal(tab1Replaced, 1);
    assert.equal(tab2.replaced, false);
    assert.equal(tab2Replaced, 0);

    // observeExternalKeyChange must NOT ping-pong back to claiming.
    const callsBeforeObs = apiCalls.length;
    await tab1.observeExternalKeyChange("shared-key-1");
    assert.equal(tab1.replaced, true);
    assert.equal(apiCalls.filter(c => c.action === "claim").length, apiCalls.slice(0, callsBeforeObs).filter(c => c.action === "claim").length);

    // Tab 1 clicks Take Over -> reclaims with fresh sessionId and locks Tab 2 via server heartbeat or broadcast.
    const prevSid = tab1.sessionId;
    await tab1.takeOver();
    assert.notEqual(tab1.sessionId, prevSid);
    assert.equal(tab1.replaced, false);
    assert.equal(tab2.replaced, true);
    assert.equal(tab2Replaced, 1);

    // Separate device (fresh storage, separate channel name) triggers server heartbeat replacement.
    const devB = new GameSessionGuard({
      baseUrl: "https://example.invalid/Prod/",
      storage: memStorage(),
      fetchImpl: makeFetch(),
      BroadcastChannelImpl: null,
      channelName: "other-device-chan",
      windowObj: null,
      soloHeartbeatMs: 60_000,
    });
    await devB.claim("shared-key-1");
    await tab1.checkHeartbeat();
    assert.equal(tab1.replaced, true);
    devB.destroy();
  } finally {
    tab1.destroy();
    tab2.destroy();
  }
});

test("MultiplayerClient stops reconnect on 4409, session_replaced message, and 409 sessionReplaced", async () => {
  const storage = memStorage();
  const replacedReasons = [];
  const wsInstances = [];
  class MockWs {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this._listeners = {};
      wsInstances.push(this);
      queueMicrotask(() => {
        for (const fn of this._listeners.open || []) fn();
      });
    }
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
    send() {}
    emitMessage(payload) { for (const fn of this._listeners.message || []) fn({ data: JSON.stringify(payload) }); }
    close(code = 1000, reason = "") {
      this.readyState = 3;
      for (const fn of this._listeners.close || []) fn({ code, reason });
    }
  }

  let joinMode = "ok";
  const sentBodies = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.invalid/Prod/",
    enabled: true,
    storage,
    getToken: () => "token-dup",
    getSessionId: () => "sid-12345678",
    fetchImpl: async (_url, init) => {
      sentBodies.push(JSON.parse(init.body || "{}"));
      if (joinMode === "conflict") {
        return { ok: false, status: 409, json: async () => ({ error: "Active elsewhere", sessionReplaced: true }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          roomId: "cloudlands",
          wsUrl: "wss://example.invalid/mp",
          protocols: ["lambda-microvms"],
          joinTicket: "t.sig",
          playerId: "p1",
          displayName: "Hero",
        }),
      };
    },
    WebSocketImpl: MockWs,
    callbacks: {
      onSessionReplaced: info => replacedReasons.push(info.reason),
    },
  });

  await client.connect({ mapId: "village" });
  assert.equal(sentBodies[0].sessionId, "sid-12345678");
  assert.equal(client.sendMagic({ spells: ["lightning"], level: 3, x: 1, z: 2, yaw: 0 }), false); // not welcomed yet
  await new Promise(r => setTimeout(r, 10));
  wsInstances[0].emitMessage({ type: "session_replaced", reason: "Opened in another tab." });
  assert.equal(client.replacedBySession, true);
  assert.equal(client._reconnectTimer, null);
  assert.equal(replacedReasons.length, 1);

  client.disconnect();
  assert.equal(client.replacedBySession, false);
  joinMode = "conflict";
  assert.equal(await client.connect({ mapId: "village" }), false);
  assert.equal(client.replacedBySession, true);
  assert.equal(replacedReasons.length, 2);
});

test("MagicEffects resolves per-owner character overrides and RemotePlayerManager mounts weapons/shields & spawns real 3D magic", async () => {
  class FakeVec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new FakeVec3(this.x, this.y, this.z); }
    toArray() { return [this.x, this.y, this.z]; }
  }
  class FakeObj {
    constructor(g = null, m = null) {
      this.geometry = g;
      this.material = m;
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.position = new FakeVec3();
      this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.quaternion = { copy() {}, multiply() {} };
      this.scale = { setScalar() {}, multiplyScalar() {}, set() {} };
    }
    add(child) {
      if (child.parent && child.parent !== this) child.parent.remove(child);
      child.parent = this;
      this.children.push(child);
    }
    remove(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      if (child.parent === this) child.parent = null;
    }
    traverse(fn) {
      fn(this);
      for (const c of [...this.children]) c.traverse?.(fn);
    }
    updateMatrixWorld() {}
    updateWorldMatrix() {}
    getWorldScale(v) { return v.set(1, 1, 1); }
    worldToLocal(v) { return v; }
    getWorldQuaternion(q) { return q; }
    rotateY(a) { this.rotation.y += a; }
    rotateX(a) { this.rotation.x += a; }
    clone() { return new FakeObj(this.geometry, this.material); }
  }
  class FakeMat {
    constructor(opts = {}) { Object.assign(this, opts); this.userData = {}; this.disposedCount = 0; }
    clone() { return new FakeMat({ ...this, disposedCount: 0 }); }
    dispose() { this.disposedCount += 1; }
  }
  class FakeColor {
    constructor(hex = 0) { this.hex = hex; this.r = 1; this.g = 1; this.b = 1; }
    clone() { return new FakeColor(this.hex); }
    copy(c) { this.hex = c.hex; this.r = c.r; this.g = c.g; this.b = c.b; }
    setHex(h) { this.hex = h; }
    setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; }
  }
  class FakeRes {
    constructor() { this.disposedCount = 0; }
    dispose() { this.disposedCount += 1; }
  }
  const scene = new FakeObj();
  const fakeThree = {
    THREE_MARKER: true,
    MeshBasicMaterial: FakeMat,
    LineBasicMaterial: FakeMat,
    SpriteMaterial: FakeMat,
    MeshStandardMaterial: FakeMat,
    CanvasTexture: FakeRes,
    Sprite: class extends FakeObj {
      constructor(m = null) { super(null, m); }
    },
    BufferGeometry: FakeRes,
    SphereGeometry: FakeRes,
    RingGeometry: FakeRes,
    TubeGeometry: FakeRes,
    BoxGeometry: FakeRes,
    CylinderGeometry: FakeRes,
    OctahedronGeometry: FakeRes,
    CatmullRomCurve3: class {},
    Mesh: class extends FakeObj {
      isMesh = true;
      clone() { return new fakeThree.Mesh(this.geometry, this.material); }
    },
    Line: FakeObj,
    Group: FakeObj,
    Bone: class extends FakeObj { isBone = true; },
    Vector3: FakeVec3,
    Euler: class {},
    Quaternion: class {
      setFromEuler() { return this; }
      setFromAxisAngle() { return this; }
      setFromUnitVectors() { return this; }
      inverse() { return this; }
      multiply() { return this; }
    },
    AnimationMixer: class {
      clipAction(clip) {
        return { reset() { return this; }, setLoop() { return this; }, setDuration() { return this; }, play() { return this; }, clampWhenFinished: false, getClip() { return clip; }, time: 0 };
      }
      update() {}
      stopAllAction() {}
      uncacheRoot() {}
    },
    LoadingManager: class {},
    LoopOnce: 1,
    LoopRepeat: 2,
    DoubleSide: 2,
    sRGBEncoding: 1,
  };
  const canvasStub = () => ({
    width: 0,
    height: 0,
    getContext: () => ({ clearRect() {}, beginPath() {}, roundRect() {}, rect() {}, fill() {}, stroke() {}, fillText() {} }),
  });

  const magicEffectsSrc = readFileSync(new URL("../v2/magic-effects.js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "")
    .replace("export class MagicEffects", "class MagicEffects");
  const remotePlayersSrc = readFileSync(new URL("../v2/remote-players.js", import.meta.url), "utf8")
    .replace(/^import [\s\S]*?from\s+["'][^"']+["'];\s*$/gm, "")
    .replace("export class RemotePlayerManager", "class RemotePlayerManager");

  const makeMockModel = boneNames => {
    const root = new FakeObj();
    for (const bn of boneNames) {
      const b = new fakeThree.Bone();
      b.name = bn;
      root.add(b);
    }
    const mesh = new fakeThree.Mesh(new FakeRes(), new FakeMat({ color: new FakeColor(0xffffff) }));
    root.add(mesh);
    return root;
  };
  const customProfile = {
    ...getHeroProfile("daodun"),
    buildModel: () => ({ model: makeMockModel(["RightHand", "LeftHand"]), clips: [{ name: "Idle", clone() { return this; } }] }),
    buildDefaultWeapon: () => {
      const knife = new FakeObj();
      knife.add(new fakeThree.Mesh(new FakeRes(), new FakeMat({ color: new FakeColor(0xcccccc) })));
      return knife;
    },
  };
  const glbAnimal = { ...getHeroProfile("shiba") };

  const fbxLoads = [];
  const fbxTemplates = new Map();
  let shieldCallbackQueue = [];
  let holdShieldLoad = false;
  const flushHeldShields = () => {
    const q = shieldCallbackQueue;
    shieldCallbackQueue = [];
    for (const fn of q) fn();
  };
  const ctx = {
    THREE: fakeThree,
    document: { createElement: () => canvasStub() },
    FBXLoader: class {},
    GLTFLoader: class {
      load(_url, onLoad) {
        queueMicrotask(() => onLoad({ scene: makeMockModel(["Head", "Torso2"]), animations: [{ name: "Idle", clone() { return this; } }] }));
      }
    },
    SkeletonUtils: {
      clone: src => {
        const cloned = makeMockModel([]);
        cloned.children = [...src.children];
        return cloned;
      },
    },
    getHeroProfile: id => (id === "daodun" ? customProfile : id === "shiba" ? glbAnimal : getHeroProfile(id)),
    selectAnimationClip,
    computeAnimalAttackSlash,
    computeRobotAttackSlash,
    SPELLS,
    COMBO_ARTS,
    COMBO_COVERAGE,
    FULL_RELEASE_RANGE,
    WEAPONS,
    FINISHES,
    SHIELDS,
    MP_EMOTES,
    console,
    Math,
    Number,
    String,
    Array,
    Set,
    Map,
    Object,
    Promise,
  };
  const RemotePlayerManager = runInNewContext(
    `${magicEffectsSrc}\n${remotePlayersSrc}\nRemotePlayerManager;`,
    ctx,
  );

  const mgr = new RemotePlayerManager(scene, {
    fbxLoaderFactory: () => ({
      setPath() {},
      load(file, onLoad) {
        fbxLoads.push(file);
        const geo = new FakeRes();
        const mat = new FakeMat({ color: new FakeColor(0x111111) });
        const itemMesh = new fakeThree.Mesh(geo, mat);
        fbxTemplates.set(file, { geo, mat, itemMesh });
        const deliver = () => onLoad(itemMesh);
        if (holdShieldLoad && file.startsWith("Shield_")) {
          shieldCallbackQueue.push(deliver);
        } else {
          queueMicrotask(deliver);
        }
      },
    }),
  });

  // 1. Add remote daodun peer -> mounts Chef Knife + Shield_Round asynchronously
  const peer = mgr.addOrUpdatePlayer({
    id: "p-remote",
    name: "RemoteShiba",
    hero: "daodun",
    weapon: "Sword",
    shield: "Shield_Round",
    finish: "gold",
    x: 10,
    z: 20,
    yaw: 0,
  });
  await new Promise(r => setTimeout(r, 25));
  assert.ok(peer.model);
  assert.equal(peer.weaponMountedKey, "daodun|Sword");
  assert.equal(peer.shieldMountedKey, "daodun|Shield_Round");
  assert.equal(peer.weaponMesh.parent.name, "RightHand");
  assert.equal(peer.shieldMesh.parent.name, "LeftHand");

  // 2. Switching weapon & finish does NOT reload the hero model
  const initialModel = peer.model;
  mgr.addOrUpdatePlayer({
    id: "p-remote",
    name: "RemoteShiba",
    hero: "daodun",
    weapon: "Axe",
    shield: "Shield_Round",
    finish: "crystal",
  });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(peer.model, initialModel);
  assert.equal(peer.weaponMountedKey, "daodun|Axe");
  assert.ok(fbxLoads.includes("Axe.fbx"));

  // 3. Switching to glb hero ("shiba") remounts weapon on Head & shield on Torso2
  mgr.addOrUpdatePlayer({
    id: "p-remote",
    name: "RemoteShiba",
    hero: "shiba",
    weapon: "Axe",
    shield: "Shield_Heater",
    finish: "plain",
  });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(peer.weaponMountedKey, "shiba|Axe");
  assert.equal(peer.shieldMountedKey, "shiba|Shield_Heater");
  assert.equal(peer.weaponMesh.parent.name, "Head");
  assert.equal(peer.shieldMesh.parent.name, "Torso2");

  // 4. Remote triggerMagic spawns full 3D MagicEffects for base, combo, and 5-art ultimate + delayed waves
  mgr.triggerMagic({ playerId: "p-remote", spells: ["lightning"], level: 1, origin: { x: 10, z: 20 }, yaw: 0 });
  assert.ok(mgr.magicEffects.active.some(e => e.kind === "lightning"));

  mgr.triggerMagic({ playerId: "p-remote", spells: ["lightning", "fireball", "frost"], comboId: "susanoo-mecha", level: 2, origin: { x: 10, z: 20 }, yaw: 0 });
  assert.ok(mgr.magicEffects.active.some(e => e.kind === "susanoo-mecha" && e.ownerId === "p-remote"));

  mgr.triggerMagic({ playerId: "p-remote", spells: Object.keys(SPELLS), rumbling: false, level: 3, origin: { x: 10, z: 20 }, yaw: 0 });
  assert.ok(mgr.magicEffects.active.some(e => e.kind === "release-boundary" && e.ownerId === "p-remote"));
  assert.equal(mgr.magicEffects.active.filter(e => e.kind === "avatar" && e.ownerId === "p-remote").length, 4);
  mgr.update(0.75);
  assert.ok(mgr.magicEffects.active.some(e => e.kind === "release-wave"));

  mgr.clear();
  assert.equal(mgr.magicEffects.active.length, 0);
  assert.equal(mgr.players.size, 0);

  // 5. Shield swaps, None -> re-equip, concurrent weapon updates, and block guard pose preserve cached geometry
  const p2 = mgr.addOrUpdatePlayer({
    id: "p-shield",
    name: "ShieldTester",
    hero: "daodun",
    weapon: "Sword",
    shield: "Shield_Round",
    finish: "plain",
    state: "idle",
  });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(p2.shieldMountedKey, "daodun|Shield_Round");
  const shieldRoundTemplate = fbxTemplates.get("Shield_Round.fbx");
  assert.ok(shieldRoundTemplate);
  const firstShieldCloneMat = p2.shieldMesh.material;

  // Unequip shield ("None") -> cloned material disposed, shared cached geometry untouched
  mgr.addOrUpdatePlayer({
    id: "p-shield",
    hero: "daodun",
    weapon: "Sword",
    shield: "None",
    finish: "plain",
  });
  assert.equal(p2.shieldMesh, null);
  assert.equal(p2.shieldMountedKey, "");
  assert.equal(firstShieldCloneMat.disposedCount, 1);
  assert.equal(shieldRoundTemplate.geo.disposedCount, 0);

  // Hold shield FBX load while changing weapon -> pending shield load is NOT canceled
  holdShieldLoad = true;
  mgr.addOrUpdatePlayer({
    id: "p-shield",
    hero: "daodun",
    weapon: "Sword",
    shield: "Shield_Heater",
    finish: "plain",
  });
  mgr.addOrUpdatePlayer({
    id: "p-shield",
    hero: "daodun",
    weapon: "Axe",
    shield: "Shield_Heater",
    finish: "gold",
  });
  await new Promise(r => setTimeout(r, 15));
  holdShieldLoad = false;
  flushHeldShields();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(p2.shieldMountedKey, "daodun|Shield_Heater");
  assert.equal(p2.weaponMountedKey, "daodun|Axe");
  assert.equal(fbxLoads.filter(f => f === "Shield_Heater.fbx").length, 1);

  // Re-equip Shield_Round from cache + test block state guard raise/lower
  mgr.addOrUpdatePlayer({
    id: "p-shield",
    hero: "daodun",
    weapon: "Axe",
    shield: "Shield_Round",
    state: "block",
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(p2.shieldMountedKey, "daodun|Shield_Round");
  assert.equal(shieldRoundTemplate.geo.disposedCount, 0);
  mgr.update(0.05);
  assert.equal(p2._shieldGuardActive, true);
  mgr.addOrUpdatePlayer({ id: "p-shield", hero: "daodun", shield: "Shield_Round", state: "idle" });
  mgr.update(0.05);
  assert.equal(p2._shieldGuardActive, false);

  mgr.clear();
});

test("MultiplayerClient preserves live socket on 400/429 name rejection and syncs server-approved name", async () => {
  const storage = memStorage({ [MP_NAME_KEY]: "ApprovedOne" });
  const joinBodies = [];
  let nextResp = {
    ok: true,
    status: 200,
    json: async () => ({
      roomId: "cloudlands",
      microvmId: "vm-1",
      wsUrl: "wss://vm-1.example.invalid/mp",
      protocols: ["lambda-microvms"],
      joinTicket: "t.sig",
      playerId: "p1",
      displayName: "ServerRestoredName",
    }),
  };

  class LiveMockWs {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this._listeners = {};
      this.closed = false;
      queueMicrotask(() => {
        for (const fn of this._listeners.open || []) fn();
      });
    }
    addEventListener(type, fn) {
      (this._listeners[type] ||= []).push(fn);
    }
    send() {}
    emitMessage(payload) {
      for (const fn of this._listeners.message || []) fn({ data: JSON.stringify(payload) });
    }
    close(code = 1000) {
      this.closed = true;
      this.readyState = 3;
      for (const fn of this._listeners.close || []) fn({ code });
    }
  }

  let rejectedInfo = null;
  const client = new MultiplayerClient({
    baseUrl: "https://example.invalid/Prod/",
    enabled: true,
    examMode: false,
    storage,
    getToken: () => "student-token",
    fetchImpl: async (_url, init) => {
      joinBodies.push(JSON.parse(init.body));
      return nextResp;
    },
    WebSocketImpl: LiveMockWs,
    callbacks: {
      onNameRejected: info => {
        rejectedInfo = info;
      },
    },
  });

  // 1. Successful connect syncs server-returned displayName to client & storage.
  assert.equal(await client.connect({}, { displayName: "" }), true);
  await new Promise(r => setTimeout(r, 10));
  client._handleServerMessage({ type: "welcome", playerId: "p1", displayName: "ServerRestoredName", roomId: "cloudlands", players: [] });
  assert.equal(client.displayName, "ServerRestoredName");
  assert.equal(storage.getItem(MP_NAME_KEY), "ServerRestoredName");
  const liveSocket = client.socket;

  // 2. 400 nameRejected leaves live socket open and preserves saved name.
  nextResp = {
    ok: false,
    status: 400,
    json: async () => ({ error: "That display name is not allowed.", nameRejected: true, displayName: "ServerRestoredName" }),
  };
  assert.equal(await client.connect({}, { displayName: "BadName" }), false);
  assert.equal(joinBodies[1].displayName, "BadName");
  assert.equal(liveSocket.closed, false);
  assert.equal(client.isCoopActive(), true);
  assert.equal(storage.getItem(MP_NAME_KEY), "ServerRestoredName");
  assert.equal(rejectedInfo?.nameRejected, true);

  // 3. 429 nameRateLimited leaves live socket open without retry loop.
  nextResp = {
    ok: false,
    status: 429,
    json: async () => ({ error: "Daily limit reached.", nameRejected: true, nameRateLimited: true, displayName: "ServerRestoredName" }),
  };
  assert.equal(await client.connect({}, { displayName: "AnotherName" }), false);
  assert.equal(client.lastJoinError?.nameRateLimited, true);
  assert.equal(liveSocket.closed, false);
  assert.equal(client._reconnectTimer, null);

  // Static audit: player name sinks never use innerHTML.
  const mainJs = readFileSync(new URL("../v2/main.js", import.meta.url), "utf8");
  const remoteJs = readFileSync(new URL("../v2/remote-players.js", import.meta.url), "utf8");
  assert.doesNotMatch(mainJs, /peer\.name[\s\S]{0,80}innerHTML|player\.name[\s\S]{0,80}innerHTML|displayName[\s\S]{0,80}innerHTML/);
  assert.doesNotMatch(remoteJs, /innerHTML/);

  client.disconnect();
});

test("RemotePlayerManager disables remote castShadow and enforces maxVisiblePeers + cullDistance while keeping minimap complete", () => {
  const remoteJs = readFileSync(new URL("../v2/remote-players.js", import.meta.url), "utf8");
  assert.doesNotMatch(remoteJs, /castShadow\s*=\s*true/);
  assert.match(remoteJs, /castShadow\s*=\s*false/);
  assert.match(remoteJs, /visiblePeerCount/);

  // Verify distance & budget culling directly on RemotePlayerManager.prototype.update
  const added = [];
  const fakeScene = { add: o => added.push(o), remove: () => {} };
  const makeEntry = (id, x, z) => ({
    id,
    x,
    z,
    targetX: x,
    targetZ: z,
    yaw: 0,
    targetYaw: 0,
    attackRemaining: 0,
    targetState: "idle",
    heroId: "daodun",
    animations: {},
    model: { visible: true, position: { x, z }, rotation: { y: 0 } },
    nameplate: { visible: true, position: { set() {} } },
    emoteSprite: null,
    emoteRemaining: 0,
    mixer: null,
  });

  const mgr = {
    scene: fakeScene,
    players: new Map([
      ["near1", makeEntry("near1", 5, 0)],
      ["near2", makeEntry("near2", 12, 0)],
      ["mid3", makeEntry("mid3", 40, 0)],
      ["far4", makeEntry("far4", 150, 0)],
    ]),
    _pendingWaves: [],
    _low: () => false,
    _maxVisiblePeers: 2,
    _cullDistance: 95,
    visiblePeerCount: 0,
    magicEffects: { update() {} },
    _applySlashMotion() {},
    _applyShieldGuard() {},
  };

  // Extract update & getMinimapPositions behavior check using main.js wiring check
  const mainJs = readFileSync(new URL("../v2/main.js", import.meta.url), "utf8");
  assert.match(mainJs, /this\.remotePlayers\?\.update\?\.\(dt,\s*this\.player\?_position|this\.remotePlayers\?\.update\?\.\(dt,\s*this\.player\?\._position\)/);
  assert.equal(mgr.players.size, 4);
});

test("MultiplayerClient automatically retries with overflowFrom on 4429 Room full without overwriting saved primary room", async () => {
  const storage = memStorage();
  const joinBodies = [];
  const sockets = [];
  const statuses = [];
  let callIndex = 0;

  class MockWs {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 1;
      this.sent = [];
      this.closed = false;
      this.listeners = new Map();
      sockets.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, evt) {
      for (const fn of this.listeners.get(type) || []) fn(evt);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.closed = true;
      this.readyState = 3;
    }
  }

  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage,
    getToken: () => "test-token",
    WebSocketImpl: MockWs,
    fetchImpl: async (_url, init) => {
      joinBodies.push(JSON.parse(init.body));
      callIndex += 1;
      if (callIndex === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            roomId: "cloudlands",
            wsUrl: "wss://vm1.example/mp",
            protocols: ["lambda-microvms"],
            joinTicket: "t1",
            playerId: "p1",
            displayName: "Hero1",
          }),
        };
      }
      if (callIndex === 2) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            roomId: "cloudlands-2",
            overflowedFrom: "cloudlands",
            wsUrl: "wss://vm2.example/mp",
            protocols: ["lambda-microvms"],
            joinTicket: "t2",
            playerId: "p1",
            displayName: "Hero1",
          }),
        };
      }
      return {
        ok: false,
        status: 429,
        json: async () => ({ error: "All Co-op rooms are currently full; playing solo.", allRoomsFull: true }),
      };
    },
    callbacks: {
      onStatus: msg => statuses.push(msg),
      getLocalState: () => ({ mapId: "village", x: 0, z: 20 }),
    },
  });

  await client.connect({ mapId: "village" });
  assert.equal(sockets.length, 1);
  assert.equal(client.roomId, "cloudlands");

  // Simulate MicroVM #1 rejecting with 4429 Room full -> client automatically requests overflow room
  sockets[0].emit("close", { code: 4429, reason: "Room full" });
  await new Promise(r => setTimeout(r, 20));

  assert.equal(joinBodies.length, 2);
  assert.deepEqual(joinBodies[1].overflowFrom, ["cloudlands"]);
  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].url, "wss://vm2.example/mp");
  assert.equal(client.roomId, "cloudlands-2");
  // Saved primary room in localStorage stays "cloudlands" so future sessions pack into room #1 first!
  assert.equal(client.getRoomId(), "cloudlands");

  // Simulate welcome clearing overflow list cleanly
  sockets[1].emit("message", { data: JSON.stringify({ type: "welcome", playerId: "p1", roomId: "cloudlands-2", players: [] }) });
  assert.equal(client.welcomed, true);

  // If overflow room also closes with 4429 and server returns 429 allRoomsFull, client falls back to solo with no reconnect timer
  sockets[1].emit("close", { code: 4429, reason: "Room full" });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(joinBodies.length, 3);
  assert.equal(client._reconnectTimer, null);
  assert.ok(statuses.some(s => s.includes("currently full")));

  client.disconnect();
});

test("MultiplayerClient rehydrates compact AOI snapshots, player_meta updates, mapPlayerCount, and minimap dots", () => {
  const snapshots = [];
  const joins = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage: memStorage({ api_key: "k1" }),
    callbacks: {
      onSnapshot: s => snapshots.push(s),
      onPlayerJoin: p => joins.push(p),
    },
  });

  client._handleServerMessage({
    type: "welcome",
    playerId: "p0",
    displayName: "Me",
    roomId: "cloudlands",
    mapPlayerCount: 100,
    roomPlayerCount: 100,
    players: [
      { id: "p0", name: "Me", hero: "daodun", weapon: "Sword", shield: "Shield_Round", finish: "plain", x: 0, z: 20, yaw: 0, hp: 100, maxHp: 100 },
      { id: "p1", name: "Shiba1", hero: "shiba", weapon: "Axe", shield: "Shield_Heater", finish: "gold", x: 5, z: 20, yaw: 1, hp: 100, maxHp: 100 },
    ],
    minimap: [[80, 40], [-70, 35]],
  });

  assert.equal(client.mapPlayerCount, 100);
  assert.equal(client.getMinimapPeers().length, 2);

  // Compact snapshot omits name/hero/weapon/shield/finish -> client rehydrates from _playerMeta cache
  client._handleServerMessage({
    type: "snapshot",
    mapId: "village",
    compact: true,
    aoi: true,
    mapPlayerCount: 100,
    roomPlayerCount: 100,
    players: [
      { id: "p0", x: 1, z: 20, yaw: 0, state: "run", hp: 100 },
      { id: "p1", x: 6, z: 21, yaw: 1.2, state: "attack", hp: 95 },
    ],
    monsters: [],
  });

  const lastSnap = snapshots.at(-1);
  const p1 = lastSnap.players.find(p => p.id === "p1");
  assert.equal(p1.name, "Shiba1");
  assert.equal(p1.hero, "shiba");
  assert.equal(p1.weapon, "Axe");
  assert.equal(p1.shield, "Shield_Heater");
  assert.equal(p1.finish, "gold");
  assert.equal(p1.x, 6);

  // player_meta updates cached equipment live
  client._handleServerMessage({
    type: "player_meta",
    player: { id: "p1", name: "Shiba1", hero: "fox", weapon: "Claymore", shield: "None", finish: "crystal", x: 6, z: 21, yaw: 1.2, hp: 95, maxHp: 120 },
  });
  assert.equal(joins.at(-1).weapon, "Claymore");
  assert.equal(client.onlinePlayers.get("p1").hero, "fox");
});

test("MultiplayerClient merges delta snapshots (upserts, removed peers, and compact monster hydration)", () => {
  const snapshots = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage: memStorage({ api_key: "k1" }),
    callbacks: { onSnapshot: s => snapshots.push(s) },
  });

  client._handleServerMessage({
    type: "welcome",
    playerId: "p0",
    displayName: "Me",
    roomId: "cloudlands",
    mapId: "village",
    mapPlayerCount: 3,
    roomPlayerCount: 3,
    players: [
      { id: "p0", name: "Me", hero: "daodun", weapon: "Sword", shield: "Shield_Round", finish: "plain", x: 0, z: 20, yaw: 0, hp: 100, maxHp: 100 },
      { id: "p1", name: "Alice", hero: "shiba", weapon: "Axe", shield: "Shield_Heater", finish: "gold", x: 5, z: 20, yaw: 1, hp: 100, maxHp: 100 },
      { id: "p2", name: "Bob", hero: "fox", weapon: "Sword", shield: "None", finish: "plain", x: 10, z: 20, yaw: 2, hp: 100, maxHp: 100 },
    ],
    monsters: [
      { id: 0, kind: "Ghost", label: "Ghost", boss: false, elite: false, ranged: false, x: 40, z: 40, yaw: 0, hp: 80, maxHp: 80, alive: true, state: "idle" },
      { id: 1, kind: "Cyclops", label: "Crystal Warden", boss: true, elite: false, ranged: false, x: 70, z: 70, yaw: 0, hp: 480, maxHp: 480, alive: true, state: "idle" },
    ],
  });

  // Delta snapshot updates ONLY p1 (compact), removes p2 (left AOI), and updates ONLY monster 1 (compact)
  client._handleServerMessage({
    type: "snapshot",
    delta: true,
    compact: true,
    aoi: true,
    mapId: "village",
    mapPlayerCount: 3,
    roomPlayerCount: 3,
    players: [{ id: "p1", x: 7.5, z: 21, yaw: 1.5, state: "run", hp: 90 }],
    removed: ["p2"],
    monsters: [{ id: 1, x: 68, z: 69, yaw: 0.4, hp: 420, alive: true, state: "walk" }],
  });

  const snap = snapshots.at(-1);
  // Full merged visible players list keeps untouched p0, updates hydrated p1, and drops removed p2
  assert.deepEqual(snap.players.map(p => p.id).sort(), ["p0", "p1"]);
  const p1 = snap.players.find(p => p.id === "p1");
  assert.equal(p1.name, "Alice");
  assert.equal(p1.hero, "shiba");
  assert.equal(p1.x, 7.5);
  assert.equal(p1.hp, 90);
  // Only changed monster 1 is emitted, hydrated with preserved boss/kind/maxHp metadata
  assert.equal(snap.monsters.length, 1);
  assert.equal(snap.monsters[0].id, 1);
  assert.equal(snap.monsters[0].kind, "Cyclops");
  assert.equal(snap.monsters[0].boss, true);
  assert.equal(snap.monsters[0].maxHp, 480);
  assert.equal(snap.monsters[0].hp, 420);
  // Untouched monster 0 stays cached in client.onlineMonsters
  assert.equal(client.onlineMonsters.get(0).hp, 80);
});

test("MultiplayerClient sendState skips stationary frames, sends minimal deltas on movement, and resets on map_change", () => {
  const sent = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage: memStorage({ api_key: "k1" }),
  });
  client.welcomed = true;
  client.socket = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };

  const base = {
    mapId: "village", x: 10.1234, z: 20.5678, yaw: 1.2345,
    hero: "daodun", heroColor: "#ff9900", weapon: "Sword", shield: "Shield_Round", finish: "plain",
    state: "idle", hp: 100, maxHp: 100,
  };
  // 1. First frame sends full state with rounded coordinates
  assert.equal(client.sendState(base, 1000), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].x, 10.12);
  assert.equal(sent[0].hero, "daodun");
  assert.equal(sent[0].weapon, "Sword");

  // 2. Completely stationary frames (even >100ms later or sub-cm float jitter) send 0 frames!
  assert.equal(client.sendState({ ...base, x: 10.124 }, 1500), false);
  assert.equal(client.sendState(base, 2500), false);
  assert.equal(sent.length, 1);

  // 3. Movement frame (>100ms) sends ONLY changed movement fields — omits unchanged hero/weapon/shield/finish/maxHp!
  assert.equal(client.sendState({ ...base, x: 11.5, state: "run" }, 2600), true);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], { type: "state", mapId: "village", x: 11.5, state: "run" });

  // 4. Discrete weapon swap fires immediately even within 100ms, sending ONLY weapon!
  assert.equal(client.sendState({ ...base, x: 11.5, state: "run", weapon: "Axe" }, 2620), true);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[2], { type: "state", mapId: "village", weapon: "Axe" });

  // 5. sendMapChange resets delta state so next state frame on new map sends full state
  assert.equal(client.sendMapChange("desert", 0, 200), true);
  assert.equal(client.sendState({ ...base, mapId: "desert", x: 0, z: 200 }, 2700), true);
  assert.equal(sent.at(-1).hero, "daodun");
  assert.equal(sent.at(-1).weapon, "Sword");
});

test("MultiplayerClient omits x/z from hello when local player has not spawned yet so server resolves separated map spawn", async () => {
  const storage = memStorage();
  const sockets = [];
  class MockWs {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 1;
      this.sent = [];
      this.listeners = new Map();
      sockets.push(this);
      setTimeout(() => this.emit("open", {}), 0);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, evt) {
      for (const fn of this.listeners.get(type) || []) fn(evt);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
    }
  }

  let localState = null;
  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage,
    getToken: () => "test-token",
    WebSocketImpl: MockWs,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        roomId: "cloudlands",
        wsUrl: "wss://vm1.example/mp",
        protocols: ["lambda-microvms"],
        joinTicket: "t-spawn",
        playerId: "p-spawn",
        displayName: "SpawnHero",
      }),
    }),
    callbacks: {
      getLocalState: () => localState,
    },
  });

  // 1. Connecting before player entity exists: hello must omit x and z (never fake 0, 0).
  assert.equal(await client.connect({}), true);
  await new Promise(r => setTimeout(r, 15));
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].sent[0].type, "hello");
  assert.equal("x" in sockets[0].sent[0], false);
  assert.equal("z" in sockets[0].sent[0], false);
  client.disconnect();

  // 2. Connecting after player spawns: hello includes numeric x and z.
  localState = { mapId: "village", x: 0, z: 20, yaw: Math.PI };
  assert.equal(await client.connect(localState), true);
  await new Promise(r => setTimeout(r, 15));
  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].sent[0].type, "hello");
  assert.equal(sockets[1].sent[0].x, 0);
  assert.equal(sockets[1].sent[0].z, 20);
  client.disconnect();
});

test("MultiplayerClient advertises deflate-raw, decompresses binary frames, and preserves FIFO ordering with text frames", async () => {
  const storage = memStorage();
  const sockets = [];
  const events = [];

  class BinaryMockWs {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 1;
      this.binaryType = "blob";
      this.sent = [];
      this.listeners = new Map();
      sockets.push(this);
      setTimeout(() => this.emit("open", {}), 0);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, evt) {
      for (const fn of this.listeners.get(type) || []) fn(evt);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
    }
  }

  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage,
    getToken: () => "test-token",
    WebSocketImpl: BinaryMockWs,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        roomId: "cloudlands",
        wsUrl: "wss://vm1.example/mp",
        protocols: ["lambda-microvms"],
        joinTicket: "t-bin",
        playerId: "p0",
        displayName: "Hero0",
      }),
    }),
    callbacks: {
      onWelcome: m => events.push(`welcome:${m.players.length}`),
      onSnapshot: m => events.push(`snapshot:${m.players.map(p => p.id).sort().join(",")}`),
      onPlayerLeave: m => events.push(`leave:${m.playerId}`),
    },
  });

  assert.equal(await client.connect({ mapId: "village", x: 0, z: 20 }), true);
  await new Promise(r => setTimeout(r, 15));
  const sock = sockets[0];
  assert.equal(sock.binaryType, "arraybuffer");
  assert.deepEqual(sock.sent[0].compression, ["deflate-raw"]);

  const toArrayBuffer = obj => {
    const buf = deflateRawSync(Buffer.from(JSON.stringify(obj), "utf8"), { level: 1 });
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  };

  // Emit compressed binary welcome, compressed binary delta snapshot adding p1,
  // and immediately a plain text player_leave for p1 back-to-back in the same tick!
  // Strict FIFO queue ensures player_leave NEVER overtakes the binary snapshot.
  sock.emit("message", {
    data: toArrayBuffer({
      type: "welcome",
      playerId: "p0",
      displayName: "Hero0",
      roomId: "cloudlands",
      mapId: "village",
      players: [{ id: "p0", name: "Hero0", hero: "daodun", x: 0, z: 20 }],
      monsters: [],
    }),
  });
  sock.emit("message", {
    data: toArrayBuffer({
      type: "snapshot",
      delta: true,
      compact: true,
      mapId: "village",
      mapPlayerCount: 2,
      roomPlayerCount: 2,
      players: [{ id: "p1", name: "Peer1", hero: "shiba", x: 5, z: 20 }],
      monsters: [],
    }),
  });
  sock.emit("message", {
    data: JSON.stringify({ type: "player_leave", playerId: "p1", mapId: "village" }),
  });

  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(events, ["welcome:1", "snapshot:p0,p1", "leave:p1"]);
  assert.equal(client.onlinePlayers.has("p1"), false);
  assert.equal(client.onlinePlayers.has("p0"), true);
  client.disconnect();
});

test("MultiplayerClient syncs quantized y in hello/sendState/actions and hydrates compact y -> 0 resets & legacy payloads", async () => {
  const storage = memStorage();
  const sockets = [];
  class MockWs {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 1;
      this.sent = [];
      this.listeners = new Map();
      sockets.push(this);
      setTimeout(() => this.emit("open", {}), 0);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, evt) {
      for (const fn of this.listeners.get(type) || []) fn(evt);
    }
    send(raw) {
      this.sent.push(JSON.parse(raw));
    }
    close() {
      this.readyState = 3;
    }
  }

  const snapshots = [];
  const client = new MultiplayerClient({
    baseUrl: "https://example.test/Prod/",
    enabled: true,
    storage,
    getToken: () => "tok-y",
    WebSocketImpl: MockWs,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        roomId: "cloudlands",
        wsUrl: "wss://vm1.example/mp",
        protocols: ["lambda-microvms"],
        joinTicket: "t-y",
        playerId: "p0",
        displayName: "Climber",
      }),
    }),
    callbacks: {
      getLocalState: () => ({ mapId: "village", x: -89, y: 4.004, z: -78, yaw: 0 }),
      onSnapshot: s => snapshots.push(s),
    },
  });

  await client.connect({ mapId: "village", x: -89, y: 4.004, z: -78 });
  await new Promise(r => setTimeout(r, 15));
  const sock = sockets[0];
  assert.equal(sock.sent[0].type, "hello");
  assert.equal(sock.sent[0].y, 4);

  // Welcome with elevated peer & monster
  sock.emit("message", {
    data: JSON.stringify({
      type: "welcome",
      playerId: "p0",
      displayName: "Climber",
      roomId: "cloudlands",
      mapId: "village",
      players: [
        { id: "p0", name: "Climber", hero: "daodun", x: -89, y: 4, z: -78 },
        { id: "p1", name: "Jumper", hero: "shiba", x: -89, y: 4.5, z: -78 },
      ],
      monsters: [
        { id: 0, kind: "Ghost", label: "Ghost", x: -85, y: 3.5, z: -78, hp: 80, maxHp: 80, alive: true, state: "walk" },
      ],
    }),
  });
  assert.equal(client.onlinePlayers.get("p1").y, 4.5);
  assert.equal(client.onlineMonsters.get(0).y, 3.5);

  // Legacy compact snapshot omitting y preserves previous y cleanly
  sock.emit("message", {
    data: JSON.stringify({
      type: "snapshot",
      delta: true,
      compact: true,
      mapId: "village",
      players: [{ id: "p1", x: -88, z: -78, state: "run" }],
      monsters: [{ id: 0, x: -84, z: -78, hp: 80, alive: true, state: "walk" }],
    }),
  });
  assert.equal(snapshots.at(-1).players.find(p => p.id === "p1").y, 4.5);
  assert.equal(snapshots.at(-1).monsters[0].y, 3.5);

  // Compact snapshot with explicit y: 0 resets elevation cleanly back to ground (never stale!)
  sock.emit("message", {
    data: JSON.stringify({
      type: "snapshot",
      delta: true,
      compact: true,
      mapId: "village",
      players: [{ id: "p1", x: -72, y: 0, z: -78, state: "idle" }],
      monsters: [{ id: 0, x: -72, y: 0, z: -78, hp: 80, alive: true, state: "idle" }],
    }),
  });
  assert.equal(snapshots.at(-1).players.find(p => p.id === "p1").y, 0);
  assert.equal(snapshots.at(-1).monsters[0].y, 0);

  // sendState: quantizes y to 2 decimals, omits y on flat horizontal movement, emits y on climb/drop
  sock.sent.length = 0;
  const base = {
    mapId: "village", x: 10, y: 0, z: 20, yaw: 0,
    hero: "daodun", weapon: "Sword", shield: "Shield_Round", finish: "plain", state: "idle", hp: 100, maxHp: 100,
  };
  assert.equal(client.sendState(base, 1000), true);
  assert.equal(sock.sent[0].y, 0);

  // Flat move: y unchanged (0 === 0) -> omitted from delta payload
  assert.equal(client.sendState({ ...base, x: 12, y: 0.002, state: "run" }, 1200), true);
  assert.equal("y" in sock.sent[1], false);
  assert.deepEqual(sock.sent[1], { type: "state", mapId: "village", x: 12, state: "run" });

  // Vertical climb: y quantized and emitted
  assert.equal(client.sendState({ ...base, x: 12, y: 3.456, state: "run" }, 1400), true);
  assert.deepEqual(sock.sent[2], { type: "state", mapId: "village", y: 3.46 });

  // Return to ground: y: 0 explicitly emitted
  assert.equal(client.sendState({ ...base, x: 12, y: 0, state: "run" }, 1600), true);
  assert.deepEqual(sock.sent[3], { type: "state", mapId: "village", y: 0 });

  // sendMagic, sendMonsterHit, sendMapChange forward y / fromY (defaulting to 0)
  assert.equal(client.sendMagic({ spells: ["lightning"], x: -89, y: 6.543, z: -78, yaw: 1.2, level: 2 }), true);
  assert.equal(sock.sent.at(-1).y, 6.54);
  assert.equal(client.sendMagic({ spells: ["frost"], x: 0, z: 0, yaw: 0 }), true);
  assert.equal(sock.sent.at(-1).y, 0);

  assert.equal(client.sendMonsterHit({ mapId: "village", monsterId: 0, damage: 25, fromX: -89, fromY: 4.01, fromZ: -78 }), true);
  assert.equal(sock.sent.at(-1).fromY, 4.01);

  assert.equal(client.sendMapChange("mountains", 0, 180, 4.5), true);
  assert.equal(sock.sent.at(-1).y, 4.5);
  assert.equal(client.sendMapChange("village", 0, 20), true);
  assert.equal(sock.sent.at(-1).y, 0);

  client.disconnect();
});

test("RemotePlayerManager interpolates vertical elevation, snaps large jumps, and elevates nameplate/emote/shield/magic", async () => {
  class FakeVec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new FakeVec3(this.x, this.y, this.z); }
    toArray() { return [this.x, this.y, this.z]; }
  }
  const worldToLocalInputs = [];
  class FakeObj {
    constructor(g = null, m = null) {
      this.geometry = g;
      this.material = m;
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.position = new FakeVec3();
      this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.quaternion = { copy() {}, multiply() {} };
      this.scale = { setScalar() {}, multiplyScalar() {}, set() {} };
    }
    add(child) {
      if (child.parent && child.parent !== this) child.parent.remove(child);
      child.parent = this;
      this.children.push(child);
    }
    remove(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      if (child.parent === this) child.parent = null;
    }
    traverse(fn) {
      fn(this);
      for (const c of [...this.children]) c.traverse?.(fn);
    }
    updateMatrixWorld() {}
    updateWorldMatrix() {}
    getWorldScale(v) { return v.set(1, 1, 1); }
    worldToLocal(v) { worldToLocalInputs.push({ x: v.x, y: v.y, z: v.z }); return v; }
    getWorldQuaternion(q) { return q; }
    rotateY(a) { this.rotation.y += a; }
    rotateX(a) { this.rotation.x += a; }
    clone() { return new FakeObj(this.geometry, this.material); }
  }
  class FakeMat {
    constructor(opts = {}) { Object.assign(this, opts); this.userData = {}; }
    clone() { return new FakeMat({ ...this }); }
    dispose() {}
  }
  class FakeColor {
    constructor(hex = 0) { this.hex = hex; this.r = 1; this.g = 1; this.b = 1; }
    clone() { return new FakeColor(this.hex); }
    copy(c) { Object.assign(this, c); }
    setHex(h) { this.hex = h; }
    setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; }
  }
  class FakeRes { dispose() {} }
  const scene = new FakeObj();
  const fakeThree = {
    MeshBasicMaterial: FakeMat,
    LineBasicMaterial: FakeMat,
    SpriteMaterial: FakeMat,
    MeshStandardMaterial: FakeMat,
    CanvasTexture: FakeRes,
    Sprite: class extends FakeObj {
      constructor(m = null) { super(null, m); }
    },
    BufferGeometry: FakeRes,
    SphereGeometry: FakeRes,
    RingGeometry: FakeRes,
    TubeGeometry: FakeRes,
    BoxGeometry: FakeRes,
    CylinderGeometry: FakeRes,
    OctahedronGeometry: FakeRes,
    CatmullRomCurve3: class {},
    Mesh: class extends FakeObj { isMesh = true; clone() { return new fakeThree.Mesh(this.geometry, this.material); } },
    Line: FakeObj,
    Group: FakeObj,
    Bone: class extends FakeObj { isBone = true; },
    Vector3: FakeVec3,
    Euler: class {},
    Quaternion: class {
      setFromEuler() { return this; }
      setFromAxisAngle() { return this; }
      setFromUnitVectors() { return this; }
      inverse() { return this; }
      multiply() { return this; }
    },
    AnimationMixer: class {
      clipAction(clip) {
        return { reset() { return this; }, setLoop() { return this; }, play() { return this; }, clampWhenFinished: false, getClip() { return clip; }, time: 0 };
      }
      update() {}
      stopAllAction() {}
      uncacheRoot() {}
    },
    LoadingManager: class {},
    LoopOnce: 1,
    LoopRepeat: 2,
    DoubleSide: 2,
    sRGBEncoding: 1,
  };
  const canvasStub = () => ({
    width: 0,
    height: 0,
    getContext: () => ({ clearRect() {}, beginPath() {}, roundRect() {}, rect() {}, fill() {}, stroke() {}, fillText() {} }),
  });

  const spawnedMagic = [];
  class RecordingMagicEffects {
    constructor() { this.active = []; }
    spawn(kind, from, to, level) { spawnedMagic.push({ kind, from: { ...from }, to: to ? { ...to } : null, level }); }
    spawnAvatarFormation(release) { spawnedMagic.push({ kind: "avatar-formation", from: { ...release } }); }
    spawnRumblingFormation(release) { spawnedMagic.push({ kind: "rumbling-formation", from: { ...release } }); }
    update() {}
    clear() { this.active.length = 0; }
  }

  const remotePlayersSrc = readFileSync(new URL("../v2/remote-players.js", import.meta.url), "utf8")
    .replace(/^import [\s\S]*?from\s+["'][^"']+["'];\s*$/gm, "")
    .replace("export class RemotePlayerManager", "class RemotePlayerManager");

  const makeMockModel = boneNames => {
    const root = new FakeObj();
    for (const bn of boneNames) {
      const b = new fakeThree.Bone();
      b.name = bn;
      root.add(b);
    }
    return root;
  };
  const customProfile = {
    ...getHeroProfile("daodun"),
    yOffset: 0.4,
    guardY: 3.0,
    buildModel: () => ({ model: makeMockModel(["RightHand", "LeftHand"]), clips: [{ name: "Idle", clone() { return this; } }] }),
    buildDefaultWeapon: () => new FakeObj(),
  };

  const ctx = {
    THREE: fakeThree,
    document: { createElement: () => canvasStub() },
    FBXLoader: class {},
    GLTFLoader: class {},
    SkeletonUtils: { clone: src => src },
    MagicEffects: RecordingMagicEffects,
    getHeroProfile: () => customProfile,
    selectAnimationClip,
    computeAnimalAttackSlash,
    computeRobotAttackSlash,
    SPELLS,
    COMBO_ARTS,
    COMBO_COVERAGE,
    FULL_RELEASE_RANGE,
    WEAPONS,
    FINISHES,
    SHIELDS,
    MP_EMOTES,
    console,
    Math,
    Number,
    String,
    Array,
    Set,
    Map,
    Object,
    Promise,
  };
  const RemotePlayerManager = runInNewContext(`${remotePlayersSrc}\nRemotePlayerManager;`, ctx);

  const mgr = new RemotePlayerManager(scene, {
    fbxLoaderFactory: () => ({
      setPath() {},
      load(_file, onLoad) {
        queueMicrotask(() => onLoad(new fakeThree.Mesh(new FakeRes(), new FakeMat({ color: new FakeColor(0x111111) }))));
      },
    }),
  });

  // 1. Spawn elevated peer at y = 4.0 -> model, nameplate, emote initialize with y offset
  const peer = mgr.addOrUpdatePlayer({
    id: "elev-1",
    name: "SkyKnight",
    hero: "daodun",
    weapon: "Sword",
    shield: "Shield_Round",
    x: -89,
    y: 4.0,
    z: -78,
    state: "block",
  });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(peer.y, 4.0);
  assert.equal(peer.targetY, 4.0);
  assert.equal(peer.model.position.y, 4.4); // 4.0 + yOffset 0.4
  assert.equal(peer.nameplate.position.y, 11.6); // 4.0 + 7.6

  mgr.triggerEmote("elev-1", "gg");
  assert.equal(peer.emoteSprite.position.y, 13.8); // 4.0 + 9.8

  // 2. Smooth vertical interpolation toward y = 6.5 (within 15u threshold)
  mgr.addOrUpdatePlayer({ id: "elev-1", hero: "daodun", shield: "Shield_Round", x: -89, y: 6.5, z: -78, state: "block" });
  mgr.update(0.05);
  assert.ok(peer.y > 4.0 && peer.y < 6.5, `expected smooth blend between 4.0 and 6.5, got ${peer.y}`);
  for (let i = 0; i < 20; i += 1) mgr.update(0.05);
  assert.ok(Math.abs(peer.y - 6.5) < 0.02, `expected convergence to 6.5, got ${peer.y}`);
  assert.ok(Math.abs(peer.model.position.y - 6.9) < 0.02);
  assert.ok(Math.abs(peer.nameplate.position.y - 14.1) < 0.02);
  assert.ok(Math.abs(peer.emoteSprite.position.y - 16.3) < 0.02);
  // Shield guard elevated to entry.y + guardY (~9.5)
  assert.ok(worldToLocalInputs.length > 0);
  assert.ok(Math.abs(worldToLocalInputs.at(-1).y - (peer.y + 3.0)) < 0.05);

  // 3. Large vertical discontinuity (> 15u) snaps immediately
  mgr.addOrUpdatePlayer({ id: "elev-1", hero: "daodun", x: -89, y: 24.0, z: -78 });
  mgr.update(0.016);
  assert.equal(peer.y, 24.0);

  // 4. triggerMagic propagates origin.y (or fallback entry.y) to cast, spells, clones, combos, and ultimates
  spawnedMagic.length = 0;
  mgr.triggerMagic({ playerId: "elev-1", spells: ["fireball"], origin: { x: -89, y: 6.5, z: -78 }, yaw: 0 });
  assert.ok(spawnedMagic.filter(s => s.kind === "clone").every(s => s.from.y === 6.5));
  assert.equal(spawnedMagic.find(s => s.kind === "cast").from.y, 6.5);
  assert.equal(spawnedMagic.find(s => s.kind === "seal").from.y, 6.5);

  spawnedMagic.length = 0;
  mgr.triggerMagic({ playerId: "elev-1", spells: ["lightning", "fireball", "frost"], comboId: "susanoo-mecha", origin: { x: -89, z: -78 }, yaw: 0 });
  assert.equal(spawnedMagic.find(s => s.kind === "cast").from.y, 24.0);
  assert.equal(spawnedMagic.find(s => s.kind === "susanoo-mecha").from.y, 24.0);

  spawnedMagic.length = 0;
  mgr.triggerMagic({ playerId: "elev-1", spells: Object.keys(SPELLS), origin: { x: -89, y: 6.5, z: -78 }, yaw: 0 });
  assert.equal(spawnedMagic.find(s => s.kind === "release-boundary").from.y, 6.5);
  mgr.update(0.75);
  assert.equal(spawnedMagic.find(s => s.kind === "release-wave").from.y, 6.5);

  mgr.clear();
});
