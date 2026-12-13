import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { DateService } from '../../core/date/date.service';
import { GlobalConfigService } from '../config/global-config.service';
import { getPrintDates, isPrintTemplate, PRINT_TEMPLATE_TITLES, PrintOptions, PrintTemplate, renderPrintDocument } from './print-document';
import { PrintDataService } from './print-data.service';
import { defaultPrintOptions, loadPrintPreset, savePrintPreset } from './print-presets';

@Component({
  selector: 'print-studio',
  standalone: true,
  imports: [FormsModule, MatButtonModule],
  templateUrl: './print-studio.component.html',
  styleUrl: './print-studio.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrintStudioComponent {
  private readonly _date = inject(DateService);
  private readonly _route = inject(ActivatedRoute);
  private readonly _config = inject(GlobalConfigService);
  private readonly _data = inject(PrintDataService);
  private readonly _preview = viewChild.required<ElementRef<HTMLIFrameElement>>('preview');

  readonly templates = Object.entries(PRINT_TEMPLATE_TITLES);
  readonly projects = this._data.projects;
  readonly financeProtected = this._data.financeProtected;
  options: PrintOptions = this._initialOptions();
  readonly nativeOutput = typeof window.ea?.printStudioOutput === 'function';
  readonly outputBusy = signal(false);
  readonly busy = signal(false);
  readonly ready = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  private _document = '';

  private _initialOptions(): PrintOptions {
    const query = this._route.snapshot.queryParamMap;
    const rawTemplate = query.get('template');
    const template = isPrintTemplate(rawTemplate) ? rawTemplate : 'daily';
    const options = defaultPrintOptions(template, query.get('date') ?? this._date.todayStr());
    const result = { ...options, ...loadPrintPreset(template) };
    if (!getPrintDates(result).length) result.date = this._date.todayStr();
    return result;
  }

  setTemplate(template: PrintTemplate): void {
    this.options = { ...defaultPrintOptions(template, this.options.date), ...loadPrintPreset(template) };
    this.invalidate();
  }

  restoreDefaults(): void {
    this.options = defaultPrintOptions(this.options.template, this.options.date);
    this.invalidate();
  }

  saveFavorite(): void {
    try {
      savePrintPreset(this.options);
      this.notice.set('Preferências salvas neste dispositivo.');
    } catch {
      this.error.set('Não foi possível salvar as preferências.');
    }
  }

  invalidate(): void {
    this.ready.set(false);
    this.notice.set('');
    this._document = '';
    this._preview().nativeElement.srcdoc = '';
  }

  async generate(): Promise<void> {
    if (this.busy() || this.outputBusy()) return;
    this.invalidate();
    this.error.set('');
    this.busy.set(true);
    try {
      const options: PrintOptions = {
        ...this.options,
        firstDayOfWeek: this._config.localization()?.firstDayOfWeek ?? 1,
      };
      const dates = getPrintDates(options);
      if (!dates.length) {
        this.error.set('Selecione uma data válida.');
        return;
      }
      if (options.mode !== 'blank' && ['studies', 'projects'].includes(options.template) && !options.projectId) {
        this.error.set('Selecione um projeto para preencher o documento.');
        return;
      }
      if (options.mode !== 'blank' && options.template === 'finance' && this.financeProtected()) {
        this.error.set('Finanças protegidas por PIN: utilize o modelo vazio nesta central.');
        return;
      }
      const snapshot = await this._data.snapshot(dates, options);
      this._document = renderPrintDocument(snapshot.days, options, snapshot.supplement);
      if (new TextEncoder().encode(this._document).length > 1024 * 1024) {
        this._document = '';
        this.error.set('Documento muito grande. Reduza o período ou escolha um modelo com menos páginas.');
        return;
      }
      this._preview().nativeElement.srcdoc = this._document;
    } catch {
      this.error.set('Não foi possível gerar a prévia. Verifique os dados e tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  previewLoaded(): void {
    const frame = this._preview().nativeElement;
    this.ready.set(!!this._document && !!frame.contentDocument?.title);
  }

  async print(action: 'print' | 'pdf' = 'print'): Promise<void> {
    if (!this.ready() || this.outputBusy()) return;
    if (this.options.template === 'finance' && this.options.mode !== 'blank' && this.financeProtected()) {
      this.invalidate();
      this.error.set('Finanças protegidas por PIN.');
      return;
    }
    this.error.set('');
    if (this.nativeOutput) {
      this.outputBusy.set(true);
      try {
        const result = await window.ea.printStudioOutput({
          html: this._document, action, paper: this.options.paper, orientation: this.options.orientation,
        });
        if (result === 'error') this.error.set('Não foi possível concluir a impressão ou exportação.');
        if (result === 'success') this.notice.set(action === 'pdf' ? 'PDF salvo.' : 'Documento enviado para impressão.');
      } catch {
        this.error.set('Não foi possível concluir a impressão ou exportação.');
      } finally {
        this.outputBusy.set(false);
      }
      return;
    }
    try {
      const target = this._preview().nativeElement.contentWindow;
      if (!target) throw new Error('Preview unavailable');
      target.focus();
      target.print();
    } catch {
      this.error.set('Impressão indisponível neste dispositivo.');
    }
  }
}
