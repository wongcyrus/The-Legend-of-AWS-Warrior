const BrowserAudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
const PREFIX = "aws-warrior:v2:bgm-";

export const BGM_TRACKS = Object.freeze({
  village: Object.freeze({ file: "village.mp3", gain: 0.72, label: "Cloudlands Village" }),
  mountains: Object.freeze({ file: "mountains.mp3", gain: 0.95, label: "Frostpeak Highlands" }),
  desert: Object.freeze({ file: "desert.mp3", gain: 0.95, label: "Sunspire Desert" }),
  dungeon: Object.freeze({ file: "dungeon.mp3", gain: 1.35, label: "Forgotten Vault" }),
  citadel: Object.freeze({ file: "dungeon.mp3", gain: 1.25, label: "IAM Citadel" }),
  foundry: Object.freeze({ file: "mountains.mp3", gain: 0.92, label: "Bedrock Foundry" }),
  archipelago: Object.freeze({ file: "village.mp3", gain: 0.72, label: "Edge Archipelago" }),
  boss: Object.freeze({ file: "boss.mp3", gain: 0.68, label: "Boss Battle" }),
});

// Procedural Web Audio RPG fallback motifs used only if an MP3 file cannot be loaded or decoded.
const SYNTH_THEMES = {
  village: {
    stepMs: 360,
    wave: "triangle",
    padWave: "sine",
    melody: [523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 392.00,
             440.00, 523.25, 587.33, 659.25, 587.33, 523.25, 493.88, 392.00],
    bass: [130.81, 130.81, 196.00, 196.00, 174.61, 174.61, 196.00, 196.00],
    gain: 0.14,
  },
  mountains: {
    stepMs: 420,
    wave: "sine",
    padWave: "triangle",
    melody: [440.00, 523.25, 659.25, 587.33, 523.25, 493.88, 440.00, 329.63,
             392.00, 493.88, 587.33, 659.25, 587.33, 523.25, 440.00, 329.63],
    bass: [110.00, 110.00, 146.83, 146.83, 130.81, 130.81, 164.81, 164.81],
    gain: 0.14,
  },
  desert: {
    stepMs: 310,
    wave: "triangle",
    padWave: "sine",
    melody: [293.66, 311.13, 369.99, 392.00, 440.00, 466.16, 440.00, 369.99,
             392.00, 369.99, 311.13, 293.66, 369.99, 311.13, 293.66, 220.00],
    bass: [146.83, 146.83, 155.56, 146.83, 110.00, 110.00, 146.83, 146.83],
    gain: 0.14,
  },
  dungeon: {
    stepMs: 480,
    wave: "sine",
    padWave: "triangle",
    melody: [261.63, 311.13, 392.00, 369.99, 311.13, 261.63, 246.94, 196.00,
             261.63, 311.13, 349.23, 311.13, 293.66, 246.94, 261.63, 196.00],
    bass: [65.41, 65.41, 77.78, 77.78, 73.42, 73.42, 65.41, 61.74],
    gain: 0.15,
  },
  boss: {
    stepMs: 185,
    wave: "sawtooth",
    padWave: "triangle",
    melody: [329.63, 392.00, 440.00, 466.16, 440.00, 392.00, 329.63, 293.66,
             329.63, 440.00, 493.88, 523.25, 493.88, 440.00, 392.00, 329.63],
    bass: [82.41, 82.41, 98.00, 82.41, 110.00, 98.00, 87.31, 82.41],
    gain: 0.11,
  },
};

export const CROSSFADE_SECONDS = 1.1;

