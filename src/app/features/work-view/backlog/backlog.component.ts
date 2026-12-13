import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TaskWithSubTasks } from '../../../features/tasks/task.model';
import { T } from '../../../t.const';
import { TaskListComponent } from '../../tasks/task-list/task-list.component';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'backlog',
  templateUrl: './backlog.component.html',
  styleUrls: ['./backlog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TaskListComponent, TranslatePipe],
})
export class BacklogComponent {
  readonly backlogTasks = input<TaskWithSubTasks[]>([]);
  readonly closeBacklog = output<void>();

  T: typeof T = T;
}
