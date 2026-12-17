import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import {
  LANG_STORAGE_KEY,
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  normalizeLanguage,
  readSavedLanguage,
  saveLanguageChoice,
  getLanguage,
  registerLocale,
  hasLocaleLoaded,
  interpolate,
  t,
  loadLocale,
  applyTranslations,
  setLanguage,
  populateLanguageSelect,
  bindLanguageSelectors,
  initI18n,
  resetI18nForTests,
} from '../v2/i18n.js';

const HTML_FILES = [
  '../game-v2.html',
  '../index.html',
  '../tasks.html',
  '../marks.html',
  '../voice-marks.html',
  '../voice-practice.html',
  '../admin.html',
];

function extractPlaceholders(str) {
  return [...String(str).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
}

function makeFakeElement(tagName, attrs = {}, text = '') {
  const attributes = new Map(Object.entries(attrs));
  const dataset = {};
  for (const [k, v] of attributes.entries()) {
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      dataset[camel] = v;
    }
  }
  const listeners = new Map();
  const children = [];
  return {
    tagName: tagName.toUpperCase(),
    dataset,
    textContent: text,
    innerHTML: text,
    title: attrs.title || '',
    placeholder: attrs.placeholder || '',
    value: attrs.value || '',
    children,
    attributes,
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
    setAttribute(name, val) { attributes.set(name, String(val)); },
    replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of listeners.get(evt.type) || []) fn(evt);
    },
    blur() {},
  };
}

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

test('locale bundles exist for every SUPPORTED_LANGUAGES entry with 100% key and placeholder parity', () => {
  assert.ok(SUPPORTED_LANGUAGES.length >= 3, 'Expected at least en, zh-HK, zh-CN');
  assert.equal(SUPPORTED_LANGUAGES[0].id, DEFAULT_LANGUAGE);

  const bundles = new Map();
  for (const lang of SUPPORTED_LANGUAGES) {
    const raw = readFileSync(new URL(`../v2/locales/${lang.id}.json`, import.meta.url), 'utf8');
    const json = JSON.parse(raw);
    assert.equal(typeof json, 'object');
    assert.ok(Object.keys(json).length >= 300, `Expected full bundle for ${lang.id}`);
    bundles.set(lang.id, json);
  }

  const en = bundles.get(DEFAULT_LANGUAGE);
  const enKeys = Object.keys(en).sort();

  for (const [id, dict] of bundles.entries()) {
    const keys = Object.keys(dict).sort();
    const missing = enKeys.filter(k => !Object.hasOwn(dict, k));
    const extra = keys.filter(k => !Object.hasOwn(en, k));
    assert.deepEqual(missing, [], `${id}.json is missing keys from en.json`);
    assert.deepEqual(extra, [], `${id}.json has extra keys not in en.json`);

    for (const key of enKeys) {
      assert.equal(typeof dict[key], 'string', `${id}.json key ${key} must be a string`);
      assert.ok(dict[key].trim().length > 0, `${id}.json key ${key} must not be empty`);
      assert.deepEqual(
        extractPlaceholders(dict[key]),
        extractPlaceholders(en[key]),
        `Placeholder mismatch for key "${key}" in ${id}.json`,
      );
    }
  }
});

test('every data-i18n* key across all HTML pages exists in en.json and every portal has a language switcher', () => {
  const en = JSON.parse(readFileSync(new URL('../v2/locales/en.json', import.meta.url), 'utf8'));
  const attrRe = /data-i18n(?:-(?:html|title|placeholder|aria-label))?="([^"]+)"/g;

  for (const rel of HTML_FILES) {
    const html = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(html, /data-lang-select/, `${rel} should include a language selector`);
    const matches = [...html.matchAll(attrRe)];
    assert.ok(matches.length > 0, `${rel} should contain data-i18n attributes`);
    const unknown = [];
    for (const [, key] of matches) {
      if (!Object.hasOwn(en, key)) unknown.push(key);
    }
    assert.deepEqual(unknown, [], `${rel} references unknown i18n keys: ${unknown.join(', ')}`);
  }
});

test('normalizeLanguage maps common aliases and defaults safely to English', () => {
  assert.equal(normalizeLanguage('en'), 'en');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('zh-HK'), 'zh-HK');
  assert.equal(normalizeLanguage('zh-Hant'), 'zh-HK');
  assert.equal(normalizeLanguage('zh-TW'), 'zh-HK');
  assert.equal(normalizeLanguage('yue'), 'zh-HK');
  assert.equal(normalizeLanguage('zh-CN'), 'zh-CN');
  assert.equal(normalizeLanguage('zh-Hans'), 'zh-CN');
  assert.equal(normalizeLanguage('zh-SG'), 'zh-CN');
  assert.equal(normalizeLanguage('zh'), 'zh-CN');
  assert.equal(normalizeLanguage(''), DEFAULT_LANGUAGE);
  assert.equal(normalizeLanguage('unknown-locale'), DEFAULT_LANGUAGE);
  assert.equal(normalizeLanguage(null), DEFAULT_LANGUAGE);
});