export class BackgroundMusic {
  constructor({
    storage = globalThis.localStorage,
    createContext = BrowserAudioContext ? () => new BrowserAudioContext() : null,
    fetcher = globalThis.fetch,
    bgmBase = "./resources/bgm/",
    crossfadeSeconds = CROSSFADE_SECONDS,
    setIntervalFn = (...args) => globalThis.setInterval(...args),
    clearIntervalFn = id => globalThis.clearInterval(id),
    setTimeoutFn = (...args) => globalThis.setTimeout(...args),
    clearTimeoutFn = id => globalThis.clearTimeout(id),
  } = {}) {
    this.storage = storage;
    this.createContext = createContext;
    this.fetcher = typeof fetcher === "function"
      ? (fetcher === globalThis.fetch ? (url, init) => globalThis.fetch(url, init) : fetcher)
      : null;
    this.bgmBase = bgmBase;
    this.crossfadeSeconds = Number.isFinite(crossfadeSeconds) && crossfadeSeconds >= 0 ? crossfadeSeconds : CROSSFADE_SECONDS;
    this._setInterval = setIntervalFn;
    this._clearInterval = clearIntervalFn;
    this._setTimeout = setTimeoutFn;
    this._clearTimeout = clearTimeoutFn;

    this.available = typeof createContext === "function";
    this.context = null;
    this.master = null;
    this.resuming = null;

    const savedEnabled = this.read("enabled");
    this.enabled = savedEnabled === null ? true : savedEnabled === "true";
    const savedVolume = this.read("volume");
    const parsedVol = savedVolume === null ? 0.55 : Number(savedVolume);
    this.volume = Number.isFinite(parsedVol) ? Math.max(0, Math.min(1, parsedVol)) : 0.55;

    this.paused = false;
    const savedMasterMuted = this.read("master-muted");
    this.masterMuted = savedMasterMuted === "true";
    this.voiceDucked = false;
    this.scene = "village";
    this.bossActive = false;

    this.buffers = new Map();
    this.failedTracks = new Map(); // trackId -> retryAfterMs
    this.loading = new Map();
    this.current = null; // { trackId, kind: 'buffer'|'synth', gain, source?, timer?, cleanupTimers: [] }
    this.fadingOut = new Set();
    this.transitionEpoch = 0;
    this._pendingTrackId = null;
    this._stateChangeHandler = null;
  }

  read(key) {
    try { return this.storage?.getItem?.(PREFIX + key) ?? null; } catch { return null; }
  }

  save(key, value) {
    try { this.storage?.setItem?.(PREFIX + key, String(value)); } catch { /* Music works without storage. */ }
  }

  get activeTrackId() {
    if (this.bossActive && Object.hasOwn(BGM_TRACKS, "boss")) return "boss";
    return Object.hasOwn(BGM_TRACKS, this.scene) ? this.scene : "village";
  }

  get isAudible() {
    return this.available && this.enabled && !this.masterMuted && !this.paused && !this.voiceDucked && this.volume > 0;
  }

  effectiveVolume() {
    if (!this.enabled || this.masterMuted || this.paused || this.voiceDucked || this.volume <= 0) return 0;
    return this.volume;
  }

  updateMasterGain(rampSeconds = 0.08) {
    if (!this.master || !this.context) return;
    const target = this.effectiveVolume();
    const now = this.context.currentTime;
    try {
      const g = this.master.gain;
      if (typeof g.cancelScheduledValues === "function") {
        g.cancelScheduledValues(now);
      }
      if (target <= 0 && typeof g.setValueAtTime === "function" && typeof g.linearRampToValueAtTime === "function") {
        const cur = Number.isFinite(g.value) ? g.value : 0;
        g.setValueAtTime(cur, now);
        g.linearRampToValueAtTime(0, now + Math.max(0.02, rampSeconds));
      } else if (typeof g.setTargetAtTime === "function") {
        g.setTargetAtTime(target, now, Math.max(0.015, rampSeconds / 3));
      } else {
        g.value = target;
      }
    } catch {
      this.master.gain.value = target;
    }
  }

