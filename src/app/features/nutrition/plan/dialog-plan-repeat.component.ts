import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { LocaleDatePipe } from '../../../ui/pipes/locale-date.pipe';
import { ALL_WEEKDAYS, weekdayOf, weekOf } from './nutrition-plan.util';

export interface DialogPlanRepeatData {
  date: string;
  mode: 'model' | 'repeat';
  /** Dias da repetição atual, se o dia já repete. */
  weekdays?: number[];
}

export interface DialogPlanRepeatResult {
  modelName?: string;
  /** undefined: não mexer na repetição; vazio: parar de repetir. */
  weekdays?: number[];
}

type Kind = 'none' | 'daily' | 'weekdays' | 'weekly';

@Component({
  selector: 'dialog-plan-repeat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, TranslatePipe, LocaleDatePipe],
  templateUrl: './dialog-plan-repeat.component.html',
  styleUrl: './dialog-plan-repeat.component.scss',
})
export class DialogPlanRepeatComponent {
  private _ref =
    inject<MatDialogRef<DialogPlanRepeatComponent, DialogPlanRepeatResult>>(MatDialogRef);
  readonly data = inject<DialogPlanRepeatData>(MAT_DIALOG_DATA);

  readonly T = T;
  readonly isRepeat = this.data.mode === 'repeat';
  /** Uma data por dia da semana, para os nomes. */
  readonly week = weekOf(this.data.date);
  readonly kinds: { id: Kind; labelKey: string }[] = [
    { id: 'none', labelKey: T.NUTRITION.PLAN.REPEAT_NONE },
    { id: 'daily', labelKey: T.NUTRITION.PLAN.REPEAT_DAILY },
    { id: 'weekdays', labelKey: T.NUTRITION.PLAN.REPEAT_WEEKDAYS },
    { id: 'weekly', labelKey: T.NUTRITION.PLAN.REPEAT_WEEKLY },
  ];

  readonly kind = signal<Kind>(this._initialKind());
  readonly days = signal<readonly number[]>(
    this.data.weekdays ?? [weekdayOf(this.data.date)],
  );
  readonly name = signal('');
  readonly saveModel = signal(!this.isRepeat);

  toggleDay(day: number): void {
    this.days.update((days) =>
      days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort(),
    );
  }

  canSubmit(): boolean {
    if (this.saveModel() && !this.name().trim()) return false;
    return !(this.isRepeat && this.kind() === 'weekdays' && !this.days().length);
  }

  submit(): void {
    if (!this.canSubmit()) return;
    const weekdays: Record<Kind, readonly number[]> = {
      none: [],
      daily: ALL_WEEKDAYS,
      weekdays: this.days(),
      weekly: [weekdayOf(this.data.date)],
    };
    this._ref.close({
      modelName: this.saveModel() ? this.name().trim() : undefined,
      weekdays: this.isRepeat ? [...weekdays[this.kind()]] : undefined,
    });
  }

  private _initialKind(): Kind {
    const days = this.data.weekdays;
    if (!days) return 'weekly';
    if (days.length === 7) return 'daily';
    return days.length === 1 && days[0] === weekdayOf(this.data.date)
      ? 'weekly'
      : 'weekdays';
  }
}
