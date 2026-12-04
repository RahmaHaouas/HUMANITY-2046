import { DataService } from '../data/DataService';
import { FIRST_YEAR, LAST_YEAR, THEME_IDS, type Exhibit, type ThemeId } from '../data/types';
import type { Location } from '../core/Store';
import { t } from './i18n';
import type { ToolCall } from './MnemoTools';

export interface MnemoContext {
  year: number;
  location: Location;
  exhibitId: string | null;
  language: 'en' | 'fr';
}

export interface SourceRef {
  id: string;
  title: string;
  year: number;
  label: string;
  url: string | null;
}

export interface Answer {
  reply: string;
  actions: ToolCall[];
  sources: SourceRef[];
  mode: 'command' | 'llm' | 'retrieval' | 'offline';
  uncertain?: boolean;
}

export interface Turn {
  role: 'visitor' | 'mnemo';
  text: string;
}

const API = '/api';

// ---------------------------------------------------------------------------- command grammar (EN + FR)
const ROOM_WORDS: [RegExp, Location][] = [
  [/\b(main hall|hall|lobby|entrance|accueil|hall principal|entr[ée]e)\b/i, 'hall'],
  [/\b(health|medicine|medical|sant[ée]|m[ée]decine)\b/i, 'health'],
  [/\b(artificial intelligence|intelligence artificielle|ai|ia)\b/i, 'ai'],
  [/\b(energy|climate|[ée]nergie|climat)\b/i, 'energy'],
  [/\b(digital|num[ée]rique|computing|informatique)\b/i, 'digital'],
  [/\b(space|espace|exploration|astronomy|astronomie)\b/i, 'space'],
  [/\b(humanity|society|soci[ée]t[ée]|humanit[ée])\b/i, 'humanity'],
];
const GO = /\b(go|take me|bring me|travel|jump|move|teleport|visit|enter|open|aller|allons|va|vas|emm[èe]ne|am[èe]ne|voyage|entre|ouvre|retour|back|return)\b/i;
const YEAR = /\b(20[0-4]\d)\b/;

