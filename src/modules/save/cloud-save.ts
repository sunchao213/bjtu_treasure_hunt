import type {
  ActionResult,
  CampaignMail,
  ItemInstance,
  MailClaimResult,
  RaidResult,
  SavePort,
} from '../../shared/types/game';
import type { SkinId } from './persistent-save';
import {
  FORMAL_SAVE_KEY,
  PersistentSave,
  type FormalSaveData,
  type SaveImportResult,
} from './persistent-save';
import type { StoragePort } from './reference-save';
import {
  CloudSaveError,
  type CampaignMailClaimReply,
  type CloudCommit,
  type CloudSaveApi,
  type CloudSnapshot,
} from './cloud-save-api';

const memorySave = (raw: string | null): PersistentSave => {
  let value = raw;
  return new PersistentSave({
    getItem: () => value,
    setItem: (_key, next) => {
      value = next;
    },
  });
};

/** 本地开发用：不连服务端，存档只写浏览器；租约靠心跳续期，语义与云端一致。 */
class LocalCloudSaveApi implements CloudSaveApi {
  private lease(): number {
    return Date.now() + 60_000;
  }

  async open(): Promise<CloudSnapshot> {
    return {
      data: null,
      revision: 0,
      leaseToken: 'local'.padEnd(64, '0'),
      leaseExpiresAt: this.lease(),
    };
  }
  async write(): Promise<CloudCommit> {
    return { revision: 0, leaseExpiresAt: this.lease() };
  }
  async heartbeat(): Promise<{ readonly leaseExpiresAt: number }> {
    return { leaseExpiresAt: this.lease() };
  }
  async release(): Promise<void> {}
}

export interface CloudSaveOptions {
  readonly onLost: () => void;
  readonly onStatus?: (message: string) => void;
}

/** Commit remote data first. Local storage is a best-effort backup, never an offline authority. */
export class CloudSave implements SavePort {
  private pending: Promise<void> = Promise.resolve();
  private closed = false;
  private checking = false;
  private readonly heartbeatTimer: ReturnType<typeof setInterval>;
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;
  private leaseDeadline = 0;
  private revision: number;
  private readonly token: string;
  private current: PersistentSave;

  private constructor(
    private readonly cache: StoragePort,
    private readonly api: CloudSaveApi,
    snapshot: CloudSnapshot,
    current: PersistentSave,
    private readonly options: CloudSaveOptions,
  ) {
    this.current = current;
    this.revision = snapshot.revision;
    this.token = snapshot.leaseToken;
    this.extend(snapshot.leaseExpiresAt);
    this.heartbeatTimer = setInterval(() => void this.heartbeat(), 20_000);
  }

  static async connect(
    cache: StoragePort,
    api: CloudSaveApi,
    options: CloudSaveOptions,
  ): Promise<CloudSave> {
    const snapshot = await api.open();
    let cloud: CloudSave | undefined;
    try {
      // A server snapshot always wins. Import this account's old browser data only on its first sync.
      const current = memorySave(
        snapshot.data === null ? cache.getItem(FORMAL_SAVE_KEY) : JSON.stringify(snapshot.data),
      );
      cloud = new CloudSave(cache, api, snapshot, current, options);
      if (snapshot.data === null) await cloud.update(() => undefined);
      else cloud.backup();
      return cloud;
    } catch (error) {
      if (cloud) cloud.close();
      else await api.release(snapshot.leaseToken).catch(() => undefined);
      throw error;
    }
  }

  /** 本地开发绕过登录时使用：存档读写只落浏览器，不访问服务端。 */
  static async offline(cache: StoragePort, options: CloudSaveOptions): Promise<CloudSave> {
    return CloudSave.connect(cache, new LocalCloudSaveApi(), options);
  }

  view(): FormalSaveData {
    return this.current.view();
  }
  exportRaw(): string {
    return this.current.exportRaw();
  }
  importRaw(raw: string): Promise<SaveImportResult> {
    return this.update((next) => next.importRaw(raw));
  }
  recoverInterrupted(): Promise<boolean> {
    return this.update((next) => next.recoverInterrupted());
  }
  reset(): Promise<void> {
    return this.update((next) => next.reset());
  }
  beginRaid(
    raidId: string,
    ids: readonly string[],
    reservedSlots = 0,
    entryFee = 0,
  ): Promise<readonly ItemInstance[]> {
    return this.update((next) => next.beginRaid(raidId, ids, reservedSlots, entryFee));
  }
  finalizeRaid(result: RaidResult): Promise<void> {
    return this.update((next) => next.finalizeRaid(result));
  }
  unlockChapter(chapterId: string): Promise<void> {
    return this.update((next) => next.unlockChapter(chapterId));
  }
  acceptCampusQuest(taskId: string): Promise<boolean> {
    return this.update((next) => next.acceptCampusQuest(taskId));
  }
  recordCampusInvestigation(siteId: string): Promise<void> {
    return this.update((next) => next.recordCampusInvestigation(siteId));
  }
  submitCampusQuest(taskId: string): Promise<ActionResult> {
    return this.update((next) => next.submitCampusQuest(taskId));
  }
  reorderWarehouse(itemIds: readonly string[]): Promise<void> {
    return this.update((next) => next.reorderWarehouse(itemIds), true);
  }
  purchaseItem(itemId: string): Promise<ActionResult<ItemInstance>> {
    return this.update((next) => {
      if (next.view().activeRaid) return { ok: false, error: 'INVALID_STATE' };
      return next.purchaseItem(itemId);
    }, true);
  }
  sellWarehouseItems(instanceIds: readonly string[]) {
    const ids = [...instanceIds];
    return this.update((next) => next.sellWarehouseItems(ids), true);
  }

