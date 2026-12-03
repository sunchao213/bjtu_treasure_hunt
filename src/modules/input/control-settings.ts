export const CONTROL_ACTIONS = [
  ['w', '向前移动', 'KeyW'],
  ['s', '向后移动', 'KeyS'],
  ['a', '向左移动', 'KeyA'],
  ['d', '向右移动', 'KeyD'],
  ['arrowup', '向前移动（备用）', 'ArrowUp'],
  ['arrowdown', '向后移动（备用）', 'ArrowDown'],
  ['arrowleft', '向左移动（备用）', 'ArrowLeft'],
  ['arrowright', '向右移动（备用）', 'ArrowRight'],
  ['e', '交互 / 搜索 / 撤离', 'KeyE'],
  ['q', '安抚 / 抱抱', 'KeyQ'],
  [' ', '攻击 / 使用道具', 'Space'],
  ['mouse-primary', '攻击 / 使用（备用）', 'Mouse0'],
  ['cursor', '显示 / 隐藏鼠标光标', 'Mouse1'],
  ['l', '开关手电', 'KeyL'],
  ['r', '更换电池', 'KeyR'],
  ['g', '放置照明棒', 'KeyG'],
  ['1', '快捷栏 1', 'Digit1'],
  ['2', '快捷栏 2', 'Digit2'],
  ['3', '快捷栏 3', 'Digit3'],
  ['4', '快捷栏 4', 'Digit4'],
  ['inventory', '打开 / 关闭背包', 'Tab'],
  ['map', '打开 / 关闭地图', 'KeyM'],
  ['settings', '打开设置 / 暂停', 'Escape'],
] as const;
export type ControlAction = (typeof CONTROL_ACTIONS)[number][0];
export type ControlPreferences = {
  sensitivity: number;
  bindings: Record<ControlAction, string>;
};
const KEY = 'bjtu-control-settings-v1';
const defaults = (): ControlPreferences => ({
  sensitivity: 1,
  bindings: Object.fromEntries(CONTROL_ACTIONS.map(([action, , code]) => [action, code])) as Record<
    ControlAction,
    string
  >,
});
const validCode = (code: unknown): code is string =>
  typeof code === 'string' &&
  /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|Tab|Escape|Enter|Backspace|Shift(Left|Right)|CapsLock|Delete|Insert|Home|End|PageUp|PageDown|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash|Mouse[0-2])$/.test(
    code,
  );
