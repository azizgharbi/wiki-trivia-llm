import { CategoryFilter, TriviaQuestion, WikiFact } from '../types/trivia';
import { factBank, verifiedQuestion } from './factBank';
import { onlineFacts } from './onlineFacts';
import { seenStore } from './seenStore';
import {
  GenerationCancelledError,
  GenerationTask,
  NoNewQuestionError,
  triviaEngine,
} from './triviaEngine';

/** Every bundled question is used and no new fact could be downloaded (usually: offline). */
export class AllQuestionsUsedError extends Error {
  constructor() {
    super('No new questions are left for this topic without an internet connection.');
    this.name = 'AllQuestionsUsedError';
  }
}

const MAX_ONLINE_FACTS_PER_QUESTION = 3;
/**
 * How long to keep trying bundled facts for one question (each try is up to 3 generations).
 * Facts the model finds nothing new about are skipped from then on, so this is rarely reached.
 */
const BUNDLED_SEARCH_MS = 45_000;

/**
 * The next question for a topic, never one the player has seen:
 * 1. a checked question (instant, no model needed),
 * 2. else one the model writes about a new Wikipedia article (when online),
 * 3. else one the model writes about a bundled fact, if it finds something new to ask about it.
 */
export function nextQuestion(filter: CategoryFilter): GenerationTask {
  let cancelled = false;
  let running: GenerationTask | null = null;

  /** A new question about the fact, or null if the model found nothing new or valid to ask. */
  const write = async (fact: WikiFact): Promise<TriviaQuestion | null> => {
    if (cancelled) throw new GenerationCancelledError();
    running = triviaEngine.generate(fact, (q) => seenStore.isRepeat(fact, q));
    try {
      return await running.promise;
    } catch (err) {
      if (err instanceof NoNewQuestionError) return null;
      throw err;
    } finally {
      running = null;
    }
  };

  const promise = (async () => {
    // What was already asked must be known before dealing (it loads in milliseconds at launch).
    await Promise.all([seenStore.load(), onlineFacts.load()]);

    const checkedFact = factBank.nextCheckedFact(filter);
    const checked = checkedFact && verifiedQuestion(checkedFact);
    if (checked) return checked;

    for (let i = 0; i < MAX_ONLINE_FACTS_PER_QUESTION; i += 1) {
      if (cancelled) throw new GenerationCancelledError();
      const fact = await onlineFacts.take(filter);
      if (!fact) break;
      const question = await write(fact);
      if (question) return question;
      seenStore.markOnlineTitleUsed(fact.title); // The model couldn't use it; don't download it again.
    }

    const giveUpAt = Date.now() + BUNDLED_SEARCH_MS;
    do {
      const fact = factBank.nextGenerationFact(filter);
      if (!fact) throw new AllQuestionsUsedError();
      const question = await write(fact);
      if (question) return question;
      seenStore.markExhausted(fact);
    } while (Date.now() < giveUpAt);
    throw new NoNewQuestionError(`nothing new in ${BUNDLED_SEARCH_MS / 1000}s`);
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      running?.cancel();
    },
  };
}
