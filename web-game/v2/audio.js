const BrowserAudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
const PREFIX = "aws-warrior:v2:sound-";
export const SAMPLE_FILES = {
  step: { files: ["footstep_grass_000.ogg", "footstep_grass_001.ogg", "footstep_grass_002.ogg"], gain: 0.55, jitter: true },
  swing: { files: ["knife_slice.ogg", "knife_slice_2.ogg"], gain: 0.85, jitter: true },
  axe: { files: ["chop.ogg"], gain: 0.9, jitter: true },
  hammer: { files: ["impact_wood_heavy_000.ogg"], gain: 0.9, jitter: true },
  punch: { files: ["impact_punch_medium_000.ogg"], gain: 0.85, jitter: true },
  hit: { files: ["impact_metal_medium_000.ogg", "impact_punch_heavy_000.ogg"], gain: 0.9, jitter: true },
  hurt: { files: ["impact_soft_heavy_000.ogg"], gain: 0.9 },
  death: { files: ["impact_plate_heavy_000.ogg"], gain: 0.95 },
  dodge: { files: ["cloth_1.ogg", "cloth_2.ogg"], gain: 0.75, jitter: true },
  evade: { files: ["cloth_belt.ogg"], gain: 0.75 },
  equip: { files: ["draw_knife_1.ogg", "metal_click.ogg"], gain: 0.75 },
  block: { files: ["impact_metal_heavy_000.ogg"], gain: 0.9 },
  perfectParry: { files: ["impact_bell_heavy_000.ogg"], gain: 1.0 },
  guardBreak: { files: ["impact_glass_heavy_000.ogg"], gain: 0.95 },
  slam: { files: ["low_frequency_explosion_000.ogg"], gain: 0.95 },
  spike: { files: ["laser_small_000.ogg"], gain: 0.75 },
  portal: { files: ["force_field_000.ogg"], gain: 0.85 },
  chest: { files: ["handle_coins.ogg"], gain: 0.9 },
  quest: { files: ["book_open.ogg"], gain: 0.9 },
  magicLightning: { files: ["laser_large_000.ogg"], gain: 0.9 },
  magicFire: { files: ["cloth_1.ogg", "draw_knife_1.ogg"], gain: 0.9, jitter: true },
  magicFrost: { files: ["impact_glass_light_000.ogg"], gain: 0.85 },
  magicStorm: { files: ["thruster_fire_000.ogg"], gain: 0.9 },
  magicShock: { files: ["glass_004.wav", "force_field_000.ogg"], gain: 0.9 },
  magicBeam: { files: ["laser_large_000.ogg"], gain: 0.95 },
  magicMeteor: { files: ["explosion_crunch_002.ogg", "low_frequency_explosion_000.ogg"], gain: 1.0 },
  magicBarrage: { files: ["knife_slice.ogg", "knife_slice_2.ogg", "draw_knife_1.ogg"], gain: 0.85, jitter: true },
  magicGravity: { files: ["low_frequency_explosion_001.ogg", "force_field_000.ogg"], gain: 0.95 },
  magicDomain: { files: ["force_field_002.ogg", "impact_glass_light_000.ogg"], gain: 0.9 },
  magicTime: { files: ["impact_bell_heavy_000.ogg", "glass_004.wav"], gain: 0.9 },
  magicWave: { files: ["explosion_crunch_000.ogg", "low_frequency_explosion_000.ogg"], gain: 1.0 },
  comboAwaken: { files: ["force_field_002.ogg"], gain: 1.0 },
  ultimateCast: { files: ["explosion_crunch_002.ogg"], gain: 1.0 },
  success: { files: ["confirmation_002.wav"], gain: 0.85 },
  missionPass: { files: ["confirmation_002.wav"], gain: 1.0 },
  failure: { files: ["error_005.wav"], gain: 0.9 },
  expiredAlert: { files: ["error_008.wav"], gain: 0.95 },
  gradingStart: { files: ["maximize_006.wav"], gain: 0.75 },
  uiClick: { files: ["click_003.wav"], gain: 0.65 },
  tabSwitch: { files: ["switch_004.wav"], gain: 0.65 },
  dialogOpen: { files: ["open_001.wav"], gain: 0.65 },
  mpGain: { files: ["glass_004.wav"], gain: 0.85 },
};

