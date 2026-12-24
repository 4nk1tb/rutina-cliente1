import assert from 'node:assert/strict';
import test from 'node:test';
import { layout, scale, sparkline } from '../chart.js';

const record = (date, weight, extra = {}) => ({ date, weight, estimatedRM: weight * 1.2, volume: weight * 20, ...extra });

test('the scale contains every value with a few round steps and never goes below zero', () => {
  const cases = [[60, 62.5, 65], [0, 2.5], [100], [0], [37.5, 142.5], [5170, 11513], [1.25, 1.5], [82.33, 82.34]];
  for (const values of cases) {
    const { low, high, ticks } = scale(values), step = ticks[1] - ticks[0];
    assert.ok(low >= 0 && low <= Math.min(...values) && high >= Math.max(...values), `${values} fits in ${low}–${high}`);
    assert.ok(ticks.length >= (Math.max(...values) ? 3 : 2) && ticks.length <= 5, `${values}: ${ticks}`);
    assert.deepEqual([ticks[0], ticks.at(-1)], [low, high].map(value => +value.toFixed(4)));
    const unit = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
    assert.ok([1, 2, 2.5, 5].some(round => Math.abs(unit - round) < .01), `${step} is a round step`);
  }
});

test('time decides the distance between two workouts and the best mark is the highest point', () => {
  const chart = layout([record('2026-10-01', 60), record('2026-10-02', 62.5), record('2026-10-31', 65)], 'weight', 340);
  const [first, second, third] = chart.points;
  assert.ok(second.x - first.x < 12 && third.x - second.x > 200, 'a month apart looks like a month');
  assert.ok(first.y > second.y && second.y > third.y);
  for (const { x, y } of chart.points) assert.ok(x > 0 && x < chart.right && y > 0 && y < chart.bottom);
  assert.deepEqual(chart.dates.map(date => date.anchor), ['start', 'end']);
  assert.ok(chart.right < 340, 'the numbers of the axis have their own column');
});

test('one workout, several on the same day and missing measures still draw something readable', () => {
  const single = layout([record('2026-10-01', 60)], 'weight', 340);
  assert.equal(single.points[0].x, (6 + single.right) / 2);
  assert.equal(single.dates.length, 1);
  const sameDay = layout([record('2026-10-01', 60), record('2026-10-01', 62.5)], 'weight', 340);
  assert.ok(sameDay.points[1].x - sameDay.points[0].x > 200);
  assert.equal(sameDay.dates.length, 1, 'the same date is not written twice');
  const mixed = layout([record('2026-09-01', 50, { estimatedRM: null }), record('2026-10-01', 60)], 'estimatedRM', 340);
  assert.equal(mixed.points.length, 1, 'an old load without repetitions has no strength estimate');
  assert.equal(layout([record('2026-09-01', 50, { volume: null })], 'volume', 340), null);
  assert.equal(layout([], 'weight', 340), null);
});

test('the small line shows the last twelve workouts and hides from the screen reader', () => {
  const points = svg => (svg.match(/ d="([^"]*)"/)?.[1].match(/[ML]/g) || []).length;
  assert.equal(points(sparkline(Array.from({ length: 30 }, (_, i) => i))), 12);
  assert.equal(points(sparkline([1, null, 2, undefined, 3])), 3);
  assert.equal(points(sparkline([5])), 0, 'one workout is a dot, not a line');
  assert.equal(sparkline([]), '');
  assert.match(sparkline([5, 5]), /aria-hidden="true"/);
  assert.doesNotMatch(sparkline([5, 5, 5]), /NaN|Infinity/);
});
