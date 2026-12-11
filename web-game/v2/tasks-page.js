import { baseUrl, wsUrl, examMode, statefulGameId } from "../src/constant.js";
import { GameApi } from "./api.js?v=20261211-in-game-portal-1";
import { renderMarkdown, handleMarkdownCopyClick } from "./markdown.js?v=20261211-in-game-portal-1";
import {
  SOURCE_STORAGE_KEY,
  saveAwsCredentials,
  safeHttpUrl,
} from "./account-api.js?v=20261211-in-game-portal-1";

export function initTasksPage() {
  const playLink = document.getElementById("tasks-play-link");
  const voiceLink = document.getElementById("tasks-voice-link");
  if (examMode) {
    if (playLink) playLink.hidden = true;
    if (voiceLink) voiceLink.hidden = true;
  }

  const keyForm = document.getElementById("tasks-key-form");
  const keyInput = document.getElementById("tasks-api-key");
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
  let selectedTaskName = "";
  let busy = false;

  const setBusy = nextBusy => {
    busy = nextBusy;
    for (const btn of [runBtn, resetBtn, skipBtn]) {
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
      instructionEl.innerHTML = renderMarkdown(task.instruction || "");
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

  const loadTasks = async (keepStatus = "") => {
    const key = keyInput?.value?.trim() || localStorage.getItem("api_key")?.trim() || "";
    if (!key) {
      setStatus("Enter your API key above to load AWS lab tasks.");
      if (controlsEl) controlsEl.hidden = true;
      return;
    }
    localStorage.setItem("api_key", key);
    setBusy(true);
    setStatus(keepStatus || `Loading stateful tasks (${api.game})...`);
    try {
      const opts = await api.fetchGraderOptions();
      const py = opts?.backends?.find(b => b.id === "python");
      const sources = Array.isArray(py?.sources) ? py.sources : [];
      if (sourceSelect && sourceWrap) {
        sourceSelect.replaceChildren();
        for (const s of sources) {
          const opt = document.createElement("option");
          opt.value = s.id;
          opt.textContent = s.label || s.id;
          sourceSelect.appendChild(opt);
        }
        sourceSelect.value = sources.some(s => s.id === api.game) ? api.game : (sources[0]?.id || api.game);
        sourceWrap.hidden = sources.length <= 1;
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
    const key = keyInput?.value?.trim() || localStorage.getItem("api_key")?.trim() || "";
    if (!key) {
      if (credStatus) credStatus.textContent = "Enter and save your API key first.";
      return;
    }
    localStorage.setItem("api_key", key);
    saveCredsBtn.disabled = true;
    if (credStatus) credStatus.textContent = "Saving AWS credentials...";
    try {
      const res = await saveAwsCredentials({
        baseUrl,
        apiKey: key,
        rawCredentials: credsInput?.value || "",
      });
      if (credStatus) credStatus.textContent = typeof res === "string" ? res : (res?.message || "AWS credentials saved.");
      if (credsInput) credsInput.value = "";
    } catch (error) {
      if (credStatus) credStatus.textContent = error?.message || "Unable to save AWS credentials.";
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
    if (resultEl) resultEl.hidden = true;
    renderDetail();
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
      const pts = data.points_earned ?? data.total_points ?? 0;
      if (passed) {
        tasks = tasks.filter(t => t.name !== task.name);
        selectedTaskName = tasks[0]?.name || "";
      } else {
        tasks = tasks.map(t => (
          t.name === task.name
            ? {
                ...t,
                instruction: data.task_description || t.instruction,
                status: "in_progress",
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

  const savedKey = localStorage.getItem("api_key")?.trim() || "";
  if (keyInput && savedKey) {
    keyInput.value = savedKey;
    loadTasks();
  }
}

if (typeof document !== "undefined" && document.getElementById("tasks-key-form")) {
  initTasksPage();
}
