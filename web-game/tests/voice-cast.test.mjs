import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VALID_SPELLS,
  VALID_WEAPONS,
  parseMagicToolCall,
  matchVoiceCommand,
  createVoiceCastController,
} from '../v2/voice-cast.js';
import { createLocalAiManager } from '../v2/local-ai.js';

test('parseMagicToolCall strictly validates tools and rejects hallucinations', () => {
  assert.deepEqual([...VALID_SPELLS], ['lightning', 'fireball', 'frost', 'storm', 'shockwave']);
  assert.deepEqual([...VALID_WEAPONS], ['Sword', 'Axe', 'Unarmed']);

  assert.deepEqual(
    parseMagicToolCall('Sure! {"tool":"cast_cloud_art","spells":["lightning","lightning","bogus","frost"]}'),
    { tool: 'cast_cloud_art', spells: ['lightning', 'frost'] },
  );
  assert.equal(parseMagicToolCall('{"tool":"cast_cloud_art","spells":["meteor"]}'), null);
  assert.deepEqual(parseMagicToolCall('{"tool":"cast_anime_art","artId":"shield-rho-aegis"}'), {
    tool: 'cast_anime_art',
    artId: 'shield-rho-aegis',
  });
  assert.equal(parseMagicToolCall('{"tool":"cast_anime_art","artId":"bogus-art"}'), null);
  assert.deepEqual(parseMagicToolCall('{"tool":"switch_weapon","weapon":"axe"}'), {
    tool: 'switch_weapon',
    weapon: 'Axe',
  });
  assert.equal(parseMagicToolCall('{"tool":"switch_weapon","weapon":"laser"}'), null);
  assert.deepEqual(parseMagicToolCall('{"tool":"block"}'), { tool: 'block' });
  assert.deepEqual(parseMagicToolCall('{"tool":"dodge"}'), { tool: 'dodge' });
  assert.equal(parseMagicToolCall('{"tool":"none"}'), null);
  assert.equal(parseMagicToolCall('{"tool":"rm_rf"}'), null);
  assert.equal(parseMagicToolCall('not json'), null);
});

