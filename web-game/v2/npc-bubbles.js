import { pickAmbientLine } from "./npc-dialogue.js?v=20261211-rpg-chat-1";

function isGuideActive(actor) {
  if (!actor || !actor._position || !actor.guideInfo) return false;
  if (actor.Active === false) return false;
  if (actor._parent?._entities && !actor._parent._entities.includes(actor)) return false;
  return true;
}

export class NpcSpeechBubbles {
  constructor(container) {
    this.container = container || null;
    this.active = null;
    this.cooldowns = new Map();
    this.lineIndexes = new Map();
    this.clockSeconds = 0;
  }

  clear() {
    if (this.active?.element) {
      this.active.element.remove();
    }
    this.active = null;
  }

  showForGuide(guideActor, text, { visited = false, duration = 4.2 } = {}) {
    if (!this.container || !guideActor || !text || typeof document === "undefined") return false;
    this.clear();
    const el = document.createElement("div");
    el.className = `npc-bubble${visited ? " is-visited" : ""}`;
    el.textContent = String(text);
    this.container.appendChild(el);
    this.active = {
      guide: guideActor,
      element: el,
      remaining: duration,
    };
    return true;
  }

  update(dt, { guides = [], playerPosition = null, hasQuest = false, paused = false, project = null, guideRotation = null } = {}) {
    if (!this.container || typeof document === "undefined") return;
    if (paused) {
      this.clear();
      return;
    }
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.clockSeconds += step;

    if (this.active) {
      this.active.remaining -= step;
      const gPos = this.active.guide?._position;
      if (this.active.remaining <= 0 || !isGuideActive(this.active.guide)) {
        this.clear();
      } else if (typeof project === "function") {
        const anchor = gPos.clone ? gPos.clone() : { x: gPos.x, y: 0, z: gPos.z };
        anchor.y = (anchor.y || 0) + 11.2;
        const pt = project(anchor);
        const offscreen = !pt || pt.z < -1 || pt.z > 1 || pt.x < -120 || pt.x > (globalThis.innerWidth || 1600) + 120;
        this.active.element.hidden = offscreen;
        if (!offscreen) {
          this.active.element.style.transform = `translate(${pt.x}px, ${pt.y}px) translate(-50%, -100%)`;
          this.active.element.style.opacity = String(Math.min(1, Math.max(0.15, this.active.remaining * 2.4)));
        }
      }
    }

    if (this.active || !playerPosition || !Array.isArray(guides) || !guides.length) return;

    let closest = null;
    let closestDist = 18;
    for (const actor of guides) {
      if (!isGuideActive(actor)) continue;
      const dx = actor._position.x - playerPosition.x;
      const dz = actor._position.z - playerPosition.z;
      const dist = Math.hypot(dx, dz);
      if (dist < closestDist) {
        closestDist = dist;
        closest = actor;
      }
    }
    if (!closest) return;

    const info = closest.guideInfo;
    const key = `${info.mapId || "village"}:${info.name || "Guide"}`;
    const readyAt = this.cooldowns.get(key) ?? 0;
    if (this.clockSeconds < readyAt) return;

    const idx = this.lineIndexes.get(key) ?? 0;
    this.lineIndexes.set(key, idx + 1);
    this.cooldowns.set(key, this.clockSeconds + 18);

    const visited = Boolean(guideRotation?.isVisited?.(info.mapId || "village", info.name));
    const line = pickAmbientLine(info.mapId || "village", info.name, { visited, hasQuest, seed: idx });
    this.showForGuide(closest, line, { visited, duration: 4.2 });
  }
}
