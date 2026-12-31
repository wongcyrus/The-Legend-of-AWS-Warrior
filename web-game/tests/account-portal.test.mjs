import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  MARKS_RESET_KEY,
  extractAWSCredentials,
  filterMarksBySource,
  saveAwsCredentials,
  isAwsAccountRejectionMessage,
  clearAllQuestStorage,
  fetchMarksData,
  fetchAwsAccountStatus,
  formatRemainingTime,
  resetStudentMarks,
  resolveActiveLastFailed,
  formatTaskLabel,
  formatTargetEnvironmentLabel,
  resolveRoleArnInput,
  safeHttpUrl,
} from '../v2/account-api.js';
import { bindAwsConnectPanel } from '../v2/aws-connect-ui.js';
import {
  formatVoiceMarkDate,
  describeVoiceActivity,
  filterVoiceActivities,
} from '../v2/voice-marks.js';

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

  const wrapped = extractAWSCredentials([
    'export AWS_ACCESS_KEY_ID="ASIAWRAPPED999"\r',
    "export AWS_SECRET_ACCESS_KEY='sec+ret/999='\r",
    'aws_session_token=FwoGZXIvYXdzE\r',
    '  partTwoWrappedLine+ABC==\r',
    '[other_profile]\r',
    'aws_access_key_id=SHOULD_NOT_WIN',
  ].slice(0, 4).join('\n'));
  assert.deepEqual(wrapped, {
    aws_access_key_id: 'ASIAWRAPPED999',
    aws_secret_access_key: 'sec+ret/999=',
    aws_session_token: 'FwoGZXIvYXdzEpartTwoWrappedLine+ABC==',
  });
  assert.equal(
    isAwsAccountRejectionMessage('The AWS credentials are invalid (InvalidClientTokenId). Copy the full fresh block from AWS Details -> Show after the lab status dot turns green.'),
    true,
  );
});

test('saveAwsCredentials POSTs JSON body to /awsaccount with Authorization Bearer header and zero query params', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), init });
    return { ok: true, status: 200, json: async () => 'Saved AWS account 123456789012' };
  };
  const msg = await saveAwsCredentials({
    baseUrl: 'https://example.com/Prod/',
    idToken: 'jwt-123',
    rawCredentials: 'aws_access_key_id=AK1\naws_secret_access_key=SK1\naws_session_token=TK1',
    fetcher,
  });
  assert.equal(msg, 'Saved AWS account 123456789012');
  const parsed = new URL(calls[0].url);
  assert.equal(parsed.pathname, '/Prod/awsaccount');
  assert.equal(parsed.search, '');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer jwt-123');
  assert.equal(calls[0].init.headers['x-api-key'], undefined);
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    aws_access_key: 'AK1',
    aws_secret_access_key: 'SK1',
    aws_session_token: 'TK1',
  });
});

