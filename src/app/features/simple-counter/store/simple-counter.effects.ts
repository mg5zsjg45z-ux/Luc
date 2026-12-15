import { inject, Injectable } from '@angular/core';

import { Observable, timer } from 'rxjs';
import { switchMap, tap, withLatestFrom } from 'rxjs/operators';

import { createEffect, ofType } from '@ngrx/effects';
import { LOCAL_ACTIONS } from '../../../util/local-actions.token';
import { select, Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';

import { ConfettiService } from '../../../core/confetti/confetti.service';
import { DateService } from '../../../core/date/date.service';
import { SnackService } from '../../../core/snack/snack.service';
import { T } from '../../../t.const';
import { getSimpleCounterStreakDuration } from '../get-simple-counter-streak-duration';
import {
  tickSimpleCounterLocal,
  updateAllSimpleCounters,
} from './simple-counter.actions';
import {
  selectEnabledSimpleCounters,
  selectSimpleCounterById,
} from './simple-counter.reducer';
import {
  habitStreak,
  isHabitMilestone,
  isPlannedDay,
} from '../../stats/stats-habits.util';

@Injectable()
export class SimpleCounterEffects {
  private _actions$ = inject(LOCAL_ACTIONS);
  private _store$ = inject<Store<any>>(Store);
  private _snackService = inject(SnackService);
  private _translateService = inject(TranslateService);
  private readonly _confettiService = inject(ConfettiService);
  private readonly _dateService = inject(DateService);

  successFullCountersMap: { [key: string]: boolean } = {};

  // Note: StopWatch tick handling moved to SimpleCounterService for batched sync

  updateCfgSuccessSnack$: Observable<unknown> = createEffect(
    () =>
      this._actions$.pipe(
        ofType(updateAllSimpleCounters),
        tap(() =>
          this._snackService.open({
            type: 'SUCCESS',
            msg: T.F.CONFIG.S.UPDATE_SECTION,
            translateParams: { sectionKey: 'Simple Counters' },
          }),
        ),
      ),
    { dispatch: false },
  );

  streakSuccessSnack$: Observable<unknown> = createEffect(
    () =>
      this._actions$.pipe(
        ofType(tickSimpleCounterLocal),
        switchMap((a) =>
          this._store$.pipe(select(selectSimpleCounterById, { id: a.id })),
        ),
        tap((sc) => {
          if (
            sc &&
            !this.successFullCountersMap[sc.id] &&
            sc.isTrackStreaks &&
            sc.streakDirection !== 'avoid'
          ) {
            const todayCount = sc.countOnDay?.[this._dateService.todayStr()] ?? 0;
            if (todayCount >= (sc.streakMinValue || 0)) {
              const streakDuration =
                sc.streakMode === 'weekly-frequency'
                  ? getSimpleCounterStreakDuration(
                      sc,
                      this._dateService.getStartOfNextDayDiffMs(),
                    )
                  : habitStreak(sc, this._dateService.todayStr()).current;
              const isMilestone = isHabitMilestone(streakDuration);
              const msg = `<strong>${sc.title}</strong> <br />${this._translateService.instant(T.F.SIMPLE_COUNTER.S.GOAL_REACHED_1)}<br /> ${this._translateService.instant(T.F.SIMPLE_COUNTER.S.GOAL_REACHED_2)} <strong>${streakDuration}🔥</strong>${isMilestone ? `<br />🎉 ${this._translateService.instant(T.F.SIMPLE_COUNTER.S.MILESTONE, { n: streakDuration })}` : ''}`;

              const DURATION = isMilestone ? 9000 : 4000;
              this._snackService.open({
                type: 'SUCCESS',
                ico: sc.icon || undefined,
                // ico: 'celebration',
                // ico: '🎉',
                config: {
                  duration: DURATION,
                  horizontalPosition: 'center',
                  verticalPosition: 'top',
                },
                msg,
              });
              this.successFullCountersMap[sc.id] = true;

              this._celebrate(isMilestone);
            }
            // else if (
            //   sc.type !== SimpleCounterType.StopWatch &&
            //   sc.countOnDay[getWorklogStr()] > 0
            // ) {
            //   confetti({
            //     particleCount: 40,
            //     startVelocity: 10,
            //     spread: 200,
            //     angle: -180,
            //     ticks: 50,
            //     decay: 0.99,
            //     origin: { y: 0, x: 0.9 },
            //   });
            // }
          }
        }),
      ),
    { dispatch: false },
  );

  /** Aviso à noite (a partir das 21h, 1x por dia): hábitos com sequência de 3+ dias ainda pendentes. */
  eveningStreakRiskSnack$: Observable<unknown> = createEffect(
    () =>
      timer(60_000, 15 * 60_000).pipe(
        withLatestFrom(this._store$.pipe(select(selectEnabledSimpleCounters))),
        tap(([, counters]) => {
          const now = new Date(Date.now() - this._dateService.getStartOfNextDayDiffMs());
          const todayStr = this._dateService.todayStr();
          if (now.getHours() < 21 || this._riskAlertDay === todayStr) return;
          const atRisk = counters.filter(
            (c) =>
              c.isTrackStreaks &&
              c.streakMode !== 'weekly-frequency' &&
              isPlannedDay(c, todayStr) &&
              (c.countOnDay?.[todayStr] ?? 0) < (c.streakMinValue || 1) &&
              habitStreak(c, todayStr).current >= 3,
          );
          this._riskAlertDay = todayStr;
          if (!atRisk.length) return;
          this._snackService.open({
            type: 'CUSTOM',
            ico: 'local_fire_department',
            config: { duration: 15000 },
            msg: T.F.SIMPLE_COUNTER.S.STREAK_RISK,
            translateParams: { titles: atRisk.map((c) => c.title).join(', ') },
          });
        }),
      ),
    { dispatch: false },
  );

  private _riskAlertDay = '';

  private _celebrate(isBig: boolean = false): void {
    this._confettiService.createConfetti({
      particleCount: isBig ? 350 : 100,
      spread: isBig ? 120 : 70,
      origin: { y: 0.6 },
    });
  }
}
