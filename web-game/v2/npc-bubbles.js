import { pickAmbientLine } from "./npc-dialogue.js?v=20261211-rpg-chat-1";

export const DEFAULT_OVERLAP_OPTIONS = Object.freeze({
  gap: 8,
  horizontalGap: 0,
  topMargin: 64,
  bottomMargin: 96,
  occludedOpacity: 0.32,
  anchor: "bottom",
});

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function verticalBounds(y, height, anchor) {
  if (anchor === "center") {
    const half = height / 2;
    return { top: y - half, bottom: y + half };
  }
  return { top: y - height, bottom: y };
}

function clampYToViewport(y, height, topMargin, bottomMargin, viewportHeight, anchor) {
  if (anchor === "center") {
    const half = height / 2;
    const minY = topMargin + half;
    const maxY = Math.max(minY, viewportHeight - bottomMargin - half);
    return Math.min(maxY, Math.max(minY, y));
  }
  const minY = topMargin + height;
  const maxY = Math.max(minY, viewportHeight - bottomMargin);
  return Math.min(maxY, Math.max(minY, y));
}

/**
 * Pure screen-space anti-overlap & hero-occlusion solver for NPC speech bubbles,
 * enemy HP bars, boss banners, and peer nameplates.
 *
 * @param {Array<{id: string, x: number, y: number, width: number, height: number, priority?: number, isHero?: boolean, isOccludingHero?: boolean}>} items
 * @param {object} [opts]
 * @param {number} [opts.gap=8] Vertical gap between stacked labels in pixels
 * @param {number} [opts.horizontalGap=0] Optional horizontal padding between boxes
 * @param {number} [opts.topMargin=64] Viewport top safe margin in pixels
 * @param {number} [opts.bottomMargin=96] Viewport bottom safe margin in pixels
 * @param {number} [opts.viewportHeight] Viewport height in pixels
 * @param {"bottom"|"center"} [opts.anchor="bottom"] Vertical anchor convention of item.y
 * @param {{x: number, y: number, halfW: number, halfH: number}|null} [opts.heroBox] Foreground hero bounding box in screen pixels
 * @param {number} [opts.occludedOpacity=0.32] Opacity for non-hero labels overlapping heroBox
 */
export function resolveLabelOverlap(items, opts = {}) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const gap = Math.max(0, finiteOr(opts.gap, DEFAULT_OVERLAP_OPTIONS.gap));
  const horizontalGap = Math.max(0, finiteOr(opts.horizontalGap, DEFAULT_OVERLAP_OPTIONS.horizontalGap));
  const topMargin = Math.max(0, finiteOr(opts.topMargin, DEFAULT_OVERLAP_OPTIONS.topMargin));
  const bottomMargin = Math.max(0, finiteOr(opts.bottomMargin, DEFAULT_OVERLAP_OPTIONS.bottomMargin));
  const viewportHeight = Math.max(
    topMargin + bottomMargin + 32,
    finiteOr(opts.viewportHeight, globalThis.innerHeight || 720),
  );
  const anchor = opts.anchor === "center" ? "center" : "bottom";
  const occludedOpacity = Math.max(0, Math.min(1, finiteOr(opts.occludedOpacity, DEFAULT_OVERLAP_OPTIONS.occludedOpacity)));
  const heroBox = opts.heroBox && Number.isFinite(opts.heroBox.x) && Number.isFinite(opts.heroBox.y)
    ? {
        left: opts.heroBox.x - Math.max(0, finiteOr(opts.heroBox.halfW, 0)),
        right: opts.heroBox.x + Math.max(0, finiteOr(opts.heroBox.halfW, 0)),
        top: opts.heroBox.y - Math.max(0, finiteOr(opts.heroBox.halfH, 0)),
        bottom: opts.heroBox.y + Math.max(0, finiteOr(opts.heroBox.halfH, 0)),
      }
    : null;

  const entries = items.map((item, index) => {
    const width = Math.max(1, finiteOr(item?.width, 120));
    const height = Math.max(1, finiteOr(item?.height, 32));
    const x = finiteOr(item?.x, 0);
    const rawY = finiteOr(item?.y, topMargin + height);
    const priority = finiteOr(item?.priority, 0);
    const y = clampYToViewport(rawY, height, topMargin, bottomMargin, viewportHeight, anchor);
    return {
      source: item,
      index,
      x,
      y,
      originalY: rawY,
      width,
      height,
      priority,
    };
  });

  // Sort by higher priority first, then bottom-most (largest y) first so lower labels
  // stay anchored near their owners while overlapping upper labels stack upward cleanly.
  const ordered = [...entries].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.y !== a.y) return b.y - a.y;
    if (a.x !== b.x) return a.x - b.x;
    return a.index - b.index;
  });

  const placed = [];
  for (const current of ordered) {
    const minY = anchor === "center" ? topMargin + current.height / 2 : topMargin + current.height;
    const curLeft = current.x - current.width / 2 - horizontalGap;
    const curRight = current.x + current.width / 2 + horizontalGap;

    const maxPasses = placed.length + 1;
    for (let pass = 0; pass < maxPasses; pass++) {
      let moved = false;
      for (const other of placed) {
        const otherLeft = other.x - other.width / 2;
        const otherRight = other.x + other.width / 2;
        if (curRight <= otherLeft || curLeft >= otherRight) continue;

        const curV = verticalBounds(current.y, current.height, anchor);
        const otherV = verticalBounds(other.y, other.height, anchor);

        if (curV.bottom > otherV.top - gap && curV.top < otherV.bottom + gap) {
          const overlapY = curV.bottom - otherV.top;
          const nextY = current.y - (overlapY + gap);
          const clampedY = Math.max(minY, nextY);
          if (clampedY < current.y - 1e-6) {
            current.y = clampedY;
            moved = true;
          }
        }
      }
      if (!moved || current.y <= minY + 1e-6) break;
    }
    placed.push(current);
  }

  return entries.map(entry => {
    const src = entry.source || {};
    const v = verticalBounds(entry.y, entry.height, anchor);
    const left = entry.x - entry.width / 2;
    const right = entry.x + entry.width / 2;

    let occludedByHero = false;
    if (src.isHero === true || src.isOccludingHero === false) {
      occludedByHero = false;
    } else if (src.isOccludingHero === true) {
      occludedByHero = true;
    } else if (heroBox) {
      occludedByHero =
        left < heroBox.right &&
        right > heroBox.left &&
        v.top < heroBox.bottom &&
        v.bottom > heroBox.top;
    }

    return {
      ...src,
      x: entry.x,
      y: entry.y,
      width: entry.width,
      height: entry.height,
      originalY: entry.originalY,
      shifted: Math.abs(entry.y - entry.originalY) > 1e-6,
      occludedByHero,
      opacity: occludedByHero ? occludedOpacity : 1,
    };
  });
}