test('fetchMarksData loads passed and last failed tests and filterMarksBySource scopes by pack', async () => {
  const seenHeaders = [];
  const fetcher = async (url, init) => {
    seenHeaders.push(init?.headers || {});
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
  const data = await fetchMarksData({ baseUrl: 'https://example.com/Prod/', idToken: 'jwt-123', fetcher });
  assert.equal(seenHeaders[0].Authorization, 'Bearer jwt-123');
  assert.equal(seenHeaders[0]['x-api-key'], undefined);
  assert.equal(data.passed.length, 2);
  assert.equal(data.lastFailed.test, 'stateful:sample:002_s3');
  assert.equal(filterMarksBySource(data.passed, 'sample', [{ id: 'sample' }, { id: 'game01' }]).length, 1);
  assert.equal(safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(safeHttpUrl('https://s3.example/1.html'), 'https://s3.example/1.html');
});

test('resetStudentMarks posts to /resetmarks, clears quest keys, and sets owner reset marker', async () => {
  const local = storage({ filter: 'old-filter' });
  const sess = storage({
    'aws-warrior:v2:quest': '{"name":"q1"}',
    'aws-warrior:v2:quest:python:sample': '{"name":"q2"}',
  });
  let method = '';
  let authHeader = '';
  const result = await resetStudentMarks({
    baseUrl: 'https://example.com/Prod/',
    idToken: 'jwt-my-token',
    storage: local,
    session: sess,
    fetcher: async (_url, init) => {
      method = init.method;
      authHeader = init.headers?.Authorization || '';
      return { ok: true, status: 200, json: async () => ({ isSuccess: true }) };
    },
  });
  assert.equal(method, 'POST');
  assert.equal(authHeader, 'Bearer jwt-my-token');
  assert.equal(result.isSuccess, true);
  assert.equal(local.getItem('filter'), null);
  assert.equal(sess.getItem('aws-warrior:v2:quest'), null);
  assert.equal(sess.getItem('aws-warrior:v2:quest:python:sample'), null);
  const resetPayload = JSON.parse(local.getItem(MARKS_RESET_KEY));
  assert.ok(resetPayload.stamp);
});

test('in-game Game.prototype.submitKeyDialog handles key-only, key+credentials, invalid credentials, and openMarksDialog', async () => {
  const local = storage();
  const sess = storage({
    'aws-warrior:v2:quest': '{"name":"old"}',
    'aws-warrior:v2:quest:python:game01': '{"name":"student-a-task","lastLogUrl":"https://s3.example/secret.html"}',
  });
  const makeEl = (extra = {}) => ({
    hidden: false,
    disabled: false,
    textContent: '',
    value: '',
    href: '',
    src: '',
    tabIndex: 0,
    ariaSelected: 'false',
    attributes: {},
    children: [],
    classList: {
      set: new Set(),
      toggle(c, f) { if (f === undefined) { this.set.has(c) ? this.set.delete(c) : this.set.add(c); } else if (f) this.set.add(c); else this.set.delete(c); },
      contains(c) { return this.set.has(c); },
    },
    setAttribute(name, val) { this.attributes[name] = val; },
    toggleAttribute(name, force) {
      if (force) this.attributes[name] = '';
      else delete this.attributes[name];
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
    'grader-mode-picker': makeEl({ hidden: true }),
    'grader-source-group': makeEl({ hidden: true }),
    'grader-source': { ...makeEl(), options: [] },
    'api-key': makeEl({ value: 'student-key' }),
    'aws-credentials': makeEl({ value: '' }),
    'aws-credentials-status': makeEl({ hidden: true }),
    'conversation-button': makeEl(),
    'task-dialog': { ...makeEl(), open: false, showModal() { this.open = true; }, close() { this.open = false; } },
    'marks-dialog': { ...makeEl(), open: false, showModal() { this.open = true; }, close() { this.open = false; } },
    'marks-tab-aws': makeEl({ id: 'marks-tab-aws', ariaSelected: 'true' }),
    'marks-tab-voice': makeEl({ id: 'marks-tab-voice', ariaSelected: 'false' }),
    'marks-panel-aws': makeEl({ hidden: false }),
    'marks-panel-voice': makeEl({ hidden: true }),
    'marks-status': makeEl(),
    'marks-summary': makeEl(),
    'marks-pack-label': makeEl({ hidden: true }),
    'marks-last-failed': makeEl(),
    'marks-last-failed-text': makeEl(),
    'marks-last-failed-log': makeEl(),
    'marks-empty': makeEl(),
    'marks-table-wrap': makeEl(),
    'marks-passed-body': makeEl(),
    'marks-refresh': makeEl(),
    'marks-reset': makeEl(),
    'in-game-voice-status': makeEl({ hidden: true }),
    'in-game-voice-search': makeEl({ value: '' }),
    'in-game-voice-type': makeEl({ value: 'all' }),
    'in-game-voice-filter': makeEl({ value: 'all' }),
    'in-game-voice-wallet': makeEl(),
    'in-game-voice-summary': makeEl(),
    'in-game-voice-count': makeEl(),
    'in-game-voice-empty': makeEl({ hidden: true }),
    'in-game-voice-table-wrap': makeEl({ hidden: true }),
    'in-game-voice-body': makeEl(),
    'in-game-voice-legacy': makeEl({ hidden: true }),
    'in-game-voice-legacy-body': makeEl(),
    'report-dialog': { ...makeEl(), open: false, showModal() { this.open = true; }, close() { this.open = false; } },
    'report-dialog-eyebrow': makeEl(),
    'report-dialog-title': makeEl(),
    'report-status': makeEl({ hidden: true }),
    'report-frame': makeEl(),
    'aws-session-pill': makeEl({ hidden: true }),
    'mission-result-banner': makeEl({ hidden: true }),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-notify': makeEl(),
    'mission-result-open': makeEl({ hidden: true }),
    'mission-result-link': makeEl({ hidden: true }),
  };

  const document = {
    getElementById: id => els[id] || null,
    createElement: tag => makeEl({ tagName: tag.toUpperCase() }),
  };

  let saveCalls = 0;
  let voiceFetchCalls = 0;
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: local,
    sessionStorage: sess,
    document,
    URL,
    window: { dispatchEvent() {} },
    Event: class {},
    baseUrl: 'https://example.com/Prod/',
    QUEST_KEY: 'aws-warrior:v2:quest',
    SOURCE_STORAGE_KEY: 'aws-warrior:python-source',
    clearAllQuestStorage,
    getStoredTokens: () => ({ idToken: 'student-jwt' }),
    getValidIdToken: async () => 'student-jwt',
    getCurrentUser: () => ({ email: 'student@example.edu', isTeacher: false }),
    getTokenIdentity: t => (t ? 'student@example.edu' : ''),
    saveAwsCredentials: async ({ idToken, rawCredentials }) => {
      const parsed = extractAWSCredentials(rawCredentials);
      saveCalls++;
      assert.equal(idToken, 'student-jwt');
      assert.equal(parsed.aws_access_key_id, 'AK1');
      return 'AWS account linked: 123456789012';
    },
    fetchMarksData: async () => ({
      passed: [
        { test: 'stateful:sample:001_sqs', mark: 25, time: '2026-12-11', logUrl: 'https://s3.example/p.html' },
        { test: 'stateful:game01:104_secretsmanager', mark: 40, time: '2026-12-11', logUrl: 'https://s3.example/g1.html' },
      ],
      lastFailed: { test: 'stateful:sample:002_s3', time: '2026-12-11', logUrl: 'https://s3.example/f.html' },
    }),
    fetchAwsAccountStatus: async () => ({
      status: 'valid',
      accountId: '123456789012',
      isTemporary: true,
      estimatedRemainingSeconds: 12600,
      checkedAtMs: Date.now(),
    }),
    formatRemainingTime,
    fetchVoiceMarksData: async () => {
      voiceFetchCalls++;
      return {
        wallet: { balance: 35, max: 100, earned: 40, spent: 5, revision: 2 },
        services: ['Amazon S3', 'Amazon EC2', 'AWS IAM', 'Amazon VPC', 'AWS Lambda', 'Amazon DynamoDB'].map((label, i) => ({
          label,
          completed: i === 0,
          completedAt: i === 0 ? 1793191336 : null,
        })),
        activities: [
          { activityId: 's3-1', serviceId: 's3', label: 'Amazon S3', round: 1, completed: true, bestScore: 92, latestScore: 92, feedback: 'Great explanation.', mpAwarded: 15, completedAt: 1793191336 },
          { activityId: 'qa:ec2:size', serviceId: 'ec2', label: 'Amazon EC2', type: 'question_answer', title: 'Right-sizing', round: 1, completed: false, bestScore: 45, latestScore: 45, feedback: 'Mention t4g.', mpAwarded: 0, completedAt: null, available: true, exhausted: false },
        ],
      };
    },
    formatVoiceMarkDate,
    describeVoiceActivity,
    filterVoiceActivities,
    filterMarksBySource,
    resolveActiveLastFailed,
    formatTaskLabel,
    _accountSafeHttpUrl: safeHttpUrl,
  });

  const setSources = [];
  const game = {
    api: {
      baseUrl: 'https://example.com/Prod/',
      game: 'sample',
      setSource: opts => { setSources.push(opts.source); game.api.game = opts.source; },
      fetchGraderOptions: async () => ({
        backends: [{
          id: 'python',
          sources: [
            { id: 'sample', label: 'AWS Sample Pack' },
            { id: 'game01', label: 'AWS Fundamentals (game01)' },
          ],
        }],
        defaultSource: 'sample',
      }),
      graderOptions: {
        backends: [{
          id: 'python',
          sources: [
            { id: 'sample', label: 'AWS Sample Pack' },
            { id: 'game01', label: 'AWS Fundamentals (game01)' },
          ],
        }],
      },
    },
    guard: { release() {} },
    dodge: { remaining: 0 },
    status: () => {},
    refreshVoiceWallet: () => {},
    refreshGraderModePicker: async overrideKey => {
      const opts = await game.api.fetchGraderOptions(overrideKey);
      const srcs = opts.backends[0].sources;
      els['grader-source'].options = srcs.map(s => ({ value: s.id }));
      els['grader-source'].value = 'sample';
      els['grader-mode-picker'].hidden = false;
      els['grader-source-group'].hidden = false;
      return srcs;
    },
    updateKeyButtonState: Game.prototype.updateKeyButtonState,
    getAuthToken: Game.prototype.getAuthToken,
    getAuthIdentity: Game.prototype.getAuthIdentity,
    getFreshIdToken: Game.prototype.getFreshIdToken,
    getRemainingAwsSessionSeconds: Game.prototype.getRemainingAwsSessionSeconds,
    renderAwsSessionStatus: Game.prototype.renderAwsSessionStatus,
    checkAwsCredentialStatus: Game.prototype.checkAwsCredentialStatus,
    selectMarksTab: Game.prototype.selectMarksTab,
    loadInGameMarks: Game.prototype.loadInGameMarks,
    renderInGameMarks: Game.prototype.renderInGameMarks,
    loadInGameVoiceMarks: Game.prototype.loadInGameVoiceMarks,
    renderInGameVoiceMarks: Game.prototype.renderInGameVoiceMarks,
    _safeHttpUrl: Game.prototype._safeHttpUrl,
    _resolveReportUrl: Game.prototype._resolveReportUrl,
    openReportDialog: Game.prototype.openReportDialog,
  };

  // 1a. When multiple Lab Packs exist and none is saved yet, first Save pauses to let student pick Lab Pack
  assert.equal(await Game.prototype.submitKeyDialog.call(game), false);
  assert.equal(keyDialog.open, true);
  assert.equal(els['grader-mode-picker'].hidden, false);
  assert.match(els['aws-credentials-status'].textContent, /Choose your Lab Pack/);

  // 1b. Student picks game01 and clicks Save -> saves game01 and closes dialog cleanly
  els['grader-source'].value = 'game01';
  assert.equal(await Game.prototype.submitKeyDialog.call(game), true);
  assert.equal(saveCalls, 0);
  assert.equal(local.getItem('api_key'), null);
  assert.equal(local.getItem('aws-warrior:python-source'), 'game01');
  assert.equal(setSources.at(-1), 'game01');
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

  // 4. My Marks scopes AWS Labs strictly to active Lab Pack (game01), with 4 columns and no "All Lab Packs"
  await Game.prototype.openMarksDialog.call(game);
  assert.equal(els['marks-dialog'].open, true);
  assert.equal(els['marks-pack-label'].hidden, false);
  assert.equal(els['marks-pack-label'].textContent, 'Lab Pack: AWS Fundamentals (game01)');
  assert.match(els['marks-summary'].textContent, /1 passed · 40 total marks/);
  assert.equal(els['marks-last-failed'].hidden, true);
  assert.equal(els['marks-passed-body'].children.length, 1);
  assert.equal(els['marks-passed-body'].children[0].children.length, 4);
  assert.equal(els['marks-reset'].hidden, false);

  // Clicking the row's S3 report opens in-game #report-dialog without opening a new tab
  const firstRowReportLink = els['marks-passed-body'].children[0].children[3].children[0];
  assert.equal(firstRowReportLink.target, undefined);
  let prevented = false;
  firstRowReportLink.onclick({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(els['report-dialog'].open, true);
  assert.equal(els['report-frame'].attributes.sandbox, 'allow-scripts allow-same-origin');
  assert.equal(els['report-frame'].src, 'https://s3.example/g1.html');

  // Unsafe javascript: report URLs are rejected
  assert.equal(Game.prototype.openReportDialog.call(game, 'javascript:alert(1)', 'Bad'), false);

  // 5. Switching to Voice Scores tab loads voice scores, hides Reset Marks, and supports local filtering
  Game.prototype.selectMarksTab.call(game, 'voice');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(voiceFetchCalls, 1);
  assert.equal(els['marks-panel-aws'].hidden, true);
  assert.equal(els['marks-panel-voice'].hidden, false);
  assert.equal(els['marks-reset'].hidden, true);
  assert.match(els['in-game-voice-wallet'].textContent, /MP: 35 \/ 100/);
  assert.equal(els['in-game-voice-body'].children.length, 2);

  els['in-game-voice-type'].value = 'question_answer';
  Game.prototype.renderInGameVoiceMarks.call(game);
  assert.equal(els['in-game-voice-body'].children.length, 1);

  Game.prototype.selectMarksTab.call(game, 'aws');
  assert.equal(els['marks-panel-aws'].hidden, false);
  assert.equal(els['marks-panel-voice'].hidden, true);
  assert.equal(els['marks-reset'].hidden, false);
});

test('standalone index.html, marks.html, and tasks.html wire up module entry points without CRA dependencies', () => {
  const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const marksHtml = readFileSync(new URL('../marks.html', import.meta.url), 'utf8');
  const tasksHtml = readFileSync(new URL('../tasks.html', import.meta.url), 'utf8');
  const gameV2Html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const styleCss = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');

  assert.match(indexHtml, /\/marks/);
  assert.match(indexHtml, /\/playground/);
  assert.match(indexHtml, /examMode \? "\.\/tasks\.html" : "\.\/game-v2\.html"/);
  assert.match(marksHtml, /src="\.\/v2\/marks-page\.js\?v=[^"]+"/);
  assert.match(tasksHtml, /src="\.\/v2\/tasks-page\.js\?v=[^"]+"/);
  assert.match(gameV2Html, /id="marks-button"[^>]*>My Marks</);
  assert.match(gameV2Html, /id="key-button"[^>]*>.*id="key-button-label"[^>]*>Sign In</);
  assert.match(gameV2Html, /id="auth-signin-btn"/);
  assert.match(gameV2Html, /id="auth-signout-btn"/);
  assert.match(gameV2Html, /id="sound-button"[^>]*>Sound: On</);
  assert.match(gameV2Html, /id="marks-dialog"/);
  assert.match(gameV2Html, /id="aws-session-pill"/);
  assert.match(gameV2Html, /id="marks-pack-label"/);
  assert.doesNotMatch(gameV2Html, /id="marks-source-select"/);
  assert.doesNotMatch(gameV2Html, /All Lab Packs/);
  assert.match(gameV2Html, /id="marks-tab-aws"/);
  assert.match(gameV2Html, /id="marks-tab-voice"/);
  assert.match(gameV2Html, /id="report-dialog"[^>]*closedby="any"/);
  assert.match(gameV2Html, /id="report-frame"[^>]*sandbox="allow-scripts allow-same-origin"/);
  assert.doesNotMatch(gameV2Html, /AWS PROJECT MARKS/);
  assert.doesNotMatch(gameV2Html, /Open in Tab/);
  assert.doesNotMatch(gameV2Html, /id="marks-refresh"/);
  assert.match(gameV2Html, /id="aws-credentials"/);
  assert.match(gameV2Html, /class="aws-account-warning"[^>]*data-i18n="key\.noRealCardWarning"/);
  assert.match(tasksHtml, /class="aws-account-warning"[^>]*data-i18n="key\.noRealCardWarning"/);
  assert.match(marksHtml, /class="aws-account-warning"[^>]*data-i18n="key\.noRealCardWarning"/);
  assert.match(gameV2Html, /id="save-key-submit"[^>]*>Save</);
  assert.doesNotMatch(gameV2Html, /id="save-aws-credentials"/);
  assert.match(gameV2Html, /href="\.\/tasks\.html"/);

  // Only external third-party links (AWS docs, AWS CloudFormation quick-create, Kenney/CC0, and Chrome download) may open in a new tab
  const blankLinks = [...gameV2Html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)].map(m => m[0]);
  assert.equal(blankLinks.length, 4);
  assert.ok(blankLinks.some(tag => /id="service-source"/.test(tag)));
  assert.ok(blankLinks.some(tag => /id="aws-quick-create-link"/.test(tag)));
  assert.ok(blankLinks.some(tag => /kenney\.nl/.test(tag)));
  assert.ok(blankLinks.some(tag => /google\.com\/chrome/.test(tag)));

  // Modern CSS dialog scroll containment and single-scroll modal layout
  assert.match(styleCss, /dialog:modal\s*\{\s*overscroll-behavior:\s*contain/);
  assert.match(styleCss, /dialog::backdrop\s*\{[^}]*overflow:\s*hidden;\s*overscroll-behavior:\s*contain/);
  assert.match(styleCss, /\.task-dialog\[open\]\s*\{[^}]*overflow:\s*hidden/);
  assert.match(styleCss, /\.report-dialog\[open\]\s*\{[^}]*overflow:\s*hidden/);
  assert.match(styleCss, /@container\s*\(width < 700px\)/);
});

test('fetchAwsAccountStatus and checkAwsCredentialStatus alert on expiry and show time remaining', async () => {
  assert.equal(formatRemainingTime(12600), '3h 30m');
  assert.equal(formatRemainingTime(900), '15m');
  assert.equal(formatRemainingTime(30), '<1m');
  assert.equal(formatRemainingTime(0), '0m');

  const validRes = await fetchAwsAccountStatus({
    baseUrl: 'https://example.com/Prod/',
    idToken: 'jwt-1',
    fetcher: async (url, init) => {
      assert.equal(new URL(url).searchParams.get('action'), 'status');
      assert.equal(init.headers.Authorization, 'Bearer jwt-1');
      assert.equal(init.headers['x-api-key'], undefined);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'valid',
          accountId: '111122223333',
          isTemporary: true,
          estimatedRemainingSeconds: 12600,
        }),
      };
    },
  });
  assert.equal(validRes.status, 'valid');
  assert.equal(validRes.estimatedRemainingSeconds, 12600);

  const unauthRes = await fetchAwsAccountStatus({
    baseUrl: 'https://example.com/Prod/',
    idToken: 'jwt-expired',
    fetcher: async () => ({ ok: false, status: 401 }),
  });
  assert.equal(unauthRes.status, 'unauthenticated');

  const local = storage();
  const makeEl = (extra = {}) => {
    const classes = new Set();
    return {
      hidden: true,
      textContent: '',
      title: '',
      classList: {
        add(...n) { n.forEach(x => classes.add(x)); },
        remove(...n) { n.forEach(x => classes.delete(x)); },
        contains(x) { return classes.has(x); },
      },
      ...extra,
    };
  };
  const els = {
    'aws-session-pill': makeEl(),
    'aws-credentials-status': makeEl(),
    'key-dialog': { open: false },
    'mission-result-banner': makeEl(),
    'mission-result-badge': makeEl(),
    'mission-result-title': makeEl(),
    'mission-result-detail': makeEl(),
    'mission-result-notify': makeEl(),
    'mission-result-open': makeEl(),
    'mission-result-link': makeEl(),
  };
  let mockStatus = { status: 'valid', accountId: '111122223333', isTemporary: true, estimatedRemainingSeconds: 12600, checkedAtMs: Date.now() };
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: local,
    document: { getElementById: id => els[id] || null },
    baseUrl: 'https://example.com/Prod/',
    fetchAwsAccountStatus: async () => mockStatus,
    formatRemainingTime,
    getStoredTokens: () => ({ idToken: 'jwt-1' }),
    getValidIdToken: async () => 'jwt-1',
    getCurrentUser: () => ({ email: 'student@example.edu' }),
    getTokenIdentity: () => 'student@example.edu',
    setInterval: () => 0,
  });

  const statuses = [];
  const game = {
    api: { baseUrl: 'https://example.com/Prod/' },
    status: msg => statuses.push(msg),
    stopGradingClock: () => {},
    getAuthToken: Game.prototype.getAuthToken,
    getAuthIdentity: Game.prototype.getAuthIdentity,
    getFreshIdToken: Game.prototype.getFreshIdToken,
    getRemainingAwsSessionSeconds: Game.prototype.getRemainingAwsSessionSeconds,
    renderAwsSessionStatus: Game.prototype.renderAwsSessionStatus,
    showMissionBanner: Game.prototype.showMissionBanner,
    checkAwsCredentialStatus: Game.prototype.checkAwsCredentialStatus,
  };

  // 1. Valid temporary credentials -> emerald pill with ~3h 30m
  await Game.prototype.checkAwsCredentialStatus.call(game, { alertOnExpired: true });
  assert.equal(els['aws-session-pill'].hidden, false);
  assert.equal(els['aws-session-pill'].classList.contains('is-valid'), true);
  assert.equal(els['aws-session-pill'].textContent, 'AWS: ~3h 30m');
  assert.equal(els['mission-result-banner'].hidden, true);

  // 2. Expiring soon (15m) -> amber pill
  mockStatus = { status: 'valid', accountId: '111122223333', isTemporary: true, estimatedRemainingSeconds: 900, checkedAtMs: Date.now() };
  await Game.prototype.checkAwsCredentialStatus.call(game, { alertOnExpired: true });
  assert.equal(els['aws-session-pill'].classList.contains('is-expiring'), true);
  assert.equal(els['aws-session-pill'].textContent, 'AWS: ~15m left');

  // 3. Expired -> red pill + alert banner with Update AWS Key button
  mockStatus = { status: 'expired', accountId: '111122223333', isTemporary: true, estimatedRemainingSeconds: 0, checkedAtMs: Date.now() };
  await Game.prototype.checkAwsCredentialStatus.call(game, { alertOnExpired: true });
  assert.equal(els['aws-session-pill'].classList.contains('is-expired'), true);
  assert.equal(els['aws-session-pill'].textContent, 'Reconnect AWS');
  assert.equal(els['mission-result-banner'].hidden, false);
  assert.equal(els['mission-result-badge'].textContent, 'AWS KEY EXPIRED');
  assert.equal(els['mission-result-open'].textContent, 'Update AWS Key');
  assert.match(statuses.at(-1), /expired/i);

  // 4. Missing -> red Connect AWS pill
  mockStatus = { status: 'missing', accountId: '', isTemporary: false, estimatedRemainingSeconds: null, checkedAtMs: Date.now() };
  await Game.prototype.checkAwsCredentialStatus.call(game, { alertOnExpired: true });
  assert.equal(els['aws-session-pill'].classList.contains('is-missing'), true);
  assert.equal(els['aws-session-pill'].textContent, 'Connect AWS');

  // 5. Cross-Account Role valid -> emerald AWS: Role ✓ pill
  mockStatus = { status: 'valid', accountId: '123456789012', authMode: 'cross_account_role', isTemporary: false, estimatedRemainingSeconds: null, checkedAtMs: Date.now() };
  await Game.prototype.checkAwsCredentialStatus.call(game, { alertOnExpired: true });
  assert.equal(els['aws-session-pill'].classList.contains('is-valid'), true);
  assert.equal(els['aws-session-pill'].textContent, 'AWS: Role ✓');
});

