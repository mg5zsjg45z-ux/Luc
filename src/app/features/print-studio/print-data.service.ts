import { inject, Injectable, Injector, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { combineLatest, filter, firstValueFrom, Observable, timeout } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { HiddenCalendarProvidersService } from '../calendar-integration/hidden-calendar-providers.service';
import { PlannerService } from '../planner/planner.service';
import { selectPlannerState } from '../planner/store/planner.selectors';
import { TaskArchiveService } from '../archive/task-archive.service';
import { Task } from '../tasks/task.model';
import { selectAllTasksInActiveProjects, selectUndoneOverdue, selectUndoneOverdueDeadlineTasks } from '../tasks/store/task.selectors';
import { selectEnabledSimpleCounters } from '../simple-counter/store/simple-counter.reducer';
import { SimpleCounterType } from '../simple-counter/simple-counter.model';
import { NutritionService } from '../nutrition/nutrition.service';
import { NutritionMealType } from '../nutrition/nutrition.model';
import { FinanceService } from '../finance/finance.service';
import { FinanceLockService } from '../finance/finance-lock.service';
import { createFinanceScheduleDues } from '../finance/finance-schedule-dues.util';
import { formatBRL } from '../finance/finance-calc.util';
import { selectUnarchivedProjects } from '../project/store/project.selectors';
import { normalizePrintDays, PrintDay, PrintEntry, PrintOptions, PrintSupplement, priorityNumber } from './print-document';

export interface PrintSnapshot {
  days: PrintDay[];
  supplement: PrintSupplement;
}

const mealNames: Record<NutritionMealType, string> = {
  breakfast: 'Café da manhã', lunch: 'Almoço', snack: 'Lanche', dinner: 'Jantar', supper: 'Ceia',
};

const taskEntry = (task: Task): PrintEntry => ({
  id: 'task:' + task.id,
  title: task.title,
  kind: 'task',
  checked: task.isDone,
  projectId: task.projectId,
  priority: priorityNumber(task.priority),
});

@Injectable({ providedIn: 'root' })
export class PrintDataService {
  private readonly _store = inject(Store);
  private readonly _injector = inject(Injector);
  private readonly _date = inject(DateService);
  private readonly _planner = inject(PlannerService);
  private readonly _hidden = inject(HiddenCalendarProvidersService);
  private readonly _financeLock = inject(FinanceLockService);
  readonly projects = this._store.selectSignal(selectUnarchivedProjects);
  readonly financeProtected = this._financeLock.hasPin;
  private _nutritionLoaded$?: Observable<boolean>;
  private _financeLoaded$?: Observable<boolean>;

  async snapshot(dates: string[], options: PrintOptions): Promise<PrintSnapshot> {
    const days = dates.map((date): PrintDay => ({ date, entries: [] }));
    const supplement: PrintSupplement = {};
    if (options.mode === 'blank' || options.template === 'notes') return { days, supplement };

    if (options.template === 'habits') {
      const counters = await firstValueFrom(this._store.select(selectEnabledSimpleCounters).pipe(timeout(10000)));
      supplement.habits = counters.map((counter) => {
        const format = (value: number): string => counter.type === SimpleCounterType.StopWatch ?
          Math.round(value / 60000) + ' min' : String(value);
        return {
          title: counter.title,
          target: counter.streakMinValue === undefined ? '' : 'Meta: ' + format(counter.streakMinValue),
          values: dates.map((date) => counter.countOnDay[date] === undefined ? '' : format(counter.countOnDay[date])),
        };
      });
      return { days, supplement };
    }

    if (options.template === 'nutrition') {
      const nutrition = this._injector.get(NutritionService);
      this._nutritionLoaded$ ??= toObservable(nutrition.isPrintDataLoaded, { injector: this._injector });
      await firstValueFrom(this._nutritionLoaded$.pipe(filter(Boolean), timeout(10000)));
      const log = nutrition.getDay(dates[0]);
      const totals = nutrition.totalsFor(dates[0]);
      supplement.nutrition = (Object.keys(mealNames) as NutritionMealType[]).map((meal) => ({
        label: mealNames[meal],
        rows: (log?.meals?.[meal] ?? []).map((entry) => entry.name + ' — ' + entry.grams + ' g · ' + Math.round(entry.kcal) + ' kcal'),
      }));
      supplement.nutrition.push({
        label: 'Água e totais',
        rows: log ? [
          'Água: ' + (log.waterMl ?? 0) + ' ml',
          'Energia: ' + Math.round(totals.kcal) + ' kcal',
          'Proteínas: ' + Math.round(totals.protein) + ' g · Carboidratos: ' + Math.round(totals.carbs) + ' g · Gorduras: ' + Math.round(totals.fat) + ' g',
        ] : [],
      });
      return { days, supplement };
    }

    if (options.template === 'finance') {
      // Finance's PIN is tab-scoped; never bypass it from this feature.
      if (this._financeLock.hasPin()) throw new Error('finance-protected');
      const finance = this._injector.get(FinanceService);
      this._financeLoaded$ ??= toObservable(finance.isLoaded, { injector: this._injector });
      await firstValueFrom(this._financeLoaded$.pipe(filter(Boolean), timeout(10000)));
      if (this._financeLock.hasPin()) throw new Error('finance-protected');
      const byDate = new Map(days.map((day) => [day.date, day]));
      const transactions = finance.txsOf(dates[0].slice(0, 7));
      let income = 0;
      let expense = 0;
      for (const tx of transactions) {
        if (!tx.isAdjustment && tx.kind === 'in') income += tx.amountCents;
        if (!tx.isAdjustment && tx.kind === 'out') expense += tx.amountCents;
        byDate.get(tx.date)?.entries.push({
          id: 'finance:' + tx.id, title: tx.desc, kind: 'finance',
          detail: (tx.isAdjustment ? 'Ajuste' : tx.kind === 'in' ? 'Receita' : tx.kind === 'out' ? 'Despesa' : 'Transferência') +
            ' · ' + formatBRL(tx.amountCents),
        });
      }
      const dues = createFinanceScheduleDues(signal(dates), finance, this._financeLock)();
      for (const due of dues) {
        byDate.get(due.date)?.entries.push({
          id: due.key, title: due.label, kind: 'finance', deadline: true,
          detail: 'Pendente · ' + formatBRL(due.amountCents),
        });
      }
      supplement.finance = ['Receitas: ' + formatBRL(income), 'Despesas: ' + formatBRL(expense), 'Saldo: ' + formatBRL(income - expense)];
      return { days, supplement };
    }

    const [planner, active, plannerState, overdue, overdueDeadlines] = await firstValueFrom(combineLatest([
      this._planner.getDays$(dates),
      this._store.select(selectAllTasksInActiveProjects),
      this._store.select(selectPlannerState),
      this._store.select(selectUndoneOverdue),
      this._store.select(selectUndoneOverdueDeadlineTasks),
    ]).pipe(timeout(10000)));
    const normalized = normalizePrintDays(dates, planner, options, this._hidden.hiddenProviderIds());
    const byDate = new Map(normalized.map((day) => [day.date, day]));
    const taskMap = new Map(active.map((task) => [task.id, task]));
    const overdueIds = new Set([...overdue, ...overdueDeadlines].map((task) => task.id));
    const today = byDate.get(this._date.todayStr());
    if (today && options.includeOverdue === false) {
      today.entries = today.entries.filter((entry) => entry.kind !== 'task' || !overdueIds.has(entry.id.slice(5)));
    }
    const printed = new Set(normalized.flatMap((day) => day.entries.map((entry) => entry.id)));
    const independentlyPlanned = new Set(Object.values(plannerState.days).flat());
    const matchesProject = (task: Task): boolean => (!options.projectId || task.projectId === options.projectId) && (options.includeSubtasks !== false || !task.parentId);

    if (options.includeOverdue !== false) {
      if (today) {
        for (const entry of today.entries) {
          if (entry.kind === 'task' && overdueIds.has(entry.id.slice(5))) entry.overdue = true;
        }
        for (const task of [...overdue, ...overdueDeadlines]) {
          const entry = taskEntry(task);
          if (!taskMap.has(task.id) || !matchesProject(task) || printed.has(entry.id)) continue;
          today.entries.push({ ...entry, overdue: true });
          printed.add(entry.id);
        }
      }
    }

    // Archive reads are opt-in through "include completed"; active entities win.
    if (options.includeCompleted) {
      const archive = await this._injector.get(TaskArchiveService).load();
      const archived = archive.ids.map((id) => archive.entities[id]).filter((task): task is Task => !!task);
      for (const task of [...active, ...archived]) {
        if (!task.isDone || !task.doneOn || !matchesProject(task)) continue;
        const day = byDate.get(this._date.logicalDayStr(task.doneOn));
        const entry = taskEntry(task);
        if (!day || printed.has(entry.id) || (taskMap.has(task.id) && taskMap.get(task.id) !== task)) continue;
        day.entries.push(entry);
        printed.add(entry.id);
      }
    }

    if (options.includeSubtasks !== false) {
      for (const day of normalized) {
        for (const entry of day.entries) {
          if (entry.kind !== 'task') continue;
          const task = taskMap.get(entry.id.slice(5));
          entry.subtasks = (task?.subTaskIds ?? []).map((id) => taskMap.get(id))
            .filter((child): child is Task => !!child && !printed.has('task:' + child.id) &&
              !independentlyPlanned.has(child.id) && !child.dueDay && !child.dueWithTime &&
              (!child.isDone || options.includeCompleted))
            .map((child) => ({ title: child.title, checked: child.isDone }));
        }
      }
    }

    if (options.template === 'projects' || options.template === 'studies') {
      supplement.projectTitle = this.projects().find((project) => project.id === options.projectId)?.title;
      supplement.unscheduled = active.filter((task) =>
        matchesProject(task) && !task.parentId && !task.dueDay && !task.dueWithTime &&
        !independentlyPlanned.has(task.id) && !printed.has('task:' + task.id) &&
        (!task.isDone || options.includeCompleted),
      ).map(taskEntry);
    }
    return { days: normalized, supplement };
  }
}
