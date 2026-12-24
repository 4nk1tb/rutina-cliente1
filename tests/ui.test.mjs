import test from 'node:test';
import assert from 'node:assert/strict';
import { inField, kilos, setText, typed } from '../ui.js';

test('a weight can be typed with a comma or with a point, on any phone', () => {
  for (const text of ['62,5', '62.5', ' 62,5 ', '062,5', '62,50']) assert.equal(typed(text), 62.5, text);
  for (const [text, value] of [['100', 100], ['61,25', 61.25], [',5', .5], ['62,', 62], ['0', 0]]) assert.equal(typed(text), value, text);
});

test('an empty field is empty, and what is not a number is never saved as one', () => {
  for (const text of ['', '   ']) assert.equal(typed(text), null);
  for (const text of ['abc', '62,5,3', '1.000,5', '-5', '6e2', ',', '.', '62 5', 'Infinity']) assert.ok(Number.isNaN(typed(text)), text);
});

test('a saved number goes back to its field as it was typed', () => {
  for (const text of ['62,5', '1000', '61,25', '0', '8']) assert.equal(inField(typed(text)), text);
  for (const nothing of [null, undefined]) assert.equal(inField(nothing), '');
});

test('weights keep their quarter kilos in the texts', () => {
  assert.equal(kilos(61.25), '61,25');
  assert.equal(setText({ weight: 62.5, reps: 7 }).replaceAll('\u00a0', ' '), '62,5 kg × 7');
  assert.equal(setText({ weight: 0, reps: 12 }).replaceAll('\u00a0', ' '), 'Sin peso × 12');
  assert.doesNotMatch(setText({ weight: 62.5, reps: 7 }), / /, 'a set is never split between two lines');
});
