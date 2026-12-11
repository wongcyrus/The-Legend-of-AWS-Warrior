import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  MARKS_RESET_KEY,
  extractAWSCredentials,
  filterMarksBySource,
  saveAwsCredentials,
  fetchMarksData,
  resetStudentMarks,
  safeHttpUrl,
} from '../v2/account-api.js';

function storage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k),
  };
}

test('extractAWSCredentials parses AWS Academy Learner Lab INI block and rejects incomplete input', () => {
  const creds = extractAWSCredentials([
    '[default]',
    '  aws_access_key_id = ASIAEXAMPLE123  ',
    'aws_secret_access_key=secret-abc/def',
    'aws_session_token = tok==123',
  ].join('\n'));
  assert.deepEqual(creds, {
    aws_access_key_id: 'ASIAEXAMPLE123',
    aws_secret_access_key: 'secret-abc/def',
    aws_session_token: 'tok==123',
  });
  assert.throws(
    () => extractAWSCredentials('aws_access_key_id=ONLY_ONE'),
    /Please paste complete AWS Academy Learner Lab credentials/,
  );
});

test('saveAwsCredentials calls /awsaccount with x-api-key header and query params', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), init });
    return { ok: true, status: 200, json: async () => 'Saved AWS account 123456789012' };
  };
  const msg = await saveAwsCredentials({
    baseUrl: 'https://example.com/Prod/',
    apiKey: 'key-123',
    rawCredentials: 'aws_access_key_id=AK1\naws_secret_access_key=SK1\naws_session_token=TK1',
    fetcher,
  });
  assert.equal(msg, 'Saved AWS account 123456789012');
  const parsed = new URL(calls[0].url);
  assert.equal(parsed.pathname, '/Prod/awsaccount');
  assert.equal(parsed.searchParams.get('aws_access_key'), 'AK1');
  assert.equal(parsed.searchParams.get('aws_secret_access_key'), 'SK1');
  assert.equal(parsed.searchParams.get('aws_session_token'), 'TK1');
  assert.equal(calls[0].init.headers['x-api-key'], 'key-123');
});

test('fetchMarksData loads passed and last failed tests and filterMarksBySource scopes by pack', async () => {
  const fetcher = async url => {
    if (String(url).endsWith('getpassedtest')) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { test: 'stateful:sample:001_sqs', mark: 25, time: '2026-12-11', logUrl: 'https://s3.example/1.html' },
          { test: 'stateful:game01:104_sm', mark: 40, time: '2026-12-11', logUrl: 'javascript:alert(1)' },
        ],
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ test: 'stateful:sample:002_s3', time: '2026-12-11', logUrl: 'https://s3.example/fail.html' }),
    };
  };
  const data = await fetchMarksData({ baseUrl: 'https://example.com/Prod/', apiKey: 'key-123', fetcher });
  assert.equal(data.passed.length, 2);
  assert.equal(data.lastFailed.test, 'stateful:sample:002_s3');
  assert.equal(filterMarksBySource(data.passed, 'sample', [{ id: 'sample' }, { id: 'game01' }]).length, 1);
  assert.equal(safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(safeHttpUrl('https://s3.example/1.html'), 'https://s3.example/1.html');
});

test('resetStudentMarks posts to /resetmarks, clears quest keys, and sets owner reset marker', async () => {
  const local = storage({ filter: 'old-filter', api_key: 'my-key' });
  const sess = storage({
    'aws-warrior:v2:quest': '{"name":"q1"}',
    'aws-warrior:v2:quest:python:sample': '{"name":"q2"}',
  });
  let method = '';
  const result = await resetStudentMarks({
    baseUrl: 'https://example.com/Prod/',
    apiKey: 'my-key',
    storage: local,
    session: sess,
    fetcher: async (_url, init) => {
      method = init.method;
      return { ok: true, status: 200, json: async () => ({ isSuccess: true }) };
    },
  });
  assert.equal(method, 'POST');
  assert.equal(result.isSuccess, true);
  assert.equal(local.getItem('filter'), null);
  assert.equal(sess.getItem('aws-warrior:v2:quest'), null);
  assert.equal(sess.getItem('aws-warrior:v2:quest:python:sample'), null);
  const resetPayload = JSON.parse(local.getItem(MARKS_RESET_KEY));
  assert.ok(resetPayload.stamp);
});

