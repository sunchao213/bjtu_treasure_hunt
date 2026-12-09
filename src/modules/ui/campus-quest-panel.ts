import { ITEM_DEFINITIONS } from '../../config/game-config';
import {
  CAMPUS_QUEST_NPCS,
  CAMPUS_QUESTS,
  type CampusQuestDefinition,
} from '../../config/campus-quest-config';
import { CAMPUS_INVESTIGATION_SITES } from '../../config/campus-investigations';
import { PLAY_MAP_NAMES } from '../../config/map-access';
import type { ItemInstance } from '../../shared/types/game';
import { assetUrl } from '../../app/asset-url';
import type { ConfirmHandle } from './confirm-dialog';

export interface CampusQuestSnapshot {
  readonly warehouse: readonly ItemInstance[];
  readonly currency: number;
  readonly completedTaskIds?: readonly string[];
  readonly acceptedTaskIds?: readonly string[];
  readonly investigatedSiteIds?: readonly string[];
  readonly trustByNpc?: Readonly<Record<string, number>>;
}

export interface CampusQuestRequirementView {
  readonly itemId: string;
  readonly name: string;
  readonly current: number;
  readonly required: number;
  readonly missing: number;
}

export function campusQuestRequirements(
  task: CampusQuestDefinition,
  warehouse: readonly ItemInstance[],
): CampusQuestRequirementView[] {
  return task.deliveryItems.map(({ itemId, count }) => {
    const current = warehouse.filter((item) => item.itemId === itemId).length;
    return {
      itemId,
      name: ITEM_DEFINITIONS[itemId]?.name ?? itemId,
      current,
      required: count,
      missing: Math.max(0, count - current),
    };
  });
}

function investigationSiteFor(task: CampusQuestDefinition) {
  if (task.type !== 'investigate_delivery' || !task.investigationEventId) return null;
  return CAMPUS_INVESTIGATION_SITES.find((site) => site.id === task.investigationEventId) ?? null;
}

function siteInvestigated(task: CampusQuestDefinition, snapshot: CampusQuestSnapshot): boolean {
  const site = investigationSiteFor(task);
  return site !== null && (snapshot.investigatedSiteIds ?? []).includes(site.id);
}

export function canPreviewCampusQuest(
  task: CampusQuestDefinition,
  snapshot: CampusQuestSnapshot,
): boolean {
  return (
    task.enabled &&
    !(snapshot.completedTaskIds ?? []).includes(task.id) &&
    (task.type !== 'investigate_delivery' ||
      ((snapshot.acceptedTaskIds ?? []).includes(task.id) && siteInvestigated(task, snapshot))) &&
    campusQuestRequirements(task, snapshot.warehouse).every((item) => item.missing === 0)
  );
}

type TaskFilter = 'active' | 'archived';
type PanelAction = 'npc' | 'filter' | 'task' | 'accept' | 'submit';

function button(
  label: string,
  className: string,
  action?: PanelAction,
  value?: string,
): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = className;
  control.textContent = label;
  if (action) control.dataset.cqAction = action;
  if (value) control.dataset.cqValue = value;
  return control;
}

function textElement(tagName: string, className: string, value: string): HTMLElement {
  const node = document.createElement(tagName);
  node.className = className;
  node.textContent = value;
  return node;
}

function countTasksForNpc(
  npcId: string,
  completed: ReadonlySet<string>,
): { active: number; archived: number; preparing: number } {
  const tasks = CAMPUS_QUESTS.filter((task) => task.issuerId === npcId);
  return {
    active: tasks.filter((task) => task.enabled && !completed.has(task.id)).length,
    archived: tasks.filter((task) => completed.has(task.id)).length,
    preparing: tasks.filter((task) => !task.enabled && !completed.has(task.id)).length,
  };
}