const EFFECTS = {
  step: [[700, 0.07, 0, 0.12, "noise", 150]],
  swing: [[3000, 0.16, 0, 0.22, "noise", 450]],
  hit: [[1400, 0.08, 0, 0.3, "noise", 150], [90, 0.1, 0, 0.14, "triangle", 50]],
  hurt: [[180, 0.2, 0, 0.12, "sawtooth", 65]],
  death: [[140, 0.45, 0, 0.2, "triangle", 35], [220, 0.2, 0, 0.12, "noise", 80]],
  quest: [[523, 0.14, 0, 0.16], [659, 0.2, 0.12, 0.16]],
  success: [[523, 0.16, 0, 0.16], [659, 0.16, 0.14, 0.16], [784, 0.3, 0.28, 0.16]],
  missionPass: [[523, 0.14, 0, 0.15], [659, 0.14, 0.12, 0.15], [784, 0.16, 0.24, 0.16], [1046, 0.32, 0.36, 0.18]],
  failure: [[220, 0.18, 0, 0.16, "triangle", 180], [146, 0.26, 0.17, 0.16, "triangle", 110]],
  expiredAlert: [[330, 0.16, 0, 0.16, "sawtooth", 220], [220, 0.28, 0.18, 0.16, "sawtooth", 140]],
  gradingStart: [[440, 0.1, 0, 0.12, "triangle", 660], [660, 0.16, 0.09, 0.12]],
  uiClick: [[980, 0.05, 0, 0.1, "triangle", 720]],
  tabSwitch: [[540, 0.06, 0, 0.1, "sine", 760]],
  dialogOpen: [[420, 0.09, 0, 0.11, "triangle", 680]],
  mpGain: [[784, 0.12, 0, 0.13, "sine", 1175], [1175, 0.2, 0.1, 0.14]],
  axe: [[900, 0.24, 0, 0.2, "noise", 120], [100, 0.15, 0.03, 0.13, "triangle", 45]],
  punch: [[450, 0.09, 0, 0.16, "noise", 100]],
  dodge: [[1900, 0.18, 0, 0.12, "noise", 300]],
  evade: [[880, 0.08, 0, 0.09, "sine", 1320]],
  equip: [[440, 0.06, 0, 0.08, "triangle", 660], [880, 0.08, 0.05, 0.07]],
  yeti: [[80, 0.5, 0, 0.12, "sawtooth", 45], [350, 0.4, 0, 0.12, "noise", 90]],
  slam: [[65, 0.3, 0, 0.2, "triangle", 28], [650, 0.22, 0, 0.17, "noise", 70]],
  cactus: [[1600, 0.09, 0, 0.07, "noise", 700], [1800, 0.09, 0.14, 0.07, "noise", 800]],
  spike: [[1500, 0.13, 0, 0.11, "triangle", 450], [2200, 0.1, 0, 0.09, "noise", 900]],
  bat: [[1800, 0.12, 0, 0.07, "sawtooth", 900], [2200, 0.1, 0.1, 0.06, "sine", 1400]],
  portal: [[220, 0.45, 0, 0.1, "sine", 880], [330, 0.4, 0.12, 0.08, "triangle", 1320]],
  chest: [[392, 0.12, 0, 0.1], [587, 0.15, 0.1, 0.1], [784, 0.25, 0.22, 0.12]],
  revive: [[262, 0.18, 0, 0.1], [392, 0.2, 0.15, 0.1], [523, 0.3, 0.3, 0.1]],
  hammer: [[500, 0.24, 0, 0.16, "noise", 70], [75, 0.2, 0.04, 0.16, "triangle", 35]],
  block: [[1800, 0.16, 0, 0.13, "square", 700], [3200, 0.09, 0, 0.09, "noise", 900]],
  perfectParry: [[1046, 0.16, 0, 0.15, "triangle", 1568], [1568, 0.28, 0.06, 0.14]],
  guardBreak: [[2200, 0.28, 0, 0.16, "noise", 160], [120, 0.3, 0, 0.15, "sawtooth", 40]],
  magicLightning: [[2400, 0.18, 0, 0.15, "noise", 200], [880, 0.2, 0, 0.1, "sawtooth", 180]],
  magicFire: [[1400, 0.16, 0, 0.14, "noise", 320], [520, 0.18, 0.04, 0.1, "triangle", 780]],
  magicFrost: [[2500, 0.5, 0, 0.12, "noise", 700], [1200, 0.4, 0, 0.08, "sine", 1800]],
  magicStorm: [[80, 0.65, 0, 0.18, "noise", 500], [160, 0.5, 0.1, 0.12, "sawtooth", 40]],
  magicShock: [[587, 0.24, 0, 0.13, "sine", 880], [880, 0.34, 0.08, 0.12, "triangle", 1320]],
  magicBeam: [[1600, 0.32, 0, 0.16, "sawtooth", 240], [420, 0.38, 0.03, 0.14, "noise", 95]],
  magicMeteor: [[110, 0.48, 0, 0.2, "triangle", 28], [900, 0.32, 0, 0.16, "noise", 75]],
  magicBarrage: [[2600, 0.12, 0, 0.16, "noise", 520], [660, 0.09, 0.03, 0.09, "triangle", 990]],
  magicGravity: [[75, 0.45, 0, 0.18, "sine", 42], [240, 0.35, 0.05, 0.12, "sawtooth", 110]],
  magicDomain: [[330, 0.42, 0, 0.14, "sine", 660], [1800, 0.35, 0.06, 0.1, "noise", 650]],
  magicTime: [[784, 0.22, 0, 0.14, "sine", 587], [1175, 0.3, 0.08, 0.12, "triangle", 784]],
  magicWave: [[95, 0.55, 0, 0.2, "sawtooth", 32], [1100, 0.4, 0.04, 0.15, "noise", 120]],
  comboAwaken: [[330, 0.22, 0, 0.14, "sine", 660], [660, 0.32, 0.1, 0.16, "triangle", 990]],
  ultimateCast: [[110, 0.5, 0, 0.18, "sawtooth", 45], [523, 0.42, 0.12, 0.16, "triangle", 1046]],
};
const COOLDOWNS = {
  yeti: 0.6, bat: 0.35, cactus: 0.3, spike: 0.12, slam: 0.15,
  equip: 0.08, evade: 0.12, block: 0.1, perfectParry: 0.12, guardBreak: 0.2,
  uiClick: 0.05, tabSwitch: 0.06, dialogOpen: 0.08, gradingStart: 0.3, expiredAlert: 1.0,
  magicBeam: 0.35, magicMeteor: 0.12, magicBarrage: 0.18, magicGravity: 0.30,
  magicDomain: 0.45, magicTime: 0.45, magicWave: 0.50,
};
const MALE_VOICE_PATTERN = /\b(male|man|wanlung|wan\s*lung|aasing|aa\s*sing|danny|kangkang|yunxi|yunjian|yunyang)\b|男|雲龍|云龙|阿成/i;
const FEMALE_VOICE_PATTERN = /\b(female|woman|girl|hiumaan|hiugaai|sin[-\s]?ji|ting[-\s]?ting|mei[-\s]?jia)\b|女|曉曼|曉佳/i;

