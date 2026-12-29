import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHARACTER_SETUP_STORAGE_KEY,
  HERO_COLOR_PRESETS,
  colorPresetById,
  normalizeCharacterName,
  loadCharacterProfile,
  saveCharacterProfile,
  applyHeroColorTint,
  createCharacterSetupModal,
} from '../v2/character-setup.js';
import { MultiplayerClient, MP_NAME_KEY, validateDisplayNameInput } from '../v2/multiplayer-client.js';

function makeColor(r, g, b) {
  return {
    r,
    g,
    b,
    clone() { return makeColor(this.r, this.g, this.b); },
    copy(other) { this.r = other.r; this.g = other.g; this.b = other.b; return this; },
    setRGB(nr, ng, nb) { this.r = nr; this.g = ng; this.b = nb; return this; },
    multiply(other) { this.r *= other.r; this.g *= other.g; this.b *= other.b; return this; },
  };
}

function makeMaterial(r, g, b) {
  const mat = {
    color: makeColor(r, g, b),
    userData: {},
    cloneCount: 0,
    clone() {
      mat.cloneCount++;
      return {
        color: this.color.clone(),
        userData: { ...this.userData },
        clone() { return makeMaterial(this.color.r, this.color.g, this.color.b); },
      };
    },
  };
  return mat;
}

test('colorPresetById and normalizeCharacterName validate presets and names', () => {
  assert.equal(HERO_COLOR_PRESETS.length, 8);
  assert.equal(colorPresetById('gold').hex, '#ffd27d');
  assert.equal(colorPresetById('unknown').id, 'original');
  assert.equal(colorPresetById(null).hex, null);

  assert.equal(normalizeCharacterName('  AWS   Hero  '), 'AWS Hero');
  assert.equal(normalizeCharacterName('A'), '');
  assert.equal(normalizeCharacterName('123456789012345678901'), '');
  assert.equal(normalizeCharacterName('12345678901234567890'), '12345678901234567890');
  assert.equal(normalizeCharacterName(null), '');
});

test('loadCharacterProfile and saveCharacterProfile handle missing, corrupt, and valid storage', () => {
  const store = new Map();
  const storage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, val),
  };

  assert.equal(loadCharacterProfile(storage), null);
  store.set(CHARACTER_SETUP_STORAGE_KEY, '{bad json');
  assert.equal(loadCharacterProfile(storage), null);

  const saved = saveCharacterProfile({ name: '  Cloud  Kid ', heroId: 'fox', colorId: 'ice' }, storage);
  assert.deepEqual(saved, { name: 'Cloud Kid', heroId: 'fox', colorId: 'ice' });
  assert.deepEqual(loadCharacterProfile(storage), saved);

  // Storage throwing errors fails safely
  const broken = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
  };
  assert.equal(loadCharacterProfile(broken), null);
  assert.deepEqual(saveCharacterProfile({ name: 'Ok', heroId: 'daodun', colorId: 'bogus' }, broken), {
    name: 'Ok',
    heroId: 'daodun',
    colorId: 'original',
  });
});

test('applyHeroColorTint clones once, avoids stacking across swaps, handles arrays, and restores original', () => {
  const sharedSingle = makeMaterial(1, 0.5, 0.5);
  const sharedArrA = makeMaterial(0.8, 0.8, 0.8);
  const sharedArrB = makeMaterial(1, 1, 1);
  const mesh1 = { isMesh: true, material: sharedSingle };
  const mesh2 = { isMesh: true, material: [sharedArrA, sharedArrB] };
  const root = {
    traverse(cb) { cb(mesh1); cb(mesh2); },
  };

  // Safe on null/non-Object3D
  assert.doesNotThrow(() => applyHeroColorTint(null, '#ffd27d'));
  assert.doesNotThrow(() => applyHeroColorTint({}, '#ffd27d'));

  // Apply tint #ff8000 (1, ~0.502, 0)
  applyHeroColorTint(root, '#ff8000');
  assert.equal(sharedSingle.cloneCount, 1);
  assert.equal(sharedArrA.cloneCount, 1);
  assert.equal(sharedArrB.cloneCount, 1);
  // Original shared materials remain untouched
  assert.equal(sharedSingle.color.r, 1);
  assert.equal(sharedSingle.color.g, 0.5);
  assert.equal(sharedSingle.color.b, 0.5);

  // Apply another tint — must NOT re-clone or stack previous multiply
  applyHeroColorTint(root, '#00ffff');
  assert.equal(sharedSingle.cloneCount, 1);
  assert.equal(mesh1.material.color.r, 0);
  assert.equal(mesh1.material.color.g, 0.5);
  assert.equal(mesh1.material.color.b, 0.5);

  // Restore to original (null)
  applyHeroColorTint(root, null);
  assert.equal(mesh1.material.color.r, 1);
  assert.equal(mesh1.material.color.g, 0.5);
  assert.equal(mesh1.material.color.b, 0.5);
  assert.equal(mesh2.material[0].color.r, 0.8);
  assert.equal(mesh2.material[1].color.r, 1);
});

test('createCharacterSetupModal is a safe no-op without document', () => {
  const prevDoc = globalThis.document;
  try {
    delete globalThis.document;
    const modal = createCharacterSetupModal({ heroes: { daodun: { id: 'daodun', label: 'Hero' } } });
    assert.equal(modal.isOpen(), false);
    assert.doesNotThrow(() => modal.open({ profile: { name: 'Test' }, editing: true }));
    assert.doesNotThrow(() => modal.close());
    assert.doesNotThrow(() => modal.dispose());
  } finally {
    if (prevDoc !== undefined) globalThis.document = prevDoc;
  }
});

