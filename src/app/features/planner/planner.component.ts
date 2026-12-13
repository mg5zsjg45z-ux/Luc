import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { RouterLink } from '@angular/router';
import { MatButton } from '@angular/material/button';
import { DateService } from '../../core/date/date.service';
import { PlannerActions } from './store/planner.actions';
import { selectTaskFeatureState } from '../tasks/store/task.selectors';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { T } from '../../t.const';
import { CdkDropListGroup } from '@angular/cdk/drag-drop';
import { PlannerPlanViewComponent } from './planner-plan-view/planner-plan-view.component';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { PlannerCalendarNavComponent } from './planner-calendar-nav/planner-calendar-nav.component';
import { PlannerService } from './planner.service';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { selectPlannerDayMap } from './store/planner.selectors';
import { GlobalTrackingIntervalService } from '../../core/global-tracking-interval/global-tracking-interval.service';
import { combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';

@Component({
  selector: 'planner',
  templateUrl: './planner.component.html',
  styleUrl: './planner.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButton,
    CdkDropListGroup,
    PlannerPlanViewComponent,
    CdkScrollable,
    PlannerCalendarNavComponent,
  ],
})
export class PlannerComponent {
  private _store = inject(Store);
  private _dateService = inject(DateService);
  private _plannerService = inject(PlannerService);
  private _globalTrackingIntervalService = inject(GlobalTrackingIntervalService);
  layoutService = inject(LayoutService);

  readonly T = T;

  private _days = toSignal(this._plannerService.days$, { initialValue: [] });
  private _plannerDayMap = toSignal(this._store.select(selectPlannerDayMap), {
    initialValue: {},
  });
  private _prevDaysWithTasks: ReadonlySet<string> = new Set();
  daysWithTasks = computed<ReadonlySet<string>>(() => {
    const days = this._days();
    const plannerDayMap = this._plannerDayMap();
    const dayDates = new Set<string>();
    for (const [dayDate, tasks] of Object.entries(plannerDayMap)) {
      if (tasks.length > 0) dayDates.add(dayDate);
    }
    for (const day of days) {
      if (day.tasks.length > 0) {
        dayDates.add(day.dayDate);
      }
    }
    let unchanged = dayDates.size === this._prevDaysWithTasks.size;
    if (unchanged) {
      for (const day of dayDates) {
        if (!this._prevDaysWithTasks.has(day)) {
          unchanged = false;
          break;
        }
      }
    }
    if (unchanged) return this._prevDaysWithTasks;

    this._prevDaysWithTasks = new Set([...dayDates].sort());
    return this._prevDaysWithTasks;
  });

  constructor() {
    // Keyed on the ids array (its ref survives entity-only updates such as the
    // per-second time-tracking tick) plus the logical day, the two inputs the
    // cleanup reducer actually depends on.
    combineLatest([
      this._store.select(selectTaskFeatureState).pipe(
        map((taskState) => taskState.ids as string[]),
        distinctUntilChanged(),
      ),
      this._globalTrackingIntervalService.todayDateStr$,
    ])
      .pipe(takeUntilDestroyed())
      .subscribe(([allTaskIds]) => {
        this._store.dispatch(
          PlannerActions.cleanupOldAndUndefinedPlannerTasks({
            today: this._dateService.todayStr(),
            allTaskIds,
          }),
        );
      });
  }
}
