import { Store, type Location } from '../core/Store';
import { DataService } from '../data/DataService';
import { THEMES } from '../data/themes';
import { LAST_HISTORICAL_YEAR, type ThemeId } from '../data/types';
import { WORLD_NAMES_FR, WORLD_WELCOME_FR, lang, t } from './i18n';
import { MnemoBrain, type Answer, type MnemoContext, type Turn } from './MnemoBrain';
import type { MnemoModel } from './MnemoModel';
import { execute, type ToolCall, type ToolHost } from './MnemoTools';
import { MnemoUI, type MnemoState, type QuickReply } from './MnemoUI';
import { Speech } from './Speech';

const PROACTIVE_COOLDOWN_MS = 20000;
const IDLE_HINT_MS = 60000;

export interface MnemoHost extends ToolHost {
  /** The exhibition in front of the visitor, if any. */
  currentExhibit(): string | null;
  isModalOpen(): boolean;
}

/**
 * Mnémo's behaviour: conversation, voice, context-aware remarks and museum control.
 *
 * Knowing when to stay silent:
 * - discreet mode: no unsolicited remark at all, answers only;
 * - never interrupts while the visitor is typing or listening;
 * - unsolicited remarks are rate-limited and never repeated;
 * - voice can be muted independently (subtitles always remain).
 */
export class MnemoController {
  readonly ui: MnemoUI;
  readonly brain = new MnemoBrain();
  readonly speech = new Speech();
  private model: MnemoModel | null = null;
  private state: MnemoState = 'idle';
  private history: Turn[] = [];
  private said = new Set<string>();
  private lastProactive = 0;
  private lastActivity = performance.now();
  private reactTimer = 0;
  private busy = false;

  constructor(private host: MnemoHost) {
    this.ui = new MnemoUI({
      ask: (q) => void this.ask(q),
      listen: () => void this.listen(),
      toggleVoice: () => this.setVoice(!Store.get().settings.voice),
      toggleDiscreet: () => this.setDiscreet(!Store.get().settings.discreet),
      openExhibit: (id) => this.host.openExhibit(id),
    });
    this.syncToggles();
    Store.subscribe((_s, changed) => {
      if (changed.has('settings')) {
        this.syncToggles();
        this.ui.relabel();
        this.setState(this.restingState());
      }
    });
    this.setState(this.restingState());
    void this.brain.checkBackend().then((st) => this.ui.setStatus(this.statusText(st.online, st.llm?.provider)));
  }

  attachModel(m: MnemoModel): void {
    this.model = m;
    m.setState(this.state);
  }

  private statusText(online: boolean, provider?: string): string {
    const fr = lang() === 'fr';
    if (!online) return fr ? 'hors ligne · fiches locales' : 'offline · local records';
    return provider ? (fr ? `archives + IA (${provider})` : `archives + AI (${provider})`) : fr ? 'archives (sans IA générative)' : 'archives (no generative AI)';
  }

  private context(): MnemoContext {
    const s = Store.get();
    return { year: s.year, location: s.location, exhibitId: this.host.currentExhibit(), language: s.settings.language };
  }

  private restingState(): MnemoState {
    return Store.get().settings.discreet ? 'silent' : 'idle';
  }

  setState(s: MnemoState): void {
    this.state = s;
    this.ui.setState(s);
    this.model?.setState(s);
  }

  /** Brief emotional reaction, then back to rest. */
  react(s: MnemoState, ms = 2200): void {
    clearTimeout(this.reactTimer);
    this.setState(s);
    this.reactTimer = window.setTimeout(() => {
      if (this.state === s) this.setState(this.restingState());
    }, ms);
  }

  private syncToggles(): void {
    const st = Store.get().settings;
    this.ui.setToggles(st.voice, st.discreet, this.speech.sttSupported);
  }

  // ---------------------------------------------------------------- speaking

