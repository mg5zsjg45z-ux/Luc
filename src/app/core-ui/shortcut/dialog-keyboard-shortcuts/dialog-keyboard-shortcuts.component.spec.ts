import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DialogKeyboardShortcutsComponent } from './dialog-keyboard-shortcuts.component';
import { GlobalConfigService } from '../../../features/config/global-config.service';
import { PluginBridgeService } from '../../../plugins/plugin-bridge.service';
import { PluginShortcutCfg } from '../../../plugins/plugin-api.model';
import { T } from '../../../t.const';

describe('DialogKeyboardShortcutsComponent', () => {
  const setup = (
    keyboard: Record<string, string | null>,
    shortcuts: PluginShortcutCfg[] = [],
  ): DialogKeyboardShortcutsComponent => {
    TestBed.configureTestingModule({
      providers: [
        { provide: GlobalConfigService, useValue: { cfg: signal({ keyboard }) } },
        { provide: PluginBridgeService, useValue: { shortcuts: signal(shortcuts) } },
      ],
    });
    return TestBed.runInInjectionContext(() => new DialogKeyboardShortcutsComponent());
  };

  it('should use the h3 heading for the task section and skip the info paragraph', () => {
    const rows = setup({ taskEditTitle: 'Enter' }).rows();

    expect(rows).toEqual([
      { heading: T.GCF.KEYBOARD.TASK_SHORTCUTS },
      { label: T.GCF.KEYBOARD.TASK_EDIT_TITLE, combo: 'Enter' },
    ]);
  });

  it('should include the showHelp shortcut', () => {
    const rows = setup({ showHelp: '?' }).rows();

    expect(rows).toContain({ label: T.GCF.KEYBOARD.SHOW_HELP, combo: '?' });
  });

  it('flags app and plugin shortcuts with the same modifiers in different order', () => {
    const rows = setup(
      {
        addNewTask: 'Ctrl+Shift+A',
        'plugin_my-plugin:doIt': 'shift+ctrl+a',
        taskEditTitle: 'Ctrl+Shift+A',
      },
      [{ pluginId: 'my-plugin', id: 'doIt', label: 'Do it', onExec: () => undefined }],
    ).rows();

    expect(rows).toContain({
      label: T.GCF.KEYBOARD.ADD_NEW_TASK,
      combo: 'Ctrl+Shift+A',
      conflicts: ['Do it (my-plugin)'],
    });
    expect(rows).toContain({
      label: 'Do it (my-plugin)',
      combo: 'shift+ctrl+a',
      conflicts: [T.GCF.KEYBOARD.ADD_NEW_TASK],
    });
    expect(rows).toContain({
      label: T.GCF.KEYBOARD.TASK_EDIT_TITLE,
      combo: 'Ctrl+Shift+A',
    });
  });

  it('distinguishes a literal plus from other keys', () => {
    const rows = setup({
      addNewTask: 'Ctrl++',
      addNewNote: 'ctrl++',
      addNewProject: 'Ctrl+-',
    }).rows();

    expect(rows).toContain({
      label: T.GCF.KEYBOARD.ADD_NEW_TASK,
      combo: 'Ctrl++',
      conflicts: [T.GCF.KEYBOARD.ADD_NEW_NOTE],
    });
    expect(rows).toContain({
      label: T.GCF.KEYBOARD.ADD_NEW_PROJECT,
      combo: 'Ctrl+-',
    });
  });

  it('should include registered plugin shortcuts', () => {
    const pluginKey = 'plugin_my-plugin:doIt';
    const rows = setup({ [pluginKey]: 'Ctrl+P' }, [
      { pluginId: 'my-plugin', id: 'doIt', label: 'Do it', onExec: () => undefined },
    ]).rows();

    expect(rows).toEqual([
      { heading: T.GCF.KEYBOARD.PLUGIN_SHORTCUTS },
      { label: 'Do it (my-plugin)', combo: 'Ctrl+P' },
    ]);
  });
});
