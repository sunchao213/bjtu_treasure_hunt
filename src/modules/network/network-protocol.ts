import { isPlayMapId, type PlayMapId } from '../../config/map-access';
export const NETWORK_PROTOCOL_VERSION = 4 as const;
export const ROOM_CAPACITY = 10;
export const ROOM_CHAT_LIMIT = 160;
export const isRoomCode = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9]{6}$/.test(value);

export interface NetworkPoint {
  readonly x: number;
  readonly y: number;
}

export interface RoomCameraSnapshot {
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly overview: boolean;
  readonly flashlight: boolean;
}

export interface PlayerSnapshot {
  readonly playerId: string;
  readonly displayName: string;
  readonly skinId?: string;
  readonly position: NetworkPoint;
  readonly aim: number;
  readonly health: number;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly mapLoaded?: boolean;
  readonly finished: boolean;
  readonly dead?: boolean;
  readonly camera?: RoomCameraSnapshot | null;
}

export interface RelicChestSnapshot extends NetworkPoint {
  readonly ownerId: string;
  readonly slots: readonly Pick<RoomChestSnapshot, 'id' | 'itemId' | 'claimedBy'>[];
}

export interface RoomChestSnapshot extends NetworkPoint {
  readonly id: string;
  readonly zoneId: string;
  readonly itemId: string;
  readonly claimedBy: string | null;
  readonly tier?: 'normal' | 'intermediate' | 'advanced';
}

export type ClientMessage =
  | {
      readonly type: 'hello';
      readonly protocol: typeof NETWORK_PROTOCOL_VERSION;
      readonly sessionId: string;
      readonly displayName: string;
    }
  | { readonly type: 'join-room'; readonly roomId: string }
  | { readonly type: 'create-room'; readonly mapId?: PlayMapId }
  | { readonly type: 'select-map'; readonly mapId: PlayMapId }
  | { readonly type: 'map-loaded'; readonly mapId: PlayMapId; readonly mapRevision: number }
  | { readonly type: 'set-ready'; readonly ready: boolean }
  | { readonly type: 'room-settings'; readonly maxPlayers: number; readonly admissionOpen: boolean }
  | { readonly type: 'transfer-host'; readonly playerId: string }
  | { readonly type: 'start-game' }
  | { readonly type: 'finish-game'; readonly roundId: string }
  | { readonly type: 'player-death'; readonly roundId: string; readonly items: readonly string[] }
  | { readonly type: 'leave-room' }
  | { readonly type: 'room-chat'; readonly text: string }
  | {
      readonly type: 'loot-search';
      readonly roundId: string;
      readonly requestId: string;
      readonly chestId: string;
      readonly stage: 'hold' | 'claim' | 'cancel' | 'take';
    }
  | {
      readonly type: 'loot-ack';
      readonly roundId: string;
      readonly requestId: string;
      readonly accepted: boolean;
    }
  | {
      readonly type: 'player-input';
      readonly sequence: number;
      readonly roundId: string;
      readonly movement: NetworkPoint;
      readonly aim: number;
      readonly actions: readonly ('interact' | 'attack' | 'hug')[];
      readonly camera?: RoomCameraSnapshot;
    }
  | { readonly type: 'ping'; readonly sentAt: number };

