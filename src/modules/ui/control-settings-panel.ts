import {
  CONTROL_ACTIONS,
  controlSettings,
  eventCode,
  type ControlAction,
} from '../input/control-settings';

export function bindControlSettingsPanel(parent: HTMLElement): () => void {
  const panel = document.createElement('div');
  panel.className = 'desktop-control-settings';
  panel.innerHTML = `<label class="sensitivity-label" for="mouse-sensitivity">鼠标视角灵敏度 <output id="sensitivity-value"></output></label>
    <input id="mouse-sensitivity" type="range" min="0.2" max="3" step="0.05">
    <details class="keybinding-details"><summary>局内按键 · 点击展开修改</summary>
      <p class="control-help">点击按键后按下新键，也可绑定鼠标左 / 中 / 右键。默认鼠标中键显示 / 隐藏光标，显示后点击游戏画面也可恢复视角。Esc 取消改键，并始终可关闭弹窗。设置即时生效，自动保存在此浏览器。</p>
      <div class="keybinding-grid">${CONTROL_ACTIONS.map(([action, label]) => `<div class="keybinding-row"><span>${label}</span><button type="button" data-control-action="${action}" aria-label="修改${label}"></button></div>`).join('')}</div>
    </details><p id="control-settings-status" class="control-help" role="status" aria-live="polite"></p>
    <div class="control-settings-actions"><button id="cancel-keybinding" type="button" class="secondary" hidden>取消改键</button><button id="reset-controls" type="button" class="secondary">恢复默认操作</button></div>`;
  parent.append(panel);
  const lifetime = new AbortController();
  const options = { signal: lifetime.signal };
  const slider = panel.querySelector<HTMLInputElement>('#mouse-sensitivity')!;
  const status = panel.querySelector<HTMLElement>('#control-settings-status')!;
  const cancel = panel.querySelector<HTMLButtonElement>('#cancel-keybinding')!;
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>('[data-control-action]')];
  let editing: ControlAction | undefined;
  let suppressClick = false;
  const render = () => {
    slider.value = String(controlSettings.snapshot.sensitivity);
    panel.querySelector('output')!.textContent = Number(slider.value).toFixed(2) + '×';
    for (const button of buttons) {
      const action = button.dataset.controlAction as ControlAction;
      button.textContent = editing === action ? '请按新键…' : controlSettings.label(action);
      button.setAttribute('aria-pressed', String(editing === action));
    }
    cancel.hidden = !editing;
  };
  const stop = () => {
    editing = undefined;
    render();
  };
  const bind = (code: string) => {
    if (!editing) return;
    const error = controlSettings.bind(editing, code);
    status.textContent = error ?? '按键已更新并保存。';
    if (!error || error.startsWith('已生效')) stop();
  };
  for (const button of buttons)
    button.addEventListener(
      'click',
      () => {
        editing = button.dataset.controlAction as ControlAction;
        status.textContent = '按下新键；Esc 取消。';
        render();
      },
      options,
    );
  document.addEventListener(
    'keydown',
    (event) => {
      if (!editing || !panel.checkVisibility()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        stop();
        status.textContent = '已取消改键。';
        return;
      }
      if (event.repeat) return;
      if (event.ctrlKey || event.altKey || event.metaKey) {
        status.textContent = '请使用单个按键，不能绑定浏览器组合快捷键。';
        return;
      }
      bind(eventCode(event));
    },
    { ...options, capture: true },
  );
  panel.addEventListener(
    'pointerdown',
    (event) => {
      if (
        !editing ||
        (event.target as HTMLElement).closest('#cancel-keybinding,#reset-controls,summary,input')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = true;
      bind('Mouse' + event.button);
    },
    options,
  );
  panel.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { ...options, capture: true },
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      suppressClick = false;
      if (editing && !panel.contains(event.target as Node)) stop();
    },
    { ...options, capture: true },
  );
  panel.addEventListener('contextmenu', (event) => event.preventDefault(), options);
  panel.querySelector('details')!.addEventListener(
    'toggle',
    () => {
      if (!panel.querySelector('details')!.open) stop();
    },
    options,
  );
  cancel.addEventListener(
    'click',
    () => {
      stop();
      status.textContent = '已取消改键。';
    },
    options,
  );
  panel.querySelector('#reset-controls')!.addEventListener(
    'click',
    () => {
      editing = undefined;
      status.textContent = controlSettings.reset()
        ? '已恢复默认灵敏度与按键。'
        : '已恢复默认，但浏览器无法保存。';
    },
    options,
  );
  slider.addEventListener(
    'input',
    () => {
      status.textContent = controlSettings.setSensitivity(Number(slider.value))
        ? '灵敏度已保存。'
        : '灵敏度已生效，但浏览器无法保存。';
    },
    options,
  );
  const unsubscribe = controlSettings.subscribe(render);
  render();
  return () => {
    unsubscribe();
    lifetime.abort();
  };
}
