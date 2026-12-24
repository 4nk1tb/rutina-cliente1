import assert from 'node:assert/strict';
import test from 'node:test';
import { currentExercise, dayParts, dayTab, effortText, estimateMinutes, isRestDay, nextSet, plannedSets, plural, restText, suggestDay, weekdayOf } from '../plan.js';
import { defaultRoutineData } from '../default-routine.js';
import { ROUTINE_TEMPLATES } from '../routine-templates.js';

const work = (name = 'Ejercicio') => ({ name, sets: 3, reps: '8-12', timer: 2 });
const routine = (...titles) => ({ days: titles.map(title => ({ title, exercises: /descanso/i.test(title) ? [{ name: 'Día libre' }] : [work()] })) });
// 2026-12-21 is a Monday; noon avoids any time-zone edge.
const on = day => new Date(2026, 11, 20 + day, 12);

test('a plan with weekday names opens on the calendar day, whatever was selected before', () => {
  const expected = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  expected.forEach((name, index) => {
    const suggestion = suggestDay(defaultRoutineData, [], on(index + 1));
    assert.equal(defaultRoutineData.days[suggestion.index].title.split(' ')[0], name);
    assert.deepEqual([suggestion.today, suggestion.dated], [true, true]);
  });
});

test('a weekday without a workout leads to the next planned workout and skips rest days', () => {
  const plan = routine('Lunes • Torso', 'Miércoles • Pierna', 'Jueves • Descanso', 'Viernes • Brazo');
  assert.deepEqual(suggestDay(plan, [], on(2)), { index: 1, today: false, dated: true });
  assert.deepEqual(suggestDay(plan, [], on(4)), { index: 2, today: true, dated: true }, 'a planned rest day is still today');
  assert.deepEqual(suggestDay(plan, [], on(6)), { index: 0, today: false, dated: true }, 'the week wraps around');
});

test('a plan without weekdays continues after its latest session', () => {
  const plan = routine('Full body A', 'Full body B', 'Descanso', 'Full body C');
  const done = (title, day) => ({ title, finishedAt: on(day).toISOString() });
  assert.equal(suggestDay(plan, []).index, 0);
  assert.equal(suggestDay(plan, [done('Full body A', 1)]).index, 1);
  assert.equal(suggestDay(plan, [done('Full body B', 3), done('Full body A', 1)]).index, 3, 'rest days are not a dead end');
  assert.equal(suggestDay(plan, [done('Full body C', 5), done('Full body B', 3)]).index, 0);
  assert.equal(suggestDay(plan, [done('Otro plan', 6)]).index, 0, 'sessions of another plan do not count');
  assert.equal(suggestDay({ days: [] }).index, 0);
  assert.equal(suggestDay(routine('Descanso')).index, 0);
});

test('titles are split into weekday, group and focus for every bundled plan', () => {
  assert.deepEqual(dayParts('Jueves • Torso B · Pecho y espalda'), { label: 'Jueves', name: 'Torso B · Pecho y espalda', focus: 'Pecho y espalda', group: 'Torso B' });
  assert.deepEqual(dayParts('Push A · Empuje'), { label: '', name: 'Push A · Empuje', focus: 'Empuje', group: 'Push A' });
  assert.deepEqual(dayParts('Full body A'), { label: '', name: 'Full body A', focus: 'Full body A', group: '' });
  assert.equal(weekdayOf('SÁBADO · pierna'), 5);
  assert.equal(weekdayOf('Martesano'), null);
  assert.equal(weekdayOf(''), null);
  assert.deepEqual(defaultRoutineData.days.map(day => dayTab(day.title)), ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']);
  for (const template of ROUTINE_TEMPLATES) for (const option of template.options) for (const day of option.routine.days) {
    assert.ok(dayTab(day.title) && dayParts(day.title).focus, day.title);
  }
});

test('the duration is an estimate from planned sets and rests, rounded to five minutes', () => {
  assert.equal(estimateMinutes({ exercises: [{ name: 'A', sets: 3, timer: 3 }, { name: 'B', sets: 2, timer: 1.5 }] }), 15);
  assert.equal(estimateMinutes({ exercises: [{ name: 'Solo una nota' }] }), 0);
  assert.equal(estimateMinutes({ exercises: [{ name: 'A', sets: 1, timer: 0.5 }] }), 5);
  for (const day of defaultRoutineData.days) {
    assert.ok(estimateMinutes(day) <= 90, `${day.title} respeta el límite de 90 minutos`);
    assert.equal(isRestDay(day), day.title.startsWith('Domingo'));
    assert.equal(plannedSets(day), day.exercises.reduce((sum, exercise) => sum + (exercise.sets || 0), 0));
  }
});

test('the next set stays on the current exercise, then moves on and wraps around skipped work', () => {
  const sets = (...done) => done.map(value => ({ weight: 50, reps: 8, done: value }));
  const session = { exercises: [
    { exerciseId: 'a', sets: sets(true, false) },
    { exerciseId: 'b', sets: sets(true, false, false) },
    { exerciseId: 'c', sets: sets(false) },
  ] };
  assert.deepEqual([nextSet(session, 'b').exerciseId, nextSet(session, 'b').setIndex], ['b', 1]);
  assert.equal(nextSet(session).exerciseId, 'a');
  assert.equal(nextSet(session, 'missing').exerciseId, 'a');
  assert.equal(currentExercise(session), 'b', 'the last exercise in progress is resumed');
  session.exercises[1].sets = sets(true, true, true);
  assert.equal(nextSet(session, 'b').exerciseId, 'c');
  session.exercises[2].sets = sets(true);
  assert.equal(nextSet(session, 'c').exerciseId, 'a', 'a skipped set is offered again');
  session.exercises[0].sets = sets(true, true);
  assert.equal(nextSet(session, 'a'), null);
  assert.equal(currentExercise(session), 'c');
  assert.equal(nextSet(null), null);
  assert.equal(currentExercise(null), null);
});

test('targets read as plain Spanish and personal notes are left untouched', () => {
  assert.equal(effortText('RIR 2'), 'deja 2 repeticiones sin hacer');
  assert.equal(effortText('RIR 1'), 'deja 1 repetición sin hacer');
  assert.equal(effortText('RIR 1-2'), 'deja 1 o 2 repeticiones sin hacer');
  assert.equal(effortText('rir 0-1'), 'deja 0 o 1 repeticiones sin hacer');
  assert.equal(effortText('RIR 0'), 'hasta el límite');
  assert.equal(effortText('Suave, sin dolor'), 'Suave, sin dolor');
  assert.equal(effortText(undefined), '');
  assert.deepEqual([45, 60, 150, 180].map(restText), ['45 s', '1 min', '2 min 30 s', '3 min']);
  assert.deepEqual([0, 1, 2].map(count => plural(count, 'récord', 'récords')), ['0 récords', '1 récord', '2 récords']);
  for (const day of defaultRoutineData.days) for (const exercise of day.exercises) assert.doesNotMatch(effortText(exercise.rir), /rir/i);
});
