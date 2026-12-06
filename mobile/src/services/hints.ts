import { TriviaQuestion } from '../types/trivia';

export interface Clue {
  text: string;
  /** written: a hint the teacher wrote for this question (checked not to give the answer away);
   *  fact: a sentence from the question's Wikipedia fact that doesn't contain the answer. */
  source: 'written' | 'fact';
}

/** The clue a player can ask for on this question, or null if there is none to give. */
export function clueFor(question: TriviaQuestion): Clue | null {
  if (question.hint) return { text: question.hint, source: 'written' };
  const sentence = factClue(question);
  return sentence ? { text: sentence, source: 'fact' } : null;
}

/** 50:50: two wrong options to take away, chosen at random. */
export function optionsToRemove(question: TriviaQuestion, random: () => number = Math.random): string[] {
  const wrong = question.options.filter((option) => option !== question.answer);
  const keep = wrong[Math.floor(random() * wrong.length)];
  return wrong.filter((option) => option !== keep);
}

// Common words that don't give an answer away even when they are part of it
// (same list as build_hints.py).
const STOPWORDS = new Set(
  `a an the of and or in on at to for from by with as is was are were be been his her its their
  this that these those it they he she who whom which what when where why how than then
  first second third one two three four five six seven eight nine ten new old great little`.split(/\s+/),
);

const MAX_CLUE_CHARS = 220;

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Words of the answer that would give it away: not common words, and not already in the
 *  question or in a wrong option (those the player can see anyway). */
function answerWords(question: TriviaQuestion): string[] {
  const visible = new Set(words(question.question));
  for (const option of question.options) {
    if (option !== question.answer) words(option).forEach((w) => visible.add(w));
  }
  return words(question.answer).filter(
    (w) => !STOPWORDS.has(w) && !visible.has(w) && (w.length >= 4 || /^\d+$/.test(w)),
  );
}

/** Whether a word of a sentence would give away this answer word: the number itself ("8th",
 *  "1970s"), a longer form ("Peruvian", "bassist"), the singular ("egg" for "eggs"), or the same
 *  stem ("economist", "economics"). */
function revealsAnswerWord(answerWord: string, word: string): boolean {
  if (/^\d+$/.test(answerWord)) return word === answerWord || new RegExp(`^${answerWord}(st|nd|rd|th|s)$`).test(word);
  const singular = answerWord.endsWith('s') ? answerWord.slice(0, -1) : answerWord;
  if (word.startsWith(singular)) return true;
  if (answerWord.length >= 7) return word.startsWith(answerWord.slice(0, Math.max(5, answerWord.length - 3)));
  return false;
}

/** A piece ending like this is not the end of a sentence: an initial ("J."), an abbreviation. */
const ABBREVIATION_END =
  /(?:^|[\s(])(?:[A-Z]|St|Dr|Mr|Mrs|Ms|Jr|Sr|vs|No|Mt|Ft|Gen|Col|Lt|Sgt|Capt|Gov|Sen|Rev|Prof|Inc|Co|Ltd|ca|c|approx|e\.g|i\.e)\.$/;

/** Splits a paragraph into sentences, without breaking at initials ("J. R. R."), abbreviations
 *  ("St.") or decimals ("3.5"). */
function sentences(text: string): string[] {
  const pieces = text.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) ?? [];
  const out: string[] = [];
  let current = '';
  pieces.forEach((piece, i) => {
    current += piece;
    const end = current.trimEnd();
    const next = pieces[i + 1];
    const decimal = /\d\.$/.test(end) && next !== undefined && /^\d/.test(next);
    if (next !== undefined && (ABBREVIATION_END.test(end) || decimal)) return;
    out.push(end.trim());
    current = '';
  });
  return out.filter(Boolean);
}

/**
 * The first sentence of the question's fact that neither contains the answer (or a distinctive
 * word of it) nor just repeats the question, shortened to MAX_CLUE_CHARS. Null if none qualifies.
 */
export function factClue(question: TriviaQuestion): string | null {
  const answer = ` ${words(question.answer).join(' ')} `;
  const giveaways = answerWords(question);
  const questionWords = new Set(words(question.question));

  for (const sentence of sentences(question.sourceFact.fact)) {
    const sentenceWords = words(sentence);
    if (answer.trim() && ` ${sentenceWords.join(' ')} `.includes(answer)) continue;
    const leaks = giveaways.some((g) => sentenceWords.some((w) => revealsAnswerWord(g, w)));
    if (leaks) continue;
    const content = sentenceWords.filter((w) => w.length > 3 && !STOPWORDS.has(w));
    if (content.length < 4 || /\band\.$/.test(sentence)) continue; // Too short, or cut off.
    const repeated = content.filter((w) => questionWords.has(w)).length / content.length;
    if (repeated >= 0.5) continue; // Mostly what the question already says.
    return sentence.length <= MAX_CLUE_CHARS
      ? sentence
      : `${sentence.slice(0, MAX_CLUE_CHARS - 1).replace(/\s+\S*$/, '')}…`;
  }
  return null;
}
