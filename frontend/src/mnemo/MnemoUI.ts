import { THEMES } from '../data/themes';
import { DataService } from '../data/DataService';
import { h } from '../ui/dom';
import { lang, t } from './i18n';
import type { SourceRef } from './MnemoBrain';

export type MnemoState = 'idle' | 'speaking' | 'listening' | 'thinking' | 'happy' | 'explaining' | 'warning' | 'celebrating' | 'silent';

export const STATE_LABEL: Record<MnemoState, { en: string; fr: string }> = {
  idle: { en: 'ready', fr: 'disponible' },
  speaking: { en: 'speaking', fr: 'parle' },
  listening: { en: 'listening…', fr: 'écoute…' },
  thinking: { en: 'thinking…', fr: 'réfléchit…' },
  happy: { en: 'happy', fr: 'ravie' },
  explaining: { en: 'explaining', fr: 'explique' },
  warning: { en: 'careful', fr: 'attention' },
  celebrating: { en: 'celebrating!', fr: 'fête !' },
  silent: { en: 'discreet', fr: 'discrète' },
};

export interface QuickReply {
  label: string;
  run: () => void;
}

export interface MnemoUIActions {
  ask(text: string): void;
  listen(): void;
  toggleVoice(): void;
  toggleDiscreet(): void;
  openExhibit(id: string): void;
}

