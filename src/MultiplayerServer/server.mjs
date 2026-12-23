import http from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
const rawAfkTimeout = process.env.MP_AFK_TIMEOUT_MS;
const DEFAULT_AFK_TIMEOUT_MS = rawAfkTimeout !== undefined && rawAfkTimeout.trim() !== "" && Number.isFinite(Number(rawAfkTimeout))
  ? Math.max(0, Number(rawAfkTimeout))
  : 900_000;

function stateSignature(player) {
  return {
    mapId: player.mapId,
    x: player.x,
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
  let tickTimer = null;
  let keepaliveTimer = null;

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD_BYTES,
    handleProtocols: protocols => (protocols.size ? [...protocols][0] : false),
  });

  function broadcastToMap(
    mapId,
    payload,
    excludePlayerId = null,
    { volatile = false, origin = null, maxRange = 0 } = {},
  ) {
    const encoded = JSON.stringify(payload);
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
          client.send(encoded);
        } catch {
          // Ignore write failures; keepalive or close handler cleans up.
        }
      }
    }
  }

  function broadcastMapSnapshots(mapId, now) {
    const mapPlayers = sim.getPlayersRawOnMap(mapId);
    const mapCount = mapPlayers.length;
    if (!mapCount) return;

    // Adaptive cadence: keep full 10 Hz for normal maps (<= crowdedMapPlayers),
    // halve snapshot broadcast cadence to 5 Hz on crowded maps (> crowdedMapPlayers).
    if (tickMs >= 80 && crowdedMapPlayers > 0 && mapCount > crowdedMapPlayers && tickCount % 2 === 1) {
      return;
    }

    // Small maps (<= compactMapPlayers): 1 shared full snapshot (100% backward compatible).
    if (mapCount <= compactMapPlayers) {
      broadcastToMap(mapId, sim.getMapSnapshot(mapId, now, { compact: false }), null, { volatile: true });
      return;
    }

    const compactMonsters = sim.getMapCompactMonsters(mapId);
    const roomCount = sim.players.size;

    // Medium maps (compactMapPlayers < N <= aoiMaxPlayers): 1 shared compact snapshot.
    if (mapCount <= aoiMaxPlayers) {
      const compactPlayers = mapPlayers.map(p => sim.serializeCompactPlayer(p));
      const payload = {
        type: "snapshot",
        mapId,
        ts: now,
        compact: true,
        mapPlayerCount: mapCount,
        roomPlayerCount: roomCount,
        players: compactPlayers,
        monsters: compactMonsters,
      };
      broadcastToMap(mapId, payload, null, { volatile: true });
      return;
    }

    // Large crowded maps (N > aoiMaxPlayers): per-client Spatial AOI (nearest K peers)
    // with automatic full-metadata hydration on AOI entry or metaVersion change, plus
    // lightweight 1 Hz minimap coordinates for out-of-AOI classmates.
    const includeMinimap = tickCount % 10 === 0;
    const compactById = new Map();
    for (const p of mapPlayers) {
      compactById.set(p.id, sim.serializeCompactPlayer(p));
    }
    const fullById = new Map();

    for (const viewer of mapPlayers) {
      const client = socketsByPlayerId.get(viewer.id);
      if (!client || client.readyState !== WebSocket.OPEN) continue;
      if (maxSnapshotBufferedBytes > 0 && (client.bufferedAmount || 0) > maxSnapshotBufferedBytes) {
        skippedSnapshots += 1;
        continue;
      }
      const { nearest, rest } = sim.selectNearestPlayers(viewer, mapPlayers, aoiMaxPlayers);
      if (!client._aoiMetaVersions) client._aoiMetaVersions = new Map();
      const nextVersions = new Map();
      const playersOut = [];
      for (const peer of nearest) {
        const ver = peer.metaVersion || 1;
        nextVersions.set(peer.id, ver);
        if (client._aoiMetaVersions.get(peer.id) !== ver) {
          let full = fullById.get(peer.id);
          if (!full) {
            full = sim.serializePlayer(peer);
            fullById.set(peer.id, full);
          }
          playersOut.push(full);
        } else {
          playersOut.push(compactById.get(peer.id));
        }
      }
      client._aoiMetaVersions = nextVersions;

      const msg = {
        type: "snapshot",
        mapId,
        ts: now,
        compact: true,
        aoi: true,
        mapPlayerCount: mapCount,
        roomPlayerCount: roomCount,
        players: playersOut,
        monsters: compactMonsters,
      };
      if (includeMinimap && rest.length) {
        msg.minimap = rest.map(p => [Math.round(p.x), Math.round(p.z)]);
      }
      try {
        client.send(JSON.stringify(msg));
      } catch {
        // Ignore write failures; keepalive or close handler cleans up.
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
        const added = sim.addPlayer({
          playerId: verified.playerId,
          displayName: verified.displayName,
          mapId,
          position: hasHelloPos ? { x: msg.x, z: msg.z } : null,
          nowMs: now,
        });
        if (!added.ok) {
          ws.close(4429, "Room full");
          return;
        }
        const livePlayer = sim.players.get(verified.playerId);
        sim.updatePlayerState(verified.playerId, { ...msg, x: undefined, z: undefined }, now);
        ws._playerId = verified.playerId;
        ws._lastActivityAt = now;
        ws._lastStateSig = livePlayer ? stateSignature(livePlayer) : null;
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
        ws._aoiMetaVersions = new Map(welcomeNearest.map(p => [p.id, p.metaVersion || 1]));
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
        if (welcomeRest.length) {
          welcomePayload.minimap = welcomeRest.map(p => [Math.round(p.x), Math.round(p.z)]);
        }
        if (added.spawnAdjusted) {
          welcomePayload.spawnPosition = { x: serialized.x, z: serialized.z };
        }
        sendWs(ws, welcomePayload);
        broadcastToMap(
          serialized.mapId,
          { type: "player_join", player: serialized, mapPlayerCount: allOnMap.length, roomPlayerCount: sim.players.size },
          serialized.id,
          allOnMap.length > aoiMaxPlayers ? { origin: currentPlayer, maxRange: eventAoiRange } : {},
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
              // When AOI is active (mapCount > aoiMaxPlayers), per-client AOI snapshots already
              // hydrate changed metaVersion on the very next tick, avoiding N^2 meta fan-out.
              if (mapCount <= aoiMaxPlayers) {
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
            mapCount > aoiMaxPlayers ? { origin: player, maxRange: eventAoiRange } : {},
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
            },
            playerId,
            mapCount > aoiMaxPlayers ? { origin, maxRange: eventAoiRange } : {},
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
          const changed = sim.changePlayerMap(playerId, targetMap, { x: msg.x, z: msg.z }, now);
          if (!changed) break;
          ws._lastStateSig = stateSignature(player);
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
          ws._aoiMetaVersions = new Map(syncNearest.map(p => [p.id, p.metaVersion || 1]));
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
          if (syncRest.length) {
            mapSyncPayload.minimap = syncRest.map(p => [Math.round(p.x), Math.round(p.z)]);
          }
          if (changed.spawnAdjusted) {
            mapSyncPayload.spawnPosition = { x: changed.player.x, z: changed.player.z };
          }
          sendWs(ws, mapSyncPayload);
          broadcastToMap(
            changed.nextMap,
            { type: "player_join", player: changed.player, mapPlayerCount: nextMapPlayers.length, roomPlayerCount: sim.players.size },
            playerId,
            nextMapPlayers.length > aoiMaxPlayers ? { origin: player, maxRange: eventAoiRange } : {},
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
    getState: () => ({ ready, running, suspended, roomId, players: sim.players.size, skippedSnapshots }),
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
