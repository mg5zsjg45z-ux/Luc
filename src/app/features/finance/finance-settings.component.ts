import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FinanceService, newFinanceId } from './finance.service';
import { FinanceLockService } from './finance-lock.service';
import {
  BudgetGroup,
  BudgetMethod,
  FINANCE_COLORS,
  FinanceCfg,
  RecurrenceEvery,
} from './finance.model';
import { categoryIcon } from './finance-icons.util';
import { DEFAULT_503020 } from './finance-budget.util';
import { parseMoneyToCents } from './finance-calc.util';
import { withEditedAmount } from './finance-recurring.util';

type ListKey = 'accounts' | 'categories' | 'people' | 'tags' | 'recurring' | 'rules';

@Component({
  selector: 'finance-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButtonModule, MatIconModule],
  styleUrl: './finance-page.component.scss',
  template: `
    @let c = fin.cfg();
    <div class="card set">
      <h3>Contas e cartões</h3>
      @if (guardMsg()) {
        <p class="muted">{{ guardMsg() }}</p>
      }
      @for (a of c.accounts; track a.id; let i = $index) {
        <div class="edit">
          <input
            [value]="a.name"
            (change)="patch('accounts', i, { name: val($event) })"
          />
          <select (change)="patch('accounts', i, { type: val($event) })">
            <option
              value="pix"
              [selected]="a.type === 'pix'"
            >
              Pix / conta
            </option>
            <option
              value="cash"
              [selected]="a.type === 'cash'"
            >
              Dinheiro
            </option>
            <option
              value="card"
              [selected]="a.type === 'card'"
            >
              Cartão de crédito
            </option>
          </select>
          <label
            >saldo inicial
            <input
              class="num"
              [value]="
                a.initialBalanceCents === undefined ? '' : a.initialBalanceCents / 100
              "
              (change)="
                patch('accounts', i, { initialBalanceCents: signedMoney($event) })
              "
          /></label>
          @if (a.type === 'card') {
            <label
              >limite
              <input
                class="num"
                [value]="a.limitCents === undefined ? '' : a.limitCents / 100"
                (change)="patch('accounts', i, { limitCents: money($event) })"
            /></label>
            <label
              >fecha dia
              <input
                class="num"
                type="number"
                min="1"
                max="31"
                [value]="a.closingDay ?? ''"
                (change)="patch('accounts', i, { closingDay: num($event) })"
            /></label>
            <label
              >vence dia
              <input
                class="num"
                type="number"
                min="1"
                max="31"
                [value]="a.dueDay ?? ''"
                (change)="patch('accounts', i, { dueDay: num($event) })"
            /></label>
          }
          <button
            mat-icon-button
            aria-label="Remover forma de pagamento"
            (click)="removeAccount(i)"
          >
            <mat-icon>delete</mat-icon>
          </button>
        </div>
      }
      <button
        mat-button
        (click)="
          add('accounts', { name: 'Cartão', type: 'card', closingDay: 1, dueDay: 10 })
        "
      >
        + cartão / conta
      </button>

      <h3 class="mt">Método de orçamento</h3>
      <div class="edit">
        <select (change)="setMethod(val($event))">
          @for (m of methods; track m.id) {
            <option
              [value]="m.id"
              [selected]="(c.budget?.method ?? 'traditional') === m.id"
            >
              {{ m.label }}
            </option>
          }
        </select>
        @if (c.budget?.method === 'rule503020') {
          @for (g of groups; track g.id) {
            <label
              >{{ g.label }} %
              <input
                class="num"
                [value]="(c.budget?.percents ?? defaultPercents)[g.id]"
                (change)="setPercent(g.id, val($event))"
            /></label>
          }
        }
      </div>
      <div class="edit">
        <span class="muted">Avisar quando passar de:</span>
        @for (l of alertLevels; track l) {
          <label
            ><input
              type="checkbox"
              [checked]="(c.budget?.alertAt ?? []).includes(l)"
              (change)="toggleAlert(l)"
            />
            {{ l }}%</label
          >
        }
      </div>

      <h3 class="mt">Categorias e orçamento do mês</h3>
      @for (cat of c.categories; track cat.id; let i = $index) {
        <div class="edit">
          <mat-icon>{{ catIcon(cat) }}</mat-icon>
          <input
            class="icon-name"
            placeholder="ícone (ex.: school)"
            [value]="cat.icon ?? ''"
            (change)="patch('categories', i, { icon: val($event).trim() || undefined })"
          />
          <input
            [value]="cat.name"
            (change)="patch('categories', i, { name: val($event) })"
          />
          @if (!cat.isIncome) {
            <label
              >orçamento R$
              <input
                class="num"
                [value]="cat.budgetCents ? cat.budgetCents / 100 : ''"
                (change)="patch('categories', i, { budgetCents: money($event) })"
            /></label>
            <select (change)="patch('categories', i, { budgetPeriod: val($event) })">
              <option
                value="week"
                [selected]="cat.budgetPeriod === 'week'"
              >
                por semana
              </option>
              <option
                value="month"
                [selected]="!cat.budgetPeriod || cat.budgetPeriod === 'month'"
              >
                por mês
              </option>
              <option
                value="year"
                [selected]="cat.budgetPeriod === 'year'"
              >
                por ano
              </option>
            </select>
            @if (c.budget?.method === 'rule503020') {
              <select (change)="patch('categories', i, { group: val($event) })">
                @for (g of groups; track g.id) {
                  <option
                    [value]="g.id"
                    [selected]="(cat.group ?? 'wants') === g.id"
                  >
                    {{ g.label }}
                  </option>
                }
              </select>
            }
          } @else {
            <span class="muted">entrada</span>
          }
          <input
            class="wide"
            placeholder="palavras: mercado, feira…"
            [value]="cat.keywords.join(', ')"
            (change)="patch('categories', i, { keywords: words($event) })"
          />
          <button
            mat-icon-button
            aria-label="Remover categoria"
            (click)="removeCategory(cat.id)"
          >
            <mat-icon>delete</mat-icon>
          </button>
        </div>
      }
      <button
        mat-button
        (click)="
          add('categories', { name: 'Nova', emoji: '🏷️', icon: 'label', keywords: [] })
        "
      >
        + categoria de gasto
      </button>
      <button
        mat-button
        (click)="
          add('categories', {
            name: 'Nova entrada',
            emoji: '💰',
            keywords: [],
            isIncome: true,
          })
        "
      >
        + categoria de entrada
      </button>

      <h3 class="mt">Pessoas e tags (cada uma com sua cor)</h3>
      @for (key of labelKeys; track key) {
        @for (p of c[key]; track p.id; let i = $index) {
          <div class="edit">
            <span class="muted">{{ key === 'people' ? 'pessoa' : 'tag' }}</span>
            <input
              type="color"
              [value]="p.color"
              (change)="patch(key, i, { color: val($event) })"
            />
            <input
              [value]="p.name"
              (change)="patch(key, i, { name: val($event) })"
            />
            <button
              mat-icon-button
              [attr.aria-label]="key === 'people' ? 'Remover pessoa' : 'Remover tag'"
              (click)="removeAt(key, i)"
            >
              <mat-icon>delete</mat-icon>
            </button>
          </div>
        }
      }
      <button
        mat-button
        (click)="add('people', { name: 'Esposa', color: color(c.people.length) })"
      >
        + pessoa
      </button>
      <button
        mat-button
        (click)="add('tags', { name: 'tag', color: color(c.tags.length + 3) })"
      >
        + tag
      </button>

      <h3 class="mt">Regras automáticas</h3>
      <p class="muted small">
        SE a descrição contém o texto, ENTÃO o Luc põe a categoria, a tag ou a pessoa.
        Vale para novos lançamentos e extratos importados. A regra de cima tem prioridade.
      </p>
      @for (
        r of c.rules ?? [];
        track r.id;
        let i = $index, first = $first, last = $last
      ) {
        <div class="edit">
          <input
            type="checkbox"
            [checked]="r.enabled !== false"
            (change)="patch('rules', i, { enabled: checked($event) })"
          />
          <span class="muted">SE contém</span>
          <input
            [value]="r.contains"
            placeholder="ex.: uber"
            (change)="patch('rules', i, { contains: val($event) })"
          />
          <select (change)="patch('rules', i, { kind: val($event) || undefined })">
            <option
              value=""
              [selected]="!r.kind"
            >
              gasto ou entrada
            </option>
            <option
              value="out"
              [selected]="r.kind === 'out'"
            >
              só gasto
            </option>
            <option
              value="in"
              [selected]="r.kind === 'in'"
            >
              só entrada
            </option>
          </select>
          <span class="muted">ENTÃO</span>
          <select
            (change)="patch('rules', i, { setCategoryId: val($event) || undefined })"
          >
            <option value="">categoria: manter</option>
            @for (cat of c.categories; track cat.id) {
              <option
                [value]="cat.id"
                [selected]="cat.id === r.setCategoryId"
              >
                {{ cat.name }}
              </option>
            }
          </select>
          @if (c.tags.length) {
            <select (change)="patch('rules', i, { addTagId: val($event) || undefined })">
              <option value="">sem tag</option>
              @for (tg of c.tags; track tg.id) {
                <option
                  [value]="tg.id"
                  [selected]="tg.id === r.addTagId"
                >
                  #{{ tg.name }}
                </option>
              }
            </select>
          }
          @if (c.people.length) {
            <select
              (change)="patch('rules', i, { setPersonId: val($event) || undefined })"
            >
              <option value="">sem pessoa</option>
              @for (p of c.people; track p.id) {
                <option
                  [value]="p.id"
                  [selected]="p.id === r.setPersonId"
                >
                  {{ p.name }}
                </option>
              }
            </select>
          }
          <button
            mat-icon-button
            [disabled]="first"
            aria-label="Subir regra"
            (click)="moveRule(i, -1)"
          >
            <mat-icon>arrow_upward</mat-icon>
          </button>
          <button
            mat-icon-button
            [disabled]="last"
            aria-label="Descer regra"
            (click)="moveRule(i, 1)"
          >
            <mat-icon>arrow_downward</mat-icon>
          </button>
          <button
            mat-icon-button
            aria-label="Remover regra"
            (click)="removeAt('rules', i)"
          >
            <mat-icon>delete</mat-icon>
          </button>
        </div>
      }
      <button
        mat-button
        (click)="add('rules', { contains: '' })"
      >
        + regra
      </button>
      @if ((c.rules ?? []).length) {
        <button
          mat-button
          (click)="applyRulesNow()"
        >
          Aplicar nos lançamentos que já existem
        </button>
      }
      @if (rulesMsg()) {
        <p class="muted small">{{ rulesMsg() }}</p>
      }

      <h3 class="mt">Contas fixas e assinaturas</h3>
      @for (r of c.recurring; track r.id; let i = $index) {
        <div class="edit">
          <input
            type="checkbox"
            [checked]="r.isActive"
            (change)="patch('recurring', i, { isActive: checked($event) })"
          />
          <input
            [value]="r.desc"
            (change)="patch('recurring', i, { desc: val($event) })"
          />
          <label
            >R$
            <input
              class="num"
              [value]="r.amountCents / 100"
              (change)="setRecurringAmount(i, money($event) ?? 0)"
          /></label>
          <select (change)="patch('recurring', i, { kind: val($event) })">
            <option
              value="out"
              [selected]="r.kind === 'out'"
            >
              saída
            </option>
            <option
              value="in"
              [selected]="r.kind === 'in'"
            >
              entrada
            </option>
          </select>
          <select (change)="patch('recurring', i, { every: val($event) })">
            @for (e of everyOptions; track e.id) {
              <option
                [value]="e.id"
                [selected]="(r.every ?? 'month') === e.id"
              >
                {{ e.label }}
              </option>
            }
          </select>
          <label
            >dia
            <input
              class="num"
              type="number"
              min="1"
              max="31"
              [value]="r.day"
              (change)="patch('recurring', i, { day: num($event) ?? 1 })"
          /></label>
          <label
            >início
            <input
              type="date"
              [value]="r.startDate ?? ''"
              (change)="patch('recurring', i, { startDate: val($event) || undefined })"
          /></label>
          <label
            ><input
              type="checkbox"
              [checked]="r.autoPost !== false"
              (change)="patch('recurring', i, { autoPost: checked($event) })"
            />
            lança sozinha</label
          >
          <select (change)="patch('recurring', i, { categoryId: val($event) })">
            @for (cat of c.categories; track cat.id) {
              <option
                [value]="cat.id"
                [selected]="cat.id === r.categoryId"
              >
                {{ cat.name }}
              </option>
            }
          </select>
          <select (change)="patch('recurring', i, { accountId: val($event) })">
            @for (a of c.accounts; track a.id) {
              <option
                [value]="a.id"
                [selected]="a.id === r.accountId"
              >
                {{ a.name }}
              </option>
            }
          </select>
          <button
            mat-icon-button
            aria-label="Remover conta fixa"
            (click)="removeAt('recurring', i)"
          >
            <mat-icon>delete</mat-icon>
          </button>
        </div>
      }
      <button
        mat-button
        (click)="
          add('recurring', {
            desc: 'Aluguel',
            amountCents: 0,
            kind: 'out',
            autoPost: false,
            categoryId: 'casa',
            accountId: c.accounts[0]?.id ?? 'pix',
            day: 5,
            isActive: true,
          })
        "
      >
        + conta fixa
      </button>

      <h3 class="mt">Renda esperada por mês</h3>
      <div class="edit">
        <label
          >R$
          <input
            class="num"
            placeholder="média automática"
            [value]="c.expectedIncomeCents ? c.expectedIncomeCents / 100 : ''"
            (change)="save({ expectedIncomeCents: money($event) })"
        /></label>
        <span class="muted small"
          >Deixe vazio para usar a média dos últimos 3 meses. Sem orçamento por categoria,
          o "pode gastar hoje" usa este valor.</span
        >
      </div>

      <h3 class="mt">PIN da aba</h3>
      <div class="edit">
        <input
          type="password"
          inputmode="numeric"
          placeholder="novo PIN (4+ dígitos)"
          [(ngModel)]="newPin"
        />
        <button
          mat-button
          [disabled]="newPin.length < 4"
          (click)="setPin()"
        >
          {{ lock.hasPin() ? 'Trocar PIN' : 'Ativar PIN' }}
        </button>
        @if (lock.hasPin()) {
          <button
            mat-button
            (click)="lock.removePin()"
          >
            Tirar PIN
          </button>
        }
        @if (pinMsg()) {
          <span class="muted small">{{ pinMsg() }}</span>
        }
      </div>
    </div>
  `,
})
export class FinanceSettingsComponent {
  readonly fin = inject(FinanceService);
  readonly lock = inject(FinanceLockService);
  readonly labelKeys = ['people', 'tags'] as const;
  newPin = '';
  readonly pinMsg = signal('');

