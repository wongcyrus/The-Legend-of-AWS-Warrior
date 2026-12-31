import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.118.1/build/three.module.js";
import { FBXLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.118.1/examples/jsm/loaders/GLTFLoader.js";
import { entity } from "../src/entity.js";
import { entity_manager } from "../src/entity-manager.js";
import { player_entity } from "../src/player-entity.js";
import { player_input } from "../src/player-input.js";
import { npc_entity } from "../src/npc-entity.js";
import { health_component } from "../src/health-component.js";
import { inventory_controller } from "../src/inventory-controller.js";
import { equip_weapon_component } from "../src/equip-weapon-component.js";
import { attack_controller } from "../src/attacker-controller.js";
import { level_up_component } from "../src/level-up-component.js";
import { spatial_hash_grid } from "../src/spatial-hash-grid.js";
import { spatial_grid_controller } from "../src/spatial-grid-controller.js";
import { baseUrl, wsUrl, statefulGameId, examMode, multiplayerEnabled } from "../src/constant.js";
import { consumePasskeyResult, enrollPasskey, getCurrentUser, getStoredTokens, getTokenIdentity, getValidIdToken, signIn, signOut } from "./auth.js?v=20261217-cognito-29";
import { Assets, ensureTexturesReady } from "./assets.js?v=20261229-128";
import { GameApi, QUEST_KEY, MARKS_RESET_KEY } from "./api.js?v=20261217-cognito-29";
import {
  MultiplayerClient,
  MP_EMOTES,
  MP_NAME_KEY,
  isStandaloneUrlOverride,
  MultiplayerFaultGuard,
  validateDisplayNameInput,
} from "./multiplayer-client.js?v=20261229-150";
import { RemotePlayerManager } from "./remote-players.js?v=20261230-153";
import { GameSessionGuard } from "./game-session.js?v=20261217-cognito-29";
import {
  saveAwsCredentials,
  fetchMarksData,
  fetchAwsAccountStatus,
  formatRemainingTime,
  resetStudentMarks,
  clearAllQuestStorage,
  filterMarksBySource,
  resolveActiveLastFailed,
  formatTaskLabel,
  formatTargetEnvironmentLabel,
  safeHttpUrl as _accountSafeHttpUrl,
  SOURCE_STORAGE_KEY,
} from "./account-api.js?v=20261217-cognito-29";
import { bindAwsConnectPanel } from "./aws-connect-ui.js?v=20261217-cognito-29";
import {
  fetchVoiceMarksData,
  formatVoiceMarkDate,
  describeVoiceActivity,
  filterVoiceActivities,
} from "./voice-marks.js?v=20261229-150";
import { GameSave, initialGameSave } from "./game-save.js?v=20261229-150";
import { World } from "./world.js?v=20261230-152";
import { SkyRelicManager } from "./sky-relics.js?v=20261226-106";
import { SummitEasterEggManager } from "./summit-easter-egg.js?v=20261229-149";
import { loadRapier, WorldPhysics } from "./physics.js?v=20261229-151";
import { MAPS, isSafePosition, nearbyGate, isMagicWaveClear, evaluateSurfaceHeight, getRampFootPoint } from "./maps.js?v=20261228-111";
import { sharedResources, disposeMap, cleanupExpiredEffects } from "./map-lifecycle.js?v=20261029-v2-features-1";
import { drawMinimap } from "./minimap.js?v=20261217-mp-sync-32";
import { GuideRotation, guideKey } from "./guide-rotation.js?v=20261211-npc-cooldown-1";
import { getNpcPersona, buildContextGreeting, pickSmallTalkLine } from "./npc-dialogue.js?v=20261222-58";
import { NpcSpeechBubbles } from "./npc-bubbles.js?v=20261226-106";
import { WorldEvents } from "./world-events.js?v=20261211-nav-autoprompt-3";
import { createRenderer, WebGLUnavailableError } from "./renderer.js";
import { findMeleeTargets, findMovementBlockers } from "./combat.js?v=20261226-106";
import { GuidePatrol, guideArchetype } from "./guides.js?v=20261029-guides-1";
import { DEFAULT_HERO, HEROES, getHeroProfile, readSavedHero, saveHeroChoice, selectAnimationClip, computeAnimalAttackSlash, computeRobotAttackSlash } from "./heroes.js?v=20261217-mp-sync-32";
import { SoundEffects } from "./audio.js?v=20261230-167";
import { BackgroundMusic } from "./bgm.js?v=20261230-159";
import { WEAPONS, FINISHES, AdventureProgress, DodgeMotion } from "./adventure.js?v=20261217-mp-sync-32";
import { CombatFeedback } from "./feedback.js?v=20261228-113";
import { CombatJuice, HITSTOP_PRESETS } from "./juice.js?v=20261226-106";
import { MeleeAttackVfxManager } from "./melee-vfx.js?v=20261228-109";
import { DomainExpansionManager } from "./domain-expansion.js?v=20261229-150";
import { AnimeCombatFxManager } from "./anime-combat-fx.js?v=20261228-113";
import { applyRealmMood } from "./mood.js?v=20261226-106";
import { renderMarkdown, handleMarkdownCopyClick } from "./markdown.js?v=20261217-mp-sync-32";
import { findMonsterSpawn, MonsterRespawns } from "./spawning.js?v=20261027-maps-1";
import { BUILDINGS, GUIDES, LAKE, PLAYER_SPAWN, CHESTS, BOSS, regionAt, seededRandom } from "./layout.js?v=20261222-62";
import { MONSTERS, monsterFor, superMonsterProfile, clearShot, SpikeShots, HazardZones, isFlyingMonsterInMap, flyingAltitudeFor, monsterSizeVariation } from "./monsters.js?v=20261229-150";
import { MonsterModels, applyMonsterTint } from "./monster-models.js?v=20261229-150";
import { SHIELDS, ShieldGuard } from "./shields.js?v=20261217-mp-sync-32";
import { equipmentIcon, nextWeapon } from "./equipment-ui.js?v=20261027-equipment-bar-1";
import { AWS_SERVICES, AWS_LANDMARKS, BUILDING_SERVICES, CLOUD_REGIONS, missionServices } from "./aws-theme.js?v=20261222-58";
import { loadServiceImages, setServiceImagesDeferred } from "./aws-world.js?v=20261229-128";
import { bindServiceReader } from "./aws-service-reader.js?v=20261230-166";
import { SPELLS, COMBO_ARTS, FULL_RELEASE_RANGE, comboArtFor, spellDamage, MagicWallet, MagicCombat, CLOUD_ART_CATALOG, availableCloudArts, canonicalSpellKey, computeMagicCameraPose, resolveMagicAimDirection, rankLockableTargets, cycleLockedTarget } from "./magic.js?v=20261230-153";
import { MagicEffects } from "./magic-effects.js?v=20261230-153";
import { initI18n, t, getLanguage } from "./i18n.js?v=20261230-172";
import { bindChromeReminderBanner } from "./browser-reminder.js?v=20261230-170";
import { colorPresetById, loadCharacterProfile, saveCharacterProfile, applyHeroColorTint, createCharacterSetupModal } from "./character-setup.js?v=20261229-132";
import { createLocalAiManager } from "./local-ai.js?v=20261230-156";
import {
  STT_ENGINE_STORAGE_KEY,
  isIosDevice,
  isIosNonSafariBrowser,
  canUseLiteRtMicFallback,
  normalizeNativeSpeechLang,
  prepareMicAudioSession,
  readSttEnginePreference,
  saveSttEnginePreference,
  shouldPreferLiteRtStt,
  getSharedLocalSttManager,
  createLiteRtSpeechRecognition,
} from "./local-stt.js?v=20261230-166";
import { createTeamChatUi } from "./team-chat.js?v=20261223-66";
import { createVoiceCastController } from "./voice-cast.js?v=20261230-168";
import { createPrismParryFx } from "./procedural-vfx.js?v=20261224-90";
import { ANIME_AWS_ARTS } from "./procedural-vfx-pack2.js?v=20261229-119";

class BasicCharacterController extends player_entity.BasicCharacterController {
  _DetachEquippedTargets() {
    for (const name of ["EquipWeapon", "EquipShield"]) {
      const equipped = this._parent?.GetComponent?.(name);
      if (equipped?._target?.parent) equipped._target.parent.remove(equipped._target);
    }
  }

  _UnloadCharacterModel() {
    this._params?.game?.magicEffects?.clearCharacterModels?.();
    this._DetachEquippedTargets();
    if (this._mixer) {
      this._mixer.stopAllAction?.();
      if (this._target) this._mixer.uncacheRoot?.(this._target);
      this._mixer = null;
    }
    if (this._target) {
      this._target.parent?.remove(this._target);
      this._target.traverse(object => {
        if (!object.isMesh) return;
        object.geometry?.dispose?.();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          material?.dispose?.();
        }
      });
      this._target = null;
    }
    this._bones = {};
    if (this._animations) {
      for (const key of Object.keys(this._animations)) delete this._animations[key];
    } else {
      this._animations = {};
    }
  }

  _FinishCharacterLoad(model, profile, animations) {
    const prevPos = this._target?.position?.clone?.() || this._parent?._position?.clone?.() || new THREE.Vector3();
    const prevQuat = this._target?.quaternion?.clone?.() || this._parent?._rotation?.clone?.() || new THREE.Quaternion();
    const currentStateName = this._stateMachine?._currentState?.Name || null;
    this._UnloadCharacterModel();

    this._target = model;
    this._heroId = profile.id;
    this._heroProfile = profile;
    const feetY = Number.isFinite(this.jumpY) ? this.jumpY : (Number(this._parent?._position?.y) || 0);
    model.scale.setScalar(profile.scale);
    model.position.set(prevPos.x, feetY + (profile.yOffset || 0), prevPos.z);
    model.quaternion.copy(prevQuat);
    this._params.scene.add(model);

    const bones = {};
    const registerBone = bone => {
      if (!bone) return;
      if (bone.name) bones[bone.name] = bone;
      if (bone.userData?.name) bones[bone.userData.name] = bone;
    };
    model.traverse(node => {
      node.castShadow = true;
      node.receiveShadow = true;
      if (node.isBone) registerBone(node);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (material?.map) material.map.encoding = THREE.sRGBEncoding;
      }
      if (node.isSkinnedMesh && node.skeleton?.bones) {
        for (const bone of node.skeleton.bones) registerBone(bone);
      }
    });
    if (typeof ensureTexturesReady === "function") ensureTexturesReady(model);
    this._bones = bones;
    this._mixer = animations.mixer;
    if (!this._animations) this._animations = {};
    for (const key of Object.keys(this._animations)) delete this._animations[key];
    Object.assign(this._animations, animations.map);
    if (this._stateMachine?._proxy) this._stateMachine._proxy._animations = this._animations;

    this.Broadcast({
      topic: "load.character",
      model: this._target,
      bones: this._bones,
      hero: profile,
    });

    if (this._stateMachine?._currentState) {
      this._stateMachine._currentState.Exit?.();
      this._stateMachine._currentState = null;
    }
    const alive = this._parent?.GetComponent?.("HealthComponent")?.IsAlive?.() ?? true;
    const nextState = !alive && this._animations.death ? "death" :
      (currentStateName === "walk" || currentStateName === "run") && this._animations[currentStateName]
        ? currentStateName : "idle";
    this._stateMachine?.SetState?.(nextState);

    const game = this._params?.game;
    if (game?.heroColor) {
      applyHeroColorTint(this._target, game.heroColor);
    }
    if (game?._pendingCoopSpawn && game._pendingCoopSpawn.mapId === game.map?.id) {
      game.applyCoopSpawnPosition(game._pendingCoopSpawn, game._pendingCoopSpawn.mapId);
    }
  }

  _LoadModels(heroId) {
    const profile = getHeroProfile(heroId || this._heroId || this._params?.hero || DEFAULT_HERO);
    const revision = (this._heroRevision = (this._heroRevision || 0) + 1);
    this._heroId = profile.id;
    this._heroProfile = profile;

    if (profile.format === "procedural") {
      Promise.resolve().then(() => {
        if (revision !== this._heroRevision) return;
        const { model, clips } = profile.buildModel(THREE);
        const mixer = new THREE.AnimationMixer(model);
        const map = {};
        for (const [key, patterns] of Object.entries(profile.clips || {})) {
          const clip = selectAnimationClip(clips || [], patterns);
          if (clip) map[key] = { clip, action: mixer.clipAction(clip) };
        }
        this._FinishCharacterLoad(model, profile, { mixer, map });
      }).catch(err => {
        console.error("[HeroLoader]", err);
        if (revision !== this._heroRevision) return;
        this._params?.game?.status?.(`Could not build ${profile.label} hero model.`);
      });
      return;
    }

    if (profile.format === "glb") {
      const loader = new GLTFLoader();
      loader.load(profile.model, gltf => {
        if (revision !== this._heroRevision) return;
        const model = gltf.scene || gltf;
        const mixer = new THREE.AnimationMixer(model);
        const clips = gltf.animations || [];
        const map = {};
        for (const [key, patterns] of Object.entries(profile.clips || {})) {
          const clip = selectAnimationClip(clips, patterns);
          if (clip) map[key] = { clip, action: mixer.clipAction(clip) };
        }
        this._FinishCharacterLoad(model, profile, { mixer, map });
      }, undefined, err => {
        console.error("[HeroLoader]", err);
        if (revision !== this._heroRevision) return;
        this._params?.game?.status?.("Could not load Shiba Inu hero model. Try selecting a hero again.");
      });
      return;
    }

    const loader = new FBXLoader();
    loader.setPath(profile.path || "./resources/guard/");
    const fbxName = profile.model.split("/").pop();
    loader.load(fbxName, fbx => {
      if (revision !== this._heroRevision) return;
      const mixer = new THREE.AnimationMixer(fbx);
      const map = {};
      const manager = new THREE.LoadingManager();
      manager.onLoad = () => {
        if (revision !== this._heroRevision) return;
        this._FinishCharacterLoad(fbx, profile, { mixer, map });
      };
      const animLoader = new FBXLoader(manager);
      animLoader.setPath(profile.path || "./resources/guard/");
      for (const [key, file] of Object.entries(profile.animations || {})) {
        animLoader.load(file, anim => {
          if (revision !== this._heroRevision) return;
          const clip = anim.animations?.[0];
          if (clip) map[key] = { clip, action: mixer.clipAction(clip) };
        });
      }
    }, undefined, err => {
      console.error("[HeroLoader]", err);
      if (revision !== this._heroRevision) return;
      this._params?.game?.status?.("Could not load Knight hero model. Try selecting a hero again.");
    });
  }

  setHero(heroId) {
    const next = getHeroProfile(heroId).id;
    if (next === this._heroId && this._target) return false;
    this._LoadModels(next);
    return true;
  }

  _ApplyHeroAttackMotion() {
    const profile = this._heroProfile;
    const equipped = this.GetComponent?.("EquipWeapon");
    const weapon = equipped?._target;
    const head = this._bones?.Head;
    const palm = this._bones?.[profile?.weaponAnchor || "Palm2R"];
    const stateName = this._stateMachine?._currentState?.Name;
    const action = this._animations?.attack?.action;
    const duration = action?.getClip?.()?.duration || 0;
    const restoreWeapon = anchorBone => {
      if (weapon && !equipped?._params?.shield && weapon.parent === anchorBone && profile?.weaponMount) {
        if (profile.weaponMount.position) weapon.position?.set?.(...profile.weaponMount.position);
        if (profile.weaponMount.rotation) weapon.rotation?.set?.(...profile.weaponMount.rotation);
      }
    };

    if (profile?.animalAttackSlash && stateName === "attack" && action && duration > 0 &&
        typeof computeAnimalAttackSlash === "function" &&
        typeof THREE?.Quaternion === "function" && typeof THREE?.Vector3 === "function") {
      const slash = computeAnimalAttackSlash(action.time / duration);
      if (head?.quaternion?.multiply) {
        const qHeadYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.headYaw);
        const qHeadPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slash.headPitch);
        head.quaternion.multiply(qHeadYaw).multiply(qHeadPitch);
      }
      if (weapon && !equipped._params?.shield && weapon.parent === head && profile.weaponMount &&
          weapon.quaternion?.copy && typeof THREE?.Euler === "function") {
        const basePos = profile.weaponMount.position || [0, 0, 0];
        const baseRot = profile.weaponMount.rotation || [0, 0, 0];
        const baseQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(baseRot[0], baseRot[1], baseRot[2], "XYZ"),
        );
        const qWeaponYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.weaponYaw);
        const qWeaponPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slash.weaponPitch);
        weapon.quaternion.copy(qWeaponYaw).multiply(qWeaponPitch).multiply(baseQuat);
        weapon.position?.set?.(basePos[0], basePos[1] + slash.weaponLunge, basePos[2]);
        this._animalSlashActive = true;
      }
      return;
    }

    if (profile?.robotAttackSlash && stateName === "attack" && action && duration > 0 &&
        typeof computeRobotAttackSlash === "function" &&
        typeof THREE?.Quaternion === "function" && typeof THREE?.Vector3 === "function") {
      const slash = computeRobotAttackSlash(action.time / duration);
      const body = this._bones?.Body;
      if (body?.quaternion?.multiply && slash.bodyTwist) {
        const qBodyTwist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), slash.bodyTwist);
        body.quaternion.multiply(qBodyTwist);
      }
      if (weapon && !equipped?._params?.shield && weapon.parent === palm && profile.weaponMount &&
          weapon.quaternion?.copy && typeof THREE?.Euler === "function") {
        const baseRot = profile.weaponMount.rotation || [0, 0, 0];
        const baseQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(baseRot[0], baseRot[1], baseRot[2], "XYZ"),
        );
        const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slash.pitchForward);
        const qSweep = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slash.sweepYaw);
        weapon.quaternion.copy(qSweep).multiply(qPitch).multiply(baseQuat);
        this._robotSlashActive = true;
      }
      return;
    }

    if (this._animalSlashActive) {
      this._animalSlashActive = false;
      restoreWeapon(head);
    }
    if (this._robotSlashActive) {
      this._robotSlashActive = false;
      restoreWeapon(palm);
    }
  }

  Update(dt) {
    const game = this._params.game;
    const yOffset = this._heroProfile?.yOffset || 0;
    if (this._target?.position) this._target.position.y = (this.jumpY || 0) + yOffset;
    this._animations.attack?.action.setEffectiveTimeScale(
      WEAPONS[game.weapon].speed * (game.worldEvents?.attackSpeedMultiplier || 1));
    if (this.frostSlow > 0) this.frostSlow = Math.max(0, this.frostSlow - dt);
    if (this.burnRemaining > 0) {
      this.burnRemaining = Math.max(0, this.burnRemaining - dt);
      this.burnTick = (this.burnTick ?? 0.9) - dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.9;
        const hp = this.GetComponent("HealthComponent");
        if (hp?.IsAlive?.() && hp._health > 1) {
          const tick = Math.min(hp._health - 1, Math.max(2, Math.round(this.burnDamage || 4)));
          this._parent.Broadcast({ topic: "health.damage", value: tick, isBurnTick: true });
        }
      }
    }
    if (game.dodge.active || game.progressChanging || game.traveling) {
      this._velocity.set(0, 0, 0);
      this._mixer?.update(dt);
      this._ApplyHeroAttackMotion();
      return;
    }
    const keys = this.GetComponent("BasicCharacterControllerInput")._keys;
    const shift = keys.shift, acceleration = this._acceleration.z;
    const equipped = this.GetComponent("EquipWeapon");
    if (game.guard.active || (game.weapon !== "Unarmed" && !equipped._target?.parent)) keys.space = false;
    const stateName = this._stateMachine?._currentState?.Name;
    if (stateName === "attack") {
      this._attackElapsed = (this._attackElapsed || 0) + dt;
      const attackAction = this._animations?.attack?.action;
      const clipDuration = attackAction?.getClip?.()?.duration || 0;
      const timeScale = Math.abs(attackAction?.getEffectiveTimeScale?.() || 1) || 1;
      const maxDuration = clipDuration > 0 ? Math.max(2.5, (clipDuration / timeScale) + 1.0) : 2.5;
      if (!attackAction || (clipDuration > 0 && attackAction.time >= clipDuration - 1e-4 && !attackAction.isRunning?.()) ||
          this._attackElapsed > maxDuration) {
        this._attackElapsed = 0;
        this._stateMachine.SetState("idle");
      }
    } else {
      this._attackElapsed = 0;
    }
    const currentStateName = this._stateMachine?._currentState?.Name;
    if (keys.space && this._animations?.attack &&
        (currentStateName === "idle" || currentStateName === "walk" || currentStateName === "run")) {
      this._velocity?.set?.(0, 0, 0);
      this._attackElapsed = 0;
      this._stateMachine.SetState("attack");
    }
    if (this._stateMachine?._currentState?.Name === "attack" && this._target && (keys.left || keys.right)) {
      const turn = 4.0 * Math.PI * dt * (this._acceleration?.y ?? 0.125) * (keys.left ? 1 : -1);
      this._target.quaternion.multiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn)
      );
      this._parent.SetQuaternion?.(this._target.quaternion);
    }
    this._acceleration.z *= 1.3 * (keys.shift && !game.guard.active ? 1.23 : 1) *
      (game.worldEvents?.speedMultiplier || 1) * (game.skyRelics?.speedMultiplier || 1) * (this.frostSlow > 0 ? 0.7 : 1);
    const runAction = this._animations?.run?.action;
    if (runAction && typeof runAction.setEffectiveTimeScale === "function") {
      runAction.setEffectiveTimeScale(keys.shift && !game.guard.active ? 1.25 : 1);
    }
    if (game.guard.active) {
      keys.shift = false;
      this._acceleration.z *= 0.4;
      this._velocity.z = THREE.MathUtils.clamp(this._velocity.z, -4, 4);
    }
    try {
      if (game.physics) {
        this._UpdateWithRapier(dt, game.physics);
      } else {
        super.Update(dt);
        this._stepJump(dt);
      }
    }
    finally {
      this._ApplyHeroAttackMotion();
      if (this.tapAttack) { keys.space = false; this.tapAttack = false; }
      keys.shift = shift;
      this._acceleration.z = acceleration;
    }
  }

  _UpdateWithRapier(dt, physics) {
    if (!this._stateMachine._currentState) return;
    const input = this.GetComponent("BasicCharacterControllerInput");
    this._stateMachine.Update(dt, input);
    if (this._mixer) this._mixer.update(dt);
    if (this._stateMachine._currentState._action) {
      this.Broadcast({
        topic: "player.action",
        action: this._stateMachine._currentState.Name,
        time: this._stateMachine._currentState._action.time,
      });
    }
    const currentState = this._stateMachine._currentState;
    const yOffset = this._heroProfile?.yOffset || 0;
    const game = this._params?.game;
    const jumpHeldNow = Boolean(input?._keys?.jump || game?._dockJumpHeld);
    if (this._jumpFromInput) {
      physics.setJumpHeld?.(jumpHeldNow);
    }
    if (currentState.Name !== "walk" && currentState.Name !== "run" && currentState.Name !== "idle") {
      if (this._lastSprintBankQuat && this._target?.quaternion?.multiply) {
        this._target.quaternion.multiply(this._lastSprintBankQuat.clone().conjugate());
        this._lastSprintBankQuat = null;
      }
      // Still step vertical gravity if attacking mid-air
      if (!physics.grounded || physics.feetPosition.y > 0.01) {
        const res = physics.movePlayer(0, 0, dt, this._params.world);
        if (res.grounded) {
          this._jumpFromInput = false;
          physics.setJumpHeld?.(true);
        }
        const drop = physics.consumeLandingDrop?.() || 0;
        if (drop > 1.5) {
          game?.juice?.triggerLandingDip?.(drop);
          game?.juice?.spawnLandingDust?.(game.scene, res.x, res.y, res.z, Math.min(1.6, drop / 4));
        }
        this.jumpY = res.y;
        this.jumpVy = res.vy;
        this.jumpGrounded = res.grounded;
        this._groundY = res.grounded
          ? res.y
          : (this._params?.game?.getGroundHeight?.(res.x, res.z, res.y)?.y ?? (this._groundY ?? 0));
        if (this._target?.position) this._target.position.set(res.x, res.y + yOffset, res.z);
        this._position.set(res.x, res.y, res.z);
        this._parent.SetPosition(this._position);
      }
      return;
    }

    const velocity = this._velocity;
    const frameDecel = new THREE.Vector3(
      velocity.x * this._decceleration.x,
      velocity.y * this._decceleration.y,
      velocity.z * this._decceleration.z,
    );
    frameDecel.multiplyScalar(dt);
    frameDecel.z = Math.sign(frameDecel.z) * Math.min(Math.abs(frameDecel.z), Math.abs(velocity.z));
    velocity.add(frameDecel);

    const controlObject = this._target;
    if (this._lastSprintBankQuat && controlObject?.quaternion?.multiply) {
      controlObject.quaternion.multiply(this._lastSprintBankQuat.clone().conjugate());
      this._lastSprintBankQuat = null;
    }
    const _Q = new THREE.Quaternion();
    const _A = new THREE.Vector3();
    const _R = controlObject.quaternion.clone();

    const acc = this._acceleration.clone();
    if (input._keys.shift) acc.multiplyScalar(2.0);
    if (input._keys.forward) velocity.z += acc.z * dt;
    if (input._keys.backward) velocity.z -= acc.z * dt;
    if (input._keys.left) {
      _A.set(0, 1, 0);
      _Q.setFromAxisAngle(_A, 4.0 * Math.PI * dt * this._acceleration.y);
      _R.multiply(_Q);
    }
    if (input._keys.right) {
      _A.set(0, 1, 0);
      _Q.setFromAxisAngle(_A, 4.0 * -Math.PI * dt * this._acceleration.y);
      _R.multiply(_Q);
    }
    controlObject.quaternion.copy(_R);

    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(_R).normalize();
    const sideways = new THREE.Vector3(1, 0, 0).applyQuaternion(_R).normalize();
    forward.multiplyScalar(velocity.z * dt);
    sideways.multiplyScalar(velocity.x * dt);

    const prevX = controlObject.position.x;
    const prevZ = controlObject.position.z;
    const dx = forward.x + sideways.x;
    const dz = forward.z + sideways.z;

    const res = physics.movePlayer(dx, dz, dt, this._params.world);
    let finalX = res.x, finalY = res.y, finalZ = res.z;
    if (this._params.game?.grid) {
      const candidate = { x: finalX, y: finalY, z: finalZ };
      const blockers = findMovementBlockers(this._params.game.grid, this._parent, candidate);
      if (blockers.length > 0) {
        finalX = prevX;
        finalZ = prevZ;
        velocity.set(0, 0, 0);
        physics.setPlayerFeetPosition(finalX, finalY, finalZ);
      }
    }

    if (res.grounded) {
      this._jumpFromInput = false;
      physics.setJumpHeld?.(true);
    }
    const landingDrop = physics.consumeLandingDrop?.() || 0;
    if (landingDrop > 1.5) {
      game?.juice?.triggerLandingDip?.(landingDrop);
      game?.juice?.spawnLandingDust?.(game.scene, finalX, finalY, finalZ, Math.min(1.6, landingDrop / 4));
    }

    this.jumpY = finalY;
    this.jumpVy = res.vy;
    this.jumpGrounded = res.grounded;
    this._groundY = res.grounded
      ? finalY
      : (this._params?.game?.getGroundHeight?.(finalX, finalZ, finalY)?.y ?? (this._groundY ?? 0));
    controlObject.position.set(finalX, finalY + yOffset, finalZ);
    this._position.set(finalX, finalY, finalZ);
    this._parent.SetPosition(this._position);
    this._parent.SetQuaternion(_R);

    const turnSign = (input._keys.left ? 1 : 0) - (input._keys.right ? 1 : 0);
    const turnRate = turnSign * 4.0 * Math.PI * (this._acceleration?.y ?? 0.125);
    const isSprinting = Boolean(
      input._keys.shift &&
      !game?.guard?.active &&
      (input._keys.forward || Math.abs(velocity.z) > 6) &&
      currentState.Name === "run"
    );
    const bank = game?.juice?.computeSprintBank?.(turnRate, isSprinting, dt);
    if (bank && (Math.abs(bank.roll) > 1e-4 || Math.abs(bank.pitch) > 1e-4) &&
        typeof THREE?.Euler === "function" && typeof THREE?.Quaternion === "function") {
      const qBank = new THREE.Quaternion().setFromEuler(new THREE.Euler(bank.pitch, 0, bank.roll, "YXZ"));
      controlObject.quaternion.copy(_R).multiply(qBank);
      this._lastSprintBankQuat = qBank;
    }
  }

  startJump(opts = null) {
    const stateName = this._stateMachine?._currentState?.Name;
    if (stateName === "attack" || stateName === "death") return false;
    const physics = this._params?.game?.physics;
    if (physics) {
      if (opts && opts.fromInput) {
        physics.setJumpHeld?.(true);
      }
      if (!physics.startJump()) return false;
      this._jumpFromInput = Boolean(opts && opts.fromInput);
      this.jumpGrounded = false;
      this.jumpVy = physics.vy;
      return true;
    }
    if (this.jumpGrounded === false) return false;
    this.jumpY = this.jumpY || 0;
    this.jumpVy = 22;
    this.jumpGrounded = false;
    return true;
  }

  resetJump(y = 0) {
    const minFloor = this._params?.world?.terrain ? -8.5 : 0;
    const feetY = Number.isFinite(Number(y)) ? Math.max(minFloor, Number(y)) : 0;
    const yOffset = this._heroProfile?.yOffset || 0;
    this.jumpY = feetY;
    this._groundY = feetY;
    this.jumpVy = 0;
    this.jumpGrounded = true;
    this._jumpFromInput = false;
    this._params?.game?.physics?.setJumpHeld?.(true);
    this._params?.game?.physics?.resetJump?.(feetY);
    if (this._target?.position) {
      this._target.position.y = feetY + yOffset;
    }
    if (this._position) this._position.y = feetY;
    if (this._parent?._position) this._parent._position.y = feetY;
  }

  _stepJump(dt) {
    if (!dt) return;
    const yOffset = this._heroProfile?.yOffset || 0;
    const px = this._position?.x ?? this._parent?._position?.x ?? 0;
    const pz = this._position?.z ?? this._parent?._position?.z ?? 0;
    const map = this._map || this._params?.world?.map || this._params?.game?.map || null;
    const sampleY = fromY => {
      const terrainY = this._params?.world?.getTerrainHeight?.(px, pz) ?? 0;
      if (typeof evaluateSurfaceHeight === "function" && map) {
        const s = evaluateSurfaceHeight(map, px, pz, fromY);
        if (s && Number.isFinite(s.y) && s.hit && s.y > 0.01) return s.y;
      }
      return terrainY;
    };
    const prevY = this.jumpY || 0;
    const groundY = sampleY(prevY);
    this._groundY = groundY;
    if (this.jumpGrounded !== false && !this.jumpVy) {
      if (prevY - groundY > 1.2) {
        this.jumpGrounded = false;
        this.jumpVy = 0;
      } else if (groundY - prevY <= 1.6) {
        this.jumpY = groundY;
        if (this._target?.position) this._target.position.y = groundY + yOffset;
        if (this._position) this._position.y = groundY;
        if (this._parent?._position) this._parent._position.y = groundY;
        return;
      } else {
        if (this._target?.position) this._target.position.y = prevY + yOffset;
        if (this._position) this._position.y = prevY;
        if (this._parent?._position) this._parent._position.y = prevY;
        return;
      }
    }
    const minFloor = this._params?.world?.terrain ? -8.5 : 0;
    let nextY = Math.max(minFloor, prevY + (this.jumpVy || 0) * dt);
    this.jumpVy = (this.jumpVy || 0) - 56 * dt;
    const landY = sampleY(nextY);
    this._groundY = landY;
    if (nextY <= landY && this.jumpVy <= 0) {
      nextY = landY;
      this.jumpVy = 0;
      this.jumpGrounded = true;
    }
    this.jumpY = Math.max(minFloor, nextY);
    if (this._target?.position) {
      this._target.position.y = this.jumpY + yOffset;
    }
    if (this._position) {
      this._position.y = this.jumpY;
    }
    if (this._parent?._position) {
      this._parent._position.y = this.jumpY;
    }
  }

  _FindIntersections(position) {
    const map = this._map || this._params?.world?.map || this._params?.game?.map || null;
    const curY = Number.isFinite(this.posY) ? this.posY : (Number.isFinite(this.jumpY) ? this.jumpY : (Number(this._parent?._position?.y) || 0));
    let stepBlocked = false;
    if (typeof evaluateSurfaceHeight === "function" && map) {
      const nextSurf = evaluateSurfaceHeight(map, position.x, position.z, curY);
      if (nextSurf && nextSurf.y - curY > 1.6) stepBlocked = true;
    }
    const candidate = { x: position.x, y: curY, z: position.z };
    const blocked = !stepBlocked && clearShot(this._parent._position, position, (x, z) => this._params.world.canWalk(x, z)) ?
      findMovementBlockers(this._params.game.grid, this._parent, candidate) : [true];
    if (blocked.length) {
      this._velocity?.set(0, 0, 0);
      if (this._target) this._parent.SetQuaternion?.(this._target.quaternion);
    }
    return blocked;
  }
}

class BasicCharacterControllerInput extends player_input.BasicCharacterControllerInput {
  _Init() {
    super._Init();
    this._handledKeyEvents = typeof WeakSet === "function" ? new WeakSet() : null;
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      // Capture-phase window listeners catch iPadOS WKWebView hardware keyboard events
      // before any child element or HUD layer can intercept/stop propagation.
      window.addEventListener("keydown", e => this._onKeyDown(e), true);
      window.addEventListener("keyup", e => this._onKeyUp(e), true);
    }
  }

  _resolveMoveKey(event) {
    const code = event?.code || "";
    const key = typeof event?.key === "string" ? event.key.toLowerCase() : "";
    const kc = Number(event?.keyCode) || 0;
    if (code === "KeyW" || code === "ArrowUp" || key === "w" || key === "arrowup" || kc === 87 || kc === 38) return "forward";
    if (code === "KeyS" || code === "ArrowDown" || key === "s" || key === "arrowdown" || kc === 83 || kc === 40) return "backward";
    if (code === "KeyA" || code === "ArrowLeft" || key === "a" || key === "arrowleft" || kc === 65 || kc === 37) return "left";
    if (code === "KeyD" || code === "ArrowRight" || key === "d" || key === "arrowright" || kc === 68 || kc === 39) return "right";
    if (code === "ShiftLeft" || code === "ShiftRight" || key === "shift" || kc === 16) return "shift";
    // Fallback when iPadOS Traditional Chinese (Cangjie/Sucheng/Zhuyin) hardware keyboard
    // sends an empty event.code with the IME radical character.
    if (!code && key) {
      if (key === "田" || key === "ㄊ") return "forward";
      if (key === "尸" || key === "ㄋ") return "backward";
      if (key === "日" || key === "ㄇ") return "left";
      if (key === "木" || key === "ㄎ") return "right";
    }
    return null;
  }

  _onKeyDown(event) {
    if (this._handledKeyEvents && event && typeof event === "object") {
      if (this._handledKeyEvents.has(event)) return;
      this._handledKeyEvents.add(event);
    }
    const moveKeyEarly = this._resolveMoveKey(event);
    this._params?.game?._recordKeyEvent?.("down", event, moveKeyEarly);
    const isNudge = event.target?.id === "kbd-focus-nudge";
    if (!isNudge && (event.target?.closest?.("input, textarea, select, dialog[open]") || event.target?.isContentEditable)) return;
    const game = this._params.game;
    if (game?.player && !game.player.GetComponent("HealthComponent")?.IsAlive?.()) {
      if (!event.repeat && ["Space", "Enter", "KeyJ", "KeyH"].includes(event.code)) {
        event.preventDefault();
        game.returnHome();
        return;
      }
    }
    const noMods = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (noMods && event.code === "KeyJ") {
      event.preventDefault();
      this._keys.space = true;
      return;
    }
    if (noMods && (event.code === "KeyK" || event.key?.toLowerCase() === "k")) {
      event.preventDefault();
      if (!event.repeat) this._params.game.castMagic();
      return;
    }
    if (noMods && (event.code === "KeyL" || event.key?.toLowerCase() === "l")) {
      event.preventDefault();
      if (!event.repeat) this._params.game.startBlock();
      return;
    }
    if (!event.repeat && (event.code === "KeyT" || event.key?.toLowerCase() === "t" || event.keyCode === 84)) {
      event.preventDefault();
      this._params.game.useGate();
      return;
    }
    if (!event.repeat && (event.code === "KeyG" || (noMods && event.key?.toLowerCase() === "g"))) {
      event.preventDefault();
      this._params.game.talkToGuide();
      return;
    }
    if (!event.repeat && event.code === "Tab" && noMods) {
      event.preventDefault();
      this._params.game.cycleLockedTarget?.(event.shiftKey ? -1 : 1);
      return;
    }
    if (!event.repeat && noMods && (event.code === "KeyQ" || event.key?.toLowerCase() === "q")) {
      event.preventDefault();
      this._params.game.toggleTargetLock?.();
      return;
    }
    if (event.code === "Escape" && !event.repeat &&
        typeof document !== "undefined" && document.getElementById?.("rpg-dialogue")?.hidden === false) {
      event.preventDefault();
      this._params.game.closeNpcDialogue?.();
      return;
    }
    if (event.code === "Escape" && !event.repeat && this._params.game.lockedTargetId) {
      event.preventDefault();
      this._params.game.clearLockedTarget?.();
      return;
    }
    if (!event.repeat && ["KeyU", "Digit1", "Digit2", "Digit0"].includes(event.code)) {
      event.preventDefault();
      const game = this._params.game;
      if (game.progressChanging) return;
    if (this._params.updateUI && game.isInVoiceTask?.()) return;
      if (event.code === "KeyU") game.tryDodge();
      else game.selectWeapon({ Digit1: "Sword", Digit2: "Axe", Digit0: "Unarmed" }[event.code]);
      return;
    }
    const spellSlots = { Digit3: "lightning", Digit4: "fireball", Digit5: "frost", Digit6: "storm", Digit7: "shockwave" };
    if (!event.repeat && Object.hasOwn(spellSlots, event.code)) {
      event.preventDefault();
      if (!this._params.game.progressChanging) this._params.game.toggleSpell?.(spellSlots[event.code]);
      return;
    }
    if (!event.repeat && ["KeyO", "KeyP"].includes(event.code) &&
        !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const game = this._params.game;
      if (game.progressChanging) return;
    if (this._params.updateUI && game.isInVoiceTask?.()) return;
      const step = event.shiftKey ? -1 : 1;
      if (event.code === "KeyO") game.cycleWeapon?.(step);
      else game.cycleShield?.(step);
      return;
    }
    if (!event.repeat && ["KeyI", "BracketLeft", "BracketRight"].includes(event.code) &&
        !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const game = this._params.game;
      if (game.progressChanging) return;
    if (this._params.updateUI && game.isInVoiceTask?.()) return;
      const step = event.code === "BracketLeft" || (event.code === "KeyI" && event.shiftKey) ? -1 : 1;
      game.cycleCloudArt?.(step);
      return;
    }
    if (!event.repeat && (event.code === "KeyE" || event.key?.toLowerCase() === "e") &&
        !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this._params.game.cycleCameraViewport?.(event.shiftKey ? -1 : 1);
      return;
    }
    const onInteractiveControl = Boolean(event.target?.closest?.("button, a, summary"));
    if (event.code === "Space") {
      if (onInteractiveControl) return;
      event.preventDefault();
      this._keys.jump = true;
      this._params.game?.physics?.setJumpHeld?.(true);
      if (!event.repeat) this._params.game.tryJump?.({ fromInput: true });
      return;
    }
    const moveKey = moveKeyEarly;
    if (moveKey) {
      if (moveKey !== "shift") {
        event.preventDefault();
        if (onInteractiveControl) {
          this._params.game?._ensureCanvasKeyboardFocus?.({ force: true });
        }
      }
      // Set movement flags directly by event.code/key so iPadOS Chinese IME (keyCode === 229)
      // never drops WASD/Arrow/Shift movement.
      this._keys[moveKey] = true;
    } else if (onInteractiveControl) {
      return;
    }
    super._onKeyDown(event);
  }

  _onMouseUp() {
    // Guide interaction stays on G; don't invoke Classic's picker.
  }

  _onKeyUp(event) {
    if (this._handledKeyEvents && event && typeof event === "object") {
      if (this._handledKeyEvents.has(event)) return;
      this._handledKeyEvents.add(event);
    }
    const moveKey = this._resolveMoveKey(event);
    this._params?.game?._recordKeyEvent?.("up", event, moveKey);
    if (event.code === "KeyL" || event.key?.toLowerCase() === "l") this._params.game.guard.release();
    if (event.code === "KeyJ") this._keys.space = false;
    if (event.code === "Space") {
      this._keys.jump = false;
      this._params.game?.physics?.setJumpHeld?.(false);
      return;
    }
    if (moveKey) {
      this._keys[moveKey] = false;
    }
    super._onKeyUp(event);
  }
}

class SpatialGridController extends spatial_grid_controller.SpatialGridController {
  _OnPosition(message) {
    if (this._client) super._OnPosition(message);
  }

  FindNearbyEntities(range) {
    if (range !== 2) return super.FindNearbyEntities(range);
    const weapon = this._parent.GetComponent("EquipWeapon");
    const controller = this._parent.GetComponent("BasicCharacterController");
    const baseReach = Math.max(WEAPONS[weapon?.Name]?.reach || 6.5, 6.5);
    return findMeleeTargets(this._grid, this._parent, Math.max(baseReach, 9.5))
      .filter(({ entity: target }) => {
        const dist = Math.hypot(
          target._position.x - this._parent._position.x,
          target._position.z - this._parent._position.z
        );
        if (Math.abs((target._position.y || 0) - (this._parent._position.y || 0)) > 4.2) return false;
        const npc = target.GetComponent?.("NPCController");
        const monsterMeleeReach = npc?.profile && !npc.profile.ranged
          ? Math.max(npc.profile.range || 0, npc.profile.reach || 0) + 0.5
          : 0;
        if (dist > Math.max(baseReach, monsterMeleeReach)) return false;
        return !controller ||
          (typeof isMagicWaveClear === "function" && controller._params?.world?.map
            ? isMagicWaveClear(controller._params.world.map, this._parent._position, target._position)
            : clearShot(this._parent._position, target._position, (x, z) => controller._params.world.canWalk(x, z)));
      });
  }
}

class AttackController extends attack_controller.AttackController {
  _OnAnimAction(m) {
    if (m.action !== this._action || m.time < this._timeElapsed) {
      this._action = m.action;
      this._timeElapsed = 0.0;
    }
    const oldTiming = this._timeElapsed;
    this._timeElapsed = m.time;
    const controller = this.GetComponent?.("BasicCharacterController");
    const timing = controller?._heroProfile?.attackTiming ?? this._params.timing;
    if (m.action !== "attack" || !(oldTiming < timing && this._timeElapsed >= timing)) {
      return;
    }
    const inventory = this.GetComponent("InventoryController");
    const equip = this.GetComponent("EquipWeapon");
    let item = null;
    if (equip && inventory) {
      item = inventory.GetItemByName(equip.Name);
      if (item) item = item.GetComponent("InventoryItem");
    }
    const grid = this.GetComponent("SpatialGridController");
    const nearby = grid.FindNearbyEntities(2);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this._parent._rotation);
    forward.y = 0;
    if (forward.lengthSq() > 0) forward.normalize();
    const healthComp = this.GetComponent("HealthComponent");
    const game = healthComp?._params?.game;
    const attackYaw = Math.atan2(forward.x, forward.z);
    const weaponName = equip?.Name || equip?._name || game?.weapon || "Sword";
    const weaponMeta = typeof WEAPONS !== "undefined" ? WEAPONS[weaponName] : null;
    const isHeavyWeapon = Boolean(
      weaponMeta && (weaponMeta.style === "heavy" || weaponMeta.sound === "axe" || weaponMeta.sound === "hammer"),
    );
    const swingInfo = game?.meleeVfx?.spawnSwing?.({
      actorId: "local",
      x: this._parent._position.x,
      y: this._parent._position.y || 0,
      z: this._parent._position.z,
      yaw: attackYaw,
      heightOffset: controller?._heroProfile?.guardY ?? 2.0,
      weapon: weaponName,
      weaponMeta,
      finish: game?.adventure?.finish || "plain",
    }) || null;
    game?.multiplayer?.sendAttack?.({
      weapon: weaponName,
      yaw: attackYaw,
    });
    let baseDamage = Math.round(healthComp._params.strength * (game?.skyRelics?.powerMultiplier || 1));
    if (item) baseDamage = Math.round(baseDamage * item.Params.damage);
    const weaponReach = Math.max((typeof WEAPONS !== "undefined" ? WEAPONS[equip?.Name]?.reach : 5.5) || 5.5, 4.5);
    const hitX = this._parent._position.x + forward.x * (weaponReach * 0.48);
    const hitZ = this._parent._position.z + forward.z * (weaponReach * 0.48);
    const smashed = game?.world?.destroyInRadius?.(hitX, hitZ, weaponReach * 0.55, {
      scorch: false,
      power: 0,
      spell: "melee",
    }) || 0;
    if (smashed > 0) {
      game?.sound?.play?.("hit");
      const breakLabel = typeof t === "function" ? t("combat.hitBreak", null, "GUARD BREAK") : "GUARD BREAK";
      game?.feedback?.showHitConfirm?.("break", breakLabel);
      game?.juice?.triggerCameraKick?.({ amp: 0.65 });
      game?.meleeVfx?.spawnImpact?.({
        x: hitX,
        y: (this._parent._position.y || 0) + (controller?._heroProfile?.guardY ?? 1.9),
        z: hitZ,
        yaw: attackYaw,
        color: swingInfo?.color,
        heavy: isHeavyWeapon || Boolean(swingInfo?.finisher),
        combo: swingInfo?.combo ?? 0,
      });
    }

    for (const c of nearby) {
      const target = c.entity;
      if (target === this._parent) continue;
      const h = target.GetComponent("HealthComponent");
      if (!h || !h.IsAlive()) continue;
      const dx = target._position.x - this._parent._position.x;
      const dz = target._position.z - this._parent._position.z;
      if (Math.abs((target._position.y || 0) - (this._parent._position.y || 0)) > 4.2) continue;
      const dist = Math.hypot(dx, dz);
      const dot = dist > 0.001 ? (forward.x * dx + forward.z * dz) / dist : 1;
      const minDot = dist <= 3.2 ? -0.2 : dist <= 5.0 ? 0.15 : 0.45;
      if (dot >= minDot) {
        target.Broadcast({
          topic: "health.damage",
          value: baseDamage,
          attacker: this._parent,
          attackSource: "melee",
          heavy: isHeavyWeapon || Boolean(swingInfo?.finisher),
          combo: swingInfo?.combo ?? 0,
          slashColor: swingInfo?.color,
        });
      }
    }
  }
}

class QuestComponent extends entity.Component {
  constructor(game) { super(); this.game = game; }
  InitComponent() {
    this._RegisterHandler("input.picked", () => (
      typeof this.game.interactWithGuide === "function"
        ? this.game.interactWithGuide(this._parent)
        : this.game.talk(this._parent)
    ));
  }
}

class GuideController extends entity.Component {
  constructor(game, home, index = 0) {
    super();
    this.game = game;
    this.archetype = guideArchetype(index);
    this.groundY = game?.getGroundHeight?.(home.x, home.z, home.y ?? 20)?.y ?? (Number(home.y) || 0);
    this.patrol = new GuidePatrol({
      home, random: seededRandom(Math.round((home.x + 200) * 1000 + home.z + 200)),
      canStep: (x, z) => game.world.canWalk(x, z) &&
        !game.grid.FindNear([x, z], [8, 8]).some(({ entity: actor }) =>
          actor !== this._parent && actor.GetComponent("HealthComponent")?.IsAlive() !== false &&
          Math.abs((actor._position.y || 0) - (this.groundY || 0)) < 3.5 &&
          Math.hypot(actor._position.x - x, actor._position.z - z) < 4),
    });
  }

  InitComponent() {
    const start = () => this.load().catch(error => this.game.fail(error));
    if (typeof this.game?.waitForHeroReady === "function") {
      this.game.waitForHeroReady().then(start);
    } else {
      start();
    }
  }

  async load() {
    let model, idleClip, walkClip;
    if (this.archetype.format === "glb") {
      const loader = new GLTFLoader();
      const gltf = await new Promise((resolve, reject) => loader.load(this.archetype.model, resolve, undefined, reject));
      model = gltf.scene || gltf;
      const clips = gltf.animations || [];
      idleClip = clips.find(c => this.archetype.idleClip.test(c.name)) || clips[0];
      const rawWalk = clips.find(c => this.archetype.walkClip.test(c.name)) || idleClip;
      walkClip = rawWalk.clone();
    } else {
      const loader = new FBXLoader();
      const load = url => new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
      const [fbxModel, idle, walk] = await Promise.all([
        load(this.archetype.model),
        load(this.archetype.idle),
        load(this.archetype.walk),
      ]);
      model = fbxModel;
      idleClip = idle.animations[0];
      walkClip = walk.animations[0].clone();
      walkClip.tracks = walkClip.tracks.filter(track => model.getObjectByName(track.name.split(".")[0]));
    }
    this.model = model;
    model.scale.setScalar(this.archetype.scale);
    model.traverse(object => {
      object.castShadow = true;
      object.receiveShadow = true;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material?.map) material.map.encoding = THREE.sRGBEncoding;
      }
    });
    if (typeof ensureTexturesReady === "function") ensureTexturesReady(model);
    this._parent._mesh = model;
    this.game.scene.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const track of walkClip.tracks.filter(track => /(?:Hips|Bone)\.position$/.test(track.name))) {
      for (let i = 3; i < track.values.length; i += 3) {
        track.values[i] = track.values[0];
        track.values[i + 2] = track.values[2];
      }
    }
    this.actions = { idle: this.mixer.clipAction(idleClip), walk: this.mixer.clipAction(walkClip) };
    this.action = this.actions.idle;
    this.action.play();
    this.syncModel();
  }

  syncModel() {
    const gy = Number.isFinite(this._parent?._position?.y) ? this._parent._position.y : (this.groundY || 0);
    this.model.position.copy(this._parent._position);
    this.model.position.y = gy + (this.archetype.yOffset ?? 0.35);
    this.model.quaternion.copy(this._parent._rotation);
  }

  Update(dt) {
    if (!this.model) return;
    const pPos = this.game.player._position;
    const gPos = this._parent._position;
    const nearPlayer = Math.hypot(pPos.x - gPos.x, pPos.z - gPos.z) < 6 &&
      Math.abs((pPos.y || 0) - (gPos.y || 0)) < 5;
    const rpgOpen = typeof document !== "undefined" && document.getElementById?.("rpg-dialogue")?.hidden === false;
    const speaking = this.game.speakingGuide === this._parent &&
      (this.game.talking || document.getElementById("task-dialog")?.open || rpgOpen);
    this.patrol.update(dt, nearPlayer || speaking);
    const { x, z } = this.patrol.position;
    const gy = this.game.getGroundHeight?.(x, z, this.groundY ?? 20)?.y ?? 0;
    this.groundY = gy;
    this._parent.SetPosition(new THREE.Vector3(x, gy, z));
    if (this.patrol.walking) this._parent.SetQuaternion(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.patrol.heading));
    this.syncModel();
    const action = this.patrol.walking ? this.actions.walk : this.actions.idle;
    if (action !== this.action) {
      action.reset().play();
      this.action.crossFadeTo(action, 0.2, false);
      this.action = action;
    }
    this.mixer.update(dt);
  }
}

class NPCController extends npc_entity.NPCController {
  _LoadModels() {
    if (this._params.skipAutoLoad) return;
    const name = this._params.resourceName.replace(".fbx", "");
    const start = () => {
      this._params.game.monsterModels.load(name).then(() => this.setMonster(name)).catch(error => {
        this._params.game.failed = true;
        this._params.game.fail(new Error(`Could not load ${name}. Reload to try again. ${error.message}`));
      });
    };
    if (typeof this._params.game?.waitForHeroReady === "function") {
      this._params.game.waitForHeroReady().then(start);
    } else {
      start();
    }
  }

  setMonster(name, elite = false) {
    if (this.kind === name && Boolean(this.elite) === elite) return;
    const { model, animations } = this._params.game.monsterModels.create(name);
    this._stateMachine._currentState?.Exit();
    this._stateMachine._currentState = null;
    if (this._target) {
      this._mixer.stopAllAction();
      this._mixer.uncacheRoot(this._target);
      this._params.game.monsterModels.release(this._target);
    }
    this.kind = name;
    this.elite = elite;
    this.profile = this._params.boss ? {
      ...MONSTERS.Cyclops, label: BOSS.name, health: 480, damage: 16,
      scale: 0.084, windup: 1.15, cooldown: 1,
    } : elite ? superMonsterProfile(name, this._params.game.map.id) : MONSTERS[name];
    this._target = model;
    const spawnIdx = this._params?.game?.enemies ? Math.max(0, this._params.game.enemies.indexOf(this._parent)) : 0;
    const sizeVar = typeof monsterSizeVariation === "function"
      ? monsterSizeVariation(spawnIdx, name, Boolean(elite), Boolean(this._params?.boss))
      : 1;
    this._sizeVariation = sizeVar;
    this._target.scale.setScalar(this.profile.scale * sizeVar);
    this._target.position.set(0, this.profile.hover || 0, 0);
    this._target.updateMatrixWorld?.(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const bSize = bounds.getSize(new THREE.Vector3());
    const topY = Number.isFinite(bounds.max?.y) ? bounds.max.y : (bSize.y + (this.profile.hover || 0));
    this.labelHeight = Math.max(8, Math.min(28, topY + 2.8));
    this._pickRadius = Math.max(3.4, Math.min(12, Math.max(bSize.x, bSize.y, bSize.z) * 0.55));
    this._centerYOffset = Math.max(1.6, Math.min(11, bSize.y * 0.52));
    applyMonsterTint(model, this.profile);
    if (elite) model.traverse(object => {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material?.emissive) {
          material.emissive.setHex(this.profile.color);
          material.emissiveIntensity = 0.16;
        }
      }
    });
    this._target.position.copy(this._parent._position);
    this._params.scene.add(model);
    this._mixer = new THREE.AnimationMixer(model);
    this._hasDeathAnim = Boolean(animations.hasDeathClip);
    this._deathProgress = 0;
    this._deathTiltAxis = "z";
    const game = this._params?.game;
    const spawnX = this._parent?._position?.x || 0;
    const spawnZ = this._parent?._position?.z || 0;
    const initGroundY = game?.getGroundHeight?.(spawnX, spawnZ, 20)?.y ?? (Number(this._parent?._position?.y) || 0);
    const flyAlt = this._getFlyingAltitude();
    const minFloor = game?.world?.terrain ? -8.5 : 0;
    this.groundY = Math.max(minFloor, initGroundY);
    this.posY = this.groundY + flyAlt;
    this.vy = 0;
    this.grounded = flyAlt <= 0;
    this._stallTime = 0;
    this._rampTarget = null;
    this._knockVx = 0;
    this._knockVz = 0;
    this._prevStepX = spawnX;
    this._prevStepZ = spawnZ;
    this._dropStartY = this.posY;
    this.jumpY = 0;
    this.jumpVy = 0;
    this._jumpCooldown = 1.2 + Math.random() * 2.4;
    this._syncFlyShadow(spawnX, this.groundY, spawnZ, flyAlt > 0 && Boolean(this._target?.visible));
    if (this._position?.set) this._position.set(spawnX, this.posY, spawnZ);
    if (this._parent?._position) this._parent._position.y = this.posY;
    delete this._animations.hit;
    for (const [state, source] of Object.entries(animations)) {
      if (!source || typeof source !== "object" || typeof source.clone !== "function") continue;
      const clip = source.clone();
      clip.name = state;
      this._animations[state] = { clip, action: this._mixer.clipAction(clip) };
    }
    this._stateMachine.SetState("idle");
    this._acceleration.z = this.profile.acceleration;
    this._OnPosition({ value: this._parent._position });
  }

  _OnPosition(message) {
    super._OnPosition(message);
    if (this._target && this.profile && this._stateMachine?._currentState?.Name !== "death") {
      const baseY = Number.isFinite(message?.value?.y) ? message.value.y : (this.posY || 0);
      const hoverOffset = this._isFlyingMonster() ? 0 : (this.profile.hover || 0);
      this._target.position.y = baseY + hoverOffset;
    }
  }

  _getFlyingAltitude() {
    if (this._params?.boss) return 0;
    const mapId = this._params?.game?.map?.id || "village";
    return typeof flyingAltitudeFor === "function"
      ? flyingAltitudeFor(this.kind, mapId, Boolean(this.elite))
      : 0;
  }

  _isFlyingMonster() {
    return this._getFlyingAltitude() > 0;
  }

  _syncFlyShadow(x, surfaceY, z, visible) {
    const scene = this._params?.scene || this._params?.game?.scene;
    if (!visible) {
      if (this._flyShadow) this._flyShadow.visible = false;
      return;
    }
    if (!scene || typeof THREE?.CircleGeometry !== "function") return;
    if (!this._flyShadow) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x0b1220,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20), mat);
      disc.rotation.x = -Math.PI / 2;
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(new THREE.RingGeometry(2.65, 3.05, 24), ringMat);
      halo.position.z = 0.02;
      disc.add(halo);
      scene.add(disc);
      this._flyShadow = disc;
    }
    this._flyShadow.visible = true;
    this._flyShadow.position.set(x, (Number(surfaceY) || 0) + 0.14, z);
  }

  _isHoveringMonster() {
    return Boolean(
      this._isFlyingMonster() ||
      this.profile?.bob ||
      (this.profile?.hover || 0) >= 0.8 ||
      /^(Bat|Bee|YellowDragon|Cthulhu|Shark|MantaRay)$/.test(this.kind || "")
    );
  }

  _isAgileMonster() {
    return /^(Frog|Spider|Wolf|Velociraptor|Chicken|Penguin|Pig|Crab|Mushroom|SkeletonRogue|Deer|Panda)$/.test(this.kind || "") ||
      this.profile?.behavior === "charger" || this.profile?.behavior === "assassin";
  }

  _maxJumpSpecs() {
    const isEliteOrBoss = Boolean(this.elite || this._params?.boss);
    if (isEliteOrBoss) return { maxJumpVy: 30, maxJumpH: 6.5, probeDist: 2.5 };
    if (this._isAgileMonster()) return { maxJumpVy: 30, maxJumpH: 6.5, probeDist: 2.2 };
    return { maxJumpVy: 26, maxJumpH: 5.5, probeDist: 2.2 };
  }

  _probeMonsterStep(from, to, maxStepUp = 1.6, maxJumpH = 6.5) {
    const game = this._params?.game;
    if (game?.physics?.probeStep) {
      return game.physics.probeStep(from, to, maxStepUp, maxJumpH);
    }
    const fromY = Number(from?.y) || 0;
    let surf = { y: 0, ny: 1, hit: false };
    if (typeof evaluateSurfaceHeight === "function" && game?.map) {
      surf = evaluateSurfaceHeight(game.map, to.x, to.z, fromY);
    } else if (game?.getGroundHeight) {
      surf = game.getGroundHeight(to.x, to.z, fromY);
    }
    const minFloor = game?.world?.terrain ? -8.5 : 0;
    const targetY = Math.max(minFloor, Number(surf?.y) || 0);
    const dy = targetY - fromY;
    const ny = Number.isFinite(surf?.ny) ? surf.ny : 1;
    if (game?.world?.canWalk && !game.world.canWalk(to.x, to.z) && targetY <= fromY + 0.2) {
      return { status: "blocked", y: targetY, dy, ny };
    }
    if (dy < -1.2) return { status: "drop", y: targetY, dy, ny };
    if (dy <= maxStepUp) return { status: "walkable", y: targetY, dy, ny };
    if (dy <= maxJumpH) return { status: "jumpable", y: targetY, dy, ny };
    return { status: "blocked", y: targetY, dy, ny };
  }

  _findBestRampTarget(curX, curY, curZ, playerY) {
    const game = this._params?.game;
    const ramps = game?.map?.ramps;
    if (!Array.isArray(ramps) || !ramps.length || typeof getRampFootPoint !== "function") return null;
    let best = null;
    let bestDist = 45;
    for (const ramp of ramps) {
      if (ramp.destroyed) continue;
      const yStart = Number(ramp.yStart) || 0;
      const yEnd = Number(ramp.yEnd) || 0;
      if (yEnd <= curY + 0.5) continue;
      if (yStart > curY + 1.8) continue;
      if (Math.abs(playerY - yEnd) >= Math.abs(playerY - curY)) continue;
      const foot = getRampFootPoint(ramp);
      const dist = Math.hypot(foot.x - curX, foot.z - curZ);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { x: foot.x, z: foot.z, y: foot.y, ramp, climbing: false };
      }
    }
    return best;
  }

  _isExcludedZone(x, z) {
    const game = this._params?.game;
    const map = game?.map;
    if (!map) return false;
    const limit = (map.limit || 165) - 2;
    if (Math.abs(x) > limit || Math.abs(z) > limit) return true;
    if (typeof isSafePosition === "function" && isSafePosition(map, x, z)) return true;
    if (map.id === "village" && typeof LAKE !== "undefined" && LAKE) {
      const bridgeHalfW = 3.2;
      const rx = Math.max(1, LAKE.rx || 20);
      const rz = Math.max(1, LAKE.rz || 14);
      const inEllipse = ((x - LAKE.x) / rx) ** 2 + ((z - LAKE.z) / rz) ** 2 < 1;
      if (inEllipse && Math.abs(x - LAKE.x) > bridgeHalfW) return true;
    }
    return false;
  }

  _canMoveHorizontal(x, z, curY, allowAirJump = false) {
    const game = this._params?.game;
    if (this._isExcludedZone(x, z)) return false;
    const hovering = this._isHoveringMonster();
    if (hovering) {
      if (typeof isMagicWaveClear === "function" && game?.map && this._parent?._position) {
        if (!isMagicWaveClear(game.map, { x: this._parent._position.x, y: curY + 1.5, z: this._parent._position.z }, { x, y: curY + 1.5, z })) {
          return false;
        }
      }
      if (game?.grid && typeof findMovementBlockers === "function") {
        if (findMovementBlockers(game.grid, this._parent, { x, y: curY, z }).length > 0) return false;
      }
      return true;
    }
    if (game?.world?.canWalk && !game.world.canWalk(x, z)) return false;
    if (game?.grid && typeof findMovementBlockers === "function") {
      if (findMovementBlockers(game.grid, this._parent, { x, y: curY, z }).length > 0) return false;
    }
    if (!allowAirJump) {
      const { maxJumpH } = this._maxJumpSpecs();
      const probe = this._probeMonsterStep(
        { x: this._parent._position.x, y: curY, z: this._parent._position.z },
        { x, z },
        1.6,
        maxJumpH,
      );
      if (probe.status === "blocked") return false;
      if (this.grounded && probe.status === "jumpable") return false;
    }
    return true;
  }

  _stepMonsterJump(dt, moving = false) {
    if (!this._target || !this.profile || !dt) return;
    if (this.profile.bob || (this.profile.hover || 0) >= 0.8) return;
    const prevY = this.jumpY || 0;
    if (prevY > 0 || (this.jumpVy || 0) > 0) {
      this.jumpY = Math.max(0, prevY + this.jumpVy * dt);
      this.jumpVy -= 52 * dt;
      if (this.jumpY <= 0 && this.jumpVy <= 0) {
        this.jumpY = 0;
        this.jumpVy = 0;
      }
      this._target.position.y = (this.posY || 0) + (this.profile.hover || 0) + this.jumpY;
      return;
    }
    this._jumpCooldown = Math.max(0, (this._jumpCooldown ?? 2.0) - dt);
    if (!moving || this._jumpCooldown > 0) return;
    const agile = this._isAgileMonster();
    const jumpPower = agile ? (16 + Math.random() * 4) : (12 + Math.random() * 3.5);
    this.jumpVy = this.elite ? jumpPower * 1.1 : jumpPower;
    this._jumpCooldown = agile ? (1.8 + Math.random() * 1.8) : (3.5 + Math.random() * 2.8);
  }

  _stepMonsterVertical(dt, moving = false, player = null) {
    if (!this._target || !this.profile || !dt) return;
    const game = this._params?.game;
    let curX = this._parent?._position?.x ?? this._position?.x ?? 0;
    let curZ = this._parent?._position?.z ?? this._position?.z ?? 0;
    if (!Number.isFinite(this.posY)) this.posY = Number(this._parent?._position?.y) || 0;
    if (!Number.isFinite(this.groundY)) this.groundY = this.posY;
    const playerY = Number(player?._position?.y) || 0;
    const hover = this.profile.hover || 0;

    if (this._isHoveringMonster()) {
      if (Math.abs(this._knockVx || 0) > 0.05 || Math.abs(this._knockVz || 0) > 0.05) {
        const kx = curX + (this._knockVx || 0) * dt;
        const kz = curZ + (this._knockVz || 0) * dt;
        const clearKnock = typeof isMagicWaveClear !== "function" || !game?.map ||
          isMagicWaveClear(game.map, { x: curX, y: (this.posY || 0) + 1.5, z: curZ }, { x: kx, y: (this.posY || 0) + 1.5, z: kz });
        if (!this._isExcludedZone(kx, kz) && clearKnock) {
          curX = kx;
          curZ = kz;
        } else {
          this._knockVx = 0;
          this._knockVz = 0;
        }
        const damp = Math.exp(-6 * dt);
        this._knockVx *= damp;
        this._knockVz *= damp;
      }
      const surf = game?.getGroundHeight?.(curX, curZ, Math.max((this.posY || 0) + 6, 48)) || { y: 0 };
      const minFloor = game?.world?.terrain ? -8.5 : 0;
      const surfaceY = Math.max(minFloor, Number(surf.y) || 0);
      this.groundY = surfaceY;
      const flyAlt = this._getFlyingAltitude();
      if (flyAlt > 0) {
        const minAirY = surfaceY + flyAlt;
        const maxAirY = Math.min(surfaceY + 26, 56);
        const desiredPosY = Math.min(maxAirY, Math.max(minAirY, playerY + Math.min(flyAlt * 0.55, 5.5)));
        const lerpT = 1 - Math.exp(-3.6 * Math.max(0, dt));
        this.posY = this.posY + (desiredPosY - this.posY) * lerpT;
        this.vy = 0;
        this.grounded = false;
        this._position?.set?.(curX, this.posY, curZ);
        this._parent?.SetPosition?.(this._position || { x: curX, y: this.posY, z: curZ });
        const bob = Math.sin((game?.clock?.elapsedTime || 0) * 3.1 + (curX * 0.1)) * 0.85;
        this._target.position.set(curX, this.posY + bob, curZ);
        this._syncFlyShadow(curX, surfaceY, curZ, Boolean(this._target?.visible));
      } else {
        const effHover = hover || 1.5;
        const desiredMeshY = Math.min(surfaceY + 14, Math.max(surfaceY + effHover, playerY + Math.min(effHover, 1.5)));
        const desiredPosY = Math.max(surfaceY, desiredMeshY - hover);
        const lerpT = 1 - Math.exp(-5 * Math.max(0, dt));
        this.posY = this.posY + (desiredPosY - this.posY) * lerpT;
        this.vy = 0;
        this.grounded = false;
        this._position?.set?.(curX, this.posY, curZ);
        this._parent?.SetPosition?.(this._position || { x: curX, y: this.posY, z: curZ });
        const bob = Math.sin((game?.clock?.elapsedTime || 0) * 7) * 0.35;
        this._target.position.set(curX, this.posY + hover + bob, curZ);
        this._syncFlyShadow(curX, surfaceY, curZ, false);
      }
      this._prevStepX = curX;
      this._prevStepZ = curZ;
      return;
    }

    // Apply residual knockback while airborne
    if (!this.grounded && (Math.abs(this._knockVx || 0) > 0.05 || Math.abs(this._knockVz || 0) > 0.05)) {
      const kx = curX + (this._knockVx || 0) * dt;
      const kz = curZ + (this._knockVz || 0) * dt;
      if (!this._isExcludedZone(kx, kz) && (!game?.world?.canWalk || game.world.canWalk(kx, kz))) {
        curX = kx;
        curZ = kz;
      } else {
        this._knockVx = 0;
        this._knockVz = 0;
      }
      const damp = Math.exp(-2.5 * dt);
      this._knockVx *= damp;
      this._knockVz *= damp;
    }

    // Stall detection for elevated player -> ramp seeking
    const prevX = Number.isFinite(this._prevStepX) ? this._prevStepX : curX;
    const prevZ = Number.isFinite(this._prevStepZ) ? this._prevStepZ : curZ;
    if (moving && player && playerY > this.posY + 1.5 && this.grounded) {
      const movedDist = Math.hypot(curX - prevX, curZ - prevZ);
      const expectedDist = Math.max(Math.abs(this._velocity?.z || 0), (this.profile.acceleration || 20) * 0.15) * dt;
      if (expectedDist > 0.04 && movedDist < expectedDist * 0.15) {
        this._stallTime = (this._stallTime || 0) + dt;
        if (this._stallTime >= 0.6) {
          this._rampTarget = this._findBestRampTarget(curX, this.posY, curZ, playerY);
          this._stallTime = 0;
        }
      } else {
        this._stallTime = Math.max(0, (this._stallTime || 0) - dt * 2);
      }
    } else if (!player || playerY <= this.posY + 1.0) {
      this._stallTime = 0;
      if (this._rampTarget && (!player || playerY <= this.posY + 1.0)) {
        this._rampTarget = null;
      }
    }

    const surf = game?.getGroundHeight?.(curX, curZ, this.posY) || { y: 0, ny: 1, hit: false };
    const minFloor = game?.world?.terrain ? -8.5 : 0;
    const groundY = Math.max(minFloor, Number(surf.y) || 0);
    this.groundY = groundY;

    if (this.grounded) {
      const dy = groundY - this.posY;
      if (dy >= -1.2 && dy <= 1.6) {
        const followT = Math.min(1, dt * 18);
        this.posY = Math.abs(dy) < 0.02 ? groundY : this.posY + dy * followT;
        this.vy = 0;
      } else if (this.posY - groundY > 1.2) {
        // Walked off a ledge -> begin falling (no fall damage)
        this.grounded = false;
        this.vy = 0;
        this._dropStartY = this.posY;
      } else if (dy > 1.6) {
        this.posY = groundY;
        this.vy = 0;
      }
    }

    if (!this.grounded) {
      this.vy = (this.vy || 0) - 52 * dt;
      let nextY = this.posY + this.vy * dt;
      const landSurf = game?.getGroundHeight?.(curX, curZ, nextY) || { y: 0 };
      const landY = Math.max(minFloor, Number(landSurf.y) || 0);
      this.groundY = landY;
      if (nextY <= landY && this.vy <= 0) {
        const dropHeight = (this._dropStartY ?? nextY) - landY;
        nextY = landY;
        this.vy = 0;
        this.grounded = true;
        this._knockVx = 0;
        this._knockVz = 0;
        if ((this.elite || this._params?.boss) && dropHeight > 2.5) {
          const dist = player ? Math.hypot(curX - player._position.x, curZ - player._position.z) : 10;
          game?.sound?.play?.("slam", dist);
          if (dist < 42) game?.juice?.triggerCameraKick?.({ amp: 0.9, pitch: 0.028 });
        }
        this._dropStartY = landY;
      }
      this.posY = Math.max(minFloor, nextY);
    }

    this._position?.set?.(curX, this.posY, curZ);
    this._parent?.SetPosition?.(this._position || { x: curX, y: this.posY, z: curZ });
    this._target.position.set(curX, this.posY + hover, curZ);
    this._prevStepX = curX;
    this._prevStepZ = curZ;
  }

  _UpdateDeathFall(dt) {
    if (!this._target || !this.profile) return;
    this._deathProgress = Math.min(1, (this._deathProgress || 0) + Math.max(0, dt) / 0.45);
    const ease = 1 - Math.pow(1 - this._deathProgress, 3);
    const hover = this.profile.hover || 0;
    const minFloor = this._params?.game?.world?.terrain ? -8.5 : 0;
    const groundY = Math.max(minFloor, Number.isFinite(this.groundY) ? this.groundY : (Number(this.posY) || 0));
    const startY = Number.isFinite(this._deathStartY) ? this._deathStartY : (groundY + hover);
    if (!this._hasDeathAnim) {
      // Smoothly topple/flip and settle onto the local surface for models lacking a baked death clip.
      this._target.rotation.order = "YXZ";
      const targetPitch = this.profile.deathPitch ?? 0;
      const targetRoll = this.profile.deathRoll ?? (Math.PI / 2);
      this._target.rotation.x = targetPitch * ease;
      this._target.rotation.z = targetRoll * ease;
      const restBase = this.profile.deathRestY ?? Math.min(hover, 0.45);
      const restY = groundY + (this.elite ? restBase * (this.profile.eliteScaleMultiplier ?? 2.3) : restBase);
      this._target.position.y = startY + (restY - startY) * ease;
    } else if (hover >= 1.2 || startY > groundY + 0.5) {
      // Flying/hovering or airborne monsters with a baked death clip still drop onto the surface below.
      const restY = groundY + (this.profile.deathRestY ?? 0.25);
      this._target.position.y = startY + (restY - startY) * ease;
    }
  }

  _OnAIWalk(dt) {
    const dirToPlayer = this._FindPlayer();
    const player = dirToPlayer.length() ? this.FindEntity("player") : null;
    const isAerial = this._isFlyingMonster();
    if (this.profile.ranged || isAerial) {
      const distXZ = player
        ? Math.hypot(this._parent._position.x - player._position.x, this._parent._position.z - player._position.z)
        : Infinity;
      const holdDist = isAerial ? 22 : (this.profile.range || 24) * 0.85;
      const holdPosition = !(this.profile.acceleration > 0) ||
        !player || distXZ <= holdDist;
      if (holdPosition) {
        this._velocity.set(0, 0, 0);
        this._input._keys.forward = false;
        if (player) {
          this._target.lookAt(player._position.x, this._target.position.y, player._position.z);
          this._parent.SetQuaternion(this._target.quaternion);
        }
        return;
      }
    }

    const velocity = this._velocity;
    const frameDecel = new THREE.Vector3(
      velocity.x * this._decceleration.x,
      velocity.y * this._decceleration.y,
      velocity.z * this._decceleration.z,
    );
    frameDecel.multiplyScalar(dt);
    frameDecel.z = Math.sign(frameDecel.z) * Math.min(Math.abs(frameDecel.z), Math.abs(velocity.z));
    velocity.add(frameDecel);

    const controlObject = this._target;
    this._input._keys.forward = false;
    this._input._keys.space = false;

    if (dirToPlayer.length() === 0 || !player) {
      return;
    }

    const curX = this._parent._position.x;
    const curY = Number.isFinite(this.posY) ? this.posY : (this._parent._position.y || 0);
    const curZ = this._parent._position.z;
    const playerY = player._position.y || 0;

    // Determine steering vector (from target toward self for lookAt convention used in npc-entity.js)
    let steerDir = dirToPlayer;
    if (this._rampTarget && !this._isHoveringMonster()) {
      const rt = this._rampTarget;
      const ramp = rt.ramp;
      const distFoot = Math.hypot(rt.x - curX, rt.z - curZ);
      if (curY >= (ramp.yEnd || 0) - 0.5 || playerY <= curY + 1.0) {
        this._rampTarget = null;
      } else {
        if (distFoot < 3.0) rt.climbing = true;
        if (rt.climbing) {
          let rdx = 0, rdz = 0;
          if (ramp.dir === "N") rdz = -1;
          else if (ramp.dir === "S") rdz = 1;
          else if (ramp.dir === "E") rdx = 1;
          else if (ramp.dir === "W") rdx = -1;
          steerDir = new THREE.Vector3(-rdx, 0, -rdz).normalize();
        } else {
          steerDir = new THREE.Vector3(curX - rt.x, 0, curZ - rt.z).normalize();
        }
      }
    }

    this._input._keys.forward = true;
    velocity.z += this._acceleration.z * dt;

    const m = new THREE.Matrix4();
    m.lookAt(new THREE.Vector3(0, 0, 0), steerDir, new THREE.Vector3(0, 1, 0));
    const rot = new THREE.Quaternion().setFromRotationMatrix(m);
    controlObject.quaternion.copy(rot);

    const forwardDir = new THREE.Vector3(0, 0, 1).applyQuaternion(rot).normalize();
    const stepDist = velocity.z * dt;
    const hovering = this._isHoveringMonster();

    // Forward ledge-jump probe for ground monsters chasing an elevated player
    if (!hovering && this.grounded && playerY > curY + 1.2) {
      const { maxJumpVy, maxJumpH, probeDist } = this._maxJumpSpecs();
      const probe = this._probeMonsterStep(
        { x: curX, y: curY, z: curZ },
        { x: curX + forwardDir.x * probeDist, z: curZ + forwardDir.z * probeDist },
        1.6,
        maxJumpH,
      );
      if (probe.status === "jumpable") {
        const dy = Math.max(0.5, probe.dy);
        this.vy = Math.min(maxJumpVy, Math.sqrt(2 * 52 * (dy + 1.2)));
        this.grounded = false;
        this._dropStartY = curY;
      }
    }

    const candX = curX + forwardDir.x * stepDist;
    const candZ = curZ + forwardDir.z * stepDist;
    const allowAirJump = !hovering && !this.grounded && (this.vy || 0) > -6;

    let finalX = curX;
    let finalZ = curZ;
    let moved = false;

    if (this._canMoveHorizontal(candX, candZ, curY, allowAirJump)) {
      finalX = candX;
      finalZ = candZ;
      moved = true;
    } else if (!hovering) {
      // ±60° tangential wall-slide fallback
      const slideAngles = [Math.PI / 3, -Math.PI / 3];
      for (const ang of slideAngles) {
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const sx = forwardDir.x * cos - forwardDir.z * sin;
        const sz = forwardDir.x * sin + forwardDir.z * cos;
        const tx = curX + sx * stepDist * 0.75;
        const tz = curZ + sz * stepDist * 0.75;
        if (this._canMoveHorizontal(tx, tz, curY, allowAirJump)) {
          finalX = tx;
          finalZ = tz;
          moved = true;
          break;
        }
      }
    }

    if (!moved) {
      this._velocity.set(0, 0, 0);
      this._input._keys.forward = false;
      this._parent.SetQuaternion(controlObject.quaternion);
      return;
    }

    this._position.set(finalX, curY, finalZ);
    controlObject.position.set(finalX, curY + (this._isFlyingMonster() ? 0 : (this.profile.hover || 0)), finalZ);
    this._parent.SetPosition(this._position);
    this._parent.SetQuaternion(controlObject.quaternion);
  }

  _UpdateAI(dt) {
    const attack = this.GetComponent("EnemyAttackController");
    if (attack && attack.remaining !== null) return;
    super._UpdateAI(dt);
  }

  _UpdateFromServer(dt) {
    const srv = this._mpServerState;
    if (!srv) return;
    const health = this.GetComponent("HealthComponent");
    if (!srv.alive) {
      if (health) health._health = 0;
      if (this._stateMachine?._currentState?.Name !== "death") {
        this._deathProgress = 0;
        this._deathStartY = this._target?.position?.y ?? ((this.posY || 0) + (this.profile?.hover || 0));
        this._stateMachine.SetState("death");
      }
      if (this._hasDeathAnim || this._deathProgress < 0.15) {
        this._mixer?.update?.(dt);
      }
      this._UpdateDeathFall(dt);
      return;
    }
    if (this._deathProgress > 0) {
      this._deathProgress = 0;
      this._deathStartY = undefined;
      if (this._target) {
        this._target.rotation.x = 0;
        this._target.rotation.z = 0;
      }
    }
    if (health) {
      if (Number.isFinite(Number(srv.maxHp))) health._maxHealth = Math.max(1, srv.maxHp);
      if (Number.isFinite(Number(srv.hp))) health._health = Math.max(1, srv.hp);
    }
    if (this._target) this._target.visible = true;
    const safeDt = Math.max(0, dt);
    const blend = 1 - Math.exp(-12 * safeDt);
    const blendY = 1 - Math.exp(-16 * safeDt);
    const curX = this._parent._position.x;
    const curY = Number(this._parent._position.y) || 0;
    const curZ = this._parent._position.z;
    const targetY = Number(srv.y) || 0;
    const nx = curX + (srv.x - curX) * blend;
    const ny = Math.abs(targetY - curY) > 15 ? targetY : curY + (targetY - curY) * blendY;
    const nz = curZ + (srv.z - curZ) * blend;
    this.posY = ny;
    this.groundY = ny;
    this._position.set(nx, ny, nz);
    this._parent.SetPosition(this._position);
    const hover = this.profile?.hover || 0;
    if (this._target) {
      this._target.position.set(nx, ny + hover, nz);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Number(srv.yaw) || 0);
      this._target.quaternion.slerp(q, blend);
      this._parent.SetQuaternion(this._target.quaternion);
    }
    const desired = srv.state === "attack" ? "attack" : srv.state === "walk" ? "walk" : "idle";
    if (this._stateMachine?._currentState?.Name !== desired && this._animations?.[desired]) {
      this._stateMachine.SetState(desired);
    }
    this._mixer?.update?.(dt);
    if ((this.profile?.bob || this.kind === "Bat") && this._target && health?.IsAlive()) {
      this._target.position.y = ny + hover + Math.sin(this._params.game.clock.elapsedTime * 7) * 0.35;
    } else if (health?.IsAlive() && targetY <= 0.05 && ny <= 0.05) {
      this._stepMonsterJump(dt, desired === "walk" || desired === "attack");
    } else {
      this.jumpY = 0;
      this.jumpVy = 0;
    }
  }

  Update(dt) {
    if (this._params.game.traveling) return;
    if (this.parried > 0) this.parried = Math.max(0, this.parried - dt);
    if (this.magicSlow > 0) {
      this.magicSlow = Math.max(0, this.magicSlow - dt);
      dt *= 0.4;
    }
    if (this._params.game.isCoopMonstersActive?.() && this._mpServerState) {
      const synced = this._params.game.guardMultiplayer
        ? this._params.game.guardMultiplayer("npcSync", () => {
          this._UpdateFromServer(dt);
          return true;
        }, false)
        : (this._UpdateFromServer(dt), true);
      if (synced) return;
    }
    if (this._stateMachine?._currentState?.Name === "death") {
      if (this._hasDeathAnim || this._deathProgress < 0.15) {
        this._mixer?.update?.(dt);
      }
      this._UpdateDeathFall(dt);
      return;
    }
    super.Update(dt);
    if (this.GetComponent("HealthComponent")?.IsAlive?.()) {
      const moving = this._stateMachine?._currentState?.Name === "walk" ||
        this._stateMachine?._currentState?.Name === "attack" ||
        Math.hypot(this._velocity?.x || 0, this._velocity?.z || 0) > 1;
      const player = this.FindEntity?.("player") || this._params?.game?.player || null;
      this._stepMonsterVertical(dt, moving, player);
      const game = this._params?.game;
      const flinchId = this._parent?._mpMonsterId ?? this._parent?.Name ?? this._parent;
      if (game?.juice && this._target?.quaternion && flinchId !== undefined && flinchId !== null) {
        const flinch = game.juice.getHitFlinch(flinchId, dt);
        const active = Math.abs(flinch.pitch) > 1e-4 || Math.abs(flinch.roll) > 1e-4;
        if (active && typeof THREE?.Euler === "function" && typeof THREE?.Quaternion === "function") {
          if (this._parent?._rotation) this._target.quaternion.copy(this._parent._rotation);
          const qFlinch = new THREE.Quaternion().setFromEuler(new THREE.Euler(flinch.pitch, 0, flinch.roll, "YXZ"));
          this._target.quaternion.multiply(qFlinch);
          this._flinchApplied = true;
        } else if (this._flinchApplied) {
          if (this._parent?._rotation) this._target.quaternion.copy(this._parent._rotation);
          this._flinchApplied = false;
        }
      }
    }
  }

  _OnDeath() {
    if (this._stateMachine._currentState?.Name === "death") return;
    if (this._flinchApplied && this._target?.quaternion && this._parent?._rotation) {
      this._target.quaternion.copy(this._parent._rotation);
    }
    this._flinchApplied = false;
    this._syncFlyShadow(0, 0, 0, false);
    this._deathProgress = 0;
    this._deathStartY = this._target?.position?.y ?? ((this.posY || 0) + (this.profile?.hover || 0));
    const px = this._parent?._position?.x ?? 0;
    const pz = this._parent?._position?.z ?? 0;
    const surf = this._params?.game?.getGroundHeight?.(px, pz, (this.posY || 0) + 2);
    if (surf && Number.isFinite(surf.y)) this.groundY = Math.max(0, surf.y);
    this._stateMachine.SetState("death");
    this._params.game.sound.play("death");
    if (this._params.game.isCoopMonstersActive?.()) return;
    if (this._temporaryMinion) {
      this._params.game.scheduleTempEnemyRemoval?.(this._parent);
      return;
    }
    this._params.game.defeated++;
    document.getElementById("defeated").textContent = this._params.game.defeated;
    this._params.game.onMonsterDefeated?.(this._parent._position);
    this._params.game.grade(this.GetComponent("HealthComponent").deathGradeBatch);
    if (this.profile?.behavior === "splitter" && !this._isSplitChild) {
      this._params.game.spawnSplitlings?.(this._parent, this.profile.splitKind || this.kind);
    }
    if (this._params.boss) this._params.game.rewardBoss();
    else this._params.game.respawns.schedule(this._parent);
  }

  _FindIntersections(position) {
    const map = this._map || this._params?.world?.map || this._params?.game?.map || null;
    const curY = Number.isFinite(this.posY) ? this.posY : (Number.isFinite(this.jumpY) ? this.jumpY : (Number(this._parent?._position?.y) || 0));
    let stepBlocked = false;
    if (typeof evaluateSurfaceHeight === "function" && map) {
      const nextSurf = evaluateSurfaceHeight(map, position.x, position.z, curY);
      if (nextSurf && nextSurf.y - curY > 1.6) stepBlocked = true;
    }
    const candidate = { x: position.x, y: curY, z: position.z };
    const blocked = !stepBlocked && clearShot(this._parent._position, position, (x, z) => this._params.world.canWalk(x, z)) ?
      findMovementBlockers(this._params.game.grid, this._parent, candidate) : [true];
    if (blocked.length) {
      this._velocity?.set(0, 0, 0);
      if (this._target) this._parent.SetQuaternion?.(this._target.quaternion);
    }
    return blocked;
  }

  _FindPlayer() {
    const player = this.FindEntity("player");
    if (!player?._position) return new THREE.Vector3();
    if (this._params.boss && Math.hypot(player._position.x - BOSS.x, player._position.z - BOSS.z) > 28) {
      return new THREE.Vector3();
    }
    if (isSafePosition(this._params.game.map, player._position.x, player._position.z) ||
        this._params.game.isInVoiceTask?.()) {
      return new THREE.Vector3();
    }
    const aggroDist = this._isFlyingMonster() ? 54 : 36;
    if (Math.hypot(player._position.x - this._parent._position.x, player._position.z - this._parent._position.z) > aggroDist) {
      return new THREE.Vector3();
    }
    return super._FindPlayer();
  }
}

class EnemyAttackController extends entity.Component {
  constructor(game, boss = false) {
    super(); this.game = game; this.boss = boss; this.remaining = null; this.cooldown = 0;
  }

  InitComponent() {
    this.ring = this.game.world.mesh(new THREE.RingGeometry(5, 5.5, 32),
      new THREE.MeshBasicMaterial({ color: 0xffb95e, transparent: true, opacity: 0.7,
        side: THREE.DoubleSide, depthWrite: false }), 0, 0.12, 0);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(), new THREE.Vector3(),
    ]), new THREE.LineBasicMaterial({ color: 0xe7ee7c }));
    this.aimLine.visible = false;
    this.game.scene.add(this.aimLine);
  }

  reset() {
    this.remaining = null; this.cooldown = 1; this.ring.visible = false;
    this.aimLine.visible = false;
    this.aim = null;
    this.bombPos = null;
    this.chargeTarget = null;
    this.voidCooldown = 0;
  }

  updateSuperLabel(controller, health) {
    const isBoss = Boolean(controller.elite || controller._params?.boss || this.boss);
    const nearPlayer = !this.game?.player?._position || !this._parent?._position ||
      typeof this._parent._position.distanceTo !== "function" ||
      this._parent._position.distanceTo(this.game.player._position) <= 95;
    const visible = Boolean(isBoss && nearPlayer && controller._target?.visible && health.IsAlive());
    if (!visible) {
      if (this.superLabel) this.superLabel.visible = false;
      return;
    }
    if (!this.superLabel) {
      const canvas = document.createElement("canvas");
      canvas.width = 512; canvas.height = 160;
      const texture = new THREE.CanvasTexture(canvas);
      texture.encoding = THREE.sRGBEncoding;
      this.superLabel = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture, transparent: true, depthWrite: false, depthTest: false, fog: false,
      }));
      this.superLabel.renderOrder = 20;
      this.superLabel.scale.set(16, 5, 1);
      this.game.scene.add(this.superLabel);
    }
    this.superLabel.visible = true;
    this.superLabel.position.copy(this._parent._position);
    this.superLabel.position.y = (this._parent._position.y || 0) + (controller.labelHeight ?? 16);
    const badge = controller.elite ? "SUPER MONSTER" : "REGION BOSS";
    const title = `${badge}|${controller.profile.label}: ${Math.ceil(health._health)} / ${health._maxHealth} HP`;
    if (this.superLabel.userData.title === title) return;
    this.superLabel.userData.title = title;
    const canvas = this.superLabel.material.map.image, ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#161e2df2";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = controller.elite ? "#ff9900" : "#c084fc"; ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 154);
    ctx.textAlign = "center";
    ctx.fillStyle = controller.elite ? "#ffb454" : "#e9d5ff"; ctx.font = "bold 28px sans-serif";
    ctx.fillText(badge, 256, 38);
    ctx.fillStyle = "#ffffff"; ctx.font = "bold 32px sans-serif";
    ctx.fillText(controller.profile.label, 256, 78);
    ctx.fillStyle = "#3c4350"; ctx.fillRect(24, 92, 464, 18);
    ctx.fillStyle = controller.elite ? "#ff684f" : "#c084fc";
    ctx.fillRect(24, 92, 464 * Math.max(0, Math.min(1, health._health / Math.max(1, health._maxHealth))), 18);
    ctx.fillStyle = "#ffffff"; ctx.font = "22px sans-serif";
    ctx.fillText(`${Math.ceil(health._health)} / ${health._maxHealth} HP`, 256, 140);
    this.superLabel.material.map.needsUpdate = true;
  }

  Update(dt) {
    const health = this.GetComponent("HealthComponent");
    const controller = this.GetComponent("NPCController");
    const player = this.game.player;
    this.updateSuperLabel(controller, health);
    if (this.game.isCoopMonstersActive?.()) {
      if (this.remaining !== null) {
        this.remaining -= dt;
        const surfY = this.game.getGroundHeight?.(this._parent._position.x, this._parent._position.z, this._parent._position.y || 0)?.y ?? (this._parent._position.y || 0);
        this.ring.position.set(this._parent._position.x, surfY + 0.14, this._parent._position.z);
        this.ring.material.color.setHex(this.remaining < 0.3 ? 0xff4c4c : 0xffb95e);
        if (this.remaining <= 0) {
          this.remaining = null;
          this.ring.visible = false;
          this.aimLine.visible = false;
        }
      }
      return;
    }
    if (this.game.traveling || !controller._stateMachine._currentState || !health.IsAlive() ||
        !player.GetComponent("HealthComponent").IsAlive()) { this.reset(); return; }
    const profile = controller.profile;
    const behavior = profile.behavior || (profile.ranged ? "ranged" : "melee");
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.summonCooldown = Math.max(0, (this.summonCooldown || 0) - dt);
    this.spawnCooldown = Math.max(0, (this.spawnCooldown || 0) - dt);
    this.voidCooldown = Math.max(0, (this.voidCooldown || 0) - dt);
    const selfPos = this._parent._position;
    const selfY = Number(selfPos.y) || 0;
    const playerY = Number(player._position.y) || 0;
    const distXZ = Math.hypot(player._position.x - selfPos.x, player._position.z - selfPos.z);
    const dy = Math.abs(playerY - selfY);
    const isAerial = Boolean(controller._isFlyingMonster?.());
    const isRangedLike = Boolean(isAerial || profile.ranged || behavior === "ranged" || behavior === "bomber" || behavior === "artillery" || behavior === "spawner");
    const isBossOrElite = Boolean(controller.elite || controller._params?.boss || this.boss);
    const maxAttackDy = isAerial ? 36 : (isRangedLike ? 18 : (isBossOrElite ? 5.5 : 4.2));
    const effectiveRange = isAerial ? Math.max(profile.range || 24, 34) : profile.range;
    const distance = distXZ;
    const safe = isSafePosition(this.game.map, player._position.x, player._position.z) ||
      Boolean(this.game.isInVoiceTask?.());
    if (safe) { this.reset(); return; }
    if (behavior === "spawner" && this.spawnCooldown <= 0 && distance <= 30 && dy <= 18) {
      const spawned = this.game.spawnSummonedAdd?.(this._parent, profile.spawnKind || "Skull");
      if (spawned) {
        this.spawnCooldown = 9.0;
        this.game.magicEffects?.spawn("seal", this._parent._position,
          { range: 4.5, duration: 0.7, color: profile.emissive || 0x8b5cf6, cinematic: false, ownerId: "enemy" }, 1);
      }
    }
    if (behavior === "summoner" && this.summonCooldown <= 0 && distance <= 32) {
      const allies = (this.game.enemies || []).filter(actor => {
        if (actor === this._parent || actor._active === false) return false;
        const hp = actor.GetComponent?.("HealthComponent");
        return hp?.IsAlive?.() && hp._health < hp._maxHealth &&
          actor._position.distanceTo(this._parent._position) <= 22;
      });
      if (allies.length) {
        this.summonCooldown = 5.5;
        this.game.magicEffects?.spawn("ward", this._parent._position,
          { range: 12, duration: 0.7, color: profile.emissive || 0x3a9ec9, cinematic: false, ownerId: "enemy" }, 1);
        for (const ally of allies) {
          const hp = ally.GetComponent("HealthComponent");
          const heal = Math.max(5, Math.round(hp._maxHealth * 0.12));
          hp._health = Math.min(hp._maxHealth, hp._health + heal);
          this.game.feedback?.show(ally._position.clone().add(new THREE.Vector3(0, 7, 0)), `+${heal}`, "#7dffd0");
        }
      }
    }
    const clear = () => (typeof isMagicWaveClear === "function" && this.game.map
      ? isMagicWaveClear(this.game.map, this._parent._position, player._position)
      : clearShot(this._parent._position, player._position, (x, z) => this.game.world.canWalk(x, z)));
    const surfaceAt = (x, z, fromY) => this.game.getGroundHeight?.(x, z, fromY)?.y ?? fromY;
    if (this.remaining === null) {
      if (this.cooldown > 0 || dy > maxAttackDy || !clear()) return;
      if (distance > effectiveRange) {
        const canBlink = (controller.elite && this.game.map?.id === "dungeon" && distance <= 22) ||
          (profile.element === "void" && distance <= 20 && (this.voidCooldown || 0) <= 0);
        if (canBlink) {
          const dx = this._parent._position.x - player._position.x;
          const dz = this._parent._position.z - player._position.z;
          const stepX = player._position.x + dx / (distance || 1) * 4.5;
          const stepZ = player._position.z + dz / (distance || 1) * 4.5;
          const blinkY = surfaceAt(stepX, stepZ, playerY);
          if (this.game.world.canWalk(stepX, stepZ) &&
              (!this.game.grid || findMovementBlockers(this.game.grid, this._parent, { x: stepX, y: blinkY, z: stepZ }).length === 0)) {
            const blinkColor = profile.emissive || profile.color || 0x6b2fd9;
            this.game.magicEffects?.spawn("seal", this._parent._position, { range: 3.5, color: blinkColor, cinematic: false, ownerId: "enemy" }, 1);
            controller.posY = blinkY;
            controller.groundY = blinkY;
            controller.vy = 0;
            controller.grounded = true;
            controller._position?.set?.(stepX, blinkY, stepZ);
            controller._target?.position?.set?.(stepX, blinkY + (controller.profile.hover || 0), stepZ);
            this._parent.SetPosition?.(controller._position || { x: stepX, y: blinkY, z: stepZ });
            this.game.magicEffects?.spawn("seal", this._parent._position, { range: 3.5, color: blinkColor, cinematic: false, ownerId: "enemy" }, 1);
            if (profile.element === "void") this.voidCooldown = 5.0;
          } else return;
        } else return;
      }
      this.remaining = profile.windup;
      this._glintFired = false;
      const cue = { Yeti: "yeti", Cactus: "cactus", Bat: "bat", Cthulhu: "yeti", Trex: "yeti", FoundryMech: "cactus" }[controller.kind];
      if (cue) this.game.sound.play(cue, distance);
      this.aim = { x: player._position.x, y: playerY, z: player._position.z };
      const isTargetedBlast = behavior === "bomber" || behavior === "artillery";
      const bombSurfY = isTargetedBlast ? surfaceAt(player._position.x, player._position.z, playerY) : 0;
      this.bombPos = isTargetedBlast ? { x: player._position.x, y: bombSurfY, z: player._position.z } : null;
      this.chargeTarget = null;
      controller._velocity.set(0, 0, 0);
      controller._stateMachine.SetState("attack");
      const curSelfY = Number(this._parent._position.y) || 0;
      if (isTargetedBlast) {
        this.ring.position.set(this.bombPos.x, this.bombPos.y + 0.14, this.bombPos.z);
        this.ring.scale.setScalar(Math.max(1.0, (profile.reach || 5.5) / 5.5));
      } else {
        const ringY = surfaceAt(this._parent._position.x, this._parent._position.z, curSelfY);
        this.ring.position.set(this._parent._position.x, ringY + 0.14, this._parent._position.z);
        this.ring.scale.setScalar(profile.ranged || behavior === "spawner" ? 0.7 : profile.reach / 5.5);
      }
      this.ring.visible = true;
      if (behavior === "puller") {
        this.game.magicEffects?.spawn("ward", this._parent._position,
          { range: Math.max(8, profile.range || 10), duration: profile.windup, color: profile.emissive || 0x168aad, cinematic: false, ownerId: "enemy" }, 1);
      }
      if (isAerial || profile.ranged || behavior === "charger" || behavior === "artillery" || behavior === "spawner") {
        let tx = this.aim.x, tz = this.aim.z, ty = this.aim.y;
        if (!isAerial && behavior === "charger") {
          const dx = this.aim.x - this._parent._position.x;
          const dz = this.aim.z - this._parent._position.z;
          const len = Math.hypot(dx, dz) || 1;
          const dashLen = Math.min(12, Math.max(6, profile.range + 2));
          tx = this._parent._position.x + (dx / len) * dashLen;
          tz = this._parent._position.z + (dz / len) * dashLen;
          ty = surfaceAt(tx, tz, curSelfY);
          this.chargeTarget = { x: tx, y: ty, z: tz, dx: dx / len, dz: dz / len, dashLen };
        }
        const points = this.aimLine.geometry.attributes.position;
        points.setXYZ(0, this._parent._position.x, curSelfY + 1.5, this._parent._position.z);
        points.setXYZ(1, tx, ty + 1.5, tz);
        points.needsUpdate = true;
        this.aimLine.geometry.computeBoundingSphere();
        this.aimLine.visible = true;
      }
    } else {
      this.remaining -= dt;
      const isTargetedBlast = behavior === "bomber" || behavior === "artillery";
      const ringPosX = isTargetedBlast && this.bombPos ? this.bombPos.x : this._parent._position.x;
      const ringPosZ = isTargetedBlast && this.bombPos ? this.bombPos.z : this._parent._position.z;
      const ringPosY = isTargetedBlast && this.bombPos
        ? (this.bombPos.y || 0) + 0.14
        : surfaceAt(this._parent._position.x, this._parent._position.z, selfY) + 0.14;
      this.ring.position.set(ringPosX, ringPosY, ringPosZ);
      const isHeavyTelegraph = Boolean(controller.kind === "Yeti" || controller.elite || controller._params?.boss || isTargetedBlast);
      const windupTotal = Math.max(0.25, Number(profile.windup) || 0.9);
      const inParryWindow = this.remaining > 0 && this.remaining <= 0.28;
      if (isHeavyTelegraph && this.remaining > 0) {
        this.game.animeCombatFx?.updateTelegraphFill?.({
          visible: true,
          x: ringPosX,
          y: ringPosY + 0.04,
          z: ringPosZ,
          radius: Math.max(4.5, profile.reach || 5.5),
          progress: 1 - Math.max(0, this.remaining) / windupTotal,
          parryWindow: inParryWindow,
        });
      } else if (this.remaining <= 0) {
        this.game.animeCombatFx?.updateTelegraphFill?.({ visible: false });
      }
      if (inParryWindow && !this._glintFired && !profile.ranged) {
        this._glintFired = true;
        this.game.animeCombatFx?.spawnParryGlint?.({
          x: this._parent._position.x,
          y: (this._parent._position.y || 0) + (controller._params?.boss || controller.elite ? 5.2 : 3.4),
          z: this._parent._position.z,
          color: isHeavyTelegraph ? 0xfef08a : 0xbae6fd,
          ringColor: isHeavyTelegraph ? 0xff4d6d : 0x38bdf8,
        });
      }
      if (behavior === "puller" && this.remaining > 0 && !this.game.dodge?.active &&
          distance > 3.2 && distance <= (profile.range || 11) + 4 && dy <= maxAttackDy) {
        const pullStep = Math.min(distance - 3.0, 8.0 * dt);
        const pullDx = ((this._parent._position.x - player._position.x) / (distance || 1)) * pullStep;
        const pullDz = ((this._parent._position.z - player._position.z) / (distance || 1)) * pullStep;
        const px = player._position.x + pullDx;
        const pz = player._position.z + pullDz;
        if (!isSafePosition(this.game.map, px, pz) &&
            (!this.game.grid || findMovementBlockers(this.game.grid, player, { x: px, y: playerY, z: pz }, player._position).length === 0)) {
          const playerCtrl = player.GetComponent?.("BasicCharacterController");
          const yOffset = playerCtrl?._heroProfile?.yOffset || 0;
          if (this.game.physics?.movePlayer) {
            const res = this.game.physics.movePlayer(pullDx, pullDz, dt, this.game.world);
            if (playerCtrl) {
              playerCtrl.jumpY = res.y;
              playerCtrl.jumpVy = res.vy;
              playerCtrl.jumpGrounded = res.grounded;
              playerCtrl._groundY = res.grounded ? res.y : surfaceAt(res.x, res.z, res.y);
              playerCtrl._position?.set?.(res.x, res.y, res.z);
              playerCtrl._target?.position?.set?.(res.x, res.y + yOffset, res.z);
            }
            player._position.set?.(res.x, res.y, res.z);
            player.SetPosition?.(player._position);
          } else if (this.game.world.canWalk(px, pz)) {
            const nextY = surfaceAt(px, pz, playerY);
            player._position.x = px;
            player._position.y = nextY;
            player._position.z = pz;
            if (playerCtrl) {
              playerCtrl.jumpY = nextY;
              playerCtrl._groundY = nextY;
              playerCtrl._position?.set?.(px, nextY, pz);
              playerCtrl._target?.position?.set?.(px, nextY + yOffset, pz);
            }
            player.SetPosition?.(player._position);
          }
        }
      }
      this.ring.material.color.setHex(this.remaining < 0.3 ? 0xff4c4c : behavior === "puller" ? 0x56cfe1 : 0xffb95e);
      if (this.remaining <= 0) {
        const chill = Boolean((controller.elite && this.game.map?.id === "mountains") || profile.element === "frost");
        const burn = profile.element === "fire";
        const poison = profile.element === "poison";
        if (isAerial || profile.ranged || behavior === "spawner") {
          const fired = controller.elite && this.game.spikes.fireFan
            ? this.game.spikes.fireFan(this._parent._position, this.aim, health._params.strength, this._parent)
            : this.game.spikes.fire(this._parent._position, this.aim, health._params.strength, this._parent);
          if (fired) this.game.sound.play("spike", distance);
        } else if (behavior === "charger" && this.chargeTarget) {
          const start = this._parent._position.clone();
          const pos = start.clone();
          const steps = Math.ceil(this.chargeTarget.dashLen / 0.5);
          for (let i = 0; i < steps; i++) {
            const nx = pos.x + this.chargeTarget.dx * 0.5;
            const nz = pos.z + this.chargeTarget.dz * 0.5;
            const ny = surfaceAt(nx, nz, pos.y);
            if (ny - pos.y > 1.6 || !this.game.world.canWalk(nx, nz) ||
                (this.game.grid && findMovementBlockers(this.game.grid, this._parent, { x: nx, y: ny, z: nz }, pos).length)) break;
            pos.set(nx, ny, nz);
          }
          controller.posY = pos.y;
          controller.groundY = pos.y;
          controller.vy = 0;
          controller.grounded = true;
          controller._position?.set?.(pos.x, pos.y, pos.z);
          controller._target?.position?.set?.(pos.x, pos.y + (controller.profile.hover || 0), pos.z);
          this._parent.SetPosition?.(pos);
          if (burn) this.game.magicEffects?.spawn("ward", pos,
            { range: profile.reach || 5.5, duration: 0.55, color: profile.emissive || 0xd95f18, cinematic: false, ownerId: "enemy" }, 1);
          const segX = pos.x - start.x, segZ = pos.z - start.z;
          const segLenSq = segX * segX + segZ * segZ || 1;
          const t = Math.max(0, Math.min(1, ((player._position.x - start.x) * segX + (player._position.z - start.z) * segZ) / segLenSq));
          const segY = (start.y || 0) + ((pos.y || 0) - (start.y || 0)) * t;
          const hitDist = Math.hypot(player._position.x - (start.x + segX * t), player._position.z - (start.z + segZ * t));
          if (hitDist <= Math.max(3.5, profile.reach || 4.5) && Math.abs(playerY - segY) <= 4.0) {
            player.Broadcast({
              topic: "health.damage", value: health._params.strength, attacker: this._parent, chill, burn, poison,
            });
          }
        } else if (isTargetedBlast && this.bombPos) {
          const blastRadius = Math.max(5.5, profile.reach || 5.5);
          const targets = [this.bombPos];
          if (behavior === "artillery" && controller.elite) {
            const angle = Math.atan2(this.bombPos.z - this._parent._position.z, this.bombPos.x - this._parent._position.x) + Math.PI / 2;
            targets.push(
              { x: this.bombPos.x + Math.cos(angle) * 7, y: this.bombPos.y, z: this.bombPos.z + Math.sin(angle) * 7 },
              { x: this.bombPos.x - Math.cos(angle) * 7, y: this.bombPos.y, z: this.bombPos.z - Math.sin(angle) * 7 },
            );
          }
          let hitPlayer = false;
          for (const pt of targets) {
            const ptY = surfaceAt(pt.x, pt.z, pt.y ?? playerY);
            const blastPos = typeof THREE !== "undefined" ? new THREE.Vector3(pt.x, ptY, pt.z) : { x: pt.x, y: ptY, z: pt.z };
            this.game.magicEffects?.spawn("ward", blastPos,
              { range: blastRadius, duration: 0.6, color: profile.emissive || 0xff7733, cinematic: false, ownerId: "enemy" }, 1);
            if (!hitPlayer && Math.hypot(player._position.x - pt.x, player._position.z - pt.z) <= blastRadius &&
                Math.abs(playerY - ptY) <= 5.5) {
              hitPlayer = true;
              player.Broadcast({
                topic: "health.damage", value: health._params.strength, attacker: this._parent, chill, burn, poison,
              });
            }
          }
          if (behavior === "artillery") {
            this.game.sound.play("slam", distance);
            if (distance < 42) this.game?.juice?.triggerCameraKick?.({ amp: 0.9, pitch: 0.028 });
          }
        } else if (behavior === "hazard") {
          const onPlayer = distance <= (profile.reach || 6.5) && dy <= maxAttackDy;
          const dropX = onPlayer ? player._position.x : this._parent._position.x;
          const dropZ = onPlayer ? player._position.z : this._parent._position.z;
          const dropY = surfaceAt(dropX, dropZ, onPlayer ? playerY : selfY);
          const hzRadius = Math.max(4.5, (profile.reach || 6) * 0.85);
          this.game.hazards?.add({
            x: dropX, y: dropY, z: dropZ, radius: hzRadius, duration: 4.0,
            damage: Math.max(3, Math.round(health._params.strength * 0.4)),
            tickInterval: 0.85, color: profile.emissive || 0x52b788,
            element: profile.element || "poison", attacker: this._parent,
          });
          if (distance <= profile.reach && dy <= maxAttackDy && clear()) {
            player.Broadcast({
              topic: "health.damage", value: health._params.strength, attacker: this._parent, chill, burn, poison,
            });
          }
        } else if (distance <= profile.reach && dy <= maxAttackDy && clear()) {
          if (chill || burn || behavior === "puller") this.game.magicEffects?.spawn("ward", this._parent._position,
            { range: profile.reach, duration: 0.6, color: profile.emissive || profile.color || (burn ? 0xd95f18 : 0x2b86c5), cinematic: false, ownerId: "enemy" }, 1);
          player.Broadcast({
            topic: "health.damage", value: health._params.strength, attacker: this._parent, chill, burn, poison,
          });
        }
        if (controller.kind === "Yeti" || controller.kind === "Cthulhu" || controller.kind === "Trex") {
          this.game.sound.play("slam", distance);
          if (distance < 42) this.game?.juice?.triggerCameraKick?.({ amp: 0.9, pitch: 0.028 });
        }
        this.remaining = null;
        this.cooldown = profile.cooldown;
        this.ring.visible = false;
        this.aimLine.visible = false;
        this.bombPos = null;
        this.chargeTarget = null;
      }
    }
  }
}

class HealthComponent extends health_component.HealthComponent {
  _UpdateUI() {
    if (!this._params.updateUI) return;
    super._UpdateUI();
    const doc = typeof document !== "undefined" ? document : null;
    const bar = doc?.getElementById("health-bar");
    if (bar && this._maxHealth > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((this._health / this._maxHealth) * 100)));
      bar.style.width = `${pct}%`;
    }
    const val = doc?.getElementById("health-value");
    if (val) {
      val.textContent = `${Math.ceil(this._health)} / ${this._maxHealth}`;
    }
  }

  _OnDamage(message) {
    if (!this.IsAlive() || !Number.isFinite(message.value) || message.value <= 0) return;
    const game = this._params.game;
    if (game.progressChanging) return;
    if (this._params.updateUI && game.isInVoiceTask?.()) return;
    const position = this._parent._position.clone().add(new THREE.Vector3(0, 7, 0));
    if (this._params.updateUI && game.dodge.active) {
      game.feedback.show(position, "DODGED", "#8ce8e0");
      game.sound.play("evade");
      return;
    }
    if (this._params.updateUI && game.guard.active) {
      const source = message.attacker?._position;
      const direction = message.direction || (source ? {
        x: source.x - this._parent._position.x, z: source.z - this._parent._position.z,
      } : null);
      const attacker = message.attacker?.GetComponent("NPCController");
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this._parent._rotation);
      const result = game.guard.block(message.value, direction, forward,
        !message.direction && (attacker?.kind === "Yeti" || attacker?.elite || attacker?._params?.boss));
      if (result.blocked) {
        if (result.parried) {
          game.feedback.show(position, "PERFECT PARRY", "#ffd978", { parry: true });
          const parryLabel = typeof t === "function" ? t("combat.hitParry", null, "PARRY!") : "PARRY!";
          game.feedback.showHitConfirm?.("parry", parryLabel);
          game.juice?.triggerHitstop?.(typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.parry : 50);
          game.juice?.triggerCameraKick?.({ amp: 0.72, pitch: 0.022 });
          game.animeCombatFx?.triggerImpactFrame?.("gold", 0.055);
          game.animeCombatFx?.triggerSpeedlines?.(0.36, "#fef08a");
          game.sound.play("perfectParry");
          {
            const guardProfile = this.GetComponent?.("BasicCharacterController")?._heroProfile;
            const gy = guardProfile?.guardY ?? 2.2;
            const gd = guardProfile?.guardDistance ?? 2.0;
            game.meleeVfx?.spawnParry?.({
              x: this._parent._position.x + forward.x * gd,
              y: (this._parent._position.y || 0) + gy,
              z: this._parent._position.z + forward.z * gd,
              yaw: Math.atan2(forward.x, forward.z),
              perfect: true,
            });
          }
          if (typeof createPrismParryFx === "function" && game.magicEffects?.spawnProcedural) {
            try {
              game.magicEffects.spawnProcedural(
                createPrismParryFx({ color: 0xffd978, radius: 2.6, THREE }),
                this._parent._position.x, 1.8, this._parent._position.z,
              );
            } catch {}
          }
          if (message.direction && message.attacker?.GetComponent?.("HealthComponent")?.IsAlive?.()) {
            message.attacker.Broadcast({
              topic: "health.damage", value: message.value * 2, attacker: this._parent,
            });
          } else if (attacker) {
            attacker.magicSlow = Math.max(attacker.magicSlow || 0, 2);
            attacker.parried = 2.5;
          }
          return;
        }
        game.feedback.show(position, result.broken ? "GUARD BROKEN" : "BLOCKED", "#a9ddff");
        if (result.broken) {
          const breakLabel = typeof t === "function" ? t("combat.hitBreak", null, "GUARD BREAK") : "GUARD BREAK";
          game.feedback.showHitConfirm?.("break", breakLabel);
          game.juice?.triggerCameraKick?.({ amp: 0.65 });
        }
        game.sound.play(result.broken ? "guardBreak" : "block");
        {
          const guardProfile = this.GetComponent?.("BasicCharacterController")?._heroProfile;
          const gy = guardProfile?.guardY ?? 2.2;
          const gd = guardProfile?.guardDistance ?? 2.0;
          game.meleeVfx?.spawnParry?.({
            x: this._parent._position.x + forward.x * gd,
            y: (this._parent._position.y || 0) + gy,
            z: this._parent._position.z + forward.z * gd,
            yaw: Math.atan2(forward.x, forward.z),
            perfect: false,
          });
        }
        if (!result.damage) return;
        message = { ...message, value: result.damage };
      }
    }
    let wasParriedBonus = false;
    if (!this._params.updateUI) {
      const npc = this.GetComponent("NPCController");
      if (npc?.parried > 0) {
        wasParriedBonus = true;
        message = { ...message, value: Math.round(message.value * 1.25) };
      }
      if (!message.bypassArmor && npc?.profile?.frontArmor > 0 && message.attacker?._position) {
        const toAttackerX = message.attacker._position.x - this._parent._position.x;
        const toAttackerZ = message.attacker._position.z - this._parent._position.z;
        const len = Math.hypot(toAttackerX, toAttackerZ) || 1;
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this._parent._rotation);
        const dot = (forward.x * toAttackerX + forward.z * toAttackerZ) / len;
        if (dot > 0.35) {
          const rawValue = message.value;
          message = { ...message, value: Math.max(1, Math.round(rawValue * (1 - npc.profile.frontArmor))) };
          const attackerHealth = message.attacker.GetComponent?.("HealthComponent");
          if (npc.profile.behavior === "reflector" && !message.reflected &&
              attackerHealth?.IsAlive?.()) {
            const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
            const lastReflect = Number(attackerHealth._lastReflectAt) || 0;
            if (nowMs - lastReflect >= 850) {
              attackerHealth._lastReflectAt = nowMs;
              const reflectDmg = Math.min(10, Math.max(2, Math.round(rawValue * 0.15)));
              game.feedback.show(position.clone().add(new THREE.Vector3(0, 2.2, 0)), "REFLECTED", "#f4a261");
              game.sound.play("block");
              message.attacker.Broadcast({
                topic: "health.damage", value: reflectDmg, attacker: this._parent, reflected: true,
              });
            }
          } else {
            game.feedback.show(position.clone().add(new THREE.Vector3(0, 2.2, 0)), "ARMORED", "#c6d7eb");
          }
        }
      }
    }
    if (this._params.updateUI && game.magic) {
      message = { ...message, value: game.magic.incomingDamage(
        message.value, this._parent._position, this._health, this._maxHealth) };
      if (!message.value) return;
    }
    const before = this._health;
    this.deathGradeBatch = message.gradingBatch;
    if (!this._params.updateUI && game?.isCoopMonstersActive?.() && !message._fromServer &&
        Number.isInteger(this._parent?._mpMonsterId)) {
      const sent = game.guardMultiplayer
        ? game.guardMultiplayer("monsterHit", () => {
          const dmg = Math.max(1, Math.round(message.value));
          const ok = game.multiplayer.sendMonsterHit({
            mapId: game.map.id,
            monsterId: this._parent._mpMonsterId,
            damage: dmg,
            kind: game._mpHitKind || (message.gradingBatch ? "magic" : "melee"),
            slow: message._mpSlow || 0,
            push: message._mpPush || 0,
            fromX: message._mpFromX ?? game.player?._position?.x ?? 0,
            fromY: message._mpFromY ?? game.player?._position?.y ?? 0,
            fromZ: message._mpFromZ ?? game.player?._position?.z ?? 0,
          });
          if (!ok) return false;
          this._health = Math.max(1, this._health - dmg);
          game.sound.play("hit");
          const isArtHit = game._mpHitKind === "magic" || game._mpHitKind === "ultimate" || Boolean(message.gradingBatch);
          const isCritHit = wasParriedBonus || Boolean(message.crit);
          const emphasis = isArtHit ? { art: true } : isCritHit ? { crit: true } : null;
          const color = isArtHit ? "#7ddaff" : isCritHit ? "#ffcf5c" : "#ffe0a0";
          game.feedback.show(position, String(dmg), color, emphasis);
          game.feedback.flash(this.GetComponent("NPCController")?._target);
          const enemyId = this._parent?._mpMonsterId ?? this._parent?.Name ?? this._parent;
          const dirX = ((this._parent?._position?.x ?? 0) - (message.attacker?._position?.x ?? 0)) >= 0 ? 1 : -1;
          game.juice?.triggerHitFlinch?.(enemyId, dirX, isArtHit ? 1.35 : (message.heavy ? 1.25 : 0.95));
          if (isArtHit) {
            game.juice?.triggerHitstop?.(typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.art : 65);
            game.juice?.triggerCameraKick?.({ amp: 0.85, pitch: 0.026 });
            game.feedback?.showHitConfirm?.("strike");
          } else {
            const preset = (message.heavy || isCritHit)
              ? (typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.heavy : 50)
              : (typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.light : 35);
            game.juice?.triggerHitstop?.(preset);
            game.juice?.triggerCameraKick?.({ amp: 0.45 });
            const isBlackFlashHit = Number(message.combo) === 2 || (isCritHit && Boolean(message.heavy));
            if (isBlackFlashHit) {
              game.animeCombatFx?.triggerImpactFrame?.("crimson", 0.05);
              game.feedback?.showHitConfirm?.("blackflash", "BLACK FLASH!");
              game.feedback?.show?.(position.clone().add(new THREE.Vector3(0, 1.4, 0)), "BLACK FLASH!", "#ff2a55", { blackflash: true });
            } else {
              game.feedback?.showHitConfirm?.("strike");
            }
            const attPos = message.attacker?._position || game.player?._position;
            const impactYaw = attPos
              ? Math.atan2(position.x - attPos.x, position.z - attPos.z)
              : 0;
            const shiftX = attPos ? Math.sin(impactYaw) * -0.75 : 0;
            const shiftZ = attPos ? Math.cos(impactYaw) * -0.75 : 0;
            game.meleeVfx?.spawnImpact?.({
              x: position.x + shiftX,
              y: (position.y || 0) + 2.2,
              z: position.z + shiftZ,
              yaw: impactYaw,
              color: message.slashColor || (isCritHit ? 0xffc84a : 0xffe4b8),
              heavy: Boolean(message.heavy),
              crit: isCritHit,
              combo: Number(message.combo) || 0,
            });
          }
          return true;
        }, false)
        : false;
      if (sent) return;
    }
    super._OnDamage(message);
    if (this._health < before) {
      const isPlayerDamage = Boolean(this._params.updateUI);
      const isArtHit = !isPlayerDamage && (game._mpHitKind === "magic" || game._mpHitKind === "ultimate" || Boolean(message.gradingBatch));
      const isCritHit = !isPlayerDamage && (wasParriedBonus || Boolean(message.crit));
      const dmgEmphasis = isArtHit ? { art: true } : isCritHit ? { crit: true } : null;
      const dmgColor = isPlayerDamage ? "#ff9c91" : (isArtHit ? "#7ddaff" : (isCritHit ? "#ffcf5c" : "#ffe0a0"));
      game.sound.play(isPlayerDamage ? "hurt" : "hit");
      game.feedback.show(position, String(Math.round(message.value)), dmgColor, dmgEmphasis);
      game.feedback.flash(this.GetComponent(isPlayerDamage ? "BasicCharacterController" : "NPCController")._target);
      if (!isPlayerDamage && (message.attacker === game.player || message.attackSource === "melee" || isArtHit)) {
        const killed = !this.IsAlive();
        const enemyId = this._parent?._mpMonsterId ?? this._parent?.Name ?? this._parent;
        const dirX = ((this._parent?._position?.x ?? 0) - (message.attacker?._position?.x ?? 0)) >= 0 ? 1 : -1;
        if (!killed) {
          game.juice?.triggerHitFlinch?.(enemyId, dirX, isArtHit ? 1.35 : (message.heavy ? 1.25 : 0.95));
        }
        if (killed) {
          game.juice?.triggerHitstop?.(typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.kill : 65);
          game.juice?.triggerCameraKick?.({ amp: 0.78 });
          const isBossKill = Boolean(this.GetComponent?.("NPCController")?._params?.boss || this.GetComponent?.("NPCController")?.elite);
          if (isBossKill || Number(message.combo) === 2) {
            game.animeCombatFx?.triggerImpactFrame?.(isBossKill ? "bw" : "crimson", 0.06);
          }
          const koLabel = typeof t === "function" ? t("combat.hitKo", null, "KO") : "KO";
          game.feedback?.showHitConfirm?.("ko", koLabel);
          if (!isArtHit) {
            const attPos = message.attacker?._position || game.player?._position;
            const impactYaw = attPos
              ? Math.atan2(position.x - attPos.x, position.z - attPos.z)
              : 0;
            game.meleeVfx?.spawnImpact?.({
              x: position.x - Math.sin(impactYaw) * 0.65,
              y: (position.y || 0) + 2.2,
              z: position.z - Math.cos(impactYaw) * 0.65,
              yaw: impactYaw,
              color: message.slashColor || 0xffbe48,
              heavy: true,
              crit: true,
              combo: 2,
              scale: 1.25,
            });
          }
        } else if (isArtHit) {
          game.juice?.triggerHitstop?.(typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.art : 65);
          game.juice?.triggerCameraKick?.({ amp: 0.85, pitch: 0.026 });
          game.feedback?.showHitConfirm?.("strike");
        } else {
          const preset = (message.heavy || isCritHit)
            ? (typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.heavy : 50)
            : (typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.light : 35);
          game.juice?.triggerHitstop?.(preset);
          game.juice?.triggerCameraKick?.({ amp: 0.45 });
          const isBlackFlashHit = Number(message.combo) === 2 || (isCritHit && Boolean(message.heavy));
          if (isBlackFlashHit) {
            game.animeCombatFx?.triggerImpactFrame?.("crimson", 0.05);
            game.feedback?.showHitConfirm?.("blackflash", "BLACK FLASH!");
            game.feedback?.show?.(position.clone().add(new THREE.Vector3(0, 1.4, 0)), "BLACK FLASH!", "#ff2a55", { blackflash: true });
          } else {
            game.feedback?.showHitConfirm?.("strike");
          }
          const attPos = message.attacker?._position || game.player?._position;
          const impactYaw = attPos
            ? Math.atan2(position.x - attPos.x, position.z - attPos.z)
            : 0;
          game.meleeVfx?.spawnImpact?.({
            x: position.x - Math.sin(impactYaw) * 0.75,
            y: (position.y || 0) + 2.2,
            z: position.z - Math.cos(impactYaw) * 0.75,
            yaw: impactYaw,
            color: message.slashColor || (isCritHit ? 0xffc84a : 0xffe4b8),
            heavy: Boolean(message.heavy),
            crit: isCritHit,
            combo: Number(message.combo) || 0,
          });
        }
      }
      if (this._params.updateUI && message.chill) {
        this.GetComponent("BasicCharacterController").frostSlow = 1.8;
        game.feedback.show(position.clone().add(new THREE.Vector3(0, 2.2, 0)), "CHILLED", "#7ddaff");
      }
      if (this._params.updateUI && message.burn) {
        const playerCtrl = this.GetComponent("BasicCharacterController");
        playerCtrl.burnRemaining = 2.0;
        playerCtrl.burnTick = 0.9;
        playerCtrl.burnDamage = Math.max(2, Math.round(message.value * 0.25));
        game.feedback.show(position.clone().add(new THREE.Vector3(0, 2.2, 0)), "BURNING", "#ff9e52");
      }
      if (this._params.updateUI && message.poison) {
        game.feedback.show(position.clone().add(new THREE.Vector3(0, 2.2, 0)), "POISONED", "#7ee068");
      }
      if (!this._params.updateUI && this.IsAlive()) {
        const npc = this.GetComponent("NPCController");
        const hitAction = npc?._animations?.hit?.action;
        const curState = npc?._stateMachine?._currentState?.Name;
        if (hitAction && curState !== "death" && curState !== "attack") {
          hitAction.setLoop?.(THREE.LoopOnce, 1);
          hitAction.reset?.().play?.();
        }
      }
    }
    if (this._params.updateUI) {
      this._UpdateUI();
      if (!this.IsAlive()) {
        game.guard?.release?.();
        if (before > 0) {
          game.sound?.play?.("death");
          if (game.dodge) game.dodge.remaining = 0;
          const keys = this._parent?.GetComponent?.("BasicCharacterControllerInput")?._keys;
          if (keys) Object.keys(keys).forEach(key => { keys[key] = false; });
          game.scheduleDeathReturn?.(2200);
        }
        const doc = typeof document !== "undefined" ? document : null;
        const homeBtn = doc?.getElementById("home-button");
        if (homeBtn) {
          homeBtn.textContent = Game.tr("hud.reviveVillage", null, "Revive in village (Full HP)");
          homeBtn.classList.add("revive-needed");
        }
        this._params.game.status("You fell in battle! Returning to Cloudhaven Village in 2s (or press Space / click Revive now).");
      }
    }
  }
}

class EquipWeapon extends equip_weapon_component.EquipWeapon {
  _UnloadModels() {
    if (!this._target) return;
    this._target.parent?.remove(this._target);
    this.disposeModel(this._target);
    this._target = null;
  }

  disposeModel(model) {
    model.traverse(object => {
      object.geometry?.dispose();
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) material?.dispose();
    });
  }

  _ShouldUseCustomWeapon() {
    const hero = this._hero || this._params?.hero;
    return Boolean(!this._params?.shield && this._name === "Sword" && typeof hero?.buildDefaultWeapon === "function");
  }

  _OnCharacterLoaded(message) {
    const prevCustom = Boolean(this._isCustomWeapon);
    this._bones = message.bones;
    this._hero = message.hero || null;
    if (this._name && prevCustom !== this._ShouldUseCustomWeapon()) {
      const itemName = this._name;
      this._revision = (this._revision || 0) + 1;
      this._UnloadModels();
      const item = this.GetComponent?.("InventoryController")?.GetItemByName?.(itemName)?.GetComponent?.("InventoryItem");
      if (item) {
        this._LoadModels(item, () => this._AttachTarget());
        return;
      }
    }
    this._AttachTarget();
  }

  _ResolveBone() {
    if (!this._bones) return null;
    const anchor = this._params?.shield
      ? (this._hero?.shieldAnchor || this._params.anchor)
      : (this._hero?.weaponAnchor || this._params.anchor);
    return this._bones[anchor] || this._bones[this._params?.anchor] || null;
  }

  _ApplyRestingTransform(bone) {
    if (!this._target) return;
    const baseScale = this._baseScale ?? 0.25;
    if (this._hero?.format === "glb" || this._hero?.format === "procedural") {
      if (this._isCustomWeapon && this._hero?.customWeaponMount) {
        const custom = this._hero.customWeaponMount;
        this._target.scale?.setScalar?.(custom.scale ?? 1.0);
        if (custom.position) this._target.position?.set?.(...custom.position);
        if (custom.rotation) this._target.rotation?.set?.(...custom.rotation);
        return;
      }
      bone?.updateWorldMatrix?.(true, false);
      const fallbackScale = this._hero.format === "glb" ? 135 : 1;
      const worldScale = bone?.getWorldScale
        ? Math.max(...bone.getWorldScale(new THREE.Vector3()).toArray(), 1e-6)
        : fallbackScale;
      const mount = this._params?.shield ? this._hero.shieldMount : this._hero.weaponMount;
      const localScale = (baseScale * 0.035 * (mount?.scaleMultiplier ?? 1)) / worldScale;
      this._target.scale?.setScalar?.(localScale);
      if (mount?.position) this._target.position?.set?.(...mount.position);
      if (mount?.rotation) this._target.rotation?.set?.(...mount.rotation);
      return;
    }
    this._target.scale?.setScalar?.(baseScale);
    this._target.position?.set?.(0, 0, 0);
    if (this._params?.shield) {
      this._target.rotation?.set?.(Math.PI / 2, 0, Math.PI / 2);
    } else {
      this._target.rotation?.set?.(0, 0, 0);
      this._target.rotateY?.(Math.PI);
      this._target.rotateX?.(-Math.PI / 3);
      this._target.rotateY?.(-1);
    }
  }

  _AttachTarget() {
    if (!this._bones) {
      super._AttachTarget?.();
      return;
    }
    const bone = this._ResolveBone();
    if (bone && this._target) {
      if (this._target.parent && this._target.parent !== bone) {
        this._target.parent.remove(this._target);
      }
      this._ApplyRestingTransform(bone);
      bone.add(this._target);
    }
  }

  _OnEquip(message) {
    const name = message.value || null;
    if (name === this._name) return;
    if (name && !this.GetComponent("InventoryController").GetItemByName(name)) return;
    this._revision = (this._revision || 0) + 1;
    this._UnloadModels();
    this._name = name;
    if (name) {
      this._LoadModels(this.GetComponent("InventoryController").GetItemByName(name).GetComponent("InventoryItem"),
        () => this._AttachTarget());
    }
  }

  _LoadModels(item, callback) {
    if (this._ShouldUseCustomWeapon()) {
      const hero = this._hero || this._params?.hero;
      const model = hero.buildDefaultWeapon(THREE);
      this._target = model;
      this._baseScale = item.RenderParams.scale;
      this._isCustomWeapon = true;
      model.traverse?.(object => { object.castShadow = true; object.receiveShadow = true; });
      this.applyFinish();
      callback();
      return;
    }
    this._isCustomWeapon = false;
    const revision = this._revision;
    const loader = new FBXLoader(new THREE.LoadingManager());
    loader.setPath("./resources/weapons/FBX/");
    loader.load(item.RenderParams.name + ".fbx", model => {
      if (revision !== this._revision) { this.disposeModel(model); return; }
      this._target = model;
      this._baseScale = item.RenderParams.scale;
      model.scale.setScalar(item.RenderParams.scale);
      if (this._params.shield) {
        const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
        this._shieldNormal = size.x < size.y && size.x < size.z ? new THREE.Vector3(1, 0, 0) :
          size.y < size.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
        model.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      }
      else { model.rotateY(Math.PI); model.rotateX(-Math.PI / 3); model.rotateY(-1); }
      model.traverse(object => { object.castShadow = true; object.receiveShadow = true; });
      this.applyFinish();
      callback();
    }, undefined, () => {
      if (revision !== this._revision) return;
      const game = this._params.game;
      if (this._params.shield) game.selectShield("None");
      else game.selectWeapon("Unarmed", true);
      game.status("This equipment could not load. You can keep playing and select it again to retry.");
    });
  }

  applyFinish() {
    const color = FINISHES[this._params.game.progress.data.finish].color;
    this._target?.traverse(object => {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!material?.color) continue;
        if (!material.userData.originalColor || typeof material.userData.originalColor.r !== "number") {
          material.userData.originalColor = {
            r: Number.isFinite(material.color.r) ? material.color.r : 1,
            g: Number.isFinite(material.color.g) ? material.color.g : 1,
            b: Number.isFinite(material.color.b) ? material.color.b : 1,
          };
        }
        const orig = material.userData.originalColor;
        if (color === null) material.color.setRGB(orig.r, orig.g, orig.b);
        else material.color.setHex(color);
      }
    });
  }
}

class EquipShield extends EquipWeapon {
  InitComponent() {
    this.forward = new THREE.Vector3();
    this.point = new THREE.Vector3();
    this.parentRotation = new THREE.Quaternion();
    this.rotation = new THREE.Quaternion();
    this._RegisterHandler("load.character", message => this._OnCharacterLoaded(message));
    this._RegisterHandler("inventory.shield", message => this._OnEquip(message));
  }

  _OnEquip(message) {
    if ((message.value || null) === this._name) return;
    this._params.game.guard.release();
    super._OnEquip(message);
  }

  _UnloadModels() {
    this._params.game.guard.equipped = false;
    super._UnloadModels();
  }

  _AttachTarget() {
    super._AttachTarget();
    this._params.game.guard.equipped = Boolean(this._target?.parent);
  }

  Update() {
    if (!this._target) return;
    const active = this._params.game.guard.active;
    if (active && this._target.parent) {
      const player = this._params.game.player, hand = this._target.parent;
      const dist = this._hero?.guardDistance ?? 1.4;
      const side = this._hero?.guardSideOffset ?? 0.6;
      const guardY = this._hero?.guardY ?? 3;
      this.forward.set(0, 0, 1).applyQuaternion(player._rotation);
      this.point.copy(player._position).addScaledVector(this.forward, dist);
      this.point.x += this.forward.z * side;
      this.point.z -= this.forward.x * side;
      this.point.y = guardY;
      hand.updateWorldMatrix(true, false);
      this._target.position.copy(hand.worldToLocal(this.point));
      hand.getWorldQuaternion(this.parentRotation);
      this.rotation.setFromUnitVectors(this._shieldNormal, this.forward);
      this._target.quaternion.copy(this.parentRotation.inverse().multiply(this.rotation));
    } else if ((this._hero?.format === "glb" || this._hero?.format === "procedural") && this._hero.shieldMount) {
      if (this._hero.shieldMount.position) this._target.position.set(...this._hero.shieldMount.position);
      if (this._hero.shieldMount.rotation) this._target.rotation.set(...this._hero.shieldMount.rotation);
    } else {
      this._target.position.set(0, 0, 0);
      this._target.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    }
  }
}

class InventoryController extends entity.Component {
  constructor() { super(); this.items = new Set(); }
  InitComponent() {
    this._RegisterHandler("inventory.add", message => { this.items.add(message.value); message.added = true; });
  }
  GetItemByName(name) {
    const item = name || "Unarmed";
    return this.items.has(item) ? this.FindEntity(item) : null;
  }
}

class SoundComponent extends entity.Component {
  constructor(sound, weapon = () => "Sword") {
    super(); this.sound = sound; this.weapon = weapon; this.action = null; this.time = 0;
  }

  InitComponent() {
    this._RegisterHandler("player.action", message => {
      if (message.action === "attack" && (this.action !== "attack" || message.time < this.time)) {
        this.sound.play(WEAPONS[this.weapon()]?.sound ||
          ({ Axe: "axe", Unarmed: "punch" }[this.weapon()] || "swing"));
      }
      this.action = message.action;
      this.time = message.time;
    });
  }
}

class Game {
  static CAMERA_VIEWPORTS = Object.freeze([
    Object.freeze({ id: "default", label: "Default", distance: 29, yaw: 0, pitch: 0.65 }),
    Object.freeze({ id: "close", label: "Close", distance: 19, yaw: 0, pitch: 0.42 }),
    Object.freeze({ id: "wide", label: "Wide", distance: 42, yaw: 0, pitch: 0.88 }),
    Object.freeze({ id: "overhead", label: "Overhead", distance: 36, yaw: 0, pitch: 1.28 }),
    Object.freeze({ id: "front", label: "Front", distance: 20, yaw: Math.PI, pitch: 0.36 }),
  ]);

  constructor() {
    this.api = new GameApi({
      baseUrl,
      wsUrl,
      game: statefulGameId || "game01",
      onStatus: (message, data) => this.onGraderStatus(message, data),
    });
    this.sound = new SoundEffects();
    this.bgm = new BackgroundMusic();
    if (this.bgm.read?.("master-muted") === null) {
      this.bgm.setMasterMuted(this.sound.muted);
    }
    this.progress = new AdventureProgress();
    this.guideRotation = new GuideRotation({ storage: localStorage, maps: MAPS });
    this.activeGuideInfo = null;
    this.lastGradeOutcome = null;
    this._pendingTabOutcome = null;
    this._initialKeyPrompted = false;
    this._gradingStartMs = 0;
    this._gradingTimer = null;
    this._gradingExpectedSeconds = 0;
    this._gradingActive = false;
    this._cleaningUp = false;
    this._missionBannerTone = "";
    this._nextTaskEstimates = null;
    this._deathReturnTimer = null;
    this._npcTalkIndexes = new Map();
    this._npcDialogGuide = null;
    this._lastMarkerPruneMs = 0;
    this._packAllCompleted = false;
    this._packSummary = null;
    this.taskFontSize = this.loadTaskFontSize();
    this.map = MAPS.village;
    this.bgm?.setScene?.(this.map.id);
    this.dodge = new DodgeMotion();
    this.guard = new ShieldGuard();
    this.worldEvents = new WorldEvents();
    this.hero = readSavedHero();
    this.characterProfile = loadCharacterProfile();
    if (this.characterProfile) {
      this.hero = getHeroProfile(this.characterProfile.heroId).id;
      this.heroColorId = this.characterProfile.colorId || "original";
      this.heroColor = colorPresetById(this.heroColorId).hex;
      this.displayName = this.characterProfile.name || "";
    } else {
      this.heroColorId = "original";
      this.heroColor = null;
      this.displayName = "";
    }
    this.weapon = "Sword";
    this.infinitiveMagic = false;
    this._nextUltimateRumbling = false;
    this.magicTab = "ready";
    this._magicCatalogKey = "";
    this._magicCatalogListKey = "";
    this._magicCatalogEntries = [];
    this.shield = "Shield_Round";
    this.feedback = new CombatFeedback(document.getElementById("combat-feedback"));
    this.npcBubbles = new NpcSpeechBubbles(document.getElementById("npc-bubbles"));
    const prefersReducedMotion = typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? Boolean(window.matchMedia("(prefers-reduced-motion: reduce)")?.matches)
      : false;
    this.juice = typeof CombatJuice === "function"
      ? new CombatJuice({
          THREE: typeof THREE !== "undefined" ? THREE : null,
          reducedMotion: prefersReducedMotion,
          nativeDpr: typeof window !== "undefined" ? (window.devicePixelRatio || 1) : 1,
        })
      : null;
    this._lightRig = null;
    this._dockBlockPulseTimer = null;
    this._dockJumpHeld = false;
    this._dockMagicMaxCd = 0;
    this.manager = new entity_manager.EntityManager();
    this.grid = new spatial_hash_grid.SpatialHashGrid([[-200, -200], [200, 200]], [80, 80]);
    this.respawns = new MonsterRespawns();
    this.defeated = 0;
    this.ready = false;
    this.talking = false;
    this.conversation = "";
    this.quality = localStorage.getItem("aws-warrior:v2:quality") || "medium";
    this.markers = [];
    this.guideActors = [];
    this.enemies = [];
    this.tempEnemies = [];
    this._pendingTempRemovals = [];
    this.monsterModels = new MonsterModels();
    this.spikeGeometry = new THREE.ConeGeometry(0.35, 2, 5);
    this.spikeGeometry.rotateX(Math.PI / 2);
    this.spikeMaterial = new THREE.MeshBasicMaterial({ color: 0xc5e874 });
    this.spikes = new SpikeShots({
      spawn: shot => {
        shot.mesh = new THREE.Mesh(this.spikeGeometry, this.spikeMaterial);
        shot.mesh.rotation.order = "YXZ";
        shot.mesh.rotation.y = shot.yaw ?? Math.atan2(shot.vx, shot.vz);
        shot.mesh.rotation.x = shot.pitch ?? 0;
        shot.mesh.position.set(shot.x, shot.y ?? 3, shot.z);
        this.scene.add(shot.mesh);
      },
      remove: shot => this.scene.remove(shot.mesh),
    });
    this.hazardGeometry = new THREE.CircleGeometry(1, 24);
    this.hazardGeometry.rotateX(-Math.PI / 2);
    this.hazards = new HazardZones({
      spawn: zone => {
        const mat = new THREE.MeshBasicMaterial({
          color: zone.color || 0x52b788,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        zone.mesh = new THREE.Mesh(this.hazardGeometry, mat);
        zone.mesh.scale.setScalar(zone.radius);
        zone.mesh.position.set(zone.x, (zone.y || 0) + 0.14, zone.z);
        this.scene.add(zone.mesh);
      },
      remove: zone => {
        if (zone?.mesh) {
          this.scene.remove(zone.mesh);
          zone.mesh.material?.dispose?.();
        }
      },
    });
    this.cameraDistance = 29;
    this.cameraYaw = 0;
    this.cameraPitch = 0.65;
    this.cameraViewportIndex = 0;
    this.cameraViewportCustom = false;
    this.clock = new THREE.Clock();
    this.voiceWallet = new MagicWallet({
      baseUrl,
      readKey: () => this.getAuthToken(),
      getToken: opts => this.getFreshIdToken(opts),
      changed: () => this.updateMagicUI(),
    });
    this.gameSave = new GameSave({
      baseUrl,
      getToken: () => this.getFreshIdToken(),
      changed: save => {
        this._lastGameSaveState = save;
        const labels = {
          guest: Game.tr("save.guest", null, "Local play - sign in to save"),
          loading: Game.tr("save.loading", null, "Loading save..."),
          saving: Game.tr("save.saving", null, "Saving..."),
          saved: Game.tr("save.saved", null, "Saved"),
          offline: Game.tr("save.offline", null, "Offline - retrying"),
          conflict: Game.tr("save.conflict", null, "Newer save found. Load it to continue saving."),
          blocked: Game.tr("save.blocked", null, "Save unavailable - sign in again or reload"),
        };
        document.getElementById("game-save-status").textContent = (labels[save.status] || "") +
          (save.cacheUnavailable ? " (local recovery unavailable)" : "");
        document.getElementById("game-save-retry").hidden = !["offline", "conflict", "blocked"].includes(save.status);
        document.getElementById("game-save-retry").textContent = save.status === "conflict"
          ? Game.tr("save.loadLatest", null, "Load latest save")
          : Game.tr("save.retry", null, "Retry save");
      },
      restored: state => {
        if (getTokenIdentity(this.gameSave.key) === this.getAuthIdentity()) this.resumeSave = state;
      },
    });
    this.bindUI();
    this.initGameSession?.();
    this.initMultiplayer?.();
    this.setupSessionLockUI?.();
    this.setupMultiplayerUI?.();
    this.refreshVoiceWallet();
  }

  static tr(key, vars = null, fallback = "") {
    if (typeof t === "function") return t(key, vars, fallback);
    if (!vars || !fallback) return fallback || key;
    return String(fallback).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : `{${k}}`));
  }

  refreshLocalizedUI() {
    this._magicCatalogKey = "";
    this._magicCatalogListKey = "";
    this.updateMagicUI?.();
    this.updateGearSummary?.();
    this.updateActionDock?.();
    this.syncCameraViewportUI?.();
    this.updateKeyButtonState?.();
    this._awsConnectUi?.refreshCopy?.();
    this.renderAwsSessionStatus?.();
    this.updateAdventure?.();
    this.setQuestCardState?.(this._lastQuestCardState || "explore");
    if (this.api) this.showQuest?.();
    if (this.lastGradeOutcome !== undefined) {
      this.updateLastResultPill?.(this.lastGradeOutcome);
    }
    this._updateSoundUI?.();
    this.refreshMultiplayerUI?.();
    this.syncVoiceCastLanguage?.();
    if (this._marksState && document.getElementById("marks-dialog")?.open) {
      this.renderInGameMarks?.();
    }
    if (this._voiceMarksState && document.getElementById("marks-dialog")?.open) {
      this.renderInGameVoiceMarks?.();
    }
    if (this.api?.quest && document.getElementById("task-dialog")?.open) {
      this.updateTaskMarksBar?.("task", this.api.quest);
    }
    if (document.getElementById("combat-manual")?.open) {
      this.showCombatManual?.();
    }
    if (this._lastGameSaveState) {
      const save = this._lastGameSaveState;
      const labels = {
        guest: Game.tr("save.guest", null, "Local play - sign in to save"),
        loading: Game.tr("save.loading", null, "Loading save..."),
        saving: Game.tr("save.saving", null, "Saving..."),
        saved: Game.tr("save.saved", null, "Saved"),
        offline: Game.tr("save.offline", null, "Offline - retrying"),
        conflict: Game.tr("save.conflict", null, "Newer save found. Load it to continue saving."),
        blocked: Game.tr("save.blocked", null, "Save unavailable - sign in again or reload"),
      };
      const statusEl = typeof document !== "undefined" ? document.getElementById("game-save-status") : null;
      const retryEl = typeof document !== "undefined" ? document.getElementById("game-save-retry") : null;
      if (statusEl && labels[save.status]) {
        statusEl.textContent = labels[save.status] + (save.cacheUnavailable ? " (local recovery unavailable)" : "");
      }
      if (retryEl) {
        retryEl.textContent = save.status === "conflict"
          ? Game.tr("save.loadLatest", null, "Load latest save")
          : Game.tr("save.retry", null, "Retry save");
      }
    }
    const homeBtn = typeof document !== "undefined" ? document.getElementById("home-button") : null;
    if (homeBtn) {
      const dead = homeBtn.classList?.contains?.("revive-needed");
      homeBtn.textContent = dead
        ? Game.tr("hud.reviveVillage", null, "Revive in village (Full HP)")
        : Game.tr("hud.returnVillage", null, "Return to village");
    }
    const manualDialog = typeof document !== "undefined" ? document.getElementById("combat-manual") : null;
    if (manualDialog?.open) {
      this.showCombatManual?.();
    }
  }

  status(message) {
    const el = document.getElementById("status");
    if (el) el.textContent = message;
  }

  onGraderStatus(message, data = null) {
    if (message) this.status(message);
    if (this.api?.grading || this._gradingActive || this.talking || this._cleaningUp || this._missionBannerTone === "running") {
      const detailEl = document.getElementById("mission-result-detail");
      if (detailEl && message) detailEl.textContent = message;
      if (data && typeof data === "object") {
        const phase = String(data.current_phase || "").toLowerCase();
        const rawExpected = Number(data.expected_seconds) || (
          phase === "cleanup" ? Number(data.cleanup_seconds_estimate)
            : (phase === "setup" || phase === "ready") ? Number(data.setup_seconds_estimate)
              : (phase === "challenge" || phase === "check") ? Number(data.check_seconds_estimate)
                : 0
        ) || 0;
        const switchedToCleanup = phase === "cleanup" && (this.api?.grading || this._gradingActive) && this._bannerPhase !== "cleanup";
        if (switchedToCleanup) {
          this._bannerPhase = "cleanup";
          const badgeEl = document.getElementById("mission-result-badge");
          if (badgeEl) badgeEl.textContent = Game.tr("banner.cleaningUp", null, "CLEANING UP...");
          this.setGradingExpectedSeconds?.(rawExpected, { resetClock: true });
        } else if (rawExpected > 0) {
          this.setGradingExpectedSeconds?.(rawExpected);
        }
      }
    }
  }

  loadTaskFontSize() {
    try {
      const raw = Number(localStorage.getItem("aws-warrior:v2:task-font-size"));
      if (Number.isFinite(raw) && raw >= 12 && raw <= 28) return Math.round(raw);
    } catch {}
    return 16;
  }

  setTaskFontSize(size) {
    const clamped = Math.max(12, Math.min(28, Math.round(Number(size) || 16)));
    this.taskFontSize = clamped;
    try {
      localStorage.setItem("aws-warrior:v2:task-font-size", String(clamped));
    } catch {}
    for (const id of ["task-instructions", "voice-desktop-dialog", "service-dialog"]) {
      const target = document.getElementById(id);
      if (target?.style?.setProperty) {
        target.style.setProperty("--task-font-size", `${clamped}px`);
      }
    }
    const pct = `${Math.round((clamped / 16) * 100)}%`;
    for (const prefix of ["task", "voice", "service"]) {
      const readout = document.getElementById(`${prefix}-font-readout`);
      if (readout) readout.textContent = pct;
      const decBtn = document.getElementById(`${prefix}-font-dec`);
      const incBtn = document.getElementById(`${prefix}-font-inc`);
      const resetBtn = document.getElementById(`${prefix}-font-reset`);
      if (decBtn) decBtn.disabled = clamped <= 12;
      if (incBtn) incBtn.disabled = clamped >= 28;
      if (resetBtn) resetBtn.disabled = clamped === 16;
    }
  }

  applyMissionStats(healToFull = false, addMissionXp = 0) {
    const passedCount = Array.isArray(this.progress?.data?.passed) ? this.progress.data.passed.length : 0;
    const targetMaxHp = Math.min(300, 100 + passedCount * 20);
    const targetPower = Math.min(150, 50 + passedCount * 5);
    const health = this.player?.GetComponent?.("HealthComponent");
    if (!health) return { maxHealth: targetMaxHp, strength: targetPower };
    health._maxHealth = targetMaxHp;
    if (health._params) {
      health._params.maxHealth = targetMaxHp;
      health._params.strength = Math.max(Number(health._params.strength) || 50, targetPower);
    }
    if (healToFull) {
      health._health = health._maxHealth;
      const homeButton = typeof document !== "undefined" ? document.getElementById("home-button") : null;
      homeButton?.classList?.remove?.("revive-needed");
      const returnLabel = Game.tr("hud.returnVillage", null, "Return to village");
      if (homeButton && homeButton.textContent !== returnLabel) {
        homeButton.textContent = returnLabel;
      }
    } else if (health._health > health._maxHealth) {
      health._health = health._maxHealth;
    }
    if (addMissionXp > 0) {
      if (typeof this.player?.Broadcast === "function") {
        this.player.Broadcast({ topic: "health.add-experience", value: addMissionXp });
      } else if (health._params) {
        health._params.experience = (Number(health._params.experience) || 0) + addMissionXp;
      }
    }
    health._UpdateUI?.();
    return { maxHealth: health._maxHealth, strength: health._params?.strength ?? targetPower };
  }

  refreshGuideMarkers() {
    if (!Array.isArray(this.markers)) return;
    for (const marker of this.markers) {
      const info = marker?.userData?.guideInfo;
      const mapId = marker?.userData?.mapId || this.map?.id || "village";
      const visited = Boolean(info && this.guideRotation?.isVisited?.(mapId, info.name));
      marker.userData.visited = visited;
      const color = visited ? 0x6ce39a : 0xffd381;
      marker.material?.color?.setHex?.(color);
      if (marker.userData.ring?.material) {
        marker.userData.ring.material.color?.setHex?.(color);
        marker.userData.ring.material.opacity = visited ? 0.38 : 0.65;
      }
    }
  }

  updateMagicUI() {
    if (!this.voiceWallet) return;
    this.voiceWallet.syncKey();
    const { wallet, pending, checking, busy, error } = this.voiceWallet;
    const balance = wallet?.balance ?? 0, max = wallet?.max ?? 100;
    const mpValue = document.getElementById("mp-value"), mpBar = document.getElementById("mp-bar");
    if (mpValue) mpValue.textContent = `${balance} / ${max}`;
    if (mpBar) mpBar.style.width = `${balance / max * 100}%`;
    const meter = document.querySelector('.mp-track[role="meter"]');
    if (meter) {
      meter.setAttribute("aria-valuenow", String(balance));
      meter.setAttribute("aria-valuemax", String(max));
    }
    const state = busy ? Game.tr("magic.reserving", null, "Reserving MP...")
      : checking ? Game.tr("magic.checking", null, "Checking MP...")
      : pending ? Game.tr("magic.pending", null, "Retry reserved selection — MP pending")
      : wallet ? Game.tr("magic.available", { balance }, "{balance} MP available")
      : error || Game.tr("magic.signInToLoad", null, "Sign in to load MP.");
    document.getElementById("magic-badges").textContent = state;
    const selected = this.selectedSpells ?? [this.spell];
    const cost = selected.reduce((sum, id) => sum + SPELLS[id].cost, 0);
    const ultimate = Object.keys(SPELLS).every(id => selected.includes(id));
    const combo = typeof comboArtFor === "function" ? comboArtFor(selected) : null;
    const matches = ids => !pending || (pending.spells
      ? JSON.stringify([...ids].sort()) === JSON.stringify(pending.spells)
      : ids.length === 1 && ids[0] === pending.spell && this.magicLevel === pending.level);
    const summary = document.getElementById("magic-selection");
    const prefix = ultimate ? "全域部署 · " : combo ? `${combo.label} (${combo.englishLabel}) · ` : "";
    const cooldownSec = selected.length ? Math.max(...selected.map(id => SPELLS[id].cooldown)) : 0;
    if (summary) summary.textContent = Game.tr(
      "magic.selection",
      { prefix, count: selected.length, cost, cooldown: cooldownSec },
      "{prefix}{count} selected · {cost} MP · {cooldown}s cooldown",
    );
    const readyCount = typeof availableCloudArts === "function"
      ? availableCloudArts(balance, this.infinitiveMagic === true).length
      : 0;
    const readyTab = document.querySelector?.('[data-magic-tab="ready"]');
    if (readyTab) {
      readyTab.textContent = readyCount
        ? Game.tr("hud.tabReadyCount", { count: readyCount }, "Ready ({count})")
        : Game.tr("hud.tabReady", null, "Ready");
    }
    if (mpBar) mpBar.classList?.toggle("is-infinitive", this.infinitiveMagic === true);
    this._updateSummitBlessingUi?.();
    if (this.infinitiveMagic) {
      if (mpValue) mpValue.textContent = `∞ / ${max}`;
      if (mpBar) mpBar.style.width = "100%";
      document.getElementById("magic-badges").textContent = Game.tr("magic.infinitiveMode", null, "Infinitive Magic Mode");
      const cast = document.getElementById("magic-cast");
      cast.disabled = !this.ready || busy || Boolean(pending) || !selected.length;
      cast.classList?.toggle("ultimate-ready", ultimate || Boolean(combo));
      cast.textContent = ultimate
        ? (this._nextUltimateRumbling ? "地鳴・踏境 · Free (K)" : "全域部署 · Free (K)")
        : combo ? `${combo.label} · Free (K)` : Game.tr("magic.castFree", null, "Cast: free (K)");
      cast.title = "Infinitive Magic Mode - no MP cost or cooldown";
      document.querySelectorAll("[data-spell]").forEach(button => {
        button.disabled = !this.ready || busy || Boolean(pending);
      });
      this.renderMagicCatalog?.(balance, true, !this.ready || busy || Boolean(pending));
      this.updateActionDock?.();
      return;
    }
    const summitBlessing = this.summitEasterEggs?.hasActiveBlessing?.() ? this.summitEasterEggs.activeBlessing : null;
    this._updateSummitBlessingUi?.();
    if (summitBlessing) {
      const cast = document.getElementById("magic-cast");
      if (cast) {
        cast.disabled = !this.ready;
        cast.classList?.add("ultimate-ready");
        cast.textContent = `⛰️ ${summitBlessing.volley.zhLabel} · Free (K)`;
        cast.title = `${summitBlessing.volley.englishLabel} — 1 press fires ${summitBlessing.volley.arts.length} themed Cloud Arts simultaneously (0 MP)`;
      }
      this.renderMagicCatalog?.(balance, this.infinitiveMagic === true, !this.ready || busy || Boolean(pending));
      this.updateActionDock?.();
      return;
    }
    const cooldown = this.magic?.cooldown ?? 0;
    const unavailable = !this.ready || busy || checking > 0 || (!wallet && !pending) || cooldown > 0;
    const matchesPending = matches(selected);
    const cast = document.getElementById("magic-cast");
    cast.disabled = unavailable || !selected.length || !matchesPending || (!pending && balance < cost);
    cast.classList?.toggle("ultimate-ready", ultimate || Boolean(combo));
    cast.textContent = busy ? Game.tr("magic.reserving", null, "Reserving MP...")
      : checking ? Game.tr("magic.checking", null, "Checking MP...")
      : cooldown > 0 ? Game.tr("magic.cooldown", { seconds: cooldown.toFixed(1) }, "Cooldown {seconds}s")
      : pending ? Game.tr("magic.retryReserved", null, "Retry reserved cast (K)")
      : (ultimate || combo)
        ? `${ultimate ? (this._nextUltimateRumbling ? "地鳴・踏境 ·" : "全域部署 ·") : `${combo.label} ·`} ${cost} MP (K)`
        : Game.tr("magic.castCost", { cost }, "Cast: {cost} MP (K)");
    cast.title = error || (ultimate ? `${FULL_RELEASE_RANGE}-unit radius. Three outward waves defeat enemies, including bosses, when reached; walls block hits.` : state);
    document.querySelectorAll("[data-spell]").forEach(button => {
      button.disabled = busy || checking > 0 || Boolean(pending);
    });
    this.renderMagicCatalog?.(balance, false, busy || checking > 0 || Boolean(pending));
    this.updateActionDock?.();
  }

  setMagicTab(tab) {
    if (!["ready", "base", "combo", "ultimate"].includes(tab)) return false;
    this.magicTab = tab;
    document.querySelectorAll?.("[data-magic-tab]")?.forEach(btn =>
      btn.setAttribute?.("aria-selected", String(btn.dataset.magicTab === tab)));
    this.updateMagicUI();
    this.sound?.play?.("uiClick");
    return true;
  }

  renderMagicCatalog(balance, isInfinitive, locked) {
    const catalogBar = document.getElementById?.("magic-preset-bar");
    const magicBar = document.getElementById?.("magic-bar");
    if (!catalogBar || !magicBar || typeof document?.createElement !== "function") return;
    const tab = this.magicTab || "ready";
    const isBaseTab = tab === "base";
    magicBar.hidden = !isBaseTab;
    catalogBar.hidden = isBaseTab;
    if (isBaseTab) return;

    const cooldownActive = !isInfinitive && (this.magic?.cooldown ?? 0) > 0;
    const selectedKey = typeof canonicalSpellKey === "function"
      ? canonicalSpellKey(this.selectedSpells ?? [this.spell])
      : "";
    const renderKey = `${tab}|${balance}|${isInfinitive}|${selectedKey}|${locked}|${cooldownActive}`;
    if (this._magicCatalogKey === renderKey) return;
    this._magicCatalogKey = renderKey;

    const listKey = `${tab}|${balance}|${isInfinitive}`;
    if (this._magicCatalogListKey === listKey && Array.isArray(this._magicCatalogEntries) &&
        this._magicCatalogEntries.length &&
        (!catalogBar.children || catalogBar.children.length >= this._magicCatalogEntries.length)) {
      for (const entry of this._magicCatalogEntries) {
        const affordable = isInfinitive || Number(balance) >= entry.art.cost;
        const active = canonicalSpellKey(entry.art.spells) === selectedKey;
        entry.button.className = `art-preset-btn${isInfinitive ? " is-free" : ""}${affordable ? "" : " is-locked"}`;
        entry.button.setAttribute("aria-pressed", String(active));
        entry.button.disabled = Boolean(locked);
      }
      return;
    }

    let items = [];
    let emptyNote = "";
    if (tab === "ready") {
      items = typeof availableCloudArts === "function" ? availableCloudArts(balance, isInfinitive) : [];
      if (!items.length) {
        emptyNote = Game.tr("magic.emptyReady", null, "0–11 MP: earn MP via AWS Labs (+20) or Voice Practice (5–30) to unlock arts:");
        items = (typeof CLOUD_ART_CATALOG !== "undefined" ? CLOUD_ART_CATALOG : []).filter(art => art.tier === "base");
      }
    } else {
      items = (typeof CLOUD_ART_CATALOG !== "undefined" ? CLOUD_ART_CATALOG : []).filter(art => art.tier === tab);
    }

    const prevScrollTop = catalogBar.scrollTop || 0;
    const nodes = [];
    const entries = [];
    if (emptyNote) {
      const tip = document.createElement("p");
      tip.className = "magic-preset-empty";
      tip.textContent = emptyNote;
      nodes.push(tip);
    }
    for (const art of items) {
      const affordable = isInfinitive || Number(balance) >= art.cost;
      const active = canonicalSpellKey(art.spells) === selectedKey;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `art-preset-btn${isInfinitive ? " is-free" : ""}${affordable ? "" : " is-locked"}`;
      button.dataset.artPreset = art.id;
      button.setAttribute("aria-pressed", String(active));
      button.disabled = Boolean(locked);
      button.style.borderLeft = `4px solid #${art.color.toString(16).padStart(6, "0")}`;
      button.title = `${art.service} · ${art.tierLabel} · ${art.cooldown}s cooldown. Click to arm; click again, Right-Click canvas, or press K to cast.`;

      const en = document.createElement("span");
      en.className = "art-preset-en";
      en.textContent = art.englishLabel;
      const zh = document.createElement("span");
      zh.className = "art-preset-zh";
      zh.textContent = art.label;
      const badge = document.createElement("span");
      badge.className = "art-preset-cost";
      badge.textContent = isInfinitive ? Game.tr("magic.freeBadge", null, "FREE") : `${art.cost} MP`;

      button.replaceChildren?.(en, zh, badge);
      if (!button.replaceChildren) button.textContent = `${art.englishLabel} · ${badge.textContent}\n${art.label}`;
      button.onclick = () => {
        const liveFree = this.infinitiveMagic === true;
        const liveBalance = this.voiceWallet?.wallet?.balance ?? 0;
        const liveAffordable = liveFree || Number(liveBalance) >= art.cost;
        const liveCooldown = !liveFree && (this.magic?.cooldown ?? 0) > 0;
        this.selectCloudArt(art, { castIfSelected: liveAffordable && !liveCooldown });
        this.renderer?.domElement?.focus?.({ preventScroll: true });
      };
      nodes.push(button);
      entries.push({ art, button });
    }
    this._magicCatalogListKey = listKey;
    this._magicCatalogEntries = entries;
    catalogBar.replaceChildren?.(...nodes);
    if (prevScrollTop > 0 && typeof catalogBar.scrollTop === "number") {
      catalogBar.scrollTop = prevScrollTop;
    }
  }

  ensureCastableMagicSelection(balance = this.voiceWallet?.wallet?.balance ?? 0) {
    if (this.voiceWallet?.busy || this.voiceWallet?.pending) return false;
    const selected = this.selectedSpells ?? [this.spell];
    if (this.infinitiveMagic) {
      if (!selected.length) {
        const fallback = Object.hasOwn(SPELLS, this.spell) ? this.spell : "lightning";
        this.selectedSpells = [fallback];
        this.spell = fallback;
        document.querySelectorAll?.("[data-spell]")?.forEach(item =>
          item.setAttribute("aria-pressed", String(this.selectedSpells.includes(item.dataset.spell))));
        return true;
      }
      return false;
    }
    const cost = selected.reduce((sum, id) => sum + (SPELLS[id]?.cost ?? 0), 0);
    if (selected.length && cost <= balance) return false;
    const available = typeof availableCloudArts === "function" ? availableCloudArts(balance, false) : [];
    if (!available.length) return false;
    const art = available[0];
    this.selectedSpells = [...art.spells];
    this.spell = this.selectedSpells[0];
    document.querySelectorAll?.("[data-spell]")?.forEach(item =>
      item.setAttribute("aria-pressed", String(this.selectedSpells.includes(item.dataset.spell))));
    return true;
  }

  refreshVoiceWallet(serverWallet = null) {
    const beforeBalance = this.voiceWallet?.wallet?.balance ?? null;
    if (serverWallet) {
      this.voiceWallet?.acceptServerWallet?.(serverWallet);
      const immediateBalance = this.voiceWallet?.wallet?.balance ?? 0;
      if (beforeBalance !== null && immediateBalance > beforeBalance) {
        if (this.ensureCastableMagicSelection?.(immediateBalance)) this.updateMagicUI?.();
      }
    }
    this.refreshVoiceAvailability?.();
    const pending = this.voiceWallet.refresh();
    return Promise.resolve(pending).then(ok => {
      const afterBalance = this.voiceWallet?.wallet?.balance ?? null;
      if (ok && afterBalance !== null && (beforeBalance === null ? afterBalance > 0 : afterBalance > beforeBalance)) {
        if (this.ensureCastableMagicSelection?.(afterBalance)) this.updateMagicUI?.();
      }
      return ok;
    });
  }

  magicStatus(message) {
    const cast = document.getElementById("magic-cast");
    if (cast) cast.title = message;
    const manualStatus = document.getElementById("manual-cast-status");
    if (manualStatus) manualStatus.textContent = message;
  }

  _notifyMagicBlocked(message) {
    this.magicStatus(message);
    this.status?.(message);
    return false;
  }

  setInfinitiveMagic(enabled) {
    const next = Boolean(enabled);
    if (!this.ready || !this.magic || this.voiceWallet?.busy || this.voiceWallet?.pending) {
      return (this._notifyMagicBlocked ?? Game.prototype._notifyMagicBlocked).call(
        this,
        "Finish loading or resolve the pending MP reservation before changing magic mode.",
      );
    }
    this.infinitiveMagic = next;
    if (this.infinitiveMagic) this.magic.cooldown = 0;
    this.ensureCastableMagicSelection?.();
    this.updateMagicUI();
    const message = this.infinitiveMagic
      ? "Infinitive Magic Mode enabled - free local casts, no cooldowns. Reload to reset."
      : "Infinitive Magic Mode disabled - normal MP costs and cooldowns restored.";
    this.magicStatus(message);
    this.status?.(message);
    this.sound?.play?.("uiClick");
    if (this.feedback?.show && this.player?._position) {
      const pos = this.player._position.clone?.();
      if (pos) {
        pos.y = (pos.y || 0) + 8;
        this.feedback.show(pos, this.infinitiveMagic ? "INFINITIVE MAGIC ON" : "INFINITIVE MAGIC OFF",
          this.infinitiveMagic ? "#ffd381" : "#9bdcff");
      }
    }
    return true;
  }

  toggleInfinitiveMagic(event) {
    const isKeyM = event.code === "KeyM" || /^(m|µ)$/i.test(event.key || "");
    if (!isKeyM || !event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey ||
        event.repeat || event.isComposing || event.target?.closest?.("input, textarea, select, [contenteditable]") ||
        document.querySelector("dialog[open]")) return;
    event.preventDefault();
    return (this.setInfinitiveMagic ?? Game.prototype.setInfinitiveMagic).call(this, !this.infinitiveMagic);
  }

  isInVoiceTask() {
    const dialogOpen = typeof document !== "undefined" && Boolean(
      document.getElementById("voice-desktop-dialog")?.open ||
      document.getElementById("service-dialog")?.open
    );
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (this.readingService || dialogOpen) {
      this._voiceTaskGraceUntil = now + 1500;
      return true;
    }
    return Boolean(this._voiceTaskGraceUntil && now < this._voiceTaskGraceUntil);
  }

  _reconcileReadingService() {
    const serviceDialog = document.getElementById?.("service-dialog");
    const voiceDialog = document.getElementById?.("voice-desktop-dialog");
    if (serviceDialog?.open || voiceDialog?.open) {
      this.readingService = true;
      return;
    }
    if (!this.readingService) return;
    if ((!serviceDialog || !serviceDialog.open) && (!voiceDialog || !voiceDialog.open)) {
      this.readingService = false;
    }
  }

  canCastMagic({ ignoreCooldown = false } = {}) {
    this._reconcileReadingService?.();
    const block = msg => (this._notifyMagicBlocked ?? Game.prototype._notifyMagicBlocked).call(this, msg);
    if (this.sessionLocked) return false;
    if (!this.ready || !this.magic) return block("Magic is still loading.");
    if (this.traveling || this.progressChanging) {
      return block("Wait for travel or account loading to finish before casting.");
    }
    if (this.readingService || document.querySelector("dialog[open]")) {
      return block("Close the reader or conversation before casting.");
    }
    if (!this.player.GetComponent("HealthComponent").IsAlive()) {
      return block("Return to the village to recover before casting.");
    }
    const controller = this.player.GetComponent("BasicCharacterController");
    if (this.dodge.active || controller._stateMachine._currentState?.Name === "attack") {
      return block("Finish your attack or dodge before casting.");
    }
    if (this.infinitiveMagic && this.magic.cooldown > 0) {
      this.magic.cooldown = 0;
    }
    if (!ignoreCooldown && this.magic.cooldown > 0) {
      return block(`Magic is cooling down: ${this.magic.cooldown.toFixed(1)}s.`);
    }
    return true;
  }

  _getValidLockedTarget() {
    if (!this.lockedTargetId || !this.player?._position || !Array.isArray(this.enemies)) {
      this.lockedTargetId = null;
      return null;
    }
    const actor = this.enemies.find(a => a && a.Name === this.lockedTargetId);
    if (!actor || actor._active === false) {
      this.lockedTargetId = null;
      return null;
    }
    const npc = actor.GetComponent?.("NPCController");
    const hp = actor.GetComponent?.("HealthComponent");
    if (!npc?._target?.visible || !hp?.IsAlive?.()) {
      this.lockedTargetId = null;
      return null;
    }
    const dist = Math.hypot(
      (actor._position?.x || 0) - this.player._position.x,
      (actor._position?.z || 0) - this.player._position.z,
    );
    if (dist > 125) {
      this.lockedTargetId = null;
      return null;
    }
    return {
      id: actor.Name,
      actor,
      x: actor._position.x,
      y: actor._position.y || 0,
      z: actor._position.z,
      flying: Boolean(npc._isFlyingMonster?.()),
      boss: Boolean(npc.elite || npc._params?.boss),
      pickRadius: npc._pickRadius || 3.8,
      centerYOffset: npc._centerYOffset || 2.4,
      label: npc.profile?.label || npc.kind || "Enemy",
      hp: Math.max(0, Math.ceil(hp._health)),
      maxHp: Math.max(1, Math.ceil(hp._maxHealth)),
    };
  }

  setLockedTarget(actorOrId, { silent = false } = {}) {
    const id = typeof actorOrId === "string" ? actorOrId : (actorOrId?.id || actorOrId?.Name || null);
    if (!id) return this.clearLockedTarget();
    this.lockedTargetId = id;
    const valid = this._getValidLockedTarget();
    if (!valid) {
      this._updateTargetLockHud?.(null);
      return null;
    }
    if (!silent) this.sound?.play?.("uiClick");
    this._updateTargetLockHud?.(valid);
    this._updateAimLockReticle?.(this.clock?.elapsedTime || 0);
    return valid;
  }

  clearLockedTarget() {
    this.lockedTargetId = null;
    if (this._aimLockReticle) this._aimLockReticle.visible = false;
    this._updateTargetLockHud?.(null);
    return false;
  }

  cycleLockedTarget(step = 1) {
    if (!this.ready || this.traveling || !this.player?._position || !this.player?._rotation) return null;
    const origin = this.player._position;
    const baseForward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
    const targets = this.magic?.targets ? this.magic.targets() : [];
    const current = this._getValidLockedTarget()?.id ?? null;
    const next = typeof cycleLockedTarget === "function"
      ? cycleLockedTarget(current, origin, baseForward, targets, step, { maxRange: 115 })
      : null;
    if (!next) {
      this.clearLockedTarget();
      return null;
    }
    return this.setLockedTarget(next.id);
  }

  toggleTargetLock() {
    if (!this.ready || this.traveling || !this.player?._position || !this.player?._rotation) return null;
    if (this._getValidLockedTarget()) {
      this.clearLockedTarget();
      return null;
    }
    const origin = this.player._position;
    const baseForward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
    const targets = this.magic?.targets ? this.magic.targets() : [];
    const ranked = typeof rankLockableTargets === "function"
      ? rankLockableTargets(origin, baseForward, targets, { maxRange: 115 })
      : [];
    if (!ranked.length) return null;
    return this.setLockedTarget(ranked[0].id);
  }

  _pickEnemyAtPointer(event) {
    if (!event || !this.renderer?.domElement || !this.camera || !Array.isArray(this.enemies) ||
        typeof THREE?.Raycaster !== "function") return null;
    const bounds = this.renderer.domElement.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const ndc = (this._enemyPickNdc ??= new THREE.Vector2()).set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    const raycaster = (this._enemyRaycaster ??= new THREE.Raycaster());
    this.camera.updateMatrixWorld?.();
    raycaster.setFromCamera(ndc, this.camera);
    const ray = raycaster.ray;
    const camPos = this.camera.position;
    const playerPos = this.player?._position;
    const center = (this._enemyPickCenter ??= new THREE.Vector3());
    let bestActor = null;
    let bestRayDist = Infinity;

    for (const actor of this.enemies) {
      if (!actor || actor._active === false) continue;
      const npc = actor.GetComponent?.("NPCController");
      const hp = actor.GetComponent?.("HealthComponent");
      if (!npc?._target?.visible || !hp?.IsAlive?.()) continue;
      const ax = actor._position?.x ?? 0;
      const ay = actor._position?.y ?? 0;
      const az = actor._position?.z ?? 0;
      if (playerPos && Math.hypot(ax - playerPos.x, az - playerPos.z) > 125) continue;
      const flying = Boolean(npc._isFlyingMonster?.());
      const bossOrElite = Boolean(npc.elite || npc._params?.boss);
      const centerOff = Number.isFinite(npc._centerYOffset) ? npc._centerYOffset : (bossOrElite ? 4.2 : flying ? 2.1 : 2.5);
      center.set(ax, ay + centerOff, az);
      // Skip enemies behind camera
      const toCenterX = center.x - ray.origin.x;
      const toCenterY = center.y - ray.origin.y;
      const toCenterZ = center.z - ray.origin.z;
      const alongCam = toCenterX * ray.direction.x + toCenterY * ray.direction.y + toCenterZ * ray.direction.z;
      if (alongCam <= 0.5) continue;
      const distCam = camPos ? center.distanceTo(camPos) : alongCam;
      const basePick = Number.isFinite(npc._pickRadius)
        ? Math.max(flying ? 5.0 : 3.6, npc._pickRadius)
        : (bossOrElite ? 6.4 : flying ? 5.2 : 3.9);
      const pickRadius = basePick + distCam * 0.024;
      const distSq = ray.distanceSqToPoint(center);
      if (distSq <= pickRadius * pickRadius && alongCam < bestRayDist) {
        bestRayDist = alongCam;
        bestActor = actor;
      }
    }
    return bestActor;
  }

  _faceTargetYaw(target) {
    if (!target || !this.player?._position) return;
    const dx = target.x - this.player._position.x;
    const dz = target.z - this.player._position.z;
    if (Math.hypot(dx, dz) < 0.25) return;
    const yaw = Math.atan2(dx, dz);
    const ctrl = this.player.GetComponent?.("BasicCharacterController");
    if (ctrl?._target?.quaternion && typeof THREE?.Quaternion === "function") {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      ctrl._target.quaternion.copy(q);
      this.player.SetQuaternion?.(q);
    }
  }

  _updateTargetLockHud(locked) {
    if (typeof document === "undefined") return;
    const hud = document.getElementById("target-lock-hud");
    if (!hud) return;
    if (!locked) {
      hud.hidden = true;
      return;
    }
    hud.hidden = false;
    const nameEl = document.getElementById("target-lock-name");
    const metaEl = document.getElementById("target-lock-meta");
    const hpEl = document.getElementById("target-lock-hp");
    const barEl = document.getElementById("target-lock-bar");
    const py = Number(this.player?._position?.y) || 0;
    const dist = this.player?._position
      ? Math.round(Math.hypot(locked.x - this.player._position.x, locked.z - this.player._position.z))
      : 0;
    const dy = Math.round((Number(locked.y) || 0) - py);
    const elev = Math.abs(dy) >= 2 ? (dy > 0 ? ` · ↑${dy}m` : ` · ↓${Math.abs(dy)}m`) : "";
    const tag = locked.flying ? "FLYING" : locked.boss ? "BOSS" : "TARGET";
    if (nameEl) nameEl.textContent = locked.label;
    if (metaEl) metaEl.textContent = `${tag} · ${dist}m${elev}`;
    if (hpEl) hpEl.textContent = `${locked.hp} / ${locked.maxHp} HP`;
    if (barEl) barEl.style.width = `${Math.max(0, Math.min(100, (locked.hp / locked.maxHp) * 100))}%`;
  }

  _computeMagicAim(origin, baseForward) {
    if (typeof resolveMagicAimDirection !== "function") {
      return { x: baseForward.x, y: 0, z: baseForward.z, pitch: 0, lockedTarget: null };
    }
    const lockedTarget = this._getValidLockedTarget ? this._getValidLockedTarget() : null;
    return resolveMagicAimDirection(origin, baseForward, [], {
      lockedTarget,
      autoLock: false,
      cameraPitch: this.cameraPitch ?? 0.65,
    });
  }

  _updateAimLockReticle(time) {
    if (!this.scene || !this.player?._position || !this.player?._rotation || this.traveling ||
        typeof THREE?.RingGeometry !== "function") {
      if (this._aimLockReticle) this._aimLockReticle.visible = false;
      this._updateTargetLockHud?.(null);
      return;
    }
    const locked = this._getValidLockedTarget();
    this._updateTargetLockHud?.(locked);
    if (!locked) {
      if (this._aimLockReticle) this._aimLockReticle.visible = false;
      return;
    }
    if (!this._aimLockReticle) {
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.86, side: THREE.DoubleSide, depthWrite: false, depthTest: false,
      });
      const outer = new THREE.Mesh(new THREE.RingGeometry(2.35, 2.75, 4), mat);
      const inner = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.46, 20), new THREE.MeshBasicMaterial({
        color: 0xfde047, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, depthTest: false,
      }));
      group.add(outer);
      group.add(inner);
      group.renderOrder = 25;
      this.scene.add(group);
      this._aimLockReticle = group;
    }
    this._aimLockReticle.visible = true;
    const reticleScale = Math.max(0.95, Math.min(2.3, (locked.pickRadius || 3.8) / 3.8));
    this._aimLockReticle.scale?.setScalar?.(reticleScale);
    this._aimLockReticle.position.set(locked.x, (Number(locked.y) || 0) + (locked.centerYOffset || (locked.boss ? 4.2 : 2.4)), locked.z);
    if (this.camera?.quaternion) this._aimLockReticle.quaternion.copy(this.camera.quaternion);
    this._aimLockReticle.children[0].rotation.z = time * 1.9;
    this._aimLockReticle.children[1].rotation.z = -time * 2.5;
  }

  castSummitBlessing() {
    if (!this.summitEasterEggs?.hasActiveBlessing?.()) return false;
    if (!this.canCastMagic({ ignoreCooldown: true })) return false;
    const blessing = this.summitEasterEggs.consumeBlessing();
    this._activeSummitBlessing = null;
    if (!blessing?.volley?.arts?.length) return false;
    const origin = this.player._position.clone();
    const baseForward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
    const aim = (this._computeMagicAim ?? Game.prototype._computeMagicAim).call(this, origin, baseForward);
    if (aim?.lockedTarget) this._faceTargetYaw?.(aim.lockedTarget);
    const forward = new THREE.Vector3(aim.x, aim.y, aim.z);
    forward.lockedTargetId = aim?.lockedTarget?.id || null;
    const yaw = Math.atan2(forward.x, forward.z);
    const batch = {};
    const { volley } = blessing;
    let firedCount = 0;

    for (const artId of volley.arts) {
      if (artId === "ultimate") {
        const rumbling = this.random ? this.random() >= 0.5 : Boolean(this._nextUltimateRumbling);
        if (!this.random) this._nextUltimateRumbling = !rumbling;
        if (this.magic.release) {
          this.magic.release.done = true;
          this.magic.release.waves.forEach(w => { w.done = true; });
        }
        this.magic.release = {
          x: origin.x, y: Number(origin.y) || 0, z: origin.z,
          age: 0, strikes: 0, batch, waves: [], heading: yaw,
        };
        this.magic.effect("release-boundary", this.magic.release, {
          range: FULL_RELEASE_RANGE, duration: 6, color: SPELLS.storm.color,
        }, 1);
        if (rumbling && this.magicEffects.spawnRumblingFormation) {
          this.magicEffects.spawnRumblingFormation(origin, forward);
        } else {
          this.magicEffects.spawnAvatarFormation(origin, forward);
        }
        this.multiplayer?.sendMagic?.({
          spells: Object.keys(SPELLS),
          comboId: null,
          rumbling,
          level: this.magicLevel,
          x: origin.x, y: origin.y || 0, z: origin.z, yaw, dy: forward.y,
        });
        firedCount++;
        continue;
      }
      const comboDef = COMBO_ARTS.find(c => c.id === artId);
      if (!comboDef) continue;
      this.magic.spawnCombo(comboDef, origin, forward, batch);
      this.multiplayer?.sendMagic?.({
        spells: [...comboDef.requires],
        comboId: comboDef.id,
        rumbling: false,
        level: this.magicLevel,
        x: origin.x, y: origin.y || 0, z: origin.z, yaw, dy: forward.y,
      });
      firedCount++;
    }

    if (!firedCount) return false;
    this.guard?.release?.();
    this.sound?.play?.("ultimateCast");
    this.sound?.speakAttack?.(`${volley.zhLabel}。${volley.englishLabel}`);
    this.animeCombatFx?.triggerImpactFrame?.(volley.impactStyle || "gold", 0.07);
    this.animeCombatFx?.triggerSpeedlines?.(0.92, `#${(volley.color || 0xfbbf24).toString(16).padStart(6, "0")}`);
    this.magicStatus(`⛰️ ${volley.zhLabel} unleashed! (${firedCount} Cloud Arts simultaneously · 0 MP)`);
    this._syncMissionBannerOffset?.();
    const title = document.getElementById("cloud-art-title");
    if (title) {
      const english = document.createElement("span"), chinese = document.createElement("span");
      english.className = "banner-english";
      chinese.className = "banner-chinese";
      english.textContent = `SUMMIT VOLLEY · ${volley.englishLabel}`;
      chinese.textContent = `⛰️ ${volley.zhLabel}`;
      title.classList.add("combo-banner");
      title.replaceChildren(english, chinese);
      title.style.setProperty("--art-color", `#${(volley.color || 0xfbbf24).toString(16).padStart(6, "0")}`);
      title.getAnimations().forEach(animation => animation.cancel());
      title.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }],
        { duration: 4800, easing: "ease-out" });
    }
    this._updateSummitBlessingUi?.();
    this.updateMagicUI?.();
    return true;
  }

  async castMagic() {
    if (this.summitEasterEggs?.hasActiveBlessing?.()) {
      return this.castSummitBlessing();
    }
    if (!this.canCastMagic()) return false;
    const ids = [...(this.selectedSpells ?? [this.spell])];
    if (!ids.length) {
      this.magicStatus("Select at least one cloud art before casting.");
      return false;
    }
    const ultimate = Object.keys(SPELLS).every(id => ids.includes(id));
    const rumbling = ultimate && (this.random ? this.random() >= 0.5 : Boolean(this._nextUltimateRumbling));
    const combo = typeof comboArtFor === "function" ? comboArtFor(ids) : null;
    const spell = ids[0], level = this.magicLevel, map = this.map;
    const combined = ids.length > 1;
    const cost = ids.reduce((sum, id) => sum + SPELLS[id].cost, 0);
    const chineseName = ultimate ? (rumbling ? "地鳴・超大規模踏境" : "全域部署") : combo ? combo.label : ids.map(id => SPELLS[id].label).join(" ＋ ");
    const englishName = ultimate ? (rumbling ? "Hyperscale Rumbling" : "Global Deployment") : combo ? combo.englishLabel : ids.map(id => SPELLS[id].englishLabel).join(" + ");
    let origin, forward;
    const valid = () => {
      if (this.map !== map || !this.canCastMagic()) return false;
      if (this.infinitiveMagic && this.magic.cooldown > 0) this.magic.cooldown = 0;
      origin = this.player._position.clone();
      const baseForward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
      const aim = (this._computeMagicAim ?? Game.prototype._computeMagicAim).call(this, origin, baseForward);
      if (aim?.lockedTarget) this._faceTargetYaw?.(aim.lockedTarget);
      forward = new THREE.Vector3(aim.x, aim.y, aim.z);
      forward.lockedTargetId = aim?.lockedTarget?.id || null;
      return ids.every(id => this.magic.canCast(id, level, origin, forward));
    };
    const free = this.infinitiveMagic === true;
    const execute = pay => {
      let casted = false;
      try {
        casted = combined
          ? this.magic.castCombination(ids, level, origin, forward, pay)
          : this.magic.cast(spell, level, origin, forward, pay);
      } finally {
        if (free) this.magic.cooldown = 0;
      }
      if (!casted) return false;
      this.guard.release();
      this.sound.play(
        ultimate ? "ultimateCast" :
        combo ? "comboAwaken" :
        { lightning: "magicLightning", fireball: "magicFire", frost: "magicFrost",
          storm: "magicStorm", shockwave: "magicShock" }[spell],
      );
      this.sound.speakAttack(ultimate ? (rumbling ? "地鳴・超大規模踏境。Hyperscale Rumbling" : "全域部署。Global Deployment") :
        combo ? combo.label :
        ids.map(id => SPELLS[id].label).join("。"));
      if (ultimate) {
        if (!this.random) this._nextUltimateRumbling = !rumbling;
        if (rumbling && this.magicEffects.spawnRumblingFormation) this.magicEffects.spawnRumblingFormation(origin, forward);
        else this.magicEffects.spawnAvatarFormation(origin, forward);
        this.animeCombatFx?.triggerImpactFrame?.(rumbling ? "crimson" : "gold", 0.07);
        this.animeCombatFx?.triggerSpeedlines?.(0.95, rumbling ? "#ff5a36" : "#fde047");
      } else if (combo) {
        if (ids.length >= 4 || combo.id === "infinite-void" || combo.id === "malevolent-shrine" || combo.id === "singularity" || combo.id === "aurora-excalibur") {
          const style = combo.id === "malevolent-shrine" ? "crimson" : combo.id === "aurora-excalibur" ? "gold" : "void";
          this.animeCombatFx?.triggerImpactFrame?.(style, 0.065);
          this.animeCombatFx?.triggerSpeedlines?.(0.75, combo.id === "aurora-excalibur" ? "#64ffda" : "#d8b4fe");
        } else if (["edge-flash", "guardduty-threat-nova", "direct-connect-laser", "transit-singularity", "titan-meteor", "planetary-devastation"].includes(combo.id)) {
          this.animeCombatFx?.triggerSpeedlines?.(0.55, combo.id === "guardduty-threat-nova" || combo.id === "titan-meteor" ? "#fb7185" : "#bae6fd");
        }
      }
      const healNotice = !combined && spell === "shockwave" ? "HP recovered. " : "";
      this.multiplayer?.sendMagic?.({
        spells: ids,
        comboId: combo?.id || null,
        rumbling,
        level,
        x: origin.x,
        y: origin.y || 0,
        z: origin.z,
        yaw: Math.atan2(forward.x, forward.z),
        dy: forward.y,
      });
      this.magicStatus(`${chineseName} cast! ${healNotice}${free ? "Infinitive Magic Mode - no MP spent." : `Spent ${cost} MP.`}`);
      this._syncMissionBannerOffset?.();
      const title = document.getElementById("cloud-art-title");
      if (title) {
        const english = document.createElement("span"), chinese = document.createElement("span");
        english.className = "banner-english";
        chinese.className = "banner-chinese";
        english.textContent = englishName;
        chinese.textContent = chineseName;
        title.classList.toggle("combo-banner", combined);
        title.replaceChildren(english, chinese);
        const bannerColor = rumbling ? 0xff3b1f : combo ? (combo.id === "omniscience" ? 0xb8001f : combo.color) : SPELLS[spell].color;
        title.style.setProperty("--art-color", `#${bannerColor.toString(16).padStart(6, "0")}`);
        const bannerDuration = ultimate ? 6000 : Math.max(3800, 2600 + ids.length * 1400, (englishName.length + chineseName.length) * 65);
        title.getAnimations().forEach(animation => animation.cancel());
        title.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }],
          { duration: bannerDuration, easing: "ease-out" });
      }
      return true;
    };
    let cast = false;
    if (free) {
      if (this.voiceWallet.busy || this.voiceWallet.pending) {
        (this._notifyMagicBlocked ?? Game.prototype._notifyMagicBlocked).call(
          this,
          "Finish the pending MP reservation before casting.",
        );
      } else {
        cast = Boolean(valid() && execute(() => true));
      }
    } else {
      if (!this.voiceWallet.wallet && !this.voiceWallet.pending && !this.voiceWallet.checking && this.getAuthToken?.()) {
        await this.voiceWallet.refresh();
      }
      cast = await this.voiceWallet.cast({ ...(combined ? { spells: ids } : { spell, level }), valid, execute });
    }
    if (!cast && this.voiceWallet.error) {
      this.magicStatus(this.voiceWallet.error);
      this.status?.(this.voiceWallet.error);
    }
    this.updateMagicUI();
    return cast;
  }

  setupMagic() {
    this.magicEffects = new MagicEffects(this.scene, {
      low: () => this.quality === "low" || matchMedia("(prefers-reduced-motion: reduce)").matches,
      character: () => this.player.GetComponent("BasicCharacterController"),
      cpuSkinning: () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
      domainExpansion: this.domainExpansion || null,
      querySurface: (x, z, fromY) => this.getGroundHeight?.(x, z, fromY) || { y: 0, ny: 1, nx: 0, nz: 0, hit: false },
    });
    this.magic = new MagicCombat({
      power: () => Math.round(this.player.GetComponent("HealthComponent")._params.strength * (this.skyRelics?.powerMultiplier || 1)),
      playerPosition: () => this.player?._position,
      sound: cue => this.sound?.play?.(cue),
      targets: () => this.enemies.filter(actor => actor._active !== false &&
        (actor.GetComponent("NPCController")._target?.visible || actor._domainHidden) &&
        actor.GetComponent("HealthComponent").IsAlive())
        .map(actor => {
          const npc = actor.GetComponent("NPCController");
          return { id: actor.Name, actor, x: actor._position.x, y: actor._position.y || 0, z: actor._position.z,
            flying: Boolean(npc?._isFlyingMonster?.()),
            boss: npc.elite || npc._params.boss };
        }),
      canWalk: (x, z) => this.world.canWalk(x, z),
      querySurface: (x, z, fromY) => this.getGroundHeight?.(x, z, fromY) || { y: 0, ny: 1, nx: 0, nz: 0, hit: false },
      clear: (from, to) => isMagicWaveClear(this.map, from, to),
      waveClear: (from, to) => isMagicWaveClear(this.map, from, to),
      damage: (target, value, gradingBatch) => {
        this._mpHitKind = "magic";
        try {
          return target.actor.Broadcast({ topic: "health.damage", value, attacker: this.player, gradingBatch });
        } finally {
          this._mpHitKind = null;
        }
      },
      defeat: (target, gradingBatch) => {
        this._mpHitKind = "ultimate";
        try {
          return target.actor.Broadcast({
            topic: "health.damage",
            value: target.actor.GetComponent("HealthComponent")._health,
            attacker: this.player,
            gradingBatch,
            bypassArmor: true,
          });
        } finally {
          this._mpHitKind = null;
        }
      },
      slow: (target, duration) => {
        target.actor.GetComponent("NPCController").magicSlow = duration;
      },
      push: (target, from, distance) => {
        if (this.isCoopMonstersActive?.()) return;
        const dx = target.x - from.x, dz = target.z - from.z, length = Math.hypot(dx, dz) || 1;
        const sign = distance >= 0 ? 1 : -1;
        const absDist = Math.abs(distance);
        const dirX = (dx / length) * sign;
        const dirZ = (dz / length) * sign;
        const npc = target.actor.GetComponent("NPCController");
        const curY = Number(target.actor._position.y) || 0;
        const position = target.actor._position.clone();
        const limit = (this.map?.limit || 165) - 2;
        for (let step = 0; step < Math.ceil(absDist / 0.4); step++) {
          const x = position.x + dirX * 0.4, z = position.z + dirZ * 0.4;
          if (Math.abs(x) > limit || Math.abs(z) > limit) break;
          if (typeof isSafePosition === "function" && this.map && isSafePosition(this.map, x, z)) break;
          const stepSurf = this.getGroundHeight?.(x, z, curY) || { y: 0 };
          if (stepSurf.y > curY + 1.6) break;
          if (!this.world.canWalk(x, z) ||
              findMovementBlockers(this.grid, target.actor, { x, y: curY, z }, position).length) break;
          position.set(x, curY, z);
        }
        const nextSurf = this.getGroundHeight?.(position.x, position.z, curY) || { y: 0 };
        const nextSurfaceY = Math.max(0, nextSurf.y || 0);
        if (npc && !npc._isHoveringMonster?.() && nextSurfaceY < curY - 1.2) {
          npc.posY = curY;
          npc.groundY = nextSurfaceY;
          npc.grounded = false;
          npc.vy = Math.max(npc.vy || 0, 4);
          npc._dropStartY = curY;
          npc._knockVx = dirX * Math.min(12, Math.max(4, absDist * 2.2));
          npc._knockVz = dirZ * Math.min(12, Math.max(4, absDist * 2.2));
          position.set(position.x, curY, position.z);
        } else {
          const finalY = npc?._isHoveringMonster?.() ? curY : nextSurfaceY;
          if (npc) {
            npc.posY = finalY;
            npc.groundY = nextSurfaceY;
          }
          position.set(position.x, finalY, position.z);
        }
        if (npc) {
          npc._position?.copy?.(position);
          npc._target?.position?.set?.(position.x, position.y + (npc._isFlyingMonster?.() ? 0 : (npc.profile?.hover || 0)), position.z);
        }
        target.actor.SetPosition(position);
      },
      effect: (...args) => {
        const [kind, from, to] = args;
        if (this.domainExpansion?.isSupportedKind?.(kind) && this.world?.terrain && from) {
          const domR = Math.max(18, Number(to?.range) || (kind === "domain" ? 28 : 78));
          const flattened = this.world.terrain.flattenRadius?.(Number(from.x) || 0, Number(from.z) || 0, domR + 4);
          if (flattened > 0) {
            this.physics?.syncTerrain?.(this.world);
            const ctrl = this.player?.GetComponent?.("BasicCharacterController");
            const pPos = this.player?._position;
            if (ctrl && pPos && pPos.y < 0) {
              const yOff = ctrl._heroProfile?.yOffset || 0;
              ctrl.jumpY = 0;
              ctrl._groundY = 0;
              ctrl._position.y = 0;
              if (ctrl._target?.position) ctrl._target.position.y = yOff;
              pPos.y = 0;
            }
          }
        }
        return this.magicEffects.spawn(...args);
      },
      destroy: {
        circle: (x, z, r, meta) => {
          const pPos = this.player?._position;
          const safeCenter = pPos && Number.isFinite(pPos.x) && Number.isFinite(pPos.z)
            ? { x: pPos.x, z: pPos.z, radius: 6.0 }
            : null;
          return this.world?.destroyInRadius?.(x, z, r, safeCenter ? { safeCenter, ...meta } : meta);
        },
        corridor: (origin, forward, range, halfWidth, meta) =>
          this.world?.destroyInCorridor?.(origin, forward, range, halfWidth, meta),
      },
      recover: (anchor, healthValue) => {
        const anchorY = Number.isFinite(Number(anchor?.y))
          ? Math.max(0, Number(anchor.y))
          : (this.getGroundHeight?.(anchor.x, anchor.z, 20)?.y ?? 0);
        const anchorPos = { x: anchor.x, y: anchorY, z: anchor.z };
        if (findMovementBlockers(this.grid, this.player, anchorPos, { x: Infinity, z: Infinity }).length) return false;
        const controller = this.player.GetComponent("BasicCharacterController");
        const yOffset = controller._heroProfile?.yOffset || 0;
        controller._position?.set?.(anchor.x, anchorY, anchor.z);
        controller._target.position.set(anchor.x, anchorY + yOffset, anchor.z);
        controller._velocity.set(0, 0, 0);
        controller.resetJump?.(anchorY);
        this.player.SetPosition(controller._position || new THREE.Vector3(anchor.x, anchorY, anchor.z));
        this.physics?.setPlayerFeetPosition?.(anchor.x, anchorY, anchor.z);
        this._cameraSmoothY = anchorY;
        const health = this.player.GetComponent("HealthComponent");
        health._health = Math.ceil(healthValue);
        health._UpdateUI();
        document.getElementById("health-value").textContent = `${health._health} / ${health._maxHealth}`;
        this.dodge.remaining = 0;
        this.guard.release();
        this.feedback.show(new THREE.Vector3(anchor.x, anchorY + 7, anchor.z), "跨區復甦", "#7dffd0");
        this.sound.play("portal");
        return true;
      },
      heal: (level = 1) => (this.healPlayer || Game.prototype.healPlayer)?.call(this, level),
    });
  }

  getAuthToken() {
    return getStoredTokens()?.idToken?.trim() || "";
  }

  getAuthIdentity() {
    const user = getCurrentUser();
    if (user?.email) return user.email;
    return getTokenIdentity(this.getAuthToken());
  }

  async getFreshIdToken(options) {
    const fresh = await getValidIdToken(options);
    return (fresh || this.getAuthToken() || "").trim();
  }

  showKeyDialog(
    message = Game.tr("key.help", null, "Sign in with your approved account to sync marks, cloud saves, co-op multiplayer, and AWS lab grading."),
    focusField = "aws-credentials",
  ) {
    const dialog = document.getElementById("key-dialog");
    const credEl = document.getElementById("aws-credentials");
    const emailEl = document.getElementById("auth-account-email");
    const signInBtn = document.getElementById("auth-signin-btn");
    const passkeyBtn = document.getElementById("auth-passkey-btn");
    const signOutBtn = document.getElementById("auth-signout-btn");
    const adminLink = document.getElementById("auth-admin-link");
    const submitBtn = document.getElementById("save-key-submit");
    const credSection = document.getElementById("key-cred-section");
    const user = getCurrentUser();
    const signedIn = Boolean(this.getAuthToken());
    if (emailEl) {
      emailEl.textContent = user?.email
        ? Game.tr("common.signedInAs", { email: user.email }, "Signed in as {email}")
        : Game.tr("common.notSignedIn", null, "Not signed in");
    }
    if (signInBtn) signInBtn.hidden = signedIn;
    if (passkeyBtn) passkeyBtn.hidden = !signedIn;
    if (signOutBtn) signOutBtn.hidden = !signedIn;
    if (adminLink) adminLink.hidden = !Boolean(user?.isTeacher);
    if (submitBtn) submitBtn.hidden = !signedIn;
    if (credSection) credSection.hidden = !signedIn;
    document.getElementById("key-help").textContent = message;
    const credStatus = document.getElementById("aws-credentials-status");
    if (credStatus) {
      credStatus.textContent = "";
      credStatus.hidden = true;
      credStatus.classList?.remove?.("is-error");
    }
    this.updateKeyButtonState?.();
    this.dodge.remaining = 0;
    this.guard.release();
    if (this.dodge) this.dodge.remaining = 0;
    this.guard?.release?.();
    if (this.player) {
      const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
      Object.keys(keys).forEach(key => { keys[key] = false; });
      const controller = this.player.GetComponent?.("BasicCharacterController");
      if (controller?._stateMachine?._currentState?.Name === "attack") {
        controller._attackElapsed = 0;
        controller._stateMachine.SetState("idle");
      }
    }
    if (!dialog.open) dialog.showModal();
    this._awsConnectUi?.resetDialogView?.();
    this.renderAwsSessionStatus?.();
    if (signedIn && !this._awsAccountStatus) {
      this.checkAwsCredentialStatus?.({ alertOnExpired: false });
    }
    if (signedIn && (focusField === "aws-credentials" || this._awsAccountStatus?.status === "expired" || this._awsAccountStatus?.status === "missing")) {
      const activeFocusEl = this._awsConnectUi?.getActiveTab?.() === "role"
        ? (document.getElementById("aws-role-input") || credEl)
        : credEl;
      if (this._awsAccountStatus?.status !== "valid" && activeFocusEl?.focus) {
        activeFocusEl.focus();
      }
    } else if (!signedIn && signInBtn?.focus) {
      signInBtn.focus();
    }
    this.refreshGraderModePicker?.();
  }

  getRemainingAwsSessionSeconds(info = this._awsAccountStatus) {
    if (!info || info.status !== "valid" || !info.isTemporary || !Number.isFinite(info.estimatedRemainingSeconds)) {
      return null;
    }
    const elapsedSec = Math.max(0, (Date.now() - (info.checkedAtMs || Date.now())) / 1000);
    return Math.max(0, Math.round(info.estimatedRemainingSeconds - elapsedSec));
  }

  renderAwsSessionStatus() {
    const pill = typeof document !== "undefined" ? document.getElementById("aws-session-pill") : null;
    const credStatus = typeof document !== "undefined" ? document.getElementById("aws-credentials-status") : null;
    const keyDialog = typeof document !== "undefined" ? document.getElementById("key-dialog") : null;
    const hasAuth = Boolean(this.getAuthToken());
    const info = this._awsAccountStatus;

    if (pill) {
      pill.classList?.remove?.("is-valid", "is-expiring", "is-expired", "is-missing");
      if (!hasAuth || !info || info.status === "error") {
        pill.hidden = true;
        pill.textContent = "";
      } else if (info.status === "expired") {
        pill.hidden = false;
        pill.classList?.add?.("is-expired");
        pill.textContent = Game.tr("awsPill.expired", null, "Reconnect AWS");
        pill.title = info.authMode === "cross_account_role"
          ? "Cross-Account Role access was revoked or failed. Click to reconnect."
          : "Your AWS Academy Learner Lab session expired. Click to reconnect.";
      } else if (info.status === "missing") {
        pill.hidden = false;
        pill.classList?.add?.("is-missing");
        pill.textContent = Game.tr("awsPill.setKey", null, "Connect AWS");
        pill.title = "Connect your AWS Academy or AWS Free Plan account before grading missions.";
      } else if (info.status === "unauthenticated") {
        pill.hidden = false;
        pill.classList?.add?.("is-expired");
        pill.textContent = Game.tr("awsPill.sessionExpired", null, "Session Expired");
        pill.title = "Your sign-in session expired. Click to sign in again.";
      } else if (info.status === "valid") {
        const rem = this.getRemainingAwsSessionSeconds(info);
        pill.hidden = false;
        if (rem === null) {
          pill.classList?.add?.("is-valid");
          const isRole = info.authMode === "cross_account_role";
          pill.textContent = isRole
            ? Game.tr("awsPill.roleConnected", null, "AWS: Role ✓")
            : Game.tr("awsPill.connected", null, "AWS: Connected");
          pill.title = info.accountId
            ? (isRole
                ? `AWS account ${info.accountId} connected via Cross-Account Role (never expires). Click to manage.`
                : `AWS account ${info.accountId} connected. Click to manage.`)
            : "AWS account connected. Click to manage.";
        } else if (rem <= 0) {
          pill.classList?.add?.("is-expiring");
          pill.textContent = Game.tr("awsPill.active4h", null, "AWS: Active (4h+)");
          pill.title = "Credentials were saved over 4 hours ago and may expire any moment. Click to refresh.";
        } else if (rem <= 1800) {
          const text = formatRemainingTime(rem);
          pill.classList?.add?.("is-expiring");
          pill.textContent = Game.tr("awsPill.timeLeft", { time: text }, "AWS: ~{time} left");
          pill.title = `AWS account ${info.accountId || ""} · Estimated ~${text} remaining in 4-hour Learner Lab session.`;
        } else {
          const text = formatRemainingTime(rem);
          pill.classList?.add?.("is-valid");
          pill.textContent = Game.tr("awsPill.timeRemaining", { time: text }, "AWS: ~{time}");
          pill.title = `AWS account ${info.accountId || ""} · Estimated ~${text} remaining in 4-hour Learner Lab session.`;
        }
      } else {
        pill.hidden = true;
      }
    }

    this._awsConnectUi?.renderConnectionState?.(info, { signedIn: hasAuth });

    const hasConnectedCard = Boolean(typeof document !== "undefined" && document.getElementById("aws-connected-card"));
    if (keyDialog?.open && credStatus && !credStatus.textContent && hasAuth && info) {
      if (info.status === "expired") {
        credStatus.textContent = info.authMode === "cross_account_role"
          ? Game.tr("key.roleRevokedError", null, "Cross-Account Role could not be assumed. Verify the CloudFormation stack exists in your AWS account and reconnect.")
          : Game.tr("key.academyExpiredError", null, "AWS session expired! Paste fresh credentials from AWS Academy Learner Lab or switch to Cross-Account Role.");
        credStatus.hidden = false;
        credStatus.classList?.add?.("is-error");
      } else if (info.status === "missing") {
        credStatus.textContent = Game.tr("key.noConnectionYet", null, "No AWS account connected yet. Choose AWS Academy or AWS Free Plan (Role) above before grading.");
        credStatus.hidden = false;
        credStatus.classList?.remove?.("is-error");
      } else if (info.status === "valid" && !hasConnectedCard) {
        const rem = this.getRemainingAwsSessionSeconds(info);
        const acctLabel = info.accountId ? `AWS account ${info.accountId} connected` : "AWS account connected";
        if (rem === null) {
          credStatus.textContent = `${acctLabel}.`;
        } else if (rem <= 0) {
          credStatus.textContent = `${acctLabel} · Saved 4h+ ago (may expire soon).`;
        } else {
          credStatus.textContent = `${acctLabel} · Est. ~${formatRemainingTime(rem)} remaining (4h Learner Lab max from save time).`;
        }
        credStatus.hidden = false;
        credStatus.classList?.remove?.("is-error");
      }
    }
  }

  async checkAwsCredentialStatus({ alertOnExpired = true } = {}) {
    const idToken = await this.getFreshIdToken();
    const identity = this.getAuthIdentity();
    if (!idToken) {
      this._awsAccountStatus = null;
      this.renderAwsSessionStatus?.();
      return null;
    }
    const info = await fetchAwsAccountStatus({
      baseUrl: this.api?.baseUrl || baseUrl,
      idToken,
    });
    if (this.getAuthIdentity() !== identity) return null;
    this._awsAccountStatus = info;
    this.renderAwsSessionStatus?.();

    if (!this._awsStatusTickTimer && typeof setInterval === "function") {
      this._awsStatusTickTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        if (!this.getAuthToken()) return;
        this.renderAwsSessionStatus?.();
        const cur = this._awsAccountStatus;
        const rem = this.getRemainingAwsSessionSeconds?.(cur);
        if (
          cur?.status === "valid" &&
          rem === 0 &&
          Date.now() - (cur.checkedAtMs || 0) >= 3 * 60 * 1000
        ) {
          this.checkAwsCredentialStatus?.({ alertOnExpired: true });
        }
      }, 60 * 1000);
    }

    if (alertOnExpired) {
      if (info.status === "expired") {
        this.sound?.play?.("expiredAlert");
        const expireMsg = "Your AWS Learner Lab credentials have expired. Click Account to paste fresh credentials.";
        this.status?.(expireMsg);
        if (!this.api?.grading && !this.talking && !this._cleaningUp) {
          this.showMissionBanner?.(
            "fail",
            "AWS KEY EXPIRED",
            "Your AWS Learner Lab credentials have expired",
            "Paste fresh credentials from AWS Academy Learner Lab to continue grading missions.",
            0,
            { action: "update-aws-key" },
          );
          const openBtn = document.getElementById("mission-result-open");
          const linkEl = document.getElementById("mission-result-link");
          if (openBtn) {
            openBtn.hidden = false;
            openBtn.textContent = Game.tr("awsPill.updateKey", null, "Update AWS Key");
          }
          if (linkEl) linkEl.hidden = true;
        }
      } else if (info.status === "missing") {
        this.status?.("Signed in. Paste your AWS Academy Learner Lab credentials in Account before grading.");
      } else if (info.status === "unauthenticated") {
        this.showKeyDialog?.("Your sign-in session expired. Please sign in again.");
      } else if (info.status === "valid" && this._bannerAction === "update-aws-key") {
        this.showMissionBanner?.("clear");
      }
    } else if (info.status === "valid" && this._bannerAction === "update-aws-key") {
      this.showMissionBanner?.("clear");
    }

    return info;
  }

  updateKeyButtonState() {
    const hasAuth = Boolean(this.getAuthToken());
    const user = getCurrentUser();
    const keyBtn = typeof document !== "undefined" ? document.getElementById("key-button") : null;
    const keyLabel = typeof document !== "undefined" ? document.getElementById("key-button-label") : null;
    if (keyBtn) {
      keyBtn.classList?.toggle?.("needs-key", !hasAuth);
      const labelText = hasAuth
        ? Game.tr("nav.account", null, "Account")
        : Game.tr("common.signIn", null, "Sign In");
      if (keyLabel) {
        keyLabel.textContent = labelText;
      } else {
        keyBtn.textContent = labelText;
      }
      if (user?.email) keyBtn.title = `Signed in as ${user.email}. Click to manage AWS connection or sign out.`;
    }
    const authStatusEl = typeof document !== "undefined" ? document.getElementById("auth-account-email") : null;
    if (authStatusEl) {
      authStatusEl.textContent = hasAuth && user?.email
        ? Game.tr("common.signedInAs", { email: user.email }, "Signed in as {email}")
        : Game.tr("common.notSignedIn", null, "Not signed in");
    }
    const cancelBtn = typeof document !== "undefined" ? document.getElementById("cancel-key") : null;
    if (cancelBtn) {
      cancelBtn.textContent = hasAuth
        ? Game.tr("common.close", null, "Close")
        : Game.tr("key.exploreGuest", null, "Explore without signing in");
    }
    return hasAuth;
  }

  promptForKeyIfMissing() {
    if (this._initialKeyPrompted) return false;
    if (this.getAuthToken()) return false;
    if (typeof document !== "undefined" && document.querySelector?.("dialog[open]")) return false;
    this._initialKeyPrompted = true;
    this.showKeyDialog(
      "Welcome! Sign in with your approved account to start graded AWS missions — or click Explore without signing in to look around first.",
    );
    return true;
  }

  async refreshGraderModePicker(tokenOverride = "") {
    const picker = document.getElementById?.("grader-mode-picker");
    const sourceGroup = document.getElementById?.("grader-source-group");
    const sourceEl = document.getElementById?.("grader-source");
    if (!picker || !sourceEl || !this.api?.fetchGraderOptions) return [];

    const options = await this.api.fetchGraderOptions(tokenOverride);
    const pyBackend = options?.backends?.find(b => b.id === "python");
    const sources = Array.isArray(pyBackend?.sources) ? pyBackend.sources : [];
    this._graderSourcesById = new Map(sources.map(src => [src.id, src]));
    if (sources.length <= 1) {
      picker.hidden = true;
      if (sources.length === 1) {
        this.api?.setSource?.({ source: sources[0].id });
        this._awsConnectUi?.setPackEnvironment?.(sources[0].targetEnvironment || "aws_academy");
      }
      return sources;
    }

    sourceEl.innerHTML = "";
    for (const src of sources) {
      const opt = document.createElement("option");
      opt.value = src.id;
      const envTag = src.targetEnvironment && typeof formatTargetEnvironmentLabel === "function"
        ? ` [${formatTargetEnvironmentLabel(src.targetEnvironment)}]`
        : "";
      opt.textContent = `${src.label || src.id}${envTag}`;
      sourceEl.appendChild(opt);
    }
    const saved = localStorage.getItem(SOURCE_STORAGE_KEY);
    const preferred = saved && sources.some(s => s.id === saved)
      ? saved
      : (sources.some(s => s.id === options?.defaultSource) ? options.defaultSource : sources[0].id);
    sourceEl.value = preferred;
    const selectedSrc = this._graderSourcesById.get(preferred);
    if (selectedSrc) {
      this._awsConnectUi?.setPackEnvironment?.(selectedSrc.targetEnvironment || "aws_academy");
    }
    if (sourceGroup) sourceGroup.hidden = false;
    picker.hidden = false;
    return sources;
  }

  async syncProgress({ externalKeyChange = false, skipClaim = false } = {}) {
    const token = await this.getFreshIdToken();
    const identity = this.getAuthIdentity(), reset = localStorage.getItem(MARKS_RESET_KEY);
    const prevIdentity = this.progressKey;
    const changed = identity !== prevIdentity || reset !== this.progressReset;
    if (prevIdentity && identity !== prevIdentity) {
      clearAllQuestStorage(sessionStorage);
      this.api?.closeSocket?.();
      this.lastGradeOutcome = null;
      this.activeGuideInfo = null;
      this.failedTaskId = "";
      this.updateLastResultPill?.();
      const taskDlg = document.getElementById?.("task-dialog");
      if (taskDlg?.open) taskDlg.close?.();
    }
    const syncSeq = (this._progressSyncSeq = (this._progressSyncSeq || 0) + 1);
    this.progressKey = identity; this.progressReset = reset; this.progressChanging = true;
    this._packAllCompleted = false;
    this._packSummary = null;
    try {
      if (!externalKeyChange && !skipClaim) {
        if (token) {
          if (!this.sessionLocked) {
            await this.gameSession?.claim?.(token);
          }
        } else {
          await this.gameSession?.clear?.();
        }
        if (identity !== this.progressKey || reset !== this.progressReset) return;
      }
      this.guideRotation?.selectAccount?.(identity, reset);
      this.guard.release();
      if (!await this.progress.selectAccount(identity, reset)) return;
      const seed = initialGameSave(), data = this.progress.data;
      seed.adventure = { chests: data.chests, boss: data.boss };
      seed.equipment.finish = data.finish;
      seed.missions = data.passed;
      this.resumeSave = seed;
      await this.gameSave.selectAccount(token, seed);
      if (identity !== this.progressKey || reset !== this.progressReset) return;
    } finally {
      if (this._progressSyncSeq === syncSeq) this.progressChanging = false;
    }
    this.updateAdventure();
    if (token && !this.sessionLocked) {
      this.syncServerGuideStatus?.();
    }
    this.updateMultiplayerConnection?.();
    if (changed && this.map.id === "village" && this.boss?.GetComponent("NPCController")._stateMachine._currentState &&
        !this.boss.GetComponent("HealthComponent").IsAlive()) this.respawnEnemy(this.boss, BOSS);
  }

  updateAdventure() {
    const data = this.progress.data;
    this.world?.setAdventure(data);
    this.player?.GetComponent("EquipWeapon").applyFinish();
    this.player?.GetComponent("EquipShield").applyFinish();
    this.applyMissionStats?.(false, 0);
    this.refreshGuideMarkers?.();
    document.getElementById("village-progress").textContent = Game.tr(
      "location.progress",
      {
        passed: data.passed.length,
        restored: Math.min(data.passed.length, BUILDINGS.length),
        total: BUILDINGS.length,
      },
      "AWS missions: {passed} | Village: {restored} / {total} restored",
    );
  }

  saveCheckpoint() {
    if (this.sessionLocked || !this.ready || this.progressChanging || this.restoringSave || this.resumeSave ||
        getTokenIdentity(this.gameSave.key) !== this.getAuthIdentity()) return;
    this.gameSave.update({
      schemaVersion: 2, checkpoint: this.map.id,
      equipment: { weapon: this.weapon, shield: this.shield, finish: this.progress.data.finish,
        spell: this.spell, level: this.magicLevel },
      adventure: { chests: this.progress.data.chests, boss: this.progress.data.boss },
      missions: this.progress.data.passed,
    });
  }

  restoreCheckpoint() {
    if (!this.resumeSave || !this.ready || !this.mapActorsReady() || this.traveling ||
        this.progressChanging || this.api.grading || this.talking) return;
    const state = this.resumeSave;
    this.restoringSave = true;
    try {
      const switchedMap = this.map.id !== state.checkpoint;
      if (switchedMap && !this.switchMap(state.checkpoint, true)) return;
      const controller = this.player.GetComponent("BasicCharacterController");
      const anchor = !switchedMap && this._coopSpawnApplied?.mapId === this.map.id
        ? [this._coopSpawnApplied.x, this._coopSpawnApplied.z]
        : this.map.spawn;
      const spawnCoords = this.remotePlayers?.players?.size > 0
        ? this.findClearLocalSpawn(anchor)
        : anchor;
      controller._target.position.set(spawnCoords[0], 0, spawnCoords[1]);
      controller._position?.set?.(spawnCoords[0], 0, spawnCoords[1]);
      controller._velocity.set(0, 0, 0);
      controller._stateMachine.SetState("idle");
      this.player.SetPosition(controller._target.position);
      this.dodge.remaining = 0;
      this.guard.release();
      const health = this.player.GetComponent("HealthComponent");
      health._health = health._maxHealth;
      health._UpdateUI();
      this.progress.data = { reset: this.progress.data.reset, passed: [...state.missions],
        chests: [...state.adventure.chests], boss: state.adventure.boss, finish: state.equipment.finish };
      this.progress.save();
      this.selectWeapon(state.equipment.weapon, true);
      this.selectShield(state.equipment.shield);
      this.spell = state.equipment.spell; this.magicLevel = 1;
      this.selectedSpells = null;
      document.querySelectorAll("[data-spell]").forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset.spell === this.spell)));
      this.updateAdventure();
      this.updateMagicUI();
      this.resumeSave = null;
      this.syncMultiplayerEquipState?.(true);
    } finally { this.restoringSave = false; }
  }

  selectWeapon(name, force = false) {
    if (!this.player || !Object.hasOwn(WEAPONS, name)) return false;
    const state = this.player.GetComponent("BasicCharacterController")._stateMachine._currentState?.Name;
    if (!force && (state === "attack" || this.dodge.active)) {
      this.status("Finish your swing or dodge before changing weapons."); return false;
    }
    if (this.weapon !== name) this.sound.play("equip");
    this.weapon = name;
    this.player.Broadcast({ topic: "inventory.equip", value: name === "Unarmed" ? null : name });
    document.querySelectorAll("[data-weapon]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.weapon === name)));
    this.updateGearSummary?.();
    this.saveCheckpoint();
    this.syncMultiplayerEquipState?.();
    return true;
  }

  selectShield(name) {
    if (!this.player || (name !== "None" && !Object.hasOwn(SHIELDS, name))) return false;
    this.guard.release();
    this.shield = name;
    this.player.Broadcast({ topic: "inventory.shield", value: name === "None" ? null : name });
    document.querySelectorAll("[data-shield]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.shield === name)));
    this.updateGearSummary?.();
    this.sound.play("equip");
    this.saveCheckpoint();
    this.syncMultiplayerEquipState?.();
    return true;
  }

  setGearDrawerExpanded(expanded, { persist = true } = {}) {
    const isOpen = Boolean(expanded);
    const doc = typeof document !== "undefined" ? document : null;
    const toggle = doc?.getElementById?.("hud-gear-toggle");
    const body = doc?.getElementById?.("hud-gear-body");
    if (toggle) toggle.setAttribute?.("aria-expanded", String(isOpen));
    if (body?.classList) {
      body.classList.toggle("is-collapsed", !isOpen);
      body.classList.toggle("is-expanded", isOpen);
    }
    if (persist && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("aws_warrior_gear_expanded_v2", isOpen ? "1" : "0");
      } catch {}
    }
    return isOpen;
  }

  updateGearSummary() {
    const doc = typeof document !== "undefined" ? document : null;
    if (!doc) return;
    const weaponEl = doc.getElementById?.("hud-gear-weapon");
    if (weaponEl) {
      const label = (typeof WEAPONS !== "undefined" && WEAPONS[this.weapon]?.label) || this.weapon || "Sword";
      weaponEl.textContent = label;
    }
    const shieldEl = doc.getElementById?.("hud-gear-shield");
    if (shieldEl) {
      const label = this.shield === "None"
        ? Game.tr("hud.noShield", null, "No shield")
        : ((typeof SHIELDS !== "undefined" && SHIELDS[this.shield]) || this.shield || "Shield");
      shieldEl.textContent = label;
    }
  }

  updateActionDock() {
    const doc = typeof document !== "undefined" ? document : null;
    if (!doc) return;
    const dock = doc.getElementById?.("action-dock");
    if (!dock) return;

    const setRing = (btn, progress, cdText = "") => {
      if (!btn) return;
      const p = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
      if (btn._lastDockProg !== p) {
        btn.style?.setProperty?.("--dock-progress", String(p));
        btn._lastDockProg = p;
      }
      const cdEl = btn._dockCdEl || (btn._dockCdEl = btn.querySelector?.(".dock-cd-text") || null);
      if (cdEl && cdEl.textContent !== cdText) {
        cdEl.textContent = cdText;
      }
    };

    const ctrl = this.player?.GetComponent?.("BasicCharacterController");
    const keys = this.player?.GetComponent?.("BasicCharacterControllerInput")?._keys;
    const stateName = ctrl?._stateMachine?._currentState?.Name || "idle";

    // Attack button
    const attackBtn = doc.getElementById?.("dock-attack-btn");
    if (attackBtn) {
      const attacking = stateName === "attack";
      const attackAction = ctrl?._animations?.attack?.action;
      const clipDur = attackAction?.getClip?.()?.duration || 0;
      const prog = attacking && clipDur > 0 ? Math.min(100, ((attackAction.time || 0) / clipDur) * 100) : 100;
      attackBtn.classList?.toggle("is-active", attacking);
      attackBtn.classList?.toggle("is-ready", Boolean(this.ready && !attacking && !this.guard?.active && !this.dodge?.active));
      setRing(attackBtn, prog, "");
    }

    // Magic / Cloud Art button
    const magicBtn = doc.getElementById?.("dock-magic-btn");
    if (magicBtn) {
      const selected = Array.isArray(this.selectedSpells) ? this.selectedSpells : (this.spell ? [this.spell] : []);
      const spellKeys = typeof SPELLS !== "undefined" ? Object.keys(SPELLS) : [];
      const ultimate = spellKeys.length > 0 && spellKeys.every(id => selected.includes(id));
      const combo = typeof comboArtFor === "function" ? comboArtFor(selected) : null;
      const firstSpell = typeof SPELLS !== "undefined" ? SPELLS[selected[0] || this.spell] : null;
      const cost = typeof SPELLS !== "undefined"
        ? selected.reduce((sum, id) => sum + (SPELLS[id]?.cost ?? 0), 0)
        : 0;
      const balance = this.voiceWallet?.wallet?.balance ?? 0;
      const isFree = this.infinitiveMagic === true;
      const cd = isFree ? 0 : Math.max(0, Number(this.magic?.cooldown) || 0);
      if (cd > 0) {
        const selectedCd = typeof SPELLS !== "undefined" && selected.length
          ? Math.max(...selected.map(id => SPELLS[id]?.cooldown || 0))
          : 12;
        this._dockMagicMaxCd = Math.max(this._dockMagicMaxCd || 0, cd, selectedCd || 12);
      } else {
        this._dockMagicMaxCd = 0;
      }
      const hasPending = Boolean(this.voiceWallet?.pending);
      const locked = !isFree && !hasPending && (!selected.length || balance < cost);
      const ready = Boolean(this.ready && selected.length && cd <= 0 && !locked && !this.voiceWallet?.busy);
      magicBtn.classList?.toggle("is-ultimate", Boolean(ultimate || combo));
      magicBtn.classList?.toggle("is-cooldown", cd > 0);
      magicBtn.classList?.toggle("is-locked", locked && cd <= 0);
      magicBtn.classList?.toggle("is-ready", ready);
      const artNameEl = doc.getElementById?.("dock-art-name");
      if (artNameEl) {
        const nameText = ultimate
          ? (this._nextUltimateRumbling ? "地鳴・踏境" : "全域部署")
          : combo
            ? combo.label
            : firstSpell
              ? firstSpell.label
              : Game.tr("dock.magic", null, "雲術 · Art");
        if (artNameEl.textContent !== nameText) artNameEl.textContent = nameText;
      }
      const artCostEl = doc.getElementById?.("dock-art-cost");
      if (artCostEl) {
        const costText = !selected.length ? "" : (isFree ? Game.tr("magic.freeBadge", null, "FREE") : `${cost} MP`);
        if (artCostEl.textContent !== costText) artCostEl.textContent = costText;
      }
      if (cd > 0) {
        const pct = (1 - cd / Math.max(0.1, this._dockMagicMaxCd || 12)) * 100;
        const cdStr = cd >= 10 ? String(Math.ceil(cd)) : cd.toFixed(1);
        setRing(magicBtn, pct, cdStr);
      } else if (locked) {
        const pct = cost > 0 ? Math.min(99, (balance / cost) * 100) : 0;
        setRing(magicBtn, pct, "");
      } else {
        setRing(magicBtn, 100, "");
      }
    }

    // Block / Parry button
    const blockBtn = doc.getElementById?.("dock-block-btn");
    if (blockBtn) {
      const broken = Math.max(0, Number(this.guard?.broken) || 0);
      const active = Boolean(this.guard?.active);
      const parry = active && (Number(this.guard?.parryWindow) || 0) > 0;
      const equipped = Boolean(this.guard?.equipped);
      blockBtn.classList?.toggle("is-broken", broken > 0);
      blockBtn.classList?.toggle("is-parry", parry);
      blockBtn.classList?.toggle("is-active", active);
      blockBtn.classList?.toggle("is-locked", !equipped);
      blockBtn.classList?.toggle("is-ready", equipped && !active && broken <= 0);
      if (broken > 0) {
        setRing(blockBtn, (1 - broken / 1.5) * 100, broken.toFixed(1));
      } else {
        setRing(blockBtn, equipped ? 100 : 0, "");
      }
    }

    // Dodge button
    const dodgeBtn = doc.getElementById?.("dock-dodge-btn");
    if (dodgeBtn) {
      const active = Boolean(this.dodge?.active);
      const cd = Math.max(0, Number(this.dodge?.cooldown) || 0);
      dodgeBtn.classList?.toggle("is-active", active);
      dodgeBtn.classList?.toggle("is-cooldown", !active && cd > 0);
      dodgeBtn.classList?.toggle("is-ready", !active && cd <= 0);
      if (!active && cd > 0) {
        setRing(dodgeBtn, (1 - cd / 1.8) * 100, cd.toFixed(1));
      } else {
        setRing(dodgeBtn, 100, "");
      }
    }

    // Jump button
    const jumpBtn = doc.getElementById?.("dock-jump-btn");
    if (jumpBtn) {
      const grounded = ctrl?.jumpGrounded !== false;
      jumpBtn.classList?.toggle("is-active", !grounded);
      jumpBtn.classList?.toggle("is-ready", grounded);
      setRing(jumpBtn, grounded ? 100 : 65, "");
    }

    // Sprint indicator
    const sprintEl = doc.getElementById?.("dock-sprint-indicator");
    if (sprintEl) {
      const sprinting = Boolean(keys?.shift && !this.guard?.active && this.ready && !this.traveling);
      sprintEl.classList?.toggle("is-active", sprinting);
    }
  }

  selectHero(id) {
    const profile = getHeroProfile(id);
    if (!this.player) return false;
    const changed = this.hero !== profile.id;
    this.hero = saveHeroChoice(profile.id);
    document.querySelectorAll("[data-hero]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.hero === this.hero)));
    const controller = this.player.GetComponent("BasicCharacterController");
    controller?.setHero?.(this.hero);
    if (changed) {
      this.sound?.play?.("equip");
      this.status(`Hero: ${profile.label}`);
    }
    this.syncMultiplayerEquipState?.();
    return true;
  }

  cycleWeapon(step = 1) {
    return this.selectWeapon(nextWeapon(Object.keys(WEAPONS), this.weapon, step));
  }

  cycleShield(step = 1) {
    return this.selectShield(nextWeapon(["None", ...Object.keys(SHIELDS)], this.shield, step));
  }

  selectCloudArt(art, { castIfSelected = false } = {}) {
    if (!art?.spells?.length || this.voiceWallet?.busy ||
        (!this.infinitiveMagic && this.voiceWallet?.checking > 0) || this.voiceWallet?.pending) return false;
    const currentKey = canonicalSpellKey(this.selectedSpells ?? [this.spell]);
    const nextKey = canonicalSpellKey(art.spells);
    if (castIfSelected && currentKey === nextKey) return this.castMagic();
    this.selectedSpells = [...art.spells];
    this.spell = this.selectedSpells[0];
    document.querySelectorAll?.("[data-spell]")?.forEach(item =>
      item.setAttribute("aria-pressed", String(this.selectedSpells.includes(item.dataset.spell))));
    this.updateMagicUI();
    this.sound?.play?.("uiClick");
    this.status?.(`Cloud Art: ${art.englishLabel} · ${art.label} (${this.infinitiveMagic ? "Free" : `${art.cost} MP`})`);
    this.saveCheckpoint?.();
    return true;
  }

  cycleCloudArt(step = 1) {
    if (this.voiceWallet?.busy || (!this.infinitiveMagic && this.voiceWallet?.checking > 0) ||
        this.voiceWallet?.pending) return false;
    const balance = this.voiceWallet?.wallet?.balance ?? 0;
    const available = availableCloudArts(balance, this.infinitiveMagic === true);
    const pool = available.length ? available : CLOUD_ART_CATALOG.filter(art => art.tier === "base");
    if (!pool.length) return false;
    const currentKey = canonicalSpellKey(this.selectedSpells ?? [this.spell]);
    const currentIdx = pool.findIndex(art => canonicalSpellKey(art.spells) === currentKey);
    const delta = step < 0 ? -1 : 1;
    const nextIdx = currentIdx < 0
      ? (delta > 0 ? 0 : pool.length - 1)
      : (currentIdx + delta + pool.length) % pool.length;
    return this.selectCloudArt(pool[nextIdx]);
  }

  toggleSpell(id) {
    if (!Object.hasOwn(SPELLS, id) || this.voiceWallet?.busy ||
        (!this.infinitiveMagic && this.voiceWallet?.checking > 0) || this.voiceWallet?.pending) return false;
    const selected = new Set(this.selectedSpells ?? [this.spell]);
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    this.selectedSpells = [...selected];
    if (selected.size) this.spell = this.selectedSpells[0];
    document.querySelectorAll("[data-spell]").forEach(item =>
      item.setAttribute("aria-pressed", String(selected.has(item.dataset.spell))));
    this.updateMagicUI();
    this.sound?.play?.("uiClick");
    this.saveCheckpoint();
    return true;
  }

  triggerControlAction(action) {
    if (this.progressChanging) return false;
    if (action === "attack") {
      if (!this.ready || this.traveling || !this.player?.GetComponent("HealthComponent")?.IsAlive() ||
          this.guard.active || this.dodge.active) return false;
      const input = this.player.GetComponent("BasicCharacterControllerInput");
      const controller = this.player.GetComponent("BasicCharacterController");
      input._keys.space = true;
      if (controller) controller.tapAttack = true;
      return true;
    }
    if (action === "magic") return Boolean(this.castMagic());
    if (action === "cycle-art") return this.cycleCloudArt(1);
    if (action === "dodge") return this.tryDodge();
    if (action === "jump") return Boolean(this.tryJump?.());
    if (action === "task") { this.talkToGuide(); return true; }
    if (action === "gate") return this.useGate();
    if (action === "weapon") return this.cycleWeapon(1);
    if (action === "shield") return this.cycleShield(1);
    if (action === "camera") return Boolean(this.cycleCameraViewport?.(1));
    if (action === "target") return Boolean(this.cycleLockedTarget?.(1));
    return false;
  }

  syncCameraViewportUI() {
    const list = Game.CAMERA_VIEWPORTS;
    const idx = Number.isInteger(this.cameraViewportIndex) && this.cameraViewportIndex >= 0
      ? this.cameraViewportIndex % list.length : 0;
    const preset = list[idx] || list[0];
    const labelEl = typeof document !== "undefined" ? document.getElementById?.("camera-view-label") : null;
    if (labelEl) {
      const viewLabel = this.cameraViewportCustom
        ? Game.tr("camera.custom", null, "Custom")
        : Game.tr(`camera.${preset.id}`, null, preset.label);
      labelEl.textContent = Game.tr("controls.viewPrefix", { label: viewLabel }, "View: {label}");
    }
    const selectEl = typeof document !== "undefined" ? document.getElementById?.("camera-view") : null;
    if (selectEl && selectEl.value !== preset.id) {
      selectEl.value = preset.id;
    }
    return preset;
  }

  setCameraViewport(indexOrId, { announce = true } = {}) {
    const list = Game.CAMERA_VIEWPORTS;
    let idx = 0;
    if (typeof indexOrId === "number" && Number.isFinite(indexOrId)) {
      idx = ((Math.trunc(indexOrId) % list.length) + list.length) % list.length;
    } else if (typeof indexOrId === "string") {
      const found = list.findIndex(v => v.id === indexOrId);
      idx = found >= 0 ? found : 0;
    }
    const preset = list[idx];
    this.cameraViewportIndex = idx;
    this.cameraViewportCustom = false;
    this.cameraDistance = preset.distance;
    this.cameraYaw = preset.yaw;
    this.cameraPitch = preset.pitch;
    this.syncCameraViewportUI();
    if (announce) {
      this.sound?.play?.("uiClick");
      this.status?.(`Camera view: ${preset.label} (${idx + 1}/${list.length}) — press E to cycle`);
    }
    return preset;
  }

  cycleCameraViewport(step = 1) {
    if (this.cameraViewportCustom) {
      return this.setCameraViewport(0);
    }
    const list = Game.CAMERA_VIEWPORTS;
    const current = Number.isInteger(this.cameraViewportIndex) ? this.cameraViewportIndex : 0;
    const delta = step < 0 ? -1 : 1;
    const nextIdx = (current + delta + list.length) % list.length;
    return this.setCameraViewport(nextIdx);
  }

  resetCameraViewport({ announce = true } = {}) {
    return this.setCameraViewport(0, { announce });
  }

  scrollEquipment(event) {
    const rawDelta = event.deltaY || (event.wheelDelta ? -event.wheelDelta : 0);
    if (!rawDelta ||
        event.target?.closest?.(".quest-card, .magic-preset-bar, .voice-feedback, .voice-chat, .marks-panel-scroll, dialog, select, textarea") ||
        document.querySelector("dialog[open]") ||
        !this.ready || this.traveling || this.progressChanging || !this.player.GetComponent("HealthComponent").IsAlive()) return;
    event.preventDefault();
    if (!event.shiftKey) {
      const deltaPx = event.deltaMode === 1
        ? rawDelta * 32
        : event.deltaMode === 2
          ? rawDelta * 120
          : event.ctrlKey
            ? rawDelta * 4
            : rawDelta;
      this.cameraDistance = THREE.MathUtils.clamp(this.cameraDistance + deltaPx * 0.02, 18, 46);
      this.cameraViewportCustom = true;
      this.syncCameraViewportUI?.();
      return;
    }
    const now = performance.now();
    if (now - (this.lastWeaponScroll ?? -Infinity) < 160) return;
    if (this.selectWeapon(nextWeapon(Object.keys(WEAPONS), this.weapon, rawDelta))) this.lastWeaponScroll = now;
  }

  startBlock() {
    if (!this.ready || this.traveling || this.progressChanging || this.dodge.active ||
        !this.player.GetComponent("HealthComponent").IsAlive()) return false;
    if (!this.guard.equipped) { this.status("Choose a shield and let it load before blocking."); return false; }
    if (this.guard.broken > 0) return false;
    const controller = this.player.GetComponent("BasicCharacterController");
    if (controller._stateMachine._currentState?.Name === "attack") return false;
    if (this.guard.press) this.guard.press();
    else this.guard.held = true;
    controller._velocity.multiplyScalar(0.4);
    this.player.GetComponent("BasicCharacterControllerInput")._keys.space = false;
    return true;
  }

  tryDodge() {
    if (!this.ready || this.progressChanging || !this.player.GetComponent("HealthComponent").IsAlive()) return false;
    const controller = this.player.GetComponent("BasicCharacterController");
    if (controller._stateMachine._currentState?.Name === "attack") return false;
    const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
    const direction = keys.left ? { x: -forward.z, z: forward.x } :
      keys.right ? { x: forward.z, z: -forward.x } :
        { x: forward.x * (keys.forward ? 1 : -1), z: forward.z * (keys.forward ? 1 : -1) };
    if (!this.dodge.start(direction)) return false;
    this.guard.release();
    controller._velocity.set(0, 0, 0);
    controller._stateMachine.SetState("idle");
    const pos = this.player._position;
    if (pos) {
      this.juice?.spawnDashDust?.(this.scene, pos.x, pos.y || 0, pos.z, direction.x, direction.z);
      const yaw = Math.atan2(direction.x, direction.z);
      this.animeCombatFx?.spawnDodgeAfterimage?.({ x: pos.x, y: pos.y || 0, z: pos.z, yaw, color: 0x38bdf8 });
      this.animeCombatFx?.triggerSpeedlines?.(0.32, "#bae6fd");
    }
    this.sound.play("dodge");
    return true;
  }

  tryJump(opts = null) {
    if (!this.ready || this.traveling || this.progressChanging || this.dodge.active || this.guard.active ||
        !this.player?.GetComponent?.("HealthComponent")?.IsAlive?.()) return false;
    const controller = this.player.GetComponent("BasicCharacterController");
    if (!controller?.startJump?.(opts)) return false;
    this.sound?.play?.("dodge");
    return true;
  }

  rewardBoss() {
    if (this.progressChanging || !this.progress.defeatBoss()) return;
    this.progress.selectFinish("crystal");
    this.updateAdventure();
    this.sound.play("success");
    this.status("Crystal Warden defeated! Crystal weapon finish unlocked. Ordinary monsters still check your AWS tasks.");
    this.saveCheckpoint();
  }

  onMonsterDefeated(position) {
    const outcome = this.worldEvents?.recordKill(position);
    if (!outcome?.resolved || !this.player) return;
    const health = this.player.GetComponent("HealthComponent");
    if (health?.IsAlive()) {
      health._health = Math.min(health._maxHealth, health._health + 20);
      health._UpdateUI();
      document.getElementById("health-value").textContent = `${health._health} / ${health._maxHealth}`;
    }
    this.feedback.show(this.player._position.clone().add(new THREE.Vector3(0, 8, 0)), "AZ RESTORED!", "#7dffd0");
    this.sound.play("success");
  }

  showCombatManual() {
    const strength = this.player?.GetComponent("HealthComponent")._params.strength ?? 50;
    const table = (id, rows) => {
      const body = document.getElementById(id);
      body.replaceChildren();
      for (const values of rows) {
        const row = document.createElement("tr");
        values.forEach((value, index) => {
          const cell = document.createElement(index ? "td" : "th");
          if (!index) cell.scope = "row";
          cell.textContent = value;
          row.appendChild(cell);
        });
        body.appendChild(row);
      }
    };
    document.getElementById("manual-mode").textContent = Game.tr(
      "manual.mode",
      null,
      "Each cloud art has a fixed MP cost, reserved on the server before casting. Misses still cost MP. " +
      "Earn MP through graded voice activities or passed AWS lab missions (+20 MP), not by marking signs as read. " +
      "MP is capped at 100. Use the Ready tab (or press I / [ ]) to pick from arts your MP can currently cast without memorizing key combos. " +
      "Combat effects run locally; only the MP wallet and reservation cooldown are server-enforced.",
    );
    document.getElementById("manual-strength").textContent = Game.tr(
      "manual.strength",
      { strength },
      "Weapon damage below uses your current Power ({strength}). Damage = Power x weapon multiplier; speed is an animation multiplier, not attacks per second. Reach and spell ranges use world units.",
    );
    table("manual-weapons", Object.entries(WEAPONS).map(([name, weapon]) => [
      Game.tr(`manual.weapon.${name}`, null, weapon.label),
      Math.round(strength * (name === "Unarmed" ? 1 : weapon.damage)),
      `${name === "Unarmed" ? 1 : weapon.damage}x`,
      `${weapon.speed}x`,
      weapon.reach || 5,
      Game.tr(`manual.style.${weapon.style.replace(/\s+/g, "_")}`, null, weapon.style),
    ]));
    table("manual-spells", Object.entries(SPELLS).map(([id, spell]) => [
      Game.tr(`manual.spell.${id}.name`, null, `${spell.label} (${spell.service})`),
      spellDamage(id, 1, strength),
      spell.range,
      `${spell.cost} MP / ${spell.cooldown}s`,
      Game.tr(`manual.spell.${id}.effect`, null, spell.tradeoff),
      Game.tr(`manual.spell.${id}.bestFor`, null, spell.bestFor),
    ]));
    const localizedShields = Object.entries(SHIELDS)
      .map(([id, label]) => Game.tr(`manual.shield.${id}`, null, label))
      .join(", ");
    document.getElementById("manual-shields").textContent = Game.tr(
      "manual.shieldsText",
      { shields: localizedShields },
      "{shields}. All five have the same protection; appearance differs. Hold L to block frontal hits within 60 degrees of facing. Sides and rear remain exposed. Heavy hits deal half damage (rounded up), break guard for 1.5 seconds, and require a fresh L press. Timed Perfect Parry: pressing L within 0.25 seconds of a frontal hit negates all damage without breaking guard, reflects ranged spikes for 2x damage, and staggers melee attackers (+25% bonus damage taken for 2.5 seconds).",
    );
    this.guard.release();
    if (this.player) {
      const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
      Object.keys(keys).forEach(key => { keys[key] = false; });
    }
    const dialog = document.getElementById("combat-manual");
    const wasOpen = Boolean(dialog.open);
    if (!wasOpen) {
      this.selectManualTab?.("controls");
      dialog.showModal();
      this.sound?.play?.("dialogOpen");
    }
    document.getElementById("manual-content").scrollTop = 0;
  }

  selectManualTab(tabId) {
    if (!["controls", "combat", "arts", "voice", "world"].includes(tabId)) return false;
    this.manualTab = tabId;
    if (typeof document?.querySelectorAll !== "function") return true;
    document.querySelectorAll("[data-manual-tab]").forEach(btn => {
      const selected = btn.dataset?.manualTab === tabId;
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll("[data-manual-panel]").forEach(panel => {
      panel.hidden = panel.dataset?.manualPanel !== tabId;
    });
    const content = document.getElementById("manual-content");
    if (content) content.scrollTop = 0;
    return true;
  }

  bindUI() {
    if (typeof initI18n === "function") {
      void initI18n({
        onChanged: () => this.refreshLocalizedUI(),
        focusTarget: () => this.renderer?.domElement,
      }).then(() => this.refreshLocalizedUI());
    }
    if (typeof bindChromeReminderBanner === "function" && typeof document !== "undefined") {
      const chromeBanner = document.getElementById("chrome-reminder-banner");
      const chromeClose = document.getElementById("chrome-reminder-close");
      this._preventFocusSteal?.(chromeBanner);
      bindChromeReminderBanner({
        bannerEl: chromeBanner,
        closeEl: chromeClose,
        onDismiss: () => this._ensureCanvasKeyboardFocus?.({ force: true }),
      });
    }
    bindServiceReader(this, THREE);
    document.getElementById("game-save-retry").onclick = () =>
      (this.gameSave.status === "conflict" || this.gameSave.status === "blocked")
        ? this.gameSave.load({ discard: true })
        : (this.gameSave.document && this.gameSave.pending ? this.gameSave.flush() : this.gameSave.load());
    window.addEventListener("online", () => {
      if (this.gameSave.status === "offline")
        this.gameSave.document ? this.gameSave.flush() : this.gameSave.load();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") this.gameSave.flush();
    });
    const manual = document.getElementById("combat-manual");
    document.getElementById("manual-button").onclick = () => this.showCombatManual();
    const closeManual = () => {
      if (manual.open) {
        manual.close();
        this._restoreKeyboardAfterOverlay?.();
      }
    };
    document.getElementById("manual-close").onclick = closeManual;
    const manualCloseX = document.getElementById("manual-close-x");
    if (manualCloseX) manualCloseX.onclick = closeManual;
    const manualTabs = [...(manual?.querySelectorAll?.("[data-manual-tab]") || [])];
    manualTabs.forEach(tabBtn => {
      tabBtn.onclick = () => {
        this.selectManualTab(tabBtn.dataset.manualTab);
        this.sound?.play?.("uiClick");
      };
    });
    const manualTablist = manual?.querySelector?.('.manual-tablist[role="tablist"]');
    if (manualTablist && manualTabs.length) {
      manualTablist.addEventListener("keydown", event => {
        const idx = manualTabs.indexOf(event.target);
        if (idx === -1) return;
        let next = -1;
        if (event.key === "ArrowRight") next = (idx + 1) % manualTabs.length;
        else if (event.key === "ArrowLeft") next = (idx - 1 + manualTabs.length) % manualTabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = manualTabs.length - 1;
        if (next >= 0) {
          event.preventDefault();
          manualTabs[next].focus();
          this.selectManualTab(manualTabs[next].dataset.manualTab);
          this.sound?.play?.("uiClick");
        }
      });
    }
    manual.addEventListener("close", () => this._restoreKeyboardAfterOverlay?.());
    this.spell = "lightning";
    this.magicLevel = 1;
    Object.entries(SPELLS).forEach(([id, spell], index) => {
      const button = document.createElement("button");
      const slotKey = index + 3;
      button.type = "button";
      const enLine = document.createElement("span"), zhLine = document.createElement("span");
      enLine.className = "spell-btn-en";
      enLine.textContent = `${spell.englishLabel} · ${spell.cost} MP`;
      zhLine.className = "spell-btn-zh";
      zhLine.textContent = spell.label;
      button.replaceChildren?.(enLine, zhLine);
      if (!button.replaceChildren) button.textContent = `${spell.englishLabel} · ${spell.cost} MP\n${spell.label}`;
      button.title = `[${slotKey}] ${spell.service}: ${spell.tradeoff}`;
      button.style.borderLeft = `4px solid #${spell.color.toString(16).padStart(6, "0")}`;
      button.dataset.spell = id;
      button.dataset.slot = String(slotKey);
      button.setAttribute("aria-pressed", String(id === this.spell));
      button.onclick = () => {
        this.toggleSpell(id);
        this.renderer?.domElement?.focus?.({ preventScroll: true });
      };
      document.getElementById("magic-bar").appendChild(button);
    });
    document.querySelectorAll?.("[data-magic-tab]")?.forEach(button => {
      button.onclick = () => {
        this.setMagicTab(button.dataset.magicTab);
        this.renderer?.domElement?.focus?.({ preventScroll: true });
      };
    });
    document.getElementById("magic-cast").onclick = () => {
      this.castMagic();
      this.renderer?.domElement?.focus?.({ preventScroll: true });
    };
    const summitBtn = document.getElementById?.("summit-blessing-btn");
    if (summitBtn) {
      summitBtn.onclick = () => {
        this.castSummitBlessing();
        this.renderer?.domElement?.focus?.({ preventScroll: true });
      };
    }
    document.querySelectorAll?.("[data-control-action]")?.forEach(item => {
      item.onclick = () => {
        this.triggerControlAction(item.dataset.controlAction);
        this.renderer?.domElement?.focus?.({ preventScroll: true });
      };
    });
    const gearToggle = document.getElementById?.("hud-gear-toggle");
    if (gearToggle) {
      let savedExpanded = false;
      try {
        savedExpanded = typeof localStorage !== "undefined" && localStorage.getItem("aws_warrior_gear_expanded_v2") === "1";
      } catch {}
      this.setGearDrawerExpanded(savedExpanded, { persist: false });
      gearToggle.onclick = () => {
        const next = gearToggle.getAttribute("aria-expanded") !== "true";
        this.setGearDrawerExpanded(next, { persist: true });
        this.sound?.play?.("uiClick");
        this.renderer?.domElement?.focus?.({ preventScroll: true });
      };
    }
    this.updateGearSummary?.();
    document.querySelectorAll?.("[data-dock-action]")?.forEach(btn => {
      const action = btn.dataset.dockAction;
      if (action === "block") {
        let downAt = 0;
        btn.addEventListener?.("pointerdown", event => {
          if (event.button !== undefined && event.button !== 0) return;
          if (this._dockBlockPulseTimer) {
            clearTimeout(this._dockBlockPulseTimer);
            this._dockBlockPulseTimer = null;
          }
          downAt = performance.now();
          this.startBlock();
        });
        btn.addEventListener?.("pointerup", () => {
          const heldMs = performance.now() - downAt;
          if (heldMs < 240 && this.guard?.active) {
            if (this._dockBlockPulseTimer) clearTimeout(this._dockBlockPulseTimer);
            this._dockBlockPulseTimer = setTimeout(() => {
              this._dockBlockPulseTimer = null;
              this.guard?.release?.();
            }, 260);
          } else {
            this.guard?.release?.();
          }
          this.renderer?.domElement?.focus?.({ preventScroll: true });
        });
        const cancelBlock = () => {
          if (!this._dockBlockPulseTimer) this.guard?.release?.();
        };
        btn.addEventListener?.("pointerleave", cancelBlock);
        btn.addEventListener?.("pointercancel", cancelBlock);
        btn.onclick = event => {
          if (event?.detail === 0) {
            if (this._dockBlockPulseTimer) clearTimeout(this._dockBlockPulseTimer);
            if (this.startBlock()) {
              this._dockBlockPulseTimer = setTimeout(() => {
                this._dockBlockPulseTimer = null;
                this.guard?.release?.();
              }, 260);
            }
            this.renderer?.domElement?.focus?.({ preventScroll: true });
          }
        };
      } else if (action === "jump") {
        btn.addEventListener?.("pointerdown", event => {
          if (event.button !== undefined && event.button !== 0) return;
          this._dockJumpHeld = true;
          this.physics?.setJumpHeld?.(true);
          this.tryJump({ fromInput: true });
        });
        const releaseJump = () => {
          if (!this._dockJumpHeld) return;
          this._dockJumpHeld = false;
          this.physics?.setJumpHeld?.(false);
          this.renderer?.domElement?.focus?.({ preventScroll: true });
        };
        btn.addEventListener?.("pointerup", releaseJump);
        btn.addEventListener?.("pointerleave", releaseJump);
        btn.addEventListener?.("pointercancel", releaseJump);
        btn.onclick = event => {
          if (event?.detail === 0) {
            this.tryJump();
            this.renderer?.domElement?.focus?.({ preventScroll: true });
          }
        };
      } else {
        btn.onclick = () => {
          if (action === "magic") this.castMagic();
          else if (action === "dodge") this.tryDodge();
          else this.triggerControlAction(action);
          this.renderer?.domElement?.focus?.({ preventScroll: true });
        };
      }
    });
    this.updateActionDock?.();
    const soundButton = document.getElementById("sound-button");
    const soundVolume = document.getElementById("sound-volume");
    const soundVolumeValue = document.getElementById("sound-volume-value");
    const settingsSoundToggle = document.getElementById("settings-sound-toggle");
    const settingsBgmToggle = document.getElementById("settings-bgm-toggle");
    const bgmVolume = document.getElementById("bgm-volume");
    const bgmVolumeValue = document.getElementById("bgm-volume-value");
    const voiceSelect = document.getElementById("attack-voice");
    const settingsButton = document.getElementById("settings-button");
    const settingsDialog = document.getElementById("settings-dialog");
    const settingsClose = document.getElementById("settings-close");
    const settingsCloseX = document.getElementById("settings-close-x");
    const editCharBtn = document.getElementById("edit-character-btn");
    if (editCharBtn) {
      editCharBtn.onclick = () => {
        if (settingsDialog?.open) settingsDialog.close?.();
        this.openCharacterSetup?.({ editing: true });
      };
    }
    const resetSettingsBtn = document.getElementById("reset-settings-btn");
    if (resetSettingsBtn) {
      resetSettingsBtn.onclick = () => {
        const ok = typeof window === "undefined" || typeof window.confirm !== "function"
          ? true
          : window.confirm("Reset character (name, hero, color) and local display settings? Your AWS sign-in and mission marks will NOT be affected.");
        if (!ok) return;
        try {
          localStorage.removeItem("aws_warrior_character_v2");
          localStorage.removeItem("aws_warrior_hero_v2");
          localStorage.removeItem(MP_NAME_KEY);
          localStorage.removeItem("aws-warrior:v2:quality");
          localStorage.removeItem("aws-warrior:v2:task-font-size");
          localStorage.removeItem(STT_ENGINE_STORAGE_KEY);
          localStorage.removeItem("aws-warrior:v2:debug-hud");
        } catch {}
        this.applySttEnginePreference?.("auto", { preload: false });
        this.setDebugHudEnabled?.(false, { persist: false });
        this.characterProfile = null;
        this.displayName = "";
        this.multiplayer?.setDisplayName?.("");
        this.heroColorId = "original";
        this.heroColor = null;
        this.quality = "medium";
        this.selectHero?.(DEFAULT_HERO);
        const qSelect = document.getElementById("quality");
        if (qSelect) qSelect.value = "medium";
        if (settingsDialog?.open) settingsDialog.close?.();
        this.openCharacterSetup?.({ editing: false });
      };
    }
    const sttEngineSelect = document.getElementById("stt-engine");
    if (sttEngineSelect) {
      sttEngineSelect.value = readSttEnginePreference();
      if (typeof window !== "undefined" && !canUseLiteRtMicFallback(window)) {
        const opt = sttEngineSelect.querySelector?.('option[value="litert"]');
        if (opt) opt.disabled = true;
      }
      sttEngineSelect.onchange = () => {
        const mode = saveSttEnginePreference(sttEngineSelect.value);
        this.applySttEnginePreference?.(mode, {
          preload: mode === "litert",
          deferVoiceRestart: Boolean(settingsDialog?.open),
        });
      };
      this.updateSttStatusIndicator?.();
    }
    const cameraViewSelect = document.getElementById("camera-view");
    if (cameraViewSelect) {
      this.syncCameraViewportUI();
      cameraViewSelect.onchange = () => {
        this.setCameraViewport(cameraViewSelect.value);
      };
    }
    const settingsDebugToggle = document.getElementById("settings-debug-toggle");
    if (settingsDebugToggle) {
      settingsDebugToggle.checked = Boolean(this._debugHudEnabled);
      settingsDebugToggle.onchange = () => {
        this.setDebugHudEnabled?.(Boolean(settingsDebugToggle.checked), { persist: true });
      };
    }
    const updateVoices = () => {
      const automatic = document.createElement("option");
      automatic.value = "";
      const voices = this.sound.cantoneseVoices();
      automatic.textContent = voices.length ? "自動 / Auto" : "系統廣東話 / System Cantonese";
      voiceSelect.replaceChildren(automatic, ...voices.map(voice => {
        const option = document.createElement("option");
        option.value = voice.voiceURI;
        option.textContent = voice.name;
        return option;
      }));
      voiceSelect.value = voices.some(voice => voice.voiceURI === this.sound.voiceURI) ? this.sound.voiceURI : "";
      voiceSelect.disabled = !this.sound.synthesis || !this.sound.Utterance;
    };
    voiceSelect.onchange = () => {
      this.sound.selectVoice(voiceSelect.value);
      this.sound.unlockSpeech();
      this.sound.speakAttack(SPELLS[this.spell].label);
    };
    this.sound.synthesis?.addEventListener("voiceschanged", updateVoices);
    updateVoices();
    const updateSound = () => {
      const sfxAudible = Boolean(this.sound.available && !this.sound.muted && this.sound.volume > 0);
      const bgmAudible = Boolean(this.bgm?.available && this.bgm.enabled && !this.bgm.masterMuted && this.bgm.volume > 0);
      const anyAudioOn = sfxAudible || bgmAudible;
      const anyAudioAvailable = Boolean(this.sound.available || this.bgm?.available);
      soundButton.textContent = anyAudioAvailable
        ? anyAudioOn
          ? Game.tr("nav.soundOn", null, "Sound: On")
          : Game.tr("nav.soundOff", null, "Sound: Off")
        : Game.tr("nav.soundNa", null, "Sound: N/A");
      soundButton.setAttribute("aria-pressed", String(!anyAudioOn));
      soundButton.disabled = !anyAudioAvailable;
      soundVolume.disabled = !this.sound.available;
      if (settingsSoundToggle) {
        settingsSoundToggle.checked = Boolean(this.sound.available && !this.sound.muted);
        settingsSoundToggle.disabled = !this.sound.available;
      }
      const pct = Math.round(this.sound.volume * 100);
      soundVolume.value = pct;
      if (soundVolumeValue) soundVolumeValue.textContent = `${pct}%`;
      if (this.bgm) {
        if (settingsBgmToggle) {
          settingsBgmToggle.checked = Boolean(this.bgm.available && this.bgm.enabled && !this.bgm.masterMuted);
          settingsBgmToggle.disabled = !this.bgm.available;
        }
        const bgmPct = Math.round(this.bgm.volume * 100);
        if (bgmVolume) {
          bgmVolume.value = bgmPct;
          bgmVolume.disabled = !this.bgm.available;
        }
        if (bgmVolumeValue) bgmVolumeValue.textContent = `${bgmPct}%`;
      }
    };
    this._updateSoundUI = updateSound;
    const unlockSound = () => {
      if (this.bgm?.enabled && !this.bgm.masterMuted && this.bgm.volume > 0) this.bgm.unlock();
      if (!this.sound.muted && this.sound.volume > 0) return this.sound.unlock().then(updateSound);
      return Promise.resolve(false);
    };
    const unlockSoundFromGesture = event => {
      if (event?.target?.closest?.("#sound-button, #settings-sound-toggle, #settings-bgm-toggle")) return;
      unlockSound();
    };
    if (settingsBgmToggle && this.bgm) {
      settingsBgmToggle.onchange = () => {
        if (settingsBgmToggle.checked) {
          if (this.bgm.volume <= 0) this.bgm.setVolume(0.55);
          this.bgm.setMasterMuted(false);
          this.bgm.setEnabled(true);
          this.bgm.unlock();
        } else {
          this.bgm.setEnabled(false);
        }
        updateSound();
      };
    }
    if (bgmVolume && this.bgm) {
      bgmVolume.oninput = () => {
        const pct = Number(bgmVolume.value);
        this.bgm.setVolume(pct / 100);
        if (bgmVolumeValue) bgmVolumeValue.textContent = `${Math.round(pct)}%`;
        if (pct > 0 && this.bgm.enabled && !this.bgm.masterMuted) this.bgm.unlock();
        updateSound();
      };
    }
    this._preventFocusSteal?.(soundButton);
    soundButton.onclick = () => {
      const sfxAudible = Boolean(this.sound.available && !this.sound.muted && this.sound.volume > 0);
      const bgmAudible = Boolean(this.bgm?.available && this.bgm.enabled && !this.bgm.masterMuted && this.bgm.volume > 0);
      const nextMuted = sfxAudible || bgmAudible;
      this.sound.setMuted(nextMuted);
      this.bgm?.setMasterMuted?.(nextMuted);
      if (!nextMuted) {
        if (this.sound.available && this.sound.volume <= 0) this.sound.setVolume(0.45);
        if (this.bgm?.available && !this.sound.available && !this.bgm.enabled) this.bgm.setEnabled(true);
        if (this.bgm?.available && this.bgm.enabled && this.bgm.volume <= 0) this.bgm.setVolume(0.55);
        unlockSound();
      }
      updateSound();
      this._ensureCanvasKeyboardFocus?.({ force: true });
    };
    if (settingsSoundToggle) {
      settingsSoundToggle.onchange = () => {
        const enabled = Boolean(settingsSoundToggle.checked);
        this.sound.setMuted(!enabled);
        if (enabled) {
          if (this.sound.volume <= 0) this.sound.setVolume(0.45);
          this.sound.unlock().then(updateSound);
        }
        updateSound();
      };
    }
    soundVolume.oninput = () => {
      const pct = Number(soundVolume.value);
      this.sound.setVolume(pct / 100);
      if (soundVolumeValue) soundVolumeValue.textContent = `${Math.round(pct)}%`;
      if (pct > 0 && !this.sound.muted) this.sound.unlock().then(updateSound);
      updateSound();
    };
    if (settingsButton && settingsDialog) {
      const closeSettings = () => {
        if (settingsDialog.open) {
          settingsDialog.close();
          // Flush deferred STT switch & re-anchor iPadOS First Responder synchronously inside
          // the click gesture (the HTML dialog "close" event fires asynchronously in a later task).
          this._flushDeferredVoiceSettings?.();
          this._restoreKeyboardAfterOverlay?.();
        }
      };
      settingsButton.onclick = () => {
        this.guard?.release?.();
        if (this.player) {
          const keys = this.player.GetComponent?.("BasicCharacterControllerInput")?._keys;
          if (keys) Object.keys(keys).forEach(key => { keys[key] = false; });
        }
        updateVoices();
        updateSound();
        this.syncCameraViewportUI();
        this.updateSttStatusIndicator?.();
        const dbgToggle = document.getElementById("settings-debug-toggle");
        if (dbgToggle) dbgToggle.checked = Boolean(this._debugHudEnabled);
        if (!settingsDialog.open) {
          settingsDialog.showModal?.();
          this.sound?.play?.("dialogOpen");
        }
      };
      if (settingsClose) settingsClose.onclick = closeSettings;
      if (settingsCloseX) settingsCloseX.onclick = closeSettings;
      settingsDialog.addEventListener("close", () => {
        this._flushDeferredVoiceSettings?.();
        this._restoreKeyboardAfterOverlay?.();
      });
      if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)) {
        const outside = e => {
          const r = settingsDialog.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        settingsDialog.addEventListener("pointerdown", e => { pressedOutside = outside(e); });
        settingsDialog.addEventListener("pointerup", e => { if (pressedOutside && outside(e)) closeSettings(); });
      }
    }
    document.addEventListener("pointerdown", unlockSoundFromGesture, { passive: true });
    document.addEventListener("touchstart", unlockSoundFromGesture, { passive: true });
    document.addEventListener("touchend", unlockSoundFromGesture, { passive: true });
    document.addEventListener("click", unlockSoundFromGesture, { passive: true });
    document.addEventListener("keydown", unlockSoundFromGesture);
    window.addEventListener("keydown", event => this.toggleInfinitiveMagic(event), true);
    for (const targetEl of [
      document.getElementById("mp-value"),
      document.querySelector?.(".mp-track"),
    ]) {
      if (!targetEl) continue;
      targetEl.addEventListener("click", event => {
        if (!event.altKey) return;
        event.preventDefault();
        this.setInfinitiveMagic(!this.infinitiveMagic);
        this.renderer?.domElement?.focus?.();
      });
    }
    document.addEventListener("visibilitychange", () => {
      this.sound.setPaused(document.hidden);
      this.bgm?.setPaused?.(document.hidden);
      if (document.hidden) this.guard.release();
    });
    updateSound();
    const dialog = document.getElementById("key-dialog");
    this.updateKeyButtonState();
    document.getElementById("key-button").onclick = () => {
      const st = this._awsAccountStatus?.status;
      this.showKeyDialog(
        undefined,
        st === "expired" || st === "missing" ? "aws-credentials" : "api-key",
      );
    };
    const marksButton = document.getElementById("marks-button");
    if (marksButton) marksButton.onclick = () => this.openMarksDialog();
    const taskMarksBtn = document.getElementById("task-marks-link");
    if (taskMarksBtn) {
      taskMarksBtn.onclick = () => {
        document.getElementById("task-dialog")?.close?.();
        this.openMarksDialog();
      };
    }
    const marksDialog = document.getElementById("marks-dialog");
    if (marksDialog) {
      document.getElementById("marks-close").onclick = () => marksDialog.close();
      const closeX = document.getElementById("marks-close-x");
      if (closeX) closeX.onclick = () => marksDialog.close();
      const refreshMarksBtn = document.getElementById("marks-refresh");
      if (refreshMarksBtn) refreshMarksBtn.onclick = () => this.loadInGameMarks();
      document.getElementById("marks-reset").onclick = () => this.resetInGameMarks();
      const tabAws = document.getElementById("marks-tab-aws");
      const tabVoice = document.getElementById("marks-tab-voice");
      if (tabAws) tabAws.onclick = () => this.selectMarksTab("aws");
      if (tabVoice) tabVoice.onclick = () => this.selectMarksTab("voice");
      const tablist = marksDialog.querySelector?.('.marks-tablist[role="tablist"]');
      if (tablist) {
        tablist.addEventListener("keydown", event => {
          const tabs = [tabAws, tabVoice].filter(Boolean);
          const idx = tabs.indexOf(event.target);
          if (idx === -1) return;
          let next = -1;
          if (event.key === "ArrowRight") next = (idx + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          if (next >= 0) {
            event.preventDefault();
            tabs[next].focus();
            this.selectMarksTab(tabs[next].id === "marks-tab-voice" ? "voice" : "aws");
          }
        });
      }
      const voiceSearch = document.getElementById("in-game-voice-search");
      const voiceType = document.getElementById("in-game-voice-type");
      const voiceFilter = document.getElementById("in-game-voice-filter");
      if (voiceSearch) voiceSearch.addEventListener("input", () => this.renderInGameVoiceMarks());
      if (voiceType) voiceType.addEventListener("change", () => this.renderInGameVoiceMarks());
      if (voiceFilter) voiceFilter.addEventListener("change", () => this.renderInGameVoiceMarks());
      marksDialog.addEventListener("close", () => {
        if (!document.querySelector?.("dialog[open]")) this._restoreKeyboardAfterOverlay?.();
      });
    }
    const reportDialog = document.getElementById("report-dialog");
    if (reportDialog) {
      const reportClose = document.getElementById("report-close");
      const reportReload = document.getElementById("report-reload");
      const reportFrame = document.getElementById("report-frame");
      const reportStatus = document.getElementById("report-status");
      if (reportClose) reportClose.onclick = () => reportDialog.close();
      if (reportReload) {
        reportReload.onclick = () => {
          if (!reportFrame || !this._activeReportUrl) return;
          if (reportStatus) {
            reportStatus.hidden = false;
            reportStatus.textContent = "Reloading report...";
          }
          reportFrame.src = this._activeReportUrl;
        };
      }
      if (reportFrame) {
        reportFrame.addEventListener("load", () => {
          if (reportFrame.src && reportFrame.src !== "about:blank" && reportStatus) {
            reportStatus.hidden = true;
            reportStatus.textContent = "";
          }
        });
        reportFrame.addEventListener("error", () => {
          if (reportStatus) {
            reportStatus.hidden = false;
            reportStatus.textContent = "Could not load this report (the link may have expired). Open My Marks to refresh.";
          }
        });
      }
      reportDialog.addEventListener("close", () => {
        this._activeReportUrl = "";
        if (reportFrame) reportFrame.src = "about:blank";
        if (reportStatus) {
          reportStatus.hidden = true;
          reportStatus.textContent = "";
        }
        if (!document.querySelector?.("dialog[open]")) this._restoreKeyboardAfterOverlay?.();
      });
    }
    const rpgDialogue = document.getElementById("rpg-dialogue");
    if (rpgDialogue) {
      const closeBtn = document.getElementById("rpg-dialogue-close");
      const acceptBtn = document.getElementById("rpg-accept-mission");
      const nextBtn = document.getElementById("rpg-dialogue-next");
      const speechEl = document.getElementById("rpg-dialogue-speech");
      if (closeBtn) closeBtn.onclick = () => this.closeNpcDialogue?.();
      if (nextBtn) nextBtn.onclick = () => this.cycleNpcSmallTalk?.();
      if (speechEl) {
        speechEl.onclick = () => {
          if (window.getSelection?.()?.toString?.()) return;
          this.cycleNpcSmallTalk?.();
        };
      }
      if (acceptBtn) acceptBtn.onclick = () => this.acceptNpcMissionFromDialog?.();
      const chatForm = document.getElementById("rpg-chat-form");
      const chatInput = document.getElementById("rpg-chat-input");
      const chatMic = document.getElementById("rpg-chat-mic");
      if (chatInput) {
        chatInput.addEventListener("keydown", e => e.stopPropagation());
        chatInput.addEventListener("keyup", e => e.stopPropagation());
      }
      if (chatForm) {
        chatForm.addEventListener("submit", e => {
          e.preventDefault();
          const msg = String(chatInput?.value || "").trim();
          if (!msg) return;
          if (chatInput) chatInput.value = "";
          this.sendNpcChatMessage?.(msg);
        });
      }
      if (chatMic) {
        const NativeSpeechRec = typeof window !== "undefined"
          ? (window.SpeechRecognition || window.webkitSpeechRecognition)
          : null;
        const canLiteRt = typeof window !== "undefined" && canUseLiteRtMicFallback(window);
        if (!NativeSpeechRec && !canLiteRt) {
          chatMic.disabled = true;
          chatMic.title = "Speech recognition unavailable in this browser";
        } else {
          const origPlaceholder = chatInput?.placeholder || "";
          let reactiveNpcLiteRt = false;
          let unsubNpcStt = null;
          const startNpcMic = () => {
            const stt = canLiteRt ? (this.localStt || (this.localStt = getSharedLocalSttManager())) : null;
            const FallbackRec = stt ? createLiteRtSpeechRecognition(stt, { windowRef: window, vadAutoFlush: true }) : null;
            const useNpcLiteRt = reactiveNpcLiteRt || shouldPreferLiteRtStt({
              mode: readSttEnginePreference(),
              hasNativeSpeech: Boolean(NativeSpeechRec),
              nav: navigator,
              canLiteRt: Boolean(FallbackRec),
            });
            const Ctor = (useNpcLiteRt && FallbackRec) ? FallbackRec : (NativeSpeechRec || FallbackRec);
            if (!Ctor) return;
            const rec = new Ctor();
            this._npcMicRec = rec;
            this._npcMicActive = true;
            this.voiceCast?.pause?.("npc-mic");
            chatMic.classList.add("is-listening");
            const lang = getLanguage?.() || "en-US";
            const rawSpeechLang = lang.startsWith("zh-HK") ? "yue-Hant-HK" : lang.startsWith("zh") ? "zh-CN" : "en-US";
            rec.lang = rec._isLiteRtFallback ? rawSpeechLang : normalizeNativeSpeechLang(rawSpeechLang);
            rec.continuous = false;
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            if (rec._isLiteRtFallback && stt && chatInput) {
              unsubNpcStt?.();
              unsubNpcStt = stt.onStatusChange(info => {
                if (!this._npcMicActive) return;
                if (info.status === "loading") {
                  const pct = Math.round((info.progress || 0) * 100);
                  chatInput.placeholder = info.label || `Loading LiteRT STT (${pct}%)…`;
                } else if (info.status === "transcribing") {
                  chatInput.placeholder = "Transcribing speech (LiteRT)…";
                }
              });
            }
            rec.onresult = ev => {
              const lastIdx = Math.max(0, (ev?.results?.length || 1) - 1);
              const transcript = String(ev?.results?.[lastIdx]?.[0]?.transcript || "").trim();
              if (transcript) {
                if (chatInput) chatInput.value = transcript;
                this.sendNpcChatMessage?.(transcript);
                if (chatInput) chatInput.value = "";
              }
            };
            const done = () => {
              unsubNpcStt?.();
              unsubNpcStt = null;
              this._npcMicActive = false;
              this._npcMicRec = null;
              chatMic.classList.remove("is-listening");
              if (chatInput) chatInput.placeholder = origPlaceholder;
              this.voiceCast?.resume?.("npc-mic");
            };
            rec.onerror = ev => {
              const code = String(ev?.error || "");
              if ((code === "service-not-allowed" || code === "language-not-supported") && !reactiveNpcLiteRt && FallbackRec) {
                reactiveNpcLiteRt = true;
                try { rec.onend = null; rec.onerror = null; rec.abort?.(); } catch {}
                this._npcMicActive = false;
                this._npcMicRec = null;
                startNpcMic();
                return;
              }
              if (code === "not-allowed") {
                this.status?.("Microphone permission denied. Allow microphone access in browser settings.");
              }
              done();
            };
            rec.onend = done;
            prepareMicAudioSession();
            try { rec.start(); } catch { done(); }
          };
          chatMic.onclick = () => {
            if (this._npcMicActive) {
              try { this._npcMicRec?.stop?.(); } catch {}
              return;
            }
            startNpcMic();
          };
        }
      }
    }
    if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)) {
      const isOutsideDialog = (event, dlg) => {
        const r = dlg.getBoundingClientRect();
        return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
      };
      for (const dlg of document.querySelectorAll?.('dialog[closedby="any"]') || []) {
        let pressedOutside = false;
        dlg.addEventListener("pointerdown", event => { pressedOutside = isOutsideDialog(event, dlg); });
        dlg.addEventListener("pointerup", event => {
          if (pressedOutside && isOutsideDialog(event, dlg)) dlg.close();
          pressedOutside = false;
        });
      }
    }
    for (const docLink of document.querySelectorAll?.('.credits a[data-in-game-doc="1"]') || []) {
      docLink.addEventListener("click", event => {
        event.preventDefault();
        this.openReportDialog(docLink.getAttribute("href") || docLink.href, docLink.textContent || "Documentation", "GAME INFO & LICENSES");
      });
    }
    const bindInGameReportLink = (el, title) => {
      if (!el) return;
      el.addEventListener("click", event => {
        const href = el.getAttribute("href") || el.href;
        if (!href) return;
        event.preventDefault();
        this.openReportDialog(href, title);
      });
    };
    bindInGameReportLink(document.getElementById("result-link"), "Unit Test Report");
    bindInGameReportLink(document.getElementById("task-check-log"), "Unit Test Report");
    bindInGameReportLink(document.getElementById("marks-last-failed-log"), "Last Failed Check Report");
    const authSignInBtn = document.getElementById("auth-signin-btn");
    if (authSignInBtn) authSignInBtn.onclick = () => { void signIn({ returnTo: "/" }); };
    const authPasskeyBtn = document.getElementById("auth-passkey-btn");
    if (authPasskeyBtn) authPasskeyBtn.onclick = () => { enrollPasskey({ returnTo: "/" }); };
    if (consumePasskeyResult() === "success") {
      this.status?.(Game.tr("common.passkeyAdded", null, "Passkey added! Next time you sign in, you can choose Passkey."));
    }
    const authSignOutBtn = document.getElementById("auth-signout-btn");
    if (authSignOutBtn) {
      authSignOutBtn.onclick = async () => {
        clearAllQuestStorage(sessionStorage);
        this.api?.closeSocket?.();
        this.lastGradeOutcome = null;
        this.activeGuideInfo = null;
        this.failedTaskId = "";
        this.updateLastResultPill?.();
        await this.gameSession?.clear?.();
        this.multiplayer?.disconnect?.();
        void signOut({ returnTo: "/" });
      };
    }
    const closeDialog = () => {
      dialog.close();
      if (document.activeElement?.closest?.("dialog")) document.activeElement.blur?.();
      this.renderer?.domElement?.focus?.({ preventScroll: true });
    };
    document.getElementById("cancel-key").onclick = closeDialog;
    dialog.addEventListener("close", () => {
      if (this._switchingKeyFromLock) {
        this._switchingKeyFromLock = false;
        if (this.sessionLocked) {
          const lockDialog = document.getElementById("session-lock-dialog");
          if (lockDialog && !lockDialog.open) lockDialog.showModal?.();
          return;
        }
      }
      this._restoreKeyboardAfterOverlay?.();
    });
    document.getElementById("key-form").onsubmit = event => this.submitKeyDialog(event);
    this._awsConnectUi = bindAwsConnectPanel({
      tabAcademy: document.getElementById("aws-tab-academy"),
      tabRole: document.getElementById("aws-tab-role"),
      panelAcademy: document.getElementById("aws-panel-academy"),
      panelRole: document.getElementById("aws-panel-role"),
      academyInput: document.getElementById("aws-credentials"),
      roleInput: document.getElementById("aws-role-input"),
      rolePreview: document.getElementById("aws-role-preview"),
      iamKeyInput: document.getElementById("aws-iam-key-input"),
      connectedCard: document.getElementById("aws-connected-card"),
      connectedTitle: document.getElementById("aws-connected-title"),
      connectedSubtitle: document.getElementById("aws-connected-subtitle"),
      changeConnBtn: document.getElementById("aws-change-conn-btn"),
      editorWrap: document.getElementById("aws-connect-editor"),
      quickCreateLink: document.getElementById("aws-quick-create-link"),
      graderAccountEl: document.getElementById("aws-grader-account-id"),
      externalIdEl: document.getElementById("aws-external-id"),
      copyGraderBtn: document.getElementById("aws-copy-grader-btn"),
      copyExternalBtn: document.getElementById("aws-copy-external-btn"),
      copyStatusEl: document.getElementById("aws-copy-status"),
      mismatchHintEl: document.getElementById("aws-env-mismatch-hint"),
      tr: (key, params, fallback) => Game.tr(key, params, fallback),
    });
    document.getElementById("grader-source")?.addEventListener?.("change", event => {
      const src = this._graderSourcesById?.get?.(event.target?.value);
      if (src) {
        this._awsConnectUi?.setPackEnvironment?.(src.targetEnvironment || "aws_academy");
      }
    });
    const bannerLink = document.getElementById("mission-result-link");
    if (bannerLink) {
      bannerLink.onclick = event => {
        if (bannerLink.dataset?.openMarks === "1") {
          event.preventDefault();
          this.openMarksDialog();
        } else if (bannerLink.href) {
          event.preventDefault();
          this.openReportDialog(bannerLink.href, "Grading Report");
        }
      };
    }
    const taskDialog = document.getElementById("task-dialog");
    document.getElementById("instructions-button").onclick = () => this.showInstructions();
    document.getElementById("conversation-button").onclick = () => this.showConversation();
    document.getElementById("close-task").onclick = () => taskDialog.close();
    const taskInstructionsEl = document.getElementById("task-instructions");
    taskInstructionsEl?.addEventListener?.("click", event => {
      if (handleMarkdownCopyClick(event)) {
        this.sound?.play?.("uiClick");
      }
    });
    for (const prefix of ["task", "voice", "service"]) {
      const fontDec = document.getElementById(`${prefix}-font-dec`);
      const fontInc = document.getElementById(`${prefix}-font-inc`);
      const fontReset = document.getElementById(`${prefix}-font-reset`);
      if (fontDec) fontDec.onclick = () => this.setTaskFontSize((this.taskFontSize || 16) - 2);
      if (fontInc) fontInc.onclick = () => this.setTaskFontSize((this.taskFontSize || 16) + 2);
      if (fontReset) fontReset.onclick = () => this.setTaskFontSize(16);
    }
    this.setTaskFontSize(this.taskFontSize || 16);
    const unlockGuideBtn = document.getElementById("unlock-guide-btn");
    if (unlockGuideBtn) unlockGuideBtn.onclick = () => this.unlockDetailedGuide();
    const tabChallengeBtn = document.getElementById("task-tab-challenge");
    const tabDetailedBtn = document.getElementById("task-tab-detailed");
    if (tabChallengeBtn) tabChallengeBtn.onclick = () => this.setTaskGuideTab("challenge");
    if (tabDetailedBtn) tabDetailedBtn.onclick = () => this.setTaskGuideTab("detailed");
    const bannerClose = document.getElementById("mission-result-close");
    if (bannerClose) {
      bannerClose.onclick = () => {
        const busyOp = this._activeAwsOperation?.()
          || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
        if (busyOp) {
          const banner = document.getElementById("mission-result-banner");
          if (banner) banner.hidden = true;
          return;
        }
        this.showMissionBanner("clear");
        this.setTabTitle?.("AWS Warrior - V2");
      };
    }
    const bannerOpen = document.getElementById("mission-result-open");
    if (bannerOpen) {
      bannerOpen.onclick = () => {
        if (this._bannerAction === "update-aws-key") {
          this.showKeyDialog?.("Your AWS Academy Learner Lab credentials expired. Paste fresh credentials below.", "aws-credentials");
          return;
        }
        this.openLastGradeResult();
      };
    }
    const lastResultPill = document.getElementById("last-result-pill");
    if (lastResultPill) lastResultPill.onclick = () => this.openLastGradeResult();
    const bannerNotify = document.getElementById("mission-result-notify");
    if (bannerNotify) {
      bannerNotify.onclick = async () => {
        if (typeof Notification === "undefined") return;
        try {
          const perm = await Notification.requestPermission();
          bannerNotify.hidden = perm !== "default";
          if (perm === "granted") {
            this.status("Desktop alerts enabled. We will notify you when background grading finishes.");
          }
        } catch {}
      };
    }
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.onReturnToTab();
    });
    window.addEventListener("focus", () => this.onReturnToTab());
    const resetTaskBtn = document.getElementById("reset-task");
    if (resetTaskBtn) {
      resetTaskBtn.onclick = () => this.resetTask();
    }
    const skipTaskBtn = document.getElementById("skip-task");
    if (skipTaskBtn) {
      skipTaskBtn.onclick = () => this.skipTask();
    }
    taskDialog.addEventListener("close", () => {
      this._restoreKeyboardAfterOverlay?.();
    });
    document.getElementById("home-button").onclick = () => this.returnHome();
    document.getElementById("reload-button").onclick = () => location.reload();
    const quality = document.getElementById("quality");
    quality.value = ["low", "medium", "high"].includes(this.quality) ? this.quality : "medium";
    this.quality = quality.value;
    quality.onchange = () => {
      this.quality = quality.value;
      localStorage.setItem("aws-warrior:v2:quality", this.quality);
      this.applyQuality();
    };
    const heroBar = document.getElementById("hero-bar");
    if (heroBar) {
      for (const [id, hero] of Object.entries(HEROES)) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.hero = id;
        button.setAttribute("aria-label", hero.label);
        button.setAttribute("aria-pressed", String(id === this.hero));
        button.title = hero.label;
        button.textContent = hero.badge;
        button.onclick = () => {
          this.selectHero(id);
          this.renderer?.domElement?.focus?.();
        };
        heroBar.appendChild(button);
      }
    }
    for (const [id, kind, entries] of [
      ["weapon-bar", "weapon", Object.entries(WEAPONS).map(([name, weapon]) => [name, weapon.label])],
      ["shield-bar", "shield", [["None", "No shield"], ...Object.entries(SHIELDS)]],
    ]) {
      const bar = document.getElementById(id);
      for (const [name, label] of entries) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset[kind] = name;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", String(
          (kind === "weapon" && name === this.weapon) ||
          (kind === "shield" && name === this.shield),
        ));
        button.title = label;
        button.innerHTML = equipmentIcon(name);
        const shortcut = { Sword: "1", Axe: "2", Unarmed: "0" }[name];
        if (kind === "weapon" && shortcut) {
          const hint = document.createElement("span");
          hint.className = "slot-key"; hint.textContent = shortcut;
          button.appendChild(hint);
        }
        button.onclick = () => {
          if (kind === "weapon") this.selectWeapon(name); else this.selectShield(name);
          this.renderer?.domElement.focus();
        };
        bar.appendChild(button);
      }
    }
    window.addEventListener("blur", () => {
      if (this._kbdDebug) {
        this._kbdDebug.blurCount += 1;
        this._updateKbdDebugPill?.();
      }
      this.guard.release();
      if (this.player) Object.keys(this.player.GetComponent("BasicCharacterControllerInput")._keys)
        .forEach(key => { this.player.GetComponent("BasicCharacterControllerInput")._keys[key] = false; });
    });
    window.addEventListener("focus", () => {
      if (this._kbdDebug) {
        this._kbdDebug.focusCount += 1;
        this._updateKbdDebugPill?.();
      }
      this._ensureCanvasKeyboardFocus?.();
    });
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) this._ensureCanvasKeyboardFocus?.();
      });
    }
    for (const sel of [
      "#magic-cast",
      "#magic-bar",
      "#magic-preset-bar",
      "#magic-tabs",
      "#weapon-bar",
      "#shield-bar",
      "#home-button",
      "#summit-blessing-btn",
      "#action-dock",
      "footer.controls",
    ]) {
      this._preventFocusSteal?.(document.querySelector?.(sel));
    }
    this._initKbdDebug?.();
    window.addEventListener("storage", event => {
      if (event.key === MARKS_RESET_KEY) {
        this.syncProgress();
        const clearTargetBtn = document.getElementById?.("target-lock-clear");
    if (clearTargetBtn) {
      clearTargetBtn.onclick = () => {
        this.clearLockedTarget?.();
        this.renderer?.domElement?.focus?.();
      };
    }
    this.showQuest();
        this.status("Your marks were reset. Press G near a guide to start again.");
      }
    });
    window.addEventListener("wheel", event => this.scrollEquipment(event), { passive: false });
    const viewport = document.getElementById("container");
    viewport?.addEventListener("pointerdown", event => {
      if (document.querySelector("dialog[open]")) return;
      this.renderer?.domElement?.focus?.({ preventScroll: true });
      if (event.button === 1) {
        event.preventDefault();
        this.resetCameraViewport();
        return;
      }
      if (event.button !== 0 && event.button !== 2) return;
      this.cameraDrag = {
        id: event.pointerId,
        button: event.button,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        moved: false,
      };
      try { viewport.setPointerCapture?.(event.pointerId); } catch {}
    });
    viewport?.addEventListener("pointermove", event => {
      if (!this.cameraDrag || this.cameraDrag.id !== event.pointerId) return;
      const dx = event.clientX - this.cameraDrag.x, dy = event.clientY - this.cameraDrag.y;
      this.cameraDrag.x = event.clientX;
      this.cameraDrag.y = event.clientY;
      if (!this.cameraDrag.moved &&
          Math.hypot(event.clientX - this.cameraDrag.startX, event.clientY - this.cameraDrag.startY) > 6) {
        this.cameraDrag.moved = true;
      }
      if (!this.cameraDrag.moved) return;
      this.cameraYaw = (this.cameraYaw || 0) - dx * 0.007;
      this.cameraPitch = THREE.MathUtils.clamp((this.cameraPitch ?? 0.65) + dy * 0.005, 0.12, 1.35);
      this.cameraViewportCustom = true;
      this.syncCameraViewportUI();
    });
    const endDrag = (event, cancelled = false) => {
      const drag = this.cameraDrag;
      if (!drag || (event?.pointerId && drag.id !== event.pointerId)) return;
      this.cameraDrag = null;
      if (cancelled || drag.moved || !event || document.querySelector("dialog[open]") || !this.ready || this.traveling) return;
      if (drag.button === 0) {
        if (this._pickServicePlaque?.(event)?.object?.userData?.awsService) return;
        const clickedEnemy = this._pickEnemyAtPointer?.(event);
        if (clickedEnemy) {
          const locked = this.setLockedTarget(clickedEnemy);
          const dist3d = locked && this.player?._position
            ? Math.hypot(
                locked.x - this.player._position.x,
                (locked.y || 0) - (this.player._position.y || 0),
                locked.z - this.player._position.z,
              )
            : Infinity;
          if (!locked || locked.flying || dist3d > 11) return;
        }
        this.triggerControlAction("attack");
      } else if (drag.button === 2) {
        this.triggerControlAction("magic");
      }
    };
    viewport?.addEventListener("pointerup", event => endDrag(event, false));
    viewport?.addEventListener("pointercancel", event => endDrag(event, true));
    viewport?.addEventListener("contextmenu", event => event.preventDefault());
    const clearTargetBtn = document.getElementById?.("target-lock-clear");
    if (clearTargetBtn) {
      clearTargetBtn.onclick = () => {
        this.clearLockedTarget?.();
        this.renderer?.domElement?.focus?.();
      };
    }
    this.showQuest();
  }

  async start() {
    if (typeof window !== "undefined") window.__awsWarriorGame = this;
    await this.syncProgress();
    const assets = new Assets();
    this.assets = assets;
    THREE.Cache.enabled = true;
    const setLoadProgress = (pct, msg) => {
      if (this.failed || this.ready) return;
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      const bar = document.getElementById("loading-progress");
      const text = document.getElementById("loading-message");
      if (bar && clamped >= Number(bar.value || 0)) bar.value = clamped;
      if (text && msg) text.textContent = msg;
    };
    setLoadProgress(8, "Loading Cloudlands core assets & physics...");
    THREE.DefaultLoadingManager.onProgress = (_, loaded, total) => {
      if (this.failed || this.ready || !total) return;
      const pct = 82 + Math.min(16, (loaded / total) * 16);
      setLoadProgress(pct, "Summoning your hero...");
    };
    THREE.DefaultLoadingManager.onError = url => {
      console.warn("[Loader] Non-fatal resource warning:", url);
    };
    const graphics = createRenderer(THREE.WebGLRenderer);
    this.renderer = graphics.renderer;
    if (graphics.compatibilityMode) {
      this.quality = "low";
      document.getElementById("quality").value = "low";
      this.status("Compatibility graphics enabled. You can explore or sign in.");
    }
    this.renderer.domElement.id = "threejs";
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute("aria-label", "Enhanced fantasy game world");
    this.renderer.domElement.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      this.failed = true;
      this.fail(new Error("The graphics context was lost. Waiting to recover, or click Try again to reload."));
    });
    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      if (!this.failed) return;
      this.failed = false;
      if (typeof ensureTexturesReady === "function") ensureTexturesReady(this.scene);
      this.applyQuality();
      this.resize();
      this.clock?.getDelta?.();
      if (this.ready) {
        const loading = document.getElementById("loading");
        if (loading) loading.hidden = true;
        this.status?.("Graphics context restored.");
      }
      this.frame();
    });
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById("container").appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bbbc0);
    this.scene.fog = new THREE.Fog(0x9bbbc0, 95, 310);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 850);
    this.camera.position.set(0, 23, 52);
    this.camera.lookAt(0, 4, 0);
    this.hemi = new THREE.HemisphereLight(0xffefd3, 0x586c4d, 0.65);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffdeae, 1.1);
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 1, far: 220 });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this._lightRig = { hemi: this.hemi, sun: this.sun, rim: null, skyDome: null };
    this.meleeVfx = typeof MeleeAttackVfxManager === "function"
      ? new MeleeAttackVfxManager(THREE, this.scene, {
          lowQuality: () => this.quality === "low",
          reducedMotion: () => Boolean(this.juice?.reducedMotion),
        })
      : null;
    this.domainExpansion = typeof DomainExpansionManager === "function"
      ? new DomainExpansionManager(THREE, this.scene, {
          lowQuality: () => this.quality === "low",
          reducedMotion: () => Boolean(this.juice?.reducedMotion),
        })
      : null;
    this.animeCombatFx = typeof AnimeCombatFxManager === "function"
      ? new AnimeCombatFxManager(THREE, this.scene, {
          lowQuality: () => this.quality === "low",
          reducedMotion: () => Boolean(this.juice?.reducedMotion),
        })
      : null;
    if (typeof RemotePlayerManager === "function" && this.multiplayer && !this.standaloneForced) {
      this.remotePlayers = new RemotePlayerManager(this.scene, {
        low: () => this.quality === "low" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches),
        cpuSkinning: () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
        meleeVfx: this.meleeVfx,
        domainExpansion: this.domainExpansion,
        onImpact: impact => {
          if (!this.world || !impact) return;
          const opts = { ...impact, emitSync: false };
          if (impact.shape === "corridor") {
            this.world.destroyInCorridor?.(impact.origin, impact.forward, impact.range, impact.halfWidth, opts);
          } else {
            this.world.destroyInRadius?.(impact.x, impact.z, impact.radius, opts);
          }
        },
      });
    } else {
      this.remotePlayers = null;
    }
    this.applyQuality();
    window.addEventListener("resize", () => this.resize());
    this.resize();
    await Promise.all([
      assets.preload((done, total) => {
        const pct = 10 + (total > 0 ? (done / total) * 65 : 65);
        setLoadProgress(pct, `Preparing the world: ${done} / ${total} assets`);
      }),
      loadRapier().then(RAPIER => { this._rapier = RAPIER; }).catch(err => {
        console.warn("[Physics] Rapier3D unavailable, using 2D fallback:", err?.message || err);
      }),
    ]);
    setServiceImagesDeferred?.(true);
    setLoadProgress(80, "Building Cloudlands Village...");
    this.models = await assets.templates();
    this.shared = sharedResources(this.models);
    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);
    this.world = new World(this.worldRoot, this.models, this.map, this.readServices, this.serviceVoiceSummary, {
      low: () => this.quality === "low" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches),
      onStructureDestroyed: ids => this.multiplayer?.sendDestroy?.(ids),
    });
    this._initPhysics(this.map, this.world, PLAYER_SPAWN);
    this._initSkyRelics?.(this.map, this.worldRoot);
    if (typeof applyRealmMood === "function") {
      applyRealmMood(THREE, this.scene, this.map?.id || "village", this._lightRig);
    }
    this.refreshVoiceAvailability?.();
    this.cameraBoxes = BUILDINGS.map(b => ({
      source: b,
      box: new THREE.Box3(
        new THREE.Vector3(b.x - 8.5, 0, b.z - 8.5),
        new THREE.Vector3(b.x + 8.5, 16, b.z + 8.5),
      ),
    }));
    // Hero-first priority: resolve hero gate as soon as player model loads (or 1.5s fallback) so 19MB of Guide/Monster FBXs never starve hero load
    this._heroReadyResolved = false;
    this._heroReadyPromise = new Promise(resolve => {
      this._resolveHeroReady = () => {
        if (this._heroReadyResolved) return;
        this._heroReadyResolved = true;
        resolve();
      };
      setTimeout(() => this._resolveHeroReady?.(), 4000);
    });
    setLoadProgress(88, "Summoning your hero...");
    this.spawnPlayer();
    this.spawnGuides();
    this.spawnEnemies();
    this.setupMagic();
    this.updateAdventure();
    this.loadTimeout = setTimeout(() => {
      if (!this.ready) this.fail(new Error("Character loading took too long. Check your connection and try again."));
    }, 60000);
    this.frame();
  }

  _initSkyRelics(map, root) {
    const carrySurge = this.skyRelics?.surgeRemaining ?? this._skySurgeRemaining ?? 0;
    this.skyRelics?.dispose?.();
    this.skyRelics = null;
    if (typeof SkyRelicManager !== "function" || !root || !Array.isArray(map?.skyRelics) || !map.skyRelics.length) {
      return null;
    }
    this.skyRelics = new SkyRelicManager(root, map, {
      initialSurgeRemaining: carrySurge,
      low: () => this.quality === "low" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches),
      onCollect: evt => this._onSkyRelicCollected(evt),
    });
    this._initSummitEasterEggs?.(map, root);
    return this.skyRelics;
  }

  _initSummitEasterEggs(map, root) {
    if (!this._summitRealmCooldowns) this._summitRealmCooldowns = new Map();
    const carryBlessing = this.summitEasterEggs?.activeBlessing ?? this._activeSummitBlessing ?? null;
    this.summitEasterEggs?.dispose?.();
    this.summitEasterEggs = null;
    if (typeof SummitEasterEggManager !== "function" || !root || !map) return null;
    this.summitEasterEggs = new SummitEasterEggManager(root, map, {
      realmCooldowns: this._summitRealmCooldowns,
      activeBlessing: carryBlessing,
      isDisabled: () => typeof examMode !== "undefined" && examMode === true,
      low: () => this.quality === "low" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches),
      onUnlock: blessing => this._onSummitBlessingUnlocked(blessing),
    });
    this._updateSummitBlessingUi?.();
    return this.summitEasterEggs;
  }

  _onSummitBlessingUnlocked(blessing) {
    if (!blessing?.volley) return;
    this._activeSummitBlessing = blessing;
    this.sound?.play?.("comboAwaken");
    this.animeCombatFx?.triggerSpeedlines?.(0.65, `#${(blessing.volley.color || 0xfbbf24).toString(16).padStart(6, "0")}`);
    const spotLabel = blessing.spot?.label || "High Summit";
    this.status?.(`⛰️ Summit Easter Egg (${spotLabel})! Press K / RMB to unleash ${blessing.volley.englishLabel} (${blessing.volley.arts.length} arts at once · 0 MP)!`);
    const title = document.getElementById?.("cloud-art-title");
    if (title) {
      const english = document.createElement("span"), chinese = document.createElement("span");
      english.className = "banner-english";
      chinese.className = "banner-chinese";
      english.textContent = `SUMMIT BLESSING · ${blessing.volley.englishLabel} (PRESS K / RMB)`;
      chinese.textContent = `⛰️ 山巔秘境覺醒 · ${blessing.volley.zhLabel}`;
      title.classList.add("combo-banner");
      title.replaceChildren(english, chinese);
      title.style.setProperty("--art-color", `#${(blessing.volley.color || 0xfbbf24).toString(16).padStart(6, "0")}`);
      title.getAnimations?.().forEach(a => a.cancel());
      title.animate?.([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }],
        { duration: 3600, easing: "ease-out" });
    }
    this._updateSummitBlessingUi?.();
    this.updateMagicUI?.();
  }

  _updateSummitBlessingUi() {
    const btn = typeof document !== "undefined" ? document.getElementById?.("summit-blessing-btn") : null;
    if (!btn) return;
    const b = this.summitEasterEggs?.hasActiveBlessing?.() ? this.summitEasterEggs.activeBlessing : null;
    if (!b) {
      if (!btn.hidden) {
        btn.hidden = true;
        this.updateMagicUI?.();
      }
      return;
    }
    const sec = Math.max(1, Math.ceil(b.remaining));
    btn.hidden = false;
    btn.textContent = `⛰️ ${b.volley.zhLabel} (${b.volley.arts.length}x · ${sec}s · K)`;
    btn.title = `${b.volley.englishLabel} — 1 press fires ${b.volley.arts.length} themed Cloud Arts simultaneously (0 MP)`;
  }

  _onSkyRelicCollected(evt) {
    if (!evt) return;
    this._skySurgeRemaining = Math.max(this._skySurgeRemaining || 0, evt.surgeDuration || 15);
    this.sound?.play?.("chest");
    const health = this.player?.GetComponent?.("HealthComponent");
    if (health) {
      if (evt.xp > 0) {
        if (typeof this.player?.Broadcast === "function") {
          this.player.Broadcast({ topic: "health.add-experience", value: evt.xp });
        } else {
          health._params.experience = (Number(health._params.experience) || 0) + evt.xp;
        }
      }
      if (evt.heal > 0 && health.IsAlive?.() && health._health < health._maxHealth) {
        health._health = Math.min(health._maxHealth, health._health + evt.heal);
      }
      health._UpdateUI?.();
      const hpEl = typeof document !== "undefined" ? document.getElementById?.("health-value") : null;
      if (hpEl) hpEl.textContent = `${health._health} / ${health._maxHealth}`;
    }
    if (evt.banner) this.status?.(evt.banner);
  }

  getGroundHeight(x, z, fromY = 0) {
    const px = Number(x) || 0;
    const pz = Number(z) || 0;
    const refY = Number.isFinite(Number(fromY)) ? Number(fromY) : 0;
    if (this.physics?.querySurface) {
      const res = this.physics.querySurface(px, pz, refY);
      if (res && Number.isFinite(res.y)) {
        return {
          y: res.y,
          ny: Number.isFinite(res.ny) ? res.ny : 1,
          nx: Number.isFinite(res.nx) ? res.nx : 0,
          nz: Number.isFinite(res.nz) ? res.nz : 0,
          hit: Boolean(res.hit),
        };
      }
    }
    if (typeof evaluateSurfaceHeight === "function" && this.map) {
      const res = evaluateSurfaceHeight(this.map, px, pz, refY);
      if (res && Number.isFinite(res.y)) {
        const terrainY = this.world?.getTerrainHeight?.(px, pz) ?? 0;
        const resolvedY = (!res.hit || res.y <= 0.01) && terrainY !== 0 ? terrainY : res.y;
        return {
          y: resolvedY,
          ny: Number.isFinite(res.ny) ? res.ny : 1,
          nx: Number.isFinite(res.nx) ? res.nx : 0,
          nz: Number.isFinite(res.nz) ? res.nz : 0,
          hit: Boolean(res.hit || terrainY !== 0),
        };
      }
    }
    const fallbackY = this.world?.getTerrainHeight?.(px, pz) ?? 0;
    return { y: fallbackY, ny: 1, nx: 0, nz: 0, hit: fallbackY !== 0 };
  }

  _markHeroLoaded() {
    this._resolveHeroReady?.();
  }

  waitForHeroReady() {
    return this._heroReadyPromise || Promise.resolve();
  }

  _initPhysics(map, world, spawn) {
    if (this.physics) {
      this.physics.dispose();
      this.physics = null;
    }
    if (!this._rapier) return null;
    try {
      this.physics = new WorldPhysics(this._rapier, map, {
        trees: world?.scenery?.trees || [],
        spawn,
        destructibles: world?.destructibles || [],
        solidProps: world?.solidProps || [],
        terrain: world?.terrain || null,
      });
    } catch (err) {
      console.warn("[Physics] Failed to build Rapier3D world:", err?.message || err);
      this.physics = null;
    }
    return this.physics;
  }

  applyQuality() {
    if (!this.renderer) return;
    const ratio = { low: 1, medium: 1.35, high: 1.75 }[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, ratio));
    this.renderer.shadowMap.enabled = this.quality !== "low";
    const resolution = this.quality === "high" ? 2048 : 1024;
    if (this.sun.shadow.mapSize.width !== resolution && this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
    this.sun.shadow.mapSize.set(resolution, resolution);
    this.scene.traverse(object => {
      if (object.material) {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          material.needsUpdate = true;
        }
      }
    });
    if (this.world) this.world.detail.visible = this.quality !== "low";
    this.resize();
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  stats(updateUI = false) {
    return { health: updateUI ? 100 : 80, maxHealth: updateUI ? 100 : 80,
      strength: updateUI ? 50 : 6, wisdomness: 5, benchpress: 20, curl: 10,
      experience: 0, level: 1, updateUI, game: this };
  }

  spawnPlayer() {
    const params = { camera: this.camera, scene: this.scene, world: this.world, game: this, hero: this.hero };
    const spawner = new entity.Entity();
    spawner.AddComponent(new level_up_component.LevelUpComponentSpawner({ ...params, scene: this.worldRoot }));
    this.manager.Add(spawner, "level-up-spawner");
    for (const [name, weapon] of [...Object.entries(WEAPONS), ...Object.keys(SHIELDS).map(name => [name, { damage: 0 }])]) {
      const item = new entity.Entity();
      item.AddComponent(new inventory_controller.InventoryItem({
        type: "weapon", damage: weapon.damage, renderParams: { name, scale: 0.25 },
      }));
      this.manager.Add(item, name);
    }
    const player = new entity.Entity();
    player.AddComponent(new BasicCharacterControllerInput(params));
    player.AddComponent(new BasicCharacterController(params));
    player.AddComponent(new EquipWeapon({ anchor: "RightHandIndex1", game: this, hero: getHeroProfile(this.hero) }));
    player.AddComponent(new EquipShield({ anchor: "LeftHand", game: this, shield: true, hero: getHeroProfile(this.hero) }));
    player.AddComponent(new InventoryController());
    player.AddComponent(new HealthComponent(this.stats(true)));
    player.AddComponent(new SpatialGridController({ grid: this.grid }));
    player.AddComponent(new AttackController({ timing: 0.7 }));
    player.AddComponent(new SoundComponent(this.sound, () => this.weapon));
    player.SetPosition(new THREE.Vector3(PLAYER_SPAWN[0], 0, PLAYER_SPAWN[1]));
    player.SetQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    this.manager.Add(player, "player");
    this.player = player;
    for (const name of [...Object.keys(WEAPONS), ...Object.keys(SHIELDS)]) player.Broadcast({ topic: "inventory.add", value: name });
    player.Broadcast({ topic: "inventory.equip", value: "Sword" });
    this.selectShield("Shield_Round");
  }

  spawnGuides() {
    GUIDES.forEach((guide, index) => {
      const gy = this.getGroundHeight(guide.x, guide.z, guide.y ?? 20).y;
      const npc = new entity.Entity();
      npc.guideInfo = { ...guide, mapId: "village" };
      npc.AddComponent(new GuideController(this, guide, index));
      npc.AddComponent(new SpatialGridController({ grid: this.grid }));
      npc.AddComponent(new QuestComponent(this));
      npc.SetPosition(new THREE.Vector3(guide.x, gy, guide.z));
      this.manager.Add(npc, guide.name);
      this.guideActors.push(npc);
      const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.8, 0),
        new THREE.MeshBasicMaterial({ color: 0xffd381 }));
      marker.position.set(guide.x, gy + 9, guide.z);
      marker.userData.guide = npc;
      marker.userData.guideInfo = guide;
      marker.userData.mapId = "village";
      this.scene.add(marker);
      this.markers.push(marker);
      const circle = new THREE.Mesh(new THREE.RingGeometry(2, 2.2, 32),
        new THREE.MeshBasicMaterial({ color: 0xffd381, transparent: true, opacity: 0.65,
          side: THREE.DoubleSide, depthWrite: false }));
      circle.rotation.x = -Math.PI / 2;
      circle.position.set(guide.x, gy + 0.09, guide.z);
      this.scene.add(circle);
      marker.userData.ring = circle;
    });
    this.refreshGuideMarkers();
  }

  spawnEnemies() {
    [...MAPS.village.enemies, [BOSS.x, BOSS.z]].forEach(([x, z], index) => {
      const boss = index === MAPS.village.enemies.length;
      const name = boss ? "Cyclops" : monsterFor("village", index);
      const monster = new entity.Entity();
      monster.AddComponent(new NPCController({
        camera: this.camera, scene: this.scene, game: this, world: this.world, boss,
        resourceName: `${name}.fbx`, resourceTexture: `${name}_Texture.png`,
      }));
      monster.AddComponent(new HealthComponent(boss ? { ...this.stats(), health: 480, maxHealth: 480, strength: 16 } : this.stats()));
      monster.AddComponent(new SpatialGridController({ grid: this.grid }));
      monster.AddComponent(new EnemyAttackController(this, boss));
      this.scene.add(monster.GetComponent("EnemyAttackController").ring);
      const spawnY = this.getGroundHeight(x, z, 20).y;
      monster.SetPosition(new THREE.Vector3(x, spawnY, z));
      monster._mpMonsterId = index;
      this.manager.Add(monster);
      this.enemies.push(monster);
      if (boss) this.boss = monster;
    });
  }

  spawnTempEnemy({ kind, x, z, scaleMult = 0.65, hpMult = 0.4, dmgMult = 0.65, owner = null, isSplitChild = false } = {}) {
    if (this.isCoopMonstersActive?.() || this.traveling) return null;
    if (!MONSTERS[kind] || !this.monsterModels.ready([kind])) return null;
    if (this.tempEnemies.length >= 6) return null;
    if (owner) {
      const liveOwned = this.tempEnemies.filter(e => e._owner === owner && e.GetComponent("HealthComponent")?.IsAlive()).length;
      if (liveOwned >= 2) return null;
    }
    if (!this.world?.canWalk(x, z) || isSafePosition(this.map, x, z)) return null;
    const base = MONSTERS[kind];
    const monster = new entity.Entity();
    const npc = new NPCController({
      camera: this.camera, scene: this.scene, game: this, world: this.world, boss: false,
      skipAutoLoad: true,
      resourceName: `${kind}.fbx`, resourceTexture: `${kind}_Texture.png`,
    });
    npc._temporaryMinion = true;
    npc._isSplitChild = Boolean(isSplitChild);
    monster._owner = owner;
    monster.AddComponent(npc);
    const hp = Math.max(15, Math.round(base.health * hpMult));
    const dmg = Math.max(3, Math.round(base.damage * dmgMult));
    monster.AddComponent(new HealthComponent({ ...this.stats(), health: hp, maxHealth: hp, strength: dmg }));
    const spatial = new SpatialGridController({ grid: this.grid });
    monster.AddComponent(spatial);
    const attack = new EnemyAttackController(this, false);
    monster.AddComponent(attack);
    this.scene.add(attack.ring);
    const spawnY = this.getGroundHeight(x, z, 20).y;
    monster.SetPosition(new THREE.Vector3(x, spawnY, z));
    this.manager.Add(monster);
    npc.setMonster(kind, false);
    npc.profile = { ...base, health: hp, damage: dmg, scale: base.scale * scaleMult,
      behavior: isSplitChild ? "melee" : base.behavior === "spawner" ? "melee" : base.behavior };
    npc.posY = spawnY;
    npc.groundY = spawnY;
    npc.vy = 0;
    npc.grounded = true;
    if (npc._target) {
      npc._target.scale.setScalar(npc.profile.scale);
      npc._target.position.set(x, spawnY + (npc.profile.hover || 0), z);
    }
    npc._position.set(x, spawnY, z);
    monster.SetPosition(npc._position);
    this.tempEnemies.push(monster);
    this.enemies.push(monster);
    return monster;
  }

  spawnSplitlings(parent, kind) {
    if (!parent?._position) return 0;
    const offsets = [[2.8, 1.8], [-2.8, -1.8], [2.4, -2.4], [-2.4, 2.4]];
    let count = 0;
    for (const [ox, oz] of offsets) {
      if (count >= 2) break;
      const x = parent._position.x + ox, z = parent._position.z + oz;
      if (this.spawnTempEnemy({ kind, x, z, scaleMult: 0.62, hpMult: 0.38, dmgMult: 0.65, isSplitChild: true })) {
        count++;
      }
    }
    if (count > 0) {
      this.feedback?.show(parent._position.clone().add(new THREE.Vector3(0, 6, 0)), "SPLIT!", "#52e5c2");
    }
    return count;
  }

  spawnSummonedAdd(parent, kind = "Skull") {
    if (!parent?._position) return false;
    const offsets = [[3.5, 0], [-3.5, 0], [0, 3.5], [0, -3.5]];
    for (const [ox, oz] of offsets) {
      const x = parent._position.x + ox, z = parent._position.z + oz;
      const spawned = this.spawnTempEnemy({ kind, x, z, scaleMult: 0.85, hpMult: 0.55, dmgMult: 0.75, owner: parent });
      if (spawned) {
        this.feedback?.show(parent._position.clone().add(new THREE.Vector3(0, 7.5, 0)), "SUMMONED!", "#c084fc");
        return true;
      }
    }
    return false;
  }

  scheduleTempEnemyRemoval(actor) {
    if (!actor || this._pendingTempRemovals.some(item => item.actor === actor)) return;
    this._pendingTempRemovals.push({ actor, remaining: 1.2 });
  }

  removeTempEnemy(actor) {
    if (!actor) return;
    const npc = actor.GetComponent?.("NPCController");
    if (npc?._target) {
      npc._mixer?.stopAllAction?.();
      npc._mixer?.uncacheRoot?.(npc._target);
      this.monsterModels.release(npc._target);
      npc._target = null;
    }
    const attack = actor.GetComponent?.("EnemyAttackController");
    if (attack) {
      attack.reset?.();
      if (attack.ring) this.scene.remove(attack.ring);
      if (attack.aimLine) this.scene.remove(attack.aimLine);
      if (attack.superLabel) this.scene.remove(attack.superLabel);
    }
    const spatial = actor.GetComponent?.("SpatialGridController");
    if (spatial?._client && spatial?._grid) {
      spatial._grid.Remove(spatial._client);
      spatial._client = null;
    }
    actor.SetActive(false);
    const ti = this.tempEnemies.indexOf(actor);
    if (ti >= 0) this.tempEnemies.splice(ti, 1);
    const ei = this.enemies.indexOf(actor);
    if (ei >= 0) this.enemies.splice(ei, 1);
    if (Array.isArray(this.manager?._entities)) {
      const mi = this.manager._entities.indexOf(actor);
      if (mi >= 0) this.manager._entities.splice(mi, 1);
    }
  }

  clearTempEnemies() {
    this._pendingTempRemovals.length = 0;
    for (const actor of [...this.tempEnemies]) {
      this.removeTempEnemy(actor);
    }
  }

  respawnEnemy(monster, destination = null) {
    const position = destination || findMonsterSpawn({
      canWalk: (x, z) => this.world.canWalk(x, z),
      player: this.player._position,
      extent: this.map.id === "village" ? 145 : this.map.limit - 20,
      isSafe: (x, z) => this.map.id === "village" ? Math.abs(x) < 62 && Math.abs(z) < 50 :
        isSafePosition(this.map, x, z),
      occupied: this.manager.Filter(actor => actor !== monster &&
        (actor.GetComponent("QuestComponent") || actor.GetComponent("HealthComponent")?.IsAlive()))
        .map(actor => actor._position),
    });
    if (!position) return false;
    const controller = monster.GetComponent("NPCController");
    const health = monster.GetComponent("HealthComponent");
    health._maxHealth = health._params.maxHealth = health._params.health = controller.profile.health;
    health._params.strength = controller.profile.damage;
    health._health = health._maxHealth;
    controller._velocity.set(0, 0, 0);
    Object.keys(controller._input._keys).forEach(key => { controller._input._keys[key] = false; });
    controller._mixer.stopAllAction();
    controller.magicSlow = 0;
    controller.parried = 0;
    controller._deathProgress = 0;
    controller._deathStartY = undefined;
    controller.jumpY = 0;
    controller.jumpVy = 0;
    controller._jumpCooldown = 1.2 + Math.random() * 2.2;
    const spawnGroundY = Number.isFinite(Number(position.y))
      ? Math.max(0, Number(position.y))
      : (this.getGroundHeight?.(position.x, position.z, 20)?.y ?? 0);
    const flyAlt = controller._getFlyingAltitude?.() || 0;
    const spawnY = spawnGroundY + flyAlt;
    controller.posY = spawnY;
    controller.groundY = spawnGroundY;
    controller.vy = 0;
    controller.grounded = flyAlt <= 0;
    controller._stallTime = 0;
    controller._rampTarget = null;
    controller._knockVx = 0;
    controller._knockVz = 0;
    controller._prevStepX = position.x;
    controller._prevStepZ = position.z;
    controller._dropStartY = spawnY;
    controller._syncFlyShadow?.(position.x, spawnGroundY, position.z, flyAlt > 0 && Boolean(controller._target?.visible));
    monster.GetComponent("EnemyAttackController").reset();
    controller._stateMachine.SetState("idle");
    controller._animations.idle.action.reset().play();
    controller._mixer.update(0.016);
    controller._position.set(position.x, spawnY, position.z);
    monster.SetPosition(controller._position);
    controller._target.rotation.order = "XYZ";
    controller._target.rotation.set(0, Math.random() * Math.PI * 2, 0);
    monster.SetQuaternion(controller._target.quaternion);
    return true;
  }

  mapActorsReady() {
    return this.enemies.every(actor => actor.GetComponent("NPCController")._stateMachine._currentState) &&
      this.guideActors.every(actor => actor.GetComponent("GuideController").actions);
  }

  travelStatus(message) {
    this.status(message);
  }

  useGate() {
    if (!this.player) { this.travelStatus("The world is still loading. Try travelling again in a moment."); return false; }
    const gate = nearbyGate(this.map, this.player._position);
    if (!gate) { this.travelStatus("Walk into a glowing ring at the end of a road to travel."); return false; }
    return this.switchMap(gate.to);
  }

  updateGateTravel() {
    const pos = this.player._position;
    if (this.enteredGate && Math.hypot(pos.x - this.enteredGate.x, pos.z - this.enteredGate.z) >= 4.5) {
      this.enteredGate = null;
    }
    const gate = nearbyGate(this.map, pos);
    if (!gate || Math.hypot(pos.x - gate.x, pos.z - gate.z) >= 4) {
      return false;
    }
    if (this.enteredGate === gate || !this.ready || this.traveling || this.progressChanging ||
        this.readingService || this.talking || this.api.grading) return false;
    const controller = this.player.GetComponent("BasicCharacterController");
    if (!this.player.GetComponent("HealthComponent").IsAlive() || this.dodge.active ||
        controller._stateMachine._currentState?.Name === "attack") return false;
    this.enteredGate = gate;
    return this.switchMap(gate.to);
  }

  switchMap(id, returning = false) {
    const map = MAPS[id];
    if (!map) { this.travelStatus("This gate has no destination."); return false; }
    if (!this.ready || this.traveling) { this.travelStatus("The world is still loading. Try travelling again in a moment."); return false; }
    if (!this.mapActorsReady()) { this.travelStatus("Characters are still loading. Try the gate again in a moment."); return false; }
    if (this.progressChanging || (!returning && (this.api.grading || this.talking))) {
      this.travelStatus("Finish talking or checking your AWS task before travelling.");
      return false;
    }
    if (!returning && !this.player.GetComponent("HealthComponent").IsAlive()) {
      this.travelStatus("You fell in battle. Click Return to village to recover before travelling.");
      return false;
    }
    const controller = this.player.GetComponent("BasicCharacterController");
    if (!returning && (controller._stateMachine._currentState.Name === "attack" || this.dodge.active)) {
      this.travelStatus("Finish your attack or dodge before travelling.");
      return false;
    }
    const kinds = map.enemies.map((_, index) => monsterFor(id, index));
    const needsBiomeKit = this.assets && !this.assets.hasBiomeKit(id);
    if (!this.monsterModels.ready(kinds) || needsBiomeKit) {
      this.traveling = true;
      this.travelStatus(`Loading ${map.name} assets for the first visit...`);
      Promise.all([
        this.monsterModels.ready(kinds) ? Promise.resolve() : this.monsterModels.prepare(kinds),
        needsBiomeKit ? this.assets.prepareBiomeKit(id).then(async () => {
          this.models = await this.assets.templates();
          this.shared = sharedResources(this.models);
        }) : Promise.resolve(),
      ]).then(() => {
        this.traveling = false;
        this.switchMap(id, returning);
      }).catch(error => {
        this.traveling = false;
        this.travelStatus("Map assets could not load. You are still on this map; try the gate again.");
        console.error(error);
      });
      return false;
    }
    this.traveling = true;
    const root = new THREE.Group();
    let world;
    try {
      world = new World(root, this.models, map, this.readServices, this.serviceVoiceSummary, {
        low: () => this.quality === "low" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches),
        onStructureDestroyed: ids => this.multiplayer?.sendDestroy?.(ids),
      });
    } catch (error) {
      disposeMap(root, this.shared);
      this.traveling = false;
      this.travelStatus("This map could not open. You can stay here and try the gate again.");
      console.error(error);
      return false;
    }
    const arrivalGate = returning ? null : map.gates.find(gate => gate.to === this.map.id);
    const arrival = arrivalGate ? [arrivalGate.x, arrivalGate.z] : map.spawn;
    const previous = this.worldRoot;
    this.map = map;
    if (!this.restoringSave) this.resumeSave = null;
    this.bgm?.setScene?.(map.id);
    this._coopSpawnApplied = null;
    this._pendingCoopSpawn = null;
    this.enteredGate = arrivalGate;
    this.worldRoot = root;
    this.world = world;
    this.scene.add(root);
    if (typeof applyRealmMood === "function") {
      this._lightRig = this._lightRig || { hemi: this.hemi || null, sun: this.sun || null, rim: null, skyDome: null };
      applyRealmMood(THREE, this.scene, map.id, this._lightRig);
    } else {
      this.scene.background.setHex(map.sky);
      this.scene.fog.color.setHex(map.sky);
      this.scene.fog.near = map.fogNear;
      this.scene.fog.far = map.fogFar;
      this.sun.intensity = map.id === "dungeon" ? 0.6 : map.id === "foundry" ? 0.85 : 1.1;
    }
    this.juice?.reset?.();
    this.meleeVfx?.clear?.();
    this.animeCombatFx?.clear?.();
    this.domainExpansion?.clear?.();
    this._syncDomainEnemyVisibility?.(null);
    if (this.worldRoot) this.worldRoot.visible = true;
    if (this._lightRig?.skyDome) this._lightRig.skyDome.visible = true;
    this.grid = new spatial_hash_grid.SpatialHashGrid(
      [[-map.limit - 20, -map.limit - 20], [map.limit + 20, map.limit + 20]], [80, 80]);
    this.respawns.pending.clear();
    this.spikes.clear();
    this.hazards?.clear();
    this.clearTempEnemies?.();
    this.worldEvents?.reset();
    this.magic?.clearProjectiles();
    this.magicEffects?.clear();
    this.feedback.update(10, () => ({ x: 0, y: 0, z: 0 }));
    this.npcBubbles?.clear?.();
    this.closeNpcDialogue?.(false);
    this.speakingGuide = null;
    const register = (actor, active, position, y = 0) => {
      const spatial = actor.GetComponent("SpatialGridController");
      spatial._grid = this.grid;
      spatial._client = null;
      actor.SetActive(active);
      if (!active) return;
      actor.SetPosition(new THREE.Vector3(position[0], y, position[1]));
      spatial._client = this.grid.NewClient(position, [1, 1]);
      spatial._client.entity = actor;
    };
    this._initPhysics(map, world, arrival);
    this._initSkyRelics?.(map, root);
    const arrivalRefY = arrivalGate ? (Number.isFinite(arrivalGate.y) ? arrivalGate.y : 0) : 20;
    const arrivalY = this.getGroundHeight?.(arrival[0], arrival[1], arrivalRefY)?.y ?? 0;
    register(this.player, true, arrival, arrivalY);
    controller._params.world = world;
    controller._position?.set?.(arrival[0], arrivalY, arrival[1]);
    controller._target.position.set(arrival[0], arrivalY + (controller._heroProfile?.yOffset || 0), arrival[1]);
    controller._target.rotation.set(0, arrivalGate
      ? Math.atan2(map.spawn[0] - arrival[0], map.spawn[1] - arrival[1]) : Math.PI, 0);
    controller._velocity.set(0, 0, 0);
    controller.resetJump?.(arrivalY);
    this.physics?.setPlayerFeetPosition?.(arrival[0], arrivalY, arrival[1]);
    this._cameraSmoothY = arrivalY;
    controller._stateMachine.SetState("idle");
    this.player.SetQuaternion(controller._target.quaternion);
    const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
    Object.keys(keys).forEach(key => { keys[key] = false; });
    this.dodge.remaining = 0;
    this.guard.release();
    if (id === "village" || returning) {
      this.recoverHealth(false);
    }
    const modelOffset = { village: 0, mountains: 1, desert: 2, dungeon: 3, citadel: 1, foundry: 2, archipelago: 3 }[id] || 0;
    this.guideActors.forEach((actor, index) => {
      const slot = (index - modelOffset + this.guideActors.length) % this.guideActors.length;
      const guide = map.guides[slot] || null;
      const active = Boolean(guide);
      const guideY = guide ? (this.getGroundHeight?.(guide.x, guide.z, guide.y ?? 20)?.y ?? 0) : 0;
      actor.guideInfo = guide ? { ...guide, mapId: id } : null;
      register(actor, active, guide ? [guide.x, guide.z] : null, guideY);
      const patrol = actor.GetComponent("GuideController");
      patrol.groundY = guideY;
      patrol.model.visible = active;
      this.markers[index].visible = this.markers[index].userData.ring.visible = active;
      this.markers[index].userData.guideInfo = guide;
      this.markers[index].userData.mapId = id;
      if (guide) {
        patrol.patrol.home = { x: guide.x, z: guide.z };
        patrol.patrol.position = { x: guide.x, z: guide.z };
        patrol.patrol.target = null;
        patrol.patrol.wait = 1;
        patrol.syncModel();
      }
    });
    this.refreshGuideMarkers();
    this.clearLockedTarget?.();
    this.enemies.forEach((actor, index) => {
      const position = index === MAPS.village.enemies.length && id === "village" ? [BOSS.x, BOSS.z] : map.enemies[index];
      const active = Boolean(position);
      const enemyY = active ? (this.getGroundHeight?.(position[0], position[1], 20)?.y ?? 0) : 0;
      const npc = actor.GetComponent("NPCController");
      npc._params.world = world;
      npc._mpServerState = null;
      if (active) npc.setMonster(index === MAPS.village.enemies.length ? "Cyclops" : monsterFor(id, index),
        id !== "village" && index === map.enemies.length - 1);
      npc._target.visible = active;
      if (!active) npc._syncFlyShadow?.(0, 0, 0, false);
      const label = actor.GetComponent("EnemyAttackController").superLabel;
      if (label) label.visible = false;
      actor.GetComponent("EnemyAttackController").reset();
      register(actor, active, position, enemyY);
      if (active) this.respawnEnemy(actor, { x: position[0], y: enemyY, z: position[1] });
    });
    this.remotePlayers?.clear?.();
    this.multiplayer?.sendMapChange?.(id, arrival[0], arrival[1], arrivalY);
    cleanupExpiredEffects(this.manager, true);
    const effects = this.manager.Get("level-up-spawner").GetComponent("LevelUpComponentSpawner");
    effects._params.scene = root;
    effects._params.world = world;
    this.cameraBoxes = map.obstacles.map(b => ({
      source: b,
      box: new THREE.Box3(
        new THREE.Vector3(b.x - b.width / 2, 0, b.z - b.depth / 2),
        new THREE.Vector3(b.x + b.width / 2, b.height, b.z + b.depth / 2),
      ),
    }));
    disposeMap(previous, this.shared);
    this.renderer.renderLists.dispose();
    this.world.detail.visible = this.quality !== "low";
    this.updateAdventure();
    this.camera.position.copy(this.player._position).add(new THREE.Vector3(0, 23, 35));
    document.getElementById("map").setAttribute("aria-label", "Map of " + map.name);
    document.getElementById("map-label").textContent = map.name + " / N";
    this.traveling = false;
    this.sound.play("portal");
    this.saveCheckpoint();
    this.travelStatus(id === "village"
      ? (returning
          ? "Returned to Cloudhaven with full HP. Your active AWS task is saved."
          : "Welcome back to Cloudhaven with full HP. Walk into glowing gates to explore.")
      : `Entered ${map.name}. Your AWS task is unchanged. Walk into the glowing return gate to travel back.`);
    this.renderer.domElement.focus();
    return true;
  }

  setQuestCardState(state = "explore") {
    this._lastQuestCardState = state;
    const labels = {
      grading: Game.tr("quest.state.grading", null, "GRADING..."),
      setup: Game.tr("quest.state.setup", null, "SETTING UP..."),
      cleanup: Game.tr("quest.state.cleanup", null, "CLEANING UP..."),
      passed: Game.tr("quest.state.passed", null, "PASSED ✓"),
      failed: Game.tr("quest.state.failed", null, "NEEDS FIX ✕"),
      active: Game.tr("quest.state.active", null, "ACTIVE"),
      complete: Game.tr("quest.state.complete", null, "COMPLETE"),
      explore: Game.tr("quest.state.explore", null, "EXPLORE"),
    };
    const questStateEl = document.getElementById("quest-state");
    if (questStateEl) questStateEl.textContent = labels[state] || labels.explore;
    const card = document.querySelector?.(".quest-card");
    if (card?.classList) {
      card.classList.remove("state-grading", "state-passed", "state-failed", "state-active", "state-complete");
      if (state === "setup" || state === "cleanup") {
        card.classList.add("state-grading");
      } else if (state && state !== "explore") {
        card.classList.add(`state-${state}`);
      }
    }
  }

  setTabTitle(title = "AWS Warrior - V2") {
    if (typeof document !== "undefined") {
      document.title = title;
    }
  }

  formatWaitEstimate(seconds, { allowInstant = false } = {}) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s <= 0) return "";
    if (allowInstant && s <= 1) return "Instant";
    if (s < 60) return `~${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem === 0 ? `~${m}m` : `~${m}m ${rem}s`;
  }

  formatQuestWaitSummary(quest) {
    if (!quest) return "";
    const parts = [];
    const setup = Math.max(0, Math.round(Number(quest.setupSecondsEstimate) || 0));
    const check = Math.max(0, Math.round(Number(quest.checkSecondsEstimate) || 0));
    const checkFail = Math.max(0, Math.round(Number(quest.checkFailSecondsEstimate) || 0));
    const cleanup = Math.max(0, Math.round(Number(quest.cleanupSecondsEstimate) || 0));
    if (setup > 0) parts.push(`Setup ${this.formatWaitEstimate(setup, { allowInstant: true })}`);
    if (check > 0) {
      const failNote = checkFail > 0 && Math.abs(checkFail - check) >= 10
        ? ` (fail ${this.formatWaitEstimate(checkFail)})`
        : "";
      parts.push(`Check ${this.formatWaitEstimate(check)}${failNote}`);
    }
    if (cleanup > 0) parts.push(`Cleanup ${this.formatWaitEstimate(cleanup)}`);
    return parts.length ? `Est. wait: ${parts.join(" · ")}` : "";
  }

  _renderGradingClock() {
    const timerEl = typeof document !== "undefined" ? document.getElementById("mission-result-timer") : null;
    if (!timerEl) return;
    const secs = Math.max(0, Math.floor((Date.now() - (this._gradingStartMs || Date.now())) / 1000));
    const est = Math.max(0, Math.round(Number(this._gradingExpectedSeconds) || 0));
    if (est > 0) {
      const elapsedStr = secs < 60
        ? `${secs}s`
        : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
      const fmt = this.formatWaitEstimate || Game.prototype.formatWaitEstimate;
      const estStr = fmt.call(this, est) || `~${est}s`;
      timerEl.textContent = secs <= est
        ? `${elapsedStr} / ${estStr}`
        : `${elapsedStr} (est. ${estStr})`;
    } else {
      const m = Math.floor(secs / 60);
      const s = String(secs % 60).padStart(2, "0");
      timerEl.textContent = `${m}:${s}`;
    }
    timerEl.hidden = false;
  }

  setGradingExpectedSeconds(expectedSeconds = 0, { resetClock = false } = {}) {
    const nextEst = Math.max(0, Math.round(Number(expectedSeconds) || 0));
    if (resetClock) this._gradingStartMs = Date.now();
    this._gradingExpectedSeconds = nextEst;
    if (this._gradingTimer || this._missionBannerTone === "running") {
      const render = this._renderGradingClock || Game.prototype._renderGradingClock;
      render.call(this);
    }
  }

  stopGradingClock() {
    if (this._gradingTimer) {
      clearInterval(this._gradingTimer);
      this._gradingTimer = null;
    }
    this._gradingExpectedSeconds = 0;
    this._bannerPhase = "";
    const timerEl = typeof document !== "undefined" ? document.getElementById("mission-result-timer") : null;
    if (timerEl) {
      timerEl.hidden = true;
      timerEl.textContent = "";
    }
  }

  startGradingClock(expectedSeconds = 0) {
    this.stopGradingClock();
    this._gradingStartMs = Date.now();
    this._gradingExpectedSeconds = Math.max(0, Math.round(Number(expectedSeconds) || 0));
    const render = this._renderGradingClock || Game.prototype._renderGradingClock;
    render.call(this);
    this._gradingTimer = setInterval(() => render.call(this), 1000);
  }

  sendDesktopNotification(title, body) {
    if (typeof document === "undefined" || !document.hidden) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    try {
      const note = new Notification(title, { body });
      note.onclick = () => {
        try { window.focus(); } catch {}
        note.close?.();
      };
    } catch {}
  }

  onReturnToTab() {
    if (this.sessionLocked) return;
    this.gameSession?.checkHeartbeat?.();
    if (this._pendingTabOutcome) {
      const pending = this._pendingTabOutcome;
      this._pendingTabOutcome = null;
      this.setTabTitle("AWS Warrior - V2");
      this.sound?.play?.(pending.isSuccess ? "success" : "failure");
      const dialog = typeof document !== "undefined" ? document.getElementById("task-dialog") : null;
      if (dialog && !dialog.open) {
        this.openLastGradeResult();
      }
    } else if (!this.api?.grading && !this.talking && !this._cleaningUp) {
      if (typeof document !== "undefined" && document.title !== "AWS Warrior - V2") {
        this.setTabTitle("AWS Warrior - V2");
      }
    }
    const lastChecked = this._awsAccountStatus?.checkedAtMs || 0;
    if (this.getAuthToken() && Date.now() - lastChecked >= 5 * 60 * 1000) {
      this.checkAwsCredentialStatus?.({ alertOnExpired: true });
    }
    if (this.voiceWallet && !this.voiceWallet.wallet && !this.voiceWallet.checking && this.getAuthToken?.()) {
      this.refreshVoiceWallet?.();
    }
  }

  updateLastResultPill(outcome) {
    const pill = typeof document !== "undefined" ? document.getElementById("last-result-pill") : null;
    if (!pill) return;
    if (!outcome) {
      pill.hidden = true;
      pill.classList?.remove?.("is-pass", "is-fail");
      return;
    }
    pill.classList?.remove?.("is-pass", "is-fail");
    pill.classList?.add?.(outcome.isSuccess ? "is-pass" : "is-fail");
    pill.textContent = outcome.isSuccess
      ? Game.tr("quest.lastPassed", null, "Last check: PASSED ✓")
      : Game.tr("quest.lastFailed", null, "Last check: NEEDS FIX ✕");
    pill.hidden = false;
  }

  openLastGradeResult() {
    const outcome = this.lastGradeOutcome;
    if (!outcome) return;
    if (outcome.isSuccess) {
      const parts = [outcome.message || "Validation passed! Your AWS marks are saved."];
      parts.push(`Mission: ${outcome.questLabel}`);
      if (outcome.rewardSummary) parts.push(outcome.rewardSummary);
      if (outcome.nextGuideHint) parts.push(`Next mission: ${outcome.nextGuideHint}`);
      this.showReader(outcome.questLabel, parts.join("\n\n"), "pass", {
        checkMessage: outcome.rewardSummary
          ? `${outcome.message || "Validation passed!"} · ${outcome.rewardSummary}`
          : (outcome.message || "Validation passed! Your AWS marks are saved."),
        logUrl: outcome.logUrl || "",
      });
    } else if (this.api?.quest) {
      this.showInstructions({
        checkFailed: true,
        checkMessage: outcome.message || "Validation failed. Review the unit test error log, fix your AWS resources, and defeat another monster to retry.",
        logUrl: outcome.logUrl || "",
      });
    } else {
      this.showReader(outcome.questLabel, outcome.message || "Validation failed.", "task", {
        checkFailed: true,
        checkMessage: outcome.message || "Validation failed.",
        logUrl: outcome.logUrl || "",
      });
    }
  }

  _syncMissionBannerOffset(banner = null) {
    if (typeof document === "undefined") return;
    const rootStyle = document.documentElement?.style;
    if (!rootStyle) return;
    const el = banner || document.getElementById?.("mission-result-banner");
    if (!el || el.hidden) {
      document.body?.classList?.remove?.("has-mission-banner");
      rootStyle.removeProperty("--mission-banner-bottom");
      return;
    }
    document.body?.classList?.add?.("has-mission-banner");
    const update = () => {
      if (el.hidden) {
        document.body?.classList?.remove?.("has-mission-banner");
        rootStyle.removeProperty("--mission-banner-bottom");
        return;
      }
      const rect = el.getBoundingClientRect?.();
      if (rect && rect.height > 0) {
        rootStyle.setProperty("--mission-banner-bottom", `${Math.ceil(rect.bottom) + 12}px`);
      }
    };
    update();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(update);
  }

  showMissionBanner(tone, badge = "", title = "", detail = "", autoHideMs = 0, options = {}) {
    const banner = document.getElementById("mission-result-banner");
    if (!banner) return;
    if (this._missionBannerTimer) {
      clearTimeout(this._missionBannerTimer);
      this._missionBannerTimer = null;
    }
    this._bannerAction = options.action || null;
    banner.classList?.remove?.("is-pass", "is-fail", "is-grading", "is-running");
    if (!tone || tone === "clear" || !title) {
      this._bannerAction = null;
      this._missionBannerTone = "";
      this.stopGradingClock?.();
      banner.hidden = true;
      this._syncMissionBannerOffset?.(banner);
      return;
    }
    const isRunning = tone === "grading" || tone === "running";
    this._missionBannerTone = isRunning ? "running" : tone;
    if (isRunning) {
      banner.classList?.add?.("is-grading");
      if (tone === "running") banner.classList?.add?.("is-running");
    } else {
      banner.classList?.add?.(`is-${tone}`);
    }
    const badgeEl = document.getElementById("mission-result-badge");
    const titleEl = document.getElementById("mission-result-title");
    const detailEl = document.getElementById("mission-result-detail");
    const notifyBtn = document.getElementById("mission-result-notify");
    const openBtn = document.getElementById("mission-result-open");
    const linkEl = document.getElementById("mission-result-link");
    if (badgeEl) badgeEl.textContent = badge;
    if (titleEl) titleEl.textContent = title;
    if (detailEl) detailEl.textContent = detail;
    if (isRunning) {
      this._bannerPhase = options.phase || (tone === "grading" ? "check" : "");
      this.startGradingClock?.(options.expectedSeconds || 0);
      if (notifyBtn) {
        notifyBtn.hidden = !(tone === "grading" && typeof Notification !== "undefined" && Notification.permission === "default");
      }
      if (openBtn) openBtn.hidden = true;
      if (linkEl) linkEl.hidden = true;
    } else {
      this.stopGradingClock?.();
      if (notifyBtn) notifyBtn.hidden = true;
      if (openBtn) {
        if (options.hideOpenButton) {
          openBtn.hidden = true;
        } else {
          openBtn.hidden = false;
          openBtn.textContent = options.openLabel || (tone === "pass"
        ? Game.tr("banner.openResult", null, "Open Result")
        : Game.tr("banner.openTask", null, "Open Task"));
        }
      }
      if (linkEl) {
        const href = options.linkHref || "";
        linkEl.hidden = !href;
        if (linkEl.dataset) linkEl.dataset.openMarks = options.openMarksInGame ? "1" : "0";
        if (href) {
          linkEl.href = href;
          linkEl.textContent = options.linkLabel || (tone === "pass"
        ? Game.tr("task.viewMarks", null, "View My Marks")
        : Game.tr("banner.viewReport", null, "View Report"));
        }
      }
    }
    banner.hidden = false;
    this._syncMissionBannerOffset?.(banner);
    if (autoHideMs > 0) {
      this._missionBannerTimer = setTimeout(() => {
        banner.hidden = true;
        this._missionBannerTone = "";
        this._missionBannerTimer = null;
        this._syncMissionBannerOffset?.(banner);
      }, autoHideMs);
    }
  }

  showQuest(completed = Boolean(this._packAllCompleted)) {
    const quest = this.api.quest;
    const badges = document.getElementById("mission-services");
    badges.replaceChildren();
    const detectedIds = new Set(missionServices(quest));
    if (Array.isArray(quest?.services)) {
      for (const svc of quest.services) {
        const key = String(svc || "").toLowerCase();
        if (AWS_SERVICES[key]) detectedIds.add(key);
      }
    }
    for (const id of detectedIds) {
      const service = AWS_SERVICES[id];
      const badge = document.createElement("button");
      badge.type = "button"; badge.className = "service-badge";
      badge.dataset.awsService = id;
      const icon = document.createElement("img");
      icon.src = service.icon; icon.alt = ""; icon.width = icon.height = 24;
      const label = document.createElement("span");
      label.textContent = service.label;
      badge.append(icon, label);
      const summary = this.serviceVoiceSummary?.get?.(id);
      if (summary && (summary.readTotal > 0 || summary.qaTotal > 0)) {
        const count = document.createElement("span");
        count.className = "service-badge-count";
        count.textContent = summary.qaTotal > 0
          ? `Speech ${summary.readAvailableCount ?? 0}/${summary.readTotal ?? 2} · Q&A ${summary.qaAvailable}/${summary.qaTotal}`
          : `Speech ${summary.readAvailableCount ?? 0}/${summary.readTotal ?? 2}`;
        badge.appendChild(count);
      }
      badges.appendChild(badge);
    }
    badges.hidden = !badges.childElementCount;
    const metaEl = document.getElementById("quest-meta");
    if (metaEl && typeof metaEl.replaceChildren === "function") {
      metaEl.replaceChildren();
      if (quest) {
        const waitParts = [];
        const setupEst = Math.max(0, Math.round(Number(quest.setupSecondsEstimate) || 0));
        const checkEst = Math.max(0, Math.round(Number(quest.checkSecondsEstimate) || 0));
        const cleanupEst = Math.max(0, Math.round(Number(quest.cleanupSecondsEstimate) || 0));
        if (setupEst > 0) waitParts.push(`Setup ${this.formatWaitEstimate?.(setupEst, { allowInstant: true }) || `~${setupEst}s`}`);
        if (checkEst > 0) waitParts.push(`Check ${this.formatWaitEstimate?.(checkEst) || `~${checkEst}s`}`);
        if (cleanupEst > 0) waitParts.push(`Cleanup ${this.formatWaitEstimate?.(cleanupEst) || `~${cleanupEst}s`}`);
        const fullMarks = Number(quest.fullMarks) || 0;
        const maxMarks = Number(quest.currentMaxMarks) || (
          quest.hasDetailedInstruction && quest.detailedInstructionUnlocked && fullMarks > 0
            ? Math.max(1, Math.floor(fullMarks / 2))
            : fullMarks
        );
        const marksPill = fullMarks > 0
          ? (quest.hasDetailedInstruction && quest.detailedInstructionUnlocked
            ? { text: `${maxMarks}/${fullMarks} pts (Guide)`, cls: "meta-pill is-marks-guide" }
            : { text: `${fullMarks} pts`, cls: "meta-pill is-marks" })
          : null;
        const pills = [
          quest.category ? { text: quest.category, cls: "meta-pill is-cat" } : null,
          quest.taskType ? { text: String(quest.taskType).toUpperCase(), cls: "meta-pill is-type" } : null,
          quest.difficulty ? { text: String(quest.difficulty), cls: "meta-pill" } : null,
          marksPill,
          quest.estimatedMinutes ? { text: `~${quest.estimatedMinutes}m`, cls: "meta-pill" } : null,
          waitParts.length ? { text: waitParts.join(" · "), cls: "meta-pill is-wait" } : null,
        ].filter(Boolean);
        for (const p of pills) {
          const span = document.createElement("span");
          span.className = p.cls;
          span.textContent = p.text;
          metaEl.appendChild(span);
        }
      }
      metaEl.hidden = !metaEl.childElementCount;
    }
    const displayTitle = quest
      ? (quest.title || quest.name.split(".").pop().replace(/_/g, " "))
      : completed
        ? Game.tr("quest.allCompleteTitle", null, "All AWS tasks complete")
        : Game.tr("quest.defaultTitle", null, "A world worth saving");
    document.getElementById("quest-title").textContent = displayTitle;
    const exploreHint = this.guideRotation?.visited?.size > 0
      ? this.guideRotation.describeRouteHint(
          this.guideRotation.suggestNext({ currentMapId: this.map?.id || "village" }),
          this.map?.id || "village",
        )
      : Game.tr("quest.defaultDesc", null, "Press G near a character with a golden marker to receive an AWS task.");
    document.getElementById("quest-description").textContent = quest
      ? Game.tr("quest.activeDesc", null, "Complete the AWS task, then defeat a monster to check your work.")
      : completed
        ? Game.tr("quest.allCompleteDesc", null, "Every available task has passed. Your marks are saved.")
        : exploreHint;
    if (typeof this.setQuestCardState === "function") {
      this.setQuestCardState(quest ? "active" : completed ? "complete" : "explore");
    } else {
      const questStateEl = document.getElementById("quest-state");
      if (questStateEl) questStateEl.textContent = quest ? "ACTIVE" : completed ? "COMPLETE" : "EXPLORE";
    }
    document.getElementById("instructions-button").hidden = !quest;
    const dialog = document.getElementById("task-dialog");
    if (dialog.open && dialog.dataset.kind === "task") {
      if (quest) this.showInstructions();
      else dialog.close();
    }
    const resultLink = document.getElementById("result-link");
    if (resultLink) {
      const safeLogUrl = this._safeHttpUrl?.(quest?.lastLogUrl) || "";
      resultLink.hidden = !safeLogUrl;
      if (safeLogUrl) resultLink.href = safeLogUrl;
    }
  }

  async submitKeyDialog(event) {
    event?.preventDefault?.();
    const dialog = document.getElementById("key-dialog");
    const credEl = document.getElementById("aws-credentials");
    const statusEl = document.getElementById("aws-credentials-status");
    const submitBtn = document.getElementById("save-key-submit");
    const idToken = await this.getFreshIdToken();
    const setCredStatus = (msg, isError = false) => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.hidden = !msg;
      statusEl.classList?.toggle?.("is-error", isError);
    };
    if (!idToken) {
      setCredStatus("Sign in with your account first.", true);
      return false;
    }
    const pickerEl = document.getElementById("grader-mode-picker");
    const sourceEl = document.getElementById("grader-source");
    const hadExplicitPack = Boolean(localStorage.getItem(SOURCE_STORAGE_KEY));
    const needPackFetch = Boolean(pickerEl?.hidden) || !sourceEl?.options?.length;
    const fetchedSources = needPackFetch && this.refreshGraderModePicker
      ? await this.refreshGraderModePicker(idToken)
      : [];
    if (Array.isArray(fetchedSources) && fetchedSources.length > 1 && !hadExplicitPack) {
      this.refreshVoiceWallet();
      window.dispatchEvent(new Event("voice-owner-changed"));
      this.updateKeyButtonState?.();
      this.syncProgress?.();
      setCredStatus("Choose your Lab Pack above and click Save.", false);
      sourceEl?.focus?.();
      return false;
    }
    if (sourceEl?.value) {
      this.api?.setSource?.({ source: sourceEl.value });
      localStorage.setItem(SOURCE_STORAGE_KEY, sourceEl.value);
      this.showQuest?.();
    } else if (!needPackFetch) {
      this.refreshGraderModePicker?.(idToken);
    }
    this.refreshVoiceWallet();
    window.dispatchEvent(new Event("voice-owner-changed"));
    this.updateKeyButtonState?.();
    this.syncProgress?.();

    let rawCredentials = "";
    let focusTarget = credEl;
    try {
      if (this._awsConnectUi) {
        const picked = this._awsConnectUi.getRawCredentialsToSubmit();
        rawCredentials = picked.raw || "";
        focusTarget = picked.focusEl || credEl;
      } else {
        rawCredentials = credEl?.value || "";
      }
    } catch (validationErr) {
      setCredStatus(validationErr?.message || "Invalid AWS connection input.", true);
      focusTarget?.focus?.();
      return false;
    }
    if (!rawCredentials.trim()) {
      setCredStatus("");
      dialog?.close?.();
      this.renderer?.domElement?.focus?.();
      this.status?.("Settings saved. Press G near a guide to receive a quest.");
      this.checkAwsCredentialStatus?.({ alertOnExpired: true });
      return true;
    }

    if (submitBtn) submitBtn.disabled = true;
    setCredStatus(Game.tr("key.verifyingConnection", null, "Verifying AWS connection..."));
    try {
      const result = await saveAwsCredentials({
        baseUrl: this.api?.baseUrl || baseUrl,
        idToken,
        rawCredentials,
      });
      if (this._awsConnectUi) {
        this._awsConnectUi.clearInputs();
      } else if (credEl) {
        credEl.value = "";
      }
      setCredStatus("");
      dialog?.close?.();
      this.renderer?.domElement?.focus?.();
      const text = typeof result === "string"
        ? result
        : (result?.message || "AWS account connected. Press G near a guide to receive a quest.");
      this.status?.(text);
      if (this._bannerAction === "update-aws-key") {
        this.showMissionBanner?.("clear");
      }
      this.checkAwsCredentialStatus?.({ alertOnExpired: false });
      return true;
    } catch (error) {
      setCredStatus(error?.message || "Unable to connect AWS account.", true);
      focusTarget?.focus?.();
      return false;
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  async openMarksDialog(initialTab = "aws") {
    if (!this.getAuthToken()) {
      const msg = "Sign in first to view your AWS marks and voice scores.";
      this.status?.(msg);
      this.showKeyDialog?.(msg);
      return;
    }
    this.guard?.release?.();
    if (this.dodge) this.dodge.remaining = 0;
    if (this.player) {
      const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
      Object.keys(keys).forEach(k => { keys[k] = false; });
    }
    this._voiceMarksLoadedKey = null;
    this.selectMarksTab(initialTab);
    const dialog = document.getElementById("marks-dialog");
    if (dialog && !dialog.open) {
      dialog.showModal();
      this.sound?.play?.("dialogOpen");
    }
    if (initialTab === "voice") {
      await this.loadInGameVoiceMarks();
    } else {
      await this.loadInGameMarks();
    }
  }

  selectMarksTab(tabId = "aws") {
    const active = tabId === "voice" ? "voice" : "aws";
    const changed = Boolean(this._activeMarksTab && this._activeMarksTab !== active);
    this._activeMarksTab = active;
    if (changed && document.getElementById("marks-dialog")?.open) {
      this.sound?.play?.("tabSwitch");
    }
    const tabAws = document.getElementById("marks-tab-aws");
    const tabVoice = document.getElementById("marks-tab-voice");
    const panelAws = document.getElementById("marks-panel-aws");
    const panelVoice = document.getElementById("marks-panel-voice");
    const resetBtn = document.getElementById("marks-reset");
    const setTab = (tab, selected) => {
      if (!tab) return;
      tab.setAttribute?.("aria-selected", selected ? "true" : "false");
      tab.ariaSelected = selected ? "true" : "false";
      if ("tabIndex" in tab || typeof tab.setAttribute === "function") {
        tab.tabIndex = selected ? 0 : -1;
      }
      tab.toggleAttribute?.("focusgroupstart", selected);
    };
    setTab(tabAws, active === "aws");
    setTab(tabVoice, active === "voice");
    if (panelAws) panelAws.hidden = active !== "aws";
    if (panelVoice) panelVoice.hidden = active !== "voice";
    if (resetBtn) resetBtn.hidden = active !== "aws";
    if (active === "voice") {
      const identity = this.getAuthIdentity();
      if (identity && this._voiceMarksLoadedKey !== identity && document.getElementById("marks-dialog")?.open) {
        this.loadInGameVoiceMarks();
      }
    }
  }

  async loadInGameVoiceMarks() {
    const idToken = await this.getFreshIdToken();
    const identity = this.getAuthIdentity();
    const statusEl = document.getElementById("in-game-voice-status");
    const searchEl = document.getElementById("in-game-voice-search");
    const typeEl = document.getElementById("in-game-voice-type");
    const filterEl = document.getElementById("in-game-voice-filter");
    if (!idToken) return;
    if (searchEl) searchEl.disabled = true;
    if (typeEl) typeEl.disabled = true;
    if (filterEl) filterEl.disabled = true;
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = Game.tr("marks.loadingVoice", null, "Loading voice scores...");
    }
    try {
      const data = await fetchVoiceMarksData({ baseUrl: this.api?.baseUrl || baseUrl, idToken });
      this._voiceMarksState = data;
      this._voiceMarksLoadedKey = identity;
      if (searchEl) searchEl.disabled = false;
      if (typeEl) typeEl.disabled = false;
      if (filterEl) filterEl.disabled = false;
      if (statusEl) {
        statusEl.hidden = true;
        statusEl.textContent = "";
      }
      this.renderInGameVoiceMarks();
    } catch (error) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = error?.message || Game.tr("marks.voiceLoadError", null, "Unable to load voice scores.");
      }
    }
  }

  renderInGameVoiceMarks() {
    const state = this._voiceMarksState;
    if (!state) return;
    const walletEl = document.getElementById("in-game-voice-wallet");
    const summaryEl = document.getElementById("in-game-voice-summary");
    const countEl = document.getElementById("in-game-voice-count");
    const emptyEl = document.getElementById("in-game-voice-empty");
    const wrapEl = document.getElementById("in-game-voice-table-wrap");
    const tbody = document.getElementById("in-game-voice-body");
    const legacyEl = document.getElementById("in-game-voice-legacy");
    const legacyBody = document.getElementById("in-game-voice-legacy-body");
    const query = document.getElementById("in-game-voice-search")?.value || "";
    const taskType = document.getElementById("in-game-voice-type")?.value || "all";
    const filter = document.getElementById("in-game-voice-filter")?.value || "all";

    if (walletEl && state.wallet) {
      walletEl.textContent = Game.tr(
        "marks.voiceWalletLine",
        {
          balance: state.wallet.balance,
          max: state.wallet.max,
          earned: state.wallet.earned,
          spent: state.wallet.spent,
        },
        `MP: ${state.wallet.balance} / ${state.wallet.max} · Earned: ${state.wallet.earned} MP · Spent: ${state.wallet.spent} MP`,
      );
    }
    const activities = Array.isArray(state.activities) ? state.activities : [];
    const completed = activities.filter(a => a.completed).length;
    if (summaryEl) {
      summaryEl.textContent = Game.tr(
        "marks.voiceCompletedSummary",
        { completed, total: activities.length },
        `${completed} of ${activities.length} voice activities completed`,
      );
    }
    const shown = filterVoiceActivities(activities, { query, filter, taskType });
    if (countEl) {
      countEl.textContent = Game.tr(
        "marks.voiceShowingCount",
        { shown: shown.length, total: activities.length },
        `Showing ${shown.length} of ${activities.length} voice activities`,
      );
    }
    if (emptyEl) {
      emptyEl.textContent = activities.length
        ? Game.tr("marks.voiceNoMatch", null, "No voice activities match your filters.")
        : Game.tr("marks.voiceNoneYet", null, "No voice activities available yet.");
      emptyEl.hidden = shown.length > 0;
    }
    if (wrapEl) wrapEl.hidden = shown.length === 0;
    if (tbody) {
      tbody.replaceChildren?.();
      for (const activity of shown) {
        const d = describeVoiceActivity(activity);
        const tr = document.createElement("tr");
        const thActivity = document.createElement("th");
        thActivity.scope = "row";
        thActivity.textContent = d.activityName;
        const makeCell = (label, text) => {
          const td = document.createElement("td");
          td.setAttribute?.("data-label", label);
          td.textContent = text;
          return td;
        };
        tr.append(
          thActivity,
          makeCell("Status", d.statusText),
          makeCell("Grade", d.grades),
          makeCell("Feedback", d.feedback),
          makeCell("MP", d.reward),
          makeCell("Completed", d.completedText),
        );
        tbody.appendChild(tr);
      }
    }
    const services = Array.isArray(state.services) ? state.services : [];
    const hasLegacy = services.some(s => s.completed);
    if (legacyEl) legacyEl.hidden = !hasLegacy;
    if (legacyBody && hasLegacy) {
      legacyBody.replaceChildren?.();
      for (const s of services) {
        const tr = document.createElement("tr");
        const th = document.createElement("th");
        th.scope = "row";
        th.textContent = s.label;
        const tdStatus = document.createElement("td");
        tdStatus.setAttribute?.("data-label", "Status");
        tdStatus.textContent = s.completed
          ? Game.tr("marks.legacyCompleted", null, "Completed (ungraded)")
          : Game.tr("marks.legacyNotCompleted", null, "Not yet completed");
        const tdTime = document.createElement("td");
        tdTime.setAttribute?.("data-label", "Completed");
        tdTime.textContent = s.completed ? formatVoiceMarkDate(s.completedAt) : "-";
        tr.append(th, tdStatus, tdTime);
        legacyBody.appendChild(tr);
      }
    }
  }

  _resolveReportUrl(raw) {
    const direct = this._safeHttpUrl?.(raw) || _accountSafeHttpUrl?.(raw) || "";
    if (direct) return direct;
    if (typeof raw === "string" && (raw.startsWith("./") || raw.startsWith("/"))) {
      try {
        const base = typeof globalThis.location?.href === "string" ? globalThis.location.href : "https://example.invalid/";
        const resolved = new URL(raw, base);
        if (["https:", "http:"].includes(resolved.protocol)) return resolved.href;
      } catch {}
    }
    return "";
  }

  openReportDialog(url, title = "Grading Report", eyebrow = "TEST REPORT") {
    const safeUrl = this._resolveReportUrl(url);
    if (!safeUrl) return false;
    this.guard?.release?.();
    if (this.dodge) this.dodge.remaining = 0;
    if (this.player) {
      const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
      Object.keys(keys).forEach(k => { keys[k] = false; });
    }
    const dialog = document.getElementById("report-dialog");
    const eyebrowEl = document.getElementById("report-dialog-eyebrow");
    const titleEl = document.getElementById("report-dialog-title");
    const statusEl = document.getElementById("report-status");
    const frame = document.getElementById("report-frame");
    this._activeReportUrl = safeUrl;
    if (eyebrowEl) eyebrowEl.textContent = eyebrow;
    if (titleEl) titleEl.textContent = title;
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = "Loading report inside game...";
    }
    if (frame) {
      let isSameOrigin = false;
      try {
        isSameOrigin = Boolean(globalThis.location?.origin) && new URL(safeUrl).origin === globalThis.location.origin;
      } catch {}
      frame.setAttribute?.("sandbox", isSameOrigin ? "" : "allow-scripts allow-same-origin");
      frame.src = safeUrl;
    }
    if (dialog && !dialog.open) {
      dialog.showModal();
      this.sound?.play?.("dialogOpen");
    }
    return true;
  }

  async loadInGameMarks() {
    const idToken = await this.getFreshIdToken();
    const statusEl = document.getElementById("marks-status");
    const refreshBtn = document.getElementById("marks-refresh");
    const resetBtn = document.getElementById("marks-reset");
    if (!idToken) return;
    if (refreshBtn) refreshBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = true;
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = Game.tr("marks.loadingMarks", null, "Loading marks...");
    }
    try {
      const needsGraderOptions = !this.api?.graderOptions && typeof this.api?.fetchGraderOptions === "function";
      const [, data] = await Promise.all([
        needsGraderOptions ? this.api.fetchGraderOptions(idToken).catch(() => null) : Promise.resolve(null),
        fetchMarksData({ baseUrl: this.api?.baseUrl || baseUrl, idToken }),
      ]);
      const sources = this.api?.graderOptions?.backends?.find(b => b.id === "python")?.sources || [];
      const activeSourceId = this.api?.game || localStorage.getItem(SOURCE_STORAGE_KEY) || sources[0]?.id || "";
      const activeSource = sources.find(s => s.id === activeSourceId);
      const packLabelEl = document.getElementById("marks-pack-label");
      if (packLabelEl) {
        const packName = activeSource ? (activeSource.label || activeSource.id) : activeSourceId;
        const label = packName ? Game.tr("marks.packLabel", { name: packName }, `Lab Pack: ${packName}`) : "";
        packLabelEl.textContent = label;
        packLabelEl.hidden = !label;
      }
      this._marksState = { passed: data.passed, lastFailed: data.lastFailed, sources, activeSourceId };
      if (statusEl) {
        statusEl.hidden = true;
        statusEl.textContent = "";
      }
      this.renderInGameMarks();
    } catch (error) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = error?.message || Game.tr("marks.loadError", null, "Unable to load marks.");
      }
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  renderInGameMarks() {
    const state = this._marksState || { passed: [], lastFailed: null, sources: [], activeSourceId: "" };
    const activeSourceId = state.activeSourceId || this.api?.game || localStorage.getItem(SOURCE_STORAGE_KEY) || state.sources?.[0]?.id || "";
    const filtered = filterMarksBySource(state.passed, activeSourceId, state.sources);
    const totalMarks = filtered.reduce((sum, item) => sum + (Number(item?.mark) || 0), 0);
    const summaryEl = document.getElementById("marks-summary");
    if (summaryEl) {
      summaryEl.textContent = Game.tr(
        "marks.summaryLine",
        { count: filtered.length, marks: totalMarks },
        `${filtered.length} passed · ${totalMarks} total marks`,
      );
    }

    const failCard = document.getElementById("marks-last-failed");
    const failText = document.getElementById("marks-last-failed-text");
    const failLog = document.getElementById("marks-last-failed-log");
    if (failCard) {
      const rawFailed = state.lastFailed;
      const lfMatchesPack = rawFailed && (
        !activeSourceId ||
        !String(rawFailed.test || "").startsWith("stateful:") ||
        String(rawFailed.test || "").startsWith(`stateful:${activeSourceId}:`)
      );
      const lf = lfMatchesPack ? resolveActiveLastFailed(rawFailed, state.passed) : null;
      failCard.hidden = !lf;
      if (lf) {
        if (failText) {
          const label = formatTaskLabel(lf.test) || lf.test || "Unknown task";
          const labelWithTime = `${label}${lf.time ? ` (${lf.time})` : ""}`;
          failText.textContent = Game.tr(
            "marks.lastFailedCheck",
            { label: labelWithTime },
            `Last failed check: ${labelWithTime}`,
          );
        }
        const safeUrl = _accountSafeHttpUrl(lf.logUrl);
        if (failLog) {
          failLog.hidden = !safeUrl;
          if (safeUrl) failLog.href = safeUrl;
        }
      }
    }

    const emptyEl = document.getElementById("marks-empty");
    const wrapEl = document.getElementById("marks-table-wrap");
    const tbody = document.getElementById("marks-passed-body");
    if (emptyEl) emptyEl.hidden = filtered.length > 0;
    if (wrapEl) wrapEl.hidden = filtered.length === 0;
    if (tbody) {
      tbody.replaceChildren?.();
      for (const item of filtered) {
        const rawName = String(item?.test || "");
        const parts = rawName.split(":");
        const displayTask = (parts[0] === "stateful" && parts.length >= 3 ? parts.slice(2).join(":") : rawName)
          .replace(/_/g, " ");

        const tr = document.createElement("tr");
        const tdTask = document.createElement("th");
        tdTask.scope = "row";
        tdTask.textContent = displayTask;
        const tdMark = document.createElement("td");
        tdMark.setAttribute?.("data-label", "Marks");
        const earned = Number(item?.mark ?? 0);
        const fullMarks = Number(item?.full_marks ?? item?.fullMarks ?? 0);
        const hintUsed = Boolean(item?.hint_used ?? item?.hintUsed);
        if (hintUsed) {
          const denom = fullMarks > 0 ? fullMarks : earned * 2;
          tdMark.textContent = `${earned} / ${denom} `;
          const badge = document.createElement("span");
          badge.className = "marks-guide-badge";
          badge.textContent = Game.tr("marks.guideBadge", null, "Guide (-50%)");
          tdMark.appendChild(badge);
        } else if (fullMarks > 0 && fullMarks !== earned) {
          tdMark.textContent = `${earned} / ${fullMarks}`;
        } else {
          tdMark.textContent = String(earned);
        }
        const tdTime = document.createElement("td");
        tdTime.setAttribute?.("data-label", "Time");
        tdTime.textContent = String(item?.time || "");
        const tdLog = document.createElement("td");
        tdLog.setAttribute?.("data-label", "Report");
        const safeUrl = _accountSafeHttpUrl(item?.logUrl);
        if (safeUrl) {
          const a = document.createElement("a");
          a.href = safeUrl;
          a.className = "report-link-btn";
          a.textContent = Game.tr("marks.viewReport", null, "View Report");
          a.onclick = event => {
            event?.preventDefault?.();
            this.openReportDialog?.(safeUrl, `${displayTask} — Report`);
          };
          tdLog.appendChild(a);
        } else {
          tdLog.textContent = "-";
        }
        tr.append(tdTask, tdMark, tdTime, tdLog);
        tbody.appendChild(tr);
      }
    }
  }

  confirmPlayerAction({
    eyebrow = "CONFIRM ACTION",
    title = "Are you sure?",
    message = "",
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    requireWord = "",
  } = {}) {
    const dialog = typeof document !== "undefined" ? document.getElementById("confirm-dialog") : null;
    if (!dialog || typeof dialog.showModal !== "function") {
      const ok = typeof window !== "undefined" && typeof window.confirm === "function"
        ? window.confirm(message || title)
        : true;
      return Promise.resolve(ok);
    }
    if (this._activeConfirmFinish || dialog.open) {
      return Promise.resolve(false);
    }
    const eyebrowEl = document.getElementById("confirm-dialog-eyebrow");
    const titleEl = document.getElementById("confirm-dialog-title");
    const msgEl = document.getElementById("confirm-dialog-message");
    const guardEl = document.getElementById("confirm-dialog-guard");
    const labelEl = document.getElementById("confirm-dialog-input-label");
    const inputEl = document.getElementById("confirm-dialog-input");
    const okBtn = document.getElementById("confirm-dialog-ok");
    const cancelBtn = document.getElementById("confirm-dialog-cancel");

    if (eyebrowEl) eyebrowEl.textContent = eyebrow;
    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (cancelBtn) cancelBtn.textContent = cancelLabel;
    if (okBtn) okBtn.textContent = confirmLabel;

    const required = String(requireWord || "").trim().toUpperCase();
    const updateOkEnabled = () => {
      if (!okBtn) return;
      if (!required) {
        okBtn.disabled = false;
        return;
      }
      const typed = String(inputEl?.value || "").trim().toUpperCase();
      okBtn.disabled = typed !== required;
    };

    if (guardEl) guardEl.hidden = !required;
    if (labelEl && required) labelEl.textContent = `Type ${required} to confirm`;
    if (inputEl) {
      inputEl.value = "";
      inputEl.placeholder = required ? `Type ${required}` : "";
    }
    updateOkEnabled();

    return new Promise(resolve => {
      let settled = false;
      const suspendedDialogs = [...(document.querySelectorAll?.("dialog[open]") || [])]
        .filter(d => d !== dialog && d.id !== "report-dialog");
      const restoreSuspended = () => {
        for (const prev of suspendedDialogs) {
          if (prev && !prev.open) {
            try { prev.showModal?.(); } catch {}
          }
        }
      };
      const cleanup = () => {
        okBtn?.removeEventListener?.("click", onConfirm);
        cancelBtn?.removeEventListener?.("click", onCancel);
        inputEl?.removeEventListener?.("input", updateOkEnabled);
        dialog.removeEventListener?.("close", onClose);
      };
      const finish = result => {
        if (settled) return;
        settled = true;
        if (this._activeConfirmFinish === finish) this._activeConfirmFinish = null;
        cleanup();
        if (dialog.open) dialog.close?.();
        restoreSuspended();
        if (!document.querySelector?.("dialog[open]")) this.renderer?.domElement?.focus?.();
        resolve(result);
      };
      this._activeConfirmFinish = finish;
      const onConfirm = () => {
        updateOkEnabled();
        if (okBtn?.disabled) return;
        this.sound?.play?.("uiClick");
        finish(true);
      };
      const onCancel = () => {
        this.sound?.play?.("uiClick");
        finish(false);
      };
      const onClose = () => finish(false);

      okBtn?.addEventListener?.("click", onConfirm);
      cancelBtn?.addEventListener?.("click", onCancel);
      if (required && inputEl) inputEl.addEventListener?.("input", updateOkEnabled);
      dialog.addEventListener?.("close", onClose);

      for (const prev of suspendedDialogs) {
        try { prev.close?.(); } catch {}
      }
      if (!dialog.open) {
        try {
          dialog.showModal();
          this.sound?.play?.("dialogOpen");
        } catch {
          const fallbackOk = typeof window !== "undefined" && typeof window.confirm === "function"
            ? window.confirm(message || title)
            : false;
          finish(Boolean(fallbackOk));
          return;
        }
      }
      if (required && inputEl) inputEl.focus?.();
      else cancelBtn?.focus?.();
    });
  }

  async resetInGameMarks() {
    const idToken = await this.getFreshIdToken();
    if (!idToken) return;
    const confirmed = await this.confirmPlayerAction({
      eyebrow: "DANGER ZONE",
      title: "Permanently reset all AWS marks?",
      message: "This will erase all passed missions, failed-test logs, and guide cooldowns for this account. Your sign-in and AWS credentials will be kept.",
      confirmLabel: "Yes, Reset All Marks",
      cancelLabel: "Cancel",
      requireWord: "RESET",
    });
    if (!confirmed) {
      return;
    }
    const statusEl = document.getElementById("marks-status");
    const resetBtn = document.getElementById("marks-reset");
    if (resetBtn) resetBtn.disabled = true;
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = Game.tr("marks.resetting", null, "Resetting marks...");
    }
    try {
      await resetStudentMarks({ baseUrl: this.api?.baseUrl || baseUrl, idToken });
      this._marksState = { passed: [], lastFailed: null, sources: this._marksState?.sources || [] };
      this.activeGuideInfo = null;
      this._packAllCompleted = false;
      this._packSummary = null;
      this.guideRotation?.clear?.();
      this.refreshGuideMarkers?.();
      this.renderInGameMarks();
      await this.syncProgress?.();
      this.showQuest?.();
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = Game.tr("marks.resetDone", null, "Your marks and failed-test history have been reset.");
      }
      this.status?.("Your marks were reset. Press G near a guide to start again.");
    } catch (error) {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = error?.message || Game.tr("marks.resetFailed", null, "Reset failed.");
      }
    } finally {
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  _safeHttpUrl(raw) {
    if (typeof raw !== "string" || !raw.trim()) return "";
    try {
      const parsed = new URL(raw);
      return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : "";
    } catch {
      return "";
    }
  }

  setTaskGuideTab(tab = "challenge") {
    const quest = this.api?.quest;
    if (!quest) return;
    const canDetailed = Boolean(
      quest.hasDetailedInstruction && quest.detailedInstructionUnlocked && quest.detailedInstructionText,
    );
    const activeTab = canDetailed && tab === "detailed" ? "detailed" : "challenge";
    this._taskGuideTab = activeTab;
    this._taskGuideTaskId = quest.name;
    const tabChallenge = document.getElementById("task-tab-challenge");
    const tabDetailed = document.getElementById("task-tab-detailed");
    tabChallenge?.setAttribute?.("aria-selected", activeTab === "challenge" ? "true" : "false");
    tabDetailed?.setAttribute?.("aria-selected", activeTab === "detailed" ? "true" : "false");
    const content = document.getElementById("task-instructions");
    if (content) {
      const nextText = activeTab === "detailed"
        ? quest.detailedInstructionText
        : (quest.challengeText || quest.instruction || "");
      if (content.dataset.rawText !== nextText) {
        content.dataset.rawText = nextText;
        content.innerHTML = renderMarkdown(nextText);
        content.classList.add("is-markdown");
        content.scrollTop = 0;
      }
    }
  }

  updateTaskMarksBar(kind, quest = null) {
    const bar = document.getElementById("task-marks-bar");
    if (!bar) return;
    const badge = document.getElementById("task-marks-badge");
    const tabs = document.getElementById("task-guide-tabs");
    const unlockBtn = document.getElementById("unlock-guide-btn");
    const tabChallenge = document.getElementById("task-tab-challenge");
    const tabDetailed = document.getElementById("task-tab-detailed");
    const fullMarks = Number(quest?.fullMarks) || 0;
    const hasDetailed = Boolean(quest?.hasDetailedInstruction);
    const unlocked = Boolean(hasDetailed && quest?.detailedInstructionUnlocked);
    const maxMarks = Number(quest?.currentMaxMarks) || (
      unlocked && fullMarks > 0 ? Math.max(1, Math.floor(fullMarks / 2)) : fullMarks
    );
    const showBar = kind === "task" && Boolean(quest) && (hasDetailed || fullMarks > 0);
    bar.hidden = !showBar;
    if (!showBar) return;

    if (badge) {
      if (hasDetailed && unlocked) {
        badge.textContent = fullMarks > 0
          ? Game.tr("task.badgeUnlockedPts", { max: maxMarks, full: fullMarks }, `Detailed Guide Unlocked · 50% Max Marks (${maxMarks} / ${fullMarks} pts)`)
          : Game.tr("task.badgeUnlocked", null, "Detailed Guide Unlocked · 50% Max Marks");
      } else if (hasDetailed) {
        badge.textContent = fullMarks > 0
          ? Game.tr("task.badgeChallengePts", { full: fullMarks }, `Challenge Mode · 100% Marks (${fullMarks} pts)`)
          : Game.tr("task.badgeChallenge", null, "Challenge Mode · 100% Marks");
      } else {
        badge.textContent = Game.tr("task.badgeFullPts", { full: fullMarks }, `Full Marks (${fullMarks} pts)`);
      }
      badge.classList?.toggle?.("is-guide-unlocked", unlocked);
      badge.classList?.toggle?.("is-challenge", !unlocked);
    }

    const canUnlock = hasDetailed && !unlocked && Boolean(this.api?.activeWsUrl);
    if (unlockBtn) {
      unlockBtn.hidden = !canUnlock;
      unlockBtn.disabled = false;
      unlockBtn.textContent = Game.tr("task.unlockGuide", null, "Unlock Detailed Guide (-50% Marks)");
    }

    const showTabs = hasDetailed && unlocked && Boolean(quest?.detailedInstructionText);
    if (tabs) tabs.hidden = !showTabs;
    if (showTabs) {
      const activeTab = this._taskGuideTab === "detailed" ? "detailed" : "challenge";
      tabChallenge?.setAttribute?.("aria-selected", activeTab === "challenge" ? "true" : "false");
      tabDetailed?.setAttribute?.("aria-selected", activeTab === "detailed" ? "true" : "false");
    }
  }

  async unlockDetailedGuide() {
    if (this._unlockingGuide) return;
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    const quest = this.api?.quest;
    if (!quest || !quest.hasDetailedInstruction || quest.detailedInstructionUnlocked) return;
    const keyBefore = this.getAuthIdentity();
    const resetBefore = typeof localStorage !== "undefined" ? localStorage.getItem(MARKS_RESET_KEY) : null;
    const fullMarks = Number(quest.fullMarks) || 20;
    const halfMarks = Math.max(1, Math.floor(fullMarks / 2));
    this._unlockingGuide = true;
    const unlockBtn = typeof document !== "undefined" ? document.getElementById("unlock-guide-btn") : null;
    try {
      const confirmed = await this.confirmPlayerAction({
        eyebrow: Game.tr("task.unlockConfirmEyebrow", null, "UNLOCK DETAILED GUIDE"),
        title: Game.tr("task.unlockConfirmTitle", null, "Unlock Detailed Guide (-50% Marks)?"),
        message: Game.tr(
          "task.unlockConfirmMsg",
          { full: fullMarks, half: halfMarks },
          `Unlocking the step-by-step Detailed Guide lowers this task's maximum marks from ${fullMarks} pts to ${halfMarks} pts (50%). This 50% mark reduction persists for this task even if you click Reset task or Skip task. You still earn full in-game RPG combat rewards (+20 MP, +20 Max HP, +5 Power, +100 XP).`,
        ),
        confirmLabel: Game.tr("task.unlockConfirmOk", null, "Unlock Guide (-50% Marks)"),
        cancelLabel: Game.tr("task.unlockConfirmCancel", null, "Stay in Challenge Mode (100%)"),
      });
      if (!confirmed) return;

      const busyAfter = this._activeAwsOperation?.()
        || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
      if (busyAfter) {
        this._notifyBusyOperation?.(busyAfter);
        return;
      }
      if (this.api?.quest?.name !== quest.name) return;

      if (unlockBtn) {
        unlockBtn.disabled = true;
        unlockBtn.textContent = Game.tr("task.unlocking", null, "Unlocking...");
      }
      await this.api.unlockDetailedInstruction(quest.name);
      const keyAfter = this.getAuthIdentity();
      const resetAfter = typeof localStorage !== "undefined" ? localStorage.getItem(MARKS_RESET_KEY) : null;
      if (keyAfter !== keyBefore || resetAfter !== resetBefore || this.api?.quest?.name !== quest.name) {
        return;
      }
      this._taskGuideTaskId = quest.name;
      this._taskGuideTab = "detailed";
      this.sound?.play?.("uiClick");
      this.showQuest?.();
      const taskDialog = typeof document !== "undefined" ? document.getElementById("task-dialog") : null;
      if (!taskDialog || taskDialog.open) {
        this.showInstructions({ preferredTab: "detailed" });
      }
      this.status?.(Game.tr("task.unlockedStatus", { half: halfMarks, full: fullMarks }, `Detailed guide unlocked (${halfMarks} / ${fullMarks} max marks). Full RPG rewards still apply.`));
    } catch (error) {
      if (unlockBtn) {
        unlockBtn.disabled = false;
        unlockBtn.textContent = Game.tr("task.unlockGuide", null, "Unlock Detailed Guide (-50% Marks)");
      }
      this.status?.(error?.message || "Could not unlock detailed guide. Please try again.");
    } finally {
      this._unlockingGuide = false;
    }
  }

  showInstructions(options = {}) {
    this.guard.release();
    const quest = this.api.quest;
    if (!quest) return;
    if (this._taskGuideTaskId !== quest.name) {
      this._taskGuideTaskId = quest.name;
      this._taskGuideTab = "challenge";
    }
    if (options.preferredTab === "detailed" || options.preferredTab === "challenge") {
      this._taskGuideTab = options.preferredTab;
    }
    const canDetailed = Boolean(
      quest.hasDetailedInstruction && quest.detailedInstructionUnlocked && quest.detailedInstructionText,
    );
    if (!canDetailed) this._taskGuideTab = "challenge";
    const activeText = canDetailed && this._taskGuideTab === "detailed"
      ? quest.detailedInstructionText
      : (quest.challengeText || quest.instruction);
    const logUrl = options.logUrl ?? quest.lastLogUrl ?? "";
    const checkMessage = options.checkMessage ?? quest.lastCheckMessage ?? "";
    const checkFailed = Boolean(options.checkFailed || logUrl || checkMessage);
    const displayTitle = quest.title || quest.name.split(".").pop().replace(/_/g, " ");
    this.showReader(displayTitle, activeText, "task", {
      checkFailed,
      checkMessage,
      logUrl,
    });
  }

  showConversation(message = this.conversation) {
    this.guard.release();
    if (!message) return;
    this.conversation = message;
    document.getElementById("conversation-button").hidden = false;
    this.showReader("Conversation with your guide", message, "conversation");
  }

  showReader(title, text, kind, options = {}) {
    this.dodge.remaining = 0;
    const dialog = document.getElementById("task-dialog");
    const content = document.getElementById("task-instructions");
    if (content.dataset.rawText !== text || dialog.dataset.kind !== kind) {
      content.dataset.rawText = text;
      if (kind === "task") {
        content.innerHTML = renderMarkdown(text);
        content.classList.add("is-markdown");
      } else {
        content.textContent = text;
        content.classList.remove("is-markdown");
      }
      content.scrollTop = 0;
    }
    dialog.dataset.kind = kind;
    const isPass = kind === "pass";
    const safeLogUrl = (kind === "task" || isPass) ? this._safeHttpUrl(options.logUrl) : "";
    const showCheckBanner = isPass || (kind === "task" && Boolean(options.checkFailed || options.checkMessage || safeLogUrl));
    const checkBanner = document.getElementById("task-check-banner");
    const checkMessageEl = document.getElementById("task-check-message");
    const checkLogLink = document.getElementById("task-check-log");
    if (checkBanner) {
      checkBanner.hidden = !showCheckBanner;
      checkBanner.classList?.toggle?.("is-pass", isPass);
    }
    if (checkMessageEl) {
      checkMessageEl.textContent = showCheckBanner
        ? (options.checkMessage || (isPass
          ? "Validation passed! Your AWS marks are saved."
          : "Validation failed. Review the unit test error log, fix your AWS resources, and defeat another monster to retry."))
        : "";
    }
    if (checkLogLink) {
      checkLogLink.hidden = !safeLogUrl;
      checkLogLink.textContent = isPass
        ? Game.tr("banner.viewTestReport", null, "View Test Report")
        : Game.tr("banner.viewReport", null, "View Report");
      if (safeLogUrl) checkLogLink.href = safeLogUrl;
    }
    const marksLink = document.getElementById("task-marks-link");
    if (marksLink) marksLink.hidden = !isPass;
    document.getElementById("reader-kind").textContent =
      options.eyebrow
        ? options.eyebrow
        : isPass
          ? "MISSION PASSED · MARKS SAVED"
          : kind === "task"
            ? (showCheckBanner ? "CHECK FAILED · REVIEW TASK & TEST LOG" : "AWS TASK INSTRUCTIONS")
            : kind === "setup-error"
              ? "TASK SETUP FAILED"
              : "NPC CONVERSATION";
    document.getElementById("task-title").textContent = title;
    this.updateTaskMarksBar?.(kind, kind === "task" ? this.api?.quest : null);
    const waitSummaryEl = document.getElementById("task-wait-summary");
    if (waitSummaryEl) {
      const waitSummary = kind === "task" ? (this.formatQuestWaitSummary?.(this.api?.quest) || "") : "";
      waitSummaryEl.textContent = waitSummary;
      waitSummaryEl.hidden = !waitSummary;
    }
    document.getElementById("task-help").hidden = kind !== "task";
    const showStatefulControls = (kind === "task" || kind === "setup-error") && Boolean(this.api?.activeWsUrl);
    const resetBtn = document.getElementById("reset-task");
    const skipBtn = document.getElementById("skip-task");
    if (resetBtn) resetBtn.hidden = !showStatefulControls;
    if (skipBtn) skipBtn.hidden = !showStatefulControls;
    if (this.dodge) this.dodge.remaining = 0;
    this.guard?.release?.();
    if (this.player) {
      const keys = this.player.GetComponent("BasicCharacterControllerInput")._keys;
      Object.keys(keys).forEach(key => { keys[key] = false; });
      const controller = this.player.GetComponent?.("BasicCharacterController");
      if (controller?._stateMachine?._currentState?.Name === "attack") {
        controller._attackElapsed = 0;
        controller._stateMachine.SetState("idle");
      }
    }
    if (!dialog.open) dialog.showModal();
  }

  nearbyGuide() {
    if (!this.player) return null;
    const pPos = this.player._position;
    const py = Number(pPos?.y) || 0;
    const guides = this.manager.Filter(e => e.GetComponent("QuestComponent"))
      .filter(e => Math.abs((Number(e._position?.y) || 0) - py) < 5)
      .sort((a, b) =>
        Math.hypot(a._position.x - pPos.x, a._position.z - pPos.z) -
        Math.hypot(b._position.x - pPos.x, b._position.z - pPos.z));
    const guide = guides[0];
    return guide && Math.hypot(guide._position.x - pPos.x, guide._position.z - pPos.z) < 12 ? guide : null;
  }

  nearbyAwsLandmark(range = 7.5) {
    if (!this.player || !this.map) return null;
    const pos = this.player._position;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
    const q = this.player._rotation;
    let fx = 0, fz = 0, hasForward = false;
    if (q && [q.x, q.y, q.z, q.w].every(Number.isFinite)) {
      const rawX = 2 * (q.x * q.z + q.w * q.y);
      const rawZ = 1 - 2 * (q.x * q.x + q.y * q.y);
      const len = Math.hypot(rawX, rawZ);
      if (len > 1e-6) {
        fx = rawX / len;
        fz = rawZ / len;
        hasForward = true;
      }
    }
    const isFacing = (tx, tz, dist) => {
      if (!hasForward || dist <= 2.5) return true;
      return ((tx - pos.x) * fx + (tz - pos.z) * fz) / dist >= 0.45;
    };
    const landmarks = AWS_LANDMARKS[this.map.id] || [];
    let closest = null, bestDist = range;
    for (const lm of landmarks) {
      const d = Math.hypot(lm.x - pos.x, lm.z - pos.z);
      if (d <= bestDist && isFacing(lm.x, lm.z, d)) { bestDist = d; closest = lm; }
    }
    if (this.map.id === "village") {
      for (let i = 0; i < BUILDINGS.length; i++) {
        const b = BUILDINGS[i];
        const rot = Number(b.rotation) || 0;
        const sin = Math.sin(rot), cos = Math.cos(rot);
        const px = b.x + (0.2 * cos + 1.1 * sin) * 8;
        const pz = b.z + (-0.2 * sin + 1.1 * cos) * 8;
        if ((pos.x - px) * sin + (pos.z - pz) * cos < -0.5) continue;
        const d = Math.hypot(px - pos.x, pz - pos.z);
        if (d <= bestDist && isFacing(px, pz, d)) {
          bestDist = d;
          const service = BUILDING_SERVICES[i];
          closest = { service, x: px, z: pz, label: AWS_SERVICES[service]?.label };
        }
      }
    }
    return closest;
  }

  syncVisitedNpcsFromServer(visitedNpcs, visitedNpcCooldowns = null) {
    if (!Array.isArray(visitedNpcs) || !this.guideRotation?.syncFromServer) return;
    this.guideRotation.syncFromServer(visitedNpcs, visitedNpcCooldowns);
    this.refreshGuideMarkers?.();
    this.showQuest?.();
  }

  async syncServerGuideStatus() {
    if (!this.api?.fetchStatus || !this.getAuthToken()) return;
    try {
      const status = await this.api.fetchStatus();
      this._packAllCompleted = Boolean(status?.allCompleted);
      this._packSummary = status
        ? {
            completedCount: Number(status.completedCount) || 0,
            totalTasks: Number(status.totalTasks) || 0,
            totalScore: Number(status.totalScore) || 0,
          }
        : null;
      this._nextTaskEstimates = status?.taskId
        ? {
            taskId: status.taskId,
            setupSecondsEstimate: Number(status.setupSecondsEstimate) || 0,
            checkSecondsEstimate: Number(status.checkSecondsEstimate) || 0,
            checkFailSecondsEstimate: Number(status.checkFailSecondsEstimate) || 0,
            cleanupSecondsEstimate: Number(status.cleanupSecondsEstimate) || 0,
          }
        : null;
      if (status && Array.isArray(status.visitedNpcs)) {
        this.syncVisitedNpcsFromServer(status.visitedNpcs, status.visitedNpcCooldowns);
      } else {
        this.showQuest?.(this._packAllCompleted);
      }
      if (status?.npc && typeof status.npc === "string" && status.npc.includes(":")) {
        const [mapId, ...rest] = status.npc.split(":");
        const name = rest.join(":");
        if (mapId && name) this.activeGuideInfo = { mapId, name };
      }
      const openTaskDialog = typeof document !== "undefined" ? document.getElementById("task-dialog") : null;
      if (openTaskDialog?.open && openTaskDialog.dataset?.kind === "task" && this.api?.quest) {
        this.updateTaskMarksBar?.("task", this.api.quest);
        this.setTaskGuideTab?.(this._taskGuideTab || "challenge");
      }
    } catch {}
  }

  _activePackDisplayName() {
    const srcId = this.api?.game || "sample";
    const opts = this.api?.graderOptions?.backends?.find?.(b => b.id === "python")?.sources;
    const match = Array.isArray(opts) ? opts.find(s => s.id === srcId) : null;
    if (match?.label) return match.label;
    return srcId === "sample" ? "AWS Sample Pack" : srcId;
  }

  celebrateAllTasksComplete({
    completedCount = this._packSummary?.completedCount || 0,
    totalTasks = this._packSummary?.totalTasks || 0,
    totalScore = this._packSummary?.totalScore || 0,
    rewardSummary = "",
    logUrl = "",
    message = "",
  } = {}) {
    this._packAllCompleted = true;
    const tasksCompleted = Number(completedCount) || Number(totalTasks) || 0;
    const packTotal = Number(totalTasks) || tasksCompleted;
    const score = Number(totalScore) || 0;
    this._packSummary = { completedCount: tasksCompleted, totalTasks: packTotal, totalScore: score };
    this.showQuest?.(true);
    const packLabel = this._activePackDisplayName();
    const statsParts = [];
    if (packTotal > 0) statsParts.push(`${tasksCompleted} / ${packTotal} tasks completed`);
    if (score > 0) statsParts.push(`${score} total marks`);
    const summaryStats = statsParts.join(" · ");
    const shortStatus = summaryStats
      ? `🎉 ${packLabel} mastered (${summaryStats})! Open My Marks or switch Lab Packs in Account & Keys.`
      : `🎉 You have completed all tasks in ${packLabel}! Open My Marks to review your scores.`;
    this.status?.(shortStatus);
    this.sound?.play?.("missionPass");
    if (this.player?._position) {
      const spawner = this.manager?.Get?.("level-up-spawner")?.GetComponent?.("LevelUpComponentSpawner");
      spawner?.Spawn?.(this.player._position);
      if (this.feedback?.show) {
        const floatPos = this.player._position.clone().add(new THREE.Vector3(0, 10, 0));
        this.feedback.show(floatPos, "LAB PACK MASTERED! 🏆", "#ffd381");
      }
    }
    this.setQuestCardState?.("complete");
    this.setTabTitle?.("🏆 PACK COMPLETE! | AWS Warrior - V2");
    this.showMissionBanner?.(
      "pass",
      "PACK COMPLETE 🏆",
      `${packLabel} Complete!`,
      summaryStats || "Every AWS mission in this lab pack is finished. View My Marks or pick another Lab Pack.",
      0,
      { linkHref: "./marks.html", linkLabel: "View My Marks", openMarksInGame: true },
    );
    const body = [
      message || `Congratulations! You have conquered every AWS mission in ${packLabel}.`,
      summaryStats ? `Pack Progress: ${packLabel} · ${summaryStats}` : `Lab Pack: ${packLabel}`,
      rewardSummary,
      "What's next?\n• Open My Marks to review all passed missions, scores, and S3 pytest reports.\n• Open Account & Keys to switch to another Lab Pack.\n• Challenge Super Monsters, search the three hidden caches, or unleash 5-Art Cloud Ultimates.\n• Use Reset Marks inside My Marks if you want to replay from Task 1.",
    ].filter(Boolean).join("\n\n");
    const safeUrl = this._safeHttpUrl?.(logUrl) || "";
    this.showReader?.("Lab Pack Mastered!", body, "pass", {
      eyebrow: "ALL MISSIONS COMPLETE 🏆",
      checkMessage: summaryStats ? `${packLabel}: ${summaryStats}` : `All tasks completed in ${packLabel}!`,
      logUrl: safeUrl,
    });
  }

  _npcDialogContext(guideInfo) {
    const mapId = guideInfo?.mapId || this.map?.id || "village";
    const visited = Boolean(guideInfo && this.guideRotation?.isVisited?.(mapId, guideInfo.name));
    const hasKey = Boolean(this.getAuthToken());
    const quest = this.api?.quest || null;
    const health = this.player?.GetComponent?.("HealthComponent");
    const hpRatio = health && health._maxHealth > 0 ? health._health / health._maxHealth : 1;
    const mp = this.voiceWallet?.wallet?.balance ?? 0;
    const awsInfo = this._awsAccountStatus || null;
    const remSec = awsInfo ? this.getRemainingAwsSessionSeconds?.(awsInfo) : null;
    const next = this.guideRotation?.suggestNext?.({
      currentMapId: mapId,
      excludeKey: guideInfo ? guideKey(mapId, guideInfo.name) : "",
    });
    const routeHint = next ? this.guideRotation.describeRouteHint(next, mapId) : "";
    return {
      mapId,
      visited,
      hasKey,
      hasQuest: Boolean(quest),
      questName: quest?.name || "",
      questTitle: quest?.title || "",
      lastFailed: Boolean(quest?.lastLogUrl || quest?.lastCheckMessage),
      hpRatio,
      mp,
      awsStatus: awsInfo?.status || "",
      awsRemainingSeconds: remSec,
      passedCount: Array.isArray(this.progress?.data?.passed) ? this.progress.data.passed.length : 0,
      routeHint,
      nextGuide: next,
    };
  }

  closeNpcDialogue(playSound = true) {
    const box = typeof document !== "undefined" ? document.getElementById("rpg-dialogue") : null;
    if (box && !box.hidden) {
      box.hidden = true;
      if (playSound) this.sound?.play?.("uiClick");
    }
    this._npcDialogGuide = null;
    if (typeof document !== "undefined" && document.activeElement?.closest?.("#rpg-dialogue")) {
      document.activeElement.blur?.();
    }
    this.renderer?.domElement?.focus?.({ preventScroll: true });
  }

  openNpcDialog(guide = null) {
    const box = typeof document !== "undefined" ? document.getElementById("rpg-dialogue") : null;
    const guideInfo = guide?.guideInfo || null;
    if (!box || !guideInfo) {
      return this.talk(guide);
    }
    this.npcBubbles?.clear?.();
    this._npcDialogGuide = guide;
    this.speakingGuide = guide;
    const mapId = guideInfo.mapId || this.map?.id || "village";
    const persona = getNpcPersona(mapId, guideInfo.name);
    const ctx = this._npcDialogContext(guideInfo);

    const nameEl = document.getElementById("rpg-dialogue-name");
    const roleEl = document.getElementById("rpg-dialogue-role");
    const pillEl = document.getElementById("rpg-dialogue-pill");
    const counterEl = document.getElementById("rpg-dialogue-counter");
    const speechEl = document.getElementById("rpg-dialogue-speech");
    const acceptBtn = document.getElementById("rpg-accept-mission");

    const visitedRemSec = ctx.visited
      ? (this.guideRotation?.remainingCooldownSeconds?.(mapId, guideInfo.name) || 0)
      : 0;
    const visitedRemMin = visitedRemSec > 0 ? Math.max(1, Math.ceil(visitedRemSec / 60)) : 0;

    box.classList?.toggle?.("is-visited", ctx.visited);
    if (nameEl) nameEl.textContent = persona.name;
    if (roleEl) roleEl.textContent = persona.title;
    if (pillEl) {
      if (ctx.visited && visitedRemMin > 0) {
        pillEl.textContent = `~${visitedRemMin}m`;
        pillEl.hidden = false;
      } else if (ctx.hasQuest) {
        pillEl.textContent = Game.tr("rpg.pillActive", null, "Active");
        pillEl.hidden = false;
      } else {
        pillEl.textContent = "";
        pillEl.hidden = true;
      }
    }
    if (counterEl) {
      counterEl.textContent = "";
      counterEl.hidden = true;
    }
    if (speechEl) {
      speechEl.textContent = this._packAllCompleted && !ctx.hasQuest
        ? `Hail, Cloudlands Champion! You have mastered every task in ${this._activePackDisplayName()}. Stay for tips, switch Lab Packs in Account & Keys, or inspect My Marks.`
        : buildContextGreeting(persona, {
            ...ctx,
            cooldownMinutes: visitedRemMin,
          });
      speechEl.scrollTop = 0;
    }
    if (acceptBtn) {
      if (ctx.hasQuest) {
        acceptBtn.hidden = false;
        acceptBtn.disabled = false;
        acceptBtn.textContent = Game.tr("rpg.missionDetails", null, "Mission Details");
      } else if (this._packAllCompleted) {
        acceptBtn.hidden = false;
        acceptBtn.disabled = false;
        acceptBtn.textContent = Game.tr("task.viewMarks", null, "View My Marks");
      } else if (!ctx.hasKey) {
        acceptBtn.hidden = false;
        acceptBtn.disabled = false;
        acceptBtn.textContent = Game.tr("common.signIn", null, "Sign In");
      } else if (ctx.visited) {
        acceptBtn.hidden = true;
      } else {
        acceptBtn.hidden = false;
        acceptBtn.disabled = false;
        acceptBtn.textContent = Game.tr("rpg.acceptMission", null, "Accept Mission");
      }
    }
    const wasHidden = box.hidden;
    box.hidden = false;
    const chatForm = document.getElementById("rpg-chat-form");
    if (chatForm) {
      chatForm.hidden = this.localAi?.getStatus?.().status !== "ready";
    }
    if (wasHidden) this.sound?.play?.("uiClick");
    if (this.localAi?.getStatus?.().status === "ready") {
      if (!this._npcChatHistory) this._npcChatHistory = new Map();
      const key = guideKey(mapId, guideInfo.name);
      const history = this._npcChatHistory.get(key) || [];
      const fallbackText = speechEl?.textContent || persona.greeting || "";
      if (speechEl) speechEl.textContent = "Thinking…";
      const pillEl2 = document.getElementById("rpg-dialogue-pill");
      if (pillEl2) {
        pillEl2.hidden = false;
        pillEl2.textContent = "Gemma 4";
      }
      const backgroundParts = [];
      if (persona.greeting) backgroundParts.push(persona.greeting);
      if (Array.isArray(persona.smallTalk) && persona.smallTalk.length) {
        backgroundParts.push(...persona.smallTalk.slice(0, 2));
      }
      const missionHint = (!ctx.visited && !this._packAllCompleted && this.getAuthToken?.())
        ? " Naturally mention you also have an AWS mission ready whenever they click Accept Mission."
        : "";
      const playerInfo = {
        name: this.displayName || this.characterProfile?.name || "",
        hero: this.hero || "warrior",
        hp: this.player?._health,
        maxHp: this.player?._maxHealth,
        mp: this.magicWallet?.balance,
        xp: this.xp,
        signedIn: Boolean(this.getAuthToken?.()),
      };
      this.localAi.replyAsNpc({
        npcName: persona.name || guideInfo.name,
        npcTitle: persona.title || persona.role || "AWS guide",
        npcRegion: persona.region || "",
        npcBackground: backgroundParts.join(" "),
        mapName: this.map?.name || mapId,
        playerInfo,
        history,
        message: (history.length
          ? "Welcome the player back warmly in character, remembering your previous chat."
          : "Greet the player naturally in character using their name/hero and comment on this location.") + missionHint,
        fallbackReply: fallbackText,
      }).then(res => {
        const el = document.getElementById("rpg-dialogue-speech");
        if (!res?.text || res.source === "fallback") {
          if (el && el.textContent === "Thinking…") el.textContent = fallbackText;
          return;
        }
        const curInfo = this._npcDialogGuide?.guideInfo;
        if (!curInfo || guideKey(curInfo.mapId || this.map?.id || "village", curInfo.name) !== key) return;
        const curHist = this._npcChatHistory.get(key) || [];
        this._npcChatHistory.set(key, [...curHist, { role: "npc", text: res.text }].slice(-6));
        if (el) el.textContent = res.text;
      }).catch(() => {
        const el = document.getElementById("rpg-dialogue-speech");
        if (el && el.textContent === "Thinking…") el.textContent = fallbackText;
      });
    }
    return true;
  }

  cycleNpcSmallTalk() {
    const guideInfo = this._npcDialogGuide?.guideInfo;
    if (!guideInfo) return;
    const mapId = guideInfo.mapId || this.map?.id || "village";
    const key = guideKey(mapId, guideInfo.name);
    const nextIdx = this._npcTalkIndexes?.get?.(key) ?? 0;
    const persona = getNpcPersona(mapId, guideInfo.name);
    const line = pickSmallTalkLine(mapId, guideInfo.name, nextIdx);
    const total = persona.smallTalk?.length || 1;
    this._npcTalkIndexes?.set?.(key, nextIdx + 1);
    const speechEl = document.getElementById("rpg-dialogue-speech");
    const counterEl = document.getElementById("rpg-dialogue-counter");
    if (this.localAi?.getStatus?.().status === "ready") {
      if (speechEl) speechEl.textContent = "Thinking…";
      const pillEl2 = document.getElementById("rpg-dialogue-pill");
      if (pillEl2) {
        pillEl2.hidden = false;
        pillEl2.textContent = "Gemma 4";
      }
      if (!this._npcChatHistory) this._npcChatHistory = new Map();
      const history = this._npcChatHistory.get(key) || [];
      const reqKey = key;
      const reqIdx = nextIdx;
      const backgroundParts = [];
      if (persona.greeting) backgroundParts.push(persona.greeting);
      if (Array.isArray(persona.smallTalk) && persona.smallTalk.length) {
        backgroundParts.push(...persona.smallTalk.slice(0, 2));
      }
      const playerInfo = {
        name: this.displayName || this.characterProfile?.name || "",
        hero: this.hero || "warrior",
        hp: this.player?._health,
        maxHp: this.player?._maxHealth,
        mp: this.magicWallet?.balance,
        xp: this.xp,
        signedIn: Boolean(this.getAuthToken?.()),
      };
      this.localAi.replyAsNpc({
        npcName: persona.name || guideInfo.name,
        npcTitle: persona.title || persona.role || "AWS guide",
        npcRegion: persona.region || "",
        npcBackground: backgroundParts.join(" "),
        mapName: this.map?.name || mapId,
        playerInfo,
        history,
        message: history.length
          ? "Continue our conversation naturally with a fresh tip, reaction to the player, or comment about this place."
          : "Greet the player warmly in character and share a concise tip about this area or AWS.",
        fallbackReply: line,
      }).then(res => {
        const el = document.getElementById("rpg-dialogue-speech");
        if (!res?.text || res.source === "fallback") {
          if (el && el.textContent === "Thinking…") el.textContent = line;
          return;
        }
        const nextHistory = [...(this._npcChatHistory.get(reqKey) || []), { role: "npc", text: res.text }].slice(-6);
        this._npcChatHistory.set(reqKey, nextHistory);
        const curInfo = this._npcDialogGuide?.guideInfo;
        if (!curInfo) return;
        if (guideKey(curInfo.mapId || this.map?.id || "village", curInfo.name) !== reqKey) return;
        if ((this._npcTalkIndexes?.get?.(reqKey) ?? 0) !== reqIdx + 1) return;
        if (el) el.textContent = res.text;
      }).catch(() => {
        const el = document.getElementById("rpg-dialogue-speech");
        if (el && el.textContent === "Thinking…") el.textContent = line;
      });
    } else if (speechEl) {
      speechEl.textContent = line;
    }
    if (counterEl) {
      counterEl.textContent = `${(nextIdx % total) + 1}/${total}`;
      counterEl.hidden = false;
    }
    this.sound?.play?.("uiClick");
  }

  sendNpcChatMessage(rawText) {
    const text = String(rawText || "").trim().slice(0, 200);
    const guideInfo = this._npcDialogGuide?.guideInfo;
    if (!text || !guideInfo) return;
    const mapId = guideInfo.mapId || this.map?.id || "village";
    const key = guideKey(mapId, guideInfo.name);
    const persona = getNpcPersona(mapId, guideInfo.name);
    if (!this._npcChatHistory) this._npcChatHistory = new Map();
    const prevHistory = this._npcChatHistory.get(key) || [];
    const nextHistory = [...prevHistory, { role: "player", text }].slice(-6);
    this._npcChatHistory.set(key, nextHistory);
    const speechEl = document.getElementById("rpg-dialogue-speech");
    const fallbackLine = pickSmallTalkLine(mapId, guideInfo.name, nextHistory.length);
    const reqKey = key;
    if (this.localAi?.getStatus?.().status === "ready") {
      if (speechEl) speechEl.textContent = "…";
      const backgroundParts = [];
      if (persona.greeting) backgroundParts.push(persona.greeting);
      if (Array.isArray(persona.smallTalk) && persona.smallTalk.length) {
        backgroundParts.push(...persona.smallTalk.slice(0, 2));
      }
      const playerInfo = {
        name: this.displayName || this.characterProfile?.name || "",
        hero: this.hero || "warrior",
        hp: this.player?._health,
        maxHp: this.player?._maxHealth,
        mp: this.magicWallet?.balance,
        xp: this.xp,
        signedIn: Boolean(this.getAuthToken?.()),
      };
      this.localAi.replyAsNpc({
        npcName: persona.name || guideInfo.name,
        npcTitle: persona.title || persona.role || "AWS guide",
        npcRegion: persona.region || "",
        npcBackground: backgroundParts.join(" "),
        mapName: this.map?.name || mapId,
        playerInfo,
        history: nextHistory,
        message: text,
        fallbackReply: fallbackLine,
      }).then(res => {
        const reply = res?.text || fallbackLine;
        const curHist = this._npcChatHistory.get(reqKey) || [];
        this._npcChatHistory.set(reqKey, [...curHist, { role: "npc", text: reply }].slice(-6));
        const curInfo = this._npcDialogGuide?.guideInfo;
        if (!curInfo || guideKey(curInfo.mapId || this.map?.id || "village", curInfo.name) !== reqKey) return;
        const el = document.getElementById("rpg-dialogue-speech");
        if (el) el.textContent = reply;
        const pill = document.getElementById("rpg-dialogue-pill");
        if (pill) {
          pill.hidden = false;
          pill.textContent = res?.source === "gemma4" ? "Gemma 4" : "Fallback";
        }
      }).catch(err => {
        console.warn?.("[NPC Chat] error:", err);
        if (speechEl) speechEl.textContent = fallbackLine;
      });
    } else {
      const reply = fallbackLine;
      this._npcChatHistory.set(reqKey, [...nextHistory, { role: "npc", text: reply }].slice(-6));
      if (speechEl) speechEl.textContent = reply;
      const pill = document.getElementById("rpg-dialogue-pill");
      if (pill) {
        pill.hidden = false;
        pill.textContent = "Fallback";
      }
    }
    this.sound?.play?.("uiClick");
  }

  _activeAwsOperation() {
    if (this.talking) return "setup";
    if (this._cleaningUp) return "cleanup";
    if (this.api?.grading || this._gradingActive) return "grading";
    return "";
  }

  updateBusyControls() {
    if (typeof document === "undefined") return;
    const taskBtn = document.querySelector?.('button[data-control-action="task"]')
      || document.querySelector?.('[data-control-action="task"]');
    if (!taskBtn) return;
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      const label = busyOp === "setup"
        ? "Setting up..."
        : busyOp === "cleanup"
          ? "Cleaning up..."
          : "Grading...";
      taskBtn.disabled = true;
      taskBtn.setAttribute?.("aria-disabled", "true");
      taskBtn.classList?.add?.("is-busy");
      taskBtn.innerHTML = `<kbd>G</kbd> ${label}`;
    } else {
      taskBtn.disabled = false;
      taskBtn.removeAttribute?.("aria-disabled");
      taskBtn.classList?.remove?.("is-busy");
      taskBtn.innerHTML = "<kbd>G</kbd> Get task";
    }
  }

  acceptNpcMissionFromDialog() {
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    const guide = this._npcDialogGuide;
    this.sound?.play?.("uiClick");
    this.closeNpcDialogue(false);
    if (this.api?.quest) {
      this.showInstructions();
      return;
    }
    if (this._packAllCompleted) {
      this.openMarksDialog?.("aws");
      return;
    }
    if (!this.getAuthToken()) {
      const msg = "Sign in first to talk to a guide and receive AWS tasks. You can still explore and fight without signing in.";
      this.status(msg);
      this.showKeyDialog(msg);
      return;
    }
    if (guide) {
      this.talk(guide);
    }
  }

  interactWithGuide(guide = null) {
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    if (!guide) return;
    if (!this.getAuthToken()) {
      const box = typeof document !== "undefined" ? document.getElementById?.("rpg-dialogue") : null;
      const guideInfo = guide.guideInfo || null;
      if (box && guideInfo && typeof this.openNpcDialog === "function") {
        if (!box.hidden && this._npcDialogGuide === guide) {
          this.cycleNpcSmallTalk();
        } else {
          this.openNpcDialog(guide);
        }
        return;
      }
      const message = "Sign in first to talk to a guide and receive AWS tasks. You can still explore and fight without signing in.";
      this.status(message);
      this.showKeyDialog(message);
      return;
    }
    if (this.api?.quest) {
      this.closeNpcDialogue?.(false);
      this.showInstructions();
      return;
    }
    const guideInfo = guide.guideInfo || null;
    const mapId = guideInfo?.mapId || this.map?.id || "village";
    const isVisited = Boolean(guideInfo && this.guideRotation?.isVisited?.(mapId, guideInfo.name));
    const cannotProvideMission = Boolean(this._packAllCompleted || isVisited);

    const gemmaReady = this.localAi?.getStatus?.().status === "ready";
    if (!cannotProvideMission && !gemmaReady) {
      this.closeNpcDialogue?.(false);
      this.talk(guide);
      return;
    }

    const box = typeof document !== "undefined" ? document.getElementById?.("rpg-dialogue") : null;
    if (box && guideInfo && typeof this.openNpcDialog === "function") {
      if (!box.hidden && this._npcDialogGuide === guide) {
        this.cycleNpcSmallTalk();
      } else {
        this.openNpcDialog(guide);
      }
      return;
    }
    this.talk(guide);
  }

  _notifyBusyOperation(kind = "setup") {
    const busyMsg = kind === "cleanup"
      ? "AWS cleanup is already running in the background — please wait..."
      : kind === "grading"
        ? "AWS grading is already running in the background — please wait..."
        : "AWS setup is already running in the background — please wait...";
    this.sound?.play?.("uiClick");
    this.status?.(busyMsg);
    const banner = typeof document !== "undefined" ? document.getElementById("mission-result-banner") : null;
    if (banner && banner.hidden) {
      banner.hidden = false;
    }
    const detailEl = typeof document !== "undefined" ? document.getElementById("mission-result-detail") : null;
    if (detailEl && !String(detailEl.textContent || "").trim()) {
      detailEl.textContent = busyMsg;
    }
    const taskDialog = typeof document !== "undefined" ? document.getElementById("task-dialog") : null;
    if (taskDialog?.open) {
      const checkBanner = document.getElementById("task-check-banner");
      const checkMessageEl = document.getElementById("task-check-message");
      if (checkBanner) {
        checkBanner.hidden = false;
        checkBanner.classList?.remove?.("is-pass");
      }
      if (checkMessageEl) {
        checkMessageEl.textContent = busyMsg;
      }
    }
  }

  talkToGuide() {
    const rawGuide = this.nearbyGuide?.() || null;
    const pos = this.player?._position;
    const guide = rawGuide && rawGuide._position && pos &&
      Number.isFinite(rawGuide._position.y) && Number.isFinite(pos.y) &&
      Math.abs(rawGuide._position.y - pos.y) >= 5
      ? null
      : rawGuide;
    const landmark = this.nearbyAwsLandmark?.() || null;
    const guideDist = guide?._position && pos
      ? Math.hypot(pos.x - guide._position.x, pos.z - guide._position.z)
      : Infinity;
    const landmarkDist = landmark && pos
      ? Math.hypot(pos.x - landmark.x, pos.z - landmark.z)
      : Infinity;
    if (landmark && (!guide || landmarkDist < guideDist)) {
      this.showService?.(landmark.service);
      return;
    }
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    const quest = this.api.quest;
    if (!guide) {
      this.status(quest
        ? "Walk closer to an NPC guide to talk, or click Mission details on the right to view your active task."
        : "Walk closer to a character with a golden marker or an AWS sign, then press G.");
      return;
    }
    if (!this.getAuthToken()) {
      const box = typeof document !== "undefined" ? document.getElementById?.("rpg-dialogue") : null;
      const guideInfo = guide.guideInfo || null;
      if (box && guideInfo && typeof this.openNpcDialog === "function") {
        if (!box.hidden && this._npcDialogGuide === guide) {
          this.cycleNpcSmallTalk();
        } else {
          this.openNpcDialog(guide);
        }
        return;
      }
      const message = "Sign in first to talk to a guide and receive AWS tasks. You can still explore and fight without signing in.";
      this.status(message);
      this.showKeyDialog(message);
      return;
    }
    if (quest) {
      this.showInstructions();
      return;
    }
    this.renderer?.domElement?.focus?.();
    guide?.Broadcast?.({ topic: "input.picked" });
  }

  async talk(guide = null) {
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    const guideInfo = guide?.guideInfo || null;
    const currentMapId = guideInfo?.mapId || this.map?.id || "village";
    const npcId = guideInfo ? `${String(currentMapId || "village")}:${String(guideInfo.name || "Guide")}` : "warrior";
    if (!this.api.quest && guideInfo && this.guideRotation?.isVisited?.(currentMapId, guideInfo.name)) {
      const next = this.guideRotation.suggestNext({
        currentMapId,
        excludeKey: npcId,
      });
      const hint = this.guideRotation.describeRouteHint(next, currentMapId);
      const msg = `You already completed a mission from ${guideInfo.name}! ${hint}`;
      this.status(msg);
      const rpgBox = typeof document !== "undefined" ? document.getElementById?.("rpg-dialogue") : null;
      if (rpgBox && typeof this.openNpcDialog === "function") {
        this.openNpcDialog(guide);
      } else {
        this.showConversation(msg);
      }
      return;
    }
    this.speakingGuide = guide;
    this.talking = true;
    this.updateBusyControls?.();
    this.sound?.play?.("gradingStart");
    this.status(Game.tr("quest.loadingNext", null, "Loading your next AWS task..."));
    this.setQuestCardState?.("setup");
    const questTitleEl = typeof document !== "undefined" ? document.getElementById("quest-title") : null;
    if (questTitleEl) questTitleEl.textContent = Game.tr("quest.settingUp", null, "Setting up AWS mission...");
    this.setTabTitle?.("⏳ Setting up... | AWS Warrior - V2");
    const expectedSetup = Number(this._nextTaskEstimates?.setupSecondsEstimate) || 0;
    this.showMissionBanner?.(
      "running",
      "SETTING UP...",
      "Preparing AWS Mission...",
      "Waiting for AWS to set up your task resources — this may take a moment.",
      0,
      { phase: "setup", expectedSeconds: expectedSetup },
    );
    try {
      const response = await this.api.requestQuest(npcId, {
        onProgress: (message, data) => this.onGraderStatus?.(message, data),
      });
      if (Array.isArray(response.visitedNpcs)) {
        this.syncVisitedNpcsFromServer?.(response.visitedNpcs, response.visitedNpcCooldowns);
      }
      if (response.npcVisited) {
        this.showMissionBanner?.("clear");
        this.setTabTitle?.("AWS Warrior - V2");
        this.showQuest?.();
        if (guideInfo && this.guideRotation?.markVisited) {
          this.guideRotation.markVisited(currentMapId, guideInfo.name);
          this.refreshGuideMarkers?.();
        }
        const next = this.guideRotation?.suggestNext?.({
          currentMapId,
          excludeKey: npcId,
        });
        const hint = next ? this.guideRotation.describeRouteHint(next, currentMapId) : "";
        const msg = hint && !String(response.message || "").includes(next.name)
          ? `${response.message} ${hint}`
          : (response.message || `You already completed a mission from ${guideInfo?.name || "this guide"}!`);
        this.status(msg);
        const rpgBox = typeof document !== "undefined" ? document.getElementById?.("rpg-dialogue") : null;
        if (rpgBox && guideInfo && typeof this.openNpcDialog === "function") {
          this.openNpcDialog(guide);
        } else {
          this.showConversation(msg);
        }
        return;
      }
      if (response.failed) {
        this.failedTaskId = response.taskId || "";
        this.showQuest(false);
        this.status(response.message);
        this.setTabTitle?.("AWS Warrior - V2");
        const safeReportUrl = this._safeHttpUrl?.(response.reportUrl) || "";
        const heading = response.taskId
          ? `Setup failed: ${response.taskId.replace(/_/g, " ")}`
          : "Task setup failed";
        this.showMissionBanner?.(
          "fail",
          "SETUP FAILED ✕",
          heading,
          response.message || "Task setup failed. Check AWS CloudFormation or click Reset/Skip task.",
          0,
          {
            hideOpenButton: true,
            ...(safeReportUrl ? { linkHref: safeReportUrl, linkLabel: "View Report" } : {}),
          },
        );
        this.showReader(heading, response.message, "setup-error");
        return;
      }
      this.failedTaskId = "";
      if (response.task && guideInfo) {
        this.activeGuideInfo = { mapId: currentMapId, name: guideInfo.name };
      }
      if (response.completed) {
        this.showMissionBanner?.("clear");
        this.celebrateAllTasksComplete?.({
          completedCount: response.completedCount,
          totalTasks: response.totalTasks,
          totalScore: response.totalScore,
          message: response.message,
        });
        return;
      }
      this.showQuest(false);
      this.setTabTitle?.("AWS Warrior - V2");
      this.status(response.task
        ? "Task received. Read its instructions, then defeat a monster to check your work."
        : "Your guide has replied. You can reopen the conversation here.");
      if (response.task) {
        const taskLabel = response.task.title
          || (response.task.name ? response.task.name.split(".").pop().replace(/_/g, " ") : "AWS Mission");
        this.showMissionBanner?.(
          "pass",
          "MISSION READY",
          `Mission Ready: ${taskLabel}`,
          "Complete the AWS steps in your account, then defeat a monster to check your work.",
          5000,
          { hideOpenButton: true },
        );
        this.sound?.play?.("quest");
        this.showInstructions();
      } else {
        this.showMissionBanner?.("clear");
        if (response.message) this.showConversation(response.message);
      }
    } catch (error) {
      this.setTabTitle?.("AWS Warrior - V2");
      this.showQuest?.();
      this.status(error.message);
      this.showMissionBanner?.(
        "fail",
        "SETUP ERROR ✕",
        "Could Not Prepare Mission",
        error?.message || "Task setup failed. Please try again.",
        8000,
        { hideOpenButton: true },
      );
    } finally {
      this.talking = false;
      this.updateBusyControls?.();
      if (!this.api?.grading && !this._gradingActive && !this._cleaningUp) {
        this.stopGradingClock?.();
      }
    }
  }

  async resetTask() {
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    const confirmed = await this.confirmPlayerAction({
      eyebrow: "RESET TASK",
      title: "Reset this AWS task?",
      message: "Any temporary CloudFormation stack for this task will be deleted in the background and your next attempt will start fresh with a new stack name.",
      confirmLabel: "Yes, Reset Task",
      cancelLabel: "Keep Task",
    });
    if (!confirmed) return;
    const busyAfter = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyAfter) {
      this._notifyBusyOperation?.(busyAfter);
      return;
    }
    const resetTaskBtn = document.getElementById("reset-task");
    const skipTaskBtn = document.getElementById("skip-task");
    const taskDialog = document.getElementById("task-dialog");
    this._cleaningUp = true;
    this.updateBusyControls?.();
    this.sound?.play?.("gradingStart");
    if (resetTaskBtn) resetTaskBtn.disabled = true;
    if (skipTaskBtn) skipTaskBtn.disabled = true;
    if (taskDialog?.open) taskDialog.close();
    this.setQuestCardState?.("cleanup");
    const questTitleEl = typeof document !== "undefined" ? document.getElementById("quest-title") : null;
    if (questTitleEl) questTitleEl.textContent = Game.tr("quest.cleaningUp", null, "Cleaning up AWS mission...");
    this.status(Game.tr("quest.resettingStatus", null, "Resetting mission and cleaning up AWS resources..."));
    this.setTabTitle?.("⏳ Cleaning up... | AWS Warrior - V2");
    const expectedCleanup = Number(this.api?.quest?.cleanupSecondsEstimate) || 0;
    this.showMissionBanner?.(
      "running",
      "CLEANING UP...",
      "Resetting Mission & Cleaning AWS",
      "Waiting for AWS to clean up task resources...",
      0,
      { phase: "cleanup", expectedSeconds: expectedCleanup },
    );
    try {
      const res = await this.api.resetQuest(this.api.quest?.name || this.failedTaskId || "", {
        onProgress: (message, data) => this.onGraderStatus?.(message, data),
      });
      this.failedTaskId = "";
      this.activeGuideInfo = null;
      this.lastGradeOutcome = null;
      this.updateLastResultPill?.(null);
      this.syncVisitedNpcsFromServer?.(res?.visited_npcs, res?.visited_npc_cooldowns);
      if (taskDialog?.open) taskDialog.close();
      const clearTargetBtn = document.getElementById?.("target-lock-clear");
    if (clearTargetBtn) {
      clearTargetBtn.onclick = () => {
        this.clearLockedTarget?.();
        this.renderer?.domElement?.focus?.();
      };
    }
    this.showQuest();
      const doneMsg = res?.message || "Task reset. Press G near a guide to start fresh.";
      this.status(doneMsg);
      this.setTabTitle?.("AWS Warrior - V2");
      this.showMissionBanner?.(
        "pass",
        "RESET COMPLETE",
        "Mission Reset Complete",
        doneMsg,
        5000,
        { hideOpenButton: true },
      );
    } catch (error) {
      const errMsg = error?.message || "Could not reset task. Please try again.";
      this.showQuest?.();
      this.status(errMsg);
      this.setTabTitle?.("AWS Warrior - V2");
      this.showMissionBanner?.(
        "fail",
        "RESET ERROR ✕",
        "Could Not Reset Mission",
        errMsg,
        8000,
        { hideOpenButton: true },
      );
    } finally {
      this._cleaningUp = false;
      this.updateBusyControls?.();
      if (resetTaskBtn) resetTaskBtn.disabled = false;
      if (skipTaskBtn) skipTaskBtn.disabled = false;
      if (!this.api?.grading && !this._gradingActive && !this.talking) {
        this.stopGradingClock?.();
      }
    }
  }

  async skipTask() {
    const busyOp = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyOp) {
      this._notifyBusyOperation?.(busyOp);
      return;
    }
    const confirmed = await this.confirmPlayerAction({
      eyebrow: "SKIP TASK",
      title: "Skip this AWS task (0 marks)?",
      message: "Skipping records 0 marks for this task, locks its guide until cooldown or wrap-around, and advances you to the next mission.",
      confirmLabel: "Yes, Skip Task",
      cancelLabel: "Keep Task",
    });
    if (!confirmed) return;
    const busyAfter = this._activeAwsOperation?.()
      || (this.talking ? "setup" : this._cleaningUp ? "cleanup" : (this.api?.grading || this._gradingActive) ? "grading" : "");
    if (busyAfter) {
      this._notifyBusyOperation?.(busyAfter);
      return;
    }
    const resetTaskBtn = document.getElementById("reset-task");
    const skipTaskBtn = document.getElementById("skip-task");
    const taskDialog = document.getElementById("task-dialog");
    this._cleaningUp = true;
    this.updateBusyControls?.();
    this.sound?.play?.("gradingStart");
    if (resetTaskBtn) resetTaskBtn.disabled = true;
    if (skipTaskBtn) skipTaskBtn.disabled = true;
    if (taskDialog?.open) taskDialog.close();
    this.setQuestCardState?.("cleanup");
    const questTitleEl = typeof document !== "undefined" ? document.getElementById("quest-title") : null;
    if (questTitleEl) questTitleEl.textContent = Game.tr("quest.cleaningUp", null, "Cleaning up AWS mission...");
    this.status(Game.tr("quest.skippingStatus", null, "Skipping mission and cleaning up AWS resources..."));
    this.setTabTitle?.("⏳ Cleaning up... | AWS Warrior - V2");
    const expectedCleanup = Number(this.api?.quest?.cleanupSecondsEstimate) || 0;
    this.showMissionBanner?.(
      "running",
      "CLEANING UP...",
      "Skipping Mission & Cleaning AWS",
      "Waiting for AWS to clean up task resources...",
      0,
      { phase: "cleanup", expectedSeconds: expectedCleanup },
    );
    try {
      const res = await this.api.skipQuest(this.api.quest?.name || this.failedTaskId || "", {
        onProgress: (message, data) => this.onGraderStatus?.(message, data),
      });
      this.failedTaskId = "";
      this.activeGuideInfo = null;
      this.lastGradeOutcome = null;
      this.updateLastResultPill?.(null);
      this.syncVisitedNpcsFromServer?.(res?.visited_npcs, res?.visited_npc_cooldowns);
      if (taskDialog?.open) taskDialog.close();
      const clearTargetBtn = document.getElementById?.("target-lock-clear");
    if (clearTargetBtn) {
      clearTargetBtn.onclick = () => {
        this.clearLockedTarget?.();
        this.renderer?.domElement?.focus?.();
      };
    }
    this.showQuest();
      const doneMsg = res?.message || "Task skipped. Press G near a guide for your next mission.";
      this.status(doneMsg);
      this.setTabTitle?.("AWS Warrior - V2");
      this.showMissionBanner?.(
        "pass",
        "MISSION SKIPPED",
        "Mission Skipped",
        doneMsg,
        5000,
        { hideOpenButton: true },
      );
    } catch (error) {
      const errMsg = error?.message || "Could not skip task. Please try again.";
      this.showQuest?.();
      this.status(errMsg);
      this.setTabTitle?.("AWS Warrior - V2");
      this.showMissionBanner?.(
        "fail",
        "SKIP ERROR ✕",
        "Could Not Skip Mission",
        errMsg,
        8000,
        { hideOpenButton: true },
      );
    } finally {
      this._cleaningUp = false;
      this.updateBusyControls?.();
      if (resetTaskBtn) resetTaskBtn.disabled = false;
      if (skipTaskBtn) skipTaskBtn.disabled = false;
      if (!this.api?.grading && !this._gradingActive && !this.talking) {
        this.stopGradingClock?.();
      }
    }
  }

  async grade(batch) {
    if (batch?.graded) return;
    const quest = this.api.quest;
    const tr = (k, p, f) => (typeof Game !== "undefined" && typeof Game.tr === "function" ? Game.tr(k, p, f) : f);
    if (!quest) {
      this.status(tr("quest.promptGuide", null, "Press G near a guide to get an AWS task, complete its instructions, then defeat a monster to grade it."));
      return;
    }
    if (this.api.grading || this._gradingActive || this.talking || this._cleaningUp || this._activeAwsOperation?.()) return;
    if (batch) batch.graded = true;
    const account = this.getAuthIdentity(), reset = localStorage.getItem(MARKS_RESET_KEY);
    const version = this.progress.version;
    const questLabel = quest.name ? quest.name.split(".").pop().replace(/_/g, " ") : "AWS Mission";
    this._pendingTabOutcome = null;
    this._gradingActive = true;
    this.updateBusyControls?.();
    this.status(tr("quest.checkingStatus", null, "Checking AWS resources... You can keep exploring."));
    this.setQuestCardState?.("grading");
    this.setTabTitle?.("⏳ Checking... | AWS Warrior - V2");
    const expectedCheck = Number(quest.checkSecondsEstimate) || 0;
    this.showMissionBanner?.(
      "grading",
      "GRADING",
      `Checking ${questLabel}...`,
      "Validating your AWS resources against mission tests.",
      0,
      { phase: "check", expectedSeconds: expectedCheck },
    );
    this.sound?.play?.("gradingStart");
    try {
      const result = await this.api.gradeQuest({
        onProgress: (message, data) => this.onGraderStatus?.(message, data),
      });
      if (!result || account !== this.getAuthIdentity() || reset !== localStorage.getItem(MARKS_RESET_KEY) ||
          version !== this.progress.version || this.progressChanging) {
        this.showMissionBanner?.("clear");
        this.setTabTitle?.("AWS Warrior - V2");
        this.showQuest?.();
        return;
      }
      let rewardSummary = "";
      let nextGuideHint = "";
      if (result.isSuccess) {
        const emerald = this.progress.unlocked("verdant");
        this.progress.pass(quest.filter);
        if (!emerald && this.progress.data.finish === "plain") this.progress.selectFinish("verdant");
        if (Array.isArray(result.visitedNpcs)) {
          this.syncVisitedNpcsFromServer?.(result.visitedNpcs, result.visitedNpcCooldowns);
          this.activeGuideInfo = null;
        } else {
          let guideRef = this.activeGuideInfo;
          const npcKey = result.npc || quest.npc || "";
          if (!guideRef && typeof npcKey === "string" && npcKey.includes(":")) {
            const [mapId, ...rest] = npcKey.split(":");
            const name = rest.join(":");
            if (mapId && name) guideRef = { mapId, name };
          }
          if (guideRef && this.guideRotation?.markVisited) {
            this.guideRotation.markVisited(guideRef.mapId, guideRef.name);
          }
          this.activeGuideInfo = null;
        }
        this.updateAdventure();
        this.applyMissionStats?.(true, 100);
        this.refreshVoiceWallet?.();
        this.saveCheckpoint();
        const mpGain = Number(result.mpRewarded) || 0;
        const ptsEarned = Number(result.pointsEarned) || 0;
        const ptsFull = Number(result.fullMarks) || 0;
        const rewardParts = [];
        if (ptsEarned > 0) {
          rewardParts.push(
            result.hintUsed && ptsFull > 0
              ? `+${ptsEarned}/${ptsFull} Marks (Guide)`
              : `+${ptsEarned} Marks`,
          );
        }
        rewardParts.push("Full HP restored", "+20 Max HP", "+5 Power", "+100 XP");
        if (mpGain > 0) rewardParts.push(`+${mpGain} MP`);
        rewardSummary = `Rewards: ${rewardParts.join(" · ")}`;
        if (this.player?._position && this.feedback?.show) {
          const floatPos = this.player._position.clone().add(new THREE.Vector3(0, 9.5, 0));
          this.feedback.show(floatPos, mpGain > 0 ? `MISSION PASSED! FULL HP · +${mpGain} MP` : "MISSION PASSED! FULL HP · +20 MAX HP", "#6ce39a");
        }
        if (this.guideRotation?.suggestNext) {
          const next = this.guideRotation.suggestNext({ currentMapId: this.map?.id || "village" });
          nextGuideHint = this.guideRotation.describeRouteHint(next, this.map?.id || "village");
        }
      }
      this.sound.play(result.isSuccess ? "missionPass" : "failure");
      if (result.isSuccess && (Number(result.mpRewarded) || 0) > 0) {
        this.sound?.play?.("mpGain");
      }
      const clearTargetBtn = document.getElementById?.("target-lock-clear");
    if (clearTargetBtn) {
      clearTargetBtn.onclick = () => {
        this.clearLockedTarget?.();
        this.renderer?.domElement?.focus?.();
      };
    }
    this.showQuest();
      const link = document.getElementById("result-link");
      const safeLogUrl = this._safeHttpUrl(result.logUrl);
      if (link) {
        link.hidden = !safeLogUrl;
        if (safeLogUrl) link.href = safeLogUrl;
      }
      if (result.isSuccess) {
        const passMessage = result.message || "Validation passed! Your AWS marks are saved.";
        this.lastGradeOutcome = {
          isSuccess: true,
          questLabel,
          message: passMessage,
          logUrl: safeLogUrl,
          rewardSummary,
          nextGuideHint,
        };
        this.updateLastResultPill?.(this.lastGradeOutcome);
        this.sendDesktopNotification?.(
          result.allCompleted ? `🏆 All Tasks Complete!` : `✅ Mission Passed: ${questLabel}`,
          rewardSummary || passMessage,
        );
        this.multiplayer?.sendMissionPass?.(questLabel);
        if (typeof document !== "undefined" && document.hidden) {
          this._pendingTabOutcome = this.lastGradeOutcome;
        }
        if (result.allCompleted) {
          this.celebrateAllTasksComplete?.({
            completedCount: result.completedCount,
            totalTasks: result.totalTasks,
            totalScore: result.totalScore,
            rewardSummary,
            logUrl: safeLogUrl,
            message: passMessage,
          });
        } else {
          this.status(
            `${passMessage} ${rewardSummary}${nextGuideHint ? ` ${nextGuideHint}` : " Visit a guide for the next mission."}`.trim()
          );
          this.setQuestCardState?.("passed");
          this.setTabTitle?.("✅ PASSED! | AWS Warrior - V2");
          this.showMissionBanner?.(
            "pass",
            "PASSED ✓",
            `Mission Passed: ${questLabel}`,
            rewardSummary || "Your AWS marks are saved. Visit a guide for the next mission.",
            0,
            { linkHref: "./marks.html", linkLabel: "View My Marks", openMarksInGame: true },
          );
          const passBody = [
            passMessage,
            `Mission: ${questLabel}`,
            rewardSummary,
            nextGuideHint ? `Next step: ${nextGuideHint}` : "Next step: Visit a guide with a golden marker (or open View My Marks below) to continue your AWS journey.",
          ].filter(Boolean).join("\n\n");
          this.showReader(questLabel, passBody, "pass", {
            checkMessage: rewardSummary ? `${passMessage} · ${rewardSummary}` : passMessage,
            logUrl: safeLogUrl,
          });
        }
      } else {
        const failMessage = result.message || "Validation failed. Review the unit test error log, fix your AWS resources, and defeat another monster to retry.";
        this.status(tr("quest.changesNeeded", null, "Changes needed. Fix your AWS resources, then defeat another monster to retry. Your mission instructions are still saved."));
        this.lastGradeOutcome = {
          isSuccess: false,
          questLabel,
          message: failMessage,
          logUrl: safeLogUrl,
          rewardSummary: "",
          nextGuideHint: "",
        };
        this.updateLastResultPill?.(this.lastGradeOutcome);
        this.setQuestCardState?.("failed");
        this.setTabTitle?.("❌ NEEDS FIX | AWS Warrior - V2");
        this.showMissionBanner?.(
          "fail",
          "NEEDS FIX ✕",
          `Validation Failed: ${questLabel}`,
          "Review the unit test error log, fix your AWS resources, and defeat another monster to retry.",
          0,
          safeLogUrl ? { linkHref: safeLogUrl, linkLabel: "View Report" } : {},
        );
        this.sendDesktopNotification?.(`❌ Needs Fix: ${questLabel}`, "Open AWS Warrior to view the unit test error log and retry.");
        if (typeof document !== "undefined" && document.hidden) {
          this._pendingTabOutcome = this.lastGradeOutcome;
        }
        this.showInstructions({
          checkFailed: true,
          checkMessage: failMessage,
          logUrl: safeLogUrl,
        });
      }
    } catch (error) {
      if (account !== this.getAuthIdentity() || reset !== localStorage.getItem(MARKS_RESET_KEY) ||
          version !== this.progress.version || this.progressChanging) {
        this.showMissionBanner?.("clear");
        this.setTabTitle?.("AWS Warrior - V2");
        this.stopGradingClock?.();
        return;
      }
      this.showMissionBanner?.("clear");
      this.setTabTitle?.("AWS Warrior - V2");
      this.setQuestCardState?.(this.api.quest ? "active" : "explore");
      this.status(`${error.message} Your task is saved; defeat another monster to retry grading.`);
    } finally {
      this._gradingActive = false;
      this.updateBusyControls?.();
      if (!this.talking && !this._cleaningUp && !this.api?.grading) {
        this.stopGradingClock?.();
      }
    }
  }

  returnHome() {
    if (this._deathReturnTimer) {
      clearTimeout(this._deathReturnTimer);
      this._deathReturnTimer = null;
    }
    if (!this.player || !this.ready) return;
    this.closeNpcDialogue?.(false);
    this.dodge.remaining = 0;
    this.guard.release();
    const input = this.player.GetComponent?.("BasicCharacterControllerInput");
    if (input?._keys) Object.keys(input._keys).forEach(key => { input._keys[key] = false; });
    const health = this.player.GetComponent?.("HealthComponent");
    const needsRevive = Boolean(health && (!health.IsAlive?.() || health._health < health._maxHealth));
    if (this.map.id !== "village") {
      const switched = this.switchMap("village", true);
      if (switched) {
        const recovered = this.recoverHealth(true);
        if (needsRevive && !recovered) {
          this.sound?.play?.("revive");
        }
        this.status(needsRevive
          ? "Revived in Cloudhaven Village with full HP! Your active quest is still saved."
          : "Welcome back to Cloudhaven. Your active quest is still saved.");
        this.renderer?.domElement?.focus?.();
      } else if (health && !health.IsAlive?.()) {
        this.scheduleDeathReturn?.(1000);
      }
      return;
    }
    const controller = this.player.GetComponent("BasicCharacterController");
    const spawnY = this.getGroundHeight?.(PLAYER_SPAWN[0], PLAYER_SPAWN[1], 20)?.y ?? 0;
    controller._position?.set?.(PLAYER_SPAWN[0], spawnY, PLAYER_SPAWN[1]);
    controller._target.position.set(PLAYER_SPAWN[0], spawnY + (controller._heroProfile?.yOffset || 0), PLAYER_SPAWN[1]);
    controller._velocity.set(0, 0, 0);
    controller._target.rotation.y = Math.PI;
    controller.resetJump?.(spawnY);
    this.player.SetPosition(controller._position || new THREE.Vector3(PLAYER_SPAWN[0], spawnY, PLAYER_SPAWN[1]));
    this.player.SetQuaternion(controller._target.quaternion);
    this.physics?.setPlayerFeetPosition?.(PLAYER_SPAWN[0], spawnY, PLAYER_SPAWN[1]);
    this._cameraSmoothY = spawnY;
    if (typeof applyRealmMood === "function" && this.scene) {
      this._lightRig = this._lightRig || { hemi: this.hemi || null, sun: this.sun || null, rim: null, skyDome: null };
      applyRealmMood(THREE, this.scene, "village", this._lightRig);
    }
    this.juice?.reset?.();
    const recovered = this.recoverHealth(true);
    this.status(recovered
      ? "Revived in Cloudhaven with full HP! Your active quest is still saved."
      : "Welcome back to Cloudhaven. Your active quest is still saved.");
    this.renderer?.domElement?.focus();
  }

  scheduleDeathReturn(delayMs = 2200) {
    if (this._deathReturnTimer) {
      clearTimeout(this._deathReturnTimer);
      this._deathReturnTimer = null;
    }
    if (typeof setTimeout !== "function") return;
    this._deathReturnTimer = setTimeout(() => {
      this._deathReturnTimer = null;
      const health = this.player?.GetComponent?.("HealthComponent");
      if (health && typeof health.IsAlive === "function" && !health.IsAlive()) {
        this.returnHome();
      }
    }, Math.max(0, Number(delayMs) || 0));
  }

  recoverHealth(announce = true) {
    if (!this.player) return false;
    const health = this.player.GetComponent("HealthComponent");
    if (!health) return false;
    const wasDead = !health.IsAlive();
    const wasInjured = health._health < health._maxHealth;
    health._health = health._maxHealth;
    health._UpdateUI?.();
    const doc = typeof document !== "undefined" ? document : null;
    const valEl = doc?.getElementById?.("health-value");
    if (valEl) valEl.textContent = `${health._maxHealth} / ${health._maxHealth}`;
    const barEl = doc?.getElementById?.("health-bar");
    if (barEl) barEl.style.width = "100%";
    const homeBtn = doc?.getElementById?.("home-button");
    if (homeBtn) {
      homeBtn.textContent = Game.tr("hud.returnVillage", null, "Return to village");
      homeBtn.classList.remove("revive-needed");
    }
    const controller = this.player.GetComponent("BasicCharacterController");
    if (controller) {
      controller.frostSlow = 0;
      if (wasDead || controller._stateMachine?._currentState?.Name === "death") {
        const deathAction = controller._animations?.["death"]?.action;
        if (deathAction) {
          deathAction.stop?.();
          deathAction.reset?.();
        }
        controller._mixer?.stopAllAction?.();
        controller._stateMachine?.SetState?.("idle");
        const idleAction = controller._animations?.["idle"]?.action;
        if (idleAction) {
          idleAction.reset?.();
          idleAction.enabled = true;
          idleAction.setEffectiveWeight?.(1.0);
          idleAction.play?.();
        }
      }
    }
    if ((wasDead || wasInjured) && announce) {
      this.sound?.play?.("revive");
    }
    return wasDead || wasInjured;
  }

  healPlayer(level = 1) {
    if (!this.player) return false;
    const health = this.player.GetComponent?.("HealthComponent");
    if (!health || (typeof health.IsAlive === "function" && !health.IsAlive())) return false;
    const healPct = 0.35 + (level - 1) * 0.10;
    const healAmount = Math.max(1, Math.round(health._maxHealth * healPct));
    const prev = health._health;
    health._health = Math.min(health._maxHealth, health._health + healAmount);
    const actual = health._health - prev;
    health._UpdateUI?.();
    const doc = typeof document !== "undefined" ? document : null;
    const val = doc?.getElementById?.("health-value");
    if (val) val.textContent = `${health._health} / ${health._maxHealth}`;
    const charController = this.player.GetComponent?.("BasicCharacterController");
    const pos = charController?._target?.position || this.player._position;
    if (pos && this.feedback?.show) {
      const feedbackPos = typeof THREE !== "undefined" && THREE.Vector3 && pos.clone
        ? pos.clone().add(new THREE.Vector3(0, 7, 0))
        : { x: pos.x, y: (pos.y || 0) + 7, z: pos.z };
      this.feedback.show(feedbackPos, actual > 0 ? `+${actual} HP` : "MAX HP", "#7dffd0");
    }
    this.sound?.play?.("portal");
    return true;
  }

  updateCamera(dt) {
    if (this._lastCameraKickOffset && this.camera?.position?.sub) {
      this.camera.position.sub(this._lastCameraKickOffset);
      this._lastCameraKickOffset.set(0, 0, 0);
    }
    const target = (this._cameraTarget ??= new THREE.Vector3()).copy(this.player._position);
    const controller = this.player.GetComponent("BasicCharacterController");
    const feetY = Number(this.player._position?.y) || 0;
    const yOffset = controller?._heroProfile?.yOffset || 0;
    const meshY = Number(controller?._target?.position?.y ?? (feetY + yOffset)) || 0;
    const visualLift = Math.max(0, meshY - (feetY + yOffset));
    const groundY = Number.isFinite(controller?._groundY)
      ? controller._groundY
      : (this.getGroundHeight?.(this.player._position.x, this.player._position.z, feetY)?.y ?? 0);
    const highAir = (feetY - groundY) > 4.0;
    const almightyActive = Boolean(this.magicEffects?.active?.some?.(effect => effect.kind === "almighty-push"));
    const rawCamY = feetY + visualLift;
    if (!Number.isFinite(this._cameraSmoothY) || Math.abs(rawCamY - this._cameraSmoothY) > 25) {
      this._cameraSmoothY = rawCamY;
    } else {
      const falling = rawCamY < this._cameraSmoothY - 0.1;
      const smoothRate = (controller?.jumpGrounded !== false || almightyActive)
        ? 12
        : (falling ? 14 : 6);
      const smoothBlend = 1 - Math.exp(-smoothRate * Math.max(0, dt || 0));
      this._cameraSmoothY += (rawCamY - this._cameraSmoothY) * smoothBlend;
      // Never lag more than 5.5u above/below a fast vertical drop so camera ray never starts inside an overhanging ledge!
      if (this._cameraSmoothY > rawCamY + 5.5) this._cameraSmoothY = rawCamY + 5.5;
      else if (this._cameraSmoothY < rawCamY - 5.5) this._cameraSmoothY = rawCamY - 5.5;
    }
    const fullRelease = this.magicEffects?.active.some(effect =>
      effect.kind === "avatar" || effect.kind === "titan" || effect.kind === "release-boundary");
    const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const baseFov = (this._baseCameraFov ??= this.camera.fov || 55);
    const allMagicEffects = [
      ...(this.magicEffects?.active || []),
      ...(this.magicEffects?.procVfx || []),
    ].filter(effect => effect?.cinematic !== false && effect?.ownerId !== "enemy");
    const pose = typeof computeMagicCameraPose === "function"
      ? computeMagicCameraPose(allMagicEffects, {
          baseDistance: this.cameraDistance,
          basePitch: this.cameraPitch ?? 0.65,
          baseFov,
          aspect: this.camera.aspect || 1,
          charY: visualLift,
          reducedMotion,
        })
      : { active: false, framing: 0, yawOffset: 0, pitchOffset: 0, lookAhead: 0, lookYOffset: 0, fovOffset: 0, forward: null };
    if (typeof document !== "undefined" && document.body?.classList) {
      const hasOpenDialog = Boolean(document.querySelector?.("dialog[open]"));
      const cinematic = Boolean(pose.active) && !hasOpenDialog;
      if (this._magicCinematicActive !== cinematic) {
        this._magicCinematicActive = cinematic;
        document.body.classList.toggle("magic-cinematic", cinematic);
        if (!cinematic) this._ensureCanvasKeyboardFocus?.();
      }
    }
    const comboFraming = pose.active && !fullRelease ? pose.framing : 0;
    const elevatedZoom = almightyActive ? 48 : 0;
    const framing = fullRelease ? Math.max(pose.framing, 0) : Math.max(comboFraming, elevatedZoom);
    if (pose.lookAhead) {
      const dir = pose.forward || new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
      target.x += (dir.x || 0) * pose.lookAhead;
      target.z += (dir.z || 0) * pose.lookAhead;
    }
    target.y = this._cameraSmoothY + 5 + pose.lookYOffset;
    const cameraDistance = Math.max(this.cameraDistance, framing);
    const blend = 1 - Math.pow(0.002, Math.max(0, dt));
    const viewDistance = cameraDistance * Math.hypot(1, 0.65);
    const far = Math.max(850, viewDistance + FULL_RELEASE_RANGE * 2);
    const targetFov = baseFov + pose.fovOffset;
    const rawNextFov = Number.isFinite(this.camera.fov)
      ? this.camera.fov + (targetFov - this.camera.fov) * blend
      : targetFov;
    const nextFov = Math.abs(targetFov - rawNextFov) <= 0.015 ? targetFov : rawNextFov;
    const fovChanged = Number.isFinite(nextFov) && Math.abs((this.camera.fov ?? targetFov) - nextFov) > 1e-4;
    if (fovChanged) this.camera.fov = nextFov;
    if (this.camera.far !== far || fovChanged) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    const baseFogNear = this._lightRig?.mood?.fogNear ?? this.map.fogNear;
    const baseFogFar = this._lightRig?.mood?.fogFar ?? this.map.fogFar;
    this.scene.fog.near = fullRelease ? Math.max(baseFogNear, viewDistance - FULL_RELEASE_RANGE) : baseFogNear;
    this.scene.fog.far = fullRelease ? Math.max(baseFogFar, viewDistance + FULL_RELEASE_RANGE * 2) : baseFogFar;
    const pitch = Math.max(0.18, Math.min(1.38, (this.cameraPitch ?? 0.65) + pose.pitchOffset));
    const yaw = (this.cameraYaw || 0) + pose.yawOffset;
    const desired = (this._cameraDesired ??= new THREE.Vector3())
      .set(Math.sin(yaw) * cameraDistance, cameraDistance * pitch, -Math.cos(yaw) * cameraDistance)
      .applyQuaternion(this.player._rotation);
    desired.x += this.player._position.x;
    desired.y = this._cameraSmoothY + cameraDistance * pitch;
    desired.z += this.player._position.z;
    // Resolve obstacle sightline cleanly on the desired target BEFORE lerping so camera never ping-pongs frame-to-frame!
    if (!fullRelease && !comboFraming) {
      const MIN_CAMERA_DIST = 8.0;
      const ray = (this._cameraRay ??= new THREE.Ray());
      const hit = (this._cameraHit ??= new THREE.Vector3());
      const probeCand = (this._cameraProbe ??= new THREE.Vector3());
      const probeDir = (this._cameraDir ??= new THREE.Vector3());

      const measureClearDist = candidatePos => {
        probeDir.copy(candidatePos).sub(target);
        const fullDist = probeDir.length();
        if (fullDist <= 1e-4) return 0;
        probeDir.divideScalar(fullDist);
        ray.set(target, probeDir);
        let clearDist = fullDist;
        for (const entry of this.cameraBoxes || []) {
          if (entry?.source?.destroyed) continue;
          const box = entry?.box || entry;
          if (typeof box.containsPoint === "function" && box.containsPoint(target)) continue;
          const intersection = ray.intersectBox(box, hit);
          if (intersection) {
            const d = intersection.distanceTo(target);
            if (d > 0.25 && d < clearDist) clearDist = d;
          }
        }
        const frac = this.physics?.castCameraRay?.(target, candidatePos);
        if (Number.isFinite(frac) && frac > 0.015 && frac < 1) {
          const d = fullDist * frac;
          if (d > 0.25 && d < clearDist) clearDist = d;
        }
        return clearDist;
      };

      const fullDist = desired.distanceTo(target);
      const primaryClear = measureClearDist(desired);
      if (primaryClear < fullDist) {
        if (primaryClear >= MIN_CAMERA_DIST + 0.8) {
          probeDir.copy(desired).sub(target).normalize();
          desired.copy(target).addScaledVector(probeDir, primaryClear - 0.8);
        } else {
          const baseDx = desired.x - target.x;
          const baseDz = desired.z - target.z;
          const baseAng = Math.atan2(baseDx, baseDz);
          const testDist = Math.max(14, Math.min(fullDist, 24));
          const candidates = [
            { dAng: 0, elev: 1.25 },
            { dAng: 0.65, elev: 0.72 },
            { dAng: -0.65, elev: 0.72 },
            { dAng: 1.35, elev: 0.68 },
            { dAng: -1.35, elev: 0.68 },
            { dAng: Math.PI, elev: 0.75 },
          ];
          let bestPos = null;
          let bestClear = primaryClear;
          for (const c of candidates) {
            const a = baseAng + c.dAng;
            probeCand.set(
              target.x + Math.sin(a) * testDist,
              target.y + testDist * c.elev,
              target.z + Math.cos(a) * testDist,
            );
            const clr = measureClearDist(probeCand);
            if (clr > bestClear) {
              bestClear = clr;
              const useDist = clr < testDist ? Math.max(MIN_CAMERA_DIST, clr - 0.8) : testDist;
              probeDir.copy(probeCand).sub(target).normalize();
              bestPos = (bestPos || new THREE.Vector3()).copy(target).addScaledVector(probeDir, useDist);
              if (clr >= testDist * 0.92) break;
            }
          }
          if (bestPos && bestClear >= MIN_CAMERA_DIST) {
            desired.copy(bestPos);
          } else {
            desired.set(target.x, target.y + 18, target.z + 4);
          }
        }
      }
      const camGroundY = this.world?.getTerrainHeight?.(desired.x, desired.z) ?? 0;
      if (desired.y < camGroundY + 2.2) desired.y = camGroundY + 2.2;
    }
    this.camera.position.lerp(desired, blend);
    if (!fullRelease && !comboFraming) {
      const curGroundY = this.world?.getTerrainHeight?.(this.camera.position.x, this.camera.position.z) ?? 0;
      if (this.camera.position.y < curGroundY + 2.2) this.camera.position.y = curGroundY + 2.2;
    }
    if (!this._cameraLookAt) this._cameraLookAt = new THREE.Vector3().copy(target);
    else if (this._cameraLookAt.distanceTo(target) > 80) this._cameraLookAt.copy(target);
    else this._cameraLookAt.lerp(target, blend);
    this.camera.lookAt(this._cameraLookAt);
    const kick = this.juice?.sampleCameraOffset?.(dt);
    if (kick && (Math.abs(kick.zKick) > 1e-5 || Math.abs(kick.yDip) > 1e-5 ||
        Math.abs(kick.pitch) > 1e-5 || Math.abs(kick.yaw) > 1e-5 || Math.abs(kick.roll) > 1e-5)) {
      const camFwd = (this._cameraKickFwd ??= new THREE.Vector3());
      if (typeof this.camera.getWorldDirection === "function") {
        this.camera.getWorldDirection(camFwd);
      } else {
        camFwd.copy(this._cameraLookAt).sub(this.camera.position).normalize();
      }
      const offset = (this._lastCameraKickOffset ??= new THREE.Vector3()).set(
        -camFwd.x * kick.zKick,
        kick.yDip - camFwd.y * kick.zKick,
        -camFwd.z * kick.zKick,
      );
      this.camera.position.add(offset);
      if (this.camera.rotation) {
        this.camera.rotation.x += kick.pitch;
        this.camera.rotation.y += kick.yaw;
        this.camera.rotation.z += kick.roll;
      }
    }
  }

  drawMap() {
    const aoiPeers = this.remotePlayers?.getMinimapPositions?.() || [];
    const distantPeers = this.multiplayer?.getMinimapPeers?.() || [];
    const allPeers = distantPeers.length ? [...aoiPeers, ...distantPeers] : aoiPeers;
    drawMinimap(
      document.getElementById("map").getContext("2d"),
      this.map,
      this.markers,
      this.player._position,
      null,
      allPeers,
    );
  }

  warmOfflineMapAssets() {
    if (this._warmedOfflineAssets) return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || navigator.connection?.saveData) return;
    if (typeof fetch !== "function") return;
    this._warmedOfflineAssets = true;
    setTimeout(async () => {
      const names = new Set();
      for (const mapId of ["mountains", "desert", "dungeon", "citadel", "foundry", "archipelago"]) {
        const enemies = MAPS[mapId]?.enemies || [];
        for (let i = 0; i < enemies.length; i++) {
          names.add(monsterFor(mapId, i));
        }
      }
      for (const name of names) {
        try {
          const profile = MONSTERS[name];
          if (profile?.format === "gltf" || /\.(glb|gltf)(\?.*)?$/i.test(profile?.modelPath || name || "")) {
            await fetch(profile?.modelPath || `./resources/monsters/GLTF/${name}.glb`);
            if (profile?.texturePath) await fetch(profile.texturePath);
          } else {
            await fetch(profile?.modelPath || `./resources/monsters/FBX/${name}.fbx`);
            await fetch(profile?.texturePath || `./resources/monsters/Textures/${name}_Texture.png`);
          }
        } catch {}
      }
    }, 4000);
  }

  frame() {
    if (this.failed) return;
    requestAnimationFrame(() => this.frame());
    if (this.sessionLocked) {
      this.clock.getDelta();
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this._reconcileReadingService?.();
    if (this.readingService || document.getElementById("combat-manual").open) {
      if (this.isInVoiceTask?.()) {
        this.spikes?.clear?.();
        this.hazards?.clear?.();
        for (const actor of this.enemies || []) {
          actor?.GetComponent?.("EnemyAttackController")?.reset?.();
        }
        this.guardMultiplayer?.("frame", () => {
          const localMpState = this.getMultiplayerLocalState?.();
          if (localMpState) this.multiplayer?.sendState?.(localMpState);
        });
      }
      this.clock.getDelta();
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (document.getElementById("marks-dialog")?.open || document.getElementById("report-dialog")?.open || document.getElementById("confirm-dialog")?.open) {
      this.clock.getDelta();
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const elapsed = this.clock.getDelta();
    const dt = Math.min(elapsed, 1 / 30);
    if (this._kbdDebug && elapsed > 0) {
      const ms = elapsed * 1000;
      const d = this._kbdDebug;
      d.frameMs = d.frameMs ? (d.frameMs * 0.88 + ms * 0.12) : ms;
      d.maxFrameMsWindow = Math.max(d.maxFrameMsWindow || 0, ms);
      d.fpsFrames = (d.fpsFrames || 0) + 1;
      const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (!d.fpsWindowStart) d.fpsWindowStart = nowPerf;
      const span = nowPerf - d.fpsWindowStart;
      if (span >= 1000) {
        d.fps = Math.round((d.fpsFrames * 1000) / span);
        d.maxFrameMs = Math.round(d.maxFrameMsWindow);
        d.fpsFrames = 0;
        d.maxFrameMsWindow = 0;
        d.fpsWindowStart = nowPerf;
      }
    }
    const simDt = this.juice ? this.juice.stepTime(dt) : dt;
    if (this.ready && this.juice && this.renderer && typeof this.renderer.setPixelRatio === "function" && elapsed > 0) {
      this.juice.recordFrame(elapsed * 1000, this.renderer);
    }
    this.guard.update(simDt);
    const time = this.clock.elapsedTime;
    const controller = this.player.GetComponent("BasicCharacterController");
    if (this.getAuthIdentity() !== this.progressKey || localStorage.getItem(MARKS_RESET_KEY) !== this.progressReset) {
      this.magic.clearProjectiles();
      this.magicEffects.clear();
      sessionStorage.removeItem(QUEST_KEY);
      this.syncProgress();
      const clearTargetBtn = document.getElementById?.("target-lock-clear");
    if (clearTargetBtn) {
      clearTargetBtn.onclick = () => {
        this.clearLockedTarget?.();
        this.renderer?.domElement?.focus?.();
      };
    }
    this.showQuest();
      this.checkAwsCredentialStatus?.({ alertOnExpired: false });
    }
    if (!this.ready && controller._stateMachine._currentState) {
      this.ready = true;
      controller._target.position.copy(this.player._position);
      controller._target.rotation.y = Math.PI;
      clearTimeout(this.loadTimeout);
      document.getElementById("loading").hidden = true;
      document.body.dataset.ready = "true";
      // Stream background icons, guides, and monsters right after the first playable frame paints
      const kickBackgroundActors = () => {
        this._markHeroLoaded?.();
        setServiceImagesDeferred?.(false);
        loadServiceImages().catch(() => {});
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(kickBackgroundActors);
      else kickBackgroundActors();
      if (!this.characterProfile) {
        this.openCharacterSetup?.({ editing: false });
      } else if (!this.promptForKeyIfMissing()) {
        this.checkAwsCredentialStatus?.({ alertOnExpired: true });
      }
      this.warmOfflineMapAssets?.();
      this.initLocalAiAndTeamChat?.();
    }
    this.restoreCheckpoint();
    const beforeX = this.player._position.x, beforeZ = this.player._position.z;
    this.manager.Update(simDt);
    cleanupExpiredEffects(this.manager);
    const magicDt = this.juice?.isHitstopActive?.() ? simDt : elapsed;
    if (this.traveling || this.progressChanging || !this.player.GetComponent("HealthComponent").IsAlive()) {
      this.magic.clearProjectiles();
      this.magicEffects.clear();
    } else this.magic.update(magicDt);
    this.magicEffects.update(magicDt);
    if (this.domainExpansion) {
      const domainActors = [];
      if (this.player?._position) domainActors.push(this.player._position);
      if (Array.isArray(this.enemies)) {
        for (let i = 0; i < this.enemies.length && domainActors.length < 6; i++) {
          const e = this.enemies[i];
          if (e && e._active !== false && e._position && e.GetComponent?.("HealthComponent")?.IsAlive?.()) {
            domainActors.push(e._position);
          }
        }
      }
      const domainState = this.domainExpansion.update(magicDt, {
        viewerPos: this.player?._position || null,
        camera: this.camera,
        actors: domainActors,
      });
      const hideWorld = Boolean(domainState?.worldHidden);
      if (this.worldRoot) this.worldRoot.visible = !hideWorld;
      if (this._lightRig?.skyDome) this._lightRig.skyDome.visible = !hideWorld;
      this._syncDomainEnemyVisibility?.(domainState);
    }
    this.updateMagicUI();
    const prevDodgeX = this.player._position.x;
    const prevDodgeY = this.player._position.y || 0;
    const prevDodgeZ = this.player._position.z;
    const dodgeWasActive = this.dodge.active;
    const dodge = this.dodge.update(simDt, this.player._position, (x, z, from) =>
      (this.physics ? true : this.world.canWalk(x, z)) &&
      findMovementBlockers(this.grid, this.player, { x, y: prevDodgeY, z }, from).length === 0);
    if (dodgeWasActive || dodge.x !== prevDodgeX || dodge.z !== prevDodgeZ) {
      const yOffset = controller._heroProfile?.yOffset || 0;
      if (this.physics) {
        const res = this.physics.movePlayer(dodge.x - prevDodgeX, dodge.z - prevDodgeZ, simDt, this.world);
        const dodgeDrop = this.physics.consumeLandingDrop?.() || 0;
        if (dodgeDrop > 1.5) {
          this.juice?.triggerLandingDip?.(dodgeDrop);
          this.juice?.spawnLandingDust?.(this.scene, res.x, res.y, res.z, Math.min(1.6, dodgeDrop / 4));
        }
        controller.jumpY = res.y;
        controller.jumpVy = res.vy;
        controller.jumpGrounded = res.grounded;
        controller._groundY = res.grounded
          ? res.y
          : this.getGroundHeight(res.x, res.z, res.y).y;
        controller._position?.set?.(res.x, res.y, res.z);
        controller._target.position.set(res.x, res.y + yOffset, res.z);
        this.player.SetPosition(controller._position || new THREE.Vector3(res.x, res.y, res.z));
      } else {
        controller._position?.set?.(dodge.x, prevDodgeY, dodge.z);
        controller._target.position.set(dodge.x, prevDodgeY + yOffset, dodge.z);
        this.player.SetPosition(controller._position || new THREE.Vector3(dodge.x, prevDodgeY, dodge.z));
        controller._stepJump?.(simDt);
      }
    }
    this.sound.step(Math.hypot(this.player._position.x - beforeX, this.player._position.z - beforeZ),
      controller._stateMachine._currentState?.Name === "run");
    this.guardMultiplayer?.("frame", () => {
      this.remotePlayers?.update?.(dt, this.player?._position);
      const localMpState = this.getMultiplayerLocalState?.();
      if (localMpState) this.multiplayer?.sendState?.(localMpState);
    });
    if (!this.isCoopMonstersActive?.()) {
      this.respawns.update(simDt, monster => this.respawnEnemy(monster));
    }
    if (this.traveling || this.progressChanging || !this.player.GetComponent("HealthComponent").IsAlive() ||
        isSafePosition(this.map, this.player._position.x, this.player._position.z) ||
        this.isInVoiceTask?.()) {
      this.spikes.clear();
      this.hazards?.clear();
    } else {
      this.spikes.update(simDt, {
        player: this.player._position,
        canWalk: (x, z, y) => (Number.isFinite(y) && y > 3
          ? (typeof isMagicWaveClear === "function" ? isMagicWaveClear(this.map, { x, y, z }, { x, y, z }) : true)
          : this.world.canWalk(x, z)),
        isBlocked: (x, y, z) => {
          const surf = this.getGroundHeight(x, z, y);
          return surf.hit && y < surf.y - 0.1;
        },
        isSafe: (x, z) => isSafePosition(this.map, x, z),
        hit: shot => this.player.Broadcast({ topic: "health.damage", value: shot.damage, attacker: shot.attacker,
          direction: { x: -shot.vx, z: -shot.vz } }),
      });
      this.hazards?.update(simDt, {
        player: this.player._position,
        isSafe: (x, z) => isSafePosition(this.map, x, z),
        hit: zone => {
          const relY = (this.player?._position?.y || 0) - (zone.y || 0);
          if (relY < -1.0 || relY >= 1.4) return;
          this.player.Broadcast({
            topic: "health.damage", value: zone.damage, attacker: zone.attacker,
            poison: zone.element === "poison", burn: zone.element === "fire", chill: zone.element === "frost",
          });
        },
      });
      this.hazards?.active.forEach(zone => {
        if (zone.mesh?.material) {
          const fade = Math.min(1, zone.remaining / 0.8);
          zone.mesh.material.opacity = (0.32 + 0.14 * Math.sin(time * 6)) * fade;
        }
      });
    }
    this._updateAimLockReticle?.(time);
    if (this._pendingTempRemovals?.length) {
      for (let i = this._pendingTempRemovals.length - 1; i >= 0; i--) {
        this._pendingTempRemovals[i].remaining -= simDt;
        if (this._pendingTempRemovals[i].remaining <= 0) {
          const { actor } = this._pendingTempRemovals.splice(i, 1)[0];
          this.removeTempEnemy(actor);
        }
      }
    }
    const peers = this.remotePlayers?.players?.size ? this.remotePlayers.players.values() : null;
    const liveEnemies = this.enemies?.length
      ? this.enemies.filter(actor => actor._active !== false && actor.GetComponent?.("HealthComponent")?.IsAlive?.())
      : null;
    this.world.update(time, this.player._position, this.camera, simDt, peers, liveEnemies);
    if (this.physics?.syncTerrain?.(this.world)) {
      const ctrl = this.player?.GetComponent?.("BasicCharacterController");
      const pPos = this.player?._position;
      const physY = this.physics?.feetPosition?.y;
      if (ctrl && pPos && Number.isFinite(physY) && ctrl.jumpY < physY - 0.02) {
        const yOff = ctrl._heroProfile?.yOffset || 0;
        ctrl.jumpY = physY;
        ctrl._groundY = physY;
        ctrl._position.y = physY;
        if (ctrl._target?.position) ctrl._target.position.y = physY + yOff;
        pPos.y = physY;
      }
    }
    this.skyRelics?.update?.(simDt, this.player?._position);
    if (this.skyRelics) this._skySurgeRemaining = this.skyRelics.surgeRemaining;
    if (this.summitEasterEggs) {
      const hadBlessing = this.summitEasterEggs.hasActiveBlessing();
      this.summitEasterEggs.update(simDt, this.player?._position);
      this._activeSummitBlessing = this.summitEasterEggs.activeBlessing;
      if (hadBlessing || this.summitEasterEggs.hasActiveBlessing()) {
        this._updateSummitBlessingUi?.();
      }
    }
    this.juice?.updateDust?.(dt);
    this.meleeVfx?.update?.(simDt);
    if (this.animeCombatFx) {
      const pPos = this.player?._position || null;
      const fwd = this.player?._rotation
        ? new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation)
        : { x: 0, z: 1 };
      const pYaw = Math.atan2(fwd.x, fwd.z);
      const sel = Array.isArray(this.selectedSpells) && this.selectedSpells.length ? this.selectedSpells : [this.spell];
      const armedCombo = typeof comboArtFor === "function" ? comboArtFor(sel) : null;
      const armedUltimate = Object.keys(SPELLS).every(id => sel.includes(id));
      const armedColor = armedUltimate ? 0xff9900 : (armedCombo?.color || SPELLS[sel[0]]?.color || 0x38bdf8);
      const armedRank = armedUltimate ? "EX" : sel.length === 4 ? "SS" : sel.length === 3 ? "S" : sel.length === 2 ? "A" : "B";
      const mpBal = Number(this.voiceWallet?.wallet?.balance) || 0;
      const alive = Boolean(this.player?.GetComponent?.("HealthComponent")?.IsAlive?.());
      this.animeCombatFx.stepDodgeTrail(simDt, { active: this.dodge.active, pos: pPos, yaw: pYaw, color: armedColor });
      this.animeCombatFx.updateHeroAura(dt, {
        pos: pPos,
        mpBalance: mpBal,
        armedColor,
        armedRank,
        infinitiveMagic: Boolean(this.infinitiveMagic),
        visible: alive && !this.traveling && !this.domainExpansion?.isActive?.(),
      });
      this.animeCombatFx.updateWeaponEnchant(dt, {
        pos: pPos,
        yaw: pYaw,
        armedColor,
        active: alive && !this.traveling && (sel.length >= 2 || Boolean(this.infinitiveMagic) || mpBal >= 12),
      });
      this.animeCombatFx.update(dt, { camera: this.camera });
    }
    if (this.quality === "low") this.world.detail.visible = false;
    const nowMs = Date.now();
    if (!this._lastMarkerPruneMs || nowMs - this._lastMarkerPruneMs >= 15000) {
      this._lastMarkerPruneMs = nowMs;
      if (this.guideRotation?.pruneExpired?.(nowMs)) {
        this.refreshGuideMarkers?.();
        this.showQuest?.();
      }
    }
    this.markers.forEach((marker, index) => {
      const guide = marker.userData.guide._position;
      const gy = guide.y || 0;
      marker.position.x = marker.userData.ring.position.x = guide.x;
      marker.position.z = marker.userData.ring.position.z = guide.z;
      marker.userData.ring.position.y = gy + 0.09;
      marker.position.y = gy + 9 + Math.sin(time * 2 + index) * 0.45;
      marker.rotation.y = time;
    });
    this.updateCamera(dt);
    const position = this.player._position;
    if (this.updateGateTravel()) return;
    const eventStep = this.worldEvents?.update(simDt, this.map.id, position);
    if (eventStep?.heal > 0) {
      const health = this.player.GetComponent("HealthComponent");
      if (health.IsAlive() && health._health < health._maxHealth) {
        health._health = Math.min(health._maxHealth, health._health + eventStep.heal);
        health._UpdateUI();
        document.getElementById("health-value").textContent = `${health._health} / ${health._maxHealth}`;
      }
    }
    const sunOff = this._lightRig?.mood?.sunPosition || [-55, 95, 40];
    this.sun.position.set(position.x + sunOff[0], sunOff[1], position.z + sunOff[2]);
    this.sun.target.position.copy(position);
    if (this._lightRig?.rim) {
      const rimOff = this._lightRig.mood?.rimPosition || [55, 42, -45];
      this._lightRig.rim.position.set(position.x + rimOff[0], rimOff[1], position.z + rimOff[2]);
      this._lightRig.rim.target?.position?.copy?.(position);
    }
    if (this._lightRig?.skyDome?.position) {
      this._lightRig.skyDome.position.set(position.x, 0, position.z);
    }
    const rawRegion = this.map.id === "village" ? regionAt(position.x, position.z) : this.map.name;
    const regionKeyMap = {
      "Cloudhaven Village": "location.village",
      "The Crystal Ruins": "location.crystalRuins",
      "Mirrorwater Lake": "location.mirrorwaterLake",
      "Whispering Forest": "location.whisperingForest",
      "Frostpeak Highlands": "location.frostpeak",
      "Sunspire Desert": "location.sunspire",
      "Forgotten Vault": "location.forgottenVault",
    };
    const subtitleKeyMap = {
      village: "location.hub",
      mountains: "location.computeHighlands",
      desert: "location.networkingFrontier",
      dungeon: "location.storageVault",
      citadel: "location.securityCitadel",
      foundry: "location.aiFoundry",
      archipelago: "location.edgeArchipelago",
    };
    document.getElementById("region").textContent = regionKeyMap[rawRegion]
      ? Game.tr(regionKeyMap[rawRegion], null, rawRegion)
      : rawRegion;
    document.getElementById("cloud-region").textContent = subtitleKeyMap[this.map.id]
      ? Game.tr(subtitleKeyMap[this.map.id], null, CLOUD_REGIONS[this.map.id].subtitle)
      : CLOUD_REGIONS[this.map.id].subtitle;
    document.getElementById("shield-state").textContent = this.guard.broken > 0
      ? (typeof t === "function" ? t("hud.guardBroken", { seconds: this.guard.broken.toFixed(1) }, `Guard broken: ${this.guard.broken.toFixed(1)}s`) : `Guard broken: ${this.guard.broken.toFixed(1)}s`)
      : this.guard.active ? (typeof t === "function" ? t("hud.blocking", null, "Blocking") : "Blocking") : "";
    document.getElementById("shield-state").hidden = !this.guard.active && this.guard.broken <= 0;
    document.getElementById("dodge-state").textContent = this.dodge.active
      ? (typeof t === "function" ? t("hud.dodging", null, "Dodging: invulnerable") : "Dodging: invulnerable")
      : this.dodge.cooldown > 0
        ? (typeof t === "function" ? t("hud.dodgeCd", { seconds: this.dodge.cooldown.toFixed(1) }, `Dodge: ${this.dodge.cooldown.toFixed(1)}s`) : `Dodge: ${this.dodge.cooldown.toFixed(1)}s`)
        : "";
    document.getElementById("dodge-state").hidden = !this.dodge.active && this.dodge.cooldown <= 0;
    const boss = this.boss.GetComponent("HealthComponent"), gate = nearbyGate(this.map, position);
    if (this.bgm) {
      const playerAlive = Boolean(this.player?.GetComponent?.("HealthComponent")?.IsAlive?.());
      if (!playerAlive) {
        this.bgm.setBossActive(false);
      } else {
        const wasBoss = this.bgm.bossActive;
        const bossRange = wasBoss ? 44 : 34;
        const eliteRange = wasBoss ? 42 : 30;
        const bossNear = Boolean(boss?.IsAlive?.() && this.boss?._position?.distanceTo?.(position) < bossRange);
        const eliteNear = !bossNear && this.enemies.some(actor => {
          const ctrl = actor.GetComponent?.("NPCController");
          return ctrl?.profile?.elite && ctrl._target?.visible &&
            actor.GetComponent?.("HealthComponent")?.IsAlive?.() &&
            actor._position.distanceTo(position) < eliteRange;
        });
        this.bgm.setBossActive(bossNear || eliteNear);
      }
    }
    const bossHudEl = typeof document !== "undefined" ? document.getElementById("boss-hud") : null;
    if (bossHudEl) {
      let activeBoss = null;
      let activeBossDist = 55;
      for (const actor of this.enemies) {
        const ctrl = actor.GetComponent?.("NPCController");
        const hp = actor.GetComponent?.("HealthComponent");
        if (!ctrl || !hp?.IsAlive?.() || !ctrl._target?.visible) continue;
        const isRegionBoss = Boolean(ctrl._params?.boss);
        const isElite = Boolean(ctrl.elite);
        if (!isRegionBoss && !isElite) continue;
        const d = actor._position.distanceTo(position);
        if (d < activeBossDist) {
          activeBossDist = d;
          activeBoss = { ctrl, hp, isElite };
        }
      }
      if (activeBoss) {
        const cur = Math.max(0, Math.ceil(activeBoss.hp._health));
        const max = Math.max(1, Math.ceil(activeBoss.hp._maxHealth));
        const pct = Math.max(0, Math.min(100, (activeBoss.hp._health / max) * 100));
        bossHudEl.hidden = false;
        bossHudEl.classList.toggle("is-region-boss", !activeBoss.isElite);
        const badgeEl = document.getElementById("boss-hud-badge");
        const nameEl = document.getElementById("boss-hud-name");
        const hpEl = document.getElementById("boss-hud-hp");
        const fillEl = document.getElementById("boss-hud-fill");
        if (badgeEl) badgeEl.textContent = activeBoss.isElite ? "SUPER MONSTER" : "REGION BOSS";
        if (nameEl) nameEl.textContent = activeBoss.ctrl.profile?.label || BOSS.name;
        if (hpEl) hpEl.textContent = `${cur} / ${max} HP`;
        if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
      } else {
        bossHudEl.hidden = true;
      }
    }
    const nearbyEnemy = this.enemies.filter(actor => actor.GetComponent("NPCController")._target?.visible &&
      actor.GetComponent("HealthComponent").IsAlive() && actor._position.distanceTo(position) < 30)
      .sort((a, b) => a._position.distanceToSquared(position) - b._position.distanceToSquared(position))[0];
    const enemyHealth = nearbyEnemy?.GetComponent("HealthComponent");
    const eventHint = this.worldEvents?.activeZone?.label || "";
    const nearbyGuideActor = this.nearbyGuide?.() || null;
    const landmark = this.nearbyAwsLandmark?.();
    const guideDist = nearbyGuideActor?._position
      ? Math.hypot(position.x - nearbyGuideActor._position.x, position.z - nearbyGuideActor._position.z)
      : Infinity;
    const landmarkDist = landmark
      ? Math.hypot(position.x - landmark.x, position.z - landmark.z)
      : Infinity;
    const landmarkWinsG = Boolean(landmark && (!nearbyGuideActor || landmarkDist < guideDist));
    const lmSummary = landmark ? this.serviceVoiceSummary?.get?.(landmark.service) : null;
    const lmCounts = lmSummary
      ? ` (Speech ${lmSummary.readAvailableCount ?? 0}/${lmSummary.readTotal ?? 2}${lmSummary.qaTotal > 0 ? ` · Q&A ${lmSummary.qaAvailable}/${lmSummary.qaTotal}` : ""} available)`
      : "";
    const landmarkHint = landmark
      ? `${AWS_SERVICES[landmark.service]?.label || landmark.service.toUpperCase()}${lmCounts}: ${landmarkWinsG ? "Press G or click sign to learn" : "Click sign to learn"}`
      : "";
    const exploreHintEl = document.getElementById("explore-hint");
    exploreHintEl.textContent = gate ? MAPS[gate.to].name :
      nearbyEnemy ? `${nearbyEnemy.GetComponent("NPCController").profile.label}: ${Math.ceil(enemyHealth._health)} / ${enemyHealth._maxHealth} HP` :
      landmarkHint ? landmarkHint :
      this.boss._position.distanceTo(position) < 35 && boss.IsAlive()
        ? `Optional: ${BOSS.name} ${Math.ceil(boss._health)} / ${boss._maxHealth} HP`
        : eventHint;
    exploreHintEl.hidden = !exploreHintEl.textContent;
    const showingLandmark = Boolean(!gate && !nearbyEnemy && landmarkHint);
    if (exploreHintEl.dataset) exploreHintEl.dataset.awsService = showingLandmark ? landmark.service : "";
    exploreHintEl.classList?.toggle?.("is-clickable", showingLandmark);
    const projectWorldToScreen = point => {
      const projected = (this._projected ??= new THREE.Vector3()).copy(point).project(this.camera);
      return { x: (projected.x + 1) * innerWidth / 2, y: (1 - projected.y) * innerHeight / 2, z: projected.z };
    };
    this.feedback.update(dt, projectWorldToScreen);
    const rpgBox = typeof document !== "undefined" ? document.getElementById("rpg-dialogue") : null;
    if (rpgBox && !rpgBox.hidden) {
      const guide = this._npcDialogGuide;
      const guideActive = Boolean(
        guide?._position &&
        guide?.guideInfo &&
        guide?.Active !== false &&
        (!this.manager?._entities || this.manager._entities.includes(guide))
      );
      const tooFar = !guideActive || guide._position.distanceTo(position) > 16;
      if (tooFar || this.traveling || !this.player.GetComponent("HealthComponent").IsAlive() ||
          document.querySelector?.("dialog[open]")) {
        this.closeNpcDialogue?.(false);
      }
    }
    const npcPaused = Boolean(
      this.traveling || this.progressChanging || this.talking ||
      !this.player.GetComponent("HealthComponent").IsAlive() ||
      document.querySelector?.("dialog[open]") ||
      (rpgBox && !rpgBox.hidden)
    );
    const heroAnchor = (this._heroScreenAnchor ??= new THREE.Vector3()).set(
      position.x,
      (position.y || 0) + 4.5,
      position.z,
    );
    const heroPt = projectWorldToScreen(heroAnchor);
    const heroScreenBox = heroPt && heroPt.z >= -1 && heroPt.z <= 1
      ? { x: heroPt.x, y: heroPt.y, halfW: 54, halfH: 76 }
      : null;
    this.npcBubbles?.update?.(dt, {
      guides: this.guideActors,
      playerPosition: position,
      hasQuest: Boolean(this.api?.quest),
      paused: npcPaused,
      project: projectWorldToScreen,
      guideRotation: this.guideRotation,
      heroScreenBox,
    });
    this.updateActionDock?.();
    this.drawMap();
    this.renderer.render(this.scene, this.camera);
  }

  fail(error) {
    this.failed = true;
    clearTimeout(this.loadTimeout);
    document.getElementById("loading").hidden = false;
    document.getElementById("loading-message").textContent = error.message;
    document.getElementById("loading-actions").hidden = false;
    document.getElementById("graphics-help").hidden = !(error instanceof WebGLUnavailableError);
  }

  isCoopMonstersActive() {
    return Boolean(!this.mpSafeMode && !this.standaloneForced && this.multiplayer?.isCoopActive?.());
  }

  guardMultiplayer(opName, fn, fallback = undefined) {
    if (this.mpSafeMode || this.standaloneForced) return fallback;
    if (this.mpGuard) return this.mpGuard.run(opName, fn, fallback);
    try {
      return fn();
    } catch {
      return fallback;
    }
  }

  tripMultiplayerSafeMode(reason = "runtime") {
    if (this.mpSafeMode) return;
    this.mpSafeMode = true;
    console.warn(`[Co-op] switched to Safe Solo mode (${reason}); AWS missions stay active.`);
    try {
      this.multiplayer?.disconnect?.();
    } catch {}
    try {
      this.remotePlayers?.clear?.();
    } catch {}
    for (const actor of this.enemies || []) {
      const npc = actor.GetComponent?.("NPCController");
      if (npc) npc._mpServerState = null;
    }
    this.refreshMultiplayerUI();
    this.showCoopToast?.("Co-op paused automatically after an error; continuing in standalone solo mode. Your AWS missions are unaffected.");
  }

  openCharacterSetup({ editing = false } = {}) {
    if (typeof document === "undefined" || !document.body) return;
    this._characterSetupEditing = Boolean(editing);
    const currentDisplayName =
      this.displayName ||
      this.characterProfile?.name ||
      this.multiplayer?.displayName ||
      this.multiplayer?.getDisplayName?.() ||
      "";
    if (!this.characterModal) {
      this.characterModal = createCharacterSetupModal({
        heroes: HEROES,
        validateName: raw => (typeof validateDisplayNameInput === "function" ? validateDisplayNameInput(raw) : { ok: true, normalized: raw, error: "" }),
        initialProfile: {
          name: currentDisplayName,
          heroId: this.characterProfile?.heroId || this.hero || DEFAULT_HERO,
          colorId: this.characterProfile?.colorId || this.heroColorId || "original",
        },
        onConfirm: profile => {
          const isEditing = Boolean(this._characterSetupEditing);
          const prevMpName = this.multiplayer?.displayName || this.multiplayer?.getDisplayName?.() || "";
          const saved = saveCharacterProfile(profile);
          this.characterProfile = saved;
          this.displayName = saved.name;
          this.heroColorId = saved.colorId;
          this.heroColor = colorPresetById(saved.colorId).hex;
          this.selectHero(saved.heroId);
          const ctrl = this.player?.GetComponent?.("BasicCharacterController");
          if (ctrl?._target) applyHeroColorTint(ctrl._target, this.heroColor);
          const cleanMpName = saved.name ? (this.multiplayer?.setDisplayName?.(saved.name) ?? saved.name) : "";
          this.multiplayer?.setHeroColor?.(this.heroColor);
          const mpNameInput = document.getElementById("mp-display-name");
          if (mpNameInput && cleanMpName) mpNameInput.value = cleanMpName;
          this.syncMultiplayerEquipState?.(true);
          this.refreshMultiplayerUI?.();
          // Push display name change live to the Co-op server so room roster, nameplates, and DynamoDB profile update immediately.
          if (
            cleanMpName &&
            this.multiplayer &&
            !this.sessionLocked &&
            !this.mpSafeMode &&
            !this.standaloneForced &&
            this.multiplayer.isPreferenceEnabled?.() &&
            this.getAuthToken?.() &&
            (cleanMpName !== prevMpName || !this.multiplayer.welcomed)
          ) {
            this.multiplayer.connect(this.getMultiplayerLocalState() || {}, { displayName: cleanMpName }).then(connected => {
              if (connected) {
                const approved = this.multiplayer.displayName || cleanMpName;
                this.displayName = approved;
                this.characterProfile = saveCharacterProfile({
                  name: approved,
                  heroId: this.hero || saved.heroId,
                  colorId: this.heroColorId || saved.colorId,
                });
                const inputEl = document.getElementById("mp-display-name");
                if (inputEl) inputEl.value = approved;
                this.refreshMultiplayerUI?.();
                this.showCoopToast?.(`Display name updated to "${approved}".`);
              } else if (this.multiplayer.lastJoinError?.nameRejected) {
                const fallback = this.multiplayer.lastJoinError.displayName || prevMpName;
                this.displayName = fallback;
                this.multiplayer.setDisplayName?.(fallback);
                this.characterProfile = saveCharacterProfile({
                  name: fallback,
                  heroId: this.hero || saved.heroId,
                  colorId: this.heroColorId || saved.colorId,
                });
                const inputEl = document.getElementById("mp-display-name");
                if (inputEl) inputEl.value = fallback;
                this.refreshMultiplayerUI?.();
                const errMsg = this.multiplayer.lastJoinError.message || "Display name update was rejected.";
                this.showCoopToast?.(errMsg);
                this.status?.(errMsg);
              }
            }).catch(() => {});
          }
          if (!isEditing && !this.promptForKeyIfMissing()) {
            this.checkAwsCredentialStatus?.({ alertOnExpired: true });
          }
          this.renderer?.domElement?.focus?.();
        },
        onCancel: prior => {
          if (this._characterSetupEditing && prior) {
            this.heroColorId = prior.colorId || "original";
            this.heroColor = colorPresetById(this.heroColorId).hex;
            if (prior.heroId && prior.heroId !== this.hero) {
              this.selectHero(prior.heroId);
            }
            const ctrl = this.player?.GetComponent?.("BasicCharacterController");
            if (ctrl?._target) applyHeroColorTint(ctrl._target, this.heroColor);
          }
          this.renderer?.domElement?.focus?.();
        },
      });
    }
    this.characterModal.open({
      profile: {
        name: currentDisplayName,
        heroId: this.characterProfile?.heroId || this.hero || DEFAULT_HERO,
        colorId: this.characterProfile?.colorId || this.heroColorId || "original",
      },
      editing,
      onPreview: ({ heroId, colorHex }) => {
        if (heroId && heroId !== this.hero) {
          this.heroColor = colorHex || null;
          this.selectHero(heroId);
        } else {
          this.heroColor = colorHex || null;
          const ctrl = this.player?.GetComponent?.("BasicCharacterController");
          if (ctrl?._target) applyHeroColorTint(ctrl._target, this.heroColor);
        }
      },
    });
  }

  updateGemmaStatusIndicator(info) {
    if (typeof document === "undefined") return;
    const el = document.getElementById("settings-gemma-status");
    if (!el) return;
    const status = typeof info === "string" ? info : (info?.status || "idle");
    const pct = Math.round(Math.max(0, Math.min(1, Number(info?.progress) || 0)) * 100);
    const reason = info?.reason ? ` (${info.reason})` : "";
    el.dataset.status = status;
    const textEl = el.querySelector(".settings-ai-text");
    const chatForm = document.getElementById("rpg-chat-form");
    if (chatForm) chatForm.hidden = status !== "ready";
    if (!textEl) return;
    if (status === "ready") textEl.textContent = "Gemma 4 WebAI: Ready (WebGPU)";
    else if (status === "loading") textEl.textContent = `Gemma 4 WebAI: ${pct}%${info?.reason ? ` · ${info.reason}` : "…"}`;
    else if (status === "checking") textEl.textContent = "Gemma 4 WebAI: Checking WebGPU…";
    else if (status === "unavailable" || status === "error") textEl.textContent = `Gemma 4 WebAI: Fallback${reason}`;
    else textEl.textContent = "Gemma 4 WebAI: Idle";
  }

  initLocalAiAndTeamChat() {
    if (this._teamChatInitDone) return;
    this._teamChatInitDone = true;
    this.localAi = createLocalAiManager({
      onStatus: s => {
        this.teamChatUi?.setAiStatus?.(s);
        this.updateGemmaStatusIndicator?.(s);
      },
    });
    this.updateGemmaStatusIndicator?.(this.localAi.getStatus?.());
    if (typeof document !== "undefined" && document.body) {
      this.teamChatUi = createTeamChatUi({
        container: document.body,
        localAi: this.localAi,
        onCreate: name => this.multiplayer?.sendTeamCreate?.(name),
        onJoin: code => this.multiplayer?.sendTeamJoin?.(code),
        onLeave: () => this.multiplayer?.sendTeamLeave?.(),
        onSend: text => this.multiplayer?.sendTeamChat?.(text),
      });
      this.teamChatUi.setConnected(Boolean(this.multiplayer?.isCoopActive?.()));
    }
    try {
      this.localAi.startBackgroundLoad();
    } catch {}
    this.initVoiceCast?.();
  }

  syncVoiceCastLanguage() {
    const uiLang = typeof getLanguage === "function" ? getLanguage() : "en";
    const speechLang = uiLang === "zh-HK" ? "yue-Hant-HK" : uiLang === "zh-CN" ? "zh-CN" : "en-US";
    const settingsOpen = typeof document !== "undefined" && Boolean(document.getElementById?.("settings-dialog")?.open);
    if (settingsOpen && this.voiceCast?.isActive?.() && !this.voiceCast?.isUsingFallback?.()) {
      this._pendingVoiceLang = speechLang;
    } else {
      this._pendingVoiceLang = null;
      this.voiceCast?.setLang?.(speechLang);
      if (!settingsOpen && typeof document !== "undefined" && !document.querySelector?.("dialog[open]")) {
        this._restoreKeyboardAfterOverlay?.();
      }
    }
    this._renderVoiceCastButton?.();
    return speechLang;
  }

  _restoreKeyboardAfterOverlay({ nudgeIos = true } = {}) {
    if (typeof document === "undefined") return;
    if (document.querySelector?.("dialog[open]")) return;
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    const focusCanvas = () => {
      if (document.querySelector?.("dialog[open]")) return;
      if (nudgeIos && isIosDevice() && document.body) {
        // Re-anchor iPadOS WKWebView/UIKit hardware keyboard First Responder after
        // native <select> popovers or modal <dialog> overlays dismiss:
        // focus an offscreen inputmode="none" element (no OSK) then atomically hand focus
        // straight to <canvas> without .blur() limbo or IME activation.
        let nudge = document.getElementById("kbd-focus-nudge");
        if (!nudge) {
          nudge = document.createElement("input");
          nudge.id = "kbd-focus-nudge";
          nudge.type = "text";
          nudge.setAttribute("inputmode", "none");
          nudge.setAttribute("autocomplete", "off");
          nudge.setAttribute("autocorrect", "off");
          nudge.setAttribute("autocapitalize", "off");
          nudge.setAttribute("spellcheck", "false");
          nudge.setAttribute("aria-hidden", "true");
          nudge.tabIndex = -1;
          nudge.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;";
          document.body.appendChild(nudge);
        }
        try { nudge.focus({ preventScroll: true }); } catch {}
        nudge.value = "";
      }
      try { canvas.focus?.({ preventScroll: true }); } catch {}
    };
    focusCanvas();
    if (this._overlayFocusTimer) clearTimeout(this._overlayFocusTimer);
    this._overlayFocusTimer = setTimeout(() => {
      this._overlayFocusTimer = null;
      focusCanvas();
    }, 80);
  }

  _flushDeferredVoiceSettings() {
    let restarted = false;
    if (this._pendingVoicePreferFallback !== null && this._pendingVoicePreferFallback !== undefined) {
      const nextPrefer = Boolean(this._pendingVoicePreferFallback);
      this._pendingVoicePreferFallback = null;
      this.voiceCast?.setPreferFallback?.(nextPrefer);
      restarted = true;
    }
    if (this._pendingVoiceLang) {
      const nextLang = this._pendingVoiceLang;
      this._pendingVoiceLang = null;
      this.voiceCast?.setLang?.(nextLang);
      restarted = true;
    }
    if (restarted) {
      this._renderVoiceCastButton?.();
      this.updateSttStatusIndicator?.();
      setTimeout(() => this._restoreKeyboardAfterOverlay?.({ nudgeIos: true }), 180);
    }
  }

  _preventFocusSteal(el) {
    if (!el || el._preventFocusStealBound || typeof el.addEventListener !== "function") return;
    el._preventFocusStealBound = true;
    const stopFocus = event => {
      if (event?.type === "pointerdown" && event.pointerType === "touch") return;
      // Only prevent focus steal when pressing an actual button so scrollbar dragging
      // on scrollable containers (e.g. #magic-preset-bar on Windows/macOS) stays native.
      if (!event?.target?.closest?.("button, [role='button']")) return;
      event?.preventDefault?.();
    };
    el.addEventListener("mousedown", stopFocus);
    el.addEventListener("pointerdown", stopFocus);
  }

  _initKbdDebug() {
    if (this._kbdDebug) return;
    const BUILD_TAG = "v20261230-172";
    this._kbdDebug = {
      build: BUILD_TAG,
      downCount: 0,
      upCount: 0,
      moveDownCount: 0,
      blurCount: 0,
      focusCount: 0,
      lastKey: "",
      lastMoveKey: "",
      lastTarget: "",
      fps: 0,
      frameMs: 0,
      maxFrameMs: 0,
      maxFrameMsWindow: 0,
      fpsFrames: 0,
      fpsWindowStart: 0,
      sttStartAt: 0,
      lastSttMs: 0,
      lastHeard: "",
      lastCmd: "",
      errCount: 0,
      lastErr: "",
    };
    const describeEl = el => {
      if (!el) return "null";
      const tag = el.tagName || "NODE";
      return el.id ? `${tag}#${el.id}` : tag;
    };
    const detectPlatformTag = () => {
      try {
        const ua = String(navigator?.userAgent || "");
        const os = isIosDevice() ? "iOS"
          : /Windows/i.test(ua) ? "Win"
          : /Mac OS X|Macintosh/i.test(ua) ? "Mac"
          : /Android/i.test(ua) ? "Android"
          : /Linux/i.test(ua) ? "Linux"
          : "Web";
        const br = /CriOS\//i.test(ua) ? "CriOS"
          : /EdgA?\/|EdgiOS\//i.test(ua) ? "Edge"
          : /Firefox\/|FxiOS\//i.test(ua) ? "Firefox"
          : /OPR\/|OPiOS\//i.test(ua) ? "Opera"
          : /Chrome\//i.test(ua) ? "Chrome"
          : /Safari\//i.test(ua) ? "Safari"
          : "Browser";
        return `${os}-${br}`;
      } catch {
        return "Web";
      }
    };
    const platformTag = detectPlatformTag();
    const snapshot = () => {
      const ctrl = this.player?.GetComponent?.("BasicCharacterController");
      const keys = this.player?.GetComponent?.("BasicCharacterControllerInput")?._keys || {};
      const activeKeys = [
        keys.forward ? "W" : "",
        keys.backward ? "S" : "",
        keys.left ? "A" : "",
        keys.right ? "D" : "",
        keys.shift ? "Sh" : "",
      ].filter(Boolean).join("") || "-";
      const pos = this.player?._position;
      const velZ = Number(ctrl?._velocity?.z) || 0;
      const renderInfo = this.renderer?.info?.render;
      const mem = typeof performance !== "undefined" ? performance.memory : null;
      const heapMb = mem && Number.isFinite(mem.usedJSHeapSize)
        ? Math.round(mem.usedJSHeapSize / (1024 * 1024))
        : null;
      const sttState = this.localStt?.getStatus?.() || { status: "idle", progress: 0 };
      const aiState = this.localAi?.getStatus?.() || { status: "idle" };
      const aliveEnemies = Array.isArray(this.enemies)
        ? this.enemies.filter(a => a && a._active !== false && a.GetComponent?.("HealthComponent")?.IsAlive?.()).length
        : 0;
      const activeFx = (this.magicEffects?.active?.length || 0) + (this.magicEffects?.procVfx?.length || 0);
      const coopOn = Boolean(this.multiplayer?.isCoopActive?.());
      const coopPeers = coopOn ? Math.max(this.multiplayer?.onlinePlayers?.size || 0, this.multiplayer?.mapPlayerCount || 0) : 0;
      const audioSess = (() => { try { return navigator?.audioSession?.type || "n/a"; } catch { return "n/a"; } })();
      return {
        build: BUILD_TAG,
        platform: platformTag,
        fps: this._kbdDebug.fps || (this._kbdDebug.frameMs > 0 ? Math.round(1000 / this._kbdDebug.frameMs) : 0),
        frameMs: Math.round(this._kbdDebug.frameMs || 0),
        maxFrameMs: this._kbdDebug.maxFrameMs || 0,
        quality: this.quality || "medium",
        dpr: Number((this.renderer?.getPixelRatio?.() ?? (typeof window !== "undefined" ? window.devicePixelRatio : 1) ?? 1).toFixed(2)),
        drawCalls: renderInfo?.calls ?? 0,
        triangles: renderInfo?.triangles ?? 0,
        heapMb,
        downCount: this._kbdDebug.downCount,
        upCount: this._kbdDebug.upCount,
        moveDownCount: this._kbdDebug.moveDownCount,
        blurCount: this._kbdDebug.blurCount,
        focusCount: this._kbdDebug.focusCount,
        lastKey: this._kbdDebug.lastKey,
        lastMoveKey: this._kbdDebug.lastMoveKey,
        lastTarget: this._kbdDebug.lastTarget,
        activeEl: typeof document !== "undefined" ? describeEl(document.activeElement) : "n/a",
        hasFocus: typeof document !== "undefined" && typeof document.hasFocus === "function" ? document.hasFocus() : null,
        activeKeys,
        ctrlState: ctrl?._stateMachine?._currentState?.Name || "none",
        grounded: ctrl?.jumpGrounded !== false,
        pos: pos ? { x: Number((pos.x || 0).toFixed(1)), y: Number((pos.y || 0).toFixed(1)), z: Number((pos.z || 0).toFixed(1)) } : null,
        velZ: Number(velZ.toFixed(1)),
        mapId: this.map?.id || "none",
        aliveEnemies,
        activeFx,
        lockedTarget: this.lockedTargetId || null,
        cinematic: Boolean(this._magicCinematicActive),
        guard: Boolean(this.guard?.active),
        dodge: Boolean(this.dodge?.active),
        infinitiveMagic: Boolean(this.infinitiveMagic),
        voiceActive: Boolean(this.voiceCast?.isActive?.()),
        voicePaused: Boolean(this.voiceCast?.isPaused?.()),
        voiceEngine: this.voiceCast?.isUsingFallback?.() ? "litert" : "browser",
        sttPref: readSttEnginePreference(),
        voiceLang: this.voiceCast?.getLang?.() || "",
        sttStatus: sttState.status || "idle",
        sttProgress: Math.round((Number(sttState.progress) || 0) * 100),
        lastSttMs: this._kbdDebug.lastSttMs || 0,
        lastHeard: this._kbdDebug.lastHeard || "",
        lastCmd: this._kbdDebug.lastCmd || "",
        audioSession: audioSess,
        sfxState: this.sound?.context?.state || "none",
        micCaptureActive: Boolean(globalThis.__awsWarriorMicCaptureActive),
        voiceCastFlag: Boolean(globalThis.__awsWarriorVoiceCastActive),
        aiStatus: aiState.status || "idle",
        coop: coopOn ? `online(${coopPeers})` : "solo",
        errCount: this._kbdDebug.errCount,
        lastErr: this._kbdDebug.lastErr,
      };
    };
    this._getKbdDebugSnapshot = snapshot;
    if (typeof window !== "undefined") {
      window.__awsWarriorDebug = snapshot;
      window.__awsWarriorKbdDebug = snapshot;
    }
    const DEBUG_STORAGE_KEY = "aws-warrior:v2:debug-hud";
    const copyDebugText = async text => {
      const legacyCopy = () => {
        if (typeof document === "undefined" || !document.body || typeof document.execCommand !== "function") return false;
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;";
        document.body.appendChild(ta);
        let ok = false;
        try {
          ta.focus({ preventScroll: true });
          ta.select();
          ta.setSelectionRange?.(0, text.length);
          ok = Boolean(document.execCommand("copy"));
        } catch {
          ok = false;
        } finally {
          ta.remove();
        }
        return ok;
      };
      // On iOS/iPadOS WKWebView, run synchronous execCommand("copy") first while the click
      // user-gesture token is still active; fall back to navigator.clipboard.writeText.
      if (isIosDevice()) {
        if (legacyCopy()) return true;
        if (navigator.clipboard?.writeText) {
          try { await navigator.clipboard.writeText(text); return true; } catch {}
        }
        return false;
      }
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(text); return true; } catch {}
      }
      return legacyCopy();
    };
    this._copyTextReliably = copyDebugText;
    const ensureDebugHudMounted = () => {
      if (typeof document === "undefined" || !document.body) return null;
      if (typeof window !== "undefined" && !this._debugErrBound) {
        this._debugErrBound = true;
        window.addEventListener("error", ev => {
          this._kbdDebug.errCount += 1;
          this._kbdDebug.lastErr = String(ev?.message || ev?.error?.message || "window error").slice(0, 90);
          this._updateKbdDebugPill?.();
        });
        window.addEventListener("unhandledrejection", ev => {
          this._kbdDebug.errCount += 1;
          const r = ev?.reason;
          this._kbdDebug.lastErr = String(r?.message || r || "unhandled rejection").slice(0, 90);
          this._updateKbdDebugPill?.();
        });
      }
      let pill = this._kbdDebugPill || document.getElementById("kbd-debug-pill");
      if (!pill) {
        pill = document.createElement("div");
        pill.id = "kbd-debug-pill";
        pill.className = "kbd-debug-pill";
        pill.innerHTML =
          `<div class="kbd-debug-head">` +
            `<span class="kbd-debug-title">DEBUG ${BUILD_TAG} · ${platformTag}</span>` +
            `<div class="kbd-debug-actions">` +
              `<button type="button" id="kbd-debug-copy" class="kbd-debug-btn" title="Copy JSON debug snapshot">Copy</button>` +
              `<button type="button" id="kbd-debug-toggle" class="kbd-debug-btn" title="Collapse or expand debug HUD">&minus;</button>` +
            `</div>` +
          `</div>` +
          `<pre class="kbd-debug-body" id="kbd-debug-body"></pre>`;
        document.body.appendChild(pill);
      }
      this._preventFocusSteal?.(pill.querySelector("#kbd-debug-toggle"));
      const bodyEl = pill.querySelector("#kbd-debug-body");
      const copyBtn = pill.querySelector("#kbd-debug-copy");
      const toggleBtn = pill.querySelector("#kbd-debug-toggle");
      if (copyBtn && !copyBtn._bound) {
        copyBtn._bound = true;
        copyBtn.addEventListener("click", () => {
          const text = `${bodyEl?.textContent || ""}\n\n${JSON.stringify(snapshot(), null, 2)}`;
          const orig = copyBtn.textContent;
          void copyDebugText(text).then(ok => {
            copyBtn.textContent = ok ? "Copied!" : "Select text";
            setTimeout(() => { copyBtn.textContent = orig; }, 1400);
            this._restoreKeyboardAfterOverlay?.();
          });
        });
      }
      if (toggleBtn && !toggleBtn._bound) {
        toggleBtn._bound = true;
        toggleBtn.addEventListener("click", () => {
          this._kbdDebugCollapsed = !this._kbdDebugCollapsed;
          toggleBtn.textContent = this._kbdDebugCollapsed ? "+" : "−";
          pill.classList.toggle("is-collapsed", this._kbdDebugCollapsed);
          this._updateKbdDebugPill?.();
          this._ensureCanvasKeyboardFocus?.({ force: true });
        });
      }
      this._kbdDebugPill = pill;
      this._updateKbdDebugPill = () => {
        if (!this._debugHudEnabled || !this._kbdDebugPill || !bodyEl) return;
        // Pause DOM text replacement while the user is actively selecting text inside the debug HUD!
        const sel = typeof window !== "undefined" ? window.getSelection?.() : null;
        if (sel && !sel.isCollapsed && sel.anchorNode && this._kbdDebugPill.contains(sel.anchorNode)) {
          return;
        }
        const s = snapshot();
        const posStr = s.pos ? `${s.pos.x},${s.pos.y},${s.pos.z}` : "-";
        const heapStr = s.heapMb !== null ? ` heap:${s.heapMb}MB` : "";
        const triStr = s.triangles >= 1000 ? `${(s.triangles / 1000).toFixed(1)}k` : String(s.triangles);
        const voiceState = s.voiceActive ? (s.voicePaused ? "paused" : "on") : "off";
        const sttExtra = s.sttStatus === "loading"
          ? ` ${s.sttProgress}%`
          : s.lastSttMs > 0 ? ` (${s.lastSttMs}ms)` : "";
        this._kbdDebugPill.classList.toggle("has-error", s.errCount > 0);
        if (this._kbdDebugCollapsed) {
          bodyEl.textContent =
            `FPS:${s.fps} (${s.frameMs}ms) | ${s.ctrlState} keys:${s.activeKeys} down:${s.downCount} blur:${s.blurCount} | ${s.voiceEngine}:${voiceState} | err:${s.errCount}`;
          return;
        }
        const lines = [
          `PERF fps:${s.fps} (${s.frameMs}ms max:${s.maxFrameMs}ms) q:${s.quality} dpr:${s.dpr} draw:${s.drawCalls} tri:${triStr}${heapStr}`,
          `KBD  down:${s.downCount} up:${s.upCount} move:${s.moveDownCount} blur:${s.blurCount} focus:${s.hasFocus ? 1 : 0} active:${s.activeEl} last:${s.lastKey || "-"} keys:${s.activeKeys}`,
          `HERO state:${s.ctrlState} gnd:${s.grounded ? 1 : 0} pos:${posStr} vel:${s.velZ} map:${s.mapId} mobs:${s.aliveEnemies} fx:${s.activeFx} cin:${s.cinematic ? 1 : 0} grd:${s.guard ? 1 : 0} ddg:${s.dodge ? 1 : 0}`,
          `VOX  ${s.voiceEngine}(pref:${s.sttPref}):${voiceState} lang:${s.voiceLang || "-"} stt:${s.sttStatus}${sttExtra} sess:${s.audioSession} sfx:${s.sfxState} mic:${s.micCaptureActive ? 1 : 0} vc:${s.voiceCastFlag ? 1 : 0}`,
          `SYS  ai:${s.aiStatus} coop:${s.coop} inf:${s.infinitiveMagic ? 1 : 0} lock:${s.lockedTarget || "-"} err:${s.errCount}${s.lastErr ? ` (${s.lastErr})` : ""}`,
        ];
        if (s.lastHeard || s.lastCmd) {
          lines.push(`LAST heard:"${s.lastHeard.slice(0, 28)}" cmd:${s.lastCmd || "-"}`);
        }
        bodyEl.textContent = lines.join("\n");
      };
      return pill;
    };
    this.setDebugHudEnabled = (enabled, { persist = true } = {}) => {
      const next = Boolean(enabled);
      this._debugHudEnabled = next;
      if (persist) {
        try {
          if (next) localStorage.setItem(DEBUG_STORAGE_KEY, "1");
          else localStorage.removeItem(DEBUG_STORAGE_KEY);
        } catch {}
      }
      const toggleEl = typeof document !== "undefined" ? document.getElementById("settings-debug-toggle") : null;
      if (toggleEl) toggleEl.checked = next;
      if (next) {
        const pill = ensureDebugHudMounted();
        if (pill) pill.hidden = false;
        this._updateKbdDebugPill?.();
        if (!this._kbdDebugInterval) {
          this._kbdDebugInterval = setInterval(() => this._updateKbdDebugPill?.(), 350);
        }
      } else {
        if (this._kbdDebugInterval) {
          clearInterval(this._kbdDebugInterval);
          this._kbdDebugInterval = null;
        }
        if (this._kbdDebugPill) this._kbdDebugPill.hidden = true;
      }
      return next;
    };
    const query = typeof location !== "undefined" ? String(location.search || "") : "";
    const urlEnabled = /(?:^|[?&])(?:debug|kbdDebug)=1(?:&|$)/i.test(query);
    let savedEnabled = false;
    try { savedEnabled = typeof localStorage !== "undefined" && localStorage.getItem(DEBUG_STORAGE_KEY) === "1"; } catch {}
    if (urlEnabled || savedEnabled) {
      this.setDebugHudEnabled(true, { persist: false });
    } else {
      this._debugHudEnabled = false;
      const toggleEl = typeof document !== "undefined" ? document.getElementById("settings-debug-toggle") : null;
      if (toggleEl) toggleEl.checked = false;
    }
  }

  _recordKeyEvent(phase, event, moveKey) {
    if (!this._kbdDebug) return;
    if (phase === "down") {
      this._kbdDebug.downCount += 1;
      if (moveKey) {
        this._kbdDebug.moveDownCount += 1;
        this._kbdDebug.lastMoveKey = moveKey;
      }
      this._kbdDebug.lastKey = `${event?.code || ""}/${event?.key || ""}/${event?.keyCode || 0}`;
      const t = event?.target;
      this._kbdDebug.lastTarget = t ? `${t.tagName || "NODE"}${t.id ? `#${t.id}` : ""}` : "null";
    } else if (phase === "up") {
      this._kbdDebug.upCount += 1;
    }
    this._updateKbdDebugPill?.();
  }

  _ensureCanvasKeyboardFocus({ force = false } = {}) {
    if (typeof document === "undefined") return;
    if (document.querySelector?.("dialog[open]")) return;
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    const active = document.activeElement;
    if (active && active.closest?.("input, textarea, select, [contenteditable='true']")) return;
    if (active === canvas) return;
    // Never call active.blur() before canvas.focus(): on iPadOS WKWebView, calling .blur()
    // resigns UIKit First Responder into limbo before programmatic .focus() can reclaim it.
    const stuckOnControl = Boolean(active && active.closest?.("button, a, summary"));
    if (!force && !stuckOnControl && isIosDevice()) return;
    try { canvas.focus?.({ preventScroll: true }); } catch {}
  }

  updateSttStatusIndicator(sttOverride = null) {
    if (typeof document === "undefined") return;
    const mode = readSttEnginePreference();
    const select = document.getElementById("stt-engine");
    if (select && select.value !== mode) select.value = mode;
    const el = document.getElementById("settings-stt-status");
    if (!el) return;
    const hasNative = typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const canLiteRt = typeof window !== "undefined" && canUseLiteRtMicFallback(window);
    const usingLiteRt = this._pendingVoicePreferFallback !== null && this._pendingVoicePreferFallback !== undefined
      ? Boolean(this._pendingVoicePreferFallback)
      : Boolean(
          this.voiceCast?.isUsingFallback?.() ||
          shouldPreferLiteRtStt({
            mode,
            hasNativeSpeech: hasNative,
            nav: typeof navigator !== "undefined" ? navigator : undefined,
            canLiteRt,
          }),
        );
    const sttState = sttOverride || this.localStt?.getStatus?.() || { status: "idle", progress: 0, label: "" };
    const textEl = el.querySelector(".settings-ai-text");
    if (!usingLiteRt) {
      el.dataset.status = hasNative ? "ready" : "unavailable";
      if (textEl) {
        textEl.textContent = hasNative
          ? `Voice STT: Browser Web Speech (${mode === "browser" ? "Manual" : "Auto"})`
          : "Voice STT: Unavailable in this browser";
      }
      return;
    }
    const pct = Math.round(Math.max(0, Math.min(1, Number(sttState.progress) || 0)) * 100);
    el.dataset.status = sttState.status === "transcribing" ? "ready" : (sttState.status || "idle");
    if (!textEl) return;
    if (sttState.status === "ready" || sttState.status === "transcribing") {
      textEl.textContent = "LiteRT.js STT: Ready (SenseVoice On-Device)";
    } else if (sttState.status === "loading") {
      textEl.textContent = sttState.label || `LiteRT.js STT: Loading ${pct}%…`;
    } else if (sttState.status === "error") {
      textEl.textContent = `LiteRT.js STT: ${sttState.label || "Load failed"}`;
    } else {
      textEl.textContent = "LiteRT.js STT: Ready to load on first use (231 MB cached)";
    }
  }

  applySttEnginePreference(mode = readSttEnginePreference(), { preload = false, deferVoiceRestart = false } = {}) {
    const clean = saveSttEnginePreference(mode);
    const hasNative = typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const canLiteRt = typeof window !== "undefined" && canUseLiteRtMicFallback(window);
    const preferLiteRt = shouldPreferLiteRtStt({
      mode: clean,
      hasNativeSpeech: hasNative,
      nav: typeof navigator !== "undefined" ? navigator : undefined,
      canLiteRt,
    });
    if (deferVoiceRestart && this.voiceCast?.isActive?.()) {
      // Defer tearing down & restarting mic capture until Settings closes so native iPadOS
      // <select> dismissal, modal <dialog> teardown, and getUserMedia() never collide on First Responder.
      this._pendingVoicePreferFallback = preferLiteRt;
    } else {
      this._pendingVoicePreferFallback = null;
      this.voiceCast?.setPreferFallback?.(preferLiteRt);
    }
    this._renderVoiceCastButton?.();
    if (preload && preferLiteRt && this.localStt && typeof this.localStt.ensureReady === "function") {
      void this.localStt.ensureReady().catch(() => {});
    }
    this.updateSttStatusIndicator?.();
    return preferLiteRt;
  }

  initVoiceCast() {
    if (this._voiceCastInitDone) return;
    this._voiceCastInitDone = true;
    const uiLang = typeof getLanguage === "function" ? getLanguage() : "en";
    const speechLang = uiLang === "zh-HK" ? "yue-Hant-HK" : uiLang === "zh-CN" ? "zh-CN" : "en-US";
    const SpeechRecognitionCtor = typeof window !== "undefined"
      ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
      : null;
    const canLiteRt = typeof window !== "undefined" && canUseLiteRtMicFallback(window);
    if (canLiteRt && !this.localStt) {
      this.localStt = getSharedLocalSttManager();
    }
    const FallbackSpeechRecognitionCtor = canLiteRt && this.localStt
      ? createLiteRtSpeechRecognition(this.localStt, { windowRef: window, vadAutoFlush: true })
      : null;
    const preferLiteRtFallback = shouldPreferLiteRtStt({
      mode: readSttEnginePreference(),
      hasNativeSpeech: Boolean(SpeechRecognitionCtor),
      nav: typeof navigator !== "undefined" ? navigator : undefined,
      canLiteRt: Boolean(FallbackSpeechRecognitionCtor),
    });
    let btn = null;
    let pill = null;
    let lastStatusInfo = { status: "stopped", active: false, paused: false, lang: speechLang };
    let sttInfo = { status: "idle", progress: 0, label: "" };
    const renderBtn = (info = lastStatusInfo) => {
      if (!btn) return;
      lastStatusInfo = info || lastStatusInfo;
      const st = typeof info === "string" ? info : info?.status;
      const paused = st === "paused" || Boolean(info?.paused);
      const active = typeof info === "object" && info !== null && "active" in info
        ? Boolean(info.active)
        : st === "listening";
      const curUiLang = typeof getLanguage === "function" ? getLanguage() : "en";
      const tag = curUiLang === "zh-HK" ? "粵" : curUiLang === "zh-CN" ? "普" : "EN";
      const labelBase = curUiLang === "zh-HK" ? "語音施法" : curUiLang === "zh-CN" ? "语音施法" : "Voice Cast";
      const naLabel = curUiLang === "zh-HK" ? "🎤 不支援語音" : curUiLang === "zh-CN" ? "🎤 不支持语音" : "🎤 Voice N/A";
      const deniedLabel = curUiLang === "zh-HK" ? "🎤 麥克風被拒" : curUiLang === "zh-CN" ? "🎤 麦克风被拒" : "🎤 Mic Denied";
      const errLabel = curUiLang === "zh-HK" ? "⚠️ 語音錯誤" : curUiLang === "zh-CN" ? "⚠️ 语音错误" : "⚠️ Voice Error";
      const usingLiteRt = Boolean(this.voiceCast?.isUsingFallback?.());
      const sttLoading = active && !paused && usingLiteRt && sttInfo.status === "loading";
      const sttTranscribing = active && !paused && usingLiteRt && sttInfo.status === "transcribing";
      const sttPct = Math.round((sttInfo.progress || 0) * 100);
      btn.classList.toggle("is-active", active && !paused);
      btn.setAttribute("aria-pressed", String(active));
      btn.textContent = paused
        ? `⏸ ${labelBase} (${tag})`
        : sttLoading
          ? `⏳ LiteRT ${sttPct}%`
          : sttTranscribing
            ? `🧠 LiteRT (${tag})…`
            : st === "reconnecting"
              ? `🟡 ${labelBase} (${tag})…`
              : active
                ? `🔴 ${labelBase} (${tag})`
                : st === "unsupported"
                  ? naLabel
                  : st === "denied"
                    ? deniedLabel
                    : st === "error"
                      ? errLabel
                      : `🎤 ${labelBase} (${tag})`;
      if (!pill) return;
      if (sttLoading) {
        pill.hidden = false;
        pill.textContent = sttInfo.label || `Loading LiteRT STT (${sttPct}%)…`;
        pill.classList.remove("is-final", "is-error");
      } else if (sttTranscribing) {
        pill.hidden = false;
        pill.textContent = curUiLang === "zh-HK" ? "🧠 LiteRT 辨識中…" : curUiLang === "zh-CN" ? "🧠 LiteRT 识别中…" : "🧠 Transcribing (LiteRT)…";
        pill.classList.remove("is-final", "is-error");
      } else if ((st === "error" || st === "denied") && info?.reason) {
        pill.hidden = false;
        pill.textContent = `⚠️ ${String(info.reason).slice(0, 240)}`;
        pill.title = "Tap to copy error";
        pill.classList.remove("is-final");
        pill.classList.add("is-error");
      } else if (active && !paused && usingLiteRt && sttInfo.status === "ready" && st === "listening") {
        if (pill.hidden || pill.textContent.startsWith("Downloading") || pill.textContent.startsWith("Loading") || pill.textContent.startsWith("Compiling") || pill.textContent.startsWith("🧠") || pill.textContent.startsWith("⚠️")) {
          pill.hidden = false;
          pill.textContent = curUiLang === "zh-HK" ? "🎙️ LiteRT 麥克風就緒，請說話…" : curUiLang === "zh-CN" ? "🎙️ LiteRT 麦克风就绪，请说话…" : "🎙️ LiteRT Mic Ready — Speak!";
          pill.classList.remove("is-final", "is-error");
        }
      } else if (!active || paused) {
        pill.hidden = true;
        pill.classList.remove("is-error");
      }
    };
    this._renderVoiceCastButton = () => renderBtn(lastStatusInfo);
    if (this.localStt) {
      this.localStt.onStatusChange(next => {
        const prevStatus = sttInfo?.status;
        sttInfo = next || sttInfo;
        if (this._kbdDebug) {
          const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
          if (sttInfo.status === "transcribing" && prevStatus !== "transcribing") {
            this._kbdDebug.sttStartAt = nowMs;
          } else if (prevStatus === "transcribing" && sttInfo.status !== "transcribing" && this._kbdDebug.sttStartAt > 0) {
            this._kbdDebug.lastSttMs = Math.max(1, Math.round(nowMs - this._kbdDebug.sttStartAt));
            this._kbdDebug.sttStartAt = 0;
          }
          this._updateKbdDebugPill?.();
        }
        renderBtn(lastStatusInfo);
        this.updateSttStatusIndicator?.(sttInfo);
      });
    }
    this.updateSttStatusIndicator?.(sttInfo);
    if (typeof document !== "undefined" && document.body && !document.getElementById("voice-cast-wrap")) {
      const wrap = document.createElement("div");
      wrap.id = "voice-cast-wrap";
      wrap.className = "v2-ui voice-cast-wrap";
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "voice-cast-btn";
      btn.className = "voice-cast-btn";
      btn.setAttribute("aria-pressed", "false");
      pill = document.createElement("div");
      pill.id = "voice-cast-pill";
      pill.className = "voice-cast-pill";
      pill.hidden = true;
      pill.addEventListener("click", () => {
        if (!pill.classList.contains("is-error")) return;
        const msg = String(pill.textContent || "").trim();
        if (!msg) return;
        const doCopy = this._copyTextReliably
          ? this._copyTextReliably(msg)
          : (navigator.clipboard?.writeText?.(msg).then(() => true).catch(() => false) ?? Promise.resolve(false));
        void doCopy.then(ok => {
          if (!ok) return;
          const orig = pill.textContent;
          pill.textContent = `📋 Copied: ${orig}`;
          setTimeout(() => {
            if (pill.textContent === `📋 Copied: ${orig}`) pill.textContent = orig;
          }, 1500);
        });
      });
      wrap.appendChild(btn);
      wrap.appendChild(pill);
      document.body.appendChild(wrap);
      renderBtn(lastStatusInfo);
    }
    this.voiceCast = createVoiceCastController({
      SpeechRecognitionCtor,
      FallbackSpeechRecognitionCtor,
      preferFallback: preferLiteRtFallback,
      localAi: this.localAi,
      lang: speechLang,
      shouldSuppress: () => Boolean(
        this._npcMicActive ||
        (typeof document !== "undefined" && (
          document.getElementById("voice-desktop-dialog")?.open ||
          document.getElementById("rpg-dialogue")?.hidden === false
        ))
      ),
      onHeard: (info, isFinalArg) => {
        if (!pill) return;
        const raw = typeof info === "string" ? info : info?.transcript;
        const isFinal = typeof info === "object" && info !== null ? Boolean(info.isFinal) : Boolean(isFinalArg);
        const clean = String(raw || "").trim();
        if (this._kbdDebug && clean) {
          this._kbdDebug.lastHeard = clean.slice(0, 60);
          this._updateKbdDebugPill?.();
        }
        if (!clean) {
          pill.hidden = true;
          return;
        }
        const curUiLang = typeof getLanguage === "function" ? getLanguage() : "en";
        pill.hidden = false;
        pill.textContent = curUiLang === "zh-HK"
          ? `聽到：「${clean.slice(0, 42)}」`
          : curUiLang === "zh-CN"
            ? `听到：“${clean.slice(0, 42)}”`
            : `Heard: "${clean.slice(0, 42)}"`;
        pill.classList.toggle("is-final", Boolean(isFinal));
      },
      onSpeechStart: () => {
        if (!pill || !this.voiceCast?.isUsingFallback?.() || sttInfo.status !== "ready") return;
        const curUiLang = typeof getLanguage === "function" ? getLanguage() : "en";
        pill.hidden = false;
        pill.textContent = curUiLang === "zh-HK"
          ? "🎙️ 正在聆聽語音…"
          : curUiLang === "zh-CN"
            ? "🎙️ 正在聆听语音…"
            : "🎙️ Hearing voice…";
        pill.classList.remove("is-final", "is-error");
      },
      onStatus: info => {
        renderBtn(info);
        if (info?.status === "listening") {
          this._ensureCanvasKeyboardFocus?.();
        }
      },
      onCommand: (cmd, meta) => {
        if (!cmd || !this.ready) return;
        if (this._kbdDebug) {
          this._kbdDebug.lastCmd = cmd.artId || (Array.isArray(cmd.spells) ? cmd.spells.join("+") : cmd.weapon || cmd.tool || "");
          if (meta?.transcript) this._kbdDebug.lastHeard = String(meta.transcript).trim().slice(0, 60);
          this._updateKbdDebugPill?.();
        }
        if (pill && meta?.transcript) {
          pill.hidden = false;
          pill.textContent = `⚡ "${String(meta.transcript).slice(0, 32)}"`;
          pill.classList.add("is-final");
        }
        if (this._voiceBlockTimer) {
          clearTimeout(this._voiceBlockTimer);
          this._voiceBlockTimer = null;
        }
        if (cmd.tool === "cast_cloud_art" && Array.isArray(cmd.spells) && cmd.spells.length) {
          this.selectedSpells = [...cmd.spells];
          this.spell = this.selectedSpells[0];
          if (typeof document !== "undefined") {
            document.querySelectorAll("#magic-bar button[data-spell]").forEach(item => {
              item.setAttribute("aria-pressed", String(this.selectedSpells.includes(item.dataset.spell)));
            });
          }
          this.updateMagicUI?.();
          this.castMagic?.();
        } else if (cmd.tool === "cast_anime_art" && cmd.artId) {
          this.castAnimeAwsArt?.(cmd.artId);
        } else if (cmd.tool === "switch_weapon" && cmd.weapon) {
          this.selectWeapon?.(cmd.weapon);
        } else if (cmd.tool === "block") {
          this.startBlock?.();
          this._voiceBlockTimer = setTimeout(() => {
            this._voiceBlockTimer = null;
            this.guard?.release?.();
          }, 1600);
        } else if (cmd.tool === "dodge") {
          this.tryDodge?.();
        }
        this._ensureCanvasKeyboardFocus?.();
      },
    });
    if (btn) {
      if (!this.voiceCast.isSupported()) {
        btn.disabled = true;
        btn.textContent = "🎤 Voice N/A";
        btn.title = "SpeechRecognition is not available in this browser.";
      } else {
        this._preventFocusSteal?.(btn);
        btn.addEventListener("click", () => {
          // Don't accidentally cancel an active first-run LiteRT model download on an impatient tap!
          if (this.voiceCast.isActive?.() && this.voiceCast.isUsingFallback?.() && sttInfo.status === "loading") {
            renderBtn(lastStatusInfo);
            this._ensureCanvasKeyboardFocus?.({ force: true });
            return;
          }
          const curLang = typeof getLanguage === "function" ? getLanguage() : "en";
          this.voiceCast.setLang(curLang === "zh-HK" ? "yue-Hant-HK" : curLang === "zh-CN" ? "zh-CN" : "en-US");
          this.voiceCast.toggle();
          this._ensureCanvasKeyboardFocus?.({ force: true });
        });
      }
    }
  }

  castAnimeAwsArt(artId) {
    if (!this.player || !this.magicEffects) return false;
    const desc = Array.isArray(ANIME_AWS_ARTS)
      ? ANIME_AWS_ARTS.find(a => a.id === artId || a.effectKey === artId)
      : null;
    if (!desc) return false;
    const comboEntry = COMBO_ARTS.find(c => c.id === desc.id);
    if (comboEntry) {
      this.selectedSpells = [...comboEntry.requires];
      this.spell = this.selectedSpells[0];
      if (typeof document !== "undefined") {
        document.querySelectorAll("#magic-bar button[data-spell]").forEach(item => {
          item.setAttribute("aria-pressed", String(this.selectedSpells.includes(item.dataset.spell)));
        });
      }
      this.updateMagicUI?.();
      this.castMagic?.();
      return true;
    }
    return false;
  }

  getMultiplayerLocalState() {
    if (!this.player) return null;
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player._rotation);
    const yaw = Math.atan2(forward.x, forward.z);
    const controller = this.player.GetComponent?.("BasicCharacterController");
    const health = this.player.GetComponent?.("HealthComponent");
    const state = this.dodge?.active ? "dodge" :
      this.guard?.active ? "block" :
      (controller?._stateMachine?._currentState?.Name || "idle");
    return {
      mapId: this.map?.id || "village",
      x: this.player._position?.x || 0,
      y: this.player._position?.y || 0,
      z: this.player._position?.z || 0,
      yaw,
      hero: this.hero || "daodun",
      heroColor: this.heroColor || null,
      weapon: this.weapon || "Sword",
      shield: this.shield || "Shield_Round",
      finish: this.progress?.data?.finish || "plain",
      state,
      voiceTask: Boolean(this.isInVoiceTask?.()),
      hp: Math.ceil(health?._health ?? 100),
      maxHp: Math.ceil(health?._maxHealth ?? 100),
    };
  }

  initGameSession() {
    this.sessionLocked = false;
    this._switchingKeyFromLock = false;
    if (typeof GameSessionGuard !== "function") {
      this.gameSession = null;
      return;
    }
    this.gameSession = new GameSessionGuard({
      baseUrl: typeof baseUrl !== "undefined" ? baseUrl : "",
      isCoopConnected: () => Boolean(this.multiplayer?.isCoopActive?.()),
      onReplaced: info => this.lockGameSession(info?.reason),
    });
  }

  setupSessionLockUI() {
    const lockDialog = document.getElementById?.("session-lock-dialog");
    const takeOverBtn = document.getElementById?.("session-takeover-btn");
    const switchKeyBtn = document.getElementById?.("session-switch-key-btn");
    if (lockDialog) {
      lockDialog.addEventListener?.("cancel", event => {
        if (this.sessionLocked) event.preventDefault?.();
      });
    }
    if (takeOverBtn) {
      takeOverBtn.onclick = () => this.takeOverGameSession();
    }
    if (switchKeyBtn) {
      switchKeyBtn.onclick = async () => {
        lockDialog?.close?.();
        clearAllQuestStorage(sessionStorage);
        this.api?.closeSocket?.();
        this.lastGradeOutcome = null;
        this.activeGuideInfo = null;
        this.failedTaskId = "";
        this.updateLastResultPill?.();
        await this.gameSession?.clear?.();
        this.multiplayer?.disconnect?.();
        void signOut({ returnTo: "/" });
      };
    }
    window.addEventListener?.("pagehide", () => this.gameSession?.release?.());
  }

  lockGameSession(reason = "Your account is now active in another browser tab or device.") {
    this.sessionLocked = true;
    if (this.multiplayer && !this.multiplayer.replacedBySession) {
      this.multiplayer.markSessionReplaced(reason);
    }
    this.api?.closeSocket?.();
    this.guard?.release?.();
    if (this.dodge) this.dodge.remaining = 0;
    if (this.player) {
      const keys = this.player.GetComponent?.("BasicCharacterControllerInput")?._keys;
      if (keys) Object.keys(keys).forEach(k => { keys[k] = false; });
    }
    for (const id of ["task-dialog", "mp-dialog", "marks-dialog", "confirm-dialog", "key-dialog"]) {
      const dlg = document.getElementById?.(id);
      if (dlg?.open) dlg.close?.();
    }
    this._switchingKeyFromLock = false;
    const msgEl = document.getElementById?.("session-lock-message");
    if (msgEl) {
      msgEl.textContent = reason || "Your account is now active in another browser tab or device. Only one active game session is allowed per account.";
    }
    const lockDialog = document.getElementById?.("session-lock-dialog");
    if (lockDialog && !lockDialog.open) {
      lockDialog.showModal?.();
    }
    this.refreshMultiplayerUI?.();
  }

  async takeOverGameSession() {
    const takeOverBtn = document.getElementById?.("session-takeover-btn");
    if (takeOverBtn) takeOverBtn.disabled = true;
    try {
      await this.gameSession?.takeOver?.();
      this.sessionLocked = false;
      this._switchingKeyFromLock = false;
      document.getElementById?.("session-lock-dialog")?.close?.();
      await this.gameSave?.load?.({ discard: true });
      await this.syncProgress?.({ skipClaim: true });
      if (this.multiplayer && !this.mpSafeMode && !this.standaloneForced && this.multiplayer.isPreferenceEnabled()) {
        await this.multiplayer.connect(this.getMultiplayerLocalState() || {}, { takeOver: true });
      }
      this.refreshMultiplayerUI?.();
      this.renderer?.domElement?.focus?.();
    } finally {
      if (takeOverBtn) takeOverBtn.disabled = false;
    }
  }

  initMultiplayer() {
    const mpAllowed = typeof multiplayerEnabled !== "undefined" && multiplayerEnabled === true;
    const inExam = typeof examMode !== "undefined" && examMode === true;
    const searchStr = typeof location !== "undefined" ? location.search : "";
    this.standaloneForced = typeof isStandaloneUrlOverride === "function"
      ? isStandaloneUrlOverride(searchStr)
      : false;
    this.mpSafeMode = false;
    this.mpGuard = null;
    if (this.standaloneForced || !mpAllowed || inExam || typeof MultiplayerClient !== "function") {
      this.multiplayer = null;
      return;
    }
    if (typeof MultiplayerFaultGuard === "function") {
      this.mpGuard = new MultiplayerFaultGuard({
        maxFaults: 3,
        windowMs: 60_000,
        onTrip: opName => this.tripMultiplayerSafeMode(opName),
      });
    }
    try {
      this.multiplayer = new MultiplayerClient({
        baseUrl: typeof baseUrl !== "undefined" ? baseUrl : "",
        enabled: true,
        examMode: false,
        getSessionId: () => this.gameSession?.sessionId || "",
        callbacks: {
          onSessionReplaced: info => {
            if (this.gameSession) this.gameSession.markReplaced(info);
            else this.lockGameSession(info?.reason);
          },
          getLocalState: () => this.getMultiplayerLocalState(),
          onServerConfig: () => this.guardMultiplayer("serverConfig", () => this.refreshMultiplayerRoomControls()),
          onNameRejected: info => {
            const stEl = document.getElementById("mp-dialog-status");
            if (stEl && info?.message) {
              stEl.classList?.add?.("is-error");
              stEl.textContent = info.message;
            }
          },
          onStatus: msg => {
            const stEl = document.getElementById("mp-dialog-status");
            if (stEl) {
              stEl.classList?.toggle?.("is-error", Boolean(this.multiplayer?.lastJoinError?.nameRejected));
              stEl.textContent = msg;
            }
            this.refreshMultiplayerUI();
          },
          onConnectionChange: (connected, info) => {
            this.teamChatUi?.setConnected?.(Boolean(connected));
            if (!connected) {
              this.teamChatUi?.setTeamState?.(null);
              try {
                this.remotePlayers?.clear?.();
              } catch {}
              for (const actor of this.enemies || []) {
                const npc = actor.GetComponent?.("NPCController");
                if (npc) npc._mpServerState = null;
              }
            } else if (info?.roomId) {
              this.showCoopToast(`Joined Co-op room "${info.roomId}" (${(info.players || []).length} online).`);
            }
            this.refreshMultiplayerUI();
          },
          onWelcome: msg => this.guardMultiplayer("welcome", () => {
            if (this.multiplayer?.displayName) {
              if (!this.displayName) {
                this.displayName = this.multiplayer.displayName;
                if (this.characterProfile && !this.characterProfile.name) {
                  this.characterProfile = saveCharacterProfile({
                    ...this.characterProfile,
                    name: this.displayName,
                  });
                }
              }
            }
            if (msg?.spawnPosition && msg.mapId === this.map?.id) {
              this.applyCoopSpawnPosition(msg.spawnPosition, msg.mapId);
            }
            if (msg?.destroyed?.length && (!msg.mapId || msg.mapId === this.map?.id)) {
              this.world?.applyDestroyedIds?.(msg.destroyed);
            }
            this.applyCoopSnapshot(msg);
          }),
          onMapSync: msg => this.guardMultiplayer("mapSync", () => {
            if (msg?.spawnPosition && msg.mapId === this.map?.id) {
              this.applyCoopSpawnPosition(msg.spawnPosition, msg.mapId);
            }
            if (msg?.destroyed?.length && (!msg.mapId || msg.mapId === this.map?.id)) {
              this.world?.applyDestroyedIds?.(msg.destroyed);
            }
            this.applyCoopSnapshot(msg);
          }),
          onPropDestroyed: (ids, mapId) => this.guardMultiplayer("propDestroyed", () => {
            if (!mapId || mapId === this.map?.id) {
              this.world?.applyDestroyedIds?.(ids);
            }
          }),
          onTeamState: team => this.guardMultiplayer("teamState", () => {
            this.teamChatUi?.setTeamState?.(team || null);
          }),
          onTeamChat: msg => this.guardMultiplayer("teamChat", () => {
            this.teamChatUi?.addMessage?.(msg);
          }),
          onTeamError: msg => this.guardMultiplayer("teamError", () => {
            this.teamChatUi?.setError?.(msg?.message || msg?.error || "Team action failed.");
          }),
          onSnapshot: msg => this.guardMultiplayer("snapshot", () => this.applyCoopSnapshot(msg)),
          onPlayerJoin: player => this.guardMultiplayer("playerJoin", () => {
            if (player?.id && player.id !== this.multiplayer?.playerId) {
              this.remotePlayers?.addOrUpdatePlayer?.(player, this.multiplayer?.playerId);
              this.showCoopToast(`${player.name || "A classmate"} entered ${this.map?.name || "the map"}.`);
            }
            this.refreshMultiplayerUI();
          }),
          onPlayerLeave: msg => this.guardMultiplayer("playerLeave", () => {
            if (msg?.playerId) {
              this.remotePlayers?.removePlayer?.(msg.playerId);
            }
            this.refreshMultiplayerUI();
          }),
          onPlayerAttack: msg => this.guardMultiplayer("playerAttack", () => {
            if (msg?.playerId && msg.playerId !== this.multiplayer?.playerId) {
              this.remotePlayers?.triggerAttack?.(msg.playerId, msg.yaw, msg.weapon);
            }
          }),
          onPlayerMagic: msg => this.guardMultiplayer("playerMagic", () => {
            if (msg?.playerId && msg.playerId !== this.multiplayer?.playerId) {
              this.remotePlayers?.triggerMagic?.(msg);
            }
          }),
          onPlayerEmote: msg => this.guardMultiplayer("playerEmote", () => {
            if (!msg?.playerId) return;
            this.remotePlayers?.triggerEmote?.(msg.playerId, msg.emote);
            if (msg.playerId !== this.multiplayer?.playerId) {
              const label = (typeof MP_EMOTES !== "undefined" && MP_EMOTES?.[msg.emote]?.text) || msg.emote;
              this.showCoopToast(`${msg.playerName || "Classmate"}: ${label}`);
            }
          }),
          onMissionPass: msg => this.guardMultiplayer("missionPass", () => {
            if (msg?.playerName) {
              this.showCoopToast(`${msg.playerName} passed ${msg.taskTitle || "an AWS mission"}!`, "mission");
            }
          }),
          onMonsterDamaged: evt => this.guardMultiplayer("monsterDamaged", () => this.onCoopMonsterDamaged(evt)),
          onMonsterKilled: evt => this.guardMultiplayer("monsterKilled", () => this.onCoopMonsterKilled(evt)),
          onMonsterAttack: evt => this.guardMultiplayer("monsterAttack", () => this.onCoopMonsterAttack(evt)),
          onMonsterRespawn: evt => this.guardMultiplayer("monsterRespawn", () => this.onCoopMonsterRespawn(evt)),
        },
      });
      // Keep local character display name and Co-op display name in sync on startup
      if (this.displayName) {
        this.multiplayer.setDisplayName(this.displayName);
      } else if (this.multiplayer.displayName) {
        this.displayName = this.multiplayer.displayName;
      }
      if (this.heroColor) {
        this.multiplayer.setHeroColor?.(this.heroColor);
      }
    } catch (error) {
      this.multiplayer = null;
      this.mpSafeMode = true;
      console.warn("[Co-op] disabled during init; continuing standalone:", error?.message || error);
    }
  }

  updateMultiplayerConnection() {
    if (this.sessionLocked || !this.multiplayer || this.mpSafeMode || this.standaloneForced) return;
    const hasAuth = Boolean(this.getAuthToken());
    if (!hasAuth || !this.multiplayer.isPreferenceEnabled()) {
      if (this.multiplayer.welcomed || this.multiplayer.connecting) {
        this.multiplayer.disconnect();
      }
      this.refreshMultiplayerUI();
      return;
    }
    if (!this.multiplayer.welcomed && !this.multiplayer.connecting &&
        !this.multiplayer.idlePaused && !this.multiplayer.closedBySchedule &&
        !this.multiplayer.disabledByAdmin && !this.multiplayer.replacedBySession) {
      this.multiplayer.connect(this.getMultiplayerLocalState() || {}).catch(() => {});
    }
    this.refreshMultiplayerUI();
  }

  setupMultiplayerUI() {
    const mpBtn = document.getElementById("mp-button");
    const mpDialog = document.getElementById("mp-dialog");
    const mpForm = document.getElementById("mp-form");
    const mpClose = document.getElementById("mp-close");
    const mpCloseX = document.getElementById("mp-close-x");
    if (!this.multiplayer && !this.standaloneForced) {
      if (mpBtn) mpBtn.hidden = true;
      return;
    }
    if (mpBtn) {
      mpBtn.hidden = false;
      mpBtn.onclick = () => this.openMultiplayerDialog();
    }
    const closeMp = () => {
      mpDialog?.close?.();
      this._restoreKeyboardAfterOverlay?.();
    };
    if (mpClose) mpClose.onclick = closeMp;
    if (mpCloseX) mpCloseX.onclick = closeMp;
    if (mpDialog) mpDialog.addEventListener?.("close", () => this._restoreKeyboardAfterOverlay?.());
    if (mpForm) mpForm.onsubmit = event => this.submitMultiplayerDialog(event);
    for (const radioId of ["mp-mode-coop", "mp-mode-solo"]) {
      const radio = document.getElementById(radioId);
      if (radio) radio.addEventListener?.("change", () => this.syncMultiplayerModeForm());
    }
    if (!this._mpActivityBound && this.multiplayer) {
      this._mpActivityBound = true;
      document.addEventListener?.("visibilitychange", () => {
        if (!this.sessionLocked && !this.mpSafeMode && !this.standaloneForced) {
          this.multiplayer?.handleVisibilityChange?.(document.hidden, () => this.getMultiplayerLocalState() || {});
        }
      });
      const wakeFromIdle = () => {
        if (!this.sessionLocked && !this.mpSafeMode && !this.standaloneForced && this.multiplayer?.idlePaused && !document.hidden) {
          this.multiplayer.resumeFromIdle(this.getMultiplayerLocalState() || {});
        }
      };
      window.addEventListener?.("keydown", wakeFromIdle, { passive: true });
      window.addEventListener?.("pointerdown", wakeFromIdle, { passive: true });
    }
    this.refreshMultiplayerRoomControls();
    this.refreshMultiplayerUI();
  }

  refreshMultiplayerUI() {
    const mpBtn = document.getElementById("mp-button");
    const mpStatus = document.getElementById("mp-dialog-status");
    const mpRoster = document.getElementById("mp-roster");
    if (!this.multiplayer && !this.standaloneForced) {
      if (mpBtn) mpBtn.hidden = true;
      return;
    }
    const active = Boolean(!this.sessionLocked && !this.mpSafeMode && !this.standaloneForced && this.multiplayer?.isCoopActive?.());
    const connecting = Boolean(!this.sessionLocked && !this.mpSafeMode && !this.standaloneForced && this.multiplayer?.connecting);
    const count = active
      ? Math.max(this.multiplayer.onlinePlayers.size, this.multiplayer.mapPlayerCount || 0)
      : 0;
    const isSafeSolo = Boolean(this.standaloneForced || this.mpSafeMode);
    if (mpBtn) {
      mpBtn.hidden = false;
      mpBtn.classList?.toggle?.("is-connected", active);
      mpBtn.classList?.toggle?.("is-connecting", connecting && !active);
      mpBtn.classList?.toggle?.("is-safe-solo", isSafeSolo);
      const inactiveLabel = this.standaloneForced
        ? Game.tr("nav.soloMode", null, "Solo Mode")
        : (this.sessionLocked || this.multiplayer?.replacedBySession)
          ? "Co-op: Elsewhere"
          : this.mpSafeMode
            ? Game.tr("mp.btnSafeSolo", null, "Co-op: Safe Solo")
            : this.multiplayer?.disabledByAdmin
              ? Game.tr("mp.btnSoloPaused", null, "Solo Mode (Paused)")
              : !this.multiplayer?.isPreferenceEnabled?.()
                ? Game.tr("nav.soloMode", null, "Solo Mode")
                : this.multiplayer?.closedBySchedule
                  ? Game.tr("mp.btnClosed", null, "Co-op: Closed")
                  : this.multiplayer?.idlePaused
                    ? Game.tr("mp.btnPaused", null, "Co-op: Paused")
                    : Game.tr("mp.btnStandby", null, "Co-op: Standby");
      mpBtn.textContent = active
        ? Game.tr("mp.btnOnline", { count }, `Co-op: ${count} Online`)
        : connecting
          ? Game.tr("mp.btnJoining", null, "Co-op: Joining...")
          : inactiveLabel;
    }
    if (mpStatus) {
      if (this.standaloneForced) {
        mpStatus.classList?.remove?.("is-error");
        mpStatus.textContent = Game.tr("mp.statusSoloForced", null, "Single-Player mode (?solo=1) is active. Remove ?solo=1 from the URL to switch to Co-op Multiplayer.");
      } else if (this.mpSafeMode) {
        mpStatus.classList?.remove?.("is-error");
        mpStatus.textContent = Game.tr("mp.statusSafeSolo", null, "Switched to Safe Solo after repeated Co-op errors. Select Co-op Multiplayer and click Save & Connect to retry.");
      } else if (this.multiplayer?.lastJoinError?.nameRejected) {
        mpStatus.classList?.add?.("is-error");
        mpStatus.textContent = this.multiplayer.lastJoinError.message;
      } else if (active) {
        mpStatus.classList?.remove?.("is-error");
        mpStatus.textContent = Game.tr(
          "mp.statusConnected",
          { room: this.multiplayer.roomId, name: this.multiplayer.displayName || "Warrior" },
          `Connected to Co-op room "${this.multiplayer.roomId}" as ${this.multiplayer.displayName || "Warrior"}.`,
        );
      } else if (!this.multiplayer?.isPreferenceEnabled?.()) {
        mpStatus.classList?.remove?.("is-error");
        mpStatus.textContent = Game.tr("mp.statusSolo", null, "Playing in Single-Player (Solo) mode. Your AWS missions and marks save normally.");
      } else {
        mpStatus.classList?.remove?.("is-error");
        mpStatus.textContent = Game.tr("mp.statusDefault", null, "Co-op Multiplayer is selected. Sign in to join classmates in the shared 3D world.");
      }
    }
    if (mpRoster) {
      const items = [];
      if (active) {
        for (const peer of this.multiplayer.onlinePlayers.values()) {
          const li = document.createElement("li");
          const meTag = peer.id === this.multiplayer.playerId ? Game.tr("mp.rosterYou", null, " (You)") : "";
          li.textContent = `${peer.name || peer.id}${meTag} · ${peer.hero || "daodun"}`;
          items.push(li);
        }
      }
      if (!items.length) {
        const li = document.createElement("li");
        li.textContent = active
          ? Game.tr("mp.rosterExploring", null, "Exploring this map...")
          : Game.tr("mp.rosterNotConnected", null, "Not connected to Co-op room.");
        items.push(li);
      }
      mpRoster.replaceChildren(...items);
    }
  }

  refreshMultiplayerRoomControls() {
    if (!this.multiplayer) return;
    const lockedBox = document.getElementById("mp-room-locked");
    const lockedName = document.getElementById("mp-room-locked-name");
    const roomSelect = document.getElementById("mp-room-select");
    const roomInput = document.getElementById("mp-room-input");
    const roomLabel = document.getElementById("mp-room-label");
    const cfg = this.multiplayer.serverConfig || {};
    const mode = cfg.roomSelectionMode || "open";
    const allowed = Array.isArray(cfg.allowedRooms) && cfg.allowedRooms.length
      ? cfg.allowedRooms
      : [this.multiplayer.getRoomId()];
    const currentRoom = this.multiplayer.getRoomId();
    const roomStatusById = new Map((Array.isArray(cfg.rooms) ? cfg.rooms : []).map(r => [r.roomId, r]));

    if (mode === "locked") {
      if (lockedBox) lockedBox.hidden = false;
      if (lockedName) lockedName.textContent = allowed[0];
      if (roomSelect) roomSelect.hidden = true;
      if (roomInput) roomInput.hidden = true;
      if (roomLabel) roomLabel.htmlFor = "mp-room-input";
    } else if (mode === "picker" && roomSelect) {
      if (lockedBox) lockedBox.hidden = true;
      if (roomInput) roomInput.hidden = true;
      roomSelect.hidden = false;
      if (roomLabel) roomLabel.htmlFor = "mp-room-select";
      const options = allowed.map(rid => {
        const opt = document.createElement("option");
        opt.value = rid;
        const info = roomStatusById.get(rid);
        let tag = "";
        if (info?.state === "RUNNING") tag = " (Live)";
        else if (info?.state === "SUSPENDED" || info?.state === "SUSPENDING" || info?.state === "PENDING") tag = " (Standby)";
        else if (info?.state === "NONE") tag = " (Empty)";
        opt.textContent = `${rid}${tag}`;
        return opt;
      });
      roomSelect.replaceChildren(...options);
      roomSelect.value = allowed.includes(currentRoom) ? currentRoom : allowed[0];
    } else {
      if (lockedBox) lockedBox.hidden = true;
      if (roomSelect) roomSelect.hidden = true;
      if (roomInput) {
        roomInput.hidden = false;
        roomInput.value = currentRoom;
      }
      if (roomLabel) roomLabel.htmlFor = "mp-room-input";
    }
  }

  syncMultiplayerModeForm() {
    const coopRadio = document.getElementById("mp-mode-coop");
    const soloRadio = document.getElementById("mp-mode-solo");
    const coopOptions = document.getElementById("mp-coop-options");
    const saveBtn = document.getElementById("mp-save");
    const coopSelected = !this.standaloneForced && Boolean(coopRadio?.checked);
    coopRadio?.closest?.(".mp-mode-option")?.classList?.toggle?.("is-selected", coopSelected);
    soloRadio?.closest?.(".mp-mode-option")?.classList?.toggle?.("is-selected", !coopSelected);
    if (coopOptions) coopOptions.hidden = !coopSelected;
    if (saveBtn) {
      saveBtn.textContent = this.standaloneForced
        ? "Single-Player Active"
        : coopSelected
          ? "Save & Connect"
          : "Switch to Single-Player";
    }
  }

  openMultiplayerDialog() {
    const dialog = document.getElementById("mp-dialog");
    if (!dialog || (!this.multiplayer && !this.standaloneForced)) return;
    const coopRadio = document.getElementById("mp-mode-coop");
    const soloRadio = document.getElementById("mp-mode-solo");
    const nameInput = document.getElementById("mp-display-name");
    const saveBtn = document.getElementById("mp-save");
    const roomField = document.getElementById("mp-room-field");
    const mpStatus = document.getElementById("mp-dialog-status");
    if (this.multiplayer) this.multiplayer.lastJoinError = null;
    mpStatus?.classList?.remove?.("is-error");
    if (this.standaloneForced) {
      if (coopRadio) {
        coopRadio.checked = false;
        coopRadio.disabled = true;
      }
      if (soloRadio) {
        soloRadio.checked = true;
        soloRadio.disabled = true;
      }
      if (nameInput) nameInput.disabled = true;
      if (saveBtn) saveBtn.disabled = true;
      if (roomField) roomField.hidden = true;
      this.syncMultiplayerModeForm();
      this.refreshMultiplayerUI();
      if (!dialog.open) dialog.showModal?.();
      return;
    }
    const pref = this.multiplayer.isPreferenceEnabled();
    if (coopRadio) {
      coopRadio.disabled = false;
      coopRadio.checked = pref;
    }
    if (soloRadio) {
      soloRadio.disabled = false;
      soloRadio.checked = !pref;
    }
    if (nameInput) {
      nameInput.disabled = false;
      nameInput.value = this.multiplayer.displayName || this.multiplayer.getDisplayName();
    }
    if (saveBtn) saveBtn.disabled = false;
    if (roomField) roomField.hidden = false;
    this.syncMultiplayerModeForm();
    this.refreshMultiplayerRoomControls();
    this.refreshMultiplayerUI();
    if (!dialog.open) dialog.showModal?.();
    this.multiplayer.fetchStatus().then(() => {
      this.refreshMultiplayerRoomControls();
      this.refreshMultiplayerUI();
    }).catch(() => {});
  }

  async submitMultiplayerDialog(event) {
    event?.preventDefault?.();
    if (!this.multiplayer || this.standaloneForced) {
      document.getElementById("mp-dialog")?.close?.();
      return false;
    }
    const coopRadio = document.getElementById("mp-mode-coop");
    const nameInput = document.getElementById("mp-display-name");
    const roomSelect = document.getElementById("mp-room-select");
    const roomInput = document.getElementById("mp-room-input");
    const saveBtn = document.getElementById("mp-save");
    const mpStatus = document.getElementById("mp-dialog-status");
    const enabled = Boolean(coopRadio?.checked);

    this.multiplayer.lastJoinError = null;
    mpStatus?.classList?.remove?.("is-error");

    if (!enabled) {
      this.multiplayer.setPreferenceEnabled(false);
      this.multiplayer.disconnect();
      this.refreshMultiplayerUI();
      document.getElementById("mp-dialog")?.close?.();
      this.showCoopToast?.("Switched to Single-Player (Solo) mode.");
      return true;
    }

    const validation = validateDisplayNameInput(nameInput?.value ?? "");
    if (!validation.ok) {
      this.multiplayer.lastJoinError = {
        status: 400,
        message: validation.error,
        nameRejected: true,
        nameRateLimited: false,
        nameLocked: false,
        displayName: this.multiplayer.displayName || "",
      };
      this.refreshMultiplayerUI();
      nameInput?.focus?.();
      return false;
    }

    this.multiplayer.setPreferenceEnabled(true);
    const mode = this.multiplayer.serverConfig?.roomSelectionMode;
    if (mode === "picker" && roomSelect && !roomSelect.hidden) {
      this.multiplayer.setRoomId(roomSelect.value);
    } else if (mode === "locked") {
      const lockedRoom = this.multiplayer.serverConfig?.allowedRooms?.[0] || this.multiplayer.getRoomId();
      this.multiplayer.setRoomId(lockedRoom);
    } else if (roomInput && !roomInput.hidden) {
      this.multiplayer.setRoomId(roomInput.value);
    }

    this.mpSafeMode = false;
    this.mpGuard?.reset?.();
    if (saveBtn) saveBtn.disabled = true;
    let connected = false;
    try {
      connected = await this.multiplayer.connect(this.getMultiplayerLocalState() || {}, {
        displayName: validation.normalized,
      });
    } catch {
      connected = false;
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }

    if (!connected && this.multiplayer.lastJoinError?.nameRejected) {
      if (mpStatus) {
        mpStatus.classList?.add?.("is-error");
        mpStatus.textContent = this.multiplayer.lastJoinError.message;
      }
      this.refreshMultiplayerUI();
      nameInput?.focus?.();
      return false;
    }

    if (this.multiplayer.displayName) {
      if (nameInput) nameInput.value = this.multiplayer.displayName;
      if (connected) {
        this.displayName = this.multiplayer.displayName;
        this.characterProfile = saveCharacterProfile({
          name: this.displayName,
          heroId: this.hero || DEFAULT_HERO,
          colorId: this.heroColorId || "original",
        });
      }
    }
    this.refreshMultiplayerUI();
    document.getElementById("mp-dialog")?.close?.();
    return true;
  }

  showCoopToast(text, tone = "info") {
    if (!text) return;
    // Defer visual toast clutter while blocking modal dialogs are open.
    if (document.querySelector?.("dialog[open]")) return;
    if (typeof document.ariaNotify === "function") {
      try {
        document.ariaNotify(text);
      } catch {}
    }
    const container = document.getElementById("mp-toasts");
    if (!container) return;
    while (container.children.length >= 4) {
      container.firstChild?.remove?.();
    }
    const toast = document.createElement("div");
    toast.className = `mp-toast${tone === "mission" ? " is-mission" : ""}`;
    toast.textContent = text;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove?.(), 260);
    }, 3600);
  }

  syncMultiplayerEquipState(force = false) {
    this.guardMultiplayer?.("equipState", () => {
      if (force && this.multiplayer) this.multiplayer._lastDiscreteKey = "";
      const localMpState = this.getMultiplayerLocalState?.();
      if (localMpState) this.multiplayer?.sendState?.(localMpState);
    });
  }

  findClearLocalSpawn(anchor = this.map?.spawn) {
    const map = this.map;
    const def = Array.isArray(map?.spawn) ? map.spawn : [0, 20];
    const limit = map?.limit ?? 165;
    const ax = Number.isFinite(Number(anchor?.[0])) ? Math.max(-limit, Math.min(limit, Number(anchor[0]))) : def[0];
    const az = Number.isFinite(Number(anchor?.[1])) ? Math.max(-limit, Math.min(limit, Number(anchor[1]))) : def[1];
    const peers = this.remotePlayers?.players ? [...this.remotePlayers.players.values()] : [];
    const canStep = (x, z) => (this.world?.canWalk ? this.world.canWalk(x, z) : true);
    const isClear = (cx, cz, spacing, requireSafe) => (
      canStep(cx, cz) &&
      (!requireSafe || !map || isSafePosition(map, cx, cz)) &&
      peers.every(p => Math.hypot(cx - p.x, cz - p.z) >= spacing)
    );
    if (isClear(ax, az, 4.5, false)) return [ax, az];
    const anchorSafe = map ? isSafePosition(map, ax, az) : false;
    for (const [spacing, requireSafe] of [[4.5, anchorSafe], [2.5, anchorSafe], [2.5, false]]) {
      for (const [r, slots] of [[5.5, 8], [9.5, 12], [13.5, 16], [17.5, 20], [22, 24]]) {
        for (let i = 0; i < slots; i += 1) {
          const angle = (i / slots) * Math.PI * 2;
          const cx = Math.max(-limit, Math.min(limit, ax + Math.cos(angle) * r));
          const cz = Math.max(-limit, Math.min(limit, az + Math.sin(angle) * r));
          if (isClear(cx, cz, spacing, requireSafe)) return [cx, cz];
        }
      }
    }
    return [ax, az];
  }

  applyCoopSpawnPosition(spawnPosition, mapId = this.map?.id) {
    if (!spawnPosition) return false;
    const sx = Number(spawnPosition.x);
    const sz = Number(spawnPosition.z);
    if (!Number.isFinite(sx) || !Number.isFinite(sz)) return false;
    if (this.world?.canWalk && !this.world.canWalk(sx, sz)) return false;
    const gateAtSpawn = nearbyGate(this.map, sx, sz);
    const spawnRefY = gateAtSpawn ? (Number.isFinite(gateAtSpawn.y) ? gateAtSpawn.y : 0) : 20;
    const sy = Number.isFinite(Number(spawnPosition.y))
      ? Math.max(0, Number(spawnPosition.y))
      : (this.getGroundHeight?.(sx, sz, spawnRefY)?.y ?? 0);
    const controller = this.player?.GetComponent?.("BasicCharacterController");
    if (!this.player || !controller?._target?.position) {
      this._pendingCoopSpawn = { x: sx, y: sy, z: sz, mapId: mapId || "village" };
      this.player?.SetPosition?.(new THREE.Vector3(sx, sy, sz));
      return false;
    }
    this._pendingCoopSpawn = null;
    this._coopSpawnApplied = { x: sx, y: sy, z: sz, mapId: mapId || this.map?.id || "village" };
    const yOffset = controller._heroProfile?.yOffset || 0;
    controller._target.position.set(sx, sy + yOffset, sz);
    controller._position?.set?.(sx, sy, sz);
    controller._velocity?.set?.(0, 0, 0);
    controller.jumpY = sy;
    controller._groundY = sy;
    controller.jumpVy = 0;
    controller.jumpGrounded = true;
    this.player.SetPosition(controller._position || new THREE.Vector3(sx, sy, sz));
    this.physics?.setPlayerFeetPosition?.(sx, sy, sz);
    this._cameraSmoothY = sy;
    const gate = nearbyGate(this.map, this.player._position);
    this.enteredGate = gate && Math.hypot(this.player._position.x - gate.x, this.player._position.z - gate.z) < 4
      ? gate : null;
    this.syncMultiplayerEquipState(true);
    return true;
  }

  applyCoopSnapshot(snapshot) {
    if (!snapshot || snapshot.mapId !== this.map?.id) return;
    this.remotePlayers?.syncPlayers?.(snapshot.players || [], this.multiplayer?.playerId);
    for (const m of snapshot.monsters || []) {
      const actor = this.enemies?.[m.id];
      const npc = actor?.GetComponent?.("NPCController");
      if (npc) npc._mpServerState = { ...(npc._mpServerState || {}), ...m };
      const health = actor?.GetComponent?.("HealthComponent");
      if (health) {
        if (Number.isFinite(Number(m.maxHp))) health._maxHealth = Math.max(1, m.maxHp);
        health._health = m.alive ? Math.max(1, Number(m.hp) || 1) : 0;
      }
    }
    if (document.getElementById("mp-dialog")?.open) {
      this.refreshMultiplayerUI();
    }
  }

  onCoopMonsterDamaged(evt) {
    if (!evt || evt.mapId !== this.map?.id) return;
    const actor = this.enemies?.[evt.monsterId];
    if (!actor) return;
    const npc = actor.GetComponent?.("NPCController");
    const health = actor.GetComponent?.("HealthComponent");
    if (npc) {
      npc._mpServerState = { ...(npc._mpServerState || {}), hp: evt.hp, maxHp: evt.maxHp, alive: evt.hp > 0 };
    }
    if (health) {
      if (Number.isFinite(Number(evt.maxHp))) health._maxHealth = Math.max(1, evt.maxHp);
      if (evt.hp > 0) health._health = evt.hp;
    }
    if (evt.attackerId !== this.multiplayer?.playerId && npc?._target && this.feedback?.show) {
      const pos = actor._position.clone().add(new THREE.Vector3(0, 7, 0));
      this.feedback.show(pos, String(evt.damage), "#9cf2ff");
      this.feedback.flash(npc._target);
      this.sound?.play?.("hit");
    }
  }

  onCoopMonsterKilled(evt) {
    if (!evt || evt.mapId !== this.map?.id) return;
    const actor = this.enemies?.[evt.monsterId];
    const health = actor?.GetComponent?.("HealthComponent");
    const npc = actor?.GetComponent?.("NPCController");
    if (npc) {
      npc._mpServerState = { ...(npc._mpServerState || {}), hp: 0, alive: false, state: "death" };
    }
    if (health) {
      health._health = 0;
    }
    npc?._OnDeath?.();

    const localId = this.multiplayer?.playerId;
    const contributors = Array.isArray(evt.contributors) ? evt.contributors : [];
    if (localId && contributors.includes(localId)) {
      this.defeated++;
      const defEl = document.getElementById("defeated");
      if (defEl) defEl.textContent = this.defeated;
      const pos = actor?._position || new THREE.Vector3(evt.x || 0, evt.y || 0, evt.z || 0);
      if (contributors.length > 1 && this.feedback?.show) {
        this.feedback.show(pos.clone().add(new THREE.Vector3(0, 9.2, 0)), "CO-OP KILL!", "#5cf2ff");
      }
      this.juice?.triggerHitstop?.(typeof HITSTOP_PRESETS !== "undefined" ? HITSTOP_PRESETS.kill : 65);
      this.juice?.triggerCameraKick?.({ amp: 0.78 });
      this.feedback?.showHitConfirm?.("ko", Game.tr("combat.hitKo", null, "KO"));
      this.onMonsterDefeated?.(pos);
      this.grade(health?.deathGradeBatch);
      if (evt.boss) this.rewardBoss();
    }
  }

  onCoopMonsterRespawn(evt) {
    if (!evt || evt.mapId !== this.map?.id) return;
    const actor = this.enemies?.[evt.monsterId];
    if (!actor) return;
    const npc = actor.GetComponent?.("NPCController");
    if (npc) npc._mpServerState = null;
    this.respawnEnemy(actor, { x: evt.x, y: evt.y, z: evt.z });
    const health = actor.GetComponent?.("HealthComponent");
    if (health && Number.isFinite(Number(evt.maxHp))) {
      health._maxHealth = health._params.maxHealth = health._params.health = evt.maxHp;
      health._health = Number.isFinite(Number(evt.hp)) ? evt.hp : evt.maxHp;
    }
  }

  _syncDomainEnemyVisibility(domainState) {
    if (!Array.isArray(this.enemies)) return;
    const sealing = Boolean(domainState?.worldHidden && domainState.center && domainState.radius > 0);
    const cx = domainState?.center?.x || 0;
    const cz = domainState?.center?.z || 0;
    const radius = Number(domainState?.radius) || 0;
    for (const actor of this.enemies) {
      if (!actor) continue;
      const npc = actor.GetComponent?.("NPCController");
      const health = actor.GetComponent?.("HealthComponent");
      const attack = actor.GetComponent?.("EnemyAttackController");
      const alive = actor._active !== false && Boolean(health?.IsAlive?.());
      if (!sealing || !alive) {
        if (actor._domainHidden) {
          actor._domainHidden = false;
          if (alive && npc?._target) npc._target.visible = true;
        }
        continue;
      }
      const dist = Math.hypot((actor._position?.x || 0) - cx, (actor._position?.z || 0) - cz);
      if (dist > radius) {
        if (npc?._target?.visible || !actor._domainHidden) {
          actor._domainHidden = true;
          if (npc?._target) npc._target.visible = false;
        }
        if (npc?._flyShadow) npc._flyShadow.visible = false;
        if (attack?.ring) attack.ring.visible = false;
        if (attack?.aimLine) attack.aimLine.visible = false;
        if (attack?.superLabel) attack.superLabel.visible = false;
      } else if (actor._domainHidden) {
        actor._domainHidden = false;
        if (npc?._target) npc._target.visible = true;
      }
    }
  }

  onCoopMonsterAttack(evt) {
    if (!evt || evt.mapId !== this.map?.id) return;
    const actor = this.enemies?.[evt.monsterId];
    if (!actor || actor._active === false) return;
    const npc = actor.GetComponent?.("NPCController");
    const enemyAttack = actor.GetComponent?.("EnemyAttackController");
    const health = actor.GetComponent?.("HealthComponent");
    if (!npc || !health?.IsAlive()) return;

    const distToLocal = this.player ? actor._position.distanceTo(this.player._position) : Infinity;
    const cue = { Yeti: "yeti", Cactus: "cactus", Bat: "bat" }[npc.kind];
    if (cue && distToLocal < 42) this.sound?.play?.(cue, distToLocal);
    npc._stateMachine?.SetState?.("attack");
    if (enemyAttack?.ring) {
      enemyAttack.remaining = 0.45;
      enemyAttack.ring.position.set(actor._position.x, (actor._position.y || 0) + 0.12, actor._position.z);
      enemyAttack.ring.visible = true;
    }

    if (evt.ranged && evt.origin && evt.aim) {
      const origin = {
        x: evt.origin.x,
        y: Number.isFinite(Number(evt.origin.y)) ? Number(evt.origin.y) : (actor._position.y || 0),
        z: evt.origin.z,
      };
      const aim = {
        x: evt.aim.x,
        y: Number.isFinite(Number(evt.aim.y)) ? Number(evt.aim.y) : (this.player?._position?.y || 0),
        z: evt.aim.z,
      };
      const fired = evt.elite && this.spikes?.fireFan
        ? this.spikes.fireFan(origin, aim, evt.damage, actor)
        : this.spikes?.fire?.(origin, aim, evt.damage, actor);
      if (fired && distToLocal < 42) this.sound?.play?.("spike", distToLocal);
      return;
    }

    if (evt.targetPlayerId && evt.targetPlayerId === this.multiplayer?.playerId &&
        this.player?.GetComponent?.("HealthComponent")?.IsAlive?.() &&
        !this.isInVoiceTask?.() &&
        !isSafePosition(this.map, this.player._position.x, this.player._position.z) &&
        distToLocal <= (npc.profile?.reach || 5.5) + 2) {
      const chill = Boolean(evt.elite && this.map?.id === "mountains");
      if (chill) {
        this.magicEffects?.spawn?.("ward", actor._position, { range: npc.profile.reach, duration: 0.6, color: npc.profile.color, cinematic: false, ownerId: "enemy" }, 1);
      }
      this.player.Broadcast({
        topic: "health.damage",
        value: Number(evt.damage) || npc.profile?.damage || 6,
        attacker: actor,
        chill,
      });
    }
  }
}

const game = new Game();
game.start().catch(error => game.fail(error));
