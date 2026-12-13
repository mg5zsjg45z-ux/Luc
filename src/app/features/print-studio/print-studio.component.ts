import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom, timeout } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { GlobalConfigService } from '../config/global-config.service';
import { HiddenCalendarProvidersService } from '../calendar-integration/hidden-calendar-providers.service';
import { PlannerService } from '../planner/planner.service';
import { getPrintDates, normalizePrintDays, PrintOptions, renderPrintDocument } from './print-document';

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
  private readonly _planner = inject(PlannerService);
  private readonly _config = inject(GlobalConfigService);
  private readonly _hidden = inject(HiddenCalendarProvidersService);
  private readonly _preview = viewChild.required<ElementRef<HTMLIFrameElement>>('preview');

  options: PrintOptions = {
    template: 'daily',
    date: this._date.todayStr(),
    mode: 'hybrid',
    paper: 'A4',
    orientation: 'portrait',
    style: 'minimal',
    includeCompleted: false,
    includeCalendar: true,
    firstDayOfWeek: 1,
    marginMm: 12,
  };
  readonly nativeOutput = typeof window.ea?.printStudioOutput === 'function';
  readonly outputBusy = signal(false);
  readonly busy = signal(false);
  readonly ready = signal(false);
  readonly error = signal('');
  private _document = '';

  setTemplate(template: PrintOptions['template']): void {
    this.options.template = template;
    this.options.orientation = template === 'monthly' || template === 'weekly' ? 'landscape' : 'portrait';
    this.invalidate();
  }

  invalidate(): void {
    this.ready.set(false);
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
      const days = options.mode === 'blank' ? [] :
        await firstValueFrom(this._planner.getDays$(dates).pipe(timeout(10000)));
      this._document = renderPrintDocument(
        normalizePrintDays(dates, days, options, this._hidden.hiddenProviderIds()),
        options,
      );
      // The sandbox has no scripts or network; the renderer escapes all titles.
      this._preview().nativeElement.srcdoc = this._document;
    } catch {
      this.error.set('Não foi possível gerar a prévia. Tente novamente.');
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
    this.error.set('');
    if (this.nativeOutput) {
      this.outputBusy.set(true);
      try {
        const result = await window.ea.printStudioOutput({ html: this._document, action, paper: this.options.paper, orientation: this.options.orientation });
        if (result === 'error') this.error.set('Não foi possível concluir a impressão ou exportação.');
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
