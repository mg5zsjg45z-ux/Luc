import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FinanceService, newFinanceId } from './finance.service';
import { FinanceSavedFilter } from './finance.model';
import { isFilterEmpty, TxFilter } from './finance-filter.util';
import {
  addSavedFilter,
  filterToSaved,
  savedToFilter,
  validSavedFilters,
} from './finance-shortcuts.util';

/** Filtros da lista salvos com nome: um toque aplica, outro salva o filtro atual. */
@Component({
  selector: 'finance-saved-filters',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <div class="saved">
      @for (s of saved(); track s.id) {
        <span class="chip">
          <button
            type="button"
            class="use"
            (click)="apply.emit(toFilter(s))"
          >
            {{ s.name }}
          </button>
          <button
            type="button"
            class="x"
            [attr.aria-label]="'Apagar filtro salvo ' + s.name"
            (click)="remove(s)"
          >
            <mat-icon inline>close</mat-icon>
          </button>
        </span>
      }
      @if (canSave()) {
        <input
          #nm
          placeholder="Nome para salvar este filtro"
          aria-label="Nome do filtro"
          maxlength="40"
          (keydown.enter)="save(nm.value); nm.value = ''"
        />
        <button
          type="button"
          class="use"
          (click)="save(nm.value); nm.value = ''"
        >
          Salvar filtro
        </button>
      }
    </div>
  `,
  styles: [
    `
      .saved {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--s);
        padding: var(--s) 0;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        border: 1px solid var(--extra-border-color);
        border-radius: 999px;
      }
      button {
        background: none;
        border: 0;
        color: inherit;
        cursor: pointer;
        font: inherit;
      }
      .use {
        padding: 2px var(--s2);
      }
      .x {
        padding: 2px var(--s);
        opacity: 0.6;
      }
    `,
  ],
})
export class FinanceSavedFiltersComponent {
  private _fin = inject(FinanceService);

  readonly current = input.required<TxFilter>();
  readonly apply = output<TxFilter>();

  readonly saved = computed(() => validSavedFilters(this._fin.cfg().savedFilters));
  readonly canSave = computed(() => !isFilterEmpty(this.current()));

  toFilter(s: FinanceSavedFilter): TxFilter {
    return savedToFilter(s);
  }

  save(name: string): void {
    if (!name.trim() || !this.canSave()) return;
    const cfg = this._fin.cfg();
    this._fin.saveCfg({
      ...cfg,
      savedFilters: addSavedFilter(
        validSavedFilters(cfg.savedFilters),
        filterToSaved(this.current(), newFinanceId(), name),
      ),
    });
  }

  remove(s: FinanceSavedFilter): void {
    const cfg = this._fin.cfg();
    this._fin.saveCfg({
      ...cfg,
      savedFilters: (cfg.savedFilters ?? []).filter((x) => x.id !== s.id),
    });
  }
}
