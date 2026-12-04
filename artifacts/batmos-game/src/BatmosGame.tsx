import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import StorePanel, {
  type FarmKind,
  type MarketGood,
  type MarketInventory,
  type MarketOffer,
} from './StorePanel';
import { BackpackPanel, StoragePanel } from './InventoryPanels';
import HarborSalePanel from './HarborSalePanel';
import { HARBOR_SALE_CONTRACTS } from './harbor-market';
import {
  RESOURCE_GOODS,
  STORAGE_BUILD_COST,
  countResources,
  createEmptyResources,
  createEmptyStorages,
  getBackpackCapacity,
  getBackpackUpgradeCost,
  getStorageUpgradeCost,
  getStorageCapacity,
  STORAGE_GOODS,
  type ResourceCounts,
  type StorageCollection,
  type StorageKind,
  type StorageRecord,
  type StorageTransferDirection,
} from './inventory-system';
import WorldMap, { type WorldMapPoint, type WorldMapSnapshot } from './WorldMap';
import {
  addWaterwaysToTerrain,
  buildWorldInfrastructure,
  disposeWorldInfrastructure,
  getWorldSurfaceHeightAt,
  HARBOR_SAFE_ZONE_RADIUS,
  isNearWorldRoad,
  isInsideHarborSafeZone,
  type WorldInfrastructureLayout,
} from './worldInfrastructure';
import {
  animateWoodenDoor,
  createWoodenDoor,
  disposeWoodenDoor,
  isBlockedByWoodenDoor,
  WOODEN_DOOR_COST,
  WOODEN_DOOR_DEPTH,
  WOODEN_DOOR_HEIGHT,
  WOODEN_DOOR_WIDTH,
  type WoodenDoor,
} from './woodenDoor';

// ══════════════════════════════════════════════════════════
//  PLAYABLE CHARACTERS AND ANIMALS
// ══════════════════════════════════════════════════════════
const ANIMALS = {
  deer:    { nameAr:'غزال',   nameEn:'Deer',    icon:'🦌', eyeH:1.0,  speed:7,  runSpeed:14, diet:'herb', bodyHex:0xc8a060, desc:'عاشب سريع، تهرب من المفترسين',        predatedBy:['leopard','lion','tiger'], camDist:5,  camHeight:2.5 },
  rabbit:  { nameAr:'أرنب',  nameEn:'Rabbit',  icon:'🐇', eyeH:0.35, speed:9,  runSpeed:18, diet:'herb', bodyHex:0xd4c09a, desc:'صغير وسريع جداً، خطر دائم يحدق به',   predatedBy:['leopard','lion','tiger'], camDist:3,  camHeight:1.5 },
  leopard: { nameAr:'فهد',   nameEn:'Leopard', icon:'🐆', eyeH:0.9,  speed:10, runSpeed:19, diet:'carn', bodyHex:0xd4a030, desc:'مفترس أنيق وسريع، يتسلق الصخور',       predatedBy:['lion','tiger'],                           camDist:5,  camHeight:2   },
  tiger:   { nameAr:'نمر',   nameEn:'Tiger',   icon:'🐯', eyeH:1.0,  speed:9,  runSpeed:17, diet:'carn', bodyHex:0xe07830, desc:'مفترس ضخم، قوي وذكي',                   predatedBy:[],                                         camDist:7,  camHeight:2.5 },
  lion:    { nameAr:'أسد',   nameEn:'Lion',    icon:'🦁', eyeH:1.1,  speed:8,  runSpeed:15, diet:'carn', bodyHex:0xd4a855, desc:'ملك الغابة، لا يهاب شيئاً',             predatedBy:[],                                         camDist:7,  camHeight:2.5 },
  human:   { nameAr:'مستكشف', nameEn:'Explorer', icon:'🧑', eyeH:1.65, speed:7, runSpeed:13, diet:'omni', bodyHex:0x32766b, desc:'مستكشف بوشاح أحمر وحقيبة ميدانية', predatedBy:['leopard','lion','tiger'], camDist:5, camHeight:2.5 },
} as const;

type AnimalKey = keyof typeof ANIMALS;
const WILDLIFE_KEYS = ['deer', 'rabbit', 'leopard', 'tiger', 'lion'] satisfies readonly AnimalKey[];
type Gender = 'male' | 'female';
type GamePhase = 'booting' | 'playing' | 'dead' | 'mated';
type BotRole = 'predator' | 'prey' | 'mate' | 'neutral';
type BotState = 'wander' | 'flee' | 'chase' | 'attack' | 'idle';
const FARMING_STORAGE_KEY = 'batmos-farming-v1';
const STARTING_COINS = 120;
const FARM_HARVEST_RANGE = 5.5;
const STORAGE_INTERACTION_RANGE = 6.2;
const HARBOR_SALE_INTERACTION_RANGE = 6.2;

const MARKET_OFFERS: MarketOffer[] = [
  { kind: 'wheat', title: 'حقل قمح', category: 'field', price: 30, productionSeconds: 25, yieldGood: 'wheat' },
  { kind: 'corn', title: 'حقل ذرة', category: 'field', price: 35, productionSeconds: 30, yieldGood: 'corn' },
  { kind: 'onion', title: 'حقل بصل', category: 'field', price: 28, productionSeconds: 22, yieldGood: 'onion' },
  { kind: 'apple', title: 'شجرة تفاح', category: 'tree', price: 55, productionSeconds: 45, yieldGood: 'apple' },
  { kind: 'orange', title: 'شجرة برتقال', category: 'tree', price: 60, productionSeconds: 50, yieldGood: 'orange' },
  { kind: 'lemon', title: 'شجرة ليمون', category: 'tree', price: 50, productionSeconds: 40, yieldGood: 'lemon' },
];

const DEFAULT_INVENTORY: MarketInventory = {
  coins: STARTING_COINS,
  wood: 0,
  stone: 0,
  meat: 0,
  wheat: 0,
  corn: 0,
  onion: 0,
  apple: 0,
  orange: 0,
  lemon: 0,
};

const GOOD_NAMES: Record<MarketGood, string> = {
  wood: 'خشب',
  stone: 'حجر',
  meat: 'لحم',
  wheat: 'قمح',
  corn: 'ذرة',
  onion: 'بصل',
  apple: 'تفاح',
  orange: 'برتقال',
  lemon: 'ليمون',
};

// ══════════════════════════════════════════════════════════
//  CONFIG
// ══════════════════════════════════════════════════════════
const CFG = {
  MAP_SIZE: 1600,
  TERRAIN_SEGS: 80,
  TERRAIN_BASE: 2.3,
  TERRAIN_H: 2,
  TERRAIN_COLOR_HEIGHT: 7,
  TREE_COUNT: 200,
  ROCK_COUNT: 54,
  GRASS_PATCH_COUNT: 220,
  FOOD_COUNT: 50,
  WATER_LEVEL: 1.4,
  BOT_COUNT: 14,
  PREDATOR_SIGHT: 55,
  PREDATOR_ATTACK_RANGE: 3.5,
  PREDATOR_ATK_DMG: 18,
  PREDATOR_ATK_RATE: 1.8,
  PREY_FLEE_DIST: 30,
  MATE_INTERACT_DIST: 4.5,
  EAT_RANGE: 3.0,
  WATER_DRINK_RANGE: 6.0,
  EAT_POWER: 10,
  DRINK_POWER: 5,
  QUEST_SURVIVE_SEC: 45,
  JUMP_FORCE: 7.4,
  GRAVITY: -18,
};
const BASE_WORLD_SIZE = 400;
const LOCAL_PLAYER_OWNER_ID = 'local-player';

// ══════════════════════════════════════════════════════════
//  TYPES
// ══════════════════════════════════════════════════════════
interface BotAnimal {
  id: number; mesh: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3;
  role: BotRole; animalKey: AnimalKey; gender: Gender;
  hp: number; alive: boolean; state: BotState;
  targetPos: THREE.Vector3; stateTimer: number; attackTimer: number; animT: number;
  hitTimer: number; stunTimer: number; deathTimer: number; baseScale: number;
}
interface FoodNode {
  id: number; mesh: THREE.Mesh; pos: THREE.Vector3;
  kind: 'grass' | 'meat' | 'berry'; eaten: boolean; respawn: number; respawnable: boolean;
}
type CollectibleAction =
  | { kind: 'food'; foodId: number }
  | { kind: 'farm'; farmId: number }
  | { kind: 'storage'; storageKind: StorageKind }
  | { kind: 'market' };
type CollectButtonTarget = { x: number; y: number; action: CollectibleAction; label: string };

function sameCollectibleAction(left: CollectibleAction, right: CollectibleAction): boolean {
  if (left.kind !== right.kind) return false;
  switch (left.kind) {
    case 'food': return right.kind === 'food' && left.foodId === right.foodId;
    case 'farm': return right.kind === 'farm' && left.farmId === right.farmId;
    case 'storage': return right.kind === 'storage' && left.storageKind === right.storageKind;
    case 'market': return right.kind === 'market';
  }
}
interface QuestStep {
  id: string; textAr: string; target: number; progress: number; done: boolean;
}
interface SurvivalState extends MarketInventory {
  backpackLevel: number;
  storages: StorageCollection;
  power: number;
  phase: GamePhase; animal: AnimalKey; gender: Gender;
  surviveTimer: number; quests: QuestStep[]; allQuestsDone: boolean;
  mateFound: boolean; elapsed: number; attackFlash: number;
  wood: number; stone: number; meat: number; axeEquipped: boolean;
  resourceNotice: string; resourceNoticeTimer: number;
}
interface FarmPlot {
  id: number;
  kind: FarmKind;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  readyAt: number;
  productionSeconds: number;
  ripe: boolean;
}
interface FarmPlacementTarget { x: number; y: number; z: number }
interface SavedFarm { id: number; kind: FarmKind; x: number; z: number; readyAt: number }
interface SavedEconomy {
  inventory: MarketInventory;
  backpackLevel: number;
  storages: StorageCollection;
  farms: SavedFarm[];
}
interface StorageBuildingMesh {
  kind: StorageKind;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  level: number;
}
interface Harvestable {
  id: number; mesh: THREE.Object3D; pos: THREE.Vector3;
  kind: 'tree' | 'rock'; hitsRemaining: number; totalHits: number;
  alive: boolean; hitTimer: number; collisionRadius: number;
  baseRotation: THREE.Euler; baseScale: THREE.Vector3;
}
type BuildingMaterial = 'stone' | 'wood' | 'door';
type BuildingAction = 'place' | 'demolish';
const ROOF_SIZE = 4;
const ROOF_THICKNESS = 0.14;
const ROOF_WOOD_COST = ROOF_SIZE * ROOF_SIZE;
interface BuildingTarget {
  gridX: number; gridZ: number; level: number;
  x: number; y: number; z: number;
}
interface BuildingBlock extends BuildingTarget {
  id: number; material: 'stone' | 'wood'; mesh: THREE.Mesh;
  sizeX: number; sizeY: number; sizeZ: number;
}
interface BuildingDebris {
  mesh: THREE.Mesh; velocity: THREE.Vector3; life: number;
}
type DoorDialog =
  | { mode: 'setup'; target: BuildingTarget; yaw: number }
  | { mode: 'unlock'; doorId: number; action: 'open' | 'close' };
type DoorActionPrompt = {
  doorId: number;
  action: 'open' | 'close';
  isOwner: boolean;
};

// ══════════════════════════════════════════════════════════
//  LOWLAND TERRAIN
// ══════════════════════════════════════════════════════════
const noise2D = createNoise2D();
function terrainH(x: number, z: number): number {
  const baseHeight = CFG.TERRAIN_BASE + (
    noise2D(x / 135, z / 135) * 0.52 +
    noise2D(x / 55, z / 55) * 0.10 +
    noise2D(x / 24, z / 24) * 0.025
  ) * CFG.TERRAIN_H;
  return addWaterwaysToTerrain(baseHeight, x, z, CFG.MAP_SIZE);
}

function normalizeBuildingTarget(target: BuildingTarget, material: BuildingMaterial): BuildingTarget {
  if (material !== 'wood') return target;
  const gridX = Math.round(target.gridX / ROOF_SIZE) * ROOF_SIZE;
  const gridZ = Math.round(target.gridZ / ROOF_SIZE) * ROOF_SIZE;
  return {
    ...target,
    gridX,
    gridZ,
    x:gridX,
    z:gridZ,
    y:terrainH(gridX, gridZ) + target.level + ROOF_THICKNESS / 2,
  };
}

function normalizeDoorTarget(
  target: BuildingTarget,
  yaw: number,
  blocks: BuildingBlock[],
): BuildingTarget {
  const widthRunsAlongX = Math.abs(Math.round(Math.cos(yaw))) === 1;
  const widthGrid = widthRunsAlongX ? target.gridX : target.gridZ;
  const depthGrid = widthRunsAlongX ? target.gridZ : target.gridX;
  const primaryWidthCenter = Math.floor(widthGrid) + 0.5;
  const candidates = [primaryWidthCenter, primaryWidthCenter - 1].map(widthCenter => {
    const gridX = widthRunsAlongX ? widthCenter : Math.round(depthGrid);
    const gridZ = widthRunsAlongX ? Math.round(depthGrid) : widthCenter;
    return {
      gridX,
      gridZ,
      level: 0,
      x: gridX,
      y: terrainH(gridX, gridZ) + WOODEN_DOOR_HEIGHT / 2,
      z: gridZ,
    };
  });
  const doorSizeX = widthRunsAlongX ? WOODEN_DOOR_WIDTH : WOODEN_DOOR_DEPTH;
  const doorSizeZ = widthRunsAlongX ? WOODEN_DOOR_DEPTH : WOODEN_DOOR_WIDTH;
  const preferredTarget = candidates.find(candidate => !blocks.some(block =>
    Math.abs(block.x - candidate.x) < (block.sizeX + doorSizeX) / 2 - 0.01 &&
    Math.abs(block.z - candidate.z) < (block.sizeZ + doorSizeZ) / 2 - 0.01 &&
    candidate.y - WOODEN_DOOR_HEIGHT / 2 < block.y + block.sizeY / 2 - 0.02 &&
    candidate.y + WOODEN_DOOR_HEIGHT / 2 > block.y - block.sizeY / 2 + 0.02,
  ));
  return preferredTarget ?? candidates[0];
}

function isWithinSafeBuildFootprint(
  center: WorldMapPoint,
  x: number,
  z: number,
  footprintRadius = 0,
): boolean {
  return Math.hypot(x - center.x, z - center.z) < HARBOR_SAFE_ZONE_RADIUS + footprintRadius;
}

function getDoorPlacementIssue(
  target: BuildingTarget,
  yaw: number,
  blocks: BuildingBlock[],
  doors: WoodenDoor[],
  safeZoneCenter: WorldMapPoint,
  wood: number,
): string | null {
  const widthRunsAlongX = Math.abs(Math.round(Math.cos(yaw))) === 1;
  const doorSizeX = widthRunsAlongX ? WOODEN_DOOR_WIDTH : WOODEN_DOOR_DEPTH;
  const doorSizeZ = widthRunsAlongX ? WOODEN_DOOR_DEPTH : WOODEN_DOOR_WIDTH;
  const halfDoorX = doorSizeX / 2;
  const halfDoorZ = doorSizeZ / 2;

  if (
    Math.abs(target.x) + halfDoorX > CFG.MAP_SIZE / 2 - 5 ||
    Math.abs(target.z) + halfDoorZ > CFG.MAP_SIZE / 2 - 5
  ) {
    return 'اختر مكاناً داخل حدود العالم';
  }
  if (isWithinSafeBuildFootprint(safeZoneCenter, target.x, target.z, Math.hypot(halfDoorX, halfDoorZ))) {
    return 'لا يمكن البناء داخل المنطقة الآمنة للميناء';
  }
  if (terrainH(target.x, target.z) < CFG.WATER_LEVEL + 0.5) return 'اختر أرضاً جافة لوضع الباب';
  if (wood < WOODEN_DOOR_COST) return `تحتاج ${WOODEN_DOOR_COST} قطع خشب للباب`;

  if (blocks.some(block =>
    Math.abs(block.x - target.x) < (block.sizeX + doorSizeX) / 2 - 0.01 &&
    Math.abs(block.z - target.z) < (block.sizeZ + doorSizeZ) / 2 - 0.01 &&
    target.y - WOODEN_DOOR_HEIGHT / 2 < block.y + block.sizeY / 2 - 0.02 &&
    target.y + WOODEN_DOOR_HEIGHT / 2 > block.y - block.sizeY / 2 + 0.02,
  )) return 'أخلِ مساحة الباب من الطوب المتداخل معه';

  if (doors.some(door => {
    const existingRunsAlongX = Math.abs(Math.round(Math.cos(door.yaw))) === 1;
    const existingSizeX = existingRunsAlongX ? WOODEN_DOOR_WIDTH : WOODEN_DOOR_DEPTH;
    const existingSizeZ = existingRunsAlongX ? WOODEN_DOOR_DEPTH : WOODEN_DOOR_WIDTH;
    return Math.abs(door.x - target.x) < (existingSizeX + doorSizeX) / 2 - 0.01 &&
      Math.abs(door.z - target.z) < (existingSizeZ + doorSizeZ) / 2 - 0.01;
  })) {
    return 'يوجد باب قريب من هذه الفتحة';
  }
  return null;
}

const PLAYER_COLLISION_RADIUS = 0.4;
function isBlockedByHarvestable(
  x: number,
  z: number,
  harvestables: Harvestable[],
  feetY = Number.NEGATIVE_INFINITY,
): boolean {
  return harvestables.some(node => {
    if (!node.alive) return false;
    if (node.kind === 'rock' && feetY >= node.pos.y + node.collisionRadius * 0.6) return false;
    const dx = x - node.pos.x, dz = z - node.pos.z;
    const radius = PLAYER_COLLISION_RADIUS + node.collisionRadius + 0.04;
    return dx*dx + dz*dz < radius*radius;
  });
}

function isBlockedByBuilding(x: number, z: number, feetY: number, blocks: BuildingBlock[]): boolean {
  const playerTop = feetY + 1.9;
  return blocks.some(block => {
    const halfX = block.sizeX / 2, halfY = block.sizeY / 2, halfZ = block.sizeZ / 2;
    const blockBottom = block.y - halfY, blockTop = block.y + halfY;
    if (playerTop <= blockBottom || feetY >= blockTop) return false;
    const closestX = Math.max(block.x - halfX, Math.min(x, block.x + halfX));
    const closestZ = Math.max(block.z - halfZ, Math.min(z, block.z + halfZ));
    const dx = x - closestX, dz = z - closestZ;
    return dx*dx + dz*dz < PLAYER_COLLISION_RADIUS*PLAYER_COLLISION_RADIUS;
  });
}

function moveWithWorldCollision(
  position: THREE.Vector3,
  dx: number,
  dz: number,
  harvestables: Harvestable[],
  buildingBlocks: BuildingBlock[],
  doors: WoodenDoor[],
  eyeHeight: number,
  feetY = position.y - eyeHeight,
): void {
  const distance = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(distance / (PLAYER_COLLISION_RADIUS * 0.5)));
  const stepX = dx / steps, stepZ = dz / steps;
  let x = position.x, z = position.z;
  const isBlocked = (nextX: number, nextZ: number) =>
    isBlockedByHarvestable(nextX, nextZ, harvestables, feetY) ||
    isBlockedByBuilding(nextX, nextZ, feetY, buildingBlocks) ||
    doors.some(door => isBlockedByWoodenDoor(
      door, nextX, nextZ, feetY, feetY + 1.9, PLAYER_COLLISION_RADIUS,
    ));
  for (let i = 0; i < steps; i++) {
    if (!isBlocked(x + stepX, z)) x += stepX;
    if (!isBlocked(x, z + stepZ)) z += stepZ;
  }
  position.x = x;
  position.z = z;
}

function findLandingSurface(
  x: number,
  z: number,
  previousFeetY: number,
  currentFeetY: number,
  buildingBlocks: BuildingBlock[],
  harvestables: Harvestable[],
): number | null {
  if (currentFeetY >= previousFeetY) return null;
  let landingTop: number | null = null;

  for (const block of buildingBlocks) {
    const top = block.y + block.sizeY / 2;
    const overlapsFootprint =
      Math.abs(x - block.x) <= block.sizeX / 2 + PLAYER_COLLISION_RADIUS &&
      Math.abs(z - block.z) <= block.sizeZ / 2 + PLAYER_COLLISION_RADIUS;
    if (
      overlapsFootprint &&
      previousFeetY >= top - 0.02 &&
      currentFeetY <= top &&
      (landingTop === null || top > landingTop)
    ) {
      landingTop = top;
    }
  }

  for (const node of harvestables) {
    if (!node.alive || node.kind !== 'rock') continue;
    const top = node.pos.y + node.collisionRadius * 0.6;
    const overlapsRock = Math.hypot(x - node.pos.x, z - node.pos.z)
      <= node.collisionRadius * 0.72 + PLAYER_COLLISION_RADIUS;
    if (
      overlapsRock &&
      previousFeetY >= top - 0.02 &&
      currentFeetY <= top &&
      (landingTop === null || top > landingTop)
    ) {
      landingTop = top;
    }
  }

  return landingTop;
}

function findBuildingTarget(
  camera: THREE.Camera,
  terrain: THREE.Mesh,
  raycaster: THREE.Raycaster,
  blocks: BuildingBlock[],
  pointer: THREE.Vector2,
): BuildingTarget | null {
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([terrain, ...blocks.map(block => block.mesh)], false);
  const hit = hits[0];
  if (!hit) return null;

  let gridX: number, gridZ: number, level: number;
  if (hit.object === terrain) {
    gridX = Math.round(hit.point.x);
    gridZ = Math.round(hit.point.z);
    level = 0;
  } else {
    const block = blocks.find(item => item.mesh === hit.object);
    if (!block || !hit.face) return null;
    gridX = block.gridX;
    gridZ = block.gridZ;
    level = block.level;
    const normal = hit.face.normal.clone().transformDirection(block.mesh.matrixWorld);
    if (Math.abs(normal.y) > 0.5) {
      level += normal.y > 0 ? 1 : -1;
      if (block.sizeX > 1 || block.sizeZ > 1) {
        gridX = Math.round(hit.point.x);
        gridZ = Math.round(hit.point.z);
      }
    }
    else if (Math.abs(normal.x) >= Math.abs(normal.z)) gridX += Math.sign(normal.x);
    else gridZ += Math.sign(normal.z);
  }
  if (level < 0) return null;
  const x = gridX, z = gridZ;
  return { gridX, gridZ, level, x, y:terrainH(x,z) + level + 0.5, z };
}

