import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  AUTH_PKCE_KEY,
  AUTH_TOKENS_KEY,
  authHeaders,
  createAuthClient,
  decodeJwtPayload,
  getTokenIdentity,
  userFromIdToken,
} from "../v2/auth.js";

function makeFakeJwt(claims) {
  const b64url = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url(claims)}.sig`;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    clear: () => map.clear(),
  };
}

test("PKCE authorize URL, callback code exchange, user decoding, and refresh token rotation", async () => {
  const storage = makeMemoryStorage();
  let currentMs = 1_750_000_000_000;
  let assignedUrl = "";
  const idToken1 = makeFakeJwt({
    email: "Teacher@Example.Edu",
    sub: "sub-1",
    "cognito:groups": ["teachers", "students"],
    exp: Math.floor(currentMs / 1000) + 3600,
  });
  const idToken2 = makeFakeJwt({
    email: "Teacher@Example.Edu",
    sub: "sub-1",
    "cognito:groups": ["teachers", "students"],
    exp: Math.floor(currentMs / 1000) + 7200,
  });

  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/oauth2/token")) {
      const params = new URLSearchParams(init.body);
      if (params.get("grant_type") === "authorization_code") {
        assert.equal(params.get("code"), "auth-code-123");
        assert.ok(params.get("code_verifier").length >= 43);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id_token: idToken1,
            access_token: "acc-1",
            refresh_token: "ref-1",
            expires_in: 3600,
          }),
        };
      }
      if (params.get("grant_type") === "refresh_token") {
        assert.equal(params.get("refresh_token"), "ref-1");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id_token: idToken2,
            access_token: "acc-2",
            refresh_token: "ref-2-rotated",
            expires_in: 3600,
          }),
        };
      }
    }
    if (String(url).endsWith("/oauth2/revoke")) {
      return { ok: true, status: 200, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const client = createAuthClient({
    getConfig: () => ({
      region: "us-east-1",
      userPoolId: "us-east-1_TestPool",
      clientId: "cid-123",
      domain: "https://warrior-test.auth.us-east-1.amazoncognito.com",
    }),
    storage,
    fetcher,
    cryptoObj: webcrypto,
    locationObj: {
      origin: "https://app.example.edu",
      pathname: "/admin.html",
      search: "",
      hash: "",
      assign: u => { assignedUrl = u; },
    },
    now: () => currentMs,
  });

  assert.equal(client.isConfigured(), true);
  assert.equal(client.isSignedIn(), false);

  const authUrl = await client.signIn({ returnTo: "/admin.html" });
  assert.equal(assignedUrl, authUrl);
  const parsed = new URL(authUrl);
  assert.equal(parsed.searchParams.get("response_type"), "code");
  assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
  assert.equal(parsed.searchParams.get("redirect_uri"), "https://app.example.edu/auth-callback.html");

  const pkce = JSON.parse(storage.getItem(AUTH_PKCE_KEY));
  assert.equal(pkce.returnTo, "/admin.html");

  // Reject state mismatch
  await assert.rejects(
    () => client.handleAuthCallback(`?code=auth-code-123&state=wrong-state`),
    /state mismatch/i,
  );

  // Valid callback exchanges code and stores session tokens
  const res = await client.handleAuthCallback(`?code=auth-code-123&state=${encodeURIComponent(pkce.state)}`);
  assert.equal(res.ok, true);
  assert.equal(res.returnTo, "/admin.html");
  assert.equal(res.user.email, "teacher@example.edu");
  assert.equal(res.user.isTeacher, true);
  assert.equal(client.isSignedIn(), true);
  assert.equal(getTokenIdentity(idToken1), "teacher@example.edu");
  assert.equal(getTokenIdentity(idToken2), "teacher@example.edu");
  assert.deepEqual(authHeaders(idToken1, { Accept: "application/json" }), {
    Authorization: `Bearer ${idToken1}`,
    Accept: "application/json",
  });

  // Advance clock near expiry -> getValidIdToken silently refreshes and saves rotated refresh_token
  currentMs += 3550 * 1000;
  const refreshed = await client.getValidIdToken();
  assert.equal(refreshed, idToken2);
  const storedAfter = JSON.parse(storage.getItem(AUTH_TOKENS_KEY));
  assert.equal(storedAfter.refreshToken, "ref-2-rotated");

  // Sign out revokes refresh token, clears storage, and redirects to Cognito /logout
  const logoutUrl = await client.signOut({ returnTo: "/admin.html" });
  assert.equal(storage.getItem(AUTH_TOKENS_KEY), null);
  assert.ok(logoutUrl.includes("/logout?client_id=cid-123"));
  assert.ok(calls.some(c => c.url.endsWith("/oauth2/revoke")));
});

test("decodeJwtPayload and userFromIdToken handle malformed inputs safely", () => {
  assert.equal(decodeJwtPayload("not-a-jwt"), null);
  assert.equal(userFromIdToken(""), null);
});

test("enrollPasskey targets Cognito Managed Login /passkeys/add and handleAuthCallback handles success & invalid_session", async () => {
  const storage = makeMemoryStorage();
  let assignedUrl = "";
  const client = createAuthClient({
    getConfig: () => ({
      region: "us-east-1",
      userPoolId: "us-east-1_abc123",
      clientId: "cid-123",
      domain: "https://warrior-test.auth.us-east-1.amazoncognito.com",
    }),
    storage,
    locationObj: {
      origin: "https://app.example.edu",
      pathname: "/game-v2.html",
      search: "",
      hash: "",
      assign: u => { assignedUrl = u; },
    },
  });

  const url = client.enrollPasskey({ returnTo: "/tasks.html" });
  assert.equal(assignedUrl, url);
  const parsed = new URL(url);
  assert.equal(parsed.pathname, "/passkeys/add");
  assert.equal(parsed.searchParams.get("client_id"), "cid-123");
  assert.equal(parsed.searchParams.get("redirect_uri"), "https://app.example.edu/auth-callback.html");

  const okRes = await client.handleAuthCallback("?result=success");
  assert.equal(okRes.ok, true);
  assert.equal(okRes.passkeyResult, "success");
  assert.equal(okRes.returnTo, "/tasks.html");
  assert.equal(client.consumePasskeyResult(), "success");
  assert.equal(client.consumePasskeyResult(), "");

  await assert.rejects(
    () => client.handleAuthCallback("?result=invalid_session"),
    /Cognito login cookie expired/i,
  );
});
