export const HIT_CONFIRM_TYPES = Object.freeze({
  strike: { duration: 0.24, defaultLabel: "" },
  parry: { duration: 0.48, defaultLabel: "PARRY!" },
  break: { duration: 0.52, defaultLabel: "GUARD BREAK" },
  ko: { duration: 0.62, defaultLabel: "KO" },
  blackflash: { duration: 0.68, defaultLabel: "BLACK FLASH!" },
});

const DAMAGE_EMPHASIS_DEFAULTS = Object.freeze({
  crit: { color: "#ffcf5c", life: 1.05, popScale: 1.32 },
  art: { color: "#7ddaff", life: 1.15, popScale: 1.34 },
  parry: { color: "#ffd978", life: 1.15, popScale: 1.35 },
  blackflash: { color: "#ff2a55", life: 1.3, popScale: 1.52 },
});

function detectReducedMotion() {
  if (typeof globalThis === "undefined" || typeof globalThis.matchMedia !== "function") {
    return false;
  }
  try {
    return Boolean(globalThis.matchMedia("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

function resolveHitConfirmElement(explicitEl = null) {
  if (explicitEl) return explicitEl;
  if (typeof document !== "undefined" && typeof document.getElementById === "function") {
    return document.getElementById("hit-confirm");
  }
  return null;
}

function resolveEmphasisList(options) {
  if (!options) return [];
  if (typeof options === "string") {
    return Object.prototype.hasOwnProperty.call(DAMAGE_EMPHASIS_DEFAULTS, options) ? [options] : [];
  }
  const tags = [];
  if (typeof options.emphasis === "string" && Object.prototype.hasOwnProperty.call(DAMAGE_EMPHASIS_DEFAULTS, options.emphasis)) {
    tags.push(options.emphasis);
  }
  for (const key of ["blackflash", "crit", "art", "parry"]) {
    if (options[key] && !tags.includes(key)) tags.push(key);
  }
  return tags;
}

export function showHitConfirm(type = "strike", label = "", options = {}) {
  const el = resolveHitConfirmElement(options.element || null);
  if (!el) return false;

  const normalized = Object.prototype.hasOwnProperty.call(HIT_CONFIRM_TYPES, type) ? type : "strike";
  const spec = HIT_CONFIRM_TYPES[normalized];
  const reduced = options.reducedMotion !== undefined ? Boolean(options.reducedMotion) : detectReducedMotion();
  const text = label !== undefined && label !== null && String(label).length > 0
    ? String(label)
    : spec.defaultLabel;

  // Reset classes before re-applying so repeated rapid hits replay CSS spring animations cleanly
  el.className = "hit-confirm";
  if (typeof el.offsetWidth === "number") {
    void el.offsetWidth;
  }
  el.className = `hit-confirm is-active is-${normalized}${reduced ? " is-reduced-motion" : ""}`;

  if (el.dataset) {
    el.dataset.type = normalized;
    el.dataset.label = text;
  }

  const labelTarget = typeof el.querySelector === "function" ? el.querySelector(".hit-confirm-label") : null;
  if (labelTarget) {
    labelTarget.textContent = text;
  } else {
    el.textContent = text;
  }

  if (!reduced && typeof el.animate === "function") {
    try {
      if (options.previousAnimation && typeof options.previousAnimation.cancel === "function") {
        options.previousAnimation.cancel();
      }
      const anim = el.animate(
        [
          { scale: "1.4", opacity: 1, offset: 0 },
          { scale: "0.85", opacity: 1, offset: 0.38 },
          { scale: "1", opacity: 1, offset: 0.68 },
          { scale: "1", opacity: 0, offset: 1 },
        ],
        {
          duration: Math.round(spec.duration * 1000),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards",
        },
      );
      if (typeof options.onAnimation === "function") options.onAnimation(anim);
    } catch {
      // Fallback gracefully to CSS class animation when WAAPI is unavailable/restricted
    }
  }

  return true;
}

export class CombatFeedback {
  constructor(container, options = {}) {
    this.container = container;
    this.numbers = [];
    this.flashes = new Map();
    this._hitConfirmEl = options.hitConfirmElement || null;
    this._hitConfirmTimer = 0;
    this._hitConfirmType = null;
    this._hitConfirmAnim = null;
    this._reducedMotion = options.reducedMotion;
  }

  _isReducedMotion() {
    return this._reducedMotion !== undefined ? Boolean(this._reducedMotion) : detectReducedMotion();
  }

  show(position, text, color = "#ffe0a0", options = null) {
    if (!this.container || typeof document === "undefined" || typeof document.createElement !== "function") {
      return null;
    }
    if (this.numbers.length >= 24) this.numbers.shift().element.remove();
    const emphasis = resolveEmphasisList(options);
    const element = document.createElement("span");
    element.className = emphasis.length > 0
      ? `damage-number ${emphasis.map(tag => `is-${tag}`).join(" ")}`
      : "damage-number";
    element.textContent = text;
    element.style.color = color;
    this.container.appendChild(element);

    const primaryTag = emphasis[0] || null;
    const spec = primaryTag ? DAMAGE_EMPHASIS_DEFAULTS[primaryTag] : null;
    const life = (options && typeof options === "object" && Number(options.life) > 0)
      ? Number(options.life)
      : (spec ? spec.life : 0.9);
    const popScale = spec ? spec.popScale : 1;

    const entry = {
      element,
      position: position.clone(),
      life,
      maxLife: life,
      popScale,
      emphasis,
    };
    this.numbers.push(entry);
    return entry;
  }

  showDamage(position, amount, options = {}) {
    const opts = typeof options === "string" ? { emphasis: options } : (options || {});
    const emphasis = resolveEmphasisList(opts);
    const primaryTag = emphasis[0] || null;
    const color = opts.color || (primaryTag ? DAMAGE_EMPHASIS_DEFAULTS[primaryTag].color : "#ffe0a0");
    return this.show(position, String(amount), color, opts);
  }

  showHitConfirm(type = "strike", label = "") {
    const el = resolveHitConfirmElement(this._hitConfirmEl);
    if (!el) return false;
    const normalized = Object.prototype.hasOwnProperty.call(HIT_CONFIRM_TYPES, type) ? type : "strike";
    const ok = showHitConfirm(normalized, label, {
      element: el,
      reducedMotion: this._isReducedMotion(),
      previousAnimation: this._hitConfirmAnim,
      onAnimation: anim => { this._hitConfirmAnim = anim; },
    });
    if (ok) {
      this._hitConfirmType = normalized;
      this._hitConfirmTimer = HIT_CONFIRM_TYPES[normalized].duration;
    }
    return ok;
  }

  flash(model) {
    if (!model) return;
    let flash = this.flashes.get(model);
    if (!flash) {
      const materials = new Set();
      model.traverse(object => {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material?.emissive) materials.add(material);
        }
      });
      flash = { materials: [...materials].map(material => ({ material, color: material.emissive.clone() })) };
      this.flashes.set(model, flash);
    }
    flash.life = 0.12;
    flash.materials.forEach(({ material }) => material.emissive.setHex(0x887755));
  }

  update(dt, project) {
    const reduced = this._isReducedMotion();
    this.numbers = this.numbers.filter(number => {
      number.life -= dt;
      if (number.life <= 0) { number.element.remove(); return false; }
      number.position.y += dt * 3;
      const point = project(number.position);
      number.element.hidden = point.z < -1 || point.z > 1;
      const age = (number.maxLife || 0.9) - number.life;
      const pop = !reduced && number.popScale > 1 && age < 0.16
        ? 1 + (number.popScale - 1) * Math.max(0, 1 - age / 0.16)
        : 1;
      number.element.style.transform = pop > 1.001
        ? `translate(${point.x}px, ${point.y}px) translate(-50%, -50%) scale(${pop.toFixed(3)})`
        : `translate(${point.x}px, ${point.y}px) translate(-50%, -50%)`;
      number.element.style.opacity = Math.min(1, number.life * 3);
      return true;
    });

    if (this._hitConfirmTimer > 0) {
      this._hitConfirmTimer -= dt;
      if (this._hitConfirmTimer <= 0) {
        this._hitConfirmTimer = 0;
        this._hitConfirmType = null;
        const el = resolveHitConfirmElement(this._hitConfirmEl);
        if (el) {
          el.className = "hit-confirm";
          const labelTarget = typeof el.querySelector === "function" ? el.querySelector(".hit-confirm-label") : null;
          if (labelTarget) labelTarget.textContent = "";
          else el.textContent = "";
        }
      }
    }

    for (const [model, flash] of this.flashes) {
      flash.life -= dt;
      if (flash.life <= 0) {
        flash.materials.forEach(({ material, color }) => material.emissive.copy(color));
        this.flashes.delete(model);
      }
    }
  }
}
