import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { CalendarFeedService, feedUrlForCode } from './calendar-feed.service';

@Component({
  selector: 'calendar-feed-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButton],
  template: `
    <h3>Luc no Calendário do iPhone</h3>
    <p>
      Digite o código gerado no servidor. Depois copie o link e assine no iPhone
      (Calendário, Calendários, Adicionar Calendário, Adicionar Calendário de Assinatura).
      Só tarefas com dia ou hora aparecem. O link é secreto.
    </p>
    <div class="row">
      <input
        type="text"
        name="code"
        autocomplete="off"
        placeholder="Código do calendário"
        [ngModel]="svc.code()"
        (ngModelChange)="draft = $event"
      />
      <button
        mat-flat-button
        color="primary"
        type="button"
        (click)="save()"
      >
        Salvar e enviar agora
      </button>
      @if (svc.code()) {
        <button
          mat-button
          type="button"
          (click)="copy()"
        >
          Copiar link do iPhone
        </button>
        <button
          mat-button
          type="button"
          (click)="clear()"
        >
          Desligar
        </button>
      }
    </div>
    @if (svc.lastStatus() || msg()) {
      <p>{{ msg() || svc.lastStatus() }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      padding-bottom: 16px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
  `,
})
export class CalendarFeedSettingsComponent {
  readonly svc = inject(CalendarFeedService);
  readonly msg = signal('');
  draft = '';

  async save(): Promise<void> {
    if (this.draft.trim()) {
      this.svc.setCode(this.draft);
    }
    this.msg.set('');
    await this.svc.publishNow();
  }

  async copy(): Promise<void> {
    const url = await feedUrlForCode(this.svc.code());
    try {
      await navigator.clipboard.writeText(url);
      this.msg.set('Link copiado. Cole no iPhone (mande para você mesmo por WhatsApp).');
    } catch {
      this.msg.set(url);
    }
  }

  clear(): void {
    this.svc.setCode('');
    this.draft = '';
    this.msg.set('Desligado neste PC.');
  }
}
