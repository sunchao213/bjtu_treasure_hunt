import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene, Texture } from 'three';
import { BandageHealingView } from '../../src/campus-3d/bandage-healing-view';
import { MEDKIT_HEALING_EFFECT } from '../../src/config/item-effects';
import { HEALING_AMOUNTS, ITEM_DEFINITIONS, RAID_RULES } from '../../src/config/game-config';
import { FormalWorld } from '../../src/modules/world/formal-world';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import type { SavePort } from '../../src/shared/types/game';

const itemId = 'portable-medkit';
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
    () => `medkit-${++raid}`,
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
  world.tick(0, idle);
  world.combat.enemies = [];
  vi.spyOn(world.combat, 'updateSpawns').mockReturnValue([]);
  const add = (id = 'medkit', type = itemId) =>
    expect(
      inventory.addLoot({
        itemId: type,
        instanceId: id,
        origin: { kind: 'raid-loot', obtainedInRaidId: controller.getView().raidId! },
      }).ok,
    ).toBe(true);
  const use = (id = 'medkit', type = itemId) =>
    inventory.consumeHealing(id, () => controller.heal(HEALING_AMOUNTS[type]!));
  const advance = (ms: number) => {
    now += ms;
  };
  cleanup.push(() => {
    world.dispose();
    controller.dispose();
  });
  return { events, inventory, controller, world, add, use, advance };
}

describe('portable medkit feedback follows successful healing', () => {
  it('does not consume or play at full health', async () => {
    const s = await setup();
    const consumed = vi.fn();
    s.events.on('ItemConsumed', consumed);
    s.add();
    expect(s.use().ok).toBe(false);
    expect(s.inventory.getCarriedItems()).toHaveLength(1);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    expect(consumed).not.toHaveBeenCalled();
  });

  it('heals fifteen immediately, plays once, and restarts only on another successful use', async () => {
    const s = await setup();
    s.controller.applyDamage(40);
    s.add();
    expect(s.use().ok).toBe(true);
    expect(s.controller.getView().health).toBe(75);
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    expect(s.world.frame().medkitHealingElapsedMs).toBe(0);
    s.advance(600);
    expect(s.world.frame().medkitHealingElapsedMs).toBe(600);
    s.add('second');
    expect(s.use('second').ok).toBe(true);
    expect(s.controller.getView().health).toBe(90);
    expect(s.world.frame().medkitHealingElapsedMs).toBe(0);
    s.advance(MEDKIT_HEALING_EFFECT.durationMs);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
  });

  it('caps healing at max health and rejects a subsequent use without restarting its animation', async () => {
    const s = await setup();
    s.controller.applyDamage(5);
    s.add();
    s.use();
    expect(s.controller.getView().health).toBe(100);
    s.advance(500);
    s.add('second');
    expect(s.use('second').ok).toBe(false);
    expect(s.world.frame().medkitHealingElapsedMs).toBe(500);
    expect(s.inventory.getCarriedItems().some((i) => i.instanceId === 'second')).toBe(true);
  });

  it('hides and freezes during a long pause and retains a rejected medkit', async () => {
    const s = await setup();
    s.controller.applyDamage(40);
    s.add();
    s.use();
    s.advance(600);
    s.controller.pause();
    s.add('paused');
    expect(s.use('paused').ok).toBe(false);
    s.advance(10000);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    s.controller.resume();
    expect(s.world.frame().medkitHealingElapsedMs).toBe(600);
    expect(s.inventory.getCarriedItems().some((i) => i.instanceId === 'paused')).toBe(true);
    s.advance(1000);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
  });

  it('ignores other items and stale raid events and preserves their existing feedback', async () => {
    const s = await setup();
    s.controller.applyDamage(50);
    s.add('bandage', 'bandage');
    s.use('bandage', 'bandage');
    expect(s.world.frame().bandageHealingElapsedMs).toBe(0);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    s.events.emit('ItemConsumed', { raidId: 'old', instanceId: 'old', itemId });
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    s.add();
    s.use();
    expect(s.world.frame().medkitHealingElapsedMs).toBe(0);
    expect(s.world.frame().coffeeHealingElapsedMs).toBeUndefined();
  });

  it('hides after death and abandonment, resets the next raid and clears disposal state', async () => {
    const s = await setup();
    s.controller.applyDamage(40);
    s.add();
    s.use();
    s.controller.applyDamage(999);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.world.tick(0, idle);
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    s.controller.applyDamage(40);
    s.add('new');
    s.use('new');
    s.controller.abandon();
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.world.tick(0, idle);
    s.controller.applyDamage(40);
    s.add('last');
    s.use('last');
    s.world.dispose();
    s.events.emit('ItemConsumed', {
      raidId: s.controller.getView().raidId!,
      instanceId: 'late',
      itemId,
    });
    expect(s.world.frame().medkitHealingElapsedMs).toBeUndefined();
  });
});

describe('medkit healing uses the shared one-shot billboard', () => {
  it('plays all sixteen row-major frames without repeating and fades in and out', () => {
    const scene = new Scene(),
      texture = new Texture();
    const view = new BandageHealingView(scene, texture, MEDKIT_HEALING_EFFECT);
    expect(view.sprite.visible).toBe(false);
    expect(view.sprite.name).toBe('PortableMedkitHealing');
    for (let frame = 0; frame < 16; frame++) {
      view.update(frame * 100 + 50, { x: 320, y: 640 });
      expect(texture.offset.toArray()).toEqual([(frame % 4) / 4, 0.75 - Math.floor(frame / 4) / 4]);
      expect(view.sprite.visible).toBe(true);
    }
    view.update(0, { x: 320, y: 640 });
    expect(view.sprite.material.opacity).toBe(0);
    view.update(600, { x: 320, y: 640 });
    expect(view.sprite.material.opacity).toBe(0.9);
    view.update(1599, { x: 320, y: 640 });
    expect(view.sprite.material.opacity).toBeLessThan(0.01);
    view.update(1600, { x: 320, y: 640 });
    expect(view.sprite.visible).toBe(false);
    expect(scene.children).toEqual([view.sprite]);
  });

  it('tracks the player above the head with transparent depth-safe rendering and hides invalid states', () => {
    const scene = new Scene();
    const view = new BandageHealingView(scene, new Texture(), MEDKIT_HEALING_EFFECT);
    view.update(500, { x: 320, y: 640 });
    view.update(700, { x: 640, y: 960 });
    expect(view.sprite.position.x).toBe(20);
    expect(view.sprite.position.z).toBe(30);
    expect(view.sprite.position.y - view.sprite.scale.y / 2).toBeGreaterThan(1.44);
    expect(view.sprite.material.transparent).toBe(true);
    expect(view.sprite.material.depthWrite).toBe(false);
    expect(view.sprite.material.depthTest).toBe(true);
    expect(view.sprite.material.toneMapped).toBe(false);
    expect(view.sprite.material.map!.repeat.toArray()).toEqual([0.25, 0.25]);
    for (const elapsed of [undefined, -1, NaN, Infinity, 1600]) {
      view.update(elapsed, { x: 0, y: 0 });
      expect(view.sprite.visible).toBe(false);
    }
    expect(scene.children).toHaveLength(1);
  });
});
