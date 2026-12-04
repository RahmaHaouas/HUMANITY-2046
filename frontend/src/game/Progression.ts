import { Store } from '../core/Store';
import { THEMES } from '../data/themes';
import type { ThemeId } from '../data/types';
import { WORLD_NAMES_FR, lang } from '../mnemo/i18n';
import type { MnemoController } from '../mnemo/MnemoController';
import { h } from '../ui/dom';
import { Modals } from '../ui/Modal';
import { QuizEngine, type Question } from './QuizEngine';

export interface ProgressionDeps {
  mnemo: MnemoController;
  /** Actually travel into a world (no gate). */
  enter(theme: ThemeId): Promise<void>;
  openExhibit(id: string): void;
}

/** Zero-credit visitors get easier questions and the door opens after this many misses. */
const FALLBACK_ATTEMPTS = 2;

const name = (w: ThemeId): string => (lang() === 'fr' ? WORLD_NAMES_FR[w] : THEMES[w].name);

/**
 * Doors between worlds, credits and Free Visit.
 *
 * Rules (never blocking):
 * - the first world is open; each world, once opened, stays open;
 * - after leaving a world, the next *new* world asks one question about the world just visited;
 * - correct → +1 credit and the door opens;
 * - wrong → explanation + the exhibition, then another question or spend 1 credit;
 * - no credits → two-choice questions, and the door opens after two misses anyway;
 * - Free Visit: every door open, no questions required.
 */
export class Progression {
  readonly quiz = new QuizEngine();
  /** The question on screen (read by the automated tests). */
  current: Question | null = null;

  constructor(private deps: ProgressionDeps) {}

  private get p() {
    return Store.get().progress;
  }

  needsQuiz(theme: ThemeId): boolean {
    const p = this.p;
    return !p.freeVisit && !p.unlocked.includes(theme) && p.pendingQuizWorld != null && p.pendingQuizWorld !== theme;
  }

  /** Text shown on the portal prompt. */
  portalHint(theme: ThemeId): string {
    const fr = lang() === 'fr';
    if (!this.needsQuiz(theme)) return fr ? `Entrer : ${name(theme)}` : `Enter ${THEMES[theme].name}`;
    const about = name(this.p.pendingQuizWorld!);
    return fr ? `Entrer : ${name(theme)} · Mnémo vous pose d’abord une question sur ${about}` : `Enter ${THEMES[theme].name} · Mnémo will first ask about ${about}`;
  }

  async requestWorld(theme: ThemeId): Promise<void> {
    if (!this.needsQuiz(theme)) {
      this.unlock(theme);
      await this.deps.enter(theme);
      return;
    }
    this.openQuiz(this.p.pendingQuizWorld!, theme);
  }

  /** Leaving a world: the next new world will ask about it. */
  onLeftWorld(theme: ThemeId): void {
    if (!this.p.freeVisit) Store.updateProgress({ pendingQuizWorld: theme });
  }

  onOpened(id: string): void {
    if (!this.p.opened.includes(id)) Store.updateProgress({ opened: [...this.p.opened, id] });
  }

  setFreeVisit(on: boolean): void {
    Store.updateProgress({ freeVisit: on, pendingQuizWorld: on ? null : this.p.pendingQuizWorld });
    const fr = lang() === 'fr';
    void this.deps.mnemo.say(
      on
        ? fr
          ? 'Visite libre : toutes les portes sont ouvertes, sans question obligatoire. Bonne exploration !'
          : 'Free Visit: every door is open and no question is required. Enjoy exploring!'
        : fr
          ? 'Mode parcours : je vous poserai une question entre deux mondes, et vous gagnerez des crédits.'
          : 'Journey mode: I will ask you a question between worlds, and you can earn credits.',
      { mood: 'happy' },
    );
  }

  private unlock(theme: ThemeId): void {
    const p = this.p;
    if (!p.unlocked.includes(theme) || p.pendingQuizWorld) Store.updateProgress({ unlocked: [...new Set([...p.unlocked, theme])], pendingQuizWorld: null });
  }

