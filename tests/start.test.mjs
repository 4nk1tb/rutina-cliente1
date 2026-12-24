import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultRoutineData } from '../default-routine.js';
import { loadState } from '../data.js';

/** A page where everything exists and nothing happens: enough to know that the app starts without failing. */
const anything = new Proxy(function () {}, {
  get: (_, name) => name === Symbol.toPrimitive ? () => 0 : name === Symbol.iterator ? function* () {} : name === 'then' ? undefined : name === 'length' ? 0 : anything,
  set: () => true, apply: () => anything, construct: () => anything, deleteProperty: () => true,
});
let starts = 0;
async function start(saved) {
  const values = new Map(Object.entries(saved)), errors = [];
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key), get length() { return values.size; }, key: index => [...values.keys()][index] ?? null };
  const page = { document: anything, localStorage: storage, navigator: { userAgent: 'iPhone', maxTouchPoints: 5 }, location: { href: 'https://example.test/', protocol: 'https:', hostname: 'example.test', reload() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, removeEventListener() {}, scrollTo() {}, scrollY: 0, innerWidth: 390, innerHeight: 844, getComputedStyle: () => anything, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, setInterval: () => 0, setTimeout: () => 0, HTMLElement: class {}, Image: class {} };
  const before = Object.fromEntries(Object.keys(page).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries({ ...page, window: globalThis })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const note = error => errors.push(error);
  process.on('unhandledRejection', note);
  try { await import(`../app.js?start=${++starts}`); await new Promise(done => setImmediate(done)); }
  catch (error) { errors.push(error); }
  finally {
    process.off('unhandledRejection', note);
    delete globalThis.window;
    for (const [name, descriptor] of Object.entries(before)) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
  }
  assert.deepEqual(errors.map(error => error.stack), []);
  return values;
}

const day = defaultRoutineData.days.findIndex(item => item.exercises.some(exercise => exercise.sets));
const state = loadState(defaultRoutineData, { getItem: () => null, setItem() {} }).state;
const workout = (id, at, done, extra = {}) => ({
  id, title: state.routine.days[day].title, dayIndex: day, startedAt: new Date(at).toISOString(), finishedAt: null, notes: '',
  exercises: state.routine.days[day].exercises.filter(exercise => exercise.sets).map((exercise, order) => ({
    exerciseId: exercise.id, name: exercise.name, weightMode: exercise.weightMode || 'total',
    sets: Array.from({ length: exercise.sets }, (_, index) => ({ weight: 50 + order, reps: 8, done: done || (order === 0 && index === 0) })),
  })), ...extra,
});
const hour = 36e5, yesterday = Date.now() - 24 * hour;
const past = { ...workout('past', yesterday, true), finishedAt: new Date(yesterday + hour).toISOString() };

test('the app opens for someone new, and saves nothing for them until they choose', async () => {
  const values = await start({});
  assert.deepEqual([...values.keys()].filter(key => key !== 'repite-theme'), ['repite-onboarding-v1'], 'only that the question has been asked');
});

test('the app opens with saved workouts', async () => {
  await start({ 'gym-log-v2': JSON.stringify({ ...state, sessions: [past] }) });
});

test('the app opens again in the middle of a workout, resting or not', async () => {
  for (const restEndsAt of [null, Date.now() + 9e4, Date.now() - 9e4]) {
    const active = workout('now', Date.now() - hour / 2, false, { restEndsAt: restEndsAt && new Date(restEndsAt).toISOString(), restName: 'Press' });
    const values = await start({ 'gym-log-v2': JSON.stringify({ ...state, sessions: [past], activeSession: active }) });
    assert.equal(loadState(defaultRoutineData, { getItem: key => values.get(key) ?? null, setItem() {} }).state.activeSession.id, 'now', 'and the workout is still there');
  }
});

test('the app opens with damaged data and keeps it', async () => {
  const values = await start({ 'gym-log-v2': '{"schemaVersion":2,' });
  assert.ok([...values].some(([, value]) => value.includes('"schemaVersion":2,')), 'what was there is not lost');
});
