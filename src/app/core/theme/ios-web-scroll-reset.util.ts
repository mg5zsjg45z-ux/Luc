/**
 * iOS Safari and the installed PWA (no Capacitor) scroll the whole page up to
 * keep a focused field above the keyboard, and often leave it scrolled after the
 * keyboard closes. The fixed bottom bar then sits where it is drawn but its
 * touch area is stale, so the buttons stop answering. Putting the page back at
 * the top as soon as no field is focused fixes both.
 *
 * Returns a cleanup function.
 */
export const startIosWebScrollReset = (
  doc: Document,
  win: Window & typeof globalThis = window,
): (() => void) => {
  let timer: number | null = null;

  const reset = (): void => {
    timer = null;
    const active = doc.activeElement as HTMLElement | null;
    const isTyping =
      !!active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable);
    if (isTyping) {
      return;
    }
    const vv = win.visualViewport;
    if (win.scrollY !== 0 || win.scrollX !== 0 || (vv && vv.offsetTop > 0)) {
      win.scrollTo(0, 0);
    }
  };

  const schedule = (): void => {
    if (timer !== null) {
      win.clearTimeout(timer);
    }
    // After the keyboard animation (~250ms) has finished.
    timer = win.setTimeout(reset, 350);
  };

  doc.addEventListener('focusout', schedule, { passive: true });
  win.visualViewport?.addEventListener('resize', schedule, { passive: true });
  return (): void => {
    doc.removeEventListener('focusout', schedule);
    win.visualViewport?.removeEventListener('resize', schedule);
    if (timer !== null) {
      win.clearTimeout(timer);
    }
  };
};
