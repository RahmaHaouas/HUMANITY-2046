import seed from '@data/humanity2046_dataset_v1.json';
import future from '@data/future_scenarios.json';
import relations from '@data/relations.json';
import {
  THEME_IDS,
  type DisplayLabel,
  type Exhibit,
  type RecordStatus,
  type ThemeId,
} from './types';

interface RawRecord {
  id: string;
  title: string;
  theme: string;
  year: number;
  status: string;
  type: string;
  description: string;
  impact: string;
  people_or_organizations?: string[];
  source?: { name: string; url: string };
  media?: { image_url: string | null; license: string; creator?: string; attribution?: string; source_url?: string };
  validation_status?: string;
  confidence_note?: string;
  basis?: string[];
}

function isTheme(t: string): t is ThemeId {
  return (THEME_IDS as readonly string[]).includes(t);
}

function normalise(r: RawRecord, origin: Exhibit['origin']): Exhibit | null {
  if (!isTheme(r.theme)) {
    console.warn(`[DataService] Unknown theme "${r.theme}" on ${r.id}; record skipped.`);
    return null;
  }
  const status = r.status as RecordStatus;
  if (!['historical', 'future_scenario', 'fiction'].includes(status)) {
    console.warn(`[DataService] Unknown status "${r.status}" on ${r.id}; record skipped.`);
    return null;
  }
  // Guard rail: future years can never be shown as history.
  if (status === 'historical' && r.year > 2026) {
    console.warn(`[DataService] ${r.id} claims to be historical in ${r.year}; record skipped.`);
    return null;
  }
  const fictional = status !== 'historical';
  return {
    id: r.id,
    title: r.title,
    theme: r.theme,
    year: r.year,
    status,
    type: r.type,
    description: r.description,
    impact: r.impact,
    people: r.people_or_organizations ?? [],
    source: r.source?.url ? { name: r.source.name, url: r.source.url } : null,
    media: {
      imageUrl: r.media?.image_url ?? null,
      license: r.media?.license ?? 'No media selected',
      creator: r.media?.creator,
      attribution: r.media?.attribution,
      sourceUrl: r.media?.source_url,
    },
    validation: fictional ? 'fiction' : r.validation_status === 'approved' ? 'approved' : 'review_required',
    confidenceNote: r.confidence_note ?? '',
    related: [],
    basis: r.basis ?? [],
    origin,
  };
}

export function displayLabel(e: Exhibit): DisplayLabel {
  if (e.status === 'fiction') return 'FICTIONAL INNOVATION';
  if (e.status === 'future_scenario') return 'FUTURE SCENARIO';
  return e.validation === 'approved' ? 'VERIFIED HISTORY' : 'HISTORY · PENDING CURATOR REVIEW';
}

export function labelClass(e: Exhibit): 'history' | 'pending' | 'future' | 'fiction' {
  if (e.status === 'fiction') return 'fiction';
  if (e.status === 'future_scenario') return 'future';
  return e.validation === 'approved' ? 'history' : 'pending';
}

/**
 * Loads, normalises and indexes every exhibition record.
 * The seed dataset is read as-is; curation (relations, withheld records) is layered on top.
 */
class DataServiceImpl {
  private all: Exhibit[] = [];
  private byId = new Map<string, Exhibit>();
  private withheld = new Map<string, string>();

  constructor() {
    const withheld = (relations as { withheld: Record<string, string> }).withheld;
    for (const [id, why] of Object.entries(withheld)) this.withheld.set(id, why);

    const records: Exhibit[] = [];
    for (const r of (seed as { records: RawRecord[] }).records) {
      const e = normalise(r, 'seed_v1');
      if (e) records.push(e);
    }
    for (const r of (future as { records: RawRecord[] }).records) {
      const e = normalise(r, 'future_v1');
      if (e) records.push(e);
    }
    for (const e of records) this.byId.set(e.id, e);

    const groups = (relations as { related_groups: { ids: string[] }[] }).related_groups;
    for (const g of groups) {
      for (const id of g.ids) {
        const e = this.byId.get(id);
        if (!e) continue;
        for (const other of g.ids) if (other !== id && !e.related.includes(other)) e.related.push(other);
      }
    }
    for (const e of records) {
      for (const b of e.basis) {
        if (!e.related.includes(b)) e.related.push(b);
        const base = this.byId.get(b);
        if (base && !base.related.includes(e.id)) base.related.push(e.id);
      }
    }

    this.all = records
      .filter((e) => !this.withheld.has(e.id))
      .sort((a, b) => a.year - b.year || a.id.localeCompare(b.id));
  }