test('Game.prototype.promptForKeyIfMissing auto-opens key dialog once when signed out and updateKeyButtonState reflects state', () => {
  const store = storage();
  let storedToken = '';
  let currentUser = null;
  const makeEl = (extra = {}) => ({
    textContent: '',
    value: '',
    title: '',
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
    getStoredTokens: () => (storedToken ? { idToken: storedToken } : null),
    getCurrentUser: () => currentUser,
  });

  let prompted = 0;
  const game = {
    _initialKeyPrompted: false,
    dodge: { remaining: 0 },
    guard: { release() {} },
    getAuthToken: Game.prototype.getAuthToken,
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
  assert.equal(els['key-button'].textContent, 'Sign In');
  assert.equal(els['cancel-key'].textContent, 'Explore without signing in');

  // Closing without signing in must not auto-pop again in the same session
  dialog.open = false;
  assert.equal(Game.prototype.promptForKeyIfMissing.call(game), false);
  assert.equal(prompted, 1);

  // Signing in updates the button label and clears .needs-key
  storedToken = 'jwt-saved';
  currentUser = { email: 'alice@example.edu' };
  Game.prototype.updateKeyButtonState.call(game);
  assert.equal(els['key-button'].classList.contains('needs-key'), false);
  assert.equal(els['key-button'].textContent, 'Account');
  assert.equal(els['cancel-key'].textContent, 'Close');

  // When signed in, even a fresh Game instance does not auto-open the dialog
  const gameWithSession = { ...game, _initialKeyPrompted: false };
  assert.equal(Game.prototype.promptForKeyIfMissing.call(gameWithSession), false);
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

test('resolveActiveLastFailed suppresses already-passed failures and formatTaskLabel strips prefixes', () => {
  assert.equal(formatTaskLabel('stateful:sample:003_lambda_dynamodb_debug'), '003 lambda dynamodb debug');
  assert.equal(formatTaskLabel('plain_task'), 'plain task');

  const failed = { test: 'stateful:sample:003_lambda_dynamodb_debug', time: '2026-12-11T06:00:02', logUrl: 'https://s3/f.html' };
  const passedBefore = [{ test: 'stateful:sample:001_sqs_queue_basic', mark: 25 }];
  assert.deepEqual(resolveActiveLastFailed(failed, passedBefore), failed);

  const passedAfter = [...passedBefore, { test: 'stateful:sample:003_lambda_dynamodb_debug', mark: 40 }];
  assert.equal(resolveActiveLastFailed(failed, passedAfter), null);
});

test('saveAwsCredentials rejects HTTP 200 business rejections and submitKeyDialog keeps key-dialog open with error', async () => {
  const validRaw = 'aws_access_key_id=AK1\naws_secret_access_key=SK1\naws_session_token=TK1';

  for (const okMsg of [
    'Your AWS account is 111122223333 and newly registered.',
    'Your AWS account is 111122223333 and updated your key.',
  ]) {
    assert.equal(isAwsAccountRejectionMessage(okMsg), false);
    const res = await saveAwsCredentials({
      baseUrl: 'https://example.com/Prod/',
      idToken: 'jwt-123',
      rawCredentials: validRaw,
      fetcher: async () => ({ ok: true, status: 200, json: async () => okMsg }),
    });
    assert.equal(res, okMsg);
  }

  for (const rejectMsg of [
    'The AWS credentials are expired',
    'Your AWS account is 721224964012 and not allowed to share aws account.',
    'Your AWS account is 999988887777 and not allowed change aws account.',
    'Your AWS account is 111122223333 and not registered.',
  ]) {
    assert.equal(isAwsAccountRejectionMessage(rejectMsg), true);
    await assert.rejects(
      saveAwsCredentials({
        baseUrl: 'https://example.com/Prod/',
        idToken: 'jwt-123',
        rawCredentials: validRaw,
        fetcher: async () => ({ ok: true, status: 200, json: async () => rejectMsg }),
      }),
      new RegExp(rejectMsg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    );
  }

  await assert.rejects(
    saveAwsCredentials({
      baseUrl: 'https://example.com/Prod/',
      idToken: 'jwt-123',
      rawCredentials: validRaw,
      fetcher: async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: 'Account binding conflict' }) }),
    }),
    /Account binding conflict/,
  );

  // Verify Game.prototype.submitKeyDialog keeps #key-dialog open and preserves credentials when HTTP 200 rejects
  const makeEl = (extra = {}) => ({
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); },
      remove(...cs) { cs.forEach(c => this.set.delete(c)); },
      toggle(c, on) { if (on === undefined ? !this.set.has(c) : on) this.set.add(c); else this.set.delete(c); },
      contains(c) { return this.set.has(c); },
    },
    focus() {},
    ...extra,
  });
  const keyDialog = { ...makeEl(), open: true, showModal() { this.open = true; }, close() { this.open = false; } };
  const els = {
    'key-dialog': keyDialog,
    'aws-credentials': makeEl({ value: validRaw }),
    'aws-credentials-status': makeEl({ hidden: true }),
    'save-key-submit': makeEl(),
    'grader-mode-picker': makeEl({ hidden: false }),
    'grader-source': { ...makeEl(), value: 'sample', options: [{ value: 'sample' }] },
  };
  const sharedRejection = 'Your AWS account is 721224964012 and not allowed to share aws account.';
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    localStorage: storage({ 'aws-warrior:python-source': 'sample' }),
    sessionStorage: storage(),
    document: { getElementById: id => els[id] || null },
    URL,
    window: { dispatchEvent() {} },
    Event: class {},
    baseUrl: 'https://example.com/Prod/',
    SOURCE_STORAGE_KEY: 'aws-warrior:python-source',
    getValidIdToken: async () => 'student1-jwt',
    saveAwsCredentials: args => saveAwsCredentials({
      ...args,
      fetcher: async () => ({ ok: true, status: 200, json: async () => sharedRejection }),
    }),
  });
  const game = {
    api: { baseUrl: 'https://example.com/Prod/', setSource() {} },
    renderer: { domElement: { focus() {} } },
    getFreshIdToken: async () => 'student1-jwt',
    refreshVoiceWallet() {},
    updateKeyButtonState() {},
    syncProgress() {},
    showQuest() {},
    status() {},
    checkAwsCredentialStatus() {},
  };

  const ok = await Game.prototype.submitKeyDialog.call(game);
  assert.equal(ok, false);
  assert.equal(keyDialog.open, true);
  assert.equal(els['aws-credentials'].value, validRaw);
  assert.equal(els['aws-credentials-status'].hidden, false);
  assert.equal(els['aws-credentials-status'].classList.contains('is-error'), true);
  assert.equal(els['aws-credentials-status'].textContent, sharedRejection);
  assert.equal(els['save-key-submit'].disabled, false);
});

