import type { MarketGood } from "./StorePanel";

export interface HarborSaleContract {
  good: MarketGood;
  quantity: number;
  reward: number;
}

export const HARBOR_SALE_CONTRACTS: readonly HarborSaleContract[] = [
  { good: "apple", quantity: 25, reward: 50 },
  { good: "orange", quantity: 25, reward: 50 },
  { good: "lemon", quantity: 25, reward: 50 },
  { good: "wheat", quantity: 30, reward: 40 },
  { good: "corn", quantity: 30, reward: 40 },
  { good: "stone", quantity: 50, reward: 50 },
  { good: "wood", quantity: 50, reward: 50 },
];
