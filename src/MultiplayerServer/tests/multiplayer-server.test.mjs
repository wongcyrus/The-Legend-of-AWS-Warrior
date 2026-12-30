import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { WebSocket } from "ws";
import { sanitizeDisplayName, signJoinTicket, verifyJoinTicket } from "../auth.mjs";
import { CoopWorldSim, PLAYER_SPAWN_MIN_SPACING, sanitizeHeroColor } from "../world-sim.mjs";
import { createMultiplayerServer } from "../server.mjs";

function nextMessage(ws, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMessage);
      reject(new Error("Timed out waiting for WebSocket message"));
    }, timeoutMs);
    function onMessage(raw) {
      const msg = JSON.parse(raw.toString("utf8"));
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off("message", onMessage);
        resolve(msg);
      }
    }
    ws.on("message", onMessage);
  });
}

function connectWs(url, protocols = []) {
  return new Promise((resolve, reject) => {
    const ws = protocols.length ? new WebSocket(url, protocols) : new WebSocket(url);
    const timer = setTimeout(() => reject(new Error("WS connect timeout")), 4000);
    ws.once("open", () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.once("error", err => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test("join tickets verify HMAC signatures, expiry, and room binding", () => {
  const secret = "test-room-secret-123";
  const now = 1_800_000_000;
  const ticket = signJoinTicket(
    { playerId: "p1", displayName: "Alice", roomId: "cloudlands", exp: now + 300 },
    secret,
  );
  const ok = verifyJoinTicket(ticket, secret, now + 10, "cloudlands");
  assert.deepEqual(ok, { playerId: "p1", displayName: "Alice", roomId: "cloudlands", exp: now + 300 });
  assert.equal(verifyJoinTicket(ticket, "wrong-secret", now + 10, "cloudlands"), null);
  assert.equal(verifyJoinTicket(ticket, secret, now + 301, "cloudlands"), null);
  assert.equal(verifyJoinTicket(ticket, secret, now + 10, "other-room"), null);
  const [body, sig] = ticket.split(".");
  const tamperedBody = Buffer.from(
    JSON.stringify({ playerId: "admin", displayName: "Alice", roomId: "cloudlands", exp: now + 300 }),
    "utf8",
  ).toString("base64url");
  assert.equal(verifyJoinTicket(`${tamperedBody}.${sig}`, secret, now + 10, "cloudlands"), null);
  assert.equal(verifyJoinTicket(`${body}.invalid`, secret, now + 10, "cloudlands"), null);

  // Defense-in-depth display-name normalization strips XSS, BiDi, and Zalgo while preserving CJK.
  assert.equal(sanitizeDisplayName("<script>Alice\u202e</script>", "abcd1234"), "scriptAlicescript");
  assert.equal(sanitizeDisplayName("A\u0336l\u0335i\u200bce_01", "abcd1234"), "Alice_01");
  assert.equal(sanitizeDisplayName("柴犬戰士", "abcd1234"), "柴犬戰士");
  assert.equal(sanitizeDisplayName("<><>", "abcd1234"), "Warrior-ABCD");
  const xssTicket = signJoinTicket(
    { playerId: "p1", displayName: "<img src=x>Hero\u202e", roomId: "cloudlands", exp: now + 300 },
    secret,
  );
  const verifiedXss = verifyJoinTicket(xssTicket, secret, now + 10, "cloudlands");
  assert.equal(verifiedXss?.displayName, "img srcxHero");
});

test("CoopWorldSim tracks multi-contributor monster kills, AI attacks, and respawns", () => {
  const sim = new CoopWorldSim({ random: () => 0.25 });
  assert.equal(sim.getMapMonsters("village").length, 25);
  assert.equal(sim.getMapMonsters("village")[24].boss, true);
  assert.equal(sim.getMapMonsters("mountains").length, 15);
  assert.equal(sim.getMapMonsters("mountains")[14].elite, true);

  sim.addPlayer({ playerId: "alice", displayName: "Alice", mapId: "village", nowMs: 1000 });
  sim.addPlayer({ playerId: "bob", displayName: "Bob", mapId: "village", nowMs: 1000 });

  const boss = sim.getMapMonsters("village")[24];
  sim.updatePlayerState("alice", { x: boss.x - 3, z: boss.z, hp: 100, maxHp: 100 }, 1100);
  sim.updatePlayerState("bob", { x: boss.x + 3, z: boss.z, hp: 100, maxHp: 100 }, 1100);

  const hit1 = sim.applyMonsterHit("alice", { monsterId: 24, damage: 200, kind: "melee" }, 1200);
  assert.equal(hit1.ok, true);
  assert.equal(hit1.damagedEvent.hp, 280);
  assert.equal(hit1.killedEvent, null);

  const hit2 = sim.applyMonsterHit("bob", { monsterId: 24, damage: 300, kind: "magic" }, 1400);
  assert.equal(hit2.ok, true);
  assert.equal(hit2.damagedEvent.hp, 0);
  assert.ok(hit2.killedEvent);
  assert.deepEqual(hit2.killedEvent.contributors.sort(), ["alice", "bob"]);
  assert.equal(hit2.killedEvent.boss, true);

  // Monster #0 chases and attacks Alice when outside safe zone.
  const m0 = sim.maps.get("village")[0];
  sim.updatePlayerState("alice", { x: m0.x, z: m0.z + 3, hp: 100, maxHp: 100 }, 2000);
  const tick1 = sim.step(0.1, 2100);
  assert.equal(tick1.attacks.length, 0);
  assert.equal(m0.state, "attack");
  const tick2 = sim.step(0.5, 2600);
  const tick3 = sim.step(0.5, 3100);
  const allAttacks = [...tick2.attacks, ...tick3.attacks];
  assert.ok(allAttacks.some(a => a.monsterId === 0 && a.targetPlayerId === "alice"));

  // Simulate 30s boss respawn.
  let respawned = [];
  for (let i = 0; i < 65; i += 1) {
    const out = sim.step(0.5, 4000 + i * 500);
    respawned.push(...out.respawns);
  }
  assert.ok(respawned.some(r => r.monsterId === 24));
  assert.equal(sim.getMapMonsters("village")[24].alive, true);
});

test("CoopWorldSim ultimate wave window hits multiple monsters in one cast then enforces cooldown", () => {
  const sim = new CoopWorldSim({ random: () => 0.1 });
  sim.addPlayer({ playerId: "p1", displayName: "P1", mapId: "village", nowMs: 1000 });
  const m0 = sim.maps.get("village")[0];
  const m1 = sim.maps.get("village")[1];
  sim.updatePlayerState("p1", { x: (m0.x + m1.x) / 2, z: (m0.z + m1.z) / 2, hp: 100 }, 1100);

  const k0 = sim.applyMonsterHit("p1", { monsterId: 0, kind: "ultimate" }, 2000);
  const k1 = sim.applyMonsterHit("p1", { monsterId: 1, kind: "ultimate" }, 3500);
  assert.equal(k0.ok, true);
  assert.equal(k1.ok, true);
  assert.ok(k0.killedEvent && k1.killedEvent);

  const m2Attempt = sim.applyMonsterHit("p1", { monsterId: 2, kind: "ultimate" }, 12000);
  assert.equal(m2Attempt.ok, false);
  assert.equal(m2Attempt.reason, "ULTIMATE_COOLDOWN");
});

test("CoopWorldSim allows AoE magic hits across multiple distinct monsters in the same tick", () => {
  const sim = new CoopWorldSim({ random: () => 0.1 });
  sim.addPlayer({ playerId: "aoe", displayName: "Mage", mapId: "village", nowMs: 1000 });
  const monsters = sim.maps.get("village");
  sim.updatePlayerState("aoe", { x: monsters[0].x, z: monsters[0].z, hp: 100 }, 1100);
  const h0 = sim.applyMonsterHit("aoe", { monsterId: 0, damage: 40, kind: "magic" }, 2000);
  const h1 = sim.applyMonsterHit("aoe", { monsterId: 1, damage: 40, kind: "magic" }, 2000);
  const h2 = sim.applyMonsterHit("aoe", { monsterId: 2, damage: 40, kind: "magic" }, 2000);
  assert.equal(h0.ok && h1.ok && h2.ok, true);
});

test("CoopWorldSim monsters cannot see or attack a player doing a voice task", () => {
  const sim = new CoopWorldSim({ random: () => 0.2 });
  sim.addPlayer({ playerId: "reader", displayName: "Reader", mapId: "village", nowMs: 1000 });
  const m0 = sim.maps.get("village")[0];
  // Put player right beside monster with voiceTask=true
  sim.updatePlayerState("reader", { x: m0.x, z: m0.z + 3, hp: 100, maxHp: 100, voiceTask: true }, 1500);
  for (let i = 0; i < 6; i++) {
    const out = sim.step(0.3, 1800 + i * 300);
    assert.equal(out.attacks.length, 0, "monster must never attack a player in voiceTask mode");
  }
  assert.equal(m0.state, "idle", "monster must stay idle and not see voiceTask player");

  // If player starts voiceTask mid-windup, the attack cancels cleanly
  sim.updatePlayerState("reader", { voiceTask: false }, 4000);
  sim.step(0.1, 4100);
  assert.equal(m0.state, "attack", "monster winds up once player exits voiceTask");
  sim.updatePlayerState("reader", { voiceTask: true }, 4200);
  const afterCancel = sim.step(0.5, 4700);
  const afterCancel2 = sim.step(0.5, 5200);
  assert.equal(afterCancel.attacks.length + afterCancel2.attacks.length, 0, "mid-windup attack cancels when voiceTask opens");
});

test("MultiplayerServer handles MicroVM hooks, auth rejection, two-player co-op sync, and map switch", async () => {
  const srv = createMultiplayerServer({ port: 0, hooksPort: 0, tickMs: 40, helloTimeoutMs: 1500 });
  const info = await srv.start();
  const baseHttp = `http://127.0.0.1:${info.port}`;
  const baseHooks = `http://127.0.0.1:${info.hooksPort}`;
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;

  try {
    const readyRes = await fetch(`${baseHooks}/aws/lambda-microvms/runtime/v1/ready`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(readyRes.status, 200);
    assert.equal((await readyRes.json()).status, "READY");

    const roomSecret = "microvm-runtime-secret-xyz";
    const roomId = "class-room-1";
    const runRes = await fetch(`${baseHooks}/aws/lambda-microvms/runtime/v1/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        microvmId: "vm-test-envelope",
        runHookPayload: JSON.stringify({ roomId, roomSecret }),
      }),
    });
    assert.equal(runRes.status, 200);

    const healthRes = await fetch(`${baseHttp}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ready, true);
    assert.equal(health.running, true);
    assert.equal(health.roomId, roomId);

    // Invalid join ticket closes with 4401.
    const badWs = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const badClose = new Promise(resolve => badWs.once("close", code => resolve(code)));
    badWs.send(JSON.stringify({ type: "hello", joinTicket: "bogus.ticket", mapId: "village" }));
    assert.equal(await badClose, 4401);

    const exp = Math.floor(Date.now() / 1000) + 300;
    const t1 = signJoinTicket({ playerId: "u1", displayName: "Warrior One", roomId, exp }, roomSecret);
    const t2 = signJoinTicket({ playerId: "u2", displayName: "Warrior Two", roomId, exp }, roomSecret);

    const ws1 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w1Promise = nextMessage(ws1, m => m.type === "welcome");
    ws1.send(JSON.stringify({ type: "hello", joinTicket: t1, mapId: "village", hero: "daodun" }));
    const w1 = await w1Promise;
    assert.equal(w1.playerId, "u1");
    assert.equal(w1.monsters.length, 25);

    const joinNotice = nextMessage(ws1, m => m.type === "player_join" && m.player.id === "u2");
    const ws2 = await connectWs(wsEndpoint);
    const w2Promise = nextMessage(ws2, m => m.type === "welcome");
    ws2.send(JSON.stringify({ type: "hello", joinTicket: t2, mapId: "village", hero: "fox", x: -90, z: -65 }));
    const w2 = await w2Promise;
    assert.equal(w2.players.length, 2);
    await joinNotice;

    // Ping/pong + emote broadcast + mission_pass broadcast.
    const pongP = nextMessage(ws1, m => m.type === "pong");
    ws1.send(JSON.stringify({ type: "ping" }));
    assert.equal((await pongP).type, "pong");

    const emoteP = nextMessage(ws2, m => m.type === "player_emote");
    ws1.send(JSON.stringify({ type: "emote", emote: "gg" }));
    assert.equal((await emoteP).emote, "gg");

    const passP = nextMessage(ws2, m => m.type === "mission_pass");
    ws1.send(JSON.stringify({ type: "mission_pass", taskTitle: "VPC Subnet Lab" }));
    assert.equal((await passP).taskTitle, "VPC Subnet Lab");

    // Dual-player co-op monster hit + kill on village monster #0 (-90, -65, Ghost 80 HP).
    ws1.send(JSON.stringify({ type: "state", mapId: "village", x: -90, z: -64, yaw: 0, hero: "daodun", hp: 100 }));
    ws2.send(JSON.stringify({ type: "state", mapId: "village", x: -91, z: -65, yaw: 1.5, hero: "fox", hp: 100 }));
    await nextMessage(ws1, m => m.type === "snapshot" && m.players.length === 2);

    const dmgP = nextMessage(ws2, m => m.type === "monster_damaged" && m.monsterId === 0);
    ws1.send(JSON.stringify({ type: "monster_hit", mapId: "village", monsterId: 0, damage: 45, kind: "melee" }));
    assert.equal((await dmgP).hp, 35);

    const kill1 = nextMessage(ws1, m => m.type === "monster_killed" && m.monsterId === 0);
    const kill2 = nextMessage(ws2, m => m.type === "monster_killed" && m.monsterId === 0);
    ws2.send(JSON.stringify({ type: "monster_hit", mapId: "village", monsterId: 0, damage: 50, kind: "magic" }));
    const [k1, k2] = await Promise.all([kill1, kill2]);
    assert.deepEqual(k1.contributors.sort(), ["u1", "u2"]);
    assert.equal(k2.killerId, "u2");

    // Map change removes player from village and syncs mountains.
    const leaveP = nextMessage(ws1, m => m.type === "player_leave" && m.playerId === "u2");
    const syncP = nextMessage(ws2, m => m.type === "map_sync" && m.mapId === "mountains");
    ws2.send(JSON.stringify({ type: "map_change", mapId: "mountains", x: 0, z: 180 }));
    await Promise.all([leaveP, syncP]);

    // Suspend & resume lifecycle hooks.
    const suspRes = await fetch(`${baseHooks}/aws/lambda-microvms/runtime/v1/suspend`, { method: "POST", body: "{}" });
    assert.equal((await suspRes.json()).status, "SUSPENDED");
    const resRes = await fetch(`${baseHooks}/aws/lambda-microvms/runtime/v1/resume`, { method: "POST", body: "{}" });
    assert.equal((await resRes.json()).status, "RESUMED");

    ws1.close();
    ws2.close();
  } finally {
    await srv.close();
  }
});

test("MultiplayerServer disconnects AFK players with 4408 despite pings and stationary state updates", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    tickMs: 40,
    keepaliveMs: 40,
    afkTimeoutMs: 140,
    devSecret: "afk-secret",
    devRoomId: "cloudlands",
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const ticketIdle = signJoinTicket({ playerId: "idle-u", displayName: "Idle", roomId: "cloudlands", exp }, "afk-secret");
  const ticketActive = signJoinTicket({ playerId: "active-u", displayName: "Active", roomId: "cloudlands", exp }, "afk-secret");

  try {
    const idleWs = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const activeWs = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const wIdle = nextMessage(idleWs, m => m.type === "welcome");
    const wActive = nextMessage(activeWs, m => m.type === "welcome");
    idleWs.send(JSON.stringify({ type: "hello", joinTicket: ticketIdle, mapId: "village", x: 10, z: 10 }));
    activeWs.send(JSON.stringify({ type: "hello", joinTicket: ticketActive, mapId: "village", x: 20, z: 20 }));
    await Promise.all([wIdle, wActive]);

    let activeClosed = false;
    activeWs.once("close", () => {
      activeClosed = true;
    });
    const idleClose = new Promise(resolve => {
      idleWs.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
    });

    // Periodically send pings + identical stationary state for idleWs, while activeWs moves.
    let step = 0;
    const spamTimer = setInterval(() => {
      step += 1;
      if (idleWs.readyState === WebSocket.OPEN) {
        idleWs.send(JSON.stringify({ type: "ping" }));
        idleWs.send(JSON.stringify({ type: "state", mapId: "village", x: 10, z: 10, yaw: 0, state: "idle" }));
      }
      if (activeWs.readyState === WebSocket.OPEN) {
        activeWs.send(JSON.stringify({ type: "state", mapId: "village", x: 20 + step, z: 20, yaw: 0, state: "run" }));
      }
    }, 35);

    try {
      const closed = await idleClose;
      assert.equal(closed.code, 4408);
      assert.equal(activeClosed, false);
    } finally {
      clearInterval(spamTimer);
    }
    activeWs.close();
  } finally {
    await srv.close();
  }
});

test("MultiplayerServer sends session_replaced before 4409, accepts gold finish, and forwards magic level/hero", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    tickMs: 40,
    keepaliveMs: 1000,
    afkTimeoutMs: 0,
    devSecret: "sync-secret",
    devRoomId: "cloudlands",
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const ticketA1 = signJoinTicket({ playerId: "dup-u", displayName: "One", roomId: "cloudlands", sessionId: "sess-one-1111", exp }, "sync-secret");
  const ticketA2 = signJoinTicket({ playerId: "dup-u", displayName: "One", roomId: "cloudlands", sessionId: "sess-two-2222", exp }, "sync-secret");
  const ticketPeer = signJoinTicket({ playerId: "peer-u", displayName: "Peer", roomId: "cloudlands", sessionId: "sess-peer-3333", exp }, "sync-secret");

  try {
    const ws1 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const wsPeer = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const [w1, wPeer] = await Promise.all([
      nextMessage(ws1, m => m.type === "welcome"),
      nextMessage(wsPeer, m => m.type === "welcome"),
      (ws1.send(JSON.stringify({ type: "hello", joinTicket: ticketA1, mapId: "village", hero: "fox", weapon: "Axe", shield: "Shield_Heater", finish: "gold" })),
      wsPeer.send(JSON.stringify({ type: "hello", joinTicket: ticketPeer, mapId: "village", hero: "daodun" })),
      Promise.resolve()),
    ]);

    // Check gold finish preserved in welcome or delta snapshot and magic level/hero broadcast to peer
    let hasGoldDup = (wPeer.players || []).some(p => p.id === "dup-u" && p.finish === "gold" && p.weapon === "Axe");
    if (!hasGoldDup) {
      const snap = await nextMessage(wsPeer, m => m.type === "snapshot" && m.players.some(p => p.id === "dup-u" && p.finish === "gold" && p.weapon === "Axe"));
      hasGoldDup = snap.players.some(p => p.id === "dup-u" && p.finish === "gold");
    }
    assert.ok(hasGoldDup);

    const magicP = nextMessage(wsPeer, m => m.type === "player_magic" && m.playerId === "dup-u");
    ws1.send(JSON.stringify({ type: "magic", spells: ["lightning", "fireball", "frost"], comboId: "susanoo-mecha", rumbling: false, level: 3, x: 5, z: -4, yaw: 0.7 }));
    const magicEvt = await magicP;
    assert.equal(magicEvt.level, 3);
    assert.equal(magicEvt.hero, "fox");
    assert.equal(magicEvt.comboId, "susanoo-mecha");

    // Joining with same playerId sends session_replaced before 4409 close
    const ws1Events = [];
    ws1.on("message", raw => ws1Events.push(JSON.parse(raw.toString("utf8"))));
    const ws1Close = new Promise(resolve => {
      ws1.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
    });
    const ws2 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w2P = nextMessage(ws2, m => m.type === "welcome");
    ws2.send(JSON.stringify({ type: "hello", joinTicket: ticketA2, mapId: "village", hero: "daodun" }));
    const [closed] = await Promise.all([ws1Close, w2P]);
    assert.equal(closed.code, 4409);
    assert.ok(ws1Events.some(m => m.type === "session_replaced"));

    ws2.close();
    wsPeer.close();
  } finally {
    await srv.close();
  }
});

test("CoopWorldSim and MultiplayerServer separate overlapping player spawns on join and map change, and sync shields/block", async () => {
  const sim = new CoopWorldSim();
  const a = sim.addPlayer({ playerId: "p-a", displayName: "A", mapId: "village" });
  const b = sim.addPlayer({ playerId: "p-b", displayName: "B", mapId: "village" });
  const c = sim.addPlayer({ playerId: "p-c", displayName: "C", mapId: "village" });
  assert.equal(a.spawnAdjusted, false);
  assert.equal(b.spawnAdjusted, true);
  assert.equal(c.spawnAdjusted, true);

  const distAB = Math.hypot(a.player.x - b.player.x, a.player.z - b.player.z);
  const distAC = Math.hypot(a.player.x - c.player.x, a.player.z - c.player.z);
  const distBC = Math.hypot(b.player.x - c.player.x, b.player.z - c.player.z);
  assert.ok(distAB >= PLAYER_SPAWN_MIN_SPACING, `A-B too close: ${distAB}`);
  assert.ok(distAC >= PLAYER_SPAWN_MIN_SPACING, `A-C too close: ${distAC}`);
  assert.ok(distBC >= PLAYER_SPAWN_MIN_SPACING, `B-C too close: ${distBC}`);
  for (const p of [a.player, b.player, c.player]) {
    assert.equal(sim.canWalk("village", p.x, p.z), true);
    assert.equal(sim.isSafe("village", p.x, p.z), true);
  }

  // Occupied arrival gate on map change shifts second player away without moving unoccupied custom position
  const mA = sim.changePlayerMap("p-a", "mountains", { x: 0, z: 201 });
  const mB = sim.changePlayerMap("p-b", "mountains", { x: 0, z: 201 });
  assert.equal(mA.spawnAdjusted, false);
  assert.equal(mB.spawnAdjusted, true);
  assert.ok(Math.hypot(mA.player.x - mB.player.x, mA.player.z - mB.player.z) >= PLAYER_SPAWN_MIN_SPACING);
  assert.equal(sim.canWalk("mountains", mB.player.x, mB.player.z), true);

  // Full WS hello -> welcome spawnPosition + shield & block state propagation
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    tickMs: 35,
    keepaliveMs: 1000,
    afkTimeoutMs: 0,
    devSecret: "spawn-secret",
    devRoomId: "cloudlands",
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const ticket1 = signJoinTicket({ playerId: "sp-1", displayName: "One", roomId: "cloudlands", exp }, "spawn-secret");
  const ticket2 = signJoinTicket({ playerId: "sp-2", displayName: "Two", roomId: "cloudlands", exp }, "spawn-secret");

  try {
    const ws1 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w1P = nextMessage(ws1, m => m.type === "welcome");
    ws1.send(JSON.stringify({ type: "hello", joinTicket: ticket1, mapId: "village", x: 0, z: 20, shield: "Shield_Round" }));
    const w1 = await w1P;
    assert.equal(w1.spawnAdjusted, false);

    const ws2 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w2P = nextMessage(ws2, m => m.type === "welcome");
    ws2.send(JSON.stringify({ type: "hello", joinTicket: ticket2, mapId: "village", x: 0, z: 20, shield: "Shield_Heater", state: "block" }));
    const w2 = await w2P;
    assert.equal(w2.spawnAdjusted, true);
    assert.ok(w2.spawnPosition);
    assert.ok(Math.hypot(w2.spawnPosition.x - 0, w2.spawnPosition.z - 20) >= PLAYER_SPAWN_MIN_SPACING);

    const snapBlock = await nextMessage(
      ws1,
      m => m.type === "snapshot" && m.players.some(p => p.id === "sp-2" && p.shield === "Shield_Heater" && p.state === "block"),
    );
    assert.ok(snapBlock);

    ws2.send(JSON.stringify({ type: "state", mapId: "village", shield: "None", state: "idle" }));
    const snapNone = await nextMessage(
      ws1,
      m => m.type === "snapshot" && m.players.some(p => p.id === "sp-2" && p.shield === "None" && p.state === "idle"),
    );
    assert.ok(snapNone);

    ws1.close();
    ws2.close();
  } finally {
    await srv.close();
  }
});

test("MultiplayerServer enforces snapshot backpressure guard and adaptive crowded-map throttling", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    devSecret: "bp-secret",
    devRoomId: "cloudlands",
    tickMs: 80,
    maxSnapshotBufferedBytes: 1024,
    crowdedMapPlayers: 1,
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const ticket1 = signJoinTicket({ playerId: "bp-1", displayName: "One", roomId: "cloudlands", exp }, "bp-secret");
  const ticket2 = signJoinTicket({ playerId: "bp-2", displayName: "Two", roomId: "cloudlands", exp }, "bp-secret");

  try {
    const ws1 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w1P = nextMessage(ws1, m => m.type === "welcome");
    ws1.send(JSON.stringify({ type: "hello", joinTicket: ticket1, mapId: "village" }));
    await w1P;

    const ws2 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w2P = nextMessage(ws2, m => m.type === "welcome");
    ws2.send(JSON.stringify({ type: "hello", joinTicket: ticket2, mapId: "village" }));
    await w2P;

    // 1. Adaptive crowded-map throttling (2 players > crowdedMapPlayers=1, tickMs=80 -> ~160ms snapshot interval)
    //    Continuously nudge bp-2 so delta snapshots have fresh state changes every tick.
    let stepX = 1;
    const mover = setInterval(() => {
      stepX += 1;
      if (ws2.readyState === WebSocket.OPEN) {
        ws2.send(JSON.stringify({ type: "state", mapId: "village", x: stepX, z: 20, yaw: 0.5, state: "run" }));
      }
    }, 45);
    try {
      const s1 = await nextMessage(ws1, m => m.type === "snapshot" && m.delta === true);
      const s2 = await nextMessage(ws1, m => m.type === "snapshot" && m.delta === true);
      assert.ok(s2.ts - s1.ts >= 130, `expected throttled interval >= 130ms, got ${s2.ts - s1.ts}ms`);

      // 2. Backpressure guard skips volatile snapshots when bufferedAmount > threshold,
      //    while non-volatile pong still succeeds immediately, and recovers missed deltas once cleared.
      const serverSockets = [...srv.wss.clients];
      assert.ok(serverSockets.length >= 2);
      const backedUp = serverSockets[0];
      let fakeBuffered = 256 * 1024;
      Object.defineProperty(backedUp, "bufferedAmount", { get: () => fakeBuffered, configurable: true });
      const beforeSkipped = srv.getState().skippedSnapshots;
      await new Promise(r => setTimeout(r, 220));
      assert.ok(srv.getState().skippedSnapshots > beforeSkipped, "expected skippedSnapshots to increment under backpressure");

      const pongP = nextMessage(ws1, m => m.type === "pong");
      ws1.send(JSON.stringify({ type: "ping", ts: Date.now() }));
      const pong = await pongP;
      assert.equal(pong.type, "pong");

      // Clear backpressure and stop moving -> next delta snapshot still delivers bp-2's latest x!
      clearInterval(mover);
      const finalX = stepX + 1;
      ws2.send(JSON.stringify({ type: "state", mapId: "village", x: finalX, z: 20, yaw: 0.5, state: "idle" }));
      fakeBuffered = 0;
      const caughtUp = await nextMessage(ws1, m => m.type === "snapshot" && m.players.some(p => p.id === "bp-2" && p.x === finalX));
      assert.ok(caughtUp);
    } finally {
      clearInterval(mover);
    }

    ws1.close();
    ws2.close();
  } finally {
    await srv.close();
  }
});

test("MultiplayerServer Option B: compact snapshots, player_meta, and nearest-K spatial AOI with minimap", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    devSecret: "aoi-secret",
    devRoomId: "cloudlands",
    tickMs: 50,
    maxPlayers: 150,
    compactMapPlayers: 2,
    aoiMaxPlayers: 3,
    crowdedMapPlayers: 100,
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const makeTicket = (id, name) => signJoinTicket({ playerId: id, displayName: name, roomId: "cloudlands", exp }, "aoi-secret");

  const sockets = [];
  try {
    // Spawn 5 players at x = 0, 10, 20, 80, 120 (z = 20)
    const coords = [
      ["p0", "Zero", 0, 20],
      ["p1", "Near1", 10, 20],
      ["p2", "Near2", 20, 20],
      ["p3", "Far3", 80, 20],
      ["p4", "Far4", 120, 20],
    ];
    for (const [id, name, x, z] of coords) {
      const ws = await connectWs(wsEndpoint, ["lambda-microvms"]);
      sockets.push(ws);
      const wP = nextMessage(ws, m => m.type === "welcome");
      ws.send(JSON.stringify({ type: "hello", joinTicket: makeTicket(id, name), mapId: "village", x, z }));
      await wP;
    }

    // Wait for AOI delta snapshot on p0 once all 5 players are present:
    // p0 already has itself from welcome, so only newly visible nearest peers (p1, p2) are sent (not Far3/Far4).
    const aoiSnap = await nextMessage(
      sockets[0],
      m => m.type === "snapshot" && m.delta === true && m.aoi === true && m.mapPlayerCount === 5,
    );
    assert.equal(aoiSnap.compact, true);
    assert.equal(aoiSnap.roomPlayerCount, 5);
    assert.ok(aoiSnap.players.every(p => p.id !== "p3" && p.id !== "p4"));

    // Subsequent movement on already-known peer p1 sends ONLY p1 in compact format (omitting static name)
    // and omits unchanged p0/p2 and unchanged monsters!
    sockets[1].send(JSON.stringify({ type: "state", mapId: "village", x: 11, z: 20, state: "run" }));
    const compactSnap = await nextMessage(
      sockets[0],
      m => m.type === "snapshot" && m.delta === true && m.aoi === true && m.players.some(p => p.id === "p1" && p.x === 11),
    );
    assert.equal(compactSnap.players.length, 1);
    assert.equal(compactSnap.players[0].name, undefined);
    assert.equal(compactSnap.monsters.length, 0);

    // Gear change on p1 automatically re-hydrates p1's updated weapon in AOI snapshot without N^2 meta fan-out
    sockets[1].send(JSON.stringify({ type: "state", mapId: "village", weapon: "Claymore", x: 11, z: 20 }));
    const metaSnap = await nextMessage(
      sockets[0],
      m => m.type === "snapshot" && m.players.some(p => p.id === "p1" && p.weapon === "Claymore"),
    );
    assert.ok(metaSnap);

    // Moving Far3 (p3) right next to p0 causes p3 to enter p0's AOI with full metadata hydrated
    // AND emits removed: ["p2"] for the displaced peer!
    sockets[3].send(JSON.stringify({ type: "state", mapId: "village", x: 2, z: 20, hero: "fox" }));
    const enterSnap = await nextMessage(
      sockets[0],
      m => m.type === "snapshot" && m.players.some(p => p.id === "p3" && p.name === "Far3" && p.hero === "fox"),
    );
    assert.ok(enterSnap);
    assert.ok(Array.isArray(enterSnap.removed) && enterSnap.removed.includes("p2"));

    // Wait for the 1 Hz minimap sync after the AOI swap, then verify subsequent quiet ticks send 0 frames!
    await new Promise(r => setTimeout(r, 550));
    let quietFrames = 0;
    const countQuiet = raw => {
      const parsed = JSON.parse(raw.toString("utf8"));
      if (parsed.type === "snapshot") quietFrames += 1;
    };
    sockets[0].on("message", countQuiet);
    const beforeIdle = srv.getState().skippedIdleSnapshots;
    await new Promise(r => setTimeout(r, 250));
    sockets[0].off("message", countQuiet);
    assert.equal(quietFrames, 0, "expected 0 snapshot frames during completely quiet ticks");
    assert.ok(srv.getState().skippedIdleSnapshots > beforeIdle);
    assert.equal(srv.getState().compress, true);
  } finally {
    for (const ws of sockets) {
      try { ws.close(); } catch {}
    }
    await srv.close();
  }
});

test("MultiplayerServer syncs structural destruction across players, updates canWalk, rejects invalid IDs, and hydrates late joiners", async () => {
  const { BUILDINGS } = await import("../../../web-game/v2/layout.js");
  const { MAPS } = await import("../../../web-game/v2/maps.js");

  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    devSecret: "destroy-secret",
    devRoomId: "cloudlands",
    tickMs: 50,
    keepaliveMs: 1000,
    afkTimeoutMs: 0,
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const makeTicket = (id, name) => signJoinTicket({ playerId: id, displayName: name, roomId: "cloudlands", exp }, "destroy-secret");

  let wsA;
  let wsB;
  let wsC;
  try {
    // Initially building 0 and fountain are blocked in village
    assert.equal(srv.sim.canWalk("village", BUILDINGS[0].x, BUILDINGS[0].z), false);
    assert.equal(srv.sim.canWalk("village", 0, -7), false);

    wsA = await connectWs(wsEndpoint, ["lambda-microvms"]);
    wsB = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const wAP = nextMessage(wsA, m => m.type === "welcome");
    const wBP = nextMessage(wsB, m => m.type === "welcome");
    wsA.send(JSON.stringify({ type: "hello", joinTicket: makeTicket("da", "Alice"), mapId: "village", x: 0, z: 20 }));
    wsB.send(JSON.stringify({ type: "hello", joinTicket: makeTicket("db", "Bob"), mapId: "village", x: 10, z: 20 }));
    const [wA, wB] = await Promise.all([wAP, wBP]);
    assert.deepEqual(wA.destroyed, []);
    assert.deepEqual(wB.destroyed, []);

    // Player A destroys building 0 and fountain, mixed with invalid IDs
    const propB = nextMessage(wsB, m => m.type === "prop_destroyed");
    wsA.send(JSON.stringify({
      type: "destroy",
      mapId: "village",
      ids: ["b:0", "../evil", "b:999", "b:00", "o:0", "fountain", "b:0"],
    }));
    const evt = await propB;
    assert.deepEqual(evt, { type: "prop_destroyed", mapId: "village", ids: ["b:0", "fountain"] });

    // Walkability updated on server without mutating shared module arrays
    assert.equal(srv.sim.canWalk("village", BUILDINGS[0].x, BUILDINGS[0].z), true);
    assert.equal(srv.sim.canWalk("village", 0, -7), true);
    assert.equal(Boolean(BUILDINGS[0].destroyed), false);
    assert.equal(srv.sim.canWalk("village", BUILDINGS[1].x, BUILDINGS[1].z), false);

    // Late-joining Player C receives destroyed IDs in welcome
    wsC = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const wCP = nextMessage(wsC, m => m.type === "welcome");
    wsC.send(JSON.stringify({ type: "hello", joinTicket: makeTicket("dc", "Charlie"), mapId: "village", x: -10, z: 20 }));
    const wC = await wCP;
    assert.deepEqual([...wC.destroyed].sort(), ["b:0", "fountain"]);

    // Dungeon outer perimeter walls (|x| >= 145 || |z| >= 145) must be rejected; interior wall accepted
    const dungeonPerimeterIdx = MAPS.dungeon.obstacles.findIndex(o => Math.abs(o.x) >= 145 || Math.abs(o.z) >= 145);
    const dungeonInteriorIdx = MAPS.dungeon.obstacles.findIndex(o => Math.abs(o.x) < 145 && Math.abs(o.z) < 145);
    assert.ok(dungeonPerimeterIdx >= 0 && dungeonInteriorIdx >= 0);
    const dSyncP = nextMessage(wsC, m => m.type === "map_sync" && m.mapId === "dungeon");
    wsC.send(JSON.stringify({ type: "map_change", mapId: "dungeon", x: 0, z: 125 }));
    const dSync = await dSyncP;
    assert.deepEqual(dSync.destroyed, []);

    assert.deepEqual(srv.sim.markDestroyed("dungeon", [`o:${dungeonPerimeterIdx}`]), []);
    assert.deepEqual(srv.sim.markDestroyed("dungeon", [`o:${dungeonInteriorIdx}`]), [`o:${dungeonInteriorIdx}`]);
    const intWall = MAPS.dungeon.obstacles[dungeonInteriorIdx];
    assert.equal(srv.sim.canWalk("dungeon", intWall.x, intWall.z), true);

    // Verify map_change back to village sends destroyed IDs inside map_sync
    const vSyncP = nextMessage(wsC, m => m.type === "map_sync" && m.mapId === "village");
    wsC.send(JSON.stringify({ type: "map_change", mapId: "village", x: 0, z: 20 }));
    const vSync = await vSyncP;
    assert.deepEqual([...vSync.destroyed].sort(), ["b:0", "fountain"]);

    // Verify destroyed structures auto-recover on server after 20s and restore walkability
    for (let i = 0; i < 42; i += 1) srv.sim.step(0.5);
    assert.deepEqual(srv.sim.getDestroyedIds("village"), []);
    assert.equal(srv.sim.canWalk("village", BUILDINGS[0].x, BUILDINGS[0].z), false);
    assert.equal(srv.sim.canWalk("village", 0, -7), false);
  } finally {
    try { wsA?.close(); } catch {}
    try { wsB?.close(); } catch {}
    try { wsC?.close(); } catch {}
    await srv.close();
  }
});

test("sanitizeHeroColor normalizes valid hex tints and rejects invalid values", () => {
  assert.equal(sanitizeHeroColor("#FFD27D"), "#ffd27d");
  assert.equal(sanitizeHeroColor("  #9Ad8fF "), "#9ad8ff");
  assert.equal(sanitizeHeroColor("red"), null);
  assert.equal(sanitizeHeroColor("javascript:alert(1)"), null);
  assert.equal(sanitizeHeroColor("#fff"), null);
  assert.equal(sanitizeHeroColor(null), null);

  const sim = new CoopWorldSim();
  sim.addPlayer({ playerId: "hc1", displayName: "Tint", mapId: "village" });
  const before = sim.players.get("hc1").metaVersion;
  sim.updatePlayerState("hc1", { heroColor: "#FFD27D" });
  assert.equal(sim.players.get("hc1").heroColor, "#ffd27d");
  assert.equal(sim.serializePlayer(sim.players.get("hc1")).heroColor, "#ffd27d");
  assert.equal(sim.players.get("hc1").metaVersion, before + 1);
  sim.updatePlayerState("hc1", { heroColor: "javascript:alert(1)" });
  assert.equal(sim.players.get("hc1").heroColor, null);
});

test("MultiplayerServer manages Teams (max 4, 4-char code) and private filtered Team Chat", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    devSecret: "team-secret",
    devRoomId: "cloudlands",
    tickMs: 60,
    keepaliveMs: 1000,
    afkTimeoutMs: 0,
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const makeTicket = (id, name) => signJoinTicket({ playerId: id, displayName: name, roomId: "cloudlands", exp }, "team-secret");

  let wsA;
  let wsB;
  let wsC;
  try {
    wsA = await connectWs(wsEndpoint, ["lambda-microvms"]);
    wsB = await connectWs(wsEndpoint, ["lambda-microvms"]);
    wsC = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const [wA, wB, wC] = await Promise.all([
      nextMessage(wsA, m => m.type === "welcome"),
      nextMessage(wsB, m => m.type === "welcome"),
      nextMessage(wsC, m => m.type === "welcome"),
      (wsA.send(JSON.stringify({ type: "hello", joinTicket: makeTicket("ta", "Alice"), mapId: "village" })),
      wsB.send(JSON.stringify({ type: "hello", joinTicket: makeTicket("tb", "Bob"), mapId: "village" })),
      wsC.send(JSON.stringify({ type: "hello", joinTicket: makeTicket("tc", "Charlie"), mapId: "village" })),
      Promise.resolve()),
    ]);
    assert.equal(wA.team, null);
    assert.equal(wB.team, null);
    assert.equal(wC.team, null);

    // 1. A creates team
    const teamAP = nextMessage(wsA, m => m.type === "team_state" && m.team);
    wsA.send(JSON.stringify({ type: "team_create", name: "Cloud Squad" }));
    const teamA = (await teamAP).team;
    assert.match(teamA.code, /^[A-Z2-9]{4}$/);
    assert.equal(teamA.leaderId, "ta");
    assert.equal(teamA.members.length, 1);

    // 2. Bad join code -> team_error
    const errP = nextMessage(wsB, m => m.type === "team_error");
    wsB.send(JSON.stringify({ type: "team_join", code: "ZZZZ" }));
    const err = await errP;
    assert.equal(err.error, "not_found");

    // 3. B joins with code (case-insensitive)
    const joinA = nextMessage(wsA, m => m.type === "team_state" && m.team?.members.length === 2);
    const joinB = nextMessage(wsB, m => m.type === "team_state" && m.team?.members.length === 2);
    wsB.send(JSON.stringify({ type: "team_join", code: teamA.code.toLowerCase() }));
    await Promise.all([joinA, joinB]);

    // 4. A sends team_chat with URL + bidi/control chars -> A & B receive masked text, C receives NOTHING
    const cChats = [];
    const onC = raw => {
      const m = JSON.parse(raw.toString("utf8"));
      if (m.type === "team_chat") cChats.push(m);
    };
    wsC.on("message", onC);

    const chatA = nextMessage(wsA, m => m.type === "team_chat");
    const chatB = nextMessage(wsB, m => m.type === "team_chat");
    wsA.send(JSON.stringify({ type: "team_chat", text: "Hi\u202e\ncheck https://evil.example now!" }));
    const [mA, mB] = await Promise.all([chatA, chatB]);
    assert.equal(mA.text, "Hi check [link removed] now!");
    assert.equal(mA.filtered, true);
    assert.deepEqual(mB, mA);

    // 5. Rate limit (<700ms) drops immediate follow-up
    const aChats = [];
    const onA = raw => {
      const m = JSON.parse(raw.toString("utf8"));
      if (m.type === "team_chat") aChats.push(m);
    };
    wsA.on("message", onA);
    wsA.send(JSON.stringify({ type: "team_chat", text: "too fast" }));
    await new Promise(r => setTimeout(r, 120));
    assert.equal(aChats.length, 0);

    // 6. Duplicate 3x spam block (via sim clock directly so test stays fast)
    const t0 = Date.now() + 5_000;
    assert.equal(srv.sim.canSendTeamChat("ta", "same msg", t0).ok, true);
    assert.equal(srv.sim.canSendTeamChat("ta", "same msg", t0 + 1_000).ok, true);
    assert.equal(srv.sim.canSendTeamChat("ta", "same msg", t0 + 2_000).error, "duplicate_spam");

    await new Promise(r => setTimeout(r, 40));
    wsC.off("message", onC);
    wsA.off("message", onA);
    assert.equal(cChats.length, 0);

    // 7. A disconnects -> B promoted to leader; B leaves -> team deleted
    const promoB = nextMessage(wsB, m => m.type === "team_state" && m.team?.leaderId === "tb");
    wsA.close();
    const afterPromo = await promoB;
    assert.equal(afterPromo.team.members.length, 1);

    const leftB = nextMessage(wsB, m => m.type === "team_state" && m.team === null);
    wsB.send(JSON.stringify({ type: "team_leave" }));
    await leftB;
    assert.equal(srv.sim.teams.size, 0);
  } finally {
    try { wsA?.close(); } catch {}
    try { wsB?.close(); } catch {}
    try { wsC?.close(); } catch {}
    await srv.close();
  }
});

test("MultiplayerServer Compress-Once Shared Map Broadcast: 1 deflateRaw per map tick across N clients, legacy JSON fallback, and quiet tick silence", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    devSecret: "compress-once-secret",
    devRoomId: "cloudlands",
    tickMs: 50,
    crowdedMapPlayers: 100,
    aoiMaxPlayers: 150,
    compress: true,
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const makeTicket = (id, name) => signJoinTicket({ playerId: id, displayName: name, roomId: "cloudlands", exp }, "compress-once-secret");

  const nextDecodedMessage = (ws, predicate = () => true, timeoutMs = 4000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMessage);
      reject(new Error("Timed out waiting for decoded WebSocket message"));
    }, timeoutMs);
    function onMessage(raw, isBinary) {
      const text = isBinary ? inflateRawSync(raw).toString("utf8") : raw.toString("utf8");
      const msg = JSON.parse(text);
      if (predicate(msg, isBinary, raw.length)) {
        clearTimeout(timer);
        ws.off("message", onMessage);
        resolve({ msg, isBinary, wireBytes: raw.length, jsonBytes: Buffer.byteLength(text, "utf8") });
      }
    }
    ws.on("message", onMessage);
  });

  const sockets = [];
  try {
    // 3 clients advertise deflate-raw; 1 legacy client omits compression
    for (let i = 0; i < 4; i += 1) {
      const ws = await connectWs(wsEndpoint, ["lambda-microvms"]);
      sockets.push(ws);
      const wP = nextDecodedMessage(ws, m => m.type === "welcome");
      const hello = {
        type: "hello",
        joinTicket: makeTicket(`co-${i}`, `Hero${i}`),
        mapId: "village",
        x: i * 8,
        z: 20,
      };
      if (i < 3) hello.compression = ["deflate-raw"];
      ws.send(JSON.stringify(hello));
      const { msg: wMsg, isBinary, wireBytes, jsonBytes } = await wP;
      assert.equal(wMsg.type, "welcome");
      if (i < 3) {
        assert.equal(isBinary, true, "expected welcome to arrive as compressed binary deflate-raw");
        assert.ok(wireBytes < jsonBytes, `expected compressed welcome (${wireBytes}B) < raw JSON (${jsonBytes}B)`);
      } else {
        assert.equal(isBinary, false, "expected legacy client without compression to receive plain JSON text");
      }
    }

    // Let initial join delta settle
    await new Promise(r => setTimeout(r, 150));

    // Move all 4 players in the same tick so the shared delta exceeds COMPRESS_MIN_BYTES (256B)
    const opsBefore = srv.getState().compressOps;
    const snapsP = sockets.map(ws =>
      nextDecodedMessage(ws, m => m.type === "snapshot" && m.delta === true && m.players.some(p => p.id === "co-0" && p.x === 42)),
    );
    sockets[0].send(JSON.stringify({ type: "state", mapId: "village", x: 42, z: 24, yaw: 1.1, state: "run" }));
    sockets[1].send(JSON.stringify({ type: "state", mapId: "village", x: 52, z: 24, yaw: 1.2, state: "run" }));
    sockets[2].send(JSON.stringify({ type: "state", mapId: "village", x: 62, z: 24, yaw: 1.3, state: "run" }));
    sockets[3].send(JSON.stringify({ type: "state", mapId: "village", x: 72, z: 24, yaw: 1.4, state: "run" }));

    const snaps = await Promise.all(snapsP);
    const opsDelta = srv.getState().compressOps - opsBefore;

    // 3 compressed clients MUST share ONE deflateRawSync per tick (never 3x per tick)!
    assert.ok(opsDelta >= 1 && opsDelta <= 2, `expected 1 shared compress op (not 3 per client), got ${opsDelta}`);
    for (let i = 0; i < 3; i += 1) {
      assert.equal(snaps[i].isBinary, true, `compressed client ${i} should receive binary deflate-raw snapshot`);
      assert.ok(snaps[i].wireBytes < snaps[i].jsonBytes);
    }
    assert.equal(snaps[3].isBinary, false, "legacy client should still receive plain text JSON snapshot");

    // Quiet ticks: 0 snapshot frames and 0 compressOps
    await new Promise(r => setTimeout(r, 100));
    const quietOpsBefore = srv.getState().compressOps;
    let quietFrames = 0;
    const onQuiet = (raw, isBinary) => {
      const m = JSON.parse(isBinary ? inflateRawSync(raw).toString("utf8") : raw.toString("utf8"));
      if (m.type === "snapshot") quietFrames += 1;
    };
    sockets[0].on("message", onQuiet);
    await new Promise(r => setTimeout(r, 220));
    sockets[0].off("message", onQuiet);
    assert.equal(quietFrames, 0);
    assert.equal(srv.getState().compressOps, quietOpsBefore);
  } finally {
    for (const ws of sockets) {
      try { ws.close(); } catch {}
    }
    await srv.close();
  }
});

