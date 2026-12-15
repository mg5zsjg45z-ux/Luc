import { APP_ROUTES } from './app.routes';
import { PROJECT_CHILD_ROUTES, TAG_CHILD_ROUTES } from './routes/context.routes';

describe('Navigation loading policy', () => {
  it('keeps heavy feature pages out of background preloading', () => {
    for (const path of [
      'planner',
      'schedule',
      'boards',
      'boards/:boardId',
      'habits',
      'nutrition',
      'notes',
      'financas',
      'stats',
      'plugins/:pluginId/index',
    ]) {
      const route = APP_ROUTES.find((candidate) => candidate.path === path);
      expect(route?.loadComponent).withContext(path).toBeDefined();
      expect(route?.data?.['preload']).withContext(path).toBeFalse();
    }
  });

  it('loads history, summaries and metrics only when requested', () => {
    for (const routes of [TAG_CHILD_ROUTES, PROJECT_CHILD_ROUTES]) {
      for (const path of [
        'history',
        'worklog',
        'quick-history',
        'daily-summary',
        'daily-summary/:dayStr',
        'metrics',
      ]) {
        const route = routes.find((candidate) => candidate.path === path);
        expect(route?.component).withContext(path).toBeUndefined();
        expect(route?.loadComponent).withContext(path).toBeDefined();
        expect(route?.data?.['preload']).withContext(path).toBeFalse();
      }
    }
  });

  it('still warms the common task routes', () => {
    const today = APP_ROUTES.find((route) => route.path === 'tag/:id/tasks');
    const project = PROJECT_CHILD_ROUTES.find((route) => route.path === 'tasks');
    const scheduled = APP_ROUTES.find((route) => route.path === 'scheduled-list');
    expect(today?.component).toBeDefined();
    expect(project?.loadComponent).toBeDefined();
    expect(project?.data?.['preload']).not.toBeFalse();
    expect(scheduled?.loadComponent).toBeDefined();
    expect(scheduled?.data?.['preload']).not.toBeFalse();
  });
});
