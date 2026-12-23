import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { T } from '../../t.const';
import { escapeHtml } from '../../util/escape-html';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { FinanceService } from './finance.service';
import { FinanceDebt } from './finance.model';
import { formatBRL, monthOf, parseMoneyToCents } from './finance-calc.util';
import { validDebts } from './finance-debts.util';
import { acceptDeal, compareDeal, Deal, undoDeal } from './finance-plan.util';

/** Situação atual x proposta do credor. Só muda a dívida se o usuário aceitar. */
@Component({
  selector: 'finance-debt-deal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    @if (debt(); as d) {
      <div class="block">
        <div class="row start">
          <select
            aria-label="Dívida a negociar"
            (change)="debtId.set($any($event.target).value)"
          >
            @for (x of active(); track x.id) {
              <option
                [value]="x.id"
                [selected]="x.id === d.id"
              >
                {{ x.name }}
              </option>
            }
          </select>
          <input
            class="num"
            placeholder="entrada R$"
            aria-label="Entrada da proposta"
            [value]="down()"
            (input)="down.set($any($event.target).value)"
          />
          <input
            class="num"
            placeholder="nº parcelas"
            aria-label="Número de parcelas da proposta"
            inputmode="numeric"
            [value]="count()"
            (input)="count.set($any($event.target).value)"
          />
          <input
            class="num"
            placeholder="parcela R$"
            aria-label="Valor da parcela da proposta"
            [value]="value()"
            (input)="value.set($any($event.target).value)"
          />
        </div>
        @if (result(); as r) {
          <div class="scroll">
            <table class="small">
              <tr>
                <th></th>
                <th>Como está</th>
                <th>Proposta</th>
              </tr>
              <tr>
                <td>Parcela</td>
                <td>{{ brl(d.paymentCents) }}</td>
                <td>{{ brl(r.deal.installmentCents) }}</td>
              </tr>
              <tr>
                <td>Meses</td>
                <td>{{ r.currentMonths ?? 'nunca quita' }}</td>
                <td>{{ r.deal.count }}{{ r.deal.downCents ? ' + entrada' : '' }}</td>
              </tr>
              <tr>
                <td><strong>Total pago</strong></td>
                <td>
                  {{
                    r.currentTotalCents === null ? 'sem fim' : brl(r.currentTotalCents)
                  }}
                </td>
                <td>
                  <strong>{{ brl(r.proposalTotalCents) }}</strong>
                </td>
              </tr>
            </table>
          </div>
          @if (r.currentTotalCents !== null) {
            <p
              [class.accent]="r.proposalTotalCents <= r.currentTotalCents"
              [class.warn]="r.proposalTotalCents > r.currentTotalCents"
            >
              A proposta paga {{ brl(abs(r.proposalTotalCents - r.currentTotalCents)) }}
              {{ r.proposalTotalCents > r.currentTotalCents ? 'a mais' : 'a menos' }} no
              total.
            </p>
          }
          <p class="muted small">
            "Como está" usa o saldo, os juros ao mês e a parcela cadastrados. Total da
            proposta = entrada + parcelas × valor.
          </p>
          <button
            mat-stroked-button
            (click)="accept(d, r.deal)"
          >
            Aceitei esta proposta
          </button>
        }
        @if (undoable()) {
          <button
            mat-button
            (click)="undo(d)"
          >
            Desfazer o acordo
          </button>
        }
      </div>
    } @else {
      <p class="muted">Nenhuma dívida em aberto.</p>
    }
  `,
  styleUrl: './finance-debt.scss',
})
export class FinanceDebtDealComponent {
  private _fin = inject(FinanceService);
  private _matDialog = inject(MatDialog);
  readonly brl = formatBRL;
  readonly abs = Math.abs;

  readonly debtId = signal('');
  readonly down = signal('');
  readonly count = signal('');
  readonly value = signal('');
  private readonly _debts = computed(() => validDebts(this._fin.cfg().debts));
  readonly active = computed(() => this._debts().filter((d) => d.balanceCents));
  readonly debt = computed(
    () => this.active().find((d) => d.id === this.debtId()) ?? this.active()[0] ?? null,
  );
  readonly undoable = computed(() => {
    const d = this.debt();
    return !!d && undoDeal(d) !== null;
  });
  readonly result = computed(() => {
    const d = this.debt();
    const count = Number(this.count());
    const installmentCents = parseMoneyToCents(this.value()) ?? 0;
    const downCents = Math.max(0, parseMoneyToCents(this.down()) ?? 0);
    if (!d || !Number.isInteger(count) || count < 1 || count > 600) return null;
    if (installmentCents <= 0) return null;
    const deal: Deal = { downCents, count, installmentCents };
    return { deal, ...compareDeal(d, deal, monthOf(this._fin.today())) };
  });

  accept(d: FinanceDebt, deal: Deal): void {
    this._matDialog
      .open(DialogConfirmComponent, {
        restoreFocus: true,
        data: {
          message:
            `Trocar os termos de "${escapeHtml(d.name)}" pelos da proposta? ` +
            'Nenhum lançamento muda e dá para desfazer antes do próximo pagamento.',
          okTxt: T.G.CONFIRM,
        },
      })
      .afterClosed()
      .subscribe((ok: boolean) => {
        if (!ok) return;
        this._replace(acceptDeal(d, deal));
        this.count.set('');
        this.value.set('');
        this.down.set('');
      });
  }

  undo(d: FinanceDebt): void {
    const before = undoDeal(d);
    if (before) this._replace(before);
  }

  private _replace(d: FinanceDebt): void {
    const cfg = this._fin.cfg();
    this._fin.saveCfg({
      ...cfg,
      debts: this._debts().map((x) => (x.id === d.id ? d : x)),
    });
  }
}
