export const CATEGORIES = [
  'History',
  'Science',
  'Geometry',
  'Technology',
  'Sports',
  'Arts',
  'Literature',
  'Music',
  'Films',
  'Television',
  'Pop Culture',
  'Food',
] as const;

export type Category = (typeof CATEGORIES)[number];

export type CategoryFilter = 'All' | Category;

export const CATEGORY_FILTERS: readonly CategoryFilter[] = ['All', ...CATEGORIES];

/** A question written by the large teacher model and checked by a second model. */
export interface VerifiedQuestion {
  question: string;
  options: string[];
  answer: string;
  /** A hint the teacher wrote, checked not to give the answer away (build_hints.py). */
  hint?: string;
}

export interface WikiFact {
  category: Category;
  title: string;
  fact: string;
  /** Checked questions about this fact, shown in order before any generated one. */
  verified?: VerifiedQuestion[];
  /** Set on facts downloaded from Wikipedia while playing (bundled facts have none). */
  origin?: 'online';
}

export interface TriviaQuestion {
  question: string;
  options: [string, string, string, string];
  answer: string;
  sourceFact: WikiFact;
  /** verified: the fact's checked question; generated: written on the device just now. */
  source: 'verified' | 'generated';
  /** For a verified question: its index in sourceFact.verified. */
  verifiedIndex?: number;
  /** For a verified question: the hint written for it, if it has one. */
  hint?: string;
  generationMs: number;
}
