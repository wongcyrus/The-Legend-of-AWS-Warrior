import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dataRoot = existsSync(join(here, "game-data", "maps.js"))
  ? join(here, "game-data")
  : join(here, "..", "..", "web-game", "v2");

function moduleUrl(file) {
  return pathToFileURL(join(dataRoot, file)).href;
}

const [layoutMod, mapsMod, monstersMod, spawningMod] = await Promise.all([
  import(moduleUrl("layout.js")),
  import(moduleUrl("maps.js")),
  import(moduleUrl("monsters.js")),
  import(moduleUrl("spawning.js")),
]);

export const { BOSS, CHESTS, createScenery, isWalkable } = layoutMod;
export const {
  MAPS,
  isMapWalkable,
  isSafePosition,
  isMagicWaveClear,
  evaluateSurfaceHeight,
  getRampFootPoint,
  isInsidePlatformOrRampFootprint,
} = mapsMod;
export const { MONSTERS, monsterFor, superMonsterProfile } = monstersMod;
export const { findMonsterSpawn } = spawningMod;
