import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { WEAPONS } from '../v2/adventure.js';
import { SHIELDS, ShieldGuard } from '../v2/shields.js';
import { findMeleeTargets } from '../v2/combat.js';
import { equipmentIcon, nextWeapon } from '../v2/equipment-ui.js';
import { SPELLS, spellDamage } from '../v2/magic.js';

test('combat manual lists live weapon stats, all spell powers and shields, and pauses safely', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const node = () => ({
    children: [], open: false, scrollTop: 99,
    appendChild(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    showModal() { this.open = true; },
  });
  const elements = Object.fromEntries(['manual-mode', 'manual-strength', 'manual-weapons',
    'manual-spells', 'manual-shields', 'combat-manual', 'manual-content'].map(id => [id, node()]));
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    WEAPONS, SPELLS, spellDamage, SHIELDS,
    document: { getElementById: id => elements[id], createElement: node },
  });
  const keys = { forward: true, space: true };
  let power = 50, released = false;
  const game = {
    magicTesting: true, guard: { release() { released = true; } },
    player: { GetComponent: name => name === 'HealthComponent' ? { _params: { strength: power } } : { _keys: keys } },
  };
  Game.prototype.showCombatManual.call(game);
  const values = id => elements[id].children.map(row => row.children.map(cell => cell.textContent));
  const weapons = values('manual-weapons');
  assert.equal(weapons.length, 15);
  Object.entries(WEAPONS).forEach(([name, weapon], index) => {
    assert.deepEqual(weapons[index], [weapon.label,
      Math.round(power * (name === 'Unarmed' ? 1 : weapon.damage)),
      `${name === 'Unarmed' ? 1 : weapon.damage}x`, `${weapon.speed}x`, weapon.reach || 5, weapon.style]);
  });
  const spells = values('manual-spells');
  assert.equal(spells.length, 5);
  Object.values(SPELLS).forEach((spell, index) => {
    assert.equal(spells[index][0], `${spell.label} (${spell.service})`);
    assert.equal(spells[index][1], spell.damage);
    assert.equal(spells[index][2], spell.range);
    assert.equal(spells[index][3], `${spell.cost} MP / ${spell.cooldown}s`);
    assert.ok(spells[index][4].length > 20);
    assert.equal(spells[index][5], spell.bestFor);
  });
  Object.values(SHIELDS).forEach(label => assert.ok(elements['manual-shields'].textContent.includes(label)));
  assert.match(elements['manual-mode'].textContent, /fixed MP cost, reserved on the server/);
  assert.doesNotMatch(elements['manual-mode'].textContent, /free|unlimited/i);
  assert.ok(released && !keys.forward && !keys.space && elements['combat-manual'].open);
  assert.equal(elements['manual-content'].scrollTop, 0);
  game.magicTesting = false; power = 80;
  Game.prototype.showCombatManual.call(game);
  assert.equal(values('manual-weapons').length, 15);
  assert.equal(values('manual-weapons')[0][1], 96);
  assert.equal(values('manual-spells')[0][1], 384);
  assert.match(elements['manual-mode'].textContent, /fixed MP cost/);
  assert.match(main, /if \(this.readingService \|\| document.getElementById\("combat-manual"\).open\)/);
  assert.match(html, /id="manual-button"[^>]+aria-haspopup="dialog"/);
  assert.match(html, /id="combat-manual"[^>]+aria-labelledby="manual-title"/);
  assert.match(html, /id="manual-combos"[\s\S]*?Fargate Blade Barrage[\s\S]*?Bedrock Titan Meteor/);
  assert.match(html, /id="manual-ultimates"[\s\S]*?Global Deployment[\s\S]*?Hyperscale Rumbling/);
  const manualSlice = html.slice(html.indexOf('id="combat-manual"'), html.indexOf('</dialog>', html.indexOf('id="combat-manual"')));
  assert.doesNotMatch(manualSlice, /data-aws-service=/, 'AWS Theme cells in Combat Guide must not be clickable service links');
  assert.doesNotMatch(manualSlice, /manual-service-link/, 'Combat Guide must use static manual-service-badge spans, not clickable buttons');
  assert.doesNotMatch(html, /id="attack-voice-preview"/);
});

