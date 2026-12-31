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
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { NutritionFoodsService } from '../nutrition-foods.service';
import { NutritionService } from '../nutrition.service';
import { calcEntryValues } from '../nutrition-calc.util';
import { MEAL_LABELS } from '../nutrition-meals.const';
import { NutritionFood, NutritionMealType } from '../nutrition.model';
import {
  CATEGORY_BY_GROUP,
  SHOPPING_GROUP_LABELS,
  SHOPPING_GROUPS,
  ShoppingGroup,
} from '../plan/nutrition-shopping.util';

export interface DialogNutritionAddFoodData {
  date: string;
  meal: NutritionMealType;
  /** Recebe a escolha no lugar de lançar no registro (planejamento). */
  onPick?: (food: NutritionFood, grams: number) => void;
}

type Step = 'search' | 'amount' | 'custom';

@Component({
  selector: 'dialog-nutrition-add-food',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NutritionNumberPipe,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslatePipe,
  ],
  templateUrl: './dialog-nutrition-add-food.component.html',
  styleUrl: './dialog-nutrition-add-food.component.scss',
})
export class DialogNutritionAddFoodComponent {
  private _foods = inject(NutritionFoodsService);
  private _nutrition = inject(NutritionService);
  private _dialogRef = inject(MatDialogRef<DialogNutritionAddFoodComponent>);
  readonly data = inject<DialogNutritionAddFoodData>(MAT_DIALOG_DATA);

  readonly T = T;
  readonly mealLabel = MEAL_LABELS[this.data.meal];
  readonly quickGrams = [50, 100, 150, 200];

  readonly step = signal<Step>('search');
  readonly query = signal('');
  readonly selected = signal<NutritionFood | null>(null);
  readonly grams = signal<number | null>(100);

  readonly recent = computed(() =>
    this._nutrition
      .recentFoodIds(this.data.date, 24)
      .map((id) => this._foods.getById(id))
      .filter((food): food is NutritionFood => food !== undefined)
      .slice(0, 8),
  );
  readonly results = computed(() =>
    this.query().trim().length >= 2 ? this._foods.search(this.query()) : this.recent(),
  );
  readonly hasQuery = computed(() => this.query().trim().length >= 2);

  readonly preview = computed(() => {
    const f = this.selected();
    const g = this.grams();
    return f && g && Number.isFinite(g) && g >= 1 ? calcEntryValues(f, g) : null;
  });

  // Alimento próprio
  readonly cName = signal('');
  readonly cKcal = signal<number | null>(null);
  readonly cProtein = signal<number | null>(null);
  readonly cCarbs = signal<number | null>(null);
  readonly cFat = signal<number | null>(null);
  readonly cFiber = signal<number | null>(null);
  /** Setor na lista de compras; null deduz pelo nome. */
  readonly cGroup = signal<ShoppingGroup | null>(null);
  readonly groups = SHOPPING_GROUPS;
  readonly groupLabels = SHOPPING_GROUP_LABELS;
  readonly canCreate = computed(() => !!this.cName().trim() && this.cKcal() !== null);

  pick(food: NutritionFood): void {
    this.selected.set(food);
    this.grams.set(food.measures[0]?.[1] ?? 100);
    this.step.set('amount');
  }

  back(): void {
    this.step.set('search');
  }

  openCustom(): void {
    this.cName.set(this.query().trim());
    this.step.set('custom');
  }

  createCustom(): void {
    if (!this.canCreate()) return;
    const group = this.cGroup();
    const food = this._nutrition.addCustomFood({
      name: this.cName().trim(),
      kcal: this.cKcal() ?? 0,
      protein: this.cProtein() ?? 0,
      carbs: this.cCarbs() ?? 0,
      fat: this.cFat() ?? 0,
      fiber: this.cFiber() ?? 0,
      ...(group ? { categoryId: CATEGORY_BY_GROUP[group] } : {}),
    });
    this.pick(food);
  }

  add(): void {
    const f = this.selected();
    const g = this.grams();
    if (!f || !g || !Number.isFinite(g) || g < 1) return;
    if (this.data.onPick) this.data.onPick(f, g);
    else this._nutrition.addEntry(this.data.date, this.data.meal, f, g);
    this._dialogRef.close(true);
  }
}
