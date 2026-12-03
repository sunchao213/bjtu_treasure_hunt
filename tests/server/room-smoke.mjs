import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const geometry = JSON.parse(await readFile('src/config/formal-campus.json', 'utf8'));

const directory = await mkdtemp(join(tmpdir(), 'bjtu-room-test-'));
const listener = net.createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const port = listener.address().port;
await new Promise((done) => listener.close(done));
const base = `http://127.0.0.1:${port}`;
let logs = '';
const server = spawn(
  'dotnet',
  [
    resolve(process.env.ROOM_SMOKE_DLL ?? 'server/bin/Debug/net8.0/OnlineHost.dll'),
    '--contentRoot',
    resolve('server'),
    '--urls',
    base,
  ],
  {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, Auth__DataDirectory: directory, Logging__LogLevel__Default: 'Warning' },
  },
);
server.stdout.on('data', (chunk) => {
  logs += chunk;
});
server.stderr.on('data', (chunk) => {
  logs += chunk;
});
const peers = [];
async function waitFor(fn, description) {
  for (let attempt = 0; attempt < 250; attempt++) {
    if (await fn()) return;
    await delay(20);
  }
  throw Error(`Timeout: ${description}\n${logs}`);
}
async function connect(index, protocol = 4, completedStory = true) {
  const displayName = `注册昵称${index}`;
  const response = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Game-Request': '1', Origin: base },
    body: JSON.stringify({
      username: `room_player_${index}`,
      password: 'room-test-password',
      displayName,
    }),
  });
  assert.equal(response.status, 200);
  const account = (await response.json()).user;
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith('bjtu_session=') && !value.startsWith('bjtu_session=;'))
    .split(';')[0];
  const socket = await new Promise((done, reject) => {
    const request = http.request(`${base}/ws`, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        Cookie: cookie,
        Origin: base,
      },
    });
    request.on('upgrade', (_response, socket) => done(socket));
    request.on('response', (response) => reject(Error('WebSocket status ' + response.statusCode)));
    request.on('error', reject);
    request.end();
  });
  const peer = { socket, messages: [], id: '', accountId: account.id, displayName };
  peers.push(peer);
  socket.on('error', () => {});
  let buffer = Buffer.alloc(0);
  socket.on('data', (data) => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length >= 2) {
      let length = buffer[1] & 127,
        header = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        header = 4;
      }
      if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        header = 10;
      }
      if (buffer.length < header + length) return;
      const opcode = buffer[0] & 15,
        payload = buffer.subarray(header, header + length);
      buffer = buffer.subarray(header + length);
      if (opcode === 1) peer.messages.push(JSON.parse(payload.toString()));
    }
  });
  if (protocol !== 4) {
    const rejected = await request(peer, { type: 'hello', protocol }, (m) => m.type === 'error');
    assert.equal(
      rejected.code,
      'PROTOCOL_MISMATCH',
      'old map clients cannot join the new protocol',
    );
    return peer;
  }
  const welcome = await request(
    peer,
    { type: 'hello', protocol: 4, sessionId: 'ignored', displayName: '伪造昵称' },
    (m) => m.type === 'welcome',
  );
  peer.id = welcome.playerId;
  const cloudPost = (path, data) =>
    fetch(`${base}/api/save${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Game-Request': '1',
        Origin: base,
        Cookie: cookie,
      },
      body: JSON.stringify(data),
    });
  // Independent fixture accounts: no production save is modified.
  const opened = await (await cloudPost('/open', { clientId: randomUUID() })).json();
  const data = {
    schemaVersion: 4,
    warehouse: [],
    mailbox: [],
    currency: 0,
    codexIds: [],
    unlockedChapterIds: [],
    activeRaid: null,
    settledRaidIds: [],
    lastResult: null,
  };
  let revision = opened.revision;
  const completed = await cloudPost('', {
    leaseToken: opened.leaseToken,
    revision,
    data: {
      ...data,
      unlockedChapterIds: completedStory ? ['siyuan-code', 'siyuan-key', 'soothe-monster'] : [],
      ...(index === 0
        ? {
            ownedSkinIds: ['school-uniform', 'red-trailblazer'],
            equippedSkinId: 'red-trailblazer',
            activeRaidSkinId: null,
          }
        : {}),
    },
  });
  assert.equal(completed.status, 200);
  revision = (await completed.json()).revision;
  peer.setStory = async (ids) => {
    const response = await cloudPost('', {
      leaseToken: opened.leaseToken,
      revision,
      data: { ...data, unlockedChapterIds: ids },
    });
    assert.equal(response.status, 200);
    revision = (await response.json()).revision;
  };
  return peer;
}
function send(peer, message) {
  const payload = Buffer.from(JSON.stringify(message)),
    mask = randomBytes(4);
  const header =
    payload.length < 126
      ? Buffer.from([0x81, 0x80 | payload.length])
      : Buffer.from([0x81, 0xfe, payload.length >> 8, payload.length & 255]);
  const masked = Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]));
  peer.socket.write(Buffer.concat([header, mask, masked]));
}
async function requestRaw(
  peer,
  message,
  predicate = (m) => m.type === 'room-state' || m.type === 'error',
) {
  const offset = peer.messages.length;
  send(peer, message);
  let found;
  for (let attempt = 0; attempt < 250; attempt++) {
    found = peer.messages.slice(offset).find(predicate);
    if (found) return found;
    await delay(20);
  }
  throw Error(
    `Timeout: ${JSON.stringify(message)}; exit=${server.exitCode}; socketDestroyed=${peer.socket.destroyed}; readyState=${peer.socket.readyState}; logs=${logs}; received ${JSON.stringify(peer.messages.slice(offset))}`,
  );
}
async function request(peer, message, predicate) {
  const acknowledge = async (member) => {
    const state = lastState(member);
    if (state && !state.started && !state.players.find((p) => p.playerId === member.id)?.mapLoaded)
      await requestRaw(
        member,
        { type: 'map-loaded', mapId: state.mapId, mapRevision: state.mapRevision },
        (m) =>
          m.type === 'error' ||
          (m.type === 'room-state' && m.players.find((p) => p.playerId === member.id)?.mapLoaded),
      );
  };
  if (message.type === 'set-ready' && message.ready) await acknowledge(peer);
  if (message.type === 'start-game') {
    const room = lastState(peer);
    if (room)
      for (const member of peers.filter((p) => room.players.some((m) => m.playerId === p.id)))
        await acknowledge(member);
  }
  return requestRaw(peer, message, predicate);
}
// Concurrent broadcasts can arrive out of order; clients apply the highest tick.
const lastState = (peer) =>
  peer.messages
    .filter((m) => m.type === 'room-state')
    .reduce((latest, current) => (!latest || current.tick > latest.tick ? current : latest), null);
try {
  await waitFor(async () => {
    try {
      return (await fetch(`${base}/health`)).ok;
    } catch {
      return false;
    }
  }, 'server');
  for (let i = 0; i < 12; i++) await connect(i);
  const host = peers[0];
  const created = await request(host, { type: 'create-room' });
  assert.match(created.roomId, /^[1-9][0-9]{5}$/);
  assert.equal(created.hostId, host.id);
  assert.equal(created.players[0].skinId, 'red-trailblazer');
  assert.equal(created.maxPlayers, 10);
  assert.equal(
    created.players[0].displayName,
    host.displayName,
    'registered nickname overrides spoofed hello',
  );
  assert.equal(
    (await request(host, { type: 'start-game' })).code,
    'ROOM_NEEDS_PARTNER',
    'cooperative rooms cannot start with only one member',
  );
  const roomId = created.roomId;
  for (const bad of ['named-room', '12345', '1234567', '１２３４５６'])
    assert.equal(
      (await request(peers[1], { type: 'join-room', roomId: bad })).code,
      'INVALID_ROOM',
    );
  assert.equal(
    (await request(peers[1], { type: 'join-room', roomId: '000000' })).code,
    'ROOM_NOT_FOUND',
  );
  const limited = await request(host, {
    type: 'room-settings',
    maxPlayers: 2,
    admissionOpen: true,
  });
  assert.equal(limited.maxPlayers, 2);
  await request(peers[1], { type: 'join-room', roomId });
  const chat = await request(
    peers[1],
    { type: 'room-chat', text: '集合后出发。' },
    (message) => message.type === 'room-chat',
  );
  assert.equal(chat.roomId, roomId);
  assert.equal(chat.playerId, peers[1].id);
  assert.equal(chat.displayName, peers[1].displayName, 'chat sender name comes from the account');
  await waitFor(
    () =>
      host.messages.some((message) => message.type === 'room-chat' && message.text === chat.text),
    'chat delivered to room members',
  );
  assert.equal(
    peers[2].messages.some((message) => message.type === 'room-chat'),
    false,
  );
  assert.equal(
    (await request(peers[1], { type: 'room-chat', text: 'x'.repeat(161) })).code,
    'INVALID_MESSAGE',
  );
  assert.equal((await request(peers[2], { type: 'join-room', roomId })).code, 'ROOM_FULL');
  assert.equal(
    (await request(peers[1], { type: 'room-settings', maxPlayers: 10, admissionOpen: true })).code,
    'HOST_ONLY',
  );
  assert.equal(
    (await request(host, { type: 'room-settings', maxPlayers: 'bad', admissionOpen: true })).code,
    'INVALID_MESSAGE',
  );
  assert.equal(
    (await request(host, { type: 'room-settings', maxPlayers: 1, admissionOpen: true })).code,
    'INVALID_CAPACITY',
  );
  await request(peers[1], { type: 'set-ready', ready: true });
  const locked = await request(host, {
    type: 'room-settings',
    maxPlayers: 10,
    admissionOpen: false,
  });
  assert(
    locked.players.every((player) => !player.ready),
    'settings changes invalidate readiness',
  );
  assert.equal((await request(peers[2], { type: 'join-room', roomId })).code, 'ROOM_LOCKED');
  assert.equal(
    (await request(peers[1], { type: 'transfer-host', playerId: host.id })).code,
    'HOST_ONLY',
  );
  const transferred = await request(host, { type: 'transfer-host', playerId: peers[1].id });
  assert.equal(transferred.hostId, peers[1].id);
  assert(transferred.players.every((player) => !player.ready));
  await request(peers[1], { type: 'transfer-host', playerId: host.id });
  await request(host, { type: 'room-settings', maxPlayers: 10, admissionOpen: true });
  send(peers[1], { type: 'leave-room' });
  await waitFor(() => lastState(host).players.length === 1, 'settings test guest leaves');
  const attempts = await Promise.all(
    peers.slice(1).map((peer) => request(peer, { type: 'join-room', roomId })),
  );
  assert.equal(
    attempts.filter((m) => m.type === 'room-state').length,
    9,
    'exactly nine additional members admitted concurrently',
  );
  assert.equal(
    attempts.filter((m) => m.code === 'ROOM_FULL').length,
    2,
    'eleventh and twelfth players rejected',
  );
  await waitFor(() => lastState(host).players.length === 10, 'ten members');
  const members = peers.filter((peer) =>
    lastState(host).players.some((player) => player.playerId === peer.id),
  );
  const outsiders = peers.filter((peer) => !members.includes(peer));
  assert.equal((await request(members[1], { type: 'start-game' })).code, 'HOST_ONLY');
  assert.equal((await request(host, { type: 'start-game' })).code, 'NOT_ALL_READY');
  for (const peer of members.slice(1))
    await request(
      peer,
      { type: 'set-ready', ready: true },
      (m) => m.type === 'room-state' && m.players.find((p) => p.playerId === peer.id)?.ready,
    );
  await request(
    members[1],
    { type: 'set-ready', ready: false },
    (m) => m.type === 'room-state' && !m.players.find((p) => p.playerId === members[1].id)?.ready,
  );
  assert.equal(
    (await request(host, { type: 'start-game' })).code,
    'NOT_ALL_READY',
    'cancel ready closes start gate',
  );
  await request(
    members[1],
    { type: 'set-ready', ready: true },
    (m) => m.type === 'room-state' && m.players.find((p) => p.playerId === members[1].id)?.ready,
  );
  const started = await request(
    host,
    { type: 'start-game' },
    (m) => m.type === 'room-state' && m.started,
  );
  assert.equal(
    (await request(host, { type: 'room-settings', maxPlayers: 10, admissionOpen: false })).code,
    'ROOM_STARTED',
  );
  assert.equal(
    (await request(host, { type: 'transfer-host', playerId: members[1].id })).code,
    'ROOM_STARTED',
  );
  await waitFor(
    () => members.every((peer) => lastState(peer).roundId === started.roundId),
    'same round delivered to all members',
  );
  const spawns = new Map(started.players.map((player) => [player.playerId, player.position]));
  assert.equal(
    started.players.find((player) => player.playerId === host.id).skinId,
    'red-trailblazer',
  );
  assert.equal(
    started.players.find((player) => player.playerId === members[1].id).skinId,
    'school-uniform',
  );
  for (const { position: point } of started.players) {
    assert(point.x - geometry.playerRadius >= geometry.bounds.x);
    assert(point.y - geometry.playerRadius >= geometry.bounds.y);
    assert(point.x + geometry.playerRadius <= geometry.bounds.x + geometry.bounds.width);
    assert(point.y + geometry.playerRadius <= geometry.bounds.y + geometry.bounds.height);
    assert(
      !geometry.obstacles.some(
        (wall) =>
          point.x + geometry.playerRadius > wall.x &&
          point.x - geometry.playerRadius < wall.x + wall.width &&
          point.y + geometry.playerRadius > wall.y &&
          point.y - geometry.playerRadius < wall.y + wall.height,
      ),
      'every seat clears shared collision geometry',
    );
    for (const { position: other } of started.players) {
      if (other === point) continue;
      assert(
        Math.hypot(point.x - other.x, point.y - other.y) >= geometry.playerRadius * 2,
        'spawn bodies do not overlap',
      );
    }
  }
  assert.equal(
    new Set(started.players.map((player) => JSON.stringify(player.position))).size,
    10,
    'all ten members have separate spawn positions',
  );
  assert(
    started.players.every(
      (player) =>
        Math.hypot(player.position.x - geometry.spawn.x, player.position.y - geometry.spawn.y) <
        200,
    ),
    'everyone spawns at the shared south gate',
  );
  for (const peer of members) {
    const before = lastState(peer).players.find((player) => player.playerId === peer.id).position;
    await delay(45);
    const moved = await request(
      peer,
      {
        type: 'player-input',
        roundId: started.roundId,
        sequence: 1,
        movement: { x: 1, y: 0 },
        aim: -2.5,
        actions: [],
      },
      (message) =>
        message.type === 'room-state' &&
        message.players.find((player) => player.playerId === peer.id)?.position.x > before.x,
    );
    const own = moved.players.find((player) => player.playerId === peer.id);
    assert(
      own.position.x - before.x <= geometry.playerSpeed * 0.1 + 0.01,
      'server movement uses shared speed and capped timestep',
    );
    assert.equal(own.aim, -2.5, 'full aim angle survives synchronization');
    await waitFor(
      () =>
        members.every((member) =>
          lastState(member).players.some(
            (player) =>
              player.playerId === peer.id &&
              player.position.x === own.position.x &&
              player.position.y === own.position.y,
          ),
        ),
      'all ten clients see identical movement coordinates',
    );
  }
  const unchanged = lastState(host).players.find((player) => player.playerId === host.id).position;
  send(host, {
    type: 'player-input',
    roundId: 'old-round',
    sequence: 99,
    movement: { x: 1, y: 0 },
    aim: 0,
    actions: [],
  });
  send(host, {
    type: 'player-input',
    roundId: started.roundId,
    sequence: 1,
    movement: { x: 1, y: 0 },
    aim: 0,
    actions: [],
  });
  await delay(80);
  assert.deepEqual(
    lastState(host).players.find((player) => player.playerId === host.id).position,
    unchanged,
    'old-round and duplicate movement inputs are ignored',
  );
  assert.equal(started.chests.length, 16);
  assert.equal(new Set(started.chests.map((chest) => chest.id)).size, 16);
  for (const chest of started.chests) {
    assert.equal(chest.claimedBy, null);
    assert(
      !geometry.obstacles.some(
        (wall) =>
          chest.x + 35 > wall.x &&
          chest.x - 35 < wall.x + wall.width &&
          chest.y + 35 > wall.y &&
          chest.y - 35 < wall.y + wall.height,
      ),
      'server chest has collision clearance',
    );
    assert(
      started.chests.every(
        (other) => other.id === chest.id || Math.hypot(chest.x - other.x, chest.y - other.y) >= 120,
      ),
      'server chests remain separated',
    );
  }
  const chest = started.chests
    .filter((entry) => entry.zoneId === 'flag-lawn')
    .sort((a, b) => b.y - a.y)[0];
  const lootRequest = (peer, requestId, stage, chestId = chest.id, roundId = started.roundId) =>
    request(
      peer,
      { type: 'loot-search', roundId, requestId, chestId, stage },
      (m) => (m.type === 'loot-result' && m.requestId === requestId) || m.type === 'error',
    );
  assert.equal((await lootRequest(host, 'remote-pickup', 'hold')).reason, 'OUT_OF_RANGE');
  assert.equal(
    (await lootRequest(host, 'invalid-round', 'claim', chest.id, 'old-round')).code,
    'INVALID_ROUND',
  );
  for (const peer of [host, members[1]]) {
    let sequence = 2;
    for (const axis of ['x', 'y']) {
      const target = axis === 'x' ? chest.x : chest.y + 35;
      for (let step = 0; step < 100; step++) {
        const position = lastState(peer).players.find((p) => p.playerId === peer.id).position;
        if (Math.abs(position[axis] - target) < 12) break;
        await delay(40);
        await request(peer, {
          type: 'player-input',
          roundId: started.roundId,
          sequence: sequence++,
          movement: {
            x: axis === 'x' ? Math.sign(target - position.x) : 0,
            y: axis === 'y' ? Math.sign(target - position.y) : 0,
          },
          aim: -Math.PI / 2,
          actions: [],
        });
      }
    }
    const position = lastState(peer).players.find((p) => p.playerId === peer.id).position;
    assert(
      Math.hypot(position.x - chest.x, position.y - chest.y) < 60,
      'test walks through real server movement into chest range',
    );
  }
  send(host, {
    type: 'loot-search',
    roundId: started.roundId,
    requestId: 'cancelled-search',
    chestId: chest.id,
    stage: 'hold',
  });
  assert.equal((await lootRequest(host, 'cancelled-search', 'claim')).reason, 'SEARCH_INCOMPLETE');
  send(host, {
    type: 'loot-search',
    roundId: started.roundId,
    requestId: 'cancelled-search',
    chestId: chest.id,
    stage: 'cancel',
  });
  assert.equal((await lootRequest(host, 'cancelled-search', 'claim')).status, 'rejected');
  const competitors = [host, members[1]];
  const searchTogether = async (prefix) => {
    for (let tick = 0; tick < 22; tick++) {
      for (const peer of competitors)
        send(peer, {
          type: 'loot-search',
          roundId: started.roundId,
          requestId: `${prefix}-${peer.id}`,
          chestId: chest.id,
          stage: 'hold',
        });
      await delay(100);
    }
    return Promise.all(
      competitors.map((peer) => lootRequest(peer, `${prefix}-${peer.id}`, 'claim')),
    );
  };
  const offered = await searchTogether('full-bag');
  assert.equal(
    offered.filter((reply) => reply.status === 'offered').length,
    1,
    'simultaneous requests reserve the chest for exactly one player',
  );
  const declinedWinner = competitors[offered.findIndex((reply) => reply.status === 'offered')];
  await request(declinedWinner, {
    type: 'loot-ack',
    roundId: started.roundId,
    requestId: `full-bag-${declinedWinner.id}`,
    accepted: false,
  });
  assert.equal(
    lastState(host).chests.find((entry) => entry.id === chest.id).claimedBy,
    null,
    'full bag keeps the chest available',
  );
  const awarded = await searchTogether('pickup');
  assert.equal(awarded.filter((reply) => reply.status === 'offered').length, 1);
  const winner = competitors[awarded.findIndex((reply) => reply.status === 'offered')];
  await request(winner, {
    type: 'loot-ack',
    roundId: started.roundId,
    requestId: `pickup-${winner.id}`,
    accepted: true,
  });
  await waitFor(
    () =>
      members.every(
        (peer) =>
          lastState(peer).chests.find((entry) => entry.id === chest.id).claimedBy === winner.id,
      ),
    'all ten members see the claimed chest',
  );
  assert.equal(
    (await lootRequest(winner, `pickup-${winner.id}`, 'claim')).status,
    'rejected',
    'completed requests cannot award the chest twice',
  );
  await request(winner, {
    type: 'loot-ack',
    roundId: started.roundId,
    requestId: `pickup-${winner.id}`,
    accepted: false,
  });
  assert.equal(
    lastState(winner).chests.find((entry) => entry.id === chest.id).claimedBy,
    winner.id,
    'late negative acknowledgements cannot reopen an awarded chest',
  );

  const walkerId = started.players.find(
    (player) => player.position.x === geometry.spawn.x && player.position.y === geometry.spawn.y,
  ).playerId;
  const walker = members.find((peer) => peer.id === walkerId);
  const wall = geometry.obstacles
    .filter(
      (obstacle) =>
        geometry.spawn.x + geometry.playerRadius > obstacle.x &&
        geometry.spawn.x - geometry.playerRadius < obstacle.x + obstacle.width &&
        obstacle.y + obstacle.height < geometry.spawn.y,
    )
    .sort((a, b) => b.y + b.height - (a.y + a.height))[0];
  assert(wall, 'shared map has an obstacle north of the spawn');
  const travelMs = ((geometry.spawn.y - wall.y - wall.height) / geometry.playerSpeed) * 1000 + 800;
  for (let sequence = 2; sequence < Math.ceil(travelMs / 40) + 2; sequence++) {
    await delay(40);
    await request(walker, {
      type: 'player-input',
      roundId: started.roundId,
      sequence,
      movement: { x: 0, y: -1 },
      aim: -Math.PI / 2,
      actions: [],
    });
  }
  const stopped = lastState(walker).players.find(
    (player) => player.playerId === walker.id,
  ).position;
  assert(
    stopped.y >= wall.y + wall.height + geometry.playerRadius &&
      stopped.y < wall.y + wall.height + geometry.playerRadius + 40,
    'server blocks movement at the same campus wall as the client',
  );
  assert.equal((await request(host, { type: 'start-game' })).code, 'ROOM_STARTED');
  assert.equal((await request(outsiders[0], { type: 'join-room', roomId })).code, 'ROOM_STARTED');
  assert.equal(
    (await request(host, { type: 'finish-game', roundId: 'stale-round' })).code,
    'INVALID_ROUND',
  );
  for (const peer of members)
    await request(
      peer,
      { type: 'finish-game', roundId: started.roundId },
      (m) => m.type === 'room-state' && m.players.find((p) => p.playerId === peer.id)?.finished,
    );
  await waitFor(
    () => members.every((peer) => lastState(peer).started === false),
    'lobby restored after all players finish',
  );
  assert(lastState(host).players.every((player) => !player.ready));
  for (const peer of members.slice(1))
    await request(
      peer,
      { type: 'set-ready', ready: true },
      (message) =>
        message.type === 'room-state' &&
        message.players.find((player) => player.playerId === peer.id)?.ready,
    );
  const nextRound = await request(
    host,
    { type: 'start-game' },
    (message) => message.type === 'room-state' && message.started,
  );
  assert.notEqual(nextRound.roundId, started.roundId);
  assert(
    nextRound.chests.every((entry) => entry.claimedBy === null),
    'new round resets all chest claims',
  );
  assert.notDeepEqual(nextRound.chests, started.chests, 'new round generates a new server layout');
  for (const player of nextRound.players)
    assert.deepEqual(
      player.position,
      spawns.get(player.playerId),
      'next round resets every player to the shared spawn grid',
    );
  for (const peer of members)
    await request(
      peer,
      { type: 'finish-game', roundId: nextRound.roundId },
      (message) =>
        message.type === 'room-state' &&
        message.players.find((player) => player.playerId === peer.id)?.finished,
    );
  const originalHost = lastState(host).hostId;
  const nextHost = lastState(host).players.find((p) => p.playerId !== originalHost).playerId;
  send(host, { type: 'leave-room' });
  await waitFor(() => lastState(members[1]).hostId === nextHost, 'host transfers to next member');
  assert.equal(lastState(members[1]).players.find((p) => p.playerId === nextHost).ready, false);
  const secondRoom = await request(outsiders[0], { type: 'create-room' });
  assert.match(secondRoom.roomId, /^[1-9][0-9]{5}$/);
  assert.notEqual(secondRoom.roomId, roomId, 'live room numbers cannot collide');
  assert.equal(secondRoom.players.length, 1, 'separate room membership');
  for (const peer of members.slice(1)) send(peer, { type: 'leave-room' });
  await delay(100);
  assert.equal((await request(host, { type: 'join-room', roomId })).code, 'ROOM_NOT_FOUND');
  await connect('legacy', 2);
  await connect('legacy3', 3);
  for (const mapId of ['east-campus', 'teaching-sports']) {
    const eastHost = await connect((mapId === 'east-campus' ? 'ec' : 'ts') + '_host');
    const eastGuest = await connect((mapId === 'east-campus' ? 'ec' : 'ts') + '_guest');
    const lockedGuest = await connect(
      (mapId === 'east-campus' ? 'ec' : 'ts') + '_locked',
      4,
      false,
    );
    assert.equal(
      (await requestRaw(lockedGuest, { type: 'create-room', mapId: mapId })).code,
      'MAP_LOCKED',
    );
    const eastLobby = await requestRaw(eastHost, { type: 'create-room', mapId: 'campus' });
    await requestRaw(lockedGuest, { type: 'join-room', roomId: eastLobby.roomId });
    assert.equal(
      (await requestRaw(eastHost, { type: 'select-map', mapId: mapId })).code,
      'MAP_LOCKED',
    );
    send(lockedGuest, { type: 'leave-room' });
    await waitFor(() => lastState(eastHost).players.length === 1, 'locked member leaves');
    const selected = await requestRaw(eastHost, { type: 'select-map', mapId: mapId });
    assert.equal(selected.mapId, mapId);
    assert.equal(selected.mapRevision, 2);
    assert.equal(
      (await requestRaw(lockedGuest, { type: 'join-room', roomId: eastLobby.roomId })).code,
      'MAP_LOCKED',
    );
    await requestRaw(eastGuest, { type: 'join-room', roomId: eastLobby.roomId });
    assert.equal(
      (await requestRaw(eastGuest, { type: 'select-map', mapId: 'campus' })).code,
      'HOST_ONLY',
    );
    assert.equal(
      (await requestRaw(eastGuest, { type: 'map-loaded', mapId: mapId, mapRevision: 1 })).code,
      'STALE_MAP',
    );
    assert.equal(
      (await requestRaw(eastGuest, { type: 'set-ready', ready: true })).code,
      'MAP_LOADING',
    );
    assert.equal((await requestRaw(eastHost, { type: 'start-game' })).code, 'MAP_LOADING');
    const eastStart = await request(eastHost, { type: 'start-game' });
    assert.equal(eastStart.code, 'NOT_ALL_READY');
    await request(eastGuest, { type: 'set-ready', ready: true });
    await eastGuest.setStory([]);
    assert.equal(
      (await requestRaw(eastHost, { type: 'start-game' })).code,
      'MAP_LOCKED',
      'server rechecks progress after readiness',
    );
    assert.equal(
      (await requestRaw(eastGuest, { type: 'set-ready', ready: true })).code,
      'MAP_LOCKED',
    );
    await eastGuest.setStory(['siyuan-code', 'siyuan-key', 'soothe-monster']);
    const eastRound = await request(
      eastHost,
      { type: 'start-game' },
      (m) => m.type === 'room-state' && m.started,
    );
    assert.equal(eastRound.mapId, mapId);
    const teaching = mapId === 'teaching-sports';
    assert.equal(eastRound.chests.length, teaching ? 14 : 11);
    assert.equal(new Set(eastRound.chests.map((c) => c.id)).size, eastRound.chests.length);
    assert.equal(eastRound.chests.filter((c) => c.tier === 'normal').length, 6);
    assert.equal(eastRound.chests.filter((c) => c.tier === 'advanced').length, teaching ? 3 : 1);
    assert.equal(
      eastRound.chests.filter((c) => c.tier === 'intermediate').length,
      teaching ? 5 : 4,
    );
    const eastGeometry = JSON.parse(await readFile(`src/config/formal-${mapId}.json`, 'utf8'));
    assert.deepEqual(eastRound.players[0].position, eastGeometry.spawnPositions[0]);
    assert.equal(lastState(outsiders[0]).mapId, 'campus', 'another room keeps its own geometry');
    assert.equal(
      (await requestRaw(eastHost, { type: 'select-map', mapId: 'campus' })).code,
      'ROOM_STARTED',
    );
    for (const peer of [eastHost, eastGuest])
      await requestRaw(
        peer,
        { type: 'finish-game', roundId: eastRound.roundId },
        (m) => m.type === 'room-state' && m.players.find((p) => p.playerId === peer.id)?.finished,
      );
    const southAgain = await requestRaw(eastHost, { type: 'select-map', mapId: 'campus' });
    assert.equal(southAgain.mapRevision, 3);
    assert(southAgain.players.every((p) => !p.mapLoaded && !p.ready));
    assert.equal(
      (await requestRaw(eastGuest, { type: 'map-loaded', mapId: mapId, mapRevision: 2 })).code,
      'STALE_MAP',
    );
    console.log(
      'Free exploration rooms passed: cloud unlock, all-member eligibility, host-only map selection, load barrier, stale acknowledgements, formal chest tiers and per-room geometry.',
    );
  }
  console.log(
    'Room smoke passed: random six-digit codes, concurrent ten-player capacity, registered nicknames, host-only start, ready/cancel, synchronized rounds, next round, host transfer, room isolation and empty-room cleanup.',
  );
} finally {
  for (const peer of peers) peer.socket.destroy();
  if (server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  assert(directory.startsWith(join(tmpdir(), 'bjtu-room-test-')));
  await rm(directory, { recursive: true, force: true });
}
