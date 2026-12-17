/**
 * Zero-dependency Amazon Cognito OAuth 2.0 Authorization Code + PKCE (S256) client.
 *
 * Tokens live in sessionStorage (never localStorage), refresh automatically via
 * Cognito Refresh Token Rotation, and expose Authorization: Bearer <idToken>.
 */

export const AUTH_TOKENS_KEY = "aws_warrior_cognito_tokens_v1";
export const AUTH_PKCE_KEY = "aws_warrior_cognito_pkce_v1";
export const AUTH_PASSKEY_RETURN_KEY = "aws_warrior_passkey_return_v1";
export const AUTH_PASSKEY_RESULT_KEY = "aws_warrior_passkey_result_v1";
const REFRESH_SKEW_MS = 60_000;

function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(segment) {
  const padded = String(segment || "").replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const full = mod ? padded + "=".repeat(4 - mod) : padded;
  const binary = atob(full);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function decodeJwtPayload(token) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(parts[1]));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function getTokenIdentity(token) {
  const claims = decodeJwtPayload(token);
  const email = typeof claims?.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (email) return email;
  const sub = typeof claims?.sub === "string" ? claims.sub.trim() : "";
  if (sub) return sub;
  return String(token || "").trim();
}

export function normalizeGroups(raw) {
  if (Array.isArray(raw)) {
    return raw.map(g => String(g || "").trim()).filter(Boolean).sort();
  }
  if (typeof raw === "string" && raw.trim()) {
    return raw.split(",").map(g => g.trim()).filter(Boolean).sort();
  }
  return [];
}

export function userFromIdToken(idToken) {
  const claims = decodeJwtPayload(idToken);
  if (!claims) return null;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email) return null;
  const groups = normalizeGroups(claims["cognito:groups"]);
  return {
    email,
    sub: String(claims.sub || ""),
    username: String(claims["cognito:username"] || email),
    groups,
    isTeacher: groups.includes("teachers"),
    exp: Number(claims.exp) || 0,
  };
}

