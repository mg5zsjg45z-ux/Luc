import {
  ConfigFormSection,
  LimitedFormlyFieldConfig,
  TaskWidgetConfig,
} from '../global-config.model';
import { T } from '../../../t.const';

export const TASK_WIDGET_FORM_CFG: ConfigFormSection<TaskWidgetConfig> = {
  title: T.GCF.TASK_WIDGET.TITLE,
  key: 'taskWidget',
  isElectronOnly: true,
  items: [
    {
      key: 'isEnabled',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.IS_ENABLED,
      },
    },
    {
      key: 'isAlwaysShow',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.IS_ALWAYS_SHOW,
      },
    },
    {
      key: 'isAlwaysOnTop',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.IS_ALWAYS_ON_TOP,
      },
    },
    {
      key: 'isShowAssistant',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.IS_SHOW_ASSISTANT,
      },
    },
    {
      key: 'isShowNext',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.IS_SHOW_NEXT,
      },
    },
    {
      key: 'isCollapsed',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.IS_COLLAPSED,
      },
    },
    {
      key: 'size',
      type: 'select',
      templateOptions: {
        label: T.GCF.TASK_WIDGET.SIZE,
        options: [
          { label: T.GCF.TASK_WIDGET.SIZE_SMALL, value: 'small' },
          { label: T.GCF.TASK_WIDGET.SIZE_NORMAL, value: 'normal' },
          { label: T.GCF.TASK_WIDGET.SIZE_LARGE, value: 'large' },
        ],
      },
    },
    {
      key: 'opacity',
      type: 'slider',
      templateOptions: {
        type: 'number',
        min: 10,
        max: 100,
        label: T.GCF.TASK_WIDGET.OPACITY,
      },
    },
  ] as LimitedFormlyFieldConfig<TaskWidgetConfig>[],
};