function getBuildingPlacementIssue(
  target: BuildingTarget,
  material: Exclude<BuildingMaterial, 'door'>,
  blocks: BuildingBlock[],
  doors: WoodenDoor[],
  harvestables: Harvestable[],
  playerPos: THREE.Vector3,
  safeZoneCenter: WorldMapPoint,
  wood: number,
  stone: number,
): string | null {
  if (Math.abs(target.x) > CFG.MAP_SIZE / 2 - 5 || Math.abs(target.z) > CFG.MAP_SIZE / 2 - 5) {
    return 'اقترب من داخل حدود العالم';
  }
  const sizeX = material === 'wood' ? ROOF_SIZE : 1;
  const sizeZ = material === 'wood' ? ROOF_SIZE : 1;
  const sizeY = material === 'wood' ? ROOF_THICKNESS : 1;
  if (isWithinSafeBuildFootprint(safeZoneCenter, target.x, target.z, Math.hypot(sizeX / 2, sizeZ / 2))) {
    return 'لا يمكن البناء داخل المنطقة الآمنة للميناء';
  }
  for (const xOffset of [-sizeX / 2 + 0.05, sizeX / 2 - 0.05]) {
    for (const zOffset of [-sizeZ / 2 + 0.05, sizeZ / 2 - 0.05]) {
      const sampleX = target.x + xOffset, sampleZ = target.z + zOffset;
      if (Math.abs(sampleX) > CFG.MAP_SIZE / 2 - 5 || Math.abs(sampleZ) > CFG.MAP_SIZE / 2 - 5) {
        return 'اقترب من داخل حدود العالم';
      }
      if (terrainH(sampleX, sampleZ) < CFG.WATER_LEVEL + 0.5) return 'اختر أرضاً جافة للبناء';
    }
  }
  if (material === 'wood' && target.level < 2) return 'ارفع الجدار بطبقتين أولاً لوضع السقف الخشبي';
  if (Math.hypot(target.x - playerPos.x, target.z - playerPos.z) > 8) return 'اقترب أكثر من مكان البناء';
  const targetBottom = target.y - sizeY / 2;
  const targetTop = target.y + sizeY / 2;
  if (blocks.some(block => {
    // A second wall layer is the support for the roof, not an occupied roof slot.
    if (material === 'wood' && block.material === 'stone' && block.level === target.level - 1) {
      return false;
    }
    const overlapsFootprint =
      Math.abs(block.x - target.x) < (block.sizeX + sizeX) / 2 - 0.01 &&
      Math.abs(block.z - target.z) < (block.sizeZ + sizeZ) / 2 - 0.01;
    const overlapsHeight =
      targetBottom < block.y + block.sizeY / 2 - 0.01 &&
      targetTop > block.y - block.sizeY / 2 + 0.01;
    return overlapsFootprint && overlapsHeight;
  })) {
    return 'هذه الخانة مشغولة بقطعة أخرى';
  }
  if (doors.some(door => {
    const widthRunsAlongX = Math.abs(Math.round(Math.cos(door.yaw))) === 1;
    const doorSizeX = widthRunsAlongX ? WOODEN_DOOR_WIDTH : WOODEN_DOOR_DEPTH;
    const doorSizeZ = widthRunsAlongX ? WOODEN_DOOR_DEPTH : WOODEN_DOOR_WIDTH;
    return (
      Math.abs(door.x - target.x) < (doorSizeX + sizeX) / 2 - 0.01 &&
      Math.abs(door.z - target.z) < (doorSizeZ + sizeZ) / 2 - 0.01 &&
      targetBottom < door.groundY + WOODEN_DOOR_HEIGHT - 0.02 &&
      targetTop > door.groundY + 0.02
    );
  })) {
    return 'اترك مساحة إطار الباب خالية من الطوب';
  }
  if (harvestables.some(node =>
    node.alive &&
    Math.abs(node.pos.x - target.x) < sizeX / 2 + node.collisionRadius &&
    Math.abs(node.pos.z - target.z) < sizeZ / 2 + node.collisionRadius
  )) {
    return 'اختر مكاناً خالياً من الأشجار والصخور';
  }

  const playerFeet = playerPos.y - ANIMALS.human.eyeH;
  const playerTop = playerFeet + 1.9;
  if (playerTop > targetBottom && playerFeet < targetTop) {
    const closestX = Math.max(target.x - sizeX / 2, Math.min(playerPos.x, target.x + sizeX / 2));
    const closestZ = Math.max(target.z - sizeZ / 2, Math.min(playerPos.z, target.z + sizeZ / 2));
    const dx = playerPos.x - closestX, dz = playerPos.z - closestZ;
    if (dx*dx + dz*dz < PLAYER_COLLISION_RADIUS*PLAYER_COLLISION_RADIUS) return 'تحرك قليلاً قبل وضع القطعة';
  }
  if (material === 'stone' && stone < 1) return 'لا يوجد حجر كافٍ؛ اجمع الحجر أولاً';
  if (material === 'wood' && wood < ROOF_WOOD_COST) return `تحتاج ${ROOF_WOOD_COST} قطعة خشب للسقف الكبير`;
  return null;
}

function findBuildingBlockAt(
  camera: THREE.Camera,
  raycaster: THREE.Raycaster,
  blocks: BuildingBlock[],
  pointer: THREE.Vector2,
): BuildingBlock | null {
  if (blocks.length === 0) return null;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(blocks.map(block => block.mesh), false)[0];
  return hit ? blocks.find(block => block.mesh === hit.object) ?? null : null;
}

function getFarmPlacementIssue(
  kind: FarmKind,
  target: FarmPlacementTarget,
  farms: FarmPlot[],
  blocks: BuildingBlock[],
  harvestables: Harvestable[],
  safeZoneCenter: WorldMapPoint,
): string | null {
  const footprint = kind === 'apple' || kind === 'orange' || kind === 'lemon' ? 1.45 : 1.5;
  if (isWithinSafeBuildFootprint(safeZoneCenter, target.x, target.z, footprint)) {
    return 'لا يمكن البناء داخل المنطقة الآمنة للميناء';
  }
  if (
    Math.abs(target.x) > CFG.MAP_SIZE / 2 - footprint - 2 ||
    Math.abs(target.z) > CFG.MAP_SIZE / 2 - footprint - 2
  ) return 'اختر مكاناً داخل حدود العالم';

  const corners = [
    [-footprint, -footprint],
    [-footprint, footprint],
    [footprint, -footprint],
    [footprint, footprint],
  ];
  const heights = [terrainH(target.x, target.z)];
  for (const [offsetX, offsetZ] of corners) {
    const height = terrainH(target.x + offsetX, target.z + offsetZ);
    if (height < CFG.WATER_LEVEL + 0.65) return 'اختر أرضاً جافة بعيدة عن الماء';
    heights.push(height);
  }
  if (Math.max(...heights) - Math.min(...heights) > 1.8) return 'اختر أرضاً أكثر استواءً';

  if (harvestables.some(node =>
    node.alive &&
    Math.hypot(node.pos.x - target.x, node.pos.z - target.z) < footprint + node.collisionRadius + 0.35
  )) return 'اختر مكاناً خالياً من الأشجار والصخور';

  if (blocks.some(block =>
    Math.abs(block.x - target.x) < (block.sizeX / 2) + footprint &&
    Math.abs(block.z - target.z) < (block.sizeZ / 2) + footprint
  )) return 'المكان قريب من بناء آخر';

  if (farms.some(farm => Math.hypot(farm.pos.x - target.x, farm.pos.z - target.z) < 3.8)) {
    return 'اترك مساحة صغيرة بين الغراس';
  }
  return null;
}

// ══════════════════════════════════════════════════════════
//  MESH BUILDERS
// ══════════════════════════════════════════════════════════
function mat(hex: number, rough = 0.85, metal = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
}

function makeStorageBuildingMesh(kind: StorageKind, level: number): THREE.Group {
  const root = new THREE.Group();
  root.name = `storage-${kind}-level-${level}`;
  const levelIndex = Math.max(0, level - 1);
  const width = 3.6 + Math.min(levelIndex, 14) * 0.22;
  const depth = 3.2 + Math.min(levelIndex, 14) * 0.18;
  const wallHeight = 2.05 + Math.min(levelIndex, 14) * 0.48;
  const produceStore = kind === "produce";
  const wallMaterial = mat(produceStore ? 0x987747 : 0x87613d);
  const trimMaterial = mat(produceStore ? 0xd4b775 : 0xb08a55);
  const roofMaterial = mat(produceStore ? 0x637e43 : 0x66533a);
  const darkMaterial = mat(0x392c1f);
  const glassMaterial = new THREE.MeshStandardMaterial({
    color: produceStore ? 0x9dbb71 : 0x9eb6a0,
    roughness: 0.42,
    metalness: 0.05,
    emissive: produceStore ? 0x233b12 : 0x182923,
    emissiveIntensity: 0.14,
  });
  const addBox = (
    widthValue: number,
    heightValue: number,
    depthValue: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    rotationY = 0,
  ) => {
    const piece = new THREE.Mesh(new THREE.BoxGeometry(widthValue, heightValue, depthValue), material);
    piece.position.set(x, y, z);
    piece.rotation.y = rotationY;
    piece.castShadow = true;
    piece.receiveShadow = true;
    root.add(piece);
    return piece;
  };

  addBox(width + 0.34, 0.22, depth + 0.34, 0, 0.11, 0, trimMaterial);
  addBox(width, wallHeight, depth, 0, 0.22 + wallHeight / 2, 0, wallMaterial);
  addBox(width + 0.5, 0.2, depth + 0.5, 0, wallHeight + 0.34, 0, roofMaterial);
  addBox(width + 0.24, 0.1, 0.13, 0, wallHeight + 0.5, depth * 0.24, trimMaterial);
  addBox(width + 0.24, 0.1, 0.13, 0, wallHeight + 0.5, -depth * 0.24, trimMaterial);

  const doorWidth = 0.82;
  const doorHeight = Math.min(1.62, wallHeight - 0.26);
  addBox(doorWidth, doorHeight, 0.1, 0, 0.22 + doorHeight / 2, depth / 2 + 0.055, darkMaterial);
  addBox(doorWidth + 0.16, 0.11, 0.15, 0, 0.22 + doorHeight + 0.06, depth / 2 + 0.08, trimMaterial);
  addBox(0.12, doorHeight + 0.15, 0.12, -doorWidth / 2 - 0.07, 0.22 + doorHeight / 2, depth / 2 + 0.08, trimMaterial);
  addBox(0.12, doorHeight + 0.15, 0.12, doorWidth / 2 + 0.07, 0.22 + doorHeight / 2, depth / 2 + 0.08, trimMaterial);
  addBox(0.08, 0.08, 0.05, doorWidth * 0.28, 0.22 + doorHeight * 0.5, depth / 2 + 0.12, trimMaterial);

  const windowSize = 0.48;
  addBox(windowSize, windowSize, 0.06, -width * 0.28, wallHeight * 0.62, depth / 2 + 0.06, glassMaterial);
  addBox(windowSize, windowSize, 0.06, width * 0.28, wallHeight * 0.62, depth / 2 + 0.06, glassMaterial);
  addBox(windowSize + 0.13, 0.08, 0.1, -width * 0.28, wallHeight * 0.62 + windowSize / 2 + 0.06, depth / 2 + 0.08, trimMaterial);
  addBox(windowSize + 0.13, 0.08, 0.1, width * 0.28, wallHeight * 0.62 + windowSize / 2 + 0.06, depth / 2 + 0.08, trimMaterial);

  if (level > 1) {
    for (let tier = 1; tier < Math.min(level, 5); tier++) {
      const railY = 0.3 + (wallHeight / Math.min(level, 5)) * tier;
      addBox(width + 0.06, 0.08, depth + 0.06, 0, railY, 0, trimMaterial);
    }
  }

  const signCanvas = document.createElement("canvas");
  signCanvas.width = 512;
  signCanvas.height = 160;
  const context = signCanvas.getContext("2d");
  if (context) {
    context.fillStyle = produceStore ? "#40572e" : "#51402c";
    context.fillRect(0, 0, signCanvas.width, signCanvas.height);
    context.strokeStyle = "#dec28a";
    context.lineWidth = 8;
    context.strokeRect(8, 8, signCanvas.width - 16, signCanvas.height - 16);
    context.direction = "rtl";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#fff0cd";
    context.font = "bold 48px Tahoma, Arial, sans-serif";
    context.fillText(produceStore ? "المحاصيل والثمار" : "المواد والمعدات", 256, 60);
    context.font = "bold 30px Tahoma, Arial, sans-serif";
    context.fillStyle = "#decf9e";
    context.fillText(`المستوى ${level}`, 256, 118);
  }
  const signTexture = new THREE.CanvasTexture(signCanvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  const signMaterial = new THREE.MeshBasicMaterial({ map: signTexture, side: THREE.DoubleSide });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.58, 0.72), signMaterial);
  sign.position.set(0, wallHeight + 0.86, depth / 2 + 0.12);
  root.add(sign);

  if (produceStore) {
    for (const side of [-1, 1]) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.54, 0.62), trimMaterial);
      crate.position.set(side * (width / 2 + 0.42), 0.4, depth * 0.18);
      crate.castShadow = true;
      crate.receiveShadow = true;
      root.add(crate);
      for (let slat = 0; slat < 3; slat++) {
        addBox(0.04, 0.58, 0.66, side * (width / 2 + 0.21 + slat * 0.2), 0.4, depth * 0.18, wallMaterial);
      }
    }
  } else {
    addBox(0.72, 0.52, 0.72, width / 2 + 0.5, 0.38, depth * 0.2, trimMaterial);
    addBox(0.72, 0.52, 0.72, width / 2 + 0.5, 0.9, depth * 0.2, wallMaterial);
  }

  return root;
}

function disposeStorageBuildingMesh(mesh: THREE.Group): void {
  mesh.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose();
      material.dispose();
    }
  });
}

function readSavedEconomy(): SavedEconomy {
  const fallback: SavedEconomy = {
    inventory: { ...DEFAULT_INVENTORY },
    backpackLevel: 1,
    storages: createEmptyStorages(),
    farms: [],
  };
  try {
    const raw = window.localStorage.getItem(FARMING_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as {
      version?: number;
      inventory?: Partial<MarketInventory>;
      backpackLevel?: number;
      storages?: Partial<Record<StorageKind, unknown>>;
      farms?: unknown[];
    };
    if ((parsed.version !== 1 && parsed.version !== 2) || !parsed.inventory) return fallback;
    const inventory = { ...DEFAULT_INVENTORY };
    for (const good of Object.keys(inventory) as (keyof MarketInventory)[]) {
      const value = parsed.inventory[good];
      if (typeof value === 'number' && Number.isFinite(value)) {
        inventory[good] = Math.max(0, Math.floor(value));
      }
    }
    const storages = createEmptyStorages();
    for (const kind of ['materials', 'produce'] as const) {
      const saved = parsed.storages?.[kind] as Partial<StorageRecord> | undefined;
      const savedInventory = saved?.inventory as Partial<ResourceCounts> | undefined;
      const storageInventory = createEmptyResources();
      for (const good of RESOURCE_GOODS) {
        const value = savedInventory?.[good];
        if (typeof value === 'number' && Number.isFinite(value)) {
          storageInventory[good] = Math.max(0, Math.floor(value));
        }
      }
      const savedLevel = Number.isFinite(saved?.level) ? Math.max(0, Math.floor(saved!.level!)) : 0;
      const level = savedLevel > 0 || countResources(storageInventory) === 0 ? savedLevel : 1;
      const validX = Number.isFinite(saved?.x) && Math.abs(saved!.x!) <= CFG.MAP_SIZE / 2;
      const validZ = Number.isFinite(saved?.z) && Math.abs(saved!.z!) <= CFG.MAP_SIZE / 2;
      storages[kind] = {
        level,
        x: validX ? saved!.x! : 0,
        z: validZ ? saved!.z! : 0,
        inventory: storageInventory,
      };
    }
    const farms = Array.isArray(parsed.farms)
      ? parsed.farms.slice(0, 100).flatMap((item, index): SavedFarm[] => {
          if (!item || typeof item !== 'object') return [];
          const record = item as Partial<SavedFarm>;
          const validKind = MARKET_OFFERS.some(offer => offer.kind === record.kind);
          if (
            !validKind || !Number.isFinite(record.x) || !Number.isFinite(record.z) ||
            !Number.isFinite(record.readyAt) || Math.abs(record.x!) > CFG.MAP_SIZE / 2 ||
            Math.abs(record.z!) > CFG.MAP_SIZE / 2
          ) return [];
          return [{
            id: Number.isInteger(record.id) && record.id! > 0 ? record.id! : index + 1,
            kind: record.kind!,
            x: record.x!,
            z: record.z!,
            readyAt: record.readyAt!,
          }];
        })
      : [];
    const backpackLevel = Number.isFinite(parsed.backpackLevel)
      ? Math.max(1, Math.floor(parsed.backpackLevel!))
      : 1;
    return { inventory, backpackLevel, storages, farms };
  } catch {
    return fallback;
  }
}

function saveEconomy(state: SurvivalState, farms: FarmPlot[]): void {
  try {
    window.localStorage.setItem(FARMING_STORAGE_KEY, JSON.stringify({
      version: 2,
      inventory: {
        coins: state.coins,
        ...Object.fromEntries(RESOURCE_GOODS.map(good => [good, state[good]])),
      },
      backpackLevel: state.backpackLevel,
      storages: state.storages,
      farms: farms.map(({ id, kind, pos, readyAt }) => ({ id, kind, x: pos.x, z: pos.z, readyAt })),
    }));
  } catch {
    // The game remains playable if browser storage is disabled or full.
  }
}

function makeFarmMesh(kind: FarmKind): THREE.Group {
  const root = new THREE.Group();
  const ripeProduce = new THREE.Group();
  ripeProduce.name = 'ripe-produce';
  const seedling = new THREE.Group();
  seedling.name = 'seedling';

  const add = (target: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    target.add(mesh);
    return mesh;
  };

  if (kind === 'apple' || kind === 'orange' || kind === 'lemon') {
    add(root, new THREE.CylinderGeometry(0.18, 0.27, 1.8, 7), mat(0x684427), 0, 0.9, 0);
    add(root, new THREE.SphereGeometry(0.98, 12, 9), mat(kind === 'apple' ? 0x34762d : 0x3e7b31), 0, 2.1, 0);
    add(root, new THREE.SphereGeometry(0.76, 11, 8), mat(0x5d913a), 0.39, 2.57, 0.04);
    add(root, new THREE.SphereGeometry(0.58, 10, 8), mat(0x4a8435), -0.42, 2.62, 0.02);
    add(root, new THREE.SphereGeometry(0.43, 9, 7), mat(0x679b43), 0.05, 2.94, -0.35);
    const fruitColor = kind === 'apple' ? 0xd6312f : kind === 'orange' ? 0xf58218 : 0xf4d83f;
    const positions = [
      [-0.62, 2.22, 0.58], [0.58, 2.34, 0.62], [0.05, 2.73, 0.77],
      [-0.36, 1.83, -0.67], [0.71, 2.02, -0.34], [-0.08, 2.28, 0.86],
      [0.34, 2.82, -0.53], [-0.78, 2.55, 0.04],
    ];
    positions.forEach(([x, y, z], index) => {
      const fruit = new THREE.Group();
      fruit.position.set(x, y, z);
      if (kind === 'lemon') {
        const lemon = add(fruit, new THREE.SphereGeometry(0.17, 10, 7), mat(fruitColor, 0.48), 0, 0, 0);
        lemon.scale.set(1.35, 0.72, 0.8);
        lemon.rotation.z = index % 2 ? -0.28 : 0.28;
        for (const side of [-1, 1]) {
          const tip = add(fruit, new THREE.ConeGeometry(0.045, 0.1, 6), mat(0xe5c63c), side * 0.21, 0, 0);
          tip.rotation.z = side === -1 ? -Math.PI / 2 : Math.PI / 2;
        }
      } else {
        const sphere = add(fruit, new THREE.SphereGeometry(kind === 'apple' ? 0.19 : 0.2, 11, 8), mat(fruitColor, 0.5), 0, 0, 0);
        sphere.scale.set(1, 0.95, 0.94);
        if (kind === 'apple') {
          add(fruit, new THREE.SphereGeometry(0.055, 7, 5), mat(0xa92424), 0, 0.16, 0);
          add(fruit, new THREE.SphereGeometry(0.055, 7, 5), mat(0xa92424), 0, -0.16, 0);
        }
      }
      const stem = add(fruit, new THREE.CylinderGeometry(0.014, 0.02, 0.11, 5), mat(0x594327), 0, kind === 'lemon' ? 0.12 : 0.18, 0);
      stem.rotation.z = 0.12;
      const leaf = add(fruit, new THREE.SphereGeometry(0.085, 7, 5), mat(0x4d8d35), 0.08, kind === 'lemon' ? 0.17 : 0.19, 0);
      leaf.scale.set(1.5, 0.28, 0.52);
      leaf.rotation.z = -0.38;
      ripeProduce.add(fruit);
    });
  } else {
    const dirt = add(root, new THREE.BoxGeometry(2.8, 0.16, 2.8), mat(0x67452c), 0, 0.08, 0);
    dirt.receiveShadow = true;
    for (const z of [-0.78, 0, 0.78]) {
      const bed = add(root, new THREE.BoxGeometry(2.48, 0.12, 0.42), mat(0x806044), 0, 0.19, z);
      bed.receiveShadow = true;
      add(root, new THREE.BoxGeometry(2.42, 0.025, 0.045), mat(0x9b7546), 0, 0.255, z);
    }
    const rows = [-0.78, 0, 0.78];
    const columns = [-0.9, -0.3, 0.3, 0.9];
    for (const z of rows) {
      for (const x of columns) {
        if (kind === 'wheat') {
          add(seedling, new THREE.CylinderGeometry(0.025, 0.04, 0.48, 5), mat(0x89a64d), x, 0.48, z);
          const stalk = add(ripeProduce, new THREE.CylinderGeometry(0.018, 0.031, 1.08, 5), mat(0x9a8534), x, 0.76, z);
          stalk.rotation.z = (x % 0.5) * 0.11;
          for (const side of [-1, 1]) {
            const leaf = add(ripeProduce, new THREE.SphereGeometry(1, 7, 5), mat(0x88a744), x + side * 0.1, 0.65 + (side + 1) * 0.12, z);
            leaf.scale.set(0.16, 0.035, 0.045);
            leaf.rotation.z = side * -0.52;
          }
          add(ripeProduce, new THREE.ConeGeometry(0.075, 0.23, 6), mat(0xd6ad45), x, 1.36, z).rotation.z = -0.06;
          for (let seed = 0; seed < 5; seed++) {
            const kernel = add(
              ripeProduce,
              new THREE.SphereGeometry(0.052, 6, 5),
              mat(seed % 2 ? 0xd7b84d : 0xe1c662),
              x + 0.065,
              1.17 + seed * 0.065,
              z,
            );
            kernel.scale.set(0.78, 1.25, 0.7);
          }
        } else if (kind === 'corn') {
          add(seedling, new THREE.CylinderGeometry(0.045, 0.06, 0.55, 5), mat(0x548a3b), x, 0.5, z);
          add(ripeProduce, new THREE.CylinderGeometry(0.05, 0.075, 1.35, 6), mat(0x397f35), x, 0.84, z);
          for (const [side, height] of [[-1, 0.62], [1, 0.95], [-1, 1.12], [1, 0.45]] as const) {
            const leaf = add(ripeProduce, new THREE.SphereGeometry(1, 8, 5), mat(side < 0 ? 0x4f9137 : 0x68a642), x + side * 0.2, height, z);
            leaf.scale.set(0.34, 0.045, 0.075);
            leaf.rotation.z = side * (height > 0.85 ? -0.38 : 0.34);
          }
          for (const side of [-1, 1]) {
            const cob = add(ripeProduce, new THREE.SphereGeometry(0.16, 9, 7), mat(0xe8c342), x + side * 0.13, 0.92, z);
            cob.scale.set(0.72, 1.65, 0.72);
            cob.rotation.z = side * -0.12;
            const husk = add(ripeProduce, new THREE.ConeGeometry(0.13, 0.54, 6), mat(0x5a8e35), x + side * 0.13, 0.7, z);
            husk.rotation.z = Math.PI;
            for (let kernel = 0; kernel < 3; kernel++) {
              add(ripeProduce, new THREE.SphereGeometry(0.035, 5, 4), mat(0xf3d25c), x + side * 0.07, 0.79 + kernel * 0.12, z + 0.11);
            }
          }
          for (let tassel = -1; tassel <= 1; tassel++) {
            const plume = add(ripeProduce, new THREE.ConeGeometry(0.045, 0.3, 5), mat(0x9b7942), x + tassel * 0.08, 1.58, z);
            plume.rotation.z = tassel * 0.32;
          }
        } else {
          const bulb = add(ripeProduce, new THREE.SphereGeometry(0.22, 10, 8), mat(0xe2ddc6), x, 0.34, z);
          bulb.scale.set(0.92, 1.15, 0.92);
          add(ripeProduce, new THREE.ConeGeometry(0.09, 0.16, 7), mat(0x9d8060), x, 0.12, z).rotation.z = Math.PI;
          for (let leafIndex = 0; leafIndex < 4; leafIndex++) {
            const angle = (leafIndex / 4) * Math.PI * 2;
            const curve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(x, 0.44, z),
              new THREE.Vector3(x + Math.cos(angle) * 0.08, 0.73, z + Math.sin(angle) * 0.08),
              new THREE.Vector3(
                x + Math.cos(angle) * (0.16 + (leafIndex % 2) * 0.05),
                1.02 + (leafIndex % 2) * 0.12,
                z + Math.sin(angle) * (0.16 + (leafIndex % 2) * 0.05),
              ),
            ]);
            add(ripeProduce, new THREE.TubeGeometry(curve, 5, 0.025, 5, false), mat(0x4e8937), 0, 0, 0);
          }
        }
      }
    }
  }

  ripeProduce.visible = false;
  root.add(seedling, ripeProduce);
  return root;
}

