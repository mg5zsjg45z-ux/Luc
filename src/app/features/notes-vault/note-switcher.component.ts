import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { rankNotes } from './notes-vault.util';

export interface SwitcherItem {
  id: string;
  title: string;
  folder: string;
  modified: number;
  isFavorite?: boolean;
}

/** Ctrl+O quick switcher: type part of a note's name, Enter opens it. */
@Component({
  selector: 'note-switcher',
  templateUrl: './note-switcher.component.html',
  styleUrls: ['./note-switcher.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslateModule],
})
export class NoteSwitcherComponent {
  readonly T = T;
  readonly items = input<SwitcherItem[]>([]);
  readonly pick = output<string>();
  readonly dismiss = output<void>();

  readonly query = signal('');
  readonly activeIndex = signal(0);

  private readonly _input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  readonly results = computed<SwitcherItem[]>(() => {
    const byId = new Map(this.items().map((i) => [i.id, i]));
    return rankNotes(this.items(), this.query())
      .map((id) => byId.get(id))
      .filter((i): i is SwitcherItem => !!i);
  });

  constructor() {
    afterNextRender(() => this._input().nativeElement.focus());
  }

  onQuery(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
  }

  onKeydown(ev: KeyboardEvent): void {
    const count = this.results().length;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!count) return;
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex.update((i) => (i + step + count) % count);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const item = this.results()[this.activeIndex()];
      if (item) this.pick.emit(item.id);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this.dismiss.emit();
    }
  }
}
