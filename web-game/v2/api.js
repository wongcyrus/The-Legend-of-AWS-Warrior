import { authHeaders, getTokenIdentity, getValidIdToken } from "./auth.js?v=20261217-cognito-29";

export const QUEST_KEY = "aws-warrior:v2:quest";
export const MARKS_RESET_KEY = "aws-warrior:marks-reset";
export const SOURCE_KEY = "aws-warrior:python-source";
const RESET_SEEN_KEY = "aws-warrior:v2:marks-reset";

export class GameApi {
  constructor({
    baseUrl,
    wsUrl = null,
    game = "sample",
    onStatus = null,
    storage = sessionStorage,
    keys = localStorage,
    getToken = () => getValidIdToken(),
    fetcher = (...args) => globalThis.fetch(...args),
    WebSocketCtor = globalThis.WebSocket,
    wsHeartbeatMs = 45000,
  }) {
    this.baseUrl = baseUrl;
    this.wsUrl = wsUrl;
    const savedSource = keys?.getItem?.(SOURCE_KEY);
    this.backend = "python";
    this.game = savedSource || game || "sample";
    this.onStatus = onStatus;
    this.storage = storage;
    this.keys = keys;
    this.getToken = getToken;
    this.fetcher = fetcher;
    this.WebSocketCtor = WebSocketCtor;
    this.wsHeartbeatMs = Number.isFinite(wsHeartbeatMs) && wsHeartbeatMs > 0 ? wsHeartbeatMs : 0;
    this.socket = null;
    this._connectingPromise = null;
    this._heartbeatTimer = null;
    this._socketCloseHandler = null;
    this._pendingWsRequests = new Set();
    this.grading = null;
    this.graderOptions = null;
    this._reqCounter = 0;
  }

