import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { GameApi, QUEST_KEY, MARKS_RESET_KEY } from '../v2/api.js';
import {
  clearAllQuestStorage,
  saveAwsCredentials,
  SOURCE_STORAGE_KEY,
} from '../v2/account-api.js';
import { renderMarkdown } from '../v2/markdown.js';

function memStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: i => Array.from(map.keys())[i] ?? null,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    clear: () => map.clear(),
  };
}

function makeEl(id = '', extra = {}) {
  const classes = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  return {
    id,
    hidden: false,
    disabled: false,
    open: false,
    textContent: '',
    innerHTML: '',
    value: '',
    scrollTop: 0,
    dataset: {},
    children,
    options: [],
    classList: {
      add: (...cs) => cs.forEach(c => classes.add(c)),
      remove: (...cs) => cs.forEach(c => classes.delete(c)),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: c => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: k => attrs.get(k) ?? null,
    removeAttribute: k => attrs.delete(k),
    appendChild: c => { children.push(c); return c; },
    append: (...cs) => children.push(...cs),
    replaceChildren: (...cs) => { children.length = 0; children.push(...cs); },
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      if (!listeners.has(ev)) return;
      listeners.set(ev, listeners.get(ev).filter(f => f !== fn));
    },
    emit: (ev, payload = {}) => {
      for (const fn of [...(listeners.get(ev) || [])]) fn(payload);
    },
    listenerCount: ev => (listeners.get(ev) || []).length,
    showModal() { this.open = true; },
    close() { this.open = false; this.emit('close'); },
    focus() {},
    ...extra,
  };
}

function loadGameClass(sandboxOverrides = {}) {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  return runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    QUEST_KEY,
    MARKS_RESET_KEY,
    SOURCE_STORAGE_KEY,
    clearAllQuestStorage,
    renderMarkdown,
    URL,
    Event: class {},
    window: { dispatchEvent() {} },
    getStoredTokens: () => ({ idToken: 'default-jwt' }),
    getValidIdToken: async () => 'default-jwt',
    getCurrentUser: () => ({ email: 'student@example.edu', isTeacher: false }),
    getTokenIdentity: t => (t ? 'student@example.edu' : ''),
    ...sandboxOverrides,
  });
}

test('#153-1: saveAwsCredentials sends POST JSON body without query params', async () => {
  let captured = null;
  const res = await saveAwsCredentials({
    baseUrl: 'https://example.invalid/Prod/',
    idToken: 'secret-student-jwt',
    rawCredentials: '[default]\naws_access_key_id=AKIAEXAMPLE\naws_secret_access_key=SECRETEXAMPLE\naws_session_token=TOKENEXAMPLE',
    fetcher: async (url, init) => {
      captured = { url: String(url), init };
      return { ok: true, status: 200, json: async () => ({ message: 'ok' }) };
    },
  });
  assert.deepEqual(res, { message: 'ok' });
  const u = new URL(captured.url);
  assert.equal(u.pathname, '/Prod/awsaccount');
  assert.equal(u.search, '');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['Content-Type'], 'application/json');
  assert.equal(captured.init.headers.Authorization, 'Bearer secret-student-jwt');
  assert.equal(captured.init.headers['x-api-key'], undefined);
  assert.deepEqual(JSON.parse(captured.init.body), {
    aws_access_key: 'AKIAEXAMPLE',
    aws_secret_access_key: 'SECRETEXAMPLE',
    aws_session_token: 'TOKENEXAMPLE',
  });
});

