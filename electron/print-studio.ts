import { BrowserWindow, dialog, ipcMain, session } from 'electron';
import { writeFile } from 'node:fs/promises';
import { IPC } from './shared-with-frontend/ipc-events.const';
import { getWin } from './main-window';
import { assertMainFrameSender } from './ipc-sender-guard';
import { assertSecureWebPreferences } from './web-preferences-guard';

type PrintResult = 'success' | 'cancelled' | 'error';
const MAX_HTML_BYTES = 2 * 1024 * 1024;
let busy = false;

/** Dedicated, memory-only session. Never load arbitrary network or local files,
 * never run scripts, and never expose the app preload or its capabilities. */
export const initPrintStudioIpc = (): void => {
  ipcMain.handle(IPC.PRINT_STUDIO_OUTPUT, async (event, request: unknown): Promise<PrintResult> => {
    assertMainFrameSender(event);
    if (event.sender !== getWin().webContents || busy) return 'error';
    if (!request || typeof request !== 'object') return 'error';
    const { html, action } = request as { html?: unknown; action?: unknown };
    if (typeof html !== 'string' || Buffer.byteLength(html) > MAX_HTML_BYTES ||
        (action !== 'pdf' && action !== 'print')) return 'error';

    busy = true;
    let win: BrowserWindow | undefined;
    try {
      const isolatedSession = session.fromPartition('luc-print-studio', { cache: false });
      // Place a policy before any supplied markup as an independent trust boundary.
      const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">';
      const document = html.replace(/^<!doctype html>/i, '');
      const url = 'data:text/html;charset=utf-8;base64,' +
        Buffer.from('<!doctype html>' + policy + document, 'utf8').toString('base64');
      isolatedSession.webRequest.onBeforeRequest((details, callback) => {
        callback({ cancel: details.url !== url || details.resourceType !== 'mainFrame' });
      });
      isolatedSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      isolatedSession.setPermissionCheckHandler(() => false);
      const webPreferences = {
        session: isolatedSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        javascript: false,
        webSecurity: true,
        webviewTag: false,
      };
      assertSecureWebPreferences(webPreferences, 'print-studio');
      win = new BrowserWindow({ show: false, webPreferences });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (ev) => ev.preventDefault());
      win.webContents.on('will-redirect', (ev) => ev.preventDefault());
      await win.loadURL(url);
      if (action === 'pdf') {
        const result = await dialog.showSaveDialog(getWin(), {
          defaultPath: 'Luc-planner.pdf',
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (result.canceled || !result.filePath) return 'cancelled';
        const data = await win.webContents.printToPDF({
          preferCSSPageSize: true,
          printBackground: true,
        });
        await writeFile(result.filePath, data);
        return 'success';
      }
      const contents = win.webContents;
      return await new Promise<PrintResult>((resolve) => {
        contents.print({ silent: false, printBackground: true }, (success, reason) =>
          resolve(success ? 'success' : /cancel/i.test(reason) ? 'cancelled' : 'error'),
        );
      });
    } catch {
      // Do not log document text, paths, or data URLs.
      return 'error';
    } finally {
      if (win && !win.isDestroyed()) win.destroy();
      session.fromPartition('luc-print-studio').webRequest.onBeforeRequest(null);
      busy = false;
    }
  });
};
