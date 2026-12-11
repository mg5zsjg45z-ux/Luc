import { Task } from '../tasks/task.model';
import { buildCalendarIcs, escapeIcsText } from './calendar-feed.util';

describe('buildCalendarIcs', () => {
  const base = { id: 'a1', title: 'Estudar, cap 1', isDone: false, timeEstimate: 0 };

  it('cria evento com hora e escapa texto', () => {
    const ics = buildCalendarIcs(
      [{ ...base, dueWithTime: Date.UTC(2026, 11, 4, 22, 0) } as unknown as Task],
      0,
    );
    expect(ics).toContain('DTSTART:20261204T220000Z');
    expect(ics).toContain('DTEND:20261204T223000Z');
    expect(ics).toContain('SUMMARY:Estudar\\, cap 1');
  });

  it('cria evento de dia inteiro e ignora feitas e sem data', () => {
    const ics = buildCalendarIcs(
      [
        { ...base, dueDay: '2026-12-31' } as unknown as Task,
        { ...base, id: 'b', isDone: true, dueDay: '2026-12-31' } as unknown as Task,
        { ...base, id: 'c' } as unknown as Task,
      ],
      0,
    );
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(1);
  });

  it('escapeIcsText', () => {
    expect(escapeIcsText('a;b\nc')).toBe('a\\;b\\nc');
  });

  it('quebra linhas longas por bytes, sem passar de 75 nem cortar acentos', () => {
    const title =
      'Revisão de anatomia: coração, pulmões e circulação — ' + 'ç'.repeat(60);
    const ics = buildCalendarIcs(
      [
        {
          ...base,
          title,
          dueDay: '2026-12-31',
          dueWithTime: undefined,
        } as unknown as Task,
      ],
      0,
    );
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain(`SUMMARY:${escapeIcsText(title)}`);
  });
});