export function isMaleVoice(voice) {
  const label = `${voice?.name || ""} ${voice?.voiceURI || ""}`;
  return MALE_VOICE_PATTERN.test(label) && !FEMALE_VOICE_PATTERN.test(label);
}

export class SoundEffects {
  constructor({ storage = globalThis.localStorage,
    synthesis = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance,
    createContext = BrowserAudioContext ? () => new BrowserAudioContext() : null,
    fetcher = globalThis.fetch, sfxBase = "./resources/sfx/" } = {}) {
    this.synthesis = synthesis;
    this.Utterance = Utterance;
    this.speechUnlocked = false;
    this.storage = storage;
    this.createContext = createContext;
    this.fetcher = typeof fetcher === "function"
      ? (fetcher === globalThis.fetch ? (url, init) => globalThis.fetch(url, init) : fetcher)
      : null;
    this.sfxBase = sfxBase;
    this.available = typeof createContext === "function";
    this.context = null;
    this.master = null;
    this.resuming = null;
    this.pending = [];
    this.buffers = new Map();
    this.loadingSamples = false;
    this.sampleIndex = new Map();
    this.muted = this.read("muted") === "true";
    this.voiceURI = this.read("voice") || "";
    const savedVolume = this.read("volume");
    const volume = savedVolume === null ? 0.45 : Number(savedVolume);
    this.volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.45;
    this.paused = false;
    this.distance = 0;
    this.lastPlayed = new Map();
  }

  read(key) {
    try { return this.storage?.getItem(PREFIX + key) ?? null; } catch { return null; }
  }