/** Translate an utterance into museum actions when it is clearly a command. */
export function parseCommand(text: string, ctx: MnemoContext): ToolCall[] | null {
  const s = text.trim();
  const low = s.toLowerCase();
  const out: ToolCall[] = [];

  if (/\b(be quiet|stay (quiet|silent)|silence|leave me alone|shut up|tais[- ]toi|taisez[- ]vous|chut|reste discr[eè]te?|laisse[- ]moi)\b/i.test(low))
    return [{ tool: 'mute_voice', args: {} }, { tool: 'set_discreet', args: { on: true } }];
  if (/\b(mute|stop talking|no voice|turn off (the )?voice|coupe (la voix|le son)|sans voix|muet)\b/i.test(low)) return [{ tool: 'mute_voice', args: {} }];
  if (/\b(unmute|speak again|talk again|resume voice|voice on|turn on (the )?voice|parle (à nouveau|encore)|r[ée]active (la )?voix|remets (la )?voix)\b/i.test(low))
    return [{ tool: 'resume_voice', args: {} }, { tool: 'set_discreet', args: { on: false } }];
  if (/\b(quiz|test me|ask me a question|question me|interroge[- ]moi|pose[- ]moi une question)\b/i.test(low)) return [{ tool: 'start_quiz', args: {} }];
  if (/\b(next (exhibit|exhibition|one|innovation)|exposition suivante|suivante?|show me another|une autre)\b/i.test(low)) return [{ tool: 'show_next_exhibition', args: {} }];
  if (/\b(timeline|frise|chronologie)\b/i.test(low) && /\b(open|show|go|ouvre|montre|affiche)\b/i.test(low)) return [{ tool: 'open_timeline', args: {} }];
  if (/\b(explain|tell me about|explique|raconte)\b/i.test(low) && /(?<!\p{L})(this|it|that|ceci|[çc]a|cette|celle-ci|cet objet)(?!\p{L})/iu.test(low) && ctx.exhibitId)
    return [{ tool: 'explain_exhibition', args: { exhibition_id: ctx.exhibitId } }];

  // People: "show me Jennifer Doudna", "montre-moi Fei-Fei Li"
  if (/\b(show|who is|montre|qui est)\b/i.test(low)) {
    for (const p of DataService.people().values()) {
      if (p.name.length > 4 && low.includes(p.name.toLowerCase())) return [{ tool: 'show_scientist', args: { person_id: p.id } }];
    }
  }

  // Movement in space and time. A bare year ("2031") is also a travel command.
  const yearMatch = low.match(YEAR);
  const isGo = GO.test(low);
  const bareYear = /^\s*(in |en |to |vers )?(20[0-4]\d)\s*[.!?]?\s*$/i.test(low);
  if (isGo || bareYear) {
    for (const [re, room] of ROOM_WORDS) {
      if (re.test(low) && isGo) {
        // "AI" must be a word on its own: avoid matching inside other words.
        out.push(room === 'hall' ? { tool: 'navigate_to_room', args: { room_id: 'hall' } } : { tool: 'change_theme', args: { theme_id: room } });
        break;
      }
    }
    if (yearMatch) {
      const y = Number(yearMatch[1]);
      if (y >= FIRST_YEAR && y <= LAST_YEAR) out.push({ tool: 'change_year', args: { year: y } });
    }
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------------------- answers
function source(e: Exhibit, label: string): SourceRef {
  return { id: e.id, title: e.title, year: e.year, label, url: e.status === 'historical' ? (e.source?.url ?? null) : null };
}

function labelOf(e: Exhibit): string {
  if (e.status === 'fiction') return 'FICTIONAL INNOVATION';
  if (e.status === 'future_scenario') return 'FUTURE SCENARIO';
  return e.validation === 'approved' ? 'VERIFIED HISTORY' : 'HISTORY · PENDING CURATOR REVIEW';
}

/** Describe one record from its own fields only. */
export function describeRecord(e: Exhibit): string {
  const parts = [`${e.title} (${e.year}). ${e.description}`, `${t('impact')}: ${e.impact}`];
  if (e.status !== 'historical') parts.unshift(t('imagined'));
  else {
    if (e.source) parts.push(`${t('source')}: ${e.source.name}.`);
    if (e.validation !== 'approved') parts.push(t('pending'));
  }
  return parts.join(' ');
}

/** Offline answer: browser-side retrieval over the same records. Never invents. */
export function localAnswer(question: string, ctx: MnemoContext): Answer {
  const theme = THEME_IDS.includes(ctx.location as ThemeId) ? (ctx.location as ThemeId) : null;
  const ym = question.match(YEAR);
  if (ym) {
    const y = Number(ym[1]);
    const items = DataService.query({ theme, year: y }).length ? DataService.query({ theme, year: y }) : DataService.query({ year: y });
    if (items.length && DataService.search(question, { theme, year: y }, 1)[0]?.year !== y) {
      return {
        reply: `${y}: ${items.slice(0, 5).map((e) => e.title).join('; ')}.`,
        actions: [{ tool: 'change_year', args: { year: y } }],
        sources: items.slice(0, 5).map((e) => source(e, labelOf(e))),
        mode: 'offline',
      };
    }
  }
  const hits = DataService.search(question, { theme, year: ctx.year }, 3);
  if (!hits.length) {
    const current = ctx.exhibitId ? DataService.get(ctx.exhibitId) : undefined;
    // Only when the question points at it ("who invented this?"): an open exhibition must not hijack unrelated questions.
    if (current && /(?<!\p{L})(this|that|it|here|ceci|cela|[çc]a|cette|celle-ci|celui-ci|ici)(?!\p{L})/iu.test(question))
      return { reply: describeRecord(current), actions: [], sources: [source(current, labelOf(current))], mode: 'offline' };
    return { reply: t('notFound'), actions: [], sources: [], mode: 'offline', uncertain: true };
  }
  const [lead, ...rest] = hits;
  return {
    reply: describeRecord(lead) + (rest.length ? ` (${rest.map((e) => `${e.title}, ${e.year}`).join('; ')})` : ''),
    actions: ctx.exhibitId === lead.id ? [] : [{ tool: 'show_exhibition', args: { exhibition_id: lead.id } }],
    sources: hits.map((e) => source(e, labelOf(e))),
    mode: 'offline',
  };
}

async function post<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface ServerAnswer {
  reply: string;
  actions: ToolCall[];
  sources: SourceRef[];
  mode: 'llm' | 'retrieval';
  uncertain: boolean;
}

export interface BackendStatus {
  online: boolean;
  llm: { provider: string; model: string } | null;
  retrieval: string;
}

export class MnemoBrain {
  status: BackendStatus = { online: false, llm: null, retrieval: 'browser keyword search' };

  async checkBackend(): Promise<BackendStatus> {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const r = await fetch(`${API}/health`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) throw new Error(String(r.status));
      const h = (await r.json()) as { llm: BackendStatus['llm']; retrieval: string };
      this.status = { online: true, llm: h.llm, retrieval: h.retrieval };
    } catch {
      this.status = { online: false, llm: null, retrieval: 'browser keyword search' };
    }
    return this.status;
  }

  /** Commands are handled locally and instantly; questions go to the archive server, else local search. */
  async ask(question: string, ctx: MnemoContext, history: Turn[]): Promise<Answer> {
    const cmd = parseCommand(question, ctx);
    if (cmd) return { reply: '', actions: cmd, sources: [], mode: 'command' };
    try {
      const a = await post<ServerAnswer>(
        '/mnemo/chat',
        { message: question.slice(0, 1000), context: { year: ctx.year, location: ctx.location, exhibit_id: ctx.exhibitId, language: ctx.language }, history: history.slice(-6) },
        this.status.llm ? 25000 : 8000,
      );
      this.status.online = true;
      return a;
    } catch {
      this.status.online = false;
      const a = localAnswer(question, ctx);
      return { ...a, reply: `${a.reply} ${t('offline')}` };
    }
  }

  async explain(id: string, ctx: MnemoContext): Promise<Answer> {
    try {
      return await post<ServerAnswer>('/mnemo/explain', { exhibition_id: id, language: ctx.language }, this.status.llm ? 25000 : 8000);
    } catch {
      const e = DataService.get(id);
      if (!e) return { reply: t('notFound'), actions: [], sources: [], mode: 'offline', uncertain: true };
      return { reply: describeRecord(e), actions: [], sources: [source(e, labelOf(e))], mode: 'offline' };
    }
  }
}
