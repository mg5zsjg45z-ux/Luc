/* eslint-disable @typescript-eslint/naming-convention -- datas como chaves */
import { toDeletedSimpleCounterSnapshot } from './to-deleted-simple-counter-snapshot.util';
import { SimpleCounter } from './simple-counter.model';

const counter = (p: Partial<SimpleCounter> = {}): SimpleCounter =>
  ({
    id: 'c1',
    title: 'Água',
    isOn: true,
    countOnDay: { '2026-03-01': 5000, '2026-03-02': 3000 },
    ...p,
  }) as SimpleCounter;

describe('toDeletedSimpleCounterSnapshot', () => {
  it('desliga o cronômetro e mantém o resto do contador', () => {
    const res = toDeletedSimpleCounterSnapshot(counter(), []);
    expect(res.isOn).toBe(false);
    expect(res.title).toBe('Água');
    expect(res.countOnDay).toEqual({ '2026-03-01': 5000, '2026-03-02': 3000 });
  });

  it('tira o tempo ainda não sincronizado do contador certo', () => {
    const res = toDeletedSimpleCounterSnapshot(counter(), [
      { id: 'c1', date: '2026-03-01', duration: 2000 },
      { id: 'outro', date: '2026-03-02', duration: 1000 },
    ]);
    expect(res.countOnDay).toEqual({ '2026-03-01': 3000, '2026-03-02': 3000 });
  });

  it('remove o dia quando o tempo pendente cobre todo o valor', () => {
    const res = toDeletedSimpleCounterSnapshot(counter(), [
      { id: 'c1', date: '2026-03-02', duration: 9999 },
    ]);
    expect(res.countOnDay).toEqual({ '2026-03-01': 5000 });
  });

  it('ignora duração inválida e não altera o contador original', () => {
    const original = counter();
    const res = toDeletedSimpleCounterSnapshot(original, [
      { id: 'c1', date: '2026-03-01', duration: NaN },
      { id: 'c1', date: '2026-03-01', duration: -5 },
      { id: 'c1', date: '2026-03-01', duration: 0 },
    ]);
    expect(res.countOnDay).toEqual({ '2026-03-01': 5000, '2026-03-02': 3000 });
    expect(original.isOn).toBe(true);
    expect(original.countOnDay['2026-03-01']).toBe(5000);
  });
});
