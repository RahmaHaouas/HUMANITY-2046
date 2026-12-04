import { DataService } from '../data/DataService';
import { THEMES } from '../data/themes';
import type { Exhibit, ThemeId } from '../data/types';
import { lang } from '../mnemo/i18n';

export type QuestionKind = 'year' | 'person' | 'identify' | 'truefalse' | 'reality';

export interface Question {
  /** Stable id: kind + exhibit (a question is never rewarded twice). */
  id: string;
  kind: QuestionKind;
  prompt: string;
  options: string[];
  answer: number;
  exhibitId: string;
  /** Shown after an answer, built from the record. */
  explanation: string;
}

const shuffle = <T>(a: T[]): T[] => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/** Collective or vague actors make unfair "who" questions. */
const GENERIC = /\b(teams?|community|communities|operators|industry|governments?|researchers|agencies|manufacturers|members?|parties|programmes|providers|institutions|laboratories|developers|multiple|various|worldwide|across)\b/i;

const L = {
  en: {
    year: (t: string) => `In which year does the museum date “${t}”?`,
    person: (t: string) => `Who is associated with “${t}”?`,
    identify: (d: string) => `Which exhibition does this describe? “${d}”`,
    truefalse: (t: string, y: number) => `True or false: “${t}” dates from ${y}.`,
    reality: (t: string) => `Is “${t}” documented history or an imagined scenario?`,
    t: 'True',
    f: 'False',
    history: 'Documented history',
    imagined: 'Imagined scenario',
    explain: (e: Exhibit, ans: string) => `The answer is ${ans}. ${e.title} (${e.year}): ${firstSentence(e.description)}`,
  },
  fr: {
    year: (t: string) => `En quelle année le musée date-t-il « ${t} » ?`,
    person: (t: string) => `Qui est associé à « ${t} » ?`,
    identify: (d: string) => `Quelle exposition correspond à cette description ? « ${d} »`,
    truefalse: (t: string, y: number) => `Vrai ou faux : « ${t} » date de ${y}.`,
    reality: (t: string) => `« ${t} » relève-t-il de l'histoire documentée ou d'un scénario imaginé ?`,
    t: 'Vrai',
    f: 'Faux',
    history: 'Histoire documentée',
    imagined: 'Scénario imaginé',
    explain: (e: Exhibit, ans: string) => `La bonne réponse est : ${ans}. ${e.title} (${e.year}) : ${firstSentence(e.description)}`,
  },
};

function firstSentence(s: string): string {
  const m = s.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : s).trim();
}

/** Mask the title's distinctive words in a description so "identify" questions are not give-aways. */
function mask(description: string, title: string): string {
  let d = firstSentence(description);
  for (const w of title.split(/[\s,:()]+/)) if (w.length > 4) d = d.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…');
  return d;
}

export class QuizEngine {
  private asked = new Set<string>();

  /**
   * One question about `world`, preferring exhibitions the visitor opened.
   * `choices` = 4 normally, 2 in easy mode.
   */
  generate(world: ThemeId, opts: { choices: 2 | 4; prefer?: string[] }): Question {
    const pool = DataService.query({ theme: world });
    const preferred = pool.filter((e) => opts.prefer?.includes(e.id));
    const candidates = [...shuffle(preferred), ...shuffle(pool)];
    const kinds: QuestionKind[] = opts.choices === 2 ? ['truefalse', 'reality', 'year', 'identify'] : ['year', 'person', 'identify', 'truefalse', 'reality'];
    for (const e of candidates) {
      for (const kind of shuffle(kinds)) {
        const id = `${kind}:${e.id}`;
        if (this.asked.has(id)) continue;
        const q = this.build(kind, e, pool, opts.choices);
        if (q) {
          this.asked.add(id);
          return q;
        }
      }
    }
    // Every combination asked this session: start again.
    this.asked.clear();
    return this.generate(world, opts);
  }

  private build(kind: QuestionKind, e: Exhibit, pool: Exhibit[], choices: 2 | 4): Question | null {
    const T = L[lang()];
    const base = { id: `${kind}:${e.id}`, kind, exhibitId: e.id };
    const finish = (prompt: string, correct: string, wrong: string[]): Question | null => {
      const distinct = [...new Set(wrong.filter((w) => w !== correct))];
      if (distinct.length < choices - 1) return null;
      const options = shuffle([correct, ...shuffle(distinct).slice(0, choices - 1)]);
      return { ...base, prompt, options, answer: options.indexOf(correct), explanation: T.explain(e, correct) };
    };
    switch (kind) {
      case 'year': {
        const near = [-4, -3, -2, -1, 1, 2, 3, 4].map((d) => e.year + d).filter((y) => (e.status === 'historical' ? y >= 2006 && y <= 2026 : y >= 2027 && y <= 2046));
        return finish(T.year(e.title), String(e.year), near.map(String));
      }
      case 'person': {
        const who = e.people.filter((p) => !GENERIC.test(p));
        if (!who.length || e.status !== 'historical') return null;
        const correct = who.slice(0, 2).join(' & ');
        const others = DataService.list()
          .filter((o) => o.id !== e.id && o.status === 'historical')
          .flatMap((o) => o.people.filter((p) => !GENERIC.test(p) && !e.people.includes(p)));
        return finish(T.person(e.title), correct, others);
      }
      case 'identify': {
        const others = pool.filter((o) => o.id !== e.id && !e.related.includes(o.id)).map((o) => o.title);
        return finish(T.identify(mask(e.description, e.title)), e.title, others);
      }
      case 'truefalse': {
        const truth = Math.random() < 0.5;
        const shown = truth ? e.year : e.year + pick([-3, -2, 2, 3]);
        const correct = truth ? T.t : T.f;
        const q: Question = {
          ...base,
          prompt: T.truefalse(e.title, shown),
          options: [T.t, T.f],
          answer: correct === T.t ? 0 : 1,
          explanation: T.explain(e, `${correct} (${e.year})`),
        };
        return q;
      }
      case 'reality': {
        const correct = e.status === 'historical' ? T.history : T.imagined;
        return {
          ...base,
          prompt: T.reality(e.title),
          options: [T.history, T.imagined],
          answer: correct === T.history ? 0 : 1,
          explanation: T.explain(e, correct),
        };
      }
    }
  }

  static worldName(world: ThemeId): string {
    return THEMES[world].name;
  }
}
