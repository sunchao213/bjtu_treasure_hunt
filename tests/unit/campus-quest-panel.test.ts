import { describe, expect, it } from 'vitest';
import { CAMPUS_QUESTS } from '../../src/config/campus-quest-config';
import type { ItemInstance } from '../../src/shared/types/game';
import {
  campusQuestRequirements,
  canPreviewCampusQuest,
} from '../../src/modules/ui/campus-quest-panel';

const campusMementos = CAMPUS_QUESTS.find((task) => task.id === 'lin-zhixia-campus-mementos')!;
const minghuReview = CAMPUS_QUESTS.find((task) => task.id === 'gu-yanchuan-minghu-review')!;

function warehouse(itemIds: readonly string[]): ItemInstance[] {
  return itemIds.map((itemId, index) => ({
    instanceId: `warehouse-${index}`,
    itemId,
    origin: { kind: 'carry-in' },
  }));
}

describe('校园委托仓库需求展示', () => {
  it('按物品 ID 汇总同类库存并逐项返回当前数、需求数和缺口', () => {
    expect(
      campusQuestRequirements(
        campusMementos,
        warehouse(['school-badge', 'scratch-paper', 'scratch-paper', 'scratch-paper']),
      ),
    ).toEqual([
      { itemId: 'school-badge', name: '校训徽章', current: 1, required: 1, missing: 0 },
      { itemId: 'window-seat', name: '靠窗座凭证', current: 0, required: 1, missing: 1 },
      { itemId: 'scratch-paper', name: '草稿纸', current: 3, required: 1, missing: 0 },
    ]);
  });

  it('库存少一件时不能预览提交，刚好满足清单时可以打开确认清单', () => {
    expect(
      canPreviewCampusQuest(campusMementos, {
        warehouse: warehouse(['school-badge', 'scratch-paper']),
        currency: 0,
      }),
    ).toBe(false);
    expect(
      canPreviewCampusQuest(campusMementos, {
        warehouse: warehouse(['school-badge', 'window-seat', 'scratch-paper']),
        currency: 0,
      }),
    ).toBe(true);
  });

  it('筹备中的调查委托即使有库存也不能进入提交预览', () => {
    expect(
      canPreviewCampusQuest(minghuReview, {
        warehouse: warehouse(['hunter-binoculars']),
        currency: 0,
      }),
    ).toBe(false);
  });

  it('已归档委托不能重复预览提交', () => {
    expect(
      canPreviewCampusQuest(campusMementos, {
        warehouse: warehouse(['school-badge', 'window-seat', 'scratch-paper']),
        currency: 0,
        completedTaskIds: [campusMementos.id],
      }),
    ).toBe(false);
  });
});
