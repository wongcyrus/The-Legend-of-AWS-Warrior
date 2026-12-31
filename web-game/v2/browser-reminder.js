export const CHROME_REMINDER_DISMISSED_KEY = "aws-warrior:v2:chrome-reminder-dismissed";

/**
 * Returns true when the current browser is Google Chrome (Desktop, Android, or iOS CriOS)
 * or Chromium without a third-party fork token. Fails open when navigator/UA is absent.
 */
export function isGoogleChromeBrowser(nav = globalThis.navigator) {
  try {
    const ua = String(nav?.userAgent || "");
    if (!ua) return true;
    // Google Chrome on iOS / iPadOS
    if (/CriOS\//i.test(ua)) return true;
    // Non-Chrome browsers & Chromium forks (Edge, Opera, Firefox, Samsung, Brave, Vivaldi, etc.)
    if (/\b(?:Edg|EdgA|EdgiOS|OPR|OPiOS|Opera|Firefox|FxiOS|SamsungBrowser|Vivaldi|YaBrowser|DuckDuckGo|UCBrowser|QQBrowser|MicroMessenger)\b/i.test(ua)) {
      return false;
    }
    if (nav?.brave) return false;
    const brands = nav?.userAgentData?.brands;
    if (Array.isArray(brands) && brands.length) {
      if (brands.some(b => /Google Chrome/i.test(String(b?.brand || "")))) return true;
      if (brands.some(b => /Edge|Opera|Brave|Vivaldi/i.test(String(b?.brand || "")))) return false;
    }
    return /\b(?:Chrome|Chromium)\//i.test(ua);
  } catch {
    return true;
  }
}

export function shouldShowChromeReminder({ nav = globalThis.navigator, storage = undefined } = {}) {
  if (isGoogleChromeBrowser(nav)) return false;
  try {
    const store = storage === undefined
      ? (typeof globalThis.sessionStorage !== "undefined" ? globalThis.sessionStorage : null)
      : storage;
    if (store?.getItem?.(CHROME_REMINDER_DISMISSED_KEY) === "1") return false;
  } catch {
    // Ignore restricted storage errors.
  }
  return true;
}

export function bindChromeReminderBanner({
  bannerEl = null,
  closeEl = null,
  nav = globalThis.navigator,
  storage = undefined,
  onDismiss = null,
} = {}) {
  if (!bannerEl) return { shown: false, dismiss() {} };
  const shown = shouldShowChromeReminder({ nav, storage });
  bannerEl.hidden = !shown;

  const dismiss = () => {
    bannerEl.hidden = true;
    try {
      const store = storage === undefined
        ? (typeof globalThis.sessionStorage !== "undefined" ? globalThis.sessionStorage : null)
        : storage;
      store?.setItem?.(CHROME_REMINDER_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage errors.
    }
    try { onDismiss?.(); } catch {}
  };

  if (closeEl && !closeEl._chromeReminderBound && typeof closeEl.addEventListener === "function") {
    closeEl._chromeReminderBound = true;
    closeEl.addEventListener("click", dismiss);
  }
  return { shown, dismiss };
}
