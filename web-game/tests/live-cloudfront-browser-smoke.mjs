/**
 * Live Headless Chrome Browser Smoke Test against a deployed CloudFront stack.
 *
 * Usage:
 *   LIVE_WEBSITE_URL=https://djqs4yfxc4fef.cloudfront.net \
 *   LIVE_API_KEY=<student-api-key> \
 *   node web-game/tests/live-cloudfront-browser-smoke.mjs
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

const websiteUrl = (process.env.LIVE_WEBSITE_URL || "").replace(/\/+$/, "");
const apiKey = (process.env.LIVE_API_KEY || "").trim();
if (!websiteUrl || !apiKey) {
  console.error("Set LIVE_WEBSITE_URL and LIVE_API_KEY to run the live CloudFront browser smoke test.");
  process.exit(1);
}

const debugPort = 19249;
const profile = resolve(new URL("../..", import.meta.url).pathname, "web-game/tests/.live-cf-chrome-profile");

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
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval failed: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
  async waitFor(predicateExpr, timeoutMs = 25000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(predicateExpr);
        if (val) return val;
      } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for: ${predicateExpr}`);
  }
  close() {
    this.socket.close();
  }
}

async function run() {
  await rm(profile, { recursive: true, force: true }).catch(() => {});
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

    await cdp.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `localStorage.setItem('api_key', ${JSON.stringify(apiKey)});`,
    });

    // 1. Live /marks page
    await cdp.call("Page.navigate", { url: `${websiteUrl}/marks` });
    await cdp.waitFor(`document.body?.innerText?.includes('Your Marks') && [...document.querySelectorAll('a')].some(a => a.textContent.trim() === 'Play AWS Warrior V2')`);
    console.log(`✔ Live CloudFront /marks loaded cleanly (${websiteUrl}/marks)`);

    // 2. Live /playground page loads real tasks via live CloudFront wss:///ws!
    await cdp.call("Page.navigate", { url: `${websiteUrl}/playground` });
    await cdp.waitFor(`Boolean(document.getElementById('dropdown-source')) && Boolean(document.getElementById('dropdown-basic'))`);
    await cdp.eval(`document.getElementById('dropdown-basic').click()`);
    await cdp.waitFor(`[...document.querySelectorAll('.dropdown-item')].some(el => el.textContent.includes('001_sqs_queue_basic'))`);
    console.log(`✔ Live CloudFront /playground loaded live tasks over wss://${new URL(websiteUrl).host}/ws`);

    // 3. Live /game-v2.html serves updated picker + Reset/Skip buttons with zero uncaught errors
    await cdp.call("Page.navigate", { url: `${websiteUrl}/game-v2.html` });
    await cdp.waitFor(`Boolean(document.getElementById('grader-mode-picker')) && Boolean(document.getElementById('reset-task')) && Boolean(document.getElementById('skip-task'))`);
    console.log(`✔ Live CloudFront /game-v2.html loaded with #grader-mode-picker, #reset-task, and #skip-task`);

    assert.deepEqual(cdp.exceptions, [], `Live browser exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("\nALL LIVE CLOUDFRONT BROWSER SMOKE CHECKS PASSED!");
  } finally {
    if (cdp) cdp.close();
    const exited = new Promise(resolve => chrome.once("exit", resolve));
    chrome.kill("SIGKILL");
    await Promise.race([exited, new Promise(r => setTimeout(r, 2000))]);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
