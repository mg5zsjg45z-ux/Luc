import { contextBridge, ipcRenderer } from 'electron';

const subscribe = <T>(channel: string, callback: (data: T) => void): (() => void) => {
  const listener = (_event: Electron.IpcRendererEvent, data: T): void => callback(data);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
};

contextBridge.exposeInMainWorld('taskWidgetAPI', {
  showMainWindow: () => {
    ipcRenderer.send('task-widget-show-main-window');
  },
  toggleCollapse: () => {
    ipcRenderer.send('task-widget-toggle-collapse');
  },
  hide: () => {
    ipcRenderer.send('task-widget-hide');
  },
  openSettings: () => {
    ipcRenderer.send('task-widget-open-settings');
  },
  onUpdateDisplay: (callback: (data: unknown) => void) =>
    subscribe('update-display', callback),
  togglePlay: () => {
    ipcRenderer.send('task-widget-toggle-play');
  },
  onUpdateContent: (callback: (data: unknown) => void) =>
    subscribe('update-content', callback),
  onUpdateUpcoming: (callback: (data: unknown) => void) =>
    subscribe('update-upcoming', callback),
  onUpdateTheme: (callback: (data: unknown) => void) =>
    subscribe('update-theme', callback),
  onUpdateOpacity: (callback: (opacity: number) => void) =>
    subscribe('update-opacity', callback),
});
