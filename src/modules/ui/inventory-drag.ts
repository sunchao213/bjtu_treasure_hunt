import { ITEM_DEFINITIONS } from '../../config/game-config';
import { isHotbarItem } from '../inventory/raid-hotbar';
import type { ItemInstance } from '../../shared/types/game';
import { itemIconSvg } from './codex';

type DropTarget =
  | { kind: 'assign'; index: number; button: HTMLButtonElement }
  | {
      kind: 'discard' | 'cancel';
    };

/** Mouse gestures only; touch and keyboard keep the existing explicit actions. */
export function bindInventoryDrag(options: {
  signal: AbortSignal;
  canInteract: () => boolean;
  getItem: (instanceId: string) => ItemInstance | undefined;
  onAssign: (index: number, instanceId: string) => void;
  onDiscard: (instanceId: string) => void;
  onDraggingChange: (item: ItemInstance | null) => void;
}) {
  const panel = document.getElementById('inventory-panel')!;
  const hotbar = document.getElementById('raid-hotbar')!;
  const { signal } = options;
  let gesture: {
    item: ItemInstance;
    pointerId: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null = null;
  let preview: HTMLElement | null = null;
  let suppressClick = false;
  let clickTimer: number | undefined;
  const containsPoint = (element: HTMLElement, x: number, y: number) => {
    const rect = element.getBoundingClientRect();
    return !element.hidden && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
  };
  const targetAt = (x: number, y: number): DropTarget => {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { kind: 'cancel' };
    const hit = document.elementFromPoint(x, y);
    if (hit && panel.contains(hit)) return { kind: 'cancel' };
    const button = hit?.closest<HTMLButtonElement>('#raid-hotbar [data-hotbar-slot]');
    if (button && !button.disabled && gesture && isHotbarItem(gesture.item.itemId))
      return { kind: 'assign', index: Number(button.dataset.hotbarSlot), button };
    // An invalid shortcut, a gap, or the hint is never a discard zone.
    if (containsPoint(panel, x, y) || containsPoint(hotbar, x, y)) return { kind: 'cancel' };
    return { kind: 'discard' };
  };
  const clearTarget = () => {
    hotbar.querySelectorAll('[data-drop-target]').forEach((button) => {
      button.removeAttribute('data-drop-target');
    });
  };
  const cancel = () => {
    const previous = gesture;
    gesture = null;
    preview?.remove();
    preview = null;
    clearTarget();
    delete document.documentElement.dataset.inventoryDragging;
    panel.querySelectorAll('[data-drag-source]').forEach((button) => {
      button.removeAttribute('data-drag-source');
    });
    if (previous && panel.hasPointerCapture(previous.pointerId))
      panel.releasePointerCapture(previous.pointerId);
    if (previous?.dragging) {
      suppressClick = true;
      clearTimeout(clickTimer);
      clickTimer = window.setTimeout(() => {
        suppressClick = false;
      }, 0);
      options.onDraggingChange(null);
    }
  };
  panel.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || !options.canInteract()) return;
      const slot = (event.target as Element).closest<HTMLButtonElement>('.item-slot[data-item-id]');
      const item = slot?.dataset.itemId ? options.getItem(slot.dataset.itemId) : undefined;
      if (!item) return;
      cancel();
      suppressClick = false;
      gesture = {
        item,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
      };
    },
    { signal },
  );
  panel.addEventListener('dragstart', (event) => event.preventDefault(), { signal });
  document.addEventListener(
    'pointermove',
    (event) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      if (
        !options.canInteract() ||
        !options.getItem(gesture.item.instanceId) ||
        !(event.buttons & 1)
      ) {
        cancel();
        return;
      }
      if (!gesture.dragging) {
        if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 6) return;
        gesture.dragging = true;
        panel.setPointerCapture(event.pointerId);
        document.documentElement.dataset.inventoryDragging = 'true';
        panel.querySelectorAll<HTMLButtonElement>('.item-slot[data-item-id]').forEach((button) => {
          if (button.dataset.itemId === gesture!.item.instanceId)
            button.dataset.dragSource = 'true';
        });
        preview = document.createElement('div');
        preview.className = 'inventory-drag-preview';
        preview.setAttribute('role', 'status');
        preview.innerHTML = itemIconSvg(gesture.item.itemId) + '<span></span>';
        document.body.append(preview);
        options.onDraggingChange(gesture.item);
        if (!gesture) return;
      }
      event.preventDefault();
      event.stopPropagation();
      const target = targetAt(event.clientX, event.clientY);
      clearTarget();
      if (target.kind === 'assign') target.button.dataset.dropTarget = 'true';
      preview!.dataset.action = target.kind;
      preview!.style.left = Math.min(event.clientX + 16, Math.max(0, innerWidth - 220)) + 'px';
      preview!.style.top = Math.min(event.clientY + 16, Math.max(0, innerHeight - 76)) + 'px';
      const name = ITEM_DEFINITIONS[gesture.item.itemId]!.name;
      preview!.querySelector('span')!.textContent =
        name +
        ' · ' +
        (target.kind === 'assign'
          ? '松开放入 ' + (target.index + 1) + ' 号格'
          : target.kind === 'discard'
            ? '松开丢弃 · Esc 取消'
            : '松开取消 · 拖出背包丢弃');
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const current = gesture;
      const target =
        current.dragging && options.canInteract() && options.getItem(current.item.instanceId)
          ? targetAt(event.clientX, event.clientY)
          : ({ kind: 'cancel' } as const);
      cancel();
      if (!current.dragging) return;
      event.preventDefault();
      event.stopPropagation();
      if (target.kind === 'assign') options.onAssign(target.index, current.item.instanceId);
      else if (target.kind === 'discard') options.onDiscard(current.item.instanceId);
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = false;
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (!gesture) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
      } else if (gesture.dragging) {
        // Avoid moving or using the held item while the mouse owns this gesture.
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { capture: true, signal },
  );
  document.addEventListener('pointercancel', cancel, { signal });
  panel.addEventListener('lostpointercapture', cancel, { signal });
  window.addEventListener('blur', cancel, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) cancel();
    },
    { signal },
  );
  signal.addEventListener('abort', cancel, { once: true });
  return {
    sync() {
      if (gesture && (!options.canInteract() || !options.getItem(gesture.item.instanceId)))
        cancel();
    },
  };
}
