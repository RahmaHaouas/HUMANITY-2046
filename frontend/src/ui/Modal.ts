import { Store } from '../core/Store';
import { h } from './dom';

export interface ModalOptions {
  title: string;
  className?: string;
  /** Called after the modal is removed. */
  onClose?: () => void;
  /** Label of the element that receives the focus first (defaults to the close button). */
  initialFocus?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Modal stack with focus trap. While any modal is open, gameplay input is paused (Store.uiBlocking),
 * the pointer lock is released, and Escape closes the top-most modal.
 */
class ModalManagerImpl {
  private stack: { el: HTMLElement; opts: ModalOptions; returnFocus: Element | null }[] = [];
  private root!: HTMLElement;

  mount(root: HTMLElement): void {
    this.root = root;
    addEventListener('keydown', (e) => {
      if (!this.stack.length) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.closeTop();
      } else if (e.key === 'Tab') this.trapTab(e);
    }, true);
  }

  isOpen(): boolean {
    return this.stack.length > 0;
  }

  open(body: HTMLElement, opts: ModalOptions): HTMLElement {
    if (document.pointerLockElement) document.exitPointerLock();
    const id = `modal-title-${Math.random().toString(36).slice(2, 8)}`;
    const close = h('button', { class: 'icon-btn modal-close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: () => this.close(el) }, '✕');
    const el = h(
      'div',
      { class: `modal-backdrop`, onmousedown: (e: Event) => e.target === el && this.close(el) },
      h(
        'section',
        { class: `modal glass ${opts.className ?? ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id },
        h('header', { class: 'modal-head' }, h('h2', { id }, opts.title), close),
        h('div', { class: 'modal-body' }, body),
      ),
    );
    this.stack.push({ el, opts, returnFocus: document.activeElement });
    this.root.append(el);
    Store.set({ uiBlocking: true });
    requestAnimationFrame(() => {
      el.classList.add('open');
      const first =
        (opts.initialFocus && el.querySelector<HTMLElement>(`[data-focus="${opts.initialFocus}"]`)) || close;
      first.focus();
    });
    return el;
  }

  /** Replace the body of the modal that contains `el` (used to navigate between exhibits). */
  replaceBody(modal: HTMLElement, body: HTMLElement, title: string): void {
    const b = modal.querySelector('.modal-body');
    const t = modal.querySelector('.modal-head h2');
    if (b) b.replaceChildren(body);
    if (t) t.textContent = title;
    (modal.querySelector('.modal-body') as HTMLElement | null)?.scrollTo?.(0, 0);
    modal.querySelector<HTMLElement>('.modal-close')?.focus();
  }

  close(el: HTMLElement): void {
    const i = this.stack.findIndex((m) => m.el === el);
    if (i < 0) return;
    const [m] = this.stack.splice(i, 1);
    m.el.remove();
    if (!this.stack.length) Store.set({ uiBlocking: false });
    (m.returnFocus as HTMLElement | null)?.focus?.();
    m.opts.onClose?.();
  }

  closeTop(): void {
    const top = this.stack[this.stack.length - 1];
    if (top) this.close(top.el);
  }

  closeAll(): void {
    while (this.stack.length) this.closeTop();
  }

  private trapTab(e: KeyboardEvent): void {
    const top = this.stack[this.stack.length - 1];
    const nodes = [...top.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    } else if (!top.el.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }
}

export const Modals = new ModalManagerImpl();
