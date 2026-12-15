import { Routes } from '@angular/router';

import {
  ActiveWorkContextGuard,
  BoardRouteGuard,
  DefaultStartPageGuard,
  DonatePageGuard,
  FocusOverlayOpenGuard,
  ValidProjectIdGuard,
  ValidTagIdGuard,
  FeatureEnabledGuard,
} from './app.guard';

import { TagTaskPageComponent } from './pages/tag-task-page/tag-task-page.component';
import { openSearchPanelGuard } from './features/search/open-search-panel.guard';

export const APP_ROUTES: Routes = [
  // Eagerly loaded — this is the main view
  {
    path: 'tag/:id/tasks',
    component: TagTaskPageComponent,
    data: { page: 'tag-tasks' },
    canActivate: [ValidTagIdGuard, FocusOverlayOpenGuard],
  },
  // Tag sub-routes (worklog, history, summary, metrics)
  // Must appear after tag/:id/tasks so the more specific path matches first
  {
    path: 'tag/:id',
    canActivate: [ValidTagIdGuard],
    canActivateChild: [FocusOverlayOpenGuard],
    loadChildren: () => import('./routes/context.routes').then((m) => m.TAG_CHILD_ROUTES),
  },
  // Project routes (tasks, worklog, history, summary, metrics)
  // Shares route definitions (not eager history/metrics components) with tag routes.
  {
    path: 'project/:id',
    canActivate: [ValidProjectIdGuard],
    canActivateChild: [FocusOverlayOpenGuard],
    loadChildren: () =>
      import('./routes/context.routes').then((m) => m.PROJECT_CHILD_ROUTES),
  },
  // Load standalone pages independently; do not parse unrelated feature code on navigation.
  {
    path: 'config',
    loadComponent: () =>
      import('./routes/pages.routes').then((m) => m.ConfigPageComponent),
    data: { page: 'config' },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    // Opens the search panel over the current view (or the start page on a
    // fresh load) and cancels the navigation; kept for the nav items and old
    // bookmarks.
    path: 'search',
    children: [],
    canActivate: [openSearchPanelGuard],
  },
  {
    path: 'scheduled-list',
    loadComponent: () =>
      import('./pages/scheduled-list-page/scheduled-list-page.component').then(
        (m) => m.ScheduledListPageComponent,
      ),
    data: { page: 'scheduled-list' },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'planner',
    loadComponent: () =>
      import('./features/planner/planner.component').then((m) => m.PlannerComponent),
    data: {
      page: 'planner',
      preload: false,
      featureConfigKey: 'isPlannerEnabled',
    },
    canActivate: [FeatureEnabledGuard, FocusOverlayOpenGuard],
  },
  {
    path: 'schedule',
    loadComponent: () =>
      import('./features/schedule/schedule/schedule.component').then(
        (m) => m.ScheduleComponent,
      ),
    data: {
      page: 'schedule',
      preload: false,
      featureConfigKey: 'isSchedulerEnabled',
    },
    canActivate: [FeatureEnabledGuard, FocusOverlayOpenGuard],
  },
  {
    path: 'boards',
    loadComponent: () =>
      import('./features/boards/boards.component').then((m) => m.BoardsComponent),
    data: {
      page: 'boards',
      preload: false,
      featureConfigKey: 'isBoardsEnabled',
    },
    canActivate: [FeatureEnabledGuard, FocusOverlayOpenGuard, BoardRouteGuard],
  },
  {
    path: 'boards/:boardId',
    loadComponent: () =>
      import('./features/boards/boards.component').then((m) => m.BoardsComponent),
    data: {
      page: 'boards',
      preload: false,
      featureConfigKey: 'isBoardsEnabled',
    },
    canActivate: [FeatureEnabledGuard, FocusOverlayOpenGuard, BoardRouteGuard],
  },
  {
    path: 'habits',
    loadComponent: () =>
      import('./pages/habit-page/habit-page.component').then((m) => m.HabitPageComponent),
    data: {
      page: 'habits',
      preload: false,
      featureConfigKey: 'isHabitsEnabled',
    },
    canActivate: [FeatureEnabledGuard, FocusOverlayOpenGuard],
  },
  // Keep expensive feature pages out of the startup preload pass. They load
  // on first use and Angular caches the loaded component for later visits.
  {
    path: 'nutrition',
    loadComponent: () =>
      import('./features/nutrition/nutrition-page.component').then(
        (m) => m.NutritionPageComponent,
      ),
    data: { page: 'nutrition', preload: false },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'notes',
    loadComponent: () =>
      import('./features/notes-vault/notes-vault-page.component').then(
        (m) => m.NotesVaultPageComponent,
      ),
    data: { page: 'notes', preload: false },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'financas',
    loadComponent: () =>
      import('./features/finance/finance-page.component').then(
        (m) => m.FinancePageComponent,
      ),
    data: { page: 'financas', preload: false },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'stats',
    loadComponent: () =>
      import('./features/stats/stats-page.component').then(
        (m) => m.StatsPageComponent,
      ),
    data: { page: 'stats', preload: false },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'archived-projects',
    loadComponent: () =>
      import('./pages/archived-projects-page/archived-projects-page.component').then(
        (m) => m.ArchivedProjectsPageComponent,
      ),
    data: { page: 'archived-projects', preload: false },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'donate',
    loadComponent: () =>
      import('./pages/donate-page/donate-page.component').then(
        (m) => m.DonatePageComponent,
      ),
    data: {
      page: 'donate',
      preload: false,
      featureConfigKey: 'isDonatePageEnabled',
    },
    canActivate: [DonatePageGuard, FeatureEnabledGuard, FocusOverlayOpenGuard],
  },
  {
    path: 'contrast-test',
    loadComponent: () =>
      import('./pages/contrast-test/contrast-test.component').then(
        (m) => m.ContrastTestComponent,
      ),
    data: { page: 'contrast-test', preload: false },
  },
  {
    path: 'plugins/:pluginId/index',
    loadComponent: () =>
      import('./plugins/ui/plugin-index/plugin-index.component').then(
        (m) => m.PluginIndexComponent,
      ),
    data: { page: 'plugin-index', preload: false },
    canActivate: [FocusOverlayOpenGuard],
  },
  {
    path: 'active/:subPageType',
    canActivate: [ActiveWorkContextGuard, FocusOverlayOpenGuard],
    loadComponent: () =>
      import('./routes/pages.routes').then((m) => m.ConfigPageComponent),
  },
  {
    path: 'active/:subPageType/:param',
    canActivate: [ActiveWorkContextGuard, FocusOverlayOpenGuard],
    loadComponent: () =>
      import('./routes/pages.routes').then((m) => m.ConfigPageComponent),
  },
  {
    path: 'active',
    canActivate: [ActiveWorkContextGuard, FocusOverlayOpenGuard],
    loadComponent: () =>
      import('./routes/pages.routes').then((m) => m.ConfigPageComponent),
  },
  // Wildcard — redirects to default start page
  {
    path: '**',
    canActivate: [DefaultStartPageGuard],
    component: TagTaskPageComponent,
  },
];
