import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TaskService } from '../tasks/task.service';
import { createStandaloneReminder, changeStandaloneReminder } from './standalone-reminder';
import { StandaloneReminderTaskService } from './standalone-reminder-task.service';

describe('StandaloneReminderTaskService', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const reminder = createStandaloneReminder('one', {
    title: 'Water @tomorrow #personal',
    scheduledAt: now + 60000,
    timeZone: 'UTC',
  });
  let service: StandaloneReminderTaskService;
  let tasks: jasmine.SpyObj<TaskService>;

  beforeEach(() => {
    spyOn(Date, 'now').and.returnValue(now);
    tasks = jasmine.createSpyObj('TaskService', ['add', 'getByIdOnce$']);
    tasks.add.and.returnValue('task-id');
    tasks.getByIdOnce$.and.returnValue(of({ id: 'task-id' } as ReturnType<TaskService['createNewTaskWithDefaults']>));
    TestBed.configureTestingModule({ providers: [{ provide: TaskService, useValue: tasks }] });
    service = TestBed.inject(StandaloneReminderTaskService);
  });

  it('creates a normal scheduled task with literal title without changing the reminder', async () => {
    const original = { ...reminder };
    expect(await service.create(reminder)).toBe('task-id');
    expect(tasks.add).toHaveBeenCalledOnceWith(
      reminder.title, false, { dueDay: undefined, dueWithTime: reminder.scheduledAt }, false, true,
    );
    expect(reminder).toEqual(original);
  });

  it('does not introduce overdue dates or copy snooze times', async () => {
    await service.create({ ...reminder, scheduledAt: now - 1, alertAt: now + 60000 });
    expect(tasks.add).toHaveBeenCalledOnceWith(
      reminder.title, false, { dueDay: undefined, dueWithTime: undefined }, false, true,
    );
  });

  it('refuses history entries without creating a task', async () => {
    const resolved = changeStandaloneReminder(reminder, 0, { type: 'confirm' }, now);
    await expectAsync(service.create(resolved)).toBeRejected();
    expect(tasks.add).not.toHaveBeenCalled();
  });

  it('reports a rejected task action instead of reporting success', async () => {
    tasks.getByIdOnce$.and.returnValue(of(undefined as unknown as ReturnType<TaskService['createNewTaskWithDefaults']>));
    await expectAsync(service.create(reminder)).toBeRejected();
  });
});
