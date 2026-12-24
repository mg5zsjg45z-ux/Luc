import { DEFAULT_FINANCE_CFG, FinanceAccount } from './finance.model';
import { parseSmartInput, SmartCtx, SmartParse } from './finance-quick.util';

const accounts: FinanceAccount[] = [
  { id: 'pix', name: 'Pix / conta', type: 'pix' },
  { id: 'nu', name: 'Nubank', type: 'card', closingDay: 5, dueDay: 12 },
];
const ctx: SmartCtx = {
  today: '2026-03-15',
  accounts,
  categories: DEFAULT_FINANCE_CFG.categories,
  learned: {},
};
const p = (s: string): SmartParse | null => parseSmartInput(s, ctx);

describe('lançamento rápido inteligente', () => {
  it('85,90 mercado ontem', () => {
    const r = p('85,90 mercado ontem');
    expect(r).toEqual(
      jasmine.objectContaining({
        amountCents: 8590,
        date: '2026-03-14',
        categoryId: 'mercado',
        kind: 'out',
      }),
    );
    expect(r?.problems).toEqual([]);
  });
  it('ontem na virada do mês e ano bissexto', () => {
    expect(parseSmartInput('10 pao ontem', { ...ctx, today: '2024-03-01' })?.date).toBe(
      '2024-02-29',
    );
  });
  it('120 gasolina cartão Nubank', () => {
    expect(p('120 gasolina cartão Nubank')).toEqual(
      jasmine.objectContaining({
        accountId: 'nu',
        categoryId: 'transporte',
        desc: 'gasolina',
      }),
    );
  });
  it('3500 salário dia 5 é entrada', () => {
    expect(p('3500 salário dia 5')).toEqual(
      jasmine.objectContaining({
        kind: 'in',
        date: '2026-03-05',
        categoryId: 'renda',
      }),
    );
  });
  it('240 farmácia 3x', () => {
    expect(p('240 farmácia 3x')).toEqual(
      jasmine.objectContaining({ installments: 3, categoryId: 'saude' }),
    );
  });
  it('90 internet todo dia 10 vira conta fixa', () => {
    expect(p('90 internet todo dia 10')).toEqual(
      jasmine.objectContaining({
        recurringDay: 10,
        categoryId: 'casa',
      }),
    );
  });
  it('150 academia mensal', () => {
    expect(p('150 academia mensal')?.recurringDay).toBe(15);
  });
  it('200 livro #estudos', () => {
    expect(p('200 livro #estudos')).toEqual(
      jasmine.objectContaining({
        tagNames: ['estudos'],
        categoryId: 'estudo',
      }),
    );
  });
  it('nunca interpreta valor ambíguo em silêncio', () => {
    expect(p('2 litros leite 5')?.problems.length).toBeGreaterThan(0);
    expect(p('10 mercado dia 45')?.problems.length).toBeGreaterThan(0);
    expect(p('50 gasolina cartão Xyz')?.problems.length).toBeGreaterThan(0);
    expect(p('só texto')).toBeNull();
  });

  it('"pagamento" de uma conta é saída; sozinho ou salário é entrada', () => {
    expect(p('200 pagamento aluguel')?.kind).toBe('out');
    expect(p('200 pagamento fatura')?.kind).toBe('out');
    expect(p('200 pagamento')?.kind).toBe('in');
    expect(p('3500 pagamento salário')?.kind).toBe('in');
  });
});