export type ServerMessage =
  | {
      readonly type: 'welcome';
      readonly protocol: typeof NETWORK_PROTOCOL_VERSION;
      readonly playerId: string;
      readonly serverTime: number;
    }
  | {
      readonly type: 'room-state';
      readonly mapId: PlayMapId;
      readonly mapRevision: number;
      readonly roomId: string;
      readonly tick: number;
      readonly hostId: string;
      readonly maxPlayers: number;
      readonly admissionOpen?: boolean;
      readonly started: boolean;
      readonly roundId: string | null;
      readonly players: readonly PlayerSnapshot[];
      readonly chests?: readonly RoomChestSnapshot[];
      readonly relics?: readonly RelicChestSnapshot[];
    }
  | {
      readonly type: 'loot-result';
      readonly roundId: string;
      readonly requestId: string;
      readonly chestId: string;
      readonly status: 'offered' | 'rejected';
      readonly itemId?: string | null;
      readonly reason?: string | null;
    }
  | { readonly type: 'player-left'; readonly playerId: string }
  | {
      readonly type: 'room-chat';
      readonly roomId: string;
      readonly playerId: string;
      readonly displayName: string;
      readonly text: string;
    }
  | { readonly type: 'pong'; readonly sentAt: number; readonly serverTime: number }
  | { readonly type: 'error'; readonly code: string; readonly message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isPoint = (value: unknown): value is NetworkPoint =>
  isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isCamera = (value: unknown): value is RoomCameraSnapshot =>
  isRecord(value) &&
  Number.isFinite(value.distance) &&
  Number(value.distance) >= 5 &&
  Number(value.distance) <= 48 &&
  Number.isFinite(value.yaw) &&
  Math.abs(Number(value.yaw)) <= 3.142 &&
  Number.isFinite(value.pitch) &&
  Math.abs(Number(value.pitch)) <= 1.571 &&
  typeof value.overview === 'boolean' &&
  typeof value.flashlight === 'boolean';

export function isClientMessage(value: unknown): value is ClientMessage {
  if (!isRecord(value) || !nonEmpty(value.type)) return false;
  if (value.type === 'hello') {
    return (
      value.protocol === NETWORK_PROTOCOL_VERSION &&
      nonEmpty(value.sessionId) &&
      nonEmpty(value.displayName)
    );
  }
  if (value.type === 'join-room') return isRoomCode(value.roomId);
  if (value.type === 'start-game') return true;
  if (value.type === 'create-room') return value.mapId === undefined || isPlayMapId(value.mapId);
  if (value.type === 'select-map') return isPlayMapId(value.mapId);
  if (value.type === 'map-loaded')
    return (
      isPlayMapId(value.mapId) &&
      Number.isSafeInteger(value.mapRevision) &&
      Number(value.mapRevision) >= 1
    );
  if (value.type === 'set-ready') return typeof value.ready === 'boolean';
  if (value.type === 'room-settings')
    return (
      Number.isInteger(value.maxPlayers) &&
      Number(value.maxPlayers) >= 2 &&
      Number(value.maxPlayers) <= ROOM_CAPACITY &&
      typeof value.admissionOpen === 'boolean'
    );
  if (value.type === 'transfer-host') return nonEmpty(value.playerId);
  if (value.type === 'loot-search' || value.type === 'loot-ack') {
    return (
      nonEmpty(value.roundId) &&
      nonEmpty(value.requestId) &&
      value.requestId.length <= 64 &&
      (value.type === 'loot-ack'
        ? typeof value.accepted === 'boolean'
        : nonEmpty(value.chestId) &&
          value.chestId.length <= 64 &&
          ['hold', 'claim', 'cancel', 'take'].includes(String(value.stage)))
    );
  }
  if (value.type === 'finish-game') return nonEmpty(value.roundId);
  if (value.type === 'player-death')
    return (
      nonEmpty(value.roundId) &&
      Array.isArray(value.items) &&
      value.items.length <= 6 &&
      value.items.every(nonEmpty)
    );
  if (value.type === 'leave-room') return true;
  if (value.type === 'room-chat')
    return (
      typeof value.text === 'string' &&
      value.text.trim().length > 0 &&
      value.text.length <= ROOM_CHAT_LIMIT
    );
  if (value.type === 'ping') return Number.isFinite(value.sentAt);
  return (
    value.type === 'player-input' &&
    nonEmpty(value.roundId) &&
    typeof value.sequence === 'number' &&
    Number.isSafeInteger(value.sequence) &&
    value.sequence >= 0 &&
    isPoint(value.movement) &&
    (value.camera === undefined || isCamera(value.camera)) &&
    Number.isFinite(value.aim) &&
    Array.isArray(value.actions) &&
    value.actions.every(
      (action) => action === 'interact' || action === 'attack' || action === 'hug',
    )
  );
}

export function isServerMessage(value: unknown): value is ServerMessage {
  if (!isRecord(value) || !nonEmpty(value.type)) return false;
  if (value.type === 'welcome') {
    return (
      value.protocol === NETWORK_PROTOCOL_VERSION &&
      nonEmpty(value.playerId) &&
      Number.isFinite(value.serverTime)
    );
  }
  if (value.type === 'loot-result') {
    return (
      nonEmpty(value.roundId) &&
      nonEmpty(value.requestId) &&
      nonEmpty(value.chestId) &&
      (value.status === 'offered'
        ? nonEmpty(value.itemId)
        : value.status === 'rejected' && nonEmpty(value.reason))
    );
  }
  if (value.type === 'player-left') return nonEmpty(value.playerId);
  if (value.type === 'room-chat')
    return (
      isRoomCode(value.roomId) &&
      nonEmpty(value.playerId) &&
      nonEmpty(value.displayName) &&
      typeof value.text === 'string' &&
      value.text.trim().length > 0 &&
      value.text.length <= ROOM_CHAT_LIMIT
    );
  if (value.type === 'pong')
    return Number.isFinite(value.sentAt) && Number.isFinite(value.serverTime);
  if (value.type === 'error') return nonEmpty(value.code) && nonEmpty(value.message);
  return (
    value.type === 'room-state' &&
    isPlayMapId(value.mapId) &&
    Number.isSafeInteger(value.mapRevision) &&
    Number(value.mapRevision) >= 1 &&
    isRoomCode(value.roomId) &&
    Number.isSafeInteger(value.tick) &&
    nonEmpty(value.hostId) &&
    Number.isInteger(value.maxPlayers) &&
    Number(value.maxPlayers) >= 2 &&
    Number(value.maxPlayers) <= ROOM_CAPACITY &&
    (value.admissionOpen === undefined || typeof value.admissionOpen === 'boolean') &&
    typeof value.started === 'boolean' &&
    (value.started ? nonEmpty(value.roundId) : value.roundId === null) &&
    (value.relics === undefined ||
      (Array.isArray(value.relics) &&
        value.relics.length <= ROOM_CAPACITY &&
        value.relics.every(
          (relic) =>
            isPoint(relic) &&
            isRecord(relic) &&
            nonEmpty(relic.ownerId) &&
            Array.isArray(relic.slots) &&
            relic.slots.length <= 6 &&
            relic.slots.every(
              (slot) =>
                isRecord(slot) &&
                nonEmpty(slot.id) &&
                nonEmpty(slot.itemId) &&
                (slot.claimedBy === null || nonEmpty(slot.claimedBy)),
            ),
        ))) &&
    (value.chests === undefined ||
      (Array.isArray(value.chests) &&
        value.chests.length <= 128 &&
        new Set(value.chests.map((chest) => (isRecord(chest) ? chest.id : null))).size ===
          value.chests.length &&
        value.chests.every(
          (chest) =>
            isPoint(chest) &&
            isRecord(chest) &&
            nonEmpty(chest.id) &&
            nonEmpty(chest.zoneId) &&
            nonEmpty(chest.itemId) &&
            (chest.tier === undefined ||
              ['normal', 'intermediate', 'advanced'].includes(String(chest.tier))) &&
            (chest.claimedBy === null || nonEmpty(chest.claimedBy)),
        ))) &&
    Array.isArray(value.players) &&
    value.players.length <= Number(value.maxPlayers) &&
    value.players.every(
      (player) =>
        isRecord(player) &&
        nonEmpty(player.playerId) &&
        nonEmpty(player.displayName) &&
        (player.skinId === undefined || typeof player.skinId === 'string') &&
        isPoint(player.position) &&
        (player.camera === null || player.camera === undefined || isCamera(player.camera)) &&
        Number.isFinite(player.aim) &&
        Number.isFinite(player.health) &&
        typeof player.connected === 'boolean' &&
        typeof player.ready === 'boolean' &&
        (player.mapLoaded === undefined || typeof player.mapLoaded === 'boolean') &&
        (player.dead === undefined || typeof player.dead === 'boolean') &&
        typeof player.finished === 'boolean',
    )
  );
}

export type RoomState = Extract<ServerMessage, { type: 'room-state' }>;

export function encodeClientMessage(message: ClientMessage): string {
  if (!isClientMessage(message)) throw new Error('Invalid client network message');
  return JSON.stringify(message);
}

export function decodeServerMessage(raw: string): ServerMessage {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Malformed server network message');
  }
  if (!isServerMessage(value)) throw new Error('Invalid server network message');
  return value;
}
