import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { PluginUserPersistenceService } from '../../plugins/plugin-user-persistence.service';
import { DateService } from '../../core/date/date.service';
import { NutritionFood } from './nutrition.model';
import { NutritionService } from './nutrition.service';

describe('NutritionService', () => {
  let service: NutritionService;
  let persisted: { id: string; data: string }[];
  const date = '2026-12-12';
  const food: NutritionFood = {
    id: 'taco-test',
    name: 'Rice',
    kcal: 130,
    protein: 2.7,
    fat: 0.3,
    carbs: 28,
    fiber: 0.4,
    measures: [],
  };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  beforeEach(() => {
    persisted = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: Store, useValue: { select: () => of([]) } },
        {
          provide: PluginUserPersistenceService,
          useValue: {
            persistPluginUserData: (id: string, data: string) => {
              persisted.push({ id, data });
              return Promise.resolve();
            },
          },
        },
        { provide: DateService, useValue: { todayStr: () => date } },
      ],
    });
    service = TestBed.inject(NutritionService);
  });

  it('creates distinct UUIDs for new entries and keeps the monthly storage key', () => {
    service.addEntry(date, 'lunch', food, 100);
    service.addEntry(date, 'lunch', food, 100);
    const entries = service.getDay(date)?.meals?.lunch ?? [];
    expect(entries.length).toBe(2);
    expect(entries.every((entry) => uuid.test(entry.id))).toBeTrue();
    expect(entries[0].id).not.toBe(entries[1].id);
    expect(persisted.at(-1)?.id).toBe('luc-nutrition:log:2026-12');
  });

  it('preserves the custom food prefix and creates a UUID', () => {
    const custom = service.addCustomFood(food);
    expect(custom.id.startsWith('c')).toBeTrue();
    expect(uuid.test(custom.id.slice(1))).toBeTrue();
    expect(persisted.at(-1)?.id).toBe('luc-nutrition:foods');
  });

  it('does not overwrite a recorded weight with an invalid value', () => {
    service.setWeight(date, 75.5);
    for (const invalid of [NaN, Infinity, 0, 19, 401]) {
      service.setWeight(date, invalid);
    }
    expect(service.getDay(date)?.weightKg).toBe(75.5);
    expect(persisted.length).toBe(1);
    service.setWeight(date, undefined);
    expect(service.getDay(date)).toBeUndefined();
  });

  it('rejects non-finite and below-minimum meal quantities', () => {
    service.addEntry(date, 'lunch', food, Infinity);
    service.addEntry(date, 'lunch', food, 0.1);
    expect(service.getDay(date)).toBeUndefined();
    service.addEntry(date, 'lunch', food, 100);
    const entry = service.getDay(date)?.meals?.lunch?.[0];
    expect(entry).toBeDefined();
    service.setEntryGrams(date, 'lunch', entry!.id, Infinity);
    expect(service.getDay(date)?.meals?.lunch?.[0].grams).toBe(100);
    expect(persisted.length).toBe(1);
  });
});
