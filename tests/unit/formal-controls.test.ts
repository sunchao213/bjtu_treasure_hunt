import { ControlSettings } from '../../src/modules/input/control-settings';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FormalControls,
  mouseLookDelta,
  scaledPointerDelta,
} from '../../src/modules/world/formal-controls';
import type { CampusView } from '../../src/campus-3d/view';
import type { TouchControls } from '../../src/modules/world/touch-controls';

afterEach(() => vi.unstubAllGlobals());
function setup(preferences = new ControlSettings({ getItem: () => null, setItem: () => {} })) {
  const document = Object.assign(new EventTarget(), {
    activeElement: null as null | { closest: () => object | null },
    documentElement: { dataset: { rotated: 'false' } },
    pointerLockElement: null as null | EventTarget,
    exitPointerLock: () => {
      document.pointerLockElement = null;
      document.dispatchEvent(new Event('pointerlockchange'));
    },
  });
  const canvas = Object.assign(new EventTarget(), {
    focus: vi.fn(),
    setPointerCapture: vi.fn(),
    requestPointerLock: () => {
      document.pointerLockElement = canvas;
      document.dispatchEvent(new Event('pointerlockchange'));
      return Promise.resolve();
    },
  });
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const view = {
    renderer: { domElement: canvas },
    canOrbit: () => true,
    movementDirection: (p: { x: number; y: number }) => ({ x: -p.y, y: p.x }),
    cameraAim: () => ({ x: 100, y: 0 }),
    groundPoint: (): { x: number; y: number } | undefined => undefined,
    orbitCamera: vi.fn(),
    zoomCamera: vi.fn(),
    stopCameraLook: vi.fn(),
  };
  let enabled = true;
  let inventoryOpen = false;
  const unlocked = vi.fn();
  const touch = { held: () => false, movement: { x: 0, y: 0 }, reset: vi.fn() };
  const controls = new FormalControls(
    view as unknown as CampusView,
    touch as unknown as TouchControls,
    () => enabled,
    unlocked,
    () => inventoryOpen,
    preferences,
  );
  const send = (target: EventTarget, type: string, data: Record<string, unknown>) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), data));
  const read = () => controls.read({ x: 0, y: 0 }, 0);
  return {
    document,
    canvas,
    view,
    controls,
    unlocked,
    send,
    read,
    setInventoryOpen: (value: boolean) => {
      inventoryOpen = value;
    },
    setEnabled: (value: boolean) => {
      enabled = value;
    },
  };
}
describe('formal game controls', () => {
  it('uses rebound movement, actions and hotbar keys immediately and clears held inputs', () => {
    const preferences = new ControlSettings({ getItem: () => null, setItem: () => {} });
    const t = setup(preferences);
    t.send(t.document, 'keydown', { key: 'w' });
    expect(t.read().move.x).toBe(1);
    preferences.bind('w', 'KeyI');
    expect(Math.abs(t.read().move.x)).toBe(0);
    t.send(t.document, 'keydown', { key: 'w', code: 'KeyW' });
    expect(Math.abs(t.read().move.x)).toBe(0);
    t.send(t.document, 'keydown', { key: 'i', code: 'KeyI' });
    expect(t.read().move.x).toBe(1);
    t.send(t.document, 'keyup', { key: 'i', code: 'KeyI' });
    preferences.bind('e', 'KeyF');
    preferences.bind('1', 'KeyZ');
    t.send(t.document, 'keydown', { key: 'f', code: 'KeyF' });
    expect(t.read().interact).toBe(true);
    t.send(t.document, 'keyup', { key: 'f', code: 'KeyF' });
    t.send(t.document, 'keydown', { key: 'z', code: 'KeyZ' });
    expect(t.read().quickSlot).toBe(0);
    t.send(t.document, 'keydown', { key: '1', code: 'Digit1' });
    expect(t.read().quickSlot).toBeUndefined();
    t.controls.dispose();
  });
  it('scales captured and fallback mouse look, and supports rebound mouse attack', () => {
    const preferences = new ControlSettings({ getItem: () => null, setItem: () => {} });
    const t = setup(preferences);
    preferences.setSensitivity(2);
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 120, clientY: 105 });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(20, 10);
    t.controls.captureMouse();
    t.send(t.canvas, 'pointermove', { movementX: 10, movementY: 5 });
    t.send(t.canvas, 'pointermove', { movementX: 10, movementY: 5 });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(10, 10);
    preferences.bind('mouse-primary', 'Mouse2');
    t.controls.captureMouse();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 0 });
    expect(t.read().attack).toBe(false);
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 2 });
    expect(t.read()).toMatchObject({ attack: true, usePressed: true });
    t.send(t.document, 'pointerup', { button: 2 });
    expect(t.read().attack).toBe(false);
    t.controls.dispose();
  });
  it('scales mouse look and clamps browser cursor-warp deltas', () => {
    expect(scaledPointerDelta(20, -10, 1.5)).toEqual([30, -15]);
    expect(scaledPointerDelta(900, -800, 1)).toEqual([120, -120]);
    expect(scaledPointerDelta(20, 10, Number.NaN)).toEqual([20, 10]);
  });
  it('slows desktop turning, allows vertical look both ways and honors sensitivity', () => {
    expect(mouseLookDelta(100, 20)).toEqual([30, 20]);
    expect(mouseLookDelta(0, -20, 1.5)).toEqual([0, -30]);
    expect(mouseLookDelta(-200, -100, 2)).toEqual([-60, -120]);
    expect(mouseLookDelta(0, 100)).toEqual([0, 60]);
    expect(mouseLookDelta(20, 10, 0.2)).toEqual([2, 2]);
    expect(mouseLookDelta(20, 10, 3)).toEqual([30, 30]);
  });

  it('suppresses browser context menus over the game canvas', () => {
    const t = setup();
    expect(t.send(t.canvas, 'contextmenu', {})).toBe(false);
  });

  it('shows cursor without pausing or hover look, then resumes without attacking', async () => {
    const t = setup();
    t.controls.captureMouse();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 0 });
    expect(t.read().attack).toBe(true);
    const middle = { pointerType: 'mouse', button: 1 };
    expect(t.send(t.canvas, 'pointerdown', middle)).toBe(false);
    expect(t.document.pointerLockElement).toBeNull();
    expect(t.read()).toMatchObject({ attack: false, usePressed: false });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 120, clientY: 110 });
    expect(t.view.orbitCamera).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(t.unlocked).not.toHaveBeenCalled();
    expect(t.send(t.canvas, 'auxclick', { button: 1 })).toBe(false);
    t.send(t.canvas, 'pointerdown', middle);
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.send(t.canvas, 'pointermove', { movementX: 10, movementY: 5 });
    t.send(t.canvas, 'pointermove', { movementX: 10, movementY: 5 });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(5, 5);
    t.send(t.canvas, 'pointerdown', middle);
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 0 });
    expect(t.document.pointerLockElement).toBe(t.canvas);
    expect(t.read()).toMatchObject({ attack: false, usePressed: false });
    t.controls.dispose();
  });
  it('honors keyboard and mouse cursor rebinds and ignores repeat, menus and touch', () => {
    const preferences = new ControlSettings({ getItem: () => null, setItem: () => {} });
    const t = setup(preferences);
    preferences.bind('cursor', 'KeyU');
    t.controls.captureMouse();
    const key = { key: 'u', code: 'KeyU' };
    t.send(t.document, 'keydown', key);
    expect(t.document.pointerLockElement).toBeNull();
    t.send(t.document, 'keydown', { ...key, repeat: true });
    expect(t.document.pointerLockElement).toBeNull();
    t.send(t.document, 'keyup', key);
    t.send(t.document, 'keydown', key);
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.setEnabled(false);
    t.send(t.document, 'keydown', key);
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.setEnabled(true);
    t.setInventoryOpen(true);
    t.send(t.document, 'keydown', key);
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.setInventoryOpen(false);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    t.send(t.document, 'keydown', key);
    expect(t.document.pointerLockElement).toBe(t.canvas);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    preferences.bind('cursor', 'Mouse2');
    t.controls.captureMouse();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 2 });
    expect(t.document.pointerLockElement).toBeNull();
    t.controls.dispose();
  });
  it.each(['denied', 'unavailable'])(
    'keeps intentional cursor mode still when capture is %s and clears it on resume',
    (capture) => {
      const t = setup();
      if (capture === 'unavailable')
        Object.defineProperty(t.canvas, 'requestPointerLock', { value: undefined });
      else
        vi.spyOn(t.canvas, 'requestPointerLock').mockImplementation(() => {
          throw new Error('capture denied');
        });
      t.controls.captureMouse();
      t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 1 });
      const move = (x: number) =>
        t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: x, clientY: 100 });
      move(100);
      move(110);
      expect(t.view.orbitCamera).not.toHaveBeenCalled();
      t.send(t.canvas, 'pointerdown', { pointerType: 'mouse', button: 0 });
      expect(t.read().attack).toBe(false);
      move(100);
      move(110);
      expect(t.view.orbitCamera).toHaveBeenLastCalledWith(5, 0);
      t.controls.dispose();
    },
  );

  it('allows WASD with the backpack open while keeping camera and gameplay actions blocked', () => {
    const t = setup();
    t.controls.captureMouse();
    t.controls.clear();
    t.setInventoryOpen(true);
    for (const [key, move] of [
      ['w', { x: 1, y: 0 }],
      ['a', { x: -0, y: -1 }],
      ['s', { x: -1, y: 0 }],
      ['d', { x: -0, y: 1 }],
    ] as const) {
      t.send(t.document, 'keydown', { key });
      expect(t.read().move).toEqual(move);
      t.send(t.document, 'keyup', { key });
      expect(t.read().move).toEqual({ x: -0, y: 0 });
    }
    for (const key of ['e', 'q', ' ', 'l', 'r', 'g', 'ArrowUp'])
      t.send(t.document, 'keydown', { key });
    expect(t.read()).toMatchObject({
      move: { x: -0, y: 0 },
      interact: false,
      attack: false,
      hug: false,
      flashlight: false,
      refill: false,
      flare: false,
    });
    t.controls.captureMouse();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse' });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 120, clientY: 110 });
    t.send(t.canvas, 'wheel', { deltaY: 100 });
    expect(t.document.pointerLockElement).toBeNull();
    expect(t.view.orbitCamera).not.toHaveBeenCalled();
    expect(t.view.zoomCamera).not.toHaveBeenCalled();
    t.send(t.document, 'keydown', { key: 'w' });
    t.setEnabled(false);
    expect(t.read().move).toEqual({ x: -0, y: 0 });
    t.setEnabled(true);
    t.document.activeElement = { closest: () => ({}) };
    t.send(t.document, 'focusin', {});
    expect(t.read().move).toEqual({ x: -0, y: 0 });
    t.document.activeElement = null;
    t.setInventoryOpen(false);
    t.send(t.document, 'keydown', { key: 'w' });
    t.send(t.document, 'keydown', { key: ' ' });
    expect(t.read()).toMatchObject({ move: { x: 1, y: 0 }, attack: true });
    t.controls.dispose();
  });
  it('keeps a quick action tap until the next animation frame', () => {
    const t = setup();
    t.send(t.document, 'keydown', { key: ' ' });
    t.send(t.document, 'keyup', { key: ' ' });
    expect(t.read().attack).toBe(true);
    expect(t.read().attack).toBe(false);
    t.controls.dispose();
  });
  it('looks on hover without a click, including server-driven entry, and resets re-entry deltas', () => {
    const t = setup();
    const move = (x: number, y: number) =>
      t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: x, clientY: y });
    move(100, 100);
    move(120, 110);
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(10, 10);
    t.setEnabled(false);
    move(400, 500);
    t.setEnabled(true);
    move(700, 600);
    expect(t.view.orbitCamera).toHaveBeenCalledOnce();
    move(710, 605);
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(5, 5);
    t.send(t.canvas, 'pointerleave', {});
    move(30, 40);
    expect(t.view.orbitCamera).toHaveBeenCalledTimes(2);
    t.controls.clear();
    move(500, 600);
    expect(t.view.orbitCamera).toHaveBeenCalledTimes(2);
    t.controls.dispose();
  });
  it('retains hover orbit when the browser denies pointer lock', () => {
    const t = setup();
    vi.spyOn(t.canvas, 'requestPointerLock').mockImplementation(() => {
      throw new Error('Browser capture cooldown');
    });
    t.send(t.canvas, 'pointerdown', {
      pointerType: 'mouse',
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
    t.send(t.canvas, 'pointermove', { pointerId: 1, clientX: 120, clientY: 110 });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(10, 10);
    t.send(t.document, 'pointerup', { pointerId: 1 });
    t.send(t.canvas, 'pointermove', { pointerId: 1, clientX: 140, clientY: 120 });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(10, 10);
    expect(t.view.orbitCamera).toHaveBeenCalledTimes(2);
    t.controls.dispose();
  });
  it('converts portrait drag into the rotated landscape camera axes', () => {
    const t = setup();
    t.document.documentElement.dataset.rotated = 'true';
    t.send(t.canvas, 'pointerdown', {
      pointerType: 'touch',
      pointerId: 7,
      clientX: 100,
      clientY: 100,
    });
    t.send(t.canvas, 'pointermove', {
      pointerType: 'touch',
      pointerId: 7,
      clientX: 112,
      clientY: 140,
    });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(40, -12);
    t.send(t.canvas, 'pointerup', { pointerId: 7 });
    t.send(t.canvas, 'pointermove', {
      pointerType: 'touch',
      pointerId: 7,
      clientX: 140,
      clientY: 170,
    });
    expect(t.view.orbitCamera).toHaveBeenCalledOnce();
    t.controls.dispose();
  });
  it('keeps L/R/G equipment and delegates Tab/Esc exclusively to the shell', () => {
    const t = setup();
    for (const key of ['Tab', 'Escape', 'l', 'r', 'g', 'w']) t.send(t.document, 'keydown', { key });
    expect(t.read()).toMatchObject({
      flashlight: true,
      refill: true,
      flare: true,
      move: { x: 1, y: 0 },
    });
    t.controls.clear();
    expect(t.read().refill).toBe(false);
    t.controls.dispose();
  });
  it('captures at start before input is enabled, preserves capture through raid reset and releases on failure/menu', () => {
    const t = setup();
    t.setEnabled(false);
    t.controls.captureMouse();
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.controls.clear(true);
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.setEnabled(true);
    t.controls.clear();
    expect(t.document.pointerLockElement).toBeNull();
    expect(t.unlocked).not.toHaveBeenCalled();
    t.controls.captureMouse();
    expect(t.document.pointerLockElement).toBe(t.canvas);
    t.controls.releaseMouse();
    expect(t.document.pointerLockElement).toBeNull();
    t.controls.dispose();
  });
  it('cancels delayed capture when a menu opens or the controller is disposed', async () => {
    const t = setup();
    let finish!: () => void;
    vi.spyOn(t.canvas, 'requestPointerLock').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            t.document.pointerLockElement = t.canvas;
            t.document.dispatchEvent(new Event('pointerlockchange'));
            resolve();
          };
        }),
    );
    t.controls.captureMouse();
    t.controls.clear();
    finish();
    await Promise.resolve();
    expect(t.document.pointerLockElement).toBeNull();
    t.controls.captureMouse();
    t.controls.dispose();
    finish();
    await Promise.resolve();
    expect(t.document.pointerLockElement).toBeNull();
    expect(t.unlocked).not.toHaveBeenCalled();
  });
  it('uses the camera direction for desktop aim even when capture is denied', async () => {
    const t = setup();
    vi.spyOn(t.canvas, 'requestPointerLock').mockRejectedValue(new Error('Capture denied'));
    t.controls.captureMouse();
    await Promise.resolve();
    t.view.groundPoint = () => ({ x: 0, y: 100 });
    t.send(t.canvas, 'pointermove', { pointerType: 'mouse', clientX: 200, clientY: 150 });
    expect(t.read().aim).toBe(0);
    t.controls.dispose();
  });
  it('ignores typing and hidden/pause surfaces without leaving held movement', () => {
    const t = setup();
    t.document.activeElement = { closest: () => ({}) };
    t.send(t.document, 'keydown', { key: 'w' });
    expect(t.read().move).toEqual({ x: -0, y: 0 });
    t.document.activeElement = null;
    t.send(t.document, 'keydown', { key: 'w' });
    t.setEnabled(false);
    expect(t.read().move).toEqual({ x: -0, y: 0 });
    t.controls.clear();
    t.setEnabled(true);
    expect(t.read().move).toEqual({ x: -0, y: 0 });
    t.controls.dispose();
  });
  it('avoids the first locked delta and opens settings only for an unsuppressed release', async () => {
    const t = setup();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse' });
    t.send(t.canvas, 'pointermove', { movementX: 900, movementY: -400 });
    expect(t.view.orbitCamera).not.toHaveBeenCalled();
    t.send(t.canvas, 'pointermove', { movementX: 8, movementY: -3 });
    expect(t.view.orbitCamera).toHaveBeenLastCalledWith(4, -3);
    t.controls.clear();
    expect(t.unlocked).not.toHaveBeenCalled();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse' });
    t.document.exitPointerLock();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(t.unlocked).toHaveBeenCalledOnce();
    t.controls.dispose();
  });
  it('lets the shell consume Esc even when the browser releases capture first', async () => {
    const t = setup();
    t.send(t.canvas, 'pointerdown', { pointerType: 'mouse' });
    t.document.exitPointerLock();
    // Same Esc closes the backpack. Shell clears controls for that action.
    t.controls.clear();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(t.unlocked).not.toHaveBeenCalled();
    t.controls.dispose();
  });
  it('clears held movement and attacks when typing begins', () => {
    const t = setup();
    t.send(t.document, 'keydown', { key: 'w' });
    t.send(t.document, 'keydown', { key: ' ' });
    t.document.activeElement = { closest: () => ({}) };
    t.send(t.document, 'focusin', {});
    t.document.activeElement = null;
    expect(t.read()).toMatchObject({ move: { x: -0, y: 0 }, attack: false });
    t.controls.dispose();
  });
  it('selects every shortcut including empty positions and filters repeat, modifiers and menus', () => {
    const t = setup();
    for (let digit = 1; digit <= 4; digit++) {
      t.send(t.document, 'keydown', { key: String(digit), code: 'Digit' + digit });
      expect(t.read().quickSlot).toBe(digit - 1);
      expect(t.read().quickSlot).toBeUndefined();
    }
    t.send(t.document, 'keydown', { key: 'End', code: 'Numpad1' });
    expect(t.read().quickSlot).toBe(0);
    for (const data of [{ repeat: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      t.send(t.document, 'keydown', { key: '4', code: 'Digit4', ...data });
      expect(t.read().quickSlot).toBeUndefined();
    }
    t.setInventoryOpen(true);
    t.send(t.document, 'keydown', { key: '4', code: 'Digit4' });
    expect(t.read().quickSlot).toBeUndefined();
    t.setInventoryOpen(false);
    t.document.activeElement = { closest: () => ({}) };
    t.send(t.document, 'keydown', { key: '4', code: 'Digit4' });
    expect(t.read().quickSlot).toBeUndefined();
    t.document.activeElement = null;
    t.setEnabled(false);
    t.send(t.document, 'keydown', { key: '4', code: 'Digit4' });
    expect(t.read().quickSlot).toBeUndefined();
    t.controls.dispose();
  });
  it('uses left clicks after capture, retains fast clicks for one frame, and clears held clicks', () => {
    const t = setup();
    const mouse = { pointerType: 'mouse', button: 0 };
    t.send(t.canvas, 'pointerdown', mouse);
    expect(t.read().attack).toBe(false);
    t.send(t.canvas, 'pointerdown', mouse);
    t.send(t.document, 'pointerup', mouse);
    expect(t.read()).toMatchObject({ attack: true, usePressed: true });
    expect(t.read().attack).toBe(false);
    t.send(t.canvas, 'pointerdown', mouse);
    expect(t.read()).toMatchObject({ attack: true, usePressed: true });
    t.send(t.document, 'pointerup', mouse);
    t.send(t.canvas, 'pointerdown', mouse);
    expect(t.read()).toMatchObject({ attack: true, usePressed: true });
    expect(t.read()).toMatchObject({ attack: true, usePressed: false });
    t.controls.clear();
    expect(t.read().attack).toBe(false);
    t.setInventoryOpen(true);
    t.send(t.canvas, 'pointerdown', mouse);
    expect(t.read().attack).toBe(false);
    t.controls.dispose();
  });
});
