# 校园委托 V2.1 统一口径与素材盘点

日期：2026-11-29。规则基准为仓库外层的《交大摸金录_任务系统设计方案_V2.1.docx》；效果图只作美术参考，不作为任务名称、物品、奖励或状态的数据源。

## V2.1 规则基准

- 固定 14 条一次性委托：8 条纯提交开放，6 条调查 + 提交保留并显示“筹备中”。调查委托在 V2.1 不可接取，V2.2 才接入调查事件。
- 纯提交只从玩家仓库扣除 10 件价值收藏品；不要求本局获得，不支持部分扣除。库存满足清单后确认提交，扣物品、发交子、加信任和记录完成必须同一次保存。
- 纯提交每条奖励信任 +1；调查 + 提交每条奖励信任 +2。每个 NPC 各有两条委托，V2.1 信任最多到 Lv.2。完成是永久状态；失败或放弃不消耗接取次数。
- 调查类必须在接取之后、本人本局完成指定调查并成功撤离；提交物仍可从仓库交付。未调查或撤离失败时不能提交、不扣物品。
- 不新增物品 ID，不把商店、武器、恢复物或主线证据作为提交目标；不做每日/每周刷新。

配置与物品 ID 的映射位于 [`src/config/campus-quest-config.ts`](../src/config/campus-quest-config.ts)，物品显示名和图标 ID 仍以 `src/config/game-config.ts` 与 `public/assets/items/icons/` 为准。

## 委托清单

| ID                                 | NPC    | 类型        | 标题             | 需求物品 ID × 数量                                                    | 交子 | 信任 | V2.1   |
| ---------------------------------- | ------ | ----------- | ---------------- | --------------------------------------------------------------------- | ---: | ---: | ------ |
| `lin-zhixia-campus-mementos`       | 林知夏 | 纯提交      | 校园纪念物       | `school-badge` ×1、`window-seat` ×1、`scratch-paper` ×1               |  140 |   +1 | 开放   |
| `lin-zhixia-library-view`          | 林知夏 | 纯提交      | 特别的书桌视野   | `library-reward-ticket` ×2、`window-seat` ×1                          |  260 |   +1 | 开放   |
| `zhou-yuan-observation-equipment`  | 周予安 | 纯提交      | 观察设备借用     | `hunter-binoculars` ×1、`scratch-paper` ×2                            |  260 |   +1 | 开放   |
| `zhou-yuan-old-collection-record`  | 周予安 | 纯提交      | 旧物收藏记录     | `david-head-statue` ×1、`half-eraser` ×2                              |  420 |   +1 | 开放   |
| `shen-wenqing-campus-exhibition`   | 沈文清 | 纯提交      | 校园纪念展       | `school-badge` ×2、`window-seat` ×1、`scratch-paper` ×1               |  180 |   +1 | 开放   |
| `shen-wenqing-ginkgo-register`     | 沈文清 | 纯提交      | 银杏标本登记     | `strange-veined-ginkgo-leaf` ×1、`scratch-paper` ×2、`half-eraser` ×1 |  480 |   +1 | 开放   |
| `chen-shifu-old-warehouse-cleanup` | 陈师傅 | 纯提交      | 旧仓库清理       | `scratch-paper` ×2、`half-eraser` ×2、`window-seat` ×1                |  120 |   +1 | 开放   |
| `chen-shifu-lost-property-return`  | 陈师傅 | 纯提交      | 失物归位         | `window-seat` ×1、`school-badge` ×2、`scratch-paper` ×1               |  160 |   +1 | 开放   |
| `gu-yanchuan-minghu-review`        | 顾言川 | 调查 + 提交 | 明湖复查         | `hunter-binoculars` ×1                                                |  320 |   +2 | 筹备中 |
| `gu-yanchuan-anomaly-sample`       | 顾言川 | 调查 + 提交 | 异常样本回收     | `strange-veined-ginkgo-leaf` ×1                                       |  520 |   +2 | 筹备中 |
| `tang-kexin-south-route`           | 唐可欣 | 调查 + 提交 | 东区南门路线确认 | `scratch-paper` ×1                                                    |  200 |   +2 | 筹备中 |
| `tang-kexin-night-observation`     | 唐可欣 | 调查 + 提交 | 夜间观察记录     | `hunter-binoculars` ×1                                                |  320 |   +2 | 筹备中 |
| `s-0-stopped-time`                 | S-0    | 调查 + 提交 | 停摆的时间       | `silver-watch` ×1                                                     |  420 |   +2 | 筹备中 |
| `s-0-ginkgo-echo`                  | S-0    | 调查 + 提交 | 银杏叶的回声     | `strange-veined-ginkgo-leaf` ×1                                       |  560 |   +2 | 筹备中 |

