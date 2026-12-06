import { TriviaQuestion } from '../types/trivia';

/** Questions in a round, before the results screen. */
export const ROUND_SIZE = 10;

/** One answered question of the current round. */
export interface RoundAnswer {
  question: TriviaQuestion;
  /** The option the player picked; null when the timer ran out first. */
  picked: string | null;
  correct: boolean;
  timedOut: boolean;
  /** A clue or the 50:50 was used. */
  helped: boolean;
}

/** A short word on the round's score, for the results screen. */
export function verdictFor(correct: number, total: number): string {
  if (total === 0) return '';
  const share = correct / total;
  if (share === 1) return 'A perfect round!';
  if (share >= 0.8) return 'Excellent round.';
  if (share >= 0.5) return 'Good round.';
  if (share > 0) return 'A tough one. Another try?';
  return 'Nothing this time. Another try?';
}
