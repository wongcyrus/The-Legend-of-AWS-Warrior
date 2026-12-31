import { bindMobileVoicePractice } from "./voice-practice.js?v=20261230-166";
import { initI18n } from "./i18n.js?v=20261230-170";
import { bindChromeReminderBanner } from "./browser-reminder.js?v=20261230-170";

void initI18n();
bindChromeReminderBanner({
  bannerEl: document.getElementById("chrome-reminder-banner"),
  closeEl: document.getElementById("chrome-reminder-close"),
});
bindMobileVoicePractice();
