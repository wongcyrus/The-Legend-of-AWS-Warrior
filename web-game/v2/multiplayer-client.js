import { authHeaders, getValidIdToken } from "./auth.js?v=20261217-cognito-29";

export const MP_PREF_KEY = "aws_warrior_mp_enabled_v1";
export const MP_NAME_KEY = "aws_warrior_mp_name_v1";
export const MP_ROOM_KEY = "aws_warrior_mp_room_v1";
export const DEFAULT_MP_ROOM = "cloudlands";
export const HIDDEN_PAUSE_MS = 120_000;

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
const FORBIDDEN_DISPLAY_RE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{M}]/gu;
const DISALLOWED_DISPLAY_CHAR_RE = /[^A-Za-z0-9 _\-\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/gu;
const RISKY_DISPLAY_TOKENS = new Set([
  "http",
  "https",
  "www",
  "javascript",
  "vbscript",
  "onerror",
  "onload",
  "onclick",
  "onmouseover",
  "script",
  "iframe",
  "eval",
  "document",
  "cookie",
]);

function supportsDeflateRaw() {
  return typeof globalThis.DecompressionStream === "function";
}

function round2(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return n === 0 ? 0 : n;
}

async function decompressDeflateRaw(data) {
  let bytes;
  if (data instanceof ArrayBuffer) {
    bytes = new Uint8Array(data);
  } else if (ArrayBuffer.isView(data)) {
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } else if (data && typeof data.arrayBuffer === "function") {
    bytes = new Uint8Array(await data.arrayBuffer());
  } else {
    return null;
  }
  const ds = new globalThis.DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks = [];
  let totalLen = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLen += value.byteLength;
    }
  }
  await writePromise;
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export function sanitizeRoomInput(value) {
  const cleaned = String(value || "").trim().toLowerCase();
  return ROOM_RE.test(cleaned) ? cleaned : DEFAULT_MP_ROOM;
}

export function sanitizeNameInput(value) {
  const cleaned = String(value || "")
    .normalize("NFC")
    .replace(FORBIDDEN_DISPLAY_RE, "")
    .replace(DISALLOWED_DISPLAY_CHAR_RE, "");
  return cleaned.replace(/\s+/g, " ").trim().slice(0, 20).trim();
}

export function validateDisplayNameInput(value) {
  const raw = value === null || value === undefined ? "" : String(value);
  if (!raw.trim()) {
    return { ok: true, normalized: "", error: "" };
  }
  const nfc = raw.normalize("NFC");
  if (nfc.replace(FORBIDDEN_DISPLAY_RE, "") !== nfc) {
    return {
      ok: false,
      normalized: "",
      error: "Display name contains disallowed formatting or control characters.",
    };
  }
  if (nfc.replace(DISALLOWED_DISPLAY_CHAR_RE, "") !== nfc) {
    return {
      ok: false,
      normalized: "",
      error: "Use only letters, numbers, CJK, spaces, - or _ (2-20 chars).",
    };
  }
  const normalized = nfc.replace(/\s+/g, " ").trim();
  if (normalized.length < 2 || normalized.length > 20) {
    return {
      ok: false,
      normalized: "",
      error: "Display name must be 2-20 characters.",
    };
  }
  const squished = normalized.replace(/[\s_-]+/g, "");
  if (/^(?:akia|asia)[0-9a-z]{16}$/i.test(squished)) {
    return {
      ok: false,
      normalized: "",
      error: "Display name cannot resemble an AWS access key.",
    };
  }
  const tokens = normalized.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  if (tokens.some(tok => RISKY_DISPLAY_TOKENS.has(tok))) {
    return {
      ok: false,
      normalized: "",
      error: "That display name is not allowed. Please choose another name.",
    };
  }
  return { ok: true, normalized, error: "" };
}

export function isStandaloneUrlOverride(search = "") {
  const params = new URLSearchParams(String(search || ""));
  const solo = (params.get("solo") || "").trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(solo)) return true;
  for (const key of ["mp", "coop"]) {
    const val = (params.get(key) || "").trim().toLowerCase();
    if (["0", "false", "no", "off"].includes(val)) return true;
  }
  return false;
}

export class MultiplayerFaultGuard {
  constructor({ maxFaults = 3, windowMs = 60_000, onTrip = null, nowFn = () => Date.now() } = {}) {
    this.maxFaults = Math.max(1, Number(maxFaults) || 3);
    this.windowMs = Math.max(1000, Number(windowMs) || 60_000);
    this.onTrip = onTrip;
    this.nowFn = nowFn;
    this.tripped = false;
    this.faultCount = 0;
    this.lastError = null;
    this._timestamps = [];
  }

