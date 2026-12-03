import { describe, expect, it } from 'vitest';
import {
  decodeServerMessage,
  encodeClientMessage,
  isClientMessage,
  isServerMessage,
  NETWORK_PROTOCOL_VERSION,
} from '../../src/modules/network/network-protocol';

describe('online protocol boundary', () => {
  it('validates map selection and revision acknowledgements', () => {
    expect(isClientMessage({ type: 'select-map', mapId: 'east-campus' })).toBe(true);
    expect(isClientMessage({ type: 'select-map', mapId: 'teaching-sports' })).toBe(true);
    expect(isClientMessage({ type: 'create-room', mapId: 'teaching-sports' })).toBe(true);
    expect(isClientMessage({ type: 'hello', protocol: 3 })).toBe(false);
    expect(isClientMessage({ type: 'select-map', mapId: 'other' })).toBe(false);
    expect(isClientMessage({ type: 'map-loaded', mapId: 'east-campus', mapRevision: 2 })).toBe(
      true,
    );
    for (const mapRevision of [0, -1, 1.5, '2', null])
      expect(isClientMessage({ type: 'map-loaded', mapId: 'campus', mapRevision })).toBe(false);
    expect(isClientMessage({ type: 'create-room', mapId: 'unknown' })).toBe(false);
  });
  it('validates loot requests and rejects invalid chest snapshots and offers', () => {
    const search = {
      type: 'loot-search',
      roundId: 'round',
      requestId: 'request',
      chestId: 'chest',
      stage: 'hold',
    };
    expect(isClientMessage(search)).toBe(true);
    expect(isClientMessage({ ...search, stage: 'award' })).toBe(false);
    expect(isClientMessage({ ...search, requestId: '' })).toBe(false);
    expect(
      isClientMessage({
        type: 'loot-ack',
        roundId: 'round',
        requestId: 'request',
        accepted: false,
      }),
    ).toBe(true);
    const room = {
      type: 'room-state',
      mapId: 'campus',
      mapRevision: 1,
      roomId: '123456',
      tick: 1,
      hostId: 'host',
      maxPlayers: 2,
      started: true,
      roundId: 'round',
      players: [],
      chests: [
        {
          id: 'chest',
          zoneId: 'flag-lawn',
          itemId: 'school-badge',
          x: 100,
          y: 1500,
          claimedBy: null,
        },
      ],
    };
    expect(isServerMessage(room)).toBe(true);
    expect(isServerMessage({ ...room, chests: [...room.chests, ...room.chests] })).toBe(false);
    expect(isServerMessage({ ...room, chests: [{ ...room.chests[0], x: NaN }] })).toBe(false);
    expect(
      isServerMessage({
        type: 'loot-result',
        roundId: 'round',
        requestId: 'request',
        chestId: 'chest',
        status: 'offered',
      }),
    ).toBe(false);
  });
  it('validates capacity, admission settings and host transfer', () => {
    expect(isClientMessage({ type: 'room-settings', maxPlayers: 2, admissionOpen: false })).toBe(
      true,
    );
    for (const maxPlayers of [1, 11, 2.5, '2', null]) {
      expect(isClientMessage({ type: 'room-settings', maxPlayers, admissionOpen: true })).toBe(
        false,
      );
    }
    expect(isClientMessage({ type: 'transfer-host', playerId: 'p2' })).toBe(true);
    expect(isClientMessage({ type: 'transfer-host', playerId: '' })).toBe(false);
    const room = {
      type: 'room-state',
      mapId: 'campus',
      mapRevision: 1,
      roomId: '123456',
      tick: 1,
      hostId: 'p1',
      maxPlayers: 2,
      admissionOpen: false,
      started: false,
      roundId: null,
      players: [],
    };
    expect(isServerMessage(room)).toBe(true);
    expect(isServerMessage({ ...room, maxPlayers: 11 })).toBe(false);
    expect(isServerMessage({ ...room, admissionOpen: 'false' })).toBe(false);
  });
  it('accepts versioned hello and input messages', () => {
    const hello = {
      type: 'hello' as const,
      protocol: NETWORK_PROTOCOL_VERSION,
      sessionId: 'session-1',
      displayName: '玩家',
    };
    expect(isClientMessage(hello)).toBe(true);
    expect(JSON.parse(encodeClientMessage(hello))).toEqual(hello);
    expect(
      isClientMessage({
        type: 'player-input',
        sequence: 1,
        roundId: 'shared-round',
        movement: { x: 1, y: 0 },
        aim: 0,
        actions: ['attack'],
      }),
    ).toBe(true);
  });

  it('rejects malformed or unsupported messages', () => {
    expect(isClientMessage({ type: 'hello', protocol: 1, sessionId: 'x', displayName: 'x' })).toBe(
      false,
    );
    expect(
      isClientMessage({
        type: 'player-input',
        sequence: -1,
        movement: { x: 0, y: 0 },
        aim: 0,
        actions: [],
      }),
    ).toBe(false);
    expect(
      isServerMessage({
        type: 'room-state',
        mapId: 'campus',
        mapRevision: 1,
        roomId: '123456',
        tick: 1,
        hostId: 'p1',
        maxPlayers: 10,
        started: false,
        roundId: null,
        players: [],
      }),
    ).toBe(true);
    expect(() => decodeServerMessage('{bad')).toThrow('Malformed');
    expect(() => decodeServerMessage(JSON.stringify({ type: 'unknown' }))).toThrow('Invalid');
  });

  it('requires six digit room codes and explicit room creation', () => {
    expect(isClientMessage({ type: 'create-room' })).toBe(true);
    expect(isClientMessage({ type: 'join-room', roomId: '123456' })).toBe(true);
    for (const roomId of ['room-a', '12345', '1234567', '１２３４５６', ' 123456']) {
      expect(isClientMessage({ type: 'join-room', roomId })).toBe(false);
    }
    expect(isClientMessage({ type: 'set-ready', ready: true })).toBe(true);
    expect(isClientMessage({ type: 'set-ready', ready: 'true' })).toBe(false);
    expect(isClientMessage({ type: 'start-game' })).toBe(true);
  });

  it('validates room chat text and server-authored sender details', () => {
    expect(isClientMessage({ type: 'room-chat', text: '晚上好' })).toBe(true);
    expect(isClientMessage({ type: 'room-chat', text: '  ' })).toBe(false);
    expect(isClientMessage({ type: 'room-chat', text: 'x'.repeat(161) })).toBe(false);
    const message = {
      type: 'room-chat',
      roomId: '123456',
      playerId: 'player-1',
      displayName: '小明',
      text: '晚上好',
    };
    expect(isServerMessage(message)).toBe(true);
    expect(decodeServerMessage(JSON.stringify(message))).toEqual(message);
    expect(isServerMessage({ ...message, roomId: 'room-a' })).toBe(false);
  });
});
