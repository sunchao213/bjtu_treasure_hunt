import { describe, expect, it } from 'vitest';
import type { ItemInstance } from '../../src/shared/types/game';
import { warehouseTotalValue } from '../../src/modules/ui/warehouse-panel';

const item = (instanceId: string, itemId: string): ItemInstance => ({
  instanceId,
  itemId,
  origin: { kind: 'carry-in' },
});

describe('warehouse panel total value', () => {
  it('drops carried instances from the warehouse total and restores them when returned', () => {
    const items = [item('break-hammer', 'window-breaker'), item('badge', 'school-badge')];
    const carried = new Set<string>();

    expect(warehouseTotalValue(items, carried)).toBe(115);
    carried.add('break-hammer');
    expect(warehouseTotalValue(items, carried)).toBe(25);
    carried.delete('break-hammer');
    expect(warehouseTotalValue(items, carried)).toBe(115);
  });
});
