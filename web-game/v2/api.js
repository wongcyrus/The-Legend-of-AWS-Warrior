export const QUEST_KEY = "aws-warrior:v2:quest";
export const MARKS_RESET_KEY = "aws-warrior:marks-reset";
export const BACKEND_KEY = "aws-warrior:backend";
export const SOURCE_KEY = "aws-warrior:python-source";
const RESET_SEEN_KEY = "aws-warrior:v2:marks-reset";

export class GameApi {
  constructor({
    baseUrl,
    wsUrl = null,
    game = "game01",
    backend = null,
    onStatus = null,
    storage = sessionStorage,
    keys = localStorage,
    fetcher = (...args) => globalThis.fetch(...args),
    WebSocketCtor = globalThis.WebSocket,
  }) {
    this.baseUrl = baseUrl;
    this.wsUrl = wsUrl;
    const savedBackend = keys?.getItem?.(BACKEND_KEY);
    const savedSource = keys?.getItem?.(SOURCE_KEY);
    this.backend = backend || savedBackend || (wsUrl ? "python" : "csharp");
    this.game = savedSource || game || "game01";
    this.onStatus = onStatus;
    this.storage = storage;
    this.keys = keys;
    this.fetcher = fetcher;
    this.WebSocketCtor = WebSocketCtor;
    this.socket = null;
    this.grading = null;
    this.graderOptions = null;
    this._reqCounter = 0;
  }

  get activeWsUrl() {
    return this.backend === "python" ? this.wsUrl : null;
  }

  get questStorageKey() {
    return this.backend === "python" ? `${QUEST_KEY}:python:${this.game}` : QUEST_KEY;
  }

  setBackend({ backend, source, wsUrl } = {}) {
    if (backend === "csharp" || backend === "python") {
      this.backend = backend;
      this.keys?.setItem?.(BACKEND_KEY, backend);
    }
    if (typeof source === "string" && source.trim()) {
      this.game = source.trim();
      this.keys?.setItem?.(SOURCE_KEY, this.game);
    }
    if (wsUrl !== undefined) {
      this.wsUrl = wsUrl;
    }
    if (this.socket && typeof this.socket.close === "function") {
      try { this.socket.close(); } catch {}
      this.socket = null;
    }
  }

