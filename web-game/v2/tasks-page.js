import { baseUrl, wsUrl, examMode, statefulGameId } from "../src/constant.js";
import { consumePasskeyResult, enrollPasskey, getCurrentUser, getValidIdToken, signIn, signOut } from "./auth.js?v=20261217-cognito-29";
import { GameApi } from "./api.js?v=20261217-cognito-29";
import { renderMarkdown, handleMarkdownCopyClick } from "./markdown.js?v=20261217-mp-sync-32";
import {
  SOURCE_STORAGE_KEY,
  saveAwsCredentials,
  fetchAwsAccountStatus,
  formatTargetEnvironmentLabel,
  safeHttpUrl,
} from "./account-api.js?v=20261217-cognito-29";
import { bindAwsConnectPanel } from "./aws-connect-ui.js?v=20261217-cognito-29";
import { initI18n, t } from "./i18n.js?v=20261217-i18n-10";

export function initTasksPage() {
  const playLink = document.getElementById("tasks-play-link");
  const voiceLink = document.getElementById("tasks-voice-link");
  if (examMode) {
    if (playLink) playLink.hidden = true;
    if (voiceLink) voiceLink.hidden = true;
  }

  const keyForm = document.getElementById("tasks-key-form");
  const authUserEl = document.getElementById("tasks-auth-user");
  const signInBtn = document.getElementById("tasks-signin-btn");
  const passkeyBtn = document.getElementById("tasks-passkey-btn");
  const signOutBtn = document.getElementById("tasks-signout-btn");
  const reloadBtn = document.getElementById("tasks-save-key");
  const credsInput = document.getElementById("tasks-aws-creds");
  const saveCredsBtn = document.getElementById("tasks-save-creds");
  const credStatus = document.getElementById("tasks-cred-status");
  const controlsEl = document.getElementById("tasks-controls");
  const sourceWrap = document.getElementById("tasks-source-wrap");
  const sourceSelect = document.getElementById("tasks-source-select");
  const catFilter = document.getElementById("tasks-filter-category");
  const typeFilter = document.getElementById("tasks-filter-type");
  const diffFilter = document.getElementById("tasks-filter-difficulty");
  const svcFilter = document.getElementById("tasks-filter-service");
  const countEl = document.getElementById("tasks-filter-count");
  const taskSelect = document.getElementById("tasks-select");
  const detailBox = document.getElementById("tasks-detail");
  const detailTitle = document.getElementById("tasks-detail-title");
  const detailId = document.getElementById("tasks-detail-id");
  const detailBadges = document.getElementById("tasks-detail-badges");
  const marksBar = document.getElementById("tasks-marks-bar");
  const marksBadge = document.getElementById("tasks-marks-badge");
  const guideTabs = document.getElementById("tasks-guide-tabs");
  const tabChallengeBtn = document.getElementById("tasks-tab-challenge");
  const tabDetailedBtn = document.getElementById("tasks-tab-detailed");
  const unlockGuideBtn = document.getElementById("tasks-unlock-guide-btn");
  const instructionEl = document.getElementById("tasks-instruction");
  const runBtn = document.getElementById("tasks-run-btn");
  const resetBtn = document.getElementById("tasks-reset-btn");
  const skipBtn = document.getElementById("tasks-skip-btn");
  const statusEl = document.getElementById("tasks-status");
  const resultEl = document.getElementById("tasks-result");
  const resultHeading = document.getElementById("tasks-result-heading");
  const resultPoints = document.getElementById("tasks-result-points");
  const resultLog = document.getElementById("tasks-result-log");
  const fontDec = document.getElementById("tasks-font-dec");
  const fontInc = document.getElementById("tasks-font-inc");
  const fontReset = document.getElementById("tasks-font-reset");
  const fontReadout = document.getElementById("tasks-font-readout");

  let fontSize = (() => {
    const saved = Number(localStorage.getItem("aws-warrior:v2:task-font-size"));
    return Number.isFinite(saved) && saved >= 12 && saved <= 28 ? Math.round(saved) : 16;
  })();

  const applyFontSize = next => {
    fontSize = Math.max(12, Math.min(28, Math.round(Number(next) || 16)));
    localStorage.setItem("aws-warrior:v2:task-font-size", String(fontSize));
    if (instructionEl?.style?.setProperty) {
      instructionEl.style.setProperty("--task-font-size", `${fontSize}px`);
    }
    if (fontReadout) fontReadout.textContent = `${Math.round((fontSize / 16) * 100)}%`;
    if (fontDec) fontDec.disabled = fontSize <= 12;
    if (fontInc) fontInc.disabled = fontSize >= 28;
    if (fontReset) fontReset.disabled = fontSize === 16;
  };
  applyFontSize(fontSize);
  fontDec?.addEventListener("click", () => applyFontSize(fontSize - 2));
  fontInc?.addEventListener("click", () => applyFontSize(fontSize + 2));
  fontReset?.addEventListener("click", () => applyFontSize(16));
  instructionEl?.addEventListener("click", event => handleMarkdownCopyClick(event));

  const setStatus = (msg = "") => {
    if (statusEl) statusEl.textContent = msg;
  };

  const api = new GameApi({
    baseUrl,
    wsUrl,
    game: localStorage.getItem(SOURCE_STORAGE_KEY) || statefulGameId || "sample",
    onStatus: msg => setStatus(msg),
  });

  let tasks = [];
  let sourcesById = new Map();
  let selectedTaskName = "";
  let selectedGuideTab = "challenge";
  let busy = false;

  const awsConnectUi = bindAwsConnectPanel({
    tabAcademy: document.getElementById("tasks-tab-academy"),
    tabRole: document.getElementById("tasks-tab-role"),
    panelAcademy: document.getElementById("tasks-panel-academy"),
    panelRole: document.getElementById("tasks-panel-role"),
    academyInput: credsInput,
    roleInput: document.getElementById("tasks-role-input"),
    rolePreview: document.getElementById("tasks-role-preview"),
    iamKeyInput: document.getElementById("tasks-iam-key-input"),
    connectedCard: document.getElementById("tasks-connected-card"),
    connectedTitle: document.getElementById("tasks-connected-title"),
    connectedSubtitle: document.getElementById("tasks-connected-subtitle"),
    changeConnBtn: document.getElementById("tasks-change-conn-btn"),
    editorWrap: document.getElementById("tasks-connect-editor"),
    quickCreateLink: document.getElementById("tasks-quick-create-link"),
    graderAccountEl: document.getElementById("tasks-grader-account-id"),
    externalIdEl: document.getElementById("tasks-external-id"),
    copyGraderBtn: document.getElementById("tasks-copy-grader-btn"),
    copyExternalBtn: document.getElementById("tasks-copy-external-btn"),
    copyStatusEl: document.getElementById("tasks-copy-status"),
    mismatchHintEl: document.getElementById("tasks-env-mismatch-hint"),
    tr: (key, params, fallback) => t(key, params) || fallback || "",
  });

  const refreshAwsAccountUi = async idToken => {
    if (!idToken) return;
    const info = await fetchAwsAccountStatus({ baseUrl, idToken });
    awsConnectUi.renderConnectionState(info, { signedIn: true });
  };

  const setBusy = nextBusy => {
    busy = nextBusy;
    for (const btn of [runBtn, resetBtn, skipBtn, unlockGuideBtn]) {
      if (btn) btn.disabled = busy;
    }
  };

  const currentTask = () => tasks.find(t => t.name === selectedTaskName) || null;

  const renderDetail = () => {
    const task = currentTask();
    if (!detailBox) return;
    if (!task) {
      detailBox.hidden = true;
      return;
    }
    detailBox.hidden = false;
    if (detailTitle) detailTitle.textContent = task.title || task.name;
    if (detailId) detailId.textContent = `ID: ${task.name}`;
    const fullMarks = Number(task.full_marks ?? task.marks) || 0;
    const hasDetailed = Boolean(task.has_detailed_instruction);
    const unlocked = Boolean(hasDetailed && task.detailed_instruction_unlocked);
    const maxMarks = Number(task.current_max_marks) || (
      unlocked && fullMarks > 0 ? Math.max(1, Math.floor(fullMarks / 2)) : fullMarks
    );
    const canDetailed = Boolean(unlocked && task.detailed_instruction_text);
    const activeTab = canDetailed && selectedGuideTab === "detailed" ? "detailed" : "challenge";
    selectedGuideTab = activeTab;

    if (marksBar) {
      const showBar = hasDetailed || fullMarks > 0;
      marksBar.hidden = !showBar;
      if (showBar) {
        if (marksBadge) {
          if (hasDetailed && unlocked) {
            marksBadge.textContent = fullMarks > 0
              ? `Detailed Guide Unlocked · 50% Max Marks (${maxMarks} / ${fullMarks} pts)`
              : "Detailed Guide Unlocked · 50% Max Marks";
          } else if (hasDetailed) {
            marksBadge.textContent = fullMarks > 0
              ? `Challenge Mode · 100% Marks (${fullMarks} pts)`
              : "Challenge Mode · 100% Marks";
          } else {
            marksBadge.textContent = `Full Marks (${fullMarks} pts)`;
          }
          marksBadge.classList?.toggle?.("is-guide-unlocked", unlocked);
          marksBadge.classList?.toggle?.("is-challenge", !unlocked);
        }
        if (unlockGuideBtn) {
          const canUnlock = hasDetailed && !unlocked && task.status === "in_progress";
          unlockGuideBtn.hidden = !canUnlock;
          unlockGuideBtn.disabled = busy;
          unlockGuideBtn.textContent = "Unlock Detailed Guide (-50% Marks)";
        }
        if (guideTabs) guideTabs.hidden = !canDetailed;
        if (canDetailed) {
          tabChallengeBtn?.setAttribute?.("aria-selected", activeTab === "challenge" ? "true" : "false");
          tabDetailedBtn?.setAttribute?.("aria-selected", activeTab === "detailed" ? "true" : "false");
        }
      }
    }

    if (detailBadges) {
      detailBadges.replaceChildren();
      const pills = [
        task.category ? { text: task.category, cls: "portal-badge is-gold" } : null,
        task.task_type ? { text: String(task.task_type).toUpperCase(), cls: "portal-badge" } : null,
        task.difficulty ? { text: String(task.difficulty), cls: "portal-badge" } : null,
        task.estimated_minutes > 0 ? { text: `~${task.estimated_minutes} min`, cls: "portal-badge" } : null,
        task.setup_seconds_estimate > 0 ? { text: `Setup ${task.setup_seconds_estimate <= 1 ? "Instant" : `~${task.setup_seconds_estimate}s`}`, cls: "portal-badge" } : null,
        task.check_seconds_estimate > 0 ? { text: `Check ~${task.check_seconds_estimate}s`, cls: "portal-badge" } : null,
        task.cleanup_seconds_estimate > 0 ? { text: `Cleanup ~${task.cleanup_seconds_estimate}s`, cls: "portal-badge" } : null,
        ...((task.services || []).map(s => ({ text: String(s).toUpperCase(), cls: "portal-badge" }))),
      ].filter(Boolean);
      for (const p of pills) {
        const span = document.createElement("span");
        span.className = p.cls;
        span.textContent = p.text;
        detailBadges.appendChild(span);
      }
    }
    if (instructionEl) {
      const mdText = activeTab === "detailed"
        ? (task.detailed_instruction_text || "")
        : (task.challenge_text || task.instruction || "");
      instructionEl.innerHTML = renderMarkdown(mdText);
    }
    if (runBtn) {
      runBtn.textContent = task.status === "in_progress" ? "Check / Submit Task" : "Start Task";
    }
  };

  const populateFilter = (selectEl, values, allLabel) => {
    if (!selectEl) return;
    if (values.length === 0) {
      selectEl.hidden = true;
      return;
    }
    selectEl.hidden = false;
    const prev = selectEl.value;
    selectEl.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = allLabel;
    selectEl.appendChild(allOpt);
    for (const v of values) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      selectEl.appendChild(opt);
    }
    selectEl.value = values.includes(prev) ? prev : "ALL";
  };

  const renderTaskList = () => {
    const categories = Array.from(new Set(tasks.map(t => t.category).filter(Boolean))).sort();
    const types = Array.from(new Set(tasks.map(t => t.task_type).filter(Boolean))).sort();
    const diffs = Array.from(new Set(tasks.map(t => t.difficulty).filter(Boolean))).sort();
    const services = Array.from(new Set(tasks.flatMap(t => t.services || []).filter(Boolean))).sort();

    populateFilter(catFilter, categories, `All Categories (${tasks.length})`);
    populateFilter(typeFilter, types, "All Types");
    populateFilter(diffFilter, diffs.length > 1 ? diffs : [], "All Difficulties");
    populateFilter(svcFilter, services, "All Services");

    const filtered = tasks.filter(item => {
      if (catFilter?.value && catFilter.value !== "ALL" && item.category !== catFilter.value) return false;
      if (typeFilter?.value && typeFilter.value !== "ALL" && item.task_type !== typeFilter.value) return false;
      if (diffFilter?.value && diffFilter.value !== "ALL" && item.difficulty !== diffFilter.value) return false;
      if (svcFilter?.value && svcFilter.value !== "ALL" && !(item.services || []).includes(svcFilter.value)) return false;
      return true;
    });

    if (countEl) countEl.textContent = `Showing ${filtered.length} / ${tasks.length} tasks`;
    if (taskSelect) {
      taskSelect.replaceChildren();
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = filtered.length ? "Select a Task..." : "No matching tasks";
      taskSelect.appendChild(placeholder);
      for (const item of filtered) {
        const opt = document.createElement("option");
        opt.value = item.name;
        const meta = [item.task_type, item.estimated_minutes ? `~${item.estimated_minutes}m` : ""].filter(Boolean).join(" · ");
        opt.textContent = `${item.title || item.name}${meta ? ` [${meta}]` : ""}${item.status === "in_progress" ? " (In progress)" : ""}`;
        taskSelect.appendChild(opt);
      }
      if (!filtered.some(t => t.name === selectedTaskName)) {
        selectedTaskName = filtered[0]?.name || "";
      }
      taskSelect.value = selectedTaskName;
    }
    renderDetail();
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
  passkeyBtn?.addEventListener("click", () => { enrollPasskey({ returnTo: "/tasks.html" }); });
  signOutBtn?.addEventListener("click", () => { void signOut({ returnTo: "/tasks.html" }); });
  if (consumePasskeyResult() === "success") {
    setStatus(t("common.passkeyAdded", null, "Passkey added! Next time you sign in, you can choose Passkey."));
  }

  const loadTasks = async (keepStatus = "") => {
    syncAuthUi();
    const idToken = await getValidIdToken();
    if (!idToken) {
      setStatus("Sign in above to load AWS lab tasks.");
      if (controlsEl) controlsEl.hidden = true;
      return;
    }
    setBusy(true);
    setStatus(keepStatus || `Loading stateful tasks (${api.game})...`);
    try {
      const [opts] = await Promise.all([
        api.fetchGraderOptions(idToken),
        refreshAwsAccountUi(idToken),
      ]);
      const py = opts?.backends?.find(b => b.id === "python");
      const sources = Array.isArray(py?.sources) ? py.sources : [];
      sourcesById = new Map(sources.map(s => [s.id, s]));
      if (sourceSelect && sourceWrap) {
        sourceSelect.replaceChildren();
        for (const s of sources) {
          const opt = document.createElement("option");
          opt.value = s.id;
          const envTag = s.targetEnvironment ? ` [${formatTargetEnvironmentLabel(s.targetEnvironment)}]` : "";
          opt.textContent = `${s.label || s.id}${envTag}`;
          sourceSelect.appendChild(opt);
        }
        sourceSelect.value = sources.some(s => s.id === api.game) ? api.game : (sources[0]?.id || api.game);
        sourceWrap.hidden = sources.length <= 1;
      }
      const activeSrc = sourcesById.get(sourceSelect?.value || api.game);
      if (activeSrc) {
        awsConnectUi.setPackEnvironment(activeSrc.targetEnvironment || "aws_academy");
      }
      const data = await api.sendWsCommand({ action: "accessible-list", game: api.game }, { timeoutMs: 30000 });
      tasks = Array.isArray(data.tasks) ? data.tasks : [];
      if (controlsEl) controlsEl.hidden = false;
      setStatus(keepStatus || "");
      renderTaskList();
    } catch (error) {
      setStatus(error?.message || "Unable to load tasks.");
    } finally {
      setBusy(false);
    }
  };

  keyForm?.addEventListener("submit", event => {
    event.preventDefault();
    loadTasks();
  });

  saveCredsBtn?.addEventListener("click", async () => {
    const idToken = await getValidIdToken();
    if (!idToken) {
      if (credStatus) credStatus.textContent = "Sign in first before connecting an AWS account.";
      return;
    }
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
    saveCredsBtn.disabled = true;
    if (credStatus) credStatus.textContent = "Verifying AWS connection...";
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
    if (sourceSelect.value) {
      api.setSource({ source: sourceSelect.value });
      selectedTaskName = "";
      if (resultEl) resultEl.hidden = true;
      loadTasks();
    }
  });

  for (const el of [catFilter, typeFilter, diffFilter, svcFilter]) {
    el?.addEventListener("change", () => renderTaskList());
  }

  taskSelect?.addEventListener("change", () => {
    selectedTaskName = taskSelect.value;
    selectedGuideTab = "challenge";
    if (resultEl) resultEl.hidden = true;
    renderDetail();
  });

  tabChallengeBtn?.addEventListener("click", () => {
    selectedGuideTab = "challenge";
    renderDetail();
  });

  tabDetailedBtn?.addEventListener("click", () => {
    selectedGuideTab = "detailed";
    renderDetail();
  });

  unlockGuideBtn?.addEventListener("click", async () => {
    const task = currentTask();
    if (!task || busy || !task.has_detailed_instruction || task.detailed_instruction_unlocked) return;
    const fullMarks = Number(task.full_marks ?? task.marks) || 20;
    const halfMarks = Math.max(1, Math.floor(fullMarks / 2));
    if (typeof window.confirm === "function" && !window.confirm(
      `Unlock Detailed Guide (-50% Marks)? This lowers maximum marks for this task from ${fullMarks} pts to ${halfMarks} pts and persists even after Reset or Skip.`,
    )) {
      return;
    }
    const taskId = task.task_id || task.name;
    setBusy(true);
    setStatus("Unlocking detailed guide...");
    try {
      const { data } = await api.unlockDetailedInstruction(taskId);
      tasks = tasks.map(t => (
        t.name === task.name
          ? {
              ...t,
              ...(typeof data.challenge_text === "string" && data.challenge_text ? { challenge_text: data.challenge_text } : {}),
              ...(typeof data.detailed_instruction_text === "string" ? { detailed_instruction_text: data.detailed_instruction_text } : {}),
              has_detailed_instruction: Boolean(data.has_detailed_instruction ?? t.has_detailed_instruction),
              detailed_instruction_unlocked: Boolean(data.detailed_instruction_unlocked),
              ...(Number(data.full_marks) > 0 ? { full_marks: Number(data.full_marks) } : {}),
              ...(Number(data.current_max_marks) > 0 ? { current_max_marks: Number(data.current_max_marks) } : {}),
            }
          : t
      ));
      selectedGuideTab = "detailed";
      renderDetail();
      setStatus(`Detailed guide unlocked (${halfMarks} / ${fullMarks} max marks).`);
    } catch (error) {
      setStatus(error?.message || "Could not unlock detailed guide.");
    } finally {
      setBusy(false);
    }
  });

  runBtn?.addEventListener("click", async () => {
    const task = currentTask();
    if (!task || busy) return;
    if (resultEl) resultEl.hidden = true;
    const taskId = task.task_id || task.name;
    const action = task.status === "in_progress" ? "accessible-run" : "accessible-start";
    setBusy(true);
    setStatus("Running phase...");
    try {
      const data = await api.sendWsCommand({ action, task_id: taskId, game: api.game }, { timeoutMs: 600000 });
      const passed = data.status === "COMPLETED";
      const setupFailed = action === "accessible-start" && data.status === "FAILED" && !["check", "challenge"].includes(data.current_phase);
      const pts = data.points_earned ?? data.total_points ?? 0;
      if (passed) {
        tasks = tasks.filter(t => t.name !== task.name);
        selectedTaskName = tasks[0]?.name || "";
        selectedGuideTab = "challenge";
      } else {
        tasks = tasks.map(t => (
          t.name === task.name
            ? {
                ...t,
                instruction: data.task_description || t.instruction,
                ...(typeof data.challenge_text === "string" && data.challenge_text ? { challenge_text: data.challenge_text } : {}),
                ...(typeof data.detailed_instruction_text === "string" ? { detailed_instruction_text: data.detailed_instruction_text } : {}),
                ...(data.has_detailed_instruction != null ? { has_detailed_instruction: Boolean(data.has_detailed_instruction) } : {}),
                ...(data.detailed_instruction_unlocked != null ? { detailed_instruction_unlocked: Boolean(data.detailed_instruction_unlocked) } : {}),
                ...(Number(data.full_marks) > 0 ? { full_marks: Number(data.full_marks) } : {}),
                ...(Number(data.current_max_marks) > 0 ? { current_max_marks: Number(data.current_max_marks) } : {}),
                status: setupFailed ? "not_started" : "in_progress",
                current_phase: data.current_phase,
              }
            : t
        ));
      }
      renderTaskList();
      if (resultEl) resultEl.hidden = false;
      if (resultHeading) resultHeading.textContent = passed ? "Task Passed" : "Task Update";
      if (resultPoints) resultPoints.textContent = `${task.filter || taskId}: ${pts} Marks`;
      const safeUrl = safeHttpUrl(data.report_url);
      if (resultLog) {
        resultLog.hidden = !safeUrl;
        if (safeUrl) resultLog.href = safeUrl;
      }
      setStatus(data.message || "");
    } catch (error) {
      setStatus(error?.message || "Stateful WebSocket error.");
    } finally {
      setBusy(false);
    }
  });

  resetBtn?.addEventListener("click", async () => {
    const task = currentTask();
    if (!task || busy) return;
    if (!window.confirm("Reset this stateful task? CloudFormation will delete old stacks in the background and your next run will use a fresh stack name.")) {
      return;
    }
    setBusy(true);
    setStatus(`Resetting ${task.name}...`);
    try {
      const data = await api.sendWsCommand({ action: "reset", game: api.game, task_id: task.name }, { timeoutMs: 60000 });
      if (resultEl) resultEl.hidden = true;
      await loadTasks(data.message || "Task reset.");
    } catch (error) {
      setStatus(error?.message || "Reset failed.");
    } finally {
      setBusy(false);
    }
  });

  skipBtn?.addEventListener("click", async () => {
    const task = currentTask();
    if (!task || busy) return;
    if (!window.confirm("Skip this stateful task (0 marks) and continue?")) {
      return;
    }
    setBusy(true);
    setStatus(`Skipping ${task.name}...`);
    try {
      const data = await api.sendWsCommand({ action: "skip", game: api.game, task_id: task.name }, { timeoutMs: 60000 });
      selectedTaskName = "";
      if (resultEl) resultEl.hidden = true;
      await loadTasks(data.message || "Task skipped.");
    } catch (error) {
      setStatus(error?.message || "Skip failed.");
    } finally {
      setBusy(false);
    }
  });

  if (syncAuthUi()) {
    void loadTasks();
  } else {
    setStatus("Sign in above to load AWS lab tasks.");
  }
}

if (typeof document !== "undefined" && document.getElementById("tasks-key-form")) {
  void initI18n();
  initTasksPage();
}
