import { baseUrl, examMode, statefulGameId } from "../src/constant.js";
import { consumePasskeyResult, enrollPasskey, getCurrentUser, getValidIdToken, signIn, signOut } from "./auth.js?v=20261217-cognito-29";
import {
  SOURCE_STORAGE_KEY,
  saveAwsCredentials,
  fetchAwsAccountStatus,
  fetchGraderSources,
  fetchMarksData,
  resetStudentMarks,
  filterMarksBySource,
  resolveActiveLastFailed,
  formatTaskLabel,
  safeHttpUrl,
} from "./account-api.js?v=20261217-cognito-29";
import { bindAwsConnectPanel } from "./aws-connect-ui.js?v=20261217-cognito-29";
import { initI18n, t } from "./i18n.js?v=20261217-i18n-10";

export function initMarksPage() {
  const playLink = document.getElementById("portal-play-link");
  const voiceLink = document.getElementById("portal-voice-link");
  if (examMode) {
    if (playLink) playLink.hidden = true;
    if (voiceLink) voiceLink.hidden = true;
  }

  const keyForm = document.getElementById("portal-key-form");
  const authUserEl = document.getElementById("portal-auth-user");
  const signInBtn = document.getElementById("portal-signin-btn");
  const passkeyBtn = document.getElementById("portal-passkey-btn");
  const signOutBtn = document.getElementById("portal-signout-btn");
  const reloadBtn = document.getElementById("portal-save-key");
  const credsInput = document.getElementById("portal-aws-creds");
  const saveCredsBtn = document.getElementById("portal-save-creds");
  const credStatus = document.getElementById("portal-cred-status");
  const statusEl = document.getElementById("portal-marks-status");
  const resultsEl = document.getElementById("portal-marks-results");
  const summaryEl = document.getElementById("portal-marks-summary");
  const sourceWrap = document.getElementById("portal-source-wrap");
  const sourceSelect = document.getElementById("portal-source-select");
  const refreshBtn = document.getElementById("portal-marks-refresh");
  const resetBtn = document.getElementById("portal-marks-reset");
  const lastFailedEl = document.getElementById("portal-last-failed");
  const lastFailedText = document.getElementById("portal-last-failed-text");
  const lastFailedLog = document.getElementById("portal-last-failed-log");
  const emptyEl = document.getElementById("portal-marks-empty");
  const tableWrap = document.getElementById("portal-marks-table-wrap");
  const tbody = document.getElementById("portal-marks-body");

  let state = {
    passed: [],
    lastFailed: null,
    sources: [],
    selectedSource: localStorage.getItem(SOURCE_STORAGE_KEY) || statefulGameId || "sample",
  };

  const setStatus = (msg = "") => {
    if (statusEl) statusEl.textContent = msg;
  };

  const awsConnectUi = bindAwsConnectPanel({
    tabAcademy: document.getElementById("portal-tab-academy"),
    tabRole: document.getElementById("portal-tab-role"),
    panelAcademy: document.getElementById("portal-panel-academy"),
    panelRole: document.getElementById("portal-panel-role"),
    academyInput: credsInput,
    roleInput: document.getElementById("portal-role-input"),
    rolePreview: document.getElementById("portal-role-preview"),
    iamKeyInput: document.getElementById("portal-iam-key-input"),
    connectedCard: document.getElementById("portal-connected-card"),
    connectedTitle: document.getElementById("portal-connected-title"),
    connectedSubtitle: document.getElementById("portal-connected-subtitle"),
    changeConnBtn: document.getElementById("portal-change-conn-btn"),
    editorWrap: document.getElementById("portal-connect-editor"),
    quickCreateLink: document.getElementById("portal-quick-create-link"),
    graderAccountEl: document.getElementById("portal-grader-account-id"),
    externalIdEl: document.getElementById("portal-external-id"),
    copyGraderBtn: document.getElementById("portal-copy-grader-btn"),
    copyExternalBtn: document.getElementById("portal-copy-external-btn"),
    copyStatusEl: document.getElementById("portal-copy-status"),
    mismatchHintEl: document.getElementById("portal-env-mismatch-hint"),
    tr: (key, params, fallback) => t(key, params) || fallback || "",
  });

  const refreshAwsAccountUi = async idToken => {
    if (!idToken) return;
    const info = await fetchAwsAccountStatus({ baseUrl, idToken });
    awsConnectUi.renderConnectionState(info, { signedIn: true });
  };

  const renderMarks = () => {
    const filtered = filterMarksBySource(state.passed, state.selectedSource, state.sources);
    const totalMarks = filtered.reduce((sum, item) => sum + (Number(item?.mark) || 0), 0);
    if (summaryEl) {
      summaryEl.textContent = `Passed Missions (${filtered.length} · Total Marks: ${totalMarks})`;
    }
    if (lastFailedEl) {
      const lf = resolveActiveLastFailed(state.lastFailed, state.passed);
      lastFailedEl.hidden = !lf;
      if (lf) {
        if (lastFailedText) {
          const label = formatTaskLabel(lf.test) || lf.test || "Unknown";
          lastFailedText.textContent = `Last failed test: ${label}${lf.time ? ` (${lf.time})` : ""}`;
        }
        const safeUrl = safeHttpUrl(lf.logUrl);
        if (lastFailedLog) {
          lastFailedLog.hidden = !safeUrl;
          if (safeUrl) lastFailedLog.href = safeUrl;
        }
      }
    }
    if (emptyEl) emptyEl.hidden = filtered.length > 0;
    if (tableWrap) tableWrap.hidden = filtered.length === 0;
    if (tbody) {
      tbody.replaceChildren();
      for (const item of filtered) {
        const tr = document.createElement("tr");
        const thTask = document.createElement("th");
        thTask.scope = "row";
        thTask.textContent = String(item?.test || "");
        const tdMark = document.createElement("td");
        const earned = Number(item?.mark ?? 0);
        const fullMarks = Number(item?.full_marks ?? item?.fullMarks ?? 0);
        const hintUsed = Boolean(item?.hint_used ?? item?.hintUsed);
        if (hintUsed) {
          const denom = fullMarks > 0 ? fullMarks : earned * 2;
          tdMark.textContent = `${earned} / ${denom} `;
          const badge = document.createElement("span");
          badge.className = "marks-guide-badge";
          badge.textContent = "Guide (-50%)";
          tdMark.appendChild(badge);
        } else if (fullMarks > 0 && fullMarks !== earned) {
          tdMark.textContent = `${earned} / ${fullMarks}`;
        } else {
          tdMark.textContent = String(earned);
        }
        const tdTime = document.createElement("td");
        tdTime.textContent = String(item?.time || "");
        const tdReport = document.createElement("td");
        const safeUrl = safeHttpUrl(item?.logUrl);
        if (safeUrl) {
          const a = document.createElement("a");
          a.href = safeUrl;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = "Test Log";
          tdReport.appendChild(a);
        } else {
          tdReport.textContent = "-";
        }
        tr.append(thTask, tdMark, tdTime, tdReport);
        tbody.appendChild(tr);
      }
    }
  };

  const syncAuthUi = () => {
    const user = getCurrentUser();
    const signedIn = Boolean(user?.email);
    if (authUserEl) authUserEl.textContent = signedIn ? `Signed in as ${user.email}` : "Not signed in";
    if (signInBtn) signInBtn.hidden = signedIn;
    if (passkeyBtn) passkeyBtn.hidden = !signedIn;
    if (signOutBtn) signOutBtn.hidden = !signedIn;
    if (reloadBtn) reloadBtn.hidden = !signedIn;
    return signedIn;
  };
  signInBtn?.addEventListener("click", () => { void signIn(); });
  passkeyBtn?.addEventListener("click", () => { enrollPasskey({ returnTo: "/marks.html" }); });
  signOutBtn?.addEventListener("click", () => { void signOut({ returnTo: "/marks.html" }); });
  if (consumePasskeyResult() === "success") {
    setStatus(t("common.passkeyAdded", null, "Passkey added! Next time you sign in, you can choose Passkey."));
  }

  const loadAll = async () => {
    syncAuthUi();
    const idToken = await getValidIdToken();
    if (!idToken) {
      setStatus("Sign in above to check your AWS marks.");
      if (resultsEl) resultsEl.hidden = true;
      return;
    }
    if (refreshBtn) refreshBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = true;
    setStatus("Loading your marks...");
    try {
      const [opts, marks] = await Promise.all([
        fetchGraderSources({ baseUrl, idToken }),
        fetchMarksData({ baseUrl, idToken }),
        refreshAwsAccountUi(idToken),
      ]);
      const sources = opts.sources || [];
      let selected = state.selectedSource;
      if (sources.length > 0) {
        selected = sources.some(s => s.id === selected)
          ? selected
          : (opts.defaultSource || sources[0].id);
        localStorage.setItem(SOURCE_STORAGE_KEY, selected);
        const activeSrc = sources.find(s => s.id === selected);
        if (activeSrc) {
          awsConnectUi.setPackEnvironment(activeSrc.targetEnvironment || "aws_academy");
        }
      }
      state = {
        passed: marks.passed,
        lastFailed: marks.lastFailed,
        sources,
        selectedSource: selected,
      };
      if (sourceSelect && sourceWrap) {
        sourceSelect.replaceChildren();
        for (const s of sources) {
          const opt = document.createElement("option");
          opt.value = s.id;
          opt.textContent = s.label || s.id;
          sourceSelect.appendChild(opt);
        }
        sourceSelect.value = selected;
        sourceWrap.hidden = sources.length <= 1;
      }
      if (resultsEl) resultsEl.hidden = false;
      setStatus("");
      renderMarks();
    } catch (error) {
      setStatus(error?.message || "Unable to load marks. Please try again.");
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
      if (resetBtn) resetBtn.disabled = false;
    }
  };

  keyForm?.addEventListener("submit", event => {
    event.preventDefault();
    loadAll();
  });

  saveCredsBtn?.addEventListener("click", async () => {
    const idToken = await getValidIdToken();
    if (!idToken) {
      if (credStatus) credStatus.textContent = "Sign in first before saving AWS credentials.";
      return;
    }
    saveCredsBtn.disabled = true;
    if (credStatus) credStatus.textContent = "Saving AWS credentials...";
    let rawCredentials = "";
    try {
      rawCredentials = awsConnectUi.getRawCredentialsToSubmit().raw;
    } catch (validationErr) {
      if (credStatus) credStatus.textContent = validationErr?.message || "Invalid AWS connection input.";
      return;
    }
    if (!rawCredentials) {
      if (credStatus) credStatus.textContent = "Enter your AWS Academy credentials or 12-digit AWS Account ID / Role ARN first.";
      return;
    }
    try {
      const res = await saveAwsCredentials({
        baseUrl,
        idToken,
        rawCredentials,
      });
      if (credStatus) credStatus.textContent = typeof res === "string" ? res : (res?.message || "AWS account connected.");
      awsConnectUi.clearInputs();
      await refreshAwsAccountUi(idToken);
    } catch (error) {
      if (credStatus) credStatus.textContent = error?.message || "Unable to connect AWS account.";
    } finally {
      saveCredsBtn.disabled = false;
    }
  });

  sourceSelect?.addEventListener("change", () => {
    const next = sourceSelect.value;
    if (next) {
      localStorage.setItem(SOURCE_STORAGE_KEY, next);
      state.selectedSource = next;
      renderMarks();
    }
  });

  refreshBtn?.addEventListener("click", () => loadAll());

  resetBtn?.addEventListener("click", async () => {
    const idToken = await getValidIdToken();
    if (!idToken) return;
    if (typeof window.prompt === "function") {
      const reply = window.prompt(
        "Type RESET to permanently erase all of your AWS marks and failed-test history (your account and AWS account link will be kept):",
        "",
      );
      if ((reply || "").trim().toUpperCase() !== "RESET") {
        setStatus("Reset cancelled. Type RESET to confirm.");
        return;
      }
    } else if (!window.confirm(
      "Permanently reset all of your marks and failed-test history? " +
      "Your account and AWS account link will be kept.",
    )) {
      return;
    }
    resetBtn.disabled = true;
    setStatus("Resetting marks...");
    try {
      await resetStudentMarks({ baseUrl, idToken });
      state.passed = [];
      state.lastFailed = null;
      renderMarks();
      setStatus("Your marks and failed-test history have been reset.");
    } catch (error) {
      setStatus(error?.message || "Unable to reset marks.");
    } finally {
      resetBtn.disabled = false;
    }
  });

  if (syncAuthUi()) {
    void loadAll();
  } else {
    setStatus("Sign in above to check your AWS marks.");
  }
}

if (typeof document !== "undefined" && document.getElementById("portal-key-form")) {
  void initI18n();
  initMarksPage();
}