  async unlock() {
    if (!this.available || !this.enabled || this.masterMuted || this.volume <= 0) return false;
    try {
      const curType = globalThis.navigator?.audioSession?.type;
      if (globalThis.navigator?.audioSession && curType !== "playback" && curType !== "play-and-record") {
        globalThis.navigator.audioSession.type = "playback";
      }
    } catch { /* Non-WebKit browsers ignore audioSession. */ }
    if (!this.context) {
      try {
        this.context = this.createContext();
        this.master = this.context.createGain();
        this.master.connect(this.context.destination);
        this.master.gain.value = this.effectiveVolume();
        if (typeof this.context.addEventListener === "function") {
          this._stateChangeHandler = () => {
            if (this.context?.state === "running" && this.isAudible) {
              this.updateMasterGain(0.08);
              void this._ensureDesiredTrack();
            }
          };
          this.context.addEventListener("statechange", this._stateChangeHandler);
        }
      } catch {
        this.available = false;
        return false;
      }
    }
    try {
      // Handle both standard "suspended" and iOS/iPadOS Safari "interrupted" AudioContext states.
      if (this.context.state !== "running" && this.context.state !== "closed") {
        if (!this.resuming && typeof this.context.resume === "function") {
          this.resuming = Promise.resolve(this.context.resume()).finally(() => { this.resuming = null; });
        }
        if (this.resuming) await this.resuming;
      }
      if (this.context.state === "running") {
        this.updateMasterGain(0.08);
        if (this.isAudible) {
          void this._ensureDesiredTrack();
          return true;
        }
        return false;
      }
      return false;
    } catch {
      return false;
    }
  }

  setMasterMuted(muted) {
    const next = Boolean(muted);
    this.save("master-muted", next);
    if (this.masterMuted === next) return;
    this.masterMuted = next;
    if (next) {
      this.transitionEpoch++;
      this._pendingTrackId = null;
      this._stopAllImmediate(false);
      this.updateMasterGain(0.03);
      return;
    }
    this.updateMasterGain(0.15);
    if (this.isAudible && this.context?.state === "running") {
      void this._ensureDesiredTrack();
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.save("enabled", this.enabled);
    if (!this.enabled) {
      this.transitionEpoch++;
      this._pendingTrackId = null;
      this._stopAllImmediate(false);
      this.updateMasterGain(0.03);
      return;
    }
    this.updateMasterGain(0.15);
    if (this.isAudible && this.context?.state === "running") {
      void this._ensureDesiredTrack();
    }
  }

  setVolume(volume) {
    if (!Number.isFinite(volume)) return;
    this.volume = Math.max(0, Math.min(1, volume));
    this.save("volume", this.volume);
    this.updateMasterGain(0.05);
    if (this.isAudible && this.context?.state === "running" && !this.current) {
      void this._ensureDesiredTrack();
    }
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    this.paused = next;
    this.updateMasterGain(next ? 0.05 : 0.25);
    if (!next && this.isAudible && this.context) {
      if (this.context.state === "running") {
        void this._ensureDesiredTrack();
      } else if (this.context.state !== "closed" && typeof this.context.resume === "function") {
        void Promise.resolve(this.context.resume())
          .then(() => {
            if (this.isAudible && this.context?.state === "running") {
              this.updateMasterGain(0.25);
              void this._ensureDesiredTrack();
            }
          })
          .catch(() => {});
      }
    }
  }

  setVoiceDuck(ducked) {
    const next = Boolean(ducked);
    if (this.voiceDucked === next) return;
    this.voiceDucked = next;
    this.updateMasterGain(next ? 0.18 : 0.45);
    if (!next && this.isAudible && this.context?.state === "running") {
      void this._ensureDesiredTrack();
    }
  }

  setScene(sceneId) {
    const normalized = Object.hasOwn(BGM_TRACKS, sceneId) && sceneId !== "boss" ? sceneId : "village";
    const changed = this.scene !== normalized || this.bossActive;
    this.scene = normalized;
    this.bossActive = false;
    if (changed && this.isAudible && this.context?.state === "running") {
      void this._ensureDesiredTrack();
    }
  }

  setBossActive(active) {
    const next = Boolean(active);
    if (this.bossActive === next) return;
    this.bossActive = next;
    if (this.isAudible && this.context?.state === "running") {
      void this._ensureDesiredTrack();
    }
  }

  async _decodeAudioBuffer(raw) {
    const ctx = this.context;
    if (!ctx || typeof ctx.decodeAudioData !== "function") return null;
    const copy = typeof raw?.slice === "function" ? raw.slice(0) : raw;
    return await new Promise((resolve, reject) => {
      let settled = false;
      const done = buf => { if (!settled) { settled = true; resolve(buf); } };
      const fail = err => { if (!settled) { settled = true; reject(err); } };
      try {
        const maybePromise = ctx.decodeAudioData(copy, done, fail);
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(done, fail);
        }
      } catch (err) {
        fail(err);
      }
    });
  }

