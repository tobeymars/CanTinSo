import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import { buildNutritionSnapshot } from './dish-nutrition-calculator';

const reference = {
  code: 'MOH-3958-QD-BYT-2025-APPENDIX-7-V1',
  title: 'Phụ lục 7', documentNo: '3958/QD-BYT', appendix: '7',
  sourceUrl: 'https://example.test/reference', effectiveAt: new Date('2025-01-01T00:00:00Z'),
};
function item(overrides: Record<string, unknown> = {}) {
  return {
    id: 'i-1', code: 'RICE', name: 'Gạo', unit: 'g',
    nutritionProfiles: [{
      sourceRowNo: 1, sourceCategory: 'Ngũ cốc',
      edibleRatePercent: new Prisma.Decimal(80),
      energyKcal: new Prisma.Decimal(350), proteinG: new Prisma.Decimal(7),
      fatG: new Prisma.Decimal(1), carbohydrateG: new Prisma.Decimal(78),
      fiberG: new Prisma.Decimal(1), calciumMg: new Prisma.Decimal(10),
      ironMg: new Prisma.Decimal(2), zincMg: new Prisma.Decimal(1),
      vitaminARaeMcg: new Prisma.Decimal(0), nutritionReference: reference,
      ...overrides,
    }],
  };
}
const recipe = (quantity: number, unitCode: string, ingredientId = 'i-1') =>
  [{ingredientId, quantity, unitCode}];

test('Annex 7 is calculated per 100g edible portion, not gross weight', () => {
  const result = buildNutritionSnapshot(recipe(200, 'g'), [item()]);
  assert.equal(result.calculationMethod, 'ANNEX_7_PER_100G_EDIBLE_PORTION');
  assert.deepEqual(result.totals, {
    energyKcal: 560, proteinG: 11.2, fatG: 1.6, carbohydrateG: 124.8,
    fiberG: 1.6, calciumMg: 16, ironMg: 3.2, zincMg: 1.6, vitaminARaeMcg: 0,
  });
  assert.deepEqual(result.coverage, {
    ingredientCount: 1, calculatedCount: 1,
    missingProfileCount: 0, unsupportedUnitCount: 0, recipeReady: true, complete: true,
  });
  assert.equal(result.ingredients[0].grossWeightG, 200);
  assert.equal(result.ingredients[0].edibleWeightG, 160);
  assert.deepEqual(result.warnings, []);
});

test('grams, kilograms and milligrams give equivalent results', () => {
  const catalog = [item()];
  for (const [quantity, unit] of [[200, 'g'], [0.2, 'kg'], [200000, 'mg']] as const) {
    const result = buildNutritionSnapshot(recipe(quantity, unit), catalog);
    assert.equal((result.totals as Record<string, number>).energyKcal, 560);
    assert.equal(result.coverage.complete, true);
  }
});

test('missing nutrition profiles preserve missing coverage instead of inventing nutrients', () => {
  const result = buildNutritionSnapshot(recipe(100, 'g'), [{ ...item(), nutritionProfiles: [] }]);
  assert.equal(result.coverage.missingProfileCount, 1);
  assert.equal(result.coverage.recipeReady, false);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.ingredients[0].status, 'MISSING_NUTRITION_PROFILE');
  assert.equal((result.totals as Record<string, number>).energyKcal, 0);
  assert.equal(result.warnings.length, 1);
});

test('unsupported unit is not silently converted into grams', () => {
  const result = buildNutritionSnapshot(recipe(1, 'hộp'), [item()]);
  assert.equal(result.coverage.unsupportedUnitCount, 1);
  assert.equal(result.coverage.recipeReady, false);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.ingredients[0].status, 'UNSUPPORTED_UNIT');
  assert.equal((result.totals as Record<string, number>).energyKcal, 0);
});

test('nullable Appendix 7 nutrients make coverage incomplete while preserving known subtotals', () => {
  const result = buildNutritionSnapshot(recipe(200, 'g'), [item({proteinG: null})]);
  assert.equal(result.coverage.complete, false);
  assert.equal((result.totals as Record<string, number>).energyKcal, 560);
  assert.equal((result.totals as Record<string, number>).proteinG, 0);
  assert.equal(result.coverage.recipeReady, false);
  assert.equal((result.ingredients[0].contribution as Record<string, unknown>).proteinG, null);
  assert.equal(result.warnings.some(w => w.includes('proteinG')), true);
});

test('each ingredient contributes to totals, original recipe and catalog remain unchanged', () => {
  const input = recipe(100, 'g');
  const catalog = [item(), {...item(), id: 'i-2', code:'RICE2', name:'Gạo khác'}];
  const before = JSON.stringify({input, catalog});
  const result = buildNutritionSnapshot([...input, ...recipe(100, 'g', 'i-2')], catalog);
  assert.equal((result.totals as Record<string, number>).energyKcal, 560);
  assert.equal(result.coverage.calculatedCount, 2);
  assert.equal(JSON.stringify({input, catalog}), before);
});

test('the snapshot records the official reference metadata and detailed source information', () => {
  const result = buildNutritionSnapshot(recipe(100, 'g'), [item()]);
  assert.deepEqual(result.reference, {
    code: reference.code, title: reference.title, documentNo: reference.documentNo,
    appendix: reference.appendix, sourceUrl: reference.sourceUrl, effectiveAt: '2025-01-01',
  });
  assert.equal(result.ingredients[0].sourceRowNo, 1);
  assert.equal(result.ingredients[0].sourceCategory, 'Ngũ cốc');
});

test('missing calcium and zinc in soy oil does not block a recipe with complete macronutrients', () => {
  const oil = {...item({calciumMg:null, zincMg:null}), id:'soy-oil', name:'Dầu đậu tương'};
  const result = buildNutritionSnapshot(recipe(5.6, 'g', 'soy-oil'), [oil]);
  assert.equal(result.coverage.calculatedCount, 1);
  assert.equal(result.coverage.recipeReady, true);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.warnings.length, 2);
  assert.equal((result.ingredients[0].contribution as Record<string, unknown>).calciumMg, null);
  assert.equal((result.ingredients[0].contribution as Record<string, unknown>).zincMg, null);
  assert.equal((result.totals as Record<string, number>).energyKcal > 0, true);
});

test('missing energy or macronutrient still blocks creating a recipe', () => {
  for (const field of ['energyKcal','proteinG','fatG','carbohydrateG']) {
    const result = buildNutritionSnapshot(recipe(100, 'g'), [item({[field]:null})]);
    assert.equal(result.coverage.recipeReady, false, field);
  }
});