test('matchVoiceCommand supports English, Cantonese, Mandarin, multi-spell, combos, weapons, and actions', () => {
  // Base spells across languages
  assert.deepEqual(matchVoiceCommand('cast lambda now'), { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.deepEqual(matchVoiceCommand('雷切！'), { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.deepEqual(matchVoiceCommand('影分身'), { tool: 'cast_cloud_art', spells: ['fireball'] });
  assert.deepEqual(matchVoiceCommand('凍住佢'), { tool: 'cast_cloud_art', spells: ['frost'] });
  assert.deepEqual(matchVoiceCommand('開 VPC 結界'), { tool: 'cast_cloud_art', spells: ['storm'] });
  assert.deepEqual(matchVoiceCommand('快啲補血'), { tool: 'cast_cloud_art', spells: ['shockwave'] });

  // Multi-spell phrase
  assert.deepEqual(matchVoiceCommand('freeze with s3 and zap with lambda'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'frost'],
  });

  // Combos & ultimates
  assert.deepEqual(matchVoiceCommand('極光聖劍'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball', 'frost', 'storm'],
  });
  assert.deepEqual(matchVoiceCommand('trigger global deployment'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball', 'frost', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('基岩星隕'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('almighty push'), {
    tool: 'cast_cloud_art',
    spells: ['fireball', 'storm'],
  });

  // Weapons & actions
  assert.deepEqual(matchVoiceCommand('拔刀'), { tool: 'switch_weapon', weapon: 'Sword' });
  assert.deepEqual(matchVoiceCommand('switch to axe'), { tool: 'switch_weapon', weapon: 'Axe' });
  assert.deepEqual(matchVoiceCommand('用拳頭'), { tool: 'switch_weapon', weapon: 'Unarmed' });
  assert.deepEqual(matchVoiceCommand('格擋'), { tool: 'block' });
  assert.deepEqual(matchVoiceCommand('dodge roll'), { tool: 'dodge' });
  assert.equal(matchVoiceCommand('what time is it'), null);

  // Cantonese/Mandarin ASR homophones, spaced acronyms, and natural combat words
  assert.deepEqual(matchVoiceCommand('雷七'), { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.deepEqual(matchVoiceCommand('地名'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball', 'frost', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('開大招'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball', 'frost', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('千人'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball'],
  });
  assert.deepEqual(matchVoiceCommand('神頓'), {
    tool: 'cast_anime_art',
    artId: 'shield-rho-aegis',
  });
  assert.deepEqual(matchVoiceCommand('開盾'), { tool: 'cast_cloud_art', spells: ['storm'] });
  assert.deepEqual(matchVoiceCommand('加血'), { tool: 'cast_cloud_art', spells: ['shockwave'] });
  assert.deepEqual(matchVoiceCommand('隕石'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('虛式茈'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('須佐'), {
    tool: 'cast_cloud_art',
    spells: ['lightning', 'fireball', 'frost'],
  });
  assert.deepEqual(matchVoiceCommand('無量空處'), {
    tool: 'cast_cloud_art',
    spells: ['fireball', 'frost', 'storm', 'shockwave'],
  });
  assert.deepEqual(matchVoiceCommand('s 3'), { tool: 'cast_cloud_art', spells: ['frost'] });
  assert.deepEqual(matchVoiceCommand('v p c'), { tool: 'cast_cloud_art', spells: ['storm'] });
  assert.deepEqual(matchVoiceCommand('e c 2'), { tool: 'cast_cloud_art', spells: ['fireball'] });
  assert.deepEqual(matchVoiceCommand('k m s'), { tool: 'cast_anime_art', artId: 'kms-golden-chains' });

  // Phonetic / pronunciation-similarity matching (English sound-alikes & Cantonese/Mandarin near-homophones)
  assert.deepEqual(matchVoiceCommand('cast lamdba'), { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.deepEqual(matchVoiceCommand('forgate attack'), { tool: 'cast_cloud_art', spells: ['lightning', 'fireball'] });
  assert.deepEqual(matchVoiceCommand('arora blade'), { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'storm'] });
  assert.deepEqual(matchVoiceCommand('drop metior'), { tool: 'cast_cloud_art', spells: ['lightning', 'storm', 'shockwave'] });
  assert.deepEqual(matchVoiceCommand('glacer wall'), { tool: 'cast_anime_art', artId: 'glacier-deep-archive' });
  assert.deepEqual(matchVoiceCommand('excaliber'), { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'storm'] });
  assert.deepEqual(matchVoiceCommand('rumblin now'), { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'storm', 'shockwave'] });
  assert.deepEqual(matchVoiceCommand('aeges shield'), { tool: 'cast_anime_art', artId: 'shield-rho-aegis' });
  assert.deepEqual(matchVoiceCommand('藍打'), { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.deepEqual(matchVoiceCommand('來切'), { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.deepEqual(matchVoiceCommand('保血'), { tool: 'cast_cloud_art', spells: ['shockwave'] });
  assert.deepEqual(matchVoiceCommand('動住'), { tool: 'cast_cloud_art', spells: ['frost'] });
  assert.deepEqual(matchVoiceCommand('潔界'), { tool: 'cast_cloud_art', spells: ['storm'] });
  assert.deepEqual(matchVoiceCommand('神登'), { tool: 'cast_anime_art', artId: 'shield-rho-aegis' });
  assert.deepEqual(matchVoiceCommand('急光'), { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'storm'] });
  assert.deepEqual(matchVoiceCommand('服魔'), { tool: 'cast_cloud_art', spells: ['lightning', 'fireball', 'frost', 'shockwave'] });

  // Zero false positives on ordinary conversation
  assert.equal(matchVoiceCommand('hello how are you doing today'), null);
  assert.equal(matchVoiceCommand('please wait a second'), null);
  assert.equal(matchVoiceCommand('where should we walk right now'), null);
  assert.equal(matchVoiceCommand('你好嗎今天天氣不錯'), null);
});

test('localAi.resolveMagicCommand parses mocked Gemma 4 JSON, sends phonetic systemPrompt + alternatives, and rejects invalid output', async () => {
  const seenCalls = [];
  const ai = createLocalAiManager({
    navigator: { gpu: { requestAdapter: async () => ({}) } },
    loadEngine: async () => ({
      async generate(prompt, opts) {
        seenCalls.push({ prompt, opts });
        if (prompt.includes('zap the monster')) return '{"tool":"cast_cloud_art","spells":["lightning"]}';
        if (prompt.includes('seven rings shield')) return '{"tool":"cast_anime_art","artId":"shield-rho-aegis"}';
        if (prompt.includes('hallucinate')) return '{"tool":"cast_cloud_art","spells":["nuke"]}';
        return '{"tool":"none"}';
      },
      dispose() {},
    }),
  });
  assert.equal(await ai.resolveMagicCommand('zap the monster'), null); // not ready yet
  await ai.startBackgroundLoad();
  assert.deepEqual(await ai.resolveMagicCommand('zap the monster', ['zap the monster', 'lamp da'], 'en-US'), {
    tool: 'cast_cloud_art',
    spells: ['lightning'],
  });
  assert.deepEqual(await ai.resolveMagicCommand('seven rings shield', [], 'yue-Hant-HK'), {
    tool: 'cast_anime_art',
    artId: 'shield-rho-aegis',
  });
  await ai.resolveMagicCommand('hello', [], 'zh-CN');
  assert.ok(seenCalls[0]?.opts?.systemPrompt?.includes('English (en-US)'), 'en-US uses dedicated pure-English prompt');
  assert.ok(!/[\u4e00-\u9fff]/.test(seenCalls[0]?.opts?.systemPrompt || ''), 'en-US prompt contains zero CJK noise');
  assert.ok(seenCalls[1]?.opts?.systemPrompt?.includes('Cantonese'), 'yue-Hant-HK uses dedicated Cantonese prompt');
  assert.ok(seenCalls[2]?.opts?.systemPrompt?.includes('Mandarin'), 'zh-CN uses dedicated Mandarin prompt');
  assert.ok(!seenCalls[1]?.opts?.systemPrompt?.includes('藍打'), 'does not hardcode pronunciation lookup examples in Gemma prompt');
  assert.ok(seenCalls[0]?.opts?.systemPrompt?.includes('cast_anime_art'), 'includes anime arts in systemPrompt');
  assert.ok(seenCalls[0]?.prompt?.includes('lamp da'), 'forwards extra ASR phonetic candidates');
  assert.equal(await ai.resolveMagicCommand('hallucinate'), null);
  assert.equal(await ai.resolveMagicCommand('hello'), null);
  ai.dispose();
});

test('createVoiceCastController streams results, debounces, restarts on end, uses Gemma fallback, and stops on denied', async () => {
  const instances = [];
  class FakeSpeechRecognition {
    constructor() {
      this.started = 0;
      this.stopped = 0;
      instances.push(this);
    }
    start() { this.started++; }
    stop() { this.stopped++; }
    abort() { this.stopped++; }
  }

  let clock = 1000;
  const commands = [];
  const statuses = [];
  const heard = [];
  const mockAi = {
    getStatus: () => ({ status: 'ready' }),
    resolveMagicCommand: async text => (text.includes('zap it') ? { tool: 'cast_cloud_art', spells: ['lightning'] } : null),
  };

  const controller = createVoiceCastController({
    SpeechRecognitionCtor: FakeSpeechRecognition,
    localAi: mockAi,
    onCommand: cmd => commands.push(cmd),
    onHeard: h => heard.push(h),
    onStatus: s => statuses.push(s.status),
    debounceMs: 1500,
    now: () => clock,
  });

  assert.equal(controller.isSupported(), true);
  assert.equal(controller.start(), true);
  assert.equal(controller.isActive(), true);
  const rec = instances[0];
  assert.equal(rec.continuous, true);
  assert.equal(rec.interimResults, true);
  assert.equal(rec.maxAlternatives, 5);

  // Fast interim keyword hit fires immediately
  rec.onresult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: 'lambda' } }],
  });
  assert.equal(commands.length, 1);
  assert.deepEqual(commands[0], { tool: 'cast_cloud_art', spells: ['lightning'] });

  // Duplicate inside 1500ms debounce window is ignored
  clock += 500;
  rec.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: 'lambda' } }],
  });
  assert.equal(commands.length, 1);

  // Multi-alternative ASR fallback: #1 is misheard, #2 matches a command immediately
  clock += 2000;
  rec.onresult({
    resultIndex: 0,
    results: [{
      isFinal: false,
      length: 2,
      0: { transcript: '完全亂講' },
      1: { transcript: '神盾' },
    }],
  });
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[1], { tool: 'cast_anime_art', artId: 'shield-rho-aegis' });

  // Non-keyword final on next utterance slot falls back to Gemma 4 after debounce window
  clock += 2000;
  rec.onresult({
    resultIndex: 1,
    results: [
      { isFinal: true, 0: { transcript: '神盾' } },
      { isFinal: true, 0: { transcript: 'please zap it now' } },
    ],
  });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(commands.length, 3);
  assert.deepEqual(commands[2], { tool: 'cast_cloud_art', spells: ['lightning'] });
  assert.ok(heard.length >= 2);

  // Auto-restart on onend while active
  rec.onend();
  await new Promise(r => setTimeout(r, 160));
  assert.ok(rec.started >= 2);

  // Transient network error auto-recovers with a fresh recognition instance instead of halting
  const beforeCount = instances.length;
  rec.onerror({ error: 'network' });
  assert.equal(controller.isActive(), true);
  assert.ok(statuses.includes('reconnecting'));
  await new Promise(r => setTimeout(r, 320));
  assert.ok(instances.length > beforeCount, 'creates fresh SpeechRecognition instance after network error');
  assert.equal(controller.isActive(), true);

  // Permission denied stops cleanly
  instances[instances.length - 1].onerror({ error: 'not-allowed' });
  assert.equal(controller.isActive(), false);
  assert.ok(statuses.includes('denied'));

  controller.dispose();
});

