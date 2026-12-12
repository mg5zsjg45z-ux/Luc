import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FinanceService } from './finance.service';
import { FinanceFavorite } from './finance.model';
import { formatBRL } from './finance-calc.util';
import { validFavorites } from './finance-shortcuts.util';

/** Favoritos: um toque lança de novo (aluguel, mercado de sempre...) com a data de hoje. */
@Component({
  selector: 'finance-favorites',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    @if (favs().length) {
      <div class="chips">
        <mat-icon inline>star</mat-icon>
        @for (f of favs(); track f.id) {
          <span class="chip">
            <button
              type="button"
              class="use"
              [title]="'Lançar hoje: ' + f.desc + ' ' + brl(f.amountCents)"
              (click)="use(f)"
            >
              {{ f.desc }} {{ brl(f.amountCents) }}
            </button>
            <button
              type="button"
              class="x"
              [attr.aria-label]="'Tirar dos favoritos: ' + f.desc"
              (click)="remove(f)"
            >
              <mat-icon inline>close</mat-icon>
            </button>
          </span>
        }
      </div>
    }
  `,
  styles: [
    `
      .chips {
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
        padding: 2px var(--s) 2px var(--s2);
      }
      .x {
        padding: 2px var(--s);
        opacity: 0.6;
      }
    `,
  ],
})
export class FinanceFavoritesComponent {
  private _fin = inject(FinanceService);

  readonly favs = computed(() => {
    const cfg = this._fin.cfg();
    return validFavorites(cfg.favorites, cfg.accounts, cfg.categories);
  });

  use(f: FinanceFavorite): void {
    this._fin.addTx({
      date: this._fin.today(),
      desc: f.desc,
      amountCents: f.amountCents,
      kind: f.kind,
      accountId: f.accountId,
      categoryId: f.categoryId,
      ...(f.personId ? { personId: f.personId } : {}),
    });
  }

  remove(f: FinanceFavorite): void {
    const cfg = this._fin.cfg();
    this._fin.saveCfg({
      ...cfg,
      favorites: (cfg.favorites ?? []).filter((x) => x.id !== f.id),
    });
  }

  brl(c: number): string {
    return formatBRL(c);
  }
}
