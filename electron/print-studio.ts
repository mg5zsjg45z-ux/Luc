import { BrowserWindow, dialog, ipcMain } from 'electron';
import { writeFile } from 'node:fs/promises';
import { IPC } from './shared-with-frontend/ipc-events.const';
import { getWin } from './main-window';
import { assertMainFrameSender } from './ipc-sender-guard';
import { createPrintStudioWindow, isPrintStudioHtml } from './print-studio-window';

type PrintResult = 'success' | 'cancelled' | 'error';
let busy = false;

export const initPrintStudioIpc = (): void => {
  ipcMain.handle(
    IPC.PRINT_STUDIO_OUTPUT,
    async (event, request: unknown): Promise<PrintResult> => {
      assertMainFrameSender(event);
      if (event.sender !== getWin().webContents || busy) return 'error';
      if (!request || typeof request !== 'object') return 'error';
      const { html, action, paper, orientation } = request as {
        html?: unknown;
        action?: unknown;
        paper?: unknown;
        orientation?: unknown;
      };
      if (
        !isPrintStudioHtml(html) ||
        (action !== 'pdf' && action !== 'print') ||
        (paper !== 'A4' && paper !== 'A5' && paper !== 'Letter') ||
        (orientation !== 'portrait' && orientation !== 'landscape')
      ) return 'error';

      busy = true;
      let win: BrowserWindow | undefined;
      try {
        win = await createPrintStudioWindow(html);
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
          contents.print(
            { silent: false, printBackground: true, pageSize: paper, landscape: orientation === 'landscape' },
            (success, reason) =>
              resolve(success ? 'success' : /cancel/i.test(reason) ? 'cancelled' : 'error'),
          );
        });
      } catch {
        // Do not log document text, paths, or data URLs.
        return 'error';
      } finally {
        if (win && !win.isDestroyed()) win.destroy();
        busy = false;
      }
    },
  );
};