test('#153-2: cache-busting ?v= query strings and SW version stay aligned across entrypoints and v2 imports', () => {
  const cognitoTag = '20261217-cognito-29';
  const mpTag = '20261217-mp-sync-32';
  const releaseTag = '20261222-58';
  const fixTag = '20261222-59';
  const htmlTag = '20261223-63';
  const charTag = '20261223-64';
  const styleFixTag = '20261223-65';
  const teamTag = '20261223-66';
  const aiCdnTag = '20261223-67';
  const resetBtnTag = '20261223-84';
  const pack2Tag = '20261223-83';
  const htmlTag2 = '20261224-90';
  const deltaTag = '20261225-91';
  const monsterTag = '20261225-94';
  const cloneFixTag = '20261226-95';
  const gateFixTag = '20261226-96';
  const polishFixTag = '20261226-97';
  const moveJumpTag = '20261226-98';
  const gateBillboardTag = '20261226-99';
  const twoHandStaticTag = '20261226-100';
  const cleanControlsMeleeTag = '20261226-101';
  const rapierMainTag = '20261226-102';
  const soundFixTag = '20261226-103';
  const mountainHullTag = '20261226-104';
  const coopOverlayTag = '20261226-105';
  const platforms3dTag = '20261226-106';
  const recoveryVfxTag = '20261228-107';
  const hudCleanTag = '20261228-108';
  const meleeVfxTag = '20261228-109';
  const hollowPurpleTag = '20261228-110';
  const slopeDestructibleTag = '20261228-111';
  const animePackTag = '20261228-112';
  const animeFinaleTag = '20261228-113';
  const destructionTag = '20261228-114';
  const manualFixTag = '20261229-115';
  const aegisFixTag = '20261229-117';
  const aegisDestroyFixTag = '20261229-119';
  const desertClimbTag = '20261229-122';
  const peakSlopeTag = '20261229-126';
  const loaderOptTag = '20261229-128';
  const manualI18nTag = '20261229-129';
  const voiceTuneTag = '20261229-130';
  const voiceGuideTag = '20261229-131';
  const displayNameSyncTag = '20261229-132';
  const voiceKeepAliveTag = '20261229-133';
  const voiceTaskGuardTag = '20261229-134';
  const voiceRecipeFixTag = '20261229-135';
  const gameSaveRealmTag = '20261229-136';
  const voiceLangSyncTag = '20261229-137';
  const voicePhraseGuideTag = '20261229-138';
  const voiceSingleFireTag = '20261229-139';
  const climbReflectFixTag = '20261229-141';
  const highSummitTag = '20261229-149';
  const footprintGroundTag = '20261229-145';
  const angledMagicFlyTag = '20261229-147';
  const targetLockTag = '20261229-148';
  const monsterSizeTag = '20261229-150';
  const terrainCraterTag = '20261229-151';
  const domainCamFixTag = '20261230-152';
  const enemyCamFixTag = '20261230-153';
  const localAiWorkerTag = '20261230-156';
  const audioSessionFixTag = '20261230-159';
  const audioTtsGuardTag = '20261230-167';
  const styleFixTag2 = '20261230-170';
  const i18nSettingsTag = '20261230-170';
  const localSttWorkerTag = '20261230-166';
  const voiceCastHomophoneTag = '20261230-168';
  const keyboardFocusTag = '20261230-170';
  const filesAndExpected = [
    ['../game-v2.html', [`v2/style.css?v=${styleFixTag2}`, `v2/main.js?v=${keyboardFocusTag}`]],
    ['../voice-practice.html', [`v2/style.css?v=${styleFixTag2}`, `v2/voice-mobile.js?v=${keyboardFocusTag}`]],
    ['../marks.html', [`v2/style.css?v=${mpTag}`, `v2/marks-page.js?v=${cognitoTag}`]],
    ['../tasks.html', [`v2/style.css?v=${mpTag}`, `v2/tasks-page.js?v=${cognitoTag}`]],
    ['../voice-marks.html', [`v2/voice-marks.js?v=${monsterSizeTag}`]],
    ['../admin.html', ['v2/admin-page.js?v=20261217-cognito-29']],
    ['../v2/main.js', [`./auth.js?v=${cognitoTag}`, `./assets.js?v=${loaderOptTag}`, `./api.js?v=${cognitoTag}`, `./multiplayer-client.js?v=${monsterSizeTag}`, `./remote-players.js?v=${enemyCamFixTag}`, `./melee-vfx.js?v=${meleeVfxTag}`, `./domain-expansion.js?v=${monsterSizeTag}`, `./anime-combat-fx.js?v=${animeFinaleTag}`, `./feedback.js?v=${animeFinaleTag}`, `./game-session.js?v=${cognitoTag}`, `./minimap.js?v=${mpTag}`, `./account-api.js?v=${cognitoTag}`, `./voice-marks.js?v=${monsterSizeTag}`, `./game-save.js?v=${monsterSizeTag}`, `./audio.js?v=${audioTtsGuardTag}`, `./bgm.js?v=${audioSessionFixTag}`, `./markdown.js?v=${mpTag}`, `./heroes.js?v=${mpTag}`, `./adventure.js?v=${mpTag}`, `./shields.js?v=${mpTag}`, `./magic.js?v=${enemyCamFixTag}`, `./magic-effects.js?v=${enemyCamFixTag}`, `./world.js?v=${domainCamFixTag}`, `./summit-easter-egg.js?v=${highSummitTag}`, `./physics.js?v=${terrainCraterTag}`, `./maps.js?v=${slopeDestructibleTag}`, `./combat.js?v=${platforms3dTag}`, `./aws-world.js?v=${loaderOptTag}`, `./aws-service-reader.js?v=${localSttWorkerTag}`, `./i18n.js?v=${i18nSettingsTag}`, `./monsters.js?v=${monsterSizeTag}`, `./monster-models.js?v=${monsterSizeTag}`, `./character-setup.js?v=${displayNameSyncTag}`, `./local-ai.js?v=${localAiWorkerTag}`, `./local-stt.js?v=${localSttWorkerTag}`, `./team-chat.js?v=${teamTag}`, `./voice-cast.js?v=${voiceCastHomophoneTag}`, `./procedural-vfx.js?v=${htmlTag2}`, `./procedural-vfx-pack2.js?v=${aegisDestroyFixTag}`]],
    ['../v2/local-ai.js', [`LOCAL_AI_WORKER_VERSION = "${localAiWorkerTag}"`, `./local-ai-worker.js?v=`]],
    ['../v2/local-stt.js', [`LOCAL_STT_WORKER_VERSION = "${localSttWorkerTag}"`, `./local-stt-worker.js?v=`]],
    ['../v2/voice-cast.js', [`./local-stt.js?v=${localSttWorkerTag}`]],
    ['../v2/voice-practice.js', [`./local-stt.js?v=${localSttWorkerTag}`]],
    ['../v2/aws-service-reader.js', [`./voice-practice.js?v=${localSttWorkerTag}`]],
    ['../v2/voice-mobile.js', [`./voice-practice.js?v=${localSttWorkerTag}`]],
    ['../v2/world.js', [`./map-world.js?v=${terrainCraterTag}`, `./terrain.js?v=${domainCamFixTag}`]],
    ['../v2/remote-players.js', [`./heroes.js?v=${mpTag}`, `./magic.js?v=${enemyCamFixTag}`, `./magic-effects.js?v=${enemyCamFixTag}`, `./adventure.js?v=${mpTag}`, `./shields.js?v=${mpTag}`, `./multiplayer-client.js?v=${monsterSizeTag}`, `./character-setup.js?v=${displayNameSyncTag}`]],
    ['../v2/magic-effects.js', [`./magic.js?v=${enemyCamFixTag}`, `./procedural-vfx-pack2.js?v=${aegisDestroyFixTag}`, `./convergence-vfx.js?v=${hollowPurpleTag}`, `./anime-magic-vfx.js?v=${animeFinaleTag}`]],
    ['../v2/heroes.js', [`./daodun-model.js?v=${mpTag}`]],
    ['../v2/marks-page.js', [`./auth.js?v=${cognitoTag}`, `./account-api.js?v=${cognitoTag}`]],
    ['../v2/tasks-page.js', [`./auth.js?v=${cognitoTag}`, `./api.js?v=${cognitoTag}`, `./markdown.js?v=${mpTag}`, `./account-api.js?v=${cognitoTag}`]],
  ];
  for (const [rel, needles] of filesAndExpected) {
    const content = readFileSync(new URL(rel, import.meta.url), 'utf8');
    for (const needle of needles) {
      assert.ok(content.includes(needle), `${rel} missing updated cache-busting import ${needle}`);
    }
  }
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /aws-warrior-assets-v20261230-170/);
  assert.match(sw, /cache:\s*"reload"/);
});

