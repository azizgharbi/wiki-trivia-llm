import { allCoresMask, extractJson, STUDENT_SYSTEM_PROMPT, validateTrivia } from '../triviaParsing';

const good = {
  question: 'Which planet is known as the Red Planet?',
  options: ['Mars', 'Venus', 'Jupiter', 'Saturn'],
  answer: 'Mars',
};

describe('extractJson', () => {
  it('parses plain JSON', () => {
    expect(extractJson(JSON.stringify(good))).toEqual(good);
  });

  it('parses JSON inside a code fence', () => {
    expect(extractJson('```json\n{"question": "Q?"}\n```')).toEqual({ question: 'Q?' });
  });

  it('finds the object inside other text', () => {
    expect(extractJson('Sure! {"answer": "Mars"} Hope this helps.')).toEqual({ answer: 'Mars' });
  });

  it('returns null when there is no JSON object', () => {
    expect(extractJson('I cannot answer that.')).toBeNull();
    expect(extractJson('{"question": "unterminated')).toBeNull();
  });
});

describe('validateTrivia', () => {
  it('accepts a valid question and keeps every option', () => {
    const valid = validateTrivia(good);
    expect(valid).not.toBeNull();
    expect(valid!.answer).toBe('Mars');
    expect([...valid!.options].sort()).toEqual([...good.options].sort());
  });

  it('matches the answer to an option without regard to case', () => {
    expect(validateTrivia({ ...good, answer: 'mars' })!.answer).toBe('Mars');
  });

  it('collapses extra whitespace', () => {
    const valid = validateTrivia({ ...good, question: '  Which planet   is red?  ', options: [' Mars ', 'Venus', 'Jupiter', 'Saturn'] });
    expect(valid!.question).toBe('Which planet is red?');
    expect(valid!.options).toContain('Mars');
  });

  it.each([
    ['three options', { ...good, options: ['Mars', 'Venus', 'Jupiter'] }],
    ['five options', { ...good, options: ['Mars', 'Venus', 'Jupiter', 'Saturn', 'Pluto'] }],
    ['options that differ only in case', { ...good, options: ['Mars', 'MARS', 'Jupiter', 'Saturn'] }],
    ['an empty option', { ...good, options: ['Mars', '  ', 'Jupiter', 'Saturn'] }],
    ['a non-string option', { ...good, options: ['Mars', 4, 'Jupiter', 'Saturn'] }],
    ['an answer that is not an option', { ...good, answer: 'Pluto' }],
    ['a question that is too short', { ...good, question: 'Mars?' }],
    ['a missing answer', { question: good.question, options: good.options }],
    ['swearing in an option', { ...good, options: ['Mars', 'Venus', 'Jupiter', 'Get Fucked'] }],
    ['a sexual topic', { ...good, question: 'Which studio is known for pornography in Chatsworth?' }],
  ])('rejects %s', (_label, raw) => {
    expect(validateTrivia(raw as never)).toBeNull();
  });

  it('rejects nothing at all', () => {
    expect(validateTrivia(null)).toBeNull();
  });

  it('shuffles the options with the given random source', () => {
    // random() = 0 swaps each position with the first: a fixed, checkable order.
    expect(validateTrivia(good, () => 0)!.options).toEqual(['Venus', 'Jupiter', 'Saturn', 'Mars']);
  });
});

describe('allCoresMask', () => {
  it.each([
    [1, '0x1'],
    [4, '0xf'],
    [6, '0x3f'],
    [8, '0xff'],
    [0, '0x1'],
  ])('%i cores -> %s', (cores, mask) => {
    expect(allCoresMask(cores)).toBe(mask);
  });

  it('caps the mask at 64 cores', () => {
    expect(allCoresMask(100)).toBe(`0x${'f'.repeat(16)}`);
  });
});

describe('STUDENT_SYSTEM_PROMPT', () => {
  it('asks for the JSON keys the parser reads', () => {
    for (const key of ['question', 'options', 'answer']) expect(STUDENT_SYSTEM_PROMPT).toContain(key);
  });
});
