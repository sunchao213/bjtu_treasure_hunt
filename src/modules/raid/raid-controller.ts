import { COMBAT_RULES } from '../../config/combat-config';
import { EventBus } from '../../shared/events/game-events';
import type {
  ActionResult,
  FailureReason,
  InventoryPort,
  ItemDefinition,
  PlayerStatusEffects,
  RaidPhase,
  RaidResult,
  RaidRules,
  RaidView,
  RaidControllerPort,
  SavePort,
} from '../../shared/types/game';
import { calculateExtractionValue } from '../inventory/extraction-value';
import { isQuestComplete, QUEST_CHAPTER_ID } from '../quests/quest-service';

interface SlowEffectEntry {
  multiplier: number;
  untilMs: number;
  immunityMs: number;
}

/** A owns all phase changes. This controller contains no Phaser or DOM dependencies. */
export class RaidController implements RaidControllerPort {
  private phase: RaidPhase = 'preparing';
  private raidId: string | null = null;
  private startedAtMs = 0;
  private endedAtMs: number | null = null;
  private extractionStartedAtMs: number | null = null;
  private inZone = false;
  private health = 0;
  private speedMultiplier = 1;
  private speedMultiplierUntil = 0;
  private readonly slowEffects = new Map<string, SlowEffectEntry>();
  private readonly slowImmunities = new Map<string, number>();
  private tinnitusUntil = 0;
  private sonicPulseUntil = 0;
  private shield = 0;
  private shieldUntil = 0;
  private invulnerableUntil = 0;
  private isBusy = false;
  private saveError = false;
  private result: RaidResult | null = null;
  private steleInvestigated = false;
  private pausedAtMs: number | null = null;
  private readonly unsubscribe: () => void;
  private rules: RaidRules;
  private readonly rulesForRaid: () => RaidRules;
  private readonly definitions: Readonly<Record<string, ItemDefinition>>;

  constructor(
    private readonly inventory: InventoryPort,
    private readonly save: SavePort,
    private readonly bus: EventBus,
    rules: RaidRules | (() => RaidRules),
    definitions: Readonly<Record<string, ItemDefinition>>,
    private readonly clock: () => number = Date.now,
    private readonly newId: () => string = () => crypto.randomUUID(),
    private readonly questChapterId: () => string | null = () => QUEST_CHAPTER_ID,
    private readonly entryFee = 0,
  ) {
    this.rules = structuredClone(typeof rules === 'function' ? rules() : rules);
    this.rulesForRaid = typeof rules === 'function' ? rules : () => this.rules;
    this.definitions = structuredClone(definitions);
    this.health = this.rules.maxHealth;
    this.unsubscribe = bus.on('InventoryChanged', ({ raidId }) => {
      if (
        raidId === this.raidId &&
        this.phase === 'extracting' &&
        this.value() < this.rules.threshold
      ) {
        this.cancelExtraction();
      }
    });
  }

  async start(loadoutIds: readonly string[] = [], starterWeaponId?: string): Promise<ActionResult> {
    if (this.phase !== 'preparing' || this.isBusy) {
      return { ok: false, error: 'INVALID_STATE' };
    }
    if (starterWeaponId && this.definitions[starterWeaponId]?.kind !== 'weapon') {
      return { ok: false, error: 'INVALID_ITEM' };
    }
    this.rules = structuredClone(this.rulesForRaid());
    this.isBusy = true;
    this.saveError = false;
    const raidId = this.newId();
    try {
      const loadout = await this.save.beginRaid(
        raidId,
        loadoutIds,
        starterWeaponId ? 1 : 0,
        this.entryFee,
      );
      const starterWeapon = starterWeaponId
        ? [
            {
              instanceId: `${raidId}:starter:${starterWeaponId}`,
              itemId: starterWeaponId,
              origin: { kind: 'carry-in' as const },
            },
          ]
        : [];
      const primary =
        starterWeapon[0] ??
        loadout.find((item) => this.definitions[item.itemId]?.kind === 'weapon');
      this.inventory.begin(
        raidId,
        loadout.filter((item) => item.instanceId !== primary?.instanceId),
        primary ? { primary } : {},
      );
      this.raidId = raidId;
      this.steleInvestigated = false;
      this.health = this.rules.maxHealth;
      this.speedMultiplier = 1;
      this.speedMultiplierUntil = 0;
      this.clearStatusEffects();
      this.shield = 0;
      this.shieldUntil = 0;
      this.invulnerableUntil = 0;
      this.startedAtMs = this.clock();
      this.endedAtMs = null;
      this.phase = 'active';
      return { ok: true, value: undefined };
    } catch (error) {
      this.saveError = true;
      return {
        ok: false,
        error:
          error instanceof Error && error.message === 'INSUFFICIENT_FUNDS'
            ? 'INSUFFICIENT_FUNDS'
            : 'SAVE_FAILED',
      };
    } finally {
      this.isBusy = false;
    }
  }

