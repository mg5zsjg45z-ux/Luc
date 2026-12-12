import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FinanceService } from './finance.service';
import { FinanceTx } from './finance.model';
import { formatBRL, parseMoneyToCents } from './finance-calc.util';
import { categoryParts, validSplits } from './finance-splits.util';

interface Draft {
  categoryId: string;
  raw: string;
}

/** Divide um lançamento entre categorias (ex.: farmácia: saúde + casa). */
@Component({
  selector: 'finance-split',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    @if (!drafts()) {
      <button
        mat-button
        (click)="start()"
      >
        <mat-icon>call_split</mat-icon>
        {{ hasSplit() ? 'Editar divisão' : 'Dividir entre categorias' }}
      </button>
      @if (hasSplit()) {
        <button
          mat-button
          (click)="clear()"
        >
          Desfazer divisão
        </button>
      }
    } @else {
      <div class="split">
        @for (d of drafts()!; track $index; let i = $index) {
          <div class="line">
            <select
              [attr.aria-label]="'Categoria da parte ' + (i + 1)"
              (change)="setCat(i, $any($event.target).value)"
            >
              @for (c of categories(); track c.id) {
                <option
                  [value]="c.id"
                  [selected]="c.id === d.categoryId"
                >
                  {{ c.name }}
                </option>
              }
            </select>
            <input
              class="num"
              [attr.aria-label]="'Valor da parte ' + (i + 1)"
              [value]="d.raw"
              (input)="setRaw(i, $any($event.target).value)"
            />
            @if (drafts()!.length > 2) {
              <button
                mat-icon-button
                aria-label="Tirar esta parte"
                (click)="removePart(i)"
              >
                <mat-icon>close</mat-icon>
              </button>
            }
          </div>
        }
        <div class="line">
          <button
            mat-button
            (click)="addPart()"
          >
            <mat-icon>add</mat-icon> Parte
          </button>
          <span [class.warn]="remaining() !== 0">
            Resta distribuir {{ brl(remaining()) }}
          </span>
          <button
            mat-flat-button
            [disabled]="!canSave()"
            (click)="save()"
          >
            Salvar divisão
          </button>
          <button
            mat-button
            (click)="drafts.set(null)"
          >
            Cancelar
          </button>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .split {
        display: flex;
        flex-direction: column;
        gap: var(--s);
      }
      .line {
        display: flex;
        align-items: center;
        gap: var(--s);
        flex-wrap: wrap;
      }
      .num {
        width: 7.5em;
      }
      .warn {
        color: var(--color-warning);
      }
    `,
  ],
})
export class FinanceSplitComponent {
  private _fin = inject(FinanceService);

  readonly tx = input.required<FinanceTx>();
  readonly categories = computed(() =>
    this._fin.cfg().categories.filter((c) => !c.isIncome === (this.tx().kind === 'out')),
  );
  readonly drafts = signal<Draft[] | null>(null);
  readonly hasSplit = computed(() => !!validSplits(this.tx()));

  private _cents = computed(() =>
    (this.drafts() ?? []).map((d) => parseMoneyToCents(d.raw) ?? 0),
  );
  readonly remaining = computed(
    () => this.tx().amountCents - this._cents().reduce((s, c) => s + c, 0),
  );
  readonly canSave = computed(
    () =>
      this.remaining() === 0 &&
      this._cents().length >= 2 &&
      this._cents().every((c) => c > 0),
  );

  start(): void {
    const parts = categoryParts(this.tx());
    const cats = this.categories();
    if (parts.length >= 2) {
      this.drafts.set(
        parts.map((p) => ({
          categoryId: p.categoryId,
          raw: (p.amountCents / 100).toFixed(2),
        })),
      );
      return;
    }
    const half = Math.floor(this.tx().amountCents / 2);
    const other = cats.find((c) => c.id !== this.tx().categoryId) ?? cats[0];
    this.drafts.set([
      { categoryId: this.tx().categoryId, raw: (half / 100).toFixed(2) },
      {
        categoryId: other?.id ?? this.tx().categoryId,
        raw: ((this.tx().amountCents - half) / 100).toFixed(2),
      },
    ]);
  }

  setCat(i: number, categoryId: string): void {
    this.drafts.update((d) => d && d.map((x, k) => (k === i ? { ...x, categoryId } : x)));
  }

  setRaw(i: number, raw: string): void {
    this.drafts.update((d) => d && d.map((x, k) => (k === i ? { ...x, raw } : x)));
  }

  addPart(): void {
    const rest = Math.max(0, this.remaining());
    const cat = this.categories()[0]?.id ?? this.tx().categoryId;
    this.drafts.update(
      (d) => d && [...d, { categoryId: cat, raw: (rest / 100).toFixed(2) }],
    );
  }

  removePart(i: number): void {
    this.drafts.update((d) => d && d.filter((_, k) => k !== i));
  }

  save(): void {
    const d = this.drafts();
    if (!d || !this.canSave()) return;
    const cents = this._cents();
    const ok = this._fin.setSplits(
      this.tx(),
      d.map((x, i) => ({ categoryId: x.categoryId, amountCents: cents[i] })),
    );
    if (ok) this.drafts.set(null);
  }

  clear(): void {
    this._fin.setSplits(this.tx(), undefined);
  }

  brl(c: number): string {
    return formatBRL(c);
  }
}
