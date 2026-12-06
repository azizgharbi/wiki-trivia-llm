import rawFacts from '../data/wikiFacts.json';
import {
  CATEGORIES,
  CATEGORY_FILTERS,
  CategoryFilter,
  TriviaQuestion,
  WikiFact,
} from '../types/trivia';
import { seenStore } from './seenStore';

const KNOWN_CATEGORIES = new Set<string>(CATEGORIES);

// Facts whose category the app doesn't know (e.g. a newer wiki_facts.jsonl) are ignored
// rather than shown under a category with no colors or icon.
const ALL_FACTS = (rawFacts as WikiFact[]).filter((f) => KNOWN_CATEGORIES.has(f.category));
const TITLES = new Set(ALL_FACTS.map((f) => f.title));

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function emptyRecord<T>(make: () => T): Record<CategoryFilter, T> {
  return Object.fromEntries(CATEGORY_FILTERS.map((c) => [c, make()])) as Record<CategoryFilter, T>;
}

/** Index of the fact's first checked question the player hasn't seen, or -1 if none is left. */
function nextVerifiedIndex(fact: WikiFact): number {
  return (fact.verified ?? []).findIndex((v, i) => v.options.length === 4 && !seenStore.hasSeen(fact, i));
}

function hasFreshVerifiedQuestion(fact: WikiFact): boolean {
  return nextVerifiedIndex(fact) >= 0;
}

/** The model may still write about it: no checked question left, and not run out of new ones. */
function canGenerateFor(fact: WikiFact): boolean {
  return !hasFreshVerifiedQuestion(fact) && !seenStore.isExhausted(fact);
}

/**
 * The fact's next unseen checked question, with its options in a new random order, or null when
 * the player has seen them all (a question is then generated instead).
 */
export function verifiedQuestion(fact: WikiFact): TriviaQuestion | null {
  const index = nextVerifiedIndex(fact);
  if (index < 0) return null;
  const v = fact.verified![index];
  return {
    question: v.question,
    options: shuffle(v.options) as [string, string, string, string],
    answer: v.answer,
    sourceFact: fact,
    source: 'verified',
    verifiedIndex: index,
    hint: v.hint,
    generationMs: 0,
  };
}

/**
 * Shuffled, non-repeating decks of the bundled Wikipedia facts, per topic. Checked questions are
 * dealt first, one per fact per pass through the deck; then facts for the model to write about.
 */
class FactBank {
  private checkedDecks = emptyRecord<WikiFact[]>(() => []);
  private generationDecks = emptyRecord<WikiFact[]>(() => []);
  private byFilter: Partial<Record<CategoryFilter, WikiFact[]>> = {};

  private readonly counts: Record<CategoryFilter, number> = (() => {
    const counts = emptyRecord(() => 0);
    counts.All = ALL_FACTS.length;
    for (const fact of ALL_FACTS) {
      counts[fact.category] += 1;
    }
    return counts;
  })();

  getCounts(): Record<CategoryFilter, number> {
    return this.counts;
  }

  /** True if a bundled fact comes from this article (downloaded facts skip those). */
  hasTitle(title: string): boolean {
    return TITLES.has(title);
  }

  private facts(filter: CategoryFilter): WikiFact[] {
    this.byFilter[filter] ??= filter === 'All' ? ALL_FACTS : ALL_FACTS.filter((f) => f.category === filter);
    return this.byFilter[filter]!;
  }

  /** Deals from a deck, rebuilding it once from the facts that still qualify; null when none do. */
  private deal(decks: Record<CategoryFilter, WikiFact[]>, filter: CategoryFilter, qualifies: (f: WikiFact) => boolean): WikiFact | null {
    for (let rebuilt = false; ; rebuilt = true) {
      const deck = decks[filter];
      // A fact may have stopped qualifying since the deck was dealt (e.g. played under "All").
      for (let fact = deck.pop(); fact; fact = deck.pop()) {
        if (qualifies(fact)) return fact;
      }
      if (rebuilt) return null;
      decks[filter] = shuffle(this.facts(filter).filter(qualifies));
    }
  }

  /** A fact with a checked question the player hasn't seen, or null when they have seen them all. */
  nextCheckedFact(filter: CategoryFilter): WikiFact | null {
    return this.deal(this.checkedDecks, filter, hasFreshVerifiedQuestion);
  }

  /** A fact for the model to write a new question about, or null when it has run out for all of them. */
  nextGenerationFact(filter: CategoryFilter): WikiFact | null {
    return this.deal(this.generationDecks, filter, canGenerateFor);
  }
}

export const factBank = new FactBank();