test('#153-3: switching signed-in account clears per-pack quest storage and closes WS socket', async () => {
  const local = memStorage({ [SOURCE_STORAGE_KEY]: 'game01' });
  const sess = memStorage({
    [QUEST_KEY]: '{"name":"legacy"}',
    [`${QUEST_KEY}:python:game01`]: '{"name":"101_cw","lastLogUrl":"https://s3.example/a.html"}',
    [`${QUEST_KEY}:python:sample`]: '{"name":"001_sqs"}',
  });
  let currentToken = 'jwt-student-b';
  let currentEmail = 'student-b@example.edu';
  const els = new Map([
    ['task-dialog', makeEl('task-dialog', { open: true })],
    ['village-progress', makeEl('village-progress')],
  ]);
  const doc = { getElementById: id => els.get(id) || null };
  const Game = loadGameClass({
    localStorage: local,
    sessionStorage: sess,
    document: doc,
    initialGameSave: () => ({ schemaVersion: 2, checkpoint: 'village', equipment: { weapon: 'Sword', shield: 'Shield_Round', finish: 'plain', spell: 'lightning', level: 1 }, adventure: { chests: [], boss: false }, missions: [] }),
    getStoredTokens: () => ({ idToken: currentToken }),
    getValidIdToken: async () => currentToken,
    getCurrentUser: () => ({ email: currentEmail, isTeacher: false }),
    getTokenIdentity: t => (t === 'jwt-student-b' ? 'student-b@example.edu' : 'student-a@example.edu'),
  });
  let closedSocket = false;
  const game = Object.create(Game.prototype);
  game.progressKey = 'student-a@example.edu';
  game.progressReset = null;
  game.api = {
    baseUrl: 'https://example.invalid/Prod/',
    closeSocket() { closedSocket = true; },
  };
  game.guard = { release() {} };
  game.progress = {
    data: { chests: [], boss: false, finish: 'plain', passed: [] },
    selectAccount: async () => true,
  };
  game.gameSave = { selectAccount: async () => {} };
  game.map = { id: 'village' };
  game.lastGradeOutcome = { isSuccess: false };
  game.activeGuideInfo = { mapId: 'village', name: 'Elder' };
  game.failedTaskId = '101_cw';
  game.updateAdventure = () => {};
  game.updateLastResultPill = () => {};

  await game.syncProgress({ skipClaim: true });
  assert.equal(sess.getItem(QUEST_KEY), null);
  assert.equal(sess.getItem(`${QUEST_KEY}:python:game01`), null);
  assert.equal(sess.getItem(`${QUEST_KEY}:python:sample`), null);
  assert.equal(closedSocket, true);
  assert.equal(game.lastGradeOutcome, null);
  assert.equal(game.activeGuideInfo, null);
  assert.equal(game.failedTaskId, '');
  assert.equal(els.get('task-dialog').open, false);
});

test('#153-4: GameApi deduplicates _ensureSocket, cleans timeout socket, and isolates concurrent WS commands', async () => {
  let created = [];
  class FakeWs {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.closed = false;
      this.sent = [];
      this.listeners = { open: [], message: [], error: [], close: [] };
      created.push(this);
    }
    addEventListener(ev, fn) { this.listeners[ev].push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = this.listeners[ev].filter(f => f !== fn); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.closed = true; }
    emit(ev, payload = {}) { for (const fn of [...this.listeners[ev]]) fn(payload); }
  }
  const keys = memStorage();
  const api = new GameApi({
    baseUrl: 'https://example.invalid/Prod/',
    wsUrl: 'wss://example.invalid/ws',
    game: 'game01',
    storage: memStorage(),
    keys,
    getToken: () => 'test-jwt-123',
    WebSocketCtor: FakeWs,
  });

  // 1. Concurrent _ensureSocket calls share 1 socket
  const c1 = api._ensureSocket(5000);
  const c2 = api._ensureSocket(5000);
  assert.equal(created.length, 1);
  created[0].readyState = 1;
  created[0].emit('open');
  const [s1, s2] = await Promise.all([c1, c2]);
  assert.equal(s1, s2);

  // 2. Concurrent sendWsCommand: ERROR for req2 must NOT reject req1; request_id-less frames ignored while >1 pending
  const p1 = api.sendWsCommand({ action: 'talk', intent: 'grade' }, { timeoutMs: 5000 });
  const p2 = api.sendWsCommand({ action: 'unlock_instruction' }, { timeoutMs: 5000 });
  await new Promise(r => setTimeout(r, 0));
  const [f1, f2] = s1.sent;
  assert.equal(f1.token, 'test-jwt-123');
  assert.equal(f1.api_key, undefined);
  // Uncorrelated ERROR frame with >1 pending must be ignored
  s1.emit('message', { data: JSON.stringify({ status: 'ERROR', message: 'ambiguous' }) });
  // Targeted ERROR for p2 rejects ONLY p2
  s1.emit('message', { data: JSON.stringify({ status: 'ERROR', request_id: f2.requestId, message: 'unlock denied' }) });
  await assert.rejects(p2, /unlock denied/);
  // p1 still resolves cleanly on its own request_id
  s1.emit('message', { data: JSON.stringify({ type: 'game_status', request_id: f1.requestId, data: { status: 'COMPLETED' } }) });
  assert.deepEqual(await p1, { status: 'COMPLETED' });

  // 3. Timed-out _ensureSocket closes & cleans up and never clobbers a replacement socket
  api.closeSocket();
  created = [];
  await assert.rejects(api._ensureSocket(20), /timed out/);
  const timedOutSock = created[0];
  assert.equal(timedOutSock.closed, true);
  assert.equal(timedOutSock.listeners.close.length, 0);
  assert.equal(api.socket, null);
  const c3 = api._ensureSocket(5000);
  const freshSock = created[1];
  freshSock.readyState = 1;
  freshSock.emit('open');
  assert.equal(await c3, freshSock);
  timedOutSock.emit('close');
  assert.equal(api.socket, freshSock);
});

