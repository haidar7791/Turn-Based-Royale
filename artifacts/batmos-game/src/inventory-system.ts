import type { MarketGood, MarketInventory } from "./StorePanel";

export type StorageKind = "materials" | "produce";
export type ResourceCounts = Omit<MarketInventory, "coins">;

export interface StorageRecord {
  level: number;
  x: number;
  z: number;
  inventory: ResourceCounts;
}

export type StorageCollection = Record<StorageKind, StorageRecord>;
export type StorageTransferDirection = "deposit" | "withdraw";

export const RESOURCE_GOODS: readonly MarketGood[] = [
  "wood", "stone", "meat", "wheat", "corn", "onion", "apple", "orange", "lemon",
];

export const STORAGE_GOODS: Record<StorageKind, readonly MarketGood[]> = {
  materials: ["wood", "stone"],
  produce: ["meat", "wheat", "corn", "onion", "apple", "orange", "lemon"],
};

export const RESOURCE_LABELS: Record<MarketGood, string> = {
  wood: "خشب",
  stone: "حجر",
  meat: "لحم",
  wheat: "قمح",
  corn: "ذرة",
  onion: "بصل",
  apple: "تفاح",
  orange: "برتقال",
  lemon: "ليمون",
};

export const RESOURCE_EMOJI: Record<MarketGood, string> = {
  wood: "🪵",
  stone: "🪨",
  meat: "🥩",
  wheat: "🌾",
  corn: "🌽",
  onion: "🧅",
  apple: "🍎",
  orange: "🍊",
  lemon: "🍋",
};

export const STORAGE_LABELS: Record<StorageKind, string> = {
  materials: "مخزن المواد والمعدات",
  produce: "مخزن المحاصيل والثمار",
};

export const BACKPACK_BASE_CAPACITY = 50;
export const BACKPACK_CAPACITY_PER_LEVEL = 25;
export const BACKPACK_UPGRADE_BASE_COST = 150;
export const STORAGE_CAPACITY_PER_LEVEL = 100;
export const STORAGE_BUILD_COST = 250;
export const STORAGE_UPGRADE_BASE_COST = 200;

export function createEmptyResources(): ResourceCounts {
  return {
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
}

export function createEmptyStorages(): StorageCollection {
  const makeStorage = (): StorageRecord => ({
    level: 0,
    x: 0,
    z: 0,
    inventory: createEmptyResources(),
  });
  return { materials: makeStorage(), produce: makeStorage() };
}

export function countResources(resources: Pick<MarketInventory, MarketGood>): number {
  return RESOURCE_GOODS.reduce((total, good) => total + Math.max(0, resources[good] || 0), 0);
}

export function getBackpackCapacity(level: number): number {
  return BACKPACK_BASE_CAPACITY + Math.max(0, Math.floor(level) - 1) * BACKPACK_CAPACITY_PER_LEVEL;
}

export function getStorageCapacity(level: number): number {
  return Math.max(0, Math.floor(level)) * STORAGE_CAPACITY_PER_LEVEL;
}

export function getBackpackUpgradeCost(level: number): number {
  return BACKPACK_UPGRADE_BASE_COST * Math.max(1, Math.floor(level));
}

export function getStorageUpgradeCost(level: number): number {
  return STORAGE_UPGRADE_BASE_COST * Math.max(1, Math.floor(level));
}
