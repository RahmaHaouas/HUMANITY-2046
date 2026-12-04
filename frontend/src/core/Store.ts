import { FIRST_YEAR, LAST_YEAR, type ThemeId } from '../data/types';

export type Location = 'hall' | ThemeId;
export type Quality = 'high' | 'light';

export interface Settings {
  textScale: 1 | 1.15 | 1.3;
  highContrast: boolean;
  reducedMotion: boolean;
  quality: Quality;
  invertY: boolean;
  mouseSensitivity: number;
  ambientVolume: number;
  /** Language of Mnémo (speech, subtitles, canned lines). Exhibition records are in English. */
  language: 'en' | 'fr';
  /** Mnémo speaks aloud (subtitles are always shown). */
  voice: boolean;
  /** Discreet mode: Mnémo only speaks when spoken to. */
  discreet: boolean;
}

/** Visitor progress, kept in this browser only. */
export interface Progress {
  /** Worlds whose door is open. */
  unlocked: ThemeId[];
  /** World the visitor has just left: Mnémo asks about it before the next new world opens. */
  pendingQuizWorld: ThemeId | null;
  /** Exhibitions the visitor opened. */
  opened: string[];
  /** Questions already rewarded (a question never pays twice). */
  rewarded: string[];
  freeVisit: boolean;
  correct: number;
  answered: number;
}

export interface AppState {
  year: number;
  /** Where the avatar is. */
  location: Location;
  /** Theme filter for the timeline (null = all themes). Follows the location when entering a world. */
  timelineTheme: ThemeId | null;
  credits: number;
  progress: Progress;
  /** True while a modal/menu has the focus: gameplay input is paused. */
  uiBlocking: boolean;
  settings: Settings;
}

type Listener = (state: AppState, changed: ReadonlySet<keyof AppState>) => void;

const STORAGE_KEY = 'humanity2046.state.v1';

const DEFAULT_SETTINGS: Settings = {
  textScale: 1,
  highContrast: false,
  reducedMotion: false,
  quality: 'high',
  invertY: false,
  mouseSensitivity: 1,
  ambientVolume: 0.4,
  language: typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en',
  voice: true,
  discreet: false,
};

export const DEFAULT_PROGRESS: Progress = {
  unlocked: [],
  pendingQuizWorld: null,
  opened: [],
  rewarded: [],
  freeVisit: false,
  correct: 0,
  answered: 0,
};

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function load(): Partial<AppState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<AppState>) : {};
  } catch {
    return {};
  }
}

export function clampYear(y: number): number {
  return Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Math.round(y)));
}

/** Tiny observable store. Persists the parts of the state that make sense across visits. */
class StoreImpl {
  private state: AppState;
  private listeners = new Set<Listener>();

  constructor() {
    const saved = load();
    this.state = {
      year: clampYear(saved.year ?? FIRST_YEAR),
      location: 'hall',
      timelineTheme: null,
      credits: typeof saved.credits === 'number' ? saved.credits : 3,
      progress: { ...DEFAULT_PROGRESS, ...(saved.progress ?? {}) },
      uiBlocking: false,
      settings: { ...DEFAULT_SETTINGS, reducedMotion: prefersReducedMotion(), ...(saved.settings ?? {}) },
    };
  }

  get(): Readonly<AppState> {
    return this.state;
  }

  set(patch: Partial<AppState>): void {
    if (patch.year != null) patch = { ...patch, year: clampYear(patch.year) };
    const changed = new Set<keyof AppState>();
    for (const k of Object.keys(patch) as (keyof AppState)[]) {
      if (this.state[k] !== patch[k]) changed.add(k);
    }
    if (!changed.size) return;
    this.state = { ...this.state, ...patch };
    this.persist();
    for (const l of this.listeners) l(this.state, changed);
  }

  updateSettings(patch: Partial<Settings>): void {
    this.set({ settings: { ...this.state.settings, ...patch } });
  }

  updateProgress(patch: Partial<Progress>): void {
    this.set({ progress: { ...this.state.progress, ...patch } });
  }

  /** Start a fresh visit: 3 credits, all doors closed again (settings are kept). */
  resetProgress(): void {
    this.set({ credits: 3, progress: { ...DEFAULT_PROGRESS } });
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private persist(): void {
    try {
      const { year, credits, settings, progress } = this.state;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ year, credits, settings, progress }));
    } catch {
      /* storage may be unavailable (private mode): the visit still works */
    }
  }
}

export const Store = new StoreImpl();
