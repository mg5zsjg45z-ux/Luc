import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FieldType } from '@ngx-formly/material';
import { MaterialIconsLoaderService } from '../../../ui/material-icons-loader.service';
import { FormlyFieldConfig, FormlyModule } from '@ngx-formly/core';
import { MatIcon } from '@angular/material/icon';
import { MatInput, MatSuffix } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatAutocomplete, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatOption } from '@angular/material/core';
import { IS_ELECTRON } from '../../../app.constants';
import { MatTooltip } from '@angular/material/tooltip';
import { containsEmoji, extractFirstEmoji } from '../../../util/extract-first-emoji';
import { isSingleEmoji } from '../../../util/extract-first-emoji';
import { startWith } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Log } from '../../../core/log';

@Component({
  selector: 'icon-input',
  templateUrl: './icon-input.component.html',
  styleUrls: ['./icon-input.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatIcon,
    MatInput,
    FormsModule,
    MatAutocompleteTrigger,
    FormlyModule,
    MatAutocomplete,
    MatOption,
    MatSuffix,
    MatTooltip,
  ],
})
export class IconInputComponent extends FieldType<FormlyFieldConfig> implements OnInit {
  filteredIcons = signal<string[]>([]);
  isEmoji = signal(false);
  private readonly _destroyRef = inject(DestroyRef);
  private _iconLoader = inject(MaterialIconsLoaderService);
  // Guards against duplicate processing when Windows emoji picker triggers multiple events
  private _lastSetValue: string | null = null;
  private _iconRequest = 0;

  protected readonly IS_ELECTRON = IS_ELECTRON;
  isLinux = IS_ELECTRON && window.ea.isLinux();

  get type(): string {
    return this.to.type || 'text';
  }

  ngOnInit(): void {
    this.formControl.valueChanges
      .pipe(startWith(this.formControl.value), takeUntilDestroyed(this._destroyRef))
      .subscribe((val: string | null) => {
        this.isEmoji.set(containsEmoji(val || ''));
      });
  }

  async onFocus(): Promise<void> {
    // Show initial icons when field is focused and no filter applied yet
    if (this.filteredIcons().length === 0) {
      const currentValue = this.formControl.value || '';
      const request = ++this._iconRequest;

      try {
        if (currentValue) {
          // If there's a current value, filter by it
          await this.onInputValueChange(currentValue);
        } else {
          // Show first 50 icons when empty
          const icons = await this._iconLoader.loadIcons();
          if (request !== this._iconRequest || this._destroyRef.destroyed) return;
          this.filteredIcons.set(icons.slice(0, 50));
        }
      } catch (error) {
        if (request !== this._iconRequest || this._destroyRef.destroyed) return;
        Log.err('Failed to load material icons:', error);
        this.filteredIcons.set([]);
      }
    }
  }

  async onInputValueChange(val: string): Promise<void> {
    // Skip if this is the value we just set programmatically (prevents double processing)
    if (val === this._lastSetValue) {
      this._lastSetValue = null;
      return;
    }

    const request = ++this._iconRequest;
    try {
      const icons = await this._iconLoader.loadIcons();
      if (request !== this._iconRequest || this._destroyRef.destroyed) return;

      const query = val.toLowerCase();
      const matches: string[] = [];
      for (const icon of icons) {
        if (icon && icon.toLowerCase().includes(query)) {
          matches.push(icon);
          if (matches.length === 150) break;
        }
      }
      this.filteredIcons.set(matches);

      const hasEmoji = containsEmoji(val);

      if (hasEmoji) {
        const firstEmoji = extractFirstEmoji(val);

        if (firstEmoji) {
          this._lastSetValue = firstEmoji;
          this.formControl.setValue(firstEmoji);
          this.isEmoji.set(true);
        } else {
          this._lastSetValue = '';
          this.formControl.setValue('');
          this.isEmoji.set(false);
        }
      } else if (!val) {
        this._lastSetValue = '';
        this.formControl.setValue('');
        this.isEmoji.set(false);
      } else {
        this.isEmoji.set(false);
      }
    } catch (error) {
      if (request !== this._iconRequest || this._destroyRef.destroyed) return;
      Log.err('Failed to filter icons:', error);
      this.filteredIcons.set([]);
    }
  }

  onIconSelect(icon: string): void {
    ++this._iconRequest;
    this._lastSetValue = icon;
    this.formControl.setValue(icon);
    const emojiCheck = isSingleEmoji(icon);
    this.isEmoji.set(emojiCheck && !this.filteredIcons().includes(icon));
  }

  openEmojiPicker(): void {
    if (IS_ELECTRON) {
      window.ea.showEmojiPanel();
    }
  }

  onPaste(event: ClipboardEvent): void {
    event.preventDefault();

    const pastedText = event.clipboardData?.getData('text') || '';

    if (pastedText) {
      const firstEmoji = extractFirstEmoji(pastedText);

      if (firstEmoji && isSingleEmoji(firstEmoji)) {
        ++this._iconRequest;
        this._lastSetValue = firstEmoji;
        this.formControl.setValue(firstEmoji);
        this.isEmoji.set(true);
      }
    }
  }

  // onKeyDown(ev: KeyboardEvent): void {
  //   if (ev.key === 'Enter') {
  //     const ico = (ev as any)?.target?.value;
  //     if (this.filteredIcons.includes(ico)) {
  //       this.onIconSelect(ico);
  //     }
  //   }
  // }
}
