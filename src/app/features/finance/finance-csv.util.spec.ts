import {
  csvToRows,
  neutralizeFormula,
  parseCsv,
  restoreFormula,
  txsToCsv,
} from './finance-csv.util';
import { FinanceCfg, FinanceTx } from './finance.model';

const cfg = {
  accounts: [{ id: 'a1', name: 'Nubank' }],
  categories: [{ id: 'c1', name: 'Mercado' }],
  people: [{ id: 'p1', name: 'Esposa' }],
  tags: [
    { id: 't1', name: 'casa' },
    { id: 't2', name: 'fixo' },
  ],
  recurring: [],
} as unknown as FinanceCfg;

const tx = (p: Partial<FinanceTx>): FinanceTx =>
  ({
    id: 'x1',
    date: '2026-03-10',
    desc: 'Compra',
    amountCents: 1234,
    kind: 'out',
    categoryId: 'c1',
    accountId: 'a1',
    ...p,
  }) as FinanceTx;

describe('finance-csv.util', () => {
  describe('fórmulas', () => {
    it('neutraliza e restaura textos que viram fórmula', () => {
      for (const v of ['=SOMA(A1)', '+1', '-1', '@x']) {
        expect(neutralizeFormula(v)).toBe(`'${v}`);
        expect(restoreFormula(neutralizeFormula(v))).toBe(v);
      }
      expect(neutralizeFormula('Mercado')).toBe('Mercado');
      expect(restoreFormula("'abc")).toBe("'abc");
    });
  });

  describe('parseCsv', () => {
    it('lê aspas, separador dentro do campo e quebra de linha', () => {
      const rows = parseCsv('a;b;c\r\n"x;y";"he said ""hi""";"l1\nl2"\r\n');
      expect(rows).toEqual([
        ['a', 'b', 'c'],
        ['x;y', 'he said "hi"', 'l1\nl2'],
      ]);
    });

    it('detecta vírgula e tab como separador e ignora linhas vazias', () => {
      expect(parseCsv('a,b\n\n1,2\n')).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
      expect(parseCsv('a\tb\n1\t2')).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
    });

    it('remove o BOM do início', () => {
      expect(parseCsv('﻿a;b\n1;2')[0]).toEqual(['a', 'b']);
    });
  });

  describe('txsToCsv', () => {
    it('exporta com BOM, cabeçalho, nomes e ignora transferências', () => {
      const csv = txsToCsv(
        [
          tx({
            id: 'b',
            date: '2026-03-12',
            kind: 'in',
            amountCents: 500000,
            desc: 'Salário',
          }),
          tx({
            id: 'a',
            tagIds: ['t1', 't2'],
            personId: 'p1',
            installment: { n: 2, total: 10, groupId: 'g' },
          }),
          tx({ id: 'tr', kind: 'transfer' }),
        ],
        cfg,
      );
      expect(csv.startsWith('﻿Data;Descrição;Valor')).toBe(true);
      const lines = csv.trimEnd().split('\r\n');
      expect(lines.length).toBe(3);
      expect(lines[1]).toBe(
        '2026-03-10;Compra;12,34;Saída;Mercado;Nubank;Esposa;casa, fixo;2/10;a',
      );
      expect(lines[2]).toContain('5000,00;Entrada');
    });

    it('protege descrição que começa com = e escapa aspas', () => {
      const csv = txsToCsv([tx({ desc: '=1+1 "x"' })], cfg);
      expect(csv).toContain('"\'=1+1 ""x"""');
    });
  });

  describe('csvToRows', () => {
    it('importa o que foi exportado (ida e volta)', () => {
      const csv = txsToCsv(
        [tx({ desc: '=perigo', tagIds: ['t1', 't2'], personId: 'p1' })],
        cfg,
      );
      const { rows, skipped } = csvToRows(csv);
      expect(skipped).toBe(0);
      expect(rows).toEqual([
        {
          id: 'x1',
          date: '2026-03-10',
          desc: '=perigo',
          amountCents: 1234,
          kind: 'out',
          category: 'Mercado',
          account: 'Nubank',
          person: 'Esposa',
          tags: ['casa', 'fixo'],
        },
      ]);
    });

    it('aceita data DD/MM/AAAA, Receita como entrada e pula linhas inválidas', () => {
      const { rows, skipped } = csvToRows(
        'Data;Descrição;Valor;Tipo\n05/01/26;Pix;100,00;Receita\nxx;Ruim;1,00;Saída\n06/01/2026;Zero;0,00;Saída',
      );
      expect(rows.length).toBe(1);
      expect(rows[0]).toEqual(
        jasmine.objectContaining({ date: '2026-01-05', kind: 'in', amountCents: 10000 }),
      );
      expect(skipped).toBe(2);
    });

    it('pula datas que não existem', () => {
      const { rows, skipped } = csvToRows(
        'Data;Descrição;Valor;Tipo\n31/02/2026;A;1,00;Saída\n2026-02-30;B;1,00;Saída',
      );
      expect(rows).toEqual([]);
      expect(skipped).toBe(2);
    });

    it('devolve vazio para texto vazio', () => {
      expect(csvToRows('')).toEqual({ rows: [], skipped: 0 });
    });
  });
});