function disposeFarmMesh(group: THREE.Group): void {
  group.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach(material => material.dispose());
  });
  group.clear();
}

function setFarmRipe(plot: FarmPlot, ripe: boolean): void {
  plot.ripe = ripe;
  const fruit = plot.mesh.getObjectByName('ripe-produce');
  if (fruit) fruit.visible = ripe;
  const seedling = plot.mesh.getObjectByName('seedling');
  if (seedling) seedling.visible = !ripe;
}

function makeAxeMesh(): THREE.Group {
  const axe = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.9, 7), mat(0x76502d));
  handle.position.y = 0.34;
  axe.add(handle);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.13), mat(0x9ba5a8, 0.45, 0.55));
  head.position.set(0.17, 0.72, 0);
  axe.add(head);
  axe.name = 'player-axe';
  axe.userData.restRotation = { x: 0, z: -0.48 };
  return axe;
}

function makeAnimalMesh(key: AnimalKey, scale = 1.0): THREE.Group {
  const g = new THREE.Group();
  const a = ANIMALS[key];
  const c = a.bodyHex;
  const dark  = new THREE.Color(c).multiplyScalar(0.6).getHex();
  const light = new THREE.Color(c).multiplyScalar(1.3).getHex();

  if (key === 'human') {
    const skin = mat(0xc9825e);
    const jacket = mat(0x32766b);
    const pants = mat(0x414a3a);
    const leather = mat(0x60452f);
    const scarf = mat(0xc34435);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.78, 0.38), jacket);
    torso.position.y = 1.18; g.add(torso);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.1, 0.4), leather);
    belt.position.y = 0.78; g.add(belt);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.2), mat(0x9b713f));
    backpack.position.set(0, 1.28, -0.29); g.add(backpack);
    const packFlap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.035), mat(0xc29a59));
    packFlap.position.set(0, 1.53, -0.4); g.add(packFlap);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), skin);
    head.position.set(0, 1.91, 0.02); g.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.235, 10, 6), mat(0x38251c));
    hair.scale.set(1, 0.55, 1);
    hair.position.set(0, 2.04, -0.015); g.add(hair);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 8), skin);
    neck.position.y = 1.67; g.add(neck);
    const neckScarf = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.13, 8), scarf);
    neckScarf.position.y = 1.67; g.add(neckScarf);
    const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.05), scarf);
    scarfTail.position.set(0.2, 1.48, 0.18);
    scarfTail.rotation.z = -0.22; g.add(scarfTail);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.027, 6, 5), mat(0x251c17));
      eye.position.set(side * 0.075, 1.93, 0.23); g.add(eye);

      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.09, 0.62, 7), jacket);
      arm.position.set(side * 0.43, 1.18, 0.015);
      arm.rotation.z = side * -0.1; g.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.095, 7, 6), skin);
      hand.position.set(side * 0.49, 0.84, 0.03); g.add(hand);
      if (side === -1) {
        const axe = makeAxeMesh();
        axe.position.set(0.01, -0.12, 0.12);
        axe.rotation.y = Math.PI;
        axe.rotation.z = 0.48;
        axe.userData.restRotation = { x: 0, z: 0.48 };
        axe.visible = false;
        hand.add(axe);
      }

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.115, 0.68, 7), pants);
      leg.position.set(side * 0.18, 0.43, 0); g.add(leg);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.32), leather);
      boot.position.set(side * 0.18, 0.12, 0.075); g.add(boot);
    }
  } else if (key === 'rabbit') {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.28,8,6), mat(c));
    body.position.y = 0.28; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22,8,6), mat(c));
    head.position.set(0,0.65,0.2); g.add(head);
    for (const s of [-1,1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.03,0.38,6), mat(light));
      ear.position.set(s*0.1,1.0,0.15); ear.rotation.z = s*0.15; g.add(ear);
    }
    for (const [sx,sz] of [[-1,1],[1,1],[-1,-1],[1,-1]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.04,0.25,5), mat(dark));
      leg.position.set(sx*0.14,0.08,sz*0.14); g.add(leg);
    }
  } else {
    const bW = 0.65, bH = 0.55, bL = 1.0;
    const bodyY = 0.9;
    const body = new THREE.Mesh(new THREE.BoxGeometry(bW,bH,bL), mat(c));
    body.position.y = bodyY; g.add(body);
    const headS = 0.28;
    const head = new THREE.Mesh(new THREE.SphereGeometry(headS,8,6), mat(c));
    head.position.set(0, bodyY+0.4, 0.55); g.add(head);
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.15,0.22), mat(dark));
    snout.position.set(0, bodyY+0.3, 0.8); g.add(snout);
    if (key !== 'lion') {
      for (const s of [-1,1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.08,0.18,5), mat(dark));
        ear.position.set(s*(headS*0.65), bodyY+0.7, 0.52); g.add(ear);
      }
    } else {
      const mane = new THREE.Mesh(new THREE.SphereGeometry(0.44,8,6), mat(0x6b3a10));
      mane.position.copy(head.position); mane.position.y -= 0.05; g.add(mane);
    }
    if (key === 'deer') {
      for (const s of [-1,1]) {
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.02,0.5,4), mat(0x8b6a3a));
        ant.position.set(s*0.18,bodyY+0.9,0.5); ant.rotation.z = s*0.4; g.add(ant);
        const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.28,4), mat(0x8b6a3a));
        branch.position.set(s*0.32,bodyY+1.1,0.5); branch.rotation.set(0,0,s*0.9); g.add(branch);
      }
    }
    if (key === 'tiger' || key === 'leopard') {
      for (let i = 0; i < 4; i++) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(key==='tiger'?0.67:0.12, 0.07, 0.12),
          mat(key==='tiger'?0x2a1a00:0x4a2a00)
        );
        stripe.position.set(0, bodyY+0.25-i*0.12, bL*0.4-i*0.22); g.add(stripe);
      }
    }
    const legH = 0.75;
    const legY = bodyY - bH/2 - legH/2 + 0.05;
    for (const [sx,sz] of [[-1,1],[1,1],[-1,-1],[1,-1]] as [number,number][]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.07,legH,6), mat(dark));
      leg.position.set(sx*(bW*0.38), legY, sz*(bL*0.33)); g.add(leg);
    }
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.02,0.5,5), mat(dark));
    tail.position.set(0, bodyY+0.1, -bL*0.55); tail.rotation.x = 0.6; g.add(tail);
  }

  g.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  g.scale.setScalar(scale);
  return g;
}

// ══════════════════════════════════════════════════════════
//  QUEST FACTORY
// ══════════════════════════════════════════════════════════
function makeQuests(animal: AnimalKey): QuestStep[] {
  const a = ANIMALS[animal];
  const foodName = a.diet === 'herb' ? 'العشب' : a.diet === 'carn' ? 'اللحم' : 'الطعام';
  return [
    { id:'eat',     textAr:`كُل ${foodName} 3 مرات`,             target:3,  progress:0, done:false },
    { id:'drink',   textAr:'اشرب من الماء مرتين',                 target:2,  progress:0, done:false },
    { id:'survive', textAr:`انجُ ${CFG.QUEST_SURVIVE_SEC} ثانية`, target:CFG.QUEST_SURVIVE_SEC, progress:0, done:false },
    { id:'mate',    textAr:'ابحث عن شريك من نفس النوع',           target:1,  progress:0, done:false },
  ];
}

