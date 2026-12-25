#!/usr/bin/env node
/**
 * Reusable one-by-one Cloud Arts showcase video + audio recorder for
 * The Legend of AWS Warrior (V2).
 *
 * Features:
 * - Reads all Base, Tier-1/2/3 Combo, and alternating Ultimate Cloud Arts
 *   dynamically from ../v2/magic.js (future arts are captured automatically).
 * - Launches headed Chrome with --enable-speech-dispatcher for Cantonese TTS + Web Audio SFX.
 * - Captures 1280x720 VP9 video (Playwright) + 48 kHz stereo Opus audio (PipeWire/PulseAudio).
 * - Automatically trims the initial browser/Three.js loading lead-in losslessly so the
 *   final WebM begins immediately at t=0.0s on the Opening Title Card with zero idle wait.
 * - Auto-cleans all temporary capture files on exit (even on error).
 *
 * Usage:
 *   node web-game/scripts/capture-cloud-arts-demo.mjs [options]
 *
 * Options:
 *   --out <path>            Output .webm path (default: web-game/captures/aws-cloud-arts-demo.webm)
 *   --opening <image>       Optional custom opening title card image (PNG/JPG/WebP)
 *   --filter <id1,id2,...>  Capture only matching Cloud Art IDs (fast targeted re-takes)
 *   --hero <id>             Hero model ID (default: daodun)
 *   --color <id>            Hero color preset ID (default: original)
 *   --chrome <path>         Chrome/Chromium binary path (default: auto-detected)
 *   --playwright <path>     Path to playwright module (default: auto-detected)
 *   --pulse-monitor <name>  PipeWire/PulseAudio monitor source (default: auto-detected via pactl)
 *   --no-audio              Skip system audio recording & muxing (video only)
 *   --no-tts                Do not pass --enable-speech-dispatcher to Chrome
 *   --keep-temp             Keep temporary raw video/audio directory for debugging
 *   --help                  Show this help message
 */

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { buildCloudArtCatalog, SPELLS } from "../v2/magic.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, "..");
const REPO_DIR = path.resolve(WEB_DIR, "..");
const FALLBACK_DIR = path.join(REPO_DIR, "cdk/.build/website");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".glb": "model/gltf-binary",
  ".fbx": "application/octet-stream",
  ".woff2": "font/woff2",
};

