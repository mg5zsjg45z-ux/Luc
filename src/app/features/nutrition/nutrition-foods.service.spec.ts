import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  normalizeFoodSearch,
  NutritionFoodsService,
  rowToFood,
  scoreFood,
} from './nutrition-foods.service';
import { TACO_CATEGORIES, TACO_ROWS } from './nutrition-foods.data';
import { NutritionFood } from './nutrition.model';
import { NutritionService } from './nutrition.service';

describe('nutrition-foods.service', () => {
  describe('normalizeFoodSearch', () => {
    it('remove acentos, pontuação e espaços extras', () => {
      expect(normalizeFoodSearch('  Feijão,   CARIOCA! ')).toBe('feijao carioca');
    });

    it('mantém % e números', () => {
      expect(normalizeFoodSearch('Leite 2% gordura')).toBe('leite 2% gordura');
    });
  });

  describe('scoreFood', () => {
    it('retorna null quando alguma palavra não aparece', () => {
      expect(scoreFood('arroz integral cozido', ['arroz', 'frito'])).toBeNull();
    });

    it('prefere início de palavra a trecho no meio', () => {
      const inicio = scoreFood('arroz integral', ['integral'])!;
      const meio = scoreFood('xintegral', ['integral'])!;
      expect(inicio).toBeLessThan(meio);
    });
  });

  describe('rowToFood', () => {
    it('mapeia a linha para o alimento', () => {
      const row = TACO_ROWS[0];
      const food = rowToFood(row);
      expect(food.id).toBe(row[0]);
      expect(food.name).toBe(row[2]);
      expect(food.kcal).toBe(row[3]);
    });
  });

  describe('dados TACO', () => {
    it('toda linha aponta para uma categoria existente e tem id único', () => {
      const ids = new Set<string>();
      for (const row of TACO_ROWS) {
        expect(TACO_CATEGORIES[row[1]]).toBeDefined();
        expect(ids.has(row[0])).toBe(false);
        ids.add(row[0]);
      }
    });
  });

  describe('NutritionFoodsService', () => {
    const custom: NutritionFood = {
      id: 'custom-1',
      categoryId: 11,
      name: 'Arroz da vovó',
      kcal: 100,
      protein: 1,
      fat: 1,
      carbs: 1,
      fiber: 1,
      measures: [],
      isCustom: true,
    } as NutritionFood;
    let service: NutritionFoodsService;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [
          { provide: NutritionService, useValue: { customFoods: signal([custom]) } },
        ],
      });
      service = TestBed.inject(NutritionFoodsService);
    });

    it('devolve lista vazia para busca vazia', () => {
      expect(service.search('   ')).toEqual([]);
    });

    it('acha alimentos sem depender de acentos e respeita o limite', () => {
      const result = service.search('ARROZ', 5);
      expect(result.length).toBe(5);
    });

    it('coloca o alimento próprio antes em empate', () => {
      expect(service.search('arroz')[0].id).toBe('custom-1');
    });

    it('getById acha alimento TACO e próprio', () => {
      expect(service.getById(TACO_ROWS[0][0])?.name).toBe(TACO_ROWS[0][2]);
      expect(service.getById('custom-1')?.name).toBe('Arroz da vovó');
      expect(service.getById('nao-existe')).toBeUndefined();
    });
  });
});
