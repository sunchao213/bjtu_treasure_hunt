import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrthographicCamera, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { HelmetShieldEffectView } from '../../src/campus-3d/helmet-shield-effect-view';
import { UtilityItemEffectsView } from '../../src/campus-3d/utility-item-effects-view';
import { HELMET_SHIELD_EFFECT } from '../../src/config/item-effects';
import { ITEM_DEFINITIONS, RAID_RULES, UTILITY_EFFECTS } from '../../src/config/game-config';
import { FormalWorld } from '../../src/modules/world/formal-world';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import type { SavePort } from '../../src/shared/types/game';

const helmet = 'electric-bike-helmet' as const;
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
    () => `helmet-raid-${++raid}`,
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
  const tick = (ms = 0) => {
    now += ms;
    world.tick(ms, idle);
  };
  tick();
  world.combat.enemies = [];
  vi.spyOn(world.combat, 'updateSpawns').mockReturnValue([]);
  const add = (id = 'helmet', itemId: string = helmet) =>
    expect(
      inventory.addLoot({
        itemId,
        instanceId: id,
        origin: { kind: 'raid-loot', obtainedInRaidId: controller.getView().raidId! },
      }).ok,
    ).toBe(true);
  const use = (id = 'helmet', itemId: string = helmet) =>
    inventory.consumeUtility(id, () => {
      const effect = UTILITY_EFFECTS[itemId]!;
      return controller.activateShield(effect.shield!, effect.durationMs);
    });
  cleanup.push(() => {
    world.dispose();
    controller.dispose();
  });
  return { events, inventory, controller, world, tick, add, use };
}

describe('helmet shield follows the existing gameplay shield', () => {
  it('starts only after consumption, loops for five seconds and ends once', async () => {
    const s = await setup();
    s.add();
    expect(s.world.frame().utilityEffects).toEqual([]);
    expect(s.use().ok).toBe(true);
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    expect(s.world.frame().utilityEffects).toEqual([
      { itemId: helmet, phase: 'start', elapsedMs: 0 },
    ]);
    s.tick(400);
    expect(s.world.frame().utilityEffects).toEqual([
      { itemId: helmet, phase: 'loop', elapsedMs: 0 },
    ]);
    s.tick(4600);
    expect(s.world.frame().utilityEffects).toEqual([
      { itemId: helmet, phase: 'end', elapsedMs: 0 },
    ]);
    s.tick(400);
    expect(s.world.frame().utilityEffects).toEqual([]);
    s.controller.applyDamage(15);
    expect(s.controller.getView().health).toBe(85);
    expect(s.world.frame().utilityEffects).toEqual([]);
  });

  it('preserves successful repeat consumption and restarts on the renewed shield', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.tick(800);
    s.add('repeat');
    expect(s.use('repeat').ok).toBe(true);
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    expect(s.world.frame().utilityEffects).toEqual([
      { itemId: helmet, phase: 'start', elapsedMs: 0 },
    ]);
    s.tick(4900);
    expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('loop');
    s.tick(100);
    expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('end');
  });

  it('keeps partially absorbed shields and dissolves on exact depletion without health damage', async () => {
    const s = await setup();
    const damage = vi.fn();
    s.events.on('DamageTaken', damage);
    s.add();
    s.use();
    s.tick(800);
    s.controller.applyDamage(5);
    expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('loop');
    s.controller.applyDamage(10);
    expect(s.controller.getView().health).toBe(100);
    expect(damage).not.toHaveBeenCalled();
    expect(s.world.frame().utilityEffects?.[0]).toEqual({
      itemId: helmet,
      phase: 'end',
      elapsedMs: 0,
    });
    s.tick(400);
    expect(s.world.frame().utilityEffects).toEqual([]);
  });

  it('dissolves immediately on a hit that also damages health', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.tick(100);
    s.controller.applyDamage(25);
    expect(s.controller.getView().health).toBe(90);
    expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('end');
  });

  it('hides on pause and resumes at the same frame with the actual shield lifetime', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.tick(800);
    s.add('paused');
    s.controller.pause();
    expect(s.use('paused').ok).toBe(false);
    expect(s.inventory.getCarriedItems().some((i) => i.instanceId === 'paused')).toBe(true);
    s.tick(10000);
    expect(s.world.frame().utilityEffects).toEqual([]);
    s.controller.resume();
    expect(s.world.frame().utilityEffects).toEqual([
      { itemId: helmet, phase: 'loop', elapsedMs: 400 },
    ]);
    s.controller.applyDamage(5);
    expect(s.controller.getView().health).toBe(100);
    s.tick(4200);
    expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('end');
  });

  it.each([true, false])(
    'switches the shared shield visual in either order (helmet first: %s)',
    async (helmetFirst) => {
      const s = await setup();
      const first = helmetFirst ? helmet : 'thick-down-jacket';
      const second = helmetFirst ? 'thick-down-jacket' : helmet;
      s.add('a', first);
      s.use('a', first);
      s.tick(800);
      s.add('b', second);
      s.use('b', second);
      s.tick(500);
      expect(s.world.frame().utilityEffects).toEqual([
        { itemId: second, phase: 'loop', elapsedMs: 100 },
      ]);
      s.controller.applyDamage(30);
      expect(s.controller.getView().health).toBe(100);
      expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('end');
    },
  );

  it('ignores old raid events and clears after death, next raid and disposal', async () => {
    const s = await setup();
    s.events.emit('ItemConsumed', { raidId: 'old', itemId: helmet, instanceId: 'old' });
    expect(s.world.frame().utilityEffects).toEqual([]);
    s.add();
    s.use();
    s.tick(800);
    s.events.emit('ShieldAbsorbed', { raidId: 'old', amount: 15, remaining: 0 });
    expect(s.world.frame().utilityEffects?.[0]?.phase).toBe('loop');
    s.controller.applyDamage(999);
    expect(s.world.frame().utilityEffects).toEqual([]);
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.tick();
    expect(s.world.frame().utilityEffects).toEqual([]);
    s.add('new');
    s.use('new');
    s.world.dispose();
    s.events.emit('ItemConsumed', {
      raidId: s.controller.getView().raidId!,
      itemId: helmet,
      instanceId: 'late',
    });
    expect(s.world.frame().utilityEffects).toEqual([]);
  });
});

