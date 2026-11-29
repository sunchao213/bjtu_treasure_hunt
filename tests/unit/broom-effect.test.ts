import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { BroomEffectView } from '../../src/campus-3d/broom-effect-view';
import { BROOM_EFFECT } from '../../src/config/weapon-effects';
import { COMBAT_RULES } from '../../src/config/combat-config';
import { ITEM_DEFINITIONS, RAID_RULES } from '../../src/config/game-config';
import * as maps from '../../src/config/play-map';
import { FormalWorld } from '../../src/modules/world/formal-world';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import type { Enemy } from '../../src/modules/world/night-systems';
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
  const add = (itemId = 'long-broom') => {
    inventory.addLoot({
      instanceId: itemId,
      itemId,
      origin: { kind: 'raid-loot', obtainedInRaidId: controller.getView().raidId! },
    });
    world.syncHotbar();
    world.assignQuickSlot(0, itemId);
    world.selectQuickSlot(0);
  };
  const target = (id: string, x = 440, y = 400, health = 70) => {
    const enemy: Enemy = {
      id,
      kind: 'patrol',
      species: 'duck',
      position: { x, y },
      home: { x, y },
      route: [{ x, y }],
      waypoint: 0,
      health,
      state: 'patrol',
      timer: 0,
      cooldown: 0,
      hugProgress: 0,
      calmHitCount: 0,
      mutated: false,
      wanders: false,
    };
    world.combat.enemies.push(enemy);
    return enemy;
  };
  return {
    world,
    controller,
    add,
    target,
    advance: (ms: number) => {
      now += ms;
    },
    close: () => {
      world.dispose();
      controller.dispose();
    },
  };
}

describe('broom accepted attack presentation', () => {
  it('locks the accepted swing, does not restart on cooldown and expires once', async () => {
    const s = await setup();
    s.add();
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.world.tick(0, { ...idle, attack: true });
    expect(s.world.frame().broomEffect).toEqual({
      elapsedMs: 0,
      origin: { x: 400, y: 400 },
      aim: 0,
    });
    expect(s.world.frame().rulerEffect).toBeUndefined();
    s.advance(120);
    s.world.position = { x: 410, y: 410 };
    s.world.tick(0, { ...idle, aim: Math.PI, attack: true });
    expect(s.world.frame().broomEffect).toEqual({
      elapsedMs: 120,
      origin: { x: 400, y: 400 },
      aim: 0,
    });
    s.advance(BROOM_EFFECT.durationMs - 120);
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.world.combat.tick(650);
    s.world.tick(0, { ...idle, attack: true });
    expect(s.world.frame().broomEffect?.elapsedMs).toBe(0);
    s.close();
  });

  it('uses the actual broom damage/range and adds dust even when the swing misses', async () => {
    const s = await setup();
    s.add();
    const target = s.target('near', 470),
      far = s.target('far', 650),
      behind = s.target('behind', 350);
    s.world.tick(0, { ...idle, attack: true });
    expect(target.health).toBe(70 - COMBAT_RULES.player.attack.weapons.longBroom.damage);
    expect(far.health).toBe(70);
    expect(behind.health).toBe(70);
    expect(s.world.frame().broomEffect).toBeDefined();
    s.advance(700);
    s.world.combat.tick(650);
    s.world.combat.enemies = [];
    s.world.tick(COMBAT_RULES.feedback.playerAttackHitStopMs, idle);
    s.world.tick(0, { ...idle, attack: true });
    expect(s.world.frame().broomEffect?.elapsedMs).toBe(0);
    s.close();
  });

  it('does not change wall blocking while still displaying the harmless sweep', async () => {
    const s = await setup([{ x: 420, y: 380, width: 5, height: 40 }]);
    s.add();
    const target = s.target('wall');
    s.world.tick(0, { ...idle, attack: true });
    expect(target.health).toBe(70);
    expect(s.world.frame().broomEffect).toBeDefined();
    s.close();
  });

  it('ignores bare hands, other weapons and paused attack attempts', async () => {
    const s = await setup();
    s.world.tick(0, { ...idle, attack: true });
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.add('folding-ruler');
    s.world.tick(0, { ...idle, attack: true });
    expect(s.world.frame().broomEffect).toBeUndefined();
    expect(s.world.frame().rulerEffect).toBeDefined();
    s.add();
    s.controller.pause();
    s.world.tick(700, { ...idle, attack: true });
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.close();
  });

  it('hides on pause, health zero and settlement, and clears on a new raid and disposal', async () => {
    const s = await setup();
    s.add();
    s.world.tick(0, { ...idle, attack: true });
    const getView = s.controller.getView.bind(s.controller);
    const mock = vi
      .spyOn(s.controller, 'getView')
      .mockImplementation(() => ({ ...getView(), health: 0 }));
    expect(s.world.frame().broomEffect).toBeUndefined();
    mock.mockRestore();
    s.controller.pause();
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.advance(400);
    s.controller.resume();
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.world.combat.tick(650);
    s.world.tick(0, { ...idle, attack: true });
    expect(s.world.frame().broomEffect).toBeDefined();
    s.controller.abandon();
    expect(s.world.frame().broomEffect).toBeUndefined();
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.world.tick(0, idle);
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.add();
    s.world.tick(0, { ...idle, attack: true });
    s.world.dispose();
    expect(s.world.frame().broomEffect).toBeUndefined();
    s.controller.dispose();
  });
});

