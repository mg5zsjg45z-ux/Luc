import { transition, trigger } from '@angular/animations';
import { STANDARD_LIST_ANI } from '../../../ui/animations/standard-list.ani';

// Staggering 40 ms per row would keep large lists animating for seconds.
// Keep the existing transition for ordinary lists and skip it for large ones.
export const MAX_ANIMATED_TASK_LIST_SIZE = 30;

export const taskListAnimation = trigger('taskList', [
  transition(':increment, :decrement', STANDARD_LIST_ANI),
  transition('* <=> ALWAYS', STANDARD_LIST_ANI),
  transition('* <=> BLOCK', []),
]);
