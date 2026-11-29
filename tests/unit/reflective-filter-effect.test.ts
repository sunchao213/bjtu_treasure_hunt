import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene, Texture } from 'three';
import { BandageHealingView } from '../../src/campus-3d/bandage-healing-view';
import { REFLECTIVE_FILTER_EFFECT } from '../../src/config/item-effects';
import { ITEM_DEFINITIONS, RAID_RULES, UTILITY_EFFECTS } from '../../src/config/game-config';
import { FormalWorld } from '../../src/modules/world/formal-world';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import type { SavePort } from '../../src/shared/types/game';

const itemId = 'reflective-filter';
const idle = {
  move: { x: 0, y: 0 },
  aim: 0,
  interact: false,
  attack: false,
  hug: false,
  flashlight: false,
  refill: false,
  flare: false,
};
const cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup.splice(0).forEach((close) => close());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function setup() {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  let now = 0,
    raid = 0;
  const events = new EventBus();
  const inventory = new ReferenceInventory(events, 6, ITEM_DEFINITIONS);
  const save: SavePort = {
    beginRaid: async () => [],
    finalizeRaid: async () => {},
    unlockChapter: async () => {},
  };
  const controller = new RaidController(
    inventory,
    save,
    events,
    RAID_RULES,
    ITEM_DEFINITIONS,
    () => now,
    () => `filter-${++raid}`,
    () => null,
  );
  await controller.start();
  const spectating = vi.fn(() => '');
  const world = new FormalWorld(
    {
      controller,
      inventory,
      events,
      questChapter: () => null,
      spectating,
      notify: vi.fn(),
      onFrame: vi.fn(),
      sound: { play: vi.fn(), setLoop: vi.fn() } as unknown as ConstructorParameters<
        typeof FormalWorld
      >[0]['sound'],
    },
    () => now,
  );
  world.tick(0, idle);
  world.combat.enemies = [];
  vi.spyOn(world.combat, 'updateSpawns').mockReturnValue([]);
  const add = (id = 'filter') =>
    expect(
      inventory.addLoot({
        itemId,
        instanceId: id,
        origin: { kind: 'raid-loot', obtainedInRaidId: controller.getView().raidId! },
      }).ok,
    ).toBe(true);
  const use = (id = 'filter') =>
    inventory.consumeUtility(id, () =>
      world.activateReflectiveFilter(UTILITY_EFFECTS[itemId]!.flashlightRangeMultiplier!),
    );
  const advance = (ms: number) => {
    now += ms;
  };
  cleanup.push(() => {
    world.dispose();
    controller.dispose();
  });
  return { events, inventory, controller, world, add, use, advance, spectating };
}