  async fetchGraderOptions() {
    const key = this.keys.getItem("api_key")?.trim();
    if (!key) return null;
    try {
      const data = await this.request("grader-options", {}, 15000);
      if (!data || !Array.isArray(data.backends)) return null;
      this.graderOptions = data;
      const enabledIds = data.backends.map(b => b.id);
      if (enabledIds.length > 0 && !enabledIds.includes(this.backend)) {
        this.setBackend({ backend: data.defaultBackend || enabledIds[0] });
      }
      const pyBackend = data.backends.find(b => b.id === "python");
      if (pyBackend) {
        if (!this.wsUrl && pyBackend.wsPath && typeof window !== "undefined") {
          this.wsUrl = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${pyBackend.wsPath}`;
        }
        const sourceIds = (pyBackend.sources || []).map(s => s.id);
        if (sourceIds.length > 0 && !sourceIds.includes(this.game)) {
          this.setBackend({ source: data.defaultSource || sourceIds[0] });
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

  async request(controller, parameters, timeout = 20000) {
    const key = this.keys.getItem("api_key")?.trim();
    if (!key) throw new Error("Set your API key to talk to a guide and start grading.");
    const url = new URL(controller, this.baseUrl);
    for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
      const response = await this.fetcher(url, {
        headers: { "x-api-key": key },
        signal: abort.signal, cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(response.status === 403 || response.status === 401
          ? "Your API key was rejected. Check it in Set Key."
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
    const sock = new Ws(url);
    this.socket = sock;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WebSocket connection timed out. Please retry.")), timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        sock.removeEventListener?.("open", onOpen);
        sock.removeEventListener?.("error", onError);
        sock.removeEventListener?.("close", onClose);
      };
      const onOpen = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); this.socket = null; reject(new Error("WebSocket connection failed. Please retry.")); };
      const onClose = () => { cleanup(); this.socket = null; reject(new Error("WebSocket closed before connecting.")); };
      sock.addEventListener("open", onOpen);
      sock.addEventListener("error", onError);
      sock.addEventListener("close", onClose);
    });
    return sock;
  }

  async sendWsCommand(payload, { timeoutMs = 600000 } = {}) {
    const key = this.keys.getItem("api_key")?.trim();
    if (!key) throw new Error("Set your API key to talk to a guide and start grading.");
    const sock = await this._ensureSocket();
    const requestId = `ws-${Date.now()}-${++this._reqCounter}`;
    const frame = { game: this.game, ...payload, apiKey: key, requestId };

    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("The request timed out. Your quest is saved; please try again."));
      }, timeoutMs);

      const cleanup = () => {
        clearTimeout(timer);
        sock.removeEventListener?.("message", onMessage);
        sock.removeEventListener?.("error", onError);
        sock.removeEventListener?.("close", onClose);
      };
      const onError = () => {
        cleanup();
        this.socket = null;
        reject(new Error("WebSocket communication failed. Please try again."));
      };
      const onClose = () => {
        cleanup();
        this.socket = null;
        reject(new Error("WebSocket connection closed while waiting for grader response."));
      };
      const onMessage = event => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg?.status === "ERROR" && msg?.message) {
          cleanup();
          reject(new Error(msg.message));
          return;
        }
        if (msg?.type !== "game_status") return;
        if (msg.request_id && msg.request_id !== requestId) return;
        const data = msg.data || {};
        if (data.status === "RUNNING") {
          if (data.message && typeof this.onStatus === "function") this.onStatus(data.message);
          return;
        }
        if (data.status === "ERROR") {
          cleanup();
          reject(new Error(data.message || "The grader returned an error."));
          return;
        }
        if (["OK", "COMPLETED", "FAILED", "IN_PROGRESS", "NOT_STARTED", "STARTED", "TASK_LIST", "RESET", "RESET_ALL"].includes(data.status)) {
          cleanup();
          resolve(data);
        }
      };

      sock.addEventListener("message", onMessage);
      sock.addEventListener("error", onError);
      sock.addEventListener("close", onClose);
      sock.send(JSON.stringify(frame));
    });
  }

  async requestQuest() {
    this.syncMarksReset();
    const key = this.keys.getItem("api_key");
    const reset = this.keys.getItem(MARKS_RESET_KEY);
    const qKey = this.questStorageKey;
    if (this.activeWsUrl) {
      const data = await this.sendWsCommand({ action: "talk", npc: "warrior", intent: "start" }, { timeoutMs: 360000 });
      if (key !== this.keys.getItem("api_key")) throw new Error("Your API key changed. Press G to receive a task for this account.");
      if (reset !== this.keys.getItem(MARKS_RESET_KEY)) throw new Error("Your marks were reset. Talk again to receive a new quest.");
      const reportUrl = typeof data.report_url === "string" ? data.report_url.trim() : "";
      const metaFields = {
        ...(data.title ? { title: data.title } : {}),
        ...(data.category ? { category: data.category } : {}),
        ...(data.task_type ? { taskType: data.task_type } : {}),
        ...(data.difficulty ? { difficulty: data.difficulty } : {}),
        ...(data.estimated_minutes ? { estimatedMinutes: data.estimated_minutes } : {}),
        ...(data.setup_seconds_estimate ? { setupSecondsEstimate: data.setup_seconds_estimate } : {}),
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
        return { task: resumed };
      }
      if (data.status === "FAILED") {
        this.storage.removeItem(qKey);
        return {
          failed: true,
          taskId: data.task_id || "",
          message: data.message || "Task setup failed. Check AWS CloudFormation or click Reset/Skip task.",
          reportUrl: data.report_url || "",
        };
      }
      if (data.status === "COMPLETED" && !data.task_id) {
        this.storage.removeItem(qKey);
        return { completed: true, message: data.message || "You have completed all tasks!" };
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
      return { task };
    }
    // Without game mode, the server returns the original AWS requirements, not NPC dialogue.
    const data = await this.request("game", {});
    if (key !== this.keys.getItem("api_key")) throw new Error("Your API key changed. Press G to receive a task for this account.");
    if (reset !== this.keys.getItem(MARKS_RESET_KEY)) {
      throw new Error("Your marks were reset. Talk again to receive a new quest.");
    }
    if (typeof data === "string") return { message: data };
    if (Array.isArray(data) && data.length === 0) {
      this.storage.removeItem(qKey);
      return { completed: true, message: "You have completed all tasks!" };
    }
    const task = Array.isArray(data) ? data[0] : null;
    if (!task || !["filter", "instruction", "name"].every(field =>
      typeof task[field] === "string" && task[field].trim())) {
      throw new Error("No task instructions were returned. Please try again.");
    }
    this.storage.setItem(qKey, JSON.stringify(task));
    return { task };
  }

  gradeQuest() {
    if (this.grading) return this.grading;
    const quest = this.quest;
    if (!quest) return Promise.resolve(null);
    const key = this.keys.getItem("api_key");
    const reset = this.keys.getItem(MARKS_RESET_KEY);
    const qKey = this.questStorageKey;
    const pending = this.activeWsUrl
      ? this.sendWsCommand({ action: "talk", npc: "warrior", intent: "grade" }, { timeoutMs: 600000 }).then(data => ({
          isSuccess: data.status === "COMPLETED",
          logUrl: data.report_url || "",
          message: data.message || "",
        }))
      : this.request("grader", { filter: quest.filter }, 180000);
    this.grading = pending
      .then(result => {
        if (reset !== this.keys.getItem(MARKS_RESET_KEY)) {
          throw new Error("Your marks were reset. Talk to a guide to start again.");
        }
        if (!result || typeof result.isSuccess !== "boolean") {
          throw new Error("The grader returned an invalid result. Your quest is still saved.");
        }
        if (result.isSuccess && this.quest?.filter === quest.filter &&
            this.keys.getItem("api_key") === key) {
          this.storage.removeItem(qKey);
        } else if (!result.isSuccess && this.quest?.filter === quest.filter &&
            this.keys.getItem("api_key") === key) {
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

  async resetQuest(taskId = "") {
    if (!this.activeWsUrl) return null;
    const target = taskId || this.quest?.name || "";
    const data = await this.sendWsCommand(
      { action: "reset", ...(target ? { task_id: target } : {}) },
      { timeoutMs: 60000 },
    );
    this.storage.removeItem(this.questStorageKey);
    return data;
  }

  async skipQuest(taskId = "") {
    if (!this.activeWsUrl) return null;
    const target = taskId || this.quest?.name || "";
    const data = await this.sendWsCommand(
      { action: "skip", ...(target ? { task_id: target } : {}) },
      { timeoutMs: 60000 },
    );
    this.storage.removeItem(this.questStorageKey);
    return data;
  }
}
