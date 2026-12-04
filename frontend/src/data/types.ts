export type ThemeId = 'health' | 'ai' | 'energy' | 'digital' | 'space' | 'humanity';

export const THEME_IDS: readonly ThemeId[] = ['health', 'ai', 'energy', 'digital', 'space', 'humanity'];

export const FIRST_YEAR = 2006;
export const LAST_YEAR = 2046;
/** Last year that can hold documented history. Later years are future scenarios only. */
export const LAST_HISTORICAL_YEAR = 2026;

export type RecordStatus = 'historical' | 'future_scenario' | 'fiction';

/** The label shown to visitors. Derived, never stored. */
export type DisplayLabel =
  | 'VERIFIED HISTORY'
  | 'HISTORY · PENDING CURATOR REVIEW'
  | 'FUTURE SCENARIO'
  | 'FICTIONAL INNOVATION';

export interface SourceRef {
  name: string;
  url: string;
}

export interface MediaInfo {
  imageUrl: string | null;
  creator?: string;
  license: string;
  attribution?: string;
  sourceUrl?: string;
}

export interface Exhibit {
  id: string;
  title: string;
  theme: ThemeId;
  year: number;
  status: RecordStatus;
  type: string;
  description: string;
  impact: string;
  people: string[];
  source: SourceRef | null;
  media: MediaInfo;
  /** 'approved' only after a human curator validates the record. */
  validation: 'approved' | 'review_required' | 'fiction';
  confidenceNote: string;
  /** IDs of related exhibits (curation layer + future-scenario basis). */
  related: string[];
  /** Real records a future scenario extrapolates from. */
  basis: string[];
  /** Where the record comes from. */
  origin: 'seed_v1' | 'future_v1' | 'workshop';
}
