import { describe, expect, it } from 'vitest';
import {
  CONTROL_ACTIONS,
  ControlSettings,
  eventCode,
} from '../../src/modules/input/control-settings';
function storage(raw: string | null = null) {
  let value = raw;
  return {
    getItem: () => value,
    setItem: (_: string, next: string) => {
      value = next;
    },
  };
}
describe('device control preferences', () => {
  it('persists sensitivity and all bindings independently of game saves', () => {
    const store = storage();
    const settings = new ControlSettings(store);
    expect(settings.snapshot.sensitivity).toBe(1);
    expect(new Set(Object.values(settings.snapshot.bindings)).size).toBe(CONTROL_ACTIONS.length);
    expect(settings.bind('e', 'KeyF')).toBeNull();
    settings.setSensitivity(1.75);
    const reloaded = new ControlSettings(store);
    expect(reloaded.label('e')).toBe('F');
    expect(reloaded.snapshot.sensitivity).toBe(1.75);
    expect(reloaded.action('KeyE')).toBeUndefined();
    expect(reloaded.action('Numpad1')).toBe('1');
    reloaded.bind('1', 'KeyZ');
    expect(reloaded.action('Numpad1')).toBeUndefined();
    reloaded.reset();
    expect(new ControlSettings(store).snapshot).toEqual(new ControlSettings(storage()).snapshot);
  });
  it('defaults cursor to middle mouse and persists, rebinds and resets it', () => {
    const store = storage();
    const settings = new ControlSettings(store);
    expect(settings.action('Mouse1')).toBe('cursor');
    expect(settings.label('cursor')).toBe('鼠标中键');
    expect(settings.bind('cursor', 'KeyW')).toContain('向前移动');
    expect(settings.bind('cursor', 'KeyU')).toBeNull();
    expect(new ControlSettings(store).action('KeyU')).toBe('cursor');
    settings.reset();
    expect(new ControlSettings(store).action('Mouse1')).toBe('cursor');
  });
  it('adds cursor to older preferences without discarding custom keys or middle mouse', () => {
    const bindings: Partial<ControlSettings['snapshot']['bindings']> = {
      ...new ControlSettings(storage()).snapshot.bindings,
    };
    delete bindings.cursor;
    bindings.w = 'KeyI';
    let settings = new ControlSettings(storage(JSON.stringify({ bindings, sensitivity: 1.8 })));
    expect(settings.action('Mouse1')).toBe('cursor');
    expect(settings.label('w')).toBe('I');
    bindings.e = 'Mouse1';
    settings = new ControlSettings(storage(JSON.stringify({ bindings, sensitivity: 1.8 })));
    expect(settings.action('Mouse1')).toBe('e');
    expect(settings.action('Backquote')).toBe('cursor');
    expect(settings.label('w')).toBe('I');
    expect(settings.sensitivity).toBe(1.8);
  });
  it('rejects collisions and reserved/browser keys without losing a binding', () => {
    const settings = new ControlSettings(storage());
    expect(settings.bind('e', 'KeyW')).toContain('向前移动');
    expect(settings.label('e')).toBe('E');
    expect(settings.bind('e', 'Escape')).not.toBeNull();
    expect(settings.bind('map', 'Mouse2')).not.toBeNull();
    expect(settings.bind('e', 'F5')).not.toBeNull();
    expect(settings.bind('settings', 'KeyP')).toBeNull();
    expect(settings.bind('e', 'Semicolon')).toBeNull();
    expect(settings.label('e')).toBe(';');
    expect(settings.bind('e', 'Mouse2')).toBeNull();
    expect(settings.action('Mouse2')).toBe('e');
  });
  it('recovers from corrupt, duplicate or invalid stored data and bounds sensitivity', () => {
    expect(new ControlSettings(storage('{bad')).label('w')).toBe('W');
    expect(new ControlSettings(storage('null')).label('w')).toBe('W');
    const value = new ControlSettings(storage()).snapshot;
    value.bindings.e = 'KeyW';
    value.sensitivity = 999;
    const settings = new ControlSettings(storage(JSON.stringify(value)));
    expect(settings.label('e')).toBe('E');
    expect(settings.snapshot.sensitivity).toBe(3);
    settings.setSensitivity(-10);
    expect(settings.snapshot.sensitivity).toBe(0.2);
    settings.setSensitivity(NaN);
    expect(settings.snapshot.sensitivity).toBe(0.2);
    const copy = settings.snapshot;
    copy.bindings.e = 'KeyF';
    expect(settings.label('e')).toBe('E');
  });
  it('retains live changes and notifies listeners if local storage fails', () => {
    const settings = new ControlSettings({
      getItem: () => {
        throw Error('blocked');
      },
      setItem: () => {
        throw Error('full');
      },
    });
    let notifications = 0;
    const unsubscribe = settings.subscribe(() => notifications++);
    expect(settings.bind('e', 'KeyF')).toContain('已生效');
    expect(settings.label('e')).toBe('F');
    expect(notifications).toBe(1);
    unsubscribe();
    expect(settings.setSensitivity(2)).toBe(false);
    expect(notifications).toBe(1);
  });
  it('uses physical key codes across keyboard layouts with a fallback for older events', () => {
    expect(eventCode({ key: 'я', code: 'KeyZ' })).toBe('KeyZ');
    expect(eventCode({ key: 'E', code: '' })).toBe('KeyE');
    expect(eventCode({ key: ' ', code: '' })).toBe('Space');
    expect(eventCode({ key: 'ArrowUp', code: '' })).toBe('ArrowUp');
  });
});
