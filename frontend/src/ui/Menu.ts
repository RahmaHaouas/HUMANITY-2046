import { DataService } from '../data/DataService';
import { THEMES } from '../data/themes';
import { THEME_IDS, type ThemeId } from '../data/types';
import { Store, type Settings } from '../core/Store';
import { h } from './dom';
import { Modals } from './Modal';

export interface MenuActions {
  goTo(location: 'hall' | ThemeId): void;
  focusTimeline(): void;
  openSettings(): void;
  openYearPanel(): void;
  toggleFreeVisit(): void;
  startQuiz(): void;
  talkToMnemo(): void;
}

export function openMenu(actions: MenuActions): void {
  const s = Store.get();
  const closeThen = (fn: () => void) => () => {
    Modals.closeAll();
    fn();
  };
  const body = h(
    'div',
    { class: 'menu' },
    h(
      'div',
      { class: 'menu-actions' },
      h('button', { class: 'btn primary', 'data-focus': 'resume', onclick: () => Modals.closeAll() }, '▶ Resume'),
      s.location !== 'hall' ? h('button', { class: 'btn', onclick: closeThen(() => actions.goTo('hall')) }, '◎ Return to the Main Hall') : '',
      h('button', { class: 'btn', onclick: closeThen(() => actions.focusTimeline()) }, '⟷ Timeline'),
      h('button', { class: 'btn', onclick: closeThen(() => actions.openYearPanel()) }, '☰ Exhibitions of this year (list view)'),
      h('button', { class: 'btn', onclick: closeThen(() => actions.talkToMnemo()) }, '🦉 Talk to Mnémo'),
      h('button', { class: 'btn', onclick: closeThen(() => actions.startQuiz()) }, '❓ Ask me a question (earn credits)'),
      h(
        'button',
        { class: 'btn', 'aria-pressed': String(s.progress.freeVisit), onclick: closeThen(() => actions.toggleFreeVisit()) },
        s.progress.freeVisit ? '🔓 Free Visit is ON: switch back to the journey' : '🔓 Free Visit (open every door, no questions)',
      ),
      h('button', { class: 'btn', onclick: () => actions.openSettings() }, '⚙ Settings & accessibility'),
    ),
    h(
      'p',
      { class: 'muted small' },
      `Progress: ${s.credits} credit${s.credits === 1 ? '' : 's'} · ${s.progress.correct}/${s.progress.answered} correct answers · ${s.progress.unlocked.length}/6 worlds opened · ${s.progress.opened.length} exhibitions viewed.`,
    ),
    h('h3', {}, 'Travel to a world'),
    h(
      'div',
      { class: 'world-grid' },
      ...THEME_IDS.map((t) =>
        h(
          'button',
          {
            class: `world-btn ${s.location === t ? 'current' : ''}`,
            style: `--accent:${THEMES[t].color};--accent2:${THEMES[t].color2}`,
            onclick: closeThen(() => actions.goTo(t)),
            'aria-current': s.location === t ? 'true' : undefined,
          },
          h('span', { class: 'glyph', 'aria-hidden': 'true' }, THEMES[t].glyph),
          h('strong', {}, THEMES[t].name),
          h('small', {}, `${DataService.query({ theme: t }).length} exhibitions`),
        ),
      ),
    ),
    h('h3', {}, 'Controls'),
    h(
      'dl',
      { class: 'controls' },
      ...[
        ['W A S D', 'Move'],
        ['Mouse', 'Look around (click the scene to capture the mouse)'],
        ['Shift', 'Run'],
        ['Space', 'Jump'],
        ['E', 'Interact'],
        ['Esc', 'Menu / close a panel'],
        ['Mouse wheel', 'Camera distance'],
        ['Tab', 'Reach every button without the mouse'],
      ].flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)]),
    ),
    h('h3', {}, 'About the collection'),
    h(
      'p',
      { class: 'muted small' },
      `${DataService.list().filter((e) => e.status === 'historical').length} historical records from the HUMANITY 2046 seed dataset, all awaiting curator review (labelled “History · pending curator review”), and ${DataService.list().filter((e) => e.status !== 'historical').length} imagined scenarios for 2027–2046 (labelled “Future scenario” or “Fictional innovation”). ${DataService.withheldCount()} record is withheld until a curator makes it more specific.`,
    ),
  );
  Modals.open(body, { title: 'Menu', className: 'menu-modal', initialFocus: 'resume' });
}