test('#153-5: grade() blocked during cleanup/setup; unlockDetailedGuide() & resetTask()/skipTask() enforce busy & stale guards', async () => {
  const local = memStorage({ api_key: 'k1' });
  const doc = { getElementById: () => null };
  const Game = loadGameClass({ localStorage: local, document: doc });

  // A. grade() blocked while _cleaningUp or talking
  let gradeCalls = 0;
  const g = Object.create(Game.prototype);
  g.api = {
    quest: { name: '101_cw', filter: 'stateful:game01:101_cw' },
    grading: null,
    gradeQuest: async () => { gradeCalls++; return { isSuccess: true }; },
  };
  g.progress = { version: 1 };
  g.status = () => {};
  g._cleaningUp = true;
  await g.grade({});
  assert.equal(gradeCalls, 0);
  g._cleaningUp = false;
  g.talking = true;
  await g.grade({});
  assert.equal(gradeCalls, 0);

  // B. unlockDetailedGuide() blocks when busy, blocks re-entry, and aborts if quest changed mid-flight
  const quest = { name: '101_cw', hasDetailedInstruction: true, detailedInstructionUnlocked: false, fullMarks: 20 };
  let unlockCalls = 0;
  let showInstructionsCalls = 0;
  let resolveConfirm;
  const g2 = Object.create(Game.prototype);
  g2.api = {
    quest,
    unlockDetailedInstruction: async () => {
      unlockCalls++;
      // Simulate quest completing/changing before unlock resolves
      g2.api.quest = null;
      return { quest: null };
    },
  };
  g2.status = () => {};
  g2.showQuest = () => {};
  g2.showInstructions = () => { showInstructionsCalls++; };
  g2._notifyBusyOperation = () => {};
  g2._gradingActive = true;
  await g2.unlockDetailedGuide();
  assert.equal(unlockCalls, 0);

  g2._gradingActive = false;
  g2.confirmPlayerAction = () => new Promise(r => { resolveConfirm = r; });
  const u1 = g2.unlockDetailedGuide();
  const u2 = g2.unlockDetailedGuide(); // re-entrant click ignored
  resolveConfirm(true);
  await Promise.all([u1, u2]);
  assert.equal(unlockCalls, 1);
  assert.equal(showInstructionsCalls, 0); // aborted because quest became null

  // C. resetTask() re-checks busy state after confirm
  let resetCalls = 0;
  const g3 = Object.create(Game.prototype);
  g3.api = {
    quest: { name: '101_cw' },
    resetQuest: async () => { resetCalls++; return {}; },
  };
  g3._notifyBusyOperation = () => {};
  g3.confirmPlayerAction = async () => {
    g3._gradingActive = true; // grading started while confirm dialog was open
    return true;
  };
  await g3.resetTask();
  assert.equal(resetCalls, 0);
});

test('#153-6: tasks.html and tasks-page.js expose Challenge/Guide unlock UI and keep failed setup as not_started', () => {
  const html = readFileSync(new URL('../tasks.html', import.meta.url), 'utf8');
  assert.match(html, /id="tasks-marks-bar"/);
  assert.match(html, /id="tasks-unlock-guide-btn"/);
  assert.match(html, /id="tasks-tab-challenge"/);
  assert.match(html, /id="tasks-tab-detailed"/);

  const src = readFileSync(new URL('../v2/tasks-page.js', import.meta.url), 'utf8');
  assert.match(src, /unlockDetailedInstruction/);
  assert.match(src, /setupFailed\s*\?\s*"not_started"\s*:\s*"in_progress"/);
});

test('#153-7: grade() clears banner, tab title, and grading timer when account changes mid-grade and rejects', async () => {
  const local = memStorage();
  let currentEmail = 'acct-a@example.edu';
  const doc = { title: '⏳ Checking... | AWS Warrior - V2', getElementById: () => null };
  const Game = loadGameClass({
    localStorage: local,
    document: doc,
    getCurrentUser: () => ({ email: currentEmail }),
  });
  let bannerCleared = false;
  let clockStopped = false;
  const g = Object.create(Game.prototype);
  g.api = {
    quest: { name: '101_cw', filter: 'stateful:game01:101_cw' },
    grading: null,
    gradeQuest: async () => {
      currentEmail = 'acct-b@example.edu';
      throw new Error('Your marks were reset');
    },
  };
  g.progress = { version: 1 };
  g.status = () => {};
  g.setQuestCardState = () => {};
  g.showMissionBanner = tone => { if (tone === 'clear') bannerCleared = true; };
  g.stopGradingClock = () => { clockStopped = true; };
  g.updateBusyControls = () => {};

  await g.grade({});
  assert.equal(bannerCleared, true);
  assert.equal(clockStopped, true);
  assert.equal(doc.title, 'AWS Warrior - V2');
});

