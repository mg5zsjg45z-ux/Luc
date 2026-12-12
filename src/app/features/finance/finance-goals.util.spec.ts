import { goalMove, goalSaved, goalView, validGoals } from './finance-goals.util';
import { FinanceGoal } from './finance.model';

const goal = (o: Partial<FinanceGoal> = {}): FinanceGoal => ({
  id: 'g',
  name: 'Reserva',
  targetCents: 120000,
  moves: [],
  ...o,
});

describe('finance-goals.util', () => {
  it('ignora metas inválidas', () => {
    const bad = [
      goal({ targetCents: 0 }),
      null,
      goal({ id: 1 as unknown as string }),
      goal(),
    ];
    expect(validGoals(bad as FinanceGoal[]).length).toBe(1);
    expect(validGoals('x' as unknown as FinanceGoal[])).toEqual([]);
  });

  it('soma depósitos e retiradas, sem ficar negativo', () => {
    let g = goalMove(goal(), '2026-12-01', 50000);
    g = goalMove(g, '2026-12-02', -80000);
    expect(goalSaved(g)).toBe(0);
    expect(g.moves[1].amountCents).toBe(-50000);
    expect(goalMove(g, '2026-12-03', -100)).toBe(g);
  });

  it('calcula quanto guardar por mês até o prazo (contando o mês atual)', () => {
    const v = goalView(goal({ deadline: '2027-05' }), '2026-12-04');
    expect(v.monthsLeft).toBe(6);
    expect(v.perMonthCents).toBe(20000);
    expect(v.status).toBe('behind');
  });

  it('ritmo recente define previsão e status em dia', () => {
    const g = goal({
      deadline: '2027-12',
      moves: [
        { date: '2026-10-05', amountCents: 30000 },
        { date: '2026-12-01', amountCents: 30000 },
      ],
    });
    const v = goalView(g, '2026-12-04');
    expect(v.recentPerMonthCents).toBe(20000);
    expect(v.etaMonth).toBe('2027-02');
    expect(v.status).toBe('ok');
    expect(v.pct).toBe(50);
  });

  it('atingida, concluída, atrasada e sem prazo', () => {
    const full = goal({ moves: [{ date: '2026-12-01', amountCents: 130000 }] });
    expect(goalView(full, '2026-12-04').status).toBe('reached');
    expect(goalView(full, '2026-12-04').pct).toBe(100);
    expect(goalView({ ...full, doneOn: '2026-12-04' }, '2026-12-04').status).toBe('done');
    expect(goalView(goal({ deadline: '2026-11' }), '2026-12-04').status).toBe('late');
    expect(goalView(goal(), '2026-12-04').status).toBe('no-deadline');
  });
});

describe('goalView com conta ligada', () => {
  it('usa o saldo da conta no lugar dos depósitos', () => {
    const g: FinanceGoal = {
      id: 'g',
      name: 'Viagem',
      targetCents: 100000,
      moves: [{ date: '2026-12-01', amountCents: 5000 }],
      accountId: 'poup',
    };
    expect(goalView(g, '2026-12-10', 40000).savedCents).toBe(40000);
    expect(goalView(g, '2026-12-10', 40000).pct).toBe(40);
    expect(goalView(g, '2026-12-10', -500).savedCents).toBe(0);
    expect(goalView(g, '2026-12-10').savedCents).toBe(5000);
  });
});
