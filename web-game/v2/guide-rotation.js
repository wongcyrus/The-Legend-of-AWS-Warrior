import { MAPS } from "./maps.js?v=20261228-111";

export const VISITED_GUIDES_KEY = "aws-warrior:v2:visited-guides";
export const DEFAULT_NPC_COOLDOWN_MS = 30 * 60 * 1000;

export function guideKey(mapId, guideName) {
  return `${String(mapId || "village")}:${String(guideName || "Guide")}`;
}

export function allMapGuides(maps = MAPS) {
  const list = [];
  for (const map of Object.values(maps)) {
    for (const guide of map.guides || []) {
      list.push({
        key: guideKey(map.id, guide.name),
        mapId: map.id,
        mapName: map.name,
        name: guide.name,
        x: guide.x,
        z: guide.z,
      });
    }
  }
  return list;
}

function accountScope(apiKey, resetToken) {
  const raw = `${apiKey || "local"}|${resetToken || ""}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export class GuideRotation {
  constructor({ storage = globalThis.localStorage, maps = MAPS, cooldownMs = DEFAULT_NPC_COOLDOWN_MS } = {}) {
    this.storage = storage;
    this.maps = maps;
    this.cooldownMs = Math.max(0, Number(cooldownMs) || 0);
    this.scope = "default";
    this.visited = new Set();
    this.cooldownUntil = new Map();
  }

  selectAccount(apiKey = "", resetToken = "", nowMs = Date.now()) {
    this.scope = accountScope(apiKey, resetToken);
    this.visited = new Set();
    this.cooldownUntil = new Map();
    try {
      const raw = this.storage?.getItem?.(VISITED_GUIDES_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.scope === this.scope && Array.isArray(parsed.visited)) {
        const validKeys = new Set(allMapGuides(this.maps).map(g => g.key));
        const rawUntil = parsed.cooldownUntil && typeof parsed.cooldownUntil === "object"
          ? parsed.cooldownUntil
          : {};
        for (const key of parsed.visited) {
          if (!validKeys.has(key)) continue;
          const exp = Number(rawUntil[key]);
          if (Number.isFinite(exp)) {
            if (exp <= nowMs) continue;
            this.cooldownUntil.set(key, exp);
          } else if (this.cooldownMs > 0) {
            this.cooldownUntil.set(key, nowMs + this.cooldownMs);
          }
          this.visited.add(key);
        }
        this.pruneExpired(nowMs);
      }
    } catch {
      this.visited = new Set();
      this.cooldownUntil = new Map();
    }
  }

  save() {
    try {
      this.storage?.setItem?.(
        VISITED_GUIDES_KEY,
        JSON.stringify({
          scope: this.scope,
          visited: [...this.visited],
          cooldownUntil: Object.fromEntries(this.cooldownUntil),
        }),
      );
    } catch {}
  }

  pruneExpired(nowMs = Date.now()) {
    let changed = false;
    for (const key of [...this.visited]) {
      const exp = this.cooldownUntil.get(key);
      if (Number.isFinite(exp) && exp <= nowMs) {
        this.visited.delete(key);
        this.cooldownUntil.delete(key);
        changed = true;
      }
    }
    for (const [key, exp] of [...this.cooldownUntil.entries()]) {
      if (!this.visited.has(key) || (Number.isFinite(exp) && exp <= nowMs)) {
        this.cooldownUntil.delete(key);
        changed = true;
      }
    }
    if (changed) this.save();
    return changed;
  }

  clear() {
    this.visited.clear();
    this.cooldownUntil.clear();
    this.save();
  }

  syncFromServer(visitedNpcs = [], cooldowns = null, nowMs = Date.now()) {
    const all = allMapGuides(this.maps);
    if (!Array.isArray(visitedNpcs)) {
      return { count: this.visited.size, total: all.length };
    }
    const validKeys = new Set(all.map(g => g.key));
    this.visited = new Set();
    this.cooldownUntil = new Map();
    const serverCooldowns = cooldowns && typeof cooldowns === "object" ? cooldowns : {};
    for (const key of visitedNpcs) {
      if (typeof key !== "string" || !validKeys.has(key)) continue;
      const remSec = Number(serverCooldowns[key]);
      if (Number.isFinite(remSec)) {
        if (remSec <= 0) continue;
        this.cooldownUntil.set(key, nowMs + remSec * 1000);
      } else if (this.cooldownMs > 0) {
        this.cooldownUntil.set(key, nowMs + this.cooldownMs);
      }
      this.visited.add(key);
    }
    this.save();
    return { count: this.visited.size, total: all.length };
  }

  isVisited(mapId, guideName, nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    return this.visited.has(guideKey(mapId, guideName));
  }

  remainingCooldownSeconds(mapId, guideName, nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    const key = guideKey(mapId, guideName);
    if (!this.visited.has(key)) return 0;
    const exp = this.cooldownUntil.get(key);
    if (!Number.isFinite(exp)) return 0;
    return Math.max(0, Math.ceil((exp - nowMs) / 1000));
  }

  markVisited(mapId, guideName, nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    const key = guideKey(mapId, guideName);
    const all = allMapGuides(this.maps);
    if (!all.some(g => g.key === key)) return { wrapped: false, count: this.visited.size, total: all.length };
    this.visited.add(key);
    if (this.cooldownMs > 0) {
      this.cooldownUntil.set(key, nowMs + this.cooldownMs);
    }
    let wrapped = false;
    if (this.visited.size >= all.length) {
      this.visited.clear();
      this.cooldownUntil.clear();
      wrapped = true;
    }
    this.save();
    return { wrapped, count: this.visited.size, total: all.length };
  }

  suggestNext({ currentMapId = "village", excludeKey = "" } = {}, nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    const all = allMapGuides(this.maps);
    const available = all.filter(g => !this.visited.has(g.key) && g.key !== excludeKey);
    if (!available.length) {
      return all.find(g => g.key !== excludeKey) || all[0] || null;
    }
    // Encourage visiting guides across other regions once a guide in the current map has been visited.
    const currentMapVisitedCount = all.filter(g => g.mapId === currentMapId && this.visited.has(g.key)).length;
    const otherMaps = available.filter(g => g.mapId !== currentMapId);
    const sameMap = available.filter(g => g.mapId === currentMapId);
    if (currentMapVisitedCount > 0 && otherMaps.length > 0) {
      // Prefer a map with the fewest visited guides so all 4 regions get explored evenly.
      const mapOrder = ["mountains", "desert", "dungeon", "village"];
      const counts = new Map();
      for (const mId of mapOrder) {
        counts.set(mId, all.filter(g => g.mapId === mId && this.visited.has(g.key)).length);
      }
      otherMaps.sort((a, b) => {
        const diff = (counts.get(a.mapId) ?? 0) - (counts.get(b.mapId) ?? 0);
        if (diff !== 0) return diff;
        return mapOrder.indexOf(a.mapId) - mapOrder.indexOf(b.mapId);
      });
      return otherMaps[0];
    }
    return sameMap[0] || otherMaps[0];
  }

  describeRouteHint(suggestion, currentMapId = "village") {
    if (!suggestion) return "Visit any guide with a golden marker and press G.";
    if (suggestion.mapId === currentMapId) {
      return `Seek ${suggestion.name} in ${suggestion.mapName} (follow a golden marker) and press G.`;
    }
    const gateNote = currentMapId === "village"
      ? `Take the ${suggestion.mapName} road gate from Cloudlands Village.`
      : suggestion.mapId === "village"
        ? "Return to Cloudlands Village via the south gate."
        : `Return to Cloudlands Village and enter the ${suggestion.mapName} gate.`;
    return `Travel to ${suggestion.mapName} to meet ${suggestion.name}. ${gateNote}`;
  }
}
