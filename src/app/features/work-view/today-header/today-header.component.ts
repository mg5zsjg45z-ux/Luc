import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { timer } from 'rxjs';
import { map } from 'rxjs/operators';
import { DateService } from '../../../core/date/date.service';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { selectTodayStr } from '../../../root-store/app-state/app-state.selectors';
import { T } from '../../../t.const';
import { AddTaskBarComponent } from '../../tasks/add-task-bar/add-task-bar.component';
import { getGreetingKey } from './get-greeting-key';

const GREETING_REFRESH_MS = 5 * 60 * 1000;

/** Greeting, date and an always-visible add-task box above the Today list. */
@Component({
  selector: 'argila-today-header',
  templateUrl: './today-header.component.html',
  styleUrls: ['./today-header.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AddTaskBarComponent, TranslatePipe],
})
export class TodayHeaderComponent {
  private readonly _dateService = inject(DateService);
  private readonly _dateTimeFormatService = inject(DateTimeFormatService);
  private readonly _todayStr = inject(Store).selectSignal(selectTodayStr);

  readonly greetingKey = toSignal(
    timer(0, GREETING_REFRESH_MS).pipe(map(() => getGreetingKey(new Date().getHours()))),
    { initialValue: T.WW.GREETING_MORNING as string },
  );

  readonly dateLabel = computed(() => {
    // re-read when the logical day changes
    this._todayStr();
    const label = this._dateService
      .getLogicalTodayDate()
      .toLocaleDateString(this._dateTimeFormatService.textLocale(), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
    return label.charAt(0).toUpperCase() + label.slice(1);
  });

  blurInput(): void {
    (document.activeElement as HTMLElement | null)?.blur();
  }
}