function cameraAt(x = 0, z = 6) {
  const camera = new PerspectiveCamera();
  camera.position.set(x, 4, z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

describe('broom sweep and ground dust', () => {
  const state = { elapsedMs: 0, origin: { x: 320, y: 640 }, aim: 0 };
  it('plays all eight frames, delays dust and lets it outlive the sweep without looping', () => {
    const view = new BroomEffectView(new Scene(), new Texture());
    const camera = cameraAt();
    view.update(state, camera);
    expect(view.sweep.visible).toBe(true);
    expect(view.dust.some((p) => p.visible)).toBe(false);
    for (let i = 0; i < 8; i++) {
      view.update({ ...state, elapsedMs: ((i + 0.5) * BROOM_EFFECT.sweepMs) / 8 }, camera);
      expect(view.sweep.material.map!.offset.toArray()).toEqual([
        (i % 4) / 4,
        0.5 - Math.floor(i / 4) / 2,
      ]);
    }
    view.update({ ...state, elapsedMs: 250 }, camera);
    expect(view.sweep.visible).toBe(false);
    expect(view.dust.every((p) => p.visible)).toBe(true);
    view.update({ ...state, elapsedMs: BROOM_EFFECT.durationMs }, camera);
    expect(view.sweep.visible || view.dust.some((p) => p.visible)).toBe(false);
    view.update({ ...state, elapsedMs: -1 }, camera);
    expect(view.sweep.visible).toBe(false);
    view.update(state, camera);
    view.update(undefined, camera);
    expect(view.sweep.visible || view.dust.some((p) => p.visible)).toBe(false);
  });

  it('uses the locked ground origin and projects four directions through rotating cameras', () => {
    const view = new BroomEffectView(new Scene(), new Texture());
    for (const camera of [cameraAt(), cameraAt(6, 0), cameraAt(-6, 0)])
      for (const aim of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        view.update({ ...state, aim, elapsedMs: 100 }, camera);
        const expected = new Vector3(
          10 + (Math.cos(aim) * BROOM_EFFECT.reach) / 32,
          BROOM_EFFECT.height,
          20 + (Math.sin(aim) * BROOM_EFFECT.reach) / 32,
        );
        expect(view.sweep.position.distanceTo(expected)).toBeLessThan(0.0001);
        const direction = new Vector3(Math.cos(aim), 0, Math.sin(aim));
        const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
          up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        expect(view.sweep.material.rotation).toBeCloseTo(
          Math.atan2(direction.dot(up), direction.dot(right)) - Math.PI / 2,
        );
        expect(view.dust.every((p) => p.position.y < 0.4)).toBe(true);
      }
    expect(view.sweep.material.depthWrite).toBe(false);
    expect(view.sweep.material.depthTest).toBe(false);
    expect(view.dust.every((p) => p.material.depthTest && !p.material.depthWrite)).toBe(true);
  });

  it('reuses a bounded deterministic particle pool, spreads it and fades cleanly', () => {
    const scene = new Scene();
    const view = new BroomEffectView(scene, new Texture());
    const camera = cameraAt();
    const pool = [...view.dust];
    expect(pool).toHaveLength(BROOM_EFFECT.dustCount);
    view.update({ ...state, elapsedMs: 100 }, camera);
    const positions = pool.map((p) => p.position.toArray());
    const earlyOpacity = pool[0]!.material.opacity,
      earlySpan = pool.at(-1)!.position.z - pool[0]!.position.z;
    view.update({ ...state, elapsedMs: 300 }, camera);
    expect(pool[0]!.material.opacity).toBeLessThan(earlyOpacity);
    expect(pool.at(-1)!.position.z - pool[0]!.position.z).toBeGreaterThan(earlySpan);
    view.update(undefined, camera);
    view.update({ ...state, elapsedMs: 100 }, camera);
    expect(view.dust).toEqual(pool);
    expect(pool.map((p) => p.position.toArray())).toEqual(positions);
    expect(scene.children).toHaveLength(BROOM_EFFECT.dustCount + 1);
  });
});
