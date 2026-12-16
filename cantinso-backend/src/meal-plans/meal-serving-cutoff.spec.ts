import assert from 'node:assert/strict';
import test from 'node:test';
import { canChangeMealChoice, mealChoiceDeadline } from './meal-serving-cutoff';

test('Tuesday service closes Monday 15:00 in Vietnam', () => {
  assert.equal(mealChoiceDeadline(new Date('2026-12-22T00:00:00.000Z')).toISOString(), '2026-12-21T08:00:00.000Z');
});
test('Monday service closes previous Friday 15:00 in Vietnam', () => {
  assert.equal(mealChoiceDeadline(new Date('2026-12-21T00:00:00.000Z')).toISOString(), '2026-12-18T08:00:00.000Z');
});
test('Weekend service also closes on Friday', () => {
  assert.equal(mealChoiceDeadline(new Date('2026-12-20T00:00:00.000Z')).toISOString(), '2026-12-18T08:00:00.000Z');
});
test('Selection is blocked exactly at the deadline', () => {
  const meal = new Date('2026-12-21T00:00:00.000Z');
  assert.equal(canChangeMealChoice(meal, new Date('2026-12-18T07:59:59.999Z')), true);
  assert.equal(canChangeMealChoice(meal, new Date('2026-12-18T08:00:00.000Z')), false);
});