test('createCharacterSetupModal degrades gracefully without WebGL while keeping hero/color selection working', () => {
  const listeners = new Map();
  const makeEl = tag => {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      dataset: {},
      style: {},
      children: [],
      open: false,
      attrs: new Map(),
      classList: {
        set: new Set(),
        toggle(cls, flag) { flag ? this.set.add(cls) : this.set.delete(cls); },
        remove(cls) { this.set.delete(cls); },
      },
      setAttribute(k, v) { this.attrs.set(k, v); },
      removeAttribute(k) { this.attrs.delete(k); },
      hasAttribute(k) { return this.attrs.has(k); },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(type, fn) {
        const list = listeners.get(el) || {};
        list[type] = fn;
        listeners.set(el, list);
      },
      remove() {},
    };
    return el;
  };
  const body = makeEl('body');
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  try {
    globalThis.document = { createElement: makeEl, body };
    delete globalThis.requestAnimationFrame;
    const previews = [];
    const modal = createCharacterSetupModal({
      heroes: {
        daodun: { id: 'daodun', label: 'Hero A' },
        fox: { id: 'fox', label: 'Hero B' },
      },
    });
    modal.open({ profile: { name: 'Alex', heroId: 'daodun', colorId: 'original' }, onPreview: p => previews.push(p) });
    assert.equal(modal.isOpen(), true);
    const dialog = body.children[0];
    const form = dialog.children[0];
    const heroGrid = form.children.find(c => c.className === 'character-setup-heroes');
    const colorGrid = form.children.find(c => c.className === 'character-setup-colors');
    const previewWrap = form.children.find(c => c.className === 'character-setup-preview');
    assert.ok(previewWrap);
    assert.ok(previewWrap.children.some(c => c.className === 'character-setup-preview-canvas'));

    listeners.get(heroGrid.children[1]).click();
    listeners.get(colorGrid.children[1]).click();
    assert.equal(previews.length, 2);
    assert.deepEqual(previews[1], { heroId: 'fox', colorId: 'gold', colorHex: '#ffd27d' });

    assert.doesNotThrow(() => modal.close());
    assert.doesNotThrow(() => modal.dispose());
  } finally {
    if (prevDoc !== undefined) globalThis.document = prevDoc;
    else delete globalThis.document;
    if (prevRaf !== undefined) globalThis.requestAnimationFrame = prevRaf;
  }
});

test('MultiplayerClient.setDisplayName persists sanitized name to MP_NAME_KEY storage', () => {
  const map = new Map();
  const store = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
  const client = new MultiplayerClient({
    baseUrl: 'https://example.invalid/Prod/',
    enabled: true,
    storage: store,
  });
  const saved = client.setDisplayName('  Neo Hero  ');
  assert.equal(saved, 'Neo Hero');
  assert.equal(client.displayName, 'Neo Hero');
  assert.equal(client.getDisplayName(), 'Neo Hero');
  assert.equal(store.getItem(MP_NAME_KEY), 'Neo Hero');

  client.setDisplayName('');
  assert.equal(client.displayName, '');
  assert.equal(store.getItem(MP_NAME_KEY), null);
});

test('createCharacterSetupModal rejects invalid display names via validateName instead of wiping to empty', () => {
  const listeners = new Map();
  const makeEl = tag => {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      children: [],
      dataset: {},
      style: {},
      attrs: {},
      value: '',
      focused: false,
      classList: {
        _set: new Set(),
        toggle(c, on) { if (on) this._set.add(c); else this._set.delete(c); },
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
      },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(type, fn) {
        const bag = listeners.get(this) || {};
        bag[type] = fn;
        listeners.set(this, bag);
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return k in this.attrs; },
      focus() { this.focused = true; },
      remove() {},
    };
    return el;
  };
  const body = makeEl('body');
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  try {
    globalThis.document = { createElement: makeEl, body };
    delete globalThis.requestAnimationFrame;
    const confirmed = [];
    const modal = createCharacterSetupModal({
      heroes: { daodun: { id: 'daodun', label: 'Hero A' } },
      validateName: raw => validateDisplayNameInput(raw),
      onConfirm: p => confirmed.push(p),
    });
    modal.open({ profile: { name: 'Cyrus', heroId: 'daodun', colorId: 'original' }, editing: true });
    const dialog = body.children[0];
    const form = dialog.children[0];
    const nameLabel = form.children.find(c => c.tagName === 'LABEL');
    const nameInput = nameLabel.children.find(c => c.tagName === 'INPUT');
    const nameHint = nameLabel.children.find(c => c.tagName === 'SMALL');

    // Invalid symbol name must keep modal open and NOT confirm empty name
    nameInput.value = 'Bad@Name!';
    listeners.get(form).submit({ preventDefault() {} });
    assert.equal(confirmed.length, 0);
    assert.equal(modal.isOpen(), true);
    assert.equal(nameHint.classList.contains('is-invalid'), true);
    assert.equal(nameInput.focused, true);

    // Valid new name closes modal and passes normalized name
    nameInput.value = 'Cloud Knight';
    listeners.get(form).submit({ preventDefault() {} });
    assert.equal(confirmed.length, 1);
    assert.equal(confirmed[0].name, 'Cloud Knight');
    assert.equal(modal.isOpen(), false);
    modal.dispose();
  } finally {
    if (prevDoc !== undefined) globalThis.document = prevDoc;
    else delete globalThis.document;
    if (prevRaf !== undefined) globalThis.requestAnimationFrame = prevRaf;
  }
});