test('#153-8: re-entrant confirmPlayerAction returns false without clobbering open dialog or double-resolving', async () => {
  const dialog = makeEl('confirm-dialog');
  const okBtn = makeEl('confirm-dialog-ok');
  const cancelBtn = makeEl('confirm-dialog-cancel');
  const titleEl = makeEl('confirm-dialog-title');
  const els = new Map([
    ['confirm-dialog', dialog],
    ['confirm-dialog-ok', okBtn],
    ['confirm-dialog-cancel', cancelBtn],
    ['confirm-dialog-title', titleEl],
    ['confirm-dialog-eyebrow', makeEl('confirm-dialog-eyebrow')],
    ['confirm-dialog-message', makeEl('confirm-dialog-message')],
    ['confirm-dialog-guard', makeEl('confirm-dialog-guard')],
    ['confirm-dialog-input-label', makeEl('confirm-dialog-input-label')],
    ['confirm-dialog-input', makeEl('confirm-dialog-input')],
  ]);
  const doc = { getElementById: id => els.get(id) || null };
  const Game = loadGameClass({ document: doc });
  const g = Object.create(Game.prototype);

  const p1 = g.confirmPlayerAction({ title: 'First Prompt' });
  assert.equal(dialog.open, true);
  assert.equal(okBtn.listenerCount('click'), 1);

  const p2 = g.confirmPlayerAction({ title: 'Second Clobber Attempt' });
  assert.equal(await p2, false);
  assert.equal(titleEl.textContent, 'First Prompt');
  assert.equal(okBtn.listenerCount('click'), 1);

  okBtn.emit('click');
  assert.equal(await p1, true);
  assert.equal(okBtn.listenerCount('click'), 0);
});

test('#153-9: renderMarkdown preserves underscores/asterisks in URLs and blocks backtick href breakout', () => {
  const uHtml = renderMarkdown('[docs](https://example.com/a/__init__/b)');
  assert.equal(
    uHtml,
    '<p><a href="https://example.com/a/__init__/b" target="_blank" rel="noopener noreferrer">docs</a></p>',
  );

  const bHtml = renderMarkdown('[click](https://example.com/`abcd`/onmouseover=alert(1))');
  assert.doesNotMatch(bHtml, /<a\b/);
  assert.doesNotMatch(bHtml, /onmouseover=/);
});

test('#153-10: sw.js catches post-timeout network rejection and syncServerGuideStatus refreshes open task-dialog', async () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /networkPromise\.catch\(\(\)\s*=>\s*\{\}\)/);

  const local = memStorage({ api_key: 'k1' });
  const openDialog = makeEl('task-dialog', { open: true, dataset: { kind: 'task' } });
  const doc = { getElementById: id => (id === 'task-dialog' ? openDialog : null) };
  const Game = loadGameClass({ localStorage: local, document: doc });
  let marksBarCalls = 0;
  let guideTabCalls = 0;
  const g = Object.create(Game.prototype);
  g.api = {
    quest: { name: '101_cw', detailedInstructionUnlocked: true },
    fetchStatus: async () => ({ status: 'IN_PROGRESS', taskId: '101_cw', visitedNpcs: [] }),
  };
  g.showQuest = () => {};
  g.updateTaskMarksBar = () => { marksBarCalls++; };
  g.setTaskGuideTab = () => { guideTabCalls++; };

  await g.syncServerGuideStatus();
  assert.equal(marksBarCalls, 1);
  assert.equal(guideTabCalls, 1);
});

test('#153-11: loadInGameMarks fetches graderOptions and marks concurrently and handles graderOptions rejection', async () => {
  const events = [];
  let resolveOptions;
  let resolveMarks;
  const local = memStorage({ api_key: 'k-alice' });
  const els = new Map([
    ['marks-status', makeEl('marks-status')],
    ['marks-refresh', makeEl('marks-refresh')],
    ['marks-reset', makeEl('marks-reset')],
    ['marks-pack-label', makeEl('marks-pack-label')],
  ]);
  const doc = { getElementById: id => els.get(id) ?? null };

  const Game = loadGameClass({
    localStorage: local,
    document: doc,
    baseUrl: 'https://example.invalid/Prod/',
    fetchMarksData: async () => {
      events.push('marks-start');
      return await new Promise(res => { resolveMarks = res; });
    },
  });

  const g = Object.create(Game.prototype);
  g.api = {
    baseUrl: 'https://example.invalid/Prod/',
    game: 'sample',
    graderOptions: null,
    fetchGraderOptions: () => {
      events.push('options-start');
      return new Promise(res => {
        resolveOptions = opts => {
          g.api.graderOptions = opts;
          res(opts);
        };
      });
    },
  };
  let rendered = 0;
  g.renderInGameMarks = () => { rendered++; };

  const pending = g.loadInGameMarks();
  await new Promise(r => setTimeout(r, 0));
  // Both fetches start concurrently before either resolves.
  assert.deepEqual(events, ['options-start', 'marks-start']);
  resolveMarks({ passed: [{ test: 'stateful:sample:001_s3', mark: 20 }], lastFailed: null });
  resolveOptions({ backends: [{ id: 'python', sources: [{ id: 'sample', label: 'Sample Pack' }] }] });
  await pending;

  assert.equal(rendered, 1);
  assert.equal(g._marksState.passed.length, 1);
  assert.equal(els.get('marks-pack-label').textContent, 'Lab Pack: Sample Pack');

  // If fetchGraderOptions rejects, marks still render cleanly without erroring out.
  const Game2 = loadGameClass({
    localStorage: local,
    document: doc,
    baseUrl: 'https://example.invalid/Prod/',
    fetchMarksData: async () => ({ passed: [{ test: 'stateful:sample:002_sqs', mark: 10 }], lastFailed: null }),
  });
  const g2 = Object.create(Game2.prototype);
  g2.api = {
    baseUrl: 'https://example.invalid/Prod/',
    game: 'sample',
    graderOptions: null,
    fetchGraderOptions: async () => { throw new Error('temporary network error'); },
  };
  let rendered2 = 0;
  g2.renderInGameMarks = () => { rendered2++; };

  await g2.loadInGameMarks();
  assert.equal(rendered2, 1);
  assert.equal(g2._marksState.passed.length, 1);
  assert.equal(els.get('marks-status').hidden, true);
});

