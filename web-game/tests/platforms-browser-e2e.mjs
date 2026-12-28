/**
 * Headless Chrome E2E + Visual Verification Suite for 3D Platforms, Slopes,
 * Monster Vertical AI, Camera Follow, 7-Map Sweep, Pass-Under, and 2-Browser Co-op Vertical Sync.
 *
 * Uses Playwright with system Google Chrome + SwiftShader WebGL at 1280x720.
 * Zero external AWS calls ($0).
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { signJoinTicket } from "../../src/MultiplayerServer/auth.mjs";
import { createMultiplayerServer } from "../../src/MultiplayerServer/server.mjs";

const repoRoot = resolve(new URL("../..", import.meta.url).pathname);
const webGameRoot = resolve(repoRoot, "web-game");
const SCREENSHOT_DIR = "/home/developer/.gemini/antigravity-cli/brain/1101d4cd-5458-46e4-afd4-641bac9963e9/scratch/platforms-qa";
mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function loadPlaywright() {
  const explicitPath = "/home/developer/Documents/ProvePresent/node_modules/playwright/index.mjs";
  if (existsSync(explicitPath)) {
    return await import(pathToFileURL(explicitPath).href);
  }
  return await import("playwright");
}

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
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};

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

function makeMockJwt(email) {
  const b64u = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64u({ alg: "none", typ: "JWT" })}.${b64u({ email, sub: email, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitForCondition(page, fn, arg = undefined, { timeoutMs = 25000, intervalMs = 100, label = "condition", debugFn = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastVal = null;
  while (Date.now() < deadline) {
    try {
      lastVal = await page.evaluate(fn, arg);
      if (lastVal) return lastVal;
    } catch {
      // ignore transient eval timing
    }
    await sleep(intervalMs);
  }
  let diag = "";
  if (debugFn) {
    try {
      diag = ` | state=${JSON.stringify(await page.evaluate(debugFn, arg))}`;
    } catch (err) {
      diag = ` | diagErr=${err.message}`;
    }
  }
  throw new Error(`Timed out waiting for: ${label} (lastVal=${JSON.stringify(lastVal)})${diag}`);
}

async function placeHero(page, x, y, z, yaw = Math.PI) {
  return await page.evaluate(({ x, y, z, yaw }) => {
    const g = globalThis.__game;
    const ctrl = g.player.GetComponent("BasicCharacterController");
    const yOff = ctrl._heroProfile?.yOffset || 0;
    ctrl._velocity.set(0, 0, 0);
    ctrl._target.position.set(x, y + yOff, z);
    ctrl._target.rotation.set(0, yaw, 0);
    ctrl._target.quaternion.setFromEuler(ctrl._target.rotation);
    ctrl._position.set(x, y, z);
    ctrl.jumpY = y;
    ctrl.jumpVy = 0;
    ctrl.jumpGrounded = true;
    ctrl._groundY = y;
    g.player.SetPosition(ctrl._position);
    g.player.SetQuaternion(ctrl._target.quaternion);
    g.physics?.setPlayerFeetPosition?.(x, y, z);
    g.physics?.resetJump?.(y);
    g._cameraSmoothY = y;
    g.camera?.position?.set(x - Math.sin(yaw) * 26, y + 18, z - Math.cos(yaw) * 26);
    g._cameraLookAt?.set?.(x, y + 5, z);
    const keys = g.player.GetComponent("BasicCharacterControllerInput")._keys;
    Object.keys(keys).forEach(k => { keys[k] = false; });
    return { x, y, z };
  }, { x, y, z, yaw });
}

async function setHeroYaw(page, yaw) {
  await page.evaluate(y => {
    const g = globalThis.__game;
    const ctrl = g.player.GetComponent("BasicCharacterController");
    ctrl._target.rotation.set(0, y, 0);
    ctrl._target.quaternion.setFromEuler(ctrl._target.rotation);
    g.player.SetQuaternion(ctrl._target.quaternion);
  }, yaw);
}

async function readHeroState(page) {
  return await page.evaluate(() => {
    const g = globalThis.__game;
    const ctrl = g.player.GetComponent("BasicCharacterController");
    const p = g.player._position;
    const cam = g.camera.position;
    const camDist3D = Math.hypot(cam.x - p.x, cam.y - (p.y + 5), cam.z - p.z);
    const camDistXZ = Math.hypot(cam.x - p.x, cam.z - p.z);
    return {
      x: Number(p.x.toFixed(3)),
      y: Number(p.y.toFixed(3)),
      z: Number(p.z.toFixed(3)),
      feetY: g.physics ? Number(g.physics.feetPosition.y.toFixed(3)) : null,
      grounded: Boolean(ctrl.jumpGrounded),
      groundY: Number((ctrl._groundY ?? 0).toFixed(3)),
      vy: Number((ctrl.jumpVy ?? 0).toFixed(3)),
      cameraDistanceSetting: g.cameraDistance,
      camDist3D: Number(camDist3D.toFixed(2)),
      camDistXZ: Number(camDistXZ.toFixed(2)),
      camY: Number(cam.y.toFixed(2)),
      mapId: g.map?.id,
    };
  });
}

async function capture(page, filename, caption, screenshots) {
  const fullPath = join(SCREENSHOT_DIR, filename);
  await page.screenshot({ path: fullPath, type: "png" });
  screenshots.push({ path: fullPath, caption });
  console.log(`Screenshot: ${fullPath} | ${caption}`);
}

async function dismissOpenDialogsAndFocus(page) {
  await page.evaluate(() => {
    document.querySelectorAll("dialog[open]").forEach(d => d.close?.());
    const canvas = globalThis.__game?.renderer?.domElement || document.querySelector("canvas");
    canvas?.focus?.({ preventScroll: true });
  });
}

async function createLocalServers() {
  const roomSecret = "platforms-e2e-room-secret-0123456789";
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
      microvmId: "local-platforms-vm",
      runHookPayload: JSON.stringify({ roomId: "cloudlands", roomSecret }),
    }),
  });
  assert.equal(runRes.status, 200);

  const tokenAlpha = makeMockJwt("alpha@example.edu");
  const tokenBeta = makeMockJwt("beta@example.edu");
  const playersByKey = {
    [tokenAlpha]: { playerId: "alpha0000001", defaultName: "ClimberAlpha" },
    [tokenBeta]: { playerId: "beta00000002", defaultName: "ObserverBeta" },
  };
  const activeSessions = new Map();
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
      if (endpoint === "awsaccount") return sendJson({ status: "valid", expiresInSeconds: 14400 });
      if (endpoint === "game/save") return sendJson({ revision: 1, state: { version: 1, passed: [] } });
      if (endpoint === "getpassedtest") return sendJson([]);
      if (endpoint === "getthelastfailedtest") return sendJson({});
      if (endpoint === "voice/wallet") return sendJson({ balance: 0, max: 100, revision: 0 });
      if (endpoint === "voice/completions") return sendJson({ services: [], activities: [], completed: 0, total: 0 });
      if (endpoint === "mp/status" && req.method === "GET") {
        return sendJson({
          enabled: true,
          open: true,
          activeHours: "",
          roomId: "cloudlands",
          defaultRoom: "cloudlands",
          allowedRooms: ["cloudlands"],
          roomSelectionMode: "locked",
          maxActiveMicrovms: 1,
          state: "RUNNING",
          active: true,
          rooms: [{ roomId: "cloudlands", state: "RUNNING", active: true }],
        });
      }
      if (endpoint === "game-session" && req.method === "POST") {
        const body = await readJsonBody(req);
        const key = extractBearer(req);
        if (!playersByKey[key]) return sendJson({ error: "Invalid token" }, 401);
        const action = String(body.action || "").trim();
        const sid = String(body.sessionId || "").trim();
        if (action === "claim" || action === "heartbeat") {
          activeSessions.set(key, sid);
          return sendJson({ active: true, sessionId: sid });
        }
        if (action === "release") {
          activeSessions.delete(key);
          return sendJson({ released: true });
        }
        return sendJson({ ok: true });
      }
      if (endpoint === "mp/join" && req.method === "POST") {
        const body = await readJsonBody(req);
        const key = extractBearer(req);
        const identity = playersByKey[key];
        if (!identity) return sendJson({ error: "Invalid token" }, 401);
        const displayName = identity.defaultName;
        const joinTicket = signJoinTicket(
          {
            playerId: identity.playerId,
            displayName,
            roomId: "cloudlands",
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
          roomSecret,
        );
        return sendJson({
          roomId: "cloudlands",
          roomCoerced: false,
          allowedRooms: ["cloudlands"],
          roomSelectionMode: "locked",
          microvmId: "local-platforms-vm",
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
    if (pathname === "/src/auth-config.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      res.end(
        "window.AWS_WARRIOR_AUTH = { enabled: false };\n" +
        "window.__AWS_WARRIOR_AUTH__ = { enabled: false, region: '', userPoolId: '', clientId: '', domain: '' };\n",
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
      console.log(`[HTTP 404] ${req.method} ${url.pathname}`);
      res.writeHead(404).end();
    }
  });

  await new Promise(r => httpServer.listen(0, "127.0.0.1", r));
  const httpPort = httpServer.address().port;
  return { httpServer, httpPort, mpSrv, mpInfo, tokenAlpha, tokenBeta };
}

function attachErrorCollectors(page, label) {
  const errors = [];
  page.on("pageerror", err => {
    const msg = `[${label} pageerror] ${err?.stack || err?.message || String(err)}`;
    console.error(msg);
    errors.push(msg);
  });
  page.on("console", msg => {
    if (msg.type() === "error") {
      const text = msg.text();
      const entry = `[${label} console.error] ${text}`;
      console.error(entry);
      errors.push(entry);
    }
  });
  return errors;
}

async function run() {
  const pw = await loadPlaywright();
  const { httpServer, httpPort, mpSrv, tokenAlpha, tokenBeta } = await createLocalServers();
  const baseUrl = `http://127.0.0.1:${httpPort}/game-v2.html`;

  const chromePath = existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined;
  const browser = await pw.chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: [
      "--headless=new",
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--no-sandbox",
    ],
  });

  const screenshots = [];
  const results = {};

  try {
    // =========================================================================
    // SOLO CONTEXT: S1, S2, S3
    // =========================================================================
    const soloCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await soloCtx.addInitScript(({ token }) => {
      localStorage.setItem("aws_warrior_character_v2", JSON.stringify({ name: "SoloQA", hero: "daodun", color: "original" }));
      sessionStorage.setItem("aws_warrior_cognito_tokens_v1", JSON.stringify({ idToken: token, expiresAtMs: Date.now() + 3600000 }));
      window.confirm = () => true;
    }, { token: tokenAlpha });

    const page = await soloCtx.newPage();
    const soloErrors = attachErrorCollectors(page, "solo");

    await page.goto(`${baseUrl}?solo=1`, { waitUntil: "domcontentloaded" });
    await waitForCondition(
      page,
      () => document.body?.dataset?.ready === "true" &&
        Boolean(globalThis.__game?.mapActorsReady?.()) &&
        Boolean(globalThis.__game?.physics),
      undefined,
      {
        timeoutMs: 40000,
        label: "Solo 3D + Rapier physics ready",
        debugFn: () => ({
          ready: document.body?.dataset?.ready,
          actorsReady: globalThis.__game?.mapActorsReady?.(),
          hasPhysics: Boolean(globalThis.__game?.physics),
          mapId: globalThis.__game?.map?.id,
        }),
      },
    );
    await dismissOpenDialogsAndFocus(page);

    // -------------------------------------------------------------------------
    // S1 — Village Ramp & Stepping-Stone Jump
    // -------------------------------------------------------------------------
    console.log("--- S1: Village Ramp & Stepping-Stone Jump ---");
    // Place hero cleanly at foot of vil-plaza-ramp (x=15, z=-6, length=8 -> x in [11, 19], dir E 0 -> 3.5)
    await placeHero(page, 8.5, 0, -6, Math.PI / 2);
    await sleep(300);

    // Walk up vil-plaza-ramp onto vil-plaza-deck (24, -6, y=3.5) with real keyboard input
    await page.keyboard.down("Shift");
    await page.keyboard.down("KeyW");
    const deckState = await waitForCondition(
      page,
      () => {
        const p = globalThis.__game.player._position;
        if (p.x >= 22.5 && p.y >= 3.2) {
          return { x: p.x, y: p.y, z: p.z };
        }
        return null;
      },
      undefined,
      {
        timeoutMs: 12000,
        intervalMs: 40,
        label: "Hero walks up vil-plaza-ramp onto vil-plaza-deck (x>=22.5, y>=3.2)",
        debugFn: () => ({
          pos: globalThis.__game.player._position,
          feet: globalThis.__game.physics?.feetPosition,
          grounded: globalThis.__game.physics?.grounded,
          keys: globalThis.__game.player.GetComponent("BasicCharacterControllerInput")._keys,
        }),
      },
    );
    await page.keyboard.up("KeyW");
    await page.keyboard.up("Shift");
    await sleep(450);

    const s1Deck = await readHeroState(page);
    console.log("S1 vil-plaza-deck state:", s1Deck);
    assert.ok(s1Deck.y >= 3.2, `Expected hero y >= 3.2 on vil-plaza-deck, got ${s1Deck.y}`);
    // Angle camera slightly to show both ramp and deck clearly
    await page.evaluate(() => {
      const g = globalThis.__game;
      g.cameraYaw = -0.65;
      g.cameraPitch = 0.58;
    });
    await sleep(350);
    await capture(page, "01_village_ramp.png", `S1 Village ramp climb onto vil-plaza-deck (y=${s1Deck.y})`, screenshots);

    // Reset camera to default viewport before jumping to verify no 48u auto-zoom bug
    await page.evaluate(() => {
      globalThis.__game.setCameraViewport("default");
    });

    // Run forward & jump across gap onto vil-plaza-step using real keyboard controls
    let landedStep = null;
    for (let attempt = 1; attempt <= 3 && !landedStep; attempt++) {
      await placeHero(page, 24, 3.58, -6.5, 0);
      await sleep(250);
      await page.keyboard.down("Shift");
      await page.keyboard.down("KeyW");
      // Approach south edge of vil-plaza-deck (z=-2), jump around z=-3.2
      await waitForCondition(
        page,
        () => globalThis.__game.player._position.z >= -3.2,
        undefined,
        {
          timeoutMs: 15000,
          intervalMs: 25,
          label: `Approach deck edge (attempt ${attempt})`,
          debugFn: () => {
            const g = globalThis.__game;
            const ctrl = g.player.GetComponent("BasicCharacterController");
            return {
              pos: g.player._position,
              vel: ctrl._velocity,
              state: ctrl._stateMachine?._currentState?.Name,
              keys: g.player.GetComponent("BasicCharacterControllerInput")._keys,
            };
          },
        },
      );
      await page.keyboard.press("Space");
      await page.keyboard.up("Shift");
      // Release W once crossing the gap (z >= 0.5) so momentum settles hero squarely onto vil-plaza-step (z in [2, 8])
      try {
        await waitForCondition(
          page,
          () => globalThis.__game.player._position.z >= 0.5,
          undefined,
          { timeoutMs: 12000, intervalMs: 25, label: `Cross gap toward vil-plaza-step (attempt ${attempt})` },
        );
        await page.keyboard.up("KeyW");
        landedStep = await waitForCondition(
          page,
          () => {
            const p = globalThis.__game.player._position;
            const gnd = globalThis.__game.player.GetComponent("BasicCharacterController").jumpGrounded;
            if (p.z >= 1.8 && p.z <= 8.2 && p.y >= 5.7 && gnd) {
              return { x: p.x, y: p.y, z: p.z, grounded: gnd };
            }
            return null;
          },
          undefined,
          { timeoutMs: 12000, intervalMs: 40, label: `Land on vil-plaza-step (attempt ${attempt})` },
        );
      } catch (err) {
        const st = await readHeroState(page);
        console.log(`S1 jump attempt ${attempt} missed:`, st, err.message);
      } finally {
        await page.keyboard.up("KeyW");
        await page.keyboard.up("Shift");
      }
    }
    assert.ok(landedStep, "Failed to jump from vil-plaza-deck onto vil-plaza-step using real keyboard + Space!");
    await sleep(600);

    const s1Step = await readHeroState(page);
    console.log("S1 vil-plaza-step state:", s1Step);
    assert.ok(s1Step.y >= 5.7, `Expected hero y >= 5.7 on vil-plaza-step, got ${s1Step.y}`);
    assert.ok(
      s1Step.camDist3D < 42 && s1Step.camDistXZ < 42,
      `Camera auto-zoom regression! Expected camera distance < 42u on vil-plaza-step, got camDist3D=${s1Step.camDist3D}, camDistXZ=${s1Step.camDistXZ}`,
    );
    await capture(
      page,
      "02_village_step.png",
      `S1 Jump onto vil-plaza-step (y=${s1Step.y}, camDist3D=${s1Step.camDist3D}u < 42u)`,
      screenshots,
    );
    results.s1 = { deck: s1Deck, step: s1Step };

    // -------------------------------------------------------------------------
    // S1b — Village House Jump No-Clip Check (from vil-plaza-step y=6.0 -> East house (47, 4))
    // -------------------------------------------------------------------------
    console.log("--- S1b: Village House Jump No-Clip Check ---");
    // 1. Jump directly from vil-plaza-step (24, 5, y=6.0) East (+X) toward East Village house (47, 4)
    // 2. Also jump from elevated ledge height (y=6.0) right outside the house eaves (36.8, 6.0, 4) directly into its pitched roof!
    const s1bAudit = await page.evaluate(() => {
      const g = globalThis.__game;
      const eastHouse = { x: 47, z: 4, rotation: -Math.PI / 2 }; // BUILDINGS[4]
      const visualRoofY = (wx, wz) => {
        const dx = wx - eastHouse.x;
        const dz = wz - eastHouse.z;
        const c = Math.cos(eastHouse.rotation);
        const s = Math.sin(eastHouse.rotation);
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        if (lx < -8.57 || lx > 8.80 || Math.abs(lz) > 8.57) return null;
        const tZ = 1 - Math.abs(lz) / 8.57;
        const tX = lx < 0 ? 1 - (-lx) / 8.57 : 1;
        return 8.0 + 7.31 * Math.min(tZ, tX);
      };

      const checkJump = (startX, startY, startZ, stepDx, moveSteps, totalSteps) => {
        g.physics.setPlayerFeetPosition(startX, startY, startZ);
        g.physics.vy = 28;
        g.physics.grounded = false;
        g.physics._coyoteTimer = 0;
        let maxY = startY;
        let clipped = false;
        let clipSample = null;
        let last = null;
        for (let i = 0; i < totalSteps; i++) {
          last = g.physics.movePlayer(i < moveSteps ? stepDx : 0, 0, 0.02, g.world);
          if (last.y > maxY) maxY = last.y;
          const ry = visualRoofY(last.x, last.z);
          if (ry !== null && last.y < ry - 0.15) {
            clipped = true;
            clipSample = { step: i, x: last.x, y: last.y, z: last.z, roofY: ry };
            break;
          }
        }
        const insideFootprint = Math.abs(last.x - eastHouse.x) < 8.5 && Math.abs(last.z - eastHouse.z) < 8.5;
        return {
          clipped,
          clipSample,
          insideFootprint,
          maxY: Number(maxY.toFixed(2)),
          final: {
            x: Number(last.x.toFixed(2)),
            y: Number(last.y.toFixed(2)),
            z: Number(last.z.toFixed(2)),
            grounded: Boolean(last.grounded),
          },
        };
      };

      // Test A: Real jump from vil-plaza-step east edge (26.5, 6.0, 5) toward house (47, 4)
      const fromStep = checkJump(26.5, 6.0, 5.0, 0.36, 45, 130);
      // Test B: Direct elevated jump right into the pitched roof from (36.8, 6.0, 4.0)
      const intoRoof = checkJump(36.8, 6.0, 4.0, 0.34, 38, 150);
      // Test C: Ground jump right against west wall of house (36.8, 0, 4.0)
      const fromGround = checkJump(36.8, 0.0, 4.0, 0.34, 40, 110);

      // Sync visual hero position to the final safe position of Test B (just outside west face of East house!)
      const ctrl = g.player.GetComponent("BasicCharacterController");
      const yOff = ctrl._heroProfile?.yOffset || 0;
      const fx = intoRoof.final.x;
      const fy = intoRoof.final.y;
      const fz = intoRoof.final.z;
      ctrl._target.position.set(fx, fy + yOff, fz);
      ctrl._target.rotation.set(0, Math.PI / 2, 0);
      ctrl._target.quaternion.setFromEuler(ctrl._target.rotation);
      ctrl._position.set(fx, fy, fz);
      ctrl.jumpY = fy;
      ctrl.jumpVy = 0;
      ctrl.jumpGrounded = true;
      ctrl._groundY = fy;
      g.player.SetPosition(ctrl._position);
      g.player.SetQuaternion(ctrl._target.quaternion);
      g.physics.setPlayerFeetPosition(fx, fy, fz);
      g.physics.resetJump(fy);

      // Frame camera clearly showing hero safely outside East house & its pitched roof + vil-plaza-step in background
      g.setCameraViewport("default");
      g.cameraDistance = 30;
      g.cameraYaw = -0.85;
      g.cameraPitch = 0.45;
      g.cameraViewportCustom = true;

      return { fromStep, intoRoof, fromGround };
    });
    console.log("S1b House Jump No-Clip results:", JSON.stringify(s1bAudit));
    assert.equal(s1bAudit.fromStep.clipped, false, `vil-plaza-step jump clipped inside house: ${JSON.stringify(s1bAudit.fromStep)}`);
    assert.equal(s1bAudit.intoRoof.clipped, false, `Elevated roof jump clipped inside house: ${JSON.stringify(s1bAudit.intoRoof)}`);
    assert.equal(s1bAudit.fromGround.clipped, false, `Ground jump clipped inside house: ${JSON.stringify(s1bAudit.fromGround)}`);
    assert.equal(s1bAudit.intoRoof.insideFootprint, false, `Hero must slide safely outside house footprint after hitting roof: ${JSON.stringify(s1bAudit.intoRoof)}`);
    assert.ok(s1bAudit.intoRoof.final.y < 0.25, `Hero should settle back on ground outside house, got y=${s1bAudit.intoRoof.final.y}`);
    await sleep(450);
    await capture(
      page,
      "11_house_jump_no_clip.png",
      `S1b House jump no-clip: pitched roof deflected hero cleanly outside East house (maxY=${s1bAudit.intoRoof.maxY}, settled at x=${s1bAudit.intoRoof.final.x}, y=${s1bAudit.intoRoof.final.y})`,
      screenshots,
    );
    results.s1b = s1bAudit;

    // -------------------------------------------------------------------------
    // S1c — Village Jumpable Props (Bench, Cart, Market Stall Canopy) & Perimeter Fence
    // -------------------------------------------------------------------------
    console.log("--- S1c: Village Jumpable Props & Offset Perimeter Fence ---");
    const s1cVillage = await page.evaluate(() => {
      const g = globalThis.__game;

      const jumpOnto = (sx, sz, tx, tz, stepSpeed = 0.16, steps = 75) => {
        g.physics.setPlayerFeetPosition(sx, 0, sz);
        g.physics.resetJump(0);
        g.physics.startJump();
        let last = null;
        for (let i = 0; i < steps; i++) {
          const dx = tx - g.physics.feetPosition.x;
          const dz = tz - g.physics.feetPosition.z;
          const dist = Math.hypot(dx, dz);
          const mx = dist > 0.15 ? (dx / dist) * Math.min(stepSpeed, dist) : 0;
          const mz = dist > 0.15 ? (dz / dist) * Math.min(stepSpeed, dist) : 0;
          last = g.physics.movePlayer(mx, mz, 0.02, g.world);
        }
        return {
          x: Number(last.x.toFixed(2)),
          y: Number(last.y.toFixed(2)),
          z: Number(last.z.toFixed(2)),
          grounded: Boolean(last.grounded),
        };
      };

      // 1. Market Bench (-13, 17, H=0.90)
      const bench = jumpOnto(-13, 19.2, -13, 17.0, 0.14, 60);
      // 2. Rotated Cart (36.80, -10.84, H=2.41, rotY=-0.4)
      const cart = jumpOnto(36.8, -6.2, 36.8, -10.84, 0.18, 65);
      // 3. Perimeter Fence: walk east from x=56.5, z=20 -> passes x=59 (no phantom wall!) and stops at visual fence x=61.775
      g.physics.setPlayerFeetPosition(56.5, 0, 20);
      g.physics.resetJump(0);
      let fenceWalk = null;
      for (let i = 0; i < 30; i++) fenceWalk = g.physics.movePlayer(0.25, 0, 0.02, g.world);
      const fenceJump = jumpOnto(59.6, 20, 61.775, 20, 0.12, 65);
      // 4. Market Stall (-15, 10, canopy top H=6.18) — leave hero standing cleanly ON TOP for screenshot!
      const stall = jumpOnto(-15, 14.5, -15, 10.0, 0.18, 80);

      // Sync visual hero to stall canopy top (-15, 6.18, 10) for clear visual proof
      const ctrl = g.player.GetComponent("BasicCharacterController");
      const yOff = ctrl._heroProfile?.yOffset || 0;
      ctrl._target.position.set(stall.x, stall.y + yOff, stall.z);
      ctrl._target.rotation.set(0, 0.35, 0);
      ctrl._target.quaternion.setFromEuler(ctrl._target.rotation);
      ctrl._position.set(stall.x, stall.y, stall.z);
      ctrl.jumpY = stall.y;
      ctrl.jumpVy = 0;
      ctrl.jumpGrounded = true;
      ctrl._groundY = stall.y;
      g.player.SetPosition(ctrl._position);
      g.player.SetQuaternion(ctrl._target.quaternion);
      g.physics.setPlayerFeetPosition(stall.x, stall.y, stall.z);
      g.physics.resetJump(stall.y);

      g.setCameraViewport("default");
      g.cameraDistance = 24;
      g.cameraYaw = 0.6;
      g.cameraPitch = 0.42;
      g.cameraViewportCustom = true;
      g._cameraSmoothY = stall.y;
      g.camera?.position?.set(stall.x + 14, stall.y + 12, stall.z + 18);
      g._cameraLookAt?.set?.(stall.x, stall.y + 1.5, stall.z);

      return {
        bench,
        cart,
        fenceBlockX: Number(fenceWalk.x.toFixed(2)),
        fenceJump,
        stall,
      };
    });
    console.log("S1c Village props results:", JSON.stringify(s1cVillage));
    assert.ok(s1cVillage.bench.grounded && s1cVillage.bench.y >= 0.85 && s1cVillage.bench.y <= 1.12, `Bench jump failed: ${JSON.stringify(s1cVillage.bench)}`);
    assert.ok(s1cVillage.cart.grounded && s1cVillage.cart.y >= 2.3 && s1cVillage.cart.y <= 2.65, `Cart jump failed: ${JSON.stringify(s1cVillage.cart)}`);
    assert.ok(s1cVillage.fenceBlockX > 59.4 && s1cVillage.fenceBlockX < 60.5, `Fence should block at visual x=61.775 (not phantom x=59): ${JSON.stringify(s1cVillage)}`);
    assert.ok(s1cVillage.fenceJump.grounded && s1cVillage.fenceJump.y >= 2.15 && s1cVillage.fenceJump.y <= 2.5, `Fence jump failed: ${JSON.stringify(s1cVillage.fenceJump)}`);
    assert.ok(s1cVillage.stall.grounded && s1cVillage.stall.y >= 6.0 && s1cVillage.stall.y <= 6.45, `Market stall canopy jump failed: ${JSON.stringify(s1cVillage.stall)}`);
    await sleep(450);
    await capture(
      page,
      "12_jump_on_stall_and_props.png",
      `S1c Village jumpable props: hero on Market Stall canopy (y=${s1cVillage.stall.y}), bench=${s1cVillage.bench.y}, cart=${s1cVillage.cart.y}, fenceBlockX=${s1cVillage.fenceBlockX}`,
      screenshots,
    );
    results.s1cVillage = s1cVillage;

    // -------------------------------------------------------------------------
    // S2 — Monster Elevation Chase, Combat & Ledge Knockback (Solo)
    // -------------------------------------------------------------------------
    console.log("--- S2: Monster Elevation Chase, Combat & Ledge Knockback ---");
    // Move hero onto vil-forest-deck (-89, -78, y=4.0); ramp is vil-forest-ramp (-79, -78, W, 0->4.0)
    await placeHero(page, -89, 4.05, -78, Math.PI / 2);
    // Keep hero healthy and inspect nearby Whispering Forest monsters
    const nearbyBefore = await page.evaluate(() => {
      const g = globalThis.__game;
      const hp = g.player.GetComponent("HealthComponent");
      hp._maxHealth = 9999;
      hp._health = 9999;
      g.infinitiveMagic = true;
      // Find a live ground (non-hovering) monster near Whispering Forest; position one near ramp foot if all are too far to aggro immediately
      const list = g.enemies.map((e, idx) => {
        const npc = e.GetComponent("NPCController");
        const h = e.GetComponent("HealthComponent");
        const dist = Math.hypot(e._position.x - (-89), e._position.z - (-78));
        return {
          idx,
          kind: npc.kind,
          hovering: npc._isHoveringMonster?.() || false,
          alive: h.IsAlive(),
          x: Number(e._position.x.toFixed(2)),
          y: Number(e._position.y.toFixed(2)),
          z: Number(e._position.z.toFixed(2)),
          dist: Number(dist.toFixed(1)),
        };
      });
      list.sort((a, b) => a.dist - b.dist);
      return list.slice(0, 6);
    });
    console.log("S2 nearby Whispering Forest monsters:", nearbyBefore);

    // Wait for a live monster (preferring ground climber on vil-forest-ramp / vil-forest-deck) to climb to y >= 3.0
    const climbedMonster = await waitForCondition(
      page,
      () => {
        const g = globalThis.__game;
        // Keep player HP full during chase observation
        const hp = g.player.GetComponent("HealthComponent");
        if (hp._health < 5000) hp._health = 9999;
        for (let i = 0; i < g.enemies.length; i++) {
          const e = g.enemies[i];
          const npc = e.GetComponent("NPCController");
          const h = e.GetComponent("HealthComponent");
          if (!h.IsAlive() || e._active === false) continue;
          const p = e._position;
          // Near vil-forest-ramp (-79,-78) or vil-forest-deck (-89,-78)
          const onZone = p.x >= -95 && p.x <= -73 && p.z >= -85 && p.z <= -71;
          if (onZone && p.y >= 3.0) {
            return {
              idx: i,
              kind: npc.kind,
              hovering: Boolean(npc._isHoveringMonster?.()),
              x: Number(p.x.toFixed(3)),
              y: Number(p.y.toFixed(3)),
              z: Number(p.z.toFixed(3)),
              hp: h._health,
            };
          }
        }
        return null;
      },
      undefined,
      {
        timeoutMs: 45000,
        intervalMs: 120,
        label: "Whispering Forest monster climbs vil-forest-ramp to y >= 3.0",
        debugFn: () => globalThis.__game.enemies
          .map((e, idx) => ({
            idx,
            kind: e.GetComponent("NPCController").kind,
            hover: e.GetComponent("NPCController")._isHoveringMonster?.(),
            x: Number(e._position.x.toFixed(2)),
            y: Number(e._position.y.toFixed(2)),
            z: Number(e._position.z.toFixed(2)),
            rampTgt: e.GetComponent("NPCController")._rampTarget?.ramp?.id || null,
            state: e.GetComponent("NPCController")._stateMachine?._currentState?.Name,
          }))
          .filter(m => Math.hypot(m.x - (-89), m.z - (-78)) < 45),
      },
    );
    console.log("S2 climbed monster:", climbedMonster);
    assert.ok(climbedMonster.y >= 3.0, `Expected climbed monster y >= 3.0, got ${climbedMonster.y}`);

    // Wait briefly so the monster advances further onto the deck near the hero for a great combat shot
    await sleep(600);
    // Angle camera to frame both hero and elevated monster cleanly
    await page.evaluate(() => {
      const g = globalThis.__game;
      g.cameraYaw = -0.7;
      g.cameraPitch = 0.55;
    });
    await sleep(300);
    const preKnockMonster = await page.evaluate(idx => {
      const e = globalThis.__game.enemies[idx];
      const h = e.GetComponent("HealthComponent");
      // Boost monster HP so push spell knocks it off the ledge alive rather than killing it mid-air
      h._maxHealth = Math.max(h._maxHealth, 600);
      h._health = Math.max(h._health, 500);
      return {
        idx,
        kind: e.GetComponent("NPCController").kind,
        x: Number(e._position.x.toFixed(3)),
        y: Number(e._position.y.toFixed(3)),
        z: Number(e._position.z.toFixed(3)),
      };
    }, climbedMonster.idx);
    await capture(
      page,
      "03_monster_combat_elevation.png",
      `S2 Hero & ${preKnockMonster.kind} fighting on vil-forest-deck (monster y=${preKnockMonster.y})`,
      screenshots,
    );

    // Position hero on the deck side opposite to the nearest edge from the monster, then cast 'storm' (WAF Ward, push=6u) to knock monster off the ledge!
    await page.evaluate(idx => {
      const g = globalThis.__game;
      const e = g.enemies[idx];
      const mx = e._position.x;
      const mz = e._position.z;
      // Deck bounds: x in [-94, -84], z in [-83, -73]; push monster toward north/south ledge (z = -83 or -73)
      const pushNorth = mz <= -78;
      const hx = Math.max(-93, Math.min(-85, mx));
      const hz = pushNorth ? Math.min(-74.5, mz + 2.5) : Math.max(-81.5, mz - 2.5);
      const ctrl = g.player.GetComponent("BasicCharacterController");
      const yOff = ctrl._heroProfile?.yOffset || 0;
      ctrl._target.position.set(hx, 4.0 + yOff, hz);
      ctrl._position.set(hx, 4.0, hz);
      g.player.SetPosition(ctrl._position);
      g.physics?.setPlayerFeetPosition?.(hx, 4.0, hz);
      // Cast storm (WAF Ward) which pushes targets 6u away from hero
      g.magic.cooldown = 0;
      g.selectedSpells = ["storm"];
      g.spell = "storm";
      g.castMagic();
    }, climbedMonster.idx);

    // If monster wasn't pushed all the way off in one cast (e.g., started near center of 10u deck), cast once more after brief delay
    let knockedOff = null;
    for (let pushTry = 1; pushTry <= 3 && !knockedOff; pushTry++) {
      try {
        knockedOff = await waitForCondition(
          page,
          idx => {
            const e = globalThis.__game.enemies[idx];
            const npc = e.GetComponent("NPCController");
            const p = e._position;
            if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
              throw new Error(`NaN monster position: ${JSON.stringify(p)}`);
            }
            if (p.y <= 0.6 && npc.grounded) {
              return { x: Number(p.x.toFixed(3)), y: Number(p.y.toFixed(3)), z: Number(p.z.toFixed(3)), grounded: npc.grounded };
            }
            return null;
          },
          climbedMonster.idx,
          { timeoutMs: 10000, intervalMs: 60, label: `Monster drops to ground after knockback (try ${pushTry})` },
        );
      } catch {
        // Re-cast push from behind monster toward nearest edge
        await page.evaluate(idx => {
          const g = globalThis.__game;
          const e = g.enemies[idx];
          const mx = e._position.x;
          const mz = e._position.z;
          const pushNorth = mz <= -78;
          const hx = Math.max(-93, Math.min(-85, mx));
          const hz = pushNorth ? Math.min(-74, mz + 2.2) : Math.max(-82, mz - 2.2);
          const ctrl = g.player.GetComponent("BasicCharacterController");
          const yOff = ctrl._heroProfile?.yOffset || 0;
          ctrl._target.position.set(hx, 4.0 + yOff, hz);
          ctrl._position.set(hx, 4.0, hz);
          g.player.SetPosition(ctrl._position);
          g.physics?.setPlayerFeetPosition?.(hx, 4.0, hz);
          g.magic.cooldown = 0;
          g.selectedSpells = ["storm"];
          g.spell = "storm";
          g.castMagic();
        }, climbedMonster.idx);
      }
    }
    console.log("S2 monster after ledge knockback:", knockedOff);
    assert.ok(knockedOff && knockedOff.y <= 0.6, `Expected monster to drop cleanly to y ≈ 0 after ledge knockback, got ${JSON.stringify(knockedOff)}`);
    results.s2 = { climbed: climbedMonster, preKnock: preKnockMonster, afterKnock: knockedOff };

    // -------------------------------------------------------------------------
    // S3 — 7-Map Visual Sweep + Pass-Under Check
    // -------------------------------------------------------------------------
    console.log("--- S3: 6 Expedition Maps Visual Sweep + Foundry Pass-Under ---");
    const mapChecks = [
      { id: "mountains", platform: "mtn-mid-tier2", x: -19, z: 15, expectedY: 8.5, file: "04_mountains.png" },
      { id: "desert", platform: "des-mesa-pillar", x: 0, z: -15, expectedY: 6.5, file: "05_desert.png" },
      { id: "dungeon", platform: "dng-mid-deck", x: -10, z: -2, expectedY: 4.0, file: "06_dungeon.png" },
      { id: "citadel", platform: "cit-mid-deck", x: 0, z: -5, expectedY: 4.5, file: "07_citadel.png" },
      { id: "foundry", platform: "fnd-core-apex", x: 12, z: 20, expectedY: 9.5, file: "08_foundry.png" },
      { id: "archipelago", platform: "arc-atoll-deck", x: -1, z: -6, expectedY: 4.0, file: "09_archipelago.png" },
    ];
    results.s3 = {};

    for (const mc of mapChecks) {
      await page.evaluate(mapId => {
        const g = globalThis.__game;
        // Ensure alive & idle before switching
        const hp = g.player.GetComponent("HealthComponent");
        hp._health = hp._maxHealth;
        g.switchMap(mapId, false);
      }, mc.id);

      await waitForCondition(
        page,
        mapId => globalThis.__game.map?.id === mapId && !globalThis.__game.traveling && globalThis.__game.mapActorsReady(),
        mc.id,
        {
          timeoutMs: 35000,
          intervalMs: 120,
          label: `Switch to map ${mc.id}`,
          debugFn: () => ({
            mapId: globalThis.__game.map?.id,
            traveling: globalThis.__game.traveling,
            ready: globalThis.__game.mapActorsReady?.(),
            status: document.getElementById("status")?.textContent,
          }),
        },
      );

      // Place hero slightly above signature elevated platform and let Rapier settle
      await placeHero(page, mc.x, mc.expectedY + 0.15, mc.z, Math.PI * 0.85);
      await page.evaluate(() => {
        const g = globalThis.__game;
        g.setCameraViewport("default");
        g.cameraYaw = 0.55;
        g.cameraPitch = 0.52;
      });
      await sleep(750);

      const st = await readHeroState(page);
      const errY = Math.abs(st.y - mc.expectedY);
      console.log(`S3 [${mc.id}] ${mc.platform}: expectedY=${mc.expectedY}, actualY=${st.y}, |err|=${errY.toFixed(3)}, grounded=${st.grounded}`);
      assert.ok(
        errY <= 0.35,
        `[${mc.id}] ${mc.platform}: Expected |player.y - ${mc.expectedY}| <= 0.35, got y=${st.y} (err=${errY.toFixed(3)})`,
      );
      await capture(page, mc.file, `S3 ${mc.id} on ${mc.platform} (y=${st.y}, expected=${mc.expectedY})`, screenshots);
      results.s3[mc.id] = { platform: mc.platform, expectedY: mc.expectedY, actualY: st.y, errY: Number(errY.toFixed(3)) };

      // Foundry pass-under + stand-on-top check for fnd-core-pod-w (-14, 9, y=7.0, solid=false)
      if (mc.id === "foundry") {
        // Walk UNDER fnd-core-pod-w (-14, 9, w=6 -> x in [-17, -11]) from (-20.5, 0, 9) East (+X, yaw=PI/2) to center x ≈ -14
        await placeHero(page, -20.5, 0, 9, Math.PI / 2);
        await page.evaluate(() => {
          const g = globalThis.__game;
          g.cameraDistance = 18;
          g.cameraYaw = 0;
          g.cameraPitch = 0.22;
          g.cameraViewportCustom = true;
        });
        await sleep(250);
        await page.keyboard.down("KeyW");
        await waitForCondition(
          page,
          () => globalThis.__game.player._position.x >= -15.2,
          undefined,
          {
            timeoutMs: 16000,
            intervalMs: 25,
            label: "Walk UNDER fnd-core-pod-w to x >= -15.2",
            debugFn: () => globalThis.__game.player._position,
          },
        );
        await page.keyboard.up("KeyW");
        await sleep(500);

        const underSt = await readHeroState(page);
        console.log("S3 Foundry UNDER fnd-core-pod-w state:", underSt);
        assert.ok(
          underSt.y < 0.5 && underSt.x >= -17 && underSt.x <= -11,
          `Expected hero walking UNDER fnd-core-pod-w to stay at y < 0.5 inside x in [-17,-11], got ${JSON.stringify(underSt)}`,
        );
        await capture(
          page,
          "08b_foundry_under_pod.png",
          `S3 Foundry pass-under fnd-core-pod-w at (-14,9) (y=${underSt.y} < 0.5)`,
          screenshots,
        );

        // Stand ON TOP of fnd-core-pod-w at (-14, 7.0, 9)
        await placeHero(page, -14, 7.15, 9, Math.PI / 2);
        await sleep(650);
        const topSt = await readHeroState(page);
        const topErr = Math.abs(topSt.y - 7.0);
        console.log("S3 Foundry ON TOP of fnd-core-pod-w state:", topSt);
        assert.ok(
          topErr <= 0.35,
          `Expected hero ON TOP of fnd-core-pod-w to settle at y=7.0 ± 0.35, got y=${topSt.y}`,
        );
        results.s3.foundryPodPassUnder = { underY: underSt.y, underX: underSt.x, topY: topSt.y, topErr: Number(topErr.toFixed(3)) };

        // S1c Foundry check: Wide Display Wall blocks + Hologram Planet Table console deck (y=3.5) jumpable!
        const s1cFoundry = await page.evaluate(() => {
          const g = globalThis.__game;
          // 1. Wide Display Wall in front of bay (-90, 95, d=32 -> screen at (-90, 111.8), halfD=4.17 -> south face z=115.97)
          g.physics.setPlayerFeetPosition(-90, 0, 118.8);
          g.physics.resetJump(0);
          let screenWalk = null;
          for (let i = 0; i < 25; i++) screenWalk = g.physics.movePlayer(0, -0.35, 0.02, g.world);

          // 2. Jump onto Hologram Planet Table console deck at corner (7.2, -37.8) from (10.5, 0, -37.8)
          g.physics.setPlayerFeetPosition(10.5, 0, -37.8);
          g.physics.resetJump(0);
          g.physics.startJump();
          let holoDeck = null;
          for (let i = 0; i < 75; i++) {
            const dx = g.physics.feetPosition.x > 7.2 ? -0.15 : 0;
            holoDeck = g.physics.movePlayer(dx, 0, 0.02, g.world);
          }

          // 3. Verify upper holo orb (r=6.6 around (0,-45)) blocks walking from console corner toward center
          let orbPush = holoDeck;
          for (let i = 0; i < 20; i++) orbPush = g.physics.movePlayer(-0.22, -0.22, 0.02, g.world);
          const orbDistFromCenter = Math.hypot(orbPush.x - 0, orbPush.z - (-45));

          // Restore hero cleanly on console deck corner (7.2, 3.58, -37.8) facing the glowing hologram planet
          const ctrl = g.player.GetComponent("BasicCharacterController");
          const yOff = ctrl._heroProfile?.yOffset || 0;
          ctrl._target.position.set(holoDeck.x, holoDeck.y + yOff, holoDeck.z);
          ctrl._target.rotation.set(0, -Math.PI * 0.75, 0);
          ctrl._target.quaternion.setFromEuler(ctrl._target.rotation);
          ctrl._position.set(holoDeck.x, holoDeck.y, holoDeck.z);
          ctrl.jumpY = holoDeck.y;
          ctrl.jumpVy = 0;
          ctrl.jumpGrounded = true;
          ctrl._groundY = holoDeck.y;
          g.player.SetPosition(ctrl._position);
          g.player.SetQuaternion(ctrl._target.quaternion);
          g.physics.setPlayerFeetPosition(holoDeck.x, holoDeck.y, holoDeck.z);
          g.physics.resetJump(holoDeck.y);

          g.setCameraViewport("default");
          g.cameraDistance = 26;
          g.cameraYaw = 0.65;
          g.cameraPitch = 0.42;
          g.cameraViewportCustom = true;
          g._cameraSmoothY = holoDeck.y;
          g.camera?.position?.set(holoDeck.x + 15, holoDeck.y + 13, holoDeck.z + 18);
          g._cameraLookAt?.set?.(holoDeck.x - 4, holoDeck.y + 2.5, holoDeck.z - 4);

          return {
            displayWallStopZ: Number(screenWalk.z.toFixed(2)),
            holoDeck: {
              x: Number(holoDeck.x.toFixed(2)),
              y: Number(holoDeck.y.toFixed(2)),
              z: Number(holoDeck.z.toFixed(2)),
              grounded: Boolean(holoDeck.grounded),
            },
            orbDistFromCenter: Number(orbDistFromCenter.toFixed(2)),
          };
        });
        console.log("S1c Foundry results:", JSON.stringify(s1cFoundry));
        assert.ok(s1cFoundry.displayWallStopZ >= 116.8, `Foundry wide display wall must block hero before z=115.97, got z=${s1cFoundry.displayWallStopZ}`);
        assert.ok(s1cFoundry.holoDeck.grounded && s1cFoundry.holoDeck.y >= 3.4 && s1cFoundry.holoDeck.y <= 3.78, `Foundry holo console jump failed: ${JSON.stringify(s1cFoundry.holoDeck)}`);
        assert.ok(s1cFoundry.orbDistFromCenter >= 7.2, `Foundry upper holo orb (r=6.6) must block walking into center, got dist=${s1cFoundry.orbDistFromCenter}`);
        await sleep(450);
        await capture(
          page,
          "13_foundry_holo_console.png",
          `S1c Foundry Hologram Planet Table console deck (y=${s1cFoundry.holoDeck.y}) + Wide Display Wall solid (stopZ=${s1cFoundry.displayWallStopZ})`,
          screenshots,
        );
        results.s1cFoundry = s1cFoundry;
      }
    }

    console.log(`Solo errors count before S4: ${soloErrors.length}`);
    await soloCtx.close();

    // =========================================================================
    // S4 — 2-Browser Co-op Vertical Sync
    // =========================================================================
    console.log("--- S4: 2-Browser Co-op Vertical Sync ---");
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    await ctxA.addInitScript(({ token }) => {
      localStorage.setItem("aws_warrior_character_v2", JSON.stringify({ name: "ClimberAlpha", hero: "daodun", color: "original" }));
      sessionStorage.setItem("aws_warrior_cognito_tokens_v1", JSON.stringify({ idToken: token, expiresAtMs: Date.now() + 3600000 }));
      window.confirm = () => true;
    }, { token: tokenAlpha });
    await ctxB.addInitScript(({ token }) => {
      localStorage.setItem("aws_warrior_character_v2", JSON.stringify({ name: "ObserverBeta", hero: "fox", color: "original" }));
      sessionStorage.setItem("aws_warrior_cognito_tokens_v1", JSON.stringify({ idToken: token, expiresAtMs: Date.now() + 3600000 }));
      window.confirm = () => true;
    }, { token: tokenBeta });

    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    const errorsA = attachErrorCollectors(pageA, "coopA");
    const errorsB = attachErrorCollectors(pageB, "coopB");

    await Promise.all([
      pageA.goto(baseUrl, { waitUntil: "domcontentloaded" }),
      pageB.goto(baseUrl, { waitUntil: "domcontentloaded" }),
    ]);

    const coopReadyFn = () =>
      document.body?.dataset?.ready === "true" &&
      Boolean(globalThis.__game?.mapActorsReady?.()) &&
      Boolean(globalThis.__game?.multiplayer?.isCoopActive?.()) &&
      document.getElementById("mp-button")?.textContent === "Co-op: 2 Online" &&
      globalThis.__game?.remotePlayers?.players?.size === 1 &&
      globalThis.__game?.isCoopMonstersActive?.() === true;

    const coopDebugFn = () => ({
      ready: document.body?.dataset?.ready,
      actors: globalThis.__game?.mapActorsReady?.(),
      coop: globalThis.__game?.multiplayer?.isCoopActive?.(),
      btn: document.getElementById("mp-button")?.textContent,
      remotes: globalThis.__game?.remotePlayers?.players?.size,
      coopMonsters: globalThis.__game?.isCoopMonstersActive?.(),
    });

    await Promise.all([
      waitForCondition(pageA, coopReadyFn, undefined, { timeoutMs: 40000, label: "Browser A Co-op 2 Online", debugFn: coopDebugFn }),
      waitForCondition(pageB, coopReadyFn, undefined, { timeoutMs: 40000, label: "Browser B Co-op 2 Online", debugFn: coopDebugFn }),
    ]);
    await Promise.all([dismissOpenDialogsAndFocus(pageA), dismissOpenDialogsAndFocus(pageB)]);

    // Position Browser B near the south-east of vil-forest-deck looking NW so both vil-forest-ramp, vil-forest-deck, and vil-forest-step are in frame
    await placeHero(pageB, -78, 0, -64, Math.PI * 1.2);
    // Position Browser A on vil-forest-deck (-89, 4.0, -78) to lure a Whispering Forest co-op monster up vil-forest-ramp
    await placeHero(pageA, -89, 4.05, -78, Math.PI / 2);

    // Force immediate state sync and keep both heroes full HP
    await Promise.all([
      pageA.evaluate(() => {
        const g = globalThis.__game;
        const hp = g.player.GetComponent("HealthComponent");
        hp._maxHealth = 9999; hp._health = 9999;
        g.infinitiveMagic = true;
        g.multiplayer.sendState({ ...g.getMultiplayerLocalState(), x: -89, y: 4.0, z: -78 }, Date.now() + 5000);
      }),
      pageB.evaluate(() => {
        const g = globalThis.__game;
        const hp = g.player.GetComponent("HealthComponent");
        hp._maxHealth = 9999; hp._health = 9999;
        g.multiplayer.sendState({ ...g.getMultiplayerLocalState(), x: -78, y: 0, z: -64 }, Date.now() + 5000);
      }),
    ]);

    // Wait for Browser B to observe a synced co-op monster climb vil-forest-ramp to y >= 3.0!
    const coopMonsterHigh = await waitForCondition(
      pageB,
      () => {
        const g = globalThis.__game;
        for (let i = 0; i < g.enemies.length; i++) {
          const e = g.enemies[i];
          const h = e.GetComponent("HealthComponent");
          if (!h.IsAlive() || e._active === false) continue;
          const p = e._position;
          const onZone = p.x >= -106 && p.x <= -72 && p.z >= -86 && p.z <= -70;
          if (onZone && p.y >= 3.0) {
            return {
              idx: i,
              kind: e.GetComponent("NPCController").kind,
              x: Number(p.x.toFixed(3)),
              y: Number(p.y.toFixed(3)),
              z: Number(p.z.toFixed(3)),
            };
          }
        }
        return null;
      },
      undefined,
      {
        timeoutMs: 45000,
        intervalMs: 120,
        label: "Browser B observes synced co-op monster at y >= 3.0 on vil-forest-ramp/deck",
        debugFn: () => globalThis.__game.enemies
          .map((e, idx) => ({
            idx,
            kind: e.GetComponent("NPCController").kind,
            x: Number(e._position.x.toFixed(2)),
            y: Number(e._position.y.toFixed(2)),
            z: Number(e._position.z.toFixed(2)),
          }))
          .filter(m => Math.hypot(m.x - (-89), m.z - (-78)) < 45),
      },
    );
    console.log("S4 Browser B synced elevated co-op monster:", coopMonsterHigh);

    // Move Browser A onto vil-forest-step (-102, 6.5, -78) and cast a Cloud Art (frost/lightning)
    await placeHero(pageA, -102, 6.55, -78, Math.PI / 2);
    await pageA.evaluate(() => {
      const g = globalThis.__game;
      g.multiplayer.sendState({ ...g.getMultiplayerLocalState(), x: -102, y: 6.5, z: -78 }, Date.now() + 5000);
    });

    // Wait for Browser B to render Browser A's remote avatar at y >= 5.5 with elevated nameplate
    const remoteHigh = await waitForCondition(
      pageB,
      () => {
        const g = globalThis.__game;
        for (const [pid, r] of g.remotePlayers.players.entries()) {
          const modelY = r.model?.position?.y ?? -1;
          const nameY = r.nameplate?.position?.y ?? -1;
          if (r.y >= 5.5 && modelY >= 5.5 && nameY >= 12.5) {
            return {
              pid,
              name: r.name,
              x: Number(r.x.toFixed(3)),
              y: Number(r.y.toFixed(3)),
              z: Number(r.z.toFixed(3)),
              modelY: Number(modelY.toFixed(3)),
              nameplateY: Number(nameY.toFixed(3)),
            };
          }
        }
        return null;
      },
      undefined,
      {
        timeoutMs: 12000,
        intervalMs: 80,
        label: "Browser B renders remote Peer A at y >= 5.5 with elevated nameplate",
        debugFn: () => [...globalThis.__game.remotePlayers.players.entries()].map(([pid, r]) => ({
          pid,
          x: r.x, y: r.y, targetY: r.targetY, z: r.z,
          modelY: r.model?.position?.y,
          nameplateY: r.nameplate?.position?.y,
        })),
      },
    );
    console.log("S4 Browser B remote Peer A:", remoteHigh);

    // Browser A casts a Cloud Art from vil-forest-step (y=6.5) so Browser B renders elevated VFX too!
    await pageA.evaluate(() => {
      const g = globalThis.__game;
      g.magic.cooldown = 0;
      g.selectedSpells = ["frost"];
      g.spell = "frost";
      g.castMagic();
    });

    // Wait for remote Cloud Art to spawn on Browser B and verify an elevated co-op monster is still visible
    await waitForCondition(
      pageB,
      () => globalThis.__game.remotePlayers.magicEffects.active.some(e => e.kind === "domain" || e.kind === "cast"),
      undefined,
      { timeoutMs: 8000, intervalMs: 60, label: "Browser B renders remote Cloud Art from elevated Peer A" },
    );

    // Frame Browser B's camera cleanly onto vil-forest-deck (-89, 4, -78) and vil-forest-step (-102, 6.5, -78)
    await pageB.evaluate(() => {
      const g = globalThis.__game;
      g.cameraDistance = 32;
      g.cameraYaw = 0.25;
      g.cameraPitch = 0.42;
      g.cameraViewportCustom = true;
    });
    await sleep(400);

    const s4Snapshot = await pageB.evaluate(() => {
      const g = globalThis.__game;
      const peer = [...g.remotePlayers.players.values()][0];
      const elevMonsters = g.enemies
        .map((e, idx) => ({
          idx,
          kind: e.GetComponent("NPCController").kind,
          x: Number(e._position.x.toFixed(2)),
          y: Number(e._position.y.toFixed(2)),
          z: Number(e._position.z.toFixed(2)),
          alive: e.GetComponent("HealthComponent").IsAlive(),
        }))
        .filter(m => m.alive && m.y >= 3.0);
      return {
        peerY: Number((peer?.y ?? 0).toFixed(3)),
        peerModelY: Number((peer?.model?.position?.y ?? 0).toFixed(3)),
        peerNameplateY: Number((peer?.nameplate?.position?.y ?? 0).toFixed(3)),
        elevMonsters,
        activeRemoteEffects: g.remotePlayers.magicEffects.active.map(e => ({
          kind: e.kind,
          y: Number((e.object?.position?.y ?? e.from?.y ?? 0).toFixed(2)),
        })),
      };
    });
    console.log("S4 Browser B final snapshot:", JSON.stringify(s4Snapshot));
    assert.ok(s4Snapshot.peerY >= 5.5, `Expected remote peer y >= 5.5, got ${s4Snapshot.peerY}`);
    assert.ok(s4Snapshot.peerNameplateY >= 12.5, `Expected elevated remote nameplate y >= 12.5, got ${s4Snapshot.peerNameplateY}`);
    assert.ok(
      s4Snapshot.activeRemoteEffects.some(e => e.y >= 5.5),
      `Expected remote Cloud Art VFX on Browser B to render at y >= 5.5, got ${JSON.stringify(s4Snapshot.activeRemoteEffects)}`,
    );
    assert.ok(
      coopMonsterHigh.y >= 3.0,
      `Expected synced co-op monster y >= 3.0, got ${coopMonsterHigh.y}`,
    );

    await capture(
      pageB,
      "10_coop_vertical_sync.png",
      `S4 Browser B Co-op vertical sync: Peer A at y=${s4Snapshot.peerY} (nameplate y=${s4Snapshot.peerNameplateY}) + elevated co-op monster (y=${coopMonsterHigh.y})`,
      screenshots,
    );
    results.s4 = { remoteHigh, coopMonsterHigh, s4Snapshot };

    const pageErrors = [...soloErrors, ...errorsA, ...errorsB].filter(e => e.includes("pageerror"));
    const consoleErrors = [...soloErrors, ...errorsA, ...errorsB].filter(e => e.includes("console.error"));
    // Offline local stub server does not host the grader /ws socket or optional missing AWS icon PNGs;
    // fail strictly on ALL pageerrors and on any non-404/non-offline-ws console error.
    const unexpectedConsoleErrors = consoleErrors.filter(
      e => !e.includes("Failed to load resource: the server responded with a status of 404") &&
        !e.includes("WebSocket connection to 'ws://127.0.0.1:") &&
        !e.includes("/ws' failed"),
    );
    console.log(
      `\nError summary: pageErrors=${pageErrors.length}, unexpectedConsoleErrors=${unexpectedConsoleErrors.length}, offline404ConsoleErrors=${consoleErrors.length - unexpectedConsoleErrors.length}`,
    );
    assert.equal(pageErrors.length, 0, `Uncaught pageerrors encountered:\n${pageErrors.join("\n")}`);
    assert.equal(unexpectedConsoleErrors.length, 0, `Unexpected console errors encountered:\n${unexpectedConsoleErrors.join("\n")}`);

    await ctxA.close();
    await ctxB.close();

    console.log("\n=== ALL PLATFORMS BROWSER E2E SCENARIOS PASSED ===");
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await browser.close().catch(() => {});
    httpServer.close();
    await mpSrv.close?.().catch?.(() => {});
  }
}

run().catch(err => {
  console.error("PLATFORMS BROWSER E2E FAILED:", err?.stack || err);
  process.exit(1);
});
