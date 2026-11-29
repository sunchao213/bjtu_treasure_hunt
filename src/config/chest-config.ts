import rules from './chest-rules.json';
/** Shared chest presentation, search time and independent per-item loot weights. */
export type ChestTier = 'normal' | 'intermediate' | 'advanced';

export const CHEST_COUNTS = rules.counts;
export const CHEST_TIERS = rules.tiers;
const CHEST_LOOT: Record<ChestTier, readonly { itemId: string; weight: number }[]> = rules.loot;

export function rollChestItem(tier: ChestTier, random: () => number): string {
  const pool = CHEST_LOOT[tier];
  let remaining = Math.max(0, Math.min(0.999999999, random()));
  for (const entry of pool) {
    remaining -= entry.weight;
    if (remaining < 0) return entry.itemId;
  }
  return pool[pool.length - 1]!.itemId;
}
