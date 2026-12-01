export type Rarity = 'pending' | 'common' | 'uncommon' | 'epic' | 'legendary';

export interface ItemDefinition {
  readonly itemId: string;
  readonly name: string;
  readonly rarity: Rarity;
  readonly kind: 'collectible' | 'healing' | 'quest' | 'weapon' | 'utility';
  /** Extraction value override; null marks a value that is still pending. */
  readonly value?: number | null;
  /** Number of raid bag slots occupied by one instance. */
  readonly bagSlots?: number;
  /** Purchase price in the persistent warehouse currency. */
  readonly price?: number;
}

export type ItemOrigin =
  | { readonly kind: 'carry-in'; readonly source?: 'exploration' | 'purchase' }
  | { readonly kind: 'raid-loot'; readonly obtainedInRaidId: string };

export type EquipmentSlot = 'primary' | 'secondary';

export interface ItemInstance {
  readonly instanceId: string;
  readonly itemId: string;
  readonly origin: ItemOrigin;
}

/** 信箱里的一封信：只承载「仓库装不下的补发物资」，领完即删除。 */
export interface MailItem {
  readonly mailId: string;
  readonly title: string;
  readonly body: string;
  readonly createdAt: number;
  /** 因哪一局撤离爆仓而补发；旧迁移件为空 */
  readonly sourceRaidId?: string;
  readonly attachments: readonly ItemInstance[];
}

export interface MailClaimResult {
  /** 本次真正放进仓库的件数 */
  readonly moved: number;
  /** 仍留在信箱、等仓库腾出格子的件数 */
  readonly remaining: number;
}

/** One server-delivered campaign message and its one-time currency reward status. */
export interface CampaignMail {
  readonly mailId: string;
  readonly title: string;
  readonly body: string;
  readonly rewardCurrency: number;
  readonly createdAtMs: number;
  readonly claimed: boolean;
}

export interface RaidRules {
  readonly threshold: number;
  readonly durationMs: number;
  readonly extractionDurationMs: number;
  readonly searchDurationMs: number;
  readonly maxHealth: number;
  readonly bagCapacity: number;
  readonly values: Readonly<Record<Rarity, number>>;
}

export type RaidPhase = 'preparing' | 'active' | 'extracting' | 'settling' | 'success' | 'failed';
export type FailureReason = 'death' | 'timeout' | 'abandoned' | 'interrupted';
export type ErrorCode =
  | 'VALUE_TOO_LOW'
  | 'NOT_IN_RANGE'
  | 'INVALID_STATE'
  | 'INVENTORY_FULL'
  | 'ITEM_NOT_FOUND'
  | 'ITEM_NOT_USABLE'
  | 'ITEM_ALREADY_EQUIPPED'
  | 'EQUIPMENT_SLOT_OCCUPIED'
  | 'BAG_FULL'
  | 'INVALID_ITEM'
  | 'UNKNOWN_ITEM'
  | 'INSUFFICIENT_FUNDS'
  | 'WAREHOUSE_FULL'
  | 'SAVE_FAILED';
export type ActionResult<T = undefined> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ErrorCode };

export interface RaidResult {
  readonly raidId: string;
  readonly outcome: 'success' | 'failed';
  readonly reason: FailureReason | null;
  readonly items: readonly ItemInstance[];
  readonly value: number;
  readonly questComplete?: boolean;
}

export interface PlayerStatusEffects {
  readonly slowRemainingMs: number;
  readonly slowMultiplier: number;
  readonly slowImmuneRemainingMs: number;
  readonly tinnitusRemainingMs: number;
  readonly sonicPulseRemainingMs: number;
}

export interface RaidView {
  readonly raidId: string | null;
  readonly phase: RaidPhase;
  readonly health: number;
  readonly remainingMs: number;
  readonly value: number;
  readonly threshold: number;
  readonly inExtractionZone: boolean;
  readonly extractionProgress: number;
  readonly isBusy: boolean;
  readonly saveError: boolean;
  readonly steleInvestigated: boolean;
  readonly statusEffects?: PlayerStatusEffects;
  readonly result: RaidResult | null;
}

export interface RaidControllerPort {
  getView(): RaidView;
  isPaused(): boolean;
  pause(): void;
  resume(): void;
  start(loadoutIds?: readonly string[], starterWeaponId?: string): Promise<ActionResult>;
  startExtraction(): ActionResult;
  abandon(): void;
  prepareNext(): boolean;
  retrySettlement(): Promise<void>;
  heal(amount: number): boolean;
  getMoveSpeedMultiplier(): number;
  setSpeedMultiplier(multiplier: number): boolean;
  activateSpeedBoost(multiplier: number, durationMs: number): boolean;
  activateShield(amount: number, durationMs: number): boolean;
  activateInvulnerability(durationMs: number): boolean;
  isInvulnerable?(): boolean;
  applySlow?(
    multiplier: number,
    durationMs: number,
    options?: { readonly source?: string; readonly immunityMs?: number },
  ): boolean;
  applyTinnitus?(durationMs: number): boolean;
  applySoundWaveEffect?(): { readonly slowed: boolean; readonly tinnitus: boolean };
  applyDamage(amount: number): void;
  cancelExtraction(): void;
  setExtractionPresence(isInside: boolean): void;
  investigateStele(): boolean;
  tick(): void;
  dispose(): void;
}

export interface InventoryClientPort extends InventoryPort {
  consumeHealing(instanceId: string, applyEffect: () => boolean): ActionResult<ItemInstance>;
  consumeUtility(instanceId: string, applyEffect: () => boolean): ActionResult<ItemInstance>;
}

/** B replaces the reference inventory behind this port; never expose mutable arrays. */
export interface InventoryPort {
  begin(
    raidId: string,
    loadout: readonly ItemInstance[],
    equipment?: Readonly<Partial<Record<EquipmentSlot, ItemInstance>>>,
  ): void;
  getCarriedItems(): readonly ItemInstance[];
  getEquipment(): Readonly<Partial<Record<EquipmentSlot, ItemInstance>>>;
  equip(instanceId: string, slotId: EquipmentSlot): ActionResult;
  unequip(slotId: EquipmentSlot): ActionResult<ItemInstance>;
  consumeHealing(instanceId: string, applyEffect: () => boolean): ActionResult<ItemInstance>;
  addLoot(item: ItemInstance): ActionResult;
  remove(instanceId: string): ActionResult<ItemInstance>;
  clear(): void;
}

/** Persist begin before play, and acknowledge settlement before reporting success. */
export interface SavePort {
  beginRaid(
    raidId: string,
    loadoutIds: readonly string[],
    reservedSlots?: number,
    entryFee?: number,
  ): Promise<readonly ItemInstance[]>;
  finalizeRaid(result: RaidResult): Promise<void>;
  unlockChapter(chapterId: string): Promise<void>;
  purchaseItem?(itemId: string): ActionResult<ItemInstance> | Promise<ActionResult<ItemInstance>>;
  /** 仓库界面拖拽互换/一键整理后落盘：按给定 instanceId 顺序重排 warehouse 数组（一格一件） */
  reorderWarehouse?(instanceIds: readonly string[]): void | Promise<void>;
  /** 领取信箱附件：仓库满时只放得下多少放多少，其余留在信里；传 null 为全部领取 */
  claimMail?(mailId: string | null): MailClaimResult | Promise<MailClaimResult>;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Rect extends Point {
  readonly width: number;
  readonly height: number;
}
