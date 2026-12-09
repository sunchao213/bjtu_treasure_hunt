import { describe, expect, it } from 'vitest';
import { FORMAL_SAVE_KEY, PersistentSave } from '../../src/modules/save/persistent-save';
import { ReferenceSave, SAVE_KEY, type StoragePort } from '../../src/modules/save/reference-save';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import { ITEM_DEFINITIONS, RAID_ENTRY_FEE, RAID_RULES } from '../../src/config/game-config';
import type { ItemInstance, RaidResult } from '../../src/shared/types/game';

class MemoryStorage implements StoragePort {
  private data = new Map<string, string>();
  fail = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.fail) {
      throw new Error('QuotaExceeded');
    }
    this.data.set(key, value);
  }
}

const result = (raidId: string, itemId = 'school-badge'): RaidResult => {
  const items: ItemInstance[] = Array.from({ length: 4 }, (_, index) => ({
    instanceId: `${raidId}-${index}`,
    itemId,
    origin: { kind: 'raid-loot', obtainedInRaidId: raidId },
  }));
  return { raidId, outcome: 'success', reason: null, items, value: 100 };
};

describe('formal persistence and migration', () => {
  it('charges the configured entry fee atomically and refuses a raid without enough currency', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.importRaw(JSON.stringify({ ...save.view(), currency: RAID_ENTRY_FEE }));
    const events = new EventBus();
    const inventory = new ReferenceInventory(events, RAID_RULES.bagCapacity, ITEM_DEFINITIONS);
    const controller = new RaidController(
      inventory,
      save,
      events,
      RAID_RULES,
      ITEM_DEFINITIONS,
      Date.now,
      () => 'charged-raid',
      undefined,
      RAID_ENTRY_FEE,
    );

    expect(await controller.start()).toEqual({ ok: true, value: undefined });
    expect(save.view()).toMatchObject({ currency: 0, activeRaid: { raidId: 'charged-raid' } });
    controller.dispose();

    const poorSave = new PersistentSave(new MemoryStorage());
    await poorSave.importRaw(JSON.stringify({ ...poorSave.view(), currency: RAID_ENTRY_FEE - 1 }));
    const poorEvents = new EventBus();
    const poorController = new RaidController(
      new ReferenceInventory(poorEvents, RAID_RULES.bagCapacity, ITEM_DEFINITIONS),
      poorSave,
      poorEvents,
      RAID_RULES,
      ITEM_DEFINITIONS,
      Date.now,
      () => 'poor-raid',
      undefined,
      RAID_ENTRY_FEE,
    );
    expect(await poorController.start()).toEqual({ ok: false, error: 'INSUFFICIENT_FUNDS' });
    expect(poorController.getView().phase).toBe('preparing');
    expect(poorSave.view().currency).toBe(RAID_ENTRY_FEE - 1);
    expect(poorSave.view().activeRaid).toBeNull();
    poorController.dispose();
  });

  it('rejects weighted loadouts and reserved starter slots before changing the save', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('seed-slots', []);
    await save.finalizeRaid({
      raidId: 'seed-slots',
      outcome: 'success',
      reason: null,
      value: 0,
      items: Array.from({ length: 4 }, (_, i) => ({
        instanceId: `purchase:bike-${i}`,
        itemId: 'yellow-bike',
        origin: { kind: 'raid-loot', obtainedInRaidId: 'seed-slots' },
      })),
    });
    const before = save.exportRaw();
    const ids = save.view().warehouse.map((item) => item.instanceId);
    await expect(save.beginRaid('too-many-slots', ids)).rejects.toThrow('capacity');
    await expect(save.beginRaid('starter-overflow', ids.slice(0, 3), 1)).rejects.toThrow(
      'capacity',
    );
    expect(save.exportRaw()).toBe(before);
    expect(storage.getItem(FORMAL_SAVE_KEY)).toBe(before);
    const carried = await save.beginRaid('valid-slots', ids.slice(0, 3));
    expect(carried).toHaveLength(3);
    expect(carried.every((item) => item.origin.kind === 'carry-in')).toBe(true);
  });

  it('preserves exploration provenance for items that are later added to the shop', async () => {
    const save = new PersistentSave(new MemoryStorage());
    await save.beginRaid('find-medkit', []);
    await save.finalizeRaid({
      raidId: 'find-medkit',
      outcome: 'success',
      reason: null,
      value: 15,
      items: [
        {
          instanceId: 'exploration:portable-medkit',
          itemId: 'portable-medkit',
          origin: { kind: 'raid-loot', obtainedInRaidId: 'find-medkit' },
        },
      ],
    });

    const [carried] = await save.beginRaid('carry-medkit', ['exploration:portable-medkit']);

    expect(carried?.origin).toEqual({ kind: 'carry-in', source: 'exploration' });
  });

  it('saves chapter unlocks atomically with evidence and keeps them after reload and failure', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('story', []);
    const storyResult: RaidResult = {
      ...result('story'),
      questComplete: true,
      items: ['torn-notebook', 'anomalous-feather'].map((itemId) => ({
        instanceId: `story:${itemId}`,
        itemId,
        origin: { kind: 'raid-loot', obtainedInRaidId: 'story' },
      })),
    };
    storage.fail = true;
    await expect(save.finalizeRaid(storyResult)).rejects.toThrow();
    expect(save.view().unlockedChapterIds).toEqual([]);
    expect(save.view().warehouse).toEqual([]);
    storage.fail = false;
    await save.finalizeRaid(storyResult);
    await save.finalizeRaid(storyResult);
    expect(save.view().unlockedChapterIds).toEqual([]);
    await save.unlockChapter('siyuan-code');
    const reloaded = new PersistentSave(storage);
    expect(reloaded.view().unlockedChapterIds).toEqual(['siyuan-code']);
    expect(reloaded.view().warehouse).toHaveLength(2);
    await reloaded.beginRaid('failed', []);
    await reloaded.finalizeRaid({
      raidId: 'failed',
      outcome: 'failed',
      reason: 'death',
      items: [],
      value: 0,
    });
    expect(reloaded.view().unlockedChapterIds).toEqual(['siyuan-code']);
    expect(reloaded.view().warehouse).toHaveLength(2);
  });

  it('unlocks only after successful extraction with a completed task and both current-raid clues', async () => {
    const cases = [
      { outcome: 'success' as const, complete: true, originRaidId: 'story', unlock: true },
      { outcome: 'success' as const, complete: false, originRaidId: 'story', unlock: false },
      { outcome: 'success' as const, complete: true, originRaidId: 'none', unlock: false },
      { outcome: 'failed' as const, complete: true, originRaidId: 'story', unlock: false },
    ];
    for (const [index, testCase] of cases.entries()) {
      const save = new PersistentSave(new MemoryStorage());
      await save.beginRaid('story', []);
      const evidence: ItemInstance[] = [
        ...['torn-notebook', 'anomalous-feather'].map((itemId) => ({
          instanceId: `story:${itemId}:${index}`,
          itemId,
          origin: { kind: 'raid-loot' as const, obtainedInRaidId: testCase.originRaidId },
        })),
      ];
      await save.finalizeRaid({
        ...result('story'),
        outcome: testCase.outcome,
        reason: testCase.outcome === 'failed' ? 'death' : null,
        questComplete: testCase.complete,
        items: testCase.outcome === 'failed' || testCase.originRaidId === 'none' ? [] : evidence,
      });
      expect(save.view().unlockedChapterIds).toEqual([]);
      if (testCase.unlock) await save.unlockChapter('siyuan-code');
      else
        await expect(save.unlockChapter('siyuan-code')).rejects.toThrow(
          'Chapter unlock is not eligible',
        );
      expect(save.view().unlockedChapterIds).toEqual(testCase.unlock ? ['siyuan-code'] : []);
    }
  });

  it('imports v1 reference data into v4 without changing the legacy key', async () => {
    const storage = new MemoryStorage();
    const reference = new ReferenceSave(storage);
    await reference.beginRaid('legacy', []);
    await reference.finalizeRaid(result('legacy'));
    const legacyRaw = storage.getItem(SAVE_KEY);

    const formal = new PersistentSave(storage);
    expect(formal.importReference()).toEqual({ sourceSchemaVersion: 1, targetSchemaVersion: 4 });
    expect(storage.getItem(SAVE_KEY)).toBe(legacyRaw);
    expect(storage.getItem(FORMAL_SAVE_KEY)).not.toBeNull();
    expect(formal.view().schemaVersion).toBe(4);
    expect(formal.view().warehouse).toEqual(result('legacy').items);
    expect(formal.view().currency).toBe(0);
    expect(new PersistentSave(storage).view().codexIds).toEqual(['school-badge']);
  });

  it('does not overwrite an existing formal save during reference import', async () => {
    const storage = new MemoryStorage();
    await new PersistentSave(storage).beginRaid('existing', []);
    expect(() => new PersistentSave(storage).importReference()).toThrow('already exists');
  });

  it('migrates a v2 save in place, preserves permanent progress and interrupts untracked active raids', () => {
    for (const activeRaid of [null, { raidId: 'old-active' }]) {
      const storage = new MemoryStorage();
      const old = {
        schemaVersion: 2,
        warehouse: result('old').items,
        codexIds: ['school-badge'],
        unlockedChapterIds: ['siyuan-code'],
        activeRaid,
        settledRaidIds: ['old'],
        lastResult: result('old'),
      };
      const raw = JSON.stringify(old);
      storage.setItem(FORMAL_SAVE_KEY, raw);
      storage.fail = true;
      expect(() => new PersistentSave(storage)).toThrow('QuotaExceeded');
      expect(storage.getItem(FORMAL_SAVE_KEY)).toBe(raw);
      storage.fail = false;
      const save = new PersistentSave(storage);
      expect(save.view()).toMatchObject({
        schemaVersion: 4,
        activeRaid: null,
        warehouse: old.warehouse,
        codexIds: old.codexIds,
        unlockedChapterIds: old.unlockedChapterIds,
      });
      expect(new PersistentSave(storage).view()).toEqual(save.view());
      if (activeRaid) {
        expect(save.view().lastResult).toMatchObject({
          raidId: 'old-active',
          outcome: 'failed',
          reason: 'interrupted',
          items: [],
        });
      } else {
        expect(save.view().lastResult).toEqual(old.lastResult);
      }
      const imported = new PersistentSave(new MemoryStorage());
      expect(imported.importRaw(raw)).toEqual({ sourceSchemaVersion: 2, targetSchemaVersion: 4 });
      expect(imported.view()).toEqual(save.view());
    }
  });

  it('merges main schema 4 mailbox saves and map schema 4 wardrobe saves', () => {
    const mainStorage = new MemoryStorage();
    const mainTarget = new PersistentSave(mainStorage);
    const mainSchemaFour = mainTarget.view();
    delete (mainSchemaFour as Partial<typeof mainSchemaFour>).ownedSkinIds;
    delete (mainSchemaFour as Partial<typeof mainSchemaFour>).equippedSkinId;
    delete (mainSchemaFour as Partial<typeof mainSchemaFour>).activeRaidSkinId;
    mainSchemaFour.mailbox = [
      {
        mailId: 'mail-main-4',
        title: '物资补发',
        body: '来自 main schema 4',
        createdAt: 1,
        attachments: [
          {
            instanceId: 'mail-item',
            itemId: 'school-badge',
            origin: { kind: 'raid-loot', obtainedInRaidId: 'mail-raid' },
          },
        ],
      },
    ];
    expect(mainTarget.importRaw(JSON.stringify(mainSchemaFour))).toEqual({
      sourceSchemaVersion: 4,
      targetSchemaVersion: 4,
    });
    expect(mainTarget.view()).toMatchObject({
      mailbox: [{ mailId: 'mail-main-4' }],
      ownedSkinIds: ['school-uniform'],
      equippedSkinId: 'school-uniform',
      activeRaidSkinId: null,
    });

    const mapStorage = new MemoryStorage();
    const mapTarget = new PersistentSave(mapStorage);
    const mapSchemaFour = mapTarget.view();
    mapSchemaFour.ownedSkinIds.push('red-trailblazer');
    mapSchemaFour.equippedSkinId = 'red-trailblazer';
    delete (mapSchemaFour as Partial<typeof mapSchemaFour>).mailbox;
    mapSchemaFour.activeRaid = { raidId: 'active-map-raid', loadout: [] };
    mapSchemaFour.activeRaidSkinId = 'red-trailblazer';
    expect(mapTarget.importRaw(JSON.stringify(mapSchemaFour))).toEqual({
      sourceSchemaVersion: 4,
      targetSchemaVersion: 4,
    });
    expect(mapTarget.view()).toMatchObject({
      mailbox: [],
      ownedSkinIds: ['school-uniform', 'red-trailblazer'],
      equippedSkinId: 'red-trailblazer',
      activeRaid: { raidId: 'active-map-raid', loadout: [] },
      activeRaidSkinId: 'red-trailblazer',
    });
  });

  it('rejects fabricated carry-ins, changed identities, changed origins and duplicate returns', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('seed', []);
    await save.finalizeRaid(result('seed', 'morning-coffee'));
    const [carry] = await save.beginRaid('raid', ['seed-0']);
    expect(save.view().activeRaid?.loadout).toEqual([carry]);
    const before = save.exportRaw();
    for (const items of [
      [{ ...carry!, instanceId: 'fake' }],
      [{ ...carry!, itemId: 'siyuan-key' }],
      [{ ...carry!, origin: { kind: 'raid-loot' as const, obtainedInRaidId: 'raid' } }],
      [carry!, carry!],
    ]) {
      await expect(save.finalizeRaid({ ...result('raid'), items })).rejects.toThrow(
        'Invalid settlement',
      );
      expect(save.exportRaw()).toBe(before);
    }
  });

  it('returns only surviving carry-ins on success and keeps other warehouse items after failure', async () => {
    const save = new PersistentSave(new MemoryStorage());
    await save.beginRaid('seed', []);
    await save.finalizeRaid(result('seed', 'morning-coffee'));
    const carry = await save.beginRaid('return', ['seed-0', 'seed-1']);
    await save.finalizeRaid({
      ...result('return', 'morning-coffee'),
      items: [carry[0]!, ...result('return', 'morning-coffee').items],
    });
    expect(save.view().warehouse.map((item) => item.instanceId)).not.toContain('seed-1');
    expect(save.view().warehouse).toHaveLength(7);
    await save.beginRaid('loss', ['seed-0']);
    await save.finalizeRaid({
      raidId: 'loss',
      outcome: 'failed',
      reason: 'death',
      items: [],
      value: 0,
    });
    expect(save.view().warehouse).toHaveLength(6);
    expect(save.view().warehouse.map((item) => item.instanceId)).not.toContain('seed-0');
  });

  it('rejects invalid carry-in manifests without changing storage or the current save', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('seed', []);
    await save.finalizeRaid(result('seed', 'morning-coffee'));
    const carry = await save.beginRaid('active', ['seed-0']);
    const original = save.exportRaw();
    for (const loadout of [
      undefined,
      null,
      [carry[0], carry[0]],
      result('active').items,
      [{ ...carry[0], instanceId: 'seed-1' }],
      [{ ...carry[0], itemId: 'unknown' }],
      Array.from({ length: RAID_RULES.bagCapacity + 1 }, (_, index) => ({
        ...carry[0],
        instanceId: `too-many-${index}`,
      })),
    ]) {
      const corrupt = JSON.stringify({ ...save.view(), activeRaid: { raidId: 'active', loadout } });
      expect(() => save.importRaw(corrupt)).toThrow('corrupt');
      expect(save.exportRaw()).toBe(original);
      expect(storage.getItem(FORMAL_SAVE_KEY)).toBe(original);
      const corruptedStorage = new MemoryStorage();
      corruptedStorage.setItem(FORMAL_SAVE_KEY, corrupt);
      expect(() => new PersistentSave(corruptedStorage)).toThrow('corrupt');
      expect(corruptedStorage.getItem(FORMAL_SAVE_KEY)).toBe(corrupt);
    }
  });

  it('commits begin and finalize only after storage accepts the complete object', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    storage.fail = true;
    await expect(save.beginRaid('blocked', [])).rejects.toThrow();
    expect(save.view().activeRaid).toBeNull();
    expect(storage.getItem(FORMAL_SAVE_KEY)).toBeNull();

    storage.fail = false;
    await save.beginRaid('raid', []);
    storage.fail = true;
    await expect(save.finalizeRaid(result('raid'))).rejects.toThrow();
    expect(save.view().activeRaid?.raidId).toBe('raid');
    expect(save.view().settledRaidIds).toEqual([]);
    storage.fail = false;
    await save.finalizeRaid(result('raid'));
    await save.finalizeRaid(result('raid'));
    expect(save.view().warehouse).toEqual(result('raid').items);
    expect(save.view().currency).toBe(0);
    expect(save.view().settledRaidIds).toEqual(['raid']);
  });

  it('preserves the original formal raw data when importing corrupt or unsupported input', () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    const original = save.exportRaw();
    expect(() => save.importRaw('{broken')).toThrow('not valid JSON');
    expect(save.exportRaw()).toBe(original);
    expect(() => save.importRaw(JSON.stringify({ schemaVersion: 99 }))).toThrow('unsupported');
    expect(save.exportRaw()).toBe(original);
  });

  it('recovers an interrupted raid transactionally and keeps untouched warehouse items', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('raid', []);
    expect(save.recoverInterrupted()).toBe(true);
    expect(save.recoverInterrupted()).toBe(false);
    const view = save.view();
    expect(view.activeRaid).toBeNull();
    expect(view.settledRaidIds).toEqual(['raid']);
    expect(view.lastResult?.reason).toBe('interrupted');
  });

  it('exports a reloadable backup and resets only the formal save', async () => {
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('raid', []);
    const backup = save.exportRaw();

    save.reset();
    expect(save.view().activeRaid).toBeNull();
    expect(save.view().settledRaidIds).toEqual([]);

    save.importRaw(backup);
    expect(new PersistentSave(storage).view().activeRaid?.raidId).toBe('raid');
  });

  it('runs the controller against the formal save and settles one raid atomically', async () => {
    let now = 0;
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    const events = new EventBus();
    const inventory = new ReferenceInventory(events, RAID_RULES.bagCapacity, ITEM_DEFINITIONS);
    const controller = new RaidController(
      inventory,
      save,
      events,
      { ...RAID_RULES, threshold: 100 },
      ITEM_DEFINITIONS,
      () => now,
      () => 'formal-raid',
    );

    await controller.start();
    for (let index = 0; index < 4; index += 1) {
      expect(
        inventory.addLoot({
          instanceId: `formal-raid:${index}`,
          itemId: 'school-badge',
          origin: { kind: 'raid-loot', obtainedInRaidId: 'formal-raid' },
        }),
      ).toMatchObject({ ok: true });
    }
    controller.setExtractionPresence(true);
    expect(controller.startExtraction()).toMatchObject({ ok: true });
    now = RAID_RULES.extractionDurationMs;
    controller.tick();
    await Promise.resolve();

    expect(controller.getView().phase).toBe('success');
    expect(save.view().warehouse.map((item) => item.instanceId)).toEqual([
      'formal-raid:0',
      'formal-raid:1',
      'formal-raid:2',
      'formal-raid:3',
    ]);
    expect(save.view().currency).toBe(0);
    expect(save.view().settledRaidIds).toEqual(['formal-raid']);
    expect(save.view().lastResult?.raidId).toBe('formal-raid');
    expect(new PersistentSave(storage).view()).toEqual(save.view());
  });

  it('returns a dropped and retrieved carry-in exactly once after a failed write and permits the next raid', async () => {
    let now = 0;
    let raidNumber = 0;
    const storage = new MemoryStorage();
    const save = new PersistentSave(storage);
    await save.beginRaid('seed', []);
    await save.finalizeRaid(result('seed', 'morning-coffee'));
    const events = new EventBus();
    const inventory = new ReferenceInventory(events, RAID_RULES.bagCapacity, ITEM_DEFINITIONS);
    const controller = new RaidController(
      inventory,
      save,
      events,
      { ...RAID_RULES, threshold: 100 },
      ITEM_DEFINITIONS,
      () => now,
      () => `formal-${++raidNumber}`,
    );
    expect((await controller.start(['seed-0'], 'training-bat')).ok).toBe(true);
    expect(controller.getView().value).toBe(0);
    const dropped = inventory.remove('seed-0');
    expect(dropped.ok).toBe(true);
    if (dropped.ok) expect(inventory.addLoot(dropped.value).ok).toBe(true);
    for (const item of result('formal-1').items) expect(inventory.addLoot(item).ok).toBe(true);
    controller.setExtractionPresence(true);
    expect(controller.startExtraction().ok).toBe(true);
    storage.fail = true;
    now += RAID_RULES.extractionDurationMs;
    controller.tick();
    await Promise.resolve();
    expect(controller.getView()).toMatchObject({ phase: 'settling', saveError: true });
    const frozen = controller.getView().result;
    storage.fail = false;
    await controller.retrySettlement();
    expect(controller.getView().phase).toBe('success');
    expect(controller.getView().value).toBe(100);
    expect(controller.getView().result).toEqual(frozen);
    expect(save.view().warehouse).toHaveLength(8);
    expect(save.view().currency).toBe(0);
    expect(save.view().warehouse.filter((item) => item.instanceId === 'seed-0')).toHaveLength(1);
    expect(save.view().warehouse.some((item) => item.instanceId.includes(':starter:'))).toBe(false);
    await save.finalizeRaid(frozen!);
    expect(new PersistentSave(storage).view()).toEqual(save.view());
    expect(controller.prepareNext()).toBe(true);
    expect((await controller.start(['seed-0'])).ok).toBe(true);
    controller.abandon();
    await Promise.resolve();
    expect(controller.getView().phase).toBe('failed');
    expect(save.view().warehouse).toHaveLength(7);
    controller.dispose();
  });

  it('reorders the warehouse per instance: same item kind may split across slots', () => {
    const storage = new MemoryStorage();
    const item = (instanceId: string, itemId: string): ItemInstance => ({
      instanceId,
      itemId,
      origin: { kind: 'raid-loot', obtainedInRaidId: 'reorder' },
    });
    storage.setItem(
      FORMAL_SAVE_KEY,
      JSON.stringify({
        schemaVersion: 3,
        warehouse: [
          item('a1', 'bandage'),
          item('b1', 'school-badge'),
          item('a2', 'bandage'),
          item('c1', 'siyuan-key'),
        ],
        currency: 0,
        codexIds: [],
        unlockedChapterIds: [],
        activeRaid: null,
        settledRaidIds: [],
        lastResult: null,
      }),
    );
    const save = new PersistentSave(storage);
    // 一格一件：同 itemId 的两个实例可以被拆开；漏掉的实例按原顺序补到末尾
    save.reorderWarehouse(['c1', 'a2']);
    expect(save.view().warehouse.map((entry) => entry.instanceId)).toEqual([
      'c1',
      'a2',
      'a1',
      'b1',
    ]);
    // 完全不认识的 id：顺序不变，一件物品都不能丢
    save.reorderWarehouse(['nope']);
    expect(save.view().warehouse.map((entry) => entry.instanceId)).toEqual([
      'c1',
      'a2',
      'a1',
      'b1',
    ]);
  });
});