test('createVoiceCastController pauses and releases mic cleanly for Voice Practice tasks and resumes after', async () => {
  const instances = [];
  class FakeSpeechRecognition {
    constructor() {
      this.started = 0;
      this.aborted = 0;
      instances.push(this);
    }
    start() { this.started++; }
    stop() { this.aborted++; }
    abort() { this.aborted++; }
  }

  let suppressed = false;
  const commands = [];
  const statuses = [];
  const controller = createVoiceCastController({
    SpeechRecognitionCtor: FakeSpeechRecognition,
    shouldSuppress: () => suppressed,
    onCommand: cmd => commands.push(cmd),
    onStatus: s => statuses.push(s.status),
  });

  controller.start();
  const firstRec = instances[0];
  assert.equal(firstRec.started, 1);

  // Pausing for Voice Practice immediately releases the mic and blocks restarts/commands
  controller.pause('voice-practice');
  assert.equal(controller.isPaused(), true);
  assert.equal(firstRec.aborted, 1);
  assert.ok(statuses.includes('paused'));

  // Overlapping pause reason keeps it paused until BOTH resume
  controller.pause('npc-mic');
  controller.resume('voice-practice');
  assert.equal(controller.isPaused(), true);
  assert.equal(instances.length, 1);

  // Final resume restarts a fresh SpeechRecognition instance cleanly
  controller.resume('npc-mic');
  assert.equal(controller.isPaused(), false);
  assert.equal(instances.length, 2);
  assert.equal(instances[1].started, 1);

  // shouldSuppress safety net blocks accidental spell casts
  suppressed = true;
  instances[1].onresult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: 'lambda' } }],
  });
  assert.equal(commands.length, 0);

  suppressed = false;
  instances[1].onresult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: 'lambda' } }],
  });
  assert.equal(commands.length, 1);

  controller.dispose();
});