/** Owl portrait used in the dock and chat (the 3D owl follows the explorer in the scene). */
export function owlSvg(): SVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true" class="owl-svg">
    <defs><radialGradient id="owlBody" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#eaf4ff"/><stop offset="1" stop-color="#8aa6c8"/></radialGradient></defs>
    <path d="M14 14 L22 22 M50 14 L42 22" stroke="#cfe3ff" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="32" cy="36" rx="20" ry="22" fill="url(#owlBody)"/>
    <ellipse cx="32" cy="45" rx="11" ry="11" fill="#1b2c4f"/>
    <path d="M26 42 l6 4 6-4 M26 48 l6 4 6-4" stroke="var(--owl-eye)" stroke-width="1.5" fill="none" opacity=".8"/>
    <circle cx="23" cy="30" r="8.5" fill="#0b1530" stroke="var(--owl-eye)" stroke-width="2.5"/>
    <circle cx="41" cy="30" r="8.5" fill="#0b1530" stroke="var(--owl-eye)" stroke-width="2.5"/>
    <circle class="owl-pupil" cx="23" cy="30" r="3.6" fill="var(--owl-eye)"/>
    <circle class="owl-pupil" cx="41" cy="30" r="3.6" fill="var(--owl-eye)"/>
    <path d="M29 36 L32 41 L35 36 Z" fill="#ffc34d"/>
  </svg>`;
  return wrap.firstElementChild as SVGElement;
}

export class MnemoUI {
  readonly el: HTMLElement;
  private bubble: HTMLElement;
  private bubbleText: HTMLElement;
  private bubbleExtras: HTMLElement;
  private chat: HTMLElement;
  private log: HTMLOListElement;
  private input: HTMLInputElement;
  private stateEl: HTMLElement;
  private portrait: HTMLButtonElement;
  private micBtn: HTMLButtonElement;
  private voiceBtn: HTMLButtonElement;
  private discreetBtn: HTMLButtonElement;
  private statusEl: HTMLElement;
  private hideTimer = 0;

  constructor(private actions: MnemoUIActions) {
    this.stateEl = h('span', { class: 'mnemo-state' });
    this.portrait = h(
      'button',
      { class: 'mnemo-portrait', 'aria-label': 'Open the conversation with Mnémo', 'aria-expanded': 'false', 'aria-controls': 'mnemo-chat', onclick: () => this.toggleChat() },
      owlSvg(),
    ) as HTMLButtonElement;
    this.micBtn = h('button', { class: 'icon-btn mnemo-mic', 'aria-pressed': 'false', onclick: () => this.actions.listen() }, '🎤') as HTMLButtonElement;
    this.voiceBtn = h('button', { class: 'icon-btn', 'aria-pressed': 'true', onclick: () => this.actions.toggleVoice() }, '🔊') as HTMLButtonElement;
    this.discreetBtn = h('button', { class: 'icon-btn', 'aria-pressed': 'false', onclick: () => this.actions.toggleDiscreet() }, '🌙') as HTMLButtonElement;

    this.bubbleText = h('p', { class: 'mnemo-text' });
    this.bubbleExtras = h('div', { class: 'mnemo-extras' });
    this.bubble = h(
      'div',
      { class: 'mnemo-bubble glass', role: 'status', 'aria-live': 'polite', hidden: true },
      h('span', { class: 'mnemo-bubble-name', 'aria-hidden': 'true' }, 'MNÉMO'),
      this.bubbleText,
      this.bubbleExtras,
    );

    this.log = h('ol', { class: 'mnemo-log', 'aria-label': 'Conversation' }) as HTMLOListElement;
    this.input = h('input', { type: 'text', maxlength: 1000, autocomplete: 'off', 'aria-label': 'Your question for Mnémo' }) as HTMLInputElement;
    this.statusEl = h('p', { class: 'mnemo-status muted small' });
    const suggestions = h('div', { class: 'mnemo-suggest row wrap' });
    this.chat = h(
      'section',
      { class: 'mnemo-chat glass', id: 'mnemo-chat', 'aria-label': 'Conversation with Mnémo', hidden: true },
      h('header', { class: 'row' }, h('strong', {}, 'Mnémo'), this.statusEl, h('button', { class: 'icon-btn small-icon', 'aria-label': 'Close the conversation', onclick: () => this.toggleChat(false) }, '✕')),
      this.log,
      suggestions,
      h(
        'form',
        {
          class: 'mnemo-form',
          onsubmit: (e: Event) => {
            e.preventDefault();
            const q = this.input.value.trim();
            if (!q) return;
            this.input.value = '';
            this.actions.ask(q);
          },
        },
        this.input,
        h('button', { class: 'btn primary small', type: 'submit' }, '➤'),
      ),
    );
    this.renderSuggestions(suggestions);

    this.el = h(
      'div',
      { class: 'mnemo-root' },
      this.chat,
      this.bubble,
      h(
        'section',
        { class: 'mnemo-dock glass', 'aria-label': 'Mnémo, your guide' },
        this.portrait,
        h('div', { class: 'mnemo-id' }, h('strong', {}, 'Mnémo'), this.stateEl),
        h('div', { class: 'mnemo-buttons' }, this.micBtn, this.voiceBtn, this.discreetBtn),
      ),
    );
    this.relabel();
  }

  private renderSuggestions(box: HTMLElement): void {
    const fr = lang() === 'fr';
    const items = fr
      ? ["Que s'est-il passé cette année ?", 'Explique cette exposition', 'Emmène-moi dans l’espace', 'Pose-moi une question', 'Tais-toi']
      : ['What happened this year?', 'Explain this exhibition', 'Take me to Space', 'Quiz me', 'Be quiet'];
    box.replaceChildren(...items.map((s) => h('button', { class: 'filter-chip', type: 'button', onclick: () => this.actions.ask(s) }, s)));
  }

  /** Re-apply labels in the current language. */
  relabel(): void {
    const fr = lang() === 'fr';
    this.micBtn.setAttribute('aria-label', fr ? 'Parler à Mnémo (micro)' : 'Talk to Mnémo (microphone)');
    this.micBtn.title = this.micBtn.getAttribute('aria-label')!;
    this.voiceBtn.setAttribute('aria-label', fr ? 'Voix de Mnémo' : 'Mnémo’s voice');
    this.voiceBtn.title = this.voiceBtn.getAttribute('aria-label')!;
    this.discreetBtn.setAttribute('aria-label', fr ? 'Mode discret' : 'Discreet mode');
    this.discreetBtn.title = fr ? 'Mode discret : Mnémo ne parle que si on l’appelle' : 'Discreet mode: Mnémo only speaks when spoken to';
    this.input.placeholder = t('inputPlaceholder');
    const sugg = this.chat.querySelector('.mnemo-suggest') as HTMLElement | null;
    if (sugg) this.renderSuggestions(sugg);
  }

  setState(s: MnemoState): void {
    this.el.dataset.state = s;
    this.stateEl.textContent = STATE_LABEL[s][lang()];
    this.micBtn.setAttribute('aria-pressed', String(s === 'listening'));
  }

  setToggles(voice: boolean, discreet: boolean, micSupported: boolean): void {
    this.voiceBtn.setAttribute('aria-pressed', String(voice));
    this.voiceBtn.textContent = voice ? '🔊' : '🔇';
    this.discreetBtn.setAttribute('aria-pressed', String(discreet));
    this.micBtn.disabled = false;
    this.micBtn.classList.toggle('unsupported', !micSupported);
  }

  setStatus(text: string): void {
    this.statusEl.textContent = text;
  }

  isChatOpen(): boolean {
    return !this.chat.hidden;
  }

  toggleChat(force?: boolean): void {
    const open = force ?? this.chat.hidden;
    this.chat.hidden = !open;
    this.portrait.setAttribute('aria-expanded', String(open));
    if (open) {
      this.input.focus();
      this.log.scrollTop = this.log.scrollHeight;
    }
  }

  isTyping(): boolean {
    return document.activeElement === this.input && this.input.value.length > 0;
  }

  addVisitor(text: string): void {
    this.log.append(h('li', { class: 'from-visitor' }, text));
    this.log.scrollTop = this.log.scrollHeight;
  }

  /** Show a Mnémo line: subtitle bubble + conversation log. */
  showLine(text: string, sources: SourceRef[] = [], quick: QuickReply[] = [], uncertain = false): void {
    this.bubbleText.textContent = text;
    this.bubbleExtras.replaceChildren();
    const srcEls = sources.map((s) => this.sourceChip(s));
    if (srcEls.length) this.bubbleExtras.append(h('div', { class: 'mnemo-sources' }, ...srcEls));
    if (uncertain) this.bubbleExtras.append(h('p', { class: 'mnemo-uncertain' }, lang() === 'fr' ? '⚠ Réponse partielle : les archives ne couvrent pas tout.' : '⚠ Partial answer: the records do not cover everything.'));
    if (quick.length)
      this.bubbleExtras.append(
        h(
          'div',
          { class: 'row wrap' },
          ...quick.map((q) =>
            h(
              'button',
              {
                class: 'btn small',
                onclick: () => {
                  this.hideBubble();
                  q.run();
                },
              },
              q.label,
            ),
          ),
        ),
      );
    this.bubble.hidden = false;
    this.bubble.classList.remove('show');
    void this.bubble.offsetWidth;
    this.bubble.classList.add('show');
    clearTimeout(this.hideTimer);
    const ms = Math.max(6000, text.length * 70) + (quick.length ? 8000 : 0) + (sources.length ? 4000 : 0);
    this.hideTimer = window.setTimeout(() => this.hideBubble(), ms);

    const li = h('li', { class: 'from-mnemo' }, text);
    if (sources.length) li.append(h('div', { class: 'mnemo-sources' }, ...sources.map((s) => this.sourceChip(s))));
    this.log.append(li);
    this.log.scrollTop = this.log.scrollHeight;
  }

  hideBubble(): void {
    this.bubble.classList.remove('show');
    this.bubble.hidden = true;
  }

  private sourceChip(s: SourceRef): HTMLElement {
    const e = DataService.get(s.id);
    const color = e ? THEMES[e.theme].color : 'var(--accent)';
    const cls = s.label.startsWith('FICTIONAL') ? 'fiction' : s.label.startsWith('FUTURE') ? 'future' : s.label.startsWith('VERIFIED') ? 'history' : 'pending';
    return h(
      'span',
      { class: 'src-chip', style: `--chip:${color}` },
      h('button', { class: 'link-btn', onclick: () => this.actions.openExhibit(s.id), title: s.label }, `${s.title} · ${s.year}`),
      h('span', { class: `label-badge ${cls}` }, cls === 'pending' ? (lang() === 'fr' ? 'à vérifier' : 'pending review') : cls === 'history' ? (lang() === 'fr' ? 'vérifié' : 'verified') : cls === 'future' ? (lang() === 'fr' ? 'futur' : 'future') : 'fiction'),
      s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Source for ${s.title}` }, '↗') : '',
    );
  }
}