  /** Practice question about the current (or last visited) world — the start_quiz tool. */
  practice(): void {
    const s = Store.get();
    const world = (s.location !== 'hall' ? s.location : (s.progress.pendingQuizWorld ?? s.progress.unlocked[s.progress.unlocked.length - 1] ?? 'health')) as ThemeId;
    this.openQuiz(world, null);
  }

  // ------------------------------------------------------------------ quiz dialog

  private openQuiz(world: ThemeId, door: ThemeId | null): void {
    const fr = lang() === 'fr';
    const mnemo = this.deps.mnemo;
    let misses = 0;
    const body = h('div', { class: 'quiz' });
    const modal = Modals.open(body, {
      title: door ? (fr ? `La porte de ${name(door)}` : `The door to ${THEMES[door].name}`) : fr ? `Question sur ${name(world)}` : `A question about ${THEMES[world].name}`,
      className: 'quiz-modal',
      initialFocus: 'option-0',
    });

    const close = (): void => Modals.close(modal);
    const enterDoor = async (): Promise<void> => {
      close();
      if (door) {
        this.unlock(door);
        await this.deps.enter(door);
      }
    };

    const ask = (): void => {
      const credits = Store.get().credits;
      const easy = credits <= 0;
      const q = this.quiz.generate(world, { choices: easy ? 2 : 4, prefer: this.p.opened });
      render(q, easy);
      void mnemo.say(q.prompt, { mood: 'explaining' });
    };

    const render = (q: Question, easy: boolean): void => {
      this.current = q;
      const feedback = h('div', { class: 'quiz-feedback', 'aria-live': 'assertive' });
      const options = q.options.map((o, i) =>
        h(
          'button',
          {
            class: 'quiz-option',
            'data-focus': `option-${i}`,
            onclick: () => answer(i),
          },
          h('span', { class: 'quiz-key', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)),
          o,
        ),
      ) as HTMLButtonElement[];
      const answer = (i: number): void => {
        options.forEach((b, k) => {
          b.disabled = true;
          if (k === q.answer) b.classList.add('correct');
          else if (k === i) b.classList.add('wrong');
        });
        const correct = i === q.answer;
        Store.updateProgress({ answered: this.p.answered + 1, correct: this.p.correct + (correct ? 1 : 0) });
        if (correct) onCorrect(q, feedback);
        else onWrong(q, feedback);
      };
      body.replaceChildren(
        h(
          'div',
          { class: 'quiz-head' },
          h('span', { class: 'eyebrow' }, fr ? `MNÉMO DEMANDE · ${name(world).toUpperCase()}` : `MNÉMO ASKS · ${THEMES[world].name.toUpperCase()}`),
          easy ? h('span', { class: 'chip' }, fr ? 'Question facilitée' : 'Easier question') : '',
        ),
        h('p', { class: 'quiz-prompt' }, q.prompt),
        h('div', { class: 'quiz-options', role: 'group', 'aria-label': fr ? 'Réponses' : 'Answers' }, ...options),
        feedback,
        h(
          'p',
          { class: 'quiz-foot muted small' },
          fr ? 'Questions générées à partir des fiches du musée. ' : 'Questions are generated from the museum’s records. ',
          !this.p.freeVisit
            ? h('button', { class: 'link-btn', onclick: () => (this.setFreeVisit(true), door ? void enterDoor() : close()) }, fr ? 'Passer en visite libre' : 'Switch to Free Visit')
            : '',
        ),
      );
      requestAnimationFrame(() => options[0]?.focus());
    };

    const onCorrect = (q: Question, fb: HTMLElement): void => {
      let reward = 0;
      if (door || !this.p.rewarded.includes(q.id)) {
        reward = 1;
        Store.set({ credits: Store.get().credits + 1 });
        Store.updateProgress({ rewarded: [...this.p.rewarded, q.id] });
        flashCredits(+1);
      }
      mnemo.react('celebrating', 2600);
      const line = fr ? `Bravo ! ${reward ? '+1 crédit. ' : ''}` : `Well done! ${reward ? '+1 credit. ' : ''}`;
      void mnemo.say(line + (door ? (fr ? `La porte de ${name(door)} s'ouvre.` : `The door to ${THEMES[door].name} opens.`) : ''), { mood: 'celebrating' });
      fb.replaceChildren(
        h('p', { class: 'quiz-result ok' }, `✔ ${line}`),
        h('p', {}, q.explanation),
        h(
          'div',
          { class: 'row wrap' },
          door
            ? h('button', { class: 'btn primary', onclick: () => void enterDoor() }, fr ? `Entrer : ${name(door)}` : `Enter ${THEMES[door].name}`)
            : h('button', { class: 'btn primary', onclick: () => ask() }, fr ? 'Une autre question' : 'Another question'),
          door ? '' : h('button', { class: 'btn ghost', onclick: close }, fr ? 'Terminer' : 'Done'),
        ),
      );
      fb.querySelector<HTMLElement>('.btn')?.focus();
    };

    const onWrong = (q: Question, fb: HTMLElement): void => {
      const credits = Store.get().credits;
      mnemo.react('warning', 2000);
      void mnemo.say(q.explanation, { mood: 'explaining' });
      const buttons: HTMLElement[] = [h('button', { class: 'btn ghost', onclick: () => this.deps.openExhibit(q.exhibitId) }, fr ? 'Voir l’exposition' : 'See the exhibition')];
      let note = '';
      if (!door || this.p.freeVisit) {
        buttons.unshift(h('button', { class: 'btn primary', onclick: () => ask() }, fr ? 'Une autre question' : 'Another question'));
        buttons.push(h('button', { class: 'btn ghost', onclick: close }, fr ? 'Terminer' : 'Done'));
      } else if (credits > 0) {
        buttons.unshift(
          h('button', { class: 'btn primary', onclick: () => ask() }, fr ? 'Une autre question' : 'Try another question'),
          h(
            'button',
            {
              class: 'btn',
              onclick: () => {
                Store.set({ credits: Store.get().credits - 1 });
                flashCredits(-1);
                void enterDoor();
              },
            },
            fr ? `Utiliser 1 ◆ pour entrer (${credits} → ${credits - 1})` : `Use 1 ◆ to enter (${credits} → ${credits - 1})`,
          ),
        );
      } else {
        misses++;
        if (misses >= FALLBACK_ATTEMPTS) {
          note = fr ? 'La porte s’ouvre quand même : l’important, c’est d’explorer.' : 'The door opens anyway: exploring is what matters.';
          buttons.unshift(h('button', { class: 'btn primary', onclick: () => void enterDoor() }, fr ? `Entrer : ${name(door)}` : `Enter ${THEMES[door].name}`));
        } else {
          note = fr ? 'Sans crédit, je vous propose une question plus facile (deux choix).' : 'With no credits left, here is an easier question (two choices).';
          buttons.unshift(h('button', { class: 'btn primary', onclick: () => ask() }, fr ? 'Question plus facile' : 'Easier question'));
        }
      }
      fb.replaceChildren(
        h('p', { class: 'quiz-result ko' }, fr ? '✖ Pas tout à fait.' : '✖ Not quite.'),
        h('p', {}, q.explanation),
        note ? h('p', { class: 'muted' }, note) : '',
        h('div', { class: 'row wrap' }, ...buttons),
      );
      fb.querySelector<HTMLElement>('.btn')?.focus();
    };

    ask();
  }
}

/** Small "+1 ◆" animation on the HUD credit counter. */
export function flashCredits(delta: number): void {
  const el = document.querySelector('.hud-credits');
  if (!el) return;
  el.classList.remove('bump', 'drop');
  void (el as HTMLElement).offsetWidth;
  el.classList.add(delta > 0 ? 'bump' : 'drop');
  const fx = h('span', { class: `credit-fx ${delta > 0 ? 'up' : 'down'}`, 'aria-hidden': 'true' }, `${delta > 0 ? '+' : ''}${delta} ◆`);
  el.append(fx);
  setTimeout(() => fx.remove(), 1400);
}
