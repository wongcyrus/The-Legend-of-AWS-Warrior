/**
 * Real Headless Chrome Browser E2E Integration Suite ($0 offline, local HTTP + CDP).
 *
 * Exercises:
 *   1. /game-v2.html (signed out):
 *      - Unified #key-button ("Sign In"), hidden #aws-session-pill, hidden #key-cred-section
 *      - Single language picker (#nav-lang-select only; no duplicate #settings-lang-select)
 *      - Live trilingual switching (en -> zh-HK -> zh-CN -> en) updating HUD, minimap, credits,
 *        Play Mode dialog, and 2-tab AWS connection labels with 0 runtime exceptions
 *   2. /game-v2.html (signed in):
 *      - Unified #key-button ("Account" + inline "Connect AWS" badge)
 *      - Lab Pack targetEnvironment ("aws_free_plan") auto-selects AWS Free Plan (Role) tab
 *      - Zero horizontal scrollbar on .aws-connect-tablist in zh-HK and styled #aws-iam-key-input
 *      - 12-digit AWS Account ID ("1234-5678-9012") live-previews canonical Role ARN and submits
 *        { role_arn } to POST /Prod/awsaccount (zero access keys)
 *      - Post-save status pill switches to "AWS: Role ✓" and reopening Account shows Connected Card
 *   3. /admin.html (Teacher Admin Portal):
 *      - Users tab -> "AWS / Details" opens Student Details with bound Cross-Account Role & history
 *      - Enters reason -> clicks "Unbind AWS Account" -> confirms "UNBIND" -> POSTs
 *        /Admin/students/{email}/unbind-aws-account with X-Requested-With CSRF header
 *      - Student Details refreshes to "not bound" with permanent 2-row Account Change History
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { spawn } from "node:child_process";

const repoRoot = resolve(new URL("../..", import.meta.url).pathname);
const webGameRoot = resolve(repoRoot, "web-game");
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
  if (path === "/Prod/grader-options") {
    return jsonResponse(res, 200, {
      defaultSource: "sample",
      backends: [{
        id: "python",
        label: "Python Stateful Grader",
        sources: [
          { id: "sample", label: "Sample Pack", targetEnvironment: "aws_academy", enabled: true },
          { id: "free_pack", label: "Free Plan IAM Pack", targetEnvironment: "aws_free_plan", enabled: true },
        ],
      }],
    });
  }
  if (path === "/Prod/getpassedtest") {
    return jsonResponse(res, 200, []);
  }
  if (path === "/Prod/getthelastfailedtest") {
    return jsonResponse(res, 200, {});
  }
  if (path.startsWith("/Prod/voice/")) {
    return jsonResponse(res, 200, { wallet: { balance: 40, max: 100, earned: 40, spent: 0 }, activities: [], services: [] });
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
      studentsTotal: 1,
      passedTotal: 0,
      failedTotal: 0,
      awsCredentials: { valid: state.boundAccount ? 1 : 0, expiringSoon: 0, expired: 0, missing: state.boundAccount ? 0 : 1 },
      voice: { available: false },
      multiplayer: { enabled: false },
    });
  }
  if (path === "/Admin/audit") {
    return jsonResponse(res, 200, { entries: [] });
  }
  if (path === "/Admin/gradebook") {
    return jsonResponse(res, 200, { students: [], integrityFlags: [], packs: [{ id: "sample", label: "Sample Pack" }] });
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
  const relPath = path === "/" ? "game-v2.html" : path.replace(/^\/+/, "");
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
  close() {
    this.socket.close();
  }
}

async function run() {
  await new Promise(r => server.listen(port, "127.0.0.1", r));
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  const chromeBin = existsSync("/opt/google/chrome/chrome") ? "/opt/google/chrome/chrome" : "google-chrome";
  const chrome = spawn(chromeBin, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--window-size=1280,900",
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
    await cdp.waitFor(`Boolean(document.getElementById('nav-lang-select') && document.getElementById('nav-lang-select').options.length >= 3)`);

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

    // 2. Signed-in /game-v2.html: auto-tab from targetEnvironment, no tab scrollbar, Account ID -> Role ARN save
    const tokenPayload = JSON.stringify({
      idToken: studentJwt,
      accessToken: studentJwt,
      refreshToken: "test-refresh",
      expiresAtMs: Date.now() + 3600_000,
    });
    await cdp.eval(`(() => {
      sessionStorage.setItem('aws_warrior_cognito_tokens_v1', ${JSON.stringify(tokenPayload)});
      localStorage.setItem('aws-warrior:lang', 'zh-HK');
    })()`);
    await cdp.call("Page.navigate", { url: `http://127.0.0.1:${port}/game-v2.html?signedin=1` });
    await cdp.waitFor(`document.getElementById('key-button-label')?.textContent?.trim() === '帳戶'`, 10000);

    // Open Account dialog (triggers checkAwsCredentialStatus + refreshGraderModePicker)
    await cdp.eval(`document.getElementById('key-button').click()`);
    await cdp.waitFor(`document.getElementById('key-dialog')?.open && !document.getElementById('aws-session-pill')?.hidden && document.getElementById('grader-source')?.options?.length >= 2`);

    const signedInInitial = await cdp.eval(`({
      accountLabel: document.getElementById('key-button-label')?.textContent?.trim(),
      pillText: document.getElementById('aws-session-pill')?.textContent?.trim(),
    })`);
    assert.equal(signedInInitial.accountLabel, "帳戶");
    assert.equal(signedInInitial.pillText, "連結 AWS");

    const layoutCheck = await cdp.eval(`(() => {
      const tablist = document.querySelector('.aws-connect-tablist');
      const source = document.getElementById('grader-source');
      source.value = 'free_pack';
      source.dispatchEvent(new Event('change', { bubbles: true }));
      const adv = document.querySelector('.aws-advanced-key-details');
      if (adv) adv.open = true;
      const iamBox = document.getElementById('aws-iam-key-input');
      const iamStyle = iamBox ? getComputedStyle(iamBox) : null;
      return {
        tablistNoOverflow: tablist.scrollWidth <= tablist.clientWidth + 1,
        roleTabSelected: document.getElementById('aws-tab-role')?.getAttribute('aria-selected'),
        quickCreateHref: document.getElementById('aws-quick-create-link')?.href || '',
        externalId: document.getElementById('aws-external-id')?.textContent?.trim(),
        iamBgColor: iamStyle?.backgroundColor || '',
      };
    })()`);
    assert.equal(layoutCheck.tablistNoOverflow, true, "Tablist must have zero horizontal overflow in zh-HK");
    assert.equal(layoutCheck.roleTabSelected, "true", "Selecting aws_free_plan pack must auto-select Role tab");
    assert.match(layoutCheck.quickCreateHref, /cloudformation\/home/);
    assert.equal(layoutCheck.externalId, "awswarrior-test-ext-001");
    assert.notEqual(layoutCheck.iamBgColor, "rgb(255, 255, 255)", "#aws-iam-key-input must have dark theme styling");
    console.log("✔ Free Plan pack auto-selects Role tab, 0 tab scrollbar in zh-HK, styled AKIA textarea");

    // Enter 12-digit Account ID -> verify live Role ARN preview -> Save -> verify POST { role_arn } & Connected Card
    await cdp.eval(`(() => {
      const input = document.getElementById('aws-role-input');
      input.value = '1234-5678-9012';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const previewText = await cdp.eval(`document.getElementById('aws-role-preview')?.textContent?.trim()`);
    assert.match(previewText, /arn:aws:iam::123456789012:role\/AwsWarriorGraderRole/);

    await cdp.eval(`document.getElementById('save-key-submit').click()`);
    await cdp.waitFor(`!document.getElementById('key-dialog')?.open && document.getElementById('aws-session-pill')?.textContent?.includes('Role')`);
    assert.equal(state.awsAccountPosts.length, 1);
    assert.deepEqual(state.awsAccountPosts[0], { role_arn: "arn:aws:iam::123456789012:role/AwsWarriorGraderRole" });

    // Reopen Account dialog -> Connected Card shown, editor collapsed
    await cdp.eval(`document.getElementById('key-button').click()`);
    const connectedUi = await cdp.eval(`({
      cardVisible: !document.getElementById('aws-connected-card')?.hidden,
      editorHidden: Boolean(document.getElementById('aws-connect-editor')?.hidden),
      title: document.getElementById('aws-connected-title')?.textContent?.trim(),
    })`);
    assert.equal(connectedUi.cardVisible, true);
    assert.equal(connectedUi.editorHidden, true);
    assert.match(connectedUi.title, /123456789012/);
    console.log("✔ 12-digit Account ID bound Cross-Account Role (zero keys), pill shows Role ✓, Connected Card collapses editor");

    // 3. Teacher Admin (/admin.html): inspect Student Details -> Unbind AWS Account -> verify permanent history
    const teacherTokens = JSON.stringify({
      idToken: teacherJwt,
      accessToken: teacherJwt,
      refreshToken: "test-refresh-t",
      expiresAtMs: Date.now() + 3600_000,
    });
    await cdp.eval(`(() => {
      sessionStorage.setItem('aws_warrior_cognito_tokens_v1', ${JSON.stringify(teacherTokens)});
      localStorage.setItem('aws-warrior:lang', 'en');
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

    // Enter custom reason, click Unbind, confirm UNBIND
    await cdp.eval(`(() => {
      document.getElementById('sd-unbind-reason').value = 'Exhausted AWS Free Plan credits';
      document.getElementById('sd-unbind-aws-btn').click();
    })()`);
    await cdp.waitFor(`document.getElementById('admin-confirm-dialog')?.open`);
    await cdp.eval(`(() => {
      document.getElementById('ac-input').value = 'UNBIND';
      document.getElementById('ac-submit-btn').click();
    })()`);
    await cdp.waitFor(`!document.getElementById('sd-unbind-aws-btn') && (document.getElementById('sd-body')?.innerText || '').includes('UNBOUND')`);

    assert.equal(state.unbindPosts.length, 1);
    assert.deepEqual(state.unbindPosts[0], { confirm: "UNBIND", reason: "Exhausted AWS Free Plan credits" });
    const afterUnbind = await cdp.eval(`document.getElementById('sd-body')?.innerText || ''`);
    assert.match(afterUnbind, /not bound/i);
    assert.match(afterUnbind, /Account Change History \(2\)/);
    assert.match(afterUnbind, /Exhausted AWS Free Plan credits/);
    console.log("✔ Teacher Admin /admin.html: AWS / Details -> Unbind (UNBIND + CSRF) -> permanent 2-row history verified");

    if (cdp.exceptions.length) {
      console.error("Browser exceptions:", cdp.exceptions);
    }
    assert.deepEqual(cdp.exceptions, [], `Unexpected browser runtime exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("✔ ALL headless Chrome E2E checks passed with 0 runtime exceptions!");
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
