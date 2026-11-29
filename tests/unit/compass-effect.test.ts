import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene, Texture, PerspectiveCamera, OrthographicCamera, Vector3 } from 'three';
import { CompassEffectView } from '../../src/campus-3d/compass-effect-view';
import { FormalWorld } from '../../src/modules/world/formal-world';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { EventBus } from '../../src/shared/events/game-events';
import { ITEM_DEFINITIONS, RAID_RULES, UTILITY_EFFECTS } from '../../src/config/game-config';
import { activeMap } from '../../src/config/play-map';
import type { SavePort } from '../../src/shared/types/game';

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
afterEach(() => vi.unstubAllGlobals());
async function setup(chapter: string | null = 'siyuan-code') {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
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
    () => `compass-raid-${++raid}`,
    () => chapter,
  );
  await controller.start();
  const world = new FormalWorld(
    {
      controller,
      inventory,
      events,
      questChapter: () => chapter,
      notify: vi.fn(),
      onFrame: vi.fn(),
      sound: { play: vi.fn(), setLoop: vi.fn() } as unknown as ConstructorParameters<
        typeof FormalWorld
      >[0]['sound'],
    },
    () => now,
  );
  world.tick(0, idle);
  const add = (id = 'compass', itemId = 'star-compass') =>
    inventory.addLoot({
      instanceId: id,
      itemId,
      origin: { kind: 'raid-loot', obtainedInRaidId: controller.getView().raidId! },
    });
  const use = (id = 'compass') =>
    inventory.consumeUtility(id, () =>
      world.activateCompass(UTILITY_EFFECTS['star-compass']!.compassDurationMs!),
    );
  return {
    events,
    inventory,
    controller,
    world,
    add,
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

describe('starlight compass consumption and navigation state', () => {
  it('starts only after successful consumption, rejects repeat use without spending and expires at 30 seconds', async () => {
    const s = await setup();
    s.events.emit('ItemConsumed', { raidId: 'old', itemId: 'star-compass', instanceId: 'old' });
    expect(s.world.frame().compassEffect).toBeUndefined();
    s.add();
    s.add('second');
    expect(s.use().ok).toBe(true);
    const original = s.world.frame().compassEffect!;
    expect(original.remainingMs).toBe(30_000);
    const zone = activeMap().extraction;
    expect(original.extractionTarget).toEqual({
      x: zone.x + zone.width / 2,
      y: zone.y + zone.height / 2,
    });
    const target = s.world.storyMarkers().find((m) => m.status === 'active' && m.kind !== 'exit')!;
    expect(original.questTarget).toEqual({ x: target.x, y: target.y });
    s.advance(2500);
    expect(s.use('second').ok).toBe(false);
    expect(s.inventory.getCarriedItems().some((i) => i.instanceId === 'second')).toBe(true);
    expect(s.world.frame().compassEffect!.elapsedMs).toBe(2500);
    s.advance(27_499);
    expect(s.world.frame().compassEffect!.remainingMs).toBe(1);
    s.advance(1);
    expect(s.world.frame().compassEffect).toBeUndefined();
    expect(s.use('second').ok).toBe(true);
    expect(s.world.frame().compassEffect!.elapsedMs).toBe(0);
    s.close();
  });

  it('updates the evidence destination, follows dropped evidence and removes gold when all evidence is carried', async () => {
    const s = await setup();
    s.add();
    s.use();
    const first = s.world.frame().compassEffect!.questTarget;
    s.add('notebook', 'torn-notebook');
    const second = s.world.storyMarkers().find((m) => m.kind === 'stele')!;
    expect(s.world.frame().compassEffect!.questTarget).toEqual({ x: second.x, y: second.y });
    expect(s.world.frame().compassEffect!.questTarget).not.toEqual(first);
    s.world.drop('notebook');
    expect(s.world.frame().compassEffect!.questTarget).toEqual(s.world.position);
    // Simulate picking the same current-raid evidence back up.
    s.add('notebook', 'torn-notebook');
    s.add('feather', 'anomalous-feather');
    expect(s.world.frame().compassEffect!.questTarget).toBeNull();
    s.close();
  });

  it('does not treat brought-in evidence as current-raid completion', async () => {
    const s = await setup();
    s.add();
    s.use();
    const first = s.world.frame().compassEffect!.questTarget;
    s.inventory.addLoot({
      instanceId: 'brought',
      itemId: 'torn-notebook',
      origin: { kind: 'carry-in' },
    });
    expect(s.world.frame().compassEffect!.questTarget).toEqual(first);
    s.close();
  });

  it('clears disposal state and ignores late consumption events', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.advance(200);
    expect(s.world.frame().compassEffect).toBeDefined();
    s.world.dispose();
    s.events.emit('ItemConsumed', {
      raidId: s.controller.getView().raidId!,
      itemId: 'star-compass',
      instanceId: 'late',
    });
    expect(s.world.frame().compassEffect).toBeUndefined();
    s.controller.dispose();
  });

  it('keeps only extraction guidance in free exploration and rejects invalid duration', async () => {
    const s = await setup(null);
    for (const duration of [NaN, Infinity, 0, -1])
      expect(s.world.activateCompass(duration)).toBe(false);
    s.add();
    expect(s.use().ok).toBe(true);
    expect(s.world.frame().compassEffect!.questTarget).toBeNull();
    s.close();
  });

  it('hides during pause, death and settlement and clears both state and activation for the next raid', async () => {
    const s = await setup();
    s.add();
    s.use();
    s.advance(300);
    s.controller.pause();
    expect(s.world.frame().compassEffect).toBeUndefined();
    s.controller.resume();
    expect(s.world.frame().compassEffect!.elapsedMs).toBe(300);
    s.controller.applyDamage(1000);
    expect(s.world.frame().compassEffect).toBeUndefined();
    await vi.waitFor(() => expect(s.controller.getView().phase).toBe('failed'));
    s.controller.prepareNext();
    await s.controller.start();
    s.world.tick(0, idle);
    expect(s.world.frame().compassEffect).toBeUndefined();
    expect(s.world.activateCompass(30_000)).toBe(true);
    // Activation alone must not animate an item that has not been consumed.
    expect(s.world.frame().compassEffect).toBeUndefined();
    s.controller.abandon();
    expect(s.world.frame().compassEffect).toBeUndefined();
    s.close();
  });
});