  purchaseSkin(skinId: SkinId): Promise<{ ok: boolean; owned: boolean }> {
    return this.update((next) => {
      if (next.view().activeRaid) return { ok: false, owned: false };
      return next.purchaseSkin(skinId);
    }, true);
  }
  equipSkin(skinId: SkinId): Promise<boolean> {
    return this.update((next) => next.equipSkin(skinId), true);
  }
  claimMail(mailId: string | null): Promise<MailClaimResult> {
    return this.update((next) => next.claimMail(mailId), true);
  }

  listCampaignMail(): Promise<CampaignMail[]> {
    if (!this.api.listCampaignMail) return Promise.resolve([]);
    return this.api.listCampaignMail();
  }

  claimCampaignMail(mailId: string): Promise<CampaignMailClaimReply> {
    const commit = this.pending.then(async () => {
      if (this.closed) throw new Error('云存档连接已关闭，请刷新后重试。');
      if (!this.api.claimCampaignMail) throw new Error('活动邮件服务暂不可用，请刷新后重试。');
      this.options.onStatus?.('正在领取邮件奖励…');
      let reply: CampaignMailClaimReply;
      try {
        reply = await this.api.claimCampaignMail(this.token, this.revision, mailId);
      } catch (error) {
        this.failure(error);
        throw error;
      }
      if (reply.revision < this.revision || reply.revision > this.revision + 1)
        throw new CloudSaveError('云存档已更新，请刷新读取最新进度。', 409);
      this.current = memorySave(JSON.stringify(reply.data));
      this.revision = reply.revision;
      this.extend(reply.leaseExpiresAt);
      this.backup();
      return reply;
    });
    this.pending = commit.then(
      () => undefined,
      () => undefined,
    );
    return commit;
  }

  private update<T>(
    operation: (next: PersistentSave) => T | Promise<T>,
    skipUnchanged = false,
  ): Promise<T> {
    const commit = this.pending.then(async () => {
      if (this.closed) throw new Error('云存档连接已关闭，请刷新后重试。');
      const next = memorySave(this.current.exportRaw());
      const result = await operation(next);
      if (skipUnchanged && next.exportRaw() === this.current.exportRaw()) return result;
      this.options.onStatus?.('正在保存进度…');
      try {
        const reply = await this.api.write(this.token, this.revision, next.view());
        this.revision = reply.revision;
        this.current = next;
        this.extend(reply.leaseExpiresAt);
        this.backup();
        return result;
      } catch (error) {
        this.failure(error);
        throw error;
      }
    });
    this.pending = commit.then(
      () => undefined,
      () => undefined,
    );
    return commit;
  }

  private backup(): void {
    try {
      this.cache.setItem(FORMAL_SAVE_KEY, this.current.exportRaw());
      this.options.onStatus?.('进度已保存到云端');
    } catch {
      this.options.onStatus?.('云端已保存，本地备份暂不可用');
    }
  }

  private extend(expiresAt: number): void {
    if (this.closed) return;
    this.leaseDeadline = Math.max(this.leaseDeadline, expiresAt);
    clearTimeout(this.expiryTimer);
    this.expiryTimer = setTimeout(() => this.lost(), Math.max(0, this.leaseDeadline - Date.now()));
  }

  private async heartbeat(): Promise<void> {
    if (this.closed || this.checking) return;
    this.checking = true;
    try {
      this.extend((await this.api.heartbeat(this.token)).leaseExpiresAt);
    } catch (error) {
      this.failure(error);
    } finally {
      this.checking = false;
    }
  }

  private failure(error: unknown): void {
    this.options.onStatus?.(error instanceof Error ? error.message : '云存档保存失败，请重试。');
    if (error instanceof CloudSaveError && (error.status === 401 || error.status === 409))
      this.lost();
  }

  private lost(): void {
    if (this.closed) return;
    this.close();
    this.options.onLost();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.expiryTimer);
    void this.api.release(this.token).catch(() => undefined);
  }
}
