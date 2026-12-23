import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMMA4_MODEL,
  GEMMA4_MODEL_URL,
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
