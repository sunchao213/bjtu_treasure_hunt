import { controlSettings, eventCode, type ControlSettings } from '../input/control-settings';
import type { CampusView } from '../../campus-3d/view';
import type { Point } from '../../shared/types/game';
import type { TouchControls } from './touch-controls';
import type { WorldInput } from './formal-world';
import { isTouchLayout, localTouchDelta } from '../ui/mobile-layout';

export function scaledPointerDelta(dx: number, dy: number, sensitivity = 1): [number, number] {
  const factor = Number.isFinite(sensitivity) ? Math.min(3, Math.max(0.2, sensitivity)) : 1;
  // Drop implausible browser resume/cursor-warp deltas so one event cannot spin the view.
  return [Math.max(-120, Math.min(120, dx)) * factor, Math.max(-120, Math.min(120, dy)) * factor];
}

/** Desktop mouse look: controlled horizontal and vertical camera turning. */
export function mouseLookDelta(dx: number, dy: number, sensitivity = 1): [number, number] {
  const factor = Number.isFinite(sensitivity) ? Math.min(3, Math.max(0.2, sensitivity)) : 1;
  return [Math.max(-60, Math.min(60, dx)) * factor * 0.5, Math.max(-60, Math.min(60, dy)) * factor];
}

/** Production Tab/Esc remain owned by the shell. This adapter owns world input only. */
export class FormalControls {
  private readonly abort = new AbortController();
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private firstLockedMove = true;
  private wasLocked = false;
  private suppressUnlock = false;
  private unlockTimer?: ReturnType<typeof setTimeout>;
  private drag?: { id: number; x: number; y: number };
  private mouse?: Point;
  private cursorVisible = false;
  private captureRequested = false;
  private captureDenied = false;
  private captureGeneration = 0;
  private readonly unsubscribeSettings: () => void;
  constructor(
    private readonly view: CampusView,
    private readonly touch: TouchControls,
    private readonly enabled: () => boolean,
    private readonly unlocked: () => void,
    private readonly inventoryOpen: () => boolean = () => false,
    private readonly preferences: ControlSettings = controlSettings,
  ) {
    this.unsubscribeSettings = preferences.subscribe(() => this.clear());
    const canvas = view.renderer.domElement;
    const options = { signal: this.abort.signal };
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), options);
    document.addEventListener(
      'keydown',
      (event) => {
        if (!this.enabled() || this.formFocused()) return;
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        const key = this.preferences.action(eventCode(event));
        if (!key || ['inventory', 'map', 'settings'].includes(key)) return;
        if (this.inventoryOpen() && !['w', 'a', 's', 'd'].includes(key)) return;
        if (key === 'cursor') {
          event.preventDefault();
          if (!event.repeat) this.toggleCursor();
          return;
        }
        if (/^[1-4]$/.test(key)) {
          event.preventDefault();
          if (!event.repeat) this.pressed.add(key);
          return;
        }
        event.preventDefault();
        this.keys.add(key);
        if (
          !event.repeat &&
          !['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)
        )
          this.pressed.add(key);
      },
      options,
    );
    document.addEventListener(
      'keyup',
      (event) => {
        const action = this.preferences.action(eventCode(event));
        if (action) this.keys.delete(action);
      },
      options,
    );
    document.addEventListener(
      'pointerlockchange',
      () => {
        const locked = document.pointerLockElement === canvas;
        // A pending request can finish after a menu opened or a start failed.
        if (locked && !this.captureRequested) {
          this.releaseMouse();
          return;
        }
        if (locked) this.firstLockedMove = true;
        this.mouse = undefined;
        // Browser Esc may release the lock before delivering keydown. Let the
        // shell finish that key's panel action before opening settings.
        if (this.wasLocked && !locked && !this.suppressUnlock && this.worldInputEnabled()) {
          clearTimeout(this.unlockTimer);
          this.unlockTimer = setTimeout(() => {
            this.unlockTimer = undefined;
            if (this.worldInputEnabled()) this.unlocked();
          }, 0);
        }
        this.wasLocked = locked;
        this.suppressUnlock = false;
      },
      options,
    );
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.worldInputEnabled()) return;
        canvas.focus();
        if (event.pointerType === 'touch') {
          this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
          event.preventDefault();
          canvas.setPointerCapture(event.pointerId);
        } else {
          const action = this.preferences.action('Mouse' + (event.button ?? 0));
          if (action === 'cursor') {
            event.preventDefault();
            this.toggleCursor();
            return;
          }
          if (this.cursorVisible) {
            event.preventDefault();
            this.captureMouse();
            return;
          }
          const ready =
            document.pointerLockElement === canvas ||
            !canvas.requestPointerLock ||
            this.captureDenied;
          if (action && ready && !this.formFocused()) {
            event.preventDefault();
            this.keys.add(action);
            this.pressed.add(action);
          }
          this.captureMouse();
        }
      },
      options,
    );
    canvas.addEventListener(
      'pointermove',
      (event) => {
        if (
          this.cursorVisible ||
          !this.worldInputEnabled() ||
          !view.canOrbit() ||
          this.formFocused()
        ) {
          this.mouse = undefined;
          return;
        }
        if (document.pointerLockElement === canvas) {
          if (this.firstLockedMove) {
            this.firstLockedMove = false;
            return;
          }
          view.orbitCamera(...this.mouseDelta(event.movementX, event.movementY));
        } else if (this.drag && this.drag.id === event.pointerId) {
          const delta = localTouchDelta(
            event.clientX - this.drag.x,
            event.clientY - this.drag.y,
            document.documentElement.dataset.rotated === 'true',
          );
          view.orbitCamera(...this.scaledDelta(delta.x, delta.y));
          this.drag.x = event.clientX;
          this.drag.y = event.clientY;
        } else if (event.pointerType !== 'touch') {
          if (this.mouse) {
            const dx = event.clientX - this.mouse.x;
            const dy = event.clientY - this.mouse.y;
            if (Number.isFinite(dx) && Number.isFinite(dy))
              view.orbitCamera(...this.mouseDelta(dx, dy));
          }
          this.mouse = { x: event.clientX, y: event.clientY };
        }
      },
      options,
    );
    canvas.addEventListener(
      'contextmenu',
      (event) => {
        if (this.worldInputEnabled()) event.preventDefault();
      },
      options,
    );
    canvas.addEventListener(
      'auxclick',
      (event) => {
        if (
          this.worldInputEnabled() &&
          this.preferences.action('Mouse' + event.button) === 'cursor'
        )
          event.preventDefault();
      },
      options,
    );
    const stop = (event: Event) => {
      const button = (event as PointerEvent).button;
      const action = this.preferences.action('Mouse' + (button ?? 0));
      if (event.type !== 'pointerup') {
        for (const key of [...this.keys]) {
          if (
            this.preferences.snapshot.bindings[
              key as keyof typeof this.preferences.snapshot.bindings
            ]?.startsWith('Mouse')
          )
            this.keys.delete(key);
        }
      } else if (action) this.keys.delete(action);
      this.drag = undefined;
    };
    canvas.addEventListener('pointerup', stop, options);
    canvas.addEventListener('pointercancel', stop, options);
    canvas.addEventListener('lostpointercapture', stop, options);
    document.addEventListener('pointerup', stop, options);
    canvas.addEventListener('pointerleave', () => (this.mouse = undefined), options);
    window.addEventListener('blur', () => this.clear(), options);
    document.addEventListener(
      'focusin',
      () => {
        if (this.formFocused()) this.clear();
      },
      options,
    );
  }
  private worldInputEnabled(): boolean {
    return this.enabled() && !this.inventoryOpen();
  }
  private scaledDelta(dx: number, dy: number): [number, number] {
    return scaledPointerDelta(dx, dy);
  }
  private mouseDelta(dx: number, dy: number): [number, number] {
    return mouseLookDelta(dx, dy, this.preferences.sensitivity);
  }
  private formFocused() {
    return !!document.activeElement?.closest('input,textarea,select,[contenteditable="true"]');
  }
  read(position: Point, lastAim: number): WorldInput {
    const allowed = this.enabled() && !this.formFocused();
    const inventoryOpen = this.inventoryOpen();
    const down = (key: string, touchKey = key.toUpperCase()) =>
      allowed &&
      (!inventoryOpen || ['w', 'a', 's', 'd'].includes(key)) &&
      (this.keys.has(key) ||
        this.pressed.has(key) ||
        (!inventoryOpen && this.touch.held(touchKey)));
    const raw = allowed
      ? {
          x:
            Number(down('d') || down('arrowright', 'RIGHT')) -
            Number(down('a') || down('arrowleft', 'LEFT')) +
            (inventoryOpen ? 0 : this.touch.movement.x),
          y:
            Number(down('s') || down('arrowdown', 'DOWN')) -
            Number(down('w') || down('arrowup', 'UP')) +
            (inventoryOpen ? 0 : this.touch.movement.y),
        }
      : { x: 0, y: 0 };
    const move = this.view.movementDirection(raw);
    let aim = lastAim;
    if (allowed && !inventoryOpen && isTouchLayout()) {
      const direction = this.touch.aim ?? this.touch.aimDirection;
      const world = direction ? this.view.movementDirection(direction) : move;
      if (world.x || world.y) aim = Math.atan2(world.y, world.x);
    } else if (allowed && !inventoryOpen) {
      const target = this.view.cameraAim();
      if (target && Math.hypot(target.x - position.x, target.y - position.y) > 8)
        aim = Math.atan2(target.y - position.y, target.x - position.x);
    }
    const input = {
      move,
      aim,
      interact: down('e'),
      attack: down(' ', 'SPACE') || down('mouse-primary', 'SPACE'),
      usePressed:
        allowed &&
        !inventoryOpen &&
        (this.pressed.has(' ') ||
          this.pressed.has('mouse-primary') ||
          (this.touch.justPressed?.('SPACE') ?? false)),
      hug: down('q'),
      flashlight: down('l'),
      refill: down('r'),
      flare: down('g'),
    };
    const slot = [...this.pressed].reverse().find((key) => /^[1-4]$/.test(key));
    this.pressed.clear();
    return slot && allowed && !inventoryOpen ? { ...input, quickSlot: Number(slot) - 1 } : input;
  }
  clear(preserveMouse = false): void {
    this.cursorVisible = false;
    clearTimeout(this.unlockTimer);
    this.unlockTimer = undefined;
    this.keys.clear();
    this.pressed.clear();
    if (this.drag && this.view.renderer.domElement.hasPointerCapture?.(this.drag.id))
      this.view.renderer.domElement.releasePointerCapture(this.drag.id);
    this.drag = undefined;
    this.mouse = undefined;
    this.touch.reset();
    this.view.stopCameraLook();
    if (!preserveMouse) this.releaseMouse();
  }
  private toggleCursor(): void {
    if (isTouchLayout()) return;
    if (this.cursorVisible) this.captureMouse();
    else {
      this.clear();
      this.cursorVisible = true;
    }
  }
  /** Call in a start/resume user gesture, before awaiting saves or networking. */
  captureMouse(): void {
    const canvas = this.view.renderer.domElement;
    if (this.inventoryOpen() || isTouchLayout() || !this.view.canOrbit()) return;
    this.cursorVisible = false;
    if (!canvas.requestPointerLock) return;
    this.captureRequested = true;
    if (document.pointerLockElement === canvas) return;
    const generation = ++this.captureGeneration;
    try {
      Promise.resolve(canvas.requestPointerLock())
        .then(() => {
          if (!this.captureRequested && document.pointerLockElement === canvas) this.releaseMouse();
        })
        .catch(() => {
          if (generation === this.captureGeneration) {
            this.captureRequested = false;
            this.captureDenied = true;
          }
        });
    } catch {
      this.captureDenied = true;
      this.captureRequested = false;
      // Hover look remains available without another click.
    }
  }
  releaseMouse(): void {
    this.captureRequested = false;
    this.captureGeneration++;
    this.mouse = undefined;
    if (document.pointerLockElement === this.view.renderer.domElement) {
      this.suppressUnlock = true;
      document.exitPointerLock();
    }
  }
  dispose(): void {
    this.unsubscribeSettings();
    this.clear();
    this.abort.abort();
  }
}