  val(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }
  num(ev: Event): number | undefined {
    const n = Math.round(Number(this.val(ev)));
    return n > 0 ? Math.min(31, n) : undefined;
  }
  money(ev: Event): number | undefined {
    const v = parseMoneyToCents(this.val(ev));
    return v && v > 0 ? v : undefined;
  }
  /** Saldo pode ser negativo; vazio = sem saldo inicial. */
  signedMoney(ev: Event): number | undefined {
    const v = parseMoneyToCents(this.val(ev));
    return v === null ? undefined : v;
  }
  readonly guardMsg = signal('');
  readonly everyOptions: { id: RecurrenceEvery; label: string }[] = [
    { id: 'week', label: 'semanal' },
    { id: 'biweek', label: 'quinzenal' },
    { id: 'month', label: 'mensal' },
    { id: 'quarter', label: 'trimestral' },
    { id: 'semester', label: 'semestral' },
    { id: 'year', label: 'anual' },
  ];
  readonly catIcon = categoryIcon;
  readonly methods: { id: BudgetMethod; label: string }[] = [
    { id: 'traditional', label: 'Tradicional (limite por categoria)' },
    { id: 'envelope', label: 'Envelopes (sobra passa para o mês seguinte)' },
    { id: 'zero', label: 'Base zero (dar destino a toda a renda)' },
    { id: 'rule503020', label: '50/30/20 (percentuais editáveis)' },
  ];
  readonly groups: { id: BudgetGroup; label: string }[] = [
    { id: 'needs', label: 'Necessidades' },
    { id: 'wants', label: 'Desejos' },
    { id: 'saving', label: 'Poupança' },
  ];
  readonly defaultPercents = DEFAULT_503020;
  readonly alertLevels = [50, 75, 90, 100];