test('extractAWSCredentials and saveAwsCredentials support tokenless AKIA keys and Cross-Account Role ARNs without breaking ASIA rules', async () => {
  // 1. Tokenless AKIA permanent IAM key succeeds
  const sampleAkiaKey = ['AKIA', 'UNITTEST00000001'].join('');
  const sampleSecret = ['unit-test-secret', 'placeholder-0001'].join('-');
  const akia = extractAWSCredentials(`aws_access_key_id=${sampleAkiaKey}\naws_secret_access_key=${sampleSecret}`);
  assert.deepEqual(akia, {
    aws_access_key_id: sampleAkiaKey,
    aws_secret_access_key: sampleSecret,
    aws_session_token: '',
  });

  // 2. ASIA key without session token still throws
  const sampleAsiaKey = ['ASIA', 'UNITTEST00000001'].join('');
  assert.throws(() => extractAWSCredentials(`aws_access_key_id=${sampleAsiaKey}\naws_secret_access_key=${sampleSecret}`));

  // 3. Direct Cross-Account Role ARN or 12-digit AWS Account ID paste
  const roleArn = 'arn:aws:iam::123456789012:role/AwsWarriorGraderRole';
  const roleParsed = extractAWSCredentials(roleArn);
  assert.deepEqual(roleParsed, { role_arn: roleArn });
  assert.equal(resolveRoleArnInput('1234-5678-9012'), roleArn);
  assert.equal(resolveRoleArnInput('1234 5678 9012'), roleArn);
  assert.equal(resolveRoleArnInput('123456789012'), roleArn);
  assert.equal(resolveRoleArnInput('not-an-account'), '');
  assert.deepEqual(extractAWSCredentials('1234-5678-9012'), { role_arn: roleArn });

  // 4. Key-value Role ARN + invalid role prefix rejected
  const roleKv = extractAWSCredentials(`GraderRoleArn = ${roleArn}\nLabRoleArn = arn:aws:iam::123456789012:role/LabRole`);
  assert.deepEqual(roleKv, { role_arn: roleArn, lab_role_arn: 'arn:aws:iam::123456789012:role/LabRole' });
  assert.throws(() => extractAWSCredentials('role_arn=arn:aws:iam::123456789012:role/AdminRole'));

  // 5. saveAwsCredentials sends { role_arn } payload for cross-account role
  const capturedBodies = [];
  await saveAwsCredentials({
    baseUrl: 'https://example.com/Prod/',
    idToken: 'jwt-bob',
    rawCredentials: roleArn,
    fetcher: async (_url, opts) => {
      capturedBodies.push(JSON.parse(opts.body));
      return { ok: true, status: 200, async json() { return 'Your AWS account is 123456789012 and newly registered.'; } };
    },
  });
  assert.deepEqual(capturedBodies[0], { role_arn: roleArn });

  // 6. formatTargetEnvironmentLabel + UI & template files exist
  assert.equal(formatTargetEnvironmentLabel('aws_academy'), 'AWS Academy');
  assert.equal(formatTargetEnvironmentLabel('aws_free_plan'), 'AWS Free Plan');
  assert.equal(formatTargetEnvironmentLabel('any'), 'Any AWS');
  assert.equal(existsSync(new URL('../resources/templates/account-b-role.cfn.yaml', import.meta.url)), true);
  const gameHtml = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(gameHtml, /id="aws-role-onboarding"/);
  assert.match(gameHtml, /id="aws-tab-academy"/);
  assert.match(gameHtml, /id="aws-tab-role"/);
  assert.match(gameHtml, /id="aws-role-input"/);
  assert.match(gameHtml, /id="aws-connected-card"/);
  assert.match(readFileSync(new URL('../admin.html', import.meta.url), 'utf8'), /id="pack-upload-target-env"/);
});

