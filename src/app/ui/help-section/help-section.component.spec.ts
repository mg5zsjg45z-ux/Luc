import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { HelpSectionComponent } from './help-section.component';

describe('HelpSectionComponent', () => {
  let fixture: ComponentFixture<HelpSectionComponent>;
  const docsLink = (): HTMLAnchorElement | null =>
    fixture.nativeElement.querySelector('a.docs-link');

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HelpSectionComponent],
      providers: [provideTranslateService(), provideNoopAnimations()],
    });
    fixture = TestBed.createComponent(HelpSectionComponent);
  });

  it('renders nothing while closed', () => {
    fixture.componentRef.setInput('docsUrl', 'https://super-productivity.com/docs/x/');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.help-text')).toBeNull();
  });

  it('never links the upstream docs page, even when given one (Luc)', () => {
    fixture.componentRef.setInput('isShowHelp', true);
    fixture.componentRef.setInput(
      'docsUrl',
      'https://super-productivity.com/docs/reference/keyboard-shortcuts/',
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.help-text')).not.toBeNull();
    expect(docsLink()).toBeNull();
  });

  it('shows no docs link for a section without a docs page', () => {
    fixture.componentRef.setInput('isShowHelp', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.help-text')).not.toBeNull();
    expect(docsLink()).toBeNull();
  });
});