function toggleElementClass(el, className, active) {
  if (!el) return;
  if (typeof el.classList?.toggle === "function") {
    el.classList.toggle(className, Boolean(active));
    return;
  }
  const tokens = new Set(String(el.className || "").split(/\s+/).filter(Boolean));
  if (active) tokens.add(className);
  else tokens.delete(className);
  el.className = [...tokens].join(" ");
}

function measureBubbleSize(el) {
  const rect = typeof el?.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
  const width = (el?.offsetWidth > 0 ? el.offsetWidth : 0) ||
    (rect?.width > 0 ? rect.width : 0) ||
    Math.min(240, Math.max(96, String(el?.textContent || "").length * 7 + 24));
  const height = (el?.offsetHeight > 0 ? el.offsetHeight : 0) ||
    (rect?.height > 0 ? rect.height : 0) ||
    38;
  return { width, height };
}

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

  update(
    dt,
    {
      guides = [],
      playerPosition = null,
      hasQuest = false,
      paused = false,
      project = null,
      guideRotation = null,
      heroScreenBox = null,
      heroBox = null,
      extraLabels = null,
      overlapOptions = null,
    } = {},
  ) {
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
          const { width, height } = measureBubbleSize(this.active.element);
          const bubbleItem = {
            id: "__npc_bubble__",
            x: pt.x,
            y: pt.y,
            width,
            height,
            priority: 0,
          };
          const items = Array.isArray(extraLabels) && extraLabels.length
            ? [
                ...extraLabels.map(label => ({
                  ...label,
                  priority: finiteOr(label?.priority, 1),
                })),
                bubbleItem,
              ]
            : [bubbleItem];
          const resolved = resolveLabelOverlap(items, {
            viewportHeight: globalThis.innerHeight || 720,
            heroBox: heroScreenBox || heroBox || null,
            ...(overlapOptions || {}),
          });
          const solved = resolved[resolved.length - 1] || bubbleItem;
          this.active.element.style.transform = `translate(${solved.x}px, ${solved.y}px) translate(-50%, -100%)`;
          const lifeOpacity = Math.min(1, Math.max(0.15, this.active.remaining * 2.4));
          const finalOpacity = solved.occludedByHero
            ? Math.min(lifeOpacity, solved.opacity)
            : lifeOpacity;
          this.active.element.style.opacity = String(finalOpacity);
          toggleElementClass(this.active.element, "is-hero-occluded", solved.occludedByHero);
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

export const NpcBubbleManager = NpcSpeechBubbles;
