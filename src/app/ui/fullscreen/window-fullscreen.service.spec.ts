import { TestBed } from '@angular/core/testing';
import { WindowFullscreenService } from './window-fullscreen.service';

describe('WindowFullscreenService', () => {
  let service: WindowFullscreenService;
  let fullscreenEl: Element | null;

  beforeEach(() => {
    fullscreenEl = null;
    spyOnProperty(document, 'fullscreenElement', 'get').and.callFake(() => fullscreenEl);
    spyOn(document.documentElement, 'requestFullscreen').and.callFake(async () => {
      fullscreenEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    spyOn(document, 'exitFullscreen').and.callFake(async () => {
      fullscreenEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    service = TestBed.inject(WindowFullscreenService);
  });

  it('enters and leaves fullscreen and tracks the state', async () => {
    expect(service.isFullscreen()).toBe(false);
    await service.toggle();
    expect(service.isFullscreen()).toBe(true);
    await service.toggle();
    expect(service.isFullscreen()).toBe(false);
  });

  it('knows the state right after entering, even before fullscreenchange fires', async () => {
    (document.documentElement.requestFullscreen as jasmine.Spy).and.callFake(async () => {
      fullscreenEl = document.documentElement;
    });
    await service.enter();
    expect(service.isFullscreen()).toBe(true);
  });

  it('does not throw when the browser refuses fullscreen', async () => {
    (document.documentElement.requestFullscreen as jasmine.Spy).and.rejectWith(
      new Error('denied'),
    );
    await expectAsync(service.enter()).toBeResolved();
    expect(service.isFullscreen()).toBe(false);
  });
});
