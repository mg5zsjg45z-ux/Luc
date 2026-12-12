/**
 * Luc "Notas": flashcards written inside a note as `Pergunta :: Resposta`
 * (also in list items). The note stays plain text; nothing extra is stored.
 */
export interface Flashcard {
  question: string;
  answer: string;
}

const CARD_RE = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?)?(.+?)\s::\s(.+?)\s*$/;

/** Cards of a note, in order. Code fences are skipped. */
export const parseFlashcards = (content: string): Flashcard[] => {
  const out: Flashcard[] = [];
  let inFence = false;
  for (const raw of (content || '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(CARD_RE);
    if (m) out.push({ question: m[1].trim(), answer: m[2].trim() });
  }
  return out;
};

/** Cards in a new order; `random` is injectable for tests. */
export const shuffleCards = <T>(cards: readonly T[], random = Math.random): T[] => {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
