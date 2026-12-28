/**
 * Offline 2-Browser Headless Chrome E2E Co-op Multiplayer Test ($0, zero AWS calls).
 *
 * Spins up an in-process Node MultiplayerServer (src/MultiplayerServer/server.mjs) + local HTTP
 * server serving web-game/ and launches two isolated Headless Chrome instances via raw CDP.
 *
 * Scenarios verified:
 *   1. 3D boot & automatic Co-op join across 2 browsers ("Co-op: 2 Online", remote peer visible)
 *   2. Single-room lock UI (#mp-room-locked) & display name update ("ShibaAlpha") synced to peer
 *   3. Instructor-curated multi-room picker UI (#mp-room-select) rendered from /Prod/mp/status
 *   4. No overlapping #mp-emotes bar + full 3D remote weapon & shield mounting across switches
 *   5. Shared monster #0 dual-contributor kill -> "#defeated === 1" & "CO-OP KILL!" on both browsers
 *   6. Remote real 3D Cloud Arts (base lightning, Susanoo combo, 5-Art Ultimate) rendered on peer
 *   7. Portal travel to Frostpeak Highlands -> remote peer clears & 15 Highland monsters load
 *   8. Co-op toggle Off -> 3-error Safe Solo circuit breaker -> ?solo=1 URL bypass
 *   9. One Key = One Game Session: 3rd browser with key-alpha locks Browser A, then Take Over flips lock back
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { signJoinTicket } from "../../src/MultiplayerServer/auth.mjs";
import { createMultiplayerServer } from "../../src/MultiplayerServer/server.mjs";

const repoRoot = resolve(new URL("../..", import.meta.url).pathname);
const webGameRoot = resolve(repoRoot, "web-game");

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

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolveBody({});
      try {
        resolveBody(JSON.parse(raw));
      } catch (err) {
        rejectBody(err);
      }
    });
    req.on("error", rejectBody);
  });
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    socket.addEventListener("message", event => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        }
      } else if (msg.method === "Runtime.exceptionThrown") {
        const details = msg.params?.exceptionDetails;
        const text = details?.exception?.description || details?.text || JSON.stringify(details);
        this.exceptions.push(text);
      }
    });
  }

  static async connect(wsUrl) {
    const socket = new WebSocket(wsUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      socket.addEventListener("open", resolveOpen, { once: true });
      socket.addEventListener("error", rejectOpen, { once: true });
    });
    const client = new Cdp(socket);
    await client.call("Page.enable");
    await client.call("Runtime.enable");
    return client;
  }

  call(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolveCall, rejectCall) => {
      this.pending.set(id, { resolve: resolveCall, reject: rejectCall });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.call("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval failed: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async waitFor(predicateExpr, timeoutMs = 20000, label = predicateExpr, debugExpr = null) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(predicateExpr);
        if (val) return val;
      } catch {
        // Ignore transient navigation/parse timing errors.
      }
      await new Promise(r => setTimeout(r, 80));
    }
    let diag = "";
    if (debugExpr) {
      try {
        diag = ` | state=${JSON.stringify(await this.eval(debugExpr))}`;
      } catch (err) {
        diag = ` | diagErr=${err.message}`;
      }
    }
    throw new Error(`Timed out waiting for: ${label}${diag} | exceptions=${JSON.stringify(this.exceptions)}`);
  }

  close() {
    try {
      this.socket.close();
    } catch {
      // Ignore close errors.
    }
  }
}

async function launchChrome(chromeBin, debugPort, profileDir) {
  const proc = spawn(chromeBin, [
    "--headless=new",
    "--no-sandbox",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    "--window-size=1280,800",
    "about:blank",
  ], { stdio: "ignore" });

  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      target = list.find(t => t.type === "page");
      if (target?.webSocketDebuggerUrl) break;
    } catch {
      // Wait for Chrome DevTools endpoint.
    }
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(target?.webSocketDebuggerUrl, `Chrome DevTools target not ready on port ${debugPort}`);
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  return { proc, cdp };
}

async function killChrome(entry) {
  if (!entry) return;
  entry.cdp?.close();
  if (entry.proc) {
    const exited = new Promise(resolveExit => entry.proc.once("exit", resolveExit));
    entry.proc.kill("SIGKILL");
    await Promise.race([exited, new Promise(r => setTimeout(r, 2000))]);
  }
}

async function run() {
  const roomSecret = "offline-e2e-room-secret-0123456789";
  const mpState = {
    mode: "locked",
    allowedRooms: ["cloudlands"],
    mpRequests: 0,
    activeSessions: new Map(),
  };

  const mpSrv = createMultiplayerServer({ port: 0, hooksPort: 0, tickMs: 40 });
  const mpInfo = await mpSrv.start();
  const readyRes = await fetch(`http://127.0.0.1:${mpInfo.hooksPort}/aws/lambda-microvms/runtime/v1/ready`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(readyRes.status, 200);
  const runRes = await fetch(`http://127.0.0.1:${mpInfo.hooksPort}/aws/lambda-microvms/runtime/v1/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      microvmId: "local-it-vm",
      runHookPayload: JSON.stringify({ roomId: "cloudlands", roomSecret }),
    }),
  });
  assert.equal(runRes.status, 200);

  const makeMockJwt = email => {
    const b64u = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
    return `${b64u({ alg: "none", typ: "JWT" })}.${b64u({ email, sub: email, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
  };
  const tokenAlpha = makeMockJwt("alpha@example.edu");
  const tokenBeta = makeMockJwt("beta@example.edu");
  const playersByKey = {
    [tokenAlpha]: { playerId: "alpha0000001", defaultName: "WarriorAlpha" },
    [tokenBeta]: { playerId: "beta00000002", defaultName: "WarriorBeta" },
  };
  const extractBearer = req => {
    const auth = String(req.headers.authorization || "").trim();
    return auth.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : "";
  };

  const httpServer = createServer(async (req, res) => {
    const host = req.headers.host || "127.0.0.1";
    const url = new URL(req.url || "/", `http://${host}`);
    if (url.pathname.startsWith("/Prod/")) {
      const endpoint = url.pathname.slice("/Prod/".length);
      const sendJson = (body, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (endpoint === "grader-options") {
        return sendJson({
          backends: [{
            id: "python",
            label: "Stateful CloudFormation Lab (Python)",
            wsPath: "/ws",
            sources: [{ id: "sample", label: "AWS Sample Pack", order: 5 }],
          }],
          defaultBackend: "python",
          defaultSource: "sample",
        });
      }
      if (endpoint === "awsaccount") {
        return sendJson({ status: "valid", expiresInSeconds: 14400 });
      }
      if (endpoint === "game/save") {
        return sendJson({ revision: 1, state: { version: 1, passed: [] } });
      }
      if (endpoint === "getpassedtest") return sendJson([]);
      if (endpoint === "getthelastfailedtest") return sendJson({});
      if (endpoint === "voice/wallet") return sendJson({ balance: 0, max: 100, revision: 0 });
      if (endpoint === "voice/completions") return sendJson({ services: [], activities: [], completed: 0, total: 0 });
      if (endpoint === "mp/status" && req.method === "GET") {
        mpState.mpRequests += 1;
        const requested = (url.searchParams.get("roomId") || "").trim().toLowerCase();
        const effectiveRoom = mpState.allowedRooms.includes(requested)
          ? requested
          : mpState.allowedRooms[0];
        return sendJson({
          enabled: true,
          open: true,
          activeHours: "",
          roomId: effectiveRoom,
          defaultRoom: mpState.allowedRooms[0],
          allowedRooms: [...mpState.allowedRooms],
          roomSelectionMode: mpState.mode,
          maxActiveMicrovms: mpState.allowedRooms.length,
          state: "RUNNING",
          active: true,
          rooms: mpState.allowedRooms.map(rid => ({
            roomId: rid,
            state: rid === "cloudlands" ? "RUNNING" : "NONE",
            active: rid === "cloudlands",
          })),
        });
      }
      if (endpoint === "game-session" && req.method === "POST") {
        const body = await readJsonBody(req);
        const key = extractBearer(req);
        if (!playersByKey[key]) return sendJson({ error: "Invalid token" }, 401);
        const action = String(body.action || "").trim();
        const sid = String(body.sessionId || "").trim();
        if (action === "claim") {
          const prev = mpState.activeSessions.get(key);
          mpState.activeSessions.set(key, sid);
          return sendJson({ active: true, sessionId: sid, takenOver: Boolean(prev && prev !== sid) });
        }
        if (action === "heartbeat") {
          const cur = mpState.activeSessions.get(key);
          if (cur && cur !== sid) return sendJson({ active: false, replaced: true });
          mpState.activeSessions.set(key, sid);
          return sendJson({ active: true, sessionId: sid });
        }
        if (action === "release") {
          if (mpState.activeSessions.get(key) === sid) mpState.activeSessions.delete(key);
          return sendJson({ released: true });
        }
        return sendJson({ error: "Bad action" }, 400);
      }
      if (endpoint === "mp/join" && req.method === "POST") {
        mpState.mpRequests += 1;
        const body = await readJsonBody(req);
        const key = extractBearer(req);
        const identity = playersByKey[key];
        if (!identity) return sendJson({ error: "Invalid token" }, 401);
        const sid = String(body.sessionId || "").trim();
        const curSid = mpState.activeSessions.get(key);
        if (sid && curSid && curSid !== sid && !body.takeOver) {
          return sendJson({ error: "This API key is active in another game session.", sessionReplaced: true }, 409);
        }
        if (sid) mpState.activeSessions.set(key, sid);
        const requested = String(body.roomId || "").trim().toLowerCase();
        const valid = mpState.allowedRooms.includes(requested);
        const roomId = valid ? requested : mpState.allowedRooms[0];
        const roomCoerced = mpState.mode !== "open" && Boolean(requested) && !valid;
        const rawDisplay = String(body.displayName || "").trim();
        if (rawDisplay) {
          if (/[<>"'`\\]/.test(rawDisplay) || rawDisplay.length < 2 || rawDisplay.toLowerCase().includes("badterm")) {
            return sendJson(
              {
                error: "That display name is not allowed. Please choose another name.",
                nameRejected: true,
                displayName: mpState.savedNames?.[identity.playerId] || identity.defaultName,
              },
              400,
            );
          }
          mpState.savedNames ||= {};
          mpState.savedNames[identity.playerId] = rawDisplay.slice(0, 20);
        }
        const displayName = (mpState.savedNames && mpState.savedNames[identity.playerId]) || identity.defaultName;
        const joinTicket = signJoinTicket(
          {
            playerId: identity.playerId,
            displayName,
            roomId,
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
          roomSecret,
        );
        return sendJson({
          roomId,
          roomCoerced,
          allowedRooms: [...mpState.allowedRooms],
          roomSelectionMode: mpState.mode,
          microvmId: "local-it-vm",
          wsUrl: `ws://127.0.0.1:${mpInfo.port}/mp`,
          protocols: ["lambda-microvms"],
          joinTicket,
          playerId: identity.playerId,
          displayName,
          expiresInSeconds: 3600,
        });
      }
      return sendJson({ ok: true });
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/game-v2.html";
    if (pathname === "/src/constant.js") {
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

    const file = resolve(webGameRoot, `.${pathname}`);
    if (file !== webGameRoot && !file.startsWith(`${webGameRoot}${sep}`)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error("not file");
      let body = await readFile(file);
      if (pathname === "/v2/main.js") {
        body = Buffer.from(body.toString("utf8").replace(
          "const game = new Game();",
          "const game = new Game(); globalThis.__game = game;",
        ));
      }
      res.writeHead(200, { "Content-Type": MIME[extname(file).toLowerCase()] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });

  await new Promise(resolveListen => httpServer.listen(0, "127.0.0.1", resolveListen));
  const httpPort = httpServer.address().port;
  const gameUrl = `http://127.0.0.1:${httpPort}/game-v2.html`;

  const chromeBin = existsSync("/opt/google/chrome/chrome") ? "/opt/google/chrome/chrome" : "google-chrome";
  const profileA = mkdtempSync(join(tmpdir(), "aws-warrior-mp-a-"));
  const profileB = mkdtempSync(join(tmpdir(), "aws-warrior-mp-b-"));
  const [debugPortA, debugPortB] = await Promise.all([getFreePort(), getFreePort()]);

  let chromeA = null;
  let chromeB = null;
  try {
    [chromeA, chromeB] = await Promise.all([
      launchChrome(chromeBin, debugPortA, profileA),
      launchChrome(chromeBin, debugPortB, profileB),
    ]);

    for (const [chrome, idToken] of [[chromeA, tokenAlpha], [chromeB, tokenBeta]]) {
      await chrome.cdp.call("Page.addScriptToEvaluateOnNewDocument", {
        source: `
          sessionStorage.setItem('aws_warrior_cognito_tokens_v1', JSON.stringify({ idToken: ${JSON.stringify(idToken)}, expiresAtMs: Date.now() + 3600000 }));
          window.confirm = () => true;
        `,
      });
    }

    await Promise.all([
      chromeA.cdp.call("Page.navigate", { url: gameUrl }),
      chromeB.cdp.call("Page.navigate", { url: gameUrl }),
    ]);

    // Scenario 1: Boot & automatic Co-op join across both browsers.
    const readyExpr = `
      document.body?.dataset?.ready === "true" &&
      Boolean(globalThis.__game?.mapActorsReady?.()) &&
      Boolean(globalThis.__game?.multiplayer?.isCoopActive?.()) &&
      document.getElementById("mp-button")?.textContent === "Co-op: 2 Online" &&
      globalThis.__game?.remotePlayers?.players?.size === 1
    `;
    const readyDebugExpr = `({
      ready: document.body?.dataset?.ready,
      mapReady: globalThis.__game?.mapActorsReady?.(),
      mpActive: globalThis.__game?.multiplayer?.isCoopActive?.(),
      mpConnecting: globalThis.__game?.multiplayer?.connecting,
      mpBtn: document.getElementById("mp-button")?.textContent,
      mpOnlineSize: globalThis.__game?.multiplayer?.onlinePlayers?.size,
      remoteSize: globalThis.__game?.remotePlayers?.players?.size,
      status: document.getElementById("status")?.textContent,
      mpDialogStatus: document.getElementById("mp-dialog-status")?.textContent,
    })`;
    await Promise.all([
      chromeA.cdp.waitFor(readyExpr, 35000, "Browser A 3D boot & Co-op 2 Online", readyDebugExpr),
      chromeB.cdp.waitFor(readyExpr, 35000, "Browser B 3D boot & Co-op 2 Online", readyDebugExpr),
    ]);
    assert.equal(await chromeA.cdp.eval(`globalThis.__game.isCoopMonstersActive()`), true);
    assert.equal(await chromeB.cdp.eval(`globalThis.__game.isCoopMonstersActive()`), true);
    const [posA, posB] = await Promise.all([
      chromeA.cdp.eval(`({ x: globalThis.__game.player._position.x, z: globalThis.__game.player._position.z })`),
      chromeB.cdp.eval(`({ x: globalThis.__game.player._position.x, z: globalThis.__game.player._position.z })`),
    ]);
    const bootSeparation = Math.hypot(posA.x - posB.x, posA.z - posB.z);
    assert.ok(
      bootSeparation >= 4.0,
      `Expected Co-op players to spawn apart, got separation=${bootSeparation} (A=${JSON.stringify(posA)}, B=${JSON.stringify(posB)})`,
    );
    console.log("PASS Scenario 1: 2-browser 3D boot + auto-join (Co-op: 2 Online, remote peer synced)");

    // Scenario 2: Locked single-room UI + display name update ("ShibaAlpha") propagates to Browser B.
    await chromeA.cdp.eval(`document.getElementById("mp-button").click()`);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-dialog")?.open &&
       globalThis.__game?.multiplayer?.serverConfig?.roomSelectionMode === "locked" &&
       document.getElementById("mp-room-locked")?.hidden === false`,
      10000,
      "Locked room UI rendered in #mp-dialog",
    );
    const lockedCheck = await chromeA.cdp.eval(`({
      lockedHidden: document.getElementById("mp-room-locked").hidden,
      lockedName: document.getElementById("mp-room-locked-name").textContent,
      selectHidden: document.getElementById("mp-room-select").hidden,
      inputHidden: document.getElementById("mp-room-input").hidden,
    })`);
    assert.deepEqual(lockedCheck, {
      lockedHidden: false,
      lockedName: "cloudlands",
      selectHidden: true,
      inputHidden: true,
    });

    await chromeA.cdp.eval(`
      document.getElementById("mp-display-name").value = "ShibaAlpha";
      document.getElementById("mp-save").click();
    `);
    await chromeA.cdp.waitFor(
      `!document.getElementById("mp-dialog").open && globalThis.__game.multiplayer.isCoopActive()`,
      12000,
      "Browser A reconnect after name change",
    );
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.multiplayer.onlinePlayers.values()].some(p => p.name === "ShibaAlpha")`,
      12000,
      "Browser B sees peer display name ShibaAlpha",
    );
    console.log("PASS Scenario 2: Single-room lock UI verified & display name ShibaAlpha synced to peer");

    // Scenario 3: Multi-room dropdown picker UI rendered when server configures multiple allowed rooms.
    mpState.mode = "picker";
    mpState.allowedRooms = ["cloudlands", "section-b"];
    await chromeA.cdp.eval(`document.getElementById("mp-button").click()`);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-dialog")?.open &&
       document.getElementById("mp-room-select")?.hidden === false &&
       document.getElementById("mp-room-select")?.options?.length === 2`,
      10000,
      "Picker #mp-room-select populated with 2 rooms",
    );
    const pickerCheck = await chromeA.cdp.eval(`({
      selectHidden: document.getElementById("mp-room-select").hidden,
      lockedHidden: document.getElementById("mp-room-locked").hidden,
      values: [...document.getElementById("mp-room-select").options].map(o => o.value),
    })`);
    assert.deepEqual(pickerCheck, {
      selectHidden: false,
      lockedHidden: true,
      values: ["cloudlands", "section-b"],
    });
    await chromeA.cdp.eval(`document.getElementById("mp-close").click()`);
    await chromeA.cdp.waitFor(`!document.getElementById("mp-dialog").open`, 5000);
    mpState.mode = "locked";
    mpState.allowedRooms = ["cloudlands"];
    console.log("PASS Scenario 3: Multi-room picker dropdown renders approved room options cleanly");

    // Scenario 4: Overlapping #mp-emotes removed & remote 3D weapons/shields mount cleanly across swaps.
    assert.equal(await chromeA.cdp.eval(`document.getElementById("mp-emotes") === null`), true);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => Boolean(r.weaponMesh) && Boolean(r.shieldMesh) && r.weaponMountedKey === "daodun|Sword" && r.shieldMountedKey === "daodun|Shield_Round")`,
      12000,
      "Browser B mounts Chef Knife & Shield_Round on remote daodun peer",
    );
    await chromeA.cdp.eval(`globalThis.__game.selectWeapon("Axe", true)`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r.weaponMountedKey === "daodun|Axe" && Boolean(r.weaponMesh) && Boolean(r.model))`,
      12000,
      "Browser B updates remote peer weapon to Axe without dropping hero model",
    );
    await chromeA.cdp.eval(`globalThis.__game.selectHero("fox")`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r.weaponMountedKey === "fox|Axe" && r.weaponMesh?.parent?.name === "Head" && r.shieldMesh?.parent?.name === "Torso2")`,
      15000,
      "Browser B mounts Axe on Fox Head & Shield on Torso2",
    );
    await chromeA.cdp.eval(`globalThis.__game.selectHero("daodun"); globalThis.__game.selectWeapon("Sword", true);`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r.weaponMountedKey === "daodun|Sword" && Boolean(r.weaponMesh))`,
      12000,
      "Browser B restores remote daodun + Sword cleanly",
    );

    // Shield swaps: None -> re-equip Shield_Round (non-disposed cached geometry) -> Shield_Celtic_Golden + block guard pose.
    await chromeA.cdp.eval(`globalThis.__game.selectShield("None")`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r.shieldMountedKey === "" && r.shieldMesh === null)`,
      12000,
      "Browser B unequips remote shield on None",
    );
    await chromeA.cdp.eval(`globalThis.__game.selectShield("Shield_Round")`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => {
        if (r.shieldMountedKey !== "daodun|Shield_Round" || !r.shieldMesh) return false;
        let hasPos = false;
        r.shieldMesh.traverse?.(n => {
          if (n.isMesh && (n.geometry?.attributes?.position?.count || 0) > 0) hasPos = true;
        });
        return hasPos;
      })`,
      12000,
      "Browser B remounts cached Shield_Round with intact BufferGeometry",
    );
    await chromeA.cdp.eval(`globalThis.__game.selectShield("Shield_Celtic_Golden")`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r.shieldMountedKey === "daodun|Shield_Celtic_Golden" && Boolean(r.shieldMesh))`,
      12000,
      "Browser B swaps remote shield to Shield_Celtic_Golden",
    );
    await chromeA.cdp.eval(`globalThis.__game.guard.press()`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r._shieldGuardActive === true)`,
      12000,
      "Browser B raises remote shield on block guard pose",
    );
    await chromeA.cdp.eval(`globalThis.__game.guard.release()`);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.remotePlayers.players.values()].some(r => r._shieldGuardActive === false)`,
      12000,
      "Browser B lowers remote shield when block guard releases",
    );

    // Top-bar Combat Guide label + Settings modal (volume, voice, quality) + Sound On/Off sync.
    const topNavUi = await chromeA.cdp.eval(`({
      manualText: document.getElementById("manual-button")?.textContent?.trim(),
      soundText: document.getElementById("sound-button")?.textContent?.trim(),
      settingsText: document.getElementById("settings-button")?.textContent?.trim(),
      navHasVolume: Boolean(document.querySelector('nav #sound-volume')),
      navHasVoice: Boolean(document.querySelector('nav #attack-voice')),
      navHasQuality: Boolean(document.querySelector('nav #quality')),
    })`);
    assert.deepEqual(topNavUi, {
      manualText: "Combat Guide",
      soundText: "Sound: On",
      settingsText: "Settings",
      navHasVolume: false,
      navHasVoice: false,
      navHasQuality: false,
    });
    await chromeA.cdp.eval(`document.getElementById("settings-button").click()`);
    await chromeA.cdp.waitFor(`document.getElementById("settings-dialog")?.open === true`, 5000, "Settings dialog opens");
    const settingsModalCheck = await chromeA.cdp.eval(`(() => {
      const toggle = document.getElementById("settings-sound-toggle");
      const bgmToggle = document.getElementById("settings-bgm-toggle");
      const vol = document.getElementById("sound-volume");
      const out = document.getElementById("sound-volume-value");
      const quality = document.getElementById("quality");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      if (bgmToggle) {
        bgmToggle.checked = false;
        bgmToggle.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const offText = document.getElementById("sound-button").textContent.trim();
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      if (bgmToggle) {
        bgmToggle.checked = true;
        bgmToggle.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const onText = document.getElementById("sound-button").textContent.trim();
      vol.value = "40";
      vol.dispatchEvent(new Event("input", { bubbles: true }));
      const outText = out.textContent.trim();
      quality.value = "high";
      quality.dispatchEvent(new Event("change", { bubbles: true }));
      return { offText, onText, outText, gameQuality: globalThis.__game.quality };
    })()`);
    assert.deepEqual(settingsModalCheck, {
      offText: "Sound: Off",
      onText: "Sound: On",
      outText: "40%",
      gameQuality: "high",
    });
    await chromeA.cdp.eval(`document.getElementById("settings-close").click()`);
    await chromeA.cdp.waitFor(`!document.getElementById("settings-dialog").open`, 5000, "Settings dialog closes cleanly");

    // Predefined camera viewports: E shortcut / footer click cycles views & resets custom orbit/zoom back to Default.
    const cameraCheck = await chromeA.cdp.eval(`(() => {
      const g = globalThis.__game;
      const lbl = document.getElementById("camera-view-label");
      const sel = document.getElementById("camera-view");
      document.querySelector('[data-control-action="camera"]').click();
      const afterClick = { label: lbl.textContent.trim(), distance: g.cameraDistance, select: sel.value };
      document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", key: "e", bubbles: true }));
      const afterKeyE = { label: lbl.textContent.trim(), distance: g.cameraDistance, select: sel.value };
      g.cameraYaw = 1.25;
      g.cameraDistance = 40;
      g.cameraViewportCustom = true;
      g.syncCameraViewportUI();
      const customLabel = lbl.textContent.trim();
      document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", key: "e", bubbles: true }));
      const afterReset = {
        label: lbl.textContent.trim(),
        distance: g.cameraDistance,
        yaw: g.cameraYaw,
        pitch: g.cameraPitch,
        custom: g.cameraViewportCustom,
        select: sel.value,
      };
      return { afterClick, afterKeyE, customLabel, afterReset };
    })()`);
    assert.deepEqual(cameraCheck, {
      afterClick: { label: "View: Close", distance: 19, select: "close" },
      afterKeyE: { label: "View: Wide", distance: 42, select: "wide" },
      customLabel: "View: Custom",
      afterReset: { label: "View: Default", distance: 29, yaw: 0, pitch: 0.65, custom: false, select: "default" },
    });
    console.log("PASS Scenario 4: #mp-emotes removed & remote 3D weapons/shields synced across hero/weapon switches");

    // Scenario 5: Shared monster #0 dual-contributor kill -> #defeated === "1" & CO-OP KILL! on both browsers.
    const installFeedbackCapture = `
      globalThis.__coopFeedbackTexts = [];
      const fbEl = document.getElementById("combat-feedback");
      if (fbEl && !globalThis.__fbObserved) {
        globalThis.__fbObserved = true;
        new MutationObserver(muts => {
          for (const m of muts) {
            for (const n of m.addedNodes) {
              if (n.textContent) globalThis.__coopFeedbackTexts.push(n.textContent);
            }
          }
        }).observe(fbEl, { childList: true });
      }
    `;
    await Promise.all([
      chromeA.cdp.eval(installFeedbackCapture),
      chromeB.cdp.eval(installFeedbackCapture),
    ]);

    const m0Pos = await chromeA.cdp.eval(`({
      x: globalThis.__game.enemies[0]._position.x,
      z: globalThis.__game.enemies[0]._position.z,
    })`);
    const moveNearMonster = (x, z) => `(() => {
      const g = globalThis.__game;
      const ctrl = g.player.GetComponent("BasicCharacterController");
      ctrl._target.position.set(${x}, 0, ${z});
      ctrl._position?.set?.(${x}, 0, ${z});
      ctrl._velocity.set(0, 0, 0);
      g.player.SetPosition(ctrl._target.position);
      g.multiplayer.sendState({ ...g.getMultiplayerLocalState(), x: ${x}, z: ${z} }, Date.now() + 5000);
      return true;
    })()`;
    await Promise.all([
      chromeA.cdp.eval(moveNearMonster(m0Pos.x, m0Pos.z + 1)),
      chromeB.cdp.eval(moveNearMonster(m0Pos.x - 1, m0Pos.z)),
    ]);
    await chromeB.cdp.waitFor(
      `[...globalThis.__game.multiplayer.onlinePlayers.values()].filter(p => Math.hypot(p.x - ${m0Pos.x}, p.z - ${m0Pos.z}) < 8).length === 2`,
      10000,
      "Server synced both players near monster #0",
    );

    await chromeA.cdp.eval(`
      globalThis.__game.enemies[0].Broadcast({ topic: "health.damage", value: 45, attacker: globalThis.__game.player });
    `);
    await chromeB.cdp.waitFor(
      `globalThis.__game.enemies[0].GetComponent("HealthComponent")._health === 35`,
      10000,
      "Browser B receives partial monster HP = 35 from Browser A hit",
    );

    await chromeB.cdp.eval(`
      globalThis.__game.enemies[0].Broadcast({ topic: "health.damage", value: 50, attacker: globalThis.__game.player });
    `);
    const killExpr = `
      document.getElementById("defeated")?.textContent === "1" &&
      (globalThis.__coopFeedbackTexts || []).some(t => t.includes("CO-OP KILL!"))
    `;
    await Promise.all([
      chromeA.cdp.waitFor(killExpr, 12000, "Browser A receives dual-contributor CO-OP KILL!"),
      chromeB.cdp.waitFor(killExpr, 12000, "Browser B receives dual-contributor CO-OP KILL!"),
    ]);
    console.log("PASS Scenario 5: Shared monster dual-contributor kill awards #defeated=1 & CO-OP KILL! on both browsers");

    // Scenario 6a: Remote real 3D Cloud Arts (lightning, Susanoo combo, 5-Art Ultimate) appear on Browser B.
    await chromeA.cdp.eval(`(() => {
      const g = globalThis.__game;
      g.infinitiveMagic = true;
      g.selectedSpells = ["lightning"];
      g.spell = "lightning";
      g.castMagic();
      return true;
    })()`);
    await chromeB.cdp.waitFor(
      `globalThis.__game.remotePlayers.magicEffects.active.some(e => e.kind === "lightning")`,
      10000,
      "Browser B renders real 3D lightning bolt from Browser A",
    );
    await chromeA.cdp.eval(`(() => {
      const g = globalThis.__game;
      g.magic.cooldown = 0;
      g.selectedSpells = ["lightning", "fireball", "frost"];
      g.castMagic();
      return true;
    })()`);
    await chromeB.cdp.waitFor(
      `globalThis.__game.remotePlayers.magicEffects.active.some(e => e.kind === "susanoo-mecha" && Boolean(e.model))`,
      10000,
      "Browser B renders full 3D Susanoo Mecha combo from Browser A",
    );
    await chromeA.cdp.eval(`(() => {
      const g = globalThis.__game;
      g.magic.cooldown = 0;
      g.selectedSpells = ["lightning", "fireball", "frost", "storm", "shockwave"];
      g.castMagic();
      return true;
    })()`);
    await chromeB.cdp.waitFor(
      `globalThis.__game.remotePlayers.magicEffects.active.some(e => e.kind === "release-boundary") &&
       globalThis.__game.remotePlayers.magicEffects.active.some(e => e.kind === "avatar" || e.kind === "titan")`,
      10000,
      "Browser B renders 5-Art Ultimate release-boundary & Avatar/Titan formation from Browser A",
    );
    console.log("PASS Scenario 6a: Real 3D remote Cloud Arts (base, Susanoo combo, 5-Art Ultimate) rendered on peer");

    // Scenario 6: Map travel on Browser B clears peer in Browser A and loads 15 Highland monsters.
    await chromeB.cdp.eval(`globalThis.__game.switchMap("mountains")`);
    await chromeB.cdp.waitFor(
      `globalThis.__game.map?.id === "mountains" &&
       !globalThis.__game.traveling &&
       globalThis.__game.mapActorsReady() &&
       globalThis.__game.multiplayer.onlinePlayers.size === 1`,
      30000,
      "Browser B finishes switchMap to mountains",
    );
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-button").textContent === "Co-op: 1 Online" &&
       globalThis.__game.remotePlayers.players.size === 0`,
      12000,
      "Browser A sees peer leave village upon mountains transition",
    );
    const highlands = await chromeB.cdp.eval(`({
      activeCount: globalThis.__game.enemies.filter(e => Boolean(e.GetComponent("NPCController")?._target?.visible)).length,
      eliteLabel: globalThis.__game.enemies[14]?.GetComponent("NPCController")?.profile?.label || null,
    })`);
    assert.equal(highlands.activeCount, 15);
    assert.equal(highlands.eliteLabel, "Frostpeak Titan");
    console.log("PASS Scenario 6: Map change isolates village peers & loads Frostpeak Highlands (15 monsters)");

    // Scenario 7: Switch to Single-Player (Solo) in Browser A -> solo fallback.
    await chromeA.cdp.eval(`document.getElementById("mp-button").click()`);
    await chromeA.cdp.waitFor(`document.getElementById("mp-dialog")?.open`, 8000);
    await chromeA.cdp.eval(`document.getElementById("mp-mode-solo").click()`);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-coop-options")?.hidden === true &&
       document.getElementById("mp-save")?.textContent === "Switch to Single-Player"`,
      5000,
      "Selecting Single-Player hides Co-op options and updates button label",
    );
    await chromeA.cdp.eval(`document.getElementById("mp-save").click()`);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-button").textContent === "Solo Mode" &&
       globalThis.__game.isCoopMonstersActive() === false`,
      10000,
      "Browser A switches to Single-Player (Solo Mode)",
    );
    console.log("PASS Scenario 7: Single-Player (Solo) mode cleanly hides Co-op fields and falls back to solo");

    // Scenario 8: 3-error Safe Solo circuit breaker + ?solo=1 standalone URL escape hatch.
    await chromeA.cdp.eval(`document.getElementById("mp-button").click()`);
    await chromeA.cdp.waitFor(`document.getElementById("mp-dialog")?.open`, 8000);
    await chromeA.cdp.eval(`document.getElementById("mp-mode-coop").click()`);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-coop-options")?.hidden === false &&
       document.getElementById("mp-save")?.textContent === "Save & Connect"`,
      5000,
      "Selecting Co-op Multiplayer reveals Co-op options and restores Save & Connect label",
    );
    await chromeA.cdp.eval(`document.getElementById("mp-save").click()`);
    await chromeA.cdp.waitFor(
      `!document.getElementById("mp-dialog").open && globalThis.__game.isCoopMonstersActive()`,
      12000,
      "Browser A re-enables Co-op before circuit breaker test",
    );
    const t0 = await chromeA.cdp.eval(`globalThis.__game.clock.elapsedTime`);
    await chromeA.cdp.eval(`
      for (let i = 0; i < 3; i++) {
        globalThis.__game.guardMultiplayer("syntheticFault", () => {
          throw new Error("simulated unknown co-op bug " + i);
        }, "fallback");
      }
    `);
    const safeCheck = await chromeA.cdp.eval(`({
      mpSafeMode: globalThis.__game.mpSafeMode,
      btnText: document.getElementById("mp-button").textContent,
      coopMonsters: globalThis.__game.isCoopMonstersActive(),
      remoteCount: globalThis.__game.remotePlayers.players.size,
    })`);
    assert.deepEqual(safeCheck, {
      mpSafeMode: true,
      btnText: "Co-op: Safe Solo",
      coopMonsters: false,
      remoteCount: 0,
    });
    await chromeA.cdp.waitFor(
      `globalThis.__game.clock.elapsedTime > ${t0}`,
      5000,
      `Expected game loop to continue running in Safe Solo (from ${t0})`,
      `({ elapsed: globalThis.__game.clock.elapsedTime, locked: globalThis.__game.sessionLocked, mpSafeMode: globalThis.__game.mpSafeMode })`,
    );

    const mpReqsBeforeSolo = mpState.mpRequests;
    await chromeB.cdp.call("Page.navigate", { url: `${gameUrl}?solo=1` });
    await chromeB.cdp.waitFor(
      `document.body?.dataset?.ready === "true" && Boolean(globalThis.__game?.mapActorsReady?.())`,
      35000,
      "Browser B boots cleanly in ?solo=1 standalone mode",
    );
    const soloUrlCheck = await chromeB.cdp.eval(`({
      standaloneForced: globalThis.__game.standaloneForced,
      mpNull: globalThis.__game.multiplayer === null,
      remoteNull: globalThis.__game.remotePlayers === null,
      btnText: document.getElementById("mp-button").textContent,
    })`);
    assert.deepEqual(soloUrlCheck, {
      standaloneForced: true,
      mpNull: true,
      remoteNull: true,
      btnText: "Solo Mode",
    });
    assert.equal(mpState.mpRequests, mpReqsBeforeSolo, "?solo=1 must make zero /Prod/mp/* calls");
    console.log("PASS Scenario 8: 3-error Safe Solo circuit breaker + ?solo=1 standalone URL bypass verified");

    // Scenario 9: One Key = One Game Session across separate Chrome profiles (evict + Take Over Here).
    await chromeA.cdp.eval(`document.getElementById("mp-button").click()`);
    await chromeA.cdp.waitFor(`document.getElementById("mp-dialog")?.open`, 8000);
    await chromeA.cdp.eval(`document.getElementById("mp-save").click()`);
    await chromeA.cdp.waitFor(
      `!document.getElementById("mp-dialog").open && globalThis.__game.multiplayer.isCoopActive()`,
      12000,
      "Browser A restores active Co-op before single-session test",
    );

    const profileC = mkdtempSync(join(tmpdir(), "mp-e2e-c-"));
    let chromeC = null;
    try {
      const debugPortC = await getFreePort();
      chromeC = await launchChrome(chromeBin, debugPortC, profileC);
      await chromeC.cdp.call("Page.addScriptToEvaluateOnNewDocument", {
        source: `sessionStorage.setItem('aws_warrior_cognito_tokens_v1', JSON.stringify({ idToken: ${JSON.stringify(tokenAlpha)}, expiresAtMs: Date.now() + 3600000 })); window.confirm = () => true;`,
      });
      await chromeC.cdp.call("Page.navigate", { url: gameUrl });

      await chromeA.cdp.waitFor(
        `globalThis.__game.sessionLocked === true && document.getElementById("session-lock-dialog")?.open === true && !globalThis.__game.multiplayer.isCoopActive()`,
        20000,
        "Browser A locks immediately when Browser C claims key-alpha",
      );
      await chromeC.cdp.waitFor(
        `document.body?.dataset?.ready === "true" && globalThis.__game?.multiplayer?.isCoopActive?.() && globalThis.__game?.sessionLocked === false`,
        35000,
        "Browser C takes over key-alpha session cleanly",
      );

      // Browser A clicks Take Over Here -> Browser A unlocks/reconnects and Browser C locks.
      await chromeA.cdp.eval(`document.getElementById("session-takeover-btn").click()`);
      await chromeA.cdp.waitFor(
        `globalThis.__game.sessionLocked === false && !document.getElementById("session-lock-dialog").open && globalThis.__game.multiplayer.isCoopActive()`,
        15000,
        "Browser A unlocks and reconnects on Take Over Here",
      );
      await chromeC.cdp.waitFor(
        `globalThis.__game.sessionLocked === true && document.getElementById("session-lock-dialog")?.open === true && !globalThis.__game.multiplayer.isCoopActive()`,
        15000,
        "Browser C locks when Browser A takes over key-alpha",
      );
      assert.deepEqual(chromeC.cdp.exceptions, [], `Browser C exceptions: ${chromeC.cdp.exceptions.join("; ")}`);
      console.log("PASS Scenario 9: One-key-one-session locks earlier window & restores on Take Over Here");
    } finally {
      await killChrome(chromeC);
      await rm(profileC, { recursive: true, force: true }).catch(() => {});
    }

    // Scenario 11: XSS / blocked display-name rejection keeps Co-op open and triggers zero alerts.
    await chromeA.cdp.eval(`
      window.__xssAlertCount = 0;
      window.alert = () => { window.__xssAlertCount += 1; };
      document.getElementById("mp-button").click();
    `);
    await chromeA.cdp.waitFor(`document.getElementById("mp-dialog")?.open`, 8000);
    await chromeA.cdp.eval(`
      document.getElementById("mp-display-name").value = "<script>alert(1)</script>";
      document.getElementById("mp-save").click();
    `);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-dialog")?.open === true && document.getElementById("mp-dialog-status")?.classList?.contains("is-error")`,
      5000,
      "XSS name rejected inline without closing Co-op dialog",
    );
    await chromeA.cdp.eval(`
      document.getElementById("mp-display-name").value = "badterm";
      document.getElementById("mp-save").click();
    `);
    await chromeA.cdp.waitFor(
      `document.getElementById("mp-dialog")?.open === true && document.getElementById("mp-dialog-status")?.textContent?.includes("not allowed") && document.getElementById("mp-dialog-status")?.classList?.contains("is-error")`,
      5000,
      "Server-blocked term rejected inline without closing Co-op dialog or dropping connection",
    );
    const xssCheck = await chromeA.cdp.eval(`({
      dialogOpen: document.getElementById("mp-dialog").open,
      coopActive: globalThis.__game.multiplayer.isCoopActive(),
      displayName: globalThis.__game.multiplayer.displayName,
      xssAlertCount: window.__xssAlertCount,
    })`);
    assert.deepEqual(xssCheck, {
      dialogOpen: true,
      coopActive: true,
      displayName: "ShibaAlpha",
      xssAlertCount: 0,
    });
    await chromeA.cdp.eval(`document.getElementById("mp-close").click()`);
    await chromeA.cdp.waitFor(`!document.getElementById("mp-dialog").open`, 5000);
    console.log("PASS Scenario 11: Display-name XSS & blocklist rejections stay inline and preserve live Co-op");

    assert.deepEqual(chromeA.cdp.exceptions, [], `Browser A exceptions: ${chromeA.cdp.exceptions.join("; ")}`);
    assert.deepEqual(chromeB.cdp.exceptions, [], `Browser B exceptions: ${chromeB.cdp.exceptions.join("; ")}`);
    console.log("\nALL 11 OFFLINE MULTI-BROWSER CO-OP E2E SCENARIOS PASSED!");
  } finally {
    await Promise.all([killChrome(chromeA), killChrome(chromeB)]);
    await new Promise(resolveClose => httpServer.close(() => resolveClose()));
    await mpSrv.close();
    await Promise.all([
      rm(profileA, { recursive: true, force: true }).catch(() => {}),
      rm(profileB, { recursive: true, force: true }).catch(() => {}),
    ]);
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
