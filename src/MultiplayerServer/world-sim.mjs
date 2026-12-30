import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sanitizeDisplayName } from "./auth.mjs";
import {
  BOSS,
  CHESTS,
  MAPS,
  MONSTERS,
  createScenery,
  evaluateSurfaceHeight,
  findMonsterSpawn,
  getRampFootPoint,
  isInsidePlatformOrRampFootprint,
  isMapWalkable,
  isSafePosition,
  isWalkable,
  monsterFor,
  superMonsterProfile,
} from "./game-data.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const dataRoot = existsSync(join(here, "game-data", "layout.js"))
  ? join(here, "game-data")
  : join(here, "..", "..", "web-game", "v2");
const { BUILDINGS, LAKE, RUIN_WALLS, WORLD_LIMIT, onBridge } = await import(
  pathToFileURL(join(dataRoot, "layout.js")).href
);

export const MAP_IDS = Object.freeze(["village", "mountains", "desert", "dungeon", "citadel", "foundry", "archipelago"]);
export const ALLOWED_HEROES = new Set(["daodun", "shiba", "husky", "fox", "robot", "knight"]);
export const ALLOWED_FINISHES = new Set([
  "plain",
  "copper",
  "verdant",
  "gold",
  "solar",
  "crystal",
  "frostpeak",
  "sunspire",
  "vault",
]);
export const ALLOWED_STATES = new Set(["idle", "walk", "run", "attack", "death", "block", "dodge"]);
export const ALLOWED_EMOTES = new Set(["wave", "gg", "help", "boss", "cheer"]);
export const MAX_PLAYERS_PER_ROOM = Math.max(
  50,
  Number(process.env.MP_MAX_PLAYERS_PER_ROOM || 150),
);
export const DEFAULT_AOI_MAX_PLAYERS = Math.max(
  10,
  Number(process.env.MP_AOI_MAX_PLAYERS || 150),
);
export const PLAYER_SPAWN_MIN_SPACING = 4.5;
export const CONTRIBUTOR_WINDOW_MS = 30_000;
export const ULTIMATE_COOLDOWN_MS = 50_000;
export const ULTIMATE_WAVE_WINDOW_MS = 6_000;
const HIT_COOLDOWN_MS = 80;
const GEAR_NAME_RE = /^[A-Za-z0-9 _-]{1,28}$/;
const BUILDING_ID_RE = /^b:(\d+)$/;
const RUIN_ID_RE = /^r:(\d+)$/;
const OBSTACLE_ID_RE = /^o:(\d+)$/;
const MAX_DESTROY_IDS_PER_CALL = 32;

export const MAX_TEAM_SIZE = 4;
export const TEAM_CHAT_MAX_LEN = 160;
export const TEAM_CHAT_MIN_INTERVAL_MS = 700;
const TEAM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TEAM_URL_RE = /(?:https?:\/\/\S+|www\.\S+)/gi;
const TEAM_PROFANITY_RE = /\b(?:fuck(?:ing|er|ed)?|shit(?:ty|head)?|bitch(?:es)?|asshole|bastard|dickhead|cunt|nigger|faggot|retard(?:ed)?)\b/gi;
const CONTROL_STRIP_RE = /[\u0000-\u001F\u007F\u200B-\u200D\uFEFF\u202A-\u202E\u2066-\u2069]/g;

export function generateTeamCode(random = Math.random) {
  let code = "";
  for (let i = 0; i < 4; i += 1) {
    const idx = Math.floor(random() * TEAM_CODE_ALPHABET.length) % TEAM_CODE_ALPHABET.length;
    code += TEAM_CODE_ALPHABET[idx];
  }
  return code;
}

export function sanitizeChatText(raw) {
  if (typeof raw !== "string") return { text: "", filtered: false };
  let text = raw.replace(/[\r\n\t]+/g, " ").replace(CONTROL_STRIP_RE, "").replace(/\s+/g, " ").trim();
  let filtered = false;
  if (TEAM_URL_RE.test(text)) {
    TEAM_URL_RE.lastIndex = 0;
    text = text.replace(TEAM_URL_RE, "[link removed]");
    filtered = true;
  }
  if (TEAM_PROFANITY_RE.test(text)) {
    TEAM_PROFANITY_RE.lastIndex = 0;
    text = text.replace(TEAM_PROFANITY_RE, "***");
    filtered = true;
  }
  if (text.length > TEAM_CHAT_MAX_LEN) {
    text = text.slice(0, TEAM_CHAT_MAX_LEN).trim();
  }
  return { text, filtered };
}

function sanitizeTeamName(rawName, fallback) {
  if (typeof rawName !== "string") return fallback;
  const cleaned = rawName.replace(/[\r\n\t]+/g, " ").replace(CONTROL_STRIP_RE, "").replace(/\s+/g, " ").trim();
  if (cleaned.length < 2) return fallback;
  return cleaned.slice(0, 16).trim() || fallback;
}
const PLAYER_SPAWN_RINGS = Object.freeze([
  { r: 5.5, slots: 8 },
  { r: 9.5, slots: 12 },
  { r: 13.5, slots: 16 },
  { r: 17.5, slots: 20 },
  { r: 22.0, slots: 24 },
  { r: 26.5, slots: 28 },
  { r: 31.0, slots: 32 },
  { r: 36.0, slots: 36 },
]);

function hashString(text) {
  let h = 2166136261;
  const s = String(text || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function round2(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return n === 0 ? 0 : n;
}

function round3(value) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}

function clampCoord(value, limit) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-limit, Math.min(limit, num));
}

function normalizeGearName(value, fallback) {
  const text = typeof value === "string" ? value.trim() : "";
  return GEAR_NAME_RE.test(text) ? text : fallback;
}

