#!/usr/bin/env node
/**
 * Multi-Level Load Test Runner for AWS Warrior Co-op Multiplayer MicroVM.
 *
 * Modes:
 *   --mode=local   Level 1: Isolated local MultiplayerServer + 50 bots (+1 overflow -> 4429)
 *                  across crowded village and 4-map split scenarios ($0).
 *   --mode=live    Level 2: Live AWS MicroVM direct TLS wss:// stress driver.
 *                  Reads JSON join payloads from stdin (never prints secrets).
 *   --mode=hybrid  Level 3: Real Headless Chrome (Three.js game-v2.html) + 0/15/30/49 live
 *                  Node.js bots in village to measure client FPS, frame times, and JS heap.
 */
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fork, spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { WebSocket } from "ws";
import { signJoinTicket } from "./auth.mjs";
import { createMultiplayerServer } from "./server.mjs";

const __dirname = resolve(fileURLToPath(new URL(".", import.meta.url)));
const repoRoot = resolve(__dirname, "../..");
const webGameRoot = resolve(repoRoot, "web-game");

const HEROES = ["daodun", "shiba", "husky", "fox", "robot", "knight"];
const WEAPONS = ["Sword", "Axe", "Claymore", "Spear", "Scythe", "Hammer_Double"];
const SHIELDS = ["Shield_Heater", "Shield_Round", "Shield_Kite", "Shield_Tower"];
const MAPS = ["village", "mountains", "desert", "dungeon"];
const SPELL_KEYS = ["lightning", "ice", "fire", "susanoo", "domain"];

