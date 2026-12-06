import { WikiFact } from '../../types/trivia';
import { shuffle, verifiedQuestion } from '../factBank';

describe('shuffle', () => {
  it('keeps every item and does not change the original', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const shuffled = shuffle(items);
    expect([...shuffled].sort()).toEqual(items);
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('puts an item in each position about equally often', () => {
    const runs = 8000;
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < runs; i += 1) counts[shuffle(['answer', 'b', 'c', 'd']).indexOf('answer')] += 1;
    for (const count of counts) {
      // 25% each; a biased shuffle (e.g. sort with a random comparator) lands far outside.
      expect(count / runs).toBeGreaterThan(0.22);
      expect(count / runs).toBeLessThan(0.28);
    }
  });
});

describe('verifiedQuestion', () => {
  const fact: WikiFact = {
    category: 'History',
    title: 'Battle of Hastings',
    fact: 'The Battle of Hastings was fought in 1066.',
    verified: [
      { question: 'In which year was the Battle of Hastings fought?', options: ['1066', '1215', '1415', '1588'], answer: '1066', hint: 'The Normans arrived that autumn.' },
    ],
  };

  it('offers the checked question with its answer among the four options', () => {
    const q = verifiedQuestion(fact)!;
    expect(q.source).toBe('verified');
    expect(q.question).toBe(fact.verified![0].question);
    expect(q.options).toHaveLength(4);
    expect(q.options).toContain('1066');
    expect(q.answer).toBe('1066');
    expect(q.hint).toBe('The Normans arrived that autumn.');
  });

  it('has nothing to offer for a fact without checked questions', () => {
    expect(verifiedQuestion({ ...fact, verified: [] })).toBeNull();
  });
});
