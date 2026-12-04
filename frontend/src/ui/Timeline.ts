import { DataService } from '../data/DataService';
import { THEMES } from '../data/themes';
import { FIRST_YEAR, LAST_HISTORICAL_YEAR, LAST_YEAR, THEME_IDS, type ThemeId } from '../data/types';
import { Store } from '../core/Store';
import { clear, h } from './dom';

export interface TimelineActions {
  setYear(year: number): void;
  setFilter(theme: ThemeId | null): void;
  toggleYearPanel(): void;
  compare(): void;
}

/**
 * Horizontal holographic timeline: every year 2006–2046 is a selectable stop.
 * Keyboard: the track is a radiogroup (←/→, Home/End, PageUp/PageDown = ±5 years).
 * Pointer: click a year, or drag along the track to scrub continuously.
 */
export class Timeline {
  readonly el: HTMLElement;
  private track: HTMLElement;
  private filters: HTMLElement;
  private stops: HTMLButtonElement[] = [];
  private handle: HTMLElement;
  private scrubbing = false;

  constructor(private actions: TimelineActions) {
    this.filters = h('div', { class: 'tl-filters', role: 'group', 'aria-label': 'Filter the timeline by world' });
    this.track = h('div', { class: 'tl-track', role: 'radiogroup', 'aria-label': 'Year, from 2006 to 2046' });
    this.handle = h('div', { class: 'tl-handle', 'aria-hidden': 'true' });

    const futureStart = ((LAST_HISTORICAL_YEAR + 1 - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR + 1)) * 100;
    const zones = h(
      'div',
      { class: 'tl-zones', 'aria-hidden': 'true' },
      h('span', { class: 'zone history', style: `width:${futureStart}%` }, 'HISTORY 2006 – 2026 · documented, with sources'),
      h('span', { class: 'zone future', style: `width:${100 - futureStart}%` }, 'FUTURE 2027 – 2046 · imagined scenarios'),
    );

    for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
      const b = h(
        'button',
        {
          class: `tl-stop ${y > LAST_HISTORICAL_YEAR ? 'future' : ''} ${(y % 5 === 0 && LAST_YEAR - y > 2) || y === FIRST_YEAR || y === LAST_YEAR ? 'major' : ''}`,
          role: 'radio',
          'data-year': y,
          tabindex: -1,
          onclick: () => this.actions.setYear(y),
        },
        h('span', { class: 'tl-dot' }),
        h('span', { class: 'tl-label' }, String(y)),
      ) as HTMLButtonElement;
      this.stops.push(b);
      this.track.append(b);
    }
    this.track.append(this.handle);
    this.track.addEventListener('keydown', this.onKey);
    this.track.addEventListener('pointerdown', this.onPointerDown);
    addEventListener('pointermove', this.onPointerMove);
    addEventListener('pointerup', () => (this.scrubbing = false));

    const prev = h('button', { class: 'icon-btn', 'aria-label': 'Previous year', title: 'Previous year', onclick: () => this.actions.setYear(Store.get().year - 1) }, '◀');
    const next = h('button', { class: 'icon-btn', 'aria-label': 'Next year', title: 'Next year', onclick: () => this.actions.setYear(Store.get().year + 1) }, '▶');

    this.el = h(
      'section',
      { class: 'timeline glass', 'aria-label': 'Timeline' },
      h(
        'div',
        { class: 'tl-top' },
        this.filters,
        h(
          'div',
          { class: 'tl-tools' },
          h('button', { class: 'btn small ghost', onclick: () => this.actions.compare(), title: 'Compare two years side by side' }, '⇄ Compare'),
          h('button', { class: 'btn small', id: 'year-panel-toggle', 'aria-expanded': 'false', onclick: () => this.actions.toggleYearPanel() }, '☰ This year'),
        ),
      ),
      h('div', { class: 'tl-row' }, prev, h('div', { class: 'tl-track-wrap' }, zones, this.track), next),
    );

    this.renderFilters();
    Store.subscribe((_s, changed) => {
      if (changed.has('year')) this.syncYear();
      if (changed.has('timelineTheme')) {
        this.renderFilters();
        this.renderCounts();
      }
    });
    this.renderCounts();
    this.syncYear();
  }

  focus(): void {
    this.stops[Store.get().year - FIRST_YEAR]?.focus();
  }

  private renderFilters(): void {
    clear(this.filters);
    const current = Store.get().timelineTheme;
    const mk = (id: ThemeId | null, label: string, color: string): HTMLElement =>
      h(
        'button',
        {
          class: `filter-chip ${current === id ? 'active' : ''}`,
          'aria-pressed': String(current === id),
          style: `--chip:${color}`,
          onclick: () => this.actions.setFilter(id),
        },
        label,
      );
    this.filters.append(mk(null, 'All worlds', '#5ff5ff'));
    for (const id of THEME_IDS) this.filters.append(mk(id, `${THEMES[id].glyph} ${THEMES[id].short}`, THEMES[id].color));
  }

  private renderCounts(): void {
    const theme = Store.get().timelineTheme;
    const counts = DataService.countByYear(theme);
    for (const b of this.stops) {
      const y = Number(b.dataset.year);
      const n = counts.get(y) ?? 0;
      b.classList.toggle('has', n > 0);
      b.style.setProperty('--n', String(Math.min(n, 6)));
      const scope = theme ? THEMES[theme].name : 'all worlds';
      const kind = y > LAST_HISTORICAL_YEAR ? 'imagined scenario' : 'exhibition';
      b.setAttribute('aria-label', `${y}: ${n ? `${n} ${kind}${n > 1 ? 's' : ''}` : `no ${kind}`} in ${scope}`);
      b.title = `${y} · ${n} ${kind}${n === 1 ? '' : 's'}`;
    }
  }

  private syncYear(): void {
    const year = Store.get().year;
    for (const b of this.stops) {
      const sel = Number(b.dataset.year) === year;
      b.setAttribute('aria-checked', String(sel));
      b.tabIndex = sel ? 0 : -1;
      b.classList.toggle('selected', sel);
    }
    const i = year - FIRST_YEAR;
    this.handle.style.left = `${((i + 0.5) / (LAST_YEAR - FIRST_YEAR + 1)) * 100}%`;
    if (this.track.contains(document.activeElement)) this.stops[i]?.focus();
  }

  private onKey = (e: KeyboardEvent): void => {
    const y = Store.get().year;
    const map: Record<string, number> = {
      ArrowLeft: y - 1,
      ArrowDown: y - 1,
      ArrowRight: y + 1,
      ArrowUp: y + 1,
      PageDown: y - 5,
      PageUp: y + 5,
      Home: FIRST_YEAR,
      End: LAST_YEAR,
    };
    if (e.key in map) {
      e.preventDefault();
      e.stopPropagation();
      this.actions.setYear(map[e.key]);
    }
  };

  private yearAt(clientX: number): number {
    const r = this.track.getBoundingClientRect();
    const k = Math.min(0.9999, Math.max(0, (clientX - r.left) / r.width));
    return FIRST_YEAR + Math.floor(k * (LAST_YEAR - FIRST_YEAR + 1));
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.scrubbing = true;
    this.actions.setYear(this.yearAt(e.clientX));
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.scrubbing) return;
    const y = this.yearAt(e.clientX);
    if (y !== Store.get().year) this.actions.setYear(y);
  };
}
