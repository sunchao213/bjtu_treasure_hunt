import { afterEach, expect, it, vi } from 'vitest';
import { AuthClient } from '../../src/modules/auth/auth-client';
import { HttpCloudSaveApi } from '../../src/modules/save/cloud-save-api';

afterEach(() => vi.unstubAllGlobals());

it('uses the browser receiver for default authentication and cloud-save requests', async () => {
  const session = {
    user: { id: 'a'.repeat(32), username: 'explorer', displayName: 'Explorer' },
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const snapshot = {
    data: null,
    revision: 0,
    leaseToken: 'a'.repeat(64),
    leaseExpiresAt: Date.now() + 60_000,
  };
  const request = vi.fn(function (this: unknown, path: RequestInfo | URL) {
    // Window.fetch rejects an unrelated object as its receiver in real browsers.
    if (this !== globalThis) throw new TypeError('Illegal invocation');
    return Promise.resolve(Response.json(path === '/api/auth/me' ? session : snapshot));
  });
  vi.stubGlobal('fetch', request);

  await expect(new AuthClient().current()).resolves.toEqual(session);
  await expect(new HttpCloudSaveApi('window').open()).resolves.toEqual(snapshot);
  expect(request).toHaveBeenCalledTimes(2);
});

it('loads and claims campaign mail through same-origin requests', async () => {
  const mail = {
    mailId: 'welcome',
    title: '思源探秘者资格确认',
    body: '欢迎来到交大。',
    rewardCurrency: 1000,
    createdAtMs: Date.now(),
    claimed: true,
  };
  const request = vi.fn((path: RequestInfo | URL) =>
    Promise.resolve(
      Response.json(
        path === '/api/campaign-mail'
          ? [mail]
          : {
              mail,
              data: { schemaVersion: 4, currency: 1000 },
              revision: 1,
              leaseExpiresAt: Date.now() + 60_000,
              alreadyClaimed: false,
            },
      ),
    ),
  );
  const api = new HttpCloudSaveApi('window', request);

  await expect(api.listCampaignMail()).resolves.toEqual([mail]);
  await expect(api.claimCampaignMail('a'.repeat(64), 0, 'welcome')).resolves.toMatchObject({
    mail,
    revision: 1,
  });
  expect(request).toHaveBeenNthCalledWith(
    2,
    '/api/campaign-mail/welcome/claim',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: expect.objectContaining({ 'X-Game-Request': '1' }),
      body: JSON.stringify({ leaseToken: 'a'.repeat(64), revision: 0 }),
    }),
  );
});
