export const OUTAGE_SITES = {
  village: [],
  mountains: [],
  desert: [],
  dungeon: [],
};

export const OUTAGE_RADIUS = 28;
export const OUTAGE_DURATION = 45;
export const OUTAGE_COOLDOWN = 0;
export const SURGE_DURATION = 25;

export function environmentModifier(mapId, position) {
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) {
    return { id: null, label: "", speedMultiplier: 1, attackSpeedMultiplier: 1, healPerSecond: 0 };
  }
  if (mapId === "mountains" && position.z < -35) {
    return {
      id: "tailwind",
      label: "Glacial Tailwind (+20% Speed)",
      speedMultiplier: 1.2,
      attackSpeedMultiplier: 1,
      healPerSecond: 0,
    };
  }
  if (mapId === "desert" && Math.hypot(position.x - 45, position.z + 35) <= 20) {
    return {
      id: "oasis",
      label: "Sunspire Oasis (+4 HP/s)",
      speedMultiplier: 1,
      attackSpeedMultiplier: 1,
      healPerSecond: 4,
    };
  }
  if (mapId === "dungeon" && Math.hypot(position.x, position.z) <= 18) {
    return {
      id: "overclock",
      label: "Vault Overclock (+20% Haste)",
      speedMultiplier: 1.15,
      attackSpeedMultiplier: 1.2,
      healPerSecond: 0,
    };
  }
  return { id: null, label: "", speedMultiplier: 1, attackSpeedMultiplier: 1, healPerSecond: 0 };
}

export class WorldEvents {
  constructor({ random = Math.random } = {}) {
    this.random = random;
    this.reset();
  }

  reset() {
    this.outage = null;
    this.surge = 0;
    this.healCarry = 0;
    this.activeZone = { id: null, label: "", speedMultiplier: 1, attackSpeedMultiplier: 1, healPerSecond: 0 };
  }

  get speedMultiplier() {
    return this.activeZone.speedMultiplier || 1;
  }

  get attackSpeedMultiplier() {
    return this.activeZone.attackSpeedMultiplier || 1;
  }

  recordKill() {
    return { resolved: false, progressed: false };
  }

  update(dt, mapId, playerPos) {
    if (!Number.isFinite(dt) || dt <= 0) return { started: null, expired: null, heal: 0 };
    this.activeZone = environmentModifier(mapId, playerPos);
    let heal = 0;
    if (this.activeZone.healPerSecond > 0) {
      this.healCarry += this.activeZone.healPerSecond * dt;
      heal = Math.floor(this.healCarry);
      this.healCarry -= heal;
    } else {
      this.healCarry = 0;
    }
    return { started: null, expired: null, heal };
  }
}
