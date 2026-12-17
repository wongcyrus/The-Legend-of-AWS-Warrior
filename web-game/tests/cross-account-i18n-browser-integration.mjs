/**
 * Real Headless Chrome Browser E2E Integration & Visual Layout Suite ($0 offline, local HTTP + CDP).
 *
 * Captures high-DPI screenshots at every critical UI step into:
 *   web-game/tests/.screenshots/cross-account-i18n/
 * Pass `--export-docs` or `EXPORT_DOCS_IMAGES=1` to also export curated screenshots into `docs/images/`.
 *
 * Exercises & asserts layout invariants across:
 *   1. /game-v2.html (signed out):
 *      - Unified #key-button ("Sign In"), hidden #aws-session-pill, hidden #key-cred-section
 *      - Single language picker (#nav-lang-select only; no duplicate #settings-lang-select)
 *      - Live trilingual switching (en -> zh-HK -> en) updating HUD, minimap, tabs, and warning banner
 *   2. /game-v2.html (signed in):
 *      - Unified #key-button ("Account" + inline "Connect AWS" badge)
 *      - Lab Pack targetEnvironment ("aws_free_plan") auto-selects AWS Free Plan (Role) tab
 *      - Zero horizontal scrollbar on .aws-connect-tablist in en & zh-HK, styled #aws-iam-key-input
 *      - 12-digit AWS Account ID ("1234-5678-9012") live-previews canonical Role ARN and submits
 *        { role_arn } to POST /Prod/awsaccount (zero access keys)
 *      - Post-save status pill switches to "AWS: Role ✓" and reopening Account shows Connected Card
 *      - Trilingual zh-HK 3D HUD & Settings modal (per-scene BGM controls, no duplicate language picker)
 *   3. /admin.html (Teacher Admin Portal):
 *      - Users tab -> "AWS / Details" opens Student Details with bound Cross-Account Role & history
 *      - Enters reason -> clicks "Unbind AWS Account" -> confirms "UNBIND" -> POSTs
 *        /Admin/students/{email}/unbind-aws-account with X-Requested-With CSRF header
 *      - Student Details refreshes to "not bound" with permanent 2-row Account Change History
 *      - Lab Packs tab renders targetEnvironment badges & dropdowns with zero [object HTML*] bugs
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { spawn } from "node:child_process";

const repoRoot = resolve(new URL("../..", import.meta.url).pathname);
const webGameRoot = resolve(repoRoot, "web-game");
const docsImagesDir = resolve(repoRoot, "docs/images");
const screenshotsDir = resolve(repoRoot, process.env.CAPTURE_SCREENSHOTS_DIR || "web-game/tests/.screenshots/cross-account-i18n");
const exportDocsImages = process.env.EXPORT_DOCS_IMAGES === "1" || process.argv.includes("--export-docs");
const port = 18785;
const debugPort = 19245;
const profile = resolve(repoRoot, "web-game/tests/.cross-account-chrome-profile");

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
  ".yaml": "text/yaml; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".glb": "model/gltf-binary",
  ".fbx": "application/octet-stream",
};

function makeFakeJwt(claims) {
  const b64url = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const header = b64url({ alg: "RS256", typ: "JWT", kid: "test-kid" });
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url({
    sub: "sub-test-1",
    aud: "test-client-id",
    iss: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_testpool",
    exp: now + 3600,
    iat: now,
    ...claims,
  });
  return `${header}.${payload}.test-signature`;
}

const studentEmail = "student1@example.org";
const teacherEmail = "teacher@example.edu";
const studentJwt = makeFakeJwt({ email: studentEmail, "cognito:groups": ["students"] });
const teacherJwt = makeFakeJwt({ email: teacherEmail, "cognito:groups": ["teachers", "students"] });

const state = {
  boundAccount: null, // { accountId, authMode, roleArn, savedAt }
  history: [],
  awsAccountPosts: [],
  unbindPosts: [],
  graderSources: [
    {
      id: "sample",
      label: "Sample Pack",
      source: "s3://warrior-game-source/sample.zip",
      targetEnvironment: "aws_academy",
      enabled: true,
      tasks: [
        { taskId: "001_s3_beginner", title: "S3 Static Bucket Security", difficulty: "beginner", marks: 20 },
        { taskId: "002_sqs_beginner", title: "SQS Queue & DLQ Wiring", difficulty: "beginner", marks: 20 },
        { taskId: "003_lambda_intermediate", title: "Lambda Event Processing", difficulty: "intermediate", marks: 40 },
      ],
    },
    {
      id: "free_pack",
      label: "Free Plan IAM Pack",
      source: "s3://warrior-game-source/free_pack.zip",
      targetEnvironment: "aws_free_plan",
      enabled: true,
      tasks: [
        { taskId: "101_iam_least_privilege", title: "Least-Privilege IAM Role & Policy", difficulty: "intermediate", marks: 40 },
        { taskId: "102_kms_envelope_encryption", title: "KMS CMK Rotation & S3 Encryption", difficulty: "advanced", marks: 60 },
      ],
    },
    {
      id: "cloud_core",
      label: "Cloud Fundamentals (Any AWS)",
      source: "s3://warrior-game-source/cloud_core.zip",
      targetEnvironment: "any",
      enabled: true,
      tasks: [
        { taskId: "201_vpc_public_private", title: "Two-Tier VPC Subnet Design", difficulty: "beginner", marks: 20 },
      ],
    },
  ],
};

function jsonResponse(res, code, body) {
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  const path = url.pathname;

  if (path === "/src/constant.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    res.end([
      `export const baseUrl = "http://127.0.0.1:${port}/Prod/";`,
      `export const wsUrl = "";`,
      `export const examMode = false;`,
      `export const statefulGameId = "sample";`,
      `export const multiplayerEnabled = false;`,
    ].join("\n"));
    return;
  }
  if (path === "/src/auth-config.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    res.end(`window.__AWS_WARRIOR_AUTH__ = { region: "us-east-1", userPoolId: "us-east-1_testpool", clientId: "test-client-id", domain: "https://example.auth.us-east-1.amazoncognito.com" };`);
    return;
  }

  // Platform /Prod/* APIs
  if (path === "/Prod/auth/me") {
    const auth = String(req.headers.authorization || "");
    const isTeacher = auth.includes(teacherJwt);
    return jsonResponse(res, 200, {
      authenticated: true,
      email: isTeacher ? teacherEmail : studentEmail,
      isTeacher,
      groups: isTeacher ? ["teachers", "students"] : ["students"],
    });
  }
  if (path === "/Prod/game-session") {
    return jsonResponse(res, 200, { active: true, sessionId: "test-sess-1" });
  }
  if (path === "/Prod/game/save") {
    return jsonResponse(res, 200, { saved: true, version: 1, state: null });
  }
  if (path === "/Prod/grader-options") {
    return jsonResponse(res, 200, {
      defaultSource: "sample",
      backends: [{
        id: "python",
        label: "Python Stateful Grader",
        sources: state.graderSources.map(s => ({
          id: s.id,
          label: s.label,
          targetEnvironment: s.targetEnvironment,
          enabled: s.enabled,
        })),
      }],
    });
  }
  if (path === "/Prod/getpassedtest") {
    return jsonResponse(res, 200, []);
  }
  if (path === "/Prod/getthelastfailedtest") {
    return jsonResponse(res, 200, {});
  }
  if (path === "/Prod/voice/wallet") {
    return jsonResponse(res, 200, { balance: 60, max: 100, earned: 60, spent: 0, revision: 1 });
  }
  if (path.startsWith("/Prod/voice/")) {
    return jsonResponse(res, 200, { wallet: { balance: 60, max: 100, earned: 60, spent: 0, revision: 1 }, activities: [], services: [] });
  }
  if (path === "/Prod/awsaccount") {
    if (req.method === "GET") {
      const baseMeta = {
        email: studentEmail,
        graderAccountId: "111964674713",
        externalId: "awswarrior-test-ext-001",
        quickCreateUrl: "https://console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/quickcreate?stackName=aws-warrior-grader-access",
        labDurationSeconds: 14400,
      };
      if (!state.boundAccount) {
        return jsonResponse(res, 200, {
          status: "missing",
          accountId: "",
          authMode: "none",
          isTemporary: false,
          estimatedRemainingSeconds: null,
          ...baseMeta,
        });
      }
      return jsonResponse(res, 200, {
        status: "valid",
        accountId: state.boundAccount.accountId,
        authMode: state.boundAccount.authMode,
        roleArn: state.boundAccount.roleArn || "",
        isTemporary: state.boundAccount.authMode === "sts_temp",
        estimatedRemainingSeconds: state.boundAccount.authMode === "sts_temp" ? 12000 : null,
        savedAt: state.boundAccount.savedAt,
        ...baseMeta,
      });
    }
    if (req.method === "POST") {
      const body = await readBody(req);
      state.awsAccountPosts.push(body);
      const roleArn = String(body.role_arn || "");
      const m = roleArn.match(/^arn:aws:iam::(\d{12}):role\/AwsWarriorGraderRole/);
      if (m) {
        const nowIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
        state.boundAccount = {
          accountId: m[1],
          authMode: "cross_account_role",
          roleArn,
          savedAt: nowIso,
        };
        state.history.unshift({
          timestamp: nowIso,
          eventType: "BOUND",
          accountId: m[1],
          authMode: "cross_account_role",
          roleArn,
          actor: studentEmail,
          reason: "Student connected AWS account",
          source: "student_portal",
        });
        return jsonResponse(res, 200, `Your AWS account is ${m[1]} and newly registered.`);
      }
      return jsonResponse(res, 400, { error: "Unexpected payload" });
    }
  }

  // Teacher Admin /Admin/* APIs
  if (path === "/Admin/auth/me") {
    return jsonResponse(res, 200, {
      authenticated: true,
      email: teacherEmail,
      isTeacher: true,
      stackName: "AwsWarriorTest",
    });
  }
  if (path === "/Admin/overview") {
    return jsonResponse(res, 200, {
      studentsCount: 1,
      missions: { activeStudents: 1, totalPassed: 2, totalFailedRows: 1 },
      labPacks: { enabled: 3, total: 3 },
      awsCredentials: { valid: state.boundAccount ? 1 : 0, expiringSoon: 0, expired: 0, missing: state.boundAccount ? 0 : 1 },
      voice: { available: false },
      multiplayer: { enabled: false },
    });
  }
  if (path === "/Admin/audit") {
    return jsonResponse(res, 200, { entries: [] });
  }
  if (path === "/Admin/gradebook") {
    return jsonResponse(res, 200, {
      students: [],
      integrityFlags: [],
      packs: state.graderSources.map(s => ({ id: s.id, label: s.label })),
    });
  }
  if (path === "/Admin/grader-config") {
    if (req.method === "GET") {
      return jsonResponse(res, 200, {
        backends: [
          {
            id: "python",
            label: "Python Stateful Grader",
            description: "Durable pytest + CloudFormation sandbox grader (Account B isolated)",
            enabled: true,
          },
        ],
        sources: state.graderSources,
      });
    }
    if (req.method === "POST") {
      const body = await readBody(req);
      const target = state.graderSources.find(s => s.id === body.id);
      if (target) {
        if (typeof body.enabled === "boolean") target.enabled = body.enabled;
        if (body.targetEnvironment) target.targetEnvironment = body.targetEnvironment;
      }
      return jsonResponse(res, 200, { ok: true });
    }
  }
  if (path === "/Admin/users") {
    return jsonResponse(res, 200, {
      users: [
        {
          username: "u-stu-1",
          email: studentEmail,
          isTeacher: false,
          enabled: true,
          status: "CONFIRMED",
          createdAt: "2026-12-16T00:00:00Z",
          awsAccountId: state.boundAccount?.accountId || "",
          awsSessionStatus: state.boundAccount ? "valid" : "missing",
        },
        {
          username: "u-tch-1",
          email: teacherEmail,
          isTeacher: true,
          enabled: true,
          status: "CONFIRMED",
          createdAt: "2026-12-16T00:00:00Z",
          awsAccountId: "",
          awsSessionStatus: "missing",
        },
      ],
    });
  }
  if (path === `/Admin/students/${encodeURIComponent(studentEmail)}` && req.method === "GET") {
    return jsonResponse(res, 200, {
      email: studentEmail,
      passedTests: [],
      failedTests: [],
      hintUsed: [],
      taskStates: [],
      activeGuards: [],
      awsSessionStatus: state.boundAccount
        ? {
            status: "valid",
            accountId: state.boundAccount.accountId,
            authMode: state.boundAccount.authMode,
            roleArn: state.boundAccount.roleArn,
            savedAt: state.boundAccount.savedAt,
          }
        : { status: "missing" },
      awsAccountHistory: state.history,
      voice: { available: false },
      multiplayerProfile: null,
    });
  }
  if (path === `/Admin/students/${encodeURIComponent(studentEmail)}/unbind-aws-account` && req.method === "POST") {
    assert.equal(req.headers["x-requested-with"], "AWSWarriorAdmin", "Missing CSRF header on unbind");
    const body = await readBody(req);
    state.unbindPosts.push(body);
    assert.equal(body.confirm, "UNBIND");
    const prev = state.boundAccount;
    state.boundAccount = null;
    const nowIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    state.history.unshift({
      timestamp: nowIso,
      eventType: "UNBOUND",
      accountId: prev?.accountId || "",
      authMode: prev?.authMode || "",
      roleArn: prev?.roleArn || "",
      actor: teacherEmail,
      reason: body.reason || "Teacher unbound AWS account via Admin UI",
      source: "teacher_admin_ui",
    });
    return jsonResponse(res, 200, {
      ok: true,
      email: studentEmail,
      unboundAccountId: prev?.accountId || "",
      removedAccountLock: true,
    });
  }

  // Static files under web-game/
  let decodedPath = path;
  try { decodedPath = decodeURIComponent(path); } catch {}
  const relPath = decodedPath === "/" ? "game-v2.html" : decodedPath.replace(/^\/+/, "");
  const filePath = resolve(webGameRoot, relPath);
  if (!filePath.startsWith(webGameRoot + sep) && filePath !== webGameRoot) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("Not file");
    const content = await readFile(filePath);
    res.writeHead(200, { "Content-Type": mime[extname(filePath)] || "application/octet-stream" });
    res.end(content);
  } catch {
    console.warn(`  [mock-404] ${req.method} ${path}`);
    res.writeHead(404);
    res.end("Not found");
  }
});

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
        this.exceptions.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || "Runtime exception");
      }
    });
  }
  static async connect(wsUrl) {
    const sock = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      sock.addEventListener("open", res, { once: true });
      sock.addEventListener("error", rej, { once: true });
    });
    const cdp = new Cdp(sock);
    await cdp.call("Page.enable");
    await cdp.call("Runtime.enable");
    await cdp.call("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1.5,
      mobile: false,
    });
    return cdp;
  }
  call(method, params = {}) {
    return new Promise((resolveFn, rejectFn) => {
      const id = ++this.seq;
      this.waiting.set(id, { resolve: resolveFn, reject: rejectFn });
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
  async waitFor(predicateExpr, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(predicateExpr);
        if (val) return val;
      } catch {}
      await new Promise(r => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for: ${predicateExpr}`);
  }
  async settleFrames(frames = 4, delayMs = 80) {
    await this.eval(`new Promise(resolve => {
      let n = ${frames};
      const tick = () => (--n <= 0 ? resolve(true) : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    })`);
    if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs));
  }
  close() {
    this.socket.close();
  }
}

const capturedFiles = [];

/**
 * Verifies DOM layout invariants and captures a JPEG screenshot for visual inspection.
 */