  save(key, value) {
    try { this.storage?.setItem(PREFIX + key, String(value)); } catch { /* Audio works without storage. */ }
  }

  async unlock() {
    this.unlockSpeech();
    if (!this.available || this.muted || this.volume === 0) return false;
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
        this.master.gain.value = this.paused ? 0 : this.volume;
      } catch {
        this.available = false;
        return false;
      }
    }
    try {
      if (this.context.state !== "running" && this.context.state !== "closed") {
        if (!this.resuming) {
          this.resuming = this.context.resume().then(() => {
            const pending = this.pending.splice(0);
            if (this.muted || this.paused || this.volume === 0) return;
            for (const [effect, distance] of pending) this.play(effect, distance);
          }).finally(() => { this.resuming = null; });
        }
        await this.resuming;
      }
      if (this.context.state === "running") {
        if (this.muted || this.paused || this.volume === 0) return false;
        this.preloadSamples();
        return true;
      }
      return false;
    } catch { this.pending = []; return false; }
  }

  async preloadSamples() {
    const fetchFn = this.fetcher;
    if (this.loadingSamples || this._samplesPreloaded ||
        typeof fetchFn !== "function" ||
        typeof this.context?.decodeAudioData !== "function") {
      return;
    }
    this.loadingSamples = true;
    try {
      const uniqueFiles = [...new Set(Object.values(SAMPLE_FILES).flatMap(entry => entry.files))];
      const batchSize = 6;
      for (let i = 0; i < uniqueFiles.length; i += batchSize) {
        const batch = uniqueFiles.slice(i, i + batchSize);
        await Promise.all(batch.map(async file => {
          if (this.buffers.has(file)) return;
          try {
            const response = await fetchFn(`${this.sfxBase}${file}`);
            if (!response?.ok) return;
            const raw = await response.arrayBuffer();
            const decoded = await this.context.decodeAudioData(raw);
            if (decoded) this.buffers.set(file, decoded);
          } catch {
            // Silently fall back to Web Audio synthesis when a file/codec is unavailable.
          }
        }));
      }
    } finally {
      this._samplesPreloaded = this.buffers.size > 0;
      this.loadingSamples = false;
    }
  }

  updateGain() {
    if (this.muted || this.paused || this.volume === 0) this.stopSpeech();
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted || this.paused ? 0 : this.volume, this.context.currentTime, 0.01);
    }
  }

  stopSpeech() {
    try { this.synthesis?.cancel(); } catch { /* Speech must never interrupt combat. */ }
    this.utterance = null;
  }

  unlockSpeech() {
    if (this.speechUnlocked || !this.synthesis || !this.Utterance ||
        this.muted || this.paused || !this.volume ||
        globalThis.__awsWarriorMicCaptureActive || globalThis.__awsWarriorVoiceCastActive) return;
    try {
      const utterance = new this.Utterance(" ");
      utterance.volume = 0;
      utterance.lang = "zh-HK";
      this.synthesis.speak(utterance);
      this.speechUnlocked = true;
    } catch { /* Unsupported speech remains optional. */ }
  }

  speakAttack(name) {
    // Never invoke window.speechSynthesis while live mic capture or Voice Cast is running:
    // on iOS/iPadOS WebKit, AVSpeechSynthesizer steals AVAudioSession and permanently
    // interrupts/mutes active getUserMedia tracks, AudioContexts, and webkitSpeechRecognition
    // (and causes self-triggering mic feedback on desktop).
    if (globalThis.__awsWarriorMicCaptureActive || globalThis.__awsWarriorVoiceCastActive) return false;
    if (!this.synthesis || !this.Utterance || this.muted || this.paused || !this.volume) return false;
    try {
      this.stopSpeech();
      if (this.synthesis.paused) {
        try { this.synthesis.resume?.(); } catch { /* Ignore resume errors. */ }
      }
      const utterance = new this.Utterance(name.replace(/・/g, "，"));
      const cantonese = this.cantoneseVoices();
      const pool = cantonese.length ? cantonese : this.chineseVoices();
      const maleVoice = pool.find(isMaleVoice);
      utterance.voice = cantonese.find(voice => voice.voiceURI === this.voiceURI) ||
        maleVoice || pool.find(voice => voice.localService) || pool[0] || null;
      utterance.lang = utterance.voice?.lang || "zh-HK";
      utterance.volume = this.volume;
      const isEspeak = /espeak/i.test(`${utterance.voice?.name || ""} ${utterance.voice?.voiceURI || ""}`);
      utterance.rate = isEspeak ? 0.95 : 0.92;
      utterance.pitch = isMaleVoice(utterance.voice) ? 0.88 : isEspeak ? 0.85 : 0.65;
      this.utterance = utterance;
      this.synthesis.speak(utterance);
      return true;
    } catch { return false; }
  }

  cantoneseVoices() {
    try {
      return (this.synthesis?.getVoices() || []).filter(voice =>
        /^(zh[-_]HK|yue)(?:[-_]|$)/i.test(voice.lang));
    } catch { return []; }
  }

  chineseVoices() {
    try {
      return (this.synthesis?.getVoices() || []).filter(voice =>
        /^(zh|cmn)(?:[-_]|$)/i.test(voice.lang));
    } catch { return []; }
  }

  selectVoice(uri) {
    if (uri && !this.cantoneseVoices().some(voice => voice.voiceURI === uri)) return false;
    this.stopSpeech();
    this.voiceURI = uri;
    this.save("voice", uri);
    return true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this.pending = [];
    this.save("muted", this.muted);
    this.updateGain();
  }

  setVolume(volume) {
    if (!Number.isFinite(volume)) return;
    this.volume = Math.max(0, Math.min(1, volume));
    this.save("volume", this.volume);
    this.updateGain();
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) this.pending = [];
    this.distance = 0;
    this.updateGain();
  }

  step(distance, running = false) {
    if (!Number.isFinite(distance) || distance < 0.001 || distance > 8) {
      this.distance = 0;
      return;
    }
    this.distance += distance;
    const stride = running ? 3 : 2;
    if (this.distance >= stride) {
      this.distance %= stride;
      this.play("step");
    }
  }

  play(effect, distance = 0) {
    const notes = EFFECTS[effect];
    if (!notes || this.muted || this.paused || this.volume === 0 ||
        !Number.isFinite(distance) || distance < 0 || distance >= 60) return false;
    if (this.context?.state !== "running") {
      if (this.resuming && this.context.state === "suspended" && this.pending.length < 8) {
        this.pending.push([effect, distance]);
        return true;
      }
      return false;
    }
    const now = this.context.currentTime;
    if (now - (this.lastPlayed.get(effect) ?? -Infinity) < (COOLDOWNS[effect] || 0)) return false;
    this.lastPlayed.set(effect, now);
    const attenuation = 1 - distance / 60;
    if (!this.playSample(effect, attenuation)) {
      for (const note of notes) this.voice(note, attenuation);
    }
    return true;
  }

  playSample(effect, attenuation = 1) {
    const entry = SAMPLE_FILES[effect];
    if (!entry || !this.buffers.size || typeof this.context?.createBufferSource !== "function") {
      return false;
    }
    const ready = entry.files.filter(file => this.buffers.has(file));
    if (!ready.length) return false;
    const index = this.sampleIndex.get(effect) ?? 0;
    this.sampleIndex.set(effect, (index + 1) % ready.length);
    const buffer = this.buffers.get(ready[index]);
    if (!buffer) return false;

    const context = this.context;
    const now = context.currentTime;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    if (entry.jitter && source.playbackRate) {
      source.playbackRate.value = 0.94 + Math.random() * 0.12;
    }
    gain.gain.setValueAtTime(entry.gain * attenuation, now);
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(now);
    return true;
  }

  voice([frequency, duration, delay, volume, type = "sine", end = frequency], attenuation = 1) {
    const context = this.context;
    const start = context.currentTime + delay;
    const gain = context.createGain();
    let source, filter;
    if (type === "noise") {
      source = context.createBufferSource();
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      source.buffer = buffer;
      filter = context.createBiquadFilter();
      filter.type = "lowpass";
      source.connect(filter);
      filter.connect(gain);
    } else {
      source = context.createOscillator();
      source.type = type;
      source.connect(gain);
    }
    const pitch = filter ? filter.frequency : source.frequency;
    pitch.setValueAtTime(frequency, start);
    pitch.exponentialRampToValueAtTime(end, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume * attenuation, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    gain.connect(this.master);
    source.onended = () => {
      source.disconnect();
      filter?.disconnect();
      gain.disconnect();
    };
    source.start(start);
    source.stop(start + duration);
  }
}
