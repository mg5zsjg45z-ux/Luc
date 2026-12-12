import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FinanceAttachmentService } from './finance-attachment.service';

/** Foto do comprovante de um lançamento (fica só neste computador). */
@Component({
  selector: 'finance-attachment',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <input
      #pick
      hidden
      type="file"
      accept="image/*"
      (change)="onPick($event)"
    />
    <button
      mat-button
      (click)="pick.click()"
    >
      <mat-icon>photo_camera</mat-icon>
      {{ has() ? 'Trocar foto' : 'Anexar foto' }}
    </button>
    @if (has()) {
      <button
        mat-button
        (click)="remove()"
      >
        Remover foto
      </button>
    }
    @if (url(); as u) {
      <a
        [href]="u"
        target="_blank"
        rel="noopener"
        title="Abrir a foto em tamanho maior"
      >
        <img
          [src]="u"
          alt="Foto do comprovante"
          class="thumb"
        />
      </a>
    }
    @if (error()) {
      <span class="warn"
        >Não consegui usar esse arquivo: escolha uma imagem de até 15 MB.</span
      >
    }
    <span class="muted small">A foto fica só neste computador, não é sincronizada.</span>
  `,
  styles: [
    `
      .thumb {
        height: 64px;
        border-radius: 4px;
        vertical-align: middle;
      }
      .warn {
        color: var(--color-warning);
      }
      .muted {
        opacity: 0.7;
      }
      .small {
        font-size: 0.85em;
      }
    `,
  ],
})
export class FinanceAttachmentComponent implements OnDestroy {
  private _att = inject(FinanceAttachmentService);

  readonly txId = input.required<string>();
  readonly has = computed(() => this._att.ids().has(this.txId()));
  readonly url = signal<string | null>(null);
  readonly error = signal(false);

  constructor() {
    effect(() => {
      const id = this.txId();
      const has = this.has();
      this._revoke();
      if (!has) return;
      void this._att.get(id).then((b) => {
        if (b && id === this.txId()) this.url.set(URL.createObjectURL(b));
      });
    });
  }

  async onPick(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    this.error.set(!(await this._att.put(this.txId(), file)));
    if (!this.error()) this._revoke();
  }

  async remove(): Promise<void> {
    await this._att.remove(this.txId());
    this._revoke();
  }

  ngOnDestroy(): void {
    this._revoke();
  }

  private _revoke(): void {
    const u = this.url();
    if (u) URL.revokeObjectURL(u);
    this.url.set(null);
  }
}