test('setLanguage loads locale JSON, translates DOM losslessly, and restores English cleanly', async () => {
  resetI18nForTests();
  const storage = makeMemoryStorage();
  const origLocalStorage = globalThis.localStorage;
  const origDocument = globalThis.document;

  const titleEl = makeFakeElement('title', { 'data-i18n': 'game.title' }, 'AWS Warrior - V2');
  const headingEl = makeFakeElement('h2', { 'data-i18n': 'settings.heading' }, 'Settings');
  const searchEl = makeFakeElement('input', { 'data-i18n-placeholder': 'marks.searchVoice', placeholder: 'Search AWS service or topic...' });
  const navBtn = makeFakeElement('button', { 'data-i18n': 'nav.marks', 'data-i18n-title': 'nav.marksTitle', title: 'View your AWS lab marks, voice practice scores, and test reports' }, 'My Marks');
  const langSelect = makeFakeElement('select', { 'data-lang-select': '', 'data-lang-compact': '1', 'data-i18n-aria-label': 'common.language' });

  const allNodes = [titleEl, headingEl, searchEl, navBtn, langSelect];
  const fakeDoc = {
    documentElement: { lang: 'en' },
    title: 'AWS Warrior - V2',
    createElement(tag) { return makeFakeElement(tag); },
    querySelector(sel) {
      if (sel === 'title[data-i18n]') return titleEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-i18n]') return allNodes.filter(n => n.dataset.i18n);
      if (sel === '[data-i18n-html]') return [];
      if (sel === '[data-i18n-title]') return allNodes.filter(n => n.dataset.i18nTitle);
      if (sel === '[data-i18n-placeholder]') return allNodes.filter(n => n.dataset.i18nPlaceholder);
      if (sel === '[data-i18n-aria-label]') return allNodes.filter(n => n.dataset.i18nAriaLabel);
      if (sel === '[data-lang-select]') return [langSelect];
      return [];
    },
  };

  globalThis.localStorage = storage;
  globalThis.document = fakeDoc;

  try {
    assert.equal(readSavedLanguage(storage), DEFAULT_LANGUAGE);
    assert.equal(getLanguage(), DEFAULT_LANGUAGE);

    const events = [];
    await initI18n({ root: fakeDoc, onChanged: lang => events.push(lang) });
    assert.equal(getLanguage(), 'en');
    assert.equal(langSelect.children.length, SUPPORTED_LANGUAGES.length);
    assert.equal(langSelect.value, 'en');

    // Switch to Traditional Chinese (Hong Kong)
    await setLanguage('zh-HK', { root: fakeDoc });
    assert.equal(getLanguage(), 'zh-HK');
    assert.equal(storage.getItem(LANG_STORAGE_KEY), 'zh-HK');
    assert.equal(fakeDoc.documentElement.lang, 'zh-HK');
    assert.equal(headingEl.textContent, '設定');
    assert.equal(navBtn.textContent, '我的成績');
    assert.match(searchEl.placeholder, /搜尋/);
    assert.equal(langSelect.getAttribute('aria-label'), '介面語言');
    assert.equal(t('magic.available', { balance: 45 }), '可用 45 MP');
    assert.equal(hasLocaleLoaded('zh-HK'), true);

    // Switch to Simplified Chinese
    await setLanguage('zh-CN', { root: fakeDoc });
    assert.equal(getLanguage(), 'zh-CN');
    assert.equal(headingEl.textContent, '设置');
    assert.equal(navBtn.textContent, '我的成绩');
    assert.equal(t('magic.available', { balance: 45 }), '可用 45 MP');

    // Switch back to English — lossless restoration
    await setLanguage('en', { root: fakeDoc });
    assert.equal(getLanguage(), 'en');
    assert.equal(fakeDoc.documentElement.lang, 'en');
    assert.equal(headingEl.textContent, 'Settings');
    assert.equal(navBtn.textContent, 'My Marks');
    assert.equal(searchEl.placeholder, 'Search AWS service or topic...');
    assert.equal(t('magic.available', { balance: 45 }), '45 MP available');

    assert.deepEqual(events, ['zh-HK', 'zh-CN', 'en']);
  } finally {
    globalThis.localStorage = origLocalStorage;
    globalThis.document = origDocument;
    resetI18nForTests();
  }
});

test('interpolate, fallback, and runtime locale registration work cleanly', () => {
  resetI18nForTests();
  assert.equal(interpolate('Hello {name}, {count} items', { name: 'Warrior', count: 3 }), 'Hello Warrior, 3 items');
  assert.equal(t('nonexistent.key', { n: 5 }, 'Fallback {n}'), 'Fallback 5');

  registerLocale('en', { 'custom.greeting': 'Hi {user}!' });
  assert.equal(t('custom.greeting', { user: 'Alex' }), 'Hi Alex!');
  resetI18nForTests();
});

test('Game.tr works both in isolated vm sandbox (without t) and with live i18n translations', async () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const classSrc = main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;';

  // 1. Isolated sandbox without `t` defined (matches legacy unit tests)
  const IsolatedGame = runInNewContext(classSrc, {
    THREE: {},
    SPELLS: { lightning: { cost: 12, cooldown: 5, label: '閃電', englishLabel: 'Event Lightning' } },
    BUILDINGS: [{}, {}],
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
  });
  assert.equal(IsolatedGame.tr('magic.cooldown', { seconds: '1.2' }, 'Cooldown {seconds}s'), 'Cooldown 1.2s');
  assert.equal(IsolatedGame.tr('nav.account', null, 'Account'), 'Account');

  // 2. Sandbox with live i18n `t` injected
  resetI18nForTests();
  await loadLocale('zh-HK');
  await setLanguage('zh-HK', { persist: false, root: null });
  try {
    const LocalizedGame = runInNewContext(classSrc, {
      t,
      THREE: {},
      SPELLS: { lightning: { cost: 12, cooldown: 5, label: '閃電', englishLabel: 'Event Lightning' } },
      BUILDINGS: [{}, {}],
      document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    });
    assert.equal(LocalizedGame.tr('magic.cooldown', { seconds: '1.2' }, 'Cooldown {seconds}s'), '冷卻中 1.2秒');
    assert.equal(LocalizedGame.tr('nav.account', null, 'Account'), '帳戶');
  } finally {
    resetI18nForTests();
  }
});
