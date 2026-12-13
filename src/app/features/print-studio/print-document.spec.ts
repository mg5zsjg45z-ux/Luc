import { PlannerDay, ScheduleItemType } from '../planner/planner.model';
import { TaskCopy } from '../tasks/task.model';
import { getPrintDates, normalizePrintDays, PrintOptions, renderPrintDocument } from './print-document';

describe('Print Studio document', () => {
  const options: PrintOptions = {
    template: 'daily', date: '2026-12-13', mode: 'hybrid', paper: 'A4',
    orientation: 'portrait', style: 'minimal', includeCompleted: false,
    includeCalendar: true, firstDayOfWeek: 1,
  };
  const task = { id: 't', title: '<img src=x onerror=alert(1)>', isDone: false, priority: 'high' } as TaskCopy;
  const day: PlannerDay = {
    dayDate: options.date, timeEstimate: 0, timeLimit: 0, itemsTotal: 1,
    tasks: [task], deadlineTasks: [task], noStartTimeRepeatProjections: [],
    allDayEvents: [], scheduledIItems: [{
      id: task.id, type: ScheduleItemType.Task, start: 1760000000000,
      end: 1760000000000, task,
    }],
  };

  it('uses the configured week start across month boundaries', () => {
    expect(getPrintDates({ ...options, template: 'weekly', date: '2027-01-01' }))
      .toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('handles leap months and invalid dates', () => {
    expect(getPrintDates({ ...options, template: 'monthly', date: '2028-02-13' }).length).toBe(29);
    expect(getPrintDates({ ...options, date: '2026-02-30' })).toEqual([]);
  });

  it('merges scheduled tasks and deadlines without losing time or priority', () => {
    const result = normalizePrintDays([options.date], [day], options, []);
    expect(result[0].entries.length).toBe(1);
    expect(result[0].entries[0].deadline).toBe(true);
    expect(result[0].entries[0].priority).toBe(3);
    expect(result[0].entries[0].time).toBeTruthy();
    expect(task.title).toContain('<img');
  });

  it('escapes task content and omits data in blank mode', () => {
    const result = normalizePrintDays([options.date], [day], options, []);
    const html = renderPrintDocument(result, options);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(normalizePrintDays([options.date], [day], { ...options, mode: 'blank' }, [])[0].entries).toEqual([]);
  });

  it('keeps all monthly entries in the detail appendix', () => {
    const result = normalizePrintDays([options.date], [day], options, []);
    const html = renderPrintDocument(result, { ...options, template: 'monthly' });
    expect(html).toContain('month-grid');
    expect(html).toContain('Atividades do mês');
    expect(html).toContain('&lt;img');
    expect(html).toContain('1 atividades');
  });

  it('renders a weekly overview and keeps the detailed task list', () => {
    const result = normalizePrintDays([options.date], [day], options, []);
    const html = renderPrintDocument(result, { ...options, template: 'weekly', marginMm: 16 });
    expect(html).toContain('week-grid');
    expect(html).toContain('Atividades da semana');
    expect(html).toContain('margin:16mm');
    expect(html).toContain('&lt;img');
  });

  it('supports annual leap years and bounded notebook ranges', () => {
    expect(getPrintDates({ ...options, template: 'annual', date: '2028-04-13' }).length).toBe(366);
    expect(getPrintDates({ ...options, template: 'notebook', notebookDays: 90 }).length).toBe(90);
  });

  it('escapes specialized data and renders all notebook pages', () => {
    const days = getPrintDates({ ...options, template: 'notebook', notebookDays: 7 })
      .map((date) => ({ date, entries: [] }));
    const notebook = renderPrintDocument(days, { ...options, template: 'notebook', notebookLayout: 'daily', binding: true });
    expect(notebook).toContain('CADERNO LUC');
    expect(notebook).toContain('@page:left');
    expect((notebook.match(/Compromissos e horários/g) ?? []).length).toBe(7);
    const habits = renderPrintDocument(days, { ...options, template: 'habits' }, {
      habits: [{ title: '<img>', target: '1', values: ['1'] }],
    });
    expect(habits).toContain('&lt;img&gt;');
    expect(habits).not.toContain('<img>');
  });

  it('omits hidden provider events and completed tasks by default', () => {
    const hiddenDay: PlannerDay = {
      ...day, tasks: [{ ...task, isDone: true }], deadlineTasks: [],
      scheduledIItems: [], allDayEvents: [{
        id: 'hidden', calProviderId: 'private', title: 'Private event',
        start: 0, duration: 86400000, isAllDay: true, issueProviderKey: 'ICAL',
      }],
    };
    expect(normalizePrintDays([options.date], [hiddenDay], options, ['private'])[0].entries).toEqual([]);
  });
});
