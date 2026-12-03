import { FormalWorld, type WorldInput } from '../../src/modules/world/formal-world';
import { EventBus } from '../../src/shared/events/game-events';
import { PersistentSave } from '../../src/modules/save/persistent-save';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { ITEM_DEFINITIONS, RAID_RULES, itemValueFor } from '../../src/config/game-config';
import { CHEST_TIERS } from '../../src/config/chest-config';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import geometry from '../../src/config/formal-teaching-sports.json';
import layout from '../../assets-source/campus-3d/teaching-sports/layout.json';
import {
  generateLootSpawns,
  questSpawnPlan,
  roundRandom,
  clearLootPosition,
} from '../../src/modules/world/loot-spawns';
import { chestCountsForMap, raidRulesForMap } from '../../src/config/map-raid-rules';
afterEach(() => {
  resetMapRotation();
  vi.unstubAllGlobals();
});
describe('formal teaching sports', () => {
  it('limits the new rules to teaching sports and preserves the other maps', () => {
    expect(raidRulesForMap('teaching-sports').threshold).toBe(300);
    expect(chestCountsForMap('teaching-sports')).toEqual({
      normal: 6,
      intermediate: 5,
      advanced: 3,
    });
    for (const id of ['campus', 'east-campus', 'generated']) {
      expect(raidRulesForMap(id)).toEqual(RAID_RULES);
      expect(chestCountsForMap(id)).toEqual({ normal: 6, intermediate: 4, advanced: 1 });
    }
  });
  it('rejects 299, allows 300, cancels below 300 and freezes rules until the next raid', async () => {
    activatePlayMap('teaching-sports');
    const events = new EventBus();
    const save = new PersistentSave({ getItem: () => null, setItem: () => {} });
    const inventory = new ReferenceInventory(events, RAID_RULES.bagCapacity, ITEM_DEFINITIONS);
    const controller = new RaidController(
      inventory,
      save,
      events,
      () => ({ ...raidRulesForMap(activeMap().id), values: { ...RAID_RULES.values, common: 149 } }),
      ITEM_DEFINITIONS,
      () => 100,
      () => 'boundary-raid',
      () => null,
    );
    expect(controller.getView().threshold).toBe(300);
    await controller.start();
    const add = (id: string, itemId: string) =>
      inventory.addLoot({
        instanceId: id,
        itemId,
        origin: { kind: 'raid-loot', obtainedInRaidId: 'boundary-raid' },
      });
    add('first', 'strange-veined-ginkgo-leaf');
    add('second', 'scratch-paper');
    controller.setExtractionPresence(true);
    expect(controller.getView().value).toBe(299);
    expect(controller.startExtraction()).toEqual({ ok: false, error: 'VALUE_TOO_LOW' });
    inventory.remove('second');
    add('third', 'strange-veined-ginkgo-leaf');
    expect(controller.getView().value).toBe(300);
    activatePlayMap('campus');
    expect(controller.getView().threshold).toBe(300);
    expect(controller.startExtraction().ok).toBe(true);
    inventory.remove('third');
    expect(controller.getView().phase).toBe('active');
    controller.abandon();
    await vi.waitFor(() => expect(controller.getView().phase).toBe('failed'));
    controller.prepareNext();
    expect(controller.getView().threshold).toBe(200);
    controller.dispose();
  });
  it('requires all three distinct story completions and tolerates unrelated IDs', () => {
    for (let count = 0; count <= 3; count++) {
      const completed = STORY_COMPLETION_IDS.slice(0, count);
      expect(eastCampusProgress([...completed, ...completed, 'unknown']).completed).toBe(count);
      expect(canSelectMap('teaching-sports', completed)).toBe(count === 3);
      expect(canSelectMap('campus', completed)).toBe(true);
    }
  });
  it('keeps lobby choice separate from the current raid map', () => {
    selectPlayMap('teaching-sports');
    expect(upcomingMap().id).toBe('teaching-sports');
    expect(activeMap().id).toBe('campus');
    activatePlayMap('teaching-sports');
    selectPlayMap('campus');
    expect(activeMap().id).toBe('teaching-sports');
    resetMapRotation();
    expect(activeMap().id).toBe('campus');
  });
  it('shares authored collision, spawn and southwest assembly extraction with the published model', () => {
    activatePlayMap('teaching-sports');
    const map = activeMap();
    expect(map).toMatchObject({
      width: layout.width,
      height: layout.height,
      spawn: layout.spawn,
      extraction: layout.extraction,
      hasStory: false,
    });
    expect(geometry.obstacles).toEqual(layout.obstacles);
    expect(inExtraction(map.spawn)).toBe(true);
    expect(
      inExtraction({
        x: layout.extraction.x + layout.extraction.width / 2,
        y: layout.extraction.y + layout.extraction.height / 2,
      }),
    ).toBe(true);
    expect(questSpawnPlan('soothe-monster')).toEqual([]);
    expect(map.questChest).toBeNull();
    for (const point of layout.chests) expect(map.canSpawn?.(point)).toBe(true);
    expect(map.canSpawn?.({ x: 3000, y: 4500 })).toBe(false);
    expect(map.canSpawn?.({ x: 100, y: 100 })).toBe(false);
  });
  it('provides ten distinct accessible team spawn positions and reachable enemy sites', () => {
    activatePlayMap('teaching-sports');
    const map = activeMap();
    expect(new Set(geometry.spawnPositions.map((p) => p.x + ',' + p.y)).size).toBe(10);
    for (const p of geometry.spawnPositions)
      for (const q of geometry.spawnPositions)
        if (p !== q)
          expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(map.playerRadius * 2);
    for (const p of [
      ...geometry.spawnPositions,
      ...map.enemyRoutes.flatMap((r) => r.route),
      layout.spawn,
    ])
      expect(map.canSpawn?.(p)).toBe(true);
  });
  it('generates the formal chest counts on connected ground without story evidence', () => {
    activatePlayMap('teaching-sports');
    for (let i = 0; i < 40; i++) {
      const loot = generateLootSpawns(roundRandom('teaching-sports-seed-' + i), []);
      expect(loot).toHaveLength(14);
      expect(new Set(loot.map((point) => point.id)).size).toBe(14);
      for (const tier of ['normal', 'intermediate', 'advanced'] as const)
        expect(loot.filter((p) => p.tier === tier)).toHaveLength(
          { normal: 6, intermediate: 5, advanced: 3 }[tier],
        );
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
  it('searches actual formal loot to 300 and persists a successful extraction', async () => {
    activatePlayMap('teaching-sports');
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    let now = 100;
    const events = new EventBus();
    const storage = new Map<string, string>();
    const save = new PersistentSave({
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
    });
    const inventory = new ReferenceInventory(events, RAID_RULES.bagCapacity, ITEM_DEFINITIONS);
    const controller = new RaidController(
      inventory,
      save,
      events,
      () => raidRulesForMap(activeMap().id),
      ITEM_DEFINITIONS,
      () => now,
      () => 'teaching-sports-real-loot',
      () => null,
    );
    await controller.start();
    const world = new FormalWorld(
      {
        controller,
        inventory,
        events,
        questChapter: () => null,
        notify: vi.fn(),
        onFrame: vi.fn(),
        sound: { play: vi.fn(), setLoop: vi.fn() } as unknown as ConstructorParameters<
          typeof FormalWorld
        >[0]['sound'],
      },
      () => now,
    );
    const idle: WorldInput = {
      move: { x: 0, y: 0 },
      aim: -Math.PI / 2,
      interact: false,
      attack: false,
      hug: false,
      flashlight: false,
      refill: false,
      flare: false,
    };
    const tick = (input: Partial<WorldInput> = {}, ms = 100) => {
      now += ms;
      world.tick(ms, { ...idle, ...input });
      controller.tick();
    };
    tick();
    world.combat.enemies = [];
    vi.spyOn(world.combat, 'updateSpawns').mockReturnValue([]);
    const chests = [...world.searchPoints].sort(
      (a, b) =>
        (itemValueFor(ITEM_DEFINITIONS[b.itemId]!) ?? 0) -
        (itemValueFor(ITEM_DEFINITIONS[a.itemId]!) ?? 0),
    );
    for (const chest of chests) {
      world.position = { x: chest.x, y: chest.y + 35 };
      world.lighting.enabled = true;
      tick();
      tick({ interact: true });
      tick({ interact: true }, CHEST_TIERS[chest.tier ?? 'normal'].durationMs + 50);
      expect(world.search.isOpened(chest.id)).toBe(true);
      if (controller.getView().value >= 300) break;
    }
    expect(controller.getView().value).toBeGreaterThanOrEqual(300);
    expect(inventory.getCarriedItems().length).toBeLessThanOrEqual(RAID_RULES.bagCapacity);
    world.position = { ...layout.spawn };
    tick();
    tick({ interact: true });
    expect(controller.getView().phase).toBe('extracting');
    tick({}, RAID_RULES.extractionDurationMs + 50);
    await vi.waitFor(() => expect(controller.getView().phase).toBe('success'));
    expect(controller.getView().result?.questComplete).toBe(false);
    expect(storage.size).toBeGreaterThan(0);
    world.dispose();
  });
});