function parseArgs(argv) {
  const opts = {
    mode: "local",
    bots: 50,
    durationSec: 20,
    stateHz: 10,
    activeFraction: 1.0,
    compress: true,
  };
  for (const arg of argv) {
    if (arg.startsWith("--mode=")) opts.mode = arg.slice(7);
    else if (arg.startsWith("--bots=")) opts.bots = Math.max(1, Number(arg.slice(7)) || 50);
    else if (arg.startsWith("--duration=")) opts.durationSec = Math.max(5, Number(arg.slice(11)) || 20);
    else if (arg.startsWith("--hz=")) opts.stateHz = Math.max(1, Math.min(20, Number(arg.slice(5)) || 10));
    else if (arg.startsWith("--active-fraction=")) {
      const f = Number(arg.slice(18));
      if (Number.isFinite(f)) opts.activeFraction = Math.max(0, Math.min(1, f));
    }
    else if (arg === "--no-compress") opts.compress = false;
  }
  return opts;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarizeSeries(values) {
  if (!values.length) return { count: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    count: values.length,
    avg: Number((sum / values.length).toFixed(2)),
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    p99: percentile(values, 99),
    max: Number(Math.max(...values).toFixed(2)),
  };
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function openBotSocket(cfg, initialMapId, botIndex, { compress = true } = {}) {
  return new Promise((resolveBot, rejectBot) => {
    const startMs = performance.now();
    const ws = cfg.protocols?.length
      ? new WebSocket(cfg.wsUrl, cfg.protocols, { perMessageDeflate: false })
      : new WebSocket(cfg.wsUrl, { perMessageDeflate: false });

    const bot = {
      index: botIndex,
      playerId: cfg.playerId,
      ws,
      mapId: initialMapId,
      hero: HEROES[botIndex % HEROES.length],
      weapon: WEAPONS[botIndex % WEAPONS.length],
      shield: SHIELDS[botIndex % SHIELDS.length],
      x: (botIndex % 10) * 3 - 15,
      z: Math.floor(botIndex / 10) * 3 + 12,
      yaw: 0,
      connectedMs: 0,
      welcomeMs: 0,
      monsters: [],
      monstersMap: new Map(),
      lastSnapshotAt: 0,
      snapshotGapsMs: [],
      snapshotBytes: [],
      snapshotDecompressedBytes: [],
      totalRxBytes: 0,
      totalDecompressedRxBytes: 0,
      totalRxMessages: 0,
      binaryRxFrames: 0,
      textRxFrames: 0,
      totalTxMessages: 0,
      wireBytesReadBase: 0,
      wireBytesWrittenBase: 0,
      rttSamplesMs: [],
      pendingPingAt: 0,
      closedCode: null,
      closedReason: "",
      unexpectedClose: false,
      closingIntentionally: false,
      killsObserved: 0,
      magicObserved: 0,
    };

    const timer = setTimeout(() => {
      try { ws.terminate(); } catch {}
      rejectBot(new Error(`Bot ${botIndex} timed out waiting for welcome`));
    }, 20_000);

    let welcomed = false;

    ws.once("open", () => {
      bot.connectedMs = performance.now() - startMs;
      const hello = {
        type: "hello",
        joinTicket: cfg.joinTicket,
        mapId: initialMapId,
        hero: bot.hero,
        weapon: bot.weapon,
        shield: bot.shield,
        x: bot.x,
        z: bot.z,
      };
      if (compress) {
        hello.compression = ["deflate-raw"];
      }
      ws.send(JSON.stringify(hello));
      bot.totalTxMessages += 1;
    });

    ws.on("message", (raw, isBinary) => {
      const wireFrameLen = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw), "utf8");
      bot.totalRxBytes += wireFrameLen;
      bot.totalRxMessages += 1;
      let text;
      let decompressedLen = wireFrameLen;
      try {
        if (isBinary) {
          bot.binaryRxFrames += 1;
          const inflated = inflateRawSync(raw);
          decompressedLen = inflated.length;
          text = inflated.toString("utf8");
        } else {
          bot.textRxFrames += 1;
          text = raw.toString("utf8");
        }
      } catch {
        return;
      }
      bot.totalDecompressedRxBytes += decompressedLen;
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      const now = performance.now();
      if (msg.type === "welcome") {
        bot.welcomeMs = now - startMs;
        bot.monstersMap.clear();
        for (const m of Array.isArray(msg.monsters) ? msg.monsters : []) {
          if (m && m.id !== undefined) bot.monstersMap.set(m.id, m);
        }
        bot.monsters = [...bot.monstersMap.values()];
        if (msg.spawnPosition && typeof msg.spawnPosition === "object") {
          if (Array.isArray(msg.spawnPosition) && msg.spawnPosition.length >= 2) {
            bot.x = Number(msg.spawnPosition[0]) || bot.x;
            bot.z = Number(msg.spawnPosition[1]) || bot.z;
          } else {
            if (Number.isFinite(Number(msg.spawnPosition.x))) bot.x = Number(msg.spawnPosition.x);
            if (Number.isFinite(Number(msg.spawnPosition.z))) bot.z = Number(msg.spawnPosition.z);
          }
        }
        welcomed = true;
        clearTimeout(timer);
        resolveBot(bot);
        return;
      }
      if (msg.type === "map_sync") {
        bot.mapId = msg.mapId || bot.mapId;
        bot.monstersMap.clear();
        for (const m of Array.isArray(msg.monsters) ? msg.monsters : []) {
          if (m && m.id !== undefined) bot.monstersMap.set(m.id, m);
        }
        bot.monsters = [...bot.monstersMap.values()];
        return;
      }
      if (msg.type === "snapshot") {
        if (bot.lastSnapshotAt > 0) {
          bot.snapshotGapsMs.push(now - bot.lastSnapshotAt);
        }
        bot.lastSnapshotAt = now;
        bot.snapshotBytes.push(wireFrameLen);
        bot.snapshotDecompressedBytes.push(decompressedLen);
        if (Array.isArray(msg.monsters)) {
          if (msg.delta === true) {
            for (const m of msg.monsters) {
              if (m && m.id !== undefined) {
                bot.monstersMap.set(m.id, { ...(bot.monstersMap.get(m.id) || {}), ...m });
              }
            }
          } else {
            bot.monstersMap.clear();
            for (const m of msg.monsters) {
              if (m && m.id !== undefined) bot.monstersMap.set(m.id, m);
            }
          }
          bot.monsters = [...bot.monstersMap.values()];
        }
        return;
      }
      if (msg.type === "pong" && bot.pendingPingAt > 0) {
        bot.rttSamplesMs.push(now - bot.pendingPingAt);
        bot.pendingPingAt = 0;
        return;
      }
      if (msg.type === "monster_killed") {
        bot.killsObserved += 1;
      } else if (msg.type === "player_magic") {
        bot.magicObserved += 1;
      }
    });

    ws.on("close", (code, reasonBuf) => {
      bot.closedCode = code;
      bot.closedReason = reasonBuf ? reasonBuf.toString("utf8") : "";
      if (!welcomed) {
        clearTimeout(timer);
        resolveBot(bot); // Caller checks closedCode (e.g. 4429 Room full)
      } else if (!bot.closingIntentionally) {
        bot.unexpectedClose = true;
      }
    });

    ws.on("error", err => {
      if (!welcomed) {
        clearTimeout(timer);
        rejectBot(err);
      }
    });
  });
}

