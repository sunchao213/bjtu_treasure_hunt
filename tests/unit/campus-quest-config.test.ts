import { describe, expect, it } from 'vitest';
import { ITEM_DEFINITIONS } from '../../src/config/game-config';
import {
  CAMPUS_QUEST_NPCS,
  CAMPUS_QUESTS,
  CAMPUS_QUEST_RULES,
  campusQuestById,
} from '../../src/config/campus-quest-config';

describe('校园委托 V2.1 配置', () => {
  it('只开放 8 条纯提交委托，并把 6 条调查委托留作筹备中', () => {
    expect(CAMPUS_QUESTS).toHaveLength(14);
    expect(CAMPUS_QUEST_NPCS).toHaveLength(7);
    expect(
      CAMPUS_QUESTS.filter((task) => task.type === 'pure_delivery' && task.enabled),
    ).toHaveLength(8);
    expect(
      CAMPUS_QUESTS.filter((task) => task.type === 'investigate_delivery' && !task.enabled),
    ).toHaveLength(6);
    expect(CAMPUS_QUESTS.every((task) => !task.repeatable)).toBe(true);
    expect(
      CAMPUS_QUESTS.filter((task) => task.enabled).every((task) => task.type === 'pure_delivery'),
    ).toBe(true);
  });

  it('按 V2.1 固定任务 ID、标题和交子奖励配置 8 条可用委托', () => {
    expect(
      CAMPUS_QUESTS.filter((task) => task.enabled).map(({ id, title, rewardCurrency }) => [
        id,
        title,
        rewardCurrency,
      ]),
    ).toEqual([
      ['lin-zhixia-campus-mementos', '校园纪念物', 140],
      ['lin-zhixia-library-view', '特别的书桌视野', 260],
      ['zhou-yuan-observation-equipment', '观察设备借用', 260],
      ['zhou-yuan-old-collection-record', '旧物收藏记录', 420],
      ['shen-wenqing-campus-exhibition', '校园纪念展', 180],
      ['shen-wenqing-ginkgo-register', '银杏标本登记', 480],
      ['chen-shifu-old-warehouse-cleanup', '旧仓库清理', 120],
      ['chen-shifu-lost-property-return', '失物归位', 160],
    ]);
  });

  it('以稳定物品 ID 引用现有收藏品，且纯提交满足至少 3 件、2 种', () => {
    for (const task of CAMPUS_QUESTS) {
      expect(new Set(task.deliveryItems.map((item) => item.itemId)).size).toBe(
        task.deliveryItems.length,
      );
      for (const item of task.deliveryItems) {
        expect(ITEM_DEFINITIONS[item.itemId]?.kind).toBe('collectible');
        expect(Number.isSafeInteger(item.count)).toBe(true);
        expect(item.count).toBeGreaterThan(0);
      }
      if (task.type === 'pure_delivery') {
        expect(
          task.deliveryItems.reduce((count, item) => count + item.count, 0),
        ).toBeGreaterThanOrEqual(CAMPUS_QUEST_RULES.minimumPureDeliveryItemCount);
        expect(new Set(task.deliveryItems.map((item) => item.itemId)).size).toBeGreaterThanOrEqual(
          CAMPUS_QUEST_RULES.minimumPureDeliveryKinds,
        );
        expect(task.rewardTrust).toBe(1);
      } else {
        expect(task.enabled).toBe(false);
        expect(task.investigationEventId).toBeTruthy();
        expect(task.rewardTrust).toBe(2);
      }
    }
  });

  it('不存在名称匹配回退，未知任务 ID 返回 null', () => {
    expect(campusQuestById('lin-zhixia-campus-mementos')?.deliveryItems[1]).toEqual({
      itemId: 'window-seat',
      count: 1,
    });
    expect(campusQuestById('not-a-campus-task')).toBeNull();
  });
});
