import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GEMMA4_MODEL,
  GEMMA4_MODEL_URL,
  LOCAL_AI_WORKER_VERSION,
  isMobileOrLowMemoryDevice,
  detectWebGpuSupport,
  createLocalAiManager,
} from '../v2/local-ai.js';

test('GEMMA4_MODEL constants and detectWebGpuSupport behave safely', () => {
  assert.equal(GEMMA4_MODEL.id, 'litert-community/gemma-4-E2B-it-litert-lm');
  assert.equal(GEMMA4_MODEL.bytes, 2008432640);
  assert.ok(GEMMA4_MODEL_URL.includes(GEMMA4_MODEL.revision));
  assert.equal(detectWebGpuSupport({}), false);
  assert.equal(detectWebGpuSupport(null), false);
  assert.equal(detectWebGpuSupport({ gpu: { requestAdapter: async () => ({}) } }), true);
});

test('createLocalAiManager falls back gracefully without WebGPU or missing @litert-lm/core', async () => {
  const states = [];
  const noGpu = createLocalAiManager({
    navigator: {},
    onStatus: s => states.push(s.status),
  });
  assert.equal(await noGpu.startBackgroundLoad(), false);
  assert.equal(noGpu.getStatus().status, 'unavailable');
  assert.deepEqual(states, ['checking', 'unavailable']);

  // Fallback reply when unavailable
  const npc = await noGpu.replyAsNpc({ fallbackReply: 'Welcome hero!' });
  assert.deepEqual(npc, { text: 'Welcome hero!', source: 'fallback' });

  // Missing optional @litert-lm/core package degrades to "unavailable" without crashing
  const missingPkg = createLocalAiManager({
    navigator: { gpu: { requestAdapter: async () => ({}) } },
  });
  assert.equal(await missingPkg.startBackgroundLoad(), false);
  assert.equal(missingPkg.getStatus().status, 'unavailable');
});

test('createLocalAiManager uses injected Gemma 4 engine for moderation JSON, timeout fallback, and NPC replies', async () => {
  const ai = createLocalAiManager({
    navigator: { gpu: { requestAdapter: async () => ({}) } },
    timeoutMs: 30,
    loadEngine: async report => {
      report(0.5);
      return {
        async generate(prompt, opts = {}) {
          if (prompt.includes('badword-trigger')) {
            return '{"safe":false,"category":"bullying","reason":"mean"}';
          }
          if (prompt.includes('timeout-trigger')) {
            await new Promise(r => setTimeout(r, 80));
            return '{"safe":false}';
          }
          if (opts.systemPrompt && opts.systemPrompt.includes('Elder of Cloudhaven')) {
            assert.match(opts.systemPrompt, /Cloudhaven Village/);
            assert.match(opts.systemPrompt, /name="Alice"/);
            assert.match(prompt, /Recent conversation:/);
            assert.match(prompt, /Welcome!/);
            return '<think>hmm</think>Use S3 for durable object storage!';
          }
          return '{"safe":true,"category":"none","reason":""}';
        },
        dispose() {},
      };
    },
  });

  const [r1, r2] = await Promise.all([ai.startBackgroundLoad(), ai.startBackgroundLoad()]);
  assert.equal(r1, true);
  assert.equal(r2, true);
  assert.equal(ai.getStatus().status, 'ready');

  // Client fast fallback catches URL immediately
  const urlCheck = await ai.moderateText('check https://evil.example');
  assert.equal(urlCheck.safe, false);
  assert.equal(urlCheck.source, 'fallback');

  // Gemma 4 moderation JSON parse
  const flagged = await ai.moderateText('badword-trigger');
  assert.deepEqual(flagged, { safe: false, category: 'bullying', reason: 'mean', source: 'gemma4' });

  // Timeout falls back safely
  const timedOut = await ai.moderateText('timeout-trigger');
  assert.equal(timedOut.safe, true);
  assert.equal(timedOut.source, 'fallback');

  // NPC reply passes persona, region, player info & history and strips thinking tags
  const reply = await ai.replyAsNpc({
    npcName: 'Village keeper',
    npcTitle: 'Elder of Cloudhaven',
    npcRegion: 'Cloudhaven Village',
    npcBackground: 'Keeps watch over stacks.',
    mapName: 'Cloudlands Village',
    playerInfo: { name: 'Alice', hero: 'shiba', hp: 90, maxHp: 100, mp: 20, xp: 50, signedIn: false },
    history: [{ role: 'npc', text: 'Welcome!' }],
    message: 'What is S3?',
    fallbackReply: 'Fallback',
  });
  assert.deepEqual(reply, { text: 'Use S3 for durable object storage!', source: 'gemma4' });

  ai.dispose();
  assert.equal(ai.getStatus().status, 'idle');
});