test('all existing melee models and five shields are selectable, without adding bows or arrows', () => {
  assert.equal(Object.keys(WEAPONS).length, 15);
  assert.equal(Object.keys(SHIELDS).length, 5);
  for (const [name, weapon] of Object.entries(WEAPONS)) {
    assert.ok(weapon.damage > 0 && weapon.speed > 0);
    assert.ok((weapon.reach || 5) > 4);
    assert.doesNotMatch(name, /Bow|Arrow/);
    if (name !== 'Unarmed') {
      assert.ok(existsSync(new URL('../resources/weapons/FBX/' + name + '.fbx', import.meta.url)), name);
    }
  }
  for (const name of Object.keys(SHIELDS)) {
    assert.ok(existsSync(new URL('../resources/weapons/FBX/' + name + '.fbx', import.meta.url)), name);
  }
  assert.ok(WEAPONS.Dagger.speed > WEAPONS.Sword.speed);
  assert.ok(WEAPONS.Hammer_Double.damage > WEAPONS.Axe.damage);
  assert.ok(WEAPONS.Spear.reach > WEAPONS.Claymore.reach);
});

function guard() {
  const result = new ShieldGuard();
  result.equipped = result.held = true;
  return result;
}

test('new players equip a round shield after their inventory is populated', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const spawn = main.match(/  spawnPlayer\(\) \{[\s\S]*?(?=\n  spawnGuides)/)[0];
  assert.ok(spawn.indexOf('this.selectShield("Shield_Round")') > spawn.indexOf('topic: "inventory.add"'));
  const messages = [], buttons = Object.keys(SHIELDS).map(name => ({
    dataset: { shield: name }, setAttribute(key, value) { this[key] = value; },
  }));
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    SHIELDS, document: { querySelectorAll() { return buttons; } },
  });
  const game = {
    guard: { release() {} },
    player: { Broadcast(message) { messages.push(message); } },
    sound: { play() {} },
    saveCheckpoint() {},
  };
  assert.equal(Game.prototype.selectShield.call(game, 'Shield_Round'), true);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)), [{ topic: 'inventory.shield', value: 'Shield_Round' }]);
  assert.equal(buttons[0]['aria-pressed'], 'true');
  assert.ok(buttons.slice(1).every(button => button['aria-pressed'] === 'false'));
});

test('equipment has accessible icon bars instead of dropdown menus', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /weapon-select|shield-select|equipment-panel/);
  assert.match(html, /id="weapon-bar"[^>]+role="group" aria-label="Equip a weapon"/);
  assert.match(html, /id="shield-bar"[^>]+role="group" aria-label="Equip a shield"/);
  for (const name of [...Object.keys(WEAPONS), ...Object.keys(SHIELDS), 'None']) {
    const icon = equipmentIcon(name);
    assert.match(icon, /<svg[^>]+aria-hidden="true"/);
    assert.match(icon, /<(?:path|circle)/);
    assert.doesNotMatch(icon, /undefined|NaN|script|https?:/);
  }
});