export function openSettings(): void {
  const s = Store.get().settings;
  const set = (patch: Partial<Settings>): void => Store.updateSettings(patch);
  const toggle = (label: string, key: 'highContrast' | 'reducedMotion' | 'invertY' | 'voice' | 'discreet', hint: string): HTMLElement => {
    const id = `set-${key}`;
    return h(
      'div',
      { class: 'setting' },
      h('input', { type: 'checkbox', id, checked: s[key], onchange: (e: Event) => set({ [key]: (e.target as HTMLInputElement).checked } as Partial<Settings>) }),
      h('label', { for: id }, h('strong', {}, label), h('small', {}, hint)),
    );
  };
  const radio = <T extends string | number>(name: string, legend: string, options: [T, string][], value: T, onPick: (v: T) => void): HTMLElement =>
    h(
      'fieldset',
      { class: 'setting-group' },
      h('legend', {}, legend),
      ...options.map(([v, label]) => {
        const id = `${name}-${v}`;
        return h(
          'span',
          { class: 'radio' },
          h('input', { type: 'radio', name, id, value: String(v), checked: v === value, onchange: () => onPick(v) }),
          h('label', { for: id }, label),
        );
      }),
    );
  const range = (label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void): HTMLElement => {
    const id = `set-${label.replace(/\W+/g, '-').toLowerCase()}`;
    return h(
      'div',
      { class: 'setting range' },
      h('label', { for: id }, h('strong', {}, label)),
      h('input', { type: 'range', id, min, max, step, value, oninput: (e: Event) => onInput(Number((e.target as HTMLInputElement).value)) }),
    );
  };

  const body = h(
    'div',
    { class: 'settings' },
    radio('lang', 'Mnémo’s language', [['en', 'English'], ['fr', 'Français']], s.language, (v) => set({ language: v })),
    toggle('Mnémo speaks aloud', 'voice', 'Subtitles are always shown, with or without voice.'),
    toggle('Discreet Mnémo', 'discreet', 'Mnémo stays silent unless you speak to it.'),
    radio('text', 'Text size', [[1, 'Standard'], [1.15, 'Large'], [1.3, 'Extra large']], s.textScale, (v) => set({ textScale: v as Settings['textScale'] })),
    radio('quality', 'Graphics', [['high', 'Full 3D (glow, shadows)'], ['light', 'Light 3D (faster, for older computers)']], s.quality, (v) => set({ quality: v })),
    toggle('High contrast', 'highContrast', 'Stronger colours and solid panels for readability.'),
    toggle('Reduced motion', 'reducedMotion', 'Stops floating, spinning and camera sway; instant transitions.'),
    toggle('Invert vertical look', 'invertY', 'Mouse up looks down.'),
    range('Mouse sensitivity', 0.3, 2.5, 0.1, s.mouseSensitivity, (v) => set({ mouseSensitivity: v })),
    range('Ambient sound volume', 0, 1, 0.05, s.ambientVolume, (v) => set({ ambientVolume: v })),
    h('p', { class: 'muted small' }, 'Settings and progress are saved in this browser only. No account is needed. Exhibition records are in English.'),
    h(
      'button',
      {
        class: 'btn ghost small',
        onclick: (e: Event) => {
          Store.resetProgress();
          (e.target as HTMLButtonElement).textContent = 'Visit reset: 3 credits, doors closed again';
        },
      },
      '↺ Reset my visit (credits and opened doors)',
    ),
  );
  Modals.open(body, { title: 'Settings & accessibility', className: 'settings-modal' });
}
