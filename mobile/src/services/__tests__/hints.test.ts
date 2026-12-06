import { TriviaQuestion } from '../../types/trivia';
import { clueFor, factClue, optionsToRemove } from '../hints';

function question(fact: string, q: string, answer: string, others = ['Other one', 'Other two', 'Other three']): TriviaQuestion {
  return {
    question: q,
    options: [answer, ...others] as [string, string, string, string],
    answer,
    sourceFact: { category: 'History', title: 'Test article', fact },
    source: 'verified',
    generationMs: 0,
  };
}

describe('optionsToRemove (50:50)', () => {
  const q = question('Unused.', 'Which planet is known as the Red Planet?', 'Mars', ['Venus', 'Jupiter', 'Saturn']);

  it('removes exactly two wrong options and never the answer', () => {
    for (let i = 0; i < 50; i += 1) {
      const removed = optionsToRemove(q);
      expect(removed).toHaveLength(2);
      expect(removed).not.toContain('Mars');
      expect(new Set(removed).size).toBe(2);
    }
  });

  it('keeps the wrong option chosen by the random source', () => {
    expect(optionsToRemove(q, () => 0)).toEqual(['Jupiter', 'Saturn']); // keeps Venus
  });
});

describe('clueFor', () => {
  it('prefers the hint written for the question', () => {
    const q = { ...question('A long enough fact sentence about something else entirely here.', 'Q?', 'A'), hint: 'A clever hint.' };
    expect(clueFor(q)).toEqual({ text: 'A clever hint.', source: 'written' });
  });

  it('falls back to a sentence of the fact', () => {
    const q = question(
      'The Hobbit was published in 1937. It was followed in the 1950s by the much longer Lord of the Rings trilogy.',
      'In which year was The Hobbit published?',
      '1937',
    );
    expect(clueFor(q)).toEqual({
      text: 'It was followed in the 1950s by the much longer Lord of the Rings trilogy.',
      source: 'fact',
    });
  });
});

describe('factClue', () => {
  it('skips a sentence with the answer in the singular ("egg" for "Bird eggs")', () => {
    const q = question(
      'Crack\'ed, subtitled "An Egg-Citing Adventure", is a target shooting video game for the Atari ST released in 1988. An Atari 7800 port was published the same year.',
      "In the 1988 Atari game Crack'ed, what must the player protect from predators?",
      'Bird eggs',
    );
    expect(factClue(q)).toBe('An Atari 7800 port was published the same year.');
  });

  it('skips a sentence with the answer as an ordinal ("8th" for "8")', () => {
    const q = question(
      "The 2010–11 season was Royal Antwerp's 116th season in existence and the club's 8th consecutive season in the top flight. The club finished in fourth place.",
      'How many consecutive seasons in the top flight had Royal Antwerp played by 2010–11?',
      '8',
    );
    expect(factClue(q)).toBe('The club finished in fourth place.');
  });

  it('skips a sentence with a word of the same stem ("economist" for "Economics")', () => {
    const q = question(
      'Thomas Prentice Kettell (1811–1878) was an American political economist and magazine editor. He wrote widely about the Southern states before the Civil War.',
      'In what field was magazine editor Thomas Prentice Kettell a well-known commentator?',
      'Economics',
    );
    expect(factClue(q)).toBe('He wrote widely about the Southern states before the Civil War.');
  });

  it('does not cut a sentence at initials', () => {
    const q = question(
      'J. R. R. Tolkien was an English writer and philologist born in South Africa. He is best known for The Hobbit.',
      'Which novel by an English writer was published in 1937?',
      'The Hobbit',
    );
    expect(factClue(q)).toBe('J. R. R. Tolkien was an English writer and philologist born in South Africa.');
  });

  it('does not cut a sentence at a decimal point', () => {
    const q = question(
      'The asteroid is about 3.5 kilometres across and orbits the Sun every 4.2 years. It was discovered in 1999 at Palomar.',
      'When was the asteroid discovered?',
      '1999',
    );
    expect(factClue(q)).toBe('The asteroid is about 3.5 kilometres across and orbits the Sun every 4.2 years.');
  });

  it('skips a sentence that mostly repeats the question', () => {
    const q = question(
      'Morgan James (born November 24, 1981) is an American singer, songwriter, and actress. She appeared in Motown: The Musical.',
      'In which Broadway show did American singer and actress Morgan James appear?',
      'Motown: The Musical',
    );
    expect(factClue(q)).toBeNull();
  });

  it('shortens a very long sentence', () => {
    const long = `${'The committee met many times in several different cities '.repeat(6)}before deciding.`;
    const clue = factClue(question(`${long} The final answer was Paris.`, 'Where was the decision announced?', 'Paris'));
    expect(clue).not.toBeNull();
    expect(clue!.length).toBeLessThanOrEqual(220);
    expect(clue!.endsWith('…')).toBe(true);
  });

  it('never returns a sentence containing the answer', () => {
    const q = question('Paris is the capital of France and its largest city.', 'What is the capital of France?', 'Paris');
    expect(factClue(q)).toBeNull();
  });
});
