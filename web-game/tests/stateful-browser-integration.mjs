/**
 * Layer 2 — Real Headless Chrome Browser E2E Suite ($0 offline, local HTTP + real RFC-6455 WebSocket).
 *
 * Exercises:
 *   1. Marks page (/marks): Play Classic hidden when csharp disabled in DB; both hidden when all disabled.
 *   2. Playground (/playground): Backend dropdown hidden when 1 backend active; Lab Pack picker visible;
 *      Reset Task & Skip Task send real WebSocket commands.
 *   3. AWS Warrior V2 (/game-v2.html): Set Key picker hides single backend; live RUNNING WS frames;
 *      setup FAILED opens TASK SETUP FAILED dialog with raw CFN error + Reset/Skip buttons;
 *      OK quest opens instructions dialog with Reset/Skip buttons and executes WS reset/skip cleanly.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { spawn } from "node:child_process";

const repoRoot = resolve(new URL("../..", import.meta.url).pathname);
const builtWebsite = resolve(repoRoot, "cdk/.build/website");
const webGameRoot = resolve(repoRoot, "web-game");
const staticRoot = existsSync(builtWebsite) ? builtWebsite : webGameRoot;
const hasReactApp = existsSync(resolve(staticRoot, "index.html")) && existsSync(resolve(staticRoot, "static"));

const port = 18779;
const debugPort = 19239;
const profile = resolve(repoRoot, "web-game/tests/.stateful-chrome-profile");

const mime = {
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
};

// Mutable simulated backend state driven by each browser scenario.
const state = {
  csharpEnabled: true,
  pythonEnabled: true,
  sources: [
    { id: "sample", label: "AWS Sample Pack", description: "Public sample tasks", order: 5 },
    { id: "game01", label: "Assignment 1", description: "Private tasks", order: 10 },
  ],
  talkMode: "setup_failed", // "setup_failed" | "ok"
  wsFramesReceived: [],
  tasks: [
    {
      task_id: "001_sqs_queue_basic",
      name: "001_sqs_queue_basic",
      title: "001 Sqs Queue Basic",
      filter: "stateful:sample:001_sqs_queue_basic",
      instruction: "Create an SQS queue named demo-queue.",
      status: "not_started",
      current_phase: null,
      reward: 25,
    },
    {
      task_id: "101_cloudwatch_alarms_beginner",
      name: "101_cloudwatch_alarms_beginner",
      title: "101 Cloudwatch Alarms Beginner",
      filter: "stateful:sample:101_cloudwatch_alarms_beginner",
      instruction: "Create a CloudWatch alarm.",
      status: "not_started",
      current_phase: null,
      reward: 25,
    },
  ],
};

function graderOptionsPayload() {
  const backends = [];
  if (state.csharpEnabled) {
    backends.push({
      id: "csharp",
      label: "Classic AWS Lab (C# Stateless)",
      description: "Instant verification",
      order: 1,
    });
  }
  if (state.pythonEnabled) {
    backends.push({
      id: "python",
      label: "Stateful CloudFormation Lab (Python)",
      description: "Multi-phase setup/check/cleanup",
      order: 2,
      wsPath: "/ws",
      sources: state.sources,
    });
  }
  return {
    backends,
    defaultBackend: backends[0]?.id || null,
    defaultSource: state.pythonEnabled ? (state.sources[0]?.id || null) : null,
  };
}

// Minimal RFC-6455 WebSocket server (zero dependencies, handles text frames + close/ping).
function encodeWsText(text) {
  const payload = Buffer.from(text, "utf8");
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  if (payload.length < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x81;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(payload.length), 2);
  return Buffer.concat([header, payload]);
}

function attachWs(server) {
  server.on("upgrade", (req, socket) => {
    if (!req.url?.startsWith("/ws")) {
      socket.destroy();
      return;
    }
    const key = req.headers["sec-websocket-key"];
    const accept = createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    let buf = Buffer.alloc(0);
    const sendJson = obj => {
      if (!socket.destroyed) socket.write(encodeWsText(JSON.stringify(obj)));
    };

    socket.on("data", chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + len) return;
        const mask = masked ? buf.subarray(offset, offset + 4) : null;
        offset += maskLen;
        const data = Buffer.from(buf.subarray(offset, offset + len));
        buf = buf.subarray(offset + len);
        if (masked && mask) {
          for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
        }
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode !== 0x1) continue;
        const frame = JSON.parse(data.toString("utf8"));
        state.wsFramesReceived.push(frame);
        const reqId = frame.requestId || "";

        if (frame.action === "accessible-list") {
          sendJson({
            type: "game_status",
            source_action: "accessible-list",
            request_id: reqId,
            data: { status: "TASK_LIST", game: frame.game, tasks: state.tasks },
          });
        } else if (frame.action === "reset") {
          sendJson({
            type: "game_status",
            source_action: "reset",
            request_id: reqId,
            data: {
              status: "RESET",
              task_id: frame.task_id || "001_sqs_queue_basic",
              message: `Task '${frame.task_id || "001_sqs_queue_basic"}' reset. CloudFormation is deleting temporary stack(s) in the background.`,
            },
          });
        } else if (frame.action === "skip") {
          sendJson({
            type: "game_status",
            source_action: "skip",
            request_id: reqId,
            data: {
              status: "OK",
              task_id: frame.task_id || "001_sqs_queue_basic",
              message: `Skipped task '${frame.task_id || "001_sqs_queue_basic"}'. Talk to a guide for the next task.`,
            },
          });
        } else if (frame.action === "talk") {
          sendJson({
            type: "game_status",
            source_action: "talk",
            request_id: reqId,
            data: {
              status: "RUNNING",
              task_id: "101_cloudwatch_alarms_beginner",
              message: "[Setup · 0:10] Deploying 'aws-game-student-101-setup': CREATE_IN_PROGRESS",
            },
          });
          setTimeout(() => {
            if (state.talkMode === "setup_failed") {
              sendJson({
                type: "game_status",
                source_action: "talk",
                request_id: reqId,
                data: {
                  status: "FAILED",
                  task_id: "101_cloudwatch_alarms_beginner",
                  message:
                    "CloudFormation setup failed for stack 'aws-game-student-101-setup' (ROLLBACK_COMPLETE) " +
                    "(AWS::EC2::Instance WebServer (CREATE_FAILED): VcpuLimitExceeded). " +
                    "Inspect in CloudFormation Console or click Reset Task.",
                },
              });
            } else {
              sendJson({
                type: "game_status",
                source_action: "talk",
                request_id: reqId,
                data: {
                  status: "OK",
                  task_id: "001_sqs_queue_basic",
                  filter: "stateful:sample:001_sqs_queue_basic",
                  current_phase: "check",
                  task_description: "Create an SQS queue named demo-queue in us-east-1.",
                  message: "Task ready.",
                },
              });
            }
          }, 60);
        }
      }
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (url.pathname.startsWith("/Prod/")) {
    const endpoint = url.pathname.slice("/Prod/".length);
    const respondJson = (body, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (endpoint === "auth/me") {
      return respondJson({
        authenticated: true,
        email: "student@example.org",
        sub: "stateful-e2e-sub",
        groups: ["students"],
        isTeacher: false,
      });
    }
    if (endpoint === "grader-options") return respondJson(graderOptionsPayload());
    if (endpoint === "getpassedtest") return respondJson([{ test: "stateful:sample:001_sqs_queue_basic", mark: 25, time: "2026-12-09" }]);
    if (endpoint === "getthelastfailedtest") return respondJson([]);
    if (endpoint === "resetmarks") return respondJson({ isSuccess: true });
    if (endpoint === "game") return respondJson([{ name: "CsharpTask1", filter: "ProjectTestsLib.T1", instruction: "C# Task" }]);
    if (endpoint === "game/save") return respondJson({ revision: 0, state: { version: 1, passed: [] } });
    if (endpoint === "voice/wallet") return respondJson({ balance: 0, max: 100, revision: 0 });
    if (endpoint === "voice/completions") return respondJson({ services: [], activities: [], completed: 0, total: 0 });
    return respondJson({ ok: true });
  }

  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/" || (!pathname.includes(".") && hasReactApp)) {
    pathname = "/index.html";
  }
  const file = resolve(staticRoot, `.${pathname}`);
  if (file !== staticRoot && !file.startsWith(`${staticRoot}${sep}`)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("not file");
    let body = await readFile(file);
    if (pathname === "/v2/main.js") {
      body = Buffer.from(body.toString().replace(
        "const game = new Game();",
        "const game = new Game(); globalThis.__game = game;",
      ));
    }
    if (pathname === "/src/constant.js") {
      body = Buffer.from(
        `export const baseUrl = new URL('/Prod/', window.location.origin).href;\n` +
        `export const wsUrl = \`ws://\${window.location.host}/ws\`;\n` +
        `export const statefulGameId = 'sample';\n` +
        `export const examMode = false;\n` +
        `export const multiplayerEnabled = false;\n`,
      );
    }
    res.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
});
attachWs(server);

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.seq = 0;
    this.waiting = new Map();
    this.exceptions = [];
    socket.addEventListener("message", evt => {
      const msg = JSON.parse(evt.data);
      if (msg.id) {
        const p = this.waiting.get(msg.id);
        this.waiting.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params.exceptionDetails?.text || "Runtime exception");
      }
    });
  }
  static async connect(wsUrl) {
    const sock = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      sock.addEventListener("open", resolve, { once: true });
      sock.addEventListener("error", reject, { once: true });
    });
    const cdp = new Cdp(sock);
    await cdp.call("Page.enable");
    await cdp.call("Runtime.enable");
    return cdp;
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.waiting.set(id, { resolve, reject });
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
  async waitFor(predicateExpr, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(predicateExpr);
        if (val) return val;
      } catch {
        // Page may still be navigating/parsing DOM.
      }
      await new Promise(r => setTimeout(r, 80));
    }
    throw new Error(`Timed out waiting for: ${predicateExpr}`);
  }
  close() {
    this.socket.close();
  }
}

async function run() {
  await rm(profile, { recursive: true, force: true });
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));

  const chromeBin = existsSync("/opt/google/chrome/chrome") ? "/opt/google/chrome/chrome" : "google-chrome";
  const chrome = spawn(chromeBin, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" });

  let cdp = null;
  try {
    // Wait for Chrome DevTools endpoint
    let target = null;
    for (let i = 0; i < 60; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        target = list.find(t => t.type === "page");
        if (target?.webSocketDebuggerUrl) break;
      } catch {}
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, "Chrome DevTools target not ready");
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);

    // Seed Cognito ID token + auto-confirm dialogs before loading pages
    const mockStudentJwt = [
      Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url"),
      Buffer.from(JSON.stringify({
        sub: "stateful-e2e-sub",
        email: "student@example.org",
        email_verified: true,
        "cognito:groups": ["students"],
        exp: Math.floor(Date.now() / 1000) + 3600,
      })).toString("base64url"),
      "mock-signature",
    ].join(".");
    await cdp.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        sessionStorage.setItem('aws_warrior_cognito_tokens_v1', JSON.stringify({
          idToken: ${JSON.stringify(mockStudentJwt)},
          expiresAtMs: Date.now() + 3600000,
        }));
        window.confirm = () => true;
      `,
    });

    if (hasReactApp) {
      // --- Scenario 1: Marks page hides Play Classic when csharp is disabled ---
      state.csharpEnabled = true;
      state.pythonEnabled = true;
      await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/marks` });
      await cdp.waitFor(`document.body.innerText.includes('Your Marks') && document.body.innerText.includes('Play Classic')`);
      const marksBoth = await cdp.eval(`({
        classic: [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Play Classic'),
        v2: [...document.querySelectorAll('a')].some(a => a.textContent.trim() === 'Play AWS Warrior V2'),
      })`);
      assert.deepEqual(marksBoth, { classic: true, v2: true });
      console.log("✔ Browser E2E 1a: Marks shows both Play Classic and Play AWS Warrior V2 when both enabled");

      state.csharpEnabled = false;
      state.pythonEnabled = true;
      await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/marks` });
      await cdp.waitFor(`document.body.innerText.includes('Your Marks') && ![...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Play Classic')`);
      const marksPyOnly = await cdp.eval(`({
        classic: [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Play Classic'),
        v2: [...document.querySelectorAll('a')].some(a => a.textContent.trim() === 'Play AWS Warrior V2'),
      })`);
      assert.deepEqual(marksPyOnly, { classic: false, v2: true });
      console.log("✔ Browser E2E 1b: Marks hides Play Classic when BACKEND#csharp is disabled in DB");

      state.csharpEnabled = false;
      state.pythonEnabled = false;
      await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/marks` });
      await cdp.waitFor(`document.body.innerText.includes('Your Marks') && ![...document.querySelectorAll('a')].some(a => a.textContent.trim() === 'Play AWS Warrior V2')`);
      const marksNone = await cdp.eval(`({
        classic: [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Play Classic'),
        v2: [...document.querySelectorAll('a')].some(a => a.textContent.trim() === 'Play AWS Warrior V2'),
      })`);
      assert.deepEqual(marksNone, { classic: false, v2: false });
      console.log("✔ Browser E2E 1c: Marks hides both buttons when all backends are disabled");

      // --- Scenario 2: Playground single-backend hiding + Reset Task & Skip Task over real WS ---
      state.csharpEnabled = false;
      state.pythonEnabled = true;
      state.wsFramesReceived = [];
      await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/playground` });
      await cdp.waitFor(`Boolean(document.getElementById('dropdown-source')) && !document.getElementById('dropdown-backend')`);
      console.log("✔ Browser E2E 2a: Playground hides single-backend dropdown and shows Lab Pack picker");

      // Select first task, then click Reset Task and Skip Task
      await cdp.eval(`document.getElementById('dropdown-basic').click()`);
      await cdp.waitFor(`[...document.querySelectorAll('.dropdown-item')].some(el => el.textContent.includes('001_sqs_queue_basic'))`);
      await cdp.eval(`[...document.querySelectorAll('.dropdown-item')].find(el => el.textContent.includes('001_sqs_queue_basic')).click()`);
      await cdp.waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Reset Task')`);
      await cdp.eval(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Reset Task').click()`);
      await new Promise(r => setTimeout(r, 300));
      assert.ok(state.wsFramesReceived.some(f => f.action === "reset" && f.task_id === "001_sqs_queue_basic"),
        `Expected reset WS frame, got: ${JSON.stringify(state.wsFramesReceived)}`);

      // Re-select task (reset cleared selection) and click Skip Task
      await cdp.eval(`document.getElementById('dropdown-basic').click()`);
      await cdp.waitFor(`[...document.querySelectorAll('.dropdown-item')].some(el => el.textContent.includes('001_sqs_queue_basic'))`);
      await cdp.eval(`[...document.querySelectorAll('.dropdown-item')].find(el => el.textContent.includes('001_sqs_queue_basic')).click()`);
      await cdp.waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Skip Task')`);
      await cdp.eval(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Skip Task').click()`);
      await new Promise(r => setTimeout(r, 300));
      assert.ok(state.wsFramesReceived.some(f => f.action === "skip" && f.task_id === "001_sqs_queue_basic"),
        `Expected skip WS frame, got: ${JSON.stringify(state.wsFramesReceived)}`);
      console.log("✔ Browser E2E 2b: Playground Reset Task & Skip Task execute real WS commands cleanly");
    } else {
      console.log("⚠ Skipping React Marks/Playground checks (cdk/.build/website not built)");
    }

    // --- Scenario 3: AWS Warrior V2 Set Key picker + setup FAILED dialog + Reset + Skip over real WS ---
    state.csharpEnabled = false;
    state.pythonEnabled = true;
    state.talkMode = "setup_failed";
    state.wsFramesReceived = [];
    await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/game-v2.html` });
    await cdp.waitFor(`Boolean(globalThis.__game && globalThis.__game.api)`);

    // Refresh picker -> source group visible (2 packs), no legacy backend selector
    await cdp.eval(`globalThis.__game.refreshGraderModePicker()`);
    const v2Picker = await cdp.eval(`({
      pickerHidden: document.getElementById('grader-mode-picker').hidden,
      backendEl: document.getElementById('grader-backend-group'),
      sourceHidden: document.getElementById('grader-source-group').hidden,
      sources: [...document.getElementById('grader-source').options].map(o => o.value),
    })`);
    assert.deepEqual(v2Picker, {
      pickerHidden: false,
      backendEl: null,
      sourceHidden: false,
      sources: ["sample", "game01"],
    });
    console.log("✔ Browser E2E 3a: V2 Account dialog exposes Stateful Lab Pack selector cleanly");

    // Trigger talk -> RUNNING frame -> setup FAILED -> TASK SETUP FAILED dialog with Reset & Skip buttons!
    await cdp.eval(`globalThis.__game.talk()`);
    await cdp.waitFor(`document.getElementById('task-dialog').open && document.getElementById('reader-kind').textContent === 'TASK SETUP FAILED'`);
    const failDialog = await cdp.eval(`({
      kind: document.getElementById('reader-kind').textContent,
      title: document.getElementById('task-title').textContent,
      body: document.getElementById('task-instructions').textContent,
      resetHidden: document.getElementById('reset-task').hidden,
      skipHidden: document.getElementById('skip-task').hidden,
      savedQuest: globalThis.__game.api.quest,
    })`);
    assert.equal(failDialog.kind, "TASK SETUP FAILED");
    assert.match(failDialog.body, /VcpuLimitExceeded/);
    assert.equal(failDialog.resetHidden, false);
    assert.equal(failDialog.skipHidden, false);
    assert.equal(failDialog.savedQuest, null);

    // Click Reset task -> confirm in-game #confirm-dialog -> sends WS reset for 101_cloudwatch_alarms_beginner!
    await cdp.eval(`document.getElementById('reset-task').click()`);
    await cdp.waitFor(`document.getElementById('confirm-dialog').open`);
    await cdp.eval(`document.getElementById('confirm-dialog-ok').click()`);
    await cdp.waitFor(`!document.getElementById('task-dialog').open`);
    assert.ok(state.wsFramesReceived.some(f => f.action === "reset" && f.task_id === "101_cloudwatch_alarms_beginner"));
    console.log("✔ Browser E2E 3b: V2 surfaces raw CFN setup failure and Reset task works directly from failure dialog");

    // --- Scenario 4: Normal OK quest -> Skip task from instructions dialog ---
    state.talkMode = "ok";
    await cdp.eval(`globalThis.__game.talk()`);
    await cdp.waitFor(`document.getElementById('task-dialog').open && document.getElementById('reader-kind').textContent === 'AWS TASK INSTRUCTIONS'`);
    assert.equal(await cdp.eval(`document.getElementById('skip-task').hidden`), false);
    await cdp.eval(`document.getElementById('skip-task').click()`);
    await cdp.waitFor(`document.getElementById('confirm-dialog').open`);
    await cdp.eval(`document.getElementById('confirm-dialog-ok').click()`);
    await cdp.waitFor(`!document.getElementById('task-dialog').open`);
    assert.ok(state.wsFramesReceived.some(f => f.action === "skip" && f.task_id === "001_sqs_queue_basic"));
    assert.equal(await cdp.eval(`globalThis.__game.api.quest`), null);
    console.log("✔ Browser E2E 3c: V2 normal quest instructions dialog executes WS skip and clears active quest");

    assert.deepEqual(cdp.exceptions, [], `Unexpected browser exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("\nALL LAYER 2 HEADLESS CHROME BROWSER E2E CHECKS PASSED!");
  } finally {
    if (cdp) cdp.close();
    const exited = new Promise(resolve => chrome.once("exit", resolve));
    chrome.kill("SIGKILL");
    await Promise.race([exited, new Promise(r => setTimeout(r, 2000))]);
    server.close();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
