import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { activatePlayMap, resetMapRotation } from '../../src/config/play-map';
import { FormalWorld, type WorldInput } from '../../src/modules/world/formal-world';
import { EventBus } from '../../src/shared/events/game-events';
import { PersistentSave } from '../../src/modules/save/persistent-save';
import { ReferenceInventory } from '../../src/modules/inventory/reference-inventory';
import { RaidController } from '../../src/modules/raid/raid-controller';
import { ITEM_DEFINITIONS, RAID_RULES } from '../../src/config/game-config';
import type { NetworkSession } from '../../src/modules/network/network-session';
import type { RoomState, ServerMessage } from '../../src/modules/network/network-protocol';
afterEach(() => {
  resetMapRotation();
  vi.unstubAllGlobals();
});
let mapId: 'east-campus' | 'teaching-sports' = 'east-campus';
async function setup() {
  activatePlayMap(mapId);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  let now = 100;
  const events = new EventBus();
  const storage = new Map<string, string>();
  const save = new PersistentSave({
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => {
      storage.set(k, v);
    },
  });
  const inventory = new ReferenceInventory(events, RAID_RULES.bagCapacity, ITEM_DEFINITIONS);
  const controller = new RaidController(
    inventory,
    save,
    events,
    RAID_RULES,
    ITEM_DEFINITIONS,
    () => now,
    () => 'east-round',
    () => null,
  );
  await controller.start();
  const chest = {
    id: 'shared-east',
    x: mapId === 'teaching-sports' ? 640 : 2100,
    y: mapId === 'teaching-sports' ? 4416 : 4330,
    zoneId: 'east-zone',
    itemId: 'school-badge',
    claimedBy: null,
    tier: 'normal' as const,
  };
  const state: RoomState = {
    type: 'room-state',
    roomId: '123456',
    tick: 1,
    hostId: 'self',
    mapId,
    mapRevision: 1,
    maxPlayers: 2,
    started: true,
    roundId: 'server-round',
    players: [],
    chests: [chest],
  };
  const listeners = new Set<(m: ServerMessage) => void>();
  const network = {
    getRoomState: () => state,
    getPlayerId: () => 'self',
    isInRoom: () => true,
    sendInput: vi.fn(),
    onStatus: () => () => {},
    onMessage: (fn: (m: ServerMessage) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    sendLootSearch: vi.fn<(...args: [string, string, string, string]) => boolean>(() => true),
    acknowledgeLoot: vi.fn(),
  };
  const world = new FormalWorld(
    {
      controller,
      inventory,
      events,
      network: network as unknown as NetworkSession,
      questChapter: () => 'soothe-monster',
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
  };
  tick();
  world.combat.enemies = [];
  vi.spyOn(world.combat, 'updateSpawns').mockReturnValue([]);
  world.position = { x: chest.x, y: chest.y + 35 };
  world.lighting.enabled = true;
  const offer = () => {
    const call = network.sendLootSearch.mock.calls
      .slice()
      .reverse()
      .find((c) => c[3] !== 'cancel') as unknown as [string, string, string, string];
    for (const fn of listeners)
      fn({
        type: 'loot-result',
        roundId: 'server-round',
        requestId: call[1],
        chestId: chest.id,
        status: 'offered',
        itemId: chest.itemId,
      });
  };
  return { world, inventory, controller, state, network, tick, offer };
}
describe.each(['east-campus', 'teaching-sports'] as const)('%s production room search', (id) => {
  beforeEach(() => {
    mapId = id;
  });
  it('uses room chest positions and waits for an authoritative offer before awarding an item', async () => {
    const s = await setup();
    s.tick({ interact: true });
    s.tick({ interact: true }, 2200);
    expect(s.world.searchPoints.map((p) => p.id)).toEqual(['shared-east']);
    expect(s.world.storyMarkers()).toEqual([]);
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    expect(s.network.sendLootSearch).toHaveBeenCalled();
    s.offer();
    expect(s.inventory.getCarriedItems()).toHaveLength(1);
    expect(s.world.search.isOpened('shared-east')).toBe(true);
    s.offer();
    expect(s.inventory.getCarriedItems()).toHaveLength(1);
    expect(s.network.acknowledgeLoot).toHaveBeenCalledTimes(1);
    s.world.dispose();
  });
  it('rejects a late offer after release or pause and never grants a locally completed search', async () => {
    const s = await setup();
    s.tick({ interact: true });
    s.tick();
    s.offer();
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    expect(s.network.acknowledgeLoot).toHaveBeenLastCalledWith(
      'server-round',
      expect.any(String),
      false,
    );
    s.tick({ interact: true });
    s.controller.pause();
    s.tick({ interact: true });
    s.offer();
    expect(s.inventory.getCarriedItems()).toHaveLength(0);
    s.world.dispose();
  });
});