test('#153-12: setSource keeps socket when wsUrl unchanged, idle close clears state, and heartbeat pings only in-flight', async () => {
  const sockets = [];
  class FakeWs {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.closed = false;
      this.sent = [];
      this.listeners = { open: [], message: [], error: [], close: [] };
      sockets.push(this);
    }
    addEventListener(ev, fn) { this.listeners[ev].push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = this.listeners[ev].filter(f => f !== fn); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.closed = true; this.readyState = 3; }
    emit(ev, payload = {}) { for (const fn of [...this.listeners[ev]]) fn(payload); }
  }

  const keys = memStorage();
  const api = new GameApi({
    baseUrl: 'https://example.invalid/Prod/',
    wsUrl: 'wss://example.invalid/ws',
    game: 'sample',
    storage: memStorage(),
    keys,
    getToken: () => 'jwt-ws-test',
    WebSocketCtor: FakeWs,
    wsHeartbeatMs: 25,
    fetcher: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        backends: [{ id: 'python', wsPath: '/ws', sources: [{ id: 'game01' }] }],
        defaultSource: 'game01',
      }),
    }),
  });

  // Connect once
  const connPromise = api._ensureSocket(5000);
  const sock1 = sockets[0];
  sock1.readyState = 1;
  sock1.emit('open');
  assert.equal(await connPromise, sock1);
  assert.equal(sock1.listeners.close.length, 1);

  // 1a. setSource({ source }) and single-source fetchGraderOptions() do NOT close open WS when wsUrl is unchanged
  api.setSource({ source: 'other-pack' });
  assert.equal(sock1.closed, false);
  assert.equal(api.socket, sock1);
  await api.fetchGraderOptions();
  assert.equal(api.game, 'game01');
  assert.equal(sock1.closed, false);
  assert.equal(api.socket, sock1);

  // 1b. setSource({ wsUrl }) with a genuinely different URL closes the old socket and removes idle close listener
  api.setSource({ source: 'game01', wsUrl: 'wss://other.invalid/ws' });
  assert.equal(sock1.closed, true);
  assert.equal(sock1.listeners.close.length, 0);
  assert.equal(api.socket, null);

  // 2. Idle close clears api.socket and listener ref cleanly
  const conn2 = api._ensureSocket(5000);
  const sock2 = sockets[1];
  sock2.readyState = 1;
  sock2.emit('open');
  assert.equal(await conn2, sock2);
  assert.equal(sock2.listeners.close.length, 1);
  sock2.readyState = 3;
  sock2.emit('close');
  assert.equal(api.socket, null);
  assert.equal(api._socketCloseHandler, null);

  // 3. In-flight heartbeat pings while awaiting response, then stops immediately after resolution
  const conn3 = api._ensureSocket(5000);
  const sock3 = sockets[2];
  sock3.readyState = 1;
  sock3.emit('open');
  await conn3;

  const cmdPromise = api.sendWsCommand({ action: 'talk', intent: 'grade' }, { timeoutMs: 5000 });
  await new Promise(res => setTimeout(res, 90));
  const pingsWhilePending = sock3.sent.filter(m => m.action === 'ping').length;
  assert.ok(pingsWhilePending >= 2, `Expected >=2 in-flight pings, got ${pingsWhilePending}`);

  const sentCmd = sock3.sent.find(m => m.action === 'talk');
  sock3.emit('message', {
    data: JSON.stringify({ type: 'game_status', request_id: sentCmd.requestId, data: { status: 'COMPLETED' } }),
  });
  assert.deepEqual(await cmdPromise, { status: 'COMPLETED' });
  assert.equal(api._heartbeatTimer, null);

  const countAfterResolve = sock3.sent.filter(m => m.action === 'ping').length;
  await new Promise(res => setTimeout(res, 70));
  assert.equal(sock3.sent.filter(m => m.action === 'ping').length, countAfterResolve);
});

test('Top navigation shows Combat Guide label, keeps Sound toggle outside, and moves volume/voice/quality into Settings modal', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const navMatch = html.match(/<nav aria-label="Game navigation">([\s\S]*?)<\/nav>/);
  assert.ok(navMatch, 'Game navigation bar must exist');
  const nav = navMatch[1];

  assert.match(nav, /id="manual-button"[\s\S]*?<svg[^>]*aria-hidden="true"[\s\S]*?<span[^>]*>Combat Guide<\/span>/);
  assert.match(nav, /id="sound-button"[^>]*>Sound: On<\/button>/);
  assert.match(nav, /id="settings-button"[^>]*aria-haspopup="dialog"[^>]*>Settings<\/button>/);
  assert.doesNotMatch(nav, /id="sound-volume"/);
  assert.doesNotMatch(nav, /id="attack-voice"/);
  assert.doesNotMatch(nav, /id="quality"/);

  const modalMatch = html.match(/<dialog id="settings-dialog"[\s\S]*?<\/dialog>/);
  assert.ok(modalMatch, '#settings-dialog modal must exist');
  const modal = modalMatch[0];
  assert.match(modal, /closedby="any"/);
  assert.match(modal, /aria-labelledby="settings-title"/);
  assert.match(modal, /id="settings-sound-toggle"/);
  assert.match(modal, /id="sound-volume"/);
  assert.match(modal, /id="sound-volume-value"/);
  assert.match(modal, /id="attack-voice"/);
  assert.match(modal, /id="quality"/);
  assert.match(modal, /id="camera-view"/);
  assert.match(html, /data-control-action="camera"/);
  assert.match(html, /id="camera-view-label"[^>]*>View: Default<\/span>/);
});