async function assertLayoutAndCapture(cdp, fileName, {
  dialogId = null,
  mustBeVisible = [],
  noHorizontalOverflow = [],
  docExportName = null,
} = {}) {
  await cdp.settleFrames(4, 100);
  const report = await cdp.eval(`(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docOverflow = document.documentElement.scrollWidth > vw + 2;
    const bodyText = document.body?.innerText || "";
    const objectLeakMatch = bodyText.match(/\\[object\\s+[A-Za-z0-9_]+\\]/);
    let dialogMetrics = null;
    const dlgId = ${JSON.stringify(dialogId)};
    if (dlgId) {
      const dlg = document.getElementById(dlgId);
      const r = dlg?.getBoundingClientRect();
      dialogMetrics = {
        open: Boolean(dlg?.open),
        width: r?.width || 0,
        height: r?.height || 0,
        left: r?.left ?? -999,
        right: r?.right ?? 99999,
        top: r?.top ?? -999,
        bottom: r?.bottom ?? 99999,
        scrollWidth: dlg?.scrollWidth || 0,
        clientWidth: dlg?.clientWidth || 0,
      };
    }
    const visChecks = ${JSON.stringify(mustBeVisible)}.map(sel => {
      const node = document.querySelector(sel);
      if (!node) return { sel, ok: false, reason: "missing" };
      const r = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const ok = style.display !== "none" && style.visibility !== "hidden" && r.width > 1 && r.height > 1;
      return { sel, ok, width: Math.round(r.width), height: Math.round(r.height) };
    });
    const overflowChecks = ${JSON.stringify(noHorizontalOverflow)}.map(sel => {
      const node = document.querySelector(sel);
      if (!node) return { sel, ok: false, reason: "missing" };
      return {
        sel,
        ok: node.scrollWidth <= node.clientWidth + 2,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      };
    });
    return {
      vw,
      vh,
      docOverflow,
      docScrollWidth: document.documentElement.scrollWidth,
      objectLeak: objectLeakMatch ? objectLeakMatch[0] : null,
      dialogMetrics,
      visChecks,
      overflowChecks,
    };
  })()`);

  assert.equal(report.docOverflow, false, `[${fileName}] Page horizontal overflow: scrollWidth=${report.docScrollWidth} > vw=${report.vw}`);
  assert.equal(report.objectLeak, null, `[${fileName}] Rendered DOM object string leak: ${report.objectLeak}`);
  if (dialogId) {
    const dm = report.dialogMetrics;
    assert.equal(dm.open, true, `[${fileName}] Expected dialog #${dialogId} to be open`);
    assert.ok(dm.width > 100 && dm.height > 80, `[${fileName}] Dialog #${dialogId} collapsed (${dm.width}x${dm.height})`);
    assert.ok(dm.left >= -2 && dm.right <= report.vw + 2, `[${fileName}] Dialog #${dialogId} clips horizontally (left=${dm.left}, right=${dm.right}, vw=${report.vw})`);
    assert.ok(dm.top >= -2 && dm.bottom <= report.vh + 2, `[${fileName}] Dialog #${dialogId} clips vertically (top=${dm.top}, bottom=${dm.bottom}, vh=${report.vh})`);
    assert.ok(dm.scrollWidth <= dm.clientWidth + 3, `[${fileName}] Dialog #${dialogId} has horizontal scroll (${dm.scrollWidth} > ${dm.clientWidth})`);
  }
  for (const v of report.visChecks) {
    assert.equal(v.ok, true, `[${fileName}] Expected visible element ${v.sel} (${JSON.stringify(v)})`);
  }
  for (const o of report.overflowChecks) {
    assert.equal(o.ok, true, `[${fileName}] Horizontal overflow on ${o.sel}: scrollWidth=${o.scrollWidth} > clientWidth=${o.clientWidth}`);
  }

  const shot = await cdp.call("Page.captureScreenshot", {
    format: "jpeg",
    quality: 90,
  });
  const buf = Buffer.from(shot.data, "base64");
  assert.ok(buf.length > 10_000, `[${fileName}] Screenshot unexpectedly small (${buf.length} bytes)`);

  await mkdir(screenshotsDir, { recursive: true });
  const outPath = resolve(screenshotsDir, fileName);
  await writeFile(outPath, buf);
  capturedFiles.push({ fileName, outPath, kb: Math.round(buf.length / 1024), docExportName });

  if (exportDocsImages && docExportName) {
    await mkdir(docsImagesDir, { recursive: true });
    await writeFile(resolve(docsImagesDir, docExportName), buf);
  }
  console.log(`  📸 Captured ${fileName} (${Math.round(buf.length / 1024)} KB)${exportDocsImages && docExportName ? ` -> docs/images/${docExportName}` : ""}`);
}