  getView(): RaidView {
    const rules = this.phase === 'preparing' ? this.rulesForRaid() : this.rules;
    return {
      raidId: this.raidId,
      phase: this.phase,
      health: this.health,
      remainingMs: this.phase === 'preparing' ? rules.durationMs : this.remaining(),
      value: this.result?.value ?? this.value(),
      threshold: rules.threshold,
      inExtractionZone: this.inZone,
      extractionProgress:
        this.extractionStartedAtMs === null
          ? 0
          : Math.min(
              1,
              Math.max(
                0,
                (this.clock() - this.extractionStartedAtMs) / this.rules.extractionDurationMs,
              ),
            ),
      isBusy: this.isBusy,
      saveError: this.saveError,
      steleInvestigated: this.steleInvestigated,
      statusEffects: this.getStatusEffects(),
      result: structuredClone(this.result),
    };
  }

  setExtractionPresence(isInside: boolean): void {
    this.inZone = isInside;
    if (!isInside) {
      this.cancelExtraction();
    }
  }

  isPaused(): boolean {
    return this.pausedAtMs !== null;
  }

  pause(): void {
    this.tick();
    if (!this.playable()) {
      return;
    }
    this.cancelExtraction();
    this.pausedAtMs = this.clock();
  }

  resume(): void {
    if (this.pausedAtMs === null) {
      return;
    }
    const pausedDuration = Math.max(0, this.clock() - this.pausedAtMs);
    this.startedAtMs += pausedDuration;
    if (this.speedMultiplierUntil > 0) this.speedMultiplierUntil += pausedDuration;
    if (this.shieldUntil > 0) this.shieldUntil += pausedDuration;
    if (this.invulnerableUntil > 0) this.invulnerableUntil += pausedDuration;
    if (this.tinnitusUntil > 0) this.tinnitusUntil += pausedDuration;
    if (this.sonicPulseUntil > 0) this.sonicPulseUntil += pausedDuration;
    for (const entry of this.slowEffects.values()) {
      entry.untilMs += pausedDuration;
    }
    for (const [source, until] of this.slowImmunities) {
      this.slowImmunities.set(source, until + pausedDuration);
    }
    this.pausedAtMs = null;
  }

  startExtraction(): ActionResult {
    this.tick();
    if (this.phase !== 'active' || this.isPaused()) {
      return { ok: false, error: 'INVALID_STATE' };
    }
    if (!this.inZone) {
      return { ok: false, error: 'NOT_IN_RANGE' };
    }
    if (this.value() < this.rules.threshold) {
      return { ok: false, error: 'VALUE_TOO_LOW' };
    }
    this.phase = 'extracting';
    this.extractionStartedAtMs = this.clock();
    if (this.raidId) {
      this.bus.emit('ExtractionStarted', { raidId: this.raidId });
    }
    return { ok: true, value: undefined };
  }

  cancelExtraction(): void {
    if (this.phase === 'extracting') {
      this.phase = 'active';
    }
    this.extractionStartedAtMs = null;
  }

  applyDamage(amount: number): void {
    if (!this.playable() || !Number.isFinite(amount) || amount <= 0) {
      return;
    }
    if (this.clock() < this.invulnerableUntil) return;
    const activeShield = this.clock() < this.shieldUntil ? this.shield : 0;
    if (activeShield > 0) {
      const absorbed = Math.min(activeShield, amount);
      this.shield -= absorbed;
      if (this.raidId) {
        this.bus.emit('ShieldAbsorbed', {
          raidId: this.raidId,
          amount: absorbed,
          remaining: this.shield,
        });
      }
      amount -= absorbed;
      if (amount <= 0) return;
    }
    this.health = Math.max(0, this.health - amount);
    this.cancelExtraction();
    if (this.raidId) {
      this.bus.emit('DamageTaken', { raidId: this.raidId, amount, health: this.health });
    }
    this.tick();
  }

