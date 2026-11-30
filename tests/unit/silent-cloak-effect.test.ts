import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { SilentCloakEffectView } from '../../src/campus-3d/silent-cloak-effect-view';
import { SILENT_CLOAK_EFFECT } from '../../src/config/item-effects';
import { ITEM_DEFINITIONS, RAID_RULES } from '../../src/config/game-config';
import * as maps from '../../src/config/play-map';
import { FormalWorld } from '../../src/modules/world/formal-world';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import type { Rect, SavePort } from '../../src/shared/types/game';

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
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup(walls: Rect[] = []) {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const map = maps.activeMap();
  vi.spyOn(maps, 'activeMap').mockReturnValue({ ...map, obstacles: walls });
  let now = 0;
  let raid = 0;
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
    () => `broom-${++raid}`,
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
  world.position = { x: 400, y: 400 };
  world.combat.enemies = [];
  vi.spyOn(world.combat, 'updateSpawns').mockReturnValue([]);
  const use = (id: string) => {
    inventory.addLoot({
      itemId: 'silent-cloak',
      instanceId: id,
      origin: { kind: 'raid-loot', obtainedInRaidId: controller.getView().raidId! },
    });
    return inventory.consumeUtility(id, () => world.activateSilentCloak(8_000, 0.5));
  };
  return {
    world,
    controller,
    inventory,
    events,
    use,
    advance: (ms: number) => {
      now += ms;
    },
    close: () => {
      world.dispose();
      controller.dispose();
    },
  };
}

describe('silent cloak presentation follows the local gameplay lifetime', () => {
  it('starts on accepted use and rejects repeat use without consumption or restart', async () => {
    const s = await setup();
    expect(s.world.frame().silentCloakEffect).toBeUndefined();
    expect(s.use('cloak-a').ok).toBe(true);
    expect(s.world.frame().silentCloakEffect).toEqual({ elapsedMs: 0, remainingMs: 8_000 });
    s.advance(850);
    expect(s.use('cloak-b').ok).toBe(false);
    expect(s.inventory.getCarriedItems().map((i) => i.instanceId)).toEqual(['cloak-b']);
    expect(s.world.frame().silentCloakEffect).toEqual({ elapsedMs: 850, remainingMs: 7_150 });
    s.close();
  });

  it('dissolves only after the eight-second gameplay timer and can be used again', async () => {
    const s = await setup();
    s.use('cloak-a');
    s.advance(8_000);
    expect(s.world.frame().silentCloakEffect?.remainingMs).toBe(0);
    s.advance(399);
    expect(s.world.frame().silentCloakEffect?.remainingMs).toBe(-399);
    s.advance(1);
    expect(s.world.frame().silentCloakEffect).toBeUndefined();
    expect(s.use('cloak-b').ok).toBe(true);
    expect(s.world.frame().silentCloakEffect?.elapsedMs).toBe(0);
    s.close();
  });

  it('rejects invalid activation without creating an animation', async () => {
    const s = await setup();
    for (const [duration, multiplier] of [
      [NaN, 0.5],
      [0, 0.5],
      [8_000, 0],
      [8_000, Infinity],
    ]) {
      expect(s.world.activateSilentCloak(duration!, multiplier!)).toBe(false);
      expect(s.world.frame().silentCloakEffect).toBeUndefined();
    }
    s.close();
  });

  it('hides during pause and clears on death or disposal', async () => {
    const s = await setup();
    s.use('cloak-a');
    s.controller.pause();
    expect(s.world.frame().silentCloakEffect).toBeUndefined();
    s.controller.resume();
    expect(s.world.frame().silentCloakEffect).toBeDefined();
    s.controller.applyDamage(999);
    expect(s.world.frame().silentCloakEffect).toBeUndefined();
    s.close();
    const next = await setup();
    next.use('cloak-a');
    next.world.dispose();
    expect(next.world.frame().silentCloakEffect).toBeUndefined();
    next.controller.dispose();
  });

  it('does not retain the old effect after abandonment and starting another raid', async () => {
    const s = await setup();
    s.use('cloak-a');
    s.controller.abandon();
    expect(s.world.frame().silentCloakEffect).toBeUndefined();
    await s.controller.start();
    s.world.tick(0, idle);
    expect(s.world.frame().silentCloakEffect).toBeUndefined();
    s.close();
  });
});

describe('silent cloak billboard', () => {
  const position = { x: 320, y: 640 };
  const camera = new PerspectiveCamera();
  camera.position.set(5, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  function fixture() {
    const scene = new Scene();
    const texture = new Texture();
    return { scene, texture, view: new SilentCloakEffectView(scene, texture) };
  }
  function frame(texture: Texture) {
    return Math.round(texture.offset.x * 4) + Math.round((0.75 - texture.offset.y) * 4) * 4;
  }

  it('uses the original row-major grid and never loops appearance or disappearance', () => {
    const { view, texture } = fixture();
    for (const [elapsed, expected] of [
      [100, 1],
      [300, 3],
      [400, 4],
      [1100, 11],
      [1200, 4],
      [7900, 7],
    ]) {
      view.update({ elapsedMs: elapsed!, remainingMs: 8_000 - elapsed! }, position, camera);
      expect(frame(texture)).toBe(expected);
    }
    for (let i = 0; i < 4; i++) {
      view.update({ elapsedMs: 8_000 + i * 100, remainingMs: -i * 100 }, position, camera);
      expect(frame(texture)).toBe(12 + i);
    }
    view.update({ elapsedMs: 8_400, remainingMs: -400 }, position, camera);
    expect(view.sprite.visible).toBe(false);
    expect(texture.repeat.toArray()).toEqual([0.25, 0.25]);
  });

  it('tracks the current player and camera using one reusable sprite', () => {
    const { view, scene } = fixture();
    const state = { elapsedMs: 900, remainingMs: 7_100 };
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
        SILENT_CLOAK_EFFECT.bodyOffset,
      )
      .addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 2), 0.025);
    expect(view.sprite.position.distanceTo(expected)).toBeLessThan(1e-8);
    expect(scene.children).toEqual([view.sprite]);
    expect(view.sprite.material.depthWrite).toBe(false);
    expect(view.sprite.material.depthTest).toBe(true);
    expect(view.sprite.material.toneMapped).toBe(false);
  });

  it('fades, hides missing or invalid state and allocates no additional sprites', () => {
    const { view, scene } = fixture();
    view.update({ elapsedMs: 8_200, remainingMs: -200 }, position, camera);
    expect(view.sprite.material.opacity).toBeCloseTo(0.45);
    for (const state of [
      undefined,
      { elapsedMs: -1, remainingMs: 8_001 },
      { elapsedMs: NaN, remainingMs: 7_000 },
      { elapsedMs: 500, remainingMs: Infinity },
    ]) {
      view.update(state, position, camera);
      expect(view.sprite.visible).toBe(false);
    }
    expect(scene.children).toHaveLength(1);
  });
});