test('Predefined camera viewports cycle forward/reverse via E shortcut and reset after manual orbit or zoom', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(main, /event\.code === "KeyE"[\s\S]*?cycleCameraViewport\?\.\(event\.shiftKey \? -1 : 1\)/);

  const labelEl = { textContent: 'View: Default' };
  const selectEl = { value: 'default' };
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: { getElementById: id => (id === 'camera-view-label' ? labelEl : id === 'camera-view' ? selectEl : null) },
  });

  const game = Object.create(Game.prototype);
  let lastStatus = '';
  let soundClicks = 0;
  Object.assign(game, {
    cameraDistance: 29,
    cameraYaw: 0,
    cameraPitch: 0.65,
    cameraViewportIndex: 0,
    cameraViewportCustom: false,
    sound: { play: kind => { if (kind === 'uiClick') soundClicks += 1; } },
    status: msg => { lastStatus = msg; },
  });

  assert.equal(Game.CAMERA_VIEWPORTS.length, 5);
  assert.deepEqual(
    Array.from(Game.CAMERA_VIEWPORTS, v => v.id),
    ['default', 'close', 'wide', 'overhead', 'front'],
  );

  // Cycle forward through Close -> Wide -> Overhead -> Front -> Default
  for (const expected of [
    ['Close', 19, 0, 0.42, 'close'],
    ['Wide', 42, 0, 0.88, 'wide'],
    ['Overhead', 36, 0, 1.28, 'overhead'],
    ['Front', 20, Math.PI, 0.36, 'front'],
    ['Default', 29, 0, 0.65, 'default'],
  ]) {
    game.cycleCameraViewport(1);
    assert.equal(game.cameraDistance, expected[1]);
    assert.equal(game.cameraYaw, expected[2]);
    assert.equal(game.cameraPitch, expected[3]);
    assert.equal(labelEl.textContent, `View: ${expected[0]}`);
    assert.equal(selectEl.value, expected[4]);
  }
  assert.match(lastStatus, /Camera view: Default/);
  assert.ok(soundClicks >= 5);

  // Reverse step wraps from Default -> Front
  game.cycleCameraViewport(-1);
  assert.equal(selectEl.value, 'front');
  assert.equal(game.cameraYaw, Math.PI);

  // Manual zoom/orbit marks custom view -> pressing E resets directly back to Default
  game.cameraYaw = 1.4;
  game.cameraPitch = 1.05;
  game.cameraDistance = 40;
  game.cameraViewportCustom = true;
  game.syncCameraViewportUI();
  assert.equal(labelEl.textContent, 'View: Custom');

  game.cycleCameraViewport(1);
  assert.equal(game.cameraViewportCustom, false);
  assert.equal(game.cameraViewportIndex, 0);
  assert.equal(game.cameraDistance, 29);
  assert.equal(game.cameraYaw, 0);
  assert.equal(game.cameraPitch, 0.65);
  assert.equal(labelEl.textContent, 'View: Default');
  assert.equal(selectEl.value, 'default');
});

test('iPad modal safety: confirmPlayerAction suspends open task-dialog without stacking, _notifyBusyOperation updates open task-dialog, and grade(batch) preserves batch while busy', async () => {
  const taskDialog = makeEl('task-dialog', { open: true });
  const confirmDialog = makeEl('confirm-dialog', { open: false });
  const okBtn = makeEl('confirm-dialog-ok');
  const cancelBtn = makeEl('confirm-dialog-cancel');
  const checkBanner = makeEl('task-check-banner', { hidden: true });
  const checkMessage = makeEl('task-check-message', { textContent: '' });
  const banner = makeEl('mission-result-banner', { hidden: true });
  const detail = makeEl('mission-result-detail', { textContent: '' });
  const els = new Map([
    ['task-dialog', taskDialog],
    ['confirm-dialog', confirmDialog],
    ['confirm-dialog-eyebrow', makeEl('confirm-dialog-eyebrow')],
    ['confirm-dialog-title', makeEl('confirm-dialog-title')],
    ['confirm-dialog-message', makeEl('confirm-dialog-message')],
    ['confirm-dialog-guard', makeEl('confirm-dialog-guard')],
    ['confirm-dialog-input-label', makeEl('confirm-dialog-input-label')],
    ['confirm-dialog-input', makeEl('confirm-dialog-input')],
    ['confirm-dialog-ok', okBtn],
    ['confirm-dialog-cancel', cancelBtn],
    ['task-check-banner', checkBanner],
    ['task-check-message', checkMessage],
    ['mission-result-banner', banner],
    ['mission-result-detail', detail],
  ]);
  const doc = {
    getElementById: id => els.get(id) || null,
    querySelectorAll: sel => (sel === 'dialog[open]' ? [taskDialog, confirmDialog].filter(d => d.open) : []),
    querySelector: sel => (sel === 'dialog[open]' ? ([taskDialog, confirmDialog].find(d => d.open) || null) : null),
  };
  const Game = loadGameClass({ document: doc });
  const g = Object.create(Game.prototype);
  g.sound = { play() {} };
  g.status = () => {};

  // 1. Opening confirm dialog temporarily closes task-dialog (no stacked showModal on iPad Safari), then restores on cancel.
  const pCancel = g.confirmPlayerAction({ title: 'Reset this AWS task?' });
  assert.equal(taskDialog.open, false);
  assert.equal(confirmDialog.open, true);
  cancelBtn.emit('click');
  assert.equal(await pCancel, false);
  assert.equal(confirmDialog.open, false);
  assert.equal(taskDialog.open, true);

  // 2. _notifyBusyOperation displays visible busy message inside open task-dialog.
  g._notifyBusyOperation('grading');
  assert.equal(checkBanner.hidden, false);
  assert.match(checkMessage.textContent, /grading is already running/i);

  // 3. grade(batch) does not consume batch.graded while already busy.
  const batch = { graded: false };
  g.api = { quest: { name: '001_sqs' }, grading: null };
  g._gradingActive = true;
  await g.grade(batch);
  assert.equal(batch.graded, false);
});