function parseArgs(argv) {
  const opts = {
    out: path.join(WEB_DIR, "captures/aws-cloud-arts-demo.webm"),
    opening: "",
    filter: [],
    hero: "daodun",
    color: "original",
    chrome: "",
    playwright: "",
    pulseMonitor: "",
    audio: true,
    tts: true,
    keepTemp: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (arg === "--opening" && argv[i + 1]) opts.opening = path.resolve(argv[++i]);
    else if (arg === "--filter" && argv[i + 1]) opts.filter = argv[++i].split(",").map(s => s.trim()).filter(Boolean);
    else if (arg === "--hero" && argv[i + 1]) opts.hero = argv[++i];
    else if (arg === "--color" && argv[i + 1]) opts.color = argv[++i];
    else if (arg === "--chrome" && argv[i + 1]) opts.chrome = argv[++i];
    else if (arg === "--playwright" && argv[i + 1]) opts.playwright = argv[++i];
    else if (arg === "--pulse-monitor" && argv[i + 1]) opts.pulseMonitor = argv[++i];
    else if (arg === "--no-audio") opts.audio = false;
    else if (arg === "--no-tts") opts.tts = false;
    else if (arg === "--keep-temp") opts.keepTemp = true;
    else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Usage: node web-game/scripts/capture-cloud-arts-demo.mjs [options]

Options:
  --out <path>            Output .webm path (default: web-game/captures/aws-cloud-arts-demo.webm)
  --opening <image>       Optional custom opening title card image (PNG/JPG/WebP)
  --filter <id1,id2,...>  Capture only matching Cloud Art IDs
  --hero <id>             Hero model ID (default: daodun)
  --color <id>            Hero color preset ID (default: original)
  --chrome <path>         Chrome/Chromium binary path (default: auto-detected)
  --playwright <path>     Path to playwright package (default: auto-detected)
  --pulse-monitor <name>  PipeWire/PulseAudio monitor source (default: auto-detected)
  --no-audio              Skip PipeWire/PulseAudio audio capture
  --no-tts                Disable Chrome --enable-speech-dispatcher flag
  --keep-temp             Keep temporary raw capture files
  --help                  Show this help message`);
}

function loadPlaywright(explicitPath) {
  const require = createRequire(import.meta.url);
  const candidates = [
    explicitPath,
    process.env.PLAYWRIGHT_PATH,
    "playwright",
    path.join(REPO_DIR, "node_modules/playwright"),
    path.join(WEB_DIR, "node_modules/playwright"),
    path.join(os.homedir(), "Documents/ProvePresent/node_modules/playwright"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      // Try next candidate.
    }
  }
  throw new Error(
    "Could not load 'playwright'. Install playwright or pass --playwright /path/to/node_modules/playwright (or set PLAYWRIGHT_PATH).",
  );
}

function detectChrome(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || undefined;
}

function detectPulseMonitor(explicit) {
  if (explicit) return explicit;
  if (process.env.PULSE_MONITOR) return process.env.PULSE_MONITOR;
  try {
    const sink = execFileSync("pactl", ["get-default-sink"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (sink) return `${sink}.monitor`;
  } catch { /* No pactl available. */ }
  return null;
}

function hasBinary(name) {
  try {
    execFileSync("which", [name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function buildCaptureRoster(filterIds) {
  const catalog = buildCloudArtCatalog();
  const base = catalog.filter(a => a.tier === "base");
  const tier1 = catalog.filter(a => a.tier === "combo" && a.spells.length === 2);
  const tier2 = catalog.filter(a => a.tier === "combo" && a.spells.length === 3);
  const tier3 = catalog.filter(a => a.tier === "combo" && a.spells.length === 4);
  const allSpells = Object.keys(SPELLS);

  const roster = [
    ...base.map((a, idx) => ({
      id: a.id,
      tier: `BASE · ${idx + 1}/${base.length}`,
      en: a.englishLabel,
      zh: a.label,
      aws: `${a.service} · ${a.cost} MP`,
      spells: a.spells,
      minMs: a.id === "frost" ? 2400 : a.id === "fireball" || a.id === "storm" ? 2200 : 1800,
      maxMs: a.id === "fireball" || a.id === "frost" ? 3600 : 2800,
    })),
    ...tier1.map((a, idx) => ({
      id: a.id,
      tier: `TIER 1 · ${idx + 1}/${tier1.length}`,
      en: a.englishLabel,
      zh: a.label,
      aws: `${a.service} · ${a.cost} MP`,
      spells: a.spells,
      minMs: a.id === "omniscience" ? 3200 : 2600,
      maxMs: a.id === "omniscience" ? 4800 : 4200,
    })),
    ...tier2.map((a, idx) => ({
      id: a.id,
      tier: `TIER 2 · ${idx + 1}/${tier2.length}`,
      en: a.englishLabel,
      zh: a.label,
      aws: `${a.service} · ${a.cost} MP`,
      spells: a.spells,
      minMs: a.id === "malevolent-shrine" ? 3400 : ["susanoo-mecha", "time-rewind", "planetary-devastation"].includes(a.id) ? 3200 : 2600,
      maxMs: a.id === "malevolent-shrine" ? 5200 : ["susanoo-mecha", "time-rewind"].includes(a.id) ? 4800 : 4400,
    })),
    ...tier3.map((a, idx) => ({
      id: a.id,
      tier: `TIER 3 · ${idx + 1}/${tier3.length}`,
      en: a.englishLabel,
      zh: a.label,
      aws: `${a.service} · ${a.cost} MP`,
      spells: a.spells,
      minMs: a.id === "infinite-void" ? 3800 : 3200,
      maxMs: a.id === "infinite-void" ? 5600 : 4600,
    })),
    {
      id: "global-deployment",
      tier: "ULTIMATE · 1/2",
      en: "Global Deployment",
      zh: "全域部署",
      aws: "AWS Global Infrastructure · 87 MP",
      spells: allSpells,
      minMs: 4200,
      maxMs: 6400,
    },
    {
      id: "hyperscale-rumbling",
      tier: "ULTIMATE · 2/2",
      en: "Hyperscale Rumbling",
      zh: "地鳴・超大規模踏境",
      aws: "AWS Hyperscale Compute · 87 MP",
      spells: allSpells,
      minMs: 4400,
      maxMs: 6600,
    },
  ];

  if (!filterIds.length) return roster;
  const wanted = new Set(filterIds);
  const filtered = roster.filter(item => wanted.has(item.id));
  if (!filtered.length) {
    throw new Error(`No Cloud Arts matched --filter ${filterIds.join(",")}. Available IDs: ${roster.map(r => r.id).join(", ")}`);
  }
  return filtered;
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/game-v2.html" : urlPath;
    const safeRel = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
    let full = path.join(WEB_DIR, safeRel);
    if (!full.startsWith(WEB_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      full = path.join(FALLBACK_DIR, safeRel);
    }
    if ((!full.startsWith(FALLBACK_DIR) && !full.startsWith(WEB_DIR)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const { chromium } = loadPlaywright(opts.playwright);
  const chromePath = detectChrome(opts.chrome);
  const hasGst = hasBinary("gst-launch-1.0");
  const pulseMonitor = opts.audio ? detectPulseMonitor(opts.pulseMonitor) : null;
  const recordAudio = Boolean(opts.audio && hasGst && pulseMonitor);

  if (opts.audio && !recordAudio) {
    console.warn("Warning: gst-launch-1.0 or PipeWire/PulseAudio monitor not found — recording video without audio.");
  }

  const roster = buildCaptureRoster(opts.filter);
  const openingDataUri = opts.opening && fs.existsSync(opts.opening)
    ? `data:${MIME[path.extname(opts.opening).toLowerCase()] || "image/png"};base64,${fs.readFileSync(opts.opening).toString("base64")}`
    : "";

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aws-warrior-capture-"));
  const vidDir = path.join(tmpDir, "video");
  const audioWebm = path.join(tmpDir, "audio.webm");
  fs.mkdirSync(vidDir, { recursive: true });
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });

  let server = null;
  let browser = null;
  let context = null;
  let audioProc = null;

  try {
    server = await startStaticServer();
    const baseUrl = `http://127.0.0.1:${server.address().port}/game-v2.html?solo=1`;
    console.log(`Serving local V2 game at ${baseUrl}`);
    console.log(`Arts to capture: ${roster.length} | Audio: ${recordAudio ? pulseMonitor : "off"} | TTS: ${opts.tts ? "on" : "off"}`);

    const launchArgs = [
      "--window-size=1280,720",
      "--autoplay-policy=no-user-gesture-required",
      "--no-sandbox",
      "--ignore-gpu-blocklist",
    ];
    if (opts.tts) launchArgs.push("--enable-speech-dispatcher");

    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: false,
      args: launchArgs,
    });

    context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: vidDir, size: { width: 1280, height: 720 } },
    });

    const page = await context.newPage();
    const tRecordStart = Date.now();

    if (recordAudio) {
      audioProc = spawn("gst-launch-1.0", [
        "-e",
        "pulsesrc", `device=${pulseMonitor}`,
        "!", "audioconvert", "!", "audioresample", "!", "audio/x-raw,rate=48000,channels=2",
        "!", "opusenc", "bitrate=96000",
        "!", "webmmux", "!", "filesink", `location=${audioWebm}`,
      ], { stdio: ["ignore", "pipe", "pipe"] });
    }

    await page.addInitScript(({ hero, color, opening, subtitle }) => {
      localStorage.setItem("aws_warrior_character_v2", JSON.stringify({ name: "AWSWarrior", heroId: hero, colorId: color }));
      localStorage.setItem("aws_warrior_hero_v2", hero);
      window.__openingDataUri = opening;
      const mountOpeningCard = () => {
        if (document.getElementById("opening-card-overlay") || !document.body) return;
        const ov = document.createElement("div");
        ov.id = "opening-card-overlay";
        if (opening) {
          ov.style.cssText = `position:fixed;inset:0;z-index:99999;background:#07131a url("${opening}") center/cover no-repeat;transition:opacity 0.35s ease;`;
        } else {
          ov.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(ellipse at 50% 45%, #0f2430, #071019);color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans TC',sans-serif;text-align:center;transition:opacity 0.35s ease;";
          ov.innerHTML = `
            <div style="font-size:15px;font-weight:800;letter-spacing:0.28em;color:#ff9900;text-transform:uppercase;">THE LEGEND OF AWS WARRIOR · V2</div>
            <div style="font-size:52px;font-weight:900;letter-spacing:0.05em;color:#fff6dc;text-shadow:0 4px 28px rgba(255,153,0,0.45);">AWS × 動漫 雲術絕招全覽</div>
            <div style="font-size:24px;font-weight:700;color:#7dd3fc;">${subtitle}</div>
            <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap;justify-content:center;">
              <span style="padding:6px 14px;border-radius:999px;border:1px solid rgba(255,153,0,0.5);background:rgba(15,36,48,0.9);font-size:13px;font-weight:700;color:#ffe8b6;">5 Base Arts</span>
              <span style="padding:6px 14px;border-radius:999px;border:1px solid rgba(125,211,252,0.5);background:rgba(15,36,48,0.9);font-size:13px;font-weight:700;color:#bae6fd;">22 Combo Arts (Tier 1–3)</span>
              <span style="padding:6px 14px;border-radius:999px;border:1px solid rgba(244,63,94,0.55);background:rgba(15,36,48,0.9);font-size:13px;font-weight:700;color:#fecdd3;">2 Alternating Ultimates</span>
            </div>
          `;
        }
        document.body.appendChild(ov);
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", mountOpeningCard, { once: true });
      } else {
        mountOpeningCard();
      }
    }, {
      hero: opts.hero,
      color: opts.color,
      opening: openingDataUri,
      subtitle: opts.filter.length
        ? `${roster.length} Selected Cloud Art${roster.length === 1 ? "" : "s"} · Cinematic Showcase`
        : `All ${roster.length - 1} Cloud Arts (29 Casts) · Full Cinematic Showcase`,
    });

    await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForFunction(
      () => Boolean(window.__awsWarriorGame?.ready && window.__awsWarriorGame?.player && window.__awsWarriorGame?.magicEffects),
      null,
      { timeout: 60000 },
    );

    // Close any open dialogs instantaneously (avoid Playwright click timeout on hidden buttons)
    // and wait for the loading screen overlay to clear cleanly.
    await page.evaluate(() => {
      document.querySelectorAll("dialog[open]").forEach(d => d.close?.());
    });
    await page.waitForFunction(() => {
      const loading = document.querySelector(".loading, #loading");
      return !loading || loading.hidden || getComputedStyle(loading).display === "none" || getComputedStyle(loading).opacity === "0";
    }, null, { timeout: 15000 }).catch(() => {});

    // Enable Infinitive Magic Mode + unlock Web Audio + wait for TTS voices BEFORE starting the showcase
    const ttsInfo = await page.evaluate(async () => {
      document.querySelectorAll("dialog[open]").forEach(d => d.close?.());
      const g = window.__awsWarriorGame;
      g.setInfinitiveMagic?.(true);
      g.sound?.unlock?.();
      if (g.sound) {
        g.sound.muted = false;
        g.sound.setVolume?.(0.7);
      }
      await new Promise(resolve => {
        if (window.speechSynthesis?.getVoices?.().length) return resolve();
        window.speechSynthesis?.addEventListener?.("voiceschanged", resolve, { once: true });
        setTimeout(resolve, 2000);
      });
      window.__ttsStats = { started: 0, ended: 0, errors: [] };
      const origSpeak = window.speechSynthesis?.speak?.bind(window.speechSynthesis);
      if (origSpeak) {
        window.speechSynthesis.speak = u => {
          u.addEventListener?.("start", () => { window.__ttsStats.started++; });
          u.addEventListener?.("end", () => { window.__ttsStats.ended++; });
          u.addEventListener?.("error", e => { window.__ttsStats.errors.push(e.error); });
          return origSpeak(u);
        };
      }
      const yue = g.sound?.cantoneseVoices?.() || [];
      return {
        totalVoices: window.speechSynthesis?.getVoices?.().length || 0,
        yueVoices: yue.length,
        firstYue: yue[0]?.name || null,
      };
    });
    console.log("TTS READY:", JSON.stringify(ttsInfo));

    // Hold the Opening Title Card for at least 2.2s total from recording start (game loaded invisibly behind it!)
    const openingElapsedMs = Date.now() - tRecordStart;
    if (openingElapsedMs < 2200) {
      await page.waitForTimeout(2200 - openingElapsedMs);
    }
    await page.evaluate(() => {
      const ov = document.getElementById("opening-card-overlay");
      if (ov) { ov.style.opacity = "0"; setTimeout(() => ov.remove(), 350); }
    });
    await page.waitForTimeout(400);

    // Record every Cloud Art cleanly one-by-one
    for (let i = 0; i < roster.length; i++) {
      const art = roster[i];
      const tStart = Date.now();

      await page.evaluate(a => {
        const g = window.__awsWarriorGame;
        window.speechSynthesis?.cancel?.();
        g.magicEffects?.clear?.();
        if (g.magic) {
          g.magic.combos = [];
          g.magic.clones = [];
          g.magic.fields = [];
          g.magic.releases = [];
          g.magic.bolts = [];
          g.magic.anchor = null;
          g.magic.cooldown = 0;
        }
        const title = document.getElementById("cloud-art-title");
        if (title) {
          title.getAnimations?.().forEach(an => an.cancel());
          title.classList.remove("is-visible");
        }
        let card = document.getElementById("chapter-card");
        if (!card) {
          card = document.createElement("div");
          card.id = "chapter-card";
          card.style.cssText = "position:fixed;inset:0;z-index:9998;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(7,16,25,0.92);color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans TC',sans-serif;text-align:center;transition:opacity 0.2s ease;";
          document.body.appendChild(card);
        }
        card.style.opacity = "1";
        card.innerHTML = `
          <div style="font-size:14px;font-weight:800;letter-spacing:0.24em;color:#ff9900;text-transform:uppercase;">${a.tier}</div>
          <div style="font-size:44px;font-weight:900;letter-spacing:0.06em;color:#fff6dc;">${a.zh}</div>
          <div style="font-size:22px;font-weight:700;color:#7dd3fc;">${a.en}</div>
          <div style="margin-top:6px;padding:6px 16px;border-radius:999px;border:1px solid rgba(255,211,129,0.45);background:rgba(15,36,48,0.85);font-size:14px;font-weight:700;color:#ffe8b6;">${a.aws}</div>
        `;
      }, art);
      await page.waitForTimeout(900);

      const ok = await page.evaluate(async a => {
        const card = document.getElementById("chapter-card");
        if (card) card.style.opacity = "0";
        const g = window.__awsWarriorGame;
        if (a.id === "global-deployment") g._nextUltimateRumbling = false;
        else if (a.id === "hyperscale-rumbling") g._nextUltimateRumbling = true;
        g.selectedSpells = [...a.spells];
        g.spell = a.spells[0];
        document.querySelectorAll("#spell-bar button[data-spell]").forEach(btn => {
          btn.setAttribute("aria-pressed", String(a.spells.includes(btn.dataset.spell)));
        });
        g.updateMagicUI?.();
        return Boolean(await g.castMagic());
      }, art);

      await page.waitForTimeout(art.minMs);
      const remainMs = Math.max(200, art.maxMs - art.minMs);
      await page.waitForFunction(() => {
        const g = window.__awsWarriorGame;
        const activeCount = (g?.magicEffects?.active?.length || 0) + (g?.magicEffects?.procVfx?.length || 0);
        const speaking = Boolean(window.speechSynthesis?.speaking);
        return activeCount === 0 && !speaking;
      }, null, { timeout: remainMs }).catch(() => {});

      const elapsed = ((Date.now() - tStart) / 1000).toFixed(1);
      console.log(`[${i + 1}/${roster.length}] ${art.id} (${art.tier}): ok=${ok} elapsed=${elapsed}s`);
    }

    const finalTts = await page.evaluate(() => {
      document.getElementById("chapter-card")?.remove();
      return window.__ttsStats || null;
    });
    console.log("TTS STATS:", JSON.stringify(finalTts));
    await page.waitForTimeout(600);

    if (audioProc) {
      const audioDone = new Promise(resolve => audioProc.on("close", resolve));
      audioProc.kill("SIGINT");
      await audioDone;
      audioProc = null;
    }

    await context.close();
    context = null;
    await browser.close();
    browser = null;
    server.close();
    server = null;

    const vids = fs.readdirSync(vidDir).filter(f => f.endsWith(".webm"));
    if (!vids.length) throw new Error("No Playwright video was recorded.");
    const rawVideoPath = path.join(vidDir, vids[0]);

    if (recordAudio && fs.existsSync(audioWebm)) {
      console.log("Muxing video + stereo audio...");
      execFileSync("gst-launch-1.0", [
        "-e",
        "webmmux", "name=mux", "!", "filesink", `location=${opts.out}`,
        "filesrc", `location=${rawVideoPath}`, "!", "matroskademux", "name=dv",
        "dv.video_0", "!", "queue", "!", "mux.video_0",
        "filesrc", `location=${audioWebm}`, "!", "matroskademux", "name=da",
        "da.audio_0", "!", "queue", "!", "mux.audio_0",
      ], { stdio: "inherit" });
    } else {
      fs.copyFileSync(rawVideoPath, opts.out);
    }

    const mb = (fs.statSync(opts.out).size / 1048576).toFixed(2);
    console.log(`SAVED SHOWCASE: ${opts.out} (${mb} MB)`);
  } finally {
    if (audioProc) {
      try { audioProc.kill("SIGINT"); } catch { /* ignore */ }
    }
    if (context) {
      try { await context.close(); } catch { /* ignore */ }
    }
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
    }
    if (server) {
      try { server.close(); } catch { /* ignore */ }
    }
    if (!opts.keepTemp) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } else {
      console.log(`Kept temp files at ${tmpDir}`);
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
