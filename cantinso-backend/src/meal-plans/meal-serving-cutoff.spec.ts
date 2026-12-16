import assert from 'node:assert/strict';
import test from 'node:test';
import { canChangeMealChoice, mealChoiceDeadline } from './meal-serving-cutoff';

const date = (s: string) => new Date(s + 'T00:00:00.000Z');
const expected = '2026-12-19T13:00:00.000Z'; // Sat 19/12 at 20:00 Vietnam

test('every meal Monday–Sunday 21–27 December has identical Saturday 20:00 deadline', () => {
  for (let i = 21; i <= 27; i++) {
    assert.equal(mealChoiceDeadline(date('2026-12-' + i)).toISOString(), expected);
  }
});
test('Sunday 20 December belongs to previous service week', () => {
  assert.equal(mealChoiceDeadline(date('2026-12-20')).toISOString(), '2026-12-12T13:00:00.000Z');
});
test('new year crossing uses previous Saturday of service week', () => {
  assert.equal(mealChoiceDeadline(date('2027-01-04')).toISOString(), '2027-01-02T13:00:00.000Z');
});
test('parent can modify before 20:00 and cannot modify at or after it', () => {
  assert.equal(canChangeMealChoice(date('2026-12-21'), new Date('2026-12-19T12:59:59.999Z')), true);
  assert.equal(canChangeMealChoice(date('2026-12-21'), new Date('2026-12-19T13:00:00.000Z')), false);
});