test('equipment panel omits repeated controls and only shows active guard and dodge status', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  const hud = html.match(/<div class="v2-ui player-hud">[\s\S]*?(?=<footer)/)[0];
  assert.doesNotMatch(hud, /Hold R|Q:|Walk to|Click \/ scroll|equipped at start|cloud-art-title/);
  assert.doesNotMatch(html, /block-button/);
  assert.doesNotMatch(html, /id="(?:weapon-summary|magic-summary|magic-tactics|magic-help|magic-feedback)"/);
  assert.match(html, /<kbd>L<\/kbd>\s*(?:<span[^>]*>)?Block/);
  assert.match(html, /<kbd>U<\/kbd>\s*(?:<span[^>]*>)?Dodge/);
  assert.doesNotMatch(html, /Walk into gates to travel/);
  const css = readFileSync(new URL('../v2/style.css', import.meta.url), 'utf8');
  assert.match(css, /#cloud-art-title\s*\{[\s\S]*?top:\s*74px;[\s\S]*?left:\s*50%;[\s\S]*?transform:\s*translateX\(-50%\);[\s\S]*?width:\s*fit-content;/);
  assert.match(css, /body\.has-mission-banner #cloud-art-title[\s\S]*?var\(--mission-banner-bottom/);
  assert.match(css, /body\.has-mission-banner #mp-toasts[\s\S]*?var\(--mission-banner-bottom/);
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /block-button|blockButton/);
  const source = main.match(/    document.getElementById\("shield-state"\).textContent[\s\S]*?(?=\n    const boss =)/)[0];
  const elements = { 'shield-state': {}, 'dodge-state': {} };
  const update = runInNewContext('(function () {' + source + '\n})', {
    document: { getElementById: id => elements[id] },
  });
  const game = { guard: { active: false, broken: 0 }, dodge: { active: false, cooldown: 0 } };
  update.call(game);
  assert.equal(elements['shield-state'].hidden, true);
  assert.equal(elements['dodge-state'].hidden, true);
  game.guard.active = game.dodge.active = true;
  update.call(game);
  assert.equal(elements['shield-state'].textContent, 'Blocking');
  assert.equal(elements['shield-state'].hidden, false);
  assert.equal(elements['dodge-state'].hidden, false);
  game.guard.active = game.dodge.active = false;
  game.guard.broken = 1.5; game.dodge.cooldown = 0.8;
  update.call(game);
  assert.equal(elements['shield-state'].textContent, 'Guard broken: 1.5s');
  assert.equal(elements['dodge-state'].textContent, 'Dodge: 0.8s');
});

test('magic messages stay in the manual and cast tooltip instead of covering gameplay', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const elements = { 'magic-cast': {}, 'manual-cast-status': {} };
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    document: { getElementById: id => elements[id] },
  });
  Game.prototype.magicStatus.call({}, 'Need 3 reading badges.');
  assert.equal(elements['magic-cast'].title, 'Need 3 reading badges.');
  assert.equal(elements['manual-cast-status'].textContent, 'Need 3 reading badges.');
});

test('weapon cycling goes in both directions and wraps at either end', () => {
  const names = Object.keys(WEAPONS);
  assert.equal(nextWeapon(names, 'Sword', 1), 'Axe');
  assert.equal(nextWeapon(names, 'Axe', -1), 'Sword');
  assert.equal(nextWeapon(names, 'Scythe', 1), 'Sword');
  assert.equal(nextWeapon(names, 'Sword', -1), 'Scythe');
});

test('wheel zooms, Shift cycles weapons with throttling, and UI or modal scrolling is untouched', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  let time = 0, modal = false, alive = true, prevented = 0, accept = true, selections = 0;
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    WEAPONS, nextWeapon, performance: { now: () => time },
    document: { querySelector: () => modal },
    THREE: { MathUtils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) } },
  });
  const game = {
    ready: true, cameraDistance: 29, weapon: 'Sword',
    player: { GetComponent: () => ({ IsAlive: () => alive }) },
    selectWeapon(name) { selections++; if (accept) this.weapon = name; return accept; },
  };
  const scroll = (extra = {}) => Game.prototype.scrollEquipment.call(game, {
    deltaY: 100, target: { closest: () => false }, preventDefault() { prevented++; }, ...extra,
  });
  scroll({ shiftKey: true });
  assert.equal(game.weapon, 'Axe');
  scroll({ shiftKey: true });
  assert.equal(selections, 1);
  time = 200;
  scroll({ shiftKey: true, deltaY: -100 });
  assert.equal(game.weapon, 'Sword');
  scroll();
  assert.equal(game.cameraDistance, 31);
  scroll({ deltaY: -10000 });
  assert.equal(game.cameraDistance, 18);
  scroll({ deltaY: 10000 });
  assert.equal(game.cameraDistance, 46);
  assert.equal(game.weapon, 'Sword');
  assert.equal(selections, 2);
  time = 400;
  const count = prevented;
  scroll({ target: { closest: () => true } });
  modal = true; scroll(); modal = false;
  alive = false; scroll(); alive = true;
  game.traveling = true; scroll(); game.traveling = false;
  game.progressChanging = true; scroll(); game.progressChanging = false;
  game.ready = false; scroll(); game.ready = true;
  scroll({ deltaY: 0 });
  assert.equal(prevented, count);
  assert.equal(selections, 2);
  accept = false; scroll({ shiftKey: true });
  assert.equal(game.weapon, 'Sword');
  assert.equal(game.lastWeaponScroll, 200);
  accept = true; scroll({ shiftKey: true });
  assert.equal(game.weapon, 'Axe');

  // Line-mode (DOM_DELTA_LINE=1, e.g. Firefox/VMware), page-mode (DOM_DELTA_PAGE=2), and pinch zoom (ctrlKey)
  game.cameraDistance = 29;
  scroll({ deltaY: 3, deltaMode: 1 });
  assert.ok(Math.abs(game.cameraDistance - 30.92) < 1e-6, `Expected line-mode delta 3 to zoom ~1.92 units, got ${game.cameraDistance}`);
  scroll({ deltaY: 1, deltaMode: 2 });
  assert.ok(Math.abs(game.cameraDistance - 33.32) < 1e-6, `Expected page-mode delta 1 to zoom 2.4 units, got ${game.cameraDistance}`);
  scroll({ deltaY: 5, deltaMode: 0, ctrlKey: true });
  assert.ok(Math.abs(game.cameraDistance - 33.72) < 1e-6, `Expected pinch-zoom delta 5*4*0.02 = 0.4 units, got ${game.cameraDistance}`);

  // Verify scrollEquipment excludes only scrollable panels/dialogs (not all .v2-ui HUD chrome)
  const scrollFnSrc = main.match(/  scrollEquipment\(event\) \{[\s\S]*?\n  \}/)[0];
  assert.doesNotMatch(scrollFnSrc, /closest\("\.v2-ui/);
  assert.match(scrollFnSrc, /\.quest-card, \.magic-preset-bar/);
});

