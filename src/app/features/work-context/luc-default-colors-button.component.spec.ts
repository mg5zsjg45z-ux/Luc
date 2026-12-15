import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { LucDefaultColorsService } from './luc-default-colors';
import { LucDefaultColorsButtonComponent } from './luc-default-colors-button.component';

describe('LucDefaultColorsButtonComponent', () => {
  it('restores the default colors and says so', async () => {
    const colors = jasmine.createSpyObj<LucDefaultColorsService>(
      'LucDefaultColorsService',
      ['restore'],
    );
    colors.restore.and.resolveTo();
    const snack = jasmine.createSpyObj<SnackService>('SnackService', ['open']);
    await TestBed.configureTestingModule({
      imports: [
        LucDefaultColorsButtonComponent,
        NoopAnimationsModule,
      ],
      providers: [
        provideTranslateService(),
        { provide: LucDefaultColorsService, useValue: colors },
        { provide: SnackService, useValue: snack },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LucDefaultColorsButtonComponent);
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(colors.restore).toHaveBeenCalled();
    expect(snack.open).toHaveBeenCalledWith(
      jasmine.objectContaining({ msg: T.GCF.MISC.COLORS_RESTORED }),
    );
  });
});
