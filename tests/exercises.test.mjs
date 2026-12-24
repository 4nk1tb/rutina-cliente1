import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { muscleOf, substitutes } from '../exercises.js';
import { MUSCLE_GROUPS, normalizeRoutine } from '../data.js';
import { ROUTINE_TEMPLATES } from '../routine-templates.js';
import { defaultRoutineData } from '../default-routine.js';

const plans = [defaultRoutineData, ...ROUTINE_TEMPLATES.flatMap(template => template.options.map(option => option.routine))];
const working = plan => plan.days.flatMap(day => day.exercises).filter(exercise => exercise.sets);
const names = (exercise, context) => substitutes(exercise, context).map(option => option.name);
const saved = (id, date, exercises) => ({ id, finishedAt: `${date}T19:00:00.000Z`, exercises: exercises.map(([name, weight, reps, extra = {}]) => ({ name, weightMode: 'total', sets: [{ weight, reps, done: true }, { weight: 999, reps, done: false }], ...extra })) });

test('every exercise of every plan has something to change it for, of its muscle and not already in that workout', () => {
  for (const plan of plans) {
    for (const day of plan.days) {
      const today = day.exercises.filter(exercise => exercise.sets);
      for (const exercise of today) {
        const options = substitutes(exercise, { today, days: plan.days });
        if (muscleOf(exercise) === 'otros') continue;
        assert.ok(options.length >= 2, `${exercise.name}: ${options.length}`);
        assert.equal(new Set(options.map(option => `${option.name}/${option.weightMode}`)).size, options.length, 'none twice');
        for (const option of options) {
          assert.equal(option.muscleGroup, muscleOf(exercise));
          assert.ok(!today.some(item => item.name === option.name && (item.weightMode || 'total') === option.weightMode), `${option.name} is already in ${day.title}`);
        }
        normalizeRoutine({ days: [{ title: 'Hoy', exercises: options.map(({ name, weightMode, muscleGroup }) => ({ name, weightMode, muscleGroup, sets: 3 })) }] });
      }
    }
  }
});

test('first comes the same movement with something else, and what needs the same machine goes last', () => {
  const bench = { name: 'Press de banca con barra', muscleGroup: 'pecho', weightMode: 'total' };
  assert.deepEqual(names(bench).slice(0, 2), ['Press de banca con dos mancuernas', 'Press de pecho en máquina']);
  assert.equal(names({ name: 'Curl femoral sentado en máquina' })[0], 'Curl femoral tumbado en máquina', 'seated and lying are two machines');
  assert.equal(names({ name: 'Jalón al pecho en polea' })[0], 'Dominadas');
  assert.ok(names({ name: 'Press inclinado con mancuernas 30°', weightMode: 'perDumbbell' }).includes('Press inclinado con barra'));
});

test('what the person already does comes first, with its last time and the way of counting the weight', () => {
  const sessions = [saved('a', '2026-12-01', [['Press en Hammer inclinado', 40, 10, { muscleGroup: 'pecho' }]]), saved('b', '2026-12-08', [['Press en Hammer inclinado', 45, 9, { muscleGroup: 'pecho' }], ['Sentadilla con barra', 100, 5]])];
  const options = substitutes({ name: 'Press inclinado con barra', muscleGroup: 'pecho' }, { sessions });
  const own = options.find(option => option.name === 'Press en Hammer inclinado');
  assert.deepEqual(own.last, [{ weight: 45, reps: 9, done: true }], 'the newest, and only the sets that were done');
  assert.ok(!options.some(option => option.name.startsWith('Sentadilla')));
  const other = substitutes({ name: 'Press de banca con barra', weightMode: 'total' }, { sessions: [saved('c', '2026-12-08', [['Press de banca con barra', 24, 8, { weightMode: 'perDumbbell' }]])] });
  assert.ok(other.some(option => option.name === 'Press de banca con barra' && option.weightMode === 'perDumbbell'), 'the same name counted another way is another exercise');
});

test('without knowing the muscle nothing is invented', () => {
  assert.deepEqual(substitutes({ name: 'Caminar' }), []);
  assert.deepEqual(substitutes({ name: 'Lo que diga mi entrenador' }), []);
  assert.deepEqual(names({ name: 'Aductores en máquina', muscleGroup: 'otros' }), []);
  for (const [name, muscle] of [['Press militar', 'hombros'], ['Bíceps alterno', 'biceps'], ['Cruces en polea', 'pecho'], ['Buenos días', 'isquios'], ['Sóleo', 'gemelos'], ['Plancha', 'core'], ['Hip thrust', 'gluteos']]) assert.equal(muscleOf({ name }), muscle, name);
  assert.equal(muscleOf({ name: 'Press militar', muscleGroup: 'pecho' }), 'pecho', 'what the person has chosen wins');
  for (const exercise of plans.flatMap(working)) assert.ok(MUSCLE_GROUPS.includes(muscleOf(exercise)), exercise.name);
});

test('the names are the ones of the ready-made plans, so the history of an exercise is one', () => {
  const context = { today: [], sessions: [], days: [] };
  for (const exercise of ROUTINE_TEMPLATES.flatMap(template => template.options.flatMap(option => working(option.routine)))) {
    const sibling = { name: 'x', muscleGroup: exercise.muscleGroup };
    assert.ok(substitutes(sibling, context).some(option => option.name === exercise.name && option.weightMode === exercise.weightMode), exercise.name);
  }
});

test('nothing the app loads uses what an iPhone of a few years ago cannot read', () => {
  const root = new URL('../', import.meta.url);
  for (const file of readdirSync(root).filter(name => name.endsWith('.js'))) assert.doesNotMatch(readFileSync(new URL(file, root), 'utf8'), /\(\?<[=!]/, `${file}: a lookbehind stops the whole app before iOS 16.4`);
});
