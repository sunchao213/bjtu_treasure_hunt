import { canSelectMap, eastCampusProgress, type PlayMapId } from '../../config/map-access';
import type { RoomState } from '../network/network-protocol';
interface Options {
  completed(): readonly string[];
  selected(): PlayMapId;
  room(): RoomState | null;
  playerId(): string | null;
  canChange(): boolean;
  loading(): boolean;
  error(): string;
  retry(): void;
  select(id: PlayMapId): void;
  preview(): void;
}
export function bindMapSelect(options: Options) {
  const dialog = document.getElementById('map-select-dialog') as HTMLDialogElement;
  const entry = document.getElementById('v19-map-open') as HTMLButtonElement;
  const render = () => {
    const room = options.room();
    const current = room?.mapId ?? options.selected();
    const progress = eastCampusProgress(options.completed());
    const canChange =
      options.canChange() && (!room || room.hostId === options.playerId()) && !room?.started;
    entry.setAttribute(
      'aria-label',
      '选择地图：' + (current === 'east-campus' ? '东校区' : '南部校园'),
    );
    const label = document.getElementById('lobby-map-name')!;
    label.textContent = current === 'east-campus' ? '东校区' : '南部校园';
    dialog.querySelector<HTMLButtonElement>('[data-map-retry]')!.hidden = !options.error();
    document.getElementById('map-select-status')!.textContent =
      options.error() ||
      (options.loading()
        ? '正在加载所选校园资源…'
        : room
          ? canChange
            ? '房主选择地图后，所有成员需要重新加载并准备。'
            : '地图由房主选择。'
          : '选择地图后，在大厅确认装备并开始探索。');
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-play-map]')) {
      const id = button.dataset.playMap as PlayMapId;
      const unlocked = canSelectMap(id, options.completed());
      button.disabled = !unlocked || !canChange;
      button.setAttribute('aria-pressed', String(current === id));
      button.querySelector('small')!.textContent = !unlocked
        ? '🔒 完成三个剧情章节后解锁 · 已完成 ' + progress.completed + '/3'
        : current === id
          ? '已选择'
          : id === 'east-campus'
            ? '已解锁 · 自由探索'
            : '剧情探索 / 自由探索';
    }
  };
  entry.onclick = () => {
    render();
    dialog.showModal();
  };
  dialog.querySelector<HTMLButtonElement>('[data-map-close]')!.onclick = () => dialog.close();
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-play-map]');
    if (!button || button.disabled) return;
    const id = button.dataset.playMap as PlayMapId;
    if (!canSelectMap(id, options.completed()) || !options.canChange()) return;
    options.select(id);
    render();
  });
  dialog.querySelector<HTMLButtonElement>('[data-map-retry]')!.onclick = () => options.retry();
  dialog.querySelector<HTMLButtonElement>('[data-map-preview]')!.onclick = () => {
    dialog.close();
    options.preview();
  };
  return { render };
}
