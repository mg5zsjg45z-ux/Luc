import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { TaskArchiveService } from '../archive/task-archive.service';
import { HiddenCalendarProvidersService } from '../calendar-integration/hidden-calendar-providers.service';
import { FinanceLockService } from '../finance/finance-lock.service';
import { PlannerDay } from '../planner/planner.model';
import { PlannerService } from '../planner/planner.service';
import { selectPlannerState } from '../planner/store/planner.selectors';
import { SimpleCounterType } from '../simple-counter/simple-counter.model';
import { selectEnabledSimpleCounters } from '../simple-counter/store/simple-counter.reducer';
import { Task } from '../tasks/task.model';
import { selectAllTasksInActiveProjects, selectUndoneOverdue, selectUndoneOverdueDeadlineTasks } from '../tasks/store/task.selectors';
import { PrintDataService } from './print-data.service';
import { defaultPrintOptions } from './print-presets';

describe('PrintDataService', () => {
  const date = '2028-02-14';
  const parent = { id: 'p', title: 'Parent', projectId: 'study', subTaskIds: ['child'], isDone: false } as Task;
  const child = { id: 'child', title: 'Child', projectId: 'study', parentId: 'p', subTaskIds: [], isDone: false } as Task;
  const foreign = { id: 'foreign', title: 'Other project', projectId: 'other', subTaskIds: [], isDone: false } as Task;
  const archived = { id: 'archive', title: 'Completed archive', projectId: 'study', subTaskIds: [], isDone: true, doneOn: 1 } as Task;
  const day: PlannerDay = {
    dayDate: date, timeEstimate: 0, timeLimit: 0, itemsTotal: 2,
    tasks: [parent, foreign], deadlineTasks: [], noStartTimeRepeatProjections: [],
    allDayEvents: [], scheduledIItems: [],
  };
  let service: PrintDataService;
  let planner: jasmine.Spy;
  let dispatch: jasmine.Spy;
  let archive: jasmine.Spy;
  const protectedFinance = signal(false);

  beforeEach(() => {
    protectedFinance.set(false);
    planner = jasmine.createSpy('getDays').and.returnValue(of([day]));
    dispatch = jasmine.createSpy('dispatch');
    archive = jasmine.createSpy('load').and.resolveTo({ ids: ['archive'], entities: { archive: archived } });
    TestBed.configureTestingModule({
      providers: [
        { provide: Store, useValue: {
          selectSignal: () => signal([{ id: 'study', title: 'Studies' }]),
          dispatch,
          select: (selector: unknown) => {
            if (selector === selectAllTasksInActiveProjects) return of([parent, child, foreign]);
            if (selector === selectPlannerState) return of({ days: { [date]: ['p', 'foreign'] } });
            if (selector === selectUndoneOverdue || selector === selectUndoneOverdueDeadlineTasks) return of([]);
            if (selector === selectEnabledSimpleCounters) return of([{
              title: 'Read', type: SimpleCounterType.ClickCounter, streakMinValue: 1, countOnDay: { [date]: 2 },
            }]);
            throw new Error('Unexpected selector');
          },
        } },
        { provide: PlannerService, useValue: { getDays$: planner } },
        { provide: DateService, useValue: { todayStr: () => date, logicalDayStr: () => date } },
        { provide: HiddenCalendarProvidersService, useValue: { hiddenProviderIds: () => [] } },
        { provide: TaskArchiveService, useValue: { load: archive } },
        { provide: FinanceLockService, useValue: { hasPin: protectedFinance } },
      ],
    });
    service = TestBed.inject(PrintDataService);
  });

  it('does not read planner or archive data for blank documents', async () => {
    const result = await service.snapshot([date], { ...defaultPrintOptions('daily', date), mode: 'blank' });
    expect(result.days[0].entries).toEqual([]);
    expect(planner).not.toHaveBeenCalled();
    expect(archive).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('filters by project, attaches unscheduled subtasks and includes completed archive only by opt-in', async () => {
    const result = await service.snapshot([date], {
      ...defaultPrintOptions('studies', date), projectId: 'study', includeCompleted: true,
    });
    expect(result.days[0].entries.map((entry) => entry.title)).toEqual(['Parent', 'Completed archive']);
    expect(result.days[0].entries[0].subtasks).toEqual([{ title: 'Child', checked: false }]);
    expect(result.supplement.projectTitle).toBe('Studies');
    expect(archive).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('uses real habit counters without reading planner data', async () => {
    const result = await service.snapshot([date], defaultPrintOptions('habits', date));
    expect(result.supplement.habits).toEqual([{ title: 'Read', target: 'Meta: 1', values: ['2'] }]);
    expect(planner).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('never reads protected finance data outside the finance tab', async () => {
    protectedFinance.set(true);
    await expectAsync(service.snapshot([date], defaultPrintOptions('finance', date))).toBeRejectedWithError('finance-protected');
    const blank = await service.snapshot([date], { ...defaultPrintOptions('finance', date), mode: 'blank' });
    expect(blank.days[0].entries).toEqual([]);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
