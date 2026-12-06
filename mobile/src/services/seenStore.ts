import * as FileSystem from 'expo-file-system';
import { TriviaQuestion, WikiFact } from '../types/trivia';

/**
 * Remembers, across launches, every question the player has been shown, so none is asked twice:
 * - the checked questions already seen (a fact that comes around again gets its next one),
 * - what each question the model wrote asked about, so it never asks the same thing again,
 * - the facts the model has run out of new questions for,
 * - the Wikipedia articles already used for downloaded facts.
 */
const SEEN_FILE = `${FileSystem.documentDirectory}seen-verified.json`;
const HISTORY_FILE = `${FileSystem.documentDirectory}question-history.json`;

/** The first question keeps the bare fact id, so lists saved when facts had one still apply. */
export function questionId(fact: WikiFact, index: number): string {
  const id = factId(fact);
  return index === 0 ? id : `${id}#${index}`;
}

export function factId(fact: WikiFact): string {
  return `${fact.category}|${fact.title}`;
}

const STOP_WORDS = new Set(
  'a an the of in on at to for from by with and or as is was were are be been which what who whom whose where when how why did does do this that these those its it his her their'.split(
    ' ',
  ),
);

/** Lower case, punctuation and extra spaces removed: "The Beatles!" -> "the beatles". */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9À-ɏḀ-ỿ]+/g, ' ')
    .trim();
}

export function answerKey(answer: string): string {
  return normalize(answer).replace(/^(?:the|a|an) /, '');
}

export function questionKey(question: string): string {
  return normalize(question);
}

function contentWords(key: string): Set<string> {
  return new Set(key.split(' ').filter((w) => w.length > 2 && !STOP_WORDS.has(w)));
}

/** Share of content words two questions have in common (0..1). */
function overlap(a: string, b: string): number {
  const wa = contentWords(a);
  const wb = contentWords(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  wa.forEach((w) => {
    if (wb.has(w)) shared += 1;
  });
  return shared / (wa.size + wb.size - shared);
}

/** Questions this similar are the same question reworded. */
const SAME_QUESTION_OVERLAP = 0.75;

interface History {
  /** Per fact id: "a:<answer key>" and "q:<question key>" of each question the model wrote. */
  asked: Record<string, string[]>;
  exhausted: string[];
  usedOnline: string[];
}

class SeenStore {
  private seen = new Set<string>();
  private asked = new Map<string, string[]>();
  private exhausted = new Set<string>();
  private usedOnline = new Set<string>();
  private loading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();

  /** Loads the saved lists once; safe to call repeatedly. */
  load(): Promise<void> {
    this.loading ??= (async () => {
      const [seen, history] = await Promise.all([readJson(SEEN_FILE), readJson(HISTORY_FILE)]);
      if (Array.isArray(seen)) seen.forEach((id) => this.seen.add(String(id)));
      const h = history as Partial<History> | null;
      if (h && typeof h === 'object') {
        Object.entries(h.asked ?? {}).forEach(([id, keys]) => {
          if (Array.isArray(keys)) this.asked.set(id, keys.map(String));
        });
        (h.exhausted ?? []).forEach((id) => this.exhausted.add(String(id)));
        (h.usedOnline ?? []).forEach((title) => this.usedOnline.add(String(title)));
      }
    })();
    return this.loading;
  }

  hasSeen(fact: WikiFact, index: number): boolean {
    return this.seen.has(questionId(fact, index));
  }

  markSeen(fact: WikiFact, index: number): void {
    const id = questionId(fact, index);
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.save(SEEN_FILE, [...this.seen]);
  }

  /** Call when a question is shown: it is then never asked again. */
  recordShown(question: TriviaQuestion): void {
    const fact = question.sourceFact;
    if (question.verifiedIndex !== undefined) {
      this.markSeen(fact, question.verifiedIndex);
      return;
    }
    const id = factId(fact);
    const keys = this.asked.get(id) ?? [];
    keys.push(`a:${answerKey(question.answer)}`, `q:${questionKey(question.question)}`);
    this.asked.set(id, keys);
    if (fact.origin === 'online') this.usedOnline.add(fact.title);
    this.saveHistory();
  }

  /**
   * True if the fact was already asked about with this answer or (nearly) this wording, by a
   * checked question (seen or not) or by one the model wrote earlier.
   */
  isRepeat(fact: WikiFact, candidate: { question: string; answer: string }): boolean {
    const answers = new Set<string>();
    const questions: string[] = [];
    (fact.verified ?? []).forEach((v) => {
      answers.add(answerKey(v.answer));
      questions.push(questionKey(v.question));
    });
    (this.asked.get(factId(fact)) ?? []).forEach((key) => {
      if (key.startsWith('a:')) answers.add(key.slice(2));
      else questions.push(key.slice(2));
    });
    if (answers.has(answerKey(candidate.answer))) return true;
    const q = questionKey(candidate.question);
    return questions.some((other) => other === q || overlap(other, q) >= SAME_QUESTION_OVERLAP);
  }

  /** How many questions the model has written about this fact so far. */
  generatedCount(fact: WikiFact): number {
    return (this.asked.get(factId(fact)) ?? []).length / 2;
  }

  isExhausted(fact: WikiFact): boolean {
    return this.exhausted.has(factId(fact));
  }

  /** The model found nothing new to ask about this fact; it is skipped from now on. */
  markExhausted(fact: WikiFact): void {
    const id = factId(fact);
    if (this.exhausted.has(id)) return;
    this.exhausted.add(id);
    this.saveHistory();
  }

  isOnlineTitleUsed(title: string): boolean {
    return this.usedOnline.has(title);
  }

  /** A downloaded article that is used up (or unusable): it won't be downloaded again. */
  markOnlineTitleUsed(title: string): void {
    if (this.usedOnline.has(title)) return;
    this.usedOnline.add(title);
    this.saveHistory();
  }

  private saveHistory(): void {
    const history: History = {
      asked: Object.fromEntries(this.asked),
      exhausted: [...this.exhausted],
      usedOnline: [...this.usedOnline],
    };
    this.save(HISTORY_FILE, history);
  }

  private save(file: string, value: unknown): void {
    const snapshot = JSON.stringify(value);
    // Writes are chained so an older snapshot never overwrites a newer one.
    this.saving = this.saving
      .then(() => FileSystem.writeAsStringAsync(file, snapshot))
      .catch(() => undefined);
  }

  /** Resolves once everything recorded so far is on disk (for tests). */
  flush(): Promise<void> {
    return this.saving;
  }
}

async function readJson(file: string): Promise<unknown> {
  try {
    const info = await FileSystem.getInfoAsync(file);
    if (!info.exists) return null;
    return JSON.parse(await FileSystem.readAsStringAsync(file));
  } catch {
    // A missing or corrupt file just means nothing has been recorded yet.
    return null;
  }
}

export const seenStore = new SeenStore();