  run(opName, fn, fallback = undefined) {
    if (this.tripped) return fallback;
    try {
      return fn();
    } catch (err) {
      const now = Number(this.nowFn()) || Date.now();
      this.faultCount += 1;
      this.lastError = err;
      this._timestamps = this._timestamps.filter(ts => now - ts <= this.windowMs);
      this._timestamps.push(now);
      console.warn(`[Co-op] isolated error in ${opName}:`, err?.message || err);
      if (this._timestamps.length >= this.maxFaults) {
        this.tripped = true;
        try {
          this.onTrip?.(opName, err);
        } catch {
          // Never allow trip handler failures to propagate into core game loop.
        }
      }
      return fallback;
    }
  }

  reset() {
    this.tripped = false;
    this.faultCount = 0;
    this.lastError = null;
    this._timestamps = [];
  }
}

export class MultiplayerClient {
  constructor({
    baseUrl = "",
    enabled = false,
    examMode = false,
    hiddenPauseMs = HIDDEN_PAUSE_MS,
    storage = globalThis.localStorage,
    fetchImpl = (...args) => globalThis.fetch(...args),
    WebSocketImpl = globalThis.WebSocket,
    getSessionId = () => "",
    getToken = () => getValidIdToken(),
    callbacks = {},
  } = {}) {
    this.baseUrl = baseUrl ? (baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`) : "";
    this.enabled = Boolean(enabled) && !examMode;
    this.examMode = Boolean(examMode);
    this.hiddenPauseMs = Math.max(0, Number(hiddenPauseMs) || 0);
    this.storage = storage;
    this.fetchImpl = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.getSessionId = getSessionId;
    this.getToken = getToken;
    this.callbacks = callbacks;

    this.socket = null;
    this.welcomed = false;
    this.connecting = false;
    this.idlePaused = false;
    this.closedBySchedule = false;
    this.disabledByAdmin = false;
    this.replacedBySession = false;
    this.lastJoinError = null;
    this.serverConfig = null;
    this.playerId = null;
    this.displayName = this.getDisplayName();
    this.roomId = this.getRoomId();
    this.microvmId = null;
    this.onlinePlayers = new Map();
    this._playerMeta = new Map();
    this.onlineMonsters = new Map();
    this.mapPlayerCount = 0;
    this.roomPlayerCount = 0;
    this.lastMapId = "village";
    this.distantMinimapPeers = [];

    this._manualClose = false;
    this._connectSeq = 0;
    this._backoffIndex = 0;
    this._reconnectTimer = null;
    this._pingTimer = null;
    this._hiddenTimer = null;
    this._lastStateSentAt = 0;
    this._lastDiscreteKey = "";
    this._lastSentState = null;
    this._overflowTried = [];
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
    if (this._hiddenTimer) {
      clearTimeout(this._hiddenTimer);
      this._hiddenTimer = null;
    }
  }

  _applyServerConfig(config) {
    if (!config || typeof config !== "object") return this.serverConfig;
    const next = { ...(this.serverConfig || {}), ...config };
    this.serverConfig = next;
    const mode = next.roomSelectionMode;
    const allowed = Array.isArray(next.allowedRooms) ? next.allowedRooms : null;
    if (mode && mode !== "open" && allowed?.length) {
      const current = this.getRoomId();
      if (!allowed.includes(current)) {
        this.setRoomId(allowed[0]);
      }
    }
    this.callbacks.onServerConfig?.(next);
    return next;
  }

  _fetch(url, init) {
    const fn = this.fetchImpl;
    return fn === globalThis.fetch && typeof globalThis.fetch === "function"
      ? globalThis.fetch(url, init)
      : fn(url, init);
  }

  async _resolveToken() {
    try {
      return String((await this.getToken?.()) || "").trim();
    } catch {
      return "";
    }
  }

  async fetchStatus() {
    if (this.examMode || !this.enabled || !this.baseUrl || !this.fetchImpl) {
      return null;
    }
    const idToken = await this._resolveToken();
    if (!idToken) return null;
    try {
      const url = `${this.baseUrl}mp/status?roomId=${encodeURIComponent(this.getRoomId())}`;
      const response = await this._fetch(url, {
        method: "GET",
        headers: authHeaders(idToken),
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (data && typeof data === "object") {
        this._applyServerConfig(data);
        if (data.enabled === false || data.standalone === true) {
          this.disabledByAdmin = true;
          this.closedBySchedule = false;
          this._manualClose = true;
          this._connectSeq += 1;
          this.connecting = false;
          this._clearTimers();
          this._closeSocketOnly();
          this.onlinePlayers.clear();
          this.callbacks.onStatus?.(
            data.notice || "Co-op multiplayer is paused by instructor. Playing in standalone solo mode.",
          );
          this.callbacks.onConnectionChange?.(false, { disabledByAdmin: true });
        } else {
          this.disabledByAdmin = false;
          if (data.open === false) {
            this.closedBySchedule = true;
            this.callbacks.onStatus?.(
              data.activeHours
                ? `Co-op multiplayer is open ${data.activeHours}. Playing in solo mode.`
                : "Co-op multiplayer is currently closed. Playing in solo mode.",
            );
          } else {
            this.closedBySchedule = false;
          }
        }
        return this.serverConfig;
      }
    } catch {
      // Ignore background status probe failures.
    }
    return null;
  }

  _closeSocketOnly() {
    this.welcomed = false;
    this._lastSentState = null;
    this._lastDiscreteKey = "";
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
    const delay = BACKOFF_MS[Math.min(this._backoffIndex, BACKOFF_MS.length - 1)];
    this._backoffIndex = Math.min(this._backoffIndex + 1, BACKOFF_MS.length - 1);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      const latest = this.callbacks.getLocalState?.() || {};
      this.connect(latest).catch(() => {});
    }, delay);
    this._reconnectTimer.unref?.();
  }

  markSessionReplaced(reason = "Your account was opened in another browser tab or device.") {
    if (this.replacedBySession) return false;
    this.replacedBySession = true;
    this._manualClose = true;
    this._connectSeq += 1;
    this.connecting = false;
    this._clearTimers();
    this._closeSocketOnly();
    this.onlinePlayers.clear();
    this.onlineMonsters.clear();
    this.callbacks.onStatus?.(reason);
    this.callbacks.onConnectionChange?.(false, { code: 4409, replacedBySession: true });
    this.callbacks.onSessionReplaced?.({ source: "multiplayer", reason });
    return true;
  }

  async connect(initialState = {}, { takeOver = false, displayName = undefined, overflowFrom = [] } = {}) {
    if (this.examMode || !this.enabled || !this.isPreferenceEnabled()) {
      this.disconnect();
      return false;
    }
    const idToken = await this._resolveToken();
    if (!idToken || !this.baseUrl || !this.fetchImpl || !this.WebSocketImpl) {
      return false;
    }

    const overflowList = Array.isArray(overflowFrom)
      ? overflowFrom.map(r => String(r || "").trim().toLowerCase()).filter(Boolean)
      : [];
    if (!overflowList.length) {
      this._overflowTried = [];
    }
    this._manualClose = false;
    this.idlePaused = false;
    this.closedBySchedule = false;
    this.disabledByAdmin = false;
    this.replacedBySession = false;
    this.lastJoinError = null;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    const seq = (this._connectSeq += 1);
    this.connecting = true;
    this.callbacks.onStatus?.("Joining Co-op world...");

    const requestedName = displayName !== undefined
      ? String(displayName || "").trim()
      : this.getDisplayName();
    const sessionId = typeof this.getSessionId === "function" ? String(this.getSessionId() || "").trim() : "";
    let joinData;
    try {
      const response = await this._fetch(`${this.baseUrl}mp/join`, {
        method: "POST",
        headers: authHeaders(idToken, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          roomId: this.getRoomId(),
          displayName: requestedName,
          ...(sessionId ? { sessionId, takeOver: Boolean(takeOver) } : {}),
          ...(overflowList.length ? { overflowFrom: overflowList } : {}),
        }),
      });
      if (!response.ok) {
        let message = `HTTP ${response.status}`;
        let closedBySchedule = false;
        let disabledByAdmin = false;
        let sessionReplaced = response.status === 409;
        let nameRejected = response.status === 400;
        let nameRateLimited = false;
        let nameLocked = false;
        let fallbackName = "";
        const noRetry = response.status === 400 || response.status === 403 || response.status === 429 || response.status === 409;
        try {
          const errJson = await response.json();
          if (errJson?.error) message = String(errJson.error);
          if (errJson?.closed) closedBySchedule = true;
          if (errJson?.disabledByAdmin || errJson?.standalone) disabledByAdmin = true;
          if (errJson?.sessionReplaced) sessionReplaced = true;
          if (errJson?.nameRejected !== undefined) nameRejected = Boolean(errJson.nameRejected);
          if (errJson?.nameRateLimited) {
            nameRateLimited = true;
            nameRejected = true;
          }
          if (errJson?.nameLocked) {
            nameLocked = true;
            nameRejected = true;
          }
          if (errJson?.displayName) fallbackName = String(errJson.displayName);
        } catch {
          // Ignore non-JSON error body.
        }
        const err = new Error(message);
        err.status = response.status;
        err.closedBySchedule = closedBySchedule;
        err.disabledByAdmin = disabledByAdmin;
        err.sessionReplaced = sessionReplaced;
        err.nameRejected = nameRejected;
        err.nameRateLimited = nameRateLimited;
        err.nameLocked = nameLocked;
        err.displayName = fallbackName;
        err.noRetry = noRetry;
        throw err;
      }
      joinData = await response.json();
    } catch (error) {
      if (seq !== this._connectSeq) return false;
      this.connecting = false;
      if (error?.sessionReplaced) {
        this.markSessionReplaced(String(error?.message || "This API key is active in another game session."));
        return false;
      }
      this.closedBySchedule = Boolean(error?.closedBySchedule);
      this.disabledByAdmin = Boolean(error?.disabledByAdmin);
      if (this.disabledByAdmin) {
        this._clearTimers();
        this._closeSocketOnly();
        this.onlinePlayers.clear();
      }
      if (error?.nameRejected) {
        this.lastJoinError = {
          status: Number(error.status) || 400,
          message: String(error.message || "That display name is not allowed."),
          nameRejected: true,
          nameRateLimited: Boolean(error.nameRateLimited),
          nameLocked: Boolean(error.nameLocked),
          displayName: error.displayName || "",
        };
        this.callbacks.onNameRejected?.(this.lastJoinError);
        this.callbacks.onStatus?.(this.lastJoinError.message);
        if (!this.welcomed) {
          this.callbacks.onConnectionChange?.(false);
        }
        return false;
      }
      this.callbacks.onStatus?.(
        error?.noRetry
          ? String(error?.message || "Co-op unavailable")
          : `Co-op unavailable (${error?.message || "retry pending"})`,
      );
      this.callbacks.onConnectionChange?.(false);
      if (!error?.noRetry) {
        this._scheduleReconnect();
      }
      return false;
    }

    if (seq !== this._connectSeq || this._manualClose || !this.isPreferenceEnabled()) {
      this.connecting = false;
      return false;
    }

    this._closeSocketOnly();
    this.lastJoinError = null;
    if (joinData.roomId && !joinData.overflowedFrom && joinData.roomId !== this.getRoomId()) {
      this.setRoomId(joinData.roomId);
    }
    this.roomId = joinData.roomId || this.getRoomId();
    if (joinData.roomSelectionMode || Array.isArray(joinData.allowedRooms)) {
      this._applyServerConfig({
        roomId: this.roomId,
        allowedRooms: joinData.allowedRooms,
        roomSelectionMode: joinData.roomSelectionMode,
      });
    }
    this.playerId = joinData.playerId || null;
    if (joinData.displayName) {
      const cleanApproved = sanitizeNameInput(joinData.displayName) || String(joinData.displayName);
      this.displayName = cleanApproved;
      this._writeStorage(MP_NAME_KEY, cleanApproved);
    } else {
      this.displayName = this.getDisplayName();
    }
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
    try {
      socket.binaryType = "arraybuffer";
    } catch {
      // Mock WebSocket implementations may not expose writable binaryType.
    }

    const handleOpen = () => {
      if (seq !== this._connectSeq || this.socket !== socket) return;
      this.connecting = false;
      this._backoffIndex = 0;
      const latest = this.callbacks.getLocalState?.() || initialState || {};
      this.lastMapId = latest.mapId || "village";
      const helloPayload = {
        type: "hello",
        joinTicket: joinData.joinTicket,
        mapId: latest.mapId || "village",
        hero: latest.hero || "daodun",
        heroColor: latest.heroColor ?? this.heroColor ?? null,
        weapon: latest.weapon || "Sword",
        shield: latest.shield || "Shield_Round",
        finish: latest.finish || "plain",
        y: round2(latest.y),
        yaw: Number(latest.yaw) || 0,
        hp: Number.isFinite(Number(latest.hp)) ? Number(latest.hp) : 100,
        maxHp: Number.isFinite(Number(latest.maxHp)) ? Number(latest.maxHp) : 100,
      };
      if (supportsDeflateRaw()) {
        helloPayload.compression = ["deflate-raw"];
      }
      if (
        latest.x !== undefined && latest.x !== null &&
        latest.z !== undefined && latest.z !== null &&
        Number.isFinite(Number(latest.x)) && Number.isFinite(Number(latest.z))
      ) {
        helloPayload.x = Number(latest.x);
        helloPayload.z = Number(latest.z);
      }
      this._send(helloPayload);
      this._pingTimer = setInterval(() => {
        if (this.socket === socket && socket.readyState === 1) {
          this._send({ type: "ping" });
        }
      }, PING_INTERVAL_MS);
      this._pingTimer.unref?.();
    };

    const rxQueue = [];
    let rxDraining = false;

    const dispatchJsonText = text => {
      if (seq !== this._connectSeq || this.socket !== socket) return;
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      this._handleServerMessage(msg);
    };

    const drainRxQueue = async () => {
      if (rxDraining) return;
      rxDraining = true;
      try {
        while (rxQueue.length > 0) {
          if (seq !== this._connectSeq || this.socket !== socket) {
            rxQueue.length = 0;
            return;
          }
          const raw = rxQueue.shift();
          if (typeof raw === "string") {
            dispatchJsonText(raw);
            continue;
          }
          try {
            const text = await decompressDeflateRaw(raw);
            if (typeof text === "string") {
              dispatchJsonText(text);
            }
          } catch {
            // Ignore malformed binary frame.
          }
        }
      } finally {
        rxDraining = false;
      }
    };

    const handleMessage = event => {
      if (seq !== this._connectSeq || this.socket !== socket) return;
      const raw = event?.data ?? event;
      if (typeof raw === "string" && !rxDraining && rxQueue.length === 0) {
        dispatchJsonText(raw);
        return;
      }
      rxQueue.push(raw);
      drainRxQueue().catch(() => {});
    };

    const handleClose = event => {
      if (this.socket === socket) {
        this.socket = null;
      }
      if (seq !== this._connectSeq) return;
      const wasWelcomed = this.welcomed;
      this.welcomed = false;
      this.connecting = false;
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      const code = event?.code;
      if (code === 4409) {
        this.markSessionReplaced(event?.reason || "This API key was opened in another browser tab or device.");
        return;
      }
      if (code === 4408) {
        this.idlePaused = true;
      }
      if (wasWelcomed || seq === this._connectSeq) {
        this.onlinePlayers.clear();
        this.callbacks.onConnectionChange?.(false, { code, idlePaused: this.idlePaused });
      }
      if (code === 4408) {
        this.callbacks.onStatus?.("Paused Co-op due to inactivity. Move or click to rejoin.");
        return;
      }
      if (code === 4429) {
        const fullRoom = String(this.roomId || this.getRoomId() || "").trim().toLowerCase();
        if (
          !this._manualClose &&
          seq === this._connectSeq &&
          this.isPreferenceEnabled() &&
          fullRoom &&
          !this._overflowTried.includes(fullRoom) &&
          this._overflowTried.length < 5
        ) {
          this._overflowTried.push(fullRoom);
          this.callbacks.onStatus?.("Co-op room is full — checking overflow room...");
          const latest = this.callbacks.getLocalState?.() || {};
          this.connect(latest, { overflowFrom: [...this._overflowTried] }).catch(() => {});
          return;
        }
        this.callbacks.onStatus?.("Co-op room is currently full; playing solo.");
        return;
      }
      if (!this._manualClose && seq === this._connectSeq) {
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

  _hydratePlayer(raw) {
    if (!raw?.id) return raw;
    const prev = this._playerMeta.get(raw.id) || {};
    const prevOnline = this.onlinePlayers.get(raw.id) || {};
    const merged = {
      ...prev,
      ...raw,
      name: raw.name ?? prev.name ?? raw.id,
      hero: raw.hero ?? prev.hero ?? "daodun",
      heroColor: raw.heroColor !== undefined ? raw.heroColor : (prev.heroColor ?? null),
      weapon: raw.weapon ?? prev.weapon ?? "Sword",
      shield: raw.shield ?? prev.shield ?? "Shield_Round",
      finish: raw.finish ?? prev.finish ?? "plain",
      maxHp: raw.maxHp ?? prev.maxHp ?? 100,
      y: raw.y !== undefined ? (Number(raw.y) || 0) : (prevOnline.y ?? prev.y ?? 0),
    };
    this._playerMeta.set(raw.id, {
      id: merged.id,
      name: merged.name,
      hero: merged.hero,
      heroColor: merged.heroColor,
      weapon: merged.weapon,
      shield: merged.shield,
      finish: merged.finish,
      maxHp: merged.maxHp,
      y: merged.y,
    });
    return merged;
  }

  _hydrateMonster(raw) {
    if (!raw || raw.id === undefined || raw.id === null) return raw;
    const prev = this.onlineMonsters.get(raw.id) || {};
    const merged = {
      ...prev,
      ...raw,
      kind: raw.kind ?? prev.kind,
      label: raw.label ?? prev.label,
      boss: raw.boss !== undefined ? raw.boss : prev.boss,
      elite: raw.elite !== undefined ? raw.elite : prev.elite,
      ranged: raw.ranged !== undefined ? raw.ranged : prev.ranged,
      maxHp: raw.maxHp !== undefined ? raw.maxHp : prev.maxHp,
      y: raw.y !== undefined ? (Number(raw.y) || 0) : (prev.y ?? 0),
    };
    this.onlineMonsters.set(merged.id, merged);
    return merged;
  }

  getMinimapPeers() {
    return this.distantMinimapPeers;
  }

  _handleServerMessage(msg) {
    switch (msg.type) {
      case "welcome": {
        this.welcomed = true;
        this._overflowTried = [];
        this.playerId = msg.playerId || this.playerId;
        this.displayName = msg.displayName || this.displayName;
        this.roomId = msg.roomId || this.roomId;
        this.onlinePlayers.clear();
        this._playerMeta.clear();
        this.onlineMonsters.clear();
        this._lastSentState = null;
        this._lastDiscreteKey = "";
        const players = [];
        for (const player of msg.players || []) {
          if (player?.id) {
            const hydrated = this._hydratePlayer(player);
            this.onlinePlayers.set(hydrated.id, hydrated);
            players.push(hydrated);
          }
        }
        const monsters = [];
        for (const monster of msg.monsters || []) {
          if (monster && monster.id !== undefined && monster.id !== null) {
            monsters.push(this._hydrateMonster(monster));
          }
        }
        this.mapPlayerCount = Number(msg.mapPlayerCount) || this.onlinePlayers.size;
        this.roomPlayerCount = Number(msg.roomPlayerCount) || this.mapPlayerCount;
        this.distantMinimapPeers = Array.isArray(msg.minimap)
          ? msg.minimap.map((pt, i) => ({ id: `aoi-${i}`, x: Number(pt[0]) || 0, z: Number(pt[1]) || 0 }))
          : [];
        const hydratedMsg = { ...msg, players, monsters };
        if (msg.mapId) this.lastMapId = msg.mapId;
        if (Array.isArray(msg.destroyed) && msg.destroyed.length) {
          this.callbacks.onPropDestroyed?.(msg.destroyed, msg.mapId || this.lastMapId);
        }
        if ("team" in msg) {
          this.callbacks.onTeamState?.(msg.team || null);
        }
        this.callbacks.onConnectionChange?.(true, hydratedMsg);
        this.callbacks.onWelcome?.(hydratedMsg);
        break;
      }
      case "map_sync": {
        if (msg.mapId) this.lastMapId = msg.mapId;
        this.onlinePlayers.clear();
        this._playerMeta.clear();
        this.onlineMonsters.clear();
        this._lastSentState = null;
        this._lastDiscreteKey = "";
        const players = [];
        for (const player of msg.players || []) {
          if (player?.id) {
            const hydrated = this._hydratePlayer(player);
            this.onlinePlayers.set(hydrated.id, hydrated);
            players.push(hydrated);
          }
        }
        const monsters = [];
        for (const monster of msg.monsters || []) {
          if (monster && monster.id !== undefined && monster.id !== null) {
            monsters.push(this._hydrateMonster(monster));
          }
        }
        this.mapPlayerCount = Number(msg.mapPlayerCount) || this.onlinePlayers.size;
        this.roomPlayerCount = Number(msg.roomPlayerCount) || this.mapPlayerCount;
        this.distantMinimapPeers = Array.isArray(msg.minimap)
          ? msg.minimap.map((pt, i) => ({ id: `aoi-${i}`, x: Number(pt[0]) || 0, z: Number(pt[1]) || 0 }))
          : [];
        if (Array.isArray(msg.destroyed) && msg.destroyed.length) {
          this.callbacks.onPropDestroyed?.(msg.destroyed, msg.mapId || this.lastMapId);
        }
        this.callbacks.onMapSync?.({ ...msg, players, monsters });
        break;
      }
      case "snapshot": {
        let players;
        let monsters;
        if (msg.delta === true) {
          if (Array.isArray(msg.removed)) {
            for (const removedId of msg.removed) {
              if (removedId) this.onlinePlayers.delete(removedId);
            }
          }
          for (const player of msg.players || []) {
            if (player?.id) {
              const hydrated = this._hydratePlayer(player);
              this.onlinePlayers.set(hydrated.id, hydrated);
            }
          }
          players = [...this.onlinePlayers.values()];
          monsters = [];
          for (const monster of msg.monsters || []) {
            if (monster && monster.id !== undefined && monster.id !== null) {
              monsters.push(this._hydrateMonster(monster));
            }
          }
        } else {
          this.onlinePlayers.clear();
          players = [];
          for (const player of msg.players || []) {
            if (player?.id) {
              const hydrated = this._hydratePlayer(player);
              this.onlinePlayers.set(hydrated.id, hydrated);
              players.push(hydrated);
            }
          }
          monsters = [];
          for (const monster of msg.monsters || []) {
            if (monster && monster.id !== undefined && monster.id !== null) {
              monsters.push(this._hydrateMonster(monster));
            }
          }
        }
        this.mapPlayerCount = Number(msg.mapPlayerCount) || this.onlinePlayers.size;
        this.roomPlayerCount = Number(msg.roomPlayerCount) || this.mapPlayerCount;
        if (Array.isArray(msg.minimap)) {
          this.distantMinimapPeers = msg.minimap.map((pt, i) => ({
            id: `aoi-${i}`,
            x: Number(pt[0]) || 0,
            z: Number(pt[1]) || 0,
          }));
        } else if (!msg.aoi && !msg.delta) {
          this.distantMinimapPeers = [];
        }
        this.callbacks.onSnapshot?.({ ...msg, players, monsters });
        break;
      }
      case "player_join": {
        const hydrated = msg.player?.id ? this._hydratePlayer(msg.player) : msg.player;
        if (hydrated?.id) this.onlinePlayers.set(hydrated.id, hydrated);
        if (Number.isFinite(Number(msg.mapPlayerCount))) this.mapPlayerCount = Number(msg.mapPlayerCount);
        if (Number.isFinite(Number(msg.roomPlayerCount))) this.roomPlayerCount = Number(msg.roomPlayerCount);
        this.callbacks.onPlayerJoin?.(hydrated);
        break;
      }
      case "player_meta": {
        const hydrated = msg.player?.id ? this._hydratePlayer(msg.player) : msg.player;
        if (hydrated?.id) {
          if (this.onlinePlayers.has(hydrated.id)) {
            this.onlinePlayers.set(hydrated.id, hydrated);
          }
          this.callbacks.onPlayerJoin?.(hydrated);
        }
        break;
      }
      case "player_leave": {
        if (msg.playerId) {
          this.onlinePlayers.delete(msg.playerId);
          this._playerMeta.delete(msg.playerId);
          if (this.mapPlayerCount > this.onlinePlayers.size) {
            this.mapPlayerCount = Math.max(this.onlinePlayers.size, this.mapPlayerCount - 1);
          }
        }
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
      case "session_replaced":
        this.markSessionReplaced(msg.reason || "This API key was opened in another browser tab or device.");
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
      case "prop_destroyed":
        if (Array.isArray(msg.ids) && msg.ids.length) {
          this.callbacks.onPropDestroyed?.(msg.ids, msg.mapId || this.lastMapId);
        }
        break;
      case "team_state":
        this.callbacks.onTeamState?.(msg.team || null);
        break;
      case "team_chat":
        this.callbacks.onTeamChat?.(msg);
        break;
      case "team_error":
        this.callbacks.onTeamError?.(msg);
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

  setHeroColor(colorHex) {
    this.heroColor = typeof colorHex === "string" && /^#[0-9a-fA-F]{6}$/.test(colorHex)
      ? colorHex.toLowerCase()
      : null;
  }

  sendState(state, nowMs = Date.now()) {
    if (!this.isCoopActive()) return false;
    if (state.mapId) this.lastMapId = state.mapId;
    const heroColor = state.heroColor !== undefined ? state.heroColor : (this.heroColor ?? null);
    const next = {
      mapId: state.mapId,
      x: Number.isFinite(Number(state.x)) ? Math.round(Number(state.x) * 100) / 100 : undefined,
      y: round2(state.y),
      z: Number.isFinite(Number(state.z)) ? Math.round(Number(state.z) * 100) / 100 : undefined,
      yaw: Number.isFinite(Number(state.yaw)) ? Math.round(Number(state.yaw) * 1000) / 1000 : undefined,
      hero: state.hero,
      heroColor,
      weapon: state.weapon,
      shield: state.shield,
      finish: state.finish,
      state: state.state,
      voiceTask: Boolean(state.voiceTask),
      hp: Number.isFinite(Number(state.hp)) ? Math.round(Number(state.hp)) : undefined,
      maxHp: Number.isFinite(Number(state.maxHp)) ? Math.round(Number(state.maxHp)) : undefined,
    };
    const discreteKey = `${next.mapId}|${next.hero}|${next.heroColor || ""}|${next.weapon}|${next.shield}|${next.finish}|${next.state}|${next.voiceTask ? 1 : 0}`;
    const prev = this._lastSentState;
    const payload = { type: "state", mapId: next.mapId };
    let changedCount = 0;

    if (!prev || prev.mapId !== next.mapId) {
      for (const [k, v] of Object.entries(next)) {
        if (k === "mapId" || v === undefined) continue;
        payload[k] = v;
        changedCount += 1;
      }
    } else {
      for (const [k, v] of Object.entries(next)) {
        if (k === "mapId" || v === undefined) continue;
        if (prev[k] !== v) {
          payload[k] = v;
          changedCount += 1;
        }
      }
      if (changedCount === 0) {
        return false;
      }
      if (discreteKey === this._lastDiscreteKey && nowMs - this._lastStateSentAt < STATE_INTERVAL_MS) {
        return false;
      }
    }

    const sent = this._send(payload);
    if (sent) {
      this._lastSentState = next;
      this._lastDiscreteKey = discreteKey;
      this._lastStateSentAt = nowMs;
    }
    return sent;
  }

  sendAttack({ weapon, yaw } = {}) {
    if (!this.isCoopActive()) return false;
    return this._send({ type: "attack", weapon, yaw });
  }

  sendMagic({ spells, comboId = null, rumbling = false, x, y = 0, z, yaw, dy = 0, level = 1 } = {}) {
    if (!this.isCoopActive() || !Array.isArray(spells) || !spells.length) return false;
    const payload = { type: "magic", spells, comboId, rumbling, level, x, y: round2(y), z, yaw };
    if (Number.isFinite(Number(dy)) && Math.abs(Number(dy)) > 1e-3) payload.dy = Math.round(Number(dy) * 1000) / 1000;
    return this._send(payload);
  }

  sendEmote(emote) {
    if (!this.isCoopActive() || !Object.hasOwn(MP_EMOTES, emote)) return false;
    return this._send({ type: "emote", emote });
  }

  sendMissionPass(taskTitle) {
    if (!this.isCoopActive()) return false;
    return this._send({ type: "mission_pass", taskTitle });
  }

  sendMapChange(mapId, x, z, y = 0) {
    if (!this.isCoopActive()) return false;
    if (mapId) this.lastMapId = mapId;
    this._lastDiscreteKey = "";
    this._lastSentState = null;
    return this._send({ type: "map_change", mapId, x, y: round2(y), z });
  }

  sendDestroy(ids, mapId = this.lastMapId) {
    if (!this.isCoopActive() || !Array.isArray(ids) || !ids.length) return false;
    return this._send({ type: "destroy", mapId: mapId || this.lastMapId || "village", ids });
  }

  sendTeamCreate(name = "") {
    if (!this.isCoopActive()) return false;
    return this._send({ type: "team_create", name: String(name || "").slice(0, 16) });
  }

  sendTeamJoin(code) {
    if (!this.isCoopActive()) return false;
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) return false;
    return this._send({ type: "team_join", code: clean });
  }

  sendTeamLeave() {
    if (!this.isCoopActive()) return false;
    return this._send({ type: "team_leave" });
  }

  sendTeamChat(text) {
    if (!this.isCoopActive()) return false;
    const clean = String(text || "").slice(0, 160);
    if (!clean.trim()) return false;
    return this._send({ type: "team_chat", text: clean });
  }

  sendMonsterHit({ mapId, monsterId, damage, kind = "melee", slow = 0, push = 0, fromX = 0, fromY = 0, fromZ = 0 } = {}) {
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
      fromY: round2(fromY),
      fromZ,
    });
  }

  pauseForIdle(reason = "Paused Co-op while idle. Move or click to rejoin.") {
    if (!this.isPreferenceEnabled() || this.idlePaused) return false;
    this.idlePaused = true;
    this._manualClose = true;
    this._connectSeq += 1;
    this.connecting = false;
    this._clearTimers();
    this._closeSocketOnly();
    this.onlinePlayers.clear();
    this.onlineMonsters.clear();
    this.callbacks.onStatus?.(reason);
    this.callbacks.onConnectionChange?.(false, { idlePaused: true });
    return true;
  }

  resumeFromIdle(localState = {}) {
    if (!this.idlePaused || !this.isPreferenceEnabled()) return false;
    this.idlePaused = false;
    this.connect(localState).catch(() => {});
    return true;
  }

  handleVisibilityChange(hidden, getLocalState) {
    if (this._hiddenTimer) {
      clearTimeout(this._hiddenTimer);
      this._hiddenTimer = null;
    }
    if (hidden) {
      if (this.hiddenPauseMs > 0 && (this.isCoopActive() || this.connecting)) {
        this._hiddenTimer = setTimeout(() => {
          this._hiddenTimer = null;
          this.pauseForIdle("Paused Co-op while tab was hidden. Return to rejoin.");
        }, this.hiddenPauseMs);
        this._hiddenTimer.unref?.();
      }
      return;
    }
    if (this.idlePaused) {
      const state = typeof getLocalState === "function" ? (getLocalState() || {}) : {};
      this.resumeFromIdle(state);
    }
  }

  disconnect() {
    this._manualClose = true;
    this.idlePaused = false;
    this.replacedBySession = false;
    this._overflowTried = [];
    this._connectSeq += 1;
    this.connecting = false;
    this._clearTimers();
    this._closeSocketOnly();
    this.onlinePlayers.clear();
    this._playerMeta.clear();
    this.onlineMonsters.clear();
    this.mapPlayerCount = 0;
    this.roomPlayerCount = 0;
    this.lastMapId = "village";
    this.distantMinimapPeers = [];
    this.callbacks.onConnectionChange?.(false, { manual: true });
  }
}
