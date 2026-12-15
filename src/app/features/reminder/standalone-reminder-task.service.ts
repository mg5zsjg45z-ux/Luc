import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TaskService } from '../tasks/task.service';
import { StandaloneReminder } from './standalone-reminder';

/** Explicit, non-destructive handoff to the native task store. */
@Injectable({ providedIn: 'root' })
export class StandaloneReminderTaskService {
  private readonly _tasks = inject(TaskService);

  async create(item: StandaloneReminder): Promise<string> {
    if (item.status !== 'scheduled' && item.status !== 'paused') {
      throw new Error('Only active reminders can create tasks');
    }
    const id = this._tasks.add(
      item.title,
      false,
      {
        dueDay: undefined,
        dueWithTime: item.scheduledAt > Date.now() ? item.scheduledAt : undefined,
      },
      false,
      true,
    );
    // TaskService.add returns an id even if the reducer rejects the action.
    const task = await firstValueFrom(this._tasks.getByIdOnce$(id));
    if (!task) throw new Error('Task was not created');
    return id;
  }
}