test('createLocalAiManager runs inference via Web Worker, forwards progress, passes coalesceKey, and terminates on dispose', async () => {
  const createdUrls = [];
  const posted = [];
  let terminated = false;

  class MockWorker {
    constructor(url) {
      createdUrls.push(String(url));
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter(item => item !== fn));
    }
    emit(type, payload) {
      for (const fn of (this.listeners.get(type) || [])) fn(payload);
    }
    postMessage(msg) {
      posted.push(msg);
      if (msg.type === 'init') {
        queueMicrotask(() => {
          this.emit('message', { data: { type: 'progress', progress: 0.5, label: 'Downloading 900/1915 MB' } });
          this.emit('message', { data: { type: 'init-result', id: msg.id, ok: true } });
        });
      } else if (msg.type === 'generate') {
        queueMicrotask(() => {
          const text = msg.opts?.coalesceKey === 'voice-cast'
            ? '{"tool":"cast_cloud_art","spells":["lightning"]}'
            : '<think>plan</think>Guard the VPC perimeter!';
          this.emit('message', { data: { type: 'result', id: msg.id, ok: true, text } });
        });
      }
    }
    terminate() {
      terminated = true;
    }
  }

  const statuses = [];
  const ai = createLocalAiManager({
    navigator: { gpu: { requestAdapter: async () => ({}) } },
    WorkerCtor: MockWorker,
    onStatus: s => statuses.push({ ...s }),
  });

  assert.equal(await ai.startBackgroundLoad(), true);
  assert.equal(ai.getStatus().status, 'ready');
  assert.equal(createdUrls.length, 1);
  assert.ok(createdUrls[0].includes(`local-ai-worker.js?v=${LOCAL_AI_WORKER_VERSION}`));
  assert.ok(statuses.some(s => s.status === 'loading' && s.progress === 0.5 && s.reason.includes('900/1915')));

  const cmd = await ai.resolveMagicCommand('zap the monster', ['zap the monster'], 'en-US');
  assert.deepEqual(cmd, { tool: 'cast_cloud_art', spells: ['lightning'] });
  const vcPost = posted.find(m => m.type === 'generate' && m.opts?.coalesceKey === 'voice-cast');
  assert.ok(vcPost, 'Voice Cast calls must tag coalesceKey="voice-cast" for stale-request dropping');

  const npc = await ai.replyAsNpc({ npcName: 'Warden', message: 'Hi', fallbackReply: 'Fallback' });
  assert.deepEqual(npc, { text: 'Guard the VPC perimeter!', source: 'gemma4' });

  ai.dispose();
  assert.equal(terminated, true);
  assert.equal(ai.getStatus().status, 'idle');
});

test('local-ai-worker.js stays a classic worker (for importScripts) and uses valid LiteRT-LM sampler keys (k, p, temperature, seed)', () => {
  const src = readFileSync(new URL('../v2/local-ai-worker.js', import.meta.url), 'utf8');
  // Classic workers cannot have static top-level ES import/export syntax; they use dynamic import() so importScripts() stays defined for @litertjs/wasm-utils.
  assert.doesNotMatch(src, /^\s*(?:import\s+[^(\n]|export\s+)/m);
  // Regression guard against LiteRT-LM WASM Abort() when passing topK/topP instead of k/p/temperature/seed.
  assert.doesNotMatch(src, /\b(?:topK|topP)\s*:/);
  assert.match(src, /\bk:\s*40\b/);
  assert.match(src, /\bp:\s*0\.92\b/);
  assert.match(src, /\bseed:/);
  // Regression guard: inside Web Workers document.currentScript is undefined, so self.Module.locateFile
  // must resolve litertlm_wasm_internal.wasm against jsDelivr's /wasm/ directory (avoiding origin 404).
  assert.match(src, /self\.Module\s*=\s*\{[\s\S]*locateFile/);
  assert.match(src, /coalesceKey/);
});

test('createLocalAiManager skips 1.9GB Gemma 4 auto-load on iOS/iPadOS/Android to prevent Jetsam OOM crashes', async () => {
  const iosChrome = {
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
    gpu: { requestAdapter: async () => ({}) },
  };
  const ipadDesktop = {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    gpu: { requestAdapter: async () => ({}) },
  };
  assert.equal(isMobileOrLowMemoryDevice(iosChrome), true);
  assert.equal(isMobileOrLowMemoryDevice(ipadDesktop), true);
  assert.equal(isMobileOrLowMemoryDevice({ userAgent: 'Mozilla/5.0 Chrome/131', deviceMemory: 8 }), false);

  let workerSpawned = false;
  const ai = createLocalAiManager({
    navigator: iosChrome,
    WorkerCtor: class { constructor() { workerSpawned = true; } },
  });
  assert.equal(await ai.startBackgroundLoad(), false);
  assert.equal(ai.getStatus().status, 'unavailable');
  assert.equal(workerSpawned, false, 'must never spawn 1.9GB Gemma 4 worker on iOS Chrome');
});