  /** Show (and, if voice is on, speak) a line. */
  async say(text: string, opts: { sources?: Answer['sources']; quick?: QuickReply[]; mood?: MnemoState; uncertain?: boolean } = {}): Promise<void> {
    if (!text) return;
    this.ui.showLine(text, opts.sources, opts.quick, opts.uncertain);
    this.history.push({ role: 'mnemo', text });
    const mood = opts.mood ?? 'speaking';
    if (Store.get().settings.voice && this.speech.ttsSupported) {
      this.setState(mood === 'idle' ? 'speaking' : mood);
      await this.speech.speak(text, lang());
      if (this.state === mood || this.state === 'speaking') this.setState(this.restingState());
    } else {
      this.react(mood === 'speaking' ? 'explaining' : mood, Math.min(4000, 1200 + text.length * 25));
    }
  }

  /** Unsolicited remark: subject to discreet mode, cooldown and no-repeat rules. */
  proactive(key: string, text: string, quick: QuickReply[] = [], force = false): void {
    const s = Store.get();
    if (s.settings.discreet || this.said.has(key)) return;
    if (this.host.isModalOpen() || this.ui.isTyping() || this.speech.listening || this.busy) return;
    const now = performance.now();
    if (!force && now - this.lastProactive < PROACTIVE_COOLDOWN_MS) return;
    this.said.add(key);
    this.lastProactive = now;
    void this.say(text, { quick });
  }

  // ---------------------------------------------------------------- conversation

  async ask(question: string): Promise<void> {
    const q = question.trim();
    if (!q) return;
    this.ui.addVisitor(q);
    this.history.push({ role: 'visitor', text: q });
    this.busy = true;
    this.speech.cancel();
    this.setState('thinking');
    const ctx = this.context();
    const answer = await this.brain.ask(q, ctx, this.history);
    this.busy = false;
    this.ui.setStatus(this.statusText(this.brain.status.online, this.brain.status.llm?.provider));
    if (answer.mode === 'command') {
      await this.runActions(answer.actions, true);
      return;
    }
    await this.say(answer.reply, { sources: answer.sources, uncertain: answer.uncertain, mood: answer.sources.length ? 'explaining' : 'speaking' });
    // The server may propose actions (validated again here). Navigation is offered, not forced.
    const nav = answer.actions.filter((a) => ['change_theme', 'navigate_to_room', 'change_year'].includes(a.tool));
    const other = answer.actions.filter((a) => !nav.includes(a));
    if (other.length) await this.runActions(other, false);
    if (nav.length) this.offerNavigation(nav);
  }

  private offerNavigation(actions: ToolCall[]): void {
    const fr = lang() === 'fr';
    const label = actions
      .map((a) => (a.tool === 'change_year' ? String(a.args.year) : this.placeName((a.args.theme_id ?? a.args.room_id) as Location)))
      .join(' · ');
    this.ui.showLine(fr ? `Voulez-vous y aller ? (${label})` : `Shall we go there? (${label})`, [], [
      { label: fr ? `Aller : ${label}` : `Go: ${label}`, run: () => void this.runActions(actions, true) },
      { label: t('no'), run: () => undefined },
    ]);
  }

  private placeName(loc: Location): string {
    if (loc === 'hall') return lang() === 'fr' ? 'Hall principal' : 'Main Hall';
    return lang() === 'fr' ? WORLD_NAMES_FR[loc] : THEMES[loc].name;
  }

  /** Execute validated tool calls; `announce` gives spoken feedback for direct commands. */
  async runActions(actions: ToolCall[], announce: boolean): Promise<void> {
    for (const a of actions) {
      const before = Store.get();
      const line = this.confirmation(a);
      const ok = await execute(a, this.toolHost());
      if (!ok) {
        await this.say(t('refused'), { mood: 'warning' });
        continue;
      }
      if (!announce || !line) continue;
      // Navigation lines are spoken by the place itself (welcome) unless nothing changed.
      if ((a.tool === 'change_theme' || a.tool === 'navigate_to_room') && Store.get().location !== before.location) continue;
      await this.say(line, { mood: 'happy' });
    }
  }

  private toolHost(): ToolHost {
    return {
      ...this.host,
      setVoice: (on) => this.setVoice(on),
      setDiscreet: (on) => this.setDiscreet(on),
    };
  }

