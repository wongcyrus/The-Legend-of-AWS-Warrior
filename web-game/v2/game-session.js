import { authHeaders, getTokenIdentity, getValidIdToken } from "./auth.js?v=20261217-cognito-29";

export const MP_SESSION_STORAGE_PREFIX = "aws_warrior_active_session_v1:";
export const MP_SESSION_CHANNEL = "aws-warrior-game-session-v1";
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function fallbackHashHex(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function generateSessionId(uuidFn) {
  let raw = "";
  if (typeof uuidFn === "function") {
    try {
      raw = String(uuidFn() || "").trim();
    } catch {
      raw = "";
    }
  } else if (typeof globalThis.crypto?.randomUUID === "function") {
    raw = globalThis.crypto.randomUUID();
  }
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "");
  if (SESSION_ID_RE.test(cleaned)) return cleaned;
  const partA = Math.random().toString(36).slice(2, 10);
  const partB = Date.now().toString(36);
  const partC = Math.random().toString(36).slice(2, 10);
  return `s_${partA}_${partB}_${partC}`.slice(0, 48);
}

export class GameSessionGuard {
  constructor({
    baseUrl = "",
    storage = globalThis.localStorage,
    fetchImpl = (...args) => globalThis.fetch(...args),
    BroadcastChannelImpl = globalThis.BroadcastChannel,
    windowObj = typeof window !== "undefined" ? window : null,
    channelName = MP_SESSION_CHANNEL,
    soloHeartbeatMs = 15_000,
    coopHeartbeatMs = 30_000,
    isCoopConnected = () => false,
    onReplaced = null,
    onClaimed = null,
    uuid = null,
    getToken = null,
  } = {}) {
    this.baseUrl = baseUrl ? (baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`) : "";
    this.storage = storage;
    this.fetchImpl = fetchImpl;
    this.BroadcastChannelImpl = BroadcastChannelImpl;
    this.windowObj = windowObj;
    this.channelName = channelName;
    this.soloHeartbeatMs = Math.max(1000, Number(soloHeartbeatMs) || 15_000);
    this.coopHeartbeatMs = Math.max(1000, Number(coopHeartbeatMs) || 30_000);
    this.isCoopConnected = isCoopConnected;
    this.onReplaced = onReplaced;
    this.onClaimed = onClaimed;
    this.uuid = uuid;
    this.getToken = getToken;

    this.sessionId = generateSessionId(this.uuid);
    this.activeKey = "";
    this.keyScope = "";
    this.replaced = false;
    this._claimGen = 0;
    this._heartbeatTimer = null;
    this._scopeCache = new Map();
    this._channel = null;
    this._onStorageBound = null;
    this._onChannelMsgBound = null;

    this._bindLocalListeners();
  }

  get _storageKey() {
    return this.keyScope ? `${MP_SESSION_STORAGE_PREFIX}${this.keyScope}` : "";
  }

  async _computeKeyScope(tokenOrIdentity) {
    const identity = getTokenIdentity(tokenOrIdentity);
    if (!identity) return "";
    if (this._scopeCache.has(identity)) return this._scopeCache.get(identity);
    let scope = "";
    try {
      if (typeof globalThis.crypto?.subtle?.digest === "function") {
        const bytes = new TextEncoder().encode(identity);
        const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
        scope = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
      }
    } catch {
      scope = "";
    }
    if (!scope) {
      scope = fallbackHashHex(identity);
    }
    this._scopeCache.set(identity, scope);
    return scope;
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

  _fetch(url, init) {
    const fn = this.fetchImpl;
    return fn === globalThis.fetch && typeof globalThis.fetch === "function"
      ? globalThis.fetch(url, init)
      : fn(url, init);
  }

  _bindLocalListeners() {
    if (typeof this.BroadcastChannelImpl === "function" && !this._channel) {
      try {
        this._channel = new this.BroadcastChannelImpl(this.channelName);
        this._onChannelMsgBound = event => {
          const msg = event?.data;
          if (!msg || msg.type !== "session_claim") return;
          if (!this.activeKey || !this.keyScope || this.replaced) return;
          if (msg.keyScope === this.keyScope && msg.sessionId && msg.sessionId !== this.sessionId) {
            this.markReplaced({
              source: "tab",
              reason: "Your account was opened in another tab in this browser.",
            });
          }
        };
        if (typeof this._channel.addEventListener === "function") {
          this._channel.addEventListener("message", this._onChannelMsgBound);
        } else {
          this._channel.onmessage = this._onChannelMsgBound;
        }
      } catch {
        this._channel = null;
      }
    }

    if (this.windowObj?.addEventListener && !this._onStorageBound) {
      this._onStorageBound = event => {
        if (!this.activeKey || !this.keyScope || this.replaced) return;
        if (event?.key && event.key !== this._storageKey) return;
        const parsed = this._readStoredClaim(this._storageKey);
        if (parsed?.sessionId && parsed.sessionId !== this.sessionId) {
          this.markReplaced({
            source: "tab",
            reason: "Your account was opened in another tab in this browser.",
          });
        }
      };
      this.windowObj.addEventListener("storage", this._onStorageBound);
    }
  }

  _readStoredClaim(storageKey) {
    if (!storageKey) return null;
    try {
      const raw = this._readStorage(storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  _stopHeartbeat() {
    if (this._heartbeatTimer) {
      clearTimeout(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  _scheduleHeartbeat() {
    this._stopHeartbeat();
    if (!this.activeKey || this.replaced || !this.baseUrl) return;
    const delay = this.isCoopConnected?.() ? this.coopHeartbeatMs : this.soloHeartbeatMs;
    this._heartbeatTimer = setTimeout(async () => {
      this._heartbeatTimer = null;
      if (!this.activeKey || this.replaced) return;
      await this.checkHeartbeat();
      if (this.activeKey && !this.replaced) {
        this._scheduleHeartbeat();
      }
    }, delay);
    this._heartbeatTimer.unref?.();
  }

  markReplaced({ source = "server", reason = "Your account was opened in another browser tab or device." } = {}) {
    if (this.replaced) return false;
    this.replaced = true;
    this._claimGen += 1;
    this._stopHeartbeat();
    try {
      this.onReplaced?.({ source, reason });
    } catch {
      // Protect caller loop from callback exceptions.
    }
    return true;
  }

  async _sendSessionRequest(idToken, payload, { keepalive = false } = {}) {
    let token = String(idToken || "").trim();
    if (typeof this.getToken === "function") {
      try {
        const fresh = String((await this.getToken()) || "").trim();
        if (fresh) token = fresh;
      } catch {}
    } else if (!token) {
      token = await getValidIdToken();
    }
    if (!this.baseUrl || !this.fetchImpl || !token) return null;
    try {
      const resp = await this._fetch(`${this.baseUrl}game-session`, {
        method: "POST",
        headers: authHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify(payload),
        ...(keepalive ? { keepalive: true } : {}),
      });
      if (!resp || !resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  }

  async claim(apiKey, { freshSession = false } = {}) {
    const cleanedKey = String(apiKey || "").trim();
    if (!cleanedKey) {
      await this.clear();
      return { active: false };
    }
    const prevKey = this.activeKey;
    const prevSid = this.sessionId;
    const prevStorageKey = this._storageKey;
    const prevReplaced = this.replaced;
    if (prevKey && prevKey !== cleanedKey && !prevReplaced) {
      const current = this._readStoredClaim(prevStorageKey);
      if (!current || current.sessionId === prevSid) {
        this._writeStorage(prevStorageKey, "");
      }
      this._sendSessionRequest(prevKey, { action: "release", sessionId: prevSid }, { keepalive: true }).catch(() => {});
    }

    if (freshSession || this.replaced || (prevKey && prevKey !== cleanedKey) || !SESSION_ID_RE.test(this.sessionId)) {
      this.sessionId = generateSessionId(this.uuid);
    }
    const gen = ++this._claimGen;
    this.activeKey = cleanedKey;
    this.replaced = false;
    const scope = await this._computeKeyScope(cleanedKey);
    if (gen !== this._claimGen) return { active: false };
    this.keyScope = scope;

    const claimPayload = {
      type: "session_claim",
      keyScope: scope,
      sessionId: this.sessionId,
      ts: Date.now(),
    };
    this._writeStorage(this._storageKey, JSON.stringify({ sessionId: this.sessionId, ts: claimPayload.ts }));
    try {
      this._channel?.postMessage?.(claimPayload);
    } catch {
      // Ignore BroadcastChannel post errors.
    }

    const res = await this._sendSessionRequest(cleanedKey, {
      action: "claim",
      sessionId: this.sessionId,
    });
    if (gen !== this._claimGen) return { active: false };

    this._scheduleHeartbeat();
    try {
      this.onClaimed?.({ sessionId: this.sessionId, takenOver: Boolean(res?.takenOver) });
    } catch {
      // Ignore callback error.
    }
    return {
      active: true,
      sessionId: this.sessionId,
      takenOver: Boolean(res?.takenOver),
    };
  }

  async observeExternalKeyChange(apiKey) {
    const cleanedKey = String(apiKey || "").trim();
    if (!cleanedKey) {
      this._claimGen += 1;
      this.activeKey = "";
      this.keyScope = "";
      this.replaced = false;
      this._stopHeartbeat();
      return { active: false };
    }
    const gen = ++this._claimGen;
    const scope = await this._computeKeyScope(cleanedKey);
    if (gen !== this._claimGen) return { active: false };
    this.activeKey = cleanedKey;
    this.keyScope = scope;
    const existing = this._readStoredClaim(this._storageKey);
    if (existing?.sessionId && existing.sessionId !== this.sessionId) {
        this.markReplaced({
          source: "tab",
          reason: "Your account is active in another tab in this browser.",
        });
      return { active: false, replaced: true };
    }
    const hb = await this.checkHeartbeat();
    if (!this.replaced && this.activeKey) {
      this._scheduleHeartbeat();
    }
    return hb || { active: true, sessionId: this.sessionId };
  }

  async checkHeartbeat() {
    if (!this.activeKey || this.replaced) return null;
    if (this._storageKey) {
      const existing = this._readStoredClaim(this._storageKey);
      if (existing?.sessionId && existing.sessionId !== this.sessionId) {
        this.markReplaced({
          source: "tab",
          reason: "Your account was opened in another tab in this browser.",
        });
        return { active: false, replaced: true };
      }
    }
    if (!this.baseUrl) return null;
    const data = await this._sendSessionRequest(this.activeKey, {
      action: "heartbeat",
      sessionId: this.sessionId,
    });
    if (!data) return null;
    if (data.replaced === true || data.active === false) {
      this.markReplaced({
        source: "server",
        reason: "Your account was opened in another browser or device.",
      });
    }
    return data;
  }

  async takeOver() {
    if (!this.activeKey) return { active: false };
    return await this.claim(this.activeKey, { freshSession: true });
  }

  async release() {
    this._stopHeartbeat();
    this._claimGen += 1;
    if (!this.activeKey || this.replaced) return false;
    const key = this.activeKey;
    const sid = this.sessionId;
    const storageKey = this._storageKey;
    if (storageKey) {
      const current = this._readStoredClaim(storageKey);
      if (!current || current.sessionId === sid) {
        this._writeStorage(storageKey, "");
      }
    }
    await this._sendSessionRequest(key, { action: "release", sessionId: sid }, { keepalive: true });
    return true;
  }

  async clear() {
    await this.release();
    this.activeKey = "";
    this.keyScope = "";
    this.replaced = false;
  }

  destroy() {
    this._stopHeartbeat();
    this._claimGen += 1;
    if (this._channel) {
      try {
        if (typeof this._channel.removeEventListener === "function" && this._onChannelMsgBound) {
          this._channel.removeEventListener("message", this._onChannelMsgBound);
        }
        this._channel.close?.();
      } catch {
        // Ignore close errors.
      }
      this._channel = null;
      this._onChannelMsgBound = null;
    }
    if (this.windowObj?.removeEventListener && this._onStorageBound) {
      this.windowObj.removeEventListener("storage", this._onStorageBound);
      this._onStorageBound = null;
    }
  }
}
