import * as FileSystem from 'expo-file-system';
import { CATEGORIES, Category } from '../types/trivia';

export interface Tally {
  answered: number;
  correct: number;
}

/** What the player has done so far, across launches. */
export interface LifetimeStats extends Tally {
  bestStreak: number;
  topics: Partial<Record<Category, Tally>>;
}

const STATS_FILE = `${FileSystem.documentDirectory}stats.json`;

export const EMPTY_LIFETIME: LifetimeStats = { answered: 0, correct: 0, bestStreak: 0, topics: {} };

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function tally(value: unknown): Tally {
  const v = (value ?? {}) as Partial<Tally>;
  return { answered: count(v.answered), correct: count(v.correct) };
}

class StatsStore {
  private stats: LifetimeStats = EMPTY_LIFETIME;
  private loading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private listeners = new Set<(stats: LifetimeStats) => void>();

  load(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        try {
          const info = await FileSystem.getInfoAsync(STATS_FILE);
          if (!info.exists) return;
          const saved = JSON.parse(await FileSystem.readAsStringAsync(STATS_FILE));
          const topics: Partial<Record<Category, Tally>> = {};
          for (const category of CATEGORIES) {
            if (saved?.topics?.[category]) topics[category] = tally(saved.topics[category]);
          }
          // Answers recorded before loading finished are added on top.
          const before = this.stats;
          this.stats = {
            answered: count(saved?.answered) + before.answered,
            correct: count(saved?.correct) + before.correct,
            bestStreak: Math.max(count(saved?.bestStreak), before.bestStreak),
            topics: mergeTopics(topics, before.topics),
          };
          this.emit();
        } catch {
          // A missing or corrupt file just means no history yet.
        }
      })();
    }
    return this.loading;
  }

  get(): LifetimeStats {
    return this.stats;
  }

  /** One answered question; `streak` is the run of right answers including this one. */
  record(category: Category, correct: boolean, streak: number): void {
    const topic = this.stats.topics[category] ?? { answered: 0, correct: 0 };
    this.stats = {
      answered: this.stats.answered + 1,
      correct: this.stats.correct + (correct ? 1 : 0),
      bestStreak: Math.max(this.stats.bestStreak, streak),
      topics: {
        ...this.stats.topics,
        [category]: { answered: topic.answered + 1, correct: topic.correct + (correct ? 1 : 0) },
      },
    };
    this.emit();
    this.persist();
  }

  /** Resolves once everything recorded so far is on disk (for tests). */
  flush(): Promise<void> {
    return this.saving;
  }

  /**
   * Writes the stats, but only after any load in progress: written earlier, they could replace
   * the saved history before it was read.
   */
  private persist(): void {
    this.saving = this.saving
      .then(() => this.loading ?? undefined)
      .then(() => FileSystem.writeAsStringAsync(STATS_FILE, JSON.stringify(this.stats)))
      .catch(() => undefined);
  }

  subscribe(listener: (stats: LifetimeStats) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener(this.stats));
  }
}

function mergeTopics(
  a: Partial<Record<Category, Tally>>,
  b: Partial<Record<Category, Tally>>,
): Partial<Record<Category, Tally>> {
  const merged: Partial<Record<Category, Tally>> = { ...a };
  for (const category of CATEGORIES) {
    const extra = b[category];
    if (!extra) continue;
    const base = merged[category] ?? { answered: 0, correct: 0 };
    merged[category] = { answered: base.answered + extra.answered, correct: base.correct + extra.correct };
  }
  return merged;
}

export const statsStore = new StatsStore();