function resetBotMetrics(bots) {
  for (const b of bots) {
    b.lastSnapshotAt = 0;
    b.snapshotGapsMs = [];
    b.snapshotBytes = [];
    b.snapshotDecompressedBytes = [];
    b.totalRxBytes = 0;
    b.totalDecompressedRxBytes = 0;
    b.totalRxMessages = 0;
    b.binaryRxFrames = 0;
    b.textRxFrames = 0;
    b.totalTxMessages = 0;
    b.wireBytesReadBase = b.ws?._socket?.bytesRead || 0;
    b.wireBytesWrittenBase = b.ws?._socket?.bytesWritten || 0;
    b.rttSamplesMs = [];
    b.pendingPingAt = 0;
    b.killsObserved = 0;
    b.magicObserved = 0;
  }
}

async function runBotPhase(bots, { durationSec, stateHz, mapMode, activeFraction = 1.0 }) {
  // Position bots into requested map layout
  for (let i = 0; i < bots.length; i++) {
    const targetMap = mapMode === "split" ? MAPS[i % MAPS.length] : "village";
    if (bots[i].mapId !== targetMap && bots[i].ws.readyState === WebSocket.OPEN) {
      bots[i].mapId = targetMap;
      bots[i].ws.send(JSON.stringify({
        type: "map_change",
        mapId: targetMap,
        x: (i % 8) * 4 - 14,
        z: Math.floor(i / 8) * 4 + 16,
      }));
    }
  }
  await sleep(600);
  resetBotMetrics(bots);

  const activeCount = activeFraction <= 0 ? 0 : Math.min(bots.length, Math.max(1, Math.round(bots.length * activeFraction)));
  const phaseStartMs = performance.now();
  const stateIntervalMs = Math.round(1000 / stateHz);
  let step = 0;

  const stateTimer = setInterval(() => {
    step += 1;
    const angle = step * 0.25;
    for (let i = 0; i < activeCount; i++) {
      const b = bots[i];
      if (b.ws.readyState !== WebSocket.OPEN) continue;
      const radius = 12 + (i % 6) * 2.5;
      const theta = angle + i * 0.4;
      b.x = Number((Math.cos(theta) * radius).toFixed(2));
      b.z = Number((22 + Math.sin(theta) * radius).toFixed(2));
      b.yaw = Number((theta + Math.PI / 2).toFixed(2));

      const stateName = step % 15 === i % 15 ? "attack" : (step % 23 === i % 23 ? "block" : "run");
      // Realistic client-side inbound delta (matching web-game/v2/multiplayer-client.js):
      // send only changed fields; include weapon/shield only when swapped.
      const statePayload = {
        type: "state",
        mapId: b.mapId,
        x: b.x,
        z: b.z,
        yaw: b.yaw,
        state: stateName,
      };
      if (step % 40 === i % 40) {
        b.weapon = WEAPONS[(i + step) % WEAPONS.length];
        b.shield = SHIELDS[(i + step) % SHIELDS.length];
        statePayload.weapon = b.weapon;
        statePayload.shield = b.shield;
      }
      b.ws.send(JSON.stringify(statePayload));
      b.totalTxMessages += 1;

      // Staggered Cloud Arts & monster hits (~1 spell / 10s per active bot, stays well below rate limit)
      if (step % 100 === i % 100) {
        b.ws.send(JSON.stringify({
          type: "magic",
          mapId: b.mapId,
          spells: [SPELL_KEYS[(i + step) % SPELL_KEYS.length]],
          x: b.x,
          z: b.z,
          yaw: b.yaw,
        }));
        b.totalTxMessages += 1;
      }
      if (step % 18 === i % 18 && b.monsters.length > 0) {
        const alive = b.monsters.find(m => m && m.alive);
        if (alive) {
          b.ws.send(JSON.stringify({
            type: "monster_hit",
            mapId: b.mapId,
            monsterId: alive.id,
            damage: 28,
            kind: "melee",
          }));
          b.totalTxMessages += 1;
        }
      }
    }
  }, stateIntervalMs);

  const pingTimer = setInterval(() => {
    const now = performance.now();
    for (const b of bots) {
      if (b.ws.readyState !== WebSocket.OPEN || b.pendingPingAt > 0) continue;
      b.pendingPingAt = now;
      b.ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
      b.totalTxMessages += 1;
    }
  }, 1000);

  await sleep(durationSec * 1000);
  clearInterval(stateTimer);
  clearInterval(pingTimer);
  await sleep(300);

  const actualSec = Math.max(0.1, (performance.now() - phaseStartMs) / 1000);
  const allGaps = [];
  const allSnapBytes = [];
  const allSnapDecompressedBytes = [];
  const allRtt = [];
  let totalRxBytes = 0;
  let totalDecompressedRxBytes = 0;
  let totalTcpWireReadBytes = 0;
  let totalTcpWireWrittenBytes = 0;
  let totalRxMsgs = 0;
  let totalBinaryFrames = 0;
  let totalTextFrames = 0;
  let totalTxMsgs = 0;
  let unexpectedCloses = 0;
  let openSockets = 0;
  let totalKillsObserved = 0;
  let totalMagicObserved = 0;

  for (const b of bots) {
    if (b.ws.readyState === WebSocket.OPEN) openSockets += 1;
    if (b.unexpectedClose) unexpectedCloses += 1;
    totalRxBytes += b.totalRxBytes;
    totalDecompressedRxBytes += b.totalDecompressedRxBytes;
    totalTcpWireReadBytes += Math.max(0, (b.ws?._socket?.bytesRead || 0) - b.wireBytesReadBase);
    totalTcpWireWrittenBytes += Math.max(0, (b.ws?._socket?.bytesWritten || 0) - b.wireBytesWrittenBase);
    totalRxMsgs += b.totalRxMessages;
    totalBinaryFrames += b.binaryRxFrames;
    totalTextFrames += b.textRxFrames;
    totalTxMsgs += b.totalTxMessages;
    totalKillsObserved += b.killsObserved;
    totalMagicObserved += b.magicObserved;
    for (const g of b.snapshotGapsMs) allGaps.push(g);
    for (const sb of b.snapshotBytes) allSnapBytes.push(sb);
    for (const sdb of b.snapshotDecompressedBytes) allSnapDecompressedBytes.push(sdb);
    for (const r of b.rttSamplesMs) allRtt.push(r);
  }

  const avgSnapGap = allGaps.length ? allGaps.reduce((a, b) => a + b, 0) / allGaps.length : 0;
  const effectiveHz = avgSnapGap > 0 ? Number((1000 / avgSnapGap).toFixed(2)) : 0;
  const egressKBps = Number((totalRxBytes / 1024 / actualSec).toFixed(1));
  const egressGBPerHour = Number(((totalRxBytes / actualSec) * 3600 / (1024 ** 3)).toFixed(2));
  const decompressedEgressKBps = Number((totalDecompressedRxBytes / 1024 / actualSec).toFixed(1));
  const decompressedEgressGBPerHour = Number(((totalDecompressedRxBytes / actualSec) * 3600 / (1024 ** 3)).toFixed(2));
  const tcpWireEgressKBps = Number((totalTcpWireReadBytes / 1024 / actualSec).toFixed(1));
  const tcpWireEgressGBPerHour = Number(((totalTcpWireReadBytes / actualSec) * 3600 / (1024 ** 3)).toFixed(2));
  const tcpWireIngressKBps = Number((totalTcpWireWrittenBytes / 1024 / actualSec).toFixed(1));
  const compressionRatio = totalRxBytes > 0 ? Number((totalDecompressedRxBytes / totalRxBytes).toFixed(2)) : 1;

  return {
    mapMode,
    botCount: bots.length,
    activeBots: activeCount,
    activeFraction,
    openSockets,
    unexpectedCloses,
    durationSec: Number(actualSec.toFixed(1)),
    effectiveSnapshotHz: effectiveHz,
    snapshotGapMs: summarizeSeries(allGaps),
    snapshotWireBytes: summarizeSeries(allSnapBytes),
    snapshotDecompressedBytes: summarizeSeries(allSnapDecompressedBytes),
    pingRttMs: summarizeSeries(allRtt),
    totalTxMessages: totalTxMsgs,
    totalRxMessages: totalRxMsgs,
    binaryRxFrames: totalBinaryFrames,
    textRxFrames: totalTextFrames,
    serverEgressKBps: egressKBps,
    projectedEgressGBPerHour: egressGBPerHour,
    decompressedEgressKBps,
    projectedDecompressedGBPerHour: decompressedEgressGBPerHour,
    tcpWireEgressKBps,
    projectedTcpWireEgressGBPerHour: tcpWireEgressGBPerHour,
    tcpWireIngressKBps,
    compressionRatio,
    killsObserved: totalKillsObserved,
    magicBroadcastsObserved: totalMagicObserved,
  };
}

