import { authHeaders, consumePasskeyResult, enrollPasskey, getCurrentUser, getValidIdToken, signIn, signOut } from "./auth.js?v=20261217-cognito-29";
import { initI18n } from "./i18n.js?v=20261217-i18n-6";

const ADMIN_BASE = "/Admin";
const CSRF_HEADER = "AWSWarriorAdmin";

export function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (text && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function maskApiKey(key) {
  const text = String(key || "");
  if (text.length <= 8) return "****";
  return `${text.slice(0, 4)}...${text.slice(-4)}`;
}

export function maskEmail(value) {
  const text = String(value || "").trim();
  const atIdx = text.indexOf("@");
  if (atIdx <= 0 || atIdx === text.length - 1) return text;
  const local = text.slice(0, atIdx);
  const domain = text.slice(atIdx + 1);
  let maskedLocal;
  if (local.length <= 1) maskedLocal = "*";
  else if (local.length === 2) maskedLocal = `${local[0]}*`;
  else maskedLocal = `${local.slice(0, 2)}***`;

  const dotParts = domain.split(".").filter(Boolean);
  let maskedDomain;
  if (dotParts.length >= 2) {
    const firstChar = dotParts[0][0] || "*";
    const tld = dotParts[dotParts.length - 1];
    maskedDomain = `${firstChar}***.${tld}`;
  } else {
    maskedDomain = `${domain[0] || "*"}***`;
  }
  return `${maskedLocal}@${maskedDomain}`;
}

export function maskEmailsInText(text) {
  return String(text || "").replace(/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/g, m => maskEmail(m));
}

export function computeConceptWeightSum(concepts) {
  if (!Array.isArray(concepts)) return 0;
  return concepts.reduce((sum, item) => sum + (Number.isFinite(Number(item?.weight)) ? Number(item.weight) : 0), 0);
}

export function sortGradebookStudents(students, sortMode = "rank") {
  const list = Array.isArray(students) ? [...students] : [];
  if (sortMode === "flags") {
    return list.sort((a, b) => {
      const ha = Number(a?.highFlagCount || 0);
      const hb = Number(b?.highFlagCount || 0);
      if (ha !== hb) return hb - ha;
      const fa = Number(a?.integrityFlagCount || 0);
      const fb = Number(b?.integrityFlagCount || 0);
      if (fa !== fb) return fb - fa;
      const feA = Number(a?.totalFailEvents || 0);
      const feB = Number(b?.totalFailEvents || 0);
      if (feA !== feB) return feB - feA;
      return Number(a?.rank || 999999) - Number(b?.rank || 999999);
    });
  }
  if (sortMode === "email") {
    return list.sort((a, b) => String(a?.email || "").toLowerCase().localeCompare(String(b?.email || "").toLowerCase()));
  }
  if (sortMode === "time") {
    return list.sort((a, b) => {
      const ta = String(a?.lastPassTimeUtc || "") || "9999-99-99 99:99:99";
      const tb = String(b?.lastPassTimeUtc || "") || "9999-99-99 99:99:99";
      if (ta !== tb) return ta.localeCompare(tb);
      const ma = Number(a?.totalMarks || 0);
      const mb = Number(b?.totalMarks || 0);
      if (ma !== mb) return mb - ma;
      return String(a?.email || "").toLowerCase().localeCompare(String(b?.email || "").toLowerCase());
    });
  }
  return list.sort((a, b) => {
    const ma = Number(a?.totalMarks || 0);
    const mb = Number(b?.totalMarks || 0);
    if (ma !== mb) return mb - ma;
    const pa = Number(a?.passedCount || 0);
    const pb = Number(b?.passedCount || 0);
    if (pa !== pb) return pb - pa;
    const ta = String(a?.lastPassTimeUtc || "") || "9999-99-99 99:99:99";
    const tb = String(b?.lastPassTimeUtc || "") || "9999-99-99 99:99:99";
    if (ta !== tb) return ta.localeCompare(tb);
    return String(a?.email || "").toLowerCase().localeCompare(String(b?.email || "").toLowerCase());
  });
}

export function validateVoiceQuestionForm(form) {
  const id = String(form?.id || "").trim();
  const serviceId = String(form?.serviceId || "").trim();
  const title = String(form?.title || "").trim();
  const status = String(form?.status || "draft").trim();
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return "Question ID must match a-z, A-Z, 0-9, -, _.";
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(serviceId)) return "Service ID is required.";
  if (!title || title.length > 150) return "Title must be 1-150 characters.";
  if (!["draft", "approved", "retired"].includes(status)) return "Invalid status.";
  const promptEn = String(form?.prompts?.["en-US"] || "").trim();
  if (!promptEn) return "English (en-US) prompt is required.";
  const concepts = Array.isArray(form?.concepts) ? form.concepts : [];
  if (!concepts.length || concepts.length > 8) return "Include 1-8 concepts.";
  const seen = new Set();
  for (const c of concepts) {
    const cid = String(c?.id || "").trim();
    const desc = String(c?.description || "").trim();
    const w = Number(c?.weight);
    if (!/^[a-zA-Z0-9_-]{1,60}$/.test(cid) || seen.has(cid)) return `Invalid or duplicate concept ID: ${cid || "(empty)"}`;
    if (!desc) return `Concept description required for ${cid}.`;
    if (!Number.isInteger(w) || w < 1 || w > 100) return `Concept weight for ${cid} must be 1-100.`;
    seen.add(cid);
  }
  const totalWeight = computeConceptWeightSum(concepts);
  if (totalWeight !== 100) return `Concept weights must sum to 100 (currently ${totalWeight}).`;
  if (!String(form?.referenceAnswer || "").trim()) return "Reference answer is required.";
  return null;
}

function el(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "className") node.className = String(v);
    else if (k === "hidden") node.hidden = Boolean(v);
    else if (k === "disabled") node.disabled = Boolean(v);
    else node.setAttribute(k, String(v));
  }
  if (text !== null && text !== undefined) {
    if (Array.isArray(text)) {
      for (const child of text) {
        if (child === null || child === undefined) continue;
        if (typeof Node !== "undefined" && child instanceof Node) node.appendChild(child);
        else node.appendChild(document.createTextNode(String(child)));
      }
    } else if (typeof Node !== "undefined" && text instanceof Node) {
      node.appendChild(text);
    } else {
      node.textContent = String(text);
    }
  }
  return node;
}

function pill(text, tone = "") {
  return el("span", { className: `admin-pill ${tone}`.trim() }, text);
}

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function downloadBlob(filename, content, mimeType) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function parseDownloadFilename(contentDisposition, fallback) {
  const match = String(contentDisposition || "").match(/filename="?([^";\r\n]+)"?/i);
  return match && match[1] ? match[1] : fallback;
}

