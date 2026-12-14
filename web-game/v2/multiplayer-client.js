export const MP_PREF_KEY = "aws_warrior_mp_enabled_v1";
export const MP_NAME_KEY = "aws_warrior_mp_name_v1";
export const MP_ROOM_KEY = "aws_warrior_mp_room_v1";
export const DEFAULT_MP_ROOM = "cloudlands";

export const MP_EMOTES = Object.freeze({
  wave: { id: "wave", label: "Wave", text: "Hello!" },
  gg: { id: "gg", label: "GG", text: "GG!" },
  help: { id: "help", label: "Need Help", text: "Need backup!" },
  boss: { id: "boss", label: "Attack Boss", text: "Gather for Boss!" },
  cheer: { id: "cheer", label: "Cheer", text: "Nice work!" },
});

const ROOM_RE = /^[a-z0-9-]{2,24}$/;
const BACKOFF_MS = [2000, 4000, 8000, 15000];
const PING_INTERVAL_MS = 25000;
const STATE_INTERVAL_MS = 100;

export function sanitizeRoomInput(value) {
  const cleaned = String(value || "").trim().toLowerCase();
  return ROOM_RE.test(cleaned) ? cleaned : DEFAULT_MP_ROOM;
}

export function sanitizeNameInput(value) {
  return String(value || "").replace(/[\x00-\x1f\x7f<>`"'\\]/g, "").trim().slice(0, 20);
}

export class MultiplayerClient {
  constructor({
    baseUrl = "",
    enabled = false,
    examMode = false,
    storage = globalThis.localStorage,
    fetchImpl = globalThis.fetch,
    WebSocketImpl = globalThis.WebSocket,
    callbacks = {},
  } = {}) {
    this.baseUrl = baseUrl ? (baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`) : "";
    this.enabled = Boolean(enabled) && !examMode;
    this.examMode = Boolean(examMode);
    this.storage = storage;
    this.fetchImpl = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.callbacks = callbacks;

    this.socket = null;
    this.welcomed = false;
    this.connecting = false;
    this.playerId = null;
    this.displayName = this.getDisplayName();
    this.roomId = this.getRoomId();
    this.microvmId = null;
    this.onlinePlayers = new Map();

    this._manualClose = false;
    this._connectSeq = 0;
    this._backoffIndex = 0;
    this._reconnectTimer = null;
    this._pingTimer = null;
    this._lastStateSentAt = 0;
    this._lastDiscreteKey = "";
  }

  _readStorage(key) {
    try {
      return this.storage?.getItem?.(key) ?? null;
    } catch {
      return null;
    }
  }

  _writeStorage(key, val) {
    try {
      if (val === null || val === undefined || val === "") {
        this.storage?.removeItem?.(key);
      } else {
        this.storage?.setItem?.(key, String(val));
      }
    } catch {
      // Ignore storage quota or private mode failures.
    }
  }

  isPreferenceEnabled() {
    if (!this.enabled || this.examMode) return false;
    return this._readStorage(MP_PREF_KEY) !== "false";
  }

  setPreferenceEnabled(flag) {
    this._writeStorage(MP_PREF_KEY, flag ? "true" : "false");
  }

  getRoomId() {
    return sanitizeRoomInput(this._readStorage(MP_ROOM_KEY) || DEFAULT_MP_ROOM);
  }

  setRoomId(roomId) {
    const normalized = sanitizeRoomInput(roomId);
    this.roomId = normalized;
    this._writeStorage(MP_ROOM_KEY, normalized);
    return normalized;
  }

  getDisplayName() {
    return sanitizeNameInput(this._readStorage(MP_NAME_KEY) || "");
  }

  setDisplayName(name) {
    const cleaned = sanitizeNameInput(name);
    this.displayName = cleaned;
    this._writeStorage(MP_NAME_KEY, cleaned);
    return cleaned;
  }

  isCoopActive() {
    return Boolean(
      this.enabled &&
      !this.examMode &&
      this.welcomed &&
      this.socket &&
      this.socket.readyState === 1,
    );
  }

  _clearTimers() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _closeSocketOnly() {
    this.welcomed = false;
    const sock = this.socket;
    this.socket = null;
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    if (sock) {
      try {
        sock.close(1000, "Client closing");
      } catch {
        // Ignore close errors.
      }
    }
  }

  _scheduleReconnect() {
    if (this._manualClose || !this.isPreferenceEnabled() || this._reconnectTimer) return;
    const apiKey = (this._readStorage("api_key") || "").trim();
    if (!apiKey) return;
    const delay = BACKOFF_MS[Math.min(this._backoffIndex, BACKOFF_MS.length - 1)];
    this._backoffIndex = Math.min(this._backoffIndex + 1, BACKOFF_MS.length - 1);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      const latest = this.callbacks.getLocalState?.() || {};
      this.connect(latest).catch(() => {});
    }, delay);
    this._reconnectTimer.unref?.();
  }

  async connect(initialState = {}) {
    if (this.examMode || !this.enabled || !this.isPreferenceEnabled()) {
      this.disconnect();
      return false;
    }
    const apiKey = (this._readStorage("api_key") || "").trim();
    if (!apiKey || !this.baseUrl || !this.fetchImpl || !this.WebSocketImpl) {
      return false;
    }

    this._manualClose = false;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    this._closeSocketOnly();
    const seq = (this._connectSeq += 1);
    this.connecting = true;
    this.callbacks.onStatus?.("Joining Co-op world...");

    let joinData;
    try {
      const response = await this.fetchImpl(`${this.baseUrl}mp/join`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          roomId: this.getRoomId(),
          displayName: this.getDisplayName(),
        }),
      });
      if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
          const errJson = await response.json();
          if (errJson?.error) message = String(errJson.error);
        } catch {
          // Ignore non-JSON error body.
        }
        throw new Error(message);
      }
      joinData = await response.json();
    } catch (error) {
      if (seq !== this._connectSeq) return false;
      this.connecting = false;
      this.callbacks.onStatus?.(`Co-op unavailable (${error?.message || "retry pending"})`);
      this.callbacks.onConnectionChange?.(false);
      this._scheduleReconnect();
      return false;
    }

    if (seq !== this._connectSeq || this._manualClose || !this.isPreferenceEnabled()) {
      this.connecting = false;
      return false;
    }

    this.roomId = joinData.roomId || this.getRoomId();
    this.playerId = joinData.playerId || null;
    this.displayName = joinData.displayName || this.getDisplayName();
    this.microvmId = joinData.microvmId || null;

    let socket;
    try {
      socket = Array.isArray(joinData.protocols) && joinData.protocols.length
        ? new this.WebSocketImpl(joinData.wsUrl, joinData.protocols)
        : new this.WebSocketImpl(joinData.wsUrl);
    } catch (error) {
      this.connecting = false;
      this.callbacks.onStatus?.(`Co-op WebSocket failed (${error?.message || "retry pending"})`);
      this.callbacks.onConnectionChange?.(false);
      this._scheduleReconnect();
      return false;
    }

    this.socket = socket;

    const handleOpen = () => {
      if (seq !== this._connectSeq || this.socket !== socket) return;
      this.connecting = false;
      this._backoffIndex = 0;
      const latest = this.callbacks.getLocalState?.() || initialState || {};
      this._send({
        type: "hello",
        joinTicket: joinData.joinTicket,
        mapId: latest.mapId || "village",
        hero: latest.hero || "daodun",
        weapon: latest.weapon || "Sword",
        shield: latest.shield || "Shield_Round",
        finish: latest.finish || "plain",
        x: Number(latest.x) || 0,
        z: Number(latest.z) || 0,
        yaw: Number(latest.yaw) || 0,
        hp: Number.isFinite(Number(latest.hp)) ? Number(latest.hp) : 100,
        maxHp: Number.isFinite(Number(latest.maxHp)) ? Number(latest.maxHp) : 100,
      });
      this._pingTimer = setInterval(() => {
        if (this.socket === socket && socket.readyState === 1) {
          this._send({ type: "ping" });
        }
      }, PING_INTERVAL_MS);
      this._pingTimer.unref?.();
    };

    const handleMessage = event => {
      if (seq !== this._connectSeq || this.socket !== socket) return;
      let msg;
      try {
        msg = JSON.parse(event?.data ?? event);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      this._handleServerMessage(msg);
    };

    const handleClose = event => {
      if (this.socket === socket) {
        this.socket = null;
      }
      const wasWelcomed = this.welcomed;
      this.welcomed = false;
      this.connecting = false;
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      if (wasWelcomed || seq === this._connectSeq) {
        this.onlinePlayers.clear();
        this.callbacks.onConnectionChange?.(false, { code: event?.code });
      }
      if (!this._manualClose && seq === this._connectSeq && event?.code !== 4409) {
        this._scheduleReconnect();
      }
    };

    const handleError = () => {
      if (seq !== this._connectSeq || this.socket !== socket) return;
      this.callbacks.onStatus?.("Co-op connection interrupted; playing solo until reconnected.");
    };

    if (typeof socket.addEventListener === "function") {
      socket.addEventListener("open", handleOpen);
      socket.addEventListener("message", handleMessage);
      socket.addEventListener("close", handleClose);
      socket.addEventListener("error", handleError);
    } else {
      socket.onopen = handleOpen;
      socket.onmessage = handleMessage;
      socket.onclose = handleClose;
      socket.onerror = handleError;
    }
    return true;
  }

  _handleServerMessage(msg) {
    switch (msg.type) {
      case "welcome": {
        this.welcomed = true;
        this.playerId = msg.playerId || this.playerId;
        this.displayName = msg.displayName || this.displayName;
        this.roomId = msg.roomId || this.roomId;
        this.onlinePlayers.clear();
        for (const player of msg.players || []) {
          if (player?.id) this.onlinePlayers.set(player.id, player);
        }
        this.callbacks.onConnectionChange?.(true, msg);
        this.callbacks.onWelcome?.(msg);
        break;
      }
      case "map_sync": {
        this.onlinePlayers.clear();
        for (const player of msg.players || []) {
          if (player?.id) this.onlinePlayers.set(player.id, player);
        }
        this.callbacks.onMapSync?.(msg);
        break;
      }
      case "snapshot": {
        this.onlinePlayers.clear();
        for (const player of msg.players || []) {
          if (player?.id) this.onlinePlayers.set(player.id, player);
        }
        this.callbacks.onSnapshot?.(msg);
        break;
      }
      case "player_join": {
        if (msg.player?.id) this.onlinePlayers.set(msg.player.id, msg.player);
        this.callbacks.onPlayerJoin?.(msg.player);
        break;
      }
      case "player_leave": {
        if (msg.playerId) this.onlinePlayers.delete(msg.playerId);
        this.callbacks.onPlayerLeave?.(msg);
        break;
      }
      case "player_attack":
        this.callbacks.onPlayerAttack?.(msg);
        break;
      case "player_magic":
        this.callbacks.onPlayerMagic?.(msg);
        break;
      case "player_emote":
        this.callbacks.onPlayerEmote?.(msg);
        break;
      case "mission_pass":
        this.callbacks.onMissionPass?.(msg);
        break;
      case "monster_damaged":
        this.callbacks.onMonsterDamaged?.(msg);
        break;
      case "monster_killed":
        this.callbacks.onMonsterKilled?.(msg);
        break;
      case "monster_attack":
        this.callbacks.onMonsterAttack?.(msg);
        break;
      case "monster_respawn":
        this.callbacks.onMonsterRespawn?.(msg);
        break;
      default:
        break;
    }
  }

  _send(payload) {
    if (!this.socket || this.socket.readyState !== 1) return false;
    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  sendState(state, nowMs = Date.now()) {
    if (!this.isCoopActive()) return false;
    const discreteKey = `${state.mapId}|${state.hero}|${state.weapon}|${state.shield}|${state.finish}|${state.state}`;
    if (discreteKey === this._lastDiscreteKey && nowMs - this._lastStateSentAt < STATE_INTERVAL_MS) {
      return false;
    }
    this._lastDiscreteKey = discreteKey;
    this._lastStateSentAt = nowMs;
    return this._send({
      type: "state",
      mapId: state.mapId,
      x: state.x,
      z: state.z,
      yaw: state.yaw,
      hero: state.hero,
      weapon: state.weapon,
      shield: state.shield,
      finish: state.finish,
      state: state.state,
      hp: state.hp,
      maxHp: state.maxHp,
    });
  }

  sendAttack({ weapon, yaw } = {}) {
    if (!this.isCoopActive()) return false;
    return this._send({ type: "attack", weapon, yaw });
  }

  sendMagic({ spells, comboId = null, rumbling = false, x, z, yaw } = {}) {
    if (!this.isCoopActive() || !Array.isArray(spells) || !spells.length) return false;
    return this._send({ type: "magic", spells, comboId, rumbling, x, z, yaw });
  }

  sendEmote(emote) {
    if (!this.isCoopActive() || !Object.hasOwn(MP_EMOTES, emote)) return false;
    return this._send({ type: "emote", emote });
  }

  sendMissionPass(taskTitle) {
    if (!this.isCoopActive()) return false;
    return this._send({ type: "mission_pass", taskTitle });
  }

  sendMapChange(mapId, x, z) {
    if (!this.isCoopActive()) return false;
    this._lastDiscreteKey = "";
    return this._send({ type: "map_change", mapId, x, z });
  }

  sendMonsterHit({ mapId, monsterId, damage, kind = "melee", slow = 0, push = 0, fromX = 0, fromZ = 0 } = {}) {
    if (!this.isCoopActive()) return false;
    return this._send({
      type: "monster_hit",
      mapId,
      monsterId,
      damage,
      kind,
      slow,
      push,
      fromX,
      fromZ,
    });
  }

  disconnect() {
    this._manualClose = true;
    this._connectSeq += 1;
    this.connecting = false;
    this._clearTimers();
    this._closeSocketOnly();
    this.onlinePlayers.clear();
    this.callbacks.onConnectionChange?.(false, { manual: true });
  }
}