const forward = { x: 0, z: 1 };
test('shields block frontal damage but leave the sides, back and unknown sources exposed', () => {
  const shield = guard();
  assert.equal(shield.block(12, { x: 0, z: 1 }, forward).damage, 0);
  assert.equal(shield.block(12, { x: 0.3, z: 1 }, forward).blocked, true);
  assert.equal(shield.block(12, { x: 0, z: -1 }, forward).damage, 12);
  assert.equal(shield.block(12, { x: 1, z: 0 }, forward).damage, 12);
  assert.equal(shield.block(12, null, forward).damage, 12);
  assert.equal(shield.block(12, { x: 0, z: 0 }, forward).damage, 12);
});

test('an unequipped, released or broken shield cannot provide invisible protection', () => {
  const shield = guard();
  shield.equipped = false;
  assert.equal(shield.block(12, forward, forward).blocked, false);
  shield.equipped = true;
  shield.release();
  assert.equal(shield.active, false);
  assert.equal(shield.block(12, forward, forward).damage, 12);
  shield.held = true;
  shield.broken = 1;
  assert.equal(shield.active, false);
});

test('heavy frontal blows break the guard, deal reduced damage and require a fresh block after recovery', () => {
  const shield = guard();
  assert.deepEqual(shield.block(22, forward, forward, true), { damage: 11, blocked: true, broken: true });
  assert.equal(shield.held, false);
  assert.equal(shield.active, false);
  assert.equal(shield.block(6, forward, forward).damage, 6);
  shield.update(1);
  assert.equal(shield.active, false);
  shield.update(1);
  assert.equal(shield.broken, 0);
  assert.equal(shield.active, false);
  shield.held = true;
  assert.equal(shield.active, true);
  assert.equal(shield.block(6, forward, forward).damage, 0);
});

test('weapon reach expands the broadphase and does not change standard sword range', () => {
  let size;
  const attacker = { _position: { x: 0, z: 0 } };
  const near = { entity: { _position: { x: 4.4, z: 0 } } };
  const far = { entity: { _position: { x: 8, z: 0 } } };
  const grid = { FindNear(position, dimensions) { size = dimensions; return [near, far]; } };
  assert.deepEqual(findMeleeTargets(grid, attacker), [near]);
  assert.deepEqual(findMeleeTargets(grid, attacker, WEAPONS.Spear.reach), [near, far]);
  assert.deepEqual(size, [17, 17]);
  assert.deepEqual(findMeleeTargets(grid, attacker, WEAPONS.Dagger.reach), [near]);
});

