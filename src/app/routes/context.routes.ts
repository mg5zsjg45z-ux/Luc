import { Routes } from '@angular/router';

const SHARED_CONTEXT_ROUTES: Routes = [
  {
    path: 'history',
    loadComponent: () =>
      import('../features/history/history.component').then((m) => m.HistoryComponent),
    data: { page: 'history', preload: false },
  },
  // legacy routes: both old pages now redirect to the unified History view
  {
    path: 'worklog',
    loadComponent: () =>
      import('../features/history/history.component').then((m) => m.HistoryComponent),
    data: { page: 'history', preload: false },
  },
  {
    path: 'quick-history',
    loadComponent: () =>
      import('../features/history/history.component').then((m) => m.HistoryComponent),
    data: { page: 'history', preload: false },
  },
  {
    path: 'daily-summary',
    loadComponent: () =>
      import('../pages/daily-summary/daily-summary.component').then(
        (m) => m.DailySummaryComponent,
      ),
    data: { page: 'daily-summary', preload: false },
  },
  {
    path: 'daily-summary/:dayStr',
    loadComponent: () =>
      import('../pages/daily-summary/daily-summary.component').then(
        (m) => m.DailySummaryComponent,
      ),
    data: { page: 'daily-summary', preload: false },
  },
  {
    path: 'metrics',
    loadComponent: () =>
      import('../pages/metric-page/metric-page.component').then((m) => m.MetricPageComponent),
    data: { page: 'metrics', preload: false },
  },
];

export const TAG_CHILD_ROUTES: Routes = [...SHARED_CONTEXT_ROUTES];

export const PROJECT_CHILD_ROUTES: Routes = [
  {
    path: 'tasks',
    loadComponent: () =>
      import('../pages/project-task-page/project-task-page.component').then(
        (m) => m.ProjectTaskPageComponent,
      ),
    data: { page: 'project-tasks' },
  },
  ...SHARED_CONTEXT_ROUTES,
];
