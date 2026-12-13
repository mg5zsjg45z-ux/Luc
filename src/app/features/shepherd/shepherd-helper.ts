import { Observable, Subject } from 'rxjs';
import { first, takeUntil, tap } from 'rxjs/operators';
import { ShepherdService } from './shepherd.service';
import type Shepherd from 'shepherd.js';
type StepOptionsWhen = Shepherd.Step.StepOptionsWhen;
import { TourId } from './shepherd-steps.const';
import { Log } from '../../core/log';

export const nextOnObs = (
  obs: Observable<unknown>,
  shepherdService: ShepherdService,
  additionalOnShow?: () => void,
  debugTitle?: string,
): StepOptionsWhen => {
  let _onDestroy$: Subject<void>;
  return {
    show: () => {
      if (additionalOnShow) {
        additionalOnShow();
      }
      _onDestroy$ = new Subject<void>();
      obs
        .pipe(
          tap(() => {
            if (debugTitle) {
              Log.log('nextOnObs');
            }
          }),
          first(),
          takeUntil(_onDestroy$),
        )
        .subscribe(() => shepherdService.next());
    },
    hide: () => {
      _onDestroy$.next();
      _onDestroy$.complete();
    },
  };
};

export const twoWayObs = (
  fwd: {
    obs: Observable<unknown>;
    cbAfter?: () => void;
  },
  back: {
    obs: Observable<unknown>;
    cbAfter?: () => void;
    backToId?: TourId;
  },
  shepherdService: ShepherdService,
  debugTitle?: string,
): StepOptionsWhen => {
  let onDestroy$: Subject<void>;
  return {
    show: () => {
      onDestroy$ = new Subject<void>();
      fwd.obs.pipe(first(), takeUntil(onDestroy$)).subscribe(() => {
        if (debugTitle) {
          Log.log('Shepherd navigation: fwd');
        }
        fwd.cbAfter?.();
        shepherdService.next();
      });
      back.obs.pipe(first(), takeUntil(onDestroy$)).subscribe(() => {
        if (debugTitle) {
          Log.log('Shepherd navigation: back');
        }
        back.cbAfter?.();
        if (back.backToId) {
          shepherdService.show(back.backToId);
        } else {
          shepherdService.back();
        }
      });
    },
    hide: () => {
      onDestroy$.next();
      onDestroy$.complete();
    },
  };
};
