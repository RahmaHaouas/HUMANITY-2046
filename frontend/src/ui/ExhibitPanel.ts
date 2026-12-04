import { DataService, displayLabel, labelClass } from '../data/DataService';
import { THEMES } from '../data/themes';
import type { Exhibit } from '../data/types';
import { h } from './dom';
import { Modals } from './Modal';

export interface ExhibitPanelActions {
  travelToYear(year: number): void;
  /** Extra buttons contributed by other systems (e.g. Mnémo "Explain"). */
  extraActions?(e: Exhibit): HTMLElement[];
  onOpen?(id: string): void;
}

function prettyType(t: string): string {
  return t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function labelBadge(e: Exhibit): HTMLElement {
  return h('span', { class: `label-badge ${labelClass(e)}` }, displayLabel(e));
}

/** Full exhibition record: every field the dataset provides, honest about what it does not. */
export class ExhibitPanel {
  private modal: HTMLElement | null = null;
  /** Id of the exhibition currently displayed (null when closed). */
  currentId: string | null = null;

  constructor(private actions: ExhibitPanelActions) {}

  open(id: string): void {
    const e = DataService.get(id);
    if (!e) return;
    this.currentId = id;
    const body = this.render(e);
    if (this.modal && document.body.contains(this.modal)) Modals.replaceBody(this.modal, body, e.title);
    else
      this.modal = Modals.open(body, {
        title: e.title,
        className: 'exhibit-modal',
        onClose: () => {
          this.modal = null;
          this.currentId = null;
        },
      });
    this.actions.onOpen?.(id);
  }

  close(): void {
    if (this.modal) Modals.close(this.modal);
  }

  private render(e: Exhibit): HTMLElement {
    const theme = THEMES[e.theme];
    const fictional = e.status !== 'historical';
    const siblings = DataService.query({ theme: e.theme });
    const idx = siblings.findIndex((s) => s.id === e.id);
    const prev = siblings[idx - 1];
    const next = siblings[idx + 1];

    const section = (title: string, ...content: (Node | string)[]): HTMLElement =>
      h('section', { class: 'ex-section' }, h('h3', {}, title), ...content);

    const media = h(
      'figure',
      { class: 'ex-media', style: `--accent:${theme.color};--accent2:${theme.color2}` },
      h('div', { class: 'ex-media-art', 'aria-hidden': 'true' }, theme.glyph),
      h(
        'figcaption',
        {},
        e.media.imageUrl
          ? `${e.media.attribution ?? ''} · ${e.media.license}`
          : 'No image yet: only media with verified reuse rights (creator, licence, attribution) will be shown here.',
      ),
    );

    const people = e.people.length
      ? h('ul', { class: 'chips' }, ...e.people.map((p) => h('li', {}, p)))
      : h('p', { class: 'muted' }, 'Not recorded.');

    const sources = fictional
      ? h(
          'div',
          {},
          h('p', { class: 'warn-box fiction' }, 'This is an imagined scenario written for the museum. It has no source because it has not happened.'),
          e.basis.length
            ? h(
                'p',
                {},
                'Extrapolated from these documented records: ',
                ...e.basis.flatMap((b, i) => {
                  const base = DataService.get(b);
                  return [
                    i ? ', ' : '',
                    base ? h('button', { class: 'link-btn', onclick: () => this.open(base.id) }, `${base.title} (${base.year})`) : b,
                  ];
                }),
              )
            : '',
        )
      : e.source
        ? h(
            'div',
            {},
            h('p', {}, h('a', { href: e.source.url, target: '_blank', rel: 'noopener noreferrer' }, e.source.name), h('span', { class: 'muted url' }, ` — ${e.source.url}`)),
            e.validation !== 'approved'
              ? h(
                  'p',
                  { class: 'warn-box pending' },
                  'Pending curator review: check the linked source to confirm the exact date, wording and people before treating this record as verified.',
                )
              : '',
          )
        : h('p', { class: 'muted' }, 'No source recorded.');

    const related = e.related.map((id) => DataService.get(id)).filter((r): r is Exhibit => !!r);

    const extra = this.actions.extraActions?.(e) ?? [];

    return h(
      'article',
      { class: 'exhibit', style: `--accent:${theme.color}` },
      h(
        'div',
        { class: 'ex-meta' },
        labelBadge(e),
        h('span', { class: 'chip' }, `${theme.glyph} ${theme.name}`),
        h('span', { class: 'chip year-chip' }, String(e.year)),
        h('span', { class: 'chip' }, prettyType(e.type)),
      ),
      h('div', { class: 'ex-grid' }, media, h('div', {}, section(fictional ? 'The scenario' : 'Description', h('p', { class: 'lead' }, e.description)), section(fictional ? 'Imagined impact' : 'Impact on humanity', h('p', {}, e.impact)))),
      section(
        'Scientific explanation',
        h('p', { class: 'muted' }, 'Not yet written for this record. The museum only shows explanations that a curator has checked.'),
      ),
      section(fictional ? 'Imagined actors' : 'Inventors, researchers & organisations', people),
      section(fictional ? 'Status' : 'Sources & references', sources),
      e.confidenceNote && e.confidenceNote !== 'source-linked' ? section('Curator note', h('p', {}, e.confidenceNote)) : '',
      related.length
        ? section(
            'Related innovations',
            h('ul', { class: 'related' }, ...related.map((r) => h('li', {}, h('button', { class: 'link-btn', onclick: () => this.open(r.id) }, `${THEMES[r.theme].glyph} ${r.title} · ${r.year}`), ' ', labelBadge(r)))),
          )
        : '',
      h(
        'nav',
        { class: 'ex-nav', 'aria-label': 'Timeline navigation' },
        h('button', { class: 'btn ghost', disabled: !prev, onclick: () => prev && this.open(prev.id) }, prev ? `◀ ${prev.year} · ${prev.title}` : '◀ Start of this world'),
        h('button', { class: 'btn primary', 'data-focus': 'travel', onclick: () => (this.actions.travelToYear(e.year), this.close()) }, `Travel to ${e.year}`),
        ...extra,
        h('button', { class: 'btn ghost', disabled: !next, onclick: () => next && this.open(next.id) }, next ? `${next.year} · ${next.title} ▶` : 'End of this world ▶'),
      ),
    );
  }
}