  async loadTrackBuffer(trackId) {
    const entry = BGM_TRACKS[trackId];
    if (!entry) return null;
    if (this.buffers.has(trackId)) return this.buffers.get(trackId);
    const retryAfter = this.failedTracks.get(trackId) || 0;
    if (retryAfter > Date.now()) return null;
    if (this.loading.has(trackId)) return this.loading.get(trackId);
    if (typeof this.fetcher !== "function" || typeof this.context?.decodeAudioData !== "function") {
      return null;
    }

    const promise = (async () => {
      try {
        const response = await this.fetcher(`${this.bgmBase}${entry.file}`);
        if (!response?.ok) {
          this.failedTracks.set(trackId, Date.now() + 15_000);
          return null;
        }
        const raw = await response.arrayBuffer();
        if (!this.context) return null;
        const decoded = await this._decodeAudioBuffer(raw);
        if (decoded) {
          this.failedTracks.delete(trackId);
          this.buffers.set(trackId, decoded);
          return decoded;
        }
      } catch {
        this.failedTracks.set(trackId, Date.now() + 15_000);
      }
      return null;
    })().finally(() => {
      this.loading.delete(trackId);
    });

    this.loading.set(trackId, promise);
    return promise;
  }

  async _ensureDesiredTrack() {
    if (!this.isAudible || !this.context || this.context.state !== "running") return false;
    const trackId = this.activeTrackId;
    if (this.current?.trackId === trackId) return true;
    // Do not cancel an in-flight load for the exact same track (prevents keydown/click spam races).
    if (this._pendingTrackId === trackId) return false;

    const epoch = ++this.transitionEpoch;
    this._pendingTrackId = trackId;
    let buffer = null;
    try {
      buffer = await this.loadTrackBuffer(trackId);
    } finally {
      if (this._pendingTrackId === trackId && epoch === this.transitionEpoch) {
        this._pendingTrackId = null;
      }
    }
    if (epoch !== this.transitionEpoch) return false;
    if (!this.isAudible || !this.context || this.context.state !== "running") return false;
    if (this.activeTrackId !== trackId) return false;
    if (this.current?.trackId === trackId) return true;

    const prev = this.current;
    this.current = null;
    if (prev) this._fadeOutAndStop(prev);

    const entry = BGM_TRACKS[trackId] || BGM_TRACKS.village;
    const targetGain = entry.gain ?? 0.72;
    if (buffer && typeof this.context.createBufferSource === "function") {
      this.current = this._startBufferLoop(trackId, buffer, targetGain);
    } else {
      this.current = this._startSynthLoop(trackId, targetGain);
    }
    return Boolean(this.current);
  }

  _startBufferLoop(trackId, buffer, targetGain) {
    const context = this.context;
    const now = context.currentTime;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;

    const fade = Math.max(0.05, this.crossfadeSeconds);
    if (typeof gain.gain.setValueAtTime === "function" && typeof gain.gain.linearRampToValueAtTime === "function") {
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(targetGain, now + fade);
    } else {
      gain.gain.value = targetGain;
    }

    source.connect(gain);
    gain.connect(this.master);
    source.start(now);

    return { trackId, kind: "buffer", source, gain, stopped: false };
  }