test("CoopWorldSim defers destroyed structure recovery while any player occupies its footprint", () => {
  const sim = new CoopWorldSim();
  sim.addPlayer({ playerId: "p1", displayName: "A", mapId: "village" });
  sim.addPlayer({ playerId: "p2", displayName: "B", mapId: "village" });
  assert.deepEqual(sim.markDestroyed("village", ["b:0", "fountain"]), ["b:0", "fountain"]);
  sim.players.get("p2").x = -27;
  sim.players.get("p2").z = -25; // standing inside destroyed b:0 (-27, -25)

  // Advance 25s (past 20s recovery): fountain (unoccupied) recovers, b:0 (p2 inside!) stays destroyed
  for (let i = 0; i < 50; i++) sim.step(0.5);
  assert.deepEqual(sim.getDestroyedIds("village"), ["b:0"]);
  assert.equal(sim.canWalk("village", -27, -25), true);
  assert.equal(sim.canWalk("village", 0, -7), false);

  // Once p2 walks clear, b:0 recovers cleanly on the next tick
  sim.players.get("p2").x = 0;
  sim.players.get("p2").z = 20;
  sim.step(0.1);
  assert.deepEqual(sim.getDestroyedIds("village"), []);
  assert.equal(sim.canWalk("village", -27, -25), false);
});

