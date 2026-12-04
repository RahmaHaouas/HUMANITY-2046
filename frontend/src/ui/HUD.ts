import { THEMES } from '../data/themes';
import { LAST_HISTORICAL_YEAR } from '../data/types';
import { Store } from '../core/Store';
import { h } from './dom';

export interface HUDActions {
  openMenu(): void;
  openSettings(): void;
  openMnemo(): void;
  toggleFreeVisit(): void;
}

/** Permanent top bar: logo, current year, current place, credits, settings, menu. */
export class HUD {
  readonly el: HTMLElement;
  private yearEl: HTMLElement;
  private eraEl: HTMLElement;
  private placeEl: HTMLElement;
  private creditsEl: HTMLElement;
  private ageEl: HTMLElement;
  private freeBtn: HTMLButtonElement;

  constructor(actions: HUDActions) {
    this.yearEl = h('span', { class: 'hud-year-value' });
    this.eraEl = h('span', { class: 'hud-era' });
    this.placeEl = h('span', { class: 'hud-place' });
    this.ageEl = h('span', { class: 'hud-age', title: 'Your explorer' });
    this.creditsEl = h('span', { class: 'hud-credits-value' });
    this.freeBtn = h(
      'button',
      { class: 'btn small free-visit glass', 'aria-pressed': 'false', title: 'Free Visit: every door open, no questions required', onclick: () => actions.toggleFreeVisit() },
      'FREE VISIT',
    ) as HTMLButtonElement;
    this.el = h(
      'header',
      { class: 'hud', role: 'banner' },
      h(
        'div',
        { class: 'hud-brand' },
        h('span', { class: 'logo' }, 'HUMANITY', h('b', {}, '2046')),
        h('span', { class: 'logo-sub' }, 'The Living Museum of Humanity'),
      ),
      h(
        'div',
        { class: 'hud-center glass', role: 'status', 'aria-live': 'off' },
        h('div', { class: 'hud-year' }, this.eraEl, this.yearEl),
        h('div', { class: 'hud-sep', 'aria-hidden': 'true' }),
        h('div', { class: 'hud-where' }, this.placeEl, this.ageEl),
      ),
      h(
        'div',
        { class: 'hud-right' },
        this.freeBtn,
        h('button', { class: 'icon-btn glass hud-mnemo', 'aria-label': 'Talk to Mnémo', title: 'Talk to Mnémo', onclick: () => actions.openMnemo() }, '🦉'),
        h('div', { class: 'hud-credits glass', title: 'Credits: earned by answering Mnémo’s questions' }, h('span', { class: 'gem', 'aria-hidden': 'true' }, '◆'), this.creditsEl, h('span', { class: 'sr-only' }, ' credits')),
        h('button', { class: 'icon-btn glass', 'aria-label': 'Settings', title: 'Settings', onclick: () => actions.openSettings() }, '⚙'),
        h('button', { class: 'icon-btn glass', 'aria-label': 'Menu (Esc)', title: 'Menu (Esc)', onclick: () => actions.openMenu() }, '☰'),
      ),
    );
    Store.subscribe(() => this.sync());
    this.sync();
  }

  setAgeText(text: string): void {
    this.ageEl.textContent = text;
  }

  private sync(): void {
    const s = Store.get();
    this.yearEl.textContent = String(s.year);
    const future = s.year > LAST_HISTORICAL_YEAR;
    this.eraEl.textContent = future ? 'FUTURE' : 'HISTORY';
    this.eraEl.classList.toggle('future', future);
    const place = s.location === 'hall' ? { name: 'Main Hall', color: '#5ff5ff', glyph: '◎' } : THEMES[s.location];
    this.placeEl.textContent = `${place.glyph}  ${place.name}`;
    this.placeEl.style.setProperty('--accent', place.color);
    this.creditsEl.textContent = String(s.credits);
    this.freeBtn.setAttribute('aria-pressed', String(s.progress.freeVisit));
    this.freeBtn.classList.toggle('on', s.progress.freeVisit);
  }
}

/** "E · Enter Health & Medicine" contextual prompt. */
export class InteractPrompt {
  readonly el: HTMLElement;
  private text: HTMLElement;
  constructor() {
    this.text = h('span', {});
    this.el = h('div', { class: 'interact-prompt glass', hidden: true, 'aria-hidden': 'true' }, h('kbd', {}, 'E'), this.text);
  }
  show(text: string | null): void {
    if (!text) {
      this.el.hidden = true;
      return;
    }
    this.text.textContent = text;
    this.el.hidden = false;
  }
}

/** Short centre-screen toast (year changes, world names). */
export class Toast {
  readonly el: HTMLElement;
  private timer = 0;
  constructor() {
    this.el = h('div', { class: 'toast', 'aria-hidden': 'true' });
  }
  show(title: string, sub = '', ms = 2200): void {
    this.el.replaceChildren(h('strong', {}, title), sub ? h('span', {}, sub) : '');
    this.el.classList.remove('show');
    void this.el.offsetWidth;
    this.el.classList.add('show');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.el.classList.remove('show'), ms);
  }
}
