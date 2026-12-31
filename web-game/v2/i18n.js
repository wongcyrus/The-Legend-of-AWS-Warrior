export const LANG_STORAGE_KEY = "aws-warrior:v2:lang";
export const DEFAULT_LANGUAGE = "en";
export const LOCALE_VERSION = "20261230-163";

export const SUPPORTED_LANGUAGES = Object.freeze([
  Object.freeze({ id: "en", label: "English", shortLabel: "EN", dir: "ltr", voiceLocale: "en-US" }),
  Object.freeze({ id: "zh-HK", label: "繁體中文 (香港)", shortLabel: "繁中", dir: "ltr", voiceLocale: "zh-HK" }),
  Object.freeze({ id: "zh-CN", label: "简体中文", shortLabel: "简中", dir: "ltr", voiceLocale: "zh-CN" }),
]);

const SUPPORTED_BY_ID = new Map(SUPPORTED_LANGUAGES.map(item => [item.id, item]));
const bundles = new Map();
const inflight = new Map();
const listeners = new Set();

let activeLang = DEFAULT_LANGUAGE;
let storageListenerBound = false;

export function normalizeLanguage(raw) {
  const val = String(raw || "").trim();
  if (!val) return DEFAULT_LANGUAGE;
  if (SUPPORTED_BY_ID.has(val)) return val;
  const lower = val.toLowerCase().replace(/_/g, "-");
  for (const item of SUPPORTED_LANGUAGES) {
    if (item.id.toLowerCase() === lower) return item.id;
  }
  if (lower.startsWith("zh-hk") || lower.startsWith("zh-tw") || lower.startsWith("zh-mo") || lower.includes("hant") || lower === "yue" || lower.startsWith("yue-")) {
    return "zh-HK";
  }
  if (lower.startsWith("zh")) {
    return "zh-CN";
  }
  const base = lower.split("-")[0];
  for (const item of SUPPORTED_LANGUAGES) {
    if (item.id.toLowerCase().split("-")[0] === base) return item.id;
  }
  return DEFAULT_LANGUAGE;
}

export function getLanguageInfo(lang = activeLang) {
  return SUPPORTED_BY_ID.get(normalizeLanguage(lang)) || SUPPORTED_LANGUAGES[0];
}