test('L key release clears blocking even when focus has moved into an input', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const source = main.match(/class BasicCharacterControllerInput[\s\S]*?(?=\nclass SpatialGridController)/)[0];
  const Input = runInNewContext(source + '\nBasicCharacterControllerInput;', {
    player_input: { BasicCharacterControllerInput: class { _onKeyUp() {} } },
  });
  const input = new Input(), shield = guard();
  input._params = { game: { guard: shield } };
  input._onKeyUp({ code: 'KeyL', target: { closest() { return true; } } });
  assert.equal(shield.active, false);
});

test('timed perfect parry negates heavy blows, reflects ranged spikes and staggers melee attackers', () => {
  const shield = new ShieldGuard();
  shield.equipped = true;
  shield.press();
  assert.equal(shield.parryWindow, 0.25);
  assert.deepEqual(shield.block(30, forward, forward, true), {
    damage: 0, blocked: true, broken: false, parried: true,
  });
  assert.equal(shield.broken, 0);
  assert.equal(shield.active, true);
  assert.deepEqual(shield.block(30, forward, forward, true), {
    damage: 15, blocked: true, broken: true,
  });
  shield.update(2);
  shield.press();
  shield.update(0.3);
  assert.equal(shield.parryWindow, 0);

  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Health = runInNewContext(main.match(/class HealthComponent[\s\S]*?(?=\nclass EquipWeapon)/)[0] +
    '\nHealthComponent;', {
    health_component: { HealthComponent: class { _OnDamage(msg) { this._health -= msg.value; } } },
    THREE: {
      Vector3: class {
        constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
        clone() { return new this.constructor(this.x, this.y, this.z); }
        add() { return this; }
        applyQuaternion() { return this; }
      },
    },
    document: { getElementById: () => ({}) },
  });
  const feedback = [], reflected = [];
  const guardState = new ShieldGuard();
  guardState.equipped = true;
  const game = {
    progressChanging: false,
    dodge: { active: false },
    guard: guardState,
    feedback: { show: (_, text) => feedback.push(text), flash() {} },
    sound: { play() {} },
  };
  const playerHealth = new Health();
  playerHealth._health = 100; playerHealth._maxHealth = 100;
  playerHealth._params = { updateUI: true, game };
  playerHealth._parent = { _position: { x: 0, z: 0, clone() { return { add: () => ({}) }; } }, _rotation: {} };
  playerHealth.IsAlive = () => playerHealth._health > 0;
  const npc = { magicSlow: 0, parried: 0, _target: {} };
  const attacker = {
    _position: { x: 0, z: 4 },
    GetComponent: name => name === 'NPCController' ? npc : { IsAlive: () => true },
    Broadcast: msg => reflected.push(msg),
  };
  guardState.press();
  playerHealth._OnDamage({ value: 12, direction: { x: 0, z: 1 }, attacker });
  assert.equal(playerHealth._health, 100);
  assert.equal(feedback.at(-1), 'PERFECT PARRY');
  assert.equal(reflected.length, 1);
  assert.equal(reflected[0].value, 24);

  guardState.release();
  guardState.press();
  playerHealth._OnDamage({ value: 30, attacker });
  assert.equal(playerHealth._health, 100);
  assert.equal(npc.parried, 2.5);
  assert.equal(npc.magicSlow, 2);

  const enemyHealth = new Health();
  enemyHealth._health = 100; enemyHealth._maxHealth = 100;
  enemyHealth._params = { updateUI: false, game };
  enemyHealth._parent = { _position: { x: 0, z: 4, clone() { return { add: () => ({}) }; } } };
  enemyHealth.IsAlive = () => enemyHealth._health > 0;
  enemyHealth.GetComponent = () => npc;
  enemyHealth._OnDamage({ value: 40 });
  assert.equal(enemyHealth._health, 50, 'staggered enemy takes +25% bonus damage');
});