describe('helmet shield billboard', () => {
  function fixture() {
    const scene = new Scene(),
      texture = new Texture();
    return { scene, texture, view: new HelmetShieldEffectView(scene, texture) };
  }
  const position = { x: 320, y: 640 };
  it('plays row-major appearance, only loops frames 4–11, and fades frames 12–15 once', () => {
    const { view, texture } = fixture();
    const camera = new PerspectiveCamera();
    for (const phase of ['start', 'loop', 'end'] as const) {
      const count = phase === 'loop' ? 24 : 4;
      for (let i = 0; i < count; i++) {
        view.update({ itemId: helmet, phase, elapsedMs: i * 100 }, position, camera);
        const frame =
          (phase === 'start' ? 0 : phase === 'loop' ? 4 : 12) + (phase === 'loop' ? i % 8 : i);
        expect(texture.offset.toArray()).toEqual([
          (frame % 4) / 4,
          0.75 - Math.floor(frame / 4) / 4,
        ]);
        expect(view.sprite.visible).toBe(true);
      }
    }
    expect(view.sprite.material.opacity).toBeCloseTo(0.625);
    view.update({ itemId: helmet, phase: 'end', elapsedMs: 400 }, position, camera);
    expect(view.sprite.visible).toBe(false);
  });

  it.each([new PerspectiveCamera(), new OrthographicCamera(-5, 5, 5, -5)])(
    'follows position and the current camera with depth occlusion',
    (camera) => {
      const { view, scene } = fixture();
      const state = { itemId: helmet, phase: 'loop' as const, elapsedMs: 400 };
      camera.position.set(5, 8, 10);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      view.update(state, position, camera);
      const original = view.sprite.position.clone();
      view.update(state, { x: 352, y: 704 }, camera);
      expect(view.sprite.position.clone().sub(original).toArray()).toEqual([1, 0, 2]);
      camera.position.set(-10, 5, -8);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      view.update(state, position, camera);
      const expected = new Vector3(10, 0.03, 20)
        .addScaledVector(
          new Vector3().setFromMatrixColumn(camera.matrixWorld, 1),
          HELMET_SHIELD_EFFECT.bodyOffset,
        )
        .addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 2), 0.025);
      expect(view.sprite.position.distanceTo(expected)).toBeLessThan(1e-8);
      expect(view.sprite.material.depthTest).toBe(true);
      expect(view.sprite.material.depthWrite).toBe(false);
      expect(view.sprite.material.toneMapped).toBe(false);
      expect(scene.children).toEqual([view.sprite]);
    },
  );

  it('hides absent or invalid state and never renders a helmet as a jacket', () => {
    const { view } = fixture();
    const camera = new PerspectiveCamera();
    for (const state of [
      undefined,
      { itemId: helmet, phase: 'loop' as const, elapsedMs: NaN },
      { itemId: helmet, phase: 'loop' as const, elapsedMs: -1 },
      { itemId: helmet, phase: 'loop' as const, elapsedMs: Infinity },
      { itemId: 'yellow-bike' as const, phase: 'loop' as const, elapsedMs: 100 },
    ]) {
      view.update(state, position, camera);
      expect(view.sprite.visible).toBe(false);
    }
    const others = new UtilityItemEffectsView(
      new Scene(),
      new Texture(),
      new Texture(),
      new Texture(),
      new Texture(),
    );
    others.update([{ itemId: helmet, phase: 'loop', elapsedMs: 100 }], position, false);
    expect(others.shield.visible || others.jacketBadge.visible).toBe(false);
  });
});
