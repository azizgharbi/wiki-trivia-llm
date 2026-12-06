import { WikiFact } from '../../types/trivia';
import { answerKey, factId, questionId, questionKey } from '../seenStore';

const fact: WikiFact = { category: 'Music', title: 'Abbey Road', fact: 'Abbey Road is an album.' };

describe('question and fact ids', () => {
  it('identifies a fact by topic and title', () => {
    expect(factId(fact)).toBe('Music|Abbey Road');
  });

  it('keeps the bare fact id for the first question, so older saved lists still apply', () => {
    expect(questionId(fact, 0)).toBe('Music|Abbey Road');
    expect(questionId(fact, 2)).toBe('Music|Abbey Road#2');
  });
});

describe('repeat keys', () => {
  it('ignores case, punctuation and a leading article in answers', () => {
    expect(answerKey('The Beatles!')).toBe('beatles');
    expect(answerKey('the beatles')).toBe(answerKey('Beatles'));
    expect(answerKey('An  Apple')).toBe('apple');
  });

  it('keeps accented letters', () => {
    expect(answerKey('Dvořák')).toBe('dvořák');
  });

  it('ignores case and punctuation in questions', () => {
    expect(questionKey('Who sang "Hey Jude"?')).toBe(questionKey('who sang hey jude'));
  });
});
