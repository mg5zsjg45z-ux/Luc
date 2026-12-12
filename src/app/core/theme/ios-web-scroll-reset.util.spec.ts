import { startIosWebScrollReset } from './ios-web-scroll-reset.util';

describe('startIosWebScrollReset', () => {
  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  const fakeWin = (scrollY: number): any => ({
    scrollY,
    scrollX: 0,
    visualViewport: null,
    scrollTo: jasmine.createSpy('scrollTo'),
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  });

  it('scrolls back to the top after focus leaves a field', () => {
    const win = fakeWin(300);
    const stop = startIosWebScrollReset(document, win);
    document.dispatchEvent(new Event('focusout'));
    jasmine.clock().tick(400);
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
    stop();
  });

  it('does nothing when the page is already at the top', () => {
    const win = fakeWin(0);
    const stop = startIosWebScrollReset(document, win);
    document.dispatchEvent(new Event('focusout'));
    jasmine.clock().tick(400);
    expect(win.scrollTo).not.toHaveBeenCalled();
    stop();
  });
});
