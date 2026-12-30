/**
 * Headless Chrome E2E + Visual Verification Suite for:
 * 1. First map (village) has ZERO flying monsters.
 * 2. Maps 2–7 (mountains, desert, dungeon, citadel, foundry, archipelago) spawn high-altitude flying monsters (>= 9.5u) with ground shadow rings.
 * 3. 3D angled magic shoots UPWARD (tilted VFX + target-lock reticle) to easily kill flying monsters (beam, lightning, sky-drop meteor) and causes death plummet.
 * 4. Climbing to a 38u mountain peak and shooting DOWNWARD tilts beams down, kills valley monsters 38u below, and leaves the mountain under feet intact.
 *
 * Zero external AWS calls ($0). Uses Playwright + system Google Chrome + SwiftShader WebGL.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = resolve(new URL("../..", import.meta.url).pathname);
const webGameRoot = resolve(repoRoot, "web-game");
const SCREENSHOT_DIR = "/home/developer/.gemini/antigravity-cli/brain/1101d4cd-5458-46e4-afd4-641bac9963e9/scratch/angled-magic-e2e";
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

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitForCondition(page, fn, arg = undefined, { timeoutMs = 45000, intervalMs = 150, label = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastVal = null;
  while (Date.now() < deadline) {
    try {
      lastVal = await page.evaluate(fn, arg);
      if (lastVal) return lastVal;
    } catch {}
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for: ${label} (lastVal=${JSON.stringify(lastVal)})`);
}

function startStaticServer() {
  return new Promise((resolveServer, rejectServer) => {
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, "http://127.0.0.1");
        let pathname = decodeURIComponent(url.pathname);
        if (pathname.startsWith("/Prod/")) {
          const endpoint = pathname.slice("/Prod/".length);
          const sendJson = body => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(body));
          };
          if (endpoint === "grader-options") {
            return sendJson({ backends: [{ id: "python", label: "Python", wsPath: "/ws", sources: [{ id: "sample", label: "Sample", order: 5 }] }], defaultBackend: "python", defaultSource: "sample" });
          }
          if (endpoint === "awsaccount") return sendJson({ status: "valid", expiresInSeconds: 14400 });
          if (endpoint === "game/save") return sendJson({ revision: 1, state: { version: 1, passed: [] } });
          if (endpoint === "getpassedtest") return sendJson([]);
          if (endpoint === "getthelastfailedtest") return sendJson({});
          if (endpoint === "voice/wallet") return sendJson({ balance: 100, max: 100, revision: 0 });
          if (endpoint === "voice/completions") return sendJson({ services: [], activities: [], completed: 0, total: 0 });
          if (endpoint === "mp/status") return sendJson({ enabled: false, open: false, active: false });
          return sendJson({ ok: true });
        }
        if (pathname === "/" || pathname === "") pathname = "/game-v2.html";
        if (pathname === "/src/constant.js") {
          res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
          res.end(
            "export const baseUrl = new URL('/Prod/', window.location.origin).href;\n" +
            "export const wsUrl = `ws://${window.location.host}/ws`;\n" +
            "export const statefulGameId = 'sample';\n" +
            "export const examMode = false;\n" +
            "export const multiplayerEnabled = false;\n",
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
        const fullPath = resolve(webGameRoot, "." + pathname);
        if (!fullPath.startsWith(webGameRoot + sep) && fullPath !== webGameRoot) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        const st = await stat(fullPath).catch(() => null);
        if (!st || !st.isFile()) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        let data = await readFile(fullPath);
        if (pathname === "/v2/main.js") {
          data = Buffer.from(data.toString("utf8").replace(
            "const game = new Game();",
            "const game = new Game(); globalThis.__game = game;",
          ));
        }
        res.writeHead(200, {
          "Content-Type": MIME[extname(fullPath).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-store",
        });
        res.end(data);
      } catch (err) {
        res.writeHead(500);
        res.end(err.message);
      }
    });
    server.on("error", rejectServer);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolveServer({ server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function placeHero(page, x, y, z, yaw = 0) {
  await page.evaluate(({ x, y, z, yaw }) => {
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
    g.cameraYawOffset = 0;
  }, { x, y, z, yaw });
}

async function main() {
  const { chromium } = await loadPlaywright();
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined,
    args: [
      "--headless=new",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--disable-dev-shm-usage",
    ],
  });

  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on("pageerror", err => {
      console.error("[pageerror]", err.message);
      errors.push(`pageerror: ${err.message}`);
    });
    page.on("console", msg => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (!text.includes("favicon") && !text.includes("net::ERR_")) {
          console.error("[console.error]", text);
          errors.push(`console.error: ${text}`);
        }
      }
    });

    await page.addInitScript(() => {
      localStorage.setItem("aws_warrior_character_v2", JSON.stringify({ name: "AngledQA", hero: "shiba", color: "original" }));
      localStorage.setItem("aws-warrior:v2:intro-seen", "1");
    });

    console.log("1. Loading game-v2.html?solo=1 in headless Chrome...");
    await page.goto(`${baseUrl}/game-v2.html?solo=1`, { waitUntil: "domcontentloaded", timeout: 45000 });

    await waitForCondition(page, () => {
      const g = globalThis.__game;
      return document.body?.dataset?.ready === "true" &&
        Boolean(g?.player && g?.world && g?.magic && g?.enemies?.length > 0 && g.mapActorsReady?.());
    }, undefined, { timeoutMs: 60000, label: "game boot & village actors ready" });

    // Enable Infinitive Magic Mode for clean E2E spell testing + dismiss any sign-in dialog
    await page.evaluate(() => {
      const g = globalThis.__game;
      g.infinitiveMagic = true;
      document.getElementById("key-dialog")?.close?.();
      document.getElementById("hero-dialog")?.close?.();
    });

    // TEST 1: First map (village) has ZERO flying monsters
    console.log("2. Verifying Map 1 (village) has ZERO flying monsters...");
    const villageAudit = await page.evaluate(() => {
      const g = globalThis.__game;
      const active = g.enemies.filter(a => a._active !== false && a.GetComponent("NPCController")._target?.visible);
      return {
        mapId: g.map.id,
        totalActive: active.length,
        flyers: active.filter(a => a.GetComponent("NPCController")._isFlyingMonster?.()).map(a => ({
          kind: a.GetComponent("NPCController").kind,
          y: a._position.y,
        })),
        visibleFlyShadows: active.filter(a => a.GetComponent("NPCController")._flyShadow?.visible).length,
        maxY: Math.max(...active.map(a => a._position.y || 0)),
      };
    });
    console.log("   Village audit:", JSON.stringify(villageAudit));
    assert.equal(villageAudit.mapId, "village");
    assert.ok(villageAudit.totalActive >= 15, "village should have active monsters");
    assert.equal(villageAudit.flyers.length, 0, "Map 1 (village) must have ZERO flying monsters");
    assert.equal(villageAudit.visibleFlyShadows, 0, "Map 1 (village) must have ZERO flying shadows");
    assert.ok(villageAudit.maxY < 6, `Village monsters stay grounded (maxY=${villageAudit.maxY})`);

    // TEST 2: Check all 6 expedition realms (maps 2–7) spawn high-altitude flying monsters
    console.log("3. Checking Maps 2–7 spawn high-altitude flying monsters...");
    for (const realmId of ["desert", "dungeon", "citadel", "foundry", "archipelago", "mountains"]) {
      await page.evaluate(async id => {
        await globalThis.__game.switchMap(id);
      }, realmId);
      await waitForCondition(page, id => {
        const g = globalThis.__game;
        return g?.map?.id === id && !g.traveling && g.mapActorsReady?.();
      }, realmId, { timeoutMs: 45000, label: `switchMap(${realmId})` });
      await sleep(350);

      const realmAudit = await page.evaluate(() => {
        const g = globalThis.__game;
        const active = g.enemies.filter(a => a._active !== false && a.GetComponent("NPCController")._target?.visible);
        const flyers = active.filter(a => a.GetComponent("NPCController")._isFlyingMonster?.()).map(a => {
          const npc = a.GetComponent("NPCController");
          return {
            kind: npc.kind,
            y: Number((a._position.y || 0).toFixed(2)),
            alt: npc._getFlyingAltitude(),
            hasShadow: Boolean(npc._flyShadow?.visible),
          };
        });
        return { mapId: g.map.id, totalActive: active.length, flyers };
      });
      console.log(`   Realm ${realmId}:`, JSON.stringify(realmAudit));
      assert.ok(realmAudit.flyers.length >= 2, `${realmId} must have at least 2 flying monsters`);
      for (const f of realmAudit.flyers) {
        assert.ok(f.y >= 9.0, `${realmId} flying ${f.kind} must fly >= 9u aloft (got y=${f.y})`);
        assert.equal(f.hasShadow, true, `${realmId} flying ${f.kind} must display ground shadow ring`);
      }
    }

    // We are now on "mountains" (Frostpeak Highlands) with 2 live flying YellowDragons!
    // TEST 3: Explicit Target Lock (Click monster on canvas, Tab switch, Q toggle, Esc clear) + UPWARD 3D angled laser
    console.log("4. Testing Click-to-Target, Tab cycle, Q toggle, Esc clear & UPWARD 3D angled laser...");
    const setupUpward = await page.evaluate(() => {
      const g = globalThis.__game;
      const flyer = g.enemies.find(a =>
        a._active !== false &&
        a.GetComponent("NPCController")._isFlyingMonster?.() &&
        a.GetComponent("HealthComponent").IsAlive()
      );
      if (!flyer) return null;
      const npc = flyer.GetComponent("NPCController");
      npc.posY = 12;
      npc.groundY = 0;
      npc._position.set(0, 12, 80);
      flyer.SetPosition(npc._position);
      npc._target.position.set(0, 12, 80);
      npc._syncFlyShadow(0, 0, 80, true);
      const hp = flyer.GetComponent("HealthComponent");
      hp._health = hp._maxHealth;
      g.clearLockedTarget();
      return { name: flyer.Name, kind: npc.kind, hp: hp._health, y: flyer._position.y };
    });
    assert.ok(setupUpward, "found live flying wyvern on mountains");
    await placeHero(page, 0, 0, 56, 0);
    await page.evaluate(() => {
      const g = globalThis.__game;
      g.cameraYaw = 0;
      g.cameraPitch = 0.45;
      g.camera.position.set(8, 8, 36);
    });
    await sleep(350);

    // Verify unlocked default does NOT randomly lock onto the wyvern!
    const unlockedCheck = await page.evaluate(() => {
      const g = globalThis.__game;
      const baseForward = new g.player._position.constructor(0, 0, 1).applyQuaternion(g.player._rotation);
      const aim = g._computeMagicAim(g.player._position, baseForward);
      return {
        lockedId: aim.lockedTarget?.id || null,
        hudHidden: document.getElementById("target-lock-hud")?.hidden,
        reticleVisible: Boolean(g._aimLockReticle?.visible),
      };
    });
    console.log("   Unlocked default check:", JSON.stringify(unlockedCheck));
    assert.equal(unlockedCheck.lockedId, null, "Must NOT randomly pick a target when unlocked");
    assert.equal(unlockedCheck.hudHidden, true, "Target Lock HUD stays hidden when unlocked");
    assert.equal(unlockedCheck.reticleVisible, false, "3D reticle stays hidden when unlocked");

    // Project flying wyvern to screen coordinates and LEFT-CLICK directly on it!
    const wyvernScreen = await page.evaluate(name => {
      const g = globalThis.__game;
      const actor = g.enemies.find(a => a.Name === name);
      const v = actor._position.clone();
      v.y += 2.1;
      g.camera.updateMatrixWorld();
      v.project(g.camera);
      const rect = g.renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + (v.x + 1) * rect.width / 2,
        y: rect.top + (1 - v.y) * rect.height / 2,
      };
    }, setupUpward.name);
    await page.mouse.click(wyvernScreen.x, wyvernScreen.y);
    await sleep(250);

    const clickLockCheck = await page.evaluate(() => {
      const g = globalThis.__game;
      const hud = document.getElementById("target-lock-hud");
      return {
        lockedTargetId: g.lockedTargetId,
        hudHidden: hud?.hidden,
        hudName: document.getElementById("target-lock-name")?.textContent,
        hudMeta: document.getElementById("target-lock-meta")?.textContent,
        reticleVisible: Boolean(g._aimLockReticle?.visible),
      };
    });
    console.log("   After clicking flying wyvern:", JSON.stringify(clickLockCheck));
    assert.equal(clickLockCheck.lockedTargetId, setupUpward.name, "Left-clicking flying wyvern locks onto it");
    assert.equal(clickLockCheck.hudHidden, false, "Target Lock HUD displays locked flying wyvern");
    assert.match(clickLockCheck.hudMeta || "", /FLYING/, "HUD labels flying target clearly");
    assert.equal(clickLockCheck.reticleVisible, true, "3D diamond reticle appears on locked wyvern");

    // Test Tab switches target, Shift+Tab switches back, Q unlocks, Q re-locks, Esc clears!
    await page.keyboard.press("Tab");
    await sleep(120);
    const afterTabId = await page.evaluate(() => globalThis.__game.lockedTargetId);
    console.log(`   After Tab: ${clickLockCheck.lockedTargetId} -> ${afterTabId}`);
    assert.ok(afterTabId && afterTabId !== setupUpward.name, "Tab switches to a different enemy");

    await page.keyboard.press("Shift+Tab");
    await sleep(120);
    const afterShiftTabId = await page.evaluate(() => globalThis.__game.lockedTargetId);
    assert.equal(afterShiftTabId, setupUpward.name, "Shift+Tab switches right back to previous target");

    await page.keyboard.press("KeyQ");
    await sleep(120);
    assert.equal(await page.evaluate(() => globalThis.__game.lockedTargetId), null, "Q unlocks active target");

    await page.keyboard.press("KeyQ");
    await sleep(120);
    const afterQLock = await page.evaluate(() => globalThis.__game.lockedTargetId);
    assert.ok(afterQLock, "Q locks onto nearest forward enemy");

    await page.keyboard.press("Escape");
    await sleep(120);
    assert.equal(await page.evaluate(() => globalThis.__game.lockedTargetId), null, "Esc clears target lock");

    // Re-click the flying wyvern to lock it cleanly for the upward laser test!
    await page.mouse.click(wyvernScreen.x, wyvernScreen.y);
    await sleep(200);
    const lockCheck = await page.evaluate(() => {
      const g = globalThis.__game;
      const baseForward = new g.player._position.constructor(0, 0, 1).applyQuaternion(g.player._rotation);
      const aim = g._computeMagicAim(g.player._position, baseForward);
      return {
        lockedId: aim.lockedTarget?.id || null,
        lockedFlying: Boolean(aim.lockedTarget?.flying),
        aimY: Number(aim.y.toFixed(3)),
        pitch: Number(aim.pitch.toFixed(3)),
        reticleVisible: Boolean(g._aimLockReticle?.visible),
      };
    });
    console.log("   Upward lock check:", JSON.stringify(lockCheck));
    assert.equal(lockCheck.lockedId, setupUpward.name, "Locked onto clicked flying wyvern");
    assert.equal(lockCheck.lockedFlying, true);
    assert.ok(lockCheck.aimY > 0.35, `aim pitches UP toward locked flying wyvern (aimY=${lockCheck.aimY})`);
    assert.equal(lockCheck.reticleVisible, true, "3D target-lock reticle displays on locked flying wyvern");

    // Select Direct Connect Laser (frost + storm + shockwave) and cast!
    await page.evaluate(async () => {
      const g = globalThis.__game;
      g.selectedSpells = ["frost", "storm", "shockwave"];
      await g.castMagic();
    });
    await sleep(400);

    // Screenshot mid-beam + inspect tilted VFX rotation
    await page.screenshot({ path: join(SCREENSHOT_DIR, "01_upward_laser_vs_flying_wyvern.png") });
    const laserVfxState = await page.evaluate(() => {
      const g = globalThis.__game;
      const fx = g.magicEffects.procVfx.find(f => f.kind === "direct-connect-laser");
      return fx ? {
        kind: fx.kind,
        rotOrder: fx.group.rotation.order,
        rotX: Number(fx.group.rotation.x.toFixed(3)),
        rotY: Number(fx.group.rotation.y.toFixed(3)),
      } : null;
    });
    console.log("   Upward laser VFX state:", JSON.stringify(laserVfxState));
    assert.ok(laserVfxState, "Direct Connect Laser VFX spawned");
    assert.equal(laserVfxState.rotOrder, "YXZ");
    assert.ok(laserVfxState.rotX < -0.3, `Laser visually tilts UPWARD (rotX=${laserVfxState.rotX})`);

    // Wait for laser pulses to kill wyvern and watch death plummet
    await sleep(1800);
    const afterUpward = await page.evaluate(name => {
      const g = globalThis.__game;
      const actor = g.enemies.find(a => a.Name === name);
      const hp = actor.GetComponent("HealthComponent");
      const npc = actor.GetComponent("NPCController");
      return {
        hp: hp._health,
        alive: hp.IsAlive(),
        meshY: Number((npc._target?.position?.y || 0).toFixed(2)),
        shadowVisible: Boolean(npc._flyShadow?.visible),
      };
    }, setupUpward.name);
    console.log("   After upward laser:", JSON.stringify(afterUpward));
    assert.equal(afterUpward.alive, false, "Upward 3D angled Direct Connect Laser killed the flying wyvern");
    assert.equal(afterUpward.shadowVisible, false, "Ground shadow ring hides once flying wyvern dies");
    assert.ok(afterUpward.meshY < 5.0, `Dead flying wyvern plummeted toward ground (meshY=${afterUpward.meshY})`);

    // TEST 4: Event-Driven Lambda (lightning) + Bedrock Titan Meteor easily hit & kill second flying wyvern
    console.log("5. Testing Event-Driven Lambda (lightning) & Bedrock Titan Meteor against 2nd flying wyvern...");
    const flyer2 = await page.evaluate(() => {
      const g = globalThis.__game;
      const actor = g.enemies.find(a =>
        a._active !== false &&
        a.GetComponent("NPCController")._isFlyingMonster?.() &&
        a.GetComponent("HealthComponent").IsAlive()
      );
      if (!actor) return null;
      const npc = actor.GetComponent("NPCController");
      npc.posY = 13;
      npc.groundY = 0;
      npc._position.set(0, 13, 76);
      actor.SetPosition(npc._position);
      npc._target.position.set(0, 13, 76);
      const hp = actor.GetComponent("HealthComponent");
      hp._maxHealth = 1200;
      hp._health = 1200;
      return { name: actor.Name, hp: hp._health };
    });
    assert.ok(flyer2, "found second live flying wyvern");
    await placeHero(page, 0, 0, 56, 0);
    await sleep(200);
    await page.evaluate(async () => {
      const g = globalThis.__game;
      g.selectedSpells = ["lightning"];
      await g.castMagic();
    });
    await sleep(300);
    const afterLightning = await page.evaluate(name => {
      const actor = globalThis.__game.enemies.find(a => a.Name === name);
      return actor.GetComponent("HealthComponent")._health;
    }, flyer2.name);
    console.log(`   After lightning on y=13 wyvern: HP ${flyer2.hp} -> ${afterLightning}`);
    assert.ok(afterLightning < flyer2.hp, "Lightning strikes flying wyvern at y=13");

    await page.evaluate(async () => {
      const g = globalThis.__game;
      g.selectedSpells = ["lightning", "storm", "shockwave"]; // Bedrock Titan Meteor
      await g.castMagic();
    });
    await sleep(1700);
    const afterMeteor = await page.evaluate(name => {
      const actor = globalThis.__game.enemies.find(a => a.Name === name);
      return actor.GetComponent("HealthComponent")._health;
    }, flyer2.name);
    console.log(`   After Titan Meteor on y=13 wyvern: HP ${afterLightning} -> ${afterMeteor}`);
    assert.ok(afterMeteor < afterLightning, "Bedrock Titan Meteor damages/kills flying wyvern at y=13");

    // TEST 5: Climb to 38u Frostpeak Crown Peak (100, 38, -85) and shoot DOWNWARD at valley monster
    console.log("6. Testing DOWNWARD 3D Aurora Excalibur from 38u mountain peak at valley monster...");
    const valleySetup = await page.evaluate(() => {
      const g = globalThis.__game;
      const groundMob = g.enemies.find(a =>
        a._active !== false &&
        !a.GetComponent("NPCController")._isFlyingMonster?.() &&
        a.GetComponent("HealthComponent").IsAlive()
      );
      if (!groundMob) return null;
      const npc = groundMob.GetComponent("NPCController");
      npc.posY = 0;
      npc.groundY = 0;
      npc._position.set(100, 0, -40);
      groundMob.SetPosition(npc._position);
      npc._target.position.set(100, 0, -40);
      const hp = groundMob.GetComponent("HealthComponent");
      hp._health = hp._maxHealth;
      return { name: groundMob.Name, kind: npc.kind, hp: hp._health };
    });
    assert.ok(valleySetup, "found live ground monster for valley target");
    await placeHero(page, 100, 38, -85, 0); // On Frostpeak Crown Peak (y=38), facing +Z toward valley mob at (100, 0, -40)
    await page.evaluate(name => globalThis.__game.setLockedTarget(name), valleySetup.name);
    await sleep(300);

    const downLock = await page.evaluate(() => {
      const g = globalThis.__game;
      const baseForward = new g.player._position.constructor(0, 0, 1).applyQuaternion(g.player._rotation);
      const aim = g._computeMagicAim(g.player._position, baseForward);
      return {
        lockedId: aim.lockedTarget?.id || null,
        aimY: Number(aim.y.toFixed(3)),
        pitch: Number(aim.pitch.toFixed(3)),
      };
    });
    console.log("   Downward peak lock:", JSON.stringify(downLock));
    assert.equal(downLock.lockedId, valleySetup.name, "Peak caster auto-locks onto valley monster 38u below");
    assert.ok(downLock.aimY < -0.5, `Peak aim pitches DOWNWARD (aimY=${downLock.aimY})`);

    await page.evaluate(async () => {
      const g = globalThis.__game;
      g.selectedSpells = ["lightning", "fireball", "frost", "storm"]; // Aurora Excalibur
      await g.castMagic();
    });
    await sleep(1000);
    await page.screenshot({ path: join(SCREENSHOT_DIR, "02_downward_excalibur_from_peak.png") });

    const excaliburState = await page.evaluate(() => {
      const g = globalThis.__game;
      const fx = g.magicEffects.active.find(e => e.kind === "aurora-excalibur");
      return fx ? {
        y: Number(fx.object.position.y.toFixed(2)),
        rotOrder: fx.object.rotation.order,
        rotX: Number(fx.object.rotation.x.toFixed(3)),
      } : null;
    });
    console.log("   Downward Excalibur VFX:", JSON.stringify(excaliburState));
    assert.ok(excaliburState, "Aurora Excalibur VFX active");
    assert.ok(excaliburState.y >= 35, `Angled downward Excalibur originates on peak (y=${excaliburState.y})`);
    assert.equal(excaliburState.rotOrder, "YXZ");
    assert.ok(excaliburState.rotX > 0.45, `Aurora Excalibur visually tilts DOWNWARD (rotX=${excaliburState.rotX})`);

    await sleep(1500);
    const afterDownward = await page.evaluate(name => {
      const g = globalThis.__game;
      const mob = g.enemies.find(a => a.Name === name);
      const peakObs = g.map.obstacles.find(o => o.x === 100 && o.z === -85);
      return {
        valleyMobAlive: mob.GetComponent("HealthComponent").IsAlive(),
        valleyMobHp: mob.GetComponent("HealthComponent")._health,
        mountainDestroyed: Boolean(peakObs?.destroyed),
        playerY: Number((g.player._position.y || 0).toFixed(2)),
      };
    }, valleySetup.name);
    console.log("   After downward Excalibur:", JSON.stringify(afterDownward));
    assert.equal(afterDownward.valleyMobAlive, false, "Downward Excalibur from 38u peak killed valley monster at y=0");
    assert.equal(afterDownward.mountainDestroyed, false, "Mountain under player's feet remained 100% intact!");
    assert.ok(afterDownward.playerY >= 35, `Player remained standing on mountain peak (y=${afterDownward.playerY})`);

    assert.equal(errors.length, 0, `Expected zero browser errors, got: ${errors.join("; ")}`);
    console.log("\nALL LIVE CHROME E2E CHECKS PASSED WITH 0 ERRORS!");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch(err => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