  /** Every publicly displayable exhibit. */
  list(): readonly Exhibit[] {
    return this.all;
  }

  get(id: string): Exhibit | undefined {
    const e = this.byId.get(id);
    return e && !this.withheld.has(id) ? e : undefined;
  }

  query(opts: { theme?: ThemeId | null; year?: number }): Exhibit[] {
    return this.all.filter(
      (e) => (opts.theme == null || e.theme === opts.theme) && (opts.year == null || e.year === opts.year),
    );
  }

  countByYear(theme: ThemeId | null): Map<number, number> {
    const m = new Map<number, number>();
    for (const e of this.all) if (theme == null || e.theme === theme) m.set(e.year, (m.get(e.year) ?? 0) + 1);
    return m;
  }

  /** Closest years before / after `year` that hold exhibits for `theme`. */
  nearestYears(year: number, theme: ThemeId | null): { before: number | null; after: number | null } {
    let before: number | null = null;
    let after: number | null = null;
    for (const e of this.all) {
      if (theme != null && e.theme !== theme) continue;
      if (e.year < year && (before == null || e.year > before)) before = e.year;
      if (e.year > year && (after == null || e.year < after)) after = e.year;
    }
    return { before, after };
  }

  withheldCount(): number {
    return this.withheld.size;
  }

  /** People and organisations named in the records (generic "imagined"/"fictional" actors excluded). */
  people(): Map<string, Person> {
    if (this.peopleCache) return this.peopleCache;
    const m = new Map<string, Person>();
    for (const e of this.all) {
      for (const name of e.people) {
        if (/^(imagined|fictional)/i.test(name)) continue;
        const id = slugify(name);
        const p = m.get(id) ?? { id, name, exhibits: [] };
        p.exhibits.push(e.id);
        m.set(id, p);
      }
    }
    return (this.peopleCache = m);
  }
  private peopleCache: Map<string, Person> | null = null;

  /**
   * Local keyword search (used by Mnémo when the backend is unreachable).
   * Returns nothing for weak matches rather than a random record.
   */
  search(query: string, opts: { theme?: ThemeId | null; year?: number } = {}, k = 5): Exhibit[] {
    const q = tokenize(query);
    if (!q.length) return [];
    const scored = this.all
      .map((e) => {
        const title = tokenize(e.title);
        const body = tokenize(`${e.description} ${e.impact} ${e.people.join(' ')} ${e.type}`);
        let s = 0;
        for (const t of q) {
          if (title.includes(t)) s += 3;
          else if (body.includes(t)) s += 1;
          else if (t.length > 4 && [...title, ...body].some((w) => w.startsWith(t.slice(0, 5)))) s += 0.5;
        }
        if (s > 0 && opts.theme && e.theme === opts.theme) s *= 1.15;
        if (s > 0 && opts.year && e.year === opts.year) s *= 1.25;
        return { e, s };
      })
      .filter((x) => x.s >= 2)
      .sort((a, b) => b.s - a.s);
    return scored.slice(0, k).map((x) => x.e);
  }
}

export interface Person {
  id: string;
  name: string;
  exhibits: string[];
}

export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const STOP = new Set(
  'a an the of and or to in on at for by with from is are was were be been it its this that what which who how when where why do does did can could would tell me us please show explain about more le la les un une des du de et ou en au aux pour par avec dans sur est sont qui que quoi quel quelle comment quand pourquoi moi montre explique'.split(' '),
);

export function tokenize(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t) && (t.length > 1 || /\d/.test(t)));
}

export const DataService = new DataServiceImpl();