  setMethod(method: string): void {
    this.save({
      budget: {
        ...(this.fin.cfg().budget ?? { method: 'traditional' }),
        method: method as BudgetMethod,
      },
    });
  }
  setPercent(group: BudgetGroup, raw: string): void {
    const b = this.fin.cfg().budget ?? { method: 'rule503020' as BudgetMethod };
    const v = Math.max(0, Math.min(100, Math.round(Number(raw)) || 0));
    this.save({
      budget: { ...b, percents: { ...(b.percents ?? DEFAULT_503020), [group]: v } },
    });
  }
  toggleAlert(level: number): void {
    const b = this.fin.cfg().budget ?? { method: 'traditional' as BudgetMethod };
    const cur = b.alertAt ?? [];
    this.save({
      budget: {
        ...b,
        alertAt: cur.includes(level)
          ? cur.filter((x) => x !== level)
          : [...cur, level].sort((a, c) => a - c),
      },
    });
  }

  /** Conta com lançamentos não é apagada: é arquivada (o histórico continua). */
  removeAccount(i: number): void {
    const acc = this.fin.cfg().accounts[i];
    const used = this.fin
      .allTxs()
      .some((t) => t.accountId === acc.id || t.toAccountId === acc.id);
    if (used) {
      this.patch('accounts', i, { archived: true });
      this.guardMsg.set(
        `"${acc.name}" tem lançamentos; foi arquivada em vez de apagada.`,
      );
    } else {
      this.removeAt('accounts', i);
    }
  }