test('keyboard shortcuts 3-7 toggle cloud arts, C/V cycle gear, and control bar chips trigger actions', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const spellButtons = Object.keys(SPELLS).map(id => ({
    dataset: { spell: id },
    setAttribute(name, value) { this[name] = value; },
  }));
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    WEAPONS, SHIELDS, SPELLS, nextWeapon,
    document: { querySelectorAll: () => spellButtons },
  });
  const Input = runInNewContext(
    main.match(/class BasicCharacterControllerInput[\s\S]*?(?=\nclass SpatialGridController)/)[0] +
    '\nBasicCharacterControllerInput;',
    { player_input: { BasicCharacterControllerInput: class { _onKeyDown() {} } } }
  );

  const keys = { space: false };
  const game = {
    ready: true,
    progressChanging: false,
    traveling: false,
    weapon: 'Sword',
    shield: 'Shield_Round',
    spell: 'lightning',
    selectedSpells: null,
    guard: { active: false },
    dodge: { active: false },
    voiceWallet: { busy: false, checking: 0, pending: null },
    player: {
      GetComponent: name => name === 'HealthComponent' ? { IsAlive: () => true } : { _keys: keys },
    },
    selectWeapon(name) { this.weapon = name; return true; },
    selectShield(name) { this.shield = name; return true; },
    cycleWeapon: Game.prototype.cycleWeapon,
    cycleShield: Game.prototype.cycleShield,
    toggleSpell: Game.prototype.toggleSpell,
    triggerControlAction: Game.prototype.triggerControlAction,
    updateMagicUI() {},
    saveCheckpoint() {},
    castMagic: () => true,
    tryDodge: () => true,
    talkToGuide() { this.talked = true; },
    openNearbyChest: () => true,
    useGate: () => true,
  };

  const input = new Input();
  input._params = { game };
  const press = (code, extra = {}) => input._onKeyDown({
    code, repeat: false, target: { closest: () => null }, preventDefault() {}, ...extra,
  });

  press('Digit5');
  assert.deepEqual([...game.selectedSpells], ['lightning', 'frost']);
  assert.equal(spellButtons.find(b => b.dataset.spell === 'frost')['aria-pressed'], 'true');
  press('Digit3');
  assert.deepEqual([...game.selectedSpells], ['frost']);
  assert.equal(game.spell, 'frost');

  press('KeyO');
  assert.equal(game.weapon, 'Axe');
  press('KeyO', { shiftKey: true });
  assert.equal(game.weapon, 'Sword');

  press('KeyP');
  assert.equal(game.shield, 'Shield_Round_2');
  press('KeyP', { shiftKey: true });
  assert.equal(game.shield, 'Shield_Round');

  assert.equal(game.triggerControlAction('attack'), true);
  assert.equal(keys.space, true);
  assert.equal(game.triggerControlAction('magic'), true);
  assert.equal(game.triggerControlAction('dodge'), true);
  assert.equal(game.triggerControlAction('task'), true);
  assert.equal(game.talked, true);
  assert.equal(game.triggerControlAction('gate'), true);
  assert.equal(game.triggerControlAction('weapon'), true);
  assert.equal(game.weapon, 'Axe');
});

