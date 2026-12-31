import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHROME_REMINDER_DISMISSED_KEY,
  isGoogleChromeBrowser,
  shouldShowChromeReminder,
  bindChromeReminderBanner,
} from '../v2/browser-reminder.js';

test('isGoogleChromeBrowser distinguishes Chrome (Desktop/Android/iOS) from Edge, Safari, Firefox, Opera, and Brave', () => {
  // Should be recognized as Google Chrome (no reminder)
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36' }), true);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36' }), true);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1' }), true);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36' }), true);

  // Should NOT be recognized as Google Chrome (show soft reminder)
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36 Edg/133.0.0.0' }), false);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15' }), false);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1' }), false);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0' }), false);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36 OPR/116.0.0.0' }), false);
  assert.equal(isGoogleChromeBrowser({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36', brave: {} }), false);
});

test('bindChromeReminderBanner stays hidden on Chrome, shows on Safari/Edge/Firefox, and persists dismissal per session', () => {
  const store = new Map();
  const mockStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const chromeNav = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36' };
  const safariNav = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15' };

  assert.equal(shouldShowChromeReminder({ nav: chromeNav, storage: mockStorage }), false);
  assert.equal(shouldShowChromeReminder({ nav: safariNav, storage: mockStorage }), true);

  const banner = { hidden: true };
  let clickCb = null;
  const closeBtn = { addEventListener: (ev, fn) => { if (ev === 'click') clickCb = fn; } };
  let dismissedCalls = 0;

  const res = bindChromeReminderBanner({
    bannerEl: banner,
    closeEl: closeBtn,
    nav: safariNav,
    storage: mockStorage,
    onDismiss: () => { dismissedCalls += 1; },
  });
  assert.equal(res.shown, true);
  assert.equal(banner.hidden, false);

  clickCb();
  assert.equal(banner.hidden, true);
  assert.equal(dismissedCalls, 1);
  assert.equal(store.get(CHROME_REMINDER_DISMISSED_KEY), '1');
  assert.equal(shouldShowChromeReminder({ nav: safariNav, storage: mockStorage }), false);
});

test('Chrome reminder banner is wired in game-v2.html, voice-practice.html, and all 3 locale JSONs', () => {
  for (const rel of ['../game-v2.html', '../voice-practice.html']) {
    const html = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(html, /id="chrome-reminder-banner"/);
    assert.match(html, /id="chrome-reminder-close"/);
    assert.match(html, /data-i18n="browser\.chromeReminder"/);
    assert.match(html, /https:\/\/www\.google\.com\/chrome\//);
  }
  for (const lang of ['en', 'zh-HK', 'zh-CN']) {
    const json = JSON.parse(readFileSync(new URL(`../v2/locales/${lang}.json`, import.meta.url), 'utf8'));
    assert.ok(json['browser.chromeReminder'] && json['browser.chromeReminder'].includes('Chrome'), `${lang} missing browser.chromeReminder`);
    assert.ok(json['browser.getChrome'], `${lang} missing browser.getChrome`);
    assert.ok(json['browser.dismiss'], `${lang} missing browser.dismiss`);
  }
});

test('Extended Debug Mode supports Settings toggle, ?debug=1/?kbdDebug=1, reliable iOS/desktop Copy, selectable text, and full telemetry', () => {
  const mainSrc = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const cssSrc = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /id="settings-debug-toggle"/);
  assert.match(html, /data-i18n="settings\.debugHud"/);
  assert.match(mainSrc, /\(\?:debug\|kbdDebug\)=1/);
  assert.match(mainSrc, /this\.setDebugHudEnabled =/);
  assert.match(mainSrc, /window\.__awsWarriorDebug = snapshot;/);
  assert.match(mainSrc, /window\.__awsWarriorKbdDebug = snapshot;/);
  assert.match(mainSrc, /id="kbd-debug-copy"/);
  assert.match(mainSrc, /id="kbd-debug-toggle"/);
  assert.match(mainSrc, /document\.execCommand\("copy"\)/);
  assert.match(mainSrc, /window\.getSelection\?\.\(\)/);
  assert.match(mainSrc, /PERF fps:/);
  assert.match(mainSrc, /VOX\s+/);
  assert.match(mainSrc, /SYS\s+ai:/);
  assert.match(mainSrc, /window\.addEventListener\("unhandledrejection"/);
  assert.match(cssSrc, /\.kbd-debug-pill\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(cssSrc, /\.kbd-debug-body\s*\{[^}]*user-select:\s*text/);
  for (const lang of ['en', 'zh-HK', 'zh-CN']) {
    const json = JSON.parse(readFileSync(new URL(`../v2/locales/${lang}.json`, import.meta.url), 'utf8'));
    assert.ok(json['settings.debugHud'], `${lang} missing settings.debugHud`);
  }
});
