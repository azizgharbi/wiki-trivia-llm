import { classifyFact, FACT_MAX_CHARS, FACT_MIN_CHARS, factFromExtract, isBadTitle } from '../factText';

describe('isBadTitle', () => {
  it.each(['List of rivers of France', 'Mercury (disambiguation)', '1066', 'March 3', '  '])('rejects %p', (title) => {
    expect(isBadTitle(title)).toBe(true);
  });

  it.each(['Battle of Hastings', 'Abbey Road', 'Tteokbokki'])('accepts %p', (title) => {
    expect(isBadTitle(title)).toBe(false);
  });
});

describe('classifyFact', () => {
  it('files a sports biography under Sports', () => {
    expect(
      classifyFact(
        'Paul Schudel',
        'Paul Schudel is a former American football coach. He was the head coach of the Ball State Cardinals football team, and his teams won two Mid-American Conference championships.',
      ),
    ).toBe('Sports');
  });

  it('files nothing without any topic words', () => {
    expect(classifyFact('Main Street building', 'The building stands on Main Street. It has three floors and a red door.')).toBeNull();
  });
});

describe('factFromExtract', () => {
  it('drops pronunciation and other-language parentheticals', () => {
    const fact = factFromExtract(
      'The Battle of the Boyne (Irish: Cath na Bóinne IPA: [ˈkah nə ˈboːn̠ʲə]) was a battle in 1690 between the forces of the deposed King James II of England and those of King William III. It took place across the River Boyne close to the town of Drogheda in Ireland.',
    );
    expect(fact).not.toBeNull();
    expect(fact).not.toContain('IPA');
    expect(fact).not.toContain('Irish:');
    expect(fact!.startsWith('The Battle of the Boyne was a battle in 1690')).toBe(true);
  });

  it('puts the title back in front of a lead that lost its subject', () => {
    const fact = factFromExtract(
      'is a popular Korean food made from small-sized garaetteok called tteokmyeon or commonly tteok-bokki-tteok. It is commonly served with fish cakes and boiled eggs in a sweet and spicy sauce.',
      'Tteokbokki',
    );
    expect(fact!.startsWith('Tteokbokki is a popular Korean food')).toBe(true);
  });

  it('cuts a long intro to whole sentences that fit', () => {
    const sentence = 'The river flows through many towns and villages before it reaches the sea at last. ';
    const fact = factFromExtract(sentence.repeat(12));
    expect(fact).not.toBeNull();
    expect(fact!.length).toBeLessThanOrEqual(FACT_MAX_CHARS);
    expect(fact!.endsWith('.')).toBe(true);
  });

  it('rejects an intro that is too short to make a fact', () => {
    expect(factFromExtract('Foo is a bar.')).toBeNull();
    expect(FACT_MIN_CHARS).toBeGreaterThan(13);
  });

  it('rejects unbalanced brackets', () => {
    const extract =
      'The castle (built in 1290 was the seat of the counts for three hundred years and more. It was rebuilt after a fire in the sixteenth century by the family.';
    expect(factFromExtract(extract)).toBeNull();
  });
});
