import http from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { WebSocketServer, WebSocket } from "ws";
import { verifyJoinTicket } from "./auth.mjs";
import {
  ALLOWED_EMOTES,
  CoopWorldSim,
  DEFAULT_AOI_MAX_PLAYERS,
  MAP_IDS,
  MAX_PLAYERS_PER_ROOM,
  sanitizeChatText,
} from "./world-sim.mjs";

const HELLO_TIMEOUT_MS = 10_000;
const TICK_INTERVAL_MS = 100;
const KEEPALIVE_INTERVAL_MS = 25_000;
const MAX_PAYLOAD_BYTES = 8192;
const DEFAULT_MAX_SNAPSHOT_BUFFERED_BYTES = Math.max(
  16 * 1024,
  Number(process.env.MP_MAX_SNAPSHOT_BUFFERED_BYTES || 64 * 1024),
);
const DEFAULT_CROWDED_MAP_PLAYERS = Math.max(
  5,
  Number(process.env.MP_CROWDED_MAP_PLAYERS || 20),
);
const DEFAULT_COMPACT_MAP_PLAYERS = Math.max(
  5,
  Number(process.env.MP_COMPACT_MAP_PLAYERS || 15),
);
const DEFAULT_EVENT_AOI_RANGE = Math.max(
  40,
  Number(process.env.MP_EVENT_AOI_RANGE || 110),
);
const DEFAULT_WS_COMPRESS = String(process.env.MP_WS_COMPRESS || "true").toLowerCase() !== "false";
const COMPRESS_MIN_BYTES = 256;
const rawAfkTimeout = process.env.MP_AFK_TIMEOUT_MS;
const DEFAULT_AFK_TIMEOUT_MS = rawAfkTimeout !== undefined && rawAfkTimeout.trim() !== "" && Number.isFinite(Number(rawAfkTimeout))
  ? Math.max(0, Number(rawAfkTimeout))
  : 900_000;

function stateSignature(player) {
  return {
    mapId: player.mapId,
    x: player.x,
    y: player.y || 0,
    z: player.z,
    yaw: player.yaw,
    hero: player.hero,
    heroColor: player.heroColor ?? null,
    weapon: player.weapon,
    shield: player.shield,
    finish: player.finish,
    state: player.state,
  };
}

function yawDiff(a, b) {
  const diff = (((Number(a) || 0) - (Number(b) || 0)) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
  return Math.abs(diff);
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > 64 * 1024) {
        rejectBody(new Error("Payload too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolveBody({});
        return;
      }
      try {
        resolveBody(JSON.parse(raw));
      } catch (err) {
        rejectBody(err);
      }
    });
    req.on("error", rejectBody);
  });
}

