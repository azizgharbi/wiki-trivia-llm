import { ROUND_SIZE, verdictFor } from '../round';

describe('verdictFor', () => {
  it.each([
    [10, 10, 'A perfect round!'],
    [9, 10, 'Excellent round.'],
    [8, 10, 'Excellent round.'],
    [7, 10, 'Good round.'],
    [5, 10, 'Good round.'],
    [4, 10, 'A tough one. Another try?'],
    [1, 10, 'A tough one. Another try?'],
    [0, 10, 'Nothing this time. Another try?'],
  ])('%i of %i -> %s', (correct, total, verdict) => {
    expect(verdictFor(correct, total)).toBe(verdict);
  });

  it('says nothing about an empty round', () => {
    expect(verdictFor(0, 0)).toBe('');
  });

  it('rounds are 10 questions', () => {
    expect(ROUND_SIZE).toBe(10);
  });
});
