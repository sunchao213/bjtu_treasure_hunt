import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudSave } from '../../src/modules/save/cloud-save';
import {
  CloudSaveError,
  HttpCloudSaveApi,
  type CloudSaveApi,
} from '../../src/modules/save/cloud-save-api';
import {
  DEFAULT_SKIN_ID,
  FORMAL_SAVE_KEY,
  type FormalSaveData,
} from '../../src/modules/save/persistent-save';

const empty = (): FormalSaveData => ({
  schemaVersion: 4,
  warehouse: [],
  currency: 0,
  ownedSkinIds: [DEFAULT_SKIN_ID],
  equippedSkinId: DEFAULT_SKIN_ID,
  activeRaidSkinId: null,
  codexIds: [],
  unlockedChapterIds: [],
  activeRaid: null,
  settledRaidIds: [],
  lastResult: null,
  mailbox: [],
  campusQuestAcceptedIds: [],
  campusQuestInvestigatedSiteIds: [],
  campusQuestCompletedTaskIds: [],
});
const storage = (raw: string | null = null) => {
  let value = raw;
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => {
      value = next;
    }),
  };
};
function endpoint(data: FormalSaveData | null = empty()) {
  let revision = 5;
  const api = {
    open: vi.fn(async () => ({
      data,
      revision,
      leaseToken: 'A'.repeat(64),
      leaseExpiresAt: Date.now() + 90_000,
    })),
    write: vi.fn<CloudSaveApi['write']>(async () => ({
      revision: ++revision,
      leaseExpiresAt: Date.now() + 90_000,
    })),
    heartbeat: vi.fn(async () => ({ leaseExpiresAt: Date.now() + 90_000 })),
    release: vi.fn(async () => undefined),
    claimCampaignMail: vi.fn<NonNullable<CloudSaveApi['claimCampaignMail']>>(async () => {
      throw new Error('campaign mail claim was not configured');
    }),
  } satisfies CloudSaveApi;
  return api;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('cloud progress transactions', () => {
  it('syncs a campaign currency claim and safely accepts an already-claimed retry', async () => {
    const api = endpoint();
    const mail = {
      mailId: 'welcome',
      title: '思源探秘者资格确认',
      body: '欢迎来到交大。',
      rewardCurrency: 1000,
      createdAtMs: Date.now(),
      claimed: true,
    };
    api.claimCampaignMail.mockResolvedValueOnce({
      mail,
      data: { ...empty(), currency: 1000 },
      revision: 6,
      leaseExpiresAt: Date.now() + 90_000,
      alreadyClaimed: false,
    });
    api.claimCampaignMail.mockResolvedValueOnce({
      mail,
      data: { ...empty(), currency: 1000 },
      revision: 6,
      leaseExpiresAt: Date.now() + 90_000,
      alreadyClaimed: true,
    });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });

    await expect(save.claimCampaignMail('welcome')).resolves.toMatchObject({
      mail,
      alreadyClaimed: false,
    });
    expect(save.view().currency).toBe(1000);
    await expect(save.claimCampaignMail('welcome')).resolves.toMatchObject({
      alreadyClaimed: true,
    });
    expect(save.view().currency).toBe(1000);
    save.close();
  });

  it('validates reserved starter weapon slots before committing a loadout', async () => {
    const warehouse: FormalSaveData['warehouse'] = Array.from({ length: 3 }, (_, i) => ({
      instanceId: `purchase:bike-${i}`,
      itemId: 'yellow-bike',
      origin: { kind: 'carry-in', source: 'purchase' },
    }));
    const api = endpoint({ ...empty(), warehouse });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    await expect(
      save.beginRaid(
        'overflow',
        warehouse.map((item) => item.instanceId),
        1,
      ),
    ).rejects.toThrow('capacity');
    expect(api.write).not.toHaveBeenCalled();
    expect(save.view().activeRaid).toBeNull();
    save.close();
  });
  it('commits a purchase to the cloud before changing the wallet or warehouse, and rolls back a failed save', async () => {
    const api = endpoint({ ...empty(), currency: 60 });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    api.write.mockRejectedValueOnce(new CloudSaveError('unavailable', 503));
    await expect(save.purchaseItem('yellow-bike')).rejects.toThrow('unavailable');
    expect(save.view().currency).toBe(60);
    expect(save.view().warehouse).toEqual([]);
    const result = await save.purchaseItem('yellow-bike');
    expect(result.ok).toBe(true);
    expect(save.view().currency).toBe(10);
    expect(save.view().warehouse).toEqual([
      expect.objectContaining({
        itemId: 'yellow-bike',
        origin: { kind: 'carry-in', source: 'purchase' },
      }),
    ]);
    expect(api.write.mock.calls[1]?.[2]).toEqual(save.view());
    save.close();
  });

  it('serializes purchases so two requests cannot spend the same balance', async () => {
    const api = endpoint({ ...empty(), currency: 50 });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    const results = await Promise.all([
      save.purchaseItem('yellow-bike'),
      save.purchaseItem('yellow-bike'),
    ]);
    expect(results.map((result) => result.ok)).toEqual([true, false]);
    expect(results[1]).toEqual({ ok: false, error: 'INSUFFICIENT_FUNDS' });
    expect(save.view().currency).toBe(0);
    expect(save.view().warehouse).toHaveLength(1);
    expect(api.write).toHaveBeenCalledTimes(1);
    save.close();
  });

  it('commits sales once, rejects weapons and leaves the warehouse intact on write failure', async () => {
    const warehouse: FormalSaveData['warehouse'] = [
      {
        instanceId: 'map',
        itemId: 'marked-campus-map',
        origin: { kind: 'raid-loot', obtainedInRaidId: 'run' },
      },
      {
        instanceId: 'badge-1',
        itemId: 'school-badge',
        origin: { kind: 'raid-loot', obtainedInRaidId: 'run' },
      },
      {
        instanceId: 'badge-2',
        itemId: 'school-badge',
        origin: { kind: 'raid-loot', obtainedInRaidId: 'run' },
      },
      {
        instanceId: 'bat',
        itemId: 'training-bat',
        origin: { kind: 'carry-in', source: 'purchase' },
      },
    ];
    const api = endpoint({ ...empty(), warehouse, currency: 7, codexIds: ['school-badge'] });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    const initial = save.view();

    expect(await save.sellWarehouseItems(['map', 'bat'])).toEqual({
      ok: false,
      error: 'NOT_SELLABLE',
    });
    expect(await save.sellWarehouseItems(['badge-1', 'badge-1'])).toEqual({
      ok: false,
      error: 'INVALID_STATE',
    });
    expect(api.write).not.toHaveBeenCalled();
    api.write.mockRejectedValueOnce(new CloudSaveError('unavailable', 503));
    await expect(save.sellWarehouseItems(['map', 'badge-1'])).rejects.toThrow('unavailable');
    expect(save.view()).toEqual(initial);

    const results = await Promise.all([
      save.sellWarehouseItems(['map', 'badge-1']),
      save.sellWarehouseItems(['badge-1', 'badge-2']),
    ]);
    expect(results).toEqual([
      { ok: true, value: { count: 2, proceeds: 35 } },
      { ok: false, error: 'ITEM_NOT_FOUND' },
    ]);
    expect(save.view()).toMatchObject({
      currency: 42,
      warehouse: [warehouse[2], warehouse[3]],
      codexIds: ['school-badge'],
    });
    expect(api.write).toHaveBeenCalledTimes(2);
    expect(api.write.mock.calls[1]?.[2]).toEqual(save.view());
    await save.beginRaid('next-run', []);
    expect(await save.sellWarehouseItems(['badge-2'])).toEqual({
      ok: false,
      error: 'INVALID_STATE',
    });
    save.close();
  });

  it('persists fashion purchases once and restores the selected appearance before departure', async () => {
    const api = endpoint({ ...empty(), currency: 928 });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    expect(await save.purchaseSkin('lavender-mage')).toEqual({ ok: true, owned: true });
    expect(save.view()).toMatchObject({ currency: 240, equippedSkinId: DEFAULT_SKIN_ID });
    expect(await save.purchaseSkin('lavender-mage')).toEqual({ ok: true, owned: true });
    expect(save.view().currency).toBe(240);
    expect(await save.equipSkin('lavender-mage')).toBe(true);
    expect(save.view().equippedSkinId).toBe('lavender-mage');
    expect(await save.equipSkin('silver-researcher')).toBe(false);
    await save.beginRaid('fashion-locked-at-launch', []);
    expect(save.view().activeRaidSkinId).toBe('lavender-mage');
    expect(await save.equipSkin(DEFAULT_SKIN_ID)).toBe(false);
    expect(await save.purchaseSkin('silver-researcher')).toEqual({ ok: false, owned: false });
    expect(save.view().activeRaidSkinId).toBe('lavender-mage');
    save.close();
  });

  it('rejects unknown products and purchases during a raid without writing progress', async () => {
    const api = endpoint({ ...empty(), currency: 200 });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    expect(await save.purchaseItem('not-for-sale')).toEqual({ ok: false, error: 'UNKNOWN_ITEM' });
    expect(api.write).not.toHaveBeenCalled();
    await save.beginRaid('shop-locked', []);
    expect(await save.purchaseItem('bandage')).toEqual({ ok: false, error: 'INVALID_STATE' });
    expect(save.view().currency).toBe(200);
    expect(api.write).toHaveBeenCalledTimes(1);
    save.close();
  });

  it('does not consume a quest notebook when a caller tries to bring it into a raid', async () => {
    const notebook = {
      instanceId: 'notebook-1',
      itemId: 'torn-notebook',
      origin: { kind: 'carry-in' as const },
    };
    const api = endpoint({ ...empty(), warehouse: [notebook] });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });

    await expect(save.beginRaid('notebook-raid', [notebook.instanceId])).rejects.toThrow(
      'Quest items cannot be brought into a raid',
    );
    expect(save.view().warehouse).toEqual([notebook]);
    expect(save.view().activeRaid).toBeNull();
    expect(api.write).not.toHaveBeenCalled();
    save.close();
  });

  it('loads cloud progress instead of overwriting it with an older browser copy', async () => {
    const remote = { ...empty(), codexIds: ['school-badge'] };
    const cache = storage(JSON.stringify(empty()));
    const api = endpoint(remote);
    const save = await CloudSave.connect(cache, api, { onLost: vi.fn() });
    expect(save.view().codexIds).toEqual(['school-badge']);
    expect(api.write).not.toHaveBeenCalled();
    expect(cache.setItem).toHaveBeenCalledWith(FORMAL_SAVE_KEY, JSON.stringify(remote));
    save.close();
  });

  it('uploads the account browser save only when the cloud has no save yet', async () => {
    const legacy = { ...empty(), codexIds: ['school-badge'] };
    const api = endpoint(null);
    const save = await CloudSave.connect(storage(JSON.stringify(legacy)), api, { onLost: vi.fn() });
    expect(api.write).toHaveBeenCalledWith('A'.repeat(64), 5, legacy);
    expect(save.view()).toEqual(legacy);
    save.close();
  });

  it('refuses a corrupt first-time import and releases the cloud lock without writing', async () => {
    const api = endpoint(null);
    await expect(CloudSave.connect(storage('broken'), api, { onLost: vi.fn() })).rejects.toThrow();
    expect(api.write).not.toHaveBeenCalled();
    expect(api.release).toHaveBeenCalledExactlyOnceWith('A'.repeat(64));
  });

  it('does not consume carry-in or advance local progress before the database confirms the write', async () => {
    const api = endpoint();
    const cache = storage();
    const save = await CloudSave.connect(cache, api, { onLost: vi.fn() });
    api.write.mockRejectedValueOnce(new CloudSaveError('unavailable', 503));
    await expect(save.beginRaid('retry-raid', [])).rejects.toThrow('unavailable');
    expect(save.view().activeRaid).toBeNull();
    expect(JSON.parse(cache.getItem()!).activeRaid).toBeNull();
    await save.beginRaid('retry-raid', []);
    expect(save.view().activeRaid?.raidId).toBe('retry-raid');
    expect(api.write.mock.calls[0]?.[1]).toBe(api.write.mock.calls[1]?.[1]);
    save.close();
  });

  it('keeps a confirmed database commit even when the local backup quota is exhausted', async () => {
    const cache = storage();
    const status = vi.fn();
    cache.setItem.mockImplementation(() => {
      throw new Error('quota');
    });
    const save = await CloudSave.connect(cache, endpoint(), { onLost: vi.fn(), onStatus: status });
    await save.beginRaid('confirmed', []);
    expect(save.view().activeRaid?.raidId).toBe('confirmed');
    expect(status).toHaveBeenLastCalledWith('云端已保存，本地备份暂不可用');
    save.close();
  });

  it('serializes simultaneous actions using the revision returned by the preceding commit', async () => {
    const api = endpoint();
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    const began = save.beginRaid('serial', []);
    const reset = save.reset();
    await Promise.all([began, reset]);
    expect(api.write.mock.calls.map((call) => call[1])).toEqual([5, 6]);
    expect(api.write.mock.calls[0]?.[2].activeRaid?.raidId).toBe('serial');
    expect(api.write.mock.calls[1]?.[2].activeRaid).toBeNull();
    expect(save.view().activeRaid).toBeNull();
    save.close();
  });

  it('recovers an interrupted raid on the server before exposing the recovered progress', async () => {
    const api = endpoint({
      ...empty(),
      activeRaid: { raidId: 'interrupted', loadout: [] },
      activeRaidSkinId: DEFAULT_SKIN_ID,
    });
    const save = await CloudSave.connect(storage(), api, { onLost: vi.fn() });
    expect(await save.recoverInterrupted()).toBe(true);
    expect(save.view().lastResult?.reason).toBe('interrupted');
    expect(api.write.mock.calls[0]?.[2].settledRaidIds).toEqual(['interrupted']);
    save.close();
  });

  it('blocks further writes and returns to login when the server revokes ownership', async () => {
    const api = endpoint();
    const lost = vi.fn();
    const save = await CloudSave.connect(storage(), api, { onLost: lost });
    api.write.mockRejectedValueOnce(new CloudSaveError('conflict', 409));
    await expect(save.beginRaid('revoked', [])).rejects.toThrow('conflict');
    expect(lost).toHaveBeenCalledTimes(1);
    await expect(save.beginRaid('invalid', [])).rejects.toThrow('已关闭');
    expect(api.write).toHaveBeenCalledTimes(1);
  });

  it('stops play when repeated network failures allow the cloud lease to expire', async () => {
    const api = endpoint();
    api.heartbeat.mockRejectedValue(new CloudSaveError('offline', 0));
    const lost = vi.fn();
    const save = await CloudSave.connect(storage(), api, { onLost: lost });
    await vi.advanceTimersByTimeAsync(90_001);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(api.release).toHaveBeenCalledTimes(1);
    await expect(save.reset()).rejects.toThrow('已关闭');
  });

  it('renews the lease after a transient heartbeat failure', async () => {
    const api = endpoint();
    api.heartbeat.mockRejectedValueOnce(new CloudSaveError('offline', 0));
    const lost = vi.fn();
    const save = await CloudSave.connect(storage(), api, { onLost: lost });
    await vi.advanceTimersByTimeAsync(95_000);
    expect(lost).not.toHaveBeenCalled();
    save.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('authenticated cloud API', () => {
  it('uses the session cookie, CSRF header and revision while leaving account identity to the server', async () => {
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ revision: 8, leaseExpiresAt: Date.now() + 90_000 }));
    await new HttpCloudSaveApi('window', request).write('token', 7, empty());
    expect(request).toHaveBeenCalledWith(
      '/api/save',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Game-Request': '1' },
        body: JSON.stringify({ leaseToken: 'token', revision: 7, data: empty() }),
      }),
    );
  });

  it('fails closed on malformed cloud versions and preserves the error status for lease conflicts', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ revision: 77, leaseExpiresAt: Date.now() + 90_000 }))
      .mockResolvedValueOnce(Response.json({ message: 'other device' }, { status: 409 }));
    const api = new HttpCloudSaveApi('window', request);
    await expect(api.write('token', 7, empty())).rejects.toThrow('版本');
    await expect(api.open()).rejects.toMatchObject({ status: 409, message: 'other device' });
  });
});
