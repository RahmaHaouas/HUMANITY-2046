import { Store } from './Store';

type ActionHandler = () => void;

/**
 * Keyboard + mouse input for the 3D scene.
 * Movement keys use KeyboardEvent.code, so WASD works on AZERTY keyboards too (physical positions).
 * Gameplay input is ignored while a UI panel is open or a text field has the focus.
 */
export class Input {
  private keys = new Set<string>();
  private actions = new Map<string, ActionHandler[]>();
  /** Accumulated mouse delta since last read, in pixels. */
  private dx = 0;
  private dy = 0;
  private wheel = 0;
  private dragging = false;
  pointerLocked = false;

  constructor(private canvas: HTMLCanvasElement) {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('mousedown', this.onMouseDown);
    addEventListener('mouseup', () => (this.dragging = false));
    addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
    });
  }

  /** Register a one-shot action on a key code (e.g. 'KeyE'). */
  on(code: string, handler: ActionHandler): void {
    const list = this.actions.get(code) ?? [];
    list.push(handler);
    this.actions.set(code, list);
  }

  private gameplayBlocked(e?: Event): boolean {
    if (Store.get().uiBlocking) return true;
    const t = (e?.target ?? document.activeElement) as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.gameplayBlocked(e)) return;
    const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight'];
    // Do not steal keys from focused buttons in the HUD except movement keys.
    if (movement.includes(e.code)) {
      if (e.code === 'Space') e.preventDefault();
      this.keys.add(e.code);
    }
    if (!e.repeat) {
      const handlers = this.actions.get(e.code);
      if (handlers) handlers.forEach((h) => h());
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (Store.get().uiBlocking) return;
    this.dragging = true;
    this.canvas.focus();
    if (e.button === 0 && !this.pointerLocked && !('ontouchstart' in window)) {
      // Pointer lock gives game-like mouse look; dragging also works if it is refused.
      this.canvas.requestPointerLock?.()?.catch?.(() => undefined);
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (Store.get().uiBlocking) return;
    if (this.pointerLocked || this.dragging) {
      this.dx += e.movementX;
      this.dy += e.movementY;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.wheel += Math.sign(e.deltaY);
  };

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Movement axes in [-1, 1]: x = strafe right, y = forward. */
  axes(): { x: number; y: number } {
    if (Store.get().uiBlocking) return { x: 0, y: 0 };
    const x = (this.isDown('KeyD') ? 1 : 0) - (this.isDown('KeyA') ? 1 : 0);
    const y = (this.isDown('KeyW') ? 1 : 0) - (this.isDown('KeyS') ? 1 : 0) + this.virtualY;
    return { x: Math.max(-1, Math.min(1, x + this.virtualX)), y: Math.max(-1, Math.min(1, y)) };
  }

  /** Virtual joystick (touch devices). */
  virtualX = 0;
  virtualY = 0;

  consumeMouse(): { dx: number; dy: number; wheel: number } {
    const r = { dx: this.dx, dy: this.dy, wheel: this.wheel };
    this.dx = this.dy = this.wheel = 0;
    return r;
  }

  addLook(dx: number, dy: number): void {
    this.dx += dx;
    this.dy += dy;
  }

  releaseKeys(): void {
    this.keys.clear();
  }

  exitPointerLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
