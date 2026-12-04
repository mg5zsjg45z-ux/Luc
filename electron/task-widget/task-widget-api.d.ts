declare global {
  interface TaskWidgetContentData {
    title: string;
    time: string;
    mode: 'pomodoro' | 'focus' | 'task' | 'idle';
    /** false while nothing is being tracked; title then shows the last task */
    isRunning: boolean;
  }

  interface TaskWidgetUpcomingItem {
    title: string;
    dueWithTime: number;
  }

  interface TaskWidgetDisplayData {
    showAssistant: boolean;
    showNext: boolean;
    collapsed: boolean;
  }

  interface TaskWidgetThemeColors {
    primary: string;
    contrast: string;
    accent: string;
    accentContrast: string;
  }

  interface TaskWidgetAPI {
    onUpdateTheme: (callback: (colors: TaskWidgetThemeColors) => void) => () => void;
    showMainWindow: () => void;
    toggleCollapse: () => void;
    hide: () => void;
    openSettings: () => void;
    onUpdateDisplay: (callback: (data: TaskWidgetDisplayData) => void) => () => void;
    togglePlay: () => void;
    onUpdateContent: (callback: (data: TaskWidgetContentData) => void) => () => void;
    onUpdateUpcoming: (callback: (items: TaskWidgetUpcomingItem[]) => void) => () => void;
    onUpdateOpacity: (callback: (opacity: number) => void) => () => void;
  }

  interface Window {
    taskWidgetAPI: TaskWidgetAPI;
  }
}

export {};