export function authHeaders(idToken, extra = {}) {
  const token = String(idToken || "").trim();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export function createAuthClient({
  getConfig = () => globalThis.__AWS_WARRIOR_AUTH__ || {},
  storage = undefined,
  fetcher = (...args) => globalThis.fetch(...args),
  cryptoObj = globalThis.crypto,
  locationObj = undefined,
  now = () => Date.now(),
} = {}) {
  let inflightRefresh = null;
  const shareGlobalRefresh = storage === undefined && locationObj === undefined;
  const getInflightRefresh = () => (shareGlobalRefresh
    ? (globalThis.__AWS_WARRIOR_AUTH_REFRESH__ || null)
    : inflightRefresh);
  const setInflightRefresh = promise => {
    inflightRefresh = promise;
    if (shareGlobalRefresh) {
      globalThis.__AWS_WARRIOR_AUTH_REFRESH__ = promise;
    }
  };
  const resolveStorage = () => (storage === undefined
    ? (typeof globalThis.sessionStorage !== "undefined" ? globalThis.sessionStorage : null)
    : storage);
  const resolveLocation = () => (locationObj === undefined
    ? (typeof globalThis.window !== "undefined" ? globalThis.window.location : null)
    : locationObj);

  function config() {
    const raw = getConfig() || {};
    const domain = String(raw.domain || "").trim().replace(/\/+$/, "");
    return {
      region: String(raw.region || "").trim(),
      userPoolId: String(raw.userPoolId || "").trim(),
      clientId: String(raw.clientId || "").trim(),
      domain,
    };
  }

  function isConfigured() {
    const cfg = config();
    return Boolean(cfg.domain && cfg.clientId);
  }

  function readTokens() {
    try {
      const raw = resolveStorage()?.getItem?.(AUTH_TOKENS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && parsed.idToken ? parsed : null;
    } catch {
      return null;
    }
  }

  function storeTokens(tokens) {
    if (!tokens || !tokens.idToken) {
      clearTokens();
      return null;
    }
    const claims = decodeJwtPayload(tokens.idToken);
    const expMs = Number(claims?.exp) > 0
      ? Number(claims.exp) * 1000
      : now() + (Number(tokens.expiresIn) || 3600) * 1000;
    const record = {
      idToken: String(tokens.idToken),
      accessToken: String(tokens.accessToken || ""),
      refreshToken: String(tokens.refreshToken || ""),
      expiresAtMs: expMs,
    };
    try {
      resolveStorage()?.setItem?.(AUTH_TOKENS_KEY, JSON.stringify(record));
    } catch {
      // Ignore restricted storage errors.
    }
    return record;
  }

  function clearTokens() {
    try {
      const store = resolveStorage();
      store?.removeItem?.(AUTH_TOKENS_KEY);
      store?.removeItem?.(AUTH_PKCE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  function getCurrentUser() {
    const rec = readTokens();
    if (!rec?.idToken) return null;
    return userFromIdToken(rec.idToken);
  }

  function isSignedIn() {
    const rec = readTokens();
    if (!rec?.idToken) return false;
    if (rec.expiresAtMs > now() + 5000) return true;
    return Boolean(rec.refreshToken);
  }

  async function randomBase64Url(byteLen = 32) {
    const buf = new Uint8Array(byteLen);
    cryptoObj.getRandomValues(buf);
    return base64UrlEncode(buf);
  }

  async function pkceChallenge(verifier) {
    const digest = await cryptoObj.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return base64UrlEncode(new Uint8Array(digest));
  }

  function redirectUri() {
    const origin = resolveLocation()?.origin || "http://localhost:8080";
    return `${origin}/auth-callback.html`;
  }

  function sanitizeReturnTo(raw) {
    const val = String(raw || "/").trim();
    if (!val.startsWith("/") || val.startsWith("//")) return "/";
    return val;
  }

  async function buildAuthorizeUrl({ returnTo = "", screenHint = "" } = {}) {
    const cfg = config();
    if (!cfg.domain || !cfg.clientId) {
      throw new Error("Cognito authentication is not configured for this environment.");
    }
    const state = await randomBase64Url(24);
    const verifier = await randomBase64Url(48);
    const challenge = await pkceChallenge(verifier);
    const loc = resolveLocation();
    const safeReturn = sanitizeReturnTo(
      returnTo || `${loc?.pathname || "/"}${loc?.search || ""}${loc?.hash || ""}`,
    );
    try {
      resolveStorage()?.setItem?.(
        AUTH_PKCE_KEY,
        JSON.stringify({ state, verifier, returnTo: safeReturn, createdAt: now() }),
      );
    } catch {
      // Ignore storage failures.
    }
    const params = new URLSearchParams({
      response_type: "code",
      client_id: cfg.clientId,
      redirect_uri: redirectUri(),
      scope: "openid email profile",
      code_challenge_method: "S256",
      code_challenge: challenge,
      state,
    });
    if (screenHint === "signup") {
      params.set("screen_hint", "signup");
    }
    return `${cfg.domain}/oauth2/authorize?${params.toString()}`;
  }

  async function signIn(options = {}) {
    const url = await buildAuthorizeUrl(options);
    const loc = resolveLocation();
    if (loc && typeof loc.assign === "function") {
      loc.assign(url);
    } else if (loc) {
      loc.href = url;
    }
    return url;
  }

  function buildPasskeyAddUrl({ returnTo = "" } = {}) {
    const cfg = config();
    if (!cfg.domain || !cfg.clientId) {
      throw new Error("Cognito authentication is not configured for this environment.");
    }
    const loc = resolveLocation();
    const safeReturn = sanitizeReturnTo(
      returnTo || `${loc?.pathname || "/"}${loc?.search || ""}${loc?.hash || ""}`,
    );
    try {
      resolveStorage()?.setItem?.(AUTH_PASSKEY_RETURN_KEY, safeReturn);
    } catch {
      // Ignore storage failures.
    }
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri(),
      response_type: "code",
      scope: "openid email profile",
    });
    return `${cfg.domain}/passkeys/add?${params.toString()}`;
  }

  function enrollPasskey(options = {}) {
    const url = buildPasskeyAddUrl(options);
    const loc = resolveLocation();
    if (loc && typeof loc.assign === "function") {
      loc.assign(url);
    } else if (loc) {
      loc.href = url;
    }
    return url;
  }

  function consumePasskeyResult() {
    try {
      const store = resolveStorage();
      const val = store?.getItem?.(AUTH_PASSKEY_RESULT_KEY) || "";
      if (val) store?.removeItem?.(AUTH_PASSKEY_RESULT_KEY);
      return val;
    } catch {
      return "";
    }
  }

  async function handleAuthCallback(searchStr = resolveLocation()?.search || "") {
    const cfg = config();
    if (!cfg.domain || !cfg.clientId) {
      throw new Error("Cognito authentication is not configured.");
    }
    const params = new URLSearchParams(String(searchStr || "").replace(/^\?/, ""));
    const passkeyResult = params.get("result");
    if (passkeyResult) {
      let returnTo = "/";
      try {
        const store = resolveStorage();
        const saved = store?.getItem?.(AUTH_PASSKEY_RETURN_KEY);
        if (saved) returnTo = sanitizeReturnTo(saved);
        store?.removeItem?.(AUTH_PASSKEY_RETURN_KEY);
      } catch {}
      if (passkeyResult === "success") {
        try {
          resolveStorage()?.setItem?.(AUTH_PASSKEY_RESULT_KEY, "success");
        } catch {}
        return {
          ok: true,
          passkeyResult: "success",
          returnTo,
          user: getCurrentUser(),
        };
      }
      if (passkeyResult === "invalid_session") {
        throw new Error("Your Cognito login cookie expired. Click Try Sign In Again, then click Add Passkey right after signing in.");
      }
      throw new Error(`Passkey setup did not complete (${passkeyResult}).`);
    }
    const oauthErr = params.get("error");
    if (oauthErr) {
      const desc = params.get("error_description") || oauthErr;
      throw new Error(desc);
    }
    const code = params.get("code") || "";
    const returnedState = params.get("state") || "";
    if (!code || !returnedState) {
      throw new Error("Missing authorization code or state parameter.");
    }

    let pkce = null;
    try {
      const raw = resolveStorage()?.getItem?.(AUTH_PKCE_KEY);
      pkce = raw ? JSON.parse(raw) : null;
    } catch {
      pkce = null;
    }
    if (!pkce || pkce.state !== returnedState || !pkce.verifier) {
      throw new Error("Authentication state mismatch or expired. Please sign in again.");
    }
    try {
      resolveStorage()?.removeItem?.(AUTH_PKCE_KEY);
    } catch {}

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: cfg.clientId,
      code,
      redirect_uri: redirectUri(),
      code_verifier: pkce.verifier,
    });
    const resp = await fetcher(`${cfg.domain}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.id_token) {
      throw new Error(data?.error_description || data?.error || "Failed to complete sign-in.");
    }

    const stored = storeTokens({
      idToken: data.id_token,
      accessToken: data.access_token || "",
      refreshToken: data.refresh_token || "",
      expiresIn: data.expires_in,
    });
    return {
      ok: true,
      returnTo: sanitizeReturnTo(pkce.returnTo || "/"),
      user: userFromIdToken(stored.idToken),
      tokens: stored,
    };
  }

  async function refreshSession() {
    const existing = getInflightRefresh();
    if (existing) return await existing;
    const promise = (async () => {
      const cfg = config();
      const rec = readTokens();
      if (!cfg.domain || !cfg.clientId || !rec?.refreshToken) {
        clearTokens();
        return "";
      }
      try {
        const body = new URLSearchParams({
          grant_type: "refresh_token",
          client_id: cfg.clientId,
          refresh_token: rec.refreshToken,
        });
        const resp = await fetcher(`${cfg.domain}/oauth2/token`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: body.toString(),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.id_token) {
          clearTokens();
          return "";
        }
        const updated = storeTokens({
          idToken: data.id_token,
          accessToken: data.access_token || rec.accessToken,
          // Preserve rotated refresh token when Cognito Refresh Token Rotation returns a new one.
          refreshToken: data.refresh_token || rec.refreshToken,
          expiresIn: data.expires_in,
        });
        return updated?.idToken || "";
      } catch {
        return "";
      }
    })().finally(() => {
      if (getInflightRefresh() === promise) setInflightRefresh(null);
    });
    setInflightRefresh(promise);
    return await promise;
  }

  async function getValidIdToken({ forceRefresh = false } = {}) {
    const rec = readTokens();
    if (!rec?.idToken) return "";
    if (!forceRefresh && rec.expiresAtMs > now() + REFRESH_SKEW_MS) {
      return rec.idToken;
    }
    if (rec.refreshToken && isConfigured()) {
      const refreshed = await refreshSession();
      if (refreshed) return refreshed;
    }
    return rec.expiresAtMs > now() ? rec.idToken : "";
  }

  async function signOut({ returnTo = "/" } = {}) {
    const cfg = config();
    const rec = readTokens();
    if (cfg.domain && cfg.clientId && rec?.refreshToken) {
      try {
        await fetcher(`${cfg.domain}/oauth2/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            token: rec.refreshToken,
            client_id: cfg.clientId,
          }).toString(),
        });
      } catch {
        // Best-effort revocation before clearing local session.
      }
    }
    clearTokens();
    if (cfg.domain && cfg.clientId) {
      const loc = resolveLocation();
      const origin = loc?.origin || "http://localhost:8080";
      const safePath = sanitizeReturnTo(returnTo);
      const logoutUri = `${origin}${safePath}`;
      const url = `${cfg.domain}/logout?client_id=${encodeURIComponent(cfg.clientId)}&logout_uri=${encodeURIComponent(logoutUri)}`;
      if (loc && typeof loc.assign === "function") {
        loc.assign(url);
      } else if (loc) {
        loc.href = url;
      }
      return url;
    }
    return "";
  }

  async function authFetch(url, init = {}) {
    const token = await getValidIdToken();
    if (!token) {
      throw new Error("Sign in required.");
    }
    const headers = authHeaders(token, init.headers || {});
    let resp = await fetcher(url, { ...init, headers });
    if (resp.status === 401 && readTokens()?.refreshToken && isConfigured()) {
      const fresh = await getValidIdToken({ forceRefresh: true });
      if (fresh) {
        resp = await fetcher(url, { ...init, headers: authHeaders(fresh, init.headers || {}) });
      }
    }
    return resp;
  }

  return {
    getConfig: config,
    isConfigured,
    getStoredTokens: readTokens,
    storeTokens,
    clearTokens,
    getCurrentUser,
    isSignedIn,
    buildAuthorizeUrl,
    signIn,
    buildPasskeyAddUrl,
    enrollPasskey,
    consumePasskeyResult,
    handleAuthCallback,
    getValidIdToken,
    signOut,
    authFetch,
  };
}

export const defaultAuth = createAuthClient();
export const getAuthConfig = () => defaultAuth.getConfig();
export const isAuthConfigured = () => defaultAuth.isConfigured();
export const getStoredTokens = () => defaultAuth.getStoredTokens();
export const storeTokens = tokens => defaultAuth.storeTokens(tokens);
export const clearStoredTokens = () => defaultAuth.clearTokens();
export const getCurrentUser = () => defaultAuth.getCurrentUser();
export const isSignedIn = () => defaultAuth.isSignedIn();
export const signIn = opts => defaultAuth.signIn(opts);
export const enrollPasskey = opts => defaultAuth.enrollPasskey(opts);
export const consumePasskeyResult = () => defaultAuth.consumePasskeyResult();
export const handleAuthCallback = search => defaultAuth.handleAuthCallback(search);
export const getValidIdToken = opts => defaultAuth.getValidIdToken(opts);
export const signOut = opts => defaultAuth.signOut(opts);
export const authFetch = (url, init) => defaultAuth.authFetch(url, init);