test('HP HUD is labeled HP and returning to village recovers HP and revives player', () => {
  const html = readFileSync(new URL('../game-v2.html', import.meta.url), 'utf8');
  assert.match(html, /<div class="health-heading"><strong[^>]*>HP<\/strong><span id="health-value">100 \/ 100<\/span><\/div>/);
  assert.doesNotMatch(html, /<div class="health-heading"><strong>Warrior<\/strong>/);

  let healthText = '', barWidth = '', homeBtnText = '', reviveClass = true, stopped = false, played = false;
  const doc = {
    getElementById(id) {
      if (id === 'health-value') return { set textContent(v) { healthText = v; } };
      if (id === 'health-bar') return { style: { set width(v) { barWidth = v; } } };
      if (id === 'home-button') return {
        set textContent(v) { homeBtnText = v; },
        classList: { remove() { reviveClass = false; } },
      };
      return null;
    },
  };

  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    PLAYER_SPAWN: [0, 0],
    MAPS: { village: { spawn: [0, 0] } },
    document: doc,
  });

  const healthComponent = {
    _health: 0,
    _maxHealth: 100,
    IsAlive() { return this._health > 0; },
    _UpdateUI() {
      healthText = `${this._health} / ${this._maxHealth}`;
      barWidth = '100%';
    },
  };
  const controller = {
    frostSlow: 1.5,
    _target: { position: { set() {} }, rotation: { y: 0 } },
    _velocity: { set() {} },
    _mixer: { stopAllAction() { stopped = true; } },
    _stateMachine: {
      _currentState: { Name: 'death' },
      SetState(name) { this._currentState = { Name: name }; },
    },
    _animations: {
      death: { action: { stop() {}, reset() {} } },
      idle: { action: { reset() {}, play() { played = true; } } },
    },
  };
  const game = {
    player: {
      GetComponent(name) {
        if (name === 'HealthComponent') return healthComponent;
        if (name === 'BasicCharacterController') return controller;
        return null;
      },
      SetPosition() {},
      SetQuaternion() {},
    },
    map: { id: 'village' },
    ready: true,
    dodge: { remaining: 1 },
    guard: { release() {} },
    sound: { play() {} },
    status() {},
    renderer: { domElement: { focus() {} } },
  };

  // Run recoverHealth in game context
  const recovered = runInNewContext('recoverHealth.call(game, false)', {
    recoverHealth: Game.prototype.recoverHealth,
    game,
    document: doc,
  });

  assert.equal(recovered, true);
  assert.equal(healthComponent._health, 100);
  assert.equal(healthComponent.IsAlive(), true);
  assert.equal(controller.frostSlow, 0);
  assert.equal(controller._stateMachine._currentState.Name, 'idle');
  assert.equal(stopped, true);
  assert.equal(played, true);
  assert.equal(homeBtnText, 'Return to village');
  assert.equal(reviveClass, false);
});

test('lethal player hit triggers death cue, schedules return to Cloudhaven Village, and revives even during grading', () => {
  const main = readFileSync(new URL('../v2/main.js', import.meta.url), 'utf8');
  assert.match(main, /game\.sound\?\.play\?\.\("death"\)/);
  assert.match(main, /game\.scheduleDeathReturn\?\.\(2200\)/);
  assert.match(main, /if \(this\.progressChanging \|\| \(!returning && \(this\.api\.grading \|\| this\.talking\)\)\)/);

  const Game = runInNewContext(main.match(/class Game[\s\S]*?(?=\nconst game =)/)[0] + '\nGame;', {
    PLAYER_SPAWN: [0, 20],
    MAPS: { village: { id: 'village', spawn: [0, 20] }, desert: { id: 'desert', spawn: [0, 200] } },
    THREE: { Vector3: class { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } } },
  });

  const sounds = [];
  const switchedTo = [];
  let statusText = '';
  const healthComponent = {
    _health: 0,
    _maxHealth: 100,
    IsAlive() { return this._health > 0; },
    _UpdateUI() {},
  };
  const keys = { forward: true, space: true };
  const fakeGame = {
    _deathReturnTimer: null,
    ready: true,
    api: { grading: Promise.resolve() },
    map: { id: 'desert' },
    dodge: { remaining: 0.3 },
    guard: { release() {} },
    sound: { play(name) { sounds.push(name); } },
    renderer: { domElement: { focus() {} } },
    status(msg) { statusText = msg; },
    player: {
      GetComponent(name) {
        if (name === 'HealthComponent') return healthComponent;
        if (name === 'BasicCharacterControllerInput') return { _keys: keys };
        if (name === 'BasicCharacterController') {
          return { frostSlow: 0, _stateMachine: { _currentState: { Name: 'death' }, SetState() {} }, _animations: {} };
        }
        return null;
      },
    },
    switchMap(id, returning) {
      switchedTo.push([id, returning]);
      if (returning && id === 'village') {
        this.map = { id: 'village' };
        return true;
      }
      return false;
    },
    recoverHealth(announce) {
      return Game.prototype.recoverHealth.call(this, announce);
    },
  };

  Game.prototype.returnHome.call(fakeGame);
  assert.deepEqual(switchedTo, [['village', true]]);
  assert.equal(fakeGame.map.id, 'village');
  assert.equal(healthComponent._health, 100);
  assert.equal(healthComponent.IsAlive(), true);
  assert.equal(keys.forward, false);
  assert.equal(keys.space, false);
  assert.ok(sounds.includes('revive'));
  assert.match(statusText, /Revived in Cloudhaven Village with full HP/);
});
