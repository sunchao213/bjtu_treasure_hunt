import overrides from './map-raid-rules.json';
import { CHEST_COUNTS, type ChestTier } from './chest-config';
import { RAID_RULES } from './game-config';
import type { RaidRules } from '../shared/types/game';

const MAP_RULES: Readonly<
  Record<
    string,
    {
      threshold: number;
      chestCounts: Readonly<Record<ChestTier, number>>;
    }
  >
> = overrides;

export function raidRulesForMap(mapId: string): RaidRules {
  return { ...RAID_RULES, threshold: MAP_RULES[mapId]?.threshold ?? RAID_RULES.threshold };
}

export function chestCountsForMap(mapId: string): Readonly<Record<ChestTier, number>> {
  return MAP_RULES[mapId]?.chestCounts ?? CHEST_COUNTS;
}