describe('reflective filter feedback follows the existing upgrade', () => {
  it('starts only on successful consumption and leaves the range upgrade after the one-shot ends', async () => {
    const s = await setup();
    s.add();
    const player = { x: 100, y: 100 },
      target = { x: 450, y: 100 };
    expect(s.world.lighting.flashlightRange()).toBe(310);
    expect(s.world.lighting.flashlightReveals(target, player, 0, [])).toBe(false);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    expect(s.use().ok).toBe(true);
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    expect(s.world.lighting.flashlightRange()).toBe(372);
    expect(s.world.lighting.flashlightReveals(target, player, 0, [])).toBe(true);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBe(0);
    s.advance(600);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBe(600);
    s.advance(1000);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    s.advance(60000);
    expect(s.world.lighting.flashlightRange()).toBe(372);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
  });

  it('rejects a repeat without consumption or restarting feedback, including after it ends', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.advance(500);
    s.add('repeat');
    const consumed = vi.fn();
    s.events.on('ItemConsumed', consumed);
    expect(s.use('repeat').ok).toBe(false);
    expect(s.inventory.getCarriedItems().some((i) => i.instanceId === 'repeat')).toBe(true);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBe(500);
    expect(consumed).not.toHaveBeenCalled();
    s.advance(1100);
    expect(s.use('repeat').ok).toBe(false);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    expect(s.world.lighting.flashlightRange()).toBe(372);
  });

  it('ignores direct invalid upgrades, other items and old raid consumption', async () => {
    const s = await setup();
    for (const multiplier of [NaN, Infinity, 0, -1, 1])
      expect(s.world.activateReflectiveFilter(multiplier)).toBe(false);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    s.events.emit('ItemConsumed', { raidId: 'old', instanceId: 'old', itemId });
    s.events.emit('ItemConsumed', {
      raidId: s.controller.getView().raidId!,
      instanceId: 'other',
      itemId: 'bandage',
    });
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    expect(s.world.frame().bandageHealingElapsedMs).toBe(0);
    // Activating gameplay without consumption must not invent a visual use event.
    expect(s.world.activateReflectiveFilter(1.2)).toBe(true);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
  });

  it('hides during pause and resumes the same animation frame after ten seconds', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.advance(600);
    s.controller.pause();
    s.advance(10000);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    expect(s.world.lighting.flashlightRange()).toBe(372);
    s.controller.resume();
    expect(s.world.frame().reflectiveFilterElapsedMs).toBe(600);
    s.advance(1000);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
  });

  it('does not replay or lose the upgrade when the flashlight is switched off or the battery empties', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.advance(1600);
    s.world.lighting.toggle();
    expect(s.world.lighting.enabled).toBe(false);
    s.world.lighting.toggle();
    expect(s.world.lighting.flashlightRange()).toBe(372);
    s.world.lighting.battery = 0;
    s.world.lighting.tick(0);
    expect(s.world.lighting.enabled).toBe(false);
    s.world.lighting.charge();
    expect(s.world.lighting.enabled).toBe(true);
    expect(s.world.lighting.flashlightRange()).toBe(372);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
  });

  it('hides while spectating or dead and resets gameplay and feedback for the next raid', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.advance(500);
    s.spectating.mockReturnValue('teammate');
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    s.spectating.mockReturnValue('');
    expect(s.world.frame().reflectiveFilterElapsedMs).toBe(500);
    s.controller.applyDamage(999);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.world.tick(0, idle);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    expect(s.world.lighting.flashlightRange()).toBe(310);
    s.add('next');
    expect(s.use('next').ok).toBe(true);
    expect(s.world.frame().reflectiveFilterElapsedMs).toBe(0);
  });

  it('hides after abandonment and unsubscribes from consumption on disposal', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.controller.abandon();
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.world.tick(0, idle);
    s.add('next');
    s.use('next');
    s.world.dispose();
    s.events.emit('ItemConsumed', {
      raidId: s.controller.getView().raidId!,
      instanceId: 'late',
      itemId,
    });
    expect(s.world.frame().reflectiveFilterElapsedMs).toBeUndefined();
  });
});

describe('reflective filter one-shot billboard', () => {
  it('plays the full row-major sequence once, preserving frame 15 before hiding', () => {
    const scene = new Scene(),
      texture = new Texture();
    const view = new BandageHealingView(scene, texture, REFLECTIVE_FILTER_EFFECT);
    expect(view.sprite.name).toBe('ReflectiveFilterUse');
    for (let frame = 0; frame < 16; frame++) {
      view.update(frame * 100 + 50, { x: 320, y: 640 });
      expect(texture.offset.toArray()).toEqual([(frame % 4) / 4, 0.75 - Math.floor(frame / 4) / 4]);
      expect(view.sprite.visible).toBe(true);
    }
    view.update(1599, { x: 320, y: 640 });
    expect(view.sprite.material.opacity).toBeLessThan(0.01);
    view.update(1600, { x: 320, y: 640 });
    expect(view.sprite.visible).toBe(false);
    expect(scene.children).toEqual([view.sprite]);
  });

  it('tracks the player above the head with no opaque background or extra sprite allocations', () => {
    const scene = new Scene(),
      texture = new Texture();
    const view = new BandageHealingView(scene, texture, REFLECTIVE_FILTER_EFFECT);
    view.update(0, { x: 320, y: 640 });
    expect(view.sprite.material.opacity).toBe(0);
    view.update(500, { x: 640, y: 960 });
    expect(view.sprite.position.x).toBe(20);
    expect(view.sprite.position.z).toBe(30);
    expect(view.sprite.position.y - view.sprite.scale.y / 2).toBeGreaterThan(1.44);
    expect(view.sprite.material.opacity).toBe(0.9);
    expect(view.sprite.material.transparent).toBe(true);
    expect(view.sprite.material.depthTest).toBe(true);
    expect(view.sprite.material.depthWrite).toBe(false);
    expect(view.sprite.material.toneMapped).toBe(false);
    expect(texture.repeat.toArray()).toEqual([0.25, 0.25]);
    for (const elapsed of [undefined, -1, NaN, Infinity, 1600]) {
      view.update(elapsed, { x: 0, y: 0 });
      expect(view.sprite.visible).toBe(false);
    }
    expect(scene.children).toHaveLength(1);
  });
});
