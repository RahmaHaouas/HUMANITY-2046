import { DataService } from '../data/DataService';
import { THEMES } from '../data/themes';
import { FIRST_YEAR, LAST_HISTORICAL_YEAR, LAST_YEAR, THEME_IDS, type Exhibit, type ThemeId } from '../data/types';
import { Store } from '../core/Store';
import { clear, h } from './dom';
import { labelBadge } from './ExhibitPanel';
import { Modals } from './Modal';

export interface YearPanelActions {
  openExhibit(id: string): void;
  setYear(year: number): void;
  setFilter(theme: ThemeId | null): void;
}

function card(e: Exhibit, open: (id: string) => void): HTMLElement {
  const t = THEMES[e.theme];
  return h(
    'li',
    { class: 'ex-card', style: `--accent:${t.color}` },
    h('div', { class: 'ex-card-meta' }, labelBadge(e), h('span', { class: 'muted' }, `${t.glyph} ${t.short} · ${e.year}`)),
    h('h4', {}, e.title),
    h('p', {}, e.description),
    h(
      'div',
      { class: 'ex-card-foot' },
      e.source && e.status === 'historical'
        ? h('a', { href: e.source.url, target: '_blank', rel: 'noopener noreferrer', class: 'muted small' }, `Source: ${e.source.name}`)
        : h('span', { class: 'muted small' }, e.status === 'historical' ? 'No source' : 'Imagined: no source'),
      h('button', { class: 'btn small primary', onclick: () => open(e.id) }, 'Open exhibition'),
    ),
  );
}

/** Side drawer listing what the selected year holds (also the non-3D way to reach every exhibit). */
export class YearPanel {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private isOpen = false;

  constructor(private actions: YearPanelActions) {
    this.body = h('div', { class: 'yp-body' });
    this.el = h(
      'aside',
      { class: 'year-panel glass', id: 'year-panel', 'aria-label': 'Exhibitions of the selected year', hidden: true },
      h('button', { class: 'icon-btn yp-close', 'aria-label': 'Close the year panel', onclick: () => this.toggle(false) }, '✕'),
      this.body,
    );
    Store.subscribe((_s, changed) => {
      if (this.isOpen && (changed.has('year') || changed.has('timelineTheme'))) this.render();
    });
  }

  toggle(force?: boolean): void {
    this.isOpen = force ?? !this.isOpen;
    this.el.hidden = !this.isOpen;
    document.getElementById('year-panel-toggle')?.setAttribute('aria-expanded', String(this.isOpen));
    if (this.isOpen) this.render();
  }

  private render(): void {
    const { year, timelineTheme } = Store.get();
    clear(this.body);
    const list = DataService.query({ theme: timelineTheme, year });
    const future = year > LAST_HISTORICAL_YEAR;
    const scope = timelineTheme ? THEMES[timelineTheme].name : 'all worlds';
    this.body.append(
      h('p', { class: `eyebrow ${future ? 'future' : ''}` }, future ? 'FUTURE · IMAGINED SCENARIOS' : 'HISTORY · DOCUMENTED RECORDS'),
      h('h2', { class: 'yp-year' }, String(year)),
      h('p', { class: 'muted' }, `${list.length} ${future ? 'scenario' : 'exhibition'}${list.length === 1 ? '' : 's'} in ${scope}`),
    );
    if (list.length) {
      this.body.append(h('ul', { class: 'ex-list' }, ...list.map((e) => card(e, this.actions.openExhibit))));
    } else {
      const { before, after } = DataService.nearestYears(year, timelineTheme);
      this.body.append(
        h(
          'div',
          { class: 'empty-state' },
          h(
            'p',
            {},
            future
              ? `No future scenario has been written for ${year} in ${scope} yet.`
              : `No verified exhibition is currently available for ${year} in ${scope}.`,
          ),
          h(
            'div',
            { class: 'row' },
            before != null ? h('button', { class: 'btn small ghost', onclick: () => this.actions.setYear(before) }, `◀ ${before}`) : '',
            after != null ? h('button', { class: 'btn small ghost', onclick: () => this.actions.setYear(after) }, `${after} ▶`) : '',
          ),
        ),
      );
    }
    // Other worlds this year
    if (timelineTheme) {
      const others = THEME_IDS.filter((t) => t !== timelineTheme)
        .map((t) => ({ t, n: DataService.query({ theme: t, year }).length }))
        .filter((o) => o.n > 0);
      if (others.length)
        this.body.append(
          h('h3', { class: 'yp-sub' }, `Also in ${year}`),
          h('div', { class: 'row wrap' }, ...others.map((o) => h('button', { class: 'filter-chip', style: `--chip:${THEMES[o.t].color}`, onclick: () => this.actions.setFilter(o.t) }, `${THEMES[o.t].glyph} ${THEMES[o.t].short} (${o.n})`))),
        );
    }
  }
}

/** Side-by-side comparison of two periods. */
export function openCompare(actions: YearPanelActions): void {
  const { year, timelineTheme } = Store.get();
  let a = year;
  let b = year <= LAST_HISTORICAL_YEAR ? Math.min(LAST_YEAR, year + 20) : Math.max(FIRST_YEAR, year - 20);
  let theme = timelineTheme;
  const root = h('div', { class: 'compare' });
  const yearSelect = (value: number, onChange: (v: number) => void, label: string): HTMLElement => {
    const s = h('select', { 'aria-label': label, onchange: (e: Event) => onChange(Number((e.target as HTMLSelectElement).value)) });
    for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) s.append(h('option', { value: y, selected: y === value }, `${y}${y > LAST_HISTORICAL_YEAR ? ' (future)' : ''}`));
    return s;
  };
  const themeSelect = h('select', { 'aria-label': 'World', onchange: (e: Event) => ((theme = ((e.target as HTMLSelectElement).value || null) as ThemeId | null), render()) });
  themeSelect.append(h('option', { value: '', selected: theme == null }, 'All worlds'));
  for (const t of THEME_IDS) themeSelect.append(h('option', { value: t, selected: theme === t }, THEMES[t].name));

  const column = (y: number): HTMLElement => {
    const list = DataService.query({ theme, year: y });
    return h(
      'div',
      { class: 'compare-col' },
      h('h3', {}, String(y), ' ', h('span', { class: `eyebrow ${y > LAST_HISTORICAL_YEAR ? 'future' : ''}` }, y > LAST_HISTORICAL_YEAR ? 'imagined' : 'history')),
      list.length
        ? h('ul', { class: 'ex-list' }, ...list.map((e) => card(e, (id) => (Modals.closeTop(), actions.openExhibit(id)))))
        : h('p', { class: 'muted' }, `No exhibition for ${y}${theme ? ` in ${THEMES[theme].name}` : ''}.`),
    );
  };
  const cols = h('div', { class: 'compare-cols' });
  const render = (): void => cols.replaceChildren(column(a), column(b));
  root.append(
    h(
      'div',
      { class: 'row wrap compare-controls' },
      h('label', {}, 'Year A ', yearSelect(a, (v) => ((a = v), render()), 'Year A')),
      h('label', {}, 'Year B ', yearSelect(b, (v) => ((b = v), render()), 'Year B')),
      h('label', {}, 'World ', themeSelect),
    ),
    cols,
  );
  render();
  Modals.open(root, { title: 'Compare two periods', className: 'wide' });
}