function writeJson(res, statusCode, body) {
  const text = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

function sendWs(ws, payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function createMultiplayerServer({
  port = Number(process.env.PORT || 8080),
  hooksPort = Number(process.env.HOOKS_PORT || 9000),
  host = "0.0.0.0",
  devSecret = process.env.MP_DEV_SECRET || "",
  devRoomId = process.env.MP_DEV_ROOM_ID || "",
  tickMs = TICK_INTERVAL_MS,
  helloTimeoutMs = HELLO_TIMEOUT_MS,
  afkTimeoutMs = DEFAULT_AFK_TIMEOUT_MS,
  keepaliveMs = KEEPALIVE_INTERVAL_MS,
  maxSnapshotBufferedBytes = DEFAULT_MAX_SNAPSHOT_BUFFERED_BYTES,
  crowdedMapPlayers = DEFAULT_CROWDED_MAP_PLAYERS,
  maxPlayers = MAX_PLAYERS_PER_ROOM,
  aoiMaxPlayers = DEFAULT_AOI_MAX_PLAYERS,
  compactMapPlayers = DEFAULT_COMPACT_MAP_PLAYERS,
  eventAoiRange = DEFAULT_EVENT_AOI_RANGE,
  compress = DEFAULT_WS_COMPRESS,
} = {}) {
  const sim = new CoopWorldSim({ maxPlayers });
  const socketsByPlayerId = new Map();
  let roomSecret = devSecret || "";
  let roomId = devRoomId || (devSecret ? "cloudlands" : "");
  let ready = false;
  let running = Boolean(devSecret);
  let suspended = false;
  let lastTickAt = Date.now();
  let tickCount = 0;
  let skippedSnapshots = 0;
  let skippedIdleSnapshots = 0;
  let compressOps = 0;
  let wireOutBytes = 0;
  let jsonOutBytes = 0;
  let tickTimer = null;
  let keepaliveTimer = null;
  let telemetryTimer = null;
  let lastTelemetryCpu = process.cpuUsage();
  let lastTelemetryWall = process.hrtime.bigint();
  let lastTelemetryWireOut = 0;
  let lastTelemetryJsonOut = 0;
  let lastTelemetryCompressOps = 0;
  const mapBroadcastState = new Map();

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD_BYTES,
    handleProtocols: protocols => (protocols.size ? [...protocols][0] : false),
    perMessageDeflate: false,
  });

  function sendEncoded(ws, payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      const json = JSON.stringify(payload);
      const byteLen = Buffer.byteLength(json, "utf8");
      if (ws._supportsDeflateRaw && byteLen >= COMPRESS_MIN_BYTES) {
        const compressed = deflateRawSync(Buffer.from(json, "utf8"), { level: 1 });
        compressOps += 1;
        ws.send(compressed);
        wireOutBytes += compressed.length;
        jsonOutBytes += byteLen;
      } else {
        ws.send(json);
        wireOutBytes += byteLen;
        jsonOutBytes += byteLen;
      }
      return true;
    } catch {
      return false;
    }
  }

  function seedSharedMapStateIfEmpty(mapId, mapPlayers, mapCount, roomCount) {
    if (mapCount > aoiMaxPlayers || mapBroadcastState.has(mapId)) return;
    const mapMonsters = sim.maps.get(mapId) || [];
    mapBroadcastState.set(mapId, {
      playerVersions: new Map(mapPlayers.map(p => [p.id, p.stateVersion || 1])),
      playerMetaVersions: new Map(mapPlayers.map(p => [p.id, p.metaVersion || 1])),
      monsterVersions: new Map(mapMonsters.map(m => [m.id, m.stateVersion || 1])),
      monsterMetaVersions: new Map(mapMonsters.map(m => [m.id, m.metaVersion || 1])),
      mapCount,
      roomCount,
    });
  }

  function broadcastToMap(
    mapId,
    payload,
    excludePlayerId = null,
    { volatile = false, origin = null, maxRange = 0 } = {},
  ) {
    const encoded = JSON.stringify(payload);
    const byteLen = Buffer.byteLength(encoded, "utf8");
    let compressed = null;
    let checkedCompress = false;
    const rangeSq = origin && maxRange > 0 ? maxRange * maxRange : 0;
    for (const [pid, client] of socketsByPlayerId.entries()) {
      if (excludePlayerId && pid === excludePlayerId) continue;
      const player = sim.players.get(pid);
      if (!player || player.mapId !== mapId) continue;
      if (rangeSq > 0) {
        const dx = player.x - origin.x;
        const dz = player.z - origin.z;
        if (dx * dx + dz * dz > rangeSq) continue;
      }
      if (client.readyState === WebSocket.OPEN) {
        if (volatile && maxSnapshotBufferedBytes > 0 && (client.bufferedAmount || 0) > maxSnapshotBufferedBytes) {
          skippedSnapshots += 1;
          continue;
        }
        try {
          if (client._supportsDeflateRaw && byteLen >= COMPRESS_MIN_BYTES) {
            if (!checkedCompress) {
              compressed = deflateRawSync(Buffer.from(encoded, "utf8"), { level: 1 });
              compressOps += 1;
              checkedCompress = true;
            }
            client.send(compressed);
            wireOutBytes += compressed.length;
            jsonOutBytes += byteLen;
          } else {
            client.send(encoded);
            wireOutBytes += byteLen;
            jsonOutBytes += byteLen;
          }
        } catch {
          // Ignore write failures; keepalive or close handler cleans up.
        }
      }
    }
  }

  function initClientDeltaState(ws, mapId, visiblePlayers, mapCount, roomCount, minimap = null) {
    const mapMonsters = sim.maps.get(mapId) || [];
    ws._sentPlayerVersions = new Map(visiblePlayers.map(p => [p.id, p.stateVersion || 1]));
    ws._aoiMetaVersions = new Map(visiblePlayers.map(p => [p.id, p.metaVersion || 1]));
    ws._sentMonsterVersions = new Map(mapMonsters.map(m => [m.id, m.stateVersion || 1]));
    ws._sentMonsterMetaVersions = new Map(mapMonsters.map(m => [m.id, m.metaVersion || 1]));
    ws._sentCounts = { mapCount, roomCount };
    ws._sentMinimapKey = Array.isArray(minimap) && minimap.length ? JSON.stringify(minimap) : "";
  }

  function broadcastMapSnapshots(mapId, now) {
    const mapPlayers = sim.getPlayersRawOnMap(mapId);
    const mapCount = mapPlayers.length;
    if (!mapCount) return;

    const roomCount = sim.players.size;

    // Adaptive cadence: keep full 10 Hz for small rooms/maps (<= crowdedMapPlayers),
    // halve snapshot broadcast cadence to 5 Hz when the map OR room exceeds crowdedMapPlayers
    // so spreading 100 players across 7 maps does not accidentally revert to 10 Hz.
    if (
      tickMs >= 80 &&
      crowdedMapPlayers > 0 &&
      (mapCount > crowdedMapPlayers || roomCount > crowdedMapPlayers) &&
      tickCount % 2 === 1
    ) {
      return;
    }

    const isAoi = mapCount > aoiMaxPlayers;
    const mapMonsters = sim.maps.get(mapId) || [];

    // Fast path (default for 1..150 players): Compress-Once Shared Map Broadcast.
    // Computes ONE delta per active map tick, JSON.stringify() ONCE, deflateRawSync() ONCE,
    // and fans out the single shared binary Buffer to all capable viewers (O(1) CPU/tick).
    if (!isAoi) {
      let state = mapBroadcastState.get(mapId);
      if (!state) {
        state = {
          playerVersions: new Map(),
          playerMetaVersions: new Map(),
          monsterVersions: new Map(),
          monsterMetaVersions: new Map(),
          mapCount: 0,
          roomCount: 0,
        };
        mapBroadcastState.set(mapId, state);
      }

      const nextPlayerVersions = new Map();
      const nextPlayerMetaVersions = new Map();
      const playersOut = [];
      for (const peer of mapPlayers) {
        const sVer = peer.stateVersion || 1;
        const mVer = peer.metaVersion || 1;
        nextPlayerVersions.set(peer.id, sVer);
        nextPlayerMetaVersions.set(peer.id, mVer);

        const prevSVer = state.playerVersions.get(peer.id);
        const prevMVer = state.playerMetaVersions.get(peer.id);
        if (prevMVer !== mVer) {
          playersOut.push(sim.serializePlayer(peer));
        } else if (prevSVer !== sVer) {
          playersOut.push(sim.serializeCompactPlayer(peer));
        }
      }

      const removed = [];
      for (const prevId of state.playerVersions.keys()) {
        if (!nextPlayerVersions.has(prevId)) {
          removed.push(prevId);
        }
      }

      const nextMonsterVersions = new Map();
      const nextMonsterMetaVersions = new Map();
      const monstersOut = [];
      for (const monster of mapMonsters) {
        const sVer = monster.stateVersion || 1;
        const mVer = monster.metaVersion || 1;
        nextMonsterVersions.set(monster.id, sVer);
        nextMonsterMetaVersions.set(monster.id, mVer);

        const prevSVer = state.monsterVersions.get(monster.id);
        const prevMVer = state.monsterMetaVersions.get(monster.id);
        if (prevMVer !== mVer) {
          monstersOut.push(sim.serializeMonster(monster));
        } else if (prevSVer !== sVer) {
          monstersOut.push(sim.serializeCompactMonster(monster));
        }
      }

      const countsChanged = state.mapCount !== mapCount || state.roomCount !== roomCount;
      const hasDelta =
        playersOut.length > 0 ||
        removed.length > 0 ||
        monstersOut.length > 0 ||
        countsChanged;

      let deltaJson = null;
      let deltaCompressed = null;
      let deltaCompressedChecked = false;
      let deltaByteLen = 0;

      if (hasDelta) {
        const deltaMsg = {
          type: "snapshot",
          delta: true,
          compact: true,
          mapId,
          ts: now,
          mapPlayerCount: mapCount,
          roomPlayerCount: roomCount,
          players: playersOut,
          monsters: monstersOut,
        };
        if (removed.length) deltaMsg.removed = removed;
        deltaJson = JSON.stringify(deltaMsg);
        deltaByteLen = Buffer.byteLength(deltaJson, "utf8");
      }

      let fullJson = null;
      let fullCompressed = null;
      let fullCompressedChecked = false;
      let fullByteLen = 0;

      const ensureFull = () => {
        if (fullJson === null) {
          const fullMsg = {
            type: "snapshot",
            delta: false,
            compact: false,
            mapId,
            ts: now,
            mapPlayerCount: mapCount,
            roomPlayerCount: roomCount,
            players: mapPlayers.map(p => sim.serializePlayer(p)),
            monsters: mapMonsters.map(m => sim.serializeMonster(m)),
          };
          fullJson = JSON.stringify(fullMsg);
          fullByteLen = Buffer.byteLength(fullJson, "utf8");
        }
      };

      for (const viewer of mapPlayers) {
        const client = socketsByPlayerId.get(viewer.id);
        if (!client || client.readyState !== WebSocket.OPEN) continue;

        if (client._wasAoi) {
          client._wasAoi = false;
          client._needsFullSync = true;
        }

        const needsFull = Boolean(client._needsFullSync);
        if (!hasDelta && !needsFull) {
          skippedIdleSnapshots += 1;
          continue;
        }

        if (maxSnapshotBufferedBytes > 0 && (client.bufferedAmount || 0) > maxSnapshotBufferedBytes) {
          skippedSnapshots += 1;
          client._needsFullSync = true;
          continue;
        }

        try {
          if (needsFull) {
            ensureFull();
            if (client._supportsDeflateRaw && fullByteLen >= COMPRESS_MIN_BYTES) {
              if (!fullCompressedChecked) {
                fullCompressed = deflateRawSync(Buffer.from(fullJson, "utf8"), { level: 1 });
                compressOps += 1;
                fullCompressedChecked = true;
              }
              client.send(fullCompressed);
              wireOutBytes += fullCompressed.length;
              jsonOutBytes += fullByteLen;
            } else {
              client.send(fullJson);
              wireOutBytes += fullByteLen;
              jsonOutBytes += fullByteLen;
            }
            client._needsFullSync = false;
          } else if (deltaJson !== null) {
            if (client._supportsDeflateRaw && deltaByteLen >= COMPRESS_MIN_BYTES) {
              if (!deltaCompressedChecked) {
                deltaCompressed = deflateRawSync(Buffer.from(deltaJson, "utf8"), { level: 1 });
                compressOps += 1;
                deltaCompressedChecked = true;
              }
              client.send(deltaCompressed);
              wireOutBytes += deltaCompressed.length;
              jsonOutBytes += deltaByteLen;
            } else {
              client.send(deltaJson);
              wireOutBytes += deltaByteLen;
              jsonOutBytes += deltaByteLen;
            }
          }
        } catch {
          // Ignore write failures; keepalive or close handler cleans up.
        }
      }

      if (hasDelta) {
        state.playerVersions = nextPlayerVersions;
        state.playerMetaVersions = nextPlayerMetaVersions;
        state.monsterVersions = nextMonsterVersions;
        state.monsterMetaVersions = nextMonsterMetaVersions;
        state.mapCount = mapCount;
        state.roomCount = roomCount;
      }
      return;
    }

    // Spatial AOI fallback path when mapCount > aoiMaxPlayers: per-viewer nearest-K delta snapshots.
    mapBroadcastState.delete(mapId);
    const includeMinimap = tickCount % 10 === 0;

    // Lazily serialize changed entities once per map tick and share across viewers.
    const compactPlayerById = new Map();
    const fullPlayerById = new Map();
    const compactMonsterById = new Map();
    const fullMonsterById = new Map();

    for (const viewer of mapPlayers) {
      const client = socketsByPlayerId.get(viewer.id);
      if (!client || client.readyState !== WebSocket.OPEN) continue;
      client._wasAoi = true;

      const { nearest, rest } = sim.selectNearestPlayers(viewer, mapPlayers, aoiMaxPlayers);

      if (!client._sentPlayerVersions) client._sentPlayerVersions = new Map();
      if (!client._aoiMetaVersions) client._aoiMetaVersions = new Map();
      if (!client._sentMonsterVersions) client._sentMonsterVersions = new Map();
      if (!client._sentMonsterMetaVersions) client._sentMonsterMetaVersions = new Map();

      const nextPlayerVersions = new Map();
      const nextMetaVersions = new Map();
      const playersOut = [];

      for (const peer of nearest) {
        const sVer = peer.stateVersion || 1;
        const mVer = peer.metaVersion || 1;
        nextPlayerVersions.set(peer.id, sVer);
        nextMetaVersions.set(peer.id, mVer);

        const prevSVer = client._sentPlayerVersions.get(peer.id);
        const prevMVer = client._aoiMetaVersions.get(peer.id);
        if (prevMVer !== mVer) {
          let full = fullPlayerById.get(peer.id);
          if (!full) {
            full = sim.serializePlayer(peer);
            fullPlayerById.set(peer.id, full);
          }
          playersOut.push(full);
        } else if (prevSVer !== sVer) {
          let compact = compactPlayerById.get(peer.id);
          if (!compact) {
            compact = sim.serializeCompactPlayer(peer);
            compactPlayerById.set(peer.id, compact);
          }
          playersOut.push(compact);
        }
      }

      const removed = [];
      for (const prevId of client._sentPlayerVersions.keys()) {
        if (!nextPlayerVersions.has(prevId)) {
          removed.push(prevId);
        }
      }

      const nextMonsterVersions = new Map();
      const nextMonsterMetaVersions = new Map();
      const monstersOut = [];
      for (const monster of mapMonsters) {
        const sVer = monster.stateVersion || 1;
        const mVer = monster.metaVersion || 1;
        nextMonsterVersions.set(monster.id, sVer);
        nextMonsterMetaVersions.set(monster.id, mVer);

        const prevSVer = client._sentMonsterVersions.get(monster.id);
        const prevMVer = client._sentMonsterMetaVersions.get(monster.id);
        if (prevMVer !== mVer) {
          let fullM = fullMonsterById.get(monster.id);
          if (!fullM) {
            fullM = sim.serializeMonster(monster);
            fullMonsterById.set(monster.id, fullM);
          }
          monstersOut.push(fullM);
        } else if (prevSVer !== sVer) {
          let compactM = compactMonsterById.get(monster.id);
          if (!compactM) {
            compactM = sim.serializeCompactMonster(monster);
            compactMonsterById.set(monster.id, compactM);
          }
          monstersOut.push(compactM);
        }
      }

      let minimapOut;
      let nextMinimapKey = client._sentMinimapKey || "";
      if (includeMinimap) {
        const coords = rest.length ? rest.map(p => [Math.round(p.x), Math.round(p.z)]) : [];
        const key = coords.length ? JSON.stringify(coords) : "";
        if (key !== nextMinimapKey) {
          minimapOut = coords;
          nextMinimapKey = key;
        }
      }

      const countsChanged =
        !client._sentCounts ||
        client._sentCounts.mapCount !== mapCount ||
        client._sentCounts.roomCount !== roomCount;

      if (
        playersOut.length === 0 &&
        removed.length === 0 &&
        monstersOut.length === 0 &&
        minimapOut === undefined &&
        !countsChanged
      ) {
        skippedIdleSnapshots += 1;
        continue;
      }

      // Backpressure guard BEFORE sending and BEFORE committing sent versions so
      // slow clients automatically receive missed deltas on the next healthy tick.
      if (maxSnapshotBufferedBytes > 0 && (client.bufferedAmount || 0) > maxSnapshotBufferedBytes) {
        skippedSnapshots += 1;
        continue;
      }

      const msg = {
        type: "snapshot",
        delta: true,
        compact: true,
        aoi: true,
        mapId,
        ts: now,
        mapPlayerCount: mapCount,
        roomPlayerCount: roomCount,
        players: playersOut,
        monsters: monstersOut,
      };
      if (removed.length) msg.removed = removed;
      if (minimapOut !== undefined) msg.minimap = minimapOut;

      if (sendEncoded(client, msg)) {
        client._sentPlayerVersions = nextPlayerVersions;
        client._aoiMetaVersions = nextMetaVersions;
        client._sentMonsterVersions = nextMonsterVersions;
        client._sentMonsterMetaVersions = nextMonsterMetaVersions;
        client._sentCounts = { mapCount, roomCount };
        client._sentMinimapKey = nextMinimapKey;
      }
    }
  }

  function broadcastRoom(payload, excludePlayerId = null) {
    const encoded = JSON.stringify(payload);
    for (const [pid, client] of socketsByPlayerId.entries()) {
      if (excludePlayerId && pid === excludePlayerId) continue;
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(encoded);
        } catch {
          // Ignore write failures.
        }
      }
    }
  }

  function startTickLoop() {
    if (tickTimer) return;
    lastTickAt = Date.now();
    tickTimer = setInterval(() => {
      if (!running || suspended) return;
      const now = Date.now();
      const dt = Math.max(0, Math.min(0.5, (now - lastTickAt) / 1000));
      lastTickAt = now;
      tickCount += 1;
      const { attacks, respawns } = sim.step(dt, now);
      for (const atk of attacks) broadcastToMap(atk.mapId, atk);
      for (const rsp of respawns) broadcastToMap(rsp.mapId, rsp);
      for (const mapId of sim.activeMapIds()) {
        broadcastMapSnapshots(mapId, now);
      }
    }, tickMs);
    tickTimer.unref?.();

    if (!keepaliveTimer) {
      keepaliveTimer = setInterval(() => {
        const now = Date.now();
        for (const ws of wss.clients) {
          if (afkTimeoutMs > 0 && ws._playerId && now - (ws._lastActivityAt || now) >= afkTimeoutMs) {
            try {
              ws.close(4408, "Idle timeout");
            } catch {
              ws.terminate();
            }
            continue;
          }
          if (ws._isAlive === false) {
            ws.terminate();
            continue;
          }
          ws._isAlive = false;
          try {
            ws.ping();
          } catch {
            ws.terminate();
          }
        }
      }, keepaliveMs);
      keepaliveTimer.unref?.();
    }

    if (!telemetryTimer) {
      lastTelemetryCpu = process.cpuUsage();
      lastTelemetryWall = process.hrtime.bigint();
      lastTelemetryWireOut = wireOutBytes;
      lastTelemetryJsonOut = jsonOutBytes;
      lastTelemetryCompressOps = compressOps;
      telemetryTimer = setInterval(() => {
        if (!running || suspended || sim.players.size === 0) return;
        const nowWall = process.hrtime.bigint();
        const wallSec = Math.max(0.1, Number(nowWall - lastTelemetryWall) / 1e9);
        const cpuDelta = process.cpuUsage(lastTelemetryCpu);
        const cpuPct = (((cpuDelta.user + cpuDelta.system) / 1e6) / wallSec) * 100;
        const wireDelta = Math.max(0, wireOutBytes - lastTelemetryWireOut);
        const jsonDelta = Math.max(0, jsonOutBytes - lastTelemetryJsonOut);
        const opsDelta = Math.max(0, compressOps - lastTelemetryCompressOps);
        lastTelemetryCpu = process.cpuUsage();
        lastTelemetryWall = nowWall;
        lastTelemetryWireOut = wireOutBytes;
        lastTelemetryJsonOut = jsonOutBytes;
        lastTelemetryCompressOps = compressOps;
        const mem = process.memoryUsage();
        const wireKBps = (wireDelta / 1024) / wallSec;
        const jsonKBps = (jsonDelta / 1024) / wallSec;
        const ratio = wireDelta > 0 ? jsonDelta / wireDelta : 1;
        console.log(
          `[MultiplayerServer] stats players=${sim.players.size} maps=${sim.activeMapIds().length}` +
          ` wireOutKBps=${wireKBps.toFixed(1)} jsonOutKBps=${jsonKBps.toFixed(1)} ratio=${ratio.toFixed(2)}x` +
          ` compressOpsPerSec=${(opsDelta / wallSec).toFixed(1)} cpuPct=${cpuPct.toFixed(1)}` +
          ` rssMiB=${(mem.rss / (1024 * 1024)).toFixed(1)} heapMiB=${(mem.heapUsed / (1024 * 1024)).toFixed(1)}` +
          ` skippedBp=${skippedSnapshots} skippedIdle=${skippedIdleSnapshots}`,
        );
      }, 15_000);
      telemetryTimer.unref?.();
    }
  }

  function stopTickLoop() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    if (telemetryTimer) {
      clearInterval(telemetryTimer);
      telemetryTimer = null;
    }
  }

  function sendTeamState(team) {
    if (!team) return;
    const payload = { type: "team_state", team };
    for (const member of team.members) {
      sendWs(socketsByPlayerId.get(member.playerId), payload);
    }
  }

  function cleanupPlayerSocket(ws) {
    const pid = ws._playerId;
    if (!pid) return;
    if (socketsByPlayerId.get(pid) === ws) {
      socketsByPlayerId.delete(pid);
      const removed = sim.removePlayer(pid);
      if (removed) {
        if (removed.remainingTeam) {
          sendTeamState(removed.remainingTeam);
        }
        if (sim.getPlayersRawOnMap(removed.mapId).length === 0) {
          mapBroadcastState.delete(removed.mapId);
        }
        broadcastToMap(removed.mapId, {
          type: "player_leave",
          playerId: removed.id,
          mapId: removed.mapId,
        });
      }
    }
    ws._playerId = null;
  }

  wss.on("connection", ws => {
    ws._isAlive = true;
    ws._playerId = null;
    ws._tokens = 30;
    ws._lastTokenRefill = Date.now();
    ws._lastActivityAt = ws._lastTokenRefill;
    ws._lastStateSig = null;

    const authTimer = setTimeout(() => {
      if (!ws._playerId) {
        ws.close(4401, "Authentication timeout");
      }
    }, helloTimeoutMs);
    authTimer.unref?.();

    ws.on("pong", () => {
      ws._isAlive = true;
    });

    ws.on("close", () => {
      clearTimeout(authTimer);
      cleanupPlayerSocket(ws);
    });

    ws.on("error", () => {
      clearTimeout(authTimer);
      cleanupPlayerSocket(ws);
    });

    ws.on("message", raw => {
      ws._isAlive = true;
      const now = Date.now();
      const elapsedSec = Math.max(0, (now - ws._lastTokenRefill) / 1000);
      ws._tokens = Math.min(40, ws._tokens + elapsedSec * 25);
      ws._lastTokenRefill = now;
      if (ws._tokens < 1) {
        return;
      }
      ws._tokens -= 1;

      let msg;
      try {
        msg = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
        return;
      }

      if (msg.type === "ping") {
        sendWs(ws, { type: "pong", ts: now });
        return;
      }

      if (!ws._playerId) {
        if (msg.type !== "hello") {
          ws.close(4401, "Expected hello");
          return;
        }
        const verified = verifyJoinTicket(
          msg.joinTicket,
          roomSecret,
          Math.floor(now / 1000),
          roomId || null,
        );
        if (!verified) {
          ws.close(4401, "Invalid join ticket");
          return;
        }

        const existingSocket = socketsByPlayerId.get(verified.playerId);
        if (existingSocket && existingSocket !== ws) {
          existingSocket._playerId = null;
          socketsByPlayerId.delete(verified.playerId);
          sim.removePlayer(verified.playerId);
          try {
            sendWs(existingSocket, {
              type: "session_replaced",
              reason: "This API key was opened in another browser tab or device.",
            });
            existingSocket.close(4409, "Replaced by new session");
          } catch {
            // Ignore close errors.
          }
        }

        const mapId = MAP_IDS.includes(msg.mapId) ? msg.mapId : "village";
        const hasHelloPos = Number.isFinite(Number(msg.x)) && Number.isFinite(Number(msg.z));
        const helloY = msg.y !== undefined && msg.y !== null && Number.isFinite(Number(msg.y))
          ? Number(msg.y)
          : undefined;
        const added = sim.addPlayer({
          playerId: verified.playerId,
          displayName: verified.displayName,
          mapId,
          position: hasHelloPos ? { x: msg.x, z: msg.z, ...(helloY !== undefined ? { y: helloY } : {}) } : null,
          nowMs: now,
        });
        if (!added.ok) {
          ws.close(4429, "Room full");
          return;
        }
        const livePlayer = sim.players.get(verified.playerId);
        sim.updatePlayerState(verified.playerId, { ...msg, x: undefined, y: undefined, z: undefined }, now);
        ws._playerId = verified.playerId;
        ws._lastActivityAt = now;
        ws._lastStateSig = livePlayer ? stateSignature(livePlayer) : null;
        ws._supportsDeflateRaw = Boolean(
          compress &&
          Array.isArray(msg.compression) &&
          msg.compression.includes("deflate-raw"),
        );
        ws._needsFullSync = false;
        ws._wasAoi = false;
        socketsByPlayerId.set(verified.playerId, ws);
        clearTimeout(authTimer);
        startTickLoop();

        const currentPlayer = sim.players.get(verified.playerId);
        const serialized = sim.serializePlayer(currentPlayer);
        const allOnMap = sim.getPlayersRawOnMap(serialized.mapId);
        const { nearest: welcomeNearest, rest: welcomeRest } = sim.selectNearestPlayers(
          currentPlayer,
          allOnMap,
          aoiMaxPlayers,
        );
        const welcomeMinimap = welcomeRest.length
          ? welcomeRest.map(p => [Math.round(p.x), Math.round(p.z)])
          : null;
        initClientDeltaState(ws, serialized.mapId, welcomeNearest, allOnMap.length, sim.players.size, welcomeMinimap);
        seedSharedMapStateIfEmpty(serialized.mapId, allOnMap, allOnMap.length, sim.players.size);
        const welcomePayload = {
          type: "welcome",
          playerId: serialized.id,
          displayName: serialized.name,
          roomId: verified.roomId,
          mapId: serialized.mapId,
          spawnAdjusted: Boolean(added.spawnAdjusted),
          mapPlayerCount: allOnMap.length,
          roomPlayerCount: sim.players.size,
          players: welcomeNearest.map(p => sim.serializePlayer(p)),
          monsters: sim.getMapMonsters(serialized.mapId),
          destroyed: sim.getDestroyedIds(serialized.mapId),
          team: sim.getTeamSnapshotForPlayer(serialized.id),
        };
        if (welcomeMinimap) {
          welcomePayload.minimap = welcomeMinimap;
        }
        if (added.spawnAdjusted) {
          welcomePayload.spawnPosition = { x: serialized.x, y: serialized.y, z: serialized.z };
        }
        sendEncoded(ws, welcomePayload);
        broadcastToMap(
          serialized.mapId,
          { type: "player_join", player: serialized, mapPlayerCount: allOnMap.length, roomPlayerCount: sim.players.size },
          serialized.id,
          allOnMap.length > crowdedMapPlayers ? { origin: currentPlayer, maxRange: eventAoiRange } : {},
        );
        return;
      }

      const playerId = ws._playerId;
      const player = sim.players.get(playerId);
      if (!player) return;

      switch (msg.type) {
        case "state": {
          const prevMetaVersion = player.metaVersion || 1;
          const updated = sim.updatePlayerState(playerId, msg, now);
          if (updated) {
            const prev = ws._lastStateSig;
            const moved = !prev ||
              Math.abs(updated.x - prev.x) > 0.05 ||
              Math.abs((updated.y || 0) - (prev.y || 0)) > 0.05 ||
              Math.abs(updated.z - prev.z) > 0.05 ||
              yawDiff(updated.yaw, prev.yaw) > 0.02 ||
              updated.mapId !== prev.mapId ||
              updated.hero !== prev.hero ||
              updated.heroColor !== prev.heroColor ||
              updated.weapon !== prev.weapon ||
              updated.shield !== prev.shield ||
              updated.finish !== prev.finish ||
              updated.state !== prev.state;
            if (moved) {
              ws._lastActivityAt = now;
              ws._lastStateSig = stateSignature(updated);
            }
            if ((updated.metaVersion || 1) !== prevMetaVersion) {
              const mapCount = sim.getPlayersRawOnMap(updated.mapId).length;
              // On maps with > compactMapPlayers, the next shared/AOI delta snapshot already
              // hydrates changed metaVersion inside the single compressed tick without N^2 fan-out.
              if (mapCount <= compactMapPlayers && mapCount <= aoiMaxPlayers) {
                broadcastToMap(
                  updated.mapId,
                  { type: "player_meta", player: sim.serializePlayer(updated) },
                  playerId,
                );
              }
            }
          }
          break;
        }
        case "attack": {
          ws._lastActivityAt = now;
          const weapon = typeof msg.weapon === "string" ? msg.weapon.slice(0, 24) : player.weapon;
          const mapCount = sim.getPlayersRawOnMap(player.mapId).length;
          broadcastToMap(
            player.mapId,
            {
              type: "player_attack",
              playerId,
              weapon,
              yaw: Number.isFinite(Number(msg.yaw)) ? Number(msg.yaw) : player.yaw,
            },
            playerId,
            mapCount > crowdedMapPlayers ? { origin: player, maxRange: eventAoiRange } : {},
          );
          break;
        }
        case "magic": {
          ws._lastActivityAt = now;
          const spells = Array.isArray(msg.spells)
            ? msg.spells.filter(s => typeof s === "string").slice(0, 5).map(s => s.slice(0, 24))
            : [];
          if (!spells.length) break;
          const rawLevel = Math.round(Number(msg.level) || 1);
          const level = Math.max(1, Math.min(3, rawLevel));
          const origin = {
            x: Number.isFinite(Number(msg.x)) ? Number(msg.x) : player.x,
            y: msg.y !== undefined && msg.y !== null && Number.isFinite(Number(msg.y))
              ? Math.max(0, Math.min(120, Number(msg.y)))
              : (player.y || 0),
            z: Number.isFinite(Number(msg.z)) ? Number(msg.z) : player.z,
          };
          const mapCount = sim.getPlayersRawOnMap(player.mapId).length;
          broadcastToMap(
            player.mapId,
            {
              type: "player_magic",
              playerId,
              playerName: player.name,
              hero: player.hero,
              spells,
              comboId: typeof msg.comboId === "string" ? msg.comboId.slice(0, 32) : null,
              rumbling: Boolean(msg.rumbling),
              level,
              origin,
              yaw: Number.isFinite(Number(msg.yaw)) ? Number(msg.yaw) : player.yaw,
              dy: Number.isFinite(Number(msg.dy)) ? Math.max(-0.92, Math.min(0.92, Number(msg.dy))) : 0,
            },
            playerId,
            mapCount > crowdedMapPlayers ? { origin, maxRange: eventAoiRange } : {},
          );
          break;
        }
        case "emote": {
          ws._lastActivityAt = now;
          const emote = typeof msg.emote === "string" ? msg.emote.trim() : "";
          if (!ALLOWED_EMOTES.has(emote)) break;
          broadcastToMap(player.mapId, {
            type: "player_emote",
            playerId,
            playerName: player.name,
            emote,
            ts: now,
          });
          break;
        }
        case "mission_pass": {
          ws._lastActivityAt = now;
          const taskTitle = typeof msg.taskTitle === "string"
            ? msg.taskTitle.replace(/[<>]/g, "").trim().slice(0, 48)
            : "AWS Mission";
          broadcastRoom(
            {
              type: "mission_pass",
              playerId,
              playerName: player.name,
              taskTitle: taskTitle || "AWS Mission",
              mapId: player.mapId,
              ts: now,
            },
            playerId,
          );
          break;
        }
        case "map_change": {
          ws._lastActivityAt = now;
          const targetMap = typeof msg.mapId === "string" ? msg.mapId : "";
          const prevMap = player.mapId;
          const changeY = msg.y !== undefined && msg.y !== null && Number.isFinite(Number(msg.y))
            ? Number(msg.y)
            : undefined;
          const changed = sim.changePlayerMap(
            playerId,
            targetMap,
            { x: msg.x, z: msg.z, ...(changeY !== undefined ? { y: changeY } : {}) },
            now,
          );
          if (!changed) break;
          ws._lastStateSig = stateSignature(player);
          ws._needsFullSync = false;
          ws._wasAoi = false;
          if (sim.getPlayersRawOnMap(prevMap).length === 0) {
            mapBroadcastState.delete(prevMap);
          }
          broadcastToMap(prevMap, {
            type: "player_leave",
            playerId,
            mapId: prevMap,
          });
          const nextMapPlayers = sim.getPlayersRawOnMap(changed.nextMap);
          const { nearest: syncNearest, rest: syncRest } = sim.selectNearestPlayers(
            player,
            nextMapPlayers,
            aoiMaxPlayers,
          );
          const syncMinimap = syncRest.length
            ? syncRest.map(p => [Math.round(p.x), Math.round(p.z)])
            : null;
          initClientDeltaState(ws, changed.nextMap, syncNearest, nextMapPlayers.length, sim.players.size, syncMinimap);
          seedSharedMapStateIfEmpty(changed.nextMap, nextMapPlayers, nextMapPlayers.length, sim.players.size);
          const mapSyncPayload = {
            type: "map_sync",
            mapId: changed.nextMap,
            spawnAdjusted: Boolean(changed.spawnAdjusted),
            mapPlayerCount: nextMapPlayers.length,
            roomPlayerCount: sim.players.size,
            players: syncNearest.map(p => sim.serializePlayer(p)),
            monsters: sim.getMapMonsters(changed.nextMap),
            destroyed: sim.getDestroyedIds(changed.nextMap),
          };
          if (syncMinimap) {
            mapSyncPayload.minimap = syncMinimap;
          }
          if (changed.spawnAdjusted) {
            mapSyncPayload.spawnPosition = { x: changed.player.x, y: changed.player.y, z: changed.player.z };
          }
          sendEncoded(ws, mapSyncPayload);
          broadcastToMap(
            changed.nextMap,
            { type: "player_join", player: changed.player, mapPlayerCount: nextMapPlayers.length, roomPlayerCount: sim.players.size },
            playerId,
            nextMapPlayers.length > crowdedMapPlayers ? { origin: player, maxRange: eventAoiRange } : {},
          );
          if (player.teamId) {
            sendTeamState(sim.getTeamSnapshotForPlayer(playerId));
          }
          break;
        }
        case "monster_hit": {
          ws._lastActivityAt = now;
          const result = sim.applyMonsterHit(playerId, msg, now);
          if (!result.ok) break;
          broadcastToMap(player.mapId, result.damagedEvent);
          if (result.killedEvent) {
            broadcastToMap(player.mapId, result.killedEvent);
          }
          break;
        }
        case "destroy": {
          ws._lastActivityAt = now;
          const mapId = typeof msg.mapId === "string" ? msg.mapId : player.mapId;
          if (mapId !== player.mapId) break;
          if (!Array.isArray(msg.ids) || !msg.ids.length) break;
          const newlyDestroyed = sim.markDestroyed(mapId, msg.ids);
          if (newlyDestroyed.length > 0) {
            broadcastToMap(mapId, {
              type: "prop_destroyed",
              mapId,
              ids: newlyDestroyed,
            });
          }
          break;
        }
        case "team_create": {
          ws._lastActivityAt = now;
          const res = sim.createTeam(playerId, msg.name);
          if (res.prevTeam) sendTeamState(res.prevTeam);
          if (res.ok && res.team) sendTeamState(res.team);
          break;
        }
        case "team_join": {
          ws._lastActivityAt = now;
          const res = sim.joinTeamByCode(playerId, msg.code);
          if (!res.ok) {
            sendWs(ws, {
              type: "team_error",
              error: res.error || "not_found",
              message: res.message || "Unable to join team.",
            });
            break;
          }
          if (res.prevTeam) sendTeamState(res.prevTeam);
          if (res.team) sendTeamState(res.team);
          break;
        }
        case "team_leave": {
          ws._lastActivityAt = now;
          const res = sim.leaveTeam(playerId);
          sendWs(ws, { type: "team_state", team: null });
          if (res.team) sendTeamState(res.team);
          break;
        }
        case "team_chat": {
          ws._lastActivityAt = now;
          const sanitized = sanitizeChatText(msg.text);
          const check = sim.canSendTeamChat(playerId, sanitized.text, now);
          if (!check.ok) break;
          const team = sim.teams.get(player.teamId);
          if (!team) break;
          const payload = {
            type: "team_chat",
            teamId: team.id,
            playerId,
            playerName: player.name,
            text: sanitized.text,
            filtered: sanitized.filtered,
            ts: now,
          };
          for (const memberId of team.members) {
            sendWs(socketsByPlayerId.get(memberId), payload);
          }
          break;
        }
        default:
          break;
      }
    });
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    if (req.method === "GET" && reqUrl.pathname === "/health") {
      writeJson(res, 200, {
        ok: true,
        ready,
        running,
        suspended,
        roomId: roomId || null,
        players: sim.players.size,
        compress: Boolean(compress),
        compressOps,
        rssMiB: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      });
      return;
    }
    writeJson(res, 404, { error: "Not found" });
  });

  server.on("upgrade", (req, socket, head) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    if (reqUrl.pathname !== "/mp" && reqUrl.pathname !== "/") {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
      wss.emit("connection", ws, req);
    });
  });

  const hooksServer = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    if (req.method !== "POST") {
      writeJson(res, 405, { error: "Method not allowed" });
      return;
    }
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      writeJson(res, 400, { error: "Invalid JSON" });
      return;
    }

    switch (reqUrl.pathname) {
      case "/aws/lambda-microvms/runtime/v1/ready": {
        if (!ready) {
          writeJson(res, 503, { status: "BOOTING" });
          return;
        }
        writeJson(res, 200, { status: "READY" });
        return;
      }
      case "/aws/lambda-microvms/runtime/v1/run": {
        let payload = body;
        if (typeof body.runHookPayload === "string" && body.runHookPayload.trim()) {
          try {
            payload = JSON.parse(body.runHookPayload);
          } catch {
            writeJson(res, 400, { error: "Invalid runHookPayload JSON" });
            return;
          }
        } else if (body.runHookPayload && typeof body.runHookPayload === "object") {
          payload = body.runHookPayload;
        }
        if (typeof payload.roomSecret === "string" && payload.roomSecret.trim()) {
          roomSecret = payload.roomSecret.trim();
        }
        if (typeof payload.roomId === "string" && payload.roomId.trim()) {
          roomId = payload.roomId.trim();
        }
        running = Boolean(roomSecret);
        suspended = false;
        lastTickAt = Date.now();
        startTickLoop();
        writeJson(res, 200, { status: "RUNNING", roomId: roomId || null });
        return;
      }
      case "/aws/lambda-microvms/runtime/v1/suspend": {
        suspended = true;
        stopTickLoop();
        writeJson(res, 200, { status: "SUSPENDED" });
        return;
      }
      case "/aws/lambda-microvms/runtime/v1/resume": {
        suspended = false;
        lastTickAt = Date.now();
        if (running) startTickLoop();
        writeJson(res, 200, { status: "RESUMED" });
        return;
      }
      case "/aws/lambda-microvms/runtime/v1/terminate": {
        running = false;
        stopTickLoop();
        writeJson(res, 200, { status: "TERMINATING" });
        setImmediate(() => {
          close().catch(() => {});
        });
        return;
      }
      default:
        writeJson(res, 404, { error: "Unknown hook path" });
    }
  });

  async function start() {
    await new Promise((resolveStart, rejectStart) => {
      server.once("error", rejectStart);
      server.listen(port, host, () => {
        server.removeListener("error", rejectStart);
        resolveStart();
      });
    });
    await new Promise((resolveHooks, rejectHooks) => {
      hooksServer.once("error", rejectHooks);
      hooksServer.listen(hooksPort, host, () => {
        hooksServer.removeListener("error", rejectHooks);
        resolveHooks();
      });
    });
    ready = true;
    if (running && !suspended) {
      startTickLoop();
    }
    return {
      port: server.address().port,
      hooksPort: hooksServer.address().port,
      sim,
    };
  }

  async function close() {
    stopTickLoop();
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore terminate errors.
      }
    }
    await Promise.all([
      new Promise(r => (wss.close(() => r()))),
      new Promise(r => (server.listening ? server.close(() => r()) : r())),
      new Promise(r => (hooksServer.listening ? hooksServer.close(() => r()) : r())),
    ]);
  }

  return {
    start,
    close,
    sim,
    server,
    hooksServer,
    wss,
    getState: () => ({
      ready,
      running,
      suspended,
      roomId,
      players: sim.players.size,
      skippedSnapshots,
      skippedIdleSnapshots,
      compressOps,
      wireOutBytes,
      jsonOutBytes,
      compress: Boolean(compress),
    }),
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const srv = createMultiplayerServer();
  srv.start()
    .then(info => {
      console.log(`[MultiplayerServer] listening on ws port=${info.port}, hooks=${info.hooksPort}`);
    })
    .catch(err => {
      console.error("[MultiplayerServer] fatal startup error:", err);
      process.exit(1);
    });
  for (const sig of ["SIGTERM", "SIGINT"]) {
    process.on(sig, () => {
      srv.close().finally(() => process.exit(0));
    });
  }
}
