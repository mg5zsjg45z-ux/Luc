import { buildTimeline, greetingKey, nowPercent, pickNowTask } from './today-panel.util';

const at = (h: number, m = 0): number => new Date(2026, 11, 3, h, m).getTime();

describe('today-panel.util', () => {
  it('posiciona blocos entre 06h e 24h', () => {
    const [a] = buildTimeline([
      { id: 'a', title: 'A', dueWithTime: at(6), timeEstimate: 3600000 },
    ]);
    expect(a.left).toBe(0);
    expect(Math.round(a.width)).toBe(Math.round((1 / 18) * 100));
  });

  it('ignora tarefas sem horário e ordena por início', () => {
    const r = buildTimeline([
      { id: 'b', title: 'B', dueWithTime: at(22), timeEstimate: 0 },
      { id: 'x', title: 'X', timeEstimate: 0 },
      { id: 'a', title: 'A', dueWithTime: at(7), timeEstimate: 0 },
    ]);
    expect(r.map((i) => i.id)).toEqual(['a', 'b']);
  });

  it('marcador de agora só aparece dentro do intervalo', () => {
    expect(nowPercent(at(3))).toBeNull();
    expect(nowPercent(at(15))).toBe(50);
  });

  it('escolhe a tarefa em andamento primeiro, depois a próxima com horário', () => {
    const tasks = [
      { id: 'a', isDone: false, dueWithTime: at(6) },
      { id: 'b', isDone: false, dueWithTime: at(22) },
      { id: 'c', isDone: true, dueWithTime: at(23) },
    ];
    expect(pickNowTask(tasks, 'b', at(10))?.id).toBe('b');
    expect(pickNowTask(tasks, null, at(10))?.id).toBe('b');
    expect(pickNowTask(tasks, null, at(6, 10))?.id).toBe('a');
    expect(pickNowTask([], null, at(6))).toBeNull();
  });

  it('saudação por hora', () => {
    expect(greetingKey(5)).toBe('MORNING');
    expect(greetingKey(13)).toBe('AFTERNOON');
    expect(greetingKey(21)).toBe('EVENING');
  });
});