test('in-game Game.prototype.submitKeyDialog handles key-only, key+credentials, invalid credentials, and openMarksDialog', async () => {
  const local = storage();
  const sess = storage({ 'aws-warrior:v2:quest': '{"name":"old"}' });
  const makeEl = (extra = {}) => ({
    hidden: false,
    disabled: false,
    textContent: '',
    value: '',
    href: '',
    children: [],
    classList: {
      set: new Set(),
      toggle(c, f) { if (f === undefined) { this.set.has(c) ? this.set.delete(c) : this.set.add(c); } else if (f) this.set.add(c); else this.set.delete(c); },
      contains(c) { return this.set.has(c); },
    },
    replaceChildren(...nodes) { this.children = nodes; },
    appendChild(node) { this.children.push(node); return node; },
    append(...nodes) { this.children.push(...nodes); },
    focus() {},
    ...extra,
  });

  const keyDialog = { ...makeEl(), open: true, showModal() { this.open = true; }, close() { this.open = false; } };
  const els = {
    'key-dialog': keyDialog,
    'key-button': makeEl(),
    'cancel-key': makeEl(),
    'save-key-submit': makeEl(),
    'api-key': makeEl({ value: 'student-key' }),
    'aws-credentials': makeEl({ value: '' }),
    'aws-credentials-status': makeEl({ hidden: true }),
    'conversation-button': makeEl(),
    'task-dialog': { ...makeEl(), open: false, showModal() { this.open = true; }, close() { this.open = false; } },
    'marks-dialog': { ...makeEl(), open: false, showModal() { this.open = true; }, close() { this.open = false; } },
    'marks-status': makeEl(),
    'marks-summary': makeEl(),
    'marks-source-wrap': makeEl(),
    'marks-source-select': makeEl(),
    'marks-last-failed': makeEl(),
    'marks-last-failed-text': makeEl(),
    'marks-last-failed-log': makeEl(),
    'marks-empty': makeEl(),
    'marks-table-wrap': makeEl(),
    'marks-passed-body': makeEl(),
    'marks-refresh': makeEl(),
    'marks-reset': makeEl(),
  };

  const document = {
    getElementById: id => els[id] || null,
    createElement: tag => makeEl({ tagName: tag.toUpperCase() }),
  };

  let saveCalls = 0;
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: local,
    sessionStorage: sess,
    document,
    window: { dispatchEvent() {} },
    Event: class {},
    baseUrl: 'https://example.com/Prod/',
    QUEST_KEY: 'aws-warrior:v2:quest',
    SOURCE_STORAGE_KEY: 'aws-warrior:python-source',
    saveAwsCredentials: async ({ apiKey, rawCredentials }) => {
      const parsed = extractAWSCredentials(rawCredentials);
      saveCalls++;
      assert.equal(apiKey, 'student-key');
      assert.equal(parsed.aws_access_key_id, 'AK1');
      return 'AWS account linked: 123456789012';
    },
    fetchMarksData: async () => ({
      passed: [{ test: 'stateful:sample:001_sqs', mark: 25, time: '2026-12-11', logUrl: 'https://s3.example/p.html' }],
      lastFailed: { test: 'stateful:sample:002_s3', time: '2026-12-11', logUrl: 'https://s3.example/f.html' },
    }),
    filterMarksBySource,
    _accountSafeHttpUrl: safeHttpUrl,
  });

  const game = {
    api: {
      baseUrl: 'https://example.com/Prod/',
      game: 'sample',
      graderOptions: { backends: [{ id: 'python', sources: [{ id: 'sample', label: 'Sample Pack' }] }] },
    },
    guard: { release() {} },
    dodge: { remaining: 0 },
    status: () => {},
    refreshVoiceWallet: () => {},
    updateKeyButtonState: Game.prototype.updateKeyButtonState,
    loadInGameMarks: Game.prototype.loadInGameMarks,
    renderInGameMarks: Game.prototype.renderInGameMarks,
  };

  // 1. Key-only save closes dialog without calling /awsaccount
  assert.equal(await Game.prototype.submitKeyDialog.call(game), true);
  assert.equal(saveCalls, 0);
  assert.equal(local.getItem('api_key'), 'student-key');
  assert.equal(keyDialog.open, false);

  // 2. Incomplete credentials keep dialog open and show error
  keyDialog.open = true;
  els['aws-credentials'].value = 'aws_access_key_id=ONLY_ONE';
  assert.equal(await Game.prototype.submitKeyDialog.call(game), false);
  assert.equal(keyDialog.open, true);
  assert.equal(els['aws-credentials-status'].hidden, false);
  assert.equal(els['aws-credentials-status'].classList.contains('is-error'), true);

  // 3. Valid key + credentials saves both, clears textarea, and closes dialog
  els['aws-credentials'].value = 'aws_access_key_id=AK1\naws_secret_access_key=SK1\naws_session_token=TK1';
  assert.equal(await Game.prototype.submitKeyDialog.call(game), true);
  assert.equal(saveCalls, 1);
  assert.equal(els['aws-credentials'].value, '');
  assert.equal(keyDialog.open, false);

  await Game.prototype.openMarksDialog.call(game);
  assert.equal(els['marks-dialog'].open, true);
  assert.match(els['marks-summary'].textContent, /Passed missions: 1 · Total marks: 25/);
  assert.equal(els['marks-last-failed'].hidden, false);
  assert.equal(els['marks-passed-body'].children.length, 1);
});