test('bindAwsConnectPanel switches tabs, auto-selects from Lab Pack env, previews Account ID -> Role ARN, and collapses editor when connected', () => {
  const makeNode = (extra = {}) => {
    const listeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    return {
      hidden: false,
      value: '',
      textContent: '',
      href: '',
      tabIndex: 0,
      ariaSelected: 'false',
      focused: false,
      focus() { this.focused = true; },
      addEventListener(type, fn) { listeners.set(type, fn); },
      dispatch(type, evt = {}) { listeners.get(type)?.(evt); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k); },
      removeAttribute(k) { attrs.delete(k); },
      toggleAttribute(k, f) { if (f) attrs.set(k, ''); else attrs.delete(k); },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      ...extra,
    };
  };

  const tabAcademy = makeNode();
  const tabRole = makeNode();
  const panelAcademy = makeNode();
  const panelRole = makeNode({ hidden: true });
  const academyInput = makeNode();
  const roleInput = makeNode();
  const rolePreview = makeNode({ hidden: true });
  const iamKeyInput = makeNode();
  const connectedCard = makeNode({ hidden: true });
  const connectedTitle = makeNode();
  const connectedSubtitle = makeNode();
  const changeConnBtn = makeNode();
  const editorWrap = makeNode();
  const quickCreateLink = makeNode();
  const graderAccountEl = makeNode();
  const externalIdEl = makeNode();
  const mismatchHintEl = makeNode({ hidden: true });

  const ui = bindAwsConnectPanel({
    tabAcademy,
    tabRole,
    panelAcademy,
    panelRole,
    academyInput,
    roleInput,
    rolePreview,
    iamKeyInput,
    connectedCard,
    connectedTitle,
    connectedSubtitle,
    changeConnBtn,
    editorWrap,
    quickCreateLink,
    graderAccountEl,
    externalIdEl,
    mismatchHintEl,
  });

  // Auto-selects Role tab when pack requires aws_free_plan
  ui.setPackEnvironment('aws_free_plan');
  assert.equal(ui.getActiveTab(), 'role');
  assert.equal(panelRole.hidden, false);
  assert.equal(panelAcademy.hidden, true);
  assert.equal(mismatchHintEl.hidden, true);

  // Live preview turns 12-digit Account ID into Role ARN
  roleInput.value = '1234-5678-9012';
  roleInput.dispatch('input');
  assert.equal(rolePreview.hidden, false);
  assert.match(rolePreview.textContent, /arn:aws:iam::123456789012:role\/AwsWarriorGraderRole/);
  assert.equal(ui.getRawCredentialsToSubmit().raw, 'arn:aws:iam::123456789012:role/AwsWarriorGraderRole');

  // Connected Role state shows summary card and collapses editor until Change Connection clicked
  ui.renderConnectionState({
    status: 'valid',
    accountId: '123456789012',
    authMode: 'cross_account_role',
    graderAccountId: '111964674713',
    externalId: 'awswarrior-abc123',
    quickCreateUrl: 'https://console.aws.amazon.com/cloudformation/home',
  }, { signedIn: true });
  assert.equal(connectedCard.hidden, false);
  assert.equal(editorWrap.hidden, true);
  assert.match(connectedTitle.textContent, /123456789012/);
  assert.match(connectedSubtitle.textContent, /Never expires/);
  assert.equal(graderAccountEl.textContent, '111964674713');
  assert.equal(externalIdEl.textContent, 'awswarrior-abc123');

  changeConnBtn.dispatch('click');
  assert.equal(editorWrap.hidden, false);

  // Switching to Academy tab while Free Plan pack is selected displays mismatch hint
  tabAcademy.dispatch('click');
  assert.equal(ui.getActiveTab(), 'academy');
  assert.equal(mismatchHintEl.hidden, false);
});