const shellAction = (action: ControlAction) => ['inventory', 'map', 'settings'].includes(action);
export function eventCode(event: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (event.code) return event.code;
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return 'Key' + key.toUpperCase();
  if (/^[0-9]$/.test(key)) return 'Digit' + key;
  if (key === ' ') return 'Space';
  return (
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Escape', 'Enter', 'Backspace'].find(
      (name) => name.toLowerCase() === key,
    ) ?? ''
  );
}
export function bindingLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^(Digit|Numpad)[0-9]$/.test(code)) return code.slice(-1);
  return (
    (
      {
        Space: '空格',
        Escape: 'Esc',
        ArrowUp: '↑',
        ArrowDown: '↓',
        ArrowLeft: '←',
        ArrowRight: '→',
        Mouse0: '鼠标左键',
        Mouse1: '鼠标中键',
        Mouse2: '鼠标右键',
        Minus: '-',
        Equal: '=',
        BracketLeft: '[',
        BracketRight: ']',
        Backslash: '\\',
        Semicolon: ';',
        Quote: "'",
        Backquote: '`',
        Comma: ',',
        Period: '.',
        Slash: '/',
        ShiftLeft: '左 Shift',
        ShiftRight: '右 Shift',
      } as Record<string, string>
    )[code] ?? code
  );
}
/** Device-local preferences; independent of account saves and multiplayer contracts. */
export class ControlSettings {
  private value = defaults();
  private readonly listeners = new Set<() => void>();
  private readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
  constructor(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    try {
      this.storage = storage ?? globalThis.localStorage;
      const raw = this.storage?.getItem(KEY);
      if (!raw) return;
      const saved: unknown = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      const { sensitivity, bindings } = saved as Partial<ControlPreferences>;
      if (typeof sensitivity === 'number' && Number.isFinite(sensitivity))
        this.value.sensitivity = Math.max(0.2, Math.min(3, sensitivity));
      if (!bindings || typeof bindings !== 'object') return;
      const candidate = Object.fromEntries(
        CONTROL_ACTIONS.map(([action, , code]) => [action, bindings[action] ?? code]),
      );
      // Older preferences may already use the new action's default button.
      // Keep every existing binding and give cursor a free key in that case.
      if (!bindings.cursor) {
        const used = new Set(
          Object.entries(candidate)
            .filter(([action]) => action !== 'cursor')
            .map(([, code]) => code),
        );
        candidate.cursor = [
          'Mouse1',
          'Backquote',
          ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((key) => 'Key' + key),
        ].find((code) => !used.has(code))!;
      }
      const codes = Object.values(candidate);
      if (
        codes.every(validCode) &&
        new Set(codes).size === codes.length &&
        CONTROL_ACTIONS.every(([action]) => this.allowed(action, candidate[action]!))
      )
        this.value.bindings = candidate as Record<ControlAction, string>;
    } catch {
      /* Unavailable or damaged local preferences fall back to defaults. */
    }
  }
  get sensitivity(): number {
    return this.value.sensitivity;
  }
  get snapshot(): ControlPreferences {
    return { sensitivity: this.value.sensitivity, bindings: { ...this.value.bindings } };
  }
  label(action: ControlAction): string {
    return bindingLabel(this.value.bindings[action]);
  }
  action(code: string): ControlAction | undefined {
    // Preserve the default number-pad shortcuts, unless that slot was rebound.
    const normalized = /^Numpad[1-4]$/.test(code) ? 'Digit' + code.slice(-1) : code;
    return CONTROL_ACTIONS.find(([action]) => this.value.bindings[action] === normalized)?.[0];
  }
  matches(action: ControlAction, event: KeyboardEvent): boolean {
    return this.action(eventCode(event)) === action;
  }
  setSensitivity(value: number): boolean {
    if (!Number.isFinite(value)) return false;
    this.value.sensitivity = Math.max(0.2, Math.min(3, value));
    return this.save();
  }
  bind(action: ControlAction, code: string): string | null {
    if (!validCode(code) || !this.allowed(action, code))
      return '该按键不可用；Esc 保留为返回入口，背包、地图和设置请使用键盘。';
    const conflict = CONTROL_ACTIONS.find(
      ([other]) => other !== action && this.value.bindings[other] === code,
    );
    if (conflict) return `与「${conflict[1]}」冲突，请先修改该操作。`;
    this.value.bindings[action] = code;
    return this.save() ? null : '已生效，但浏览器无法保存；刷新后将恢复原设置。';
  }
  reset(): boolean {
    this.value = defaults();
    return this.save();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private allowed(action: ControlAction, code: string): boolean {
    return (
      (code !== 'Escape' || action === 'settings') &&
      !(shellAction(action) && code.startsWith('Mouse'))
    );
  }
  private save(): boolean {
    let saved = false;
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.value));
      saved = !!this.storage;
    } catch {
      /* Keep session preferences usable. */
    }
    this.listeners.forEach((listener) => listener());
    return saved;
  }
}
export const controlSettings = new ControlSettings();
export function controlHint(text: string): string {
  return text.replace(/\b(WASD|[WASDEQLRG]|Tab|Space)\b|鼠标左键/g, (key) => {
    if (key === '鼠标左键') return controlSettings.label('mouse-primary');
    if (key === 'Space') return controlSettings.label(' ');
    if (key === 'WASD')
      return (['w', 'a', 's', 'd'] as const)
        .map((action) => controlSettings.label(action))
        .join(' / ');
    return controlSettings.label(
      key === 'Tab' ? 'inventory' : (key.toLowerCase() as ControlAction),
    );
  });
}
