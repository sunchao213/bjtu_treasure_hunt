import { ITEM_DEFINITIONS } from './game-config';
import type { CampusInvestigationSite } from './campus-investigations';

export type CampusQuestType = 'pure_delivery' | 'investigate_delivery';

export interface CampusQuestNpc {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

export interface CampusQuestItemRequirement {
  readonly itemId: string;
  readonly count: number;
}

export interface CampusQuestDefinition {
  readonly id: string;
  readonly issuerId: string;
  readonly type: CampusQuestType;
  readonly title: string;
  readonly description: string;
  readonly deliveryItems: readonly CampusQuestItemRequirement[];
  readonly rewardCurrency: number;
  readonly rewardTrust: number;
  readonly repeatable: false;
  /** V2.1: pure delivery is enabled; investigation delivery stays visible but disabled. */
  readonly enabled: boolean;
  /** V2.2 event key; present only on investigation tasks. */
  readonly investigationEventId?: CampusInvestigationSite['id'];
}

export const CAMPUS_QUEST_RULES = {
  version: '2.1',
  minimumPureDeliveryItemCount: 3,
  minimumPureDeliveryKinds: 2,
  pureDeliveryTrustReward: 1,
  investigationDeliveryTrustReward: 2,
} as const;

export const CAMPUS_QUEST_NPCS: readonly CampusQuestNpc[] = [
  { id: 'lin-zhixia', name: '林知夏', role: '大二 · 新闻传播' },
  { id: 'zhou-yuan', name: '周予安', role: '大三 · 计算机' },
  { id: 'shen-wenqing', name: '沈文清', role: '教师 · 校史整理' },
  { id: 'chen-shifu', name: '陈师傅', role: '校园工作人员 · 旧仓库' },
  { id: 'gu-yanchuan', name: '顾言川', role: '大四 · 历史相关 · 互助组' },
  { id: 'tang-kexin', name: '唐可欣', role: '大二 · 地理信息相关 · 互助组' },
  { id: 's-0', name: 'S-0', role: '身份未知 · 匿名委托者' },
];

/**
 * V2.1 task source of truth. Item requirements use the stable item IDs from game-config.ts;
 * display names always come from ITEM_DEFINITIONS so copy edits cannot break inventory checks.
 */
export const CAMPUS_QUESTS: readonly CampusQuestDefinition[] = [
  {
    id: 'lin-zhixia-campus-mementos',
    issuerId: 'lin-zhixia',
    type: 'pure_delivery',
    title: '校园纪念物',
    description:
      '最近在整理自己的校园相册，发现里面全是风景照，反而没什么真正能代表校园生活的东西。如果你能帮我找一些有意思的小物件就好了！我想把它们整理成一本特别的校园纪念册。',
    deliveryItems: [
      { itemId: 'school-badge', count: 1 },
      { itemId: 'window-seat', count: 1 },
      { itemId: 'scratch-paper', count: 1 },
    ],
    rewardCurrency: 140,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'lin-zhixia-library-view',
    issuerId: 'lin-zhixia',
    type: 'pure_delivery',
    title: '特别的书桌视野',
    description:
      '我翻旧照片的时候，发现有几张图书馆的照片特别有意思。听说以前有些同学很会找靠窗的位置，我想收集一些相关的小物件，试着还原当时的校园生活。',
    deliveryItems: [
      { itemId: 'library-reward-ticket', count: 2 },
      { itemId: 'window-seat', count: 1 },
    ],
    rewardCurrency: 260,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'zhou-yuan-observation-equipment',
    issuerId: 'zhou-yuan',
    type: 'pure_delivery',
    title: '观察设备借用',
    description:
      '最近想做一次简单的校园环境观察，手头的设备不太齐全。听说有些旧设备还能正常使用，如果能帮我找到合适的观察工具和记录材料，应该就够用了。',
    deliveryItems: [
      { itemId: 'hunter-binoculars', count: 1 },
      { itemId: 'scratch-paper', count: 2 },
    ],
    rewardCurrency: 260,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'zhou-yuan-old-collection-record',
    issuerId: 'zhou-yuan',
    type: 'pure_delivery',
    title: '旧物收藏记录',
    description:
      '我最近在整理一些旧物，想给它们建立一份简单的收藏记录。有些东西虽然已经用不上了，但保存得还不错，正好可以作为整理样本。',
    deliveryItems: [
      { itemId: 'david-head-statue', count: 1 },
      { itemId: 'half-eraser', count: 2 },
    ],
    rewardCurrency: 420,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'shen-wenqing-campus-exhibition',
    issuerId: 'shen-wenqing',
    type: 'pure_delivery',
    title: '校园纪念展',
    description:
      '学校近期准备整理一批校园纪念物，作为后续展示的素材。现有藏品还不够丰富，希望能补充一些具有校园特色的小物件，让展览内容更加完整。',
    deliveryItems: [
      { itemId: 'school-badge', count: 2 },
      { itemId: 'window-seat', count: 1 },
      { itemId: 'scratch-paper', count: 1 },
    ],
    rewardCurrency: 180,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'shen-wenqing-ginkgo-register',
    issuerId: 'shen-wenqing',
    type: 'pure_delivery',
    title: '银杏标本登记',
    description:
      '最近正在整理校园植物相关的资料，准备补充一批银杏标本。除了叶片本身，还需要一些纸张和简单的整理用品，方便后续进行登记与保存。',
    deliveryItems: [
      { itemId: 'strange-veined-ginkgo-leaf', count: 1 },
      { itemId: 'scratch-paper', count: 2 },
      { itemId: 'half-eraser', count: 1 },
    ],
    rewardCurrency: 480,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'chen-shifu-old-warehouse-cleanup',
    issuerId: 'chen-shifu',
    type: 'pure_delivery',
    title: '旧仓库清理',
    description:
      '最近准备整理一下旧仓库，里面堆了不少以前留下来的杂物。有些纸张和小工具还能继续用，正好可以趁这次清理出来，省得一直占地方。',
    deliveryItems: [
      { itemId: 'scratch-paper', count: 2 },
      { itemId: 'half-eraser', count: 2 },
      { itemId: 'window-seat', count: 1 },
    ],
    rewardCurrency: 120,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'chen-shifu-lost-property-return',
    issuerId: 'chen-shifu',
    type: 'pure_delivery',
    title: '失物归位',
    description:
      '最近整理仓库时，发现有些以前登记过的物品一直没人来认领。打算把它们重新整理归类，免得以后需要的时候找不到，正好缺几样东西做登记。',
    deliveryItems: [
      { itemId: 'window-seat', count: 1 },
      { itemId: 'school-badge', count: 2 },
      { itemId: 'scratch-paper', count: 1 },
    ],
    rewardCurrency: 160,
    rewardTrust: 1,
    repeatable: false,
    enabled: true,
  },
  {
    id: 'gu-yanchuan-minghu-review',
    issuerId: 'gu-yanchuan',
    type: 'investigate_delivery',
    title: '明湖复查',
    description:
      '最近收到几份关于明湖的异常记录，其中有些细节与之前的调查结果对不上。我需要重新确认现场情况，看看是否出现了新的变化。希望你能帮忙跑一趟。',
    deliveryItems: [{ itemId: 'hunter-binoculars', count: 1 }],
    rewardCurrency: 320,
    rewardTrust: 2,
    repeatable: false,
    enabled: false,
    investigationEventId: 'minghu-stele',
  },
  {
    id: 'gu-yanchuan-anomaly-sample',
    issuerId: 'gu-yanchuan',
    type: 'investigate_delivery',
    title: '异常样本回收',
    description:
      '互助组最近在整理教学运动区的异常记录，机械实验室东侧一带还有一些没有确认的样本信息。那边平时很少有人经过，记录却比别处密集。需要有人前往现场核实，并带回相关资料供后续整理。',
    deliveryItems: [{ itemId: 'strange-veined-ginkgo-leaf', count: 1 }],
    rewardCurrency: 520,
    rewardTrust: 2,
    repeatable: false,
    enabled: false,
    investigationEventId: 'mechanical-lab-east',
  },
  {
    id: 'tang-kexin-south-route',
    issuerId: 'tang-kexin',
    type: 'investigate_delivery',
    title: '东区南门路线确认',
    description:
      '我最近在更新校园探索地图，发现东校区南门外那条横路的记录不太准确。光靠旧地图可不行，还是得有人亲自走一遍，帮我确认一下实际情况！',
    deliveryItems: [{ itemId: 'scratch-paper', count: 1 }],
    rewardCurrency: 200,
    rewardTrust: 2,
    repeatable: false,
    enabled: false,
    investigationEventId: 'east-campus-south-road',
  },
  {
    id: 'tang-kexin-night-observation',
    issuerId: 'tang-kexin',
    type: 'investigate_delivery',
    title: '夜间观察记录',
    description:
      '白天采集的东区路线信息还不够完整，我想再补充一份夜间观察记录。听说东校区运动场的看台视野不错，如果能从那里观察周围环境，应该能发现一些平时注意不到的细节。',
    deliveryItems: [{ itemId: 'hunter-binoculars', count: 1 }],
    rewardCurrency: 320,
    rewardTrust: 2,
    repeatable: false,
    enabled: false,
    investigationEventId: 'east-campus-stands',
  },
  {
    id: 's-0-stopped-time',
    issuerId: 's-0',
    type: 'investigate_delivery',
    title: '停摆的时间',
    description:
      '我需要一块银色手表。听说最近校园里有些地方的时间记录不太对劲。去教学运动区逸夫教学楼门厅外调查一次，然后把手表带回来。不用替我修好它。我只想知道，它究竟停在了什么时候。',
    deliveryItems: [{ itemId: 'silver-watch', count: 1 }],
    rewardCurrency: 420,
    rewardTrust: 2,
    repeatable: false,
    enabled: false,
    investigationEventId: 'yifu-foyer-old-clock',
  },
  {
    id: 's-0-ginkgo-echo',
    issuerId: 's-0',
    type: 'investigate_delivery',
    title: '银杏叶的回声',
    description:
      '明湖附近，又出现了那种银杏叶。我想确认它是不是和上次一样。去明湖调查一次，然后带回一片叶脉异常的银杏叶。如果你发现了什么，不必追查。有些事情，知道它还会出现就够了。',
    deliveryItems: [{ itemId: 'strange-veined-ginkgo-leaf', count: 1 }],
    rewardCurrency: 560,
    rewardTrust: 2,
    repeatable: false,
    enabled: false,
    investigationEventId: 'minghu-stele',
  },
];

export function campusQuestById(taskId: string): CampusQuestDefinition | null {
  return CAMPUS_QUESTS.find((quest) => quest.id === taskId) ?? null;
}

export function validateCampusQuestConfig(): void {
  const taskIds = new Set<string>();
  const npcIds = new Set(CAMPUS_QUEST_NPCS.map((npc) => npc.id));
  const tasksPerNpc = new Map<string, number>();
  const enabledPureCount = CAMPUS_QUESTS.filter(
    (quest) => quest.type === 'pure_delivery' && quest.enabled,
  ).length;
  const disabledInvestigationCount = CAMPUS_QUESTS.filter(
    (quest) => quest.type === 'investigate_delivery' && !quest.enabled,
  ).length;

  if (CAMPUS_QUEST_NPCS.length !== 7 || CAMPUS_QUESTS.length !== 14) {
    throw new Error('Campus quest config must contain 7 NPCs and 14 tasks.');
  }
  if (enabledPureCount !== 8 || disabledInvestigationCount !== 6) {
    throw new Error('V2.1 must enable 8 pure-delivery tasks and prepare 6 investigations.');
  }

  for (const quest of CAMPUS_QUESTS) {
    if (taskIds.has(quest.id)) throw new Error(`Duplicate campus quest ID: ${quest.id}`);
    taskIds.add(quest.id);
    if (!npcIds.has(quest.issuerId))
      throw new Error(`Unknown campus quest issuer: ${quest.issuerId}`);
    if (!Number.isSafeInteger(quest.rewardCurrency) || quest.rewardCurrency < 0) {
      throw new Error(`Invalid currency reward for campus quest: ${quest.id}`);
    }
    const expectedTrust =
      quest.type === 'pure_delivery'
        ? CAMPUS_QUEST_RULES.pureDeliveryTrustReward
        : CAMPUS_QUEST_RULES.investigationDeliveryTrustReward;
    if (quest.rewardTrust !== expectedTrust || quest.repeatable) {
      throw new Error(`Invalid trust or repeat rule for campus quest: ${quest.id}`);
    }
    if ((quest.type === 'investigate_delivery') !== (quest.investigationEventId !== undefined)) {
      throw new Error(`Invalid investigation event configuration: ${quest.id}`);
    }

    const itemIds = new Set<string>();
    let totalCount = 0;
    for (const requirement of quest.deliveryItems) {
      const item = ITEM_DEFINITIONS[requirement.itemId];
      if (!item || item.kind !== 'collectible') {
        throw new Error(`Campus quest item must be a known collectible: ${requirement.itemId}`);
      }
      if (!Number.isSafeInteger(requirement.count) || requirement.count < 1) {
        throw new Error(`Invalid item count for campus quest: ${quest.id}`);
      }
      itemIds.add(requirement.itemId);
      totalCount += requirement.count;
    }
    if (quest.type === 'pure_delivery') {
      if (
        totalCount < CAMPUS_QUEST_RULES.minimumPureDeliveryItemCount ||
        itemIds.size < CAMPUS_QUEST_RULES.minimumPureDeliveryKinds
      ) {
        throw new Error(`Pure-delivery task does not meet minimum requirements: ${quest.id}`);
      }
    }
    tasksPerNpc.set(quest.issuerId, (tasksPerNpc.get(quest.issuerId) ?? 0) + 1);
  }

  if ([...tasksPerNpc.values()].some((count) => count !== 2)) {
    throw new Error('Each campus quest NPC must have exactly two tasks.');
  }
}

validateCampusQuestConfig();