export function readSavedLanguage(storage = undefined) {
  try {
    const store = storage === undefined
      ? (typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null)
      : storage;
    const raw = store?.getItem?.(LANG_STORAGE_KEY);
    return raw ? normalizeLanguage(raw) : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function saveLanguageChoice(lang, storage = undefined) {
  const normalized = normalizeLanguage(lang);
  try {
    const store = storage === undefined
      ? (typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null)
      : storage;
    store?.setItem?.(LANG_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota or restricted-mode errors.
  }
  return normalized;
}

export function getLanguage() {
  return activeLang;
}

export function registerLocale(lang, messages) {
  const id = normalizeLanguage(lang);
  if (messages && typeof messages === "object") {
    bundles.set(id, { ...(bundles.get(id) || {}), ...messages });
  }
  return bundles.get(id) || {};
}

export function hasLocaleLoaded(lang) {
  return bundles.has(normalizeLanguage(lang));
}

export function interpolate(template, vars = null) {
  if (typeof template !== "string") return "";
  if (!vars || typeof vars !== "object") return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => (
    Object.hasOwn(vars, name) && vars[name] !== undefined && vars[name] !== null
      ? String(vars[name])
      : match
  ));
}

export function t(key, vars = null, fallback = "") {
  const bundle = bundles.get(activeLang);
  const enBundle = bundles.get(DEFAULT_LANGUAGE);
  const raw = (bundle && Object.hasOwn(bundle, key) ? bundle[key] : undefined)
    ?? (enBundle && Object.hasOwn(enBundle, key) ? enBundle[key] : undefined)
    ?? (fallback || key);
  return interpolate(String(raw), vars);
}

export async function loadLocale(lang, { fetcher = undefined } = {}) {
  const id = normalizeLanguage(lang);
  if (bundles.has(id)) return bundles.get(id);
  if (inflight.has(id)) return inflight.get(id);

  const promise = (async () => {
    const url = new URL(`./locales/${id}.json?v=${LOCALE_VERSION}`, import.meta.url);
    const fetchFn = fetcher ?? (typeof globalThis.fetch === "function" ? (...args) => globalThis.fetch(...args) : null);
    let data = null;

    if (url.protocol === "file:" && typeof process !== "undefined" && process.versions?.node) {
      const { readFileSync } = await import("node:fs");
      data = JSON.parse(readFileSync(new URL(`./locales/${id}.json`, import.meta.url), "utf8"));
    } else if (fetchFn) {
      const resp = await fetchFn(url.href, { cache: "default" });
      if (!resp?.ok) throw new Error(`Failed to load locale ${id} (${resp?.status || "network"})`);
      data = await resp.json();
    }

    if (data && typeof data === "object") {
      bundles.set(id, data);
      return data;
    }
    return bundles.get(id) || {};
  })().finally(() => {
    inflight.delete(id);
  });

  inflight.set(id, promise);
  return promise;
}

function resolveTextForNode(el, key, attrName) {
  const safeAttr = attrName
    ? attrName.replace(/-([a-z])/gi, (_, ch) => ch.toUpperCase()).replace(/[^A-Za-z0-9_]/g, "")
    : "";
  const storeKey = safeAttr ? `i18nDefault_${safeAttr}` : "i18nDefault";
  if (el.dataset && !Object.hasOwn(el.dataset, storeKey)) {
    const current = attrName
      ? (el.getAttribute?.(attrName) ?? "")
      : (el.textContent ?? "");
    el.dataset[storeKey] = current;
  }
  const fallback = el.dataset?.[storeKey] ?? "";
  if (activeLang === DEFAULT_LANGUAGE && !bundles.has(DEFAULT_LANGUAGE)) {
    return fallback;
  }
  return t(key, null, fallback);
}

export function applyTranslations(root = undefined) {
  const doc = root === undefined
    ? (typeof globalThis.document !== "undefined" ? globalThis.document : null)
    : root;
  if (!doc) return;

  const info = getLanguageInfo(activeLang);
  if (doc.documentElement) {
    doc.documentElement.lang = info.id;
    doc.documentElement.dir = info.dir || "ltr";
  }

  const queryAll = selector => (typeof doc.querySelectorAll === "function" ? doc.querySelectorAll(selector) : []);

  for (const el of queryAll("[data-i18n]")) {
    const key = el.dataset?.i18n || el.getAttribute?.("data-i18n");
    if (!key) continue;
    const text = resolveTextForNode(el, key, "");
    if (el.tagName === "TITLE" && doc.title !== undefined) {
      doc.title = text;
    } else {
      el.textContent = text;
    }
  }

  for (const el of queryAll("[data-i18n-html]")) {
    const key = el.dataset?.i18nHtml || el.getAttribute?.("data-i18n-html");
    if (!key) continue;
    if (el.dataset && !Object.hasOwn(el.dataset, "i18nDefaultHtml")) {
      el.dataset.i18nDefaultHtml = el.innerHTML ?? "";
    }
    const fallback = el.dataset?.i18nDefaultHtml ?? "";
    el.innerHTML = (activeLang === DEFAULT_LANGUAGE && !bundles.has(DEFAULT_LANGUAGE))
      ? fallback
      : t(key, null, fallback);
  }

  for (const [dataAttr, targetAttr] of [
    ["data-i18n-title", "title"],
    ["data-i18n-placeholder", "placeholder"],
    ["data-i18n-aria-label", "aria-label"],
  ]) {
    for (const el of queryAll(`[${dataAttr}]`)) {
      const key = el.getAttribute?.(dataAttr);
      if (!key) continue;
      const val = resolveTextForNode(el, key, targetAttr);
      el.setAttribute?.(targetAttr, val);
      if (targetAttr === "placeholder" && "placeholder" in el) el.placeholder = val;
      if (targetAttr === "title" && "title" in el) el.title = val;
    }
  }

  for (const select of queryAll("[data-lang-select]")) {
    if (select.value !== activeLang) select.value = activeLang;
  }
}

export function onLanguageChange(callback) {
  if (typeof callback !== "function") return () => {};
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function notifyListeners(lang) {
  for (const cb of [...listeners]) {
    try { cb(lang); } catch { /* Listener errors must not block UI updates. */ }
  }
  if (typeof globalThis.window?.dispatchEvent === "function" && typeof globalThis.CustomEvent === "function") {
    try {
      globalThis.window.dispatchEvent(new CustomEvent("aws-warrior:lang-changed", { detail: { lang } }));
    } catch { /* Optional event dispatch. */ }
  }
}

export async function setLanguage(lang, { persist = true, root = undefined, fetcher = undefined, storage = undefined } = {}) {
  const next = normalizeLanguage(lang);
  try {
    if (next !== DEFAULT_LANGUAGE || activeLang !== DEFAULT_LANGUAGE || bundles.has(DEFAULT_LANGUAGE)) {
      await loadLocale(next, { fetcher });
    }
  } catch (err) {
    if (next !== DEFAULT_LANGUAGE) {
      console.warn?.(`[i18n] Could not load locale "${next}", falling back to "${DEFAULT_LANGUAGE}".`, err);
    }
  }
  activeLang = next;
  if (persist) saveLanguageChoice(next, storage);
  applyTranslations(root);
  notifyListeners(activeLang);
  return activeLang;
}

export function populateLanguageSelect(selectEl, { compact = false } = {}) {
  if (!selectEl || typeof selectEl.replaceChildren !== "function") return;
  const doc = selectEl.ownerDocument || (typeof globalThis.document !== "undefined" ? globalThis.document : null);
  if (!doc || typeof doc.createElement !== "function") return;
  const options = SUPPORTED_LANGUAGES.map(item => {
    const opt = doc.createElement("option");
    opt.value = item.id;
    opt.textContent = compact ? item.shortLabel : item.label;
    return opt;
  });
  selectEl.replaceChildren(...options);
  selectEl.value = activeLang;
}

export function bindLanguageSelectors({ root = undefined, onChanged = null, focusTarget = null } = {}) {
  const doc = root === undefined
    ? (typeof globalThis.document !== "undefined" ? globalThis.document : null)
    : root;
  if (!doc || typeof doc.querySelectorAll !== "function") return;

  for (const select of doc.querySelectorAll("[data-lang-select]")) {
    const compact = select.dataset?.langCompact === "1";
    populateLanguageSelect(select, { compact });
    if (select._i18nBound) continue;
    select._i18nBound = true;
    select.addEventListener("change", async () => {
      await setLanguage(select.value, { persist: true, root: doc });
      const inOpenDialog = Boolean(select.closest?.("dialog[open]") || doc.querySelector?.("dialog[open]"));
      if (inOpenDialog) return;
      if (typeof focusTarget === "function") {
        const target = focusTarget();
        if (target && typeof target.focus === "function") {
          try { target.focus({ preventScroll: true }); } catch {}
          setTimeout(() => {
            if (!doc.querySelector?.("dialog[open]")) {
              try { target.focus({ preventScroll: true }); } catch {}
            }
          }, 80);
        }
      }
    });
  }

  if (typeof onChanged === "function") {
    onLanguageChange(onChanged);
  }
}

export async function initI18n({ root = undefined, onChanged = null, focusTarget = null, storage = undefined, fetcher = undefined } = {}) {
  activeLang = readSavedLanguage(storage);
  bindLanguageSelectors({ root, onChanged, focusTarget });

  if (!storageListenerBound && typeof globalThis.window?.addEventListener === "function") {
    storageListenerBound = true;
    globalThis.window.addEventListener("storage", event => {
      if (event.key === LANG_STORAGE_KEY) {
        const next = readSavedLanguage();
        if (next !== activeLang) {
          void setLanguage(next, { persist: false });
        }
      }
    });
  }

  if (activeLang !== DEFAULT_LANGUAGE) {
    await setLanguage(activeLang, { persist: false, root, fetcher, storage });
  } else {
    applyTranslations(root);
  }
  return activeLang;
}

export function resetI18nForTests() {
  activeLang = DEFAULT_LANGUAGE;
  bundles.clear();
  inflight.clear();
  listeners.clear();
}