async function run() {
  await new Promise(r => server.listen(port, "127.0.0.1", r));
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  const chromeBin = existsSync("/opt/google/chrome/chrome") ? "/opt/google/chrome/chrome" : "google-chrome";
  const chrome = spawn(chromeBin, [
    "--headless=new",
    "--no-sandbox",
    "--enable-webgl",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
    "--window-size=1440,900",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" });

  let cdp = null;
  try {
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

    // 1. Signed-out /game-v2.html: unified button, hidden cred section, single lang picker, trilingual switch
    await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/game-v2.html` });
    await cdp.waitFor(`document.body?.dataset?.ready === 'true' || document.getElementById('loading-actions')?.hidden === false`, 35000);
    const bootState1 = await cdp.eval(`({ ready: document.body?.dataset?.ready, msg: document.getElementById('loading-message')?.textContent })`);
    assert.equal(bootState1.ready, "true", `3D world failed to boot: ${bootState1.msg}`);
    await cdp.waitFor(`Boolean(document.getElementById('nav-lang-select') && document.getElementById('nav-lang-select').options.length >= 3)`);
    await cdp.settleFrames(8, 250);

    const signedOutCheck = await cdp.eval(`(() => {
      const keyBtn = document.getElementById('key-button');
      const label = document.getElementById('key-button-label');
      const pill = document.getElementById('aws-session-pill');
      const dupLang = document.getElementById('settings-lang-select');
      keyBtn.click();
      const credSection = document.getElementById('key-cred-section');
      return {
        labelText: label?.textContent?.trim(),
        pillInsideKeyBtn: keyBtn.contains(pill),
        pillHidden: pill?.hidden,
        credSectionHidden: credSection?.hidden,
        hasDuplicateSettingsLang: Boolean(dupLang),
      };
    })()`);
    assert.equal(signedOutCheck.labelText, "Sign In");
    assert.equal(signedOutCheck.pillInsideKeyBtn, true);
    assert.equal(signedOutCheck.pillHidden, true);
    assert.equal(signedOutCheck.credSectionHidden, true);
    assert.equal(signedOutCheck.hasDuplicateSettingsLang, false);
    await assertLayoutAndCapture(cdp, "01_signed_out_account_en.jpg", {
      dialogId: "key-dialog",
      mustBeVisible: ["#key-button", "#nav-lang-select"],
    });
    console.log("✔ Signed-out /game-v2.html: unified Account button, hidden cred form, single language picker");

    // Switch language to zh-HK and verify live DOM translation
    await cdp.eval(`(() => {
      const sel = document.getElementById('nav-lang-select');
      sel.value = 'zh-HK';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await cdp.waitFor(`document.getElementById('map-label')?.textContent?.includes('雲境大陸')`);
    const zhHkCheck = await cdp.eval(`({
      mapLabel: document.getElementById('map-label')?.textContent?.trim(),
      signInLabel: document.getElementById('key-button-label')?.textContent?.trim(),
      tabAcademy: document.getElementById('aws-tab-academy')?.textContent?.trim(),
      tabRole: document.getElementById('aws-tab-role')?.textContent?.trim(),
      warning: document.querySelector('.aws-account-warning')?.textContent?.trim(),
    })`);
    assert.equal(zhHkCheck.mapLabel, "雲境大陸 · 北 ↑");
    assert.equal(zhHkCheck.signInLabel, "登入");
    assert.equal(zhHkCheck.tabAcademy, "AWS Academy（4 小時）");
    assert.equal(zhHkCheck.tabRole, "AWS Free Plan（角色・免金鑰）");
    assert.match(zhHkCheck.warning, /信用卡/);
    console.log("✔ Live zh-HK language switch updated HUD, minimap, tabs, and credit-card warning");

    // 2. Signed-in /game-v2.html (EN first for global doc screenshot, then zh-HK for CJK overflow check)
    const tokenPayload = JSON.stringify({
      idToken: studentJwt,
      accessToken: studentJwt,
      refreshToken: "test-refresh",
      expiresAtMs: Date.now() + 3600_000,
    });
    await cdp.eval(`(() => {
      sessionStorage.setItem('aws_warrior_cognito_tokens_v1', ${JSON.stringify(tokenPayload)});
      localStorage.setItem('aws-warrior:v2:lang', 'en');
    })()`);
    await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/game-v2.html?signedin=1` });
    await cdp.waitFor(`document.body?.dataset?.ready === 'true' || document.getElementById('loading-actions')?.hidden === false`, 35000);
    const bootState2 = await cdp.eval(`({ ready: document.body?.dataset?.ready, msg: document.getElementById('loading-message')?.textContent })`);
    assert.equal(bootState2.ready, "true", `Signed-in 3D world failed to boot: ${bootState2.msg}`);
    await cdp.waitFor(`document.getElementById('key-button-label')?.textContent?.trim() === 'Account'`, 15000);
    await cdp.settleFrames(8, 250);

    // Open Account dialog (triggers checkAwsCredentialStatus + refreshGraderModePicker)
    await cdp.eval(`document.getElementById('key-button').click()`);
    await cdp.waitFor(`document.getElementById('key-dialog')?.open && !document.getElementById('aws-session-pill')?.hidden && document.getElementById('grader-source')?.options?.length >= 2`);

    const signedInInitial = await cdp.eval(`({
      accountLabel: document.getElementById('key-button-label')?.textContent?.trim(),
      pillText: document.getElementById('aws-session-pill')?.textContent?.trim(),
    })`);
    assert.equal(signedInInitial.accountLabel, "Account");
    assert.equal(signedInInitial.pillText, "Connect AWS");

    // Select aws_free_plan pack -> auto-switches to Role tab -> enter 12-digit Account ID for live preview
    await cdp.eval(`(() => {
      const source = document.getElementById('grader-source');
      source.value = 'free_pack';
      source.dispatchEvent(new Event('change', { bubbles: true }));
      const input = document.getElementById('aws-role-input');
      input.value = '1234-5678-9012';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const previewText = await cdp.eval(`document.getElementById('aws-role-preview')?.textContent?.trim()`);
    assert.match(previewText, /arn:aws:iam::123456789012:role\/AwsWarriorGraderRole/);

    await assertLayoutAndCapture(cdp, "02_free_plan_role_en.jpg", {
      dialogId: "key-dialog",
      mustBeVisible: [".aws-account-warning", "#aws-tab-academy", "#aws-tab-role", "#aws-quick-create-link", "#aws-role-input", "#aws-role-preview"],
      noHorizontalOverflow: [".aws-connect-tablist"],
      docExportName: "part12_screen_02_free_plan_role_setup.jpg",
    });

    // Now switch live to zh-HK with Advanced AKIA disclosure open to verify CJK tab layout & dark input styling
    await cdp.eval(`(() => {
      const sel = document.getElementById('nav-lang-select');
      sel.value = 'zh-HK';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await cdp.waitFor(`document.getElementById('aws-tab-role')?.textContent?.includes('角色')`);
    const layoutCheck = await cdp.eval(`(() => {
      const tablist = document.querySelector('.aws-connect-tablist');
      const adv = document.querySelector('.aws-advanced-key-details');
      if (adv) adv.open = true;
      const iamBox = document.getElementById('aws-iam-key-input');
      if (iamBox) iamBox.scrollIntoView({ block: 'nearest' });
      const iamStyle = iamBox ? getComputedStyle(iamBox) : null;
      return {
        tablistNoOverflow: tablist.scrollWidth <= tablist.clientWidth + 1,
        roleTabSelected: document.getElementById('aws-tab-role')?.getAttribute('aria-selected'),
        quickCreateHref: document.getElementById('aws-quick-create-link')?.href || '',
        externalId: document.getElementById('aws-external-id')?.textContent?.trim(),
        iamBgColor: iamStyle?.backgroundColor || '',
        authStatusText: document.getElementById('auth-account-email')?.textContent?.trim() || '',
        zhRolePreview: document.getElementById('aws-role-preview')?.textContent?.trim() || '',
      };
    })()`);
    assert.equal(layoutCheck.tablistNoOverflow, true, "Tablist must have zero horizontal overflow in zh-HK");
    assert.equal(layoutCheck.roleTabSelected, "true", "Selecting aws_free_plan pack must auto-select Role tab");
    assert.match(layoutCheck.quickCreateHref, /cloudformation\/home/);
    assert.equal(layoutCheck.externalId, "awswarrior-test-ext-001");
    assert.notEqual(layoutCheck.iamBgColor, "rgb(255, 255, 255)", "#aws-iam-key-input must have dark theme styling");
    assert.match(layoutCheck.authStatusText, /student1@example\.org/, "Signed-in status must persist after live zh-HK switch");
    assert.doesNotMatch(layoutCheck.authStatusText, /尚未登入/, "Signed-in status must NOT revert to '尚未登入'");
    assert.match(layoutCheck.zhRolePreview, /arn:aws:iam::123456789012:role\/AwsWarriorGraderRole/);
    assert.doesNotMatch(layoutCheck.zhRolePreview, /^Will assume:/, "Role preview prefix must translate on live zh-HK switch");
    await assertLayoutAndCapture(cdp, "03_free_plan_role_zhhk.jpg", {
      dialogId: "key-dialog",
      mustBeVisible: [".aws-account-warning", "#aws-tab-academy", "#aws-tab-role", "#aws-iam-key-input"],
      noHorizontalOverflow: [".aws-connect-tablist"],
      docExportName: "part12_screen_03_free_plan_role_zhhk.jpg",
    });
    console.log("✔ Free Plan pack auto-selects Role tab, 0 tab scrollbar in en & zh-HK, styled AKIA textarea");

    // Close Advanced disclosure & Save Role ARN -> verify POST { role_arn } & Connected Card
    await cdp.eval(`(() => {
      const adv = document.querySelector('.aws-advanced-key-details');
      if (adv) adv.open = false;
      document.getElementById('save-key-submit').click();
    })()`);
    await cdp.waitFor(`!document.getElementById('key-dialog')?.open && document.getElementById('aws-session-pill')?.textContent?.includes('Role')`);
    assert.equal(state.awsAccountPosts.length, 1);
    assert.deepEqual(state.awsAccountPosts[0], { role_arn: "arn:aws:iam::123456789012:role/AwsWarriorGraderRole" });

    // Capture full 3D Trilingual (zh-HK) HUD with unified Account + AWS: Role ✓ badge!
    await assertLayoutAndCapture(cdp, "04_trilingual_hud_zhhk.jpg", {
      mustBeVisible: ["#key-button", "#aws-session-pill", "#nav-lang-select", "#map-label", ".quest-card"],
      docExportName: "part12_screen_01_trilingual_hud_zhhk.jpg",
    });

    // Switch back to EN and reopen Account dialog -> Connected Card shown, editor collapsed
    await cdp.eval(`(() => {
      const sel = document.getElementById('nav-lang-select');
      sel.value = 'en';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await cdp.waitFor(`document.getElementById('key-button-label')?.textContent?.trim() === 'Account'`);
    await cdp.eval(`document.getElementById('key-button').click()`);
    await cdp.waitFor(`document.getElementById('key-dialog')?.open && !document.getElementById('aws-connected-card')?.hidden`);
    const connectedUi = await cdp.eval(`({
      cardVisible: !document.getElementById('aws-connected-card')?.hidden,
      editorHidden: Boolean(document.getElementById('aws-connect-editor')?.hidden),
      title: document.getElementById('aws-connected-title')?.textContent?.trim(),
    })`);
    assert.equal(connectedUi.cardVisible, true);
    assert.equal(connectedUi.editorHidden, true);
    assert.match(connectedUi.title, /123456789012/);
    await assertLayoutAndCapture(cdp, "05_connected_summary_card.jpg", {
      dialogId: "key-dialog",
      mustBeVisible: ["#aws-connected-card", "#aws-change-conn-btn", "#aws-session-pill"],
      docExportName: "part12_screen_04_connected_summary_card.jpg",
    });
    console.log("✔ 12-digit Account ID bound Cross-Account Role (zero keys), pill shows Role ✓, Connected Card collapses editor");

    // Close Account dialog, open Settings dialog -> verify BGM controls & no duplicate language picker
    await cdp.eval(`(() => {
      document.getElementById('key-dialog').close();
      document.getElementById('settings-button').click();
    })()`);
    await cdp.waitFor(`document.getElementById('settings-dialog')?.open`);
    await assertLayoutAndCapture(cdp, "06_settings_bgm.jpg", {
      dialogId: "settings-dialog",
      mustBeVisible: ["#settings-bgm-toggle", "#bgm-volume"],
      docExportName: "part12_screen_05_settings_bgm.jpg",
    });
    console.log("✔ Settings modal renders per-scene BGM toggle & volume slider with single language picker");

    // 3. Teacher Admin (/admin.html): inspect Student Details -> Unbind AWS Account -> verify permanent history & Lab Packs
    const teacherTokens = JSON.stringify({
      idToken: teacherJwt,
      accessToken: teacherJwt,
      refreshToken: "test-refresh-t",
      expiresAtMs: Date.now() + 3600_000,
    });
    await cdp.eval(`(() => {
      sessionStorage.setItem('aws_warrior_cognito_tokens_v1', ${JSON.stringify(teacherTokens)});
      localStorage.setItem('aws-warrior:v2:lang', 'en');
    })()`);
    await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/admin.html` });
    await cdp.waitFor(`document.getElementById('admin-app-view') && !document.getElementById('admin-app-view').hidden`);

    // Switch to Users tab and click "AWS / Details" for student1
    await cdp.eval(`document.getElementById('tab-keys').click()`);
    await cdp.waitFor(`[...document.querySelectorAll('#key-tbody button')].some(b => b.textContent.trim() === 'AWS / Details')`);
    await cdp.eval(`[...document.querySelectorAll('#key-tbody button')].find(b => b.textContent.trim() === 'AWS / Details').click()`);
    await cdp.waitFor(`Boolean(document.getElementById('sd-unbind-aws-btn'))`);

    const beforeUnbind = await cdp.eval(`document.getElementById('sd-body')?.innerText || ''`);
    assert.match(beforeUnbind, /123456789012/);
    assert.match(beforeUnbind, /Cross-Account Role/);
    assert.match(beforeUnbind, /BOUND/);

    await cdp.eval(`(() => {
      document.getElementById('sd-unbind-reason').value = 'Exhausted AWS Free Plan credits';
    })()`);
    await assertLayoutAndCapture(cdp, "07_admin_student_bound.jpg", {
      dialogId: "student-drilldown-dialog",
      mustBeVisible: ["#sd-unbind-reason", "#sd-unbind-aws-btn"],
    });

    // Click Unbind -> capture confirm dialog -> confirm UNBIND
    await cdp.eval(`document.getElementById('sd-unbind-aws-btn').click()`);
    await cdp.waitFor(`document.getElementById('admin-confirm-dialog')?.open`);
    await cdp.eval(`document.getElementById('ac-input').value = 'UNBIND'`);
    await assertLayoutAndCapture(cdp, "08_admin_unbind_confirm.jpg", {
      dialogId: "admin-confirm-dialog",
      mustBeVisible: ["#ac-input", "#ac-submit-btn"],
    });

    await cdp.eval(`document.getElementById('ac-submit-btn').click()`);
    await cdp.waitFor(`!document.getElementById('sd-unbind-aws-btn') && (document.getElementById('sd-body')?.innerText || '').includes('UNBOUND')`);

    assert.equal(state.unbindPosts.length, 1);
    assert.deepEqual(state.unbindPosts[0], { confirm: "UNBIND", reason: "Exhausted AWS Free Plan credits" });
    const afterUnbind = await cdp.eval(`document.getElementById('sd-body')?.innerText || ''`);
    assert.match(afterUnbind, /not bound/i);
    assert.match(afterUnbind, /Account Change History \(2\)/);
    assert.match(afterUnbind, /Exhausted AWS Free Plan credits/);

    await assertLayoutAndCapture(cdp, "09_admin_unbind_history.jpg", {
      dialogId: "student-drilldown-dialog",
      mustBeVisible: ["#sd-body table"],
      docExportName: "part12_screen_06_admin_unbind_history.jpg",
    });
    console.log("✔ Teacher Admin /admin.html: AWS / Details -> Unbind (UNBIND + CSRF) -> permanent 2-row history verified");

    // Close Student Details modal -> switch to Lab Packs tab -> verify targetEnvironment pills & selects (zero [object HTML*])
    await cdp.eval(`(() => {
      document.getElementById('student-drilldown-dialog').close();
      document.getElementById('tab-packs').click();
    })()`);
    await cdp.waitFor(`document.querySelectorAll('#packs-sources-list .admin-card').length >= 3`);
    const packsText = await cdp.eval(`document.getElementById('packs-sources-list')?.innerText || ''`);
    assert.match(packsText, /AWS Academy/);
    assert.match(packsText, /AWS Free Plan/);
    assert.match(packsText, /Any AWS/);
    await cdp.eval(`window.scrollTo(0, 260)`);
    await assertLayoutAndCapture(cdp, "10_admin_lab_packs_env.jpg", {
      mustBeVisible: ["#packs-sources-list", "#pack-upload-target-env"],
      docExportName: "part12_screen_07_admin_lab_packs_env.jpg",
    });
    console.log("✔ Teacher Admin /admin.html: Lab Packs tab renders targetEnvironment badges & selectors cleanly");

    if (cdp.exceptions.length) {
      console.error("Browser exceptions:", cdp.exceptions);
    }
    assert.deepEqual(cdp.exceptions, [], `Unexpected browser runtime exceptions: ${cdp.exceptions.join("; ")}`);
    console.log(`✔ ALL headless Chrome E2E & layout checks passed (${capturedFiles.length} screenshots captured in ${screenshotsDir})`);
  } finally {
    cdp?.close();
    chrome.kill("SIGKILL");
    server.close();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
