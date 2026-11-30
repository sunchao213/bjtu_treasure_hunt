import { afterEach, describe, expect, it } from 'vitest';
import {
  canSelectMap,
  eastCampusProgress,
  STORY_COMPLETION_IDS,
} from '../../src/config/map-access';
import {
  activeMap,
  activatePlayMap,
  selectPlayMap,
  upcomingMap,
  resetMapRotation,
  inExtraction,
} from '../../src/config/play-map';
import geometry from '../../src/config/formal-east-campus.json';
import layout from '../../assets-source/campus-3d/east-campus/layout.json';
import {
  generateLootSpawns,
  questSpawnPlan,
  roundRandom,
  clearLootPosition,
} from '../../src/modules/world/loot-spawns';
import { CHEST_COUNTS } from '../../src/config/chest-config';
afterEach(resetMapRotation);
describe('formal east campus', () => {
  it('requires all three distinct story completions and tolerates unrelated IDs', () => {
    for (let count = 0; count <= 3; count++) {
      const completed = STORY_COMPLETION_IDS.slice(0, count);
      expect(eastCampusProgress([...completed, ...completed, 'unknown']).completed).toBe(count);
      expect(canSelectMap('east-campus', completed)).toBe(count === 3);
      expect(canSelectMap('campus', completed)).toBe(true);
    }
  });
  it('keeps lobby choice separate from the current raid map', () => {
    selectPlayMap('east-campus');
    expect(upcomingMap().id).toBe('east-campus');
    expect(activeMap().id).toBe('campus');
    activatePlayMap('east-campus');
    selectPlayMap('campus');
    expect(activeMap().id).toBe('east-campus');
    resetMapRotation();
    expect(activeMap().id).toBe('campus');
  });
  it('shares authored collision, spawn and exterior extraction with the published model', () => {
    activatePlayMap('east-campus');
    const map = activeMap();
    expect(map).toMatchObject({
      width: layout.width,
      height: layout.height,
      spawn: layout.spawn,
      extraction: layout.extraction,
      hasStory: false,
    });
    expect(geometry.obstacles).toEqual(layout.obstacles);
    expect(inExtraction(map.spawn)).toBe(false);
    expect(
      inExtraction({
        x: layout.extraction.x + layout.extraction.width / 2,
        y: layout.extraction.y + layout.extraction.height / 2,
      }),
    ).toBe(true);
    expect(questSpawnPlan('soothe-monster')).toEqual([]);
    expect(map.questChest).toBeNull();
  });
  it('provides ten distinct accessible team spawn positions and reachable enemy sites', () => {
    activatePlayMap('east-campus');
    const map = activeMap();
    expect(new Set(geometry.spawnPositions.map((p) => p.x + ',' + p.y)).size).toBe(10);
    for (const p of [
      ...geometry.spawnPositions,
      ...map.enemyRoutes.flatMap((r) => r.route),
      { x: 2100, y: 4890 },
    ])
      expect(map.canSpawn?.(p)).toBe(true);
  });
  it('generates the formal chest counts on connected ground without story evidence', () => {
    activatePlayMap('east-campus');
    for (let i = 0; i < 40; i++) {
      const loot = generateLootSpawns(roundRandom('east-seed-' + i), []);
      expect(loot).toHaveLength(11);
      for (const tier of ['normal', 'intermediate', 'advanced'] as const)
        expect(loot.filter((p) => p.tier === tier)).toHaveLength(CHEST_COUNTS[tier]);
      for (const p of loot) {
        expect(clearLootPosition(p)).toBe(true);
        expect(activeMap().canSpawn?.(p)).toBe(true);
      }
      expect(
        loot.some((p) =>
          [
            'torn-notebook',
            'anomalous-feather',
            'marked-campus-map',
            'siyuan-key',
            'soothe-charm',
            'complete-record',
          ].includes(p.itemId),
        ),
      ).toBe(false);
    }
  });
});
