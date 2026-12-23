const MAX_MESSAGES = 50;

export function createTeamChatUi({
  container = null,
  onCreate = null,
  onJoin = null,
  onLeave = null,
  onSend = null,
  localAi = null,
} = {}) {
  let connected = false;
  let openState = false;
  let team = null;
  let unread = 0;
  let aiStatus = localAi?.getStatus?.()?.status || "idle";
  const mutedSenders = new Set();
  const messages = [];

  const noop = {
    setConnected(flag) { connected = Boolean(flag); if (!connected) { openState = false; unread = 0; } },
    setTeamState(nextTeam) { team = nextTeam || null; },
    setAiStatus(info) { aiStatus = typeof info === "string" ? info : (info?.status || "idle"); },
    setError() {},
    addMessage(msg) {
      if (!msg?.text) return false;
      if (msg.playerId && mutedSenders.has(msg.playerId)) return false;
      messages.push({ ...msg });
      while (messages.length > MAX_MESSAGES) messages.shift();
      if (!openState) unread++;
      return true;
    },
    muteSender(playerId, flag = true) {
      if (!playerId) return;
      if (flag) mutedSenders.add(playerId);
      else mutedSenders.delete(playerId);
    },
    toggle() { openState = !openState; if (openState) unread = 0; },
    open() { openState = true; unread = 0; },
    close() { openState = false; },
    getUnreadCount: () => unread,
    getMessages: () => [...messages],
    dispose() {},
  };

  if (typeof document === "undefined" || !document?.createElement) {
    return noop;
  }

  const root = container || document.body;
  if (!root || typeof root.appendChild !== "function") {
    return noop;
  }

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "team-chat-toggle";
  toggleBtn.type = "button";
  toggleBtn.className = "team-chat-toggle";
  toggleBtn.hidden = true;
  toggleBtn.textContent = "Team";
  root.appendChild(toggleBtn);

  const drawer = document.createElement("section");
  drawer.className = "team-chat-drawer";
  drawer.hidden = true;
  drawer.setAttribute("aria-label", "Team and Chat");
  root.appendChild(drawer);

  const header = document.createElement("div");
  header.className = "team-chat-header";
  const titleEl = document.createElement("strong");
  titleEl.textContent = "Team";
  const aiBadge = document.createElement("span");
  aiBadge.className = "team-chat-ai-badge";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "team-chat-close";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", "Close team chat");
  header.appendChild(titleEl);
  header.appendChild(aiBadge);
  header.appendChild(closeBtn);
  drawer.appendChild(header);

  const errorEl = document.createElement("div");
  errorEl.className = "team-chat-error";
  errorEl.hidden = true;
  drawer.appendChild(errorEl);

  // No-team view
  const lobbyView = document.createElement("div");
  lobbyView.className = "team-chat-lobby";
  const createRow = document.createElement("form");
  createRow.className = "team-chat-row";
  const createInput = document.createElement("input");
  createInput.type = "text";
  createInput.maxLength = 16;
  createInput.placeholder = "Team name";
  const createBtn = document.createElement("button");
  createBtn.type = "submit";
  createBtn.textContent = "Create";
  createRow.appendChild(createInput);
  createRow.appendChild(createBtn);

  const joinRow = document.createElement("form");
  joinRow.className = "team-chat-row";
  const joinInput = document.createElement("input");
  joinInput.type = "text";
  joinInput.maxLength = 4;
  joinInput.placeholder = "Code";
  const joinBtn = document.createElement("button");
  joinBtn.type = "submit";
  joinBtn.textContent = "Join";
  joinRow.appendChild(joinInput);
  joinRow.appendChild(joinBtn);
  lobbyView.appendChild(createRow);
  lobbyView.appendChild(joinRow);
  drawer.appendChild(lobbyView);

  // In-team view
  const activeView = document.createElement("div");
  activeView.className = "team-chat-active";
  activeView.hidden = true;

  const metaBar = document.createElement("div");
  metaBar.className = "team-chat-meta";
  const codeBtn = document.createElement("button");
  codeBtn.type = "button";
  codeBtn.className = "team-chat-code";
  const leaveBtn = document.createElement("button");
  leaveBtn.type = "button";
  leaveBtn.className = "team-chat-leave";
  leaveBtn.textContent = "Leave";
  metaBar.appendChild(codeBtn);
  metaBar.appendChild(leaveBtn);
  activeView.appendChild(metaBar);

  const membersList = document.createElement("div");
  membersList.className = "team-chat-members";
  activeView.appendChild(membersList);

  const logEl = document.createElement("div");
  logEl.className = "team-chat-log";
  activeView.appendChild(logEl);

  const sendForm = document.createElement("form");
  sendForm.className = "team-chat-row team-chat-send";
  const msgInput = document.createElement("input");
  msgInput.type = "text";
  msgInput.maxLength = 160;
  msgInput.placeholder = "Message team...";
  const sendBtn = document.createElement("button");
  sendBtn.type = "submit";
  sendBtn.textContent = "Send";
  sendForm.appendChild(msgInput);
  sendForm.appendChild(sendBtn);
  activeView.appendChild(sendForm);
  drawer.appendChild(activeView);

  for (const input of [createInput, joinInput, msgInput]) {
    input.addEventListener("keydown", e => e.stopPropagation());
    input.addEventListener("keyup", e => e.stopPropagation());
  }

  let errorTimer = null;
  let disposed = false;

  function renderAiBadge() {
    aiBadge.textContent = aiStatus === "ready" ? "AI: Gemma 4" : "AI: Fallback";
    aiBadge.dataset.status = aiStatus;
  }

  function renderToggle() {
    toggleBtn.hidden = !connected;
    toggleBtn.textContent = unread > 0 && !openState ? `Team (${unread})` : "Team";
    drawer.hidden = !connected || !openState;
  }

  function renderMembers() {
    membersList.replaceChildren?.();
    if (!membersList.replaceChildren) {
      while (membersList.firstChild) membersList.removeChild(membersList.firstChild);
    }
    const members = Array.isArray(team?.members) ? team.members : [];
    for (const member of members) {
      const pill = document.createElement("span");
      pill.className = "team-chat-member";
      pill.textContent = `${member.name || member.playerId}${member.mapId ? ` · ${member.mapId}` : ""}`;
      membersList.appendChild(pill);
    }
  }

  function renderTeam() {
    const inTeam = Boolean(team?.id);
    lobbyView.hidden = inTeam;
    activeView.hidden = !inTeam;
    if (inTeam) {
      titleEl.textContent = team.name || "Team";
      codeBtn.textContent = `Code: ${team.code || ""}`;
      renderMembers();
    } else {
      titleEl.textContent = "Team";
    }
    renderAiBadge();
    renderToggle();
  }

  function renderMessageNode(entry) {
    const row = document.createElement("div");
    row.className = "team-chat-msg";
    const meta = document.createElement("div");
    meta.className = "team-chat-msg-meta";
    const sender = document.createElement("strong");
    sender.textContent = entry.playerName || entry.playerId || "Teammate";
    meta.appendChild(sender);
    if (entry.playerId) {
      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "team-chat-mute";
      muteBtn.textContent = mutedSenders.has(entry.playerId) ? "Unmute" : "Mute";
      muteBtn.addEventListener("click", () => {
        if (mutedSenders.has(entry.playerId)) mutedSenders.delete(entry.playerId);
        else mutedSenders.add(entry.playerId);
        muteBtn.textContent = mutedSenders.has(entry.playerId) ? "Unmute" : "Mute";
      });
      meta.appendChild(muteBtn);
    }
    const body = document.createElement("span");
    body.className = "team-chat-msg-text";
    body.textContent = entry.flagged && !entry.revealed ? "[Flagged by local AI]" : String(entry.text || "");
    row.appendChild(meta);
    row.appendChild(body);
    if (entry.flagged && !entry.revealed) {
      const showBtn = document.createElement("button");
      showBtn.type = "button";
      showBtn.className = "team-chat-show";
      showBtn.textContent = "Show";
      showBtn.addEventListener("click", () => {
        entry.revealed = true;
        body.textContent = String(entry.text || "");
        showBtn.remove?.();
      });
      row.appendChild(showBtn);
    }
    return row;
  }

  function renderMessages() {
    while (logEl.firstChild) logEl.removeChild(logEl.firstChild);
    for (const entry of messages) {
      logEl.appendChild(renderMessageNode(entry));
    }
    logEl.scrollTop = logEl.scrollHeight;
  }

  function setError(message) {
    if (errorTimer) {
      clearTimeout(errorTimer);
      errorTimer = null;
    }
    const text = String(message || "").trim();
    errorEl.textContent = text;
    errorEl.hidden = !text;
    if (text) {
      errorTimer = setTimeout(() => {
        errorTimer = null;
        errorEl.hidden = true;
      }, 4000);
    }
  }

  function setConnected(flag) {
    connected = Boolean(flag);
    if (!connected) {
      openState = false;
      unread = 0;
    }
    renderToggle();
  }

  function setTeamState(nextTeam) {
    team = nextTeam || null;
    if (!team) {
      messages.length = 0;
      renderMessages();
    }
    renderTeam();
  }

  function setAiStatus(info) {
    aiStatus = typeof info === "string" ? info : (info?.status || "idle");
    renderAiBadge();
  }

  function addMessage(msg) {
    if (disposed || !msg?.text) return false;
    if (msg.playerId && mutedSenders.has(msg.playerId)) return false;
    const entry = {
      playerId: msg.playerId || "",
      playerName: msg.playerName || msg.playerId || "Teammate",
      text: String(msg.text),
      flagged: false,
      revealed: false,
    };
    messages.push(entry);
    while (messages.length > MAX_MESSAGES) messages.shift();
    if (!openState) unread += 1;
    renderMessages();
    renderToggle();

    if (localAi && typeof localAi.moderateText === "function" && localAi.getStatus?.()?.status === "ready") {
      Promise.resolve(localAi.moderateText(entry.text))
        .then(res => {
          if (disposed || res?.safe !== false) return;
          entry.flagged = true;
          renderMessages();
        })
        .catch(() => {});
    }
    return true;
  }

  function open() {
    openState = true;
    unread = 0;
    renderToggle();
  }

  function close() {
    openState = false;
    renderToggle();
  }

  function toggle() {
    if (openState) close();
    else open();
  }

  toggleBtn.addEventListener("click", toggle);
  closeBtn.addEventListener("click", close);
  codeBtn.addEventListener("click", () => {
    if (team?.code && globalThis.navigator?.clipboard?.writeText) {
      globalThis.navigator.clipboard.writeText(team.code).catch(() => {});
    }
    const prev = codeBtn.textContent;
    codeBtn.textContent = "Copied!";
    setTimeout(() => { codeBtn.textContent = team?.code ? `Code: ${team.code}` : prev; }, 1200);
  });
  leaveBtn.addEventListener("click", () => onLeave?.());

  createRow.addEventListener("submit", e => {
    e.preventDefault();
    onCreate?.(String(createInput.value || "").trim());
    createInput.value = "";
  });

  joinRow.addEventListener("submit", e => {
    e.preventDefault();
    const code = String(joinInput.value || "").trim().toUpperCase();
    if (code) onJoin?.(code);
    joinInput.value = "";
  });

  sendForm.addEventListener("submit", e => {
    e.preventDefault();
    const text = String(msgInput.value || "").trim();
    if (text) {
      onSend?.(text);
      msgInput.value = "";
    }
  });

  renderTeam();

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (errorTimer) {
      clearTimeout(errorTimer);
      errorTimer = null;
    }
    toggleBtn.remove?.();
    drawer.remove?.();
  }

  return {
    setConnected,
    setTeamState,
    setAiStatus,
    setError,
    addMessage,
    toggle,
    open,
    close,
    getUnreadCount: () => unread,
    dispose,
  };
}