效果图与 V2.1 不一致的部分不进入配置：例如“校园卡片”应为现有 ID `window-seat`（显示名“靠窗座凭证”）；第二条委托奖励以 V2.1 的 260 交子为准，旧图中的 120 不沿用；NPC 名称、委托数量和完成状态也读取配置与存档。

## 素材盘点

| 素材                | 当前情况                                                                   | 后续使用                                                 |
| ------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------- |
| 10 件可提交藏品图标 | 已有对应 `itemId.png`，位于 `public/assets/items/icons/`                   | 页面按配置 ID 加载；名称读取 `ITEM_DEFINITIONS`          |
| 大厅任务入口        | 已有定稿大厅中的任务按钮切图及 `#v19-mission-open` 入口                    | 继续复用，不新造大厅按钮                                 |
| NPC 单独头像        | 仓库没有 NPC 头像文件；现存肖像嵌在整页效果图中                            | 通用页面使用一致的 CSS 字母头像占位；不从整页裁低清人像  |
| 档案书干净底图      | 现有任务图都是包含文字、图标和按钮的整页合成图，没有可复用的空白档案书底图 | 页面用 CSS 绘制纸页、书脊和边框，任务文案由动态 DOM 提供 |
| 提交/盖章效果图     | 文件存在于 `UI素材/任务/`，但与页面状态和当前数值绑定                      | 只作反馈样式参考，反馈内容由通用组件动态渲染             |

## 1280×720 结构稿

完整线框见 [`campus-quest-v21-layout.svg`](campus-quest-v21-layout.svg)，当前页面组件的桌面预览见 [`campus-quest-v21-page-preview.png`](campus-quest-v21-page-preview.png)，853×480 手机横屏预览见 [`campus-quest-v21-page-mobile-preview.png`](campus-quest-v21-page-mobile-preview.png)。弹窗以现有大厅入口打开，设计基准为 1120×600，居中于 1280×720 画框：

- 顶栏：主线档案 / 校园委托页签、委托状态总数、关闭按钮。
- 左栏约 286px：7 位 NPC 列表；每行显示角色名、身份和进行中 / 已归档数量。
- 右栏约 766px：NPC 名称与信任等级、进行中 / 已归档筛选、该 NPC 的委托选择、描述、逐项库存数量、奖励、主按钮。
- 单任务只替换配置数据；档案底图、列表、详情、物品行、奖励栏和确认反馈均复用同一套 DOM 组件。
- 桌面端保持弹窗内滚动，不让页面滚动；触屏端沿用 1280×720 画框按窗口等比缩放，内容列表保留内部滚动。

当前页面已接入既有大厅任务按钮；可切换主线 / 校园委托、筛选状态、选择 NPC 与委托，并按仓库实例显示 `当前数量 / 需求数量`。库存齐全时可查看逐项扣除与奖励确认清单。因暂缓存档字段修改，当前确认只用于核对，不扣物、不发奖、不归档；正式提交待本地与云端存档接口获批后接入。

## 暂缓的跨层接口

提交一次性结算建议将下列结构加入正式存档，并由本地 / 云端分别一次性提交整个快照：

```ts
campusQuestProgress: {
  completedTaskIds: string[];
  trustByNpc: Record<string, number>;
}
```

旧存档迁移时默认使用空完成列表与空信任表；校验器只接受配置里的任务 / NPC ID、唯一完成记录、非负安全整数信任值，并验证信任值与已完成委托计数一致。纯提交由存档适配器在一次原子操作中重核仓库需求、扣除实例、添加交子、增加信任并记录任务完成；任何校验或写入失败都保留原快照。

当前正式存档是 schema 4。需要一并核对 `src/modules/save/persistent-save.ts`、`src/modules/save/cloud-save.ts`、`src/shared/types/game.ts` 与 `server/SaveValidation.cs`；云端保存的是完整 JSON 快照，没有独立 SQL 玩家字段表。跨接口字段与迁移规则须先和保存/API 负责人对齐，再升 schema 实施，避免只在浏览器缓存委托进度。

V2.2 调查委托还需要把“接取早于本次调查”的关系与本人本局成功撤离凭据写入存档；该数据结构不放进 V2.1 提交配置的事务里，待调查事件契约确定后单独设计。