// ══════════════════════════════════════════════════════════
//  MAIN COMPONENT
// ══════════════════════════════════════════════════════════
export default function BatmosGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef  = useRef<SurvivalState>({
    backpackLevel:1, storages:createEmptyStorages(),
    power:100,
    phase:'booting', animal:'human', gender:'male',
    surviveTimer:0, quests:[], allQuestsDone:false, mateFound:false,
    elapsed:0, attackFlash:0, ...DEFAULT_INVENTORY, axeEquipped:false,
    resourceNotice:'', resourceNoticeTimer:0,
  });
  const [ui, setUi]           = useState<SurvivalState>(stateRef.current);
  const [interaction, setInteraction] = useState('');
  const [collectTarget, setCollectTarget] = useState<CollectButtonTarget | null>(null);
  const [showQuests, setShowQuests]   = useState(false);
  const [showStore, setShowStore] = useState(false);
  const [showHarborSale, setShowHarborSale] = useState(false);
  const [showBackpack, setShowBackpack] = useState(false);
  const [isInHarborSafeZone, setIsInHarborSafeZone] = useState(false);
  const harborSafeZoneRef = useRef(false);
  const [activeStorage, setActiveStorage] = useState<StorageKind | null>(null);
  const [placementItem, setPlacementItem] = useState<FarmKind | null>(null);
  const [buildMode, setBuildMode] = useState(false);
  const [buildMaterial, setBuildMaterial] = useState<BuildingMaterial>('stone');
  const [buildAction, setBuildAction] = useState<BuildingAction>('place');
  const [doorDialog, setDoorDialog] = useState<DoorDialog | null>(null);
  const [doorAction, setDoorAction] = useState<DoorActionPrompt | null>(null);
  const [doorPin, setDoorPin] = useState('');
  const [doorPinConfirm, setDoorPinConfirm] = useState('');
  const [doorError, setDoorError] = useState('');
  const [showWorldMap, setShowWorldMap] = useState(false);
  const [worldMapData, setWorldMapData] = useState<WorldMapSnapshot>({
    player: { x: 0, z: 0, heading: Math.PI },
    mate: null,
    home: null,
  });
  const doorDialogRef = useRef<DoorDialog | null>(null);
  const worldMapOpenRef = useRef(false);
  const inventoryOverlayOpenRef = useRef(false);
  const activeStorageRef = useRef<StorageKind | null>(null);
  const buildModeRef = useRef(false);
  const placementItemRef = useRef<FarmKind | null>(null);
  const buildMaterialRef = useRef<BuildingMaterial>('stone');
  const buildActionRef = useRef<BuildingAction>('place');

  // Touch state
  const touchMoveRef       = useRef({ x:0, y:0 });
  const camTouchRef        = useRef<{ id:number; lastX:number; lastY:number; startX:number; startY:number } | null>(null);
  const joystickCenterRef  = useRef<{ id:number; cx:number; cy:number } | null>(null);
  const lastBuildTouchAtRef = useRef(0);
  const [joystickKnob, setJoystickKnob] = useState({ x:0, y:0 });
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    terrain: THREE.Mesh;
    bots: BotAnimal[];
    foods: FoodNode[];
    waterMeshes: THREE.Mesh[];
    clock: THREE.Clock;
    camPitch: number; camYaw: number;
    playerPos: THREE.Vector3;
    cameraGroundY: number;
    playerVel: THREE.Vector3;
    playerMesh: THREE.Group | null;
    playerAnimT: number;
    playerFacing: number;
    onGround: boolean;
    keys: Record<string, boolean>;
    mouseButtonHeld: boolean;
    animFrame: number;
    pointerLocked: boolean;
    mateBot: BotAnimal | null;
    mateMarker: THREE.Group | null;
    compassTimer: number;
    harvestables: Harvestable[];
    buildingBlocks: BuildingBlock[];
    doors: WoodenDoor[];
    farmPlots: FarmPlot[];
    storages: StorageBuildingMesh[];
    buildingDebris: BuildingDebris[];
    infrastructure: WorldInfrastructureLayout;
    highlightedBuildingBlock: BuildingBlock | null;
    fadedBuildingBlocks: Set<BuildingBlock>;
    buildingPreview: THREE.Mesh;
    buildRaycaster: THREE.Raycaster;
    cameraOcclusionRaycaster: THREE.Raycaster;
    buildPointer: THREE.Vector2;
    buildTarget: BuildingTarget | null;
    farmPreview: THREE.Group;
    farmTarget: FarmPlacementTarget | null;
    farmRaycaster: THREE.Raycaster;
    economySaveTimer: number;
    axeCooldown: number;
    axeSwingTimer: number;
  } | null>(null);

  const openDoorDialog = useCallback((dialog: DoorDialog) => {
    doorDialogRef.current = dialog;
    setDoorDialog(dialog);
    setDoorAction(null);
    setDoorPin('');
    setDoorPinConfirm('');
    setDoorError('');
    if (threeRef.current) {
      threeRef.current.keys = {};
      threeRef.current.mouseButtonHeld = false;
    }
    touchMoveRef.current = { x: 0, y: 0 };
    if (document.pointerLockElement) document.exitPointerLock();
  }, []);

  const closeDoorDialog = useCallback(() => {
    doorDialogRef.current = null;
    setDoorDialog(null);
    setDoorPin('');
    setDoorPinConfirm('');
    setDoorError('');
  }, []);

  const openWorldMap = useCallback(() => {
    worldMapOpenRef.current = true;
    if (threeRef.current) {
      threeRef.current.keys = {};
      threeRef.current.mouseButtonHeld = false;
    }
    touchMoveRef.current = { x: 0, y: 0 };
    joystickCenterRef.current = null;
    if (document.pointerLockElement) document.exitPointerLock();
    setShowWorldMap(true);
  }, []);

  const closeWorldMap = useCallback(() => {
    worldMapOpenRef.current = false;
    touchMoveRef.current = { x: 0, y: 0 };
    joystickCenterRef.current = null;
    setJoystickKnob({ x: 0, y: 0 });
    setShowWorldMap(false);
  }, []);

  const closeInventoryPanels = useCallback(() => {
    inventoryOverlayOpenRef.current = false;
    activeStorageRef.current = null;
    setActiveStorage(null);
    setShowBackpack(false);
    setShowStore(false);
    setShowHarborSale(false);
    const t = threeRef.current;
    if (t) {
      t.keys = {};
      t.mouseButtonHeld = false;
    }
  }, []);

  const openBackpackPanel = useCallback(() => {
    inventoryOverlayOpenRef.current = true;
    activeStorageRef.current = null;
    setActiveStorage(null);
    setShowBackpack(true);
    setShowStore(false);
    setShowHarborSale(false);
    setShowQuests(false);
    const t = threeRef.current;
    if (t) {
      t.keys = {};
      t.mouseButtonHeld = false;
    }
    touchMoveRef.current = { x: 0, y: 0 };
    joystickCenterRef.current = null;
    if (document.pointerLockElement) document.exitPointerLock();
  }, []);

  const openStoragePanel = useCallback((kind: StorageKind) => {
    if (stateRef.current.storages[kind].level < 1) return;
    inventoryOverlayOpenRef.current = true;
    activeStorageRef.current = kind;
    setActiveStorage(kind);
    setShowBackpack(false);
    setShowStore(false);
    setShowHarborSale(false);
    setShowQuests(false);
    const t = threeRef.current;
    if (t) {
      t.keys = {};
      t.mouseButtonHeld = false;
    }
    touchMoveRef.current = { x: 0, y: 0 };
    joystickCenterRef.current = null;
    if (document.pointerLockElement) document.exitPointerLock();
  }, []);

  const openHarborSalePanel = useCallback(() => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing') return;
    if (t.playerPos.distanceTo(new THREE.Vector3(t.infrastructure.saleKiosk.x, t.playerPos.y, t.infrastructure.saleKiosk.z)) > HARBOR_SALE_INTERACTION_RANGE) {
      st.resourceNotice = 'اقترب من كشك البيع في الميناء أولاً';
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    inventoryOverlayOpenRef.current = true;
    activeStorageRef.current = null;
    setActiveStorage(null);
    setShowBackpack(false);
    setShowStore(false);
    setShowHarborSale(true);
    setShowQuests(false);
    t.keys = {};
    t.mouseButtonHeld = false;
    touchMoveRef.current = { x: 0, y: 0 };
    joystickCenterRef.current = null;
    if (document.pointerLockElement) document.exitPointerLock();
  }, []);

  // ── POINTER LOCK ──────────────────────────────────────
  useEffect(() => {
    const onPL  = () => { if (threeRef.current) threeRef.current.pointerLocked = true; };
    const onPLE = () => { if (threeRef.current) threeRef.current.pointerLocked = false; };
    document.addEventListener('pointerlockchange', onPL);
    document.addEventListener('pointerlockerror', onPLE);
    return () => {
      document.removeEventListener('pointerlockchange', onPL);
      document.removeEventListener('pointerlockerror', onPLE);
    };
  }, []);

  // ── START GAME ────────────────────────────────────────
  const startGame = useCallback((animal: AnimalKey, gender: Gender) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const S = CFG.MAP_SIZE;
    const worldScale = S / BASE_WORLD_SIZE;
    const terrainSegments = Math.round(CFG.TERRAIN_SEGS * worldScale);
    const treeCount = Math.round(CFG.TREE_COUNT * worldScale);
    const rockCount = Math.round(CFG.ROCK_COUNT * worldScale);
    const grassPatchCount = Math.round(CFG.GRASS_PATCH_COUNT * worldScale);
    const foodCount = Math.round(CFG.FOOD_COUNT * worldScale);
    const botCount = Math.round(CFG.BOT_COUNT * Math.sqrt(worldScale));
    const quests = makeQuests(animal);
    const savedEconomy = readSavedEconomy();
    stateRef.current = {
      backpackLevel:savedEconomy.backpackLevel,
      storages:savedEconomy.storages,
      power:100,
      phase:'playing', animal, gender,
      surviveTimer:0, quests, allQuestsDone:false, mateFound:false,
      elapsed:0, attackFlash:0, ...savedEconomy.inventory, axeEquipped:false,
      resourceNotice:'', resourceNoticeTimer:0,
    };
    setUi({ ...stateRef.current });
    placementItemRef.current = null;
    setPlacementItem(null);
    inventoryOverlayOpenRef.current = false;
    activeStorageRef.current = null;
    setShowStore(false);
    setShowBackpack(false);
    setShowHarborSale(false);
    setIsInHarborSafeZone(false);
    harborSafeZoneRef.current = false;
    setActiveStorage(null);
    worldMapOpenRef.current = false;
    setShowWorldMap(false);
    buildModeRef.current = false;
    buildMaterialRef.current = 'stone';
    buildActionRef.current = 'place';
    setBuildMode(false);
    setBuildMaterial('stone');
    setBuildAction('place');
    doorDialogRef.current = null;
    setDoorDialog(null);
    setDoorPin('');
    setDoorPinConfirm('');
    setDoorError('');

    // ── THREE SETUP ──────────────────────────────────
    const renderer = new THREE.WebGLRenderer({ canvas, antialias:true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setClearColor(0x9dd9f7);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x9dd9f7, 0.004);

    // Fixed daylight keeps the landscape bright throughout the session.
    const ambient = new THREE.AmbientLight(0xfff4df, 0.8);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xfff5df, 2.0);
    sun.position.set(120, 200, 80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1; sun.shadow.camera.far = S * 1.4;
    sun.shadow.camera.left = sun.shadow.camera.bottom = -S / 2;
    sun.shadow.camera.right = sun.shadow.camera.top = S / 2;
    scene.add(sun);
    const sky = new THREE.HemisphereLight(0xb9e4ff, 0x66894a, 0.8);
    scene.add(sky);

    const camera = new THREE.PerspectiveCamera(70, canvas.clientWidth / canvas.clientHeight, 0.1, 600);

    // ── TERRAIN ──────────────────────────────────────
    const tGeo = new THREE.PlaneGeometry(S, S, terrainSegments, terrainSegments);
    tGeo.rotateX(-Math.PI / 2);
    const pos = tGeo.attributes.position;
    const colors: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = terrainH(x, z);
      pos.setY(i, h);
      const t2 = Math.max(0, (h - (CFG.WATER_LEVEL + 0.35)) / (CFG.TERRAIN_COLOR_HEIGHT * 0.58));
      let r, gr, b;
      if (h < CFG.WATER_LEVEL+0.5)  { r=0.76; gr=0.70; b=0.50; }
      else if (t2 < 0.72)            { r=0.34; gr=0.58; b=0.25; }
      else if (t2 < 1.05)            { r=0.47; gr=0.53; b=0.31; }
      else if (t2 < 1.35)            { r=0.58; gr=0.56; b=0.47; }
      else                           { r=0.86; gr=0.87; b=0.82; }
      colors.push(r, gr, b);
    }
    tGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    tGeo.computeVertexNormals();
    const terrain = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.9 }));
    terrain.receiveShadow = true;
    scene.add(terrain);

    // ── WATER ────────────────────────────────────────
    const waterGeo = new THREE.PlaneGeometry(S, S);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({ color:0x2a6fa8, transparent:true, opacity:0.72, roughness:0.1, metalness:0.2 });
    const waterPlane = new THREE.Mesh(waterGeo, waterMat);
    waterPlane.position.y = CFG.WATER_LEVEL;
    scene.add(waterPlane);

    // These features use the same height function as the rendered world/map.
    const infrastructure = buildWorldInfrastructure(S, CFG.WATER_LEVEL, terrainH);
    scene.add(infrastructure.group);
    const clearPaths = [...infrastructure.roads, ...infrastructure.piers];
    const nearHarbor = (x: number, z: number) =>
      isWithinSafeBuildFootprint(infrastructure.saleKiosk, x, z);

    // ── TREES ────────────────────────────────────────
    const harvestables: Harvestable[] = [];
    const buildingBlocks: BuildingBlock[] = [];
    const doors: WoodenDoor[] = [];
    for (let i = 0; i < treeCount; i++) {
      const tx = (Math.random()-0.5)*(S-20), tz = (Math.random()-0.5)*(S-20);
      const ty = terrainH(tx, tz);
      if (
        ty < CFG.WATER_LEVEL + 0.4 ||
        isNearWorldRoad(clearPaths, tx, tz, 5.4) ||
        nearHarbor(tx, tz)
      ) continue;
      const tg = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25,0.35,2.2+Math.random()*1.5,7), mat(0x5a3a1a));
      trunk.position.y = 1.3; trunk.castShadow = true; tg.add(trunk);
      const layers = 2+Math.floor(Math.random()*2);
      for (let l = 0; l < layers; l++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.8-l*0.35, 2.0-l*0.2, 7), mat(Math.random()>0.3?0x2d6a2d:0x1e5c1e));
        cone.position.y = 2.8+l*1.2; cone.castShadow = true; tg.add(cone);
      }
      tg.position.set(tx, ty, tz); scene.add(tg);
      harvestables.push({
        id:i, mesh:tg, pos:new THREE.Vector3(tx,ty,tz),
        kind:'tree', hitsRemaining:4, totalHits:4, alive:true, hitTimer:0, collisionRadius:0.42,
        baseRotation:tg.rotation.clone(), baseScale:tg.scale.clone(),
      });
    }

    // ── ROCKS ────────────────────────────────────────
    for (let i = 0; i < rockCount; i++) {
      const rx = (Math.random()-0.5)*(S-20), rz = (Math.random()-0.5)*(S-20);
      const ry = terrainH(rx, rz);
      if (
        ry < CFG.WATER_LEVEL ||
        isNearWorldRoad(clearPaths, rx, rz, 4.2) ||
        nearHarbor(rx, rz)
      ) continue;
      const s = 0.5+Math.random()*1.8;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s,0), mat(0x808070+Math.floor(Math.random()*0x101010)));
      rock.position.set(rx, ry+s*0.4, rz); rock.rotation.set(Math.random(),Math.random(),Math.random());
      rock.castShadow = true; rock.receiveShadow = true; scene.add(rock);
      harvestables.push({
        id:treeCount+i, mesh:rock, pos:new THREE.Vector3(rx,ry+s*0.4,rz),
        kind:'rock', hitsRemaining:5, totalHits:5, alive:true, hitTimer:0, collisionRadius:s,
        baseRotation:rock.rotation.clone(), baseScale:rock.scale.clone(),
      });
    }

    // Restore purchased plots in this world's current dry areas.
    const farmPlots: FarmPlot[] = [];
    for (const saved of savedEconomy.farms) {
      let restoreTarget: FarmPlacementTarget | null = null;
      const offsets: Array<[number, number]> = [[0, 0]];
      for (let radius = 2; radius <= 30; radius += 2) {
        for (let step = 0; step < 12; step++) {
          const angle = (step / 12) * Math.PI * 2;
          offsets.push([Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius)]);
        }
      }
      for (const [offsetX, offsetZ] of offsets) {
        const x = Math.round(saved.x + offsetX), z = Math.round(saved.z + offsetZ);
        const candidate = { x, y: terrainH(x, z), z };
        if (!getFarmPlacementIssue(saved.kind, candidate, farmPlots, buildingBlocks, harvestables, infrastructure.saleKiosk)) {
          restoreTarget = candidate;
          break;
        }
      }
      if (!restoreTarget) continue;
      const offer = MARKET_OFFERS.find(item => item.kind === saved.kind)!;
      const mesh = makeFarmMesh(saved.kind);
      mesh.position.set(restoreTarget.x, restoreTarget.y, restoreTarget.z);
      const plot: FarmPlot = {
        id: saved.id,
        kind: saved.kind,
        mesh,
        pos: new THREE.Vector3(restoreTarget.x, restoreTarget.y, restoreTarget.z),
        readyAt: saved.readyAt,
        productionSeconds: offer.productionSeconds,
        ripe: Date.now() >= saved.readyAt,
      };
      setFarmRipe(plot, plot.ripe);
      scene.add(mesh);
      farmPlots.push(plot);
    }

    const storageBuildings: StorageBuildingMesh[] = [];
    for (const kind of ['materials', 'produce'] as const) {
      const saved = savedEconomy.storages[kind];
      if (saved.level < 1) continue;
      let x = saved.x;
      let z = saved.z;
      const offsets: Array<[number, number]> = [[0, 0]];
      for (let radius = 2; radius <= 36; radius += 2) {
        for (let step = 0; step < 12; step++) {
          const angle = (step / 12) * Math.PI * 2;
          offsets.push([Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius)]);
        }
      }
      const dryPosition = offsets.find(([offsetX, offsetZ]) => {
        const candidateX = Math.round(saved.x + offsetX);
        const candidateZ = Math.round(saved.z + offsetZ);
        return terrainH(candidateX, candidateZ) > CFG.WATER_LEVEL + 0.55
          && !isNearWorldRoad(clearPaths, candidateX, candidateZ, 4.5)
          && !isInsideHarborSafeZone(infrastructure, candidateX, candidateZ)
          && !isBlockedByHarvestable(candidateX, candidateZ, harvestables)
          && !farmPlots.some(plot => Math.hypot(plot.pos.x - candidateX, plot.pos.z - candidateZ) < 4.5)
          && !storageBuildings.some(building => Math.hypot(building.pos.x - candidateX, building.pos.z - candidateZ) < 7);
      });
      if (dryPosition) {
        x = Math.round(saved.x + dryPosition[0]);
        z = Math.round(saved.z + dryPosition[1]);
        saved.x = x;
        saved.z = z;
      }
      const y = terrainH(x, z);
      const mesh = makeStorageBuildingMesh(kind, saved.level);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      storageBuildings.push({ kind, mesh, pos: new THREE.Vector3(x, y, z), level: saved.level });
    }

    const buildingPreview = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color:0x86d88b, transparent:true, opacity:0.48, depthWrite:false,
      }),
    );
    const cameraOcclusionRaycaster = new THREE.Raycaster();
    buildingPreview.visible = false;
    buildingPreview.castShadow = false;
    buildingPreview.receiveShadow = false;
    scene.add(buildingPreview);
    const farmPreview = new THREE.Group();
    farmPreview.visible = false;
    scene.add(farmPreview);

    // ── SPARSE GRASS ──────────────────────────────────
    const grassGeometry = new THREE.ConeGeometry(0.075, 0.55, 3);
    grassGeometry.translate(0, 0.275, 0);
    const grassMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      side: THREE.DoubleSide,
    });
    const grass = new THREE.InstancedMesh(
      grassGeometry,
      grassMaterial,
      grassPatchCount * 3,
    );
    grass.castShadow = false;
    grass.receiveShadow = false;
    const grassColors = [
      new THREE.Color(0x6f9d45),
      new THREE.Color(0x83aa4e),
      new THREE.Color(0x91ad59),
    ];
    const grassBlade = new THREE.Object3D();
    let grassIndex = 0;
    for (let patch = 0; patch < grassPatchCount; patch++) {
      const gx = (Math.random() - 0.5) * (S - 20);
      const gz = (Math.random() - 0.5) * (S - 20);
      const gy = terrainH(gx, gz);
      if (
        gy < CFG.WATER_LEVEL + 0.3 ||
        isNearWorldRoad(clearPaths, gx, gz, 4.5) ||
        nearHarbor(gx, gz)
      ) continue;

      for (let blade = 0; blade < 3; blade++) {
        const angle = Math.random() * Math.PI * 2;
        const offset = 0.12 + Math.random() * 0.08;
        const bx = gx + Math.cos(angle) * offset;
        const bz = gz + Math.sin(angle) * offset;
        grassBlade.position.set(bx, terrainH(bx, bz), bz);
        grassBlade.rotation.set(
          (Math.random() - 0.5) * 0.25,
          angle,
          (Math.random() - 0.5) * 0.25,
        );
        grassBlade.scale.set(0.8 + Math.random() * 0.4, 0.7 + Math.random() * 0.6, 1);
        grassBlade.updateMatrix();
        grass.setMatrixAt(grassIndex, grassBlade.matrix);
        grass.setColorAt(grassIndex, grassColors[Math.floor(Math.random() * grassColors.length)]);
        grassIndex++;
      }
    }
    grass.count = grassIndex;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    scene.add(grass);

    // ── FOOD NODES ───────────────────────────────────
    const aDef = ANIMALS[animal];
    const foods: FoodNode[] = [];
    for (let i = 0; i < foodCount; i++) {
      const fx = (Math.random()-0.5)*(S-30), fz = (Math.random()-0.5)*(S-30);
      const fy = terrainH(fx, fz);
      if (
        fy < CFG.WATER_LEVEL + 0.5 ||
        isNearWorldRoad(clearPaths, fx, fz, 4.5) ||
        nearHarbor(fx, fz)
      ) continue;
      const kind: FoodNode['kind'] = aDef.diet==='herb'?'grass':aDef.diet==='carn'?'meat':(Math.random()>0.5?'grass':'berry');
      let fMesh: THREE.Mesh;
      if (kind==='grass')      fMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.9,0.7,0.25,8), mat(0x44aa44));
      else if (kind==='meat')  fMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6,0.3,0.6), mat(0xaa3322));
      else                     fMesh = new THREE.Mesh(new THREE.SphereGeometry(0.3,7,5), mat(0x8b44aa));
      fMesh.position.set(fx, fy+0.15, fz); fMesh.castShadow = true; scene.add(fMesh);
      foods.push({ id:i, mesh:fMesh, pos:new THREE.Vector3(fx,fy,fz), kind, eaten:false, respawn:0, respawnable:true });
    }

    // ── BOT ANIMALS ──────────────────────────────────
    const predatorKeys = aDef.predatedBy as unknown as AnimalKey[];
    const preyKeys = (Object.keys(ANIMALS) as AnimalKey[]).filter(k => (ANIMALS[k].predatedBy as readonly string[]).includes(animal));
    const mateGender: Gender = gender==='male'?'female':'male';
    const bots: BotAnimal[] = [];
    let mateBot: BotAnimal | null = null;

    for (let i = 0; i < botCount; i++) {
      let bx=(Math.random()-0.5)*(S-40), bz=(Math.random()-0.5)*(S-40), by=terrainH(bx,bz);
      while (by < CFG.WATER_LEVEL+1) { bx=(Math.random()-0.5)*(S-40); bz=(Math.random()-0.5)*(S-40); by=terrainH(bx,bz); }
      let role: BotRole, bKey: AnimalKey;
      let bGender: Gender = Math.random()>0.5?'male':'female';
      const r = Math.random();
      if (i===0 && predatorKeys.length===0)  { role='predator'; bKey=animal; }
      else if (!mateBot && i<3)              { role='mate'; bKey=animal; bGender=mateGender; }
      else if (predatorKeys.length>0 && r<0.4) { role='predator'; bKey=predatorKeys[Math.floor(Math.random()*predatorKeys.length)]; }
      else if (preyKeys.length>0 && r<0.7)     { role='prey';     bKey=preyKeys[Math.floor(Math.random()*preyKeys.length)]; }
      else                                      { role='neutral';  bKey=WILDLIFE_KEYS[Math.floor(Math.random()*WILDLIFE_KEYS.length)]; }

      const bSize = ANIMALS[bKey].speed/8;
      const mesh = makeAnimalMesh(bKey, bSize*0.9+0.1);
      if (role==='predator') mesh.traverse(c => { if ((c as THREE.Mesh).isMesh) { const m=(c as THREE.Mesh).material as THREE.MeshStandardMaterial; m.emissive=new THREE.Color(0x330000); m.emissiveIntensity=0.3; }});
      else if (role==='mate') mesh.traverse(c => { if ((c as THREE.Mesh).isMesh) { const m=(c as THREE.Mesh).material as THREE.MeshStandardMaterial; m.emissive=new THREE.Color(0x223300); m.emissiveIntensity=0.4; }});
      mesh.position.set(bx,by,bz); scene.add(mesh);
      const bot: BotAnimal = {
        id:i, mesh, pos:new THREE.Vector3(bx,by,bz), vel:new THREE.Vector3(),
        role, animalKey:bKey, gender:bGender, hp:100, alive:true,
        state:'wander', targetPos:new THREE.Vector3(bx,by,bz),
        stateTimer:Math.random()*3, attackTimer:0, animT:Math.random()*10,
        hitTimer:0, stunTimer:0, deathTimer:0, baseScale:mesh.scale.x,
      };
      bots.push(bot);
      if (role==='mate' && !mateBot) mateBot = bot;
    }

    // ── MATE MARKER (golden floating ring) ───────────
    let mateMarker: THREE.Group | null = null;
    if (mateBot) {
      mateMarker = new THREE.Group();
      const ringGeo = new THREE.TorusGeometry(0.9, 0.18, 8, 18);
      const ringMat = new THREE.MeshStandardMaterial({ color:0xffd700, emissive:new THREE.Color(0xffd700), emissiveIntensity:0.9, metalness:0.3, roughness:0.4 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      mateMarker.add(ring);
      const arrowGeo = new THREE.ConeGeometry(0.35, 0.7, 6);
      const arrowMesh = new THREE.Mesh(arrowGeo, ringMat);
      arrowMesh.position.y = -1.1; // points downward
      mateMarker.add(arrowMesh);
      scene.add(mateMarker);
    }

    // ── PLAYER MESH (visible in 3rd-person) ──────────
    const playerMesh = makeAnimalMesh(animal, 1.0);
    scene.add(playerMesh);

    // ── PLAYER START ─────────────────────────────────
    let startX=0, startZ=0;
    while (terrainH(startX, startZ) < CFG.WATER_LEVEL+1 || isBlockedByHarvestable(startX, startZ, harvestables)) {
      startX=(Math.random()-0.5)*60; startZ=(Math.random()-0.5)*60;
    }
    const playerPos = new THREE.Vector3(startX, terrainH(startX,startZ)+aDef.eyeH, startZ);
    setWorldMapData({
      player: { x: startX, z: startZ, heading: Math.PI },
      mate: null,
      home: null,
    });
    const playerVel = new THREE.Vector3();
    camera.position.copy(playerPos);

    threeRef.current = {
      renderer, scene, camera, terrain, bots, foods,
      waterMeshes:[waterPlane],
      clock:new THREE.Clock(),
      camPitch:0.35, camYaw:0,
      playerPos, cameraGroundY:terrainH(startX,startZ), playerVel,
      playerMesh, playerAnimT:0, playerFacing:Math.PI,
      onGround:true,
      keys:{},
      mouseButtonHeld:false,
      animFrame:0,
      pointerLocked:false,
      mateBot, mateMarker,
      infrastructure,
      compassTimer:0,
       harvestables, buildingBlocks, doors, farmPlots, storages:storageBuildings, buildingDebris:[],
      highlightedBuildingBlock:null, fadedBuildingBlocks:new Set(),
      buildingPreview,
      buildRaycaster:new THREE.Raycaster(), buildPointer:new THREE.Vector2(0,0), buildTarget:null,
      farmPreview, farmTarget:null, farmRaycaster:new THREE.Raycaster(), economySaveTimer:0,
      cameraOcclusionRaycaster,
      axeCooldown:0, axeSwingTimer:0,
    };
    saveEconomy(stateRef.current, farmPlots);

    // ── INPUT ─────────────────────────────────────────
    const onKey = (e: KeyboardEvent, down: boolean) => {
      if (worldMapOpenRef.current) {
        if (down && e.code === 'Escape') {
          e.preventDefault();
          closeWorldMap();
        }
        return;
      }
      if (stateRef.current.phase !== 'playing') return;
      if (inventoryOverlayOpenRef.current) {
        if (down && e.code === 'Escape') {
          e.preventDefault();
          closeInventoryPanels();
        }
        return;
      }
      if (doorDialogRef.current) {
        if (down && e.code === 'Escape') {
          e.preventDefault();
          closeDoorDialog();
        }
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      threeRef.current!.keys[e.code] = down;
      if (down && e.code === 'KeyQ') setShowQuests(v => !v);
      if (down && e.code === 'KeyF') handleInteract();
      if (down && e.code === 'KeyR') handleEatMeat();
      if (down && e.code === 'KeyB' && !e.repeat) { e.preventDefault(); toggleBuildMode(); }
      if (down && e.code === 'KeyG' && !e.repeat && placementItemRef.current) {
        e.preventDefault();
        placeFarmAtPointer(threeRef.current!.buildPointer.clone());
      }
      if (down && e.code === 'KeyG' && !e.repeat && buildModeRef.current) {
        e.preventDefault();
        if (buildActionRef.current === 'demolish') performBuildingActionAtPointer(threeRef.current!.buildPointer.clone());
        else placeBuildingBlock();
      }
      if (down && e.code === 'Escape' && placementItemRef.current) cancelFarmPlacement();
      else if (down && e.code === 'Escape' && buildModeRef.current) toggleBuildMode(false);
      if (down && e.code === 'KeyE' && !buildModeRef.current) handleAxeAction();
      if (down && e.code === 'Space') {
        const t = threeRef.current!;
        if (t.onGround) { t.playerVel.y = CFG.JUMP_FORCE; t.onGround = false; }
      }
    };
    const onMouse = (e: MouseEvent) => {
      const t = threeRef.current;
      if (!t) return;
      if ((buildModeRef.current || placementItemRef.current) && (e.target as HTMLElement).closest('.cam-drag-zone')) {
        t.buildPointer.set(
          (e.clientX / window.innerWidth) * 2 - 1,
          -(e.clientY / window.innerHeight) * 2 + 1,
        );
      }
      if (!t.pointerLocked && !t.mouseButtonHeld) return;
      t.camYaw -= e.movementX * 0.003;
      t.camPitch = Math.max(-0.2, Math.min(0.72, t.camPitch - e.movementY * 0.003));
    };
    const onResize = () => {
      const t = threeRef.current;
      if (!t) return;
      t.renderer.setSize(canvas.clientWidth, canvas.clientHeight);
      t.camera.aspect = canvas.clientWidth / canvas.clientHeight;
      t.camera.updateProjectionMatrix();
    };
    window.addEventListener('keydown', e => onKey(e, true));
    window.addEventListener('keyup',   e => onKey(e, false));
    window.addEventListener('mousemove', onMouse);
    window.addEventListener('resize', onResize);
    canvas.addEventListener('mousedown', () => {
      if (stateRef.current.phase === 'playing') {
        threeRef.current!.mouseButtonHeld = true;
        canvas.requestPointerLock();
      }
    });
    canvas.addEventListener('mouseup', () => {
      if (threeRef.current) threeRef.current.mouseButtonHeld = false;
    });

    // ── GAME LOOP ──────────────────────────────────────
    function gameLoop() {
      const t = threeRef.current!;
      const dt = Math.min(t.clock.getDelta(), 0.05);
      const st = stateRef.current;
      if (st.phase !== 'playing') { t.renderer.render(t.scene, t.camera); t.animFrame = requestAnimationFrame(gameLoop); return; }
      if (doorDialogRef.current || inventoryOverlayOpenRef.current) {
        t.renderer.render(t.scene, t.camera);
        t.animFrame = requestAnimationFrame(gameLoop);
        return;
      }

      st.elapsed += dt;
      t.economySaveTimer += dt;
      if (t.economySaveTimer >= 5) {
        saveEconomy(st, t.farmPlots);
        t.economySaveTimer = 0;
      }
      const aDef2 = ANIMALS[st.animal];
      for (const plot of t.farmPlots) {
        if (!plot.ripe && Date.now() >= plot.readyAt) setFarmRipe(plot, true);
      }
      for (const door of t.doors) animateWoodenDoor(door, dt);

      // ── PLAYER MOVEMENT ──────────────────────────
      const tj = touchMoveRef.current;
      const joystickRunning = tj.y <= -0.82;
      const isRun = t.keys['ShiftLeft'] || t.keys['ShiftRight'] || joystickRunning;
      const speed = isRun ? aDef2.runSpeed : aDef2.speed;
      const forward = new THREE.Vector3(-Math.sin(t.camYaw), 0, -Math.cos(t.camYaw));
      const right   = new THREE.Vector3( Math.cos(t.camYaw), 0, -Math.sin(t.camYaw));
      const move = new THREE.Vector3();

      // Keyboard
      if (t.keys['KeyW'] || t.keys['ArrowUp'])    move.add(forward);
      if (t.keys['KeyS'] || t.keys['ArrowDown'])  move.sub(forward);
      if (t.keys['KeyA'] || t.keys['ArrowLeft'])  move.sub(right);
      if (t.keys['KeyD'] || t.keys['ArrowRight']) move.add(right);

      // Touch joystick: up = forward, right = strafe
      if (Math.abs(tj.x) > 0.08 || Math.abs(tj.y) > 0.08) {
        move.addScaledVector(forward, -tj.y);
        move.addScaledVector(right, tj.x);
      }

      const isMoving = move.lengthSq() > 0.0001;
      if (isMoving) move.normalize().multiplyScalar(speed * dt);

      const previousFeetY = t.playerPos.y - aDef2.eyeH;
      t.playerVel.y += CFG.GRAVITY * dt;
      t.playerPos.y += t.playerVel.y * dt;
      moveWithWorldCollision(t.playerPos, move.x, move.z, t.harvestables, t.buildingBlocks, t.doors, aDef2.eyeH);
      for (const storage of t.storages) {
        const dx = t.playerPos.x - storage.pos.x;
        const dz = t.playerPos.z - storage.pos.z;
        const distance = Math.hypot(dx, dz);
        const collisionRadius = 2.7 + Math.min(storage.level - 1, 12) * 0.1;
        if (distance < collisionRadius) {
          const safeDistance = distance || 0.001;
          t.playerPos.x = storage.pos.x + (dx / safeDistance) * collisionRadius;
          t.playerPos.z = storage.pos.z + (dz / safeDistance) * collisionRadius;
        }
      }

      // Terrain collision
      const roadOrPierY = getWorldSurfaceHeightAt(
        t.infrastructure.walkableSurfaces,
        t.playerPos.x,
        t.playerPos.z,
      );
      const groundY = Math.max(
        terrainH(t.playerPos.x, t.playerPos.z),
        roadOrPierY ?? Number.NEGATIVE_INFINITY,
      );
      const eyeBase = groundY + aDef2.eyeH;
      if (t.playerPos.y < eyeBase) { t.playerPos.y = eyeBase; t.playerVel.y = 0; t.onGround = true; }
      else                         { t.onGround = false; }

      const currentFeetY = t.playerPos.y - aDef2.eyeH;
      if (t.playerVel.y <= 0) {
        const landingTop = findLandingSurface(
          t.playerPos.x,
          t.playerPos.z,
          previousFeetY,
          currentFeetY,
          t.buildingBlocks,
          t.harvestables,
        );
        if (landingTop !== null) {
          t.playerPos.y = landingTop + aDef2.eyeH;
          t.playerVel.y = 0;
          t.onGround = true;
        }
      }
      if (t.onGround) t.cameraGroundY = t.playerPos.y - aDef2.eyeH;

      // Map boundary
      const B = CFG.MAP_SIZE / 2 - 5;
      t.playerPos.x = Math.max(-B, Math.min(B, t.playerPos.x));
      t.playerPos.z = Math.max(-B, Math.min(B, t.playerPos.z));

      // ── PLAYER MESH & WALKING ANIMATION ──────────
      if (t.playerMesh) {
        const feetY = t.playerPos.y - aDef2.eyeH;
        if (isMoving) {
          t.playerAnimT += dt;
          const freq = isRun ? 7 : 4;
          const bob = Math.abs(Math.sin(t.playerAnimT * freq)) * 0.08;
          t.playerMesh.position.set(t.playerPos.x, feetY + bob, t.playerPos.z);
          // Animate approximate leg children (last 4-5 before tail)
          const nc = t.playerMesh.children.length;
          t.playerMesh.children.forEach((child, ci) => {
            if (ci >= nc - 5 && ci <= nc - 2) {
              (child as THREE.Object3D).rotation.x = Math.sin(t.playerAnimT * freq + ci * 1.57) * 0.45;
            }
          });
          // Face movement direction
          t.playerFacing = Math.atan2(move.x, move.z);
        } else {
          t.playerMesh.position.set(t.playerPos.x, feetY, t.playerPos.z);
          const nc = t.playerMesh.children.length;
          t.playerMesh.children.forEach((child, ci) => {
            if (ci >= nc - 5 && ci <= nc - 2) {
              (child as THREE.Object3D).rotation.x *= 0.8;
            }
          });
        }
        t.playerMesh.rotation.y = t.playerFacing;
        const axe = t.playerMesh.getObjectByName('player-axe');
        if (axe && st.axeEquipped) {
          const rest = axe.userData.restRotation as { x:number; z:number };
          if (t.axeSwingTimer > 0) {
            t.axeSwingTimer = Math.max(0, t.axeSwingTimer - dt);
            const progress = 1 - t.axeSwingTimer / 0.42;
            const swing = Math.sin(Math.min(1, progress) * Math.PI);
            axe.rotation.x = rest.x - swing * 1.75;
            axe.rotation.z = rest.z + swing * 0.25;
          } else {
            axe.rotation.x = rest.x;
            axe.rotation.z = rest.z;
          }
        }
      }
      if (t.axeCooldown > 0) t.axeCooldown = Math.max(0, t.axeCooldown - dt);

      // ── HARVESTABLE HIT REACTIONS ─────────────────
      for (const node of t.harvestables) {
        if (!node.alive) continue;
        if (node.hitTimer > 0) {
          node.hitTimer = Math.max(0, node.hitTimer - dt);
          const shake = node.hitTimer / 0.36;
          node.mesh.rotation.x = node.baseRotation.x + Math.sin(st.elapsed * 55) * 0.07 * shake;
          node.mesh.rotation.z = node.baseRotation.z + Math.cos(st.elapsed * 49) * 0.06 * shake;
        } else {
          node.mesh.rotation.copy(node.baseRotation);
        }
        if (node.kind === 'rock') {
          const damage = 1 - node.hitsRemaining / node.totalHits;
          node.mesh.scale.copy(node.baseScale).multiplyScalar(1 - damage * 0.12);
        }
      }

      // ── THIRD-PERSON CAMERA ──────────────────────
      const camDist = aDef2.camDist;
      const camH    = aDef2.camHeight;
      const pitch   = Math.max(-0.2, Math.min(0.72, t.camPitch));
      const hDist   = camDist * Math.cos(pitch);
      const vDist   = camDist * Math.sin(pitch);
      const feetY2  = t.cameraGroundY;
      t.camera.position.set(
        t.playerPos.x + Math.sin(t.camYaw) * hDist,
        feetY2 + camH + vDist,
        t.playerPos.z + Math.cos(t.camYaw) * hDist,
      );
      // Prevent camera clipping into terrain
      const camGround = terrainH(t.camera.position.x, t.camera.position.z);
      if (t.camera.position.y < camGround + 0.5) t.camera.position.y = camGround + 0.5;
      // Look at animal's body center
      t.camera.lookAt(new THREE.Vector3(t.playerPos.x, feetY2 + aDef2.eyeH * 0.55, t.playerPos.z));
      t.camera.updateMatrixWorld();
      if (placementItemRef.current) {
        t.farmRaycaster.setFromCamera(t.buildPointer, t.camera);
        const hit = t.farmRaycaster.intersectObject(t.terrain, false)[0];
        if (hit) {
          const x = Math.round(hit.point.x), z = Math.round(hit.point.z);
          const target = { x, y: terrainH(x, z), z };
          t.farmTarget = target;
          t.farmPreview.position.set(target.x, target.y, target.z);
          t.farmPreview.visible = true;
          const overlapsStorage = t.storages.some(
            storage => Math.hypot(storage.pos.x - target.x, storage.pos.z - target.z) < 4.6,
          );
          const issue = overlapsStorage
            ? 'اترك مساحة حول مباني التخزين'
            : getFarmPlacementIssue(
              placementItemRef.current, target, t.farmPlots, t.buildingBlocks, t.harvestables,
              t.infrastructure.saleKiosk,
            );
          t.farmPreview.traverse(child => {
            if (!(child instanceof THREE.Mesh)) return;
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) {
              if (material instanceof THREE.MeshStandardMaterial) {
                material.emissive.setHex(issue ? 0xb83026 : 0x6fcf75);
                material.emissiveIntensity = issue ? 0.72 : 0.45;
              }
            }
          });
        } else {
          t.farmTarget = null;
          t.farmPreview.visible = false;
        }
      } else {
        t.farmTarget = null;
        t.farmPreview.visible = false;
      }
      if (buildModeRef.current) {
        if (buildActionRef.current === 'place') {
          const rawTarget = findBuildingTarget(t.camera, t.terrain, t.buildRaycaster, t.buildingBlocks, t.buildPointer);
          const material = buildMaterialRef.current;
          const isDoor = material === 'door';
          const doorYaw = Math.round(t.camYaw / (Math.PI / 2)) * (Math.PI / 2);
          t.buildTarget = rawTarget
            ? isDoor
              ? normalizeDoorTarget(rawTarget, doorYaw, t.buildingBlocks)
              : normalizeBuildingTarget(rawTarget, material)
            : null;
          if (t.buildTarget) {
            const overlapsStorage = t.storages.some(
              storage => Math.hypot(storage.pos.x - t.buildTarget!.x, storage.pos.z - t.buildTarget!.z) < 4.6,
            );
            const issue = overlapsStorage
              ? 'اترك مساحة حول مباني التخزين'
              : isDoor
                ? getDoorPlacementIssue(
                  t.buildTarget, doorYaw, t.buildingBlocks, t.doors, t.infrastructure.saleKiosk, st.wood,
                )
                : getBuildingPlacementIssue(
                  t.buildTarget, material, t.buildingBlocks, t.doors, t.harvestables,
                  t.playerPos, t.infrastructure.saleKiosk, st.wood, st.stone,
                );
            const isRoof = material === 'wood';
            t.buildingPreview.scale.set(
              isDoor ? WOODEN_DOOR_WIDTH : isRoof ? ROOF_SIZE : 1,
              isDoor ? WOODEN_DOOR_HEIGHT : isRoof ? ROOF_THICKNESS : 1,
              isDoor ? WOODEN_DOOR_DEPTH : isRoof ? ROOF_SIZE : 1,
            );
            t.buildingPreview.position.set(
              t.buildTarget.x,
              isDoor ? terrainH(t.buildTarget.x, t.buildTarget.z) + WOODEN_DOOR_HEIGHT / 2 : t.buildTarget.y,
              t.buildTarget.z,
            );
            t.buildingPreview.rotation.y = isDoor ? doorYaw : 0;
            const previewMaterial = t.buildingPreview.material as THREE.MeshStandardMaterial;
            previewMaterial.color.setHex(issue ? 0xd85c54 : isDoor || isRoof ? 0xc18b50 : 0xc4c8c5);
            t.buildingPreview.visible = true;
          } else {
            t.buildingPreview.visible = false;
          }
          if (t.highlightedBuildingBlock) {
            const previousMaterial = t.highlightedBuildingBlock.mesh.material as THREE.MeshStandardMaterial;
            previousMaterial.emissive.setHex(0x000000);
            previousMaterial.emissiveIntensity = 1;
            t.highlightedBuildingBlock = null;
          }
        } else {
          t.buildTarget = null;
          t.buildingPreview.visible = false;
          const hoveredBlock = findBuildingBlockAt(t.camera, t.buildRaycaster, t.buildingBlocks, t.buildPointer);
          if (hoveredBlock !== t.highlightedBuildingBlock) {
            if (t.highlightedBuildingBlock) {
              const previousMaterial = t.highlightedBuildingBlock.mesh.material as THREE.MeshStandardMaterial;
              previousMaterial.emissive.setHex(0x000000);
              previousMaterial.emissiveIntensity = 1;
            }
            if (hoveredBlock) {
              const hoveredMaterial = hoveredBlock.mesh.material as THREE.MeshStandardMaterial;
              hoveredMaterial.emissive.setHex(0xa72a1e);
              hoveredMaterial.emissiveIntensity = 0.8;
            }
            t.highlightedBuildingBlock = hoveredBlock;
          }
        }
      } else {
        t.buildTarget = null;
        t.buildingPreview.visible = false;
        if (t.highlightedBuildingBlock) {
          const previousMaterial = t.highlightedBuildingBlock.mesh.material as THREE.MeshStandardMaterial;
          previousMaterial.emissive.setHex(0x000000);
          previousMaterial.emissiveIntensity = 1;
          t.highlightedBuildingBlock = null;
        }
      }

      // Fade nearby building pieces that block the third-person view of the player.
      const playerLookAt = new THREE.Vector3(t.playerPos.x, feetY2 + aDef2.eyeH * 0.55, t.playerPos.z);
      const cameraToPlayer = playerLookAt.clone().sub(t.camera.position);
      const cameraDistance = cameraToPlayer.length();
      const fadedBlocks = new Set<BuildingBlock>();
      if (cameraDistance > 0.001 && t.buildingBlocks.length) {
        t.cameraOcclusionRaycaster.set(t.camera.position, cameraToPlayer.normalize());
        t.cameraOcclusionRaycaster.far = cameraDistance;
        for (const hit of t.cameraOcclusionRaycaster.intersectObjects(t.buildingBlocks.map(block => block.mesh), false)) {
          const block = t.buildingBlocks.find(item => item.mesh === hit.object);
          if (block) fadedBlocks.add(block);
        }
        for (const block of t.buildingBlocks) {
          if (
            Math.abs(t.camera.position.x - block.x) <= block.sizeX / 2 &&
            Math.abs(t.camera.position.y - block.y) <= block.sizeY / 2 &&
            Math.abs(t.camera.position.z - block.z) <= block.sizeZ / 2
          ) fadedBlocks.add(block);
        }
      }
      for (const block of t.fadedBuildingBlocks) {
        if (fadedBlocks.has(block)) continue;
        const material = block.mesh.material as THREE.MeshStandardMaterial;
        material.transparent = false;
        material.opacity = 1;
        material.depthWrite = true;
        material.needsUpdate = true;
      }
      for (const block of fadedBlocks) {
        if (t.fadedBuildingBlocks.has(block)) continue;
        const material = block.mesh.material as THREE.MeshStandardMaterial;
        material.transparent = true;
        material.opacity = 0.2;
        material.depthWrite = false;
        material.needsUpdate = true;
      }
      t.fadedBuildingBlocks = fadedBlocks;

      // Briefly scatter small fragments when a built piece is dismantled.
      for (let i = t.buildingDebris.length - 1; i >= 0; i--) {
        const debris = t.buildingDebris[i];
        debris.life -= dt;
        debris.velocity.y -= 9 * dt;
        debris.mesh.position.addScaledVector(debris.velocity, dt);
        debris.mesh.rotation.x += dt * 4;
        debris.mesh.rotation.z += dt * 3;
        debris.mesh.scale.setScalar(Math.max(0.02, debris.life / 0.7));
        if (debris.life <= 0) {
          t.scene.remove(debris.mesh);
          debris.mesh.geometry.dispose();
          (debris.mesh.material as THREE.Material).dispose();
          t.buildingDebris.splice(i, 1);
        }
      }

      // ── MATE MARKER ──────────────────────────────
      if (t.mateMarker && t.mateBot && t.mateBot.alive) {
        const mH = ANIMALS[t.mateBot.animalKey].eyeH;
        t.mateMarker.position.set(
          t.mateBot.pos.x,
          t.mateBot.pos.y + mH * 2.0 + Math.sin(st.elapsed * 2.5) * 0.3,
          t.mateBot.pos.z,
        );
        t.mateMarker.rotation.y += dt * 2.2;
        t.mateMarker.visible = true;
      } else if (t.mateMarker) {
        t.mateMarker.visible = false;
      }

      if (st.attackFlash > 0) st.attackFlash -= dt;
      if (st.resourceNoticeTimer > 0) st.resourceNoticeTimer = Math.max(0, st.resourceNoticeTimer - dt);

      // ── QUEST: SURVIVE ───────────────────────────
      const sQ = st.quests.find(q => q.id==='survive');
      if (sQ && !sQ.done) { sQ.progress = Math.min(sQ.target, sQ.progress+dt); if (sQ.progress>=sQ.target) sQ.done=true; st.surviveTimer=sQ.progress; }

      // ── COLLECT BUTTON TARGET ────────────────────
      let collectWorldPos: THREE.Vector3 | null = null;
      let collectAction: CollectibleAction | null = null;
      let nearestFoodDistance = CFG.EAT_RANGE;
      for (const food of t.foods) {
        if (food.eaten) continue;
        const distance = t.playerPos.distanceTo(food.pos);
        if (distance < nearestFoodDistance) {
          nearestFoodDistance = distance;
          collectWorldPos = food.pos.clone();
          collectWorldPos.y += food.kind === 'meat' ? 0.75 : 1.0;
          collectAction = { kind: 'food', foodId: food.id };
        }
      }
      for (const plot of t.farmPlots) {
        if (!plot.ripe) continue;
        const distance = t.playerPos.distanceTo(plot.pos);
        if (distance < FARM_HARVEST_RANGE && (!collectWorldPos || distance < nearestFoodDistance)) {
          nearestFoodDistance = distance;
          collectWorldPos = plot.pos.clone();
          collectWorldPos.y += plot.kind === 'apple' || plot.kind === 'orange' || plot.kind === 'lemon' ? 2.1 : 1.0;
          collectAction = { kind: 'farm', farmId: plot.id };
        }
      }
      for (const storage of t.storages) {
        const distance = t.playerPos.distanceTo(storage.pos);
        if (distance < STORAGE_INTERACTION_RANGE && (!collectWorldPos || distance < nearestFoodDistance)) {
          nearestFoodDistance = distance;
          collectWorldPos = storage.pos.clone();
          collectWorldPos.y += 2.7 + Math.min(storage.level - 1, 8) * 0.28;
          collectAction = { kind: 'storage', storageKind: storage.kind };
        }
      }
      const saleKioskDistance = Math.hypot(
        t.playerPos.x - t.infrastructure.saleKiosk.x,
        t.playerPos.z - t.infrastructure.saleKiosk.z,
      );
      if (saleKioskDistance < HARBOR_SALE_INTERACTION_RANGE) {
        collectWorldPos = new THREE.Vector3(
          t.infrastructure.saleKiosk.x,
          terrainH(t.infrastructure.saleKiosk.x, t.infrastructure.saleKiosk.z) + 3.25,
          t.infrastructure.saleKiosk.z,
        );
        collectAction = { kind: 'market' };
      }

      if (collectWorldPos && collectAction) {
        const projected = collectWorldPos.project(t.camera);
        const isVisible = projected.z > -1 && projected.z < 1
          && projected.x >= -1 && projected.x <= 1
          && projected.y >= -1 && projected.y <= 1;
        if (isVisible) {
          const nextTarget: CollectButtonTarget = {
            x: ((projected.x + 1) / 2) * window.innerWidth,
            y: ((1 - projected.y) / 2) * window.innerHeight,
            action: collectAction,
            label: collectAction.kind === 'market'
              ? 'بيع'
              : collectAction.kind === 'farm'
                ? 'حصاد'
                : collectAction.kind === 'storage' ? 'فتح المخزن' : 'تحصيل',
          };
          setCollectTarget(previous => previous
            && sameCollectibleAction(previous.action, nextTarget.action)
            && Math.abs(previous.x - nextTarget.x) < 1.5
            && Math.abs(previous.y - nextTarget.y) < 1.5
            ? previous
            : nextTarget);
        } else {
          setCollectTarget(previous => previous === null ? previous : null);
        }
      } else {
        setCollectTarget(previous => previous === null ? previous : null);
      }

      // ── OTHER INTERACTION HINTS ───────────────────
      const nearbyDoor = t.doors.find(
        door => Math.hypot(door.x - t.playerPos.x, door.z - t.playerPos.z) < 2.4,
      );
      setDoorAction(current => {
        if (!nearbyDoor) return current === null ? current : null;
        const next: DoorActionPrompt = {
          doorId: nearbyDoor.id,
          action: nearbyDoor.isOpen ? 'close' : 'open',
          isOwner: nearbyDoor.ownerId === LOCAL_PLAYER_OWNER_ID,
        };
        return current?.doorId === next.doorId
          && current.action === next.action
          && current.isOwner === next.isOwner
          ? current
          : next;
      });
      let hint = nearbyDoor ? (nearbyDoor.isOpen ? 'إغلاق الباب' : 'فتح الباب') : '';
      if (!hint && saleKioskDistance < HARBOR_SALE_INTERACTION_RANGE) {
        hint = 'اضغط F أو زر البيع لعرض عقود الميناء';
      }
      if (!hint && t.mateBot && t.mateBot.alive && st.allQuestsDone) {
        if (t.playerPos.distanceTo(t.mateBot.pos) < CFG.MATE_INTERACT_DIST+1) hint='اضغط F للتفاعل 💚';
      } else if (!hint && t.mateBot && t.mateBot.alive && !st.allQuestsDone) {
        if (t.playerPos.distanceTo(t.mateBot.pos) < CFG.MATE_INTERACT_DIST) {
          const mQ = st.quests.find(q=>q.id==='mate');
          if (mQ && !mQ.done) { mQ.progress=1; mQ.done=true; }
          hint='💚 وجدت شريكاً! أكمل المهام أولاً';
        }
      }
      if (!hint) {
        const nearbyStorage = t.storages
          .map(storage => ({ storage, distance: t.playerPos.distanceTo(storage.pos) }))
          .filter(({ distance }) => distance < STORAGE_INTERACTION_RANGE)
          .sort((left, right) => left.distance - right.distance)[0]?.storage;
        if (nearbyStorage) {
          hint = `اضغط F لفتح ${nearbyStorage.kind === 'materials' ? 'مخزن المواد' : 'مخزن المحاصيل'}`;
        }
      }
      if (!hint) {
        const ripeFarm = t.farmPlots.find(plot =>
          plot.ripe && t.playerPos.distanceTo(plot.pos) < FARM_HARVEST_RANGE
        );
        if (ripeFarm) hint = `اضغط F لحصاد ${GOOD_NAMES[ripeFarm.kind]}`;
      }
      if (!hint) {
        let nearestHarvestDistance = Infinity;
        let nearestHarvest: Harvestable | null = null;
        for (const node of t.harvestables) {
          if (!node.alive) continue;
          const dx = t.playerPos.x - node.pos.x, dz = t.playerPos.z - node.pos.z;
          const distance = Math.sqrt(dx*dx + dz*dz);
          if (distance < nearestHarvestDistance) {
            nearestHarvestDistance = distance;
            nearestHarvest = node;
          }
        }
        if (nearestHarvest && nearestHarvestDistance < 5.5) {
          hint = st.axeEquipped
            ? `🪓 اضغط زر الفأس لضرب ${nearestHarvest.kind==='tree'?'الشجرة':'الصخرة'}`
            : 'اقترب من شجرة أو صخرة واضغط زر الفأس لحمله';
        }
      }
      if (!hint) {
        let nearestAnimal: BotAnimal | null = null;
        let nearestAnimalDistance = Infinity;
        for (const bot of t.bots) {
          if (!bot.alive || bot.role==='mate') continue;
          const dx=t.playerPos.x-bot.pos.x, dz=t.playerPos.z-bot.pos.z;
          const distance=Math.sqrt(dx*dx+dz*dz);
          if (distance<nearestAnimalDistance) { nearestAnimal=bot; nearestAnimalDistance=distance; }
        }
        if (nearestAnimal && nearestAnimalDistance<5.5) {
          hint = st.axeEquipped
            ? `🪓 اضغط زر الفأس لضرب ${ANIMALS[nearestAnimal.animalKey].nameAr}`
            : 'اقترب من الحيوان وجهّز الفأس لصيده أو الدفاع عن نفسك';
        }
      }
      if (!hint && st.meat > 0 && st.power < 100) hint='🥩 لديك لحم في المخزون؛ اضغط زر الأكل لاستعادة القوة';
      setInteraction(hint);

      // ── FOOD RESPAWN ─────────────────────────────
      for (const f of t.foods) {
        if (f.eaten && f.respawnable) {
          f.respawn-=dt;
          if (f.respawn<=0) { f.eaten=false; f.mesh.visible=true; }
        }
      }

      const playerInHarborSafeZone = isInsideHarborSafeZone(
        t.infrastructure, t.playerPos.x, t.playerPos.z,
      );
      if (playerInHarborSafeZone !== harborSafeZoneRef.current) {
        harborSafeZoneRef.current = playerInHarborSafeZone;
        setIsInHarborSafeZone(playerInHarborSafeZone);
        st.resourceNotice = playerInHarborSafeZone
          ? 'دخلت المنطقة الآمنة للميناء؛ البناء والقتال متوقفان هنا'
          : 'غادرت المنطقة الآمنة للميناء';
        st.resourceNoticeTimer = 2.8;
      }

      // ── BOT UPDATE ──────────────────────────────
      for (const bot of t.bots) {
        if (!bot.alive) {
          if (bot.deathTimer > 0) {
            bot.deathTimer = Math.max(0, bot.deathTimer - dt);
            const fallProgress = 1 - bot.deathTimer / 0.65;
            bot.mesh.rotation.z = Math.sin(Math.min(1, fallProgress) * Math.PI / 2) * 1.45;
            if (bot.deathTimer === 0) {
              const ground = terrainH(bot.pos.x, bot.pos.z);
              const meatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.48), mat(0xa9362b));
              meatMesh.position.set(bot.pos.x, ground + 0.22, bot.pos.z);
              meatMesh.castShadow = true;
              t.scene.add(meatMesh);
              const meatId = t.foods.reduce((maxId, food) => Math.max(maxId, food.id), -1) + 1;
              t.foods.push({
                id:meatId, mesh:meatMesh, pos:new THREE.Vector3(bot.pos.x, ground, bot.pos.z),
                kind:'meat', eaten:false, respawn:0, respawnable:false,
              });
              t.scene.remove(bot.mesh);
            }
          }
          continue;
        }
        bot.animT += dt; bot.stateTimer -= dt;
        if (bot.attackTimer>0) bot.attackTimer-=dt;
        if (bot.hitTimer>0) bot.hitTimer=Math.max(0,bot.hitTimer-dt);
        if (bot.stunTimer>0) bot.stunTimer=Math.max(0,bot.stunTimer-dt);
        const distToPlayer = bot.pos.distanceTo(t.playerPos);
        if (bot.role==='predator') {
          const predatorInSafeZone = isInsideHarborSafeZone(t.infrastructure, bot.pos.x, bot.pos.z);
          if (playerInHarborSafeZone || predatorInSafeZone) {
            if (bot.state === 'attack' || bot.state === 'chase') {
              bot.state = 'wander';
              bot.stateTimer = 0;
              bot.attackTimer = CFG.PREDATOR_ATK_RATE;
            }
          } else {
            if (bot.state!=='attack' && distToPlayer<CFG.PREDATOR_SIGHT) bot.state=distToPlayer<CFG.PREDATOR_ATTACK_RANGE?'attack':'chase';
            else if (bot.state==='chase' && distToPlayer>CFG.PREDATOR_SIGHT*1.3) { bot.state='wander'; bot.stateTimer=3; }
            else if (bot.state==='attack' && distToPlayer>CFG.PREDATOR_ATTACK_RANGE*1.5) bot.state='chase';
          }
          if (bot.stateTimer<=0 && bot.state==='wander') { bot.targetPos.set(bot.pos.x+(Math.random()-0.5)*40,0,bot.pos.z+(Math.random()-0.5)*40); bot.stateTimer=3+Math.random()*3; }
          if (!playerInHarborSafeZone && !predatorInSafeZone && bot.state==='attack' && bot.attackTimer<=0) { st.power=Math.max(0,st.power-CFG.PREDATOR_ATK_DMG); st.attackFlash=0.25; bot.attackTimer=CFG.PREDATOR_ATK_RATE; }
        } else if (bot.role==='prey') {
          if (distToPlayer<CFG.PREY_FLEE_DIST) { bot.state='flee'; const awayDir=bot.pos.clone().sub(t.playerPos).normalize(); bot.targetPos.copy(bot.pos).addScaledVector(awayDir,30); }
          else if (bot.stateTimer<=0) { bot.state='wander'; bot.targetPos.set(bot.pos.x+(Math.random()-0.5)*30,0,bot.pos.z+(Math.random()-0.5)*30); bot.stateTimer=2+Math.random()*3; }
        } else {
          if (bot.stateTimer<=0) { bot.targetPos.set(bot.pos.x+(Math.random()-0.5)*25,0,bot.pos.z+(Math.random()-0.5)*25); bot.stateTimer=4+Math.random()*4; }
          bot.state='wander';
        }
        if (bot.stunTimer<=0 && bot.state!=='attack' && bot.state!=='idle') {
          const bSpeed=ANIMALS[bot.animalKey].speed*(bot.state==='flee'?1.3:0.7);
          const dir=bot.targetPos.clone().sub(bot.pos); dir.y=0;
          if (dir.lengthSq()>0.25) { dir.normalize().multiplyScalar(bSpeed*dt); bot.pos.add(dir); }
          const B2=CFG.MAP_SIZE/2-8;
          bot.pos.x=Math.max(-B2,Math.min(B2,bot.pos.x)); bot.pos.z=Math.max(-B2,Math.min(B2,bot.pos.z));
        }
        const bGround=terrainH(bot.pos.x,bot.pos.z); bot.pos.y=bGround; bot.mesh.position.copy(bot.pos);
        if (bot.state!=='idle') {
          const dir2=bot.targetPos.clone().sub(bot.pos); dir2.y=0;
          if (dir2.lengthSq()>0.1) bot.mesh.rotation.y=Math.atan2(dir2.x,dir2.z);
        }
        if (bot.hitTimer > 0) {
          const hitProgress = 1 - bot.hitTimer / 0.38;
          bot.mesh.rotation.z = Math.sin(st.elapsed * 42) * 0.18;
          bot.mesh.scale.setScalar(bot.baseScale * (1 + Math.sin(hitProgress * Math.PI) * 0.12));
        } else {
          bot.mesh.rotation.z = 0;
          bot.mesh.scale.setScalar(bot.baseScale);
        }
        const walkSpeed=bot.state==='wander'?2:4;
        bot.mesh.children.forEach((child,ci) => {
          if (ci>=6 && ci<=9) (child as THREE.Mesh).rotation.x=Math.sin(bot.animT*walkSpeed+ci*Math.PI/2)*0.4;
        });
      }

      // ── WORLD MAP UPDATE ─────────────────────────
      t.compassTimer += dt;
      if (t.compassTimer >= 0.2) {
        t.compassTimer = 0;
        const px = t.playerPos.x, pz = t.playerPos.z;
        const mate = t.mateBot?.alive
          ? { x: t.mateBot.pos.x, z: t.mateBot.pos.z }
          : null;
        let home: WorldMapPoint | null = null;
        for (const door of t.doors) {
          if (door.ownerId === LOCAL_PLAYER_OWNER_ID) {
            home = { x: door.x, z: door.z };
          }
        }

        setWorldMapData({
          player: { x: px, z: pz, heading: t.playerFacing },
          mate,
          home,
        });
      }

      // ── CHECK DEATH ──────────────────────────────
      if (st.power <= 0) {
        st.phase='dead';
        saveEconomy(st, t.farmPlots);
        setUi({...st});
        t.renderer.render(t.scene,t.camera);
        return;
      }
      if (!st.allQuestsDone && st.quests.every(q=>q.done)) st.allQuestsDone=true;

      t.renderer.render(t.scene, t.camera);
      setUi({ ...st });
      t.animFrame = requestAnimationFrame(gameLoop);
    }

    (threeRef.current as any)._cleanup = () => {
      cancelAnimationFrame(threeRef.current?.animFrame ?? 0);
      window.removeEventListener('keydown', e => onKey(e, true));
      window.removeEventListener('keyup',   e => onKey(e, false));
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
    threeRef.current!.animFrame = requestAnimationFrame(gameLoop);
  }, [closeDoorDialog, closeWorldMap, closeInventoryPanels]);

  // ── INTERACTION HANDLER ───────────────────────────────
  const handleInteract = useCallback((target?: CollectibleAction) => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing') return;
    if (!target) {
      const nearbyDoor = t.doors.find(door => Math.hypot(door.x - t.playerPos.x, door.z - t.playerPos.z) < 2.4);
      if (nearbyDoor) {
        if (nearbyDoor.ownerId === LOCAL_PLAYER_OWNER_ID) {
          nearbyDoor.isOpen = !nearbyDoor.isOpen;
          st.resourceNotice = nearbyDoor.isOpen ? 'فُتح الباب ويمكنك الدخول' : 'أُغلق الباب';
          st.resourceNoticeTimer = 2;
          setUi({ ...st });
        } else {
          openDoorDialog({
            mode: 'unlock',
            doorId: nearbyDoor.id,
            action: nearbyDoor.isOpen ? 'close' : 'open',
          });
        }
        return;
      }
    }
    if (target?.kind === 'market') {
      openHarborSalePanel();
      return;
    }
    if (!target && Math.hypot(
      t.playerPos.x - t.infrastructure.saleKiosk.x,
      t.playerPos.z - t.infrastructure.saleKiosk.z,
    ) < HARBOR_SALE_INTERACTION_RANGE) {
      openHarborSalePanel();
      return;
    }
    const storageTarget = target?.kind === 'storage'
      ? t.storages.find(storage => storage.kind === target.storageKind)
      : target ? undefined : t.storages
        .map(storage => ({ storage, distance: t.playerPos.distanceTo(storage.pos) }))
        .filter(({ distance }) => distance < STORAGE_INTERACTION_RANGE)
        .sort((left, right) => left.distance - right.distance)[0]?.storage;
    if (storageTarget && t.playerPos.distanceTo(storageTarget.pos) < STORAGE_INTERACTION_RANGE) {
      openStoragePanel(storageTarget.kind);
      return;
    }
    if (target?.kind === 'storage') return;
    const nearbyRipeFarm = t.farmPlots.find(plot =>
      plot.ripe && t.playerPos.distanceTo(plot.pos) < FARM_HARVEST_RANGE
    );
    const farmTarget = target?.kind === 'farm'
      ? t.farmPlots.find(plot => plot.id === target.farmId && plot.ripe && t.playerPos.distanceTo(plot.pos) < FARM_HARVEST_RANGE)
      : target ? undefined : nearbyRipeFarm;
    if (farmTarget) {
      const backpackCount = countResources(st);
      const backpackCapacity = getBackpackCapacity(st.backpackLevel);
      if (backpackCount >= backpackCapacity) {
        st.resourceNotice = `الحقيبة ممتلئة (${backpackCount}/${backpackCapacity})؛ أودع الموارد أو رقِّ الحقيبة`;
        st.resourceNoticeTimer = 2.8;
        setUi({ ...st });
        return;
      }
      st[farmTarget.kind] += 1;
      farmTarget.readyAt = Date.now() + farmTarget.productionSeconds * 1000;
      setFarmRipe(farmTarget, false);
      st.resourceNotice = `حصدت ${GOOD_NAMES[farmTarget.kind]}؛ ستنضج الثمار التالية قريباً`;
      st.resourceNoticeTimer = 2.6;
      saveEconomy(st, t.farmPlots);
      setUi({ ...st });
      return;
    }
    if (target?.kind === 'farm') return;
    const isNearby = (food: FoodNode) => !food.eaten && t.playerPos.distanceTo(food.pos) < CFG.EAT_RANGE;
    const food = target?.kind === 'food'
      ? t.foods.find(item => item.id === target.foodId && isNearby(item))
      : t.foods.find(item => item.kind==='meat' && isNearby(item))
        ?? t.foods.find(item => item.kind!=='meat' && isNearby(item));
    if (food) {
      if (food.kind === 'meat' && countResources(st) >= getBackpackCapacity(st.backpackLevel)) {
        st.resourceNotice = `الحقيبة ممتلئة (${countResources(st)}/${getBackpackCapacity(st.backpackLevel)})؛ أودع الموارد أو رقِّ الحقيبة`;
        st.resourceNoticeTimer = 2.8;
        setUi({ ...st });
        return;
      }
      food.eaten=true;
      food.mesh.visible=false;
      food.respawn=food.respawnable?25+Math.random()*15:0;
      if (food.kind==='meat') {
        st.meat += 1;
        st.resourceNotice = 'جمعت قطعة لحم؛ يمكنك تناولها من المخزون';
        st.resourceNoticeTimer = 2.4;
        setUi({...st});
        return;
    }
      st.power=Math.min(100,st.power+CFG.EAT_POWER);
      const eQ=st.quests.find(q=>q.id==='eat'); if (eQ&&!eQ.done) { eQ.progress=Math.min(eQ.target,eQ.progress+1); if (eQ.progress>=eQ.target) eQ.done=true; }
      setUi({...st}); return;
    }
    if (target) return;
    const currentGround = terrainH(t.playerPos.x, t.playerPos.z);
    let nearWater = currentGround < CFG.WATER_LEVEL + 1.5;
    if (!nearWater) {
      for (let angleIndex = 0; angleIndex < 8; angleIndex++) {
        const angle = (angleIndex / 8) * Math.PI * 2;
        const waterX = t.playerPos.x + Math.cos(angle) * CFG.WATER_DRINK_RANGE;
        const waterZ = t.playerPos.z + Math.sin(angle) * CFG.WATER_DRINK_RANGE;
        if (terrainH(waterX, waterZ) < CFG.WATER_LEVEL + 0.3) {
          nearWater = true;
          break;
        }
      }
    }
    if (nearWater) {
      st.power=Math.min(100,st.power+CFG.DRINK_POWER);
      const dQ=st.quests.find(q=>q.id==='drink'); if (dQ&&!dQ.done) { dQ.progress=Math.min(dQ.target,dQ.progress+1); if (dQ.progress>=dQ.target) dQ.done=true; }
      setUi({...st}); return;
    }
    if (t.mateBot&&t.mateBot.alive&&st.allQuestsDone) {
      if (t.playerPos.distanceTo(t.mateBot.pos)<CFG.MATE_INTERACT_DIST+1) { st.phase='mated'; setUi({...st}); }
    }
  }, [openDoorDialog, openHarborSalePanel, openStoragePanel]);

  const handleEatMeat = useCallback(() => {
    const st = stateRef.current;
    if (st.phase !== 'playing') return;
    if (st.meat < 1) {
      st.resourceNotice = 'لا يوجد لحم في المخزون';
      st.resourceNoticeTimer = 2;
      setUi({...st});
      return;
    }
    st.meat -= 1;
    st.power = Math.min(100, st.power + CFG.EAT_POWER);
    const eQ=st.quests.find(q=>q.id==='eat');
    if (eQ && !eQ.done) {
      eQ.progress=Math.min(eQ.target,eQ.progress+1);
      if (eQ.progress>=eQ.target) eQ.done=true;
    }
    st.resourceNotice = `تناولت قطعة لحم واستعدت ${CFG.EAT_POWER}% قوة`;
    st.resourceNoticeTimer = 2.4;
    saveEconomy(st, threeRef.current?.farmPlots ?? []);
    setUi({...st});
  }, []);

  const cancelFarmPlacement = useCallback(() => {
    const t = threeRef.current;
    placementItemRef.current = null;
    setPlacementItem(null);
    if (t) {
      t.farmTarget = null;
      t.farmPreview.visible = false;
      for (const child of [...t.farmPreview.children]) {
        const model = child as THREE.Group;
        t.farmPreview.remove(child);
        disposeFarmMesh(model);
      }
    }
  }, []);

  const beginFarmPurchase = useCallback((kind: FarmKind) => {
    const t = threeRef.current;
    const st = stateRef.current;
    const offer = MARKET_OFFERS.find(item => item.kind === kind);
    if (!t || !offer || st.phase !== 'playing') return;
    if (isInsideHarborSafeZone(t.infrastructure, t.playerPos.x, t.playerPos.z)) {
      st.resourceNotice = 'لا يمكن بدء البناء داخل المنطقة الآمنة للميناء';
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }
    if (st.coins < offer.price) {
      st.resourceNotice = `تحتاج ${offer.price} قطعة نقدية لشراء ${offer.title}`;
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }

    cancelFarmPlacement();
    buildModeRef.current = false;
    setBuildMode(false);
    t.buildingPreview.visible = false;
    t.buildTarget = null;
    const preview = makeFarmMesh(kind);
    preview.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) {
          material.transparent = true;
          material.opacity = 0.58;
          material.depthWrite = false;
          material.needsUpdate = true;
        }
      }
    });
    t.farmPreview.add(preview);
    t.farmPreview.visible = true;
    placementItemRef.current = kind;
    setPlacementItem(kind);
    inventoryOverlayOpenRef.current = false;
    activeStorageRef.current = null;
    setShowStore(false);
    setShowHarborSale(false);
    setShowQuests(false);
    st.resourceNotice = `اختر أرضاً جافة لوضع ${offer.title}؛ تُخصم العملات عند التثبيت`;
    st.resourceNoticeTimer = 3;
    setUi({ ...st });
  }, [cancelFarmPlacement]);

  const placeFarmAtPointer = useCallback((pointer: THREE.Vector2) => {
    const t = threeRef.current;
    const st = stateRef.current;
    const kind = placementItemRef.current;
    if (!t || !kind || st.phase !== 'playing') return;
    t.camera.updateMatrixWorld();
    t.farmRaycaster.setFromCamera(pointer, t.camera);
    const hit = t.farmRaycaster.intersectObject(t.terrain, false)[0];
    if (!hit) {
      st.resourceNotice = 'وجّه المؤشر إلى أرض جافة داخل العالم';
      st.resourceNoticeTimer = 2;
      setUi({ ...st });
      return;
    }

    const x = Math.round(hit.point.x), z = Math.round(hit.point.z);
    const target = { x, y: terrainH(x, z), z };
    const overlapsStorage = t.storages.some(
      storage => Math.hypot(storage.pos.x - target.x, storage.pos.z - target.z) < 4.6,
    );
    const issue = overlapsStorage
      ? 'اترك مساحة حول مباني التخزين'
      : getFarmPlacementIssue(
        kind, target, t.farmPlots, t.buildingBlocks, t.harvestables, t.infrastructure.saleKiosk,
      );
    if (issue) {
      st.resourceNotice = issue;
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }

    const offer = MARKET_OFFERS.find(item => item.kind === kind);
    if (!offer || st.coins < offer.price) {
      st.resourceNotice = 'لم تعد تملك رصيداً كافياً لهذا الغرس';
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }

    st.coins -= offer.price;
    const mesh = makeFarmMesh(kind);
    mesh.position.set(target.x, target.y, target.z);
    const plot: FarmPlot = {
      id: t.farmPlots.reduce((highest, farm) => Math.max(highest, farm.id), 0) + 1,
      kind,
      mesh,
      pos: new THREE.Vector3(target.x, target.y, target.z),
      readyAt: Date.now() + offer.productionSeconds * 1000,
      productionSeconds: offer.productionSeconds,
      ripe: false,
    };
    t.scene.add(mesh);
    t.farmPlots.push(plot);
    saveEconomy(st, t.farmPlots);
    cancelFarmPlacement();
    st.resourceNotice = `تم وضع ${offer.title}؛ الإنتاج خلال ${offer.productionSeconds} ثانية`;
    st.resourceNoticeTimer = 3;
    setUi({ ...st });
  }, [cancelFarmPlacement]);

  const performFarmPlacementAt = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    placeFarmAtPointer(new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    ));
  }, [placeFarmAtPointer]);

  const handleBuildStorage = useCallback((kind: StorageKind) => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing') return;
    if (isInsideHarborSafeZone(t.infrastructure, t.playerPos.x, t.playerPos.z)) {
      st.resourceNotice = 'لا يمكن البناء داخل المنطقة الآمنة للميناء';
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }
    if (st.storages[kind].level > 0) {
      st.resourceNotice = 'هذا المخزن مبني بالفعل؛ اقترب منه لفتحه';
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    if (st.coins < STORAGE_BUILD_COST) {
      st.resourceNotice = `تحتاج ${STORAGE_BUILD_COST} قطعة نقدية لبناء المخزن`;
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }

    const paths = [...t.infrastructure.roads, ...t.infrastructure.piers];
    let position: { x: number; z: number } | null = null;
    for (let radius = 6; radius <= 34 && !position; radius += 2) {
      for (let step = 0; step < 16; step++) {
        const angle = (step / 16) * Math.PI * 2;
        const x = Math.round(t.playerPos.x + Math.cos(angle) * radius);
        const z = Math.round(t.playerPos.z + Math.sin(angle) * radius);
        if (
          Math.abs(x) > CFG.MAP_SIZE / 2 - 5 ||
          Math.abs(z) > CFG.MAP_SIZE / 2 - 5 ||
          terrainH(x, z) <= CFG.WATER_LEVEL + 0.55 ||
          isNearWorldRoad(paths, x, z, 4.6) ||
          Math.hypot(x - t.infrastructure.harbor.x, z - t.infrastructure.harbor.z) < 13 ||
          isWithinSafeBuildFootprint(t.infrastructure.saleKiosk, x, z, 2.5) ||
          isBlockedByHarvestable(x, z, t.harvestables) ||
          t.farmPlots.some(plot => Math.hypot(plot.pos.x - x, plot.pos.z - z) < 4.8) ||
          t.storages.some(storage => Math.hypot(storage.pos.x - x, storage.pos.z - z) < 7.2) ||
          t.buildingBlocks.some(block => Math.hypot(block.x - x, block.z - z) < 3.2)
        ) continue;
        position = { x, z };
        break;
      }
    }
    if (!position) {
      st.resourceNotice = 'لم أجد مساحة جافة مناسبة لبناء المخزن؛ تحرك إلى أرض مفتوحة وحاول مجدداً';
      st.resourceNoticeTimer = 3;
      setUi({ ...st });
      return;
    }

    st.coins -= STORAGE_BUILD_COST;
    const storage: StorageRecord = {
      ...st.storages[kind],
      level: 1,
      x: position.x,
      z: position.z,
    };
    st.storages = { ...st.storages, [kind]: storage };
    const y = terrainH(position.x, position.z);
    const mesh = makeStorageBuildingMesh(kind, 1);
    mesh.position.set(position.x, y, position.z);
    t.scene.add(mesh);
    t.storages.push({ kind, mesh, pos: new THREE.Vector3(position.x, y, position.z), level: 1 });
    st.resourceNotice = `بُني ${kind === 'materials' ? 'مخزن المواد والمعدات' : 'مخزن المحاصيل والثمار'}؛ اقترب منه للتخزين`;
    st.resourceNoticeTimer = 3;
    saveEconomy(st, t.farmPlots);
    setUi({ ...st });
  }, []);

  const handleUpgradeBackpack = useCallback(() => {
    const st = stateRef.current;
    if (st.phase !== 'playing') return;
    const cost = getBackpackUpgradeCost(st.backpackLevel);
    if (st.coins < cost) {
      st.resourceNotice = `تحتاج ${cost} قطعة نقدية لترقية الحقيبة`;
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }
    st.coins -= cost;
    st.backpackLevel += 1;
    st.resourceNotice = `ارتقت الحقيبة إلى المستوى ${st.backpackLevel}؛ سعتها ${getBackpackCapacity(st.backpackLevel)} قطعة`;
    st.resourceNoticeTimer = 2.8;
    saveEconomy(st, threeRef.current?.farmPlots ?? []);
    setUi({ ...st });
  }, []);

  const handleUpgradeStorage = useCallback((kind: StorageKind) => {
    const t = threeRef.current;
    const st = stateRef.current;
    const current = st.storages[kind];
    if (!t || current.level < 1 || st.phase !== 'playing') return;
    const cost = getStorageUpgradeCost(current.level);
    if (st.coins < cost) {
      st.resourceNotice = `تحتاج ${cost} قطعة نقدية لترقية المخزن`;
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }
    const nextLevel = current.level + 1;
    st.coins -= cost;
    st.storages = { ...st.storages, [kind]: { ...current, level: nextLevel } };
    const buildingIndex = t.storages.findIndex(building => building.kind === kind);
    const previous = buildingIndex >= 0 ? t.storages[buildingIndex] : undefined;
    if (previous) {
      t.scene.remove(previous.mesh);
      disposeStorageBuildingMesh(previous.mesh);
    }
    const mesh = makeStorageBuildingMesh(kind, nextLevel);
    const y = terrainH(current.x, current.z);
    mesh.position.set(current.x, y, current.z);
    t.scene.add(mesh);
    const upgradedBuilding = { kind, mesh, pos: new THREE.Vector3(current.x, y, current.z), level: nextLevel };
    if (buildingIndex >= 0) t.storages[buildingIndex] = upgradedBuilding;
    else t.storages.push(upgradedBuilding);
    st.resourceNotice = `ترقى المخزن إلى المستوى ${nextLevel}؛ سعته الآن ${getStorageCapacity(nextLevel)} قطعة`;
    st.resourceNoticeTimer = 2.8;
    saveEconomy(st, t.farmPlots);
    setUi({ ...st });
  }, []);

  const handleStorageTransfer = useCallback((
    kind: StorageKind,
    good: MarketGood,
    direction: StorageTransferDirection,
    requestedAmount: number,
  ) => {
    const st = stateRef.current;
    const storage = st.storages[kind];
    if (st.phase !== 'playing' || storage.level < 1) return;
    if (direction === 'deposit' && !STORAGE_GOODS[kind].includes(good)) {
      st.resourceNotice = kind === 'materials'
        ? 'مخزن المواد يقبل الخشب والحجر فقط'
        : 'مخزن المحاصيل لا يقبل المواد؛ انقل المحاصيل والثمار فقط';
      st.resourceNoticeTimer = 2.6;
      setUi({ ...st });
      return;
    }
    const amount = Math.max(0, Math.floor(requestedAmount));
    const bagUsed = countResources(st);
    const storageUsed = countResources(storage.inventory);
    const bagCapacity = getBackpackCapacity(st.backpackLevel);
    const storageCapacity = getStorageCapacity(storage.level);
    let moved = 0;
    if (direction === 'deposit') {
      moved = Math.min(amount, st[good], Math.max(0, storageCapacity - storageUsed));
      st[good] -= moved;
    } else {
      moved = Math.min(amount, storage.inventory[good], Math.max(0, bagCapacity - bagUsed));
      st[good] += moved;
    }
    if (moved < 1) {
      st.resourceNotice = direction === 'deposit'
        ? 'لا توجد مساحة كافية في المخزن أو لا تملك هذه الموارد في الحقيبة'
        : 'لا توجد مساحة كافية في الحقيبة أو لا توجد كمية للسحب';
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }
    const nextStorage = {
      ...storage,
      inventory: {
        ...storage.inventory,
        [good]: direction === 'deposit' ? storage.inventory[good] + moved : storage.inventory[good] - moved,
      },
    };
    st.storages = { ...st.storages, [kind]: nextStorage };
    st.resourceNotice = direction === 'deposit'
      ? `أودعت ${moved} من ${GOOD_NAMES[good]}`
      : `سحبت ${moved} من ${GOOD_NAMES[good]}`;
    st.resourceNoticeTimer = 2;
    saveEconomy(st, threeRef.current?.farmPlots ?? []);
    setUi({ ...st });
  }, []);

  const handleDiscardInventoryGood = useCallback((good: MarketGood, requestedAmount: number) => {
    const st = stateRef.current;
    if (st.phase !== 'playing') return;
    const amount = Math.min(st[good], Math.max(0, Math.floor(requestedAmount)));
    if (amount < 1) return;
    st[good] -= amount;
    st.resourceNotice = `تخلصت من ${amount} من ${GOOD_NAMES[good]}`;
    st.resourceNoticeTimer = 2.1;
    saveEconomy(st, threeRef.current?.farmPlots ?? []);
    setUi({ ...st });
  }, []);

  const handleCompleteHarborSale = useCallback((good: MarketGood) => {
    const t = threeRef.current;
    const st = stateRef.current;
    const contract = HARBOR_SALE_CONTRACTS.find(item => item.good === good);
    if (!t || st.phase !== 'playing' || !contract) return;
    const distance = Math.hypot(
      t.playerPos.x - t.infrastructure.saleKiosk.x,
      t.playerPos.z - t.infrastructure.saleKiosk.z,
    );
    if (distance >= HARBOR_SALE_INTERACTION_RANGE) {
      st.resourceNotice = 'اقترب من كشك البيع في الميناء لإتمام العقد';
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    if (st[good] < contract.quantity) {
      st.resourceNotice = `تحتاج ${contract.quantity} من ${GOOD_NAMES[good]} لإتمام الدفعة`;
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    st[good] -= contract.quantity;
    st.coins += contract.reward;
    st.resourceNotice = `سُلّمت ${contract.quantity} من ${GOOD_NAMES[good]} مقابل ${contract.reward} عملة`;
    st.resourceNoticeTimer = 2.5;
    saveEconomy(st, threeRef.current?.farmPlots ?? []);
    setUi({ ...st });
  }, []);

  // ── AXE EQUIP AND HARVEST ─────────────────────────────
  const handleAxeAction = useCallback(() => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing') return;
    const axe = t.playerMesh?.getObjectByName('player-axe');
    if (!st.axeEquipped) {
      st.axeEquipped = true;
      if (axe) axe.visible = true;
      st.resourceNotice = 'تم تجهيز الفأس';
      st.resourceNoticeTimer = 2;
      setUi({ ...st });
      return;
    }
    if (t.axeCooldown > 0) return;
    t.axeCooldown = 0.58;
    t.axeSwingTimer = 0.42;

    let target: Harvestable | null = null;
    let nearestHarvestDistance = Infinity;
    for (const node of t.harvestables) {
      if (!node.alive) continue;
      const dx = t.playerPos.x - node.pos.x, dz = t.playerPos.z - node.pos.z;
      const distance = dx*dx + dz*dz;
      if (distance < nearestHarvestDistance) {
        nearestHarvestDistance = distance;
        target = node;
      }
    }

    let targetAnimal: BotAnimal | null = null;
    let nearestAnimalDistance = Infinity;
    for (const bot of t.bots) {
      if (!bot.alive || bot.role==='mate') continue;
      const dx=t.playerPos.x-bot.pos.x, dz=t.playerPos.z-bot.pos.z;
      const distance=dx*dx+dz*dz;
      if (distance<nearestAnimalDistance) {
        nearestAnimalDistance=distance;
        targetAnimal=bot;
      }
    }

    const hitRangeSq = 5.5*5.5;
    if (targetAnimal && nearestAnimalDistance < nearestHarvestDistance && nearestAnimalDistance <= hitRangeSq) {
      if (
        isInsideHarborSafeZone(t.infrastructure, t.playerPos.x, t.playerPos.z) ||
        isInsideHarborSafeZone(t.infrastructure, targetAnimal.pos.x, targetAnimal.pos.z)
      ) {
        st.resourceNotice = 'لا يمكن القتال داخل المنطقة الآمنة للميناء';
        st.resourceNoticeTimer = 2.3;
        setUi({ ...st });
        return;
      }
      const axeDamage = targetAnimal.role === 'predator' ? 26 : 34;
      targetAnimal.hp = Math.max(0, targetAnimal.hp - axeDamage);
      targetAnimal.hitTimer = 0.38;
      targetAnimal.stunTimer = 0.72;
      if (targetAnimal.hp <= 0) {
        targetAnimal.alive = false;
        targetAnimal.deathTimer = 0.65;
        targetAnimal.state = 'idle';
        targetAnimal.attackTimer = 0;
        st.resourceNotice = `سقط ${ANIMALS[targetAnimal.animalKey].nameAr}، اجمع اللحم بعد لحظات`;
      } else {
        const hitsLeft = Math.ceil(targetAnimal.hp / axeDamage);
        st.resourceNotice = `أصبت ${ANIMALS[targetAnimal.animalKey].nameAr}، تبقى ${hitsLeft} ضربات`;
      }
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }

    if (!target || nearestHarvestDistance > hitRangeSq) {
      st.resourceNotice = 'اقترب أكثر من شجرة أو صخرة أو حيوان بري';
      st.resourceNoticeTimer = 2.2;
      setUi({ ...st });
      return;
    }

    if (
      target.hitsRemaining <= 1 &&
      countResources(st) + 10 > getBackpackCapacity(st.backpackLevel)
    ) {
      st.resourceNotice = `اترك مساحة لـ10 قطع ${target.kind === 'tree' ? 'خشب' : 'حجر'} في الحقيبة قبل إكمال الحصاد`;
      st.resourceNoticeTimer = 2.8;
      setUi({ ...st });
      return;
    }

    target.hitsRemaining -= 1;
    target.hitTimer = 0.36;
    if (target.hitsRemaining <= 0) {
      target.alive = false;
      t.scene.remove(target.mesh);
      if (target.kind === 'tree') {
        st.wood += 10;
        st.resourceNotice = 'قطعت الشجرة وحصلت على 10 قطع خشب';
      } else {
        st.stone += 10;
        st.resourceNotice = 'حطمت الصخرة وحصلت على 10 قطع حجر';
      }
    } else {
      const resourceName = target.kind === 'tree' ? 'الشجرة' : 'الصخرة';
      st.resourceNotice = `ضربة ناجحة! تبقى ${target.hitsRemaining} ضربات على ${resourceName}`;
    }
    st.resourceNoticeTimer = 2.4;
    setUi({ ...st });
  }, []);

  const toggleBuildMode = useCallback((force?: boolean) => {
    const next = typeof force === 'boolean' ? force : !buildModeRef.current;
    const currentWorld = threeRef.current;
    if (next && currentWorld && isInsideHarborSafeZone(
      currentWorld.infrastructure, currentWorld.playerPos.x, currentWorld.playerPos.z,
    )) {
      const st = stateRef.current;
      st.resourceNotice = 'البناء ممنوع داخل المنطقة الآمنة للميناء';
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    buildModeRef.current = next;
    setBuildMode(next);
    if (!next) {
      buildActionRef.current = 'place';
      setBuildAction('place');
    }
    const t = threeRef.current;
    if (!next && t) {
      t.buildTarget = null;
      t.buildingPreview.visible = false;
    }
    if (next) {
      const st = stateRef.current;
      st.resourceNotice = 'اختر البناء أو الهدم، ثم انقر على المكان المطلوب';
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
    }
  }, []);

  const selectBuildMaterial = useCallback((material: BuildingMaterial) => {
    buildMaterialRef.current = material;
    setBuildMaterial(material);
  }, []);

  const selectBuildAction = useCallback((action: BuildingAction) => {
    buildActionRef.current = action;
    setBuildAction(action);
    const st = stateRef.current;
    st.resourceNotice = action === 'demolish'
      ? 'انقر على القطعة المحددة بالأحمر لهدمها واستعادة موادها'
      : 'انقر على المكان المطلوب لوضع القطعة';
    st.resourceNoticeTimer = 2.4;
    setUi({ ...st });
  }, []);

  const beginDoorPlacement = useCallback((rawTarget: BuildingTarget | null) => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing' || !buildModeRef.current) return;
    if (!rawTarget) {
      st.resourceNotice = 'وجّه المؤشر إلى مكان جاف لوضع الباب';
      st.resourceNoticeTimer = 2;
      setUi({ ...st });
      return;
    }
    const yaw = Math.round(t.camYaw / (Math.PI / 2)) * (Math.PI / 2);
    const target = normalizeDoorTarget(rawTarget, yaw, t.buildingBlocks);
    const overlapsStorage = t.storages.some(
      storage => Math.hypot(storage.pos.x - target.x, storage.pos.z - target.z) < 4.6,
    );
    const issue = overlapsStorage
      ? 'اترك مساحة حول مباني التخزين'
      : getDoorPlacementIssue(target, yaw, t.buildingBlocks, t.doors, t.infrastructure.saleKiosk, st.wood);
    if (issue) {
      st.resourceNotice = issue;
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    openDoorDialog({ mode: 'setup', target, yaw });
  }, [openDoorDialog]);

  const confirmDoorDialog = useCallback(() => {
    const dialog = doorDialogRef.current;
    const t = threeRef.current;
    const st = stateRef.current;
    if (!dialog || !t || st.phase !== 'playing') return;

    if (dialog.mode === 'setup') {
      const pin = doorPin.trim();
      if (!/^\d{4,8}$/.test(pin)) {
        setDoorError('استخدم رمزاً من 4 إلى 8 أرقام');
        return;
      }
      if (pin !== doorPinConfirm.trim()) {
        setDoorError('الرمزان غير متطابقين');
        return;
      }
      const target = normalizeDoorTarget(dialog.target, dialog.yaw, t.buildingBlocks);
      const overlapsStorage = t.storages.some(
        storage => Math.hypot(storage.pos.x - target.x, storage.pos.z - target.z) < 4.6,
      );
      const issue = overlapsStorage
        ? 'اترك مساحة حول مباني التخزين'
        : getDoorPlacementIssue(target, dialog.yaw, t.buildingBlocks, t.doors, t.infrastructure.saleKiosk, st.wood);
      if (issue) {
        setDoorError(issue);
        return;
      }
      const door = createWoodenDoor(
        t.doors.reduce((highest, item) => Math.max(highest, item.id), 0) + 1,
        target.x,
        terrainH(target.x, target.z),
        target.z,
        dialog.yaw,
        pin,
        LOCAL_PLAYER_OWNER_ID,
      );
      t.scene.add(door.root);
      t.doors.push(door);
      st.wood -= WOODEN_DOOR_COST;
      st.resourceNotice = 'تم تركيب بابك؛ اقترب منه لفتحه أو إغلاقه';
      st.resourceNoticeTimer = 3;
      setUi({ ...st });
      closeDoorDialog();
      return;
    }

    const door = t.doors.find(item => item.id === dialog.doorId);
    if (!door) {
      setDoorError('لم يعد هذا الباب موجوداً');
      return;
    }
    if (doorPin.trim() !== door.pin) {
      setDoorError('الرمز غير صحيح');
      return;
    }
    door.isOpen = dialog.action === 'open';
    st.resourceNotice = door.isOpen ? 'تم فتح الباب؛ يمكنك الدخول' : 'تم إغلاق الباب';
    st.resourceNoticeTimer = 2.8;
    setUi({ ...st });
    closeDoorDialog();
  }, [closeDoorDialog, doorPin, doorPinConfirm]);

  const commitBuildingBlock = useCallback((target: BuildingTarget | null) => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing' || !buildModeRef.current) return;
    if (!target) {
      st.resourceNotice = 'انقر على أرض جافة أو على وجه قطعة بناء';
      st.resourceNoticeTimer = 2;
      setUi({ ...st });
      return;
    }

    const material = buildMaterialRef.current;
    if (material === 'door') {
      beginDoorPlacement(target);
      return;
    }
    target = normalizeBuildingTarget(target, material);
    const overlapsStorage = t.storages.some(
      storage => Math.hypot(storage.pos.x - target.x, storage.pos.z - target.z) < 4.6,
    );
    const issue = overlapsStorage
      ? 'اترك مساحة حول مباني التخزين'
      : getBuildingPlacementIssue(
        target, material, t.buildingBlocks, t.doors, t.harvestables,
        t.playerPos, t.infrastructure.saleKiosk, st.wood, st.stone,
      );
    if (issue) {
      st.resourceNotice = issue;
      st.resourceNoticeTimer = 2.2;
      setUi({ ...st });
      return;
    }

    const isRoof = material === 'wood';
    const sizeX = isRoof ? ROOF_SIZE : 1;
    const sizeY = isRoof ? ROOF_THICKNESS : 1;
    const sizeZ = isRoof ? ROOF_SIZE : 1;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(sizeX, sizeY, sizeZ),
      mat(material === 'stone' ? 0x85877f : 0x8b592f),
    );
    mesh.position.set(target.x, target.y, target.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    t.scene.add(mesh);
    t.buildingBlocks.push({
      ...target,
      id:t.buildingBlocks.length,
      material,
      mesh,
      sizeX,
      sizeY,
      sizeZ,
    });
    if (material === 'stone') {
      st.stone -= 1;
      st.resourceNotice = 'وضعت مكعباً حجرياً للجدار';
    } else {
      st.wood -= ROOF_WOOD_COST;
      st.resourceNotice = 'وضعت سقفاً خشبياً عريضاً بقياس 4 × 4';
    }
    st.resourceNoticeTimer = 1.8;
    setUi({ ...st });
  }, [beginDoorPlacement]);

  const placeBuildingBlock = useCallback(() => {
    commitBuildingBlock(threeRef.current?.buildTarget ?? null);
  }, [commitBuildingBlock]);

  const demolishBuildingBlockAtPointer = useCallback((pointer: THREE.Vector2) => {
    const t = threeRef.current;
    const st = stateRef.current;
    if (!t || st.phase !== 'playing' || !buildModeRef.current) return;
    t.camera.updateMatrixWorld();
    t.buildRaycaster.setFromCamera(pointer, t.camera);
    let nearestDoor: WoodenDoor | null = null;
    let nearestDoorDistance = Infinity;
    for (const door of t.doors) {
      const hit = t.buildRaycaster.intersectObject(door.root, true)[0];
      if (hit && hit.distance < nearestDoorDistance) {
        nearestDoor = door;
        nearestDoorDistance = hit.distance;
      }
    }
    if (nearestDoor) {
      if (Math.hypot(nearestDoor.x - t.playerPos.x, nearestDoor.z - t.playerPos.z) > 8) {
        st.resourceNotice = 'اقترب أكثر من الباب قبل هدمه';
        st.resourceNoticeTimer = 2;
        setUi({ ...st });
        return;
      }
      if (getBackpackCapacity(st.backpackLevel) - countResources(st) < WOODEN_DOOR_COST) {
        st.resourceNotice = 'لا توجد مساحة كافية في الحقيبة لاستعادة خشب الباب';
        st.resourceNoticeTimer = 2.5;
        setUi({ ...st });
        return;
      }
      t.doors.splice(t.doors.indexOf(nearestDoor), 1);
      t.scene.remove(nearestDoor.root);
      disposeWoodenDoor(nearestDoor);
      st.wood += WOODEN_DOOR_COST;
      st.resourceNotice = `هدمت الباب واستعدت ${WOODEN_DOOR_COST} قطع خشب`;
      st.resourceNoticeTimer = 2.4;
      setUi({ ...st });
      return;
    }
    const block = findBuildingBlockAt(t.camera, t.buildRaycaster, t.buildingBlocks, pointer);
    if (!block) {
      st.resourceNotice = 'وجّه المؤشر إلى قطعة حجر أو سقف لهدمها';
      st.resourceNoticeTimer = 2;
      setUi({ ...st });
      return;
    }
    if (Math.hypot(block.x - t.playerPos.x, block.z - t.playerPos.z) > 8) {
      st.resourceNotice = 'اقترب أكثر من القطعة قبل هدمها';
      st.resourceNoticeTimer = 2;
      setUi({ ...st });
      return;
    }
    const returnGood: MarketGood = block.material === 'stone' ? 'stone' : 'wood';
    const returnAmount = block.material === 'stone' ? 1 : ROOF_WOOD_COST;
    if (getBackpackCapacity(st.backpackLevel) - countResources(st) < returnAmount) {
      st.resourceNotice = `لا توجد مساحة كافية لاستعادة ${returnAmount} من ${GOOD_NAMES[returnGood]}`;
      st.resourceNoticeTimer = 2.5;
      setUi({ ...st });
      return;
    }

    const blockIndex = t.buildingBlocks.indexOf(block);
    if (blockIndex >= 0) t.buildingBlocks.splice(blockIndex, 1);
    if (t.highlightedBuildingBlock === block) t.highlightedBuildingBlock = null;
    t.fadedBuildingBlocks.delete(block);
    const blockMaterial = block.mesh.material as THREE.MeshStandardMaterial;
    blockMaterial.transparent = false;
    blockMaterial.opacity = 1;
    blockMaterial.depthWrite = true;
    blockMaterial.emissive.setHex(0x000000);
    t.scene.remove(block.mesh);
    block.mesh.geometry.dispose();
    blockMaterial.dispose();

    const fragmentCount = block.material === 'wood' ? 10 : 6;
    const fragmentColor = block.material === 'wood' ? 0x9a683b : 0x9a9d91;
    for (let i = 0; i < fragmentCount; i++) {
      const size = 0.12 + Math.random() * 0.1;
      const fragment = new THREE.Mesh(
        new THREE.BoxGeometry(size, size, size),
        new THREE.MeshStandardMaterial({ color:fragmentColor, roughness:0.9 }),
      );
      fragment.position.set(
        block.x + (Math.random() - 0.5) * block.sizeX * 0.7,
        block.y + (Math.random() - 0.5) * block.sizeY,
        block.z + (Math.random() - 0.5) * block.sizeZ * 0.7,
      );
      fragment.castShadow = true;
      t.scene.add(fragment);
      t.buildingDebris.push({
        mesh:fragment,
        velocity:new THREE.Vector3((Math.random() - 0.5) * 4, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 4),
        life:0.7,
      });
    }

    if (block.material === 'stone') {
      st.stone += 1;
      st.resourceNotice = 'هدمت المكعب الحجري واستعدت قطعة حجر';
    } else {
      st.wood += ROOF_WOOD_COST;
      st.resourceNotice = `هدمت السقف واستعدت ${ROOF_WOOD_COST} قطعة خشب`;
    }
    st.resourceNoticeTimer = 2.4;
    setUi({ ...st });
  }, []);

  const performBuildingActionAtPointer = useCallback((pointer: THREE.Vector2) => {
    const t = threeRef.current;
    if (!t || !buildModeRef.current) return;
    t.buildPointer.copy(pointer);
    if (buildActionRef.current === 'demolish') {
      demolishBuildingBlockAtPointer(pointer);
      return;
    }
    t.camera.updateMatrixWorld();
    const rawTarget = findBuildingTarget(t.camera, t.terrain, t.buildRaycaster, t.buildingBlocks, pointer);
    commitBuildingBlock(rawTarget ? normalizeBuildingTarget(rawTarget, buildMaterialRef.current) : null);
  }, [commitBuildingBlock, demolishBuildingBlockAtPointer]);

  const performBuildingActionAt = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    performBuildingActionAtPointer(new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    ));
  }, [performBuildingActionAtPointer]);

  useEffect(() => {
    startGame('human', 'male');
  }, [startGame]);

  // ── JUMP HANDLER ─────────────────────────────────────
  const handleJump = useCallback(() => {
    const t = threeRef.current;
    if (!t) return;
    if (t.onGround) { t.playerVel.y = CFG.JUMP_FORCE; t.onGround = false; }
  }, []);

  // ── TOUCH: JOYSTICK ──────────────────────────────────
  const handleJoystickStart = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    const touch = e.changedTouches[0];
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    joystickCenterRef.current = { id:touch.identifier, cx:rect.left+rect.width/2, cy:rect.top+rect.height/2 };
  }, []);
  const handleJoystickMove = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (!joystickCenterRef.current) return;
    for (let i=0;i<e.changedTouches.length;i++) {
      const touch=e.changedTouches[i];
      if (touch.identifier!==joystickCenterRef.current.id) continue;
      const dx=touch.clientX-joystickCenterRef.current.cx, dy=touch.clientY-joystickCenterRef.current.cy;
      const maxR=42, dist=Math.sqrt(dx*dx+dy*dy);
      const nx=dist>maxR?dx/dist:dx/maxR, ny=dist>maxR?dy/dist:dy/maxR;
      touchMoveRef.current={x:nx,y:ny};
      setJoystickKnob({x:nx*maxR,y:ny*maxR});
      break;
    }
  }, []);
  const handleJoystickEnd = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    for (let i=0;i<e.changedTouches.length;i++) {
      if (joystickCenterRef.current&&e.changedTouches[i].identifier===joystickCenterRef.current.id) {
        joystickCenterRef.current=null; touchMoveRef.current={x:0,y:0}; setJoystickKnob({x:0,y:0}); break;
      }
    }
  }, []);

  // ── TOUCH: CAMERA DRAG ───────────────────────────────
  const handleCamTouchStart = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (camTouchRef.current) return;
    const touch=e.changedTouches[0];
    camTouchRef.current={
      id:touch.identifier,lastX:touch.clientX,lastY:touch.clientY,
      startX:touch.clientX,startY:touch.clientY,
    };
    const t=threeRef.current, rect=canvasRef.current?.getBoundingClientRect();
    if ((buildModeRef.current || placementItemRef.current) && t && rect) {
      t.buildPointer.set(
        ((touch.clientX - rect.left) / rect.width) * 2 - 1,
        -((touch.clientY - rect.top) / rect.height) * 2 + 1,
      );
    }
  }, []);
  const handleCamTouchMove = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (!camTouchRef.current||!threeRef.current) return;
    for (let i=0;i<e.changedTouches.length;i++) {
      const touch=e.changedTouches[i];
      if (touch.identifier!==camTouchRef.current.id) continue;
      const dx=touch.clientX-camTouchRef.current.lastX, dy=touch.clientY-camTouchRef.current.lastY;
      const t=threeRef.current;
      t.camYaw-=dx*0.006;
      t.camPitch=Math.max(-0.2,Math.min(0.72,t.camPitch-dy*0.006));
      if (buildModeRef.current || placementItemRef.current) {
        const rect=canvasRef.current?.getBoundingClientRect();
        if (rect) {
          t.buildPointer.set(
            ((touch.clientX - rect.left) / rect.width) * 2 - 1,
            -((touch.clientY - rect.top) / rect.height) * 2 + 1,
          );
        }
      }
      camTouchRef.current.lastX=touch.clientX; camTouchRef.current.lastY=touch.clientY;
      break;
    }
  }, []);
  const handleCamTouchEnd = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (!camTouchRef.current) return;
    for (let i=0;i<e.changedTouches.length;i++) {
      const touch=e.changedTouches[i];
      const gesture=camTouchRef.current;
      if (touch.identifier===gesture.id) {
        const dx=touch.clientX-gesture.startX, dy=touch.clientY-gesture.startY;
        if (e.type==='touchend' && (buildModeRef.current || placementItemRef.current) && dx*dx+dy*dy<=64) {
          lastBuildTouchAtRef.current = Date.now();
          if (placementItemRef.current) performFarmPlacementAt(touch.clientX,touch.clientY);
          else performBuildingActionAt(touch.clientX,touch.clientY);
        }
        camTouchRef.current=null;
        break;
      }
    }
  }, [performBuildingActionAt, performFarmPlacementAt]);

  // ── RESTART ───────────────────────────────────────────
  const restart = useCallback(() => {
    const gender = stateRef.current.gender;
    if (threeRef.current) {
      saveEconomy(stateRef.current, threeRef.current.farmPlots);
      cancelAnimationFrame(threeRef.current.animFrame);
      for (const storage of threeRef.current.storages) disposeStorageBuildingMesh(storage.mesh);
      disposeWorldInfrastructure(threeRef.current.infrastructure);
      threeRef.current.renderer.dispose();
      threeRef.current.scene.clear();
      threeRef.current = null;
    }
    touchMoveRef.current = {x:0,y:0};
    camTouchRef.current = null;
    joystickCenterRef.current = null;
    lastBuildTouchAtRef.current = 0;
    setJoystickKnob({x:0,y:0});
    setShowQuests(false);
    setInteraction('');
    setCollectTarget(null);
    startGame('human', gender);
  }, [startGame]);

  // ── CLEANUP ───────────────────────────────────────────
  useEffect(() => {
    const saveBeforeExit = () => saveEconomy(stateRef.current, threeRef.current?.farmPlots ?? []);
    window.addEventListener('pagehide', saveBeforeExit);
    return () => {
      window.removeEventListener('pagehide', saveBeforeExit);
      if (!threeRef.current) return;
      saveEconomy(stateRef.current, threeRef.current.farmPlots);
      cancelAnimationFrame(threeRef.current.animFrame);
      for (const storage of threeRef.current.storages) disposeStorageBuildingMesh(storage.mesh);
      disposeWorldInfrastructure(threeRef.current.infrastructure);
      threeRef.current.renderer.dispose();
    };
  }, []);

  // ═══════════════════════════════════════════════════════
  //  RENDER
  // ═══════════════════════════════════════════════════════
  const phase = ui.phase;
  const aDef  = ANIMALS[ui.animal] || ANIMALS.human;
  const questsDoneCount = ui.quests.filter(q=>q.done).length;
  const worldInfrastructure = threeRef.current?.infrastructure;
  const collectTargetTestId = collectTarget
    ? collectTarget.action.kind === 'market'
      ? 'button-open-harbor-sale'
      : collectTarget.action.kind === 'farm'
        ? `button-harvest-${collectTarget.action.farmId}`
        : collectTarget.action.kind === 'storage'
          ? `button-open-storage-${collectTarget.action.storageKind}`
          : `button-collect-${collectTarget.action.foodId}`
    : undefined;

  return (
    <div id="batmos-root">
      <canvas id="game-canvas" ref={canvasRef} />

      {/* ── CAMERA DRAG ZONE (full screen, under HUD) ── */}
      {phase === 'playing' && (
        <div
          className={`cam-drag-zone${buildMode?' build-aim':''}${placementItem?' farm-placement-aim':''}`}
          onTouchStart={handleCamTouchStart}
          onTouchMove={handleCamTouchMove}
          onTouchEnd={handleCamTouchEnd}
          onTouchCancel={handleCamTouchEnd}
          onClick={e => {
            if (Date.now() - lastBuildTouchAtRef.current <= 500) return;
            if (placementItemRef.current) {
              performFarmPlacementAt(e.clientX, e.clientY);
            } else if (buildModeRef.current) {
              performBuildingActionAt(e.clientX, e.clientY);
            }
          }}
          onMouseDown={e => {
            if (e.button !== 0) return;
            const t = threeRef.current;
            if (!t) return;
            t.mouseButtonHeld = true;
          }}
          onMouseUp={() => { if (threeRef.current) threeRef.current.mouseButtonHeld = false; }}
          onMouseLeave={() => {
            const t = threeRef.current;
            if (t && !t.pointerLocked) t.mouseButtonHeld = false;
          }}
        />
      )}

      {/* ── IN-GAME HUD ──────────────────────────────── */}
      {phase === 'playing' && (
        <>
          <div className="hud">
            {/* Power only — top left */}
            <div
              className="survival-panel"
              role="progressbar"
              aria-label="القوة"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(ui.power)}
            >
              <div className="bar-fill bar-power" style={{ width:`${ui.power}%`, background:ui.power<25?'#ff3333':ui.power<50?'#ffaa00':'#44dd44' }}/>
            </div>

            {ui.resourceNoticeTimer > 0 && <div className="resource-notice hud-panel">{ui.resourceNotice}</div>}
            {isInHarborSafeZone && (
              <div className="harbor-safe-banner" role="status" data-testid="status-harbor-safe-zone">
                منطقة آمنة · لا بناء ولا قتال
              </div>
            )}

            {/* Interaction prompt */}
            {interaction && !doorAction && <div className="interact-prompt">{interaction}</div>}
            {doorAction && !doorDialog && (
              <button
                type="button"
                className="door-action-button"
                onPointerDown={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  handleInteract();
                }}
                aria-label={doorAction.action === 'open' ? 'فتح الباب' : 'إغلاق الباب'}
                data-testid="button-door-toggle"
              >
                <span>{doorAction.action === 'open' ? 'فتح الباب' : 'إغلاق الباب'}</span>
                {!doorAction.isOwner && <small>رمز صاحب المنزل مطلوب</small>}
              </button>
            )}

            {/* Attack flash */}
            {ui.attackFlash > 0 && <div className="attack-vignette" style={{ opacity:ui.attackFlash*3 }}/>}

            {/* Controls hint (keyboard) */}
              <div className="controls-hint">العصا للحركة · زر القفز · اسحب الكاميرا · تفاعل قرب الأبواب والمخازن · B بناء · E فأس · F للتفاعل</div>
          </div>

          {collectTarget && (
            <button
              type="button"
              className={`collect-button${collectTarget.action.kind === 'market' ? ' collect-button--market' : ''}`}
              style={{ left: collectTarget.x, top: collectTarget.y }}
              onPointerDown={event => {
                event.preventDefault();
                event.stopPropagation();
                handleInteract(collectTarget.action);
              }}
              aria-label={collectTarget.action.kind === 'market' ? 'بيع المحاصيل والمواد في كشك الميناء' : collectTarget.label}
              data-testid={collectTargetTestId}
            >
              {collectTarget.label}
            </button>
          )}

          <WorldMap
            snapshot={worldMapData}
            worldSize={CFG.MAP_SIZE}
            waterLevel={CFG.WATER_LEVEL}
            terrainHeight={terrainH}
            roads={worldInfrastructure?.roads ?? []}
            bridges={worldInfrastructure?.bridges ?? []}
            piers={worldInfrastructure?.piers ?? []}
            harbor={worldInfrastructure?.harbor ?? { x: 0, z: 0 }}
            expanded={showWorldMap}
            placementActive={Boolean(placementItem)}
            onOpen={openWorldMap}
            onClose={closeWorldMap}
          />

          {/* ── VIRTUAL JOYSTICK ─────────────────────── */}
          <div
            className="joystick-zone"
            onTouchStart={handleJoystickStart}
            onTouchMove={handleJoystickMove}
            onTouchEnd={handleJoystickEnd}
            onTouchCancel={handleJoystickEnd}
          >
            <div className="joystick-base">
              <div className="joystick-knob" style={{ transform:`translate(${joystickKnob.x}px, ${joystickKnob.y}px)` }}/>
            </div>
          </div>

          {/* ── ACTION BUTTONS ───────────────────────── */}
          <div className="action-buttons">
            <button
              className={`action-btn btn-build${buildMode?' active':''}`}
              onPointerDown={e => { e.preventDefault(); toggleBuildMode(); }}
            ><span>🧱</span><span>{buildMode?'إغلاق':'بناء'}</span></button>
            <button
              className={`action-btn btn-axe${ui.axeEquipped?' active':''}`}
              onPointerDown={e => { e.preventDefault(); handleAxeAction(); }}
            ><span>🪓</span><span>{ui.axeEquipped?'ضرب':'فأس'}</span></button>
            <button
              className="action-btn btn-jump"
              onPointerDown={e => { e.preventDefault(); handleJump(); }}
            ><span>⬆️</span><span>قفز</span></button>
            <button
              className="action-btn btn-meat"
              onPointerDown={e => { e.preventDefault(); handleEatMeat(); }}
            ><span>🍖</span><span>أكل</span></button>
              <button
                type="button"
              className="action-btn btn-quest"
              onPointerDown={() => setShowQuests(v => !v)}
            ><span>📋</span><span>مهام</span></button>
            <button
              type="button"
              className={`action-btn btn-market${showStore?' active':''}`}
              onClick={() => {
                if (showStore) {
                  closeInventoryPanels();
                } else {
                  inventoryOverlayOpenRef.current = true;
                  activeStorageRef.current = null;
                  setActiveStorage(null);
                  setShowBackpack(false);
                  setShowStore(true);
                  setShowHarborSale(false);
                  setShowQuests(false);
                  const t = threeRef.current;
                  if (t) { t.keys = {}; t.mouseButtonHeld = false; }
                  touchMoveRef.current = { x: 0, y: 0 };
                  joystickCenterRef.current = null;
                  if (document.pointerLockElement) document.exitPointerLock();
                }
              }}
              aria-label={showStore ? 'إغلاق المتجر' : 'فتح المتجر'}
              data-testid="button-open-market"
            ><span>🛒</span><span>{showStore?'إغلاق':'متجر'}</span></button>
            <button
              type="button"
              className={`action-btn btn-backpack${showBackpack ? ' active' : ''}`}
              onClick={openBackpackPanel}
              aria-label="فتح حقيبة الظهر"
              data-testid="button-open-backpack"
            ><span>🎒</span><span>حقيبة</span></button>
          </div>

          {placementItem && (
            <div className="farm-placement-banner hud-panel" role="status" data-testid="status-farm-placement">
              <strong>وضع الغرس</strong>
              <span>انقر على أرض جافة لوضع {MARKET_OFFERS.find(offer => offer.kind === placementItem)?.title}</span>
              <button type="button" onClick={cancelFarmPlacement} data-testid="button-cancel-farm-placement">إلغاء</button>
            </div>
          )}

          {showStore && (
            <div className="market-overlay">
              <StorePanel
                inventory={ui}
                offers={MARKET_OFFERS}
                storageLevels={{ materials: ui.storages.materials.level, produce: ui.storages.produce.level }}
                placementItem={placementItem}
                onClose={closeInventoryPanels}
                onBuy={beginFarmPurchase}
                onBuildStorage={handleBuildStorage}
                onCancelPlacement={cancelFarmPlacement}
              />
            </div>
          )}

          {showBackpack && (
            <div className="inventory-overlay">
              <BackpackPanel
                inventory={ui}
                level={ui.backpackLevel}
                upgradeCost={getBackpackUpgradeCost(ui.backpackLevel)}
                onDiscard={handleDiscardInventoryGood}
                onUpgrade={handleUpgradeBackpack}
                onClose={closeInventoryPanels}
              />
            </div>
          )}

          {showHarborSale && (
            <div className="market-overlay">
              <HarborSalePanel
                inventory={ui}
                onComplete={handleCompleteHarborSale}
                onClose={closeInventoryPanels}
              />
            </div>
          )}

          {activeStorage && (
            <div className="inventory-overlay">
              <StoragePanel
                kind={activeStorage}
                backpack={ui}
                backpackLevel={ui.backpackLevel}
                storage={ui.storages[activeStorage]}
                upgradeCost={getStorageUpgradeCost(ui.storages[activeStorage].level)}
                onTransfer={(good, direction, amount) => handleStorageTransfer(activeStorage, good, direction, amount)}
                onUpgrade={() => handleUpgradeStorage(activeStorage)}
                onClose={closeInventoryPanels}
              />
            </div>
          )}

          {doorDialog && (
            <div className="door-dialog-overlay">
              <form
                className="door-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="door-dialog-title"
                onSubmit={event => {
                  event.preventDefault();
                  confirmDoorDialog();
                }}
                data-testid="dialog-door-code"
              >
                <div className="door-dialog__icon" aria-hidden="true">🔐</div>
                <h2 id="door-dialog-title">
                  {doorDialog.mode === 'setup'
                    ? 'تعيين رمز الباب'
                    : doorDialog.action === 'open' ? 'فتح الباب الخشبي' : 'إغلاق الباب الخشبي'}
                </h2>
                <p>
                  {doorDialog.mode === 'setup'
                    ? 'اختر رمزاً من 4 إلى 8 أرقام، ثم أكّده قبل تركيب الباب.'
                    : 'أدخل رمز صاحب المنزل للمتابعة.'}
                </p>
                <label htmlFor="door-pin">{doorDialog.mode === 'setup' ? 'الرمز الرقمي' : 'رمز الباب'}</label>
                <input
                  id="door-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  minLength={4}
                  pattern="[0-9]{4,8}"
                  value={doorPin}
                  onChange={event => {
                    setDoorPin(event.target.value.replace(/\D/g, '').slice(0, 8));
                    setDoorError('');
                  }}
                  placeholder="••••"
                  dir="ltr"
                  autoFocus
                  required
                  data-testid="input-door-pin"
                />
                {doorDialog.mode === 'setup' && (
                  <>
                    <label htmlFor="door-pin-confirm">تأكيد الرمز</label>
                    <input
                      id="door-pin-confirm"
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={8}
                      minLength={4}
                      pattern="[0-9]{4,8}"
                      value={doorPinConfirm}
                      onChange={event => {
                        setDoorPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 8));
                        setDoorError('');
                      }}
                      placeholder="••••"
                      dir="ltr"
                      required
                      data-testid="input-door-pin-confirm"
                    />
                  </>
                )}
                {doorError && <div className="door-dialog__error" role="alert">{doorError}</div>}
                <div className="door-dialog__actions">
                  <button type="button" className="door-dialog__cancel" onClick={closeDoorDialog}>إلغاء</button>
                  <button type="submit" className="door-dialog__submit" data-testid="button-door-code-submit">
                    {doorDialog.mode === 'setup'
                      ? 'تعيين الرمز وتركيب الباب'
                      : doorDialog.action === 'open' ? 'فتح الباب' : 'إغلاق الباب'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {buildMode && (
            <>
              <div className="build-panel hud-panel">
                <div className="build-panel-title">
                  <strong>🏠 وضع البناء</strong>
                  <button className="quest-close" onPointerDown={e => { e.preventDefault(); toggleBuildMode(false); }}>✕</button>
                </div>
                <div className="build-stock">
                  <span>🪨 حجر: {ui.stone}</span>
                  <span>🪵 خشب: {ui.wood}</span>
                </div>
                <div className="build-materials">
                  <button
                    className={buildMaterial==='stone'?'selected':''}
                    onPointerDown={e => { e.preventDefault(); selectBuildMaterial('stone'); }}
                  >🪨 جدار حجري</button>
                  <button
                    className={buildMaterial==='wood'?'selected':''}
                    onPointerDown={e => { e.preventDefault(); selectBuildMaterial('wood'); }}
                  >🪵 سقف خشبي</button>
                  <button
                    className={buildMaterial==='door'?'selected':''}
                    onPointerDown={e => { e.preventDefault(); selectBuildMaterial('door'); }}
                    data-testid="button-select-wooden-door"
                  >🚪 باب خشبي</button>
                </div>
                <p>
                  {buildAction === 'place'
                    ? buildMaterial === 'door'
                      ? `ضع الباب على أرض جافة؛ لا يحتاج إلى جدار مسبقاً ويمكنك بناء الجدار حوله لاحقاً. اتجاهه حسب الكاميرا ويستهلك ${WOODEN_DOOR_COST} خشب.`
                      : `انقر لوضع القطعة؛ السقف الخشبي بقياس 4 × 4 ويستهلك ${ROOF_WOOD_COST} خشباً. اترك فتحة للدخول.`
                    : 'انقر على القطعة المظللة بالأحمر لهدمها واستعادة موادها.'}
                </p>
                <div className="build-panel-actions">
                  <button
                    className="build-place"
                    onPointerDown={e => {
                      e.preventDefault();
                      if (buildActionRef.current === 'place') placeBuildingBlock();
                      else selectBuildAction('place');
                    }}
                  >
                    {buildAction === 'place' ? <>ضع القطعة <kbd>G</kbd></> : 'عودة للبناء'}
                  </button>
                  <button
                    className={`build-demolish${buildAction === 'demolish' ? ' selected' : ''}`}
                    onPointerDown={e => {
                      e.preventDefault();
                      selectBuildAction(buildActionRef.current === 'demolish' ? 'place' : 'demolish');
                    }}
                  >
                    {buildAction === 'demolish' ? '🛠 هدم القطعة المحددة' : '🛠 هدم قطعة'}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Quest Panel */}
          {showQuests && (
            <div className="quest-panel">
              <div className="quest-panel-header">📋 مهام البقاء<button className="quest-close" onClick={() => setShowQuests(false)}>✕</button></div>
              <div className="quest-list">
                {ui.quests.map(q => (
                  <div key={q.id} className={`quest-item${q.done?' done':''}`}>
                    <span className="quest-status">{q.done?'✅':'⬜'}</span>
                    <div className="quest-text">
                      <div>{q.textAr}</div>
                      {!q.done && <div className="quest-prog-bar"><div className="quest-prog-fill" style={{ width:`${(q.progress/q.target)*100}%` }}/></div>}
                    </div>
                    <span className="quest-count">{q.done?'✓':`${Math.floor(q.progress)}/${q.target}`}</span>
                  </div>
                ))}
              </div>
              {ui.allQuestsDone && <div className="quest-panel-footer">💚 اقترب من الشريك الذهبي واضغط زر التفاعل!</div>}
            </div>
          )}
        </>
      )}

      {/* ── DEAD OVERLAY ─────────────────────────────── */}
      {phase === 'dead' && (
        <div className="overlay dead-overlay">
          <div className="overlay-title" style={{ color:'#ff4444' }}>💀 لقيت حتفك</div>
          <div className="overlay-sub">لم تستطع الصمود في عالم البرية</div>
          <div className="overlay-stats">
            <div>🕐 عشت: {Math.floor(ui.elapsed/60)}:{String(Math.floor(ui.elapsed%60)).padStart(2,'0')}</div>
            <div>📋 مهام أنجزت: {questsDoneCount} / {ui.quests.length}</div>
          </div>
          <button className="btn-restart" onClick={restart}>🔄 حاول مجدداً</button>
        </div>
      )}

      {/* ── MATED / WIN OVERLAY ──────────────────────── */}
      {phase === 'mated' && (
        <div className="overlay mated-overlay">
          <div className="mated-emoji">💚</div>
          <div className="overlay-title" style={{ color:'#44ff88' }}>تكوّنت الأسرة!</div>
          <div className="overlay-sub">لقد وجدت شريقك وكوّنتم أسرة في عالم البرية</div>
          <div className="mated-bonus">✅ اكتملت مهام البقاء!</div>
          <div className="overlay-stats">
            <div>🐾 حيوانك: {aDef.nameAr} ({ui.gender==='male'?'ذكر':'أنثى'})</div>
            <div>⏱ الوقت: {Math.floor(ui.elapsed/60)}:{String(Math.floor(ui.elapsed%60)).padStart(2,'0')}</div>
          </div>
          <button className="btn-restart" onClick={restart}>🌿 رحلة جديدة</button>
        </div>
      )}
    </div>
  );
}