async function closeBots(bots) {
  for (const b of bots) {
    b.closingIntentionally = true;
    try { b.ws.close(1000, "load test complete"); } catch {}
  }
  await sleep(300);
}

async function runLevel1Local(opts) {
  const devSecret = "local-load-test-secret-0123456789";
  const workerPath = resolve(__dirname, "load-test-worker.mjs");
  const child = fork(workerPath, [], {
    env: {
      ...process.env,
      MP_DEV_SECRET: devSecret,
      MP_DEV_ROOM_ID: "cloudlands",
      MP_TICK_MS: "100",
      MP_WS_COMPRESS: opts.compress ? "true" : "false",
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });

  const rpc = (payload) => new Promise((resolveRpc, rejectRpc) => {
    const id = Math.random().toString(36).slice(2);
    const onMsg = (msg) => {
      if (msg && msg.id === id) {
        child.off("message", onMsg);
        resolveRpc(msg);
      }
    };
    child.on("message", onMsg);
    child.send({ ...payload, id });
    setTimeout(() => {
      child.off("message", onMsg);
      rejectRpc(new Error(`Worker RPC timeout for ${payload.type}`));
    }, 10_000);
  });

  const readyMsg = await new Promise((resolveReady, rejectReady) => {
    child.once("message", m => (m?.type === "ready" ? resolveReady(m) : rejectReady(new Error("Bad ready"))));
    child.once("error", rejectReady);
  });

  const wsUrl = `ws://127.0.0.1:${readyMsg.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const makeCfg = (i) => {
    const playerId = `bot${String(i).padStart(4, "0")}00001`;
    return {
      wsUrl,
      protocols: [],
      playerId,
      joinTicket: signJoinTicket({ playerId, displayName: `Bot${String(i).padStart(2, "0")}`, roomId: "cloudlands", exp }, devSecret),
    };
  };

  try {
    // Connect N bots concurrently
    const connectStart = performance.now();
    const bots = await Promise.all(
      Array.from({ length: opts.bots }, (_, i) => openBotSocket(makeCfg(i + 1), "village", i, { compress: opts.compress })),
    );
    const connectAllMs = Number((performance.now() - connectStart).toFixed(1));
    const connectedCount = bots.filter(b => b.ws.readyState === WebSocket.OPEN).length;

    // Verify (N+1)st overflow rejection (4429 Room full) when testing at room cap (default 150)
    let overflowResult = null;
    if (opts.bots >= 150) {
      const overflowBot = await openBotSocket(makeCfg(opts.bots + 1), "village", opts.bots, { compress: opts.compress });
      overflowResult = {
        closedCode: overflowBot.closedCode,
        closedReason: overflowBot.closedReason,
        rejectedAsExpected: overflowBot.closedCode === 4429,
      };
    }

    // Phase 1A: All N on Village (worst-case broadcast fan-out)
    await rpc({ type: "reset" });
    const crowdedMetrics = await runBotPhase(bots, {
      durationSec: opts.durationSec,
      stateHz: opts.stateHz,
      mapMode: "village",
      activeFraction: opts.activeFraction,
    });
    const crowdedServer = (await rpc({ type: "stats", reset: true })).stats;

    // Phase 1B: N split evenly across 4 realms
    const splitMetrics = await runBotPhase(bots, {
      durationSec: opts.durationSec,
      stateHz: opts.stateHz,
      mapMode: "split",
      activeFraction: opts.activeFraction,
    });
    const splitServer = (await rpc({ type: "stats", reset: false })).stats;

    await closeBots(bots);
    await rpc({ type: "stop" });

    console.log(JSON.stringify({
      level: 1,
      mode: "local",
      compress: opts.compress,
      activeFraction: opts.activeFraction,
      botsRequested: opts.bots,
      botsConnected: connectedCount,
      connectAllMs,
      welcomeLatencyMs: summarizeSeries(bots.map(b => b.welcomeMs)),
      overflowCheck51st: overflowResult,
      crowdedVillage: { client: crowdedMetrics, server: crowdedServer },
      fourMapSplit: { client: splitMetrics, server: splitServer },
    }, null, 2));
  } catch (err) {
    try { child.kill("SIGKILL"); } catch {}
    throw err;
  }
}

async function runLevel2Live(opts) {
  const inputRaw = readFileSync(0, "utf8");
  const cfg = JSON.parse(inputRaw);
  const joins = cfg.joins || [];
  const overflowJoin = cfg.overflowJoin || null;

  const connectStart = performance.now();
  // Connect in 2 waves of 25 staggered by 250ms to measure fast ramp without local ephemeral port burst issues
  const bots = [];
  for (let offset = 0; offset < joins.length; offset += 25) {
    const slice = joins.slice(offset, offset + 25);
    const wave = await Promise.all(slice.map((j, idx) => openBotSocket(j, "village", offset + idx, { compress: opts.compress })));
    bots.push(...wave);
    if (offset + 25 < joins.length) await sleep(250);
  }
  const connectAllMs = Number((performance.now() - connectStart).toFixed(1));
  const openBots = bots.filter(b => b.ws.readyState === WebSocket.OPEN);

  let overflowResult = null;
  if (overflowJoin && openBots.length >= 150) {
    const overflowBot = await openBotSocket(overflowJoin, "village", joins.length, { compress: opts.compress });
    overflowResult = {
      closedCode: overflowBot.closedCode,
      closedReason: overflowBot.closedReason,
      rejectedAsExpected: overflowBot.closedCode === 4429,
    };
  }

  const crowded = await runBotPhase(openBots, { durationSec: opts.durationSec, stateHz: opts.stateHz, mapMode: "village", activeFraction: opts.activeFraction });
  const split = await runBotPhase(openBots, { durationSec: opts.durationSec, stateHz: opts.stateHz, mapMode: "split", activeFraction: opts.activeFraction });

  await closeBots(openBots);

  console.log(JSON.stringify({
    level: 2,
    mode: "live-wss",
    compress: opts.compress,
    activeFraction: opts.activeFraction,
    botsAttempted: joins.length,
    botsConnected: openBots.length,
    connectAllMs,
    tcpTlsOpenMs: summarizeSeries(openBots.map(b => b.connectedMs)),
    welcomeLatencyMs: summarizeSeries(openBots.map(b => b.welcomeMs)),
    overflowCheck51st: overflowResult,
    crowdedVillage: crowded,
    fourMapSplit: split,
  }, null, 2));
}

// --- Level 3: Hybrid Real Browser + 49 Bots (Three.js FPS & Memory) ---
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".txt": "text/plain",
  ".fbx": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};

function getFreePort() {
  return new Promise((resolvePort, rejectPort) => {
    const srv = createNetServer();
    srv.once("error", rejectPort);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolvePort(port));
    });
  });
}

function findChromeBin() {
  const candidates = [
    process.env.CHROME_BIN,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error("No Chrome/Chromium binary found for Level 3 hybrid test.");
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    ws.on("message", raw => {
      const msg = JSON.parse(raw.toString("utf8"));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolveP, rejectP } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rejectP(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolveP(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      }
    });
  }
  static connect(url) {
    return new Promise((res, rej) => {
      const ws = new WebSocket(url);
      ws.once("open", () => res(new CdpClient(ws)));
      ws.once("error", rej);
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolveP, rejectP) => {
      this.pending.set(id, { resolveP, rejectP });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || "Eval error");
    }
    return r.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function runLevel3Hybrid(opts) {
  const chromeBin = findChromeBin();
  const roomSecret = "hybrid-fps-test-secret-0123456789";
  const mpSrv = createMultiplayerServer({ port: 0, hooksPort: 0, host: "127.0.0.1", devSecret: roomSecret, devRoomId: "cloudlands", tickMs: 100 });
  const mpInfo = await mpSrv.start();
  const wsUrl = `ws://127.0.0.1:${mpInfo.port}/mp`;
  const exp = Math.floor(Date.now() / 1000) + 3600;

  const httpServer = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const sendJson = (body, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith("/Prod/")) {
      const ep = url.pathname.slice(6);
      if (ep === "grader-options") {
        return sendJson({ backends: [{ id: "python", label: "Python", wsPath: "/ws", sources: [{ id: "sample", label: "Sample", order: 1 }] }], defaultBackend: "python", defaultSource: "sample" });
      }
      if (ep === "awsaccount") return sendJson({ status: "valid", expiresInSeconds: 14400 });
      if (ep === "marks") return sendJson({ tasks: [] });
      if (ep === "game-session") {
        let body = {};
        try {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        } catch {}
        return sendJson({ active: true, sessionId: body.sessionId || "hybrid-sess-1" });
      }
      if (ep === "mp/status") return sendJson({ enabled: true, active: true, state: "RUNNING", roomId: "cloudlands", allowedRooms: ["cloudlands"], roomSelectionMode: "locked" });
      if (ep === "mp/join") {
        let body = {};
        try {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        } catch {}
        const playerId = "browser00001";
        const sid = body.sessionId || "hybrid-sess-1";
        return sendJson({
          wsUrl,
          protocols: [],
          joinTicket: signJoinTicket({ playerId, displayName: "BrowserHero", roomId: "cloudlands", exp, sessionId: sid }, roomSecret),
          playerId,
          displayName: "BrowserHero",
          roomId: "cloudlands",
          allowedRooms: ["cloudlands"],
          roomSelectionMode: "locked",
          expiresInSeconds: 3600,
        });
      }
      return sendJson({});
    }
    if (url.pathname === "/src/constant.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      res.end(
        "export const baseUrl = new URL('/Prod/', window.location.origin).href;\n" +
        "export const wsUrl = `ws://${window.location.host}/ws`;\n" +
        "export const statefulGameId = 'sample';\n" +
        "export const examMode = false;\n" +
        "export const multiplayerEnabled = true;\n",
      );
      return;
    }
    let relPath = url.pathname === "/" ? "/game-v2.html" : decodeURIComponent(url.pathname);
    const full = resolve(webGameRoot, "." + relPath);
    if (!full.startsWith(webGameRoot + sep) && full !== webGameRoot) {
      res.writeHead(403); res.end(); return;
    }
    try {
      const st = await stat(full);
      if (!st.isFile()) throw new Error("Not file");
      let data = await readFile(full);
      if (relPath === "/v2/main.js") {
        data = Buffer.from(data.toString("utf8").replace(
          "const game = new Game();",
          "const game = new Game(); globalThis.__game = game;",
        ));
      }
      res.writeHead(200, { "Content-Type": MIME[extname(full).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404); res.end("Not found");
    }
  });

  const httpPort = await getFreePort();
  await new Promise(r => httpServer.listen(httpPort, "127.0.0.1", r));

  const debugPort = await getFreePort();
  const profileDir = mkdtempSync(join(tmpdir(), "aws-warrior-hybrid-"));
  const chromeProc = spawn(chromeBin, [
    "--headless=new",
    "--no-sandbox",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
    "--enable-precise-memory-info",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    "--window-size=1280,800",
    "about:blank",
  ], { stdio: "ignore" });

  let cdp = null;
  const activeBots = [];

  try {
    let target = null;
    for (let i = 0; i < 80; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        target = list.find(t => t.type === "page");
        if (target?.webSocketDebuggerUrl) break;
      } catch {}
      await sleep(100);
    }
    if (!target?.webSocketDebuggerUrl) throw new Error("Chrome CDP not ready");
    cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        localStorage.setItem("api_key", "hybrid-browser-key");
        localStorage.setItem("mp_enabled", "true");
        localStorage.setItem("sound_enabled", "false");
        window.confirm = () => true;
      `,
    });

    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${httpPort}/game-v2.html` });

    // Wait for 3D scene booted AND Co-op connected
    let booted = false;
    for (let i = 0; i < 200; i++) {
      const ready = await cdp.eval(`Boolean(document.body?.dataset?.ready === "true" && globalThis.__game?.mapActorsReady?.() && globalThis.__game?.multiplayer?.isCoopActive?.())`).catch(() => false);
      if (ready) {
        booted = true;
        break;
      }
      await sleep(150);
    }
    if (!booted) {
      const diag = await cdp.eval(`({ ready: document.body?.dataset?.ready, mpBtn: document.getElementById("mp-button")?.textContent, mpActive: globalThis.__game?.multiplayer?.isCoopActive?.() })`).catch(() => null);
      throw new Error(`Browser failed to boot into live Co-op: ${JSON.stringify(diag)} | exceptions=${JSON.stringify(cdp.exceptions)}`);
    }

    const stages = [0, 20, 50, 99, 149];
    const results = [];

    const makeBotCfg = (idx) => {
      const playerId = `hbot${String(idx).padStart(4, "0")}001`;
      return {
        wsUrl,
        protocols: [],
        playerId,
        joinTicket: signJoinTicket({ playerId, displayName: `Peer${idx}`, roomId: "cloudlands", exp }, roomSecret),
      };
    };

    // Background 10 Hz bot mover for activeBots
    let tick = 0;
    const botTimer = setInterval(() => {
      tick += 1;
      for (let i = 0; i < activeBots.length; i++) {
        const b = activeBots[i];
        if (b.ws.readyState !== WebSocket.OPEN) continue;
        const radius = 10 + (i % 5) * 3;
        const theta = tick * 0.2 + i * 0.45;
        b.x = Number((Math.cos(theta) * radius).toFixed(2));
        b.z = Number((20 + Math.sin(theta) * radius).toFixed(2));
        b.ws.send(JSON.stringify({
          type: "state",
          mapId: "village",
          x: b.x,
          z: b.z,
          yaw: Number(theta.toFixed(2)),
          hero: b.hero,
          weapon: b.weapon,
          shield: b.shield,
          state: tick % 12 === i % 12 ? "attack" : "run",
          hp: 100,
        }));
        if (tick % 35 === i % 35) {
          b.ws.send(JSON.stringify({
            type: "magic",
            mapId: "village",
            spellKey: SPELL_KEYS[(i + tick) % SPELL_KEYS.length],
            x: b.x,
            z: b.z,
            yaw: Number(theta.toFixed(2)),
          }));
        }
      }
    }, 100);

    try {
      for (const targetBots of stages) {
        while (activeBots.length < targetBots) {
          const idx = activeBots.length + 1;
          const b = await openBotSocket(makeBotCfg(idx), "village", idx - 1);
          activeBots.push(b);
        }
        // Let remote hero meshes load and settle
        await sleep(targetBots === 0 ? 2000 : 3500);

        const sampleMs = Math.min(10_000, Math.max(6_000, opts.durationSec * 400));
        const metrics = await cdp.eval(`new Promise(resolve => {
          const deltas = [];
          let last = performance.now();
          const start = last;
          function step(now) {
            deltas.push(now - last);
            last = now;
            if (now - start >= ${sampleMs}) {
              const mpText = document.querySelector("#mp-button")?.textContent?.trim() || "";
              const remoteRendered = globalThis.__game?.remotePlayers?.players?.size ?? -1;
              const remoteVisible = globalThis.__game?.remotePlayers?.visiblePeerCount ?? -1;
              const remoteLoaded = globalThis.__game?.remotePlayers?.loadedModelCount ?? -1;
              const info = globalThis.__game?.renderer?.info || globalThis.__game?._renderer?.info || null;
              const webgl = info ? {
                calls: info.render?.calls,
                triangles: info.render?.triangles,
                geometries: info.memory?.geometries,
                textures: info.memory?.textures,
              } : null;
              const mem = performance.memory ? {
                usedHeapMiB: Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1)),
                totalHeapMiB: Number((performance.memory.totalJSHeapSize / (1024 * 1024)).toFixed(1)),
              } : null;
              resolve({ deltas, mpText, remoteRendered, remoteVisible, remoteLoaded, webgl, mem, elapsedMs: now - start });
              return;
            }
            requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        })`);

        const deltas = metrics.deltas || [];
        const avgFrameMs = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;
        const fps = avgFrameMs > 0 ? Number((1000 / avgFrameMs).toFixed(1)) : 0;
        const longFramesOver50ms = deltas.filter(d => d > 50).length;
        const longFramesOver100ms = deltas.filter(d => d > 100).length;

        results.push({
          remoteBots: targetBots,
          totalPlayersInVillage: targetBots + 1,
          hudBadge: metrics.mpText,
          remotePeersRendered3D: metrics.remoteRendered,
          remotePeersVisible3D: metrics.remoteVisible,
          remotePeersLoadedModels: metrics.remoteLoaded,
          webgl: metrics.webgl,
          renderer: "Headless Chrome SwiftShader (Software WebGL)",
          framesSampled: deltas.length,
          meanFps: fps,
          frameTimeMs: summarizeSeries(deltas),
          framesOver50ms: longFramesOver50ms,
          framesOver100ms: longFramesOver100ms,
          jsHeap: metrics.mem,
        });
      }
    } finally {
      clearInterval(botTimer);
    }

    await closeBots(activeBots);
    console.log(JSON.stringify({
      level: 3,
      mode: "hybrid-browser",
      exceptions: cdp.exceptions,
      stages: results,
    }, null, 2));
  } finally {
    cdp?.close();
    try { chromeProc.kill("SIGKILL"); } catch {}
    await closeBots(activeBots);
    await mpSrv.close();
    await new Promise(r => httpServer.close(r));
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.mode === "local") {
  await runLevel1Local(opts);
} else if (opts.mode === "live") {
  await runLevel2Live(opts);
} else if (opts.mode === "hybrid") {
  await runLevel3Hybrid(opts);
} else {
  console.error(`Unknown --mode=${opts.mode}`);
  process.exit(2);
}