test('standalone index.html, marks.html, and tasks.html wire up module entry points without CRA dependencies', () => {
  const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const marksHtml = readFileSync(new URL('../marks.html', import.meta.url), 'utf8');
  const tasksHtml = readFileSync(new URL('../tasks.html', import.meta.url), 'utf8');
  const gameV2Html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');

  assert.match(indexHtml, /\/marks/);
  assert.match(indexHtml, /\/playground/);
  assert.match(indexHtml, /examMode \? "\.\/tasks\.html" : "\.\/game-v2\.html"/);
  assert.match(marksHtml, /src="\.\/v2\/marks-page\.js\?v=[^"]+"/);
  assert.match(tasksHtml, /src="\.\/v2\/tasks-page\.js\?v=[^"]+"/);
  assert.match(gameV2Html, /id="marks-button"[^>]*>AWS Lab Marks</);
  assert.match(gameV2Html, /id="key-button"[^>]*>Account &amp; Keys</);
  assert.match(gameV2Html, /id="sound-button"[^>]*>Sound: On</);
  assert.match(gameV2Html, /Voice Scores<\/a>/);
  assert.match(gameV2Html, /id="marks-dialog"/);
  assert.match(gameV2Html, /id="aws-credentials"/);
  assert.match(gameV2Html, /id="save-key-submit"[^>]*>Save</);
  assert.doesNotMatch(gameV2Html, /id="save-aws-credentials"/);
  assert.match(gameV2Html, /href="\.\/tasks\.html"/);
});

