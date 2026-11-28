import type { FormalSaveData } from './persistent-save';
import type { CampaignMail } from '../../shared/types/game';

export interface CampaignMailClaimReply {
  readonly mail: CampaignMail;
  readonly data: FormalSaveData;
  readonly revision: number;
  readonly leaseExpiresAt: number;
  readonly alreadyClaimed: boolean;
}

export interface CloudSnapshot {
  readonly data: FormalSaveData | null;
  readonly revision: number;
  readonly leaseToken: string;
  readonly leaseExpiresAt: number;
}
export interface CloudCommit {
  readonly revision: number;
  readonly leaseExpiresAt: number;
}
export interface CloudSaveApi {
  open(): Promise<CloudSnapshot>;
  write(token: string, revision: number, data: FormalSaveData): Promise<CloudCommit>;
  heartbeat(token: string): Promise<{ readonly leaseExpiresAt: number }>;
  release(token: string): Promise<void>;
  listCampaignMail?(): Promise<CampaignMail[]>;
  claimCampaignMail?(
    token: string,
    revision: number,
    mailId: string,
  ): Promise<CampaignMailClaimReply>;
}
export class CloudSaveError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class HttpCloudSaveApi implements CloudSaveApi {
  constructor(
    private readonly clientId: string,
    private readonly request: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {}

  async open(): Promise<CloudSnapshot> {
    const body = await this.post('/open', { clientId: this.clientId });
    if (
      !this.validCommit(body) ||
      typeof body.leaseToken !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(body.leaseToken) ||
      !('data' in body)
    ) {
      throw new Error('云存档响应无效，请稍后重试。');
    }
    return body as unknown as CloudSnapshot;
  }

  async write(leaseToken: string, revision: number, data: FormalSaveData): Promise<CloudCommit> {
    const body = await this.post('', { leaseToken, revision, data });
    if (!this.validCommit(body) || body.revision !== revision + 1)
      throw new Error('云存档版本响应无效，请刷新读取最新进度。');
    return body as unknown as CloudCommit;
  }

  async heartbeat(leaseToken: string): Promise<{ readonly leaseExpiresAt: number }> {
    const body = await this.post('/heartbeat', { leaseToken });
    if (
      typeof body.leaseExpiresAt !== 'number' ||
      !Number.isSafeInteger(body.leaseExpiresAt) ||
      body.leaseExpiresAt <= Date.now()
    )
      throw new Error('云存档占用已过期，请刷新。');
    return { leaseExpiresAt: body.leaseExpiresAt };
  }

  async release(leaseToken: string): Promise<void> {
    await this.post('/release', { leaseToken }, true);
  }

  async listCampaignMail(): Promise<CampaignMail[]> {
    let response: Response;
    try {
      response = await this.request('/api/campaign-mail', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new CloudSaveError('无法连接邮件服务，请检查网络后重试。', 0);
    }
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new CloudSaveError('无法读取活动邮件，请重新登录后重试。', response.status);
    if (!Array.isArray(value) || !value.every(isCampaignMail))
      throw new Error('活动邮件响应无效，请刷新后重试。');
    return value;
  }

  async claimCampaignMail(
    leaseToken: string,
    revision: number,
    mailId: string,
  ): Promise<CampaignMailClaimReply> {
    let response: Response;
    try {
      response = await this.request(`/api/campaign-mail/${encodeURIComponent(mailId)}/claim`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Game-Request': '1' },
        body: JSON.stringify({ leaseToken, revision }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new CloudSaveError('无法连接邮件服务，请检查网络后重试。', 0);
    }
    const value: unknown = await response.json().catch(() => null);
    const record = isRecord(value) ? value : {};
    if (!response.ok)
      throw new CloudSaveError(
        typeof record.message === 'string' ? record.message : '邮件奖励领取失败，请稍后重试。',
        response.status,
      );
    if (
      !isCampaignMail(record.mail) ||
      !isRecord(record.data) ||
      typeof record.revision !== 'number' ||
      !Number.isSafeInteger(record.revision) ||
      typeof record.leaseExpiresAt !== 'number' ||
      !Number.isSafeInteger(record.leaseExpiresAt) ||
      record.leaseExpiresAt <= Date.now() ||
      typeof record.alreadyClaimed !== 'boolean'
    ) {
      throw new Error('邮件领取响应无效，请刷新后重试。');
    }
    return record as unknown as CampaignMailClaimReply;
  }

  private validCommit(body: Record<string, unknown>): boolean {
    return (
      typeof body.revision === 'number' &&
      Number.isSafeInteger(body.revision) &&
      body.revision >= 0 &&
      typeof body.leaseExpiresAt === 'number' &&
      Number.isSafeInteger(body.leaseExpiresAt) &&
      body.leaseExpiresAt > Date.now()
    );
  }

  private async post(
    path: string,
    body: object,
    keepalive = false,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.request(`/api/save${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        keepalive,
        headers: { 'Content-Type': 'application/json', 'X-Game-Request': '1' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new CloudSaveError('无法连接云存档，请检查网络后重试。', 0);
    }
    if (response.status === 204) return {};
    const value: unknown = await response.json().catch(() => null);
    const record =
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
    if (!response.ok)
      throw new CloudSaveError(
        typeof record.message === 'string' ? record.message : '无法读取云存档，请重新登录后重试。',
        response.status,
      );
    return record;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCampaignMail(value: unknown): value is CampaignMail {
  return (
    isRecord(value) &&
    typeof value.mailId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    typeof value.rewardCurrency === 'number' &&
    Number.isSafeInteger(value.rewardCurrency) &&
    value.rewardCurrency > 0 &&
    typeof value.createdAtMs === 'number' &&
    Number.isSafeInteger(value.createdAtMs) &&
    typeof value.claimed === 'boolean'
  );
}
