import { Injectable, signal } from '@angular/core';

/**
 * Real "tela cheia" for the whole Luc window (hides the Windows title bar and
 * taskbar, like F11). Uses the standard Fullscreen API, which Electron supports.
 */
@Injectable({ providedIn: 'root' })
export class WindowFullscreenService {
  private readonly _isFullscreen = signal(!!document.fullscreenElement);
  readonly isFullscreen = this._isFullscreen.asReadonly();

  constructor() {
    document.addEventListener('fullscreenchange', () => {
      this._isFullscreen.set(!!document.fullscreenElement);
    });
  }

  async toggle(): Promise<void> {
    await (this._isFullscreen() ? this.exit() : this.enter());
  }

  /** Pass an element to show only that part of the app (the rest stays hidden). */
  async enter(element: HTMLElement = document.documentElement): Promise<void> {
    if (document.fullscreenElement) return;
    try {
      await element.requestFullscreen();
    } catch {
      // Not allowed (e.g. no user gesture): the in-app layout still works.
    }
  }

  async exit(): Promise<void> {
    if (!document.fullscreenElement) return;
    try {
      await document.exitFullscreen();
    } catch {
      // Already left.
    }
  }
}
