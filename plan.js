// Turns the stored plan into the answers a person needs: what is next, how long
// it takes and what each target means. Pure functions; nothing here is saved.
const WEEKDAYS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const SPOKEN = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const SET_SECONDS = 45;

const plainText = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const mondayFirst = date => (date.getDay() + 6) % 7;

export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
export const sentence = text => text.charAt(0).toLocaleUpperCase('es') + text.slice(1);
export const trainableExercises = day => (day?.exercises || []).filter(exercise => exercise.sets);
export const isRestDay = day => !trainableExercises(day).length;
export const plannedSets = day => trainableExercises(day).reduce((sum, exercise) => sum + exercise.sets, 0);

/** Weekday named at the start of a title («Jueves • Torso»), Monday = 0. */
export function weekdayOf(title) {
  const first = plainText(title).match(/^[a-z]+/)?.[0];
  const index = first ? WEEKDAYS.indexOf(first) : -1;
  return index < 0 ? null : index;
}

/** «Jueves • Torso B · Pecho y espalda» → label, group and the words that matter. */
export function dayParts(title) {
  const text = String(title ?? '').trim();
  const [head, ...rest] = text.split('•').map(part => part.trim()).filter(Boolean);
  const label = rest.length ? head : '';
  const name = rest.length ? rest.join(' • ') : head || text;
  const pieces = name.split(' · ').map(part => part.trim()).filter(Boolean);
  const focus = pieces.at(-1) || name;
  return { label, name, focus, group: pieces.slice(0, -1).join(' · ') };
}

/** The two halves of a title for the editor of the day: its weekday (Monday = 0, or null) and what is trained. */
export function splitDay(title) {
  const text = String(title ?? '').trim(), weekday = weekdayOf(text), { label, name } = dayParts(text);
  return { weekday, name: weekday === null ? text : label ? name : text.replace(/^\p{L}+[\s·:,.–-]*/u, '') };
}
export const joinDay = (weekday, name) => weekday === null ? name : `${weekdayName(weekday)} • ${name}`;
export const weekdayName = weekday => sentence(SPOKEN[weekday]);
/** Where a weekday belongs in a list of days: before the first one that comes later in the week. */
export function placeInWeek(days, weekday) {
  const index = days.findIndex(day => weekdayOf(day.title) > weekday);
  return index < 0 ? days.length : index;
}

/** Short name for the day selector: weekday, group or the title itself. */
export function dayTab(title) {
  const { label, name, group } = dayParts(title);
  const weekday = weekdayOf(title);
  if (weekday !== null) return ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'][weekday];
  return label || group || name;
}

/**
 * The day to open. A plan with weekday names follows the calendar; any other
 * plan continues after the last session that belongs to it.
 */
export function suggestDay(routine, sessions = [], now = new Date()) {
  const days = routine?.days || [];
  if (!days.length) return { index: 0, today: false, dated: false };
  const weekdays = days.map(day => weekdayOf(day.title));
  if (weekdays.some(weekday => weekday !== null)) {
    const today = mondayFirst(now);
    for (let offset = 0; offset < 7; offset++) {
      const index = weekdays.indexOf((today + offset) % 7);
      if (index < 0) continue;
      // An unplanned day leads to the next workout, never to another rest day.
      if (offset && isRestDay(days[index])) continue;
      return { index, today: offset === 0, dated: true };
    }
    return { index: weekdays.findIndex(weekday => weekday !== null), today: false, dated: true };
  }
  const latest = [...sessions]
    .filter(session => session.finishedAt && days.some(day => day.title === session.title))
    .sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt))[0];
  const start = latest ? days.findIndex(day => day.title === latest.title) + 1 : 0;
  for (let offset = 0; offset < days.length; offset++) {
    const index = (start + offset) % days.length;
    if (!isRestDay(days[index])) return { index, today: false, dated: false };
  }
  return { index: 0, today: false, dated: false };
}

/** The workout after today (plans with weekdays) or after `from` (any other plan), and when it is. */
export function upcoming(routine, from = 0, now = new Date()) {
  const days = routine?.days || [];
  const weekdays = days.map(day => weekdayOf(day.title));
  if (weekdays.some(weekday => weekday !== null)) {
    const today = mondayFirst(now);
    for (let offset = 1; offset <= 7; offset++) {
      const weekday = (today + offset) % 7, index = weekdays.indexOf(weekday);
      if (index >= 0 && !isRestDay(days[index])) return { index, offset, when: offset === 1 ? 'Mañana' : `El ${SPOKEN[weekday]}` };
    }
    return null;
  }
  for (let offset = 1; offset <= days.length; offset++) {
    const index = (from + offset) % days.length;
    if (!isRestDay(days[index])) return { index, offset, when: 'Después' };
  }
  return null;
}