  get activeWsUrl() {
    if (this.wsUrl) return this.wsUrl;
    if (typeof window !== "undefined") {
      return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`;
    }
    return null;
  }

  get questStorageKey() {
    return `${QUEST_KEY}:python:${this.game}`;
  }

  _stopHeartbeat() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  _syncHeartbeat() {
    if (this._pendingWsRequests.size === 0 || !this.wsHeartbeatMs || !this.socket) {
      this._stopHeartbeat();
      return;
    }
    if (this._heartbeatTimer) return;
    this._heartbeatTimer = setInterval(() => {
      const OPEN = this.WebSocketCtor?.OPEN ?? 1;
      if (this.socket && this.socket.readyState === OPEN && this._pendingWsRequests.size > 0) {
        try {
          this.socket.send(JSON.stringify({ action: "ping" }));
        } catch {}
      } else {
        this._stopHeartbeat();
      }
    }, this.wsHeartbeatMs);
    this._heartbeatTimer?.unref?.();
  }

  closeSocket() {
    this._stopHeartbeat();
    this._connectingPromise = null;
    if (this.socket) {
      if (this._socketCloseHandler) {
        this.socket.removeEventListener?.("close", this._socketCloseHandler);
        this._socketCloseHandler = null;
      }
      if (typeof this.socket.close === "function") {
        try { this.socket.close(); } catch {}
      }
    }
    this.socket = null;
  }

  setSource({ source, wsUrl } = {}) {
    const prevWsUrl = this.wsUrl;
    if (typeof source === "string" && source.trim()) {
      this.game = source.trim();
      this.keys?.setItem?.(SOURCE_KEY, this.game);
    }
    if (wsUrl !== undefined) {
      this.wsUrl = wsUrl;
    }
    if (wsUrl !== undefined && this.wsUrl !== prevWsUrl) {
      this.closeSocket();
    }
  }

  // Backwards-compatible alias for callers passing { source, wsUrl }.
  setBackend(options = {}) {
    this.setSource(options);
  }

  async _resolveToken(tokenOverride = "") {
    const direct = String(tokenOverride || "").trim();
    if (direct) return direct;
    try {
      return String((await this.getToken?.()) || "").trim();
    } catch {
      return "";
    }
  }

  async fetchGraderOptions(tokenOverride = "") {
    const token = await this._resolveToken(tokenOverride);
    if (!token) return null;
    try {
      const data = await this.request("grader-options", {}, 15000, token);
      if (!data || !Array.isArray(data.backends)) return null;
      this.graderOptions = data;
      const pyBackend = data.backends.find(b => b.id === "python");
      if (pyBackend) {
        if (!this.wsUrl && pyBackend.wsPath && typeof window !== "undefined") {
          this.wsUrl = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${pyBackend.wsPath}`;
        }
        const sourceIds = (pyBackend.sources || []).map(s => s.id);
        const savedSource = this.keys.getItem(SOURCE_KEY)?.trim() || "";
        if (sourceIds.length > 0 && ((savedSource && !sourceIds.includes(this.game)) || sourceIds.length === 1)) {
          this.setSource({ source: sourceIds.includes(data.defaultSource) ? data.defaultSource : sourceIds[0] });
        }
      }
      return data;
    } catch {
      return null;
    }
  }

  get quest() {
    try {
      this.syncMarksReset();
      const quest = JSON.parse(this.storage.getItem(this.questStorageKey));
      return quest && ["filter", "instruction", "name"].every(field =>
        typeof quest[field] === "string" && quest[field].trim()) ? quest : null;
    } catch {
      return null;
    }
  }

  syncMarksReset() {
    const reset = this.keys.getItem(MARKS_RESET_KEY);
    if (reset && reset !== this.storage.getItem(RESET_SEEN_KEY)) {
      this.storage.removeItem(QUEST_KEY);
      this.storage.removeItem(this.questStorageKey);
      this.storage.setItem(RESET_SEEN_KEY, reset);
    }
  }

  async request(controller, parameters, timeout = 20000, tokenOverride = "") {
    const token = await this._resolveToken(tokenOverride);
    if (!token) throw new Error("Sign in to talk to a guide and start grading.");
    const url = new URL(controller, this.baseUrl);
    for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
      const response = await this.fetcher(url, {
        headers: authHeaders(token),
        signal: abort.signal, cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(response.status === 403 || response.status === 401
          ? "Your sign-in session expired. Please sign in again."
          : "The grader is unavailable. Please try again.");
      }
      return await response.json();
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("The request timed out. Your quest is saved; please try again.");
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async _ensureSocket(timeoutMs = 15000) {
    const Ws = this.WebSocketCtor;
    const url = this.activeWsUrl;
    if (!Ws || !url) {
      throw new Error("Stateful WebSocket endpoint is not configured.");
    }
    const OPEN = Ws.OPEN ?? 1;
    if (this.socket && this.socket.readyState === OPEN) {
      return this.socket;
    }
    if (this._connectingPromise) {
      return await this._connectingPromise;
    }
    if (this.socket) {
      if (this._socketCloseHandler) {
        this.socket.removeEventListener?.("close", this._socketCloseHandler);
        this._socketCloseHandler = null;
      }
      this.socket = null;
    }
    const sock = new Ws(url);
    this.socket = sock;
    const connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        sock.removeEventListener?.("open", onOpen);
        sock.removeEventListener?.("error", onError);
        sock.removeEventListener?.("close", onClose);
      };
      const fail = err => {
        if (settled) return;
        settled = true;
        cleanup();
        if (this.socket === sock) this.socket = null;
        try { sock.close?.(); } catch {}
        reject(err);
      };
      const timer = setTimeout(
        () => fail(new Error("WebSocket connection timed out. Please retry.")),
        timeoutMs,
      );
      const onOpen = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const onIdleClose = () => {
          if (this.socket === sock) {
            this.socket = null;
            this._socketCloseHandler = null;
            this._stopHeartbeat();
          }
        };
        this._socketCloseHandler = onIdleClose;
        sock.addEventListener("close", onIdleClose);
        resolve(sock);
      };
      const onError = () => fail(new Error("WebSocket connection failed. Please retry."));
      const onClose = () => fail(new Error("WebSocket closed before connecting."));
      sock.addEventListener("open", onOpen);
      sock.addEventListener("error", onError);
      sock.addEventListener("close", onClose);
    }).finally(() => {
      if (this._connectingPromise === connectPromise) {
        this._connectingPromise = null;
      }
    });
    this._connectingPromise = connectPromise;
    return await connectPromise;
  }

  async sendWsCommand(payload, { timeoutMs = 600000, onProgress = null } = {}) {
    const token = await this._resolveToken();
    if (!token) throw new Error("Sign in to talk to a guide and start grading.");
    const sock = await this._ensureSocket();
    const requestId = `ws-${Date.now()}-${++this._reqCounter}`;
    const frame = { game: this.game, ...payload, token, requestId };
    this._pendingWsRequests.add(requestId);
    this._syncHeartbeat();

    return await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        this._pendingWsRequests.delete(requestId);
        this._syncHeartbeat();
        sock.removeEventListener?.("message", onMessage);
        sock.removeEventListener?.("error", onError);
        sock.removeEventListener?.("close", onClose);
      };
      const settleResolve = value => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const settleReject = err => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      const timer = setTimeout(() => {
        settleReject(new Error("The request timed out. Your quest is saved; please try again."));
      }, timeoutMs);
      const onError = () => {
        if (this.socket === sock) this.socket = null;
        settleReject(new Error("WebSocket communication failed. Please try again."));
      };
      const onClose = () => {
        if (this.socket === sock) this.socket = null;
        settleReject(new Error("WebSocket connection closed while waiting for grader response."));
      };
      const onMessage = event => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const msgReqId = typeof msg?.request_id === "string" ? msg.request_id.trim() : "";
        if (msg?.status === "ERROR" && msg?.message) {
          if (msgReqId && msgReqId !== requestId) return;
          if (!msgReqId && this._pendingWsRequests.size > 1) return;
          settleReject(new Error(msg.message));
          return;
        }
        if (msg?.type !== "game_status") return;
        if (msgReqId && msgReqId !== requestId) return;
        if (!msgReqId && this._pendingWsRequests.size > 1) return;
        const data = msg.data || {};
        if (data.status === "RUNNING") {
          const text = data.message || "";
          if (text || Number(data.expected_seconds) > 0) {
            if (typeof onProgress === "function") onProgress(text, data);
            if (typeof this.onStatus === "function") this.onStatus(text, data);
          }
          return;
        }
        if (data.status === "ERROR") {
          settleReject(new Error(data.message || "The grader returned an error."));
          return;
        }
        if (["OK", "COMPLETED", "FAILED", "IN_PROGRESS", "NOT_STARTED", "STARTED", "TASK_LIST", "RESET", "RESET_ALL", "NPC_VISITED"].includes(data.status)) {
          settleResolve(data);
        }
      };

      sock.addEventListener("message", onMessage);
      sock.addEventListener("error", onError);
      sock.addEventListener("close", onClose);
      try {
        sock.send(JSON.stringify(frame));
        if (!settled) this._syncHeartbeat();
      } catch (err) {
        if (this.socket === sock) this.socket = null;
        settleReject(err instanceof Error ? err : new Error("Failed to send WebSocket frame."));
      }
    });
  }

  async fetchStatus() {
    this.syncMarksReset();
    const data = await this.sendWsCommand({ action: "status" }, { timeoutMs: 20000 });
    const estimates = {
      setupSecondsEstimate: Math.max(0, Number(data.setup_seconds_estimate) || 0),
      checkSecondsEstimate: Math.max(0, Number(data.check_seconds_estimate) || 0),
      checkFailSecondsEstimate: Math.max(0, Number(data.check_fail_seconds_estimate) || 0),
      cleanupSecondsEstimate: Math.max(0, Number(data.cleanup_seconds_estimate) || 0),
    };
    const existingQuest = this.quest;
    const hasGuideFields = data.full_marks != null || data.has_detailed_instruction != null || data.detailed_instruction_unlocked != null;
    if (existingQuest && data.task_id && existingQuest.name === data.task_id &&
        (estimates.setupSecondsEstimate || estimates.checkSecondsEstimate ||
         estimates.checkFailSecondsEstimate || estimates.cleanupSecondsEstimate || hasGuideFields)) {
      const updated = {
        ...existingQuest,
        ...(estimates.setupSecondsEstimate ? { setupSecondsEstimate: estimates.setupSecondsEstimate } : {}),
        ...(estimates.checkSecondsEstimate ? { checkSecondsEstimate: estimates.checkSecondsEstimate } : {}),
        ...(estimates.checkFailSecondsEstimate ? { checkFailSecondsEstimate: estimates.checkFailSecondsEstimate } : {}),
        ...(estimates.cleanupSecondsEstimate ? { cleanupSecondsEstimate: estimates.cleanupSecondsEstimate } : {}),
        ...(typeof data.challenge_text === "string" && data.challenge_text ? { challengeText: data.challenge_text } : {}),
        ...(typeof data.detailed_instruction_text === "string" && data.detailed_instruction_text
          ? { detailedInstructionText: data.detailed_instruction_text }
          : {}),
        ...(data.has_detailed_instruction != null ? { hasDetailedInstruction: Boolean(data.has_detailed_instruction) } : {}),
        ...(data.detailed_instruction_unlocked != null ? { detailedInstructionUnlocked: Boolean(data.detailed_instruction_unlocked) } : {}),
        ...(Number(data.full_marks) > 0 ? { fullMarks: Number(data.full_marks) } : {}),
        ...(Number(data.current_max_marks) > 0 ? { currentMaxMarks: Number(data.current_max_marks) } : {}),
      };
      try { this.storage.setItem(this.questStorageKey, JSON.stringify(updated)); } catch {}
    }
    return {
      status: data.status || "",
      taskId: data.task_id || "",
      npc: typeof data.npc === "string" ? data.npc : "",
      ...estimates,
      hasDetailedInstruction: Boolean(data.has_detailed_instruction),
      detailedInstructionUnlocked: Boolean(data.detailed_instruction_unlocked),
      fullMarks: Number(data.full_marks) || 0,
      currentMaxMarks: Number(data.current_max_marks) || 0,
      allCompleted: Boolean(data.all_completed || data.status === "COMPLETED"),
      totalTasks: Number(data.total_tasks) || 0,
      completedCount: Array.isArray(data.completed_tasks) ? data.completed_tasks.length : 0,
      totalScore: Number(data.total_score) || 0,
      visitedNpcs: Array.isArray(data.visited_npcs) ? data.visited_npcs : [],
      visitedNpcCooldowns: data.visited_npc_cooldowns && typeof data.visited_npc_cooldowns === "object"
        ? data.visited_npc_cooldowns
        : {},
    };
  }

  async requestQuest(npcId = "warrior", { onProgress = null } = {}) {
    this.syncMarksReset();
    const startIdentity = getTokenIdentity(await this._resolveToken());
    const reset = this.keys.getItem(MARKS_RESET_KEY);
    const qKey = this.questStorageKey;
    const requestedNpc = typeof npcId === "string" && npcId.trim() ? npcId.trim() : "warrior";
    const data = await this.sendWsCommand({ action: "talk", npc: requestedNpc, intent: "start" }, { timeoutMs: 360000, onProgress });
    if (startIdentity !== getTokenIdentity(await this._resolveToken())) throw new Error("Your signed-in account changed. Press G to receive a task for this account.");
    if (reset !== this.keys.getItem(MARKS_RESET_KEY)) throw new Error("Your marks were reset. Talk again to receive a new quest.");
    const visitedNpcs = Array.isArray(data.visited_npcs) ? data.visited_npcs : null;
    const visitedNpcCooldowns = data.visited_npc_cooldowns && typeof data.visited_npc_cooldowns === "object"
      ? data.visited_npc_cooldowns
      : null;
    const npc = typeof data.npc === "string" && data.npc.trim()
      ? data.npc.trim()
      : (requestedNpc !== "warrior" ? requestedNpc : "");
    if (data.status === "NPC_VISITED") {
      return {
        npcVisited: true,
        npc: npc || requestedNpc,
        ...(visitedNpcs ? { visitedNpcs } : {}),
        ...(visitedNpcCooldowns ? { visitedNpcCooldowns } : {}),
        ...(Number.isFinite(Number(data.cooldown_remaining_seconds))
          ? { cooldownRemainingSeconds: Number(data.cooldown_remaining_seconds) }
          : {}),
        message: data.message || "You already completed or skipped a mission with this guide.",
      };
    }
    const reportUrl = typeof data.report_url === "string" ? data.report_url.trim() : "";
    const metaFields = {
      ...(npc ? { npc } : {}),
      ...(data.title ? { title: data.title } : {}),
      ...(data.category ? { category: data.category } : {}),
      ...(data.task_type ? { taskType: data.task_type } : {}),
      ...(data.difficulty ? { difficulty: data.difficulty } : {}),
      ...(data.estimated_minutes ? { estimatedMinutes: data.estimated_minutes } : {}),
      ...(Number(data.setup_seconds_estimate) > 0 ? { setupSecondsEstimate: Number(data.setup_seconds_estimate) } : {}),
      ...(Number(data.check_seconds_estimate) > 0 ? { checkSecondsEstimate: Number(data.check_seconds_estimate) } : {}),
      ...(Number(data.check_fail_seconds_estimate) > 0 ? { checkFailSecondsEstimate: Number(data.check_fail_seconds_estimate) } : {}),
      ...(Number(data.cleanup_seconds_estimate) > 0 ? { cleanupSecondsEstimate: Number(data.cleanup_seconds_estimate) } : {}),
      ...(typeof data.challenge_text === "string" && data.challenge_text ? { challengeText: data.challenge_text } : {}),
      ...(typeof data.detailed_instruction_text === "string" && data.detailed_instruction_text
        ? { detailedInstructionText: data.detailed_instruction_text }
        : {}),
      ...(data.has_detailed_instruction != null ? { hasDetailedInstruction: Boolean(data.has_detailed_instruction) } : {}),
      ...(data.detailed_instruction_unlocked != null ? { detailedInstructionUnlocked: Boolean(data.detailed_instruction_unlocked) } : {}),
      ...(Number(data.full_marks) > 0 ? { fullMarks: Number(data.full_marks) } : {}),
      ...(Number(data.current_max_marks) > 0 ? { currentMaxMarks: Number(data.current_max_marks) } : {}),
      ...(Array.isArray(data.services) && data.services.length ? { services: data.services } : {}),
      ...(Array.isArray(data.skills) && data.skills.length ? { skills: data.skills } : {}),
    };
    if (data.status === "FAILED" && ["check", "challenge"].includes(data.current_phase) && data.task_id && data.task_description) {
      const resumed = {
        filter: data.filter || `stateful:${this.game}:${data.task_id}`,
        name: data.task_id,
        instruction: data.task_description,
        ...metaFields,
        ...(reportUrl ? { lastLogUrl: reportUrl } : {}),
      };
      this.storage.setItem(qKey, JSON.stringify(resumed));
      return {
        task: resumed,
        ...(visitedNpcs ? { visitedNpcs } : {}),
        ...(visitedNpcCooldowns ? { visitedNpcCooldowns } : {}),
      };
    }
    if (data.status === "FAILED") {
      this.storage.removeItem(qKey);
      return {
        failed: true,
        taskId: data.task_id || "",
        message: data.message || "Task setup failed. Check AWS CloudFormation or click Reset/Skip task.",
        reportUrl: data.report_url || "",
        ...(visitedNpcs ? { visitedNpcs } : {}),
        ...(visitedNpcCooldowns ? { visitedNpcCooldowns } : {}),
      };
    }
    if (data.status === "COMPLETED" && !data.task_id) {
      this.storage.removeItem(qKey);
      return {
        completed: true,
        message: data.message || "You have completed all tasks!",
        ...(data.total_tasks != null ? {
          totalTasks: Number(data.total_tasks) || 0,
          completedCount: Array.isArray(data.completed_tasks) ? data.completed_tasks.length : 0,
          totalScore: Number(data.total_score) || 0,
        } : {}),
        ...(visitedNpcs ? { visitedNpcs } : {}),
        ...(visitedNpcCooldowns ? { visitedNpcCooldowns } : {}),
      };
    }
    const task = {
      filter: data.filter || `stateful:${this.game}:${data.task_id}`,
      name: data.task_id,
      instruction: data.task_description || data.message || "",
      ...metaFields,
      ...(reportUrl ? { lastLogUrl: reportUrl } : {}),
    };
    if (!task.name || !task.instruction) {
      throw new Error(data.message || "No task instructions were returned. Please try again.");
    }
    this.storage.setItem(qKey, JSON.stringify(task));
    return {
      task,
      ...(visitedNpcs ? { visitedNpcs } : {}),
      ...(visitedNpcCooldowns ? { visitedNpcCooldowns } : {}),
    };
  }

  gradeQuest({ onProgress = null } = {}) {
    if (this.grading) return this.grading;
    const quest = this.quest;
    if (!quest) return Promise.resolve(null);
    const reset = this.keys.getItem(MARKS_RESET_KEY);
    const qKey = this.questStorageKey;
    const pending = this._resolveToken().then(startToken => {
      const startIdentity = getTokenIdentity(startToken);
      return this.sendWsCommand({ action: "talk", npc: quest.npc || "warrior", intent: "grade" }, { timeoutMs: 600000, onProgress }).then(async data => ({
        startIdentity,
        endIdentity: getTokenIdentity(await this._resolveToken()),
        isSuccess: data.status === "COMPLETED",
        logUrl: data.report_url || "",
        message: data.message || "",
        mpRewarded: Number(data.mp_rewarded) || 0,
        pointsEarned: Number(data.points_earned) || 0,
        fullMarks: Number(data.full_marks) || 0,
        hintUsed: Boolean(data.hint_used),
        allCompleted: Boolean(data.all_completed),
        totalTasks: Number(data.total_tasks) || 0,
        completedCount: Array.isArray(data.completed_tasks) ? data.completed_tasks.length : 0,
        totalScore: Number(data.total_score) || 0,
        npc: typeof data.npc === "string" ? data.npc : (quest.npc || ""),
        visitedNpcs: Array.isArray(data.visited_npcs) ? data.visited_npcs : null,
        visitedNpcCooldowns: data.visited_npc_cooldowns && typeof data.visited_npc_cooldowns === "object"
          ? data.visited_npc_cooldowns
          : null,
      }));
    });
    this.grading = pending
      .then(({ startIdentity, endIdentity, ...result }) => {
        if (reset !== this.keys.getItem(MARKS_RESET_KEY)) {
          throw new Error("Your marks were reset. Talk to a guide to start again.");
        }
        if (!result || typeof result.isSuccess !== "boolean") {
          throw new Error("The grader returned an invalid result. Your quest is still saved.");
        }
        if (result.isSuccess && this.quest?.filter === quest.filter && startIdentity === endIdentity) {
          this.storage.removeItem(qKey);
        } else if (!result.isSuccess && this.quest?.filter === quest.filter && startIdentity === endIdentity) {
          const logUrl = typeof result.logUrl === "string" ? result.logUrl.trim() : "";
          const checkMessage = typeof result.message === "string" ? result.message.trim() : "";
          if (logUrl || checkMessage) {
            this.storage.setItem(qKey, JSON.stringify({
              ...this.quest,
              ...(logUrl ? { lastLogUrl: logUrl } : {}),
              ...(checkMessage ? { lastCheckMessage: checkMessage } : {}),
            }));
          }
        }
        return result;
      })
      .finally(() => { this.grading = null; });
    return this.grading;
  }

  async unlockDetailedInstruction(taskId = "") {
    this.syncMarksReset();
    const target = taskId || this.quest?.name || "";
    const data = await this.sendWsCommand(
      { action: "unlock_instruction", ...(target ? { task_id: target } : {}) },
      { timeoutMs: 30000 },
    );
    const existing = this.quest;
    if (existing && (!target || existing.name === target)) {
      const updated = {
        ...existing,
        ...(typeof data.challenge_text === "string" && data.challenge_text ? { challengeText: data.challenge_text } : {}),
        ...(typeof data.detailed_instruction_text === "string"
          ? { detailedInstructionText: data.detailed_instruction_text }
          : {}),
        hasDetailedInstruction: Boolean(data.has_detailed_instruction ?? existing.hasDetailedInstruction),
        detailedInstructionUnlocked: Boolean(data.detailed_instruction_unlocked),
        ...(Number(data.full_marks) > 0 ? { fullMarks: Number(data.full_marks) } : {}),
        ...(Number(data.current_max_marks) > 0 ? { currentMaxMarks: Number(data.current_max_marks) } : {}),
      };
      try { this.storage.setItem(this.questStorageKey, JSON.stringify(updated)); } catch {}
      return { quest: updated, data };
    }
    return { quest: existing, data };
  }

  async resetQuest(taskId = "", { onProgress = null } = {}) {
    const target = taskId || this.quest?.name || "";
    const data = await this.sendWsCommand(
      { action: "reset", ...(target ? { task_id: target } : {}) },
      { timeoutMs: 60000, onProgress },
    );
    this.storage.removeItem(this.questStorageKey);
    return data;
  }

  async skipQuest(taskId = "", { onProgress = null } = {}) {
    const target = taskId || this.quest?.name || "";
    const data = await this.sendWsCommand(
      { action: "skip", ...(target ? { task_id: target } : {}) },
      { timeoutMs: 60000, onProgress },
    );
    this.storage.removeItem(this.questStorageKey);
    return data;
  }
}
