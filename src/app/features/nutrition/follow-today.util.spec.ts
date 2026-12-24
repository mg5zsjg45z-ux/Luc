import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { followToday } from './follow-today.util';

describe('followToday', () => {
  it('vai para o novo dia só quem estava em hoje', () => {
    const today = signal('2026-12-04');
    const onToday = signal('2026-12-04');
    const onOther = signal('2026-12-01');
    TestBed.runInInjectionContext(() => {
      followToday(today, onToday);
      followToday(today, onOther);
    });
    TestBed.tick();
    today.set('2026-12-05');
    TestBed.tick();
    expect(onToday()).toBe('2026-12-05');
    expect(onOther()).toBe('2026-12-01');
  });
});