/** Planned sets and rests, rounded to five minutes. An estimate, shown as one. */
export function estimateMinutes(day) {
  const seconds = trainableExercises(day).reduce((sum, exercise) => sum + exercise.sets * (SET_SECONDS + Math.round((exercise.timer || 1.5) * 60)), 0);
  return seconds ? Math.max(5, Math.round(seconds / 300) * 5) : 0;
}

/** Next unfinished set, staying on the current exercise before moving on. */
export function nextSet(session, current = null) {
  const exercises = session?.exercises || [];
  const pending = exercise => exercise.sets.findIndex(set => !set.done);
  const start = Math.max(0, exercises.findIndex(exercise => exercise.exerciseId === current));
  for (let offset = 0; offset < exercises.length; offset++) {
    const exercise = exercises[(start + offset) % exercises.length];
    const setIndex = pending(exercise);
    if (setIndex >= 0) return { exercise, exerciseId: exercise.exerciseId, setIndex, set: exercise.sets[setIndex] };
  }
  return null;
}

/** Exercise to open when a saved session is resumed. */
export function currentExercise(session) {
  const exercises = session?.exercises || [];
  const started = exercises.filter(exercise => exercise.sets.some(set => set.done) && exercise.sets.some(set => !set.done));
  return (started.at(-1) || exercises.find(exercise => exercise.sets.some(set => !set.done)) || exercises.at(-1))?.exerciseId ?? null;
}

/** 150 → «2 min 30 s». Seconds alone only below one minute. */
export function restText(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60), rest = total % 60;
  if (!minutes) return `${rest} s`;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** The same, as short as a stopwatch: 150 → «2:30». For lists and pickers. */
export function restShort(seconds) {
  const total = Math.max(0, Math.round(seconds));
  return total > 60 && total % 60 ? `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}` : restText(total);
}

/** RIR in everyday words. Custom notes written by the person are kept as they are. */
export function effortText(rir) {
  const text = String(rir ?? '').trim();
  if (!text) return '';
  const range = text.match(/^(?:rir\s*)?(\d)(?:\s*[-–a]\s*(\d))?$/i);
  if (!range) return text;
  const from = Number(range[1]), to = range[2] === undefined ? from : Number(range[2]);
  if (to === 0) return 'hasta el límite';
  if (from === to) return to === 1 ? 'deja 1 repetición sin hacer' : `deja ${to} repeticiones sin hacer`;
  return `deja ${from} o ${to} repeticiones sin hacer`;
}

/** «8-12» → 8 and 12. Times and free text have no range. */
function repsRange(reps) {
  const range = String(reps ?? '').trim().match(/^(\d+)(?:\s*[-–a]\s*(\d+))?$/);
  return range && { from: Number(range[1]), to: Number(range[2] ?? range[1]) };
}

/** «8-12» → «8 a 12 repeticiones». Anything that is not a number or a range is kept. */
export function repsText(reps) {
  const range = repsRange(reps);
  if (!range) return String(reps ?? '').trim();
  return range.from === range.to ? plural(range.from, 'repetición', 'repeticiones') : `${range.from} a ${range.to} repeticiones`;
}

const FRESH = 28 * 86400000; // After four weeks away nobody starts by going up.
const BODY = 70; // With a weight belt the body goes up too: 5 kg more are not half as much again.
/**
 * The next weight, when last time every set of the plan reached the top of its repetitions with the same one.
 * It is the smallest step a gym usually has, and only if the bottom of the range is within reach with it
 * (Epley, with two repetitions left undone): from 5 to 7,5 kg takes more than reaching the top. Otherwise null.
 */
export function nextWeight(exercise, previous, now = Date.now()) {
  const range = repsRange(exercise.reps), sets = previous?.sets || [], weight = sets[0]?.weight;
  if (!range?.from || !weight || sets.length < exercise.sets || now - new Date(previous.finishedAt) > FRESH) return null;
  const step = exercise.weightMode === 'perDumbbell' ? weight % 1 || (weight > 10 && weight % 2) ? 2.5 : weight < 10 ? 1 : 2 : weight < 100 ? 2.5 : 5;
  const load = weight + (/dominada|fondos|lastr/i.test(exercise.name) ? BODY : 0);
  const enough = Math.max(range.to, Math.round((30 + range.from) * (load + step) / load) - 32);
  return sets.every(set => set.weight === weight && set.reps >= enough) ? { weight: weight + step, reps: range.from, reached: Math.min(...sets.map(set => set.reps)) } : null;
}

/** «3 series de 8 a 12». Times and free text keep their own words: «2 series · 30 s por lado». */
export function goalText(exercise) {
  const reps = repsText(exercise.reps), sets = plural(exercise.sets, 'serie', 'series');
  return / repetici(ón|ones)$/.test(reps) ? `${sets} de ${reps.replace(/ repetici(ón|ones)$/, '')}` : reps ? `${sets} · ${reps}` : sets;
}
