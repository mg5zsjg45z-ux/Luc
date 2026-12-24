import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { NutritionService } from '../nutrition.service';
import {
  ACTIVITY_FACTORS,
  GOAL_PROTEIN_G_PER_KG,
  calcTargets,
} from '../nutrition-calc.util';
import {
  DEFAULT_NUTRITION_PROFILE,
  NutritionActivityLevel,
  NutritionGoal,
  NutritionProfile,
  NutritionSex,
} from '../nutrition.model';

@Component({
  selector: 'dialog-nutrition-profile',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NutritionNumberPipe,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslatePipe,
  ],
  templateUrl: './dialog-nutrition-profile.component.html',
  styleUrl: './dialog-nutrition-profile.component.scss',
})
export class DialogNutritionProfileComponent {
  private _nutrition = inject(NutritionService);
  private _dialogRef = inject(MatDialogRef<DialogNutritionProfileComponent>);

  readonly T = T;
  readonly activityLevels = Object.keys(ACTIVITY_FACTORS) as NutritionActivityLevel[];
  readonly activityLabels: Record<NutritionActivityLevel, string> = {
    sedentary: T.NUTRITION.ACTIVITY_LEVEL.SEDENTARY,
    light: T.NUTRITION.ACTIVITY_LEVEL.LIGHT,
    moderate: T.NUTRITION.ACTIVITY_LEVEL.MODERATE,
    high: T.NUTRITION.ACTIVITY_LEVEL.HIGH,
    extreme: T.NUTRITION.ACTIVITY_LEVEL.EXTREME,
  };
  readonly goalLabels: Record<NutritionGoal, string> = {
    lose: T.NUTRITION.GOAL_TYPE.LOSE,
    maintain: T.NUTRITION.GOAL_TYPE.MAINTAIN,
    gain: T.NUTRITION.GOAL_TYPE.GAIN,
  };
  readonly goals: NutritionGoal[] = ['lose', 'maintain', 'gain'];

  private _today = this._nutrition.today();
  private _initial: NutritionProfile = this._nutrition.profile() ?? {
    ...DEFAULT_NUTRITION_PROFILE,
  };

  readonly sex = signal<NutritionSex>(this._initial.sex);
  readonly birthDate = signal(this._initial.birthDate);
  readonly heightCm = signal<number | null>(this._initial.heightCm || null);
  private _initialWeightKg = this._nutrition.weightOnOrBefore(this._today) ?? null;
  readonly weightKg = signal<number | null>(this._initialWeightKg);
  readonly activityLevel = signal<NutritionActivityLevel>(this._initial.activityLevel);
  readonly goal = signal<NutritionGoal>(this._initial.goal);
  readonly proteinGPerKg = signal<number>(this._initial.proteinGPerKg);
  readonly fatGPerKg = signal<number>(this._initial.fatGPerKg);
  readonly waterMlPerKg = signal<number>(this._initial.waterMlPerKg);
  readonly goalWeightKg = signal<number | null>(this._initial.goalWeightKg ?? null);

  readonly profile = computed<NutritionProfile>(() => ({
    sex: this.sex(),
    birthDate: this.birthDate(),
    heightCm: this.heightCm() ?? 0,
    activityLevel: this.activityLevel(),
    goal: this.goal(),
    proteinGPerKg: this.proteinGPerKg(),
    fatGPerKg: this.fatGPerKg(),
    waterMlPerKg: this.waterMlPerKg(),
    ...(this.goalWeightKg() ? { goalWeightKg: this.goalWeightKg() as number } : {}),
  }));

  readonly preview = computed(() =>
    calcTargets(
      this.profile(),
      this.weightKg() ?? undefined,
      this._today,
      this._nutrition.getDay(this._today)?.exerciseKcal ?? 0,
    ),
  );

  readonly canSave = computed(
    () => !!this.birthDate() && !!this.heightCm() && !!this.weightKg(),
  );

  onGoalChange(goal: NutritionGoal): void {
    this.goal.set(goal);
    this.proteinGPerKg.set(GOAL_PROTEIN_G_PER_KG[goal]);
  }

  save(): void {
    if (!this.canSave()) return;
    this._nutrition.saveProfile(this.profile());
    const w = this.weightKg();
    // O campo vem com a última pesagem: só vira pesagem de hoje se foi mudado.
    if (w && w !== this._initialWeightKg) {
      this._nutrition.setWeight(this._today, w);
    }
    this._dialogRef.close(true);
  }
}