  _startSynthLoop(trackId, targetGain) {
    const context = this.context;
    const theme = SYNTH_THEMES[trackId] || SYNTH_THEMES.village;
    const now = context.currentTime;
    const gain = context.createGain();

    const fade = Math.max(0.05, this.crossfadeSeconds);
    const busGain = Math.min(1, targetGain * 1.4);
    if (typeof gain.gain.setValueAtTime === "function" && typeof gain.gain.linearRampToValueAtTime === "function") {
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(busGain, now + fade);
    } else {
      gain.gain.value = busGain;
    }
    gain.connect(this.master);

    let step = 0;
    const triggerNote = (freq, durationSec, amp, waveType) => {
      if (!this.context || this.context.state !== "running") return;
      try {
        const osc = this.context.createOscillator();
        const env = this.context.createGain();
        const t0 = this.context.currentTime;
        osc.type = waveType;
        osc.frequency.setValueAtTime(freq, t0);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime(Math.max(0.001, amp), t0 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);
        osc.connect(env);
        env.connect(gain);
        osc.onended = () => {
          try { osc.disconnect(); } catch {}
          try { env.disconnect(); } catch {}
        };
        osc.start(t0);
        osc.stop(t0 + durationSec + 0.02);
      } catch { /* Ignore synth scheduling errors in restricted environments. */ }
    };

    const tick = () => {
      if (!this.isAudible || this.context?.state !== "running") return;
      const melFreq = theme.melody[step % theme.melody.length];
      const stepSec = theme.stepMs / 1000;
      triggerNote(melFreq, stepSec * 0.92, theme.gain, theme.wave);
      if (step % 2 === 0) {
        const bassFreq = theme.bass[Math.floor(step / 2) % theme.bass.length];
        triggerNote(bassFreq, stepSec * 1.85, theme.gain * 0.72, theme.padWave);
      }
      step++;
    };

    tick();
    const timer = this._setInterval(tick, theme.stepMs);
    return { trackId, kind: "synth", gain, timer, stopped: false };
  }

  _fadeOutAndStop(handle) {
    if (!handle || handle.stopped) return;
    handle.stopped = true;
    this.fadingOut.add(handle);

    if (handle.timer != null) {
      this._clearInterval(handle.timer);
      handle.timer = null;
    }

    const finish = () => {
      this.fadingOut.delete(handle);
      if (handle.fadeTimer != null) {
        this._clearTimeout(handle.fadeTimer);
        handle.fadeTimer = null;
      }
      try { handle.source?.stop?.(); } catch {}
      try { handle.source?.disconnect?.(); } catch {}
      try { handle.gain?.disconnect?.(); } catch {}
    };

    const fade = this.crossfadeSeconds;
    if (fade <= 0 || !this.context) {
      finish();
      return;
    }

    try {
      const now = this.context.currentTime;
      const g = handle.gain?.gain;
      if (g && typeof g.cancelScheduledValues === "function" && typeof g.linearRampToValueAtTime === "function") {
        g.cancelScheduledValues(now);
        const cur = Number.isFinite(g.value) ? Math.max(0.0001, g.value) : 0.2;
        g.setValueAtTime(cur, now);
        g.linearRampToValueAtTime(0.0001, now + fade);
      }
    } catch {}

    handle.fadeTimer = this._setTimeout(finish, Math.ceil(fade * 1000) + 60);
  }

  _stopAllImmediate(fade = false) {
    const handles = [...this.fadingOut];
    if (this.current) {
      handles.push(this.current);
      this.current = null;
    }
    for (const handle of handles) {
      if (fade && !handle.stopped) {
        this._fadeOutAndStop(handle);
      } else {
        handle.stopped = true;
        this.fadingOut.delete(handle);
        if (handle.timer != null) {
          this._clearInterval(handle.timer);
          handle.timer = null;
        }
        if (handle.fadeTimer != null) {
          this._clearTimeout(handle.fadeTimer);
          handle.fadeTimer = null;
        }
        try { handle.source?.stop?.(); } catch {}
        try { handle.source?.disconnect?.(); } catch {}
        try { handle.gain?.disconnect?.(); } catch {}
      }
    }
  }

  dispose() {
    this.transitionEpoch++;
    this._pendingTrackId = null;
    if (this._stateChangeHandler && typeof this.context?.removeEventListener === "function") {
      this.context.removeEventListener("statechange", this._stateChangeHandler);
      this._stateChangeHandler = null;
    }
    this._stopAllImmediate(false);
    this.buffers.clear();
  }
}
