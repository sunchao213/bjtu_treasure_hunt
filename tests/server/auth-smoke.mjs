import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, pbkdf2Sync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const project = resolve('server');
const externalBase = process.env.AUTH_SMOKE_URL;
const directory = externalBase
  ? resolve(process.env.AUTH_SMOKE_DATA_DIR ?? 'invalid')
  : await mkdtemp(join(tmpdir(), 'bjtu-auth-test-'));
assert(
  basename(directory).startsWith('bjtu-auth-test-'),
  'only a dedicated test account directory is allowed',
);
const listener = net.createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const port = listener.address().port;
await new Promise((done) => listener.close(done));
const base = externalBase ?? `http://127.0.0.1:${port}`;
assert(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'tests run on loopback only');
const origin = base;
let server;
let logs = '';
let socket;

async function start() {
  if (externalBase) {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    return;
  }
  server = spawn(
    'dotnet',
    [join(project, 'bin/Debug/net8.0/OnlineHost.dll'), '--contentRoot', project, '--urls', base],
    {
      windowsHide: true,
      env: {
        ...process.env,
        Auth__DataDirectory: directory,
        Logging__LogLevel__Default: 'Warning',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  server.stdout.on('data', (chunk) => {
    logs += chunk;
  });
  server.stderr.on('data', (chunk) => {
    logs += chunk;
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch {
      /* not listening yet */
    }
    await delay(100);
  }
  throw new Error(`Server did not start: ${logs}`);
}

async function stop() {
  if (!server || server.exitCode !== null) return;
  const exited = once(server, 'exit');
  server.kill();
  await exited;
}

const credentials = {
  username: 'explorer',
  password: 'test-password-123',
  displayName: 'Night Explorer',
};
const post = (path, body, cookie = '', headers = {}) =>
  fetch(`${base}/api/auth/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Request': '1',
      Origin: origin,
      Cookie: cookie,
      ...headers,
    },
    body: JSON.stringify(body),
  });
const me = (cookie = '') => fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
const socialPost = (path, body, cookie = '') =>
  fetch(`${base}/api/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Request': '1',
      Origin: origin,
      Cookie: cookie,
    },
    body: JSON.stringify(body),
  });
const cloudPost = (path, body, cookie = '') =>
  fetch(`${base}/api/save${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Request': '1',
      Origin: origin,
      Cookie: cookie,
    },
    body: JSON.stringify(body),
  });
const campaignMailList = (cookie = '') =>
  fetch(`${base}/api/campaign-mail`, { headers: { Cookie: cookie } });
const campaignMailClaim = (mailId, body, cookie = '') =>
  fetch(`${base}/api/campaign-mail/${encodeURIComponent(mailId)}/claim`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Request': '1',
      Origin: origin,
      Cookie: cookie,
    },
    body: JSON.stringify(body),
  });
const cookieFrom = (response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith('bjtu_session=') && !value.startsWith('bjtu_session=;'))
    ?.split(';')[0];

function upgrade(cookie = '', requestOrigin = origin) {
  return new Promise((done, reject) => {
    const request = http.request(`${base}/ws`, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        Cookie: cookie,
        Origin: requestOrigin,
      },
    });
    request.on('upgrade', (_response, connected) => done({ status: 101, socket: connected }));
    request.on('response', (response) => {
      response.resume();
      done({ status: response.statusCode });
    });
    request.on('error', reject);
    request.end();
  });
}

function send(message) {
  const payload = Buffer.from(JSON.stringify(message));
  const mask = randomBytes(4);
  const header =
    payload.length < 126
      ? Buffer.from([0x81, 0x80 | payload.length])
      : Buffer.from([0x81, 0xfe, payload.length >> 8, payload.length & 255]);
  const masked = Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]));
  socket.write(Buffer.concat([header, mask, masked]));
}

try {
  let legacyFixture;
  let legacyCookie = '';
  if (!externalBase) {
    const salt = randomBytes(16);
    legacyFixture = {
      Id: randomBytes(16).toString('hex'),
      Username: 'legacy_user',
      DisplayName: 'Legacy Explorer',
      Salt: salt.toString('base64'),
      PasswordHash: pbkdf2Sync('legacy-password-123', salt, 210_000, 32, 'sha256').toString(
        'base64',
      ),
    };
    await writeFile(join(directory, 'accounts.json'), JSON.stringify([legacyFixture]));
  } else {
    legacyFixture = JSON.parse(
      await readFile(join(directory, 'accounts.json'), 'utf8').catch(() => '[]'),
    ).find((user) => user.Username === 'legacy_user');
  }
  await start();
  if (legacyFixture) {
    const migrated = await post('login', {
      username: 'legacy_user',
      password: 'legacy-password-123',
    });
    assert.equal(migrated.status, 200, 'legacy account password still works after migration');
    legacyCookie = cookieFrom(migrated);
    assert.equal(
      (await migrated.json()).user.id,
      legacyFixture.Id,
      'migration preserves the account ID and browser save ownership',
    );
    assert.equal(
      JSON.parse(await readFile(join(directory, 'accounts.json'), 'utf8'))[0].Id,
      legacyFixture.Id,
      'legacy JSON backup is preserved',
    );
    if (!externalBase) {
      const inbox = await campaignMailList(legacyCookie);
      assert.equal(inbox.status, 200);
      const messages = await inbox.json();
      assert.equal(messages.length, 1, 'accounts present at deployment receive the campaign mail');
      assert.equal(messages[0].title, '思源探秘者资格确认');
      assert.equal(
        messages[0].body,
        '亲爱的探险者：\n\n欢迎来到《交大摸金录 · 思源密码》。\n从这一刻起，你已正式获得“思源探秘者”资格。校园里的建筑、碑刻、门牌与角落，都可能藏着未被发现的线索；而你要做的，是循着蛛丝马迹，解开属于交大的“思源密码”。',
      );
      assert.equal(messages[0].rewardCurrency, 1000);
      assert.equal(messages[0].claimed, false);
    }
  }
  assert.equal((await me()).status, 401);
  assert.equal((await upgrade()).status, 401);
  assert.equal((await post('register', { ...credentials, password: 'short' })).status, 400);
  assert.equal((await post('register', credentials, '', { 'X-Game-Request': '' })).status, 403);
  assert.equal(
    (await post('register', credentials, '', { Origin: 'https://untrusted.example' })).status,
    403,
  );
  const registration = await post('register', credentials);
  assert.equal(registration.status, 200);
  const originalCookie = cookieFrom(registration);
  assert(originalCookie, 'registration creates a session');
  assert(
    registration.headers
      .getSetCookie()
      .some((value) => /httponly/i.test(value) && /samesite=strict/i.test(value)),
  );
  assert.equal(registration.headers.get('cache-control'), 'no-store');
  const registered = await registration.json();
  assert.equal(registered.user.displayName, credentials.displayName);
  assert.equal(registered.user.passwordHash, undefined);
  assert.equal((await me(originalCookie)).status, 200);
  assert.equal((await post('register', { ...credentials, username: 'EXPLORER' })).status, 409);
  assert.equal((await post('login', { ...credentials, password: 'wrong-password' })).status, 401);
  const login = await post('login', { ...credentials, username: 'EXPLORER' }, originalCookie);
  assert.equal(login.status, 200);
  const cookie = cookieFrom(login);
  assert(cookie);
  if (!externalBase) {
    const newAccountInbox = await campaignMailList(cookie);
    assert.deepEqual(
      await newAccountInbox.json(),
      [],
      'accounts created after deployment are not added to the campaign recipient snapshot',
    );
  }
  if (!externalBase) {
    const newAccountInbox = await campaignMailList(cookie);
    assert.deepEqual(
      await newAccountInbox.json(),
      [],
      'only accounts present at deployment are recipients',
    );
  }
  assert.equal((await me(originalCookie)).status, 401, 'login rotates the current session');
  assert.equal((await upgrade(cookie, 'https://untrusted.example')).status, 403);
  const connection = await upgrade(cookie);
  assert.equal(connection.status, 101);
  socket = connection.socket;
  socket.on('error', () => {});
  let received = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    received = Buffer.concat([received, chunk]);
  });
  send({ type: 'hello', protocol: 2, sessionId: 'fake', displayName: 'Impersonated Name' });
  send({ type: 'create-room' });
  for (let attempt = 0; attempt < 100 && !received.includes(Buffer.from('room-state')); attempt++)
    await delay(50);
  assert(
    received.includes(Buffer.from('room-state')),
    'authenticated players can create a room before completing the story',
  );
  assert(
    !received.includes(Buffer.from('Impersonated Name')),
    'client cannot spoof the account nickname',
  );

  assert.equal(
    (await cloudPost('/open', { clientId: randomUUID() })).status,
    401,
    'cloud saves require a session',
  );
  const clientId = randomUUID();
  const opened = await cloudPost('/open', { clientId }, cookie);
  assert.equal(opened.status, 200);
  const initial = await opened.json();
  assert.equal(initial.data, null);
  assert.equal(initial.revision, 0);
  const cloudData = {
    schemaVersion: 4,
    warehouse: [],
    mailbox: [],
    codexIds: ['school-badge'],
    currency: 0,
    ownedSkinIds: ['school-uniform', 'red-trailblazer'],
    equippedSkinId: 'red-trailblazer',
    activeRaidSkinId: null,
    unlockedChapterIds: [],
    activeRaid: null,
    settledRaidIds: [
      ...Array.from({ length: 250 }, (_, i) => `settled-raid-for-body-limit-${i}`),
      'raid-history-smoke',
    ],
    lastResult: {
      raidId: 'raid-history-smoke',
      outcome: 'success',
      reason: null,
      items: [],
      value: 75,
    },
  };
  if (legacyCookie && !externalBase) {
    const legacyOpened = await cloudPost('/open', { clientId: randomUUID() }, legacyCookie);
    assert.equal(legacyOpened.status, 200);
    const legacySnapshot = await legacyOpened.json();
    const legacyData = { ...cloudData, currency: 125, settledRaidIds: [], lastResult: null };
    const legacyWrite = {
      leaseToken: legacySnapshot.leaseToken,
      revision: legacySnapshot.revision,
      data: legacyData,
    };
    assert.equal((await cloudPost('', legacyWrite, legacyCookie)).status, 200);

    const inboxResponse = await campaignMailList(legacyCookie);
    const inbox = await inboxResponse.json();
    const claimRequest = { leaseToken: legacySnapshot.leaseToken, revision: 1 };
    const claimedResponse = await campaignMailClaim(inbox[0].mailId, claimRequest, legacyCookie);
    assert.equal(claimedResponse.status, 200);
    const claimed = await claimedResponse.json();
    assert.equal(claimed.data.currency, 1125);
    assert.equal(claimed.revision, 2);
    assert.equal(claimed.alreadyClaimed, false);

    const retryResponse = await campaignMailClaim(inbox[0].mailId, claimRequest, legacyCookie);
    assert.equal(retryResponse.status, 200, 'a lost response can be retried safely');
    const retry = await retryResponse.json();
    assert.equal(retry.data.currency, 1125, 'retry does not duplicate the currency reward');
    assert.equal(retry.revision, 2);
    assert.equal(retry.alreadyClaimed, true);
    const finalInbox = await campaignMailList(legacyCookie);
    assert.equal((await finalInbox.json())[0].claimed, true);
  }
  const write = { leaseToken: initial.leaseToken, revision: 0, data: cloudData };
  assert.equal(
    (await cloudPost('', { ...write, data: { ...cloudData, schemaVersion: '4' } }, cookie)).status,
    400,
    'malformed schema types fail cleanly',
  );
  const saved = await cloudPost('', write, cookie);
  assert.equal(
    saved.status,
    200,
    'cloud snapshots larger than the auth request body limit are accepted',
  );
  assert.equal((await saved.json()).revision, 1);
  for (const invalidFashion of [
    { ...cloudData, equippedSkinId: 'https://example.invalid/skin.png' },
    { ...cloudData, equippedSkinId: 'silver-researcher' },
    { ...cloudData, equippedSkinId: 'school-uniform', activeRaidSkinId: 'red-trailblazer' },
  ]) {
    assert.equal(
      (await cloudPost('', { ...write, revision: 1, data: invalidFashion }, cookie)).status,
      400,
    );
  }
  const selfProfile = await (
    await fetch(`${base}/api/profile/self`, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(selfProfile.raids.length, 1, 'a real saved settlement is added to archive history');
  assert.equal(selfProfile.raids[0].result.raidId, 'raid-history-smoke');
  assert.equal(selfProfile.publicCollections, false, 'public profile defaults to private');
  const replayed = await cloudPost('', write, cookie);
  assert.equal(replayed.status, 200, 'retrying a lost response does not repeat settlement');
  assert.equal((await replayed.json()).revision, 1);
  assert.equal(
    (await cloudPost('', { ...write, data: { ...cloudData, codexIds: [] } }, cookie)).status,
    409,
    'stale versions cannot overwrite newer data',
  );
  assert.equal(
    (await cloudPost('/heartbeat', { leaseToken: initial.leaseToken }, cookie)).status,
    200,
  );

  const otherLogin = await post('login', credentials);
  const otherCookie = cookieFrom(otherLogin);
  const otherClientId = randomUUID();
  assert.equal(
    (await cloudPost('/open', { clientId: otherClientId }, otherCookie)).status,
    409,
    'another device cannot recover or overwrite a live raid',
  );
  const bob = await post('register', { ...credentials, username: 'other_player' });
  assert.equal(bob.status, 200);
  const bobCookie = cookieFrom(bob);
  const bobUser = (await bob.json()).user;
  const bobSave = await cloudPost('/open', { clientId: randomUUID() }, bobCookie);
  assert.equal(bobSave.status, 200);
  assert.equal(
    (await bobSave.json()).data,
    null,
    'another account never receives this account progress',
  );
  assert.equal(
    (await cloudPost('', write, bobCookie)).status,
    409,
    'another account cannot use a stolen save lease token',
  );
  assert.equal(
    (
      await fetch(`${base}/api/profile/${registered.user.id}/public`, {
        headers: { Cookie: bobCookie },
      })
    ).status,
    404,
    'non-friends cannot read public profile data',
  );
  assert.equal(
    (await socialPost('profile/privacy', { publicCollections: true }, cookie)).status,
    200,
  );
  assert.equal(
    (
      await socialPost(
        'friends/request',
        { targetUid: bobUser.id, requestId: randomUUID() },
        cookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await socialPost(
        'friends/respond',
        { targetUid: registered.user.id, accept: true },
        bobCookie,
      )
    ).status,
    200,
  );
  const publicProfile = await fetch(`${base}/api/profile/${registered.user.id}/public`, {
    headers: { Cookie: bobCookie },
  });
  assert.equal(
    publicProfile.status,
    200,
    'accepted friends can read the allowlisted public profile',
  );
  const publicData = await publicProfile.json();
  assert.deepEqual(Object.keys(publicData).sort(), [
    'collections',
    'displayName',
    'recentRaids',
    'uid',
  ]);
  assert.equal(publicData.recentRaids[0].result.raidId, 'raid-history-smoke');
  assert.equal(
    publicData.recentRaids[0].result.items,
    undefined,
    'public summaries do not expose item details',
  );
  const message = { messageId: 'chat-smoke-message', toUid: bobUser.id, text: '<b>纯文本消息</b>' };
  assert.equal((await socialPost('messages', message, cookie)).status, 200);
  assert.equal(
    (await socialPost('messages', message, cookie)).status,
    200,
    'same message ID is idempotent',
  );
  assert.equal(
    (await socialPost('messages', { ...message, text: 'different' }, cookie)).status,
    409,
  );
  const inbox = await (
    await fetch(`${base}/api/messages?with=${registered.user.id}&after=0`, {
      headers: { Cookie: bobCookie },
    })
  ).json();
  assert.equal(inbox.messages.length, 1);
  assert.equal(inbox.messages[0].senderId, registered.user.id, 'sender identity is server-owned');
  assert.equal(inbox.unread, 1);
  assert.equal(
    (
      await socialPost(
        'messages/read',
        { partnerUid: registered.user.id, sequence: inbox.messages[0].sequence },
        bobCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await fetch(`${base}/api/friends`, { headers: { Cookie: bobCookie } })).json()).unread,
    0,
  );
  assert.equal(
    (
      await socialPost(
        'friends/action',
        { targetUid: registered.user.id, action: 'block' },
        bobCookie,
      )
    ).status,
    204,
  );
  assert.equal(
    (
      await socialPost(
        'messages',
        { messageId: 'blocked-message', toUid: bobUser.id, text: 'blocked' },
        cookie,
      )
    ).status,
    403,
  );
  await post('logout', {}, bobCookie);

  assert.equal(
    (await cloudPost('/release', { leaseToken: initial.leaseToken }, cookie)).status,
    204,
  );
  const otherOpened = await cloudPost('/open', { clientId: otherClientId }, otherCookie);
  assert.equal(otherOpened.status, 200);
  const otherSave = await otherOpened.json();
  assert.deepEqual(otherSave.data, cloudData, 'a new device downloads the committed progress');
  assert.equal(
    (await cloudPost('', write, cookie)).status,
    409,
    'the previous device cannot write after releasing ownership',
  );
  await cloudPost('/release', { leaseToken: otherSave.leaseToken }, otherCookie);
  const reloaded = await cloudPost('/open', { clientId }, cookie);
  const reloadedSave = await reloaded.json();
  const rotated = await cloudPost('/open', { clientId }, cookie);
  const rotatedSave = await rotated.json();
  assert.notEqual(reloadedSave.leaseToken, rotatedSave.leaseToken);
  await cloudPost('/release', { leaseToken: reloadedSave.leaseToken }, cookie);
  assert.equal(
    (await cloudPost('/heartbeat', { leaseToken: rotatedSave.leaseToken }, cookie)).status,
    200,
    'a late unload cannot release the reloaded page lease',
  );
  const closed = new Promise((done) => socket.once('close', done));
  assert.equal((await post('logout', {}, cookie)).status, 204);
  await Promise.race([
    closed,
    delay(5000).then(() => {
      throw new Error('Logout did not disconnect the WebSocket');
    }),
  ]);
  assert.equal((await me(cookie)).status, 401);
  assert.equal((await upgrade(cookie)).status, 401);
  const afterLogout = await cloudPost('/open', { clientId: otherClientId }, otherCookie);
  assert.equal(afterLogout.status, 200, 'logout immediately releases the cloud save lease');
  const afterLogoutSave = await afterLogout.json();
  await cloudPost('/release', { leaseToken: afterLogoutSave.leaseToken }, otherCookie);

  const database = new DatabaseSync(join(directory, 'game.db'), { readOnly: true });
  try {
    const row = database
      .prepare('SELECT id, password_salt, password_hash FROM accounts WHERE username=?')
      .get(credentials.username);
    assert.equal(row.id, registered.user.id);
    assert.notEqual(row.password_hash, credentials.password);
    assert.equal(
      row.password_hash,
      pbkdf2Sync(
        credentials.password,
        Buffer.from(row.password_salt, 'base64'),
        210_000,
        32,
        'sha256',
      ).toString('base64'),
    );
    const progress = database
      .prepare('SELECT data, revision FROM player_saves WHERE user_id=?')
      .get(registered.user.id);
    assert.deepEqual(JSON.parse(progress.data), cloudData);
    assert.equal(progress.revision, 1);
    assert.equal(database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally {
    database.close();
  }
  if (!externalBase) {
    const beforeRestart = await post('login', credentials);
    const staleCookie = cookieFrom(beforeRestart);
    await stop();
    await start();
    assert.equal((await me(staleCookie)).status, 401, 'server restart invalidates sessions');
    const afterRestart = await post('login', credentials);
    assert.equal(afterRestart.status, 200, 'accounts survive restart');
    assert.equal((await afterRestart.json()).user.id, registered.user.id);
    const restored = await cloudPost('/open', { clientId: randomUUID() }, cookieFrom(afterRestart));
    assert.equal(restored.status, 200);
    assert.deepEqual(
      (await restored.json()).data,
      cloudData,
      'SQLite progress survives a complete host restart',
    );
  }

  for (let attempt = 0; attempt < 21; attempt++)
    await post('login', { ...credentials, password: 'wrong-password' });
  assert.equal(
    (await post('login', credentials)).status,
    429,
    'credential attempts are rate limited',
  );
  console.log(
    `Database/auth smoke passed: migration, registration, login, CSRF, cookies, WebSocket revocation, SQL password hashes, cloud persistence, account isolation, device leases, revision conflicts, idempotent retries and rate limiting. ${externalBase ? 'External host: restart check must run separately.' : 'Restart persistence passed.'}`,
  );
} finally {
  socket?.destroy();
  await stop();
  // mkdtemp created exactly this dedicated test directory under the OS temp root.
  if (!externalBase) {
    assert(directory.startsWith(join(tmpdir(), 'bjtu-auth-test-')));
    await rm(directory, { recursive: true, force: true });
  }
}