  heal(amount: number): boolean {
    if (!this.playable() || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    if (this.health >= this.rules.maxHealth) {
      return false;
    }
    this.health = Math.min(this.rules.maxHealth, this.health + amount);
    return true;
  }

  private effectiveNow(): number {
    return this.pausedAtMs ?? this.clock();
  }

  private clearStatusEffects(): void {
    this.slowEffects.clear();
    this.slowImmunities.clear();
    this.tinnitusUntil = 0;
    this.sonicPulseUntil = 0;
  }

  private pruneStatusEffects(now: number): void {
    for (const [source, entry] of this.slowEffects) {
      if (now >= entry.untilMs) {
        if (entry.immunityMs > 0) {
          const immuneUntil = entry.untilMs + entry.immunityMs;
          const prev = this.slowImmunities.get(source) ?? 0;
          if (immuneUntil > prev) {
            this.slowImmunities.set(source, immuneUntil);
          }
        }
        this.slowEffects.delete(source);
      }
    }
    for (const [source, immuneUntil] of this.slowImmunities) {
      if (now >= immuneUntil) {
        this.slowImmunities.delete(source);
      }
    }
    if (this.tinnitusUntil > 0 && now >= this.tinnitusUntil) {
      this.tinnitusUntil = 0;
    }
    if (this.sonicPulseUntil > 0 && now >= this.sonicPulseUntil) {
      this.sonicPulseUntil = 0;
    }
  }

  private activeBoostMultiplier(now: number): number {
    if (this.speedMultiplierUntil > 0 && now >= this.speedMultiplierUntil) {
      this.speedMultiplier = 1;
      this.speedMultiplierUntil = 0;
    }
    return this.speedMultiplier;
  }

  private activeSlowMultiplier(now: number): number {
    this.pruneStatusEffects(now);
    let strongest = 1;
    for (const entry of this.slowEffects.values()) {
      if (entry.multiplier < strongest) {
        strongest = entry.multiplier;
      }
    }
    return strongest;
  }

  private getStatusEffects(): PlayerStatusEffects {
    const now = this.effectiveNow();
    this.pruneStatusEffects(now);
    let slowRemainingMs = 0;
    let slowMultiplier = 1;
    for (const entry of this.slowEffects.values()) {
      slowRemainingMs = Math.max(slowRemainingMs, entry.untilMs - now);
      if (entry.multiplier < slowMultiplier) {
        slowMultiplier = entry.multiplier;
      }
    }
    let slowImmuneRemainingMs = 0;
    for (const immuneUntil of this.slowImmunities.values()) {
      slowImmuneRemainingMs = Math.max(slowImmuneRemainingMs, immuneUntil - now);
    }
    return {
      slowRemainingMs,
      slowMultiplier,
      slowImmuneRemainingMs,
      tinnitusRemainingMs: Math.max(0, this.tinnitusUntil - now),
      sonicPulseRemainingMs: Math.max(0, this.sonicPulseUntil - now),
    };
  }

  getMoveSpeedMultiplier(): number {
    const now = this.effectiveNow();
    return this.activeBoostMultiplier(now) * this.activeSlowMultiplier(now);
  }

  isInvulnerable(): boolean {
    return this.effectiveNow() < this.invulnerableUntil;
  }

  applySlow(
    multiplier: number,
    durationMs: number,
    options?: { readonly source?: string; readonly immunityMs?: number },
  ): boolean {
    if (
      !this.playable() ||
      !Number.isFinite(multiplier) ||
      multiplier <= 0 ||
      multiplier >= 1 ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0
    ) {
      return false;
    }
    const now = this.clock();
    this.pruneStatusEffects(now);
    const source = options?.source ?? 'default';
    if ((this.slowImmunities.get(source) ?? 0) > now) {
      return false;
    }
    const immunityMs = Math.max(0, options?.immunityMs ?? 0);
    // Repeat hits from the same source refresh duration instead of adding remaining time.
    this.slowEffects.set(source, {
      multiplier,
      untilMs: now + durationMs,
      immunityMs,
    });
    return true;
  }

  applyTinnitus(durationMs: number): boolean {
    if (!this.playable() || !Number.isFinite(durationMs) || durationMs <= 0) {
      return false;
    }
    // Repeat hits refresh tinnitus duration without stacking time.
    this.tinnitusUntil = this.clock() + durationMs;
    return true;
  }

  applySoundWaveEffect(): { readonly slowed: boolean; readonly tinnitus: boolean } {
    if (!this.playable() || this.isInvulnerable()) {
      return { slowed: false, tinnitus: false };
    }
    const rules = COMBAT_RULES.enemy.amplifier;
    const slowed = this.applySlow(rules.slowMultiplier, rules.slowDurationMs, {
      source: 'sound-wave',
      immunityMs: rules.slowImmunityMs,
    });
    const tinnitus = this.applyTinnitus(rules.tinnitusDurationMs);
    this.sonicPulseUntil = this.clock() + rules.pulseFeedbackMs;
    return { slowed, tinnitus };
  }

  activateInvulnerability(durationMs: number): boolean {
    if (!this.playable() || !Number.isFinite(durationMs) || durationMs <= 0) return false;
    this.invulnerableUntil = Math.max(this.invulnerableUntil, this.clock() + durationMs);
    return true;
  }

  setSpeedMultiplier(multiplier: number): boolean {
    if (!this.playable() || !Number.isFinite(multiplier) || multiplier <= 0) return false;
    this.speedMultiplier = multiplier;
    this.speedMultiplierUntil = 0;
    return true;
  }

  activateSpeedBoost(multiplier: number, durationMs: number): boolean {
    if (
      !this.playable() ||
      !Number.isFinite(multiplier) ||
      multiplier <= 0 ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0
    ) {
      return false;
    }
    if (this.activeBoostMultiplier(this.clock()) >= multiplier) return false;
    this.speedMultiplier = multiplier;
    this.speedMultiplierUntil = this.clock() + durationMs;
    return true;
  }

  activateShield(amount: number, durationMs: number): boolean {
    if (
      !this.playable() ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0
    ) {
      return false;
    }
    if (this.clock() >= this.shieldUntil) this.shield = 0;
    this.shield = Math.max(this.shield, amount);
    this.shieldUntil = Math.max(this.shieldUntil, this.clock() + durationMs);
    return true;
  }

  investigateStele(): boolean {
    if (
      !this.playable() ||
      this.steleInvestigated ||
      !this.raidId ||
      !this.inventory
        .getCarriedItems()
        .some(
          (item) =>
            item.itemId === 'torn-notebook' &&
            item.origin.kind === 'raid-loot' &&
            item.origin.obtainedInRaidId === this.raidId,
        )
    ) {
      return false;
    }
    this.steleInvestigated = true;
    return true;
  }

  tick(): void {
    if (!this.playable()) {
      return;
    }
    // Death and timeout are evaluated before extraction completion, including the exact boundary.
    if (this.health <= 0) {
      this.end('death');
      return;
    }
    if (this.remaining() <= 0) {
      this.end('timeout');
      return;
    }
    if (this.phase !== 'extracting') {
      return;
    }
    if (!this.inZone || this.value() < this.rules.threshold) {
      this.cancelExtraction();
      return;
    }
    if (
      this.extractionStartedAtMs !== null &&
      this.clock() - this.extractionStartedAtMs >= this.rules.extractionDurationMs
    ) {
      this.end(null);
    }
  }

  abandon(): void {
    if (this.playable()) {
      this.end('abandoned');
    }
  }

  async retrySettlement(): Promise<void> {
    if (this.phase !== 'settling' || !this.result || this.isBusy) {
      return;
    }
    this.isBusy = true;
    this.saveError = false;
    try {
      await this.save.finalizeRaid(structuredClone(this.result));
      this.phase = this.result.outcome;
      this.bus.emit('RaidEnded', structuredClone(this.result));
    } catch {
      this.saveError = true;
    } finally {
      this.isBusy = false;
    }
  }

  prepareNext(): boolean {
    if (this.phase !== 'success' && this.phase !== 'failed') {
      return false;
    }
    this.phase = 'preparing';
    this.raidId = null;
    this.result = null;
    this.steleInvestigated = false;
    this.pausedAtMs = null;
    this.inZone = false;
    this.extractionStartedAtMs = null;
    this.health = this.rules.maxHealth;
    this.speedMultiplier = 1;
    this.speedMultiplierUntil = 0;
    this.clearStatusEffects();
    this.invulnerableUntil = 0;
    this.shield = 0;
    this.shieldUntil = 0;
    this.inventory.clear();
    return true;
  }

  dispose(): void {
    this.unsubscribe();
  }
  private playable(): boolean {
    return !this.isPaused() && (this.phase === 'active' || this.phase === 'extracting');
  }
  private remaining(): number {
    return Math.max(
      0,
      this.rules.durationMs -
        ((this.endedAtMs ?? this.pausedAtMs ?? this.clock()) - this.startedAtMs),
    );
  }
  private value(): number {
    return this.raidId
      ? calculateExtractionValue(
          this.inventory.getCarriedItems(),
          this.raidId,
          this.definitions,
          this.rules.values,
        )
      : 0;
  }
  private end(reason: FailureReason | null): void {
    if (!this.playable() || !this.raidId) {
      return;
    }
    this.endedAtMs = this.clock();
    const carriedItems = this.inventory.getCarriedItems();
    this.result = {
      raidId: this.raidId,
      outcome: reason ? 'failed' : 'success',
      reason,
      items: reason
        ? []
        : carriedItems.filter((item) => !item.instanceId.startsWith(`${this.raidId}:starter:`)),
      value: this.value(),
      questComplete:
        !reason &&
        isQuestComplete(carriedItems, this.raidId, this.questChapterId(), this.steleInvestigated),
    };
    this.phase = 'settling';
    this.extractionStartedAtMs = null;
    this.clearStatusEffects();
    void this.retrySettlement();
  }
}