const HERO_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHeroColor(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return HERO_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

const STRUCTURE_RECOVER_SECONDS = 20;

export class CoopWorldSim {
  constructor({ random = Math.random, maxPlayers = MAX_PLAYERS_PER_ROOM } = {}) {
    this.random = random;
    this.maxPlayers = Math.max(1, Number(maxPlayers) || MAX_PLAYERS_PER_ROOM);
    this.players = new Map();
    this.maps = new Map();
    this.destroyed = new Map();
    this._destroyedTimers = new Map();
    this.teams = new Map();
    this.teamCodes = new Map();
    this.lastTeamChatAt = new Map();
    this.lastTeamChatText = new Map();
    const scenery = createScenery(71829);
    this._villageTrees = Array.isArray(scenery?.trees)
      ? scenery.trees.filter(t => !isInsidePlatformOrRampFootprint(MAPS.village, t.x, t.z, 3))
      : [];
    for (const mapId of MAP_IDS) {
      this._initMapMonsters(mapId);
    }
  }

  _initMapMonsters(mapId) {
    const map = MAPS[mapId];
    if (!map) return;
    const monsters = [];
    for (let index = 0; index < map.enemies.length; index += 1) {
      const [x, z] = map.enemies[index];
      const kind = monsterFor(mapId, index);
      const elite = mapId !== "village" && index === map.enemies.length - 1;
      const profile = elite ? superMonsterProfile(kind, mapId) : MONSTERS[kind];
      monsters.push(this._createMonster({
        id: index,
        mapId,
        kind,
        boss: false,
        elite,
        profile,
        x,
        z,
      }));
    }
    if (mapId === "village") {
      const bossProfile = {
        ...MONSTERS.Cyclops,
        label: BOSS.name,
        health: 480,
        damage: 16,
        scale: 0.084,
        windup: 1.15,
        cooldown: 1,
      };
      monsters.push(this._createMonster({
        id: map.enemies.length,
        mapId,
        kind: "Cyclops",
        boss: true,
        elite: false,
        profile: bossProfile,
        x: BOSS.x,
        z: BOSS.z,
      }));
    }
    this.maps.set(mapId, monsters);
  }

  _createMonster({ id, mapId, kind, boss, elite, profile, x, z }) {
    const speed = profile.ranged ? 0 : Math.max(3, Math.min(13, (profile.acceleration || 40) / 5));
    const map = MAPS[mapId];
    const initY = map ? evaluateSurfaceHeight(map, x, z, 20).y : 0;
    return {
      id,
      mapId,
      kind,
      label: profile.label || kind,
      boss: Boolean(boss),
      elite: Boolean(elite),
      ranged: Boolean(profile.ranged),
      color: profile.color ?? null,
      profile,
      speed,
      x,
      y: initY,
      z,
      vy: 0,
      grounded: true,
      _rampSteer: null,
      yaw: this.random() * Math.PI * 2,
      state: "idle",
      alive: true,
      hp: profile.health,
      maxHp: profile.health,
      damage: profile.damage,
      windupRemaining: 0,
      cooldownRemaining: 0,
      respawnRemaining: 0,
      targetPlayerId: null,
      aim: null,
      slowRemaining: 0,
      contributors: new Map(),
      stateVersion: 1,
      metaVersion: 1,
    };
  }

  _isValidStructureId(mapId, id) {
    if (typeof id !== "string" || !id || !MAP_IDS.includes(mapId)) return false;
    if (mapId === "village") {
      if (id === "fountain") return true;
      const bMatch = BUILDING_ID_RE.exec(id);
      if (bMatch) {
        const idx = Number(bMatch[1]);
        return String(idx) === bMatch[1] && idx >= 0 && idx < BUILDINGS.length;
      }
      const rMatch = RUIN_ID_RE.exec(id);
      if (rMatch) {
        const idx = Number(rMatch[1]);
        return String(idx) === rMatch[1] && idx >= 0 && idx < RUIN_WALLS.length;
      }
      return false;
    }
    const oMatch = OBSTACLE_ID_RE.exec(id);
    if (!oMatch) return false;
    const idx = Number(oMatch[1]);
    const map = MAPS[mapId];
    if (String(idx) !== oMatch[1] || !map || idx < 0 || idx >= map.obstacles.length) return false;
    if (mapId === "dungeon") {
      const obs = map.obstacles[idx];
      if (Math.abs(obs.x) >= 145 || Math.abs(obs.z) >= 145) return false;
    }
    return true;
  }

  markDestroyed(mapId, ids) {
    if (!MAP_IDS.includes(mapId) || !Array.isArray(ids) || !ids.length) return [];
    let set = this.destroyed.get(mapId);
    if (!set) {
      set = new Set();
      this.destroyed.set(mapId, set);
    }
    let timers = this._destroyedTimers.get(mapId);
    if (!timers) {
      timers = new Map();
      this._destroyedTimers.set(mapId, timers);
    }
    const newly = [];
    const limit = Math.min(ids.length, MAX_DESTROY_IDS_PER_CALL);
    for (let i = 0; i < limit; i += 1) {
      const id = ids[i];
      if (!this._isValidStructureId(mapId, id) || set.has(id)) continue;
      set.add(id);
      timers.set(id, STRUCTURE_RECOVER_SECONDS);
      newly.push(id);
    }
    return newly;
  }

  getDestroyedIds(mapId) {
    const set = this.destroyed.get(mapId);
    return set ? [...set] : [];
  }

  canWalk(mapId, x, z) {
    const map = MAPS[mapId];
    if (!map || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const destroyedSet = this.destroyed.get(mapId);
    const margin = 1.5;
    if (mapId === "village") {
      if (CHESTS.some(chest => Math.hypot(x - chest.x, z - chest.z) < 2)) return false;
      if (!destroyedSet || destroyedSet.size === 0) {
        return isWalkable(x, z, margin, this._villageTrees);
      }
      if (Math.abs(x) > WORLD_LIMIT - margin || Math.abs(z) > WORLD_LIMIT - margin) {
        return false;
      }
      for (let i = 0; i < BUILDINGS.length; i += 1) {
        const b = BUILDINGS[i];
        if (!b.destroyed && !destroyedSet.has(`b:${i}`) &&
            Math.abs(x - b.x) < 8 + margin && Math.abs(z - b.z) < 8 + margin) {
          return false;
        }
      }
      if (!destroyedSet.has("fountain") && Math.hypot(x, z + 7) < 4.5 + margin) return false;
      const inLake = ((x - LAKE.x) / (LAKE.rx + margin)) ** 2 +
        ((z - LAKE.z) / (LAKE.rz + margin)) ** 2 < 1;
      if (inLake && !onBridge(x, z, margin)) return false;
      if (this._villageTrees.some(tree => !tree.destroyed && Math.hypot(x - tree.x, z - tree.z) < margin + tree.scale)) {
        return false;
      }
      for (let i = 0; i < RUIN_WALLS.length; i += 1) {
        const wall = RUIN_WALLS[i];
        if (wall.destroyed || destroyedSet.has(`r:${i}`)) continue;
        const dx = Math.abs(x - wall.x);
        const dz = Math.abs(z - wall.z);
        const blocked = wall.rotation === 0
          ? dx < 5 + margin && dz < 0.8 + margin
          : dx < 0.8 + margin && dz < 5 + margin;
        if (blocked) return false;
      }
      return true;
    }
    if (!destroyedSet || destroyedSet.size === 0) {
      return isMapWalkable(map, x, z, margin);
    }
    if (Math.abs(x) > map.limit - margin || Math.abs(z) > map.limit - margin) return false;
    const circular = mapId === "mountains";
    for (let i = 0; i < map.obstacles.length; i += 1) {
      const b = map.obstacles[i];
      if (b.destroyed || destroyedSet.has(`o:${i}`)) continue;
      const rx = b.width / 2 + margin;
      const rz = b.depth / 2 + margin;
      if (circular) {
        if (((x - b.x) / rx) ** 2 + ((z - b.z) / rz) ** 2 < 1) return false;
      } else if (Math.abs(x - b.x) < rx && Math.abs(z - b.z) < rz) {
        return false;
      }
    }
    return true;
  }

  isSafe(mapId, x, z) {
    const map = MAPS[mapId];
    if (!map) return true;
    if (mapId === "village") {
      return Math.abs(x) < 62 && Math.abs(z) < 50;
    }
    return isSafePosition(map, x, z);
  }

  hasClearShot(mapId, from, to) {
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    if (!Number.isFinite(distance)) return false;
    const steps = Math.max(1, Math.min(50, Math.ceil(distance / 1.0)));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const x = from.x + (to.x - from.x) * t;
      const z = from.z + (to.z - from.z) * t;
      if (!this.canWalk(mapId, x, z)) return false;
    }
    return true;
  }

  resolvePlayerSpawn(mapId, anchor = null, excludePlayerId = null) {
    const map = MAPS[mapId];
    if (!map) return { x: 0, y: 0, z: 20, adjusted: false };
    const [defX, defZ] = map.spawn || [0, 20];
    const limit = map.limit ?? 165;
    const ax = Number.isFinite(Number(anchor?.x)) ? clampCoord(anchor.x, limit) : defX;
    const az = Number.isFinite(Number(anchor?.z)) ? clampCoord(anchor.z, limit) : defZ;
    const hasAnchorY = anchor && anchor.y !== undefined && anchor.y !== null && Number.isFinite(Number(anchor.y));
    const resolveY = (rx, rz, adjusted) => {
      if (!adjusted && hasAnchorY) {
        return round2(Math.max(0, Math.min(120, Number(anchor.y))));
      }
      return round2(evaluateSurfaceHeight(map, rx, rz, 20).y);
    };

    const others = [];
    for (const p of this.players.values()) {
      if (p.mapId === mapId && p.id !== excludePlayerId) others.push(p);
    }
    const guides = Array.isArray(map.guides) ? map.guides : [];
    const nearDefaultSpawn = Math.hypot(ax - defX, az - defZ) <= 2.0;

    const isClear = (cx, cz, spacing, requireSafe, checkGuides) => (
      this.canWalk(mapId, cx, cz) &&
      (!requireSafe || this.isSafe(mapId, cx, cz)) &&
      others.every(p => Math.hypot(cx - p.x, cz - p.z) >= spacing) &&
      (!checkGuides || guides.every(g => Math.hypot(cx - g.x, cz - g.z) >= 3.0))
    );

    if (isClear(ax, az, PLAYER_SPAWN_MIN_SPACING, false, nearDefaultSpawn)) {
      const rx = round2(ax);
      const rz = round2(az);
      return { x: rx, y: resolveY(rx, rz, false), z: rz, adjusted: false };
    }

    const anchorSafe = this.isSafe(mapId, ax, az);
    const seed = hashString(excludePlayerId);
    for (const [spacing, requireSafe] of [
      [PLAYER_SPAWN_MIN_SPACING, anchorSafe],
      [2.5, anchorSafe],
      [2.5, false],
    ]) {
      for (const ring of PLAYER_SPAWN_RINGS) {
        const startSlot = seed % ring.slots;
        for (let i = 0; i < ring.slots; i += 1) {
          const angle = ((startSlot + i) / ring.slots) * Math.PI * 2;
          const cx = round2(clampCoord(ax + Math.cos(angle) * ring.r, limit));
          const cz = round2(clampCoord(az + Math.sin(angle) * ring.r, limit));
          if (isClear(cx, cz, spacing, requireSafe, true)) {
            return { x: cx, y: resolveY(cx, cz, true), z: cz, adjusted: true };
          }
        }
      }
    }
    const rx = round2(ax);
    const rz = round2(az);
    return { x: rx, y: resolveY(rx, rz, false), z: rz, adjusted: false };
  }

  addPlayer({ playerId, displayName, mapId = "village", position = null, nowMs = Date.now() }) {
    if (!this.players.has(playerId) && this.players.size >= this.maxPlayers) {
      return { ok: false, reason: "ROOM_FULL" };
    }
    const normalizedMap = MAP_IDS.includes(mapId) ? mapId : "village";
    const resolved = this.resolvePlayerSpawn(normalizedMap, position, playerId);
    const player = {
      id: playerId,
      name: sanitizeDisplayName(displayName, playerId),
      mapId: normalizedMap,
      teamId: null,
      hero: "daodun",
      heroColor: null,
      weapon: "Sword",
      shield: "Shield_Round",
      finish: "plain",
      state: "idle",
      x: resolved.x,
      y: resolved.y,
      z: resolved.z,
      yaw: Math.PI,
      hp: 100,
      maxHp: 100,
      metaVersion: 1,
      stateVersion: 1,
      lastHitByMonster: new Map(),
      lastUltimateStartMs: 0,
      joinedAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    this.players.set(playerId, player);
    return { ok: true, player: this.serializePlayer(player), spawnAdjusted: resolved.adjusted };
  }

  removePlayer(playerId) {
    const existing = this.players.get(playerId);
    if (!existing) return null;
    const left = this.leaveTeam(playerId);
    this.lastTeamChatAt.delete(playerId);
    this.lastTeamChatText.delete(playerId);
    this.players.delete(playerId);
    const serialized = this.serializePlayer(existing);
    if (left.team) {
      serialized.remainingTeam = left.team;
    }
    return serialized;
  }

  _serializeTeam(team) {
    if (!team) return null;
    const members = [];
    for (const pid of team.members) {
      const p = this.players.get(pid);
      if (p) members.push({ playerId: p.id, name: p.name, mapId: p.mapId });
    }
    return {
      id: team.id,
      name: team.name,
      code: team.code,
      leaderId: team.leaderId,
      members,
    };
  }

  getTeamSnapshotForPlayer(playerId) {
    const player = this.players.get(playerId);
    if (!player || !player.teamId) return null;
    return this._serializeTeam(this.teams.get(player.teamId) || null);
  }

  createTeam(playerId, rawName = "") {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: "not_found", message: "Player not found.", team: null, prevTeam: null };
    const left = this.leaveTeam(playerId);
    let code = generateTeamCode(this.random);
    for (let i = 0; i < 32 && this.teamCodes.has(code); i += 1) {
      code = generateTeamCode(this.random);
    }
    const name = sanitizeTeamName(rawName, `Team ${code}`);
    const id = `team-${code.toLowerCase()}-${Date.now().toString(36)}`;
    const team = {
      id,
      name,
      code,
      leaderId: playerId,
      members: new Set([playerId]),
    };
    this.teams.set(id, team);
    this.teamCodes.set(code, id);
    player.teamId = id;
    return { ok: true, team: this._serializeTeam(team), prevTeam: left.team };
  }

  joinTeamByCode(playerId, rawCode) {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: "not_found", message: "Player not found.", team: null, prevTeam: null };
    const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
    const teamId = code ? this.teamCodes.get(code) : null;
    const team = teamId ? this.teams.get(teamId) : null;
    if (!team) {
      return { ok: false, error: "not_found", message: "Team code not found.", team: null, prevTeam: null };
    }
    if (team.members.has(playerId)) {
      return { ok: true, team: this._serializeTeam(team), prevTeam: null };
    }
    if (team.members.size >= MAX_TEAM_SIZE) {
      return { ok: false, error: "full", message: "That team is full (max 4 players).", team: null, prevTeam: null };
    }
    const left = this.leaveTeam(playerId);
    team.members.add(playerId);
    player.teamId = team.id;
    return { ok: true, team: this._serializeTeam(team), prevTeam: left.team };
  }

  leaveTeam(playerId) {
    const player = this.players.get(playerId);
    if (!player || !player.teamId) return { ok: true, team: null };
    const teamId = player.teamId;
    player.teamId = null;
    const team = this.teams.get(teamId);
    if (!team) return { ok: true, team: null };
    team.members.delete(playerId);
    if (team.members.size === 0) {
      this.teams.delete(teamId);
      this.teamCodes.delete(team.code);
      return { ok: true, team: null };
    }
    if (team.leaderId === playerId) {
      team.leaderId = team.members.values().next().value;
    }
    return { ok: true, team: this._serializeTeam(team) };
  }

  canSendTeamChat(playerId, text, nowMs = Date.now()) {
    const player = this.players.get(playerId);
    if (!player || !player.teamId || !this.teams.has(player.teamId)) {
      return { ok: false, error: "no_team" };
    }
    const norm = typeof text === "string" ? text.trim().toLowerCase() : "";
    if (!norm) return { ok: false, error: "empty" };
    const lastAt = this.lastTeamChatAt.get(playerId) || 0;
    if (lastAt > 0 && nowMs - lastAt < TEAM_CHAT_MIN_INTERVAL_MS) {
      return { ok: false, error: "rate_limited" };
    }
    const prev = this.lastTeamChatText.get(playerId);
    const nextCount = prev && prev.text === norm ? prev.count + 1 : 1;
    if (nextCount >= 3) {
      return { ok: false, error: "duplicate_spam" };
    }
    this.lastTeamChatAt.set(playerId, nowMs);
    this.lastTeamChatText.set(playerId, { text: norm, count: nextCount });
    return { ok: true };
  }

  updatePlayerState(playerId, msg, nowMs = Date.now()) {
    const player = this.players.get(playerId);
    if (!player) return null;
    if (typeof msg.mapId === "string" && MAP_IDS.includes(msg.mapId) && msg.mapId !== player.mapId) {
      return null;
    }
    const limit = MAPS[player.mapId]?.limit ?? 165;
    const prevX = round2(player.x);
    const prevY = round2(player.y);
    const prevZ = round2(player.z);
    const prevYaw = round3(player.yaw);
    const prevState = player.state;
    const prevHp = player.hp;
    if (msg.x !== undefined) player.x = clampCoord(msg.x, limit);
    if (msg.y !== undefined && msg.y !== null && Number.isFinite(Number(msg.y))) {
      player.y = Math.max(0, Math.min(120, Number(msg.y)));
    }
    if (msg.z !== undefined) player.z = clampCoord(msg.z, limit);
    if (Number.isFinite(Number(msg.yaw))) {
      player.yaw = ((Number(msg.yaw) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    }
    const prevHero = player.hero;
    const prevHeroColor = player.heroColor;
    const prevWeapon = player.weapon;
    const prevShield = player.shield;
    const prevFinish = player.finish;
    const prevMaxHp = player.maxHp;
    if (typeof msg.hero === "string" && ALLOWED_HEROES.has(msg.hero)) player.hero = msg.hero;
    if (msg.heroColor !== undefined) player.heroColor = sanitizeHeroColor(msg.heroColor);
    if (msg.weapon !== undefined) player.weapon = normalizeGearName(msg.weapon, player.weapon);
    if (msg.shield !== undefined) player.shield = normalizeGearName(msg.shield, player.shield);
    if (typeof msg.finish === "string" && ALLOWED_FINISHES.has(msg.finish)) player.finish = msg.finish;
    if (typeof msg.state === "string" && ALLOWED_STATES.has(msg.state)) player.state = msg.state;
    if (msg.voiceTask !== undefined) {
      player.voiceTask = Boolean(msg.voiceTask);
    }
    const maxHp = Number(msg.maxHp);
    if (Number.isFinite(maxHp) && maxHp >= 1 && maxHp <= 1000) {
      player.maxHp = Math.round(maxHp);
    }
    const hp = Number(msg.hp);
    if (Number.isFinite(hp) && hp >= 0) {
      player.hp = Math.min(player.maxHp, Math.round(hp));
    }
    const metaChanged =
      player.hero !== prevHero ||
      player.heroColor !== prevHeroColor ||
      player.weapon !== prevWeapon ||
      player.shield !== prevShield ||
      player.finish !== prevFinish ||
      player.maxHp !== prevMaxHp;
    if (metaChanged) {
      player.metaVersion = (player.metaVersion || 1) + 1;
    }
    if (
      metaChanged ||
      round2(player.x) !== prevX ||
      round2(player.y) !== prevY ||
      round2(player.z) !== prevZ ||
      round3(player.yaw) !== prevYaw ||
      player.state !== prevState ||
      player.hp !== prevHp
    ) {
      player.stateVersion = (player.stateVersion || 1) + 1;
    }
    player.updatedAtMs = nowMs;
    return player;
  }

  changePlayerMap(playerId, mapId, position = null, nowMs = Date.now()) {
    const player = this.players.get(playerId);
    if (!player || !MAP_IDS.includes(mapId)) return null;
    const prevMap = player.mapId;
    const resolved = this.resolvePlayerSpawn(mapId, position, playerId);
    player.mapId = mapId;
    player.x = resolved.x;
    player.y = resolved.y;
    player.z = resolved.z;
    player.state = "idle";
    player.stateVersion = (player.stateVersion || 1) + 1;
    player.updatedAtMs = nowMs;
    return { prevMap, nextMap: mapId, player: this.serializePlayer(player), spawnAdjusted: resolved.adjusted };
  }

  getPlayersRawOnMap(mapId) {
    const list = [];
    for (const player of this.players.values()) {
      if (player.mapId === mapId) list.push(player);
    }
    return list;
  }

  getPlayersOnMap(mapId) {
    return this.getPlayersRawOnMap(mapId).map(p => this.serializePlayer(p));
  }

  serializePlayer(player) {
    return {
      id: player.id,
      name: player.name,
      mapId: player.mapId,
      hero: player.hero,
      heroColor: player.heroColor ?? null,
      weapon: player.weapon,
      shield: player.shield,
      finish: player.finish,
      state: player.state,
      x: round2(player.x),
      y: round2(player.y),
      z: round2(player.z),
      yaw: round3(player.yaw),
      hp: player.hp,
      maxHp: player.maxHp,
    };
  }

  serializeCompactPlayer(player) {
    return {
      id: player.id,
      state: player.state,
      x: round2(player.x),
      y: round2(player.y),
      z: round2(player.z),
      yaw: round3(player.yaw),
      hp: player.hp,
    };
  }

  serializeMonster(monster) {
    return {
      id: monster.id,
      kind: monster.kind,
      label: monster.label,
      boss: monster.boss,
      elite: monster.elite,
      ranged: monster.ranged,
      x: round2(monster.x),
      y: round2(monster.y),
      z: round2(monster.z),
      yaw: round3(monster.yaw),
      hp: Math.max(0, Math.ceil(monster.hp)),
      maxHp: Math.max(1, Math.ceil(monster.maxHp)),
      alive: monster.alive,
      state: monster.state,
    };
  }

  serializeCompactMonster(monster) {
    return {
      id: monster.id,
      x: round2(monster.x),
      y: round2(monster.y),
      z: round2(monster.z),
      yaw: round3(monster.yaw),
      hp: Math.max(0, Math.ceil(monster.hp)),
      alive: monster.alive,
      state: monster.state,
    };
  }

  getMapMonsters(mapId) {
    const monsters = this.maps.get(mapId) || [];
    return monsters.map(m => this.serializeMonster(m));
  }

  getMapCompactMonsters(mapId) {
    const monsters = this.maps.get(mapId) || [];
    return monsters.map(m => this.serializeCompactMonster(m));
  }

  selectNearestPlayers(viewer, mapPlayers, maxPeers = DEFAULT_AOI_MAX_PLAYERS) {
    if (mapPlayers.length <= maxPeers) {
      return { nearest: mapPlayers, rest: [] };
    }
    const vx = viewer.x;
    const vz = viewer.z;
    const scored = [];
    for (const p of mapPlayers) {
      if (p.id === viewer.id) continue;
      const dx = p.x - vx;
      const dz = p.z - vz;
      scored.push({ player: p, distSq: dx * dx + dz * dz });
    }
    scored.sort((a, b) => a.distSq - b.distSq);
    const peerLimit = Math.max(1, maxPeers - 1);
    const nearest = [viewer];
    const rest = [];
    for (let i = 0; i < scored.length; i += 1) {
      if (i < peerLimit) nearest.push(scored[i].player);
      else rest.push(scored[i].player);
    }
    return { nearest, rest };
  }

  getMapSnapshot(mapId, nowMs = Date.now(), { compact = false } = {}) {
    const mapPlayers = this.getPlayersRawOnMap(mapId);
    return {
      type: "snapshot",
      mapId,
      ts: nowMs,
      mapPlayerCount: mapPlayers.length,
      roomPlayerCount: this.players.size,
      players: mapPlayers.map(p => (compact ? this.serializeCompactPlayer(p) : this.serializePlayer(p))),
      monsters: compact ? this.getMapCompactMonsters(mapId) : this.getMapMonsters(mapId),
    };
  }

  activeMapIds() {
    const active = new Set();
    for (const player of this.players.values()) {
      active.add(player.mapId);
    }
    return [...active];
  }

  _pruneContributors(monster, nowMs) {
    for (const [contributorId, ts] of monster.contributors.entries()) {
      if (nowMs - ts > CONTRIBUTOR_WINDOW_MS || !this.players.has(contributorId)) {
        monster.contributors.delete(contributorId);
      }
    }
  }

  applyMonsterHit(playerId, payload = {}, nowMs = Date.now()) {
    const player = this.players.get(playerId);
    if (!player || player.hp <= 0) {
      return { ok: false, reason: "PLAYER_UNAVAILABLE" };
    }
    const mapId = typeof payload.mapId === "string" ? payload.mapId : player.mapId;
    if (mapId !== player.mapId) {
      return { ok: false, reason: "MAP_MISMATCH" };
    }
    const monsterId = Number(payload.monsterId);
    const monsters = this.maps.get(player.mapId) || [];
    const monster = Number.isInteger(monsterId) ? monsters[monsterId] : null;
    if (!monster || !monster.alive) {
      return { ok: false, reason: "MONSTER_DEAD_OR_MISSING" };
    }
    const kind = payload.kind === "ultimate" ? "ultimate" : payload.kind === "magic" ? "magic" : "melee";
    const lastMonsterHitAt = player.lastHitByMonster.get(monster.id) || 0;
    if (kind !== "ultimate" && nowMs - lastMonsterHitAt < HIT_COOLDOWN_MS) {
      return { ok: false, reason: "RATE_LIMITED" };
    }
    const distance = Math.hypot(monster.x - player.x, monster.z - player.z);
    const verticalDiff = Math.abs((monster.y || 0) - (player.y || 0));
    const maxRange = kind === "melee" ? 16 : 140;
    const maxVertical = kind === "ultimate" ? 60 : kind === "magic" ? 55 : 5.0;
    if (distance > maxRange || verticalDiff > maxVertical) {
      return { ok: false, reason: "OUT_OF_RANGE" };
    }

    let appliedDamage = Number(payload.damage);
    if (kind === "ultimate") {
      const sinceUltimate = nowMs - (player.lastUltimateStartMs || 0);
      if (player.lastUltimateStartMs > 0 &&
          sinceUltimate > ULTIMATE_WAVE_WINDOW_MS &&
          sinceUltimate < ULTIMATE_COOLDOWN_MS) {
        return { ok: false, reason: "ULTIMATE_COOLDOWN" };
      }
      if (player.lastUltimateStartMs === 0 || sinceUltimate >= ULTIMATE_COOLDOWN_MS) {
        player.lastUltimateStartMs = nowMs;
      }
      appliedDamage = Math.max(1, Math.ceil(monster.hp));
    } else {
      if (!Number.isFinite(appliedDamage) || appliedDamage <= 0) {
        return { ok: false, reason: "INVALID_DAMAGE" };
      }
      appliedDamage = Math.min(700, Math.max(1, Math.round(appliedDamage)));
      player.lastHitByMonster.set(monster.id, nowMs);
    }

    this._pruneContributors(monster, nowMs);
    monster.contributors.set(player.id, nowMs);

    const slow = Number(payload.slow);
    if (Number.isFinite(slow) && slow > 0) {
      monster.slowRemaining = Math.max(monster.slowRemaining, Math.min(6, slow));
    }
    const pushDistance = Number(payload.push);
    if (Number.isFinite(pushDistance) && pushDistance > 0 && !monster.ranged) {
      const map = MAPS[monster.mapId];
      const clampedPush = Math.min(12, pushDistance);
      const fromX = Number.isFinite(Number(payload.fromX)) ? Number(payload.fromX) : player.x;
      const fromZ = Number.isFinite(Number(payload.fromZ)) ? Number(payload.fromZ) : player.z;
      const dx = monster.x - fromX;
      const dz = monster.z - fromZ;
      const len = Math.hypot(dx, dz) || 1;
      let curX = monster.x;
      let curZ = monster.z;
      let curY = monster.y || 0;
      let fellOff = !monster.grounded;
      const steps = Math.max(1, Math.ceil(clampedPush / 0.5));
      for (let i = 0; i < steps; i += 1) {
        const nextX = curX + (dx / len) * 0.5;
        const nextZ = curZ + (dz / len) * 0.5;
        if (!this.canWalk(monster.mapId, nextX, nextZ) || this.isSafe(monster.mapId, nextX, nextZ)) break;
        const nextSurf = map ? evaluateSurfaceHeight(map, nextX, nextZ, curY) : { y: 0 };
        const stepDy = nextSurf.y - curY;
        if (stepDy > 1.8) break;
        curX = nextX;
        curZ = nextZ;
        if (!fellOff) {
          if (stepDy < -1.2) {
            fellOff = true;
          } else {
            curY = Math.max(0, nextSurf.y);
          }
        }
      }
      monster.x = curX;
      monster.z = curZ;
      monster.y = curY;
      if (fellOff) {
        monster.grounded = false;
        monster.vy = 0;
      }
    }

    monster.hp = Math.max(0, monster.hp - appliedDamage);
    monster.stateVersion = (monster.stateVersion || 1) + 1;
    const damagedEvent = {
      type: "monster_damaged",
      mapId: monster.mapId,
      monsterId: monster.id,
      attackerId: player.id,
      attackerName: player.name,
      damage: appliedDamage,
      hp: Math.ceil(monster.hp),
      maxHp: Math.ceil(monster.maxHp),
      x: round2(monster.x),
      y: round2(monster.y),
      z: round2(monster.z),
    };

    if (monster.hp > 0) {
      return { ok: true, damagedEvent, killedEvent: null };
    }

    monster.alive = false;
    monster.hp = 0;
    monster.state = "death";
    monster.windupRemaining = 0;
    monster.targetPlayerId = null;
    monster.aim = null;
    monster.slowRemaining = 0;
    monster.respawnRemaining = monster.boss ? 30 : 8 + this.random() * 7;

    this._pruneContributors(monster, nowMs);
    const contributors = [...monster.contributors.keys()];
    if (!contributors.includes(player.id)) contributors.push(player.id);
    monster.contributors.clear();

    const killedEvent = {
      type: "monster_killed",
      mapId: monster.mapId,
      monsterId: monster.id,
      kind: monster.kind,
      label: monster.label,
      boss: monster.boss,
      elite: monster.elite,
      killerId: player.id,
      killerName: player.name,
      contributors,
      x: round2(monster.x),
      y: round2(monster.y),
      z: round2(monster.z),
    };
    return { ok: true, damagedEvent, killedEvent };
  }

  _respawnMonster(monster, playersOnMap) {
    const map = MAPS[monster.mapId];
    if (!map) return false;
    let position = null;
    if (monster.boss && monster.mapId === "village") {
      position = { x: BOSS.x, z: BOSS.z };
    } else {
      const monsters = this.maps.get(monster.mapId) || [];
      const occupied = [
        ...monsters.filter(other => other !== monster && other.alive).map(m => ({ x: m.x, z: m.z })),
        ...playersOnMap.map(p => ({ x: p.x, z: p.z })),
      ];
      const anchor = playersOnMap[0] || { x: map.spawn[0], z: map.spawn[1] };
      const extent = monster.mapId === "village" ? 145 : map.limit - 20;
      position = findMonsterSpawn({
        canWalk: (x, z) => this.canWalk(monster.mapId, x, z),
        player: anchor,
        occupied,
        random: this.random,
        extent,
        isSafe: (x, z) => this.isSafe(monster.mapId, x, z),
      });
      if (!position) return false;
    }

    const scaleBoost = (monster.boss || monster.elite)
      ? 1 + 0.25 * Math.min(6, Math.max(0, playersOnMap.length - 1))
      : 1;
    monster.maxHp = Math.round(monster.profile.health * scaleBoost);
    monster.hp = monster.maxHp;
    monster.damage = monster.profile.damage;
    monster.alive = true;
    monster.state = "idle";
    monster.x = position.x;
    monster.y = evaluateSurfaceHeight(map, position.x, position.z, 20).y;
    monster.z = position.z;
    monster.vy = 0;
    monster.grounded = true;
    monster._rampSteer = null;
    monster.yaw = this.random() * Math.PI * 2;
    monster.windupRemaining = 0;
    monster.cooldownRemaining = 0;
    monster.respawnRemaining = 0;
    monster.targetPlayerId = null;
    monster.aim = null;
    monster.slowRemaining = 0;
    monster.contributors.clear();
    monster.stateVersion = (monster.stateVersion || 1) + 1;
    monster.metaVersion = (monster.metaVersion || 1) + 1;
    return true;
  }

  _stepMonsterGravityOnly(map, monster, clampedDt) {
    if (monster.grounded) return;
    const subSteps = 2;
    const subDt = clampedDt / subSteps;
    for (let s = 0; s < subSteps; s += 1) {
      if (monster.grounded) break;
      monster.vy -= 56 * subDt;
      monster.y += monster.vy * subDt;
      if (monster.y < 0) monster.y = 0;
      const land = map ? evaluateSurfaceHeight(map, monster.x, monster.z, monster.y) : { y: 0 };
      if ((monster.vy <= 0 && monster.y <= land.y) || monster.y <= 0) {
        monster.y = Math.max(0, land.y);
        monster.vy = 0;
        monster.grounded = true;
      }
    }
  }

  _findNearestRampSteer(map, monster) {
    if (!Array.isArray(map?.ramps) || !map.ramps.length) return null;
    let best = null;
    let bestDist = 45;
    for (const r of map.ramps) {
      const foot = getRampFootPoint(r);
      if (Math.abs(foot.y - monster.y) > 2.0) continue;
      if ((r.yEnd ?? 0) <= monster.y + 0.5) continue;
      const d = Math.hypot(foot.x - monster.x, foot.z - monster.z);
      if (d <= bestDist) {
        bestDist = d;
        const halfLen = (r.length || 0) / 2;
        let topX = r.x;
        let topZ = r.z;
        if (r.dir === "N") topZ = r.z - halfLen;
        else if (r.dir === "S") topZ = r.z + halfLen;
        else if (r.dir === "E") topX = r.x + halfLen;
        else if (r.dir === "W") topX = r.x - halfLen;
        best = {
          rampId: r.id,
          footX: foot.x,
          footZ: foot.z,
          topX,
          topZ,
          targetY: r.yEnd ?? 0,
          reachedFoot: d <= 2.2,
          ttl: 5.0,
        };
      }
    }
    return best;
  }

  _tryGroundedSlide(mapId, map, monster, candX, candZ, dirX, dirZ, wantStep) {
    const candidates = [
      [candX, monster.z],
      [monster.x, candZ],
      [monster.x - dirZ * wantStep, monster.z + dirX * wantStep],
      [monster.x + dirZ * wantStep, monster.z - dirX * wantStep],
    ];
    if (monster._rampSteer) {
      const sx = monster._rampSteer.footX;
      const sz = monster._rampSteer.footZ;
      candidates.sort((a, b) => Math.hypot(a[0] - sx, a[1] - sz) - Math.hypot(b[0] - sx, b[1] - sz));
    }
    for (const [cx, cz] of candidates) {
      if (Math.hypot(cx - monster.x, cz - monster.z) < 0.005) continue;
      if (!this.canWalk(mapId, cx, cz) || this.isSafe(mapId, cx, cz)) continue;
      const surf = map ? evaluateSurfaceHeight(map, cx, cz, monster.y) : { y: 0 };
      const dy = surf.y - monster.y;
      if (dy <= 1.8 && dy >= -1.2) {
        monster.x = cx;
        monster.z = cz;
        monster.y = Math.max(0, surf.y);
        return true;
      }
    }
    return false;
  }

  _stepSingleMonster(mapId, monster, mapPlayers, activePlayers, clampedDt, nowMs, attacks, respawns) {
    const map = MAPS[mapId];
    if (!monster.alive) {
      if (monster.respawnRemaining > 0) {
        monster.respawnRemaining = Math.max(0, monster.respawnRemaining - clampedDt);
      }
      if (monster.respawnRemaining <= 0) {
        if (this._respawnMonster(monster, mapPlayers)) {
          respawns.push({
            type: "monster_respawn",
            mapId,
            monsterId: monster.id,
            x: round2(monster.x),
            y: round2(monster.y),
            z: round2(monster.z),
            hp: monster.hp,
            maxHp: monster.maxHp,
          });
        } else {
          monster.respawnRemaining = 1;
        }
      }
      return;
    }

    if (mapPlayers.length === 0) {
      monster.state = "idle";
      monster.windupRemaining = 0;
      monster.targetPlayerId = null;
      monster._rampSteer = null;
      this._stepMonsterGravityOnly(map, monster, clampedDt);
      return;
    }

    let effectiveDt = clampedDt;
    if (monster.slowRemaining > 0) {
      monster.slowRemaining = Math.max(0, monster.slowRemaining - clampedDt);
      effectiveDt *= 0.4;
    }
    if (monster.cooldownRemaining > 0) {
      monster.cooldownRemaining = Math.max(0, monster.cooldownRemaining - clampedDt);
    }

    let nearest = null;
    let nearestDist = Infinity;
    for (const p of activePlayers) {
      if (monster.boss && Math.hypot(p.x - BOSS.x, p.z - BOSS.z) > 28) continue;
      const d = Math.hypot(p.x - monster.x, p.z - monster.z);
      if (d <= 36 && d < nearestDist) {
        nearest = p;
        nearestDist = d;
      }
    }

    if (monster.windupRemaining > 0) {
      this._stepMonsterGravityOnly(map, monster, clampedDt);
      monster.windupRemaining = Math.max(0, monster.windupRemaining - clampedDt);
      monster.state = "attack";
      if (monster.windupRemaining <= 0) {
        const targetPlayer = this.players.get(monster.targetPlayerId);
        const stillOnMap = targetPlayer && targetPlayer.mapId === mapId &&
          targetPlayer.hp > 0 && !targetPlayer.voiceTask && !this.isSafe(mapId, targetPlayer.x, targetPlayer.z);
        const distNow = stillOnMap
          ? Math.hypot(targetPlayer.x - monster.x, targetPlayer.z - monster.z)
          : Infinity;
        const verticalDiff = stillOnMap
          ? Math.abs((targetPlayer.y || 0) - (monster.y || 0))
          : Infinity;
        const aim = monster.aim || (stillOnMap ? { x: targetPlayer.x, y: targetPlayer.y || 0, z: targetPlayer.z } : null);
        const canHit = monster.ranged
          ? Boolean(aim && stillOnMap && verticalDiff <= 24)
          : Boolean(stillOnMap && distNow <= monster.profile.reach + 1.5 &&
            verticalDiff <= 5.0 &&
            this.hasClearShot(mapId, monster, targetPlayer));
        if (canHit && aim) {
          attacks.push({
            type: "monster_attack",
            mapId,
            monsterId: monster.id,
            kind: monster.kind,
            elite: monster.elite,
            boss: monster.boss,
            ranged: monster.ranged,
            targetPlayerId: targetPlayer.id,
            origin: { x: round2(monster.x), y: round2(monster.y), z: round2(monster.z) },
            aim: { x: round2(aim.x), y: round2(aim.y), z: round2(aim.z) },
            damage: monster.damage,
            ts: nowMs,
          });
        }
        monster.cooldownRemaining = monster.profile.cooldown;
        monster.windupRemaining = 0;
        monster.targetPlayerId = null;
        monster.aim = null;
        monster.state = "idle";
      }
      return;
    }

    if (!nearest) {
      monster.state = "idle";
      monster._rampSteer = null;
      this._stepMonsterGravityOnly(map, monster, clampedDt);
      return;
    }

    const dx = nearest.x - monster.x;
    const dz = nearest.z - monster.z;
    monster.yaw = Math.atan2(dx, dz);

    const verticalToNearest = Math.abs((nearest.y || 0) - (monster.y || 0));
    const maxAttackDy = monster.ranged ? 24 : 5.0;
    if ((monster.ranged || monster.grounded) &&
        nearestDist <= monster.profile.range && verticalToNearest <= maxAttackDy &&
        monster.cooldownRemaining <= 0 &&
        this.hasClearShot(mapId, monster, nearest)) {
      monster.windupRemaining = monster.profile.windup;
      monster.targetPlayerId = nearest.id;
      monster.aim = { x: nearest.x, y: nearest.y || 0, z: nearest.z };
      monster.state = "attack";
      this._stepMonsterGravityOnly(map, monster, clampedDt);
      return;
    }

    if (monster.ranged || monster.speed <= 0 || (nearestDist <= 3.0 && verticalToNearest <= 1.5 && monster.grounded)) {
      monster.state = "idle";
      this._stepMonsterGravityOnly(map, monster, clampedDt);
      return;
    }

    const subSteps = 2;
    const subDt = clampedDt / subSteps;
    const moveSubDt = effectiveDt / subSteps;
    let moved = false;

    for (let s = 0; s < subSteps; s += 1) {
      let targetX = nearest.x;
      let targetZ = nearest.z;
      if (monster._rampSteer) {
        monster._rampSteer.ttl -= subDt;
        const steer = monster._rampSteer;
        const targetAbove = (nearest.y || 0) > monster.y + 1.0;
        if (steer.ttl <= 0 || !targetAbove || monster.y >= steer.targetY - 0.5) {
          monster._rampSteer = null;
        } else {
          const distToFoot = Math.hypot(steer.footX - monster.x, steer.footZ - monster.z);
          if (!steer.reachedFoot && distToFoot <= 2.2) {
            steer.reachedFoot = true;
          }
          if (!steer.reachedFoot) {
            targetX = steer.footX;
            targetZ = steer.footZ;
          } else {
            targetX = steer.topX;
            targetZ = steer.topZ;
            if (Math.hypot(steer.topX - monster.x, steer.topZ - monster.z) <= 2.2) {
              monster._rampSteer = null;
            }
          }
        }
      }

      const tdx = targetX - monster.x;
      const tdz = targetZ - monster.z;
      const tDist = Math.hypot(tdx, tdz);
      const stopDist = monster._rampSteer
        ? 0.2
        : (Math.abs((nearest.y || 0) - monster.y) > 1.5 ? 0.3 : 2.4);

      let wantStep = 0;
      let dirX = 0;
      let dirZ = 0;
      if (tDist > stopDist) {
        const moveSpeed = !monster.grounded ? Math.max(monster.speed, 7.5) : monster.speed;
        wantStep = Math.min(moveSpeed * moveSubDt, Math.max(0, tDist - stopDist));
        if (wantStep > 0.005) {
          dirX = tdx / tDist;
          dirZ = tdz / tDist;
          monster.yaw = Math.atan2(dirX, dirZ);
        }
      }

      if (!monster.grounded) {
        monster.vy -= 56 * subDt;
        monster.y += monster.vy * subDt;
        if (monster.y < 0) monster.y = 0;

        if (wantStep > 0.005) {
          const candX = monster.x + dirX * wantStep;
          const candZ = monster.z + dirZ * wantStep;
          const tryAirMove = (cx, cz) => {
            if (!this.canWalk(mapId, cx, cz) || this.isSafe(mapId, cx, cz)) return false;
            const surf = map ? evaluateSurfaceHeight(map, cx, cz, monster.y) : { y: 0 };
            if (surf.y > monster.y + 0.8) return false;
            monster.x = cx;
            monster.z = cz;
            return true;
          };
          if (tryAirMove(candX, candZ) || tryAirMove(candX, monster.z) || tryAirMove(monster.x, candZ)) {
            moved = true;
          }
        }

        const land = map ? evaluateSurfaceHeight(map, monster.x, monster.z, monster.y) : { y: 0 };
        if ((monster.vy <= 0 && monster.y <= land.y) || monster.y <= 0) {
          monster.y = Math.max(0, land.y);
          monster.vy = 0;
          monster.grounded = true;
        }
        continue;
      }

      if (wantStep <= 0.005) continue;
      const candX = monster.x + dirX * wantStep;
      const candZ = monster.z + dirZ * wantStep;

      if (this.canWalk(mapId, candX, candZ) && !this.isSafe(mapId, candX, candZ)) {
        const surf = map ? evaluateSurfaceHeight(map, candX, candZ, monster.y) : { y: 0 };
        const dy = surf.y - monster.y;
        if (dy <= 1.8 && dy >= -1.2) {
          monster.x = candX;
          monster.z = candZ;
          monster.y = Math.max(0, surf.y);
          moved = true;
        } else if (dy < -1.2) {
          let jumpGap = false;
          if ((nearest.y || 0) > monster.y + 1.0 && !monster._rampSteer && map) {
            for (const probeDist of [2.5, 4.5, 6.0]) {
              const px = monster.x + dirX * probeDist;
              const pz = monster.z + dirZ * probeDist;
              const pSurf = evaluateSurfaceHeight(map, px, pz, monster.y);
              const pDy = pSurf.y - monster.y;
              if (pDy > 0.5 && pDy <= 5.5) {
                jumpGap = true;
                break;
              }
            }
          }
          monster.x = candX;
          monster.z = candZ;
          monster.grounded = false;
          monster.vy = jumpGap ? 26 : 0;
          moved = true;
        } else if (dy > 1.8 && dy <= 5.5) {
          if ((nearest.y || 0) > monster.y + 1.0) {
            monster.vy = 26;
            monster.grounded = false;
            moved = true;
          } else if (this._tryGroundedSlide(mapId, map, monster, candX, candZ, dirX, dirZ, wantStep)) {
            moved = true;
          }
        } else {
          if (!monster._rampSteer && (nearest.y || 0) > monster.y + 1.0) {
            const rampSteer = this._findNearestRampSteer(map, monster);
            if (rampSteer) {
              monster._rampSteer = rampSteer;
            }
          }
          if (this._tryGroundedSlide(mapId, map, monster, candX, candZ, dirX, dirZ, wantStep)) {
            moved = true;
          }
        }
      } else if (this._tryGroundedSlide(mapId, map, monster, candX, candZ, dirX, dirZ, wantStep)) {
        moved = true;
      }
    }

    monster.state = moved ? "walk" : "idle";
  }

  _structureFootprint(mapId, id) {
    if (mapId === "village") {
      if (id === "fountain") return { x: 0, z: -7, clearance: 8.5 };
      const bMatch = BUILDING_ID_RE.exec(id);
      if (bMatch) {
        const b = BUILDINGS[Number(bMatch[1])];
        return b ? { x: b.x, z: b.z, clearance: 13 } : null;
      }
      const rMatch = RUIN_ID_RE.exec(id);
      if (rMatch) {
        const w = RUIN_WALLS[Number(rMatch[1])];
        return w ? { x: w.x, z: w.z, clearance: 9 } : null;
      }
      return null;
    }
    const oMatch = OBSTACLE_ID_RE.exec(id);
    if (!oMatch) return null;
    const obs = MAPS[mapId]?.obstacles?.[Number(oMatch[1])];
    return obs ? { x: obs.x, z: obs.z, clearance: Math.max(obs.width, obs.depth) * 0.5 + 4 } : null;
  }

  step(dt, nowMs = Date.now()) {
    const clampedDt = Math.max(0, Math.min(0.5, Number(dt) || 0));
    const attacks = [];
    const respawns = [];
    const playersByMap = new Map();
    for (const player of this.players.values()) {
      if (!playersByMap.has(player.mapId)) playersByMap.set(player.mapId, []);
      playersByMap.get(player.mapId).push(player);
    }
    if (clampedDt > 0 && this._destroyedTimers.size > 0) {
      for (const [mapId, timers] of this._destroyedTimers.entries()) {
        const set = this.destroyed.get(mapId);
        const mapPlayers = playersByMap.get(mapId) || [];
        for (const [id, remaining] of timers.entries()) {
          const next = remaining - clampedDt;
          if (next <= 0) {
            const fp = this._structureFootprint(mapId, id);
            const occupied = Boolean(fp && mapPlayers.some(p =>
              Math.hypot(p.x - fp.x, p.z - fp.z) < fp.clearance));
            if (occupied) {
              timers.set(id, 0);
            } else {
              timers.delete(id);
              set?.delete(id);
            }
          } else {
            timers.set(id, next);
          }
        }
        if (timers.size === 0) this._destroyedTimers.delete(mapId);
      }
    }

    for (const [mapId, monsters] of this.maps.entries()) {
      const mapPlayers = playersByMap.get(mapId) || [];
      const activePlayers = mapPlayers.filter(p => p.hp > 0 && !p.voiceTask && !this.isSafe(mapId, p.x, p.z));

      for (const monster of monsters) {
        const prevX = round2(monster.x);
        const prevY = round2(monster.y);
        const prevZ = round2(monster.z);
        const prevYaw = round3(monster.yaw);
        const prevState = monster.state;
        const prevAlive = monster.alive;
        const prevHp = Math.max(0, Math.ceil(monster.hp));
        const prevVer = monster.stateVersion || 1;
        this._stepSingleMonster(mapId, monster, mapPlayers, activePlayers, clampedDt, nowMs, attacks, respawns);
        if (
          (monster.stateVersion || 1) === prevVer && (
            round2(monster.x) !== prevX ||
            round2(monster.y) !== prevY ||
            round2(monster.z) !== prevZ ||
            round3(monster.yaw) !== prevYaw ||
            monster.state !== prevState ||
            monster.alive !== prevAlive ||
            Math.max(0, Math.ceil(monster.hp)) !== prevHp
          )
        ) {
          monster.stateVersion = prevVer + 1;
        }
      }
    }

    return { attacks, respawns };
  }
}
