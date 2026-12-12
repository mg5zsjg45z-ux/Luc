import { WorkContextType } from '../work-context/work-context.model';
import { TODAY_TAG } from '../tag/tag.const';
import { Section } from './section.model';
import {
  groupTasksBySection,
  isValidSectionContext,
  MAX_SECTION_TITLE_LENGTH,
  sanitizeSectionTitle,
} from './section.util';

const section = (id: string, taskIds: string[]): Section =>
  ({ id, title: id, taskIds }) as unknown as Section;

describe('section.util', () => {
  describe('sanitizeSectionTitle', () => {
    it('apara espaços e limita o tamanho', () => {
      expect(sanitizeSectionTitle('  Mercado  ')).toBe('Mercado');
      expect(sanitizeSectionTitle('x'.repeat(500)).length).toBe(MAX_SECTION_TITLE_LENGTH);
    });

    it('devolve texto vazio para entradas que não são texto', () => {
      for (const v of [null, undefined, 5, {}, [], Symbol('x')]) {
        expect(sanitizeSectionTitle(v)).toBe('');
      }
    });
  });

  describe('isValidSectionContext', () => {
    it('aceita projetos e a etiqueta Hoje, e recusa outras etiquetas', () => {
      expect(isValidSectionContext('p1', WorkContextType.PROJECT)).toBe(true);
      expect(isValidSectionContext(TODAY_TAG.id, WorkContextType.TAG)).toBe(true);
      expect(isValidSectionContext('outra', WorkContextType.TAG)).toBe(false);
    });
  });

  describe('groupTasksBySection', () => {
    const tasks = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

    it('sem seções, tudo fica sem seção', () => {
      const res = groupTasksBySection(tasks, []);
      expect(res.noSection).toBe(tasks);
      expect(res.dict).toEqual({});
    });

    it('respeita a ordem da seção, ignora ids velhos e separa as tarefas soltas', () => {
      const res = groupTasksBySection(tasks, [
        section('s1', ['c', 'fantasma', 'a']),
        section('s2', []),
      ]);
      expect(res.dict['s1'].map((t) => t.id)).toEqual(['c', 'a']);
      expect(res.dict['s2']).toEqual([]);
      expect(res.noSection.map((t) => t.id)).toEqual(['b', 'd']);
    });
  });
});
