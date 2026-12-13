import { BrowserWindow, session } from 'electron';
import { assertSecureWebPreferences } from './web-preferences-guard';

const MAX_HTML_BYTES = 1024 * 1024;
const PARTITION = 'luc-print-studio';

export const isPrintStudioHtml = (html: unknown): html is string =>
  typeof html === 'string' &&
  html.startsWith('<!doctype html>') &&
  Buffer.byteLength(html, 'utf8') <= MAX_HTML_BYTES;

/** Callers own the returned window and must destroy it. This session is
 * memory-only and allows only the one initial document, never subresources. */
export const createPrintStudioWindow = async (html: string): Promise<BrowserWindow> => {
  if (!isPrintStudioHtml(html)) throw new Error('Invalid print document');
  const isolatedSession = session.fromPartition(PARTITION, { cache: false });
  const policy =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">';
  const document = html.replace(/^<!doctype html>/, '');
  const url =
    'data:text/html;charset=utf-8;base64,' +
    Buffer.from('<!doctype html>' + policy + document, 'utf8').toString('base64');
  isolatedSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: details.url !== url || details.resourceType !== 'mainFrame' });
  });
  isolatedSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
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
  const win = new BrowserWindow({ show: false, webPreferences });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-redirect', (event) => event.preventDefault());
  win.once('closed', () => {
    isolatedSession.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }));
  });
  try {
    await win.loadURL(url);
    return win;
  } catch {
    if (!win.isDestroyed()) win.destroy();
    throw new Error('Print document unavailable');
  }
};