describe('campus investigation quests', () => {
  it('accepts, requires the investigation, then deducts the collectible and grants the reward', () => {
    const save = new PersistentSave(new MemoryStorage());
    const watch: ItemInstance = {
      instanceId: 'quest-silver-watch',
      itemId: 'silver-watch',
      origin: { kind: 'raid-loot', obtainedInRaidId: 'raid-quest' },
    };
    save.importRaw(
      JSON.stringify({
        ...save.view(),
        currency: 0,
        warehouse: [watch],
        codexIds: ['silver-watch'],
      }),
    );

    expect(save.acceptCampusQuest('s-0-stopped-time')).toBe(true);
    expect(save.view().campusQuestAcceptedIds).toContain('s-0-stopped-time');
    expect(save.submitCampusQuest('s-0-stopped-time').ok).toBe(false);

    save.recordCampusInvestigation('yifu-foyer-old-clock');
    expect(save.submitCampusQuest('s-0-stopped-time').ok).toBe(true);
    const view = save.view();
    expect(view.warehouse).toHaveLength(0);
    expect(view.currency).toBe(420);
    expect(view.campusQuestCompletedTaskIds).toContain('s-0-stopped-time');
    expect(view.campusQuestAcceptedIds).not.toContain('s-0-stopped-time');
  });
});