/** Dynamic campus-commission page; all business state is supplied as an immutable save snapshot. */
export function bindCampusQuestPanel(
  root: HTMLElement,
  options: {
    readonly confirmation: ConfirmHandle;
    readonly onAccept?: (taskId: string) => void | Promise<void>;
    readonly onSubmit?: (taskId: string) => Promise<string | null>;
  },
): { render(snapshot: CampusQuestSnapshot): void } {
  let snapshot: CampusQuestSnapshot = { warehouse: [], currency: 0 };
  let selectedNpcId = CAMPUS_QUEST_NPCS[0]!.id;
  let selectedTaskId = CAMPUS_QUESTS.find((task) => task.issuerId === selectedNpcId)!.id;
  let filter: TaskFilter = 'active';

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const control = target.closest<HTMLButtonElement>('[data-cq-action]');
    if (!control || control.disabled) return;
    const action = control.dataset.cqAction as PanelAction | undefined;
    const value = control.dataset.cqValue;
    if (!action) return;
    if (action === 'npc' && value) {
      selectedNpcId = value;
      selectedTaskId = visibleTasks().at(0)?.id ?? '';
    } else if (action === 'filter' && (value === 'active' || value === 'archived')) {
      filter = value;
      selectedTaskId = visibleTasks().at(0)?.id ?? '';
    } else if (action === 'task' && value) {
      selectedTaskId = value;
    } else if (action === 'accept') {
      const task = CAMPUS_QUESTS.find((entry) => entry.id === selectedTaskId);
      if (task) void options.onAccept?.(task.id);
      return;
    } else if (action === 'submit') {
      const task = CAMPUS_QUESTS.find((entry) => entry.id === selectedTaskId);
      if (task && canPreviewCampusQuest(task, snapshot)) {
        if (task.type === 'investigate_delivery') void submitInvestigationTask(task);
        else void previewSubmission(task);
      }
      return;
    }
    renderContents();
    root
      .querySelector<HTMLButtonElement>(
        `[data-cq-action="${action}"][data-cq-value="${value ?? ''}"]`,
      )
      ?.focus();
  });

  function visibleTasks(): CampusQuestDefinition[] {
    const completed = new Set(snapshot.completedTaskIds ?? []);
    return CAMPUS_QUESTS.filter(
      (task) =>
        task.issuerId === selectedNpcId &&
        (filter === 'active' ? !completed.has(task.id) : completed.has(task.id)),
    );
  }

  async function previewSubmission(task: CampusQuestDefinition): Promise<void> {
    const requirements = campusQuestRequirements(task, snapshot.warehouse);
    const itemLines = requirements.map(
      (item) => `・${item.name} ×${item.required}（仓库现有 ${item.current}）`,
    );
    const confirmed = await options.confirmation.ask({
      title: `提交清单 · ${task.title}`,
      message: [
        '将从个人仓库扣除：',
        ...itemLines,
        '',
        `奖励：${task.rewardCurrency} 交子、信任 +${task.rewardTrust}。`,
        '',
        '当前只展示确认清单；提交结算尚未接入存档，确认后不会扣物、发奖或归档。',
      ].join('\n'),
      confirmText: '确认清单',
      cancelText: '返回',
    });
    if (confirmed) {
      const note = root.querySelector<HTMLElement>('.campus-quest-note');
      if (note) note.textContent = '清单已核对；存档结算接入前，仓库和奖励均未变动。';
    }
  }

  async function submitInvestigationTask(task: CampusQuestDefinition): Promise<void> {
    if (!options.onSubmit) return;
    const site = investigationSiteFor(task);
    const requirements = campusQuestRequirements(task, snapshot.warehouse);
    const confirmed = await options.confirmation.ask({
      title: `提交委托 · ${task.title}`,
      message: [
        site ? `调查地点：${PLAY_MAP_NAMES[site.mapId]} · ${site.title}（已完成）` : '',
        '将从个人仓库扣除：',
        ...requirements.map(
          (item) => `・${item.name} ×${item.required}（仓库现有 ${item.current}）`,
        ),
        '',
        `奖励：${task.rewardCurrency} 交子、信任 +${task.rewardTrust}。`,
      ]
        .filter(Boolean)
        .join('\n'),
      confirmText: '提交',
      cancelText: '返回',
    });
    if (!confirmed) return;
    const error = await options.onSubmit(task.id);
    const note = root.querySelector<HTMLElement>('.campus-quest-note');
    if (note) note.textContent = error ?? '委托已完成：藏品已扣除，奖励已发放。';
  }

  function renderContents(): void {
    const completed = new Set(snapshot.completedTaskIds ?? []);
    const npc = CAMPUS_QUEST_NPCS.find((entry) => entry.id === selectedNpcId)!;
    const tasks = visibleTasks();
    if (!tasks.some((task) => task.id === selectedTaskId)) selectedTaskId = tasks[0]?.id ?? '';
    const selected = CAMPUS_QUESTS.find((task) => task.id === selectedTaskId);
    const openCount = CAMPUS_QUESTS.filter(
      (task) => task.enabled && !completed.has(task.id),
    ).length;
    const archivedCount = CAMPUS_QUESTS.filter((task) => completed.has(task.id)).length;
    const preparingCount = CAMPUS_QUESTS.filter(
      (task) => !task.enabled && !completed.has(task.id),
    ).length;

    root.replaceChildren();
    const layout = document.createElement('div');
    layout.className = 'campus-quest-layout';

    const npcList = document.createElement('section');
    npcList.className = 'campus-quest-npcs';
    npcList.setAttribute('aria-label', '委托人');
    const npcHead = document.createElement('div');
    npcHead.className = 'campus-quest-section-head';
    npcHead.append(
      textElement('h3', '', '委托人'),
      textElement('small', '', `${CAMPUS_QUEST_NPCS.length} 位 NPC`),
    );
    npcList.append(npcHead);
    for (const entry of CAMPUS_QUEST_NPCS) {
      const counts = countTasksForNpc(entry.id, completed);
      const card = button('', 'campus-quest-npc', 'npc', entry.id);
      card.classList.toggle('is-selected', entry.id === selectedNpcId);
      card.setAttribute('aria-pressed', String(entry.id === selectedNpcId));
      const avatar = textElement(
        'span',
        'campus-quest-avatar',
        entry.name === 'S-0' ? 'S' : entry.name[0]!,
      );
      avatar.setAttribute('aria-hidden', 'true');
      const info = document.createElement('span');
      info.className = 'campus-quest-npc-info';
      info.append(
        textElement('strong', '', entry.name),
        textElement('small', '', entry.role),
        textElement(
          'small',
          'campus-quest-npc-count',
          counts.active > 0
            ? `进行中 ${counts.active} · 已归档 ${counts.archived}`
            : counts.archived > 0
              ? `进行中 0 · 已归档 ${counts.archived}`
              : `筹备中 ${counts.preparing}`,
        ),
      );
      card.append(avatar, info);
      npcList.append(card);
    }

    const detail = document.createElement('section');
    detail.className = 'campus-quest-detail';
    detail.setAttribute('aria-label', '委托详情');
    const detailHead = document.createElement('div');
    detailHead.className = 'campus-quest-detail-head';
    detailHead.append(
      textElement('h3', '', npc.name),
      textElement(
        'p',
        '',
        `${npc.role} · 信任 ${snapshot.trustByNpc?.[npc.id] ?? completedCount(npc.id, completed)} / 2`,
      ),
    );
    const filters = document.createElement('div');
    filters.className = 'campus-quest-filters';
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', '委托状态筛选');
    const activeFilter = button(
      `进行中 · ${countsForList('active')}`,
      'campus-quest-filter',
      'filter',
      'active',
    );
    activeFilter.setAttribute('aria-pressed', String(filter === 'active'));
    activeFilter.classList.toggle('is-selected', filter === 'active');
    const archivedFilter = button(
      `已归档 · ${countsForList('archived')}`,
      'campus-quest-filter',
      'filter',
      'archived',
    );
    archivedFilter.setAttribute('aria-pressed', String(filter === 'archived'));
    archivedFilter.classList.toggle('is-selected', filter === 'archived');
    filters.append(activeFilter, archivedFilter);
    detailHead.append(filters);
    const overall = textElement(
      'p',
      'campus-quest-overview',
      `${openCount} 条开放 · ${archivedCount} 条已归档 · ${preparingCount} 条筹备中`,
    );
    detail.append(detailHead, overall);

    const taskPicker = document.createElement('div');
    taskPicker.className = 'campus-quest-task-picker';
    taskPicker.setAttribute('role', 'group');
    taskPicker.setAttribute('aria-label', '选择委托');
    for (const [index, task] of tasks.entries()) {
      const selectedTask = button(
        `${String(index + 1).padStart(2, '0')} · ${task.title}`,
        'campus-quest-task-tab',
        'task',
        task.id,
      );
      selectedTask.classList.toggle('is-selected', task.id === selectedTaskId);
      selectedTask.setAttribute('aria-pressed', String(task.id === selectedTaskId));
      const status = textElement(
        'small',
        '',
        taskStatusLabel(task, snapshot, completed.has(task.id)),
      );
      selectedTask.append(status);
      taskPicker.append(selectedTask);
    }
    detail.append(taskPicker);

    if (selected) {
      const requirements = campusQuestRequirements(selected, snapshot.warehouse);
      const taskBody = document.createElement('div');
      taskBody.className = 'campus-quest-task-body';
      taskBody.append(
        textElement('h4', '', selected.title),
        textElement('p', 'campus-quest-description', selected.description),
      );
      const site = investigationSiteFor(selected);
      const accepted = (snapshot.acceptedTaskIds ?? []).includes(selected.id);
      const investigated = siteInvestigated(selected, snapshot);
      if (site) {
        taskBody.append(textElement('h5', '', '调查要求'));
        const investigation = document.createElement('div');
        investigation.className = 'campus-quest-investigation';
        investigation.append(
          textElement('strong', '', `${PLAY_MAP_NAMES[site.mapId]} · ${site.title}`),
          textElement(
            'span',
            '',
            '需在局内到达该地点完成调查，成功撤离后再提交藏品。调查与提交都完成才算达成。',
          ),
          textElement(
            'small',
            'campus-quest-investigation-status',
            accepted ? (investigated ? '已接取 · 已调查' : '已接取 · 待调查') : '未接取',
          ),
        );
        if (!accepted && !completed.has(selected.id)) {
          investigation.append(button('接取委托', 'campus-quest-accept', 'accept', selected.id));
        }
        taskBody.append(investigation);
      }
      taskBody.append(textElement('h5', '', '所需藏品 · 仓库现货'));
      const itemList = document.createElement('ul');
      itemList.className = 'campus-quest-items';
      for (const item of requirements) {
        const row = document.createElement('li');
        row.classList.toggle('is-missing', item.missing > 0);
        const icon = document.createElement('img');
        icon.src = assetUrl(`assets/items/icons/${item.itemId}.png`);
        icon.alt = '';
        icon.loading = 'lazy';
        icon.draggable = false;
        const itemCopy = document.createElement('span');
        itemCopy.append(
          textElement('small', '', item.name),
          textElement(
            'strong',
            '',
            `${item.current} / ${item.required}${item.missing > 0 ? ` · 缺 ${item.missing}` : ''}`,
          ),
        );
        row.append(icon, itemCopy);
        itemList.append(row);
      }
      taskBody.append(itemList);

      const footer = document.createElement('div');
      footer.className = 'campus-quest-footer';
      const reward = document.createElement('div');
      reward.className = 'campus-quest-reward';
      reward.append(
        textElement('strong', '', '任务奖励'),
        textElement('span', '', `${selected.rewardCurrency} 交子 · 信任 +${selected.rewardTrust}`),
      );
      const isCompleted = completed.has(selected.id);
      const ready = canPreviewCampusQuest(selected, snapshot) && !isCompleted;
      const submit = button('提交委托', 'campus-quest-submit', 'submit', selected.id);
      submit.disabled = !ready;
      footer.append(reward, submit);
      taskBody.append(footer);

      let note = '仓库可交 · 至少 3 件 / 2 种；提交后扣除。';
      if (selected.type === 'investigate_delivery') {
        if (isCompleted) {
          note = '已完成；藏品已扣除，奖励已发放。';
        } else if (!accepted) {
          note = '尚未接取：先接取委托，再前往指定地点完成调查。';
        } else if (!investigated) {
          note = '已接取；本局前往指定地点完成调查，撤离后再提交藏品。';
        } else if (requirements.some((item) => item.missing > 0)) {
          note = `调查已完成，但缺少：${requirements
            .filter((item) => item.missing > 0)
            .map((item) => `${item.name} ×${item.missing}`)
            .join('、')}`;
        } else {
          note = '调查与藏品均已就绪，可提交委托。';
        }
      } else if (isCompleted) {
        note = '已完成；奖励已结算。';
      } else if (requirements.some((item) => item.missing > 0)) {
        note = `缺少：${requirements
          .filter((item) => item.missing > 0)
          .map((item) => `${item.name} ×${item.missing}`)
          .join('、')}`;
      } else if (ready) {
        note = '材料已齐，可查看提交清单。结算仍待存档接口接入。';
      }
      const taskNote = textElement('p', 'campus-quest-note', note);
      taskNote.setAttribute('role', 'status');
      taskNote.setAttribute('aria-live', 'polite');
      taskBody.append(taskNote);
      detail.append(taskBody);
    } else {
      const empty = textElement(
        'p',
        'campus-quest-empty',
        filter === 'archived' ? '这位委托人还没有已归档委托。' : '当前没有可显示的委托。',
      );
      detail.append(empty);
    }

    layout.append(npcList, detail);
    root.append(layout);

    function countsForList(which: TaskFilter): number {
      const all = CAMPUS_QUESTS.filter((task) => task.issuerId === selectedNpcId);
      return which === 'active'
        ? all.filter((task) => !completed.has(task.id)).length
        : all.filter((task) => completed.has(task.id)).length;
    }
  }

  function completedCount(npcId: string, completed: ReadonlySet<string>): number {
    return CAMPUS_QUESTS.filter((task) => task.issuerId === npcId && completed.has(task.id)).length;
  }

  function taskStatusLabel(
    task: CampusQuestDefinition,
    current: CampusQuestSnapshot,
    completed: boolean,
  ): string {
    if (completed) return '已完成';
    if (!task.enabled) return '筹备中';
    if (task.type === 'investigate_delivery') {
      if (!(current.acceptedTaskIds ?? []).includes(task.id)) return '可接取';
      if (!siteInvestigated(task, current)) return '待调查';
      return campusQuestRequirements(task, current.warehouse).every((item) => item.missing === 0)
        ? '可提交'
        : '材料不足';
    }
    return canPreviewCampusQuest(task, current) ? '可提交' : '材料不足';
  }

  return {
    render(nextSnapshot) {
      snapshot = nextSnapshot;
      renderContents();
    },
  };
}