async function apiFetch(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const idToken = await getValidIdToken();
  if (!idToken) {
    const err = new Error("Sign in with an instructor account to access Teacher Admin.");
    err.status = 401;
    throw err;
  }
  const headers = authHeaders(idToken, { ...(options.headers || {}) });
  if (method !== "GET" && method !== "HEAD") {
    headers["X-Requested-With"] = CSRF_HEADER;
  }
  if (options.jsonBody !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const resp = await fetch(`${ADMIN_BASE}${path}`, {
    method,
    headers,
    body: options.jsonBody !== undefined ? JSON.stringify(options.jsonBody) : options.body,
  });
  const ct = resp.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const data = await resp.json();
    if (!resp.ok) {
      const err = new Error(data?.error || data?.message || `HTTP ${resp.status}`);
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return { status: resp.status, data };
  }
  const text = await resp.text();
  if (!resp.ok) {
    const err = new Error(text || `HTTP ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return { status: resp.status, text };
}

function initAdminApp() {
  const state = {
    teacherEmail: "",
    maskEmails: true,
    auditEntries: [],
    activeDrilldownEmail: "",
    overview: null,
    gradebook: null,
    users: [],
    generatedCredentials: [],
    graderConfig: null,
    mpStatus: null,
    voiceData: null,
    activeTab: "overview",
    editingVoiceRev: null,
  };

  function displayEmail(email) {
    return state.maskEmails ? maskEmail(email) : String(email || "");
  }

  function displayText(text) {
    return state.maskEmails ? maskEmailsInText(text) : String(text || "");
  }

  function syncMaskToggleBtn() {
    const btn = document.getElementById("admin-mask-emails-btn");
    if (!btn) return;
    btn.setAttribute("aria-pressed", state.maskEmails ? "true" : "false");
    btn.textContent = state.maskEmails ? "Emails: Masked (PII Safe)" : "Emails: Visible (Click to Mask)";
  }

  const loginView = document.getElementById("admin-login-view");
  const appView = document.getElementById("admin-app-view");
  const loginForm = document.getElementById("admin-login-form");
  const loginStatus = document.getElementById("admin-login-status");
  const globalBanner = document.getElementById("admin-global-banner");
  const sessionTimer = document.getElementById("admin-session-timer");

  function setStatus(node, msg, isError = false) {
    if (!node) return;
    node.textContent = msg || "";
    node.classList.toggle("is-error", Boolean(isError));
  }

  function showBanner(msg, isError = false) {
    if (!globalBanner) return;
    if (!msg) {
      globalBanner.hidden = true;
      globalBanner.textContent = "";
      return;
    }
    globalBanner.hidden = false;
    globalBanner.textContent = msg;
    globalBanner.classList.toggle("is-error", Boolean(isError));
  }

  function openConfirmDialog({ title, message, keyword }) {
    const dialog = document.getElementById("admin-confirm-dialog");
    const form = document.getElementById("admin-confirm-form");
    const input = document.getElementById("ac-input");
    const errEl = document.getElementById("ac-error");
    document.getElementById("ac-title").textContent = title;
    document.getElementById("ac-message").textContent = message;
    document.getElementById("ac-label").textContent = `Type "${keyword}" to confirm`;
    input.value = "";
    setStatus(errEl, "", false);

    return new Promise(resolve => {
      function cleanup(val) {
        form.onsubmit = null;
        document.getElementById("ac-cancel-btn").onclick = null;
        dialog.oncancel = null;
        if (dialog.open) dialog.close();
        resolve(val);
      }
      form.onsubmit = evt => {
        evt.preventDefault();
        if (input.value.trim() !== keyword) {
          setStatus(errEl, `Please type ${keyword} exactly.`, true);
          return;
        }
        cleanup(true);
      };
      document.getElementById("ac-cancel-btn").onclick = () => cleanup(false);
      dialog.oncancel = () => cleanup(false);
      dialog.showModal();
      input.focus();
    });
  }

  function showLogin(msg = "", isError = false) {
    loginView.hidden = false;
    appView.hidden = true;
    const signOutBtn = document.getElementById("admin-login-signout");
    if (signOutBtn) signOutBtn.hidden = !Boolean(getCurrentUser()?.email);
    setStatus(loginStatus, msg, isError);
  }

  function showWorkspace(sessionData) {
    loginView.hidden = true;
    appView.hidden = false;
    state.teacherEmail = String(sessionData.email || getCurrentUser()?.email || "");
    document.getElementById("admin-stack-heading").textContent = `${sessionData.stackName || "AWS Warrior"} — Teacher Admin`;
    if (sessionTimer) {
      sessionTimer.textContent = state.teacherEmail ? `Teacher: ${displayEmail(state.teacherEmail)}` : "Cognito session active";
    }
    void loadAllInitial();
  }

  // Tabs
  const tabs = [...document.querySelectorAll('.admin-tablist [role="tab"]')];
  function selectTab(tabId) {
    state.activeTab = tabId.replace(/^tab-/, "");
    for (const tab of tabs) {
      const selected = tab.id === tabId;
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
      const panel = document.getElementById(tab.id.replace(/^tab-/, "panel-"));
      if (panel) panel.hidden = !selected;
    }
    if (state.activeTab === "gradebook" && !state.gradebook) void loadGradebook();
    if (state.activeTab === "keys" && !state.users.length) void loadUsers();
    if (state.activeTab === "packs" && !state.graderConfig) void loadPacks();
    if (state.activeTab === "coop" && !state.mpStatus) void loadMultiplayer();
    if (state.activeTab === "voice" && !state.voiceData) void loadVoice();
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener("click", () => selectTab(tab.id));
    tab.addEventListener("keydown", evt => {
      let nextIdx = -1;
      if (evt.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
      else if (evt.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (evt.key === "Home") nextIdx = 0;
      else if (evt.key === "End") nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        evt.preventDefault();
        tabs[nextIdx].focus();
        selectTab(tabs[nextIdx].id);
      }
    });
  });

  // Tab 1: Overview & Audit
  async function loadOverview() {
    const [{ data: ov }, { data: au }] = await Promise.all([
      apiFetch("/overview"),
      apiFetch("/audit?limit=100"),
    ]);
    state.overview = ov;
    const grid = document.getElementById("overview-kpis");
    const creds = ov.awsCredentials || {};
    const mp = ov.multiplayer || {};
    const voice = ov.voice || {};
    const kpis = [
      { label: "Enrolled Students", val: String(ov.studentsCount ?? 0), sub: `${ov.missions?.activeStudents ?? 0} with passed labs` },
      { label: "AWS Academy Creds", val: `${creds.valid ?? 0} valid`, sub: `${creds.expiringSoon ?? 0} expiring <30m · ${creds.expired ?? 0} expired` },
      { label: "Lab Submissions", val: `${ov.missions?.totalPassed ?? 0} passed`, sub: `${ov.missions?.totalFailedRows ?? 0} failed log records` },
      { label: "Lab Packs", val: `${ov.labPacks?.enabled ?? 0} / ${ov.labPacks?.total ?? 0}`, sub: "Enabled student packs" },
      { label: "Co-op MicroVMs", val: mp.available ? (mp.enabled ? `${mp.runningMicrovmCount ?? 0} live` : "Paused") : "Off", sub: mp.available ? `$${mp.estimatedHourlyBaselineUsd ?? 0}/hr · ${mp.savedProfileCount ?? 0} profiles` : "Not enabled in stack" },
      { label: "Voice Q&A Bank", val: voice.available ? `${voice.approved ?? 0} approved` : "Off", sub: voice.available ? `${voice.draft ?? 0} drafts · ${voice.coveredServices ?? 0}/${voice.totalServices ?? 0} services` : "Not enabled in stack" },
    ];
    grid.replaceChildren(
      ...kpis.map(k => {
        const card = el("div", { className: "admin-kpi-card" });
        card.append(
          el("span", { className: "admin-kpi-label" }, k.label),
          el("strong", { className: "admin-kpi-val" }, k.val),
          el("span", { className: "admin-kpi-sub" }, k.sub),
        );
        return card;
      }),
    );

    const ovToggleBtn = document.getElementById("ov-toggle-coop-btn");
    if (ovToggleBtn) {
      ovToggleBtn.disabled = !mp.available;
      ovToggleBtn.textContent = mp.enabled ? "Pause Co-op (Solo Mode)" : "Resume Co-op Multiplayer";
    }

    state.auditEntries = au.entries || [];
    renderAudit();
  }

  function renderAudit() {
    const tbody = document.getElementById("audit-tbody");
    const rows = (state.auditEntries || []).map(entry => {
      const tr = el("tr");
      tr.append(
        el("td", {}, entry.timestamp || ""),
        el("td", {}, entry.action || ""),
        el("td", {}, displayText(entry.target || "")),
        el("td", {}, displayText(JSON.stringify(entry.details || {}))),
        el("td", {}, entry.ipHash || ""),
      );
      return tr;
    });
    tbody.replaceChildren(...(rows.length ? rows : [el("tr", {}, null)]));
    if (!rows.length) {
      const tr = el("tr");
      tr.appendChild(el("td", { colspan: "5" }, "No audit log entries recorded yet."));
      tbody.replaceChildren(tr);
    }
  }

  async function downloadBinaryExport(path, acceptMime, fallbackFilename) {
    const idToken = await getValidIdToken();
    if (!idToken) {
      showLogin("Session expired. Please sign in again.", true);
      return;
    }
    const resp = await fetch(`${ADMIN_BASE}${path}`, {
      method: "GET",
      headers: authHeaders(idToken, { Accept: acceptMime }),
    });
    if (resp.status === 401) {
      showLogin("Session expired. Please sign in again.", true);
      return;
    }
    if (!resp.ok) {
      let msg = `Export failed (HTTP ${resp.status})`;
      try {
        const errJson = await resp.json();
        if (errJson?.error) msg = errJson.error;
      } catch {
        // Ignore parse failure on binary error body
      }
      showBanner(msg, true);
      return;
    }
    const blob = await resp.blob();
    const fname = parseDownloadFilename(resp.headers.get("content-disposition"), fallbackFilename);
    downloadBlob(fname, blob, acceptMime);
  }

  document.getElementById("ov-refresh-audit-btn").onclick = () => void loadOverview();
  document.getElementById("ov-export-xlsx-btn").onclick = () => {
    void downloadBinaryExport("/gradebook/export.xlsx", XLSX_MIME, "aws-warrior-gradebook-all.xlsx");
  };
  document.getElementById("ov-toggle-coop-btn").onclick = async () => {
    const enabled = !(state.overview?.multiplayer?.enabled);
    if (!enabled) {
      const ok = await openConfirmDialog({
        title: "Pause Co-op Class-Wide",
        message: "All connected students will automatically transition to Single-Player (Solo) mode within seconds. AWS labs remain unaffected.",
        keyword: "DISABLE",
      });
      if (!ok) return;
    }
    await apiFetch("/multiplayer/config", { method: "POST", jsonBody: { enabled } });
    showBanner(enabled ? "Co-op Multiplayer resumed." : "Co-op Multiplayer paused class-wide.");
    state.mpStatus = null;
    await loadOverview();
  };

  // Tab 2: Gradebook
  async function loadGradebook() {
    const pack = document.getElementById("gb-pack-select").value;
    const qs = pack ? `?game=${encodeURIComponent(pack)}` : "";
    const { data } = await apiFetch(`/gradebook${qs}`);
    state.gradebook = data;
    renderGradebook();
  }

  function renderGradebook() {
    const data = state.gradebook;
    if (!data) return;
    const q = document.getElementById("gb-search").value.trim().toLowerCase();
    const sortMode = document.getElementById("gb-sort-select")?.value || "rank";
    const taskIds = data.taskIds || [];
    const filtered = (data.students || []).filter(
      s => !q || s.email.toLowerCase().includes(q) || maskEmail(s.email).toLowerCase().includes(q),
    );
    const students = sortGradebookStudents(filtered, sortMode);
    const piiNote = state.maskEmails ? " · Emails masked in web view (Excel export includes full emails, failures & flags)" : "";
    document.getElementById("gb-summary").textContent = `Showing ${students.length} students · ${taskIds.length} tasks (pack: ${data.game})${piiNote}`;

    const headRow = el("tr");
    headRow.append(
      el("th", { scope: "col" }, "Rank"),
      el("th", { scope: "col" }, "Student"),
      el("th", { scope: "col" }, "Total Marks"),
      el("th", { scope: "col" }, "Labs Passed"),
      el("th", { scope: "col" }, "Fails"),
      el("th", { scope: "col" }, "Integrity"),
      el("th", { scope: "col" }, "Last Pass (HKT)"),
      el("th", { scope: "col" }, "Voice (R / QA / MP)"),
      ...taskIds.map(tid => el("th", { scope: "col" }, tid)),
    );
    document.getElementById("gb-thead").replaceChildren(headRow);

    const tbody = document.getElementById("gb-tbody");
    const rows = students.map(st => {
      const tr = el("tr");
      const nameCell = el("th", { scope: "row" });
      const btn = el("button", { type: "button", className: "admin-btn-secondary" }, displayEmail(st.email));
      btn.onclick = () => void openStudentDrilldown(st.email);
      nameCell.appendChild(btn);

      const rankLabel = st.rank ? `#${st.rank} (${Number(st.percentile ?? 0).toFixed(0)}%)` : "-";
      const marksLabel = `${st.totalMarks ?? 0}${st.fullMarksTotal && st.fullMarksTotal !== st.totalMarks ? ` / ${st.fullMarksTotal}` : ""}`;
      const labSummary = `${st.passedCount}${st.guidedCount ? ` (${st.guidedCount} guided)` : ""}`;
      const failsLabel = String(st.totalFailEvents ?? 0);
      const intTd = el("td");
      const flagCnt = Number(st.integrityFlagCount || 0);
      const highCnt = Number(st.highFlagCount || 0);
      if (highCnt > 0) {
        intTd.appendChild(pill(`${highCnt} HIGH (${flagCnt})`, "is-bad"));
      } else if (flagCnt > 0) {
        intTd.appendChild(pill(`${flagCnt} WARN`, "is-warn"));
      } else {
        intTd.appendChild(pill("Clean", "is-ok"));
      }
      if (st.integrityFlagsSummary) {
        intTd.title = st.integrityFlagsSummary;
      }
      const lastPassHkt = st.lastPassTimeHkt || "-";
      const v = st.voice || {};
      const voiceSummary = `${v.readingPassed ?? 0} / ${v.qaPassed ?? 0} / ${v.mp ?? 0} MP`;
      tr.append(
        el("td", {}, rankLabel),
        nameCell,
        el("td", {}, marksLabel),
        el("td", {}, labSummary),
        el("td", {}, failsLabel),
        intTd,
        el("td", { title: st.lastPassTimeUtc ? `UTC: ${st.lastPassTimeUtc}` : "" }, lastPassHkt),
        el("td", {}, voiceSummary),
      );

      for (const tid of taskIds) {
        const td = el("td");
        const cell = st.tasks?.[tid];
        if (!cell) {
          td.textContent = "-";
        } else if (cell.status === "passed") {
          td.appendChild(pill(cell.hintUsed ? `PASS -50% (${cell.marks})` : `PASS (${cell.marks})`, cell.hintUsed ? "is-warn" : "is-ok"));
          const hkt = cell.hktTime || "";
          const shortTime = hkt.length >= 16 ? hkt.slice(5, 16) : (hkt || cell.timestamp || "");
          if (shortTime) {
            const rankTag = cell.taskTimeRank ? ` · #${cell.taskTimeRank}` : "";
            td.title = `HKT: ${hkt || cell.timestamp} | UTC: ${cell.utcTime || cell.timestamp}${rankTag}`;
            td.appendChild(el("span", { className: "admin-cell-time" }, `${shortTime}${rankTag}`));
          }
        } else if (cell.status === "failed") {
          td.appendChild(pill("FAIL", "is-bad"));
        } else {
          td.appendChild(pill(cell.stateStatus || "ACTIVE", ""));
        }
        tr.appendChild(td);
      }
      return tr;
    });
    tbody.replaceChildren(...rows);
    renderIntegrityFlags(q);
  }

  function renderIntegrityFlags(filterQuery = "") {
    const data = state.gradebook;
    const summaryEl = document.getElementById("gb-integrity-summary");
    const tbody = document.getElementById("gb-integrity-tbody");
    if (!summaryEl || !tbody) return;
    if (!data) {
      summaryEl.textContent = "No gradebook loaded.";
      tbody.replaceChildren();
      return;
    }
    const q = (filterQuery || document.getElementById("gb-search")?.value || "").trim().toLowerCase();
    const allFlags = data.integrityFlags || [];
    const flags = allFlags.filter(
      fl =>
        !q ||
        fl.email.toLowerCase().includes(q) ||
        maskEmail(fl.email).toLowerCase().includes(q) ||
        String(fl.relatedEmail || "").toLowerCase().includes(q) ||
        String(fl.flagType || "").toLowerCase().includes(q) ||
        String(fl.task || "").toLowerCase().includes(q),
    );
    const highCnt = flags.filter(f => f.severity === "HIGH").length;
    const medCnt = flags.filter(f => f.severity === "MEDIUM").length;
    summaryEl.textContent = flags.length
      ? `${flags.length} flag(s): ${highCnt} HIGH, ${medCnt} MEDIUM`
      : "No cheating or anomaly flags triggered for current filter.";

    if (!flags.length) {
      const tr = el("tr");
      tr.appendChild(el("td", { colspan: "7" }, "No flagged academic integrity anomalies."));
      tbody.replaceChildren(tr);
      return;
    }

    tbody.replaceChildren(
      ...flags.map(fl => {
        const tr = el("tr");
        const sevTone = fl.severity === "HIGH" ? "is-bad" : fl.severity === "MEDIUM" ? "is-warn" : "";
        const sevTd = el("td");
        sevTd.appendChild(pill(fl.severity, sevTone));
        const stuCell = el("td");
        const stuBtn = el("button", { type: "button", className: "admin-btn-secondary" }, displayEmail(fl.email));
        stuBtn.onclick = () => void openStudentDrilldown(fl.email);
        stuCell.appendChild(stuBtn);
        tr.append(
          sevTd,
          el("td", {}, fl.flagType),
          stuCell,
          el("td", {}, fl.relatedEmail ? displayText(fl.relatedEmail) : "-"),
          el("td", {}, fl.task || "-"),
          el("td", {}, displayText(fl.evidence || "")),
          el("td", {}, fl.detectedAtHkt || "-"),
        );
        return tr;
      }),
    );
  }

  document.getElementById("gb-pack-select").onchange = () => void loadGradebook();
  document.getElementById("gb-sort-select").onchange = () => renderGradebook();
  document.getElementById("gb-search").oninput = () => renderGradebook();
  document.getElementById("gb-refresh-btn").onclick = () => void loadGradebook();
  document.getElementById("gb-export-xlsx-btn").onclick = () => {
    const pack = document.getElementById("gb-pack-select").value;
    const qs = pack ? `?game=${encodeURIComponent(pack)}` : "";
    const safePack = pack || "all";
    void downloadBinaryExport(`/gradebook/export.xlsx${qs}`, XLSX_MIME, `aws-warrior-gradebook-${safePack}.xlsx`);
  };

  // Student Drilldown
  async function openStudentDrilldown(email) {
    const dialog = document.getElementById("student-drilldown-dialog");
    const title = document.getElementById("sd-title");
    const meta = document.getElementById("sd-meta");
    const statusEl = document.getElementById("sd-status");
    const bodyEl = document.getElementById("sd-body");
    state.activeDrilldownEmail = email;
    title.textContent = displayEmail(email);
    setStatus(statusEl, "Loading student details...", false);
    bodyEl.replaceChildren();
    if (!dialog.open) dialog.showModal();

    const { data } = await apiFetch(`/students/${encodeURIComponent(email)}`);
    setStatus(statusEl, "", false);
    const aws = data.awsSessionStatus || {};
    const formatAuthMode = m => {
      const clean = String(m || "").toLowerCase();
      if (clean === "cross_account_role") return "Cross-Account Role";
      if (clean === "iam_key") return "IAM Access Key";
      if (clean === "sts_temp") return "AWS Academy (4h)";
      return clean || "—";
    };
    meta.textContent = `AWS Account: ${aws.status || "missing"}${aws.accountId ? ` (${aws.accountId} · ${formatAuthMode(aws.authMode)})` : ""} · Voice MP: ${data.voice?.available ? data.voice.mp : "N/A"}${data.multiplayerProfile ? ` · Co-op Name: ${data.multiplayerProfile.displayName}` : ""}`;

    const parts = [];

    // AWS Account Binding & Permanent Change History
    const awsCard = el("div", { className: "admin-card" });
    awsCard.appendChild(el("h3", {}, "AWS Account Binding & Change History"));
    const isBound = Boolean(aws.accountId) || (aws.status && aws.status !== "missing");
    const boundRow = el("div", { className: "admin-row-card" });
    const boundInfo = el("span", {});
    if (isBound) {
      boundInfo.append(
        pill(aws.status || "bound", aws.status === "valid" ? "is-ok" : "is-warn"),
        ` Account ${aws.accountId || "—"} · ${formatAuthMode(aws.authMode)}${aws.savedAt ? ` · Saved ${aws.savedAt}` : ""}`,
      );
    } else {
      boundInfo.append(pill("not bound", ""), " No AWS account currently bound to this student.");
    }
    boundRow.appendChild(boundInfo);
    awsCard.appendChild(boundRow);

    if (isBound) {
      const unbindRow = el("div", { className: "admin-toolbar-actions", style: "margin-top: 8px; flex-wrap: wrap;" });
      const reasonInput = el("input", {
        id: "sd-unbind-reason",
        type: "text",
        maxlength: "300",
        value: "Used up AWS credits",
        placeholder: "Reason for unbinding (logged permanently)...",
        style: "flex: 1 1 220px; min-width: 180px;",
      });
      const unbindBtn = el("button", { id: "sd-unbind-aws-btn", type: "button", className: "admin-btn-danger" }, "Unbind AWS Account");
      unbindBtn.onclick = async () => {
        const reason = String(reasonInput.value || "").trim() || "Teacher unbound AWS account via Admin UI";
        const ok = await openConfirmDialog({
          title: `Unbind AWS Account for ${displayEmail(email)}`,
          message: `Unbinds AWS Account ${aws.accountId || "(unknown)"} and releases its lock so the student can connect a new AWS account. This change and reason ("${reason}") will be permanently recorded in AWS Account History and Audit Log.`,
          keyword: "UNBIND",
        });
        if (!ok) return;
        unbindBtn.disabled = true;
        try {
          const { data: res } = await apiFetch(`/students/${encodeURIComponent(email)}/unbind-aws-account`, {
            method: "POST",
            jsonBody: { confirm: "UNBIND", reason },
          });
          setStatus(statusEl, `Unbound AWS Account ${res.unboundAccountId || aws.accountId || ""} and recorded history.`);
          await openStudentDrilldown(email);
          await Promise.all([loadGradebook(), loadUsers()]);
        } finally {
          unbindBtn.disabled = false;
        }
      };
      unbindRow.append(reasonInput, unbindBtn);
      awsCard.appendChild(unbindRow);
    }

    const history = Array.isArray(data.awsAccountHistory) ? data.awsAccountHistory : [];
    const histHeading = el("h4", { style: "margin: 12px 0 6px; font-size: 12.5px; color: #9be8d8;" }, `Account Change History (${history.length})`);
    awsCard.appendChild(histHeading);
    if (!history.length) {
      awsCard.appendChild(el("p", { className: "admin-note", style: "margin: 0;" }, "No AWS account bind/unbind history recorded yet."));
    } else {
      const tableWrap = el("div", { className: "admin-table-wrap" });
      const tbl = el("table", { className: "admin-table" });
      const thead = el("thead");
      const headTr = el("tr");
      for (const col of ["Time (UTC)", "Event", "AWS Account", "Mode", "By", "Reason"]) {
        headTr.appendChild(el("th", { scope: "col" }, col));
      }
      thead.appendChild(headTr);
      const tbody = el("tbody");
      for (const entry of history) {
        const tr = el("tr");
        const ev = String(entry.eventType || "").toUpperCase();
        const evTd = el("td");
        evTd.appendChild(pill(ev || "EVENT", ev === "BOUND" ? "is-ok" : "is-warn"));
        const acctTd = el("td");
        acctTd.appendChild(el("code", {}, entry.accountId || "—"));
        tr.append(
          el("td", {}, entry.timestamp || "—"),
          evTd,
          acctTd,
          el("td", {}, formatAuthMode(entry.authMode)),
          el("td", {}, displayEmail(entry.actor || "—")),
          el("td", {}, entry.reason || "—"),
        );
        tbody.appendChild(tr);
      }
      tbl.append(thead, tbody);
      tableWrap.appendChild(tbl);
      awsCard.appendChild(tableWrap);
    }
    parts.push(awsCard);

    // Active Guards
    if (data.activeGuards?.length) {
      const box = el("div", { className: "admin-card" });
      box.appendChild(el("h3", {}, "Active Execution Locks"));
      for (const g of data.activeGuards) {
        const row = el("div", { className: "admin-row-card" });
        row.appendChild(el("span", {}, `${displayText(g.scopeKey)} (${g.action} ${g.taskId})`));
        const unlockBtn = el("button", { type: "button" }, "Unlock");
        unlockBtn.onclick = async () => {
          const gameMatch = g.scopeKey.split("#")[2] || "sample";
          await apiFetch(`/students/${encodeURIComponent(email)}/unlock-task`, {
            method: "POST",
            jsonBody: { game: gameMatch, taskId: g.taskId },
          });
          setStatus(statusEl, `Released lock ${g.scopeKey}.`);
          await openStudentDrilldown(email);
        };
        row.appendChild(unlockBtn);
        box.appendChild(row);
      }
      parts.push(box);
    }

    // Passed Tests
    const passCard = el("div", { className: "admin-card" });
    passCard.appendChild(el("h3", {}, `Passed Missions (${data.passedTests?.length ?? 0})`));
    for (const p of data.passedTests || []) {
      const row = el("div", { className: "admin-row-card" });
      row.appendChild(el("span", {}, `${p.test} — ${p.marks}/${p.fullMarks}${p.hintUsed ? " (Hint -50%)" : ""} · ${p.time}`));
      const actions = el("div", { className: "admin-toolbar-actions" });
      if (p.logUrl) actions.appendChild(el("a", { href: p.logUrl, target: "_blank", rel: "noopener noreferrer", className: "admin-btn-link" }, "Report"));
      row.appendChild(actions);
      passCard.appendChild(row);
    }
    parts.push(passCard);

    // Hint Used records
    const hintCard = el("div", { className: "admin-card" });
    hintCard.appendChild(el("h3", {}, `Hint Penalties (${data.hintUsed?.length ?? 0})`));
    for (const h of data.hintUsed || []) {
      const row = el("div", { className: "admin-row-card" });
      row.appendChild(el("span", {}, `${h.game}/${h.taskId} (unlocked ${h.unlockedAt})`));
      const clr = el("button", { type: "button" }, "Clear Hint");
      clr.onclick = async () => {
        await apiFetch(`/students/${encodeURIComponent(email)}/clear-hint`, {
          method: "POST",
          jsonBody: { game: h.game, taskId: h.taskId },
        });
        setStatus(statusEl, `Cleared hint penalty for ${h.game}/${h.taskId}.`);
        await openStudentDrilldown(email);
      };
      row.appendChild(clr);
      hintCard.appendChild(row);
    }
    parts.push(hintCard);

    // Failed Tests
    if (data.failedTests?.length) {
      const failCard = el("div", { className: "admin-card" });
      failCard.appendChild(el("h3", {}, `Recent Failed Attempts (${data.failedTests.length})`));
      for (const f of data.failedTests.slice(0, 10)) {
        const row = el("div", { className: "admin-row-card" });
        row.appendChild(el("span", {}, `${f.test} · ${f.time}`));
        if (f.logUrl) row.appendChild(el("a", { href: f.logUrl, target: "_blank", rel: "noopener noreferrer", className: "admin-btn-link" }, "Error Log"));
        failCard.appendChild(row);
      }
      parts.push(failCard);
    }

    // Voice Cooldowns
    if (data.voice?.available && data.voice.activities?.length) {
      const vCard = el("div", { className: "admin-card" });
      vCard.appendChild(el("h3", {}, "Voice Practice Cooldowns"));
      for (const a of data.voice.activities) {
        const row = el("div", { className: "admin-row-card" });
        row.appendChild(el("span", {}, `${a.activityId} (best: ${a.bestScore}${a.onCooldown ? ", 7d cooldown" : ""})`));
        if (a.onCooldown) {
          const rst = el("button", { type: "button" }, "Reset Cooldown");
          rst.onclick = async () => {
            await apiFetch(`/students/${encodeURIComponent(email)}/reset-voice-cooldown`, {
              method: "POST",
              jsonBody: { scope: "activity", activityId: a.activityId },
            });
            setStatus(statusEl, `Cleared cooldown for ${a.activityId}.`);
            await openStudentDrilldown(email);
          };
          row.appendChild(rst);
        }
        vCard.appendChild(row);
      }
      parts.push(vCard);
    }

    bodyEl.replaceChildren(...parts);

    document.getElementById("sd-clear-all-hints").onclick = async () => {
      await apiFetch(`/students/${encodeURIComponent(email)}/clear-hint`, { method: "POST", jsonBody: { clearAll: true } });
      setStatus(statusEl, "Cleared all hint penalties for student.");
      await openStudentDrilldown(email);
      await loadGradebook();
    };
    document.getElementById("sd-reset-voice-all").onclick = async () => {
      await apiFetch(`/students/${encodeURIComponent(email)}/reset-voice-cooldown`, { method: "POST", jsonBody: { scope: "all" } });
      setStatus(statusEl, "Cleared all voice cooldowns for student.");
      await openStudentDrilldown(email);
    };
    document.getElementById("sd-reset-all-marks").onclick = async () => {
      const ok = await openConfirmDialog({
        title: `Reset Marks for ${displayEmail(email)}`,
        message: "This deletes PassedTestTable, FailedTestTable, and TaskState rows for this student.",
        keyword: "RESET",
      });
      if (!ok) return;
      await apiFetch(`/students/${encodeURIComponent(email)}/reset-marks`, { method: "POST", jsonBody: { scope: "all", confirm: "RESET" } });
      setStatus(statusEl, "Student marks reset.");
      await openStudentDrilldown(email);
      await loadGradebook();
    };
  }
  document.getElementById("sd-close-x").onclick = () => document.getElementById("student-drilldown-dialog").close();
  document.getElementById("sd-close-btn").onclick = () => document.getElementById("student-drilldown-dialog").close();

  // Tab 3: Instructor-Provisioned Cognito User Accounts (No Public Self-Registration)
  async function loadUsers() {
    const { data: uData } = await apiFetch("/users");
    state.users = uData.users || [];
    renderUsers();
  }

  function renderGeneratedCredentials() {
    const card = document.getElementById("provision-results-card");
    const tbody = document.getElementById("prov-creds-tbody");
    if (!card || !tbody) return;
    const creds = state.generatedCredentials || [];
    card.hidden = creds.length === 0;
    const rows = creds.map(item => {
      const tr = el("tr");
      tr.append(
        el("th", { scope: "row" }, item.email),
        el("td", {}, el("code", {}, item.password)),
        el("td", {}, pill(item.role === "teacher" ? "TEACHER" : "STUDENT", item.role === "teacher" ? "is-ok" : "")),
        el("td", {}, item.temporary ? "Must change password (+ optional Passkey)" : "Permanent password"),
      );
      return tr;
    });
    tbody.replaceChildren(...rows);
  }

  function downloadCredentialsCsv() {
    const creds = state.generatedCredentials || [];
    if (!creds.length) return;
    const lines = [
      ["Login", "Password", "Role", "FirstSignIn"].map(csvCell).join(","),
      ...creds.map(c => [
        c.email,
        c.password,
        c.role || "student",
        c.temporary ? "Must change password" : "Permanent",
      ].map(csvCell).join(",")),
    ];
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aws-warrior-credentials-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function renderUsers() {
    const q = document.getElementById("key-search").value.trim().toLowerCase();
    const list = state.users.filter(
      u => !q || u.email.toLowerCase().includes(q) || maskEmail(u.email).toLowerCase().includes(q),
    );
    const statusNote = document.getElementById("key-orphan-status");
    if (statusNote) {
      statusNote.textContent = `Showing ${list.length} of ${state.users.length} Cognito users · Admin-provisioned only (Passkeys enabled)`;
    }
    const tbody = document.getElementById("key-tbody");
    const rows = list.map(u => {
      const tr = el("tr");
      const shownEmail = displayEmail(u.email);
      const isSelf = u.email.toLowerCase() === state.teacherEmail.toLowerCase();

      const roleCell = el("td");
      roleCell.append(
        pill(u.isTeacher ? "TEACHER" : "STUDENT", u.isTeacher ? "is-ok" : ""),
        " ",
        pill(u.enabled ? (u.status || "ACTIVE") : "DISABLED", u.enabled ? "" : "is-warn"),
      );

      const actCell = el("td");
      const runAct = async (action, extra = {}) => {
        const { data } = await apiFetch("/users/action", {
          method: "POST",
          jsonBody: { username: u.username, email: u.email, action, ...extra },
        });
        if (action === "reset_password" && data?.temporaryPassword) {
          state.generatedCredentials = [
            {
              email: data.email || u.email,
              password: data.temporaryPassword,
              role: u.isTeacher ? "teacher" : "student",
              temporary: data.temporary !== false,
            },
            ...(state.generatedCredentials || []).filter(c => c.email !== (data.email || u.email)),
          ];
          renderGeneratedCredentials();
          showBanner(`Temporary password issued for ${shownEmail} (shown in One-Time Generated Credentials above).`);
        } else {
          showBanner(`Applied "${action}" to ${shownEmail}.`);
        }
        await loadUsers();
      };
      const detailsBtn = el("button", { type: "button", className: "admin-btn-secondary" }, "AWS / Details");
      detailsBtn.onclick = () => void openStudentDrilldown(u.email);
      actCell.append(detailsBtn, " ");
      if (!isSelf) {
        const resetPwBtn = el("button", { type: "button", className: "admin-btn-secondary" }, "Reset Password");
        resetPwBtn.onclick = async () => {
          const ok = await openConfirmDialog({
            title: `Reset Password for ${shownEmail}`,
            message: "Generates a new one-time temporary password (forces password change on next sign-in) and signs out existing sessions.",
            keyword: "RESET",
          });
          if (!ok) return;
          await runAct("reset_password");
        };
        const toggleBtn = el("button", { type: "button", className: "admin-btn-secondary" }, u.enabled ? "Disable" : "Enable");
        toggleBtn.onclick = () => void runAct(u.enabled ? "disable" : "enable");
        const roleBtn = el("button", { type: "button", className: "admin-btn-secondary" }, u.isTeacher ? "Demote" : "Make Teacher");
        roleBtn.onclick = () => void runAct(u.isTeacher ? "demote" : "promote");
        const signOutBtn = el("button", { type: "button", className: "admin-btn-secondary" }, "Sign Out");
        signOutBtn.onclick = () => void runAct("signout");
        const delBtn = el("button", { type: "button", className: "admin-btn-danger" }, "Delete");
        delBtn.onclick = async () => {
          const ok = await openConfirmDialog({
            title: `Delete Cognito User ${shownEmail}`,
            message: "Permanently deletes this Cognito user account (historical DynamoDB gradebook rows are preserved).",
            keyword: "DELETE",
          });
          if (!ok) return;
          await runAct("delete", { confirm: "DELETE" });
        };
        actCell.append(resetPwBtn, " ", toggleBtn, " ", roleBtn, " ", signOutBtn, " ", delBtn);
      } else {
        actCell.append(el("span", { className: "admin-muted" }, "Current teacher"));
      }

      tr.append(
        el("th", { scope: "row" }, shownEmail),
        roleCell,
        el("td", {}, `AWS: ${u.awsAccountStatus || "missing"} · ${u.passedCount ?? 0} passed`),
        el("td", {}, u.activeSessionAt ? new Date(u.activeSessionAt * 1000).toISOString() : "None"),
        actCell,
      );
      return tr;
    });
    tbody.replaceChildren(...rows);
  }

  document.getElementById("key-search").oninput = () => renderUsers();
  document.getElementById("key-refresh-btn").onclick = () => void loadUsers();
  document.getElementById("prov-download-csv-btn").onclick = () => downloadCredentialsCsv();
  document.getElementById("prov-clear-creds-btn").onclick = () => {
    state.generatedCredentials = [];
    renderGeneratedCredentials();
  };
  document.getElementById("provision-ids-form").onsubmit = async evt => {
    evt.preventDefault();
    const resEl = document.getElementById("prov-ids-status");
    try {
      const raw = document.getElementById("prov-ids").value;
      const identifiers = raw.split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean);
      const emailDomain = document.getElementById("prov-domain").value.trim();
      const role = document.getElementById("prov-role").value;
      const permanentPassword = !document.getElementById("prov-force-change").checked;
      const { data } = await apiFetch("/users/provision", {
        method: "POST",
        jsonBody: { identifiers, emailDomain, role, permanentPassword },
      });
      document.getElementById("prov-ids").value = "";
      if (data.credentials?.length) {
        state.generatedCredentials = [...data.credentials, ...(state.generatedCredentials || [])];
        renderGeneratedCredentials();
      }
      setStatus(resEl, `Created: ${data.createdCount}, Skipped existing: ${data.skippedCount}, Failed: ${data.failedCount}`);
      await loadUsers();
    } catch (err) {
      setStatus(resEl, err.message, true);
    }
  };
  document.getElementById("provision-batch-form").onsubmit = async evt => {
    evt.preventDefault();
    const resEl = document.getElementById("prov-batch-status");
    try {
      const prefix = document.getElementById("batch-prefix").value.trim();
      const startNumber = Number(document.getElementById("batch-start").value);
      const count = Number(document.getElementById("batch-count").value);
      const emailDomain = document.getElementById("batch-domain").value.trim();
      const role = document.getElementById("batch-role").value;
      const permanentPassword = !document.getElementById("batch-force-change").checked;
      const { data } = await apiFetch("/users/provision", {
        method: "POST",
        jsonBody: { prefix, startNumber, count, emailDomain, role, permanentPassword },
      });
      if (data.credentials?.length) {
        state.generatedCredentials = [...data.credentials, ...(state.generatedCredentials || [])];
        renderGeneratedCredentials();
      }
      setStatus(resEl, `Created: ${data.createdCount}, Skipped existing: ${data.skippedCount}, Failed: ${data.failedCount}`);
      await loadUsers();
    } catch (err) {
      setStatus(resEl, err.message, true);
    }
  };

  // Tab 4: Lab Packs
  async function loadPacks() {
    const { data } = await apiFetch("/grader-config");
    state.graderConfig = data;
    renderPacks();
  }

  function renderPacks() {
    const data = state.graderConfig;
    if (!data) return;
    const backendsList = document.getElementById("packs-backends-list");
    backendsList.replaceChildren(
      ...(data.backends || []).map(b => {
        const row = el("div", { className: "admin-row-card" });
        const info = el("div");
        info.append(el("strong", {}, `${b.label || b.id} (${b.id})`), el("div", { className: "admin-muted" }, b.description || ""));
        const btn = el("button", { type: "button" }, b.enabled ? "Disable" : "Enable");
        btn.onclick = async () => {
          await apiFetch("/grader-config", {
            method: "POST",
            jsonBody: { kind: "BACKEND", id: b.id, enabled: !b.enabled },
          });
          await loadPacks();
        };
        row.append(info, pill(b.enabled ? "ENABLED" : "DISABLED", b.enabled ? "is-ok" : "is-warn"), btn);
        return row;
      }),
    );

    const select = document.getElementById("gb-pack-select");
    const prevVal = select.value;
    const packOpts = [el("option", { value: "" }, "All Packs")];
    const sourcesWrap = document.getElementById("packs-sources-list");
    sourcesWrap.replaceChildren(
      ...(data.sources || []).map(src => {
        packOpts.push(el("option", { value: src.id }, `${src.label || src.id} (${src.id})`));
        const card = el("div", { className: "admin-card" });
        const head = el("div", { className: "admin-card-head" });
        const envLabelMap = {
          aws_academy: "AWS Academy",
          aws_free_plan: "AWS Free Plan",
          any: "Any AWS",
        };
        const currentEnv = src.targetEnvironment || "aws_academy";
        head.append(
          el("strong", {}, `${src.label || src.id} (${src.id})`),
          pill(envLabelMap[currentEnv] || currentEnv, currentEnv === "aws_free_plan" ? "is-info" : ""),
          pill(src.enabled ? "ENABLED" : "DISABLED", src.enabled ? "is-ok" : "is-warn"),
        );
        const meta = el("p", { className: "admin-muted" }, `${src.source || ""} · ${(src.tasks || []).length} tasks · env: ${currentEnv}`);
        const envSelect = el("select", { "aria-label": `Target environment for ${src.id}` }, [
          el("option", { value: "aws_academy" }, "AWS Academy (aws_academy)"),
          el("option", { value: "aws_free_plan" }, "AWS Free Plan (aws_free_plan)"),
          el("option", { value: "any" }, "Any AWS (any)"),
        ]);
        envSelect.value = currentEnv;
        envSelect.onchange = async () => {
          await apiFetch("/grader-config", {
            method: "POST",
            jsonBody: { kind: "PYTHON_SOURCE", id: src.id, source: src.source, targetEnvironment: envSelect.value },
          });
          await loadPacks();
        };
        const btn = el("button", { type: "button" }, src.enabled ? "Disable Pack" : "Enable Pack");
        btn.onclick = async () => {
          await apiFetch("/grader-config", {
            method: "POST",
            jsonBody: { kind: "PYTHON_SOURCE", id: src.id, enabled: !src.enabled, source: src.source },
          });
          await loadPacks();
        };
        const actionRow = el("div", { className: "admin-action-row" }, [btn, envSelect]);
        card.append(head, meta, actionRow);
        if (src.tasks?.length) {
          const list = el("ul", { className: "admin-muted" });
          for (const t of src.tasks) {
            list.appendChild(el("li", {}, `${t.taskId}: ${t.title} (${t.difficulty || "std"}, ${t.marks} pts)`));
          }
          card.appendChild(list);
        }
        return card;
      }),
    );
    select.replaceChildren(...packOpts);
    select.value = prevVal;
  }

  document.getElementById("packs-refresh-btn").onclick = () => void loadPacks();
  document.getElementById("pack-upload-form").onsubmit = async evt => {
    evt.preventDefault();
    const statusEl = document.getElementById("pack-upload-status");
    const file = document.getElementById("pack-upload-file").files?.[0];
    const game = document.getElementById("pack-upload-game").value.trim();
    const label = document.getElementById("pack-upload-label").value.trim() || game;
    const targetEnvironment = document.getElementById("pack-upload-target-env")?.value || "";
    if (!file) return;
    try {
      setStatus(statusEl, "Requesting presigned S3 upload URL...");
      const { data: u } = await apiFetch("/lab-packs/upload-url", { method: "POST", jsonBody: { game } });
      setStatus(statusEl, "Uploading zip to GameSourceBucket...");
      const putResp = await fetch(u.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/zip" },
        body: file,
      });
      if (!putResp.ok) throw new Error(`S3 upload failed (${putResp.status})`);
      setStatus(statusEl, "Validating pack metadata and registering...");
      const { data: reg } = await apiFetch("/lab-packs/register", {
        method: "POST",
        jsonBody: {
          game,
          s3Key: u.s3Key,
          label,
          enabled: true,
          ...(targetEnvironment ? { targetEnvironment } : {}),
        },
      });
      setStatus(statusEl, `Registered pack "${reg.game}" (${reg.targetEnvironment || "aws_academy"}) with ${reg.taskCount} tasks.`);
      await loadPacks();
    } catch (err) {
      setStatus(statusEl, err.message, true);
    }
  };

  // Tab 5: Co-op & Names
  async function loadMultiplayer() {
    const { data } = await apiFetch("/multiplayer/status");
    state.mpStatus = data;
    renderMultiplayer();
  }

  function renderMultiplayer() {
    const data = state.mpStatus;
    if (!data) return;
    const pillEl = document.getElementById("coop-state-pill");
    if (!data.available) {
      pillEl.textContent = "Disabled in Stack";
      document.getElementById("coop-vms-list").replaceChildren(el("p", { className: "admin-muted" }, "Co-op Multiplayer is not enabled in this stack."));
      return;
    }
    pillEl.textContent = data.effectiveEnabled ? "Enabled" : "Paused";
    pillEl.className = `admin-pill ${data.effectiveEnabled ? "is-ok" : "is-warn"}`;
    const rc = data.runtimeConfig || {};
    document.getElementById("coop-enabled-chk").checked = data.effectiveEnabled;
    document.getElementById("coop-notice-input").value = rc.notice || "";
    document.getElementById("coop-rooms-input").value = rc.allowedRooms || "";
    document.getElementById("coop-max-vms-input").value = rc.maxActiveMicrovms || 1;
    document.getElementById("coop-hours-input").value = rc.activeHours || "";

    const guard = data.guardrail || {};
    const gPill = document.getElementById("coop-guardrail-pill");
    gPill.textContent = guard.enabled ? `Bedrock ${guard.id} v${guard.version}` : "Guardrail Off";

    const bl = data.blocklist || {};
    document.getElementById("coop-blocklist-terms").value = (bl.customTerms || []).join(", ");
    document.getElementById("coop-replace-default").checked = Boolean(bl.replaceDefaultBlocklist);
    document.getElementById("coop-blocklist-summary").textContent = `Effective blocked terms: ${bl.effectiveCount ?? 0} (built-in: ${bl.defaultCount ?? 0}, env: ${(bl.envTerms || []).length}, custom: ${(bl.customTerms || []).length})`;

    document.getElementById("coop-cost-readout").textContent = `Active MicroVMs: ${(data.activeMicrovms || []).length} · Est. $${data.estimatedHourlyBaselineUsd ?? 0}/hr`;
    const vmList = document.getElementById("coop-vms-list");
    vmList.replaceChildren(
      ...((data.activeMicrovms || []).length
        ? data.activeMicrovms.map(vm => el("div", { className: "admin-row-card" }, `${vm.microvmId} · ${vm.state} · Image v${vm.imageVersion || "?"}`))
        : [el("p", { className: "admin-muted" }, "0 active MicroVMs running ($0/hr).")]),
    );

    const profTbody = document.getElementById("coop-profiles-tbody");
    profTbody.replaceChildren(
      ...(data.profiles || []).map(p => {
        const tr = el("tr");
        const actTd = el("td");
        const rstBtn = el("button", { type: "button" }, p.locked ? "Unlock" : "Reset & Lock");
        rstBtn.onclick = async () => {
          await apiFetch(`/multiplayer/profiles/${encodeURIComponent(p.playerId)}/reset`, {
            method: "POST",
            jsonBody: { lock: !p.locked, newName: p.locked ? p.displayName : undefined },
          });
          await loadMultiplayer();
        };
        actTd.appendChild(rstBtn);
        tr.append(
          el("th", { scope: "row" }, p.playerId),
          el("td", {}, p.displayName),
          el("td", {}, String(p.changesToday ?? 0)),
          el("td", {}, p.locked ? "Locked" : "Editable"),
          actTd,
        );
        return tr;
      }),
    );
  }

  document.getElementById("coop-config-form").onsubmit = async evt => {
    evt.preventDefault();
    const statusEl = document.getElementById("coop-config-status");
    const maxVms = Number(document.getElementById("coop-max-vms-input").value || 1);
    await apiFetch("/multiplayer/config", {
      method: "POST",
      jsonBody: {
        enabled: document.getElementById("coop-enabled-chk").checked,
        notice: document.getElementById("coop-notice-input").value.trim(),
        allowedRooms: document.getElementById("coop-rooms-input").value.trim(),
        maxActiveMicrovms: maxVms,
        activeHours: document.getElementById("coop-hours-input").value.trim(),
      },
    });
    setStatus(statusEl, "Saved Co-op runtime settings.");
    await loadMultiplayer();
  };
  document.getElementById("coop-sweep-btn").onclick = async () => {
    const ok = await openConfirmDialog({
      title: "Force-Sweep Active MicroVMs",
      message: "Terminates all running/suspended Co-op MicroVMs immediately.",
      keyword: "TERMINATE",
    });
    if (!ok) return;
    const { data } = await apiFetch("/multiplayer/sweep", { method: "POST", jsonBody: { forceTerminate: true } });
    showBanner(`Swept ${data.swept ?? 0} MicroVM(s).`);
    await loadMultiplayer();
  };
  document.getElementById("coop-blocklist-form").onsubmit = async evt => {
    evt.preventDefault();
    await apiFetch("/multiplayer/blocklist", {
      method: "POST",
      jsonBody: {
        customBlockedNameTerms: document.getElementById("coop-blocklist-terms").value,
        replaceDefaultBlocklist: document.getElementById("coop-replace-default").checked,
      },
    });
    showBanner("Updated Option C blocklist.");
    await loadMultiplayer();
  };
  document.getElementById("coop-test-name-form").onsubmit = async evt => {
    evt.preventDefault();
    const resEl = document.getElementById("coop-test-name-result");
    const displayName = document.getElementById("coop-test-name-input").value;
    const { data } = await apiFetch("/multiplayer/test-name", { method: "POST", jsonBody: { displayName } });
    setStatus(resEl, `${data.allowed ? "ALLOWED" : "BLOCKED"} (${data.layer}): ${data.reason}`, !data.allowed);
  };

  // Tab 6: Voice Q&A
  async function loadVoice() {
    const status = document.getElementById("voice-status-filter").value;
    const serviceId = document.getElementById("voice-service-filter").value;
    const q = document.getElementById("voice-search").value.trim();
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (serviceId) params.set("serviceId", serviceId);
    if (q) params.set("q", q);
    const { data } = await apiFetch(`/voice/questions?${params.toString()}`);
    state.voiceData = data;
    renderVoice();
  }

  function renderVoice() {
    const data = state.voiceData;
    if (!data) return;
    const cov = data.coverage || {};
    const services = cov.services || [];
    const filterSel = document.getElementById("voice-service-filter");
    const editorSel = document.getElementById("ve-service-id");
    if (filterSel.options.length <= 1 && services.length) {
      filterSel.replaceChildren(
        el("option", { value: "" }, "All Services"),
        ...services.map(s => el("option", { value: s.serviceId }, `${s.label} (${s.serviceId})`)),
      );
      editorSel.replaceChildren(
        ...services.map(s => el("option", { value: s.serviceId }, `${s.label} (${s.serviceId})`)),
      );
    }

    const sum = data.summary || {};
    document.getElementById("voice-coverage-summary").textContent = data.available
      ? `Questions: ${sum.approved ?? 0} approved, ${sum.draft ?? 0} draft, ${sum.retired ?? 0} retired · Service Coverage: ${cov.coveredServices ?? 0} / ${cov.totalServices ?? 0}`
      : "Voice Practice is not enabled in this stack.";

    const tbody = document.getElementById("voice-tbody");
    tbody.replaceChildren(
      ...(data.questions || []).map(q => {
        const tr = el("tr");
        const statusTone = q.status === "approved" ? "is-ok" : q.status === "draft" ? "is-warn" : "";
        const actTd = el("td");
        const editBtn = el("button", { type: "button" }, "Edit");
        editBtn.onclick = () => openVoiceEditor(q);
        actTd.appendChild(editBtn);
        if (q.status === "draft" || q.status === "retired") {
          const appBtn = el("button", { type: "button", className: "admin-btn-secondary" }, "Approve");
          appBtn.onclick = () => void setVoiceStatus(q, "approve");
          actTd.append(" ", appBtn);
        }
        if (q.status !== "retired") {
          const retBtn = el("button", { type: "button", className: "admin-btn-danger" }, "Retire");
          retBtn.onclick = () => void setVoiceStatus(q, "retire");
          actTd.append(" ", retBtn);
        }
        tr.append(
          el("th", { scope: "row" }, q.serviceId),
          el("td", {}, `${q.title} (${q.id})`),
          el("td", {}, null),
          el("td", {}, Object.keys(q.prompts || {}).join(", ")),
          el("td", {}, `v${q.version} / r${q.revision}`),
          actTd,
        );
        tr.children[2].appendChild(pill(q.status, statusTone));
        return tr;
      }),
    );

    const gapsOnly = document.getElementById("voice-gaps-only").checked;
    const grid = document.getElementById("voice-coverage-grid");
    const visibleCov = services.filter(s => !gapsOnly || s.approvedCount === 0);
    grid.replaceChildren(
      ...visibleCov.slice(0, 120).map(s => {
        const chip = el("div", { className: "admin-coverage-chip" });
        chip.append(el("strong", {}, s.serviceId), el("div", { className: "admin-muted" }, `Approved: ${s.approvedCount} · Draft: ${s.draftCount}`));
        return chip;
      }),
    );
  }

  async function setVoiceStatus(q, action) {
    await apiFetch(`/voice/questions/${encodeURIComponent(q.serviceId)}/${encodeURIComponent(q.id)}/status`, {
      method: "POST",
      jsonBody: { action, expectedRevision: q.revision },
    });
    showBanner(`Updated ${q.serviceId}/${q.id} -> ${action}.`);
    await loadVoice();
  }

  function renderConceptRows(concepts) {
    const list = document.getElementById("ve-concepts-list");
    function updateSum() {
      const rows = [...list.querySelectorAll(".admin-concept-row")].map(r => ({
        weight: Number(r.querySelector(".ve-c-weight").value || 0),
      }));
      const total = computeConceptWeightSum(rows);
      const pillEl = document.getElementById("ve-weight-sum");
      pillEl.textContent = `Total: ${total} / 100`;
      pillEl.className = `admin-pill ${total === 100 ? "is-ok" : "is-bad"}`;
    }
    list.replaceChildren(
      ...concepts.map(c => {
        const row = el("div", { className: "admin-concept-row" });
        const idIn = el("input", { type: "text", className: "ve-c-id", value: c.id || "", placeholder: "concept-id", required: "true" });
        const descIn = el("input", { type: "text", className: "ve-c-desc", value: c.description || "", placeholder: "Concept description", required: "true" });
        const wIn = el("input", { type: "number", className: "ve-c-weight", value: String(c.weight ?? 50), min: "1", max: "100", required: "true" });
        wIn.oninput = updateSum;
        const rmBtn = el("button", { type: "button", className: "admin-btn-secondary" }, "Remove");
        rmBtn.onclick = () => {
          row.remove();
          updateSum();
        };
        row.append(idIn, descIn, wIn, rmBtn);
        return row;
      }),
    );
    updateSum();
  }

  function openVoiceEditor(question = null) {
    const dialog = document.getElementById("voice-editor-dialog");
    state.editingVoiceRev = question ? question.revision : null;
    document.getElementById("ve-title").textContent = question ? `Edit ${question.serviceId}/${question.id}` : "New Voice Q&A Question";
    document.getElementById("ve-service-id").value = question?.serviceId || document.getElementById("ve-service-id").options[0]?.value || "s3";
    document.getElementById("ve-service-id").disabled = Boolean(question);
    document.getElementById("ve-question-id").value = question?.id || "";
    document.getElementById("ve-question-id").disabled = Boolean(question);
    document.getElementById("ve-q-title").value = question?.title || "";
    document.getElementById("ve-q-status").value = question?.status || "draft";
    document.getElementById("ve-prompt-en").value = question?.prompts?.["en-US"] || "";
    document.getElementById("ve-prompt-hk").value = question?.prompts?.["zh-HK"] || "";
    document.getElementById("ve-prompt-cn").value = question?.prompts?.["zh-CN"] || "";
    document.getElementById("ve-reference-answer").value = question?.referenceAnswer || "";
    document.getElementById("ve-acceptable-answers").value = (question?.acceptableAnswers || []).join("\n");
    document.getElementById("ve-misconceptions").value = (question?.misconceptions || []).join("\n");
    document.getElementById("ve-sources").value = (question?.sources || []).join("\n");
    setStatus(document.getElementById("ve-error"), "", false);
    renderConceptRows(question?.concepts || [{ id: "core-concept", description: "", weight: 100 }]);
    if (!dialog.open) dialog.showModal();
  }

  document.getElementById("ve-add-concept-btn").onclick = () => {
    const existing = [...document.querySelectorAll("#ve-concepts-list .admin-concept-row")].map(r => ({
      id: r.querySelector(".ve-c-id").value,
      description: r.querySelector(".ve-c-desc").value,
      weight: Number(r.querySelector(".ve-c-weight").value),
    }));
    existing.push({ id: "", description: "", weight: 0 });
    renderConceptRows(existing);
  };
  document.getElementById("ve-close-x").onclick = () => document.getElementById("voice-editor-dialog").close();
  document.getElementById("ve-cancel-btn").onclick = () => document.getElementById("voice-editor-dialog").close();
  document.getElementById("voice-editor-form").onsubmit = async evt => {
    evt.preventDefault();
    const errEl = document.getElementById("ve-error");
    const serviceId = document.getElementById("ve-service-id").value;
    const id = document.getElementById("ve-question-id").value.trim();
    const prompts = { "en-US": document.getElementById("ve-prompt-en").value.trim() };
    const hk = document.getElementById("ve-prompt-hk").value.trim();
    const cn = document.getElementById("ve-prompt-cn").value.trim();
    if (hk) prompts["zh-HK"] = hk;
    if (cn) prompts["zh-CN"] = cn;
    const concepts = [...document.querySelectorAll("#ve-concepts-list .admin-concept-row")].map(r => ({
      id: r.querySelector(".ve-c-id").value.trim(),
      description: r.querySelector(".ve-c-desc").value.trim(),
      weight: Number(r.querySelector(".ve-c-weight").value),
    }));
    const payload = {
      id,
      serviceId,
      version: 1,
      status: document.getElementById("ve-q-status").value,
      title: document.getElementById("ve-q-title").value.trim(),
      prompts,
      concepts,
      referenceAnswer: document.getElementById("ve-reference-answer").value.trim(),
      acceptableAnswers: document.getElementById("ve-acceptable-answers").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      misconceptions: document.getElementById("ve-misconceptions").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      sources: document.getElementById("ve-sources").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      expectedRevision: state.editingVoiceRev,
    };
    const msg = validateVoiceQuestionForm(payload);
    if (msg) {
      setStatus(errEl, msg, true);
      return;
    }
    try {
      await apiFetch(`/voice/questions/${encodeURIComponent(serviceId)}/${encodeURIComponent(id)}`, {
        method: "PUT",
        jsonBody: payload,
      });
      document.getElementById("voice-editor-dialog").close();
      showBanner(`Saved voice question ${serviceId}/${id}.`);
      await loadVoice();
    } catch (err) {
      setStatus(errEl, err.message, true);
    }
  };

  document.getElementById("voice-status-filter").onchange = () => void loadVoice();
  document.getElementById("voice-service-filter").onchange = () => void loadVoice();
  document.getElementById("voice-search").oninput = () => void loadVoice();
  document.getElementById("voice-gaps-only").onchange = () => renderVoice();
  document.getElementById("voice-new-btn").onclick = () => openVoiceEditor(null);
  document.getElementById("voice-export-btn").onclick = () => {
    void downloadBinaryExport("/voice/export", "application/json", "aws-warrior-voice-questions.json");
  };

  async function loadAllInitial() {
    showBanner("");
    await Promise.allSettled([loadOverview(), loadPacks()]);
  }

  loginForm.onsubmit = async evt => {
    evt.preventDefault();
    try {
      setStatus(loginStatus, "Redirecting to Amazon Cognito...");
      await signIn({ returnTo: "/admin.html" });
    } catch (err) {
      setStatus(loginStatus, err.message, true);
    }
  };

  const loginSignOutBtn = document.getElementById("admin-login-signout");
  if (loginSignOutBtn) {
    loginSignOutBtn.onclick = () => {
      void signOut({ returnTo: "/admin.html" });
    };
  }

  document.getElementById("admin-passkey-btn")?.addEventListener("click", () => {
    enrollPasskey({ returnTo: "/admin.html" });
  });
  if (consumePasskeyResult() === "success") {
    showGlobalBanner("Passkey added! Next time you sign in, you can choose Passkey.", false);
  }
  document.getElementById("admin-logout-btn").onclick = () => {
    void signOut({ returnTo: "/admin.html" });
  };
  const maskEmailsBtn = document.getElementById("admin-mask-emails-btn");
  if (maskEmailsBtn) {
    maskEmailsBtn.onclick = () => {
      state.maskEmails = !state.maskEmails;
      syncMaskToggleBtn();
      if (sessionTimer && state.teacherEmail) {
        sessionTimer.textContent = `Teacher: ${displayEmail(state.teacherEmail)}`;
      }
      renderAudit();
      renderGradebook();
      renderUsers();
      const dd = document.getElementById("student-drilldown-dialog");
      if (dd?.open && state.activeDrilldownEmail) {
        void openStudentDrilldown(state.activeDrilldownEmail);
      }
    };
  }
  syncMaskToggleBtn();
  document.getElementById("admin-refresh-all").onclick = () => {
    state.gradebook = null;
    state.users = [];
    state.graderConfig = null;
    state.mpStatus = null;
    state.voiceData = null;
    void loadAllInitial();
    selectTab(`tab-${state.activeTab}`);
  };

  apiFetch("/auth/me")
    .then(({ data }) => showWorkspace(data))
    .catch(err => {
      if (err.status === 403) {
        showLogin(err.message || "Your account is signed in but is not in the Cognito 'teachers' group.", true);
      } else {
        showLogin("");
      }
    });
}

if (typeof document !== "undefined" && document.getElementById("admin-login-form")) {
  void initI18n();
  initAdminApp();
}