test("CoopWorldSim 3D monsters climb vil-forest-ramp (0->4.0), jump ledge (4.0->6.5), obey 3D combat range, and fall off ledge on knockback", () => {
  let seed = 42;
  const detRandom = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const sim = new CoopWorldSim({ random: detRandom });
  sim.addPlayer({ playerId: "climber", displayName: "Climber", mapId: "village", nowMs: 1000 });
  const m0 = sim.maps.get("village")[0];
  assert.equal(m0.y, 0);
  assert.equal(m0.grounded, true);

  // 0. Tall wall (dy > 5.5): monster on ground facing vil-forest-step (y=6.5) latches ramp steer toward vil-forest-ramp
  m0.x = -98.5;
  m0.y = 0;
  m0.z = -78;
  m0.grounded = true;
  sim.updatePlayerState("climber", { x: -102, y: 6.5, z: -78, hp: 100, maxHp: 100 }, 1050);
  sim.step(0.1, 1080);
  assert.equal(m0._rampSteer?.rampId, "vil-forest-ramp");
  assert.equal(m0.y, 0, "tall wall (>5.5u) must block direct climb/jump and steer toward ramp");

  // 1. Ramp climb: place monster at east foot of vil-forest-ramp (-72, -78, y=0) and player on vil-forest-deck (-89, -78, y=4.0)
  m0.x = -72;
  m0.y = 0;
  m0.z = -78;
  m0.vy = 0;
  m0.grounded = true;
  m0._rampSteer = null;
  sim.updatePlayerState("climber", { x: -89, y: 4.0, z: -78, hp: 100, maxHp: 100 }, 1100);

  let climbedRampMid = false;
  for (let i = 0; i < 35; i += 1) {
    sim.step(0.1, 1200 + i * 100);
    if (m0.y > 0.5 && m0.y < 3.5 && m0.grounded) climbedRampMid = true;
    if (m0.y >= 3.95 && m0.grounded) break;
  }
  assert.equal(climbedRampMid, true, "expected monster to smoothly climb vil-forest-ramp while grounded");
  assert.ok(m0.y >= 3.95 && m0.y <= 4.05, `expected monster to reach deck y=4.0, got ${m0.y}`);
  assert.equal(m0.grounded, true);

  // 2. Ledge/gap jump: player moves onto vil-forest-step (-102, -78, y=6.5) -> monster jumps from deck (y=4.0) onto step (y=6.5)
  m0.windupRemaining = 0;
  m0.cooldownRemaining = 0;
  sim.updatePlayerState("climber", { x: -102, y: 6.5, z: -78, hp: 100, maxHp: 100 }, 5000);
  let sawAirborneJump = false;
  for (let i = 0; i < 40; i += 1) {
    sim.step(0.1, 5100 + i * 100);
    if (!m0.grounded && m0.y > 4.2) sawAirborneJump = true;
    if (m0.grounded && m0.y >= 6.45) break;
  }
  assert.equal(sawAirborneJump, true, "expected monster to become airborne when jumping 4.0 -> 6.5 ledge");
  assert.ok(m0.y >= 6.45 && m0.y <= 6.55, `expected monster to land on vil-forest-step y=6.5, got ${m0.y}`);
  assert.equal(m0.grounded, true);

  // 3. 3D melee hit range check: |dy| > 5.0 rejects melee, allows magic; |dy| <= 5.0 allows melee
  m0.x = -102;
  m0.y = 6.5;
  m0.z = -78;
  m0.hp = m0.maxHp;
  sim.updatePlayerState("climber", { x: -102, y: 0, z: -78, hp: 100, maxHp: 100 }, 10000);
  const meleeTooFarY = sim.applyMonsterHit("climber", { monsterId: 0, damage: 20, kind: "melee" }, 10100);
  assert.equal(meleeTooFarY.ok, false);
  assert.equal(meleeTooFarY.reason, "OUT_OF_RANGE");

  const magicHighY = sim.applyMonsterHit("climber", { monsterId: 0, damage: 10, kind: "magic" }, 10200);
  assert.equal(magicHighY.ok, true);
  assert.equal(magicHighY.damagedEvent.y, 6.5);

  // Melee monster_attack also gated by |dy| <= 5.0 (should NOT hit player 6.5u below)
  m0.windupRemaining = 0.05;
  m0.targetPlayerId = "climber";
  m0.aim = { x: -102, y: 0, z: -78 };
  const blockedAtk = sim.step(0.1, 10300);
  assert.equal(blockedAtk.attacks.length, 0, "melee monster_attack must not hit when |dy| > 5.0");

  // Move player onto vil-forest-deck (y=4.0) -> |dy| = 2.5 <= 5.0 -> melee hit succeeds
  sim.updatePlayerState("climber", { x: -100, y: 4.0, z: -78, hp: 100, maxHp: 100 }, 10400);
  const meleeOk = sim.applyMonsterHit("climber", { monsterId: 0, damage: 10, kind: "melee" }, 10500);
  assert.equal(meleeOk.ok, true);

  // 4. Knockback off ledge (4.0 -> 0): push monster off north edge of vil-forest-deck (z = -73)
  m0.x = -89;
  m0.y = 4.0;
  m0.z = -74;
  m0.vy = 0;
  m0.grounded = true;
  m0.hp = 60;
  sim.updatePlayerState("climber", { x: -89, y: 4.0, z: -78, hp: 100, maxHp: 100 }, 11000);
  const kbHit = sim.applyMonsterHit(
    "climber",
    { monsterId: 0, damage: 10, kind: "melee", push: 6, fromX: -89, fromY: 4.0, fromZ: -78 },
    11100,
  );
  assert.equal(kbHit.ok, true);
  assert.ok(m0.z > -73, `expected monster pushed past deck north edge z=-73, got z=${m0.z}`);
  assert.equal(m0.grounded, false, "monster pushed off ledge must become airborne");
  assert.equal(m0.y, 4.0, "monster keeps elevated y on knockback tick and falls via gravity");
  assert.equal(kbHit.damagedEvent.y, 4);

  const hpBeforeFall = m0.hp;
  // Move player away so monster falls purely under gravity with NO fall damage
  sim.updatePlayerState("climber", { x: 0, y: 0, z: 20, hp: 100, maxHp: 100 }, 11200);
  let sawMidFall = false;
  for (let i = 0; i < 15; i += 1) {
    sim.step(0.1, 11300 + i * 100);
    if (m0.y > 0 && m0.y < 4.0) sawMidFall = true;
    if (m0.grounded && m0.y === 0) break;
  }
  assert.equal(sawMidFall, true, "expected monster to fall smoothly over multiple ticks");
  assert.equal(m0.y, 0);
  assert.equal(m0.grounded, true);
  assert.equal(m0.hp, hpBeforeFall, "falling off ledge must deal zero fall damage");

  // 5. Serialized compact/full snapshots & kill/respawn/attack events all emit y
  const snapFull = sim.getMapSnapshot("village", 13000, { compact: false });
  const snapCompact = sim.getMapSnapshot("village", 13000, { compact: true });
  assert.equal(snapFull.players[0].y, 0);
  assert.equal(snapCompact.players[0].y, 0);
  assert.equal(snapFull.monsters[0].y, 0);
  assert.equal(snapCompact.monsters[0].y, 0);

  // Place monster & player on vil-forest-deck (y=4.0), verify melee attack origin/aim y and kill event y
  m0.x = -89;
  m0.y = 4.0;
  m0.z = -78;
  m0.grounded = true;
  m0.cooldownRemaining = 0;
  m0.windupRemaining = 0;
  sim.updatePlayerState("climber", { x: -89, y: 4.0, z: -75, hp: 100, maxHp: 100 }, 14000);
  sim.step(0.1, 14100); // starts windup
  let elevAttack = null;
  for (let i = 0; i < 12; i += 1) {
    const out = sim.step(0.1, 14200 + i * 100);
    if (out.attacks.length) {
      elevAttack = out.attacks[0];
      break;
    }
  }
  assert.ok(elevAttack, "expected elevated melee monster_attack");
  assert.equal(elevAttack.origin.y, 4);
  assert.equal(elevAttack.aim.y, 4);

  const killHit = sim.applyMonsterHit("climber", { monsterId: 0, damage: 200, kind: "melee" }, 16000);
  assert.equal(killHit.ok, true);
  assert.equal(killHit.killedEvent.y, 4);
  let respawnEvt = null;
  for (let i = 0; i < 40; i += 1) {
    const out = sim.step(0.5, 16500 + i * 500);
    if (out.respawns.some(r => r.monsterId === 0)) {
      respawnEvt = out.respawns.find(r => r.monsterId === 0);
      break;
    }
  }
  assert.ok(respawnEvt);
  assert.equal(typeof respawnEvt.y, "number");
});