test('Game.prototype.promptForKeyIfMissing auto-opens key dialog once when api_key is absent and updateKeyButtonState reflects state', () => {
  const store = storage();
  const makeEl = (extra = {}) => ({
    textContent: '',
    value: '',
    classList: {
      set: new Set(),
      toggle(c, f) { if (f === undefined) { this.set.has(c) ? this.set.delete(c) : this.set.add(c); } else if (f) this.set.add(c); else this.set.delete(c); },
      contains(c) { return this.set.has(c); },
    },
    ...extra,
  });
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const els = {
    'key-dialog': dialog,
    'api-key': makeEl(),
    'key-help': makeEl(),
    'key-button': makeEl(),
    'cancel-key': makeEl(),
  };
  const document = {
    getElementById: id => els[id] || null,
    querySelector: sel => (sel === 'dialog[open]' && dialog.open ? dialog : null),
  };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: store,
    document,
  });

  let prompted = 0;
  const game = {
    _initialKeyPrompted: false,
    dodge: { remaining: 0 },
    guard: { release() {} },
    updateKeyButtonState: Game.prototype.updateKeyButtonState,
    showKeyDialog(msg) {
      prompted++;
      dialog.open = true;
      els['key-help'].textContent = msg;
      this.updateKeyButtonState();
    },
  };

  assert.equal(Game.prototype.promptForKeyIfMissing.call(game), true);
  assert.equal(prompted, 1);
  assert.equal(dialog.open, true);
  assert.equal(els['key-button'].classList.contains('needs-key'), true);
  assert.equal(els['key-button'].textContent, 'Set Key & AWS');
  assert.equal(els['cancel-key'].textContent, 'Explore without key');

  // Closing without a key must not auto-pop again in the same session
  dialog.open = false;
  assert.equal(Game.prototype.promptForKeyIfMissing.call(game), false);
  assert.equal(prompted, 1);

  // Saving an API key updates the button label and clears .needs-key
  store.setItem('api_key', 'k-saved');
  Game.prototype.updateKeyButtonState.call(game);
  assert.equal(els['key-button'].classList.contains('needs-key'), false);
  assert.equal(els['key-button'].textContent, 'Account & Keys');
  assert.equal(els['cancel-key'].textContent, 'Close');

  // With a saved key, even a fresh Game instance does not auto-open the dialog
  const gameWithKey = { ...game, _initialKeyPrompted: false };
  assert.equal(Game.prototype.promptForKeyIfMissing.call(gameWithKey), false);
  assert.equal(prompted, 1);
});

test('Three.js 0.118.1 is vendored locally and offline Service Worker excludes API and WebSocket traffic', () => {
  const vendorFiles = [
    '../v2/vendor/three/build/three.module.js',
    '../v2/vendor/three/examples/jsm/loaders/FBXLoader.js',
    '../v2/vendor/three/examples/jsm/loaders/GLTFLoader.js',
    '../v2/vendor/three/examples/jsm/utils/SkeletonUtils.js',
    '../v2/vendor/three/examples/jsm/curves/NURBSCurve.js',
    '../v2/vendor/three/examples/jsm/curves/NURBSUtils.js',
    '../v2/vendor/three/examples/jsm/libs/inflate.module.min.js',
    '../v2/vendor/three/LICENSE',
  ];
  for (const rel of vendorFiles) {
    assert.equal(existsSync(new URL(rel, import.meta.url)), true, `Missing vendored file: ${rel}`);
  }

  const gameV2Html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(gameV2Html, /"\.\/v2\/vendor\/three\/build\/three\.module\.js"/);
  assert.match(gameV2Html, /"\.\/v2\/vendor\/three\/examples\/jsm\/loaders\/FBXLoader\.js"/);
  assert.match(gameV2Html, /"\.\/v2\/vendor\/three\/examples\/jsm\/loaders\/GLTFLoader\.js"/);
  assert.match(gameV2Html, /"\.\/v2\/vendor\/three\/examples\/jsm\/utils\/SkeletonUtils\.js"/);
  assert.match(gameV2Html, /serviceWorker\.register\("\.\/sw\.js"\)/);

  const swJs = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(swJs, /caches\.match/);
  assert.match(swJs, /\/Prod\//);
  assert.match(swJs, /"\/ws"/);
  assert.match(swJs, /cacheFirst/);
});