test('redesigned Combat Guide uses 4 accessible tabs, removes legacy Cast buttons, and never exposes internal debug shortcuts', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const manualHtml = html.match(/<dialog id="combat-manual"[\s\S]*?<\/dialog>/)?.[0] || '';
  assert.ok(manualHtml.length > 0, 'Expected #combat-manual dialog in game-v2.html');

  // 5 category tabs (including Voice Cast) + matching panels
  for (const tab of ['controls', 'combat', 'arts', 'voice', 'world']) {
    assert.match(manualHtml, new RegExp(`data-manual-tab="${tab}"`), `Missing tab ${tab}`);
    assert.match(manualHtml, new RegExp(`data-manual-panel="${tab}"`), `Missing panel ${tab}`);
  }
  // No phantom Cast buttons or legacy manual-anime-arts launcher inside the guide
  assert.doesNotMatch(manualHtml, /manual-anime-arts/);
  assert.doesNotMatch(manualHtml, /<button[^>]*>\s*Cast\s*<\/button>/i);
  // Accurate two-handed hybrid controls, never stale X/Z/R/Q/C/V or internal debug shortcut
  assert.match(manualHtml, /<kbd>Space<\/kbd>/);
  assert.match(manualHtml, /<kbd class="kbd-mouse">LMB<\/kbd>[\s\S]*?<kbd>J<\/kbd>/);
  assert.match(manualHtml, /<kbd class="kbd-mouse">RMB<\/kbd>[\s\S]*?<kbd>K<\/kbd>/);
  assert.match(manualHtml, /<kbd>T<\/kbd>/);
  assert.doesNotMatch(manualHtml, /Ctrl\+Alt\+M|Infinitive Magic/i);

  // Verify none of the 3 locale bundles leak internal debug shortcuts in manual.* keys
  for (const lang of ['en', 'zh-CN', 'zh-HK']) {
    const dict = JSON.parse(readFileSync(new URL(`../v2/locales/${lang}.json`, import.meta.url), 'utf8'));
    const manualValues = Object.entries(dict).filter(([k]) => k.startsWith('manual.')).map(([, v]) => v).join('\n');
    assert.doesNotMatch(manualValues, /Ctrl\+Alt\+M|Infinitive Magic|无限魔力|無限魔力/i, `${lang} manual.* leaked debug mode`);
  }

  // Verify Game.prototype.selectManualTab switches aria-selected, tabIndex, panel hidden, and resets scrollTop
  const tabBtns = ['controls', 'combat', 'arts', 'voice', 'world'].map(t => makeEl(`manual-tab-${t}`, { dataset: { manualTab: t }, tabIndex: t === 'controls' ? 0 : -1 }));
  const panels = ['controls', 'combat', 'arts', 'voice', 'world'].map(t => makeEl(`manual-panel-${t}`, { dataset: { manualPanel: t }, hidden: t !== 'controls' }));
  const content = makeEl('manual-content', { scrollTop: 180 });
  const doc = {
    getElementById: id => (id === 'manual-content' ? content : null),
    querySelectorAll: sel => (sel === '[data-manual-tab]' ? tabBtns : sel === '[data-manual-panel]' ? panels : []),
  };
  const Game = loadGameClass({ document: doc });
  const g = Object.create(Game.prototype);
  assert.equal(g.selectManualTab('arts'), true);
  assert.equal(g.manualTab, 'arts');
  assert.equal(tabBtns[2].getAttribute('aria-selected'), 'true');
  assert.equal(tabBtns[2].tabIndex, 0);
  assert.equal(tabBtns[0].getAttribute('aria-selected'), 'false');
  assert.equal(tabBtns[0].tabIndex, -1);
  assert.equal(panels[2].hidden, false);
  assert.equal(panels[0].hidden, true);
  assert.equal(content.scrollTop, 0);
  assert.equal(g.selectManualTab('bogus'), false);
});

test('Shibuya HUD declutter adds collapsible gear drawer, circular action dock, hit-confirm reticle, and hero-occluded bubble CSS without breaking existing IDs', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');

  // Collapsible gear drawer wrapping existing weapon-bar and shield-bar
  assert.match(html, /id="hud-gear-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="hud-gear-body"/);
  assert.match(html, /id="hud-gear-body"[^>]*class="hud-gear-body is-collapsed"/);
  assert.match(html, /id="hud-gear-weapon"/);
  assert.match(html, /id="hud-gear-shield"/);
  assert.match(html, /id="weapon-bar"/);
  assert.match(html, /id="shield-bar"/);
  assert.match(css, /\.player-hud\.is-compact/);
  assert.match(css, /\.hud-gear-body\.is-collapsed/);

  // Single compact bottom controls bar (duplicate circular action-dock removed to maximize 3D viewport)
  assert.doesNotMatch(html, /id="action-dock"/);
  assert.doesNotMatch(css, /\.action-dock\s*\{/);
  assert.match(html, /<footer class="v2-ui controls">[\s\S]*?data-i18n="controls\.jump"/);

  // 2D hit-confirm reticle, damage emphasis, and NPC bubble hero-occlusion styles
  assert.match(html, /<div id="hit-confirm" class="hit-confirm" aria-hidden="true"><\/div>/);
  for (const cls of ['.hit-confirm.is-strike', '.hit-confirm.is-parry', '.hit-confirm.is-break', '.hit-confirm.is-ko']) {
    assert.ok(css.includes(cls), `Missing ${cls} in style.css`);
  }
  for (const cls of ['.damage-float.is-crit', '.damage-float.is-art', '.damage-float.is-parry', '.damage-number.is-crit', '.damage-number.is-art', '.damage-number.is-parry']) {
    assert.ok(css.includes(cls), `Missing ${cls} in style.css`);
  }
  assert.match(css, /\.npc-bubble\.is-hero-occluded\s*\{\s*opacity:\s*0\.32;\s*transition:\s*opacity 140ms ease;/);
});