describe('starlight compass sprite navigation', () => {
  const state = {
    elapsedMs: 500,
    remainingMs: 29_500,
    questTarget: { x: 320, y: 0 },
    extractionTarget: { x: 0, y: 320 },
  };
  const makeView = () =>
    new CompassEffectView(new Scene(), new Texture(), new Texture(), new Texture());
  const camera = () => {
    const c = new PerspectiveCamera();
    c.position.set(0, 4, 6);
    c.lookAt(0, 0, 0);
    c.updateMatrixWorld();
    return c;
  };

  it('plays all sixteen atlas frames once and leaves both navigation markers visible afterward', () => {
    const view = makeView();
    const c = camera();
    for (let frame = 0; frame < 16; frame++) {
      view.update({ ...state, elapsedMs: (frame + 0.5) * 75 }, { x: 0, y: 0 }, c);
      expect(view.activation.sprite.material.map!.offset.toArray()).toEqual([
        (frame % 4) / 4,
        0.75 - Math.floor(frame / 4) / 4,
      ]);
      expect(
        view.activation.sprite.position.y - view.activation.sprite.scale.y / 2,
      ).toBeGreaterThan(1.44);
    }
    view.update({ ...state, elapsedMs: 1200 }, { x: 0, y: 0 }, c);
    expect(view.activation.sprite.visible).toBe(false);
    expect(view.questMarker.visible && view.extractionMarker.visible).toBe(true);
    for (const invalid of [undefined, { ...state, remainingMs: 0 }, { ...state, elapsedMs: -1 }]) {
      view.update(invalid, { x: 0, y: 0 }, c);
      expect(
        view.activation.sprite.visible || view.questMarker.visible || view.extractionMarker.visible,
      ).toBe(false);
    }
  });

  it('projects both pointers correctly with rotated perspective and overview cameras, including targets behind the camera', () => {
    const view = makeView();
    for (const c of [new PerspectiveCamera(), new OrthographicCamera(-10, 10, 10, -10)]) {
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        c.position.set(Math.sin(yaw) * 6, 4, Math.cos(yaw) * 6);
        c.lookAt(0, 0, 0);
        c.updateMatrixWorld();
        const right = new Vector3().setFromMatrixColumn(c.matrixWorld, 0);
        const up = new Vector3().setFromMatrixColumn(c.matrixWorld, 1);
        for (const [x, z] of [
          [0, -100],
          [0, 100],
          [-100, 0],
          [100, 0],
        ]) {
          const position = { x: 40, y: 80 };
          const target = { x: position.x + x!, y: position.y + z! };
          view.update({ ...state, questTarget: target, extractionTarget: target }, position, c);
          const direction = new Vector3(x, 0, z);
          for (const marker of [view.questMarker, view.extractionMarker]) {
            expect(marker.material.rotation).toBeCloseTo(
              Math.atan2(-direction.dot(right), direction.dot(up)),
            );
            expect(marker.visible).toBe(true);
            expect(marker.material.depthTest || marker.material.depthWrite).toBe(false);
            expect(marker.material.map!.repeat.toArray()).toEqual([1, 1]);
          }
          expect(view.questMarker.position.distanceTo(view.extractionMarker.position)).toBeCloseTo(
            0.4,
          );
        }
      }
    }
  });

  it('shows only the relevant marker when no evidence remains or a destination is reached, and fades near expiry', () => {
    const view = makeView();
    const c = camera();
    view.update({ ...state, questTarget: null }, { x: 0, y: 0 }, c);
    expect(view.questMarker.visible).toBe(false);
    expect(view.extractionMarker.visible).toBe(true);
    view.update({ ...state, remainingMs: 30 }, { x: 320, y: 0 }, c);
    expect(view.questMarker.visible).toBe(false);
    expect(view.extractionMarker.material.opacity).toBeLessThan(0.1);
    view.update({ ...state, questTarget: null }, state.extractionTarget, c);
    expect(view.questMarker.visible || view.extractionMarker.visible).toBe(false);
  });
});
