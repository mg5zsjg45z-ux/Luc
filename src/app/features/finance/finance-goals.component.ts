import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { T } from '../../t.const';
import { escapeHtml } from '../../util/escape-html';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { FinanceService, newFinanceId } from './finance.service';
import { FinanceGoal } from './finance.model';
import { formatBRL, parseMoneyToCents } from './finance-calc.util';
import { accountBalance } from './finance-ledger.util';
import { goalMove, goalView, GoalView, validGoals } from './finance-goals.util';

const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/** Metas de economia (reserva, viagem, troca de carro...). */
@Component({
  selector: 'finance-goals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="card">
      <button
        mat-button
        (click)="open.set(!open())"
      >
        Metas · {{ brl(totalSaved()) }} guardados
        @if (activeCount()) {
          em {{ activeCount() }} meta(s)
        }
        <mat-icon>{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
      @if (open()) {
        @for (v of views(); track v.goal.id) {
          <div
            class="goal"
            [class.off]="v.status === 'done'"
          >
            <div class="row">
              <span>
                <mat-icon inline>{{ v.goal.icon || 'savings' }}</mat-icon>
                <strong>{{ v.goal.name }}</strong>
                <span class="muted small">
                  {{ brl(v.savedCents) }} de {{ brl(v.goal.targetCents) }} ({{ v.pct }}%)
                </span>
              </span>
              <span class="muted small">{{ hint(v) }}</span>
            </div>
            <div class="bar">
              <div
                class="fill"
                [style.width.%]="v.pct"
              ></div>
            </div>
            @if (v.status !== 'done') {
              <div class="row actions">
                <select
                  aria-label="Conta ligada à meta"
                  (change)="setAccount(v.goal, $any($event.target).value)"
                >
                  <option value="">Depósitos manuais</option>
                  @for (a of linkable(); track a.id) {
                    <option
                      [value]="a.id"
                      [selected]="a.id === v.goal.accountId"
                    >
                      Saldo de {{ a.name }}
                    </option>
                  }
                </select>
                @if (!v.goal.accountId) {
                  <input
                    #amt
                    class="num"
                    placeholder="valor"
                    (keydown.enter)="move(v.goal, amt.value, 1); amt.value = ''"
                  />
                  <button
                    mat-button
                    (click)="move(v.goal, amt.value, 1); amt.value = ''"
                  >
                    <mat-icon>add</mat-icon> Guardar
                  </button>
                  <button
                    mat-button
                    (click)="move(v.goal, amt.value, -1); amt.value = ''"
                  >
                    <mat-icon>remove</mat-icon> Retirar
                  </button>
                }
                <span class="grow"></span>
                @if (v.status === 'reached') {
                  <button
                    mat-button
                    (click)="finish(v.goal)"
                  >
                    <mat-icon>check_circle</mat-icon> Concluir
                  </button>
                }
                <button
                  mat-icon-button
                  title="Apagar meta"
                  (click)="remove(v.goal)"
                >
                  <mat-icon>delete</mat-icon>
                </button>
              </div>
            } @else {
              <div class="row actions">
                <span class="muted small">Concluída em {{ v.goal.doneOn }}</span>
                <button
                  mat-icon-button
                  title="Apagar meta"
                  (click)="remove(v.goal)"
                >
                  <mat-icon>delete</mat-icon>
                </button>
              </div>
            }
          </div>
        } @empty {
          <p class="muted">
            Nenhuma meta ainda. Crie uma abaixo, por exemplo uma reserva de emergência.
          </p>
        }
        <div class="row new">
          <input
            #nm
            placeholder="Nome (ex.: Reserva de emergência)"
          />
          <input
            #tg
            class="num"
            placeholder="alvo R$"
          />
          <input
            #dl
            type="month"
            title="Prazo (opcional)"
          />
          <button
            mat-button
            (click)="
              create(nm.value, tg.value, dl.value) &&
                (nm.value = tg.value = dl.value = '')
            "
          >
            <mat-icon>flag</mat-icon> Criar meta
          </button>
        </div>
        @if (msg()) {
          <p class="small warn">{{ msg() }}</p>
        }
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .card {
        padding: var(--s2) var(--s3);
        border-radius: var(--card-border-radius);
        background: var(--card-bg);
        box-shadow: var(--card-shadow);
      }
      .goal {
        padding: var(--s) 0;
        border-bottom: 1px solid var(--divider-color);
      }
      .row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--s);
        flex-wrap: wrap;
      }
      .actions {
        justify-content: flex-start;
      }
      .grow {
        flex: 1;
      }
      .new {
        margin-top: var(--s);
        justify-content: flex-start;
      }
      .new input:not(.num) {
        flex: 1;
        min-width: 14em;
      }
      .num {
        width: 7em;
      }
      .bar {
        height: 8px;
        margin: var(--s-half) 0;
        border-radius: 4px;
        background: var(--divider-color);
        overflow: hidden;
      }
      .fill {
        height: 100%;
        border-radius: 4px;
        background: var(--c-accent);
      }
      .off {
        opacity: 0.6;
      }
      .muted {
        opacity: 0.7;
      }
      .small {
        font-size: 0.85em;
      }
      .warn {
        color: var(--color-warning);
      }
    `,
  ],
})
export class FinanceGoalsComponent {
  private _fin = inject(FinanceService);
  private _matDialog = inject(MatDialog);

  readonly open = signal(false);
  readonly msg = signal<string | null>(null);
  readonly goals = computed(() => validGoals(this._fin.cfg().goals));
  readonly views = computed(() => {
    const today = this._fin.today();
    return this.goals()
      .map((g) => {
        const acc = g.accountId
          ? this._fin.cfg().accounts.find((a) => a.id === g.accountId && !a.archived)
          : undefined;
        return goalView(
          g,
          today,
          acc ? accountBalance(acc, this._fin.allTxs(), today) : undefined,
        );
      })
      .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));
  });
  readonly totalSaved = computed(() =>
    this.views()
      .filter((v) => v.status !== 'done')
      .reduce((s, v) => s + v.savedCents, 0),
  );
  readonly activeCount = computed(
    () => this.views().filter((v) => v.status !== 'done').length,
  );

  brl(c: number): string {
    return formatBRL(c);
  }

  hint(v: GoalView): string {
    const month = (m: string): string =>
      `${MONTHS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
    switch (v.status) {
      case 'reached':
        return 'meta atingida!';
      case 'done':
        return '';
      case 'late':
        return `prazo passou · faltam ${this.brl(v.remainingCents)}`;
      case 'no-deadline':
        return v.etaMonth
          ? `no ritmo atual, chega em ${month(v.etaMonth)}`
          : `faltam ${this.brl(v.remainingCents)}`;
      default:
        return (
          `guarde ${this.brl(v.perMonthCents ?? 0)}/mês até ${month(v.goal.deadline as string)}` +
          (v.status === 'behind' && v.etaMonth
            ? ` · no ritmo atual, ${month(v.etaMonth)}`
            : '')
        );
    }
  }

  create(name: string, target: string, deadline: string): boolean {
    const cents = parseMoneyToCents(target);
    if (!name.trim() || !cents || cents <= 0) {
      this.msg.set('Dê um nome e um valor-alvo maior que zero.');
      return false;
    }
    const goal: FinanceGoal = {
      id: newFinanceId(),
      name: name.trim().slice(0, 80),
      targetCents: Math.abs(cents),
      moves: [],
      ...(/^\d{4}-\d{2}$/.test(deadline) ? { deadline } : {}),
    };
    this._save([...this.goals(), goal]);
    this.msg.set(null);
    return true;
  }

  /** Contas que podem ser ligadas a uma meta (cartão não é dinheiro guardado). */
  readonly linkable = computed(() =>
    this._fin.cfg().accounts.filter((a) => !a.archived && a.type !== 'card'),
  );

  setAccount(g: FinanceGoal, id: string): void {
    const next: FinanceGoal = { ...g };
    if (id) next.accountId = id;
    else delete next.accountId;
    this._replace(next);
  }

  move(g: FinanceGoal, raw: string, sign: 1 | -1): void {
    const cents = parseMoneyToCents(raw);
    if (!cents) {
      this.msg.set('Digite o valor antes de guardar ou retirar.');
      return;
    }
    this.msg.set(null);
    this._replace(goalMove(g, this._fin.today(), sign * Math.abs(cents)));
  }

  finish(g: FinanceGoal): void {
    this._replace({ ...g, doneOn: this._fin.today() });
  }

  remove(g: FinanceGoal): void {
    this._matDialog
      .open(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message: `Apagar a meta "${escapeHtml(g.name)}"? O histórico dela some.`,
          okTxt: T.G.DELETE,
        },
      })
      .afterClosed()
      .subscribe((ok: boolean) => {
        if (ok) this._save(this.goals().filter((x) => x.id !== g.id));
      });
  }

  private _replace(g: FinanceGoal): void {
    this._save(this.goals().map((x) => (x.id === g.id ? g : x)));
  }

  private _save(goals: FinanceGoal[]): void {
    this._fin.saveCfg({ ...this._fin.cfg(), goals });
  }
}