  private confirmation(a: ToolCall): string {
    switch (a.tool) {
      case 'change_year':
        return t('travelling', { year: a.args.year as number });
      case 'change_theme':
      case 'navigate_to_room':
        return t('going', { place: this.placeName((a.args.theme_id ?? a.args.room_id) as Location) });
      case 'open_timeline':
        return t('timeline');
      case 'show_scientist': {
        const p = DataService.people().get(a.args.person_id as string);
        return p ? t('person', { name: p.name, n: p.exhibits.length }) : '';
      }
      default:
        return '';
    }
  }

  async explain(id: string): Promise<void> {
    this.busy = true;
    this.speech.cancel();
    this.setState('thinking');
    const a = await this.brain.explain(id, this.context());
    this.busy = false;
    await this.say(a.reply, { sources: a.sources, uncertain: a.uncertain, mood: 'explaining' });
  }

  async listen(): Promise<void> {
    if (this.speech.listening) {
      this.speech.stopListening();
      return;
    }
    if (!this.speech.sttSupported) {
      await this.say(t('micUnsupported'), { mood: 'warning' });
      this.ui.toggleChat(true);
      return;
    }
    this.speech.cancel();
    this.setState('listening');
    this.ui.showLine(t('micPrivacy'));
    try {
      const text = await this.speech.listen(lang());
      this.setState(this.restingState());
      if (text) await this.ask(text);
      else await this.say(t('micNothing'), { mood: 'warning' });
    } catch {
      this.setState(this.restingState());
      await this.say(t('micUnsupported'), { mood: 'warning' });
    }
  }

  setVoice(on: boolean): void {
    if (!on) this.speech.cancel();
    Store.updateSettings({ voice: on });
    if (on) void this.say(t('unmuted'));
    else this.ui.showLine(t('muted'));
  }

  setDiscreet(on: boolean): void {
    Store.updateSettings({ discreet: on });
    this.setState(this.restingState());
    this.ui.showLine(on ? t('discreetOn') : t('discreetOff'));
  }

  // ---------------------------------------------------------------- context awareness

  onLocation(loc: Location): void {
    if (loc === 'hall') {
      if (!this.said.has('hall')) this.proactive('hall', t('hallWelcome'), [], true);
      else this.proactive(`hall-${performance.now()}`, t('hallReturn'));
      return;
    }
    const welcome = lang() === 'fr' ? WORLD_WELCOME_FR[loc] : THEMES[loc].welcome;
    this.proactive(`world-${loc}`, welcome, [], true);
  }

  onYear(year: number, previous: number): void {
    if (year > LAST_HISTORICAL_YEAR && (previous <= LAST_HISTORICAL_YEAR || year === 2046)) {
      this.proactive(`future-${year === 2046 ? 2046 : 'enter'}`, t('future', { year }), [], true);
    } else if (year <= LAST_HISTORICAL_YEAR && previous > LAST_HISTORICAL_YEAR) {
      this.proactive(`history-${year}`, t('backToHistory', { year }), [], true);
    }
  }

  onApproachExhibit(id: string): void {
    const fr = lang() === 'fr';
    this.proactive(`approach-${id}`, t('approach'), [
      { label: fr ? 'Oui, raconte' : 'Yes, tell me', run: () => (this.host.openExhibit(id), void this.explain(id)) },
      { label: t('no'), run: () => undefined },
    ]);
  }

  onActivity(): void {
    this.lastActivity = performance.now();
  }

  /** Called every frame (or from a timer in list mode). */
  tick(): void {
    if (performance.now() - this.lastActivity > IDLE_HINT_MS) {
      this.lastActivity = performance.now();
      const s = Store.get();
      const theme = s.location === 'hall' ? null : (s.location as ThemeId);
      const pool = DataService.query({ theme }).filter((e) => !s.progress.opened.includes(e.id));
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (!pick) return;
      this.proactive(`idle-${Math.floor(performance.now() / IDLE_HINT_MS)}`, t('idle'), [
        { label: t('yes'), run: () => (this.host.setYear(pick.year), this.host.openExhibit(pick.id), void this.explain(pick.id)) },
        { label: t('no'), run: () => undefined },
      ]);
    }
  }
}
