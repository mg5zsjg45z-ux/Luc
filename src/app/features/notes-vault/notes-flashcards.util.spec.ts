import { parseFlashcards, shuffleCards } from './notes-flashcards.util';

describe('notes-flashcards.util', () => {
  it('reads "pergunta :: resposta" lines, also in lists, outside code', () => {
    const note = [
      '# Biologia',
      'Organela da respiração :: Mitocôndria',
      '- [ ] Função do núcleo :: Guarda o DNA',
      '```',
      'a :: b',
      '```',
      'sem separador',
      'a::b não conta',
    ].join('\n');
    expect(parseFlashcards(note)).toEqual([
      { question: 'Organela da respiração', answer: 'Mitocôndria' },
      { question: 'Função do núcleo', answer: 'Guarda o DNA' },
    ]);
  });

  it('shuffles without losing cards', () => {
    const cards = [1, 2, 3, 4, 5];
    const out = shuffleCards(cards, () => 0);
    expect(out.slice().sort()).toEqual(cards);
    expect(cards).toEqual([1, 2, 3, 4, 5]);
  });
});
