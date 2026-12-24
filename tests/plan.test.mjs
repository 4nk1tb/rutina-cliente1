import assert from 'node:assert/strict';
import test from 'node:test';
import { WEEK_HINTS, currentExercise, dayParts, dayTab, effortText, estimateMinutes, goalText, isRestDay, joinDay, nextSet, placeInWeek, plannedSets, plural, repsText, restShort, restText, sentence, splitDay, suggestDay, upcoming, weekdayOf } from '../plan.js';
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

test('repetitions, goals and rests read the way a coach would say them', () => {
  assert.deepEqual(['8-12', '8 – 12', '6 a 8', '10', '1', 10].map(repsText), ['8 a 12 repeticiones', '8 a 12 repeticiones', '6 a 8 repeticiones', '10 repeticiones', '1 repetición', '10 repeticiones']);
  assert.deepEqual(['30 s por lado', 'Hasta donde puedas', '', undefined].map(repsText), ['30 s por lado', 'Hasta donde puedas', '', '']);
  assert.equal(goalText({ sets: 3, reps: '8-12' }), '3 series de 8 a 12');
  assert.equal(goalText({ sets: 1, reps: '1' }), '1 serie de 1');
  assert.equal(goalText({ sets: 2, reps: '30 s por lado' }), '2 series · 30 s por lado');
  assert.equal(goalText({ sets: 4 }), '4 series');
  assert.deepEqual([45, 60, 90, 120, 150, 180].map(restShort), ['45 s', '1 min', '1:30', '2 min', '2:30', '3 min']);
  assert.equal(sentence('deja 2 repeticiones sin hacer'), 'Deja 2 repeticiones sin hacer');
  assert.equal(sentence('él'), 'Él');
  assert.equal(sentence(''), '');
});

test('what comes after today names the day and never lands on a rest day', () => {
  const plan = routine('Lunes • Torso', 'Martes • Pierna', 'Miércoles • Descanso', 'Sábado • Brazo');
  assert.deepEqual(upcoming(plan, 0, on(1)), { index: 1, offset: 1, when: 'Mañana' });
  assert.deepEqual(upcoming(plan, 0, on(2)), { index: 3, offset: 4, when: 'El sábado' });
  assert.deepEqual(upcoming(plan, 0, on(6)), { index: 0, offset: 2, when: 'El lunes' });
  assert.deepEqual(upcoming(routine('Miércoles • Pierna'), 0, on(3)), { index: 0, offset: 7, when: 'El miércoles' }, 'a single day comes back next week');
  const loose = routine('Full body A', 'Descanso', 'Full body B');
  assert.deepEqual(upcoming(loose, 0), { index: 2, offset: 2, when: 'Después' });
  assert.deepEqual(upcoming(loose, 2), { index: 0, offset: 1, when: 'Después' });
  assert.equal(upcoming(routine('Descanso')), null);
  assert.equal(upcoming(routine('Domingo • Descanso')), null);
  assert.equal(upcoming(null), null);
});

test('the hint of every week is free of jargon', () => {
  assert.deepEqual(Object.keys(WEEK_HINTS), ['1', '2', '3', '4', '5', '6']);
  for (const hint of Object.values(WEEK_HINTS)) assert.doesNotMatch(hint, /\b(RIR|RPE|MEV|MRV|deload|rest-pause|drop-?set|1RM)\b/i);
});

test('the editor splits a day into its weekday and its name, and puts them back letter by letter', () => {
  for (const { title } of [...defaultRoutineData.days, ...ROUTINE_TEMPLATES.flatMap(template => template.options.flatMap(option => option.routine.days))]) {
    const { weekday, name } = splitDay(title);
    assert.ok(name, title);
    assert.equal(joinDay(weekday, name), title);
  }
  assert.deepEqual(splitDay('Miércoles • Torso A · Pecho'), { weekday: 2, name: 'Torso A · Pecho' });
  assert.deepEqual(splitDay('SABADO pecho'), { weekday: 5, name: 'pecho' });
  assert.deepEqual(splitDay('Lunes: pierna'), { weekday: 0, name: 'pierna' });
  assert.deepEqual(splitDay('Día 1 • Pecho'), { weekday: null, name: 'Día 1 • Pecho' }, 'a label that is not a weekday is part of the name');
  assert.deepEqual(splitDay('Domingo'), { weekday: 6, name: '' });
  assert.deepEqual(splitDay(undefined), { weekday: null, name: '' });
  assert.equal(joinDay(null, 'Piscina'), 'Piscina');
  assert.equal(weekdayOf(joinDay(3, 'Espalda')), 3);
});

test('a day with a weekday finds its place in the week, and days without one do not get in the way', () => {
  const { days } = routine('Lunes • A', 'Miércoles • B', 'Viernes • C');
  assert.deepEqual([0, 1, 2, 3, 6].map(weekday => placeInWeek(days, weekday)), [1, 1, 2, 2, 3]);
  assert.equal(placeInWeek(routine('Piscina', 'Martes • A').days, 0), 1);
  assert.equal(placeInWeek([], 4), 0);
});