test("MultiplayerServer propagates y across hello, compact delta snapshots (including y->0), magic origin, spawnPosition, and AFK vertical checks", async () => {
  const srv = createMultiplayerServer({
    port: 0,
    hooksPort: 0,
    tickMs: 40,
    keepaliveMs: 40,
    afkTimeoutMs: 180,
    devSecret: "vert-secret",
    devRoomId: "cloudlands",
  });
  const info = await srv.start();
  const wsEndpoint = `ws://127.0.0.1:${info.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const t1 = signJoinTicket({ playerId: "v1", displayName: "VertOne", roomId: "cloudlands", exp }, "vert-secret");
  const t2 = signJoinTicket({ playerId: "v2", displayName: "VertTwo", roomId: "cloudlands", exp }, "vert-secret");

  let ws1;
  let ws2;
  try {
    ws1 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w1P = nextMessage(ws1, m => m.type === "welcome");
    ws1.send(JSON.stringify({ type: "hello", joinTicket: t1, mapId: "village", x: 24, y: 3.5, z: -6 }));
    const w1 = await w1P;
    assert.equal(w1.players.find(p => p.id === "v1").y, 3.5);

    // Second player joins at identical x/z -> spawnAdjusted includes spawnPosition.y
    ws2 = await connectWs(wsEndpoint, ["lambda-microvms"]);
    const w2P = nextMessage(ws2, m => m.type === "welcome");
    ws2.send(JSON.stringify({ type: "hello", joinTicket: t2, mapId: "village", x: 24, y: 3.5, z: -6 }));
    const w2 = await w2P;
    assert.equal(w2.spawnAdjusted, true);
    assert.equal(typeof w2.spawnPosition.y, "number");

    // Vertical climb state delta broadcasts y = 6.0 then explicit y = 0 in compact snapshots
    const upSnapP = nextMessage(ws2, m => m.type === "snapshot" && m.players.some(p => p.id === "v1" && p.y === 6));
    ws1.send(JSON.stringify({ type: "state", mapId: "village", y: 6.0 }));
    const upSnap = await upSnapP;
    assert.equal(upSnap.players.find(p => p.id === "v1").y, 6);

    const downSnapP = nextMessage(ws2, m => m.type === "snapshot" && m.players.some(p => p.id === "v1" && p.y === 0));
    ws1.send(JSON.stringify({ type: "state", mapId: "village", y: 0 }));
    const downSnap = await downSnapP;
    assert.equal(downSnap.players.find(p => p.id === "v1").y, 0);

    // Magic broadcast preserves origin.y
    const magicP = nextMessage(ws2, m => m.type === "player_magic" && m.playerId === "v1");
    ws1.send(JSON.stringify({ type: "magic", spells: ["lightning"], x: 24, y: 6.0, z: 5, yaw: 0.4, level: 2 }));
    const magicEvt = await magicP;
    assert.equal(magicEvt.origin.y, 6);

    // Pure vertical movement (jumping in place) prevents 4408 AFK disconnect!
    let v1Closed = false;
    ws1.once("close", () => { v1Closed = true; });
    let toggle = false;
    const jumper = setInterval(() => {
      toggle = !toggle;
      if (ws1.readyState === WebSocket.OPEN) {
        ws1.send(JSON.stringify({ type: "state", mapId: "village", y: toggle ? 2.5 : 0 }));
      }
    }, 50);
    try {
      await new Promise(r => setTimeout(r, 260));
      assert.equal(v1Closed, false, "vertical movement must reset AFK timer and prevent 4408 close");
    } finally {
      clearInterval(jumper);
    }

    ws1.close();
    ws2.close();
  } finally {
    await srv.close();
  }
});
