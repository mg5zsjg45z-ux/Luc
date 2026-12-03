import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';

/**
 * Only the app's top-level page may use sensitive IPC (e.g. the local REST API
 * token). Calls from sub-frames, such as plugin iframes, are refused.
 */
export const assertMainFrameSender = (event: IpcMainEvent | IpcMainInvokeEvent): void => {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('IPC call not allowed from this frame');
  }
};