  /** Categoria em uso: os lançamentos vão para "Outros"/"Renda" antes de apagar. */
  removeCategory(id: string): void {
    const cat = this.fin.cfg().categories.find((x) => x.id === id);
    const target = cat?.isIncome ? 'renda' : 'outros';
    if (id === target) {
      this.guardMsg.set('Essa categoria é a padrão e não pode ser apagada.');
      return;
    }
    this.fin.removeCategory(id, target);
    this.guardMsg.set('');
  }

  checked(ev: Event): boolean {
    return (ev.target as HTMLInputElement).checked;
  }
  words(ev: Event): string[] {
    return this.val(ev)
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
  }
  color(i: number): string {
    return FINANCE_COLORS[i % FINANCE_COLORS.length];
  }

  save(patch: Partial<FinanceCfg>): void {
    this.fin.saveCfg({ ...this.fin.cfg(), ...patch });
  }

  patch(key: ListKey, i: number, patch: object): void {
    const list = [...((this.fin.cfg()[key] ?? []) as object[])];
    list[i] = { ...list[i], ...patch };
    this.save({ [key]: list } as Partial<FinanceCfg>);
  }

  setRecurringAmount(i: number, amountCents: number): void {
    const r = this.fin.cfg().recurring[i];
    if (r) this.patch('recurring', i, withEditedAmount(r, amountCents, this.fin.today()));
  }

  add(key: ListKey, item: object): void {
    const list = [
      ...((this.fin.cfg()[key] ?? []) as object[]),
      { id: newFinanceId(), ...item },
    ];
    this.save({ [key]: list } as Partial<FinanceCfg>);
  }

  removeAt(key: ListKey, i: number): void {
    const list = ((this.fin.cfg()[key] ?? []) as object[]).filter((_, j) => j !== i);
    this.save({ [key]: list } as Partial<FinanceCfg>);
  }

  readonly rulesMsg = signal<string | null>(null);

  moveRule(i: number, dir: -1 | 1): void {
    const list = [...(this.fin.cfg().rules ?? [])];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.save({ rules: list });
  }

  applyRulesNow(): void {
    const n = this.fin.applyRulesToExisting();
    this.rulesMsg.set(
      n ? `${n} lançamento(s) ajustados. Dá para desfazer na lista.` : 'Nada para mudar.',
    );
  }

  async setPin(): Promise<void> {
    await this.lock.setPin(this.newPin);
    this.newPin = '';
    this.pinMsg.set('PIN salvo. A aba trava quando você sai dela.');
  }
}