test('createVoiceCastController fires at most once per spoken sentence across slow interim + final updates', () => {
  const instances = [];
  class FakeSpeechRecognition {
    constructor() { instances.push(this); }
    start() {}
    stop() {}
    abort() {}
  }

  let clock = 1000;
  const commands = [];
  const controller = createVoiceCastController({
    SpeechRecognitionCtor: FakeSpeechRecognition,
    lang: 'yue-Hant-HK',
    debounceMs: 900,
    now: () => clock,
    onCommand: cmd => commands.push(cmd),
  });
  controller.start();
  const rec = instances[0];

  // Single slow 3.5-second sentence on slot 0 spanning multiple debounce windows
  rec.onresult({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: '誓約勝利發動極光' } }] });
  assert.equal(commands.length, 1);

  clock += 1200;
  rec.onresult({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: '誓約勝利發動極光聖劍' } }] });
  assert.equal(commands.length, 1, 'second interim on same slot must not re-fire');

  clock += 1500;
  rec.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: '誓約勝利發動極光聖劍！' } }] });
  assert.equal(commands.length, 1, 'finalization of same slot must not re-fire');

  // Next distinct sentence on slot 1 fires immediately
  clock += 200;
  rec.onresult({
    resultIndex: 1,
    results: [
      { isFinal: true, 0: { transcript: '誓約勝利發動極光聖劍！' } },
      { isFinal: false, 0: { transcript: '展開私有雲結界' } },
    ],
  });
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[1], { tool: 'cast_cloud_art', spells: ['storm'] });

  controller.dispose();
});
