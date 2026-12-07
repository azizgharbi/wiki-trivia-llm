/**
 * The pure parts of question generation: the system prompt, and turning the model's raw text
 * into a valid question. Kept apart from triviaEngine.ts (which loads the native llama.rn
 * module) so they can be unit-tested.
 */

import { isMature } from './factText';

// Must match STUDENT_SYSTEM_PROMPT in build_dataset_v2.py exactly (checked by
// tests/test_consistency.py): the model was trained with it.
export const STUDENT_SYSTEM_PROMPT =
  'Generate a multiple-choice trivia question in strict JSON from the given category and fact. ' +
  'Return ONLY valid JSON with keys: question, options (4 unique strings), answer (exact match to one option).';

export interface RawTrivia {
  question?: unknown;
  options?: unknown;
  answer?: unknown;
}

export interface ValidTrivia {
  question: string;
  options: [string, string, string, string];
  answer: string;
}

/** Hex CPU mask selecting cores 0..cores-1, e.g. 4 -> "0xf", 6 -> "0x3f". */
export function allCoresMask(cores: number): string {
  const n = Math.max(1, Math.min(cores, 64));
  const rest = n % 4;
  return `0x${rest ? ((1 << rest) - 1).toString(16) : ''}${'f'.repeat(Math.floor(n / 4))}`;
}

/** The JSON object in the model's output, also when wrapped in a code fence or other text. */
export function extractJson(raw: string): RawTrivia | null {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  try {
    return JSON.parse(trimmed) as RawTrivia;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as RawTrivia;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * A playable question, or null: a real question, exactly 4 different non-empty options, and an
 * answer that is one of them (matched without regard to case). The options come back shuffled.
 */
export function validateTrivia(parsed: RawTrivia | null, random: () => number = Math.random): ValidTrivia | null {
  if (!parsed || typeof parsed !== 'object') return null;
  if (typeof parsed.question !== 'string' || !Array.isArray(parsed.options)) return null;
  if (typeof parsed.answer !== 'string') return null;

  const question = parsed.question.replace(/\s+/g, ' ').trim();
  if (question.length < 10) return null;

  if (parsed.options.length !== 4 || !parsed.options.every((o) => typeof o === 'string')) {
    return null;
  }

  const options = parsed.options.map((o: string) => o.replace(/\s+/g, ' ').trim());
  if (options.some((o) => o.length === 0)) return null;

  const uniqueLower = new Set(options.map((o) => o.toLowerCase()));
  if (uniqueLower.size !== 4) return null;

  let answer = parsed.answer.replace(/\s+/g, ' ').trim();
  if (!options.includes(answer)) {
    const match = options.find((o) => o.toLowerCase() === answer.toLowerCase());
    if (!match) return null;
    answer = match;
  }

  // Nothing unfit for ages 13 and up, even from a clean fact: such a try counts as invalid.
  if (isMature(question, ...options)) return null;

  // Shuffle options at runtime for extra variety
  const shuffled = [...options];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return {
    question,
    options: shuffled as [string, string, string, string],
    answer,
  };
}
