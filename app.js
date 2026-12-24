import { defaultRoutineData } from './default-routine.js';
import { loadState, saveState, saveSession, savedElsewhere, localDate, normalizeRoutine, getExerciseHistory, summarizeSession, marksBefore, createExport, importData, pendingBackup, clearHistory, createDraftSets, suggestNextSet, markSetEdited, compareExerciseProgress, compareSoFar, getPreviousExercise, estimateRM } from './data.js';
import { ROUTINE_TEMPLATES, planFor } from './routine-templates.js';
import { muscleOf, substitutes } from './exercises.js';
import { renderShareCard, saveCanvas, downloadCanvas, copyCanvas, shareCanvas, isAppleMobile } from './share.js';
import { createMotion } from './motion.js';
import { createAlarm, describe } from './alarm.js';
import { createPush, describePush } from './push.js';
import { createDock } from './dock.js';
import { createChart, sparkline } from './chart.js';
import { createOnboarding } from './onboarding.js';
import { markOnboardingSeen, shouldShowOnboarding } from './onboarding-state.js';
import { currentExercise, dayParts, dayTab, effortText, estimateMinutes, goalText, isRestDay, joinDay, nextSet, nextWeight, placeInWeek, plannedSets, plural, repsText, restShort, restText, sentence, splitDay, suggestDay, trainableExercises, upcoming, weekdayName, weekdayOf } from './plan.js';
import { $, $$, dateLabel, durationLabel, esc, icon, inField, kilos, muscleLabels, num, setText, timeLabel, typed, uid } from './ui.js';

const TITLE = document.title;
const ORDER = ['train', 'progress', 'history', 'routine', 'settings'];
const DAY_KEY = 'repite-day';
const BUSY = 'Tienes un entrenamiento en marcha. Cuando lo termines podrás cambiar tu rutina.';
const LIMITS = { weight: 5000, reps: 500, sets: 30, days: 31, exercises: 50 };
const sheet = $('#app-dialog'), shareSheet = $('#share-dialog'), flare = $('.glow-flare');
const motion = createMotion(document.documentElement);
const alarm = createAlarm();
const push = createPush({ covered: () => { const { enabled, sound } = alarm.status(); return enabled && sound === 'ready'; } });
const dock = createDock($('#dock'), motion);

const starter = planFor(3).routine; // Until someone chooses.
let state;
let warnings = [];
let storageRecovery = null;
try { ({ state, warnings, recovery: storageRecovery } = loadState(starter)); }
catch { state = { schemaVersion: 2, routine: structuredClone(starter), sessions: [], activeSession: null, legacyProgress: [], profile: { displayName: '', handle: '' }, selectedDay: 0, notes: '' }; warnings.push('No se pudo abrir la memoria de este navegador. Guarda una copia de tus datos antes de cerrar.'); }
// Adopt the explicit weight convention of known exercises in the original plan.
// Completed and active sessions retain the convention captured when recorded.
if (!state.activeSession) {
  const defaults = defaultRoutineData.days.flatMap(day => day.exercises);
  for (const exercise of state.routine.days.flatMap(day => day.exercises)) {
    const original = defaults.find(item => item.id === exercise.id && item.name === exercise.name);
    if (!exercise.weightMode && original?.weightMode) exercise.weightMode = original.weightMode;
  }
}

// What the person is looking at. None of it is training data.
let route = 'train';
let openExercise = null; // One exercise open at a time.
const openFolds = new Set();
let weekShift = 0; // 1 while looking at a workout of next week.
let selectedExercise = null;
let chartMetric = 'weight';
let chartRange = 'all';
let chart = null;
let reviewState = null;
let shownDate = localDate();
// The rest in progress. Its end is saved with the session; these only live on screen.
let restTotal = 90;
let restOrigin = null; // The set that started it: unchecking that set stops it.
let restOver = false;
let warnedOffline = false;
let ticking = 0;
let advancing = 0;
let toastTimeout;
let dialogAction = null;
let dialogClosed = null;
let share = null; // The session and the look of the image being made.
let shareRender = Promise.resolve();
let shareRevision = 0;
const invalidSetDrafts = new WeakMap();
/** What the history says about today's exercises. It cannot change while training, so it is read once and not at every tap. */
const remembered = new Map();
const remember = (key, read) => { if (!remembered.has(key)) remembered.set(key, read()); return remembered.get(key); };
const shareButtons = ['share-native', 'share-download', 'share-copy', 'share-file-download'];

const recordKey = exercise => JSON.stringify([plain(exercise.name).replace(/\s+/g, ' '), exercise.weightMode || 'total']);
const celebrationKey = record => JSON.stringify([state.activeSession?.id, recordKey(record)]);
// A restored draft may already hold a record; opening it is not another celebration.
const celebratedRecords = new Set(state.activeSession ? sessionSummary(state.activeSession).records.map(celebrationKey) : []);

function plain(text) { return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
function toast(message, tone = '') {
  clearTimeout(toastTimeout);
  const node = $('#toast');
  node.textContent = message;
  node.className = `toast visible ${tone}`;
  toastTimeout = setTimeout(() => node.classList.remove('visible'), 4000);
}
/** Repite can be open twice in a browser. The window that was left behind starts again with what the other one saved. */
function catchUp() { if (!savedElsewhere()) return false; location.reload(); return true; }
/** Every change goes through one of these two: it is saved, or it has not happened. */
function commit(change) {
  if (catchUp()) return false;
  // Saved workouts and old marks are never edited, so the way back only needs to know which ones there were.
  const { sessions, legacyProgress, ...rest } = state, previous = { ...structuredClone(rest), sessions: [...sessions], legacyProgress: [...legacyProgress] };
  remembered.clear();
  try { change(state); saveState(state); return true; }
  catch (error) { state = previous; notSaved(error); return false; }
}
/** For what only touches the workout in progress: a set, a rest, a note. The history is not written again. */
function commitSession(change) {
  if (catchUp()) return false;
  const previous = structuredClone(state.activeSession);
  try { change(state.activeSession); saveSession(state.activeSession, state.routine); return true; }
  catch (error) { state.activeSession = previous; notSaved(error); return false; }
}
const notSaved = error => toast(error.message || 'No se pudo guardar. Haz una copia de tus datos en Perfil.', 'error');
function recordOwner(session, record) {
  const value = record.type === 'weight' ? record.weight : record.estimatedRM;
  return session?.exercises.find(exercise => recordKey(exercise) === recordKey(record) && exercise.sets.some(set => set.done && (record.type === 'weight' ? set.weight : estimateRM(set.weight, set.reps)) === value))?.exerciseId;
}
const recordOf = (session, summary, entry) => summary.records.find(record => recordKey(record) === recordKey(entry) && recordOwner(session, record) === entry.exerciseId);
function sessionSummary(session, source = state) {
  const read = () => marksBefore([session], source.sessions, source.legacyProgress).get(session);
  return summarizeSession(session, [], [], source === state && session.id === state.activeSession?.id ? remember('marks', read) : read());
}
const bestOf = sets => sets.reduce((best, set) => !best || set.weight > best.weight || (set.weight === best.weight && set.reps > best.reps) ? set : best, null);
const doneSets = entry => entry?.sets.filter(set => set.done) || [];
const completedSets = session => session?.exercises.flatMap(doneSets) || [];
const totalSets = session => session.exercises.reduce((sum, entry) => sum + entry.sets.length, 0);
const weightUnit = exercise => exercise.weightMode === 'perDumbbell' ? 'kg por mancuerna' : 'kg';
const shortName = title => { const { group, focus, name } = dayParts(title); return group || focus || name; };
const titleHTML = title => { const { group, focus, name } = dayParts(title); return group ? `<span>${esc(group)}</span> <em class="line">${esc(focus)}</em>` : `<em>${esc(name)}</em>`; };
const recordText = record => record.type === 'weight' ? `Nuevo récord: ${kilos(record.weight)} ${weightUnit(record)}` : `Nueva fuerza máxima: ${num(record.estimatedRM)} ${weightUnit(record)}`;
const elapsedText = session => durationLabel((Date.now() - new Date(session.startedAt)) / 1000);
const stat = (label, value, unit = '') => `<div class="stat"><span class="stat-label">${label}</span><strong class="stat-value">${value}${unit ? `<small class="stat-unit">${unit}</small>` : ''}</strong></div>`;

// ---- Theme and navigation ----

function setTheme(theme, persist = true) {
  document.documentElement.dataset.theme = theme;
  $('meta[name="theme-color"]').content = theme === 'light' ? '#f1ece1' : '#0b0d0b';
  $('#theme-toggle').innerHTML = icon(theme === 'dark' ? 'sun' : 'moon');
  $('#theme-toggle').setAttribute('aria-label', theme === 'dark' ? 'Activar tema claro' : 'Activar tema oscuro');
  const choice = $(`#theme-choice [data-value="${theme}"]`);
  if (choice) choose(choice);
  if (persist) { try { localStorage.setItem('repite-theme', theme); } catch {} }
}
/** One choice among a few: a pill travels to it. Options are [value, text, icon]. */
const segmented = (id, label, action, options, current) => `<div class="segmented" id="${id}" role="group" aria-label="${label}"><span class="segment-pill" aria-hidden="true"></span>${options.map(([value, text, symbol]) => `<button data-action="${action}" data-value="${value}" class="${value === current ? 'active' : ''}" aria-pressed="${value === current}">${symbol ? icon(symbol) : ''}<span>${text}</span></button>`).join('')}</div>`;
function segment(id, still = false) { const group = $(`#${id}`); if (group) motion.pill($('.segment-pill', group), $('.active', group), id, still); }
function choose(button) {
  for (const option of $$('button', button.parentElement)) { option.classList.toggle('active', option === button); option.setAttribute('aria-pressed', String(option === button)); }
  segment(button.parentElement.id);
}
function navigate(next, scroll = true) {
  const previous = route, moving = previous !== next, page = $(`#${next}-page`);
  const left = moving ? motion.leave($(`#${previous}-page`)) : null;
  clearTimeout(advancing);
  route = next;
  document.body.dataset.route = next;
  if (!['progress', 'history'].includes(next)) reviewState = null;
  if (next === 'train' && moving && state.activeSession) state.selectedDay = state.activeSession.dayIndex;
  for (const element of $$('.page')) { element.hidden = element !== page; element.classList.toggle('active', element === page); }
  for (const button of $$('button[data-route]')) {
    button.classList.toggle('active', button.dataset.route === next);
    if (button.closest('nav')) button.setAttribute('aria-current', button.dataset.route === next ? 'page' : 'false');
  }
  renderPage();
  if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
  if (moving) motion.page(page, ORDER.indexOf(next) - ORDER.indexOf(previous), left);
  motion.pill($('.nav-pill'), $('.bottom-nav > .active'), 'nav');
  syncDock();
}
/** The tab you are already on takes you home: today's workout, or the top of the page. */
function goHome() {
  if (selectedExercise) { closeExercise(); return; }
  if (route === 'train' && !isCurrentActive()) { const day = dayForNow(false); if (day !== state.selectedDay || weekShift) { selectDay(day, 0); return; } }
  window.scrollTo({ top: 0, behavior: motion.still() ? 'instant' : 'smooth' });
}
function renderPage() {
  $('#profile-initial').textContent = state.profile.displayName ? initials(state.profile.displayName) : 'Tú';
  document.body.dataset.session = route === 'train' && isCurrentActive() ? 'open' : '';
  ({ train: renderTrain, progress: renderProgress, history: renderHistory, routine: renderRoutine, settings: renderSettings })[route]?.();
}
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('es');
function pageHead(title, lede = '', eyebrow = '') {
  return `<div class="page-head"><div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h1>${title}</h1>${lede ? `<p class="lede">${lede}</p>` : ''}</div></div>`;
}
/** A quiet drawer. It remembers whether it was open when the page is drawn again. */
function fold(id, symbol, title, summary, body) {
  return `<details class="fold" data-fold="${id}" ${openFolds.has(id) ? 'open' : ''}><summary>${icon(symbol)}<span>${title}</span>${summary ? `<small>${summary}</small>` : ''}${icon('down')}</summary><div class="fold-body"><div class="fold-inner">${body}</div></div></details>`;
}
function setFold(details, open) {
  const body = $('.fold-body', details), id = details.dataset.fold;
  if (open) { openFolds.add(id); delete details.dataset.folding; details.open = true; motion.accordion(body, true); }
  else { openFolds.delete(id); details.dataset.folding = ''; motion.accordion(body, false, () => { if ('folding' in details.dataset) { details.open = false; delete details.dataset.folding; } }); }
  if (open && id === 'days') motion.pill($('.day-pill'), $('.day-tab.active'), 'day', true);
  if (open && id === 'share-look') for (const name of SHARE_LOOK) segment(`share-${name}`, true);
  if (open) revealFold(details);
}
/** What a fold opens inside a sheet would stay behind its buttons: the sheet scrolls until it can be seen. */
function revealFold(details) {
  const dialog = details.closest('dialog');
  if (!dialog) return;
  const box = dialog.getBoundingClientRect(), tallest = parseFloat(getComputedStyle(dialog).maxHeight) || box.height, header = $('.dialog-header', dialog).getBoundingClientRect().bottom - box.top;
  const height = $('summary', details).offsetHeight + $('.fold-inner', details).scrollHeight, floor = box.bottom - $('.dialog-footer', dialog).offsetHeight - 6;
  if (details.getBoundingClientRect().top - Math.max(0, tallest - box.height) + height > floor) motion.follow(details, Math.max(box.bottom - tallest + header + 6, floor - height), dialog);
}
const emptyState = (symbol, title, description, button = '') => `<div class="empty-state"><div class="empty-icon">${icon(symbol)}</div><h2>${title}</h2><p>${description}</p>${button}</div>`;

// ---- Entrenar: which day ----

function currentDay() { return state.routine.days[state.selectedDay] || state.routine.days[0]; }
function isCurrentActive() { return Boolean(state.activeSession) && state.activeSession.dayIndex === state.selectedDay; }
/** The last workout saved from this day of the plan, from one date on and for so many days. */
function savedFrom(day, date, span) {
  const from = new Date(date), to = new Date(date);
  from.setHours(0, 0, 0, 0); to.setHours(0, 0, 0, 0); to.setDate(to.getDate() + span);
  return state.sessions.filter(session => { const at = new Date(session.finishedAt); return session.title === day.title && at >= from && at < to; }).at(-1) || null;
}
/** The workout that answers for a day: the one of its week if it has a weekday, today's if it does not. */
function savedSession(day, shift = weekShift) { return weekdayOf(day.title) === null ? savedFrom(day, new Date(), 1) : savedFrom(day, weekDate(0, shift), 7); }
const isFromToday = session => localDate(new Date(session.finishedAt)) === localDate();
const isUnfinished = day => !day.exercises.length && !/descanso|libre|recupera/i.test(day.title);
/** live · done (saved, see savedSession) · ready · rest (nothing to register, on purpose) · empty (nothing yet) */
function dayMode(day) {
  if (isCurrentActive()) return 'live';
  if (isRestDay(day)) return isUnfinished(day) ? 'empty' : 'rest';
  return savedSession(day) ? 'done' : 'ready';
}
/** A session decides first; then what was chosen by hand today; then the plan. */
function dayForNow(manual = true) {
  const { days } = state.routine;
  if (state.activeSession) return Math.min(state.activeSession.dayIndex, days.length - 1);
  if (manual) {
    try { const saved = JSON.parse(localStorage.getItem(DAY_KEY)); if (saved?.date === localDate() && days[saved.index]) return saved.index; } catch {}
  }
  const suggestion = suggestDay(state.routine, state.sessions);
  const done = suggestion.dated ? -1 : days.findIndex(day => savedSession(day));
  return done >= 0 ? done : suggestion.index;
}
function rememberDay(index) {
  try { if (index === null) localStorage.removeItem(DAY_KEY); else localStorage.setItem(DAY_KEY, JSON.stringify({ date: localDate(), index })); } catch {}
}
const isDated = () => state.routine.days.some(day => weekdayOf(day.title) !== null);
function weekDate(weekday, shift = weekShift) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - (date.getDay() + 6) % 7 + weekday + shift * 7);
  return date;
}
function dayDate(day) { const weekday = weekdayOf(day.title); return weekday === null ? null : weekDate(weekday); }
function dayTabs() {
  const dated = isDated(), today = localDate(), next = suggestDay(state.routine, state.sessions).index;
  return `<div class="day-tabs ${dated ? '' : 'named'}" role="group" aria-label="Días de tu plan"><span class="day-pill" aria-hidden="true"></span>${state.routine.days.map((day, index) => {
    const active = index === state.selectedDay, live = state.activeSession?.dayIndex === index, trained = !isRestDay(day) && Boolean(savedFrom(day, weekDate(0), 7));
    const date = dayDate(day), isToday = date ? localDate(date) === today : !dated && index === next;
    const mark = live ? 'En marcha' : trained ? 'Hecho' : isUnfinished(day) ? 'Vacío' : isRestDay(day) ? 'Descanso' : plural(trainableExercises(day).length, 'ejercicio', 'ejercicios');
    const spoken = `${date ? dateLabel(date.toISOString(), { weekday: 'long', month: 'long' }) : ''} ${dayParts(day.title).name}, ${mark.toLowerCase()}`;
    return `<button class="day-tab ${active ? 'active' : ''} ${isToday ? 'today' : ''} ${trained ? 'trained' : ''} ${live ? 'live' : ''}" data-action="select-day" data-day="${index}" aria-pressed="${active}" aria-label="${esc(spoken.trim())}"><span class="day-abbr">${esc(dayTab(day.title))}</span><span class="day-label">${dated ? trained && !live ? icon('check') : date ? date.getDate() : '·' : mark}</span></button>`;
  }).join('')}</div>`;
}
function selectDay(index, shift = weekShift) {
  const from = state.selectedDay, moving = from !== index || shift !== weekShift;
  const old = moving ? motion.leave($('.day-view'), { copy: true }) : null;
  const side = shift !== weekShift ? shift - weekShift : index - from;
  if (!commit(s => { s.selectedDay = index; })) return;
  clearTimeout(advancing);
  weekShift = shift;
  openExercise = isCurrentActive() ? currentExercise(state.activeSession) : null;
  rememberDay(index);
  document.body.dataset.session = isCurrentActive() ? 'open' : '';
  renderTrain();
  if (moving) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    motion.content($('.day-view'), side, old);
    motion.words($('#train-page h1'), { x: 16 * Math.sign(side), y: 0, wait: old ? 40 : 0 });
  }
  syncDock();
}
/** «Mañana toca Pierna B · Cuádriceps y posterior.» A rest day in between is said too: it is part of the plan. */
function nextText() {
  const next = upcoming(state.routine, state.selectedDay);
  if (!next) return '';
  return `${next.offset > 1 && next.when !== 'Después' ? 'Mañana, descanso. ' : ''}${next.when} toca ${dayParts(state.routine.days[next.index].title).name}.`;
}

// ---- Entrenar: the page ----

function dayEyebrow(day, mode) {
  if (mode === 'done') { const session = savedSession(day); return isFromToday(session) ? 'Hecho hoy' : `Hecho el ${new Date(session.finishedAt).toLocaleDateString('es-ES', { weekday: 'long' })}`; }
  const date = dayDate(day);
  if (!date) return suggestDay(state.routine, state.sessions).index === state.selectedDay ? 'Siguiente en tu plan' : 'Otro día de tu plan';
  const key = localDate(date), tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  return `${key === localDate() ? 'Hoy, ' : key === localDate(tomorrow) ? 'Mañana, ' : ''}${dateLabel(date.toISOString(), { weekday: 'long', month: 'long' })}`;
}
function planPage(day, mode) {
  const session = mode === 'done' ? savedSession(day) : null, date = dayDate(day);
  const isToday = date ? localDate(date) === localDate() : false;
  let head, body;
  if (mode === 'rest') {
    const notes = day.exercises.filter(item => item.note || item.name), weekday = sentence(dayParts(day.title).label || dayParts(day.title).name);
    head = pageHead(`${isToday || !date ? 'Hoy' : esc(weekday)}, <em>descanso.</em>`, '', esc(date ? dayEyebrow(day, mode).replace(/^Hoy, /, '') : 'Tu plan'));
    body = `<div class="rest-card">${icon('moon')}${notes.map(item => `<div>${item.name && !/^d[ií]a libre$/i.test(item.name) ? `<b>${esc(item.name)}</b>` : ''}<p>${esc(item.note || '')}</p></div>`).join('') || '<p>Hoy tu plan no tiene ejercicios. Descansar también cuenta.</p>'}</div>`;
  } else if (mode === 'empty') {
    head = pageHead(titleHTML(day.title), '', esc(dayEyebrow(day, mode)));
    body = '<div class="rest-card"><p>Este día todavía está vacío.</p></div>';
  } else {
    const summary = session && sessionSummary(session);
    const lede = summary ? `${durationLabel(summary.durationSeconds)} · ${plural(summary.sets, 'serie', 'series')} · ${num(summary.volume, 0)} kg movidos`
      : `${plural(trainableExercises(day).length, 'ejercicio', 'ejercicios')} · ${plural(plannedSets(day), 'serie', 'series')} · unos ${estimateMinutes(day)} min`;
    head = pageHead(titleHTML(day.title), lede, esc(dayEyebrow(day, mode)));
    if (session) head += `<div class="button-row after-head"><button class="btn secondary" data-action="session-detail" data-id="${esc(session.id)}">Ver resumen</button><button class="btn secondary" data-action="share-session" data-id="${esc(session.id)}">${icon('share')} Compartir</button></div>`;
    body = `<div class="exercise-list">${cards(day, mode, session)}</div>`;
  }
  const notes = String(state.notes || '').trim();
  const again = mode === 'done' && !state.activeSession ? '<div class="quiet-row"><button class="btn subtle" data-action="start-session">Repetir este entrenamiento</button></div>' : '';
  return `${dayTabs()}<div class="day-view">${head}${body}${again}<div class="folds">${fold('notes', 'note', 'Mis notas', notes ? esc(notes.slice(0, 26)) + (notes.length > 26 ? '…' : '') : 'Vacías', notesField('Lo que quieras recordar de tu entrenamiento', state.notes))}</div></div>`;
}
const notesField = (placeholder, value) => `<label class="field"><span class="sr-only">Notas</span><textarea id="session-notes" placeholder="${placeholder}" maxlength="5000">${esc(value)}</textarea></label>`;
function livePage(day) {
  const session = state.activeSession, done = completedSets(session).length, total = totalSets(session), notes = String(session.notes || '').trim();
  return `<header class="session-head"><span class="session-glass" aria-hidden="true"></span>
      <div class="session-top"><div class="session-copy"><p class="eyebrow"><i class="live-dot"></i><span id="session-elapsed">${elapsedText(session)}</span></p><h1>${esc(dayParts(session.title).name)}</h1></div><button class="icon-btn" data-action="session-menu" aria-label="Opciones del entrenamiento">${icon('more')}</button></div>
      <div class="session-progress"><div class="progress-track"><span style="transform:scaleX(${done / total})"></span></div><span id="session-count">${done} de ${plural(total, 'serie', 'series')}</span></div></header>
    <div class="day-view"><div class="exercise-list">${cards(day, 'live', session)}</div>
      <div class="folds">${fold('note', 'note', 'Nota de hoy', notes ? 'Escrita' : '', notesField('Cómo te has sentido, algo que recordar…', session.notes))}${fold('days', 'calendar', 'Ver otro día', '', dayTabs())}</div>
      <div class="quiet-row"><button class="btn subtle" data-action="finish-session">Terminar ahora</button></div></div>`;
}
function renderTrain() {
  const strip = $('.day-tabs')?.scrollLeft || 0, day = currentDay(), mode = dayMode(day);
  if (mode === 'live' && !entryOf(state.activeSession, { id: openExercise })) openExercise = currentExercise(state.activeSession);
  $('#train-page').innerHTML = mode === 'live' ? livePage(day) : planPage(day, mode);
  if (mode === 'live') shownExercises().forEach(restoreDrafts);
  const tabs = $('.day-tabs'), active = $('.day-tab.active', tabs);
  tabs.scrollLeft = strip;
  if (active) {
    const box = tabs.getBoundingClientRect(), tab = active.getBoundingClientRect();
    if (tab.left < box.left + 12) tabs.scrollLeft -= box.left + 24 - tab.left;
    else if (tab.right > box.right - 12) tabs.scrollLeft += tab.right - box.right + 24;
    if (box.width) motion.pill($('.day-pill', tabs), active, 'day');
  }
}

// ---- Entrenar: exercises ----

const entryOf = (session, exercise) => session?.exercises.find(entry => entry.exerciseId === exercise.id) || null;
const slotOf = entry => entry.slot ?? entry.exerciseId; // The exercise of the plan it stands for.
/** The exercises of a day. What was changed only for one workout is in its place, with the goals of the plan. */
function exercisesOf(day, session) {
  if (!session?.exercises.some(entry => entry.slot)) return day.exercises;
  return day.exercises.flatMap(exercise => {
    const entries = session.exercises.filter(entry => slotOf(entry) === exercise.id);
    return entries.length ? entries.map(({ slot, exerciseId, name, weightMode, muscleGroup }) => slot ? { ...exercise, id: exerciseId, name, weightMode, muscleGroup, note: '', instead: exercise.name } : exercise) : exercise;
  });
}
const shownExercises = () => { const day = currentDay(); return exercisesOf(day, isCurrentActive() ? state.activeSession : savedSession(day)); };
const exerciseAt = index => shownExercises()[index];
const lastExercise = exercise => remember(recordKey(exercise), () => getPreviousExercise(state, exercise.name, exercise.weightMode || 'total', state.activeSession?.startedAt, state.activeSession?.id));
const cardAt = index => $(`#train-page .exercise-card[data-exercise-index="${index}"]`);
const indexOf = id => shownExercises().findIndex(exercise => exercise.id === id);

function cards(day, mode, session) {
  let number = 0;
  return exercisesOf(day, session).map((exercise, index) => {
    if (!exercise.sets) return `<article class="exercise-card is-note" data-exercise-index="${index}"><div class="note-item"><span class="exercise-status">${icon('note')}</span><div class="exercise-copy"><h2 class="exercise-name">${esc(exercise.name)}</h2>${exercise.note ? `<p class="exercise-meta">${esc(exercise.note)}</p>` : ''}</div></div></article>`;
    number++;
    const open = openExercise === exercise.id, look = cardLook(exercise, mode, session, number);
    return `<article class="exercise-card ${mode === 'live' ? '' : 'is-preview'} ${open ? 'is-open' : ''} ${look.complete ? 'is-complete' : ''}" data-exercise-index="${index}" data-number="${number}">
      <h2 class="exercise-heading"><button class="exercise-toggle" data-action="toggle-exercise" aria-expanded="${open}" aria-controls="exercise-${index}"><span class="exercise-status" style="--progress:${look.progress}">${look.status}</span><span class="exercise-copy"><span class="exercise-name">${esc(exercise.name)}</span><span class="exercise-meta">${look.meta}</span></span><span class="exercise-chevron" aria-hidden="true">${icon('down')}</span></button></h2>
      <div class="exercise-body" id="exercise-${index}"><div class="exercise-inner">${mode === 'live' ? liveBody(exercise, index) : planBody(exercise, mode, session)}</div></div></article>`;
  }).join('');
}
function cardLook(exercise, mode, session, number) {
  const entry = entryOf(session, exercise), done = doneSets(entry);
  const complete = done.length > 0 && (mode === 'done' || done.length === entry.sets.length);
  return {
    complete,
    progress: entry && !complete ? done.length / entry.sets.length : 0,
    status: complete ? icon('check') : number,
    meta: complete ? `${plural(done.length, 'serie', 'series')} · mejor ${setText(bestOf(done))}`
      : mode === 'live' ? `${done.length} de ${plural(entry?.sets.length || 0, 'serie', 'series')}`
      : mode === 'done' ? 'Sin hacer' : `${plural(exercise.sets, 'serie', 'series')} · ${esc(repsText(exercise.reps))}`,
  };
}
const restSeconds = exercise => Math.round((exercise.timer || 1.5) * 60);
function goals(exercise, live) {
  // One sentence for both: «Deja 2 sin hacer» alone, above three sets, reads as two sets.
  const effort = effortText(exercise.rir), reps = live && exercise.reps ? repsText(exercise.reps) : '', goal = reps && effort ? `${reps}, ${effort.replace(/ repetici(ón|ones)/, '')}` : sentence(effort);
  return `<ul class="exercise-goal">${goal ? `<li><button data-action="glossary" aria-label="${esc(goal)}. ¿Qué significa?">${esc(goal)} ${icon('help')}</button></li>` : reps ? `<li>${esc(reps)}</li>` : ''}${live ? '' : `<li>Descanso ${restText(restSeconds(exercise))}</li>`}</ul>`;
}
function raiseHTML(exercise) {
  const previous = lastExercise(exercise), next = nextWeight(exercise, previous);
  return next ? `<p class="raise">${icon('up')}<span><b>Toca subir a ${kilos(next.weight)}\u00a0${weightUnit(exercise)}.</b> Llegaste a ${next.reached} repeticiones${previous.sets.length > 1 ? ' en todas las series' : ''}.</span></p>` : '';
}
const noteHTML = exercise => exercise.note ? `<p class="exercise-note">${icon('note')}<span>${esc(exercise.note)}</span></p>` : '';
function planBody(exercise, mode, session) {
  const today = mode === 'done' ? doneSets(entryOf(session, exercise)) : [], previous = today.length ? today : lastExercise(exercise)?.sets || [];
  const rows = previous.length ? previous.map(setText) : Array.from({ length: exercise.sets }, () => repsText(exercise.reps));
  return `${goals(exercise, false)}<p class="previous-set">${today.length ? isFromToday(session) ? 'Lo que has hecho hoy' : 'Lo que hiciste ese día' : previous.length ? 'Lo que hiciste la última vez' : 'Lo que toca'}${exercise.weightMode === 'perDumbbell' && previous.length ? ' · kg por mancuerna' : ''}</p>${mode === 'ready' ? raiseHTML(exercise) : ''}<div class="set-table plain">${rows.map((text, index) => `<div class="set-row"><span>Serie ${index + 1}</span><b>${esc(text)}</b></div>`).join('')}</div>${noteHTML(exercise)}`;
}
function liveBody(exercise, index) {
  const session = state.activeSession, entry = entryOf(session, exercise);
  if (!entry) return `<p class="previous-set">Este ejercicio no estaba en tu plan al empezar.</p>${noteHTML(exercise)}`;
  const previous = lastExercise(exercise)?.sets || [], waiting = entry.sets.findIndex(set => !set.done);
  return `${goals(exercise, true)}${exercise.instead ? `<p class="previous-set">Hoy, en lugar de <b>${esc(exercise.instead)}</b></p>` : ''}${previous.length ? `<p class="previous-set">La última vez: <b>${previous.map(setText).join(', ')}</b></p>` : ''}${raiseHTML(exercise)}
    <div class="set-table"><div class="set-labels" aria-hidden="true"><span></span><span>${exercise.weightMode === 'perDumbbell' ? 'Kg por mancuerna' : 'Peso (kg)'}</span><span>Repeticiones</span><span></span></div>
    ${entry.sets.map((set, at) => `<div class="set-row ${set.done ? 'is-done' : at === waiting ? 'is-next' : ''}" data-set-index="${at}"><span class="set-index">${at + 1}</span>
      <label class="set-input"><span class="sr-only">Peso (${weightUnit(exercise)}) de la serie ${at + 1} de ${esc(exercise.name)}</span><input type="text" inputmode="decimal" autocomplete="off" maxlength="8" placeholder="kg" value="${inField(set.weight)}" data-field="weight"></label>
      <label class="set-input"><span class="sr-only">Repeticiones de la serie ${at + 1} de ${esc(exercise.name)}</span><input type="text" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="${esc(exercise.reps || 'reps')}" value="${inField(set.reps)}" data-field="reps"></label>
      <button class="set-complete" data-action="complete-set" aria-label="${set.done ? 'Desmarcar' : 'Completar'} serie ${at + 1} de ${esc(exercise.name)}" aria-pressed="${set.done}">${icon('check')}</button></div>`).join('')}</div>
    <div class="exercise-facts">${facts(exercise, entry)}</div>
    <div class="set-footer"><div class="stepper" role="group" aria-label="Series de ${esc(exercise.name)}"><button class="mini-btn" data-action="remove-set" aria-label="Quitar la última serie" ${entry.sets.length < 2 ? 'disabled' : ''}>${icon('minus')}</button><span>${plural(entry.sets.length, 'serie', 'series')}</span><button class="mini-btn" data-action="add-set" aria-label="Añadir una serie">${icon('plus')}</button></div><button class="mini-btn" data-action="manual-rest">${icon('clock')} Descansar ${timeLabel(restSeconds(exercise))}</button>${waiting < 0 ? '' : `<button class="mini-btn wide" data-action="swap-exercise">${icon('swap')} Cambiar por otro ejercicio</button>`}</div>${noteHTML(exercise)}`;
}
function facts(exercise, entry) {
  if (!doneSets(entry).length) return '';
  const record = recordOf(state.activeSession, sessionSummary(state.activeSession), entry);
  return comparisonHTML(compareSoFar(entry, lastExercise(exercise)), 'training-comparison') + (record ? `<span class="record-tag live-record">${icon('trophy')} ${recordText(record)}</span>` : '');
}
function comparisonTitle({ kind, current, previous }, when) {
  if (kind === 'baseline') return 'Es tu primera vez: ya tienes con qué comparar';
  if (kind === 'same') return `Igual que ${when}`;
  const weight = current.weight - previous.weight, reps = current.reps - previous.reps, more = size => size > 0 ? 'más' : 'menos';
  const kg = `${kilos(Math.abs(weight))} kg`, times = plural(Math.abs(reps), 'repetición', 'repeticiones');
  return kind === 'reps' ? `${times} ${more(reps)} que ${when}`
    : kind === 'weight' ? `${kg} ${more(weight)} que ${when}`
    : more(weight) === more(reps) ? `${kg} y ${times} ${more(reps)} que ${when}` : `${kg} ${more(weight)} que ${when}, con ${times} ${more(reps)}`;
}
/** More weight for fewer repetitions is neither better nor worse, and it says so without colour. */
const isBetter = ({ kind, delta, current, previous }) => kind === 'mixed' ? current.weight > previous.weight && current.reps > previous.reps : delta > 0;
function comparisonHTML(comparison, look, when = 'la última vez') {
  if (!comparison) return '';
  const { current, previous } = comparison;
  return `<div class="progress-comparison ${isBetter(comparison) ? 'is-improvement' : ''} ${look}"><strong>${comparisonTitle(comparison, when)}</strong><span>Tu mejor serie: ${previous ? `antes ${setText(previous)}, ahora ${setText(current)}` : setText(current)}</span></div>`;
}
function restoreDrafts(exercise, index) {
  entryOf(state.activeSession, exercise)?.sets.forEach((set, at) => {
    for (const [field, value] of Object.entries(invalidSetDrafts.get(set) || {})) {
      const input = fieldAt(index, at, field);
      if (input) { input.value = value; input.setAttribute('aria-invalid', 'true'); }
    }
  });
}
const fieldAt = (index, at, field) => $(`[data-set-index="${at}"] [data-field="${field}"]`, cardAt(index) || document.createElement('i'));
/** Draws one card again without touching the rest of the page, so whatever is moving keeps moving. */
function refreshCard(index) {
  const card = cardAt(index), exercise = exerciseAt(index), look = cardLook(exercise, 'live', state.activeSession, card.dataset.number);
  card.classList.toggle('is-complete', look.complete);
  const status = $('.exercise-status', card);
  status.innerHTML = look.status;
  status.style.setProperty('--progress', look.progress);
  $('.exercise-meta', card).textContent = look.meta;
  $('.exercise-inner', card).innerHTML = liveBody(exercise, index);
  restoreDrafts(exercise, index);
  const done = completedSets(state.activeSession).length, total = totalSets(state.activeSession);
  $('#session-count').textContent = `${done} de ${plural(total, 'serie', 'series')}`;
  $('.progress-track > span').style.transform = `scaleX(${done / total})`;
}
function toggleCard(card, open) {
  card.classList.toggle('is-open', open);
  $('.exercise-toggle', card).setAttribute('aria-expanded', String(open));
  motion.accordion($('.exercise-body', card), open);
}
/** Opens one exercise and closes the other. The touched card stays under the finger unless it would not fit. */
function openCard(index, bring = false) {
  clearTimeout(advancing);
  const card = index === null ? null : cardAt(index), other = $('#train-page .exercise-card.is-open');
  const top = card?.getBoundingClientRect().top;
  openExercise = card ? exerciseAt(index).id : null;
  if (other && other !== card) toggleCard(other, false);
  if (card) { toggleCard(card, true); keepInSight(card, bring ? 0 : top); }
  syncDock();
}
/** Under the header and, if it fits, over the dock. */
function keepInSight(card, top) {
  const head = ($('.session-head')?.offsetHeight || 0) + 12, height = $('.exercise-heading', card).offsetHeight + $('.exercise-inner', card).scrollHeight;
  motion.follow(card, Math.max(head, Math.min(top, window.innerHeight - 180 - height)));
}

// ---- Entrenar: the session ----

/** Every set starts with what was done last time or, if that was full, with the next weight. */
function draftSets(exercise, count) {
  const previous = lastExercise(exercise), next = nextWeight(exercise, previous);
  return createDraftSets(count, next ? [{ ...next, done: true }] : previous?.sets || []);
}
function startSession() {
  if (state.activeSession) return;
  const day = currentDay();
  const exercises = trainableExercises(day).map(exercise => ({
    exerciseId: exercise.id, name: exercise.name, weightMode: exercise.weightMode || 'total', ...(exercise.muscleGroup ? { muscleGroup: exercise.muscleGroup } : {}),
    sets: draftSets(exercise, exercise.sets),
  }));
  if (!exercises.length) return;
  const old = motion.leave($('#train-page'), { copy: true });
  if (!commit(s => { s.activeSession = { id: uid(), title: day.title, dayIndex: s.selectedDay, startedAt: new Date().toISOString(), finishedAt: null, notes: '', exercises, restEndsAt: null, restName: '' }; })) return;
  celebratedRecords.clear();
  restOver = false; restOrigin = null; weekShift = 0;
  openExercise = exercises[0].exerciseId;
  if (alarm.status().enabled) alarm.unlock(); // Inside the tap: the sound of the first rest is ready.
  document.body.dataset.session = 'open';
  renderTrain();
  window.scrollTo({ top: 0, behavior: 'instant' });
  motion.content($('.day-view'), 0, old);
  motion.rise($('.session-head'), -$('.session-head').offsetHeight); // It drops from its own edge instead of being there at once.
  motion.words($('#train-page h1'));
  tick();
  syncDock();
}
const missingField = set => !Number.isFinite(set.weight) || set.weight < 0 || set.weight > LIMITS.weight ? 'weight' : !Number.isInteger(set.reps) || set.reps < 1 || set.reps > LIMITS.reps ? 'reps' : null;
function askField(index, at, field, explain) {
  fieldAt(index, at, field)?.focus();
  if (explain) toast(field === 'weight' ? 'Anota el peso. Si no llevas peso, escribe 0.' : 'Anota cuántas repeticiones has hecho.');
}
function completeSet(index, at, fromRow) {
  if (!isCurrentActive()) return;
  const exercise = exerciseAt(index), entry = entryOf(state.activeSession, exercise), set = entry?.sets[at];
  if (!set) return;
  const completing = !set.done, missing = completing && missingField(set);
  if (missing) { askField(index, at, missing, fromRow); return; }
  const previousRecords = new Set(completing ? sessionSummary(state.activeSession).records.map(recordKey) : []);
  const total = totalSets(state.activeSession), before = completedSets(state.activeSession).length / total;
  const origin = `${exercise.id}/${at}`;
  let next = null;
  // The set and its rest are saved together.
  if (!commitSession(session => {
    set.done = completing;
    if (completing) suggestNextSet(entry.sets, at);
    next = nextSet(session, exercise.id);
    if (completing && next) planRest(session, exercise);
    else if (completing || restOrigin === origin) session.restEndsAt = null;
  })) return;
  restOver = false;
  if (completing && next) startRest(exercise, origin);
  else if (completing || restOrigin === origin) stopRest();
  refreshCard(index);
  const button = $(`[data-set-index="${at}"] .set-complete`, cardAt(index));
  button.focus({ preventScroll: true });
  motion.setCompleted(button, $('.progress-track > span'), before, completedSets(state.activeSession).length / total, completing);
  if (completing && next) motion.spark(button, $('.dock-glass'));
  syncDock({ lead: completing && next ? 70 : 0 });
  if (completing) celebrate(exercise, entry, previousRecords);
  clearTimeout(advancing);
  if (completing && next && next.exerciseId !== exercise.id) advancing = setTimeout(() => openCard(indexOf(next.exerciseId), true), motion.still() ? 0 : 450);
}
function celebrate(exercise, entry, previousRecords) {
  const record = sessionSummary(state.activeSession).records.find(candidate => recordKey(candidate) === recordKey(entry));
  if (!record || previousRecords.has(recordKey(record)) || celebratedRecords.has(celebrationKey(record))) return;
  celebratedRecords.add(celebrationKey(record));
  const badge = $('.live-record', cardAt(indexOf(exercise.id)));
  motion.record(badge);
  motion.celebrate(badge, flare);
  toast(`${recordText(record)} en ${record.name}`, 'gold');
}
function changeSets(index, change) {
  if (!commitSession(session => change(entryOf(session, exerciseAt(index))))) return;
  refreshCard(index);
  syncDock();
}
function addSet(index) {
  const exercise = exerciseAt(index), entry = entryOf(state.activeSession, exercise), previous = doneSets(entry).at(-1);
  if (entry.sets.length >= LIMITS.sets) { toast(`Puedes anotar hasta ${LIMITS.sets} series por ejercicio.`); return; }
  changeSets(index, ({ sets }) => sets.push(previous ? createDraftSets(1, [previous])[0] : draftSets(exercise, sets.length + 1).at(-1)));
}
function removeSet(index) {
  const { sets } = entryOf(state.activeSession, exerciseAt(index));
  if (sets.length < 2) return;
  if (sets.at(-1).done) { toast('Esa serie ya está hecha. Desmárcala antes de quitarla.'); return; }
  changeSets(index, entry => entry.sets.pop());
}

// ---- Another exercise, only for today ----

const SWAPS_SHOWN = 6;
let swap = null; // The card that changes and what can take its place.
const swapIntro = done => `<p>${done ? `${done === 1 ? 'La serie que has hecho se queda' : `Las ${done} series que has hecho se quedan`}. ` : ''}Solo cambia hoy: tu plan sigue igual.</p>`;
function swapSheet(index) {
  const exercise = exerciseAt(index), entry = entryOf(state.activeSession, exercise), planned = currentDay().exercises.find(item => item.id === slotOf(entry));
  const options = substitutes({ ...exercise, muscleGroup: muscleOf(exercise) }, { today: [planned, ...state.activeSession.exercises], sessions: state.sessions, days: state.routine.days });
  if (entry.slot) options.unshift({ ...planned, planned: true });
  swap = { index, options, done: doneSets(entry).length };
  if (options.length) showSwaps(SWAPS_SHOWN); else swapForm();
}
function showSwaps(count) {
  const { index, options, done } = swap, shown = options.slice(0, count);
  showDialog({
    label: exerciseAt(index).name, title: '¿Cuál haces <em>en su lugar?</em>',
    body: `${swapIntro(done)}<div class="sheet-rows">${shown.map(({ name, weightMode, last, planned }, at) => row('swap-to', planned ? 'undo' : 'dumbbell', planned ? `Volver a ${esc(name)}` : esc(name), planned ? 'El de tu plan' : last ? `La última vez: ${setText(bestOf(last))}${weightMode === 'perDumbbell' ? ' por mancuerna' : ''}` : '', { data: `data-at="${at}"`, end: '' })).join('')}${options.length > count ? row('swap-more', 'down', 'Ver más', '', { end: '' }) : ''}${row('swap-other', 'edit', 'Escribir otro', '', { end: '' })}</div>`,
    cancel: 'Cancelar',
  });
}
function swapForm() {
  const { index, done } = swap, exercise = exerciseAt(index);
  showDialog({
    label: exercise.name, title: '¿Qué haces <em>en su lugar?</em>',
    body: `${swapIntro(done)}<div class="form-stack"><label class="field">Nombre<input id="swap-name" maxlength="140" placeholder="Escribe el ejercicio" enterkeyhint="done"></label>${weightModeField('swap-mode', 'total')}</div>${formError}`,
    confirm: 'Hacerlo hoy',
    action: () => {
      const name = $('#swap-name').value.trim();
      if (!name) { fail('Escribe el nombre del ejercicio.', '#swap-name'); return; }
      useToday(index, { name, weightMode: $('#swap-mode').value, muscleGroup: muscleOf(exercise) });
    },
  });
  $('#swap-name').focus();
}
/** The sets that are left are done with another exercise. The ones already marked stay as they were done. */
function useToday(index, option) {
  const from = exerciseAt(index), slot = slotOf(entryOf(state.activeSession, from)), planned = currentDay().exercises.find(item => item.id === slot);
  const back = recordKey(option) === recordKey(planned), { name, weightMode = 'total', muscleGroup } = back ? planned : option;
  if (recordKey(option) === recordKey(from)) { closeDialog(); return; }
  let id = null;
  const saved = commitSession(({ exercises }) => {
    const entry = exercises.find(item => item.exerciseId === from.id), done = doneSets(entry);
    const sets = draftSets({ ...planned, name, weightMode }, entry.sets.length - done.length);
    let next = exercises.find(item => item !== entry && slotOf(item) === slot && recordKey(item) === recordKey(option));
    if (next) next.sets.push(...sets);
    else {
      next = { exerciseId: back ? slot : uid(), ...(back ? {} : { slot }), name, weightMode, ...(muscleGroup ? { muscleGroup } : {}), sets };
      exercises.splice(exercises.indexOf(entry) + 1, 0, next);
    }
    entry.sets = done;
    if (!done.length) exercises.splice(exercises.indexOf(entry), 1);
    id = next.exerciseId;
  });
  if (!saved) return;
  openExercise = id;
  remembered.clear(); // The marks to beat are the ones of the new exercise.
  closeDialog();
  renderTrain();
  const card = cardAt(indexOf(id));
  keepInSight(card, card.getBoundingClientRect().top);
  motion.content($('.exercise-inner', card));
  $('.exercise-toggle', card).focus({ preventScroll: true });
  if (state.activeSession.restEndsAt) armRest(); // The notification says what comes next.
  syncDock();
}

// ---- The rest ----

function planRest(session, exercise) {
  session.restEndsAt = new Date(Date.now() + restSeconds(exercise) * 1000).toISOString();
  session.restName = exercise.name;
}
/** The rest is already saved: from here on the clock, the sound and the notification know about it. */
function startRest(exercise, origin = null) {
  restTotal = restSeconds(exercise);
  restOrigin = origin;
  restOver = false;
  armRest();
  tick();
  if (offersPush()) setTimeout(askForPush, 700);
}
function stopRest() {
  if (state.activeSession?.restEndsAt) commitSession(session => { session.restEndsAt = null; });
  restOrigin = null;
  alarm.cancel();
  push.cancel();
  tick();
}
const nextUp = () => nextSet(state.activeSession, restOrigin ? restOrigin.split('/')[0] : openExercise);
/** The sound of the app and, if the person wants it, a notification for when the phone is locked. */
async function armRest() {
  const { restEndsAt, restName } = state.activeSession, next = nextUp();
  alarm.arm(restEndsAt, restName);
  const ready = await push.arm(restEndsAt, next ? { title: 'Te toca', body: `${next.exercise.name} · serie ${next.setIndex + 1} de ${next.exercise.sets.length}` } : { title: 'Descanso terminado', body: 'No te quedan series.' });
  if (ready || warnedOffline || document.visibilityState !== 'visible') return;
  warnedOffline = true; // Once is enough: in a basement every rest would say it.
  toast('Sin conexión: la notificación de este descanso no llegará.', 'error');
}
const offersPush = () => { const { offered, supported, permission, asked } = push.status(); return offered && supported && permission === 'default' && !asked; };
/** Asked once, in the first rest: the only moment when it is clear what it is for. */
function askForPush() {
  if (!state.activeSession?.restEndsAt || document.querySelector('dialog[open]') || !offersPush()) return;
  push.later();
  showDialog({
    label: 'Mientras descansas', title: '¿Te avisamos <em>cuando te toque?</em>',
    body: '<p>Te llega una notificación al acabar cada descanso, aunque tengas el móvil bloqueado y música puesta.</p><p class="caption">Puedes cambiarlo cuando quieras en Perfil.</p>',
    confirm: 'Activar avisos', cancel: 'Ahora no',
    action: async () => { $('#dialog-confirm').disabled = true; await enablePush(); if (sheet.open) closeDialog(); },
  });
}
async function enablePush() {
  const { ios } = alarm.status().device, result = await push.enable({ title: 'Avisos activados', body: 'Así sabrás cuándo acaba cada descanso.' });
  if (result === 'ready') { if (alarm.status().mode === 'locked') alarm.setMode('mix'); if (state.activeSession?.restEndsAt) armRest(); }
  toast(result === 'ready' ? 'Avisos activados. Te hemos mandado uno de prueba.' : result === 'denied' ? describePush({ ...push.status(), permission: 'denied' }, { ios }) : 'No se pudo activar. Mira si tienes conexión y prueba otra vez.', result === 'ready' ? '' : 'error');
  return result === 'ready';
}
function endRest(late) {
  commitSession(session => { session.restEndsAt = null; });
  restOrigin = null;
  restOver = late < 5 * 60000; // Coming back much later is not «te toca».
  if (late < 3000) motion.flare(flare);
  const next = nextSet(state.activeSession, openExercise);
  $('#live').textContent = next ? `Descanso terminado. Te toca ${next.exercise.name}, serie ${next.setIndex + 1}.` : 'Descanso terminado.';
}
function tick() {
  clearTimeout(ticking);
  const session = state.activeSession, end = session?.restEndsAt ? new Date(session.restEndsAt).getTime() : 0, left = end - Date.now();
  if (end && left <= 0) endRest(-left);
  const seconds = left > 0 ? Math.ceil(left / 1000) : 0;
  document.title = seconds ? `${timeLabel(seconds)} · Descanso · Repite` : TITLE;
  document.body.dataset.ambient = seconds ? 'rest' : '';
  if (session) {
    const elapsed = $('#session-elapsed');
    if (elapsed) elapsed.textContent = elapsedText(session);
    syncDock();
    if (seconds && seconds <= 3) motion.beat($('#timer-value'));
  } else if (localDate() !== shownDate) {
    shownDate = localDate();
    weekShift = 0; openExercise = null;
    state.selectedDay = dayForNow();
    if (route === 'train') { renderTrain(); syncDock(); }
  }
  ticking = setTimeout(tick, seconds ? left % 1000 + 5 : 1000);
}

// ---- The dock: what now? ----

function dockModel() {
  const session = state.activeSession;
  if (session?.restEndsAt) {
    const left = Math.max(1, Math.ceil((new Date(session.restEndsAt) - Date.now()) / 1000));
    restTotal = Math.max(restTotal, left);
    const next = nextUp();
    const same = next?.exercise.name === session.restName;
    return { key: 'rest', state: 'rest', left, total: restTotal, label: left <= 10 ? 'Prepárate' : 'Descansa', hint: !next ? '' : same ? `Después, serie ${next.setIndex + 1}${missingField(next.set) ? '' : ` · ${setText(next.set)}`}` : `Después, ${next.exercise.name}` };
  }
  if (reviewState) return null;
  if (session && !(route === 'train' && isCurrentActive())) return { key: 'away/session', state: 'away', label: `En marcha · ${elapsedText(session)}`, value: shortName(session.title), action: { name: 'resume-session', text: 'Volver' } };
  if (route !== 'train') return null;
  const day = currentDay(), mode = dayMode(day);
  if (mode === 'live') return liveDock(session);
  if (mode === 'ready') return { key: 'start', state: 'start', action: { name: 'start-session', text: 'Empezar entrenamiento', icon: 'play' } };
  if (mode === 'empty') return { key: 'empty', state: 'start', action: { name: 'fill-day', text: 'Añadir ejercicios', icon: 'plus', data: { day: state.selectedDay } } };
  const { days } = state.routine, now = suggestDay(state.routine, state.sessions), waiting = now.today && now.index !== state.selectedDay && !isRestDay(days[now.index]) && !savedSession(days[now.index], 0);
  const next = waiting ? { index: now.index, offset: 0, when: 'Hoy' } : upcoming(state.routine, state.selectedDay);
  return next && { key: `next-day/${next.index}`, state: 'away', label: next.when, value: shortName(days[next.index].title), action: { name: 'select-day', text: 'Ver', data: { day: next.index, ahead: now.dated ? next.offset : 0 } } };
}
function liveDock(session) {
  const next = nextSet(session, openExercise);
  if (!next) return { key: 'finish', state: 'finish', action: { name: 'finish-session', text: 'Terminar entrenamiento', icon: 'check' } };
  const { exercise, setIndex, set } = next, index = indexOf(exercise.exerciseId), target = { exercise: index, set: setIndex };
  if (exercise.exerciseId !== openExercise) return { key: `go/${exercise.exerciseId}`, state: 'next', label: 'Siguiente ejercicio', value: exercise.name, action: { name: 'dock-open', text: 'Ir', icon: 'arrow', data: target } };
  const missing = missingField(set), label = `${restOver ? 'Te toca · s' : 'S'}erie ${setIndex + 1} de ${exercise.sets.length}`;
  return {
    key: `set/${exercise.exerciseId}/${setIndex}/${missing || 'done'}`, state: 'next', label,
    value: missing === 'weight' ? '¿Cuánto peso?' : missing ? '¿Cuántas reps?' : setText(set),
    tap: { name: 'dock-edit', data: { ...target, field: missing || 'weight' } },
    action: missing ? { name: 'dock-edit', text: 'Anotar', data: { ...target, field: missing } } : { name: 'dock-done', text: 'Hecha', icon: 'check', data: target },
  };
}
function syncDock(options) { dock.show(dockModel(), options); }

// ---- Sheets ----

/** `title` and `body` are HTML and arrive already escaped. An open sheet changes its content in place. */
function showDialog({ label = '', title, body = '', confirm = '', cancel = confirm ? 'Cancelar' : '', action = null, danger = false, extra = '', onClose = null }) {
  $('#dialog-label').textContent = label;
  $('#dialog-title').innerHTML = title;
  $('#dialog-body').innerHTML = body;
  $('#dialog-footer').innerHTML = `${confirm ? `<button class="btn ${danger ? 'danger' : 'primary'}" id="dialog-confirm">${confirm}</button>` : ''}${extra}${cancel ? `<button class="btn subtle" data-action="close-dialog">${cancel}</button>` : ''}`;
  dialogAction = action;
  dialogClosed = onClose;
  if (sheet.open) { sheet.scrollTop = 0; $('#dialog-title').focus({ preventScroll: true }); motion.content($('#dialog-body'), 1); }
  else { sheet.showModal(); motion.sheetIn(sheet); }
  motion.words($('#dialog-title'));
}
function closeDialog(info) {
  const closed = dialogClosed;
  dialogAction = dialogClosed = null;
  motion.sheetOut(sheet, info);
  closed?.();
}
const row = (action, symbol, title, detail = '', { data = '', look = '', end = 'chevron' } = {}) => `<button class="row-btn lead ${look}" data-action="${action}" ${data}>${icon(symbol)}<span><b>${title}</b>${detail ? `<small>${detail}</small>` : ''}</span>${end ? icon(end) : ''}</button>`;
const switchRow = (setting, title, detail, checked, { disabled = false, symbol = '' } = {}) => `<label class="switch-row ${symbol ? 'lead' : ''}">${symbol ? icon(symbol) : ''}<span><b>${title}</b>${detail ? `<small>${detail}</small>` : ''}</span><input type="checkbox" class="switch" role="switch" data-setting="${setting}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}></label>`;

function sessionMenu() {
  showDialog({
    label: dayParts(state.activeSession.title).name, title: 'Tu <em>entrenamiento.</em>',
    body: `${row('finish-session', 'check', 'Terminar ahora', 'Se guardan las series que has marcado.')}${switchRow('sound', 'Sonido al acabar el descanso', '', alarm.status().enabled, { symbol: 'bell' })}${push.status().offered && push.status().supported ? switchRow('push', 'Notificación al acabar', 'Aunque tengas el móvil bloqueado', push.status().on, { symbol: 'phone' }) : ''}${row('discard-session', 'trash', 'Descartar entrenamiento', 'Se borra lo de hoy. Tu historial se queda.', { look: 'danger' })}`,
  });
}
function discardSession() {
  showDialog({
    label: dayParts(state.activeSession.title).name, title: '¿Descartar <em>lo de hoy?</em>', body: '<p>Se borran las series de este entrenamiento. Todo lo que ya tenías guardado se queda.</p>', confirm: 'Descartar entrenamiento', danger: true,
    action: () => {
      if (!commit(s => { s.activeSession = null; })) return;
      closeDialog(); leaveSession();
    },
  });
}
/** The session is over, saved or not: the page goes back to being the plan. */
function leaveSession() {
  restOver = false; openExercise = null;
  stopRest();
  shownDate = localDate();
  renderPage();
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (route === 'train') motion.content($('.day-view'), 0);
  syncDock();
}
function glossary() {
  showDialog({
    title: '¿Qué <em>significa?</em>',
    body: `<dl class="glossary"><dt>Dejar repeticiones sin hacer</dt><dd>Termina la serie cuando todavía podrías hacer ese número de repeticiones más. En los planes de gimnasio se llama RIR.</dd><dt>Fuerza máxima</dt><dd>El peso que podrías levantar una sola vez, calculado con tus series. No hace falta que lo pruebes. También se llama 1RM.</dd><dt>Peso movido</dt><dd>Todo el peso que has levantado: peso por repeticiones, sumando cada serie. Con dos mancuernas cuentan las dos.</dd></dl><p class="caption">La fuerza máxima usa la fórmula de Epley con series de 1 a 12 repeticiones.</p>`,
    cancel: 'Entendido',
  });
}

// ---- The end of the workout: one sheet, two moments ----

const sessionStats = summary => `<div class="stats-row">${stat('Duración', durationLabel(summary.durationSeconds))}${stat('Series', summary.sets)}${stat('Peso movido', num(summary.volume, 0), 'kg')}</div>`;
const RECORDS_SHOWN = 3;
const recordList = records => records.length ? `<ul class="record-list">${records.slice(0, RECORDS_SHOWN).map(record => `<li>${icon('trophy')}<span><b>${esc(record.name)}</b><small>${recordText(record)}</small></span></li>`).join('')}${records.length > RECORDS_SHOWN ? `<li class="record-more">Y ${plural(records.length - RECORDS_SHOWN, 'récord', 'récords')} más</li>` : ''}</ul>` : '';
function finishSession() {
  const label = dayParts(state.activeSession.title).name;
  if (!completedSets(state.activeSession).length) {
    showDialog({ label, title: 'Aún no has marcado <em>ninguna serie</em>', body: '<p>Marca cada serie al terminarla y podrás guardar el entrenamiento.</p>', confirm: 'Seguir entrenando', action: () => closeDialog(), cancel: '', extra: '<button class="btn danger-text" data-action="discard-session">Descartar entrenamiento</button>' });
    return;
  }
  const session = structuredClone(state.activeSession);
  session.finishedAt = new Date().toISOString();
  const summary = sessionSummary(session), left = totalSets(session) - summary.sets;
  showDialog({
    label, title: left ? '¿Lo dejamos <em>aquí?</em>' : 'Buen <em>trabajo.</em>',
    body: `${left ? `<p>Te ${left === 1 ? 'queda 1 serie' : `quedan ${left} series`} sin marcar. Se ${summary.sets === 1 ? 'guarda la' : `guardan las ${summary.sets}`} que has hecho.</p>` : ''}${sessionStats(summary)}${recordList(summary.records)}`,
    confirm: 'Guardar entrenamiento', cancel: 'Seguir entrenando',
    action: () => {
      if (!commit(s => { delete session.restEndsAt; delete session.restName; s.sessions.push(session); s.activeSession = null; })) return;
      keepData();
      leaveSession();
      showDialog({
        label: 'Guardado en tu historial', title: 'Una más. <em>Repite.</em>', body: `<p>${esc(nextText()) || 'Ya puedes descansar.'}</p>${summary.recordCount ? recordList(summary.records) : ''}${backupOffer()}`,
        confirm: 'Listo', action: () => closeDialog(), cancel: '', extra: `<button class="btn secondary" data-action="share-session" data-id="${esc(session.id)}">${icon('share')} Compartir mi entrenamiento</button>`,
      });
      motion.celebrate($('#dialog-title'), flare);
    },
  });
}

// ---- Progreso ----

/** Dates still to come (a wrong clock, a file from elsewhere) are not progress yet. */
function progressSource() {
  const source = reviewState || state, now = Date.now(), today = localDate();
  return { ...source, sessions: source.sessions.filter(session => new Date(session.finishedAt).getTime() <= now), legacyProgress: source.legacyProgress.filter(record => record.date <= today) };
}
const latestFirst = groups => [...groups].sort((a, b) => new Date(b.records.at(-1).finishedAt || b.records.at(-1).date) - new Date(a.records.at(-1).finishedAt || a.records.at(-1).date));
function groupComparison({ name, weightMode, records }) {
  const exercise = record => record ? { name, weightMode, sets: [{ weight: record.weight, reps: record.reps, done: true }] } : null;
  return compareExerciseProgress(exercise(records.at(-1)), exercise(records.at(-2)));
}
const times = count => plural(count, 'vez', 'veces');
function reviewBanner() {
  if (!reviewState) return '';
  const { displayName, handle } = reviewState.profile;
  return `<div class="info-box review-banner"><p>Estás viendo los datos de <b>${esc(displayName || handle || 'otra persona')}</b>. No se han mezclado con los tuyos.</p><button class="btn secondary small" data-action="end-review">Volver a mis datos</button></div>`;
}
function weekPanel(source) {
  const trained = new Set(source.sessions.map(session => localDate(new Date(session.finishedAt)))), today = localDate();
  const days = Array.from({ length: 7 }, (_, i) => { const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() - 6 + i); return date; });
  const count = days.filter(date => trained.has(localDate(date))).length, spoken = `${reviewState ? 'Ha' : 'Has'} entrenado ${plural(count, 'día', 'días')} de los últimos 7`;
  return `<section class="panel week-panel"><div class="panel-heading"><h2 class="section-title">Últimos 7 días</h2><span class="caption">${plural(count, 'día entrenado', 'días entrenados')}</span></div>
    <div class="week-strip" role="img" aria-label="${spoken}">${days.map(date => { const key = localDate(date), done = trained.has(key); return `<span class="week-day ${done ? 'trained' : ''} ${key === today ? 'today' : ''}"><span>${date.toLocaleDateString('es-ES', { weekday: 'narrow' })}</span><b>${done ? icon('check') : date.getDate()}</b></span>`; }).join('')}</div>
    ${reviewState || !source.sessions.length ? '' : `<button class="btn secondary small wide" data-action="share-week">${icon('share')} Compartir mi semana</button>`}</section>`;
}
function renderProgress() {
  const source = progressSource(), groups = latestFirst(getExerciseHistory(source));
  const selected = selectedExercise && groups.find(group => group.id === selectedExercise);
  if (selected) { renderExercise(selected); return; }
  selectedExercise = chart = null;
  const month = localDate().slice(0, 7), monthly = source.sessions.filter(session => localDate(new Date(session.finishedAt)).startsWith(month));
  const volume = monthly.reduce((sum, session) => sum + summarizeSession(session).volume, 0);
  const whose = reviewState ? 'Su' : 'Tu', names = groups.map(group => plain(group.name));
  $('#progress-page').innerHTML = reviewBanner() + pageHead(`${whose} <em>progreso.</em>`) + (groups.length || source.sessions.length ? `
    <div class="dashboard-grid"><div class="metric-card">${stat('Entrenamientos<br>este mes', monthly.length)}</div><div class="metric-card">${stat('Peso movido<br>este mes', num(volume, 0), 'kg')}</div></div>
    ${weekPanel(source)}
    <div class="section-heading"><h2 class="section-title">Ejercicios</h2><span class="caption" id="exercise-count">${groups.length}</span></div>
    ${groups.length > 8 ? `<label class="search-field">${icon('search')}<span class="sr-only">Buscar un ejercicio</span><input type="search" id="exercise-search" placeholder="Buscar un ejercicio" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search"></label>` : ''}
    <div class="exercise-progress-list">${groups.map((group, index) => {
      const comparison = groupComparison(group), twin = names.filter(name => name === names[index]).length > 1;
      return `<button class="exercise-progress-item" data-action="exercise-progress" data-id="${esc(group.id)}" data-name="${esc(names[index])}"><h3>${esc(group.name)}</h3><span class="progress-last">${kilos(group.records.at(-1).weight)}<small> kg</small></span><span class="progress-note ${comparison && isBetter(comparison) ? 'is-up' : ''}">${twin ? `${group.weightMode === 'perDumbbell' ? 'Por mancuerna' : 'Peso total'} · ` : ''}${group.records.length > 1 && comparison ? comparisonTitle(comparison, 'la vez anterior') : `Lo ${reviewState ? 'ha' : 'has'} hecho ${times(group.records.length)}`}</span>${sparkline(group.records.map(record => record.weight))}</button>`;
    }).join('')}</div><p class="caption no-match" id="no-match" hidden>Ningún ejercicio se llama así.</p>` : emptyState('chart', 'Tu progreso empieza con un entrenamiento.', 'Marca tus series mientras entrenas. Aquí verás cómo suben tus pesos.', '<button class="btn primary" data-route="train">Ir a entrenar</button>'));
}
function searchExercises(text) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const item of $$('.exercise-progress-item')) { item.hidden = !words.every(word => item.dataset.name.includes(word)); if (!item.hidden) shown++; }
  $('#exercise-count').textContent = shown;
  $('#no-match').hidden = shown > 0;
}

const METRICS = {
  weight: { label: 'Peso', spoken: 'el peso', empty: '', about: 'El peso más alto de cada día.' },
  estimatedRM: { label: 'Fuerza máx.', spoken: 'la fuerza máxima', empty: 'Se calcula con series de 1 a 12 repeticiones, y aquí todavía no hay ninguna.', about: 'Lo que podrías levantar una sola vez, calculado con tus series.' },
  volume: { label: 'Peso movido', spoken: 'el peso movido', empty: 'Estas marcas antiguas solo guardaban el peso.', about: 'Peso por repeticiones, sumando todas tus series del día.' },
};
function renderExercise(group) {
  const rms = group.records.map(record => record.estimatedRM).filter(Number.isFinite), comparison = group.records.length > 1 ? groupComparison(group) : null;
  $('#progress-page').innerHTML = `<div class="detail-head"><span class="session-glass" aria-hidden="true"></span><button class="btn small back-button" data-action="progress-back">${icon('back')} Todos los ejercicios</button></div>${reviewBanner()}${pageHead(esc(group.name), `Lo ${reviewState ? 'ha' : 'has'} hecho ${times(group.records.length)}.`)}
    <div class="dashboard-grid"><div class="metric-card">${stat('Mejor peso', kilos(Math.max(...group.records.map(record => record.weight))), weightUnit(group))}</div><div class="metric-card">${stat('Fuerza máxima', rms.length ? num(Math.max(...rms)) : '—', rms.length ? weightUnit(group) : '')}</div></div>
    ${comparisonHTML(comparison, 'detail-comparison', 'la vez anterior')}
    <section class="chart-panel">${segmented('chart-metric', 'Qué quieres ver', 'chart-metric', Object.entries(METRICS).map(([key, { label }]) => [key, label]), chartMetric)}
      <div class="chart-read"><div><span class="stat-label" id="chart-when"></span><strong class="stat-value"><span id="chart-value"></span><small class="stat-unit" id="chart-unit"></small></strong></div><span class="badge" id="chart-change" hidden></span></div>
      <div id="chart" class="chart-host"></div><p class="chart-empty" id="chart-empty" hidden></p>
      <label class="field compact"><span class="sr-only">Desde cuándo</span><select id="chart-range">${[['all', 'Desde el principio'], ['90', 'Últimos 3 meses'], ['30', 'Últimos 30 días']].map(([value, label]) => `<option value="${value}" ${chartRange === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <p class="caption"><span id="chart-about"></span> <button class="text-btn" data-action="glossary">¿Qué significa?</button></p></section>
    <div class="section-heading"><h2 class="section-title">Día a día</h2><span class="caption">${weightUnit(group)}</span></div><div class="panel table-panel"><div class="table-scroll"><table class="chart-table"><thead><tr><th>Fecha</th><th>Peso</th><th>Reps</th><th>Movido</th><th>Fuerza máx.</th></tr></thead><tbody id="chart-rows"></tbody></table></div></div>`;
  chart = createChart($('#chart'), { still: motion.still, readout: ({ value, unit, date, last }) => {
    $('#chart-when').textContent = `${last ? 'La última vez · ' : ''}${shortDate(date)}`;
    $('#chart-value').textContent = chartMetric === 'weight' ? kilos(value) : num(value, chartMetric === 'volume' ? 0 : 1);
    $('#chart-unit').textContent = unit;
  } });
  drawChart(group);
  segment('chart-metric');
}
const shortDate = date => dateLabel(date, date.slice(0, 4) === localDate().slice(0, 4) ? {} : { year: 'numeric' }).replaceAll(' ', '\u00a0');
function drawChart(group = getExerciseHistory(progressSource()).find(item => item.id === selectedExercise)) {
  if (!group || !chart) return;
  const cutoff = chartRange === 'all' ? -Infinity : Date.now() - Number(chartRange) * 86400000;
  const records = group.records.filter(record => new Date(`${record.date.slice(0, 10)}T12:00:00`) >= cutoff), valid = records.filter(record => Number.isFinite(record[chartMetric]));
  const metric = METRICS[chartMetric], from = valid[0]?.[chartMetric], to = valid.at(-1)?.[chartMetric];
  const shown = chart.update(records, chartMetric, chartMetric === 'volume' ? 'kg' : weightUnit(group), `Gráfica de ${metric.spoken}, ${times(valid.length)}. Los mismos datos están en la tabla.`);
  $('.chart-read').hidden = !shown;
  $('#chart-empty').hidden = shown;
  $('#chart-empty').textContent = records.length ? metric.empty : 'No hay entrenamientos en estas fechas.';
  $('#chart-about').textContent = metric.about;
  const size = chartMetric === 'weight' ? kilos(Math.abs(to - from)) : num(Math.abs(to - from), chartMetric === 'volume' ? 0 : 1), change = size === '0' ? 0 : to - from, badge = $('#chart-change');
  badge.hidden = valid.length < 2;
  if (!badge.hidden) {
    badge.textContent = change ? `${change > 0 ? '+' : '−'}${size} kg desde el ${shortDate(valid[0].date)}` : `Igual que el ${shortDate(valid[0].date)}`;
    badge.className = `badge ${change > 0 ? 'done' : 'plain'}`;
  }
  $('#chart-rows').innerHTML = [...records].reverse().map(record => `<tr><td>${esc(shortDate(record.date))}</td><td>${kilos(record.weight)}</td><td>${record.reps ?? '—'}</td><td>${Number.isFinite(record.volume) ? num(record.volume, 0) : '—'}</td><td>${Number.isFinite(record.estimatedRM) ? num(record.estimatedRM) : '—'}</td></tr>`).join('');
}
function openExerciseProgress(id, card) {
  const page = $('#progress-page'), old = motion.leave(page, { copy: true, origin: card });
  progressScroll = window.scrollY;
  selectedExercise = id; chartMetric = 'weight'; chartRange = 'all';
  renderProgress();
  window.scrollTo({ top: 0, behavior: 'instant' });
  motion.page(page, 1, old);
}
let progressScroll = 0;
/** Back to the list, on the exercise it was left from. */
function closeExercise() {
  const page = $('#progress-page'), id = selectedExercise, old = motion.leave(page, { copy: true, origin: $('.back-button') });
  selectedExercise = null;
  renderProgress();
  window.scrollTo({ top: progressScroll, behavior: 'instant' });
  const card = $(`.exercise-progress-item[data-id="${CSS.escape(id)}"]`);
  motion.page(page, -1, old && { ...old, origin: centerOf(card) || old.origin });
  card?.focus({ preventScroll: true });
}
function centerOf(element) { const box = element?.getBoundingClientRect(); return box?.width ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null; }

// ---- Historial ----

const SHOWN = 40;
let historyShown = SHOWN;
const newestFirst = source => [...source.sessions].sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt));
function renderHistory() {
  const source = reviewState || state, sessions = newestFirst(source), year = new Date().getFullYear();
  const shown = sessions.slice(0, historyShown), marks = marksBefore(shown, source.sessions, source.legacyProgress);
  let month = '', html = '';
  for (const session of shown) {
    const date = new Date(session.finishedAt), key = localDate(date).slice(0, 7), summary = summarizeSession(session, [], [], marks.get(session)), name = dayParts(session.title).name;
    if (key !== month) {
      html += `${month ? '</div>' : ''}<h2 class="month-title">${esc(date.toLocaleDateString('es-ES', { month: 'long', ...(date.getFullYear() === year ? {} : { year: 'numeric' }) }))}</h2><div class="history-list">`;
      month = key;
    }
    html += `<article class="history-card"><button class="history-open" data-action="session-detail" data-id="${esc(session.id)}"><span class="history-date"><b>${date.getDate()}</b><span>${esc(date.toLocaleDateString('es-ES', { weekday: 'short' }))}</span></span><span class="history-copy"><span class="history-title">${esc(name)}</span><span class="history-stats">${durationLabel(summary.durationSeconds)} · ${plural(summary.sets, 'serie', 'series')} · ${num(summary.volume, 0)} kg</span>${summary.recordCount ? `<span class="record-tag">${icon('trophy')} ${plural(summary.recordCount, 'récord', 'récords')}</span>` : ''}</span></button>${reviewState ? '' : `<div class="button-row"><button class="icon-btn plain" data-action="share-session" data-id="${esc(session.id)}" aria-label="Compartir ${esc(name)} del ${esc(dateLabel(session.finishedAt, { month: 'long' }))}">${icon('share')}</button></div>`}</article>`;
  }
  const more = sessions.length - historyShown;
  $('#history-page').innerHTML = `${reviewBanner()}<div class="page-head"><div><h1>${reviewState ? 'Su' : 'Tu'} <em>historial.</em></h1>${sessions.length ? `<p class="lede">${plural(sessions.length, 'entrenamiento guardado', 'entrenamientos guardados')}.</p>` : ''}</div>${reviewState || !sessions.length ? '' : `<div class="head-actions"><button class="btn secondary small" data-action="export" data-kind="progress" aria-label="Enviar mi historial">${icon('share')} Enviar</button></div>`}</div>`
    + (sessions.length ? `${html}</div>${more > 0 ? `<div class="quiet-row"><button class="btn secondary" data-action="history-more">Ver ${more === 1 ? 'el anterior' : 'anteriores'}</button></div>` : ''}` : emptyState('calendar', 'Aquí se queda todo lo que entrenas.', 'Al terminar un entrenamiento, guárdalo. Podrás verlo y compartirlo cuando quieras.', reviewState ? '' : '<button class="btn primary" data-route="train">Ir a entrenar</button>'))
    + (source.legacyProgress.length ? '<p class="info-box">Tus pesos de la app anterior están en Progreso. No guardaban las repeticiones, por eso no salen aquí.</p>' : '');
}
function showSession(id) {
  const source = reviewState || state, session = source.sessions.find(item => item.id === id);
  if (!session) return;
  const summary = sessionSummary(session, source), { name } = dayParts(session.title);
  showDialog({
    label: dateLabel(session.finishedAt, { weekday: 'long', month: 'long', year: 'numeric' }), title: esc(name),
    body: `${sessionStats(summary)}${session.exercises.filter(entry => doneSets(entry).length).map(entry => {
      const record = recordOf(session, summary, entry);
      return `<section class="session-detail-exercise"><h3>${esc(entry.name)}</h3><p class="caption">${doneSets(entry).map(setText).join(' · ')}${entry.weightMode === 'perDumbbell' ? ' (por mancuerna)' : ''}</p>${record ? `<span class="record-tag">${icon('trophy')} ${recordText(record)}</span>` : ''}</section>`;
    }).join('')}${session.notes ? `<p class="exercise-note">${icon('note')}<span>${esc(session.notes)}</span></p>` : ''}${reviewState ? '' : row('delete-session', 'trash', 'Borrar este entrenamiento', '', { data: `data-id="${esc(id)}"`, look: 'danger', end: '' })}`,
    extra: reviewState ? '' : `<button class="btn secondary" data-action="share-session" data-id="${esc(id)}">${icon('share')} Compartir</button>`, cancel: 'Cerrar',
  });
}
function deleteSession(id) {
  const session = state.sessions.find(item => item.id === id);
  if (!session) return;
  showDialog({
    label: dayParts(session.title).name, title: '¿Borrar <em>este entrenamiento?</em>', body: `<p>Es el del ${esc(dateLabel(session.finishedAt, { weekday: 'long', month: 'long' }))}. También se quita de tu progreso y no se puede deshacer.</p>`, confirm: 'Borrar entrenamiento', danger: true,
    action: () => { if (!commit(s => { s.sessions = s.sessions.filter(item => item.id !== id); })) return; closeDialog(); renderPage(); syncDock(); toast('Entrenamiento borrado.'); },
  });
}

// ---- Rutina ----

const canEdit = () => { if (!state.activeSession) return true; toast(BUSY); return false; };
function renderRoutine() {
  const { days, name } = state.routine, busy = Boolean(state.activeSession), training = days.filter(day => !isRestDay(day)).length, rest = days.length - training;
  $('#routine-page').innerHTML = `${pageHead('Tu <em>rutina.</em>')}
    <section class="plan-card"><div class="plan-top"><div><h2 class="plan-name">${esc(name || 'Mi rutina')}</h2><p class="caption">${plural(training, 'día de entrenamiento', 'días de entrenamiento')}${rest ? ` · ${rest} de descanso` : ''}</p></div>${busy ? '' : `<button class="icon-btn plain" data-action="rename-routine" aria-label="Cambiar el nombre del plan">${icon('edit')}</button>`}</div>
      <div class="button-row"><button class="btn secondary" data-action="routine-templates">${icon('layers')} Cambiar de plan</button><button class="btn secondary" data-action="export" data-kind="routine" aria-label="Enviar mi rutina">${icon('share')} Enviar</button></div></section>
    ${busy ? `<p class="info-box">${BUSY}</p>` : ''}
    <div class="routine-days">${days.map((day, index) => routineDay(day, index, busy)).join('')}</div>
    ${busy ? '' : `<button class="btn add-day" data-action="add-day">${icon('plus')} Añadir un día</button>`}`;
}
function routineDay(day, index, busy) {
  const { name } = dayParts(day.title), count = trainableExercises(day).length, id = `routine-${index}`;
  const summary = count ? `${plural(count, 'ejercicio', 'ejercicios')} · ${plural(plannedSets(day), 'serie', 'series')}` : isUnfinished(day) ? 'Todavía vacío' : 'Sin ejercicios';
  const rows = day.exercises.map((exercise, at) => {
    const copy = `<span><b>${esc(exercise.name)}</b><small>${exercise.sets ? `${esc(goalText(exercise))} · descanso ${restShort(restSeconds(exercise))}` : esc(exercise.note || 'Nota')}</small></span>`;
    return busy ? `<div class="row-btn">${copy}</div>` : `<button class="row-btn" data-action="edit-exercise" data-day="${index}" data-index="${at}">${copy}${icon('chevron')}</button>`;
  }).join('');
  return `<details class="routine-day ${count ? '' : 'is-rest'}" data-fold="${id}" ${openFolds.has(id) ? 'open' : ''}><summary><span class="day-chip">${weekdayOf(day.title) === null ? index + 1 : esc(dayTab(day.title))}</span><span class="routine-copy"><h2>${esc(name)}</h2><span class="caption">${summary}</span></span>${icon('down')}</summary>
    <div class="fold-body"><div class="fold-inner routine-body">${rows}${busy ? '' : `<div class="button-row"><button class="btn secondary small" data-action="add-exercise" data-day="${index}">${icon('plus')} Añadir ejercicio</button><button class="btn subtle small" data-action="edit-day" data-day="${index}">Editar día</button></div>`}</div></div></details>`;
}
function forgetRoutineFolds() { for (const id of [...openFolds]) if (id.startsWith('routine-')) openFolds.delete(id); }
const formError = '<p id="form-error" class="form-error" role="alert"></p>';
function fail(message, field) { $('#form-error').textContent = message; if (field) { $(field).focus(); $(field).setAttribute('aria-invalid', 'true'); } }
/** Where something goes in a list. Only offered when there is more than one place. */
const placeField = (id, count, at) => count < 2 ? '' : `<label class="field">Lugar en la lista<select id="${id}">${Array.from({ length: count }, (_, i) => `<option value="${i}" ${i === at ? 'selected' : ''}>${i + 1}.º</option>`).join('')}</select></label>`;
const move = (list, from, to) => list.splice(to, 0, list.splice(from, 1)[0]);

function renameRoutine() {
  if (!canEdit()) return;
  showDialog({
    title: 'El nombre <em>de tu plan</em>', body: `<label class="field">Nombre<input id="routine-name" maxlength="100" value="${esc(state.routine.name || 'Mi rutina')}" enterkeyhint="done"></label>${formError}`, confirm: 'Guardar',
    action: () => { const name = $('#routine-name').value.trim(); if (!name) { fail('Escribe un nombre.', '#routine-name'); return; } if (commit(s => { s.routine.name = name; })) { closeDialog(); renderRoutine(); } },
  });
}
function dayEditor(index = null) {
  if (!canEdit()) return;
  const { days } = state.routine, adding = index === null, week = [0, 1, 2, 3, 4, 5, 6], was = adding ? days.length : index;
  const before = adding ? { weekday: isDated() ? week.find(weekday => !days.some(day => weekdayOf(day.title) === weekday)) ?? null : null, name: '' } : splitDay(days[index].title);
  showDialog({
    title: adding ? 'Un día <em>más</em>' : 'Editar <em>este día</em>',
    body: `<div class="form-stack"><label class="field">Día de la semana<select id="day-week"><option value="">Sin día fijo</option>${choices(week, before.weekday, weekdayName)}</select></label><label class="field">Nombre<input id="day-name" maxlength="100" value="${esc(before.name)}" placeholder="Pecho y espalda" enterkeyhint="done"></label><p class="caption">Si tiene un día de la semana, la app lo abre sola ese día.</p>${adding ? '' : placeField('day-place', days.length, index)}</div>${formError}${!adding && days.length > 1 ? row('delete-day', 'trash', 'Quitar este día', '', { data: `data-day="${index}"`, look: 'danger', end: '' }) : ''}`,
    confirm: adding ? 'Añadir día' : 'Guardar',
    action: () => {
      const picked = $('#day-week').value, weekday = picked === '' ? null : Number(picked), name = $('#day-name').value.trim();
      const same = !adding && weekday === before.weekday && name === before.name; // Then the title stays letter by letter: the history knows the day by it.
      if (!name && !same) { fail('Escribe un nombre para el día.', '#day-name'); return; }
      if (adding && days.length >= LIMITS.days) { fail(`Tu plan puede tener hasta ${LIMITS.days} días.`); return; }
      const title = same ? days[index].title : joinDay(weekday, name), place = Number($('#day-place')?.value ?? was);
      // A new weekday takes the day to its place in the week, unless the place has been chosen by hand.
      const at = weekday !== null && (adding || weekday !== before.weekday) && place === was ? placeInWeek(days.filter((_, i) => i !== index), weekday) : place;
      if (!commit(s => { const list = s.routine.days; if (adding) list.push({ title, exercises: [] }); else list[index].title = title; move(list, was, at); })) return;
      forgetRoutineFolds(); openFolds.add(`routine-${at}`);
      closeDialog(); planChanged();
    },
  });
}
const RESTS = [10, 15, 20, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 210, 240, 270, 300, 360, 420, 480, 540, 600, 720, 900];
const EFFORTS = ['RIR 0', 'RIR 0-1', 'RIR 1', 'RIR 1-2', 'RIR 2', 'RIR 2-3', 'RIR 3', 'RIR 3-4', 'RIR 4'];
const choices = (list, current, label) => list.map(value => `<option value="${esc(value)}" ${String(value) === String(current) ? 'selected' : ''}>${esc(label(value))}</option>`).join('');
const weightModeField = (id, current) => `<label class="field">Qué peso anotas<select id="${id}"><option value="total">El total</option><option value="perDumbbell" ${current === 'perDumbbell' ? 'selected' : ''}>El de una mancuerna (uso dos)</option></select></label>`;
function exerciseEditor(dayIndex, index = null) {
  if (!canEdit()) return;
  const list = state.routine.days[dayIndex].exercises, exercise = index === null ? {} : list[index], adding = index === null, note = !adding && !exercise.sets;
  if (adding && list.length >= LIMITS.exercises) { toast(`Un día puede tener hasta ${LIMITS.exercises} ejercicios.`); return; }
  const rest = restSeconds(exercise), effort = exercise.rir || '', count = list.length + (adding ? 1 : 0), at = adding ? count - 1 : index;
  const noteField = `<label class="field">${note ? 'Texto' : 'Nota'}<textarea id="ex-note" maxlength="1000" placeholder="Algo que quieras recordar al hacerlo">${esc(exercise.note)}</textarea></label>`;
  showDialog({
    label: dayParts(state.routine.days[dayIndex].title).name, title: adding ? 'Nuevo <em>ejercicio</em>' : note ? 'Editar <em>esta nota</em>' : 'Editar <em>ejercicio</em>',
    body: `<div class="form-stack"><label class="field">Nombre<input id="ex-name" maxlength="140" value="${esc(exercise.name)}" placeholder="Press de banca con barra" enterkeyhint="done"></label>${note ? noteField : `
      <div class="form-grid three"><label class="field">Series<select id="ex-sets">${choices(Array.from({ length: LIMITS.sets }, (_, i) => i + 1), exercise.sets || 3, value => value)}</select></label>
      <label class="field">Repeticiones<input id="ex-reps" maxlength="20" value="${esc(exercise.reps || '8-12')}" placeholder="8-12" enterkeyhint="done"></label>
      <label class="field">Descanso<select id="ex-rest">${choices(RESTS.includes(rest) ? RESTS : [...RESTS, rest].sort((a, b) => a - b), rest, restShort)}</select></label></div>
      <label class="field">Esfuerzo<select id="ex-rir"><option value="">Sin indicar</option>${choices(!effort || EFFORTS.includes(effort) ? EFFORTS : [...EFFORTS, effort], effort, value => sentence(effortText(value)))}</select></label>
      ${weightModeField('ex-weight-mode', exercise.weightMode)}
      ${fold('editor', 'more', 'Más opciones', '', `<div class="form-stack"><label class="field">Músculo principal<select id="ex-muscle"><option value="">Sin indicar</option>${Object.entries(muscleLabels).map(([value, label]) => `<option value="${value}" ${exercise.muscleGroup === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>${placeField('ex-place', count, at)}${noteField}</div>`)}`}</div>${formError}${adding ? '' : row('delete-exercise', 'trash', note ? 'Quitar esta nota' : 'Quitar este ejercicio', '', { data: `data-day="${dayIndex}" data-index="${index}"`, look: 'danger', end: '' })}`,
    confirm: adding ? 'Añadir ejercicio' : 'Guardar',
    action: () => {
      const name = $('#ex-name').value.trim();
      if (!name) { fail('Escribe el nombre del ejercicio.', '#ex-name'); return; }
      let next = { ...exercise, name, note: $('#ex-note').value.trim() };
      if (!note) {
        const reps = $('#ex-reps').value.trim(), seconds = Number($('#ex-rest').value), muscleGroup = $('#ex-muscle').value;
        if (!reps) { fail('Escribe cuántas repeticiones quieres hacer. Por ejemplo, 8-12.', '#ex-reps'); return; }
        next = { id: exercise.id || uid(), name, sets: Number($('#ex-sets').value), reps, weightMode: $('#ex-weight-mode').value, timer: seconds / 60, rest: `${seconds} s`, rir: $('#ex-rir').value, note: next.note, ...(muscleGroup ? { muscleGroup } : {}) };
      }
      const place = Number($('#ex-place')?.value ?? at);
      if (commit(s => { const { exercises } = s.routine.days[dayIndex]; if (adding) exercises.push(next); else exercises[index] = next; move(exercises, at, place); })) { closeDialog(); planChanged(); }
    },
  });
}
/** Asks before taking something out of the plan. What was trained stays in the history. */
function removeFromPlan(title, text, confirm, change) {
  if (!canEdit()) return;
  showDialog({ title, body: `<p>${text}</p>`, confirm, danger: true, action: () => { if (commit(change)) { closeDialog(); planChanged(); } } });
}
function deleteDay(index) {
  removeFromPlan('¿Quitar <em>este día?</em>', `«${esc(dayParts(state.routine.days[index].title).name)}» sale de tu plan. Tu historial se queda.`, 'Quitar día', s => {
    s.routine.days.splice(index, 1);
    forgetRoutineFolds();
  });
}
function deleteExercise(dayIndex, index) {
  removeFromPlan('¿Quitar <em>del plan?</em>', `«${esc(state.routine.days[dayIndex].exercises[index].name)}» sale de este día. Lo que ya has entrenado se queda en tu progreso.`, 'Quitar del plan', s => { s.routine.days[dayIndex].exercises.splice(index, 1); });
}
/** The plan is another one: show it, and let Entrenar choose its day again. */
function planChanged() {
  if (!state.activeSession) { rememberDay(null); weekShift = 0; openExercise = null; state.selectedDay = dayForNow(false); }
  if (route === 'routine') renderRoutine(); else renderPage();
  syncDock();
}
function usePlan(routine, message) {
  if (!commit(s => { s.routine = normalizeRoutine(structuredClone(routine)); })) return;
  forgetRoutineFolds();
  closeDialog();
  planChanged();
  if (!state.sessions.length && state.routine.days.some(day => !isRestDay(day))) navigate('train'); // Someone new sees where it starts.
  if (message) toast(message);
}
/** A ready-made plan as it came can always be chosen again, so nothing is lost by leaving it. */
const isReadyMade = () => { const plan = JSON.stringify(state.routine); return ROUTINE_TEMPLATES.some(({ options }) => options.some(option => JSON.stringify(normalizeRoutine(option.routine)) === plan)); };
function replaceRoutine(routine, message = 'Plan cambiado.') {
  if (!canEdit()) return;
  if (isReadyMade()) { usePlan(routine, message); return; }
  showDialog({
    title: '¿Cambiar <em>de plan?</em>', body: `<p>«${esc(state.routine.name || 'Mi rutina')}» dejará de ser tu rutina. Tu historial y tus marcas se quedan.</p>${row('export', 'download', 'Guardar antes mi plan actual', '', { data: 'data-kind="routine"' })}`, confirm: 'Cambiar de plan',
    action: () => usePlan(routine, message),
  });
}
/** The plan the app was born with is somebody's: it is only offered to whoever has trained with it. */
const knowsOriginal = () => state.routine.name === defaultRoutineData.name || state.sessions.some(session => defaultRoutineData.days.some(day => day.title === session.title));
function chooseTemplate() {
  if (!canEdit()) return;
  showDialog({
    title: 'Elige <em>cómo entrenar.</em>', cancel: '',
    body: `<p>Tu historial se queda aunque cambies de plan.</p><div class="template-options">${ROUTINE_TEMPLATES.map(template => `<section class="template-option"><h3>${esc(template.name)}</h3><p class="caption">${esc(template.description)}</p><div class="button-row">${template.options.map(option => `<button class="btn secondary small" data-action="preview-template" data-template="${esc(template.id)}" data-days="${option.days}">${esc(option.label)}</button>`).join('')}</div></section>`).join('')}</div>
      <div class="sheet-rows">${row('blank-routine', 'plus', 'Empezar un plan vacío', 'Tú añades los días y los ejercicios.')}${knowsOriginal() ? row('original-routine', 'undo', 'Volver al plan original', esc(defaultRoutineData.name)) : ''}${row('import', 'upload', 'Abrir un plan que te han enviado', 'Un archivo de Repite.')}</div>`,
  });
}
function previewTemplate(id, days) {
  const template = ROUTINE_TEMPLATES.find(item => item.id === id), option = template?.options.find(item => item.days === days);
  if (!option || !canEdit()) return;
  showDialog({
    label: `${template.name} · ${option.label}`, title: 'Así queda <em>tu semana.</em>',
    body: option.routine.days.map(day => `<section class="session-detail-exercise"><h3>${esc(day.title)}</h3><p class="caption">${day.exercises.map(exercise => esc(exercise.name)).join(' · ')}</p></section>`).join(''),
    confirm: 'Usar este plan', cancel: '', extra: '<button class="btn subtle" data-action="routine-templates">Ver otros</button>',
    action: () => usePlan(option.routine, 'Plan listo.'),
  });
}

// ---- The first visit: one question, and there is a plan ----

let firstDays = 3;
function welcome() {
  const { ios, installed } = alarm.status().device;
  markOnboardingSeen('started');
  if (!ios || installed) { askDays(); return; }
  // On the iPhone the installed app keeps its own data, so this has to be said before anything is written down.
  const step = (symbol, title, detail = '') => `<li class="row-btn lead">${icon(symbol)}<span><b>${title}</b>${detail ? `<small>${detail}</small>` : ''}</span></li>`;
  showDialog({
    label: 'Entrena. Anota. Repite.', title: 'Primero, ponla <em>en tu inicio.</em>',
    body: `<ol class="steps">${step('share', 'Pulsa Compartir', `Si no lo ves, está en ${icon('more')}`)}${step('plus', 'Elige «Añadir a pantalla de inicio»')}${step('phone', 'Ábrela desde ahí', 'Lo que entrenas se guarda en esa app, no en el navegador.')}</ol>`,
    extra: '<button class="btn secondary" data-action="first-question">Seguir en el navegador</button>', cancel: '',
  });
}
function firstPlan() {
  const { name, description, routine } = planFor(firstDays), [day] = routine.days;
  return `<h3>${esc(name)}</h3><p class="caption">${esc(description)}</p><p class="caption">${plural(trainableExercises(day).length, 'ejercicio', 'ejercicios')} al día, unos ${estimateMinutes(day)} min.</p>`;
}
function askDays() {
  showDialog({
    label: 'Entrena. Anota. Repite.', title: '¿Cuántos días entrenas <em>a la semana?</em>',
    body: `${segmented('first-days', 'Días a la semana', 'first-days', [2, 3, 4, 5, 6].map(days => [days, days]), firstDays)}
      <section class="template-option" id="first-plan" aria-live="polite">${firstPlan()}</section><p class="caption">Sin días fijos: cada vez te toca el siguiente. Puedes cambiarlo todo en Rutina.</p>${row('own-routine', 'edit', 'Ya tengo mi rutina', 'Escríbela aquí o abre un archivo')}`,
    confirm: 'Empezar con este plan', cancel: '', extra: '<button class="btn subtle" data-action="first-guide">Ver antes cómo funciona</button>',
    action: () => usePlan(planFor(firstDays).routine, 'Plan listo.'),
  });
  segment('first-days', true);
}
function chooseDays(button) {
  firstDays = numberOf(button, 'value');
  choose(button);
  $('#first-plan').innerHTML = firstPlan();
}
function ownRoutine() {
  showDialog({
    label: 'Ya tengo mi rutina', title: '¿Cómo la <em>pasamos aquí?</em>', cancel: '',
    body: `<div class="sheet-rows">${row('blank-routine', 'edit', 'Escribirla', 'Añades tus días y tus ejercicios.')}${row('import', 'upload', 'Abrir un archivo', 'Un plan que te han enviado o una copia tuya.')}</div>`,
    extra: '<button class="btn subtle" data-action="first-question">Volver</button>',
  });
}

// ---- Perfil ----

function renderSettings() {
  const { displayName, handle } = state.profile, theme = document.documentElement.dataset.theme, { device } = alarm.status();
  $('#settings-page').innerHTML = `${pageHead('Tu <em>perfil.</em>')}
    ${storageRecovery?.raw ? `<div class="info-box"><p>Hay una copia de tus datos que no se pudo abrir. Guárdala: puede servir para recuperarlos.</p><button class="btn secondary small" data-action="export-recovery">Guardar la copia</button></div>` : ''}
    <div class="settings-grid">
    <section class="settings-panel"><form id="profile-form"><div class="profile-top"><span class="avatar" id="avatar" aria-hidden="true">${displayName ? esc(initials(displayName)) : icon('user')}</span><label class="field">Tu nombre<input name="displayName" autocomplete="nickname" maxlength="80" placeholder="Cómo te llamas" value="${esc(displayName)}" enterkeyhint="done"></label></div><label class="field">Tu @usuario<input name="handle" autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="60" placeholder="@tuusuario" value="${esc(handle)}" enterkeyhint="done"></label><p class="caption">Sale en las imágenes que compartes. Se guarda solo.</p><button type="submit" hidden></button></form></section>
    ${restPanel()}
    <section class="settings-panel"><h2>Aspecto</h2>${segmented('theme-choice', 'Aspecto', 'theme', [['dark', 'Oscuro', 'moon'], ['light', 'Claro', 'sun']], theme)}</section>
    ${device.ios && !device.installed ? `<section class="settings-panel"><h2>Ponla en tu pantalla de inicio</h2><p class="caption">En Safari, pulsa Compartir ${icon('share')} (si no lo ves, está en ${icon('more')}) y elige «Añadir a pantalla de inicio». Se abre como una app más y funciona sin conexión.</p><p class="caption">Además, tus datos están más seguros: Safari puede borrar los de una página que llevas siete días sin abrir.${state.sessions.length ? ' Guarda antes una copia: la app nueva empieza vacía y ahí podrás abrirla.' : ''}</p></section>` : ''}
    <section class="settings-panel"><h2>Ayuda</h2>${row('open-guide', 'play', 'Tutorial rápido', '4 pasos', { data: 'data-guide-mode="simple"' })}${row('open-guide', 'book', 'Guía detallada', '7 pasos', { data: 'data-guide-mode="detailed"' })}${row('glossary', 'help', '¿Qué significa?', 'Las palabras del gimnasio, explicadas')}</section>
    <section class="settings-panel full"><h2>Tus datos</h2><p class="caption">Están solo en este móvil. Guarda una copia de vez en cuando y antes de cambiar de teléfono.</p>${row('export', 'download', 'Guardar una copia', backupText(lastBackup()), { data: 'data-kind="backup"' })}${row('import', 'upload', 'Abrir un archivo', 'Una copia tuya, o un plan o un historial que te envíen')}${row('export', 'list', 'Enviar mi rutina', 'Días, ejercicios y descansos', { data: 'data-kind="routine"' })}${row('export', 'share', 'Enviar mi historial', 'Para tu entrenador o un amigo', { data: 'data-kind="progress"' })}${row('clear-history', 'trash', 'Borrar mi historial', 'Tu rutina y tu perfil se quedan', { look: 'danger' })}</section></div>`;
  segment('theme-choice');
}
function restPanel() {
  const status = alarm.status(), { enabled, keepAwake, mode, can } = status, text = describe(status), notice = push.status();
  return `<section class="settings-panel" id="rest-panel"><h2>Al acabar el descanso</h2>
    ${notice.offered ? switchRow('push', 'Notificación', describePush(notice, status.device), notice.on, { disabled: !notice.supported || notice.permission === 'denied' }) : ''}
    ${switchRow('sound', 'Sonido', text.sound, enabled && can.soundInApp, { disabled: !can.soundInApp })}
    <div class="switch-group" ${enabled ? '' : 'hidden'}>${switchRow('awake', 'Dejar la pantalla encendida', text.awake, keepAwake && can.keepScreenOn, { disabled: !can.keepScreenOn })}${notice.on ? '' : switchRow('locked', 'Sonar con el móvil bloqueado', text.locked, mode === 'locked')}</div>
    <button class="btn secondary small wide" data-action="test-sound" ${enabled && can.soundInApp ? '' : 'hidden'}>${icon('bell')} Probar el sonido</button>${text.note && !notice.offered ? `<p class="caption">${esc(text.note)}</p>` : ''}</section>`;
}
async function changePush(input) {
  if (!input.checked) push.disable();
  else { input.disabled = true; input.checked = await enablePush(); input.disabled = false; }
  if (input.isConnected && $('#rest-panel')?.contains(input)) $('#rest-panel').outerHTML = restPanel();
}
function changeSetting(input) {
  const { setting } = input.dataset, on = input.checked;
  if (setting === 'push') { changePush(input); return; }
  if (setting === 'sound') { alarm.setEnabled(on); if (on) alarm.unlock(); }
  if (setting === 'awake') alarm.setKeepAwake(on);
  if (setting === 'locked') alarm.setMode(on ? 'locked' : 'mix');
  const panel = $('#rest-panel');
  if (setting === 'sound' && panel?.contains(input)) { $('.switch-group', panel).hidden = !on; $('[data-action="test-sound"]', panel).hidden = !on; }
}
async function testSound() {
  toast(await alarm.test() ? '¿Lo has oído? Si no, sube el volumen y quita el modo silencio.' : 'El sonido aún no está listo. Toca otra vez.');
}
function confirmClearHistory() {
  const { sessions, legacyProgress } = state;
  showDialog({
    label: 'Borrar mi historial', title: '¿Seguro que <em>quieres borrarlo?</em>',
    body: `<p>Se ${sessions.length === 1 ? 'borra' : 'borran'} <b>${plural(sessions.length, 'entrenamiento', 'entrenamientos')}</b>${legacyProgress.length ? ` y <b>${plural(legacyProgress.length, 'marca antigua', 'marcas antiguas')}</b>` : ''}, con sus gráficas y sus récords. No se puede deshacer.</p><p>Tu rutina, tu perfil y el entrenamiento en marcha se quedan.</p>${row('export', 'download', 'Guardar antes una copia', '', { data: 'data-kind="backup"' })}${formError}`,
    confirm: 'Borrar mi historial', danger: true,
    action: () => {
      if (catchUp()) return;
      try {
        state = clearHistory(state);
        remembered.clear();
        storageRecovery = null; reviewState = null; selectedExercise = null;
        closeDialog(); renderSettings(); toast('Historial borrado.');
      } catch (error) {
        if (error.state) { state = error.state; remembered.clear(); reviewState = null; selectedExercise = null; }
        fail(error.message || 'No se pudo borrar. Inténtalo otra vez.');
      }
    },
  });
  $('[data-action="close-dialog"]', sheet).focus();
}

// ---- Files ----

const FILES = { routine: 'Rutina', progress: 'Historial', backup: 'Copia' };
const BACKUP_KEY = 'repite-backup'; // When the last copy was saved. It is about this phone, so it is not part of the copy.
function lastBackup() { try { const { at } = JSON.parse(localStorage.getItem(BACKUP_KEY)); return Number.isFinite(Date.parse(at)) ? at : null; } catch { return null; } }
const backupText = at => !at ? 'Rutina, historial y perfil' : localDate(new Date(at)) === localDate() ? 'La última, hoy' : `La última, el ${dateLabel(at, { month: 'long' })}`;
/** After a workout, when there is something to lose. It is there until it is done, and it never gets in the way. */
function backupOffer() {
  const last = lastBackup(), pending = pendingBackup(state.sessions, last);
  if (!pending) return '';
  const count = plural(pending, 'entrenamiento', 'entrenamientos');
  return `<div class="sheet-rows" id="backup-offer">${row('export', 'download', 'Guarda una copia', last ? `Llevas ${count} desde la última, del ${dateLabel(last, { month: 'long' })}.` : `Tienes ${count} y solo están en este móvil.`, { data: 'data-kind="backup"' })}</div>`;
}
function backupSaved(at) {
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ at })); } catch {}
  const offer = $('#backup-offer'), detail = $('#settings-page [data-kind="backup"] small');
  if (offer) { offer.innerHTML = `<div class="row-btn lead saved" tabindex="-1">${icon('check')}<span><b>Copia guardada</b><small>Para recuperarla, ábrela en Perfil.</small></span></div>`; motion.content(offer); offer.firstElementChild.focus({ preventScroll: true }); }
  if (detail) detail.textContent = backupText(at);
}
/** Asks the phone not to clear the workouts when it runs out of room. */
const keepData = () => { navigator.storage?.persist?.().catch(() => {}); };
/** On the iPhone the share sheet saves to Files or sends; elsewhere it is a download. Call it inside the tap. Says whether it has gone somewhere. */
async function sendFile(text, name) {
  const file = new File([text], name, { type: 'application/json' });
  if (isAppleMobile() && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (error) { if (error.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file), link = document.createElement('a');
  link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // iOS asks before downloading.
  toast('Archivo guardado en tus descargas.');
  return true;
}
async function exportData(kind) {
  try {
    const file = createExport(state, kind);
    if (await sendFile(JSON.stringify(file, null, 2), `Repite-${FILES[kind]}-${localDate()}.json`) && kind === 'backup') backupSaved(file.exportedAt);
  } catch (error) { toast(error.message, 'error'); }
}
async function previewImport(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) { toast('Este archivo es demasiado grande para ser de Repite.', 'error'); return; }
  try {
    let payload;
    try { payload = JSON.parse(await file.text()); } catch { throw new Error('Este archivo no es de Repite.'); }
    const result = importData(state, payload, 'merge'), { addedSessions = 0, addedLegacy = 0, routineUpdated } = result.summary;
    if (state.activeSession && routineUpdated) { toast(BUSY); return; }
    const incoming = importData({ ...structuredClone(state), sessions: [], legacyProgress: [], activeSession: null, profile: { displayName: '', handle: '' } }, payload, 'merge').state;
    const hasHistory = incoming.sessions.length + incoming.legacyProgress.length > 0, owner = incoming.profile.displayName || incoming.profile.handle;
    showDialog({
      label: owner ? `De ${owner}` : 'Archivo de Repite', title: hasHistory ? 'Esto es lo que <em>trae.</em>' : '¿Usar <em>este plan?</em>',
      body: `${hasHistory ? `<div class="stats-row">${stat('Entrenamientos nuevos', addedSessions)}${incoming.legacyProgress.length ? stat('Marcas antiguas nuevas', addedLegacy) : ''}</div>` : ''}<p>${routineUpdated ? `Tu plan pasa a ser «${esc(result.state.routine.name || 'Mi rutina')}». ` : ''}${hasHistory ? 'Lo que ya tienes no se repite ni se pierde.' : 'Tu historial se queda.'}</p>${routineUpdated && !isReadyMade() ? row('export', 'download', 'Guardar antes mi plan actual', '', { data: 'data-kind="routine"' }) : ''}`,
      confirm: hasHistory ? 'Añadir a mis datos' : 'Usar este plan',
      extra: hasHistory ? '<button class="btn secondary" id="dialog-review">Solo verlo</button>' : '',
      action: () => { if (!commit(() => { state = result.state; })) return; selectedExercise = null; closeDialog(); if (routineUpdated) { forgetRoutineFolds(); planChanged(); } else renderPage(); syncDock(); toast('Listo. Ya está en tus datos.'); },
    });
    $('#dialog-review')?.addEventListener('click', () => { reviewState = incoming; selectedExercise = null; closeDialog(); navigate('progress'); });
  } catch (error) { toast(error.message || 'Este archivo no es de Repite.', 'error'); }
}

// ---- Share an image ----

const SHARE_KEY = 'repite-share'; // The look chosen last time. The photo is never kept.
const SHARE = {
  type: ['Qué enseñas', [['session', 'Entrenamiento'], ['record', 'Mejor peso'], ['week', 'Semana']]],
  style: ['Fondo', [['card', 'Tarjeta'], ['transparent', 'Sin fondo'], ['photo', 'Mi foto']]],
  format: ['Formato', [['sticker', 'Pegatina'], ['story', 'Historia'], ['square', 'Cuadrada']]],
  theme: ['Color', [['dark', ''], ['light', '']]],
};
const SHARE_LOOK = ['style', 'format', 'theme'];
const TONES = { card: ['Oscura', 'Clara'], transparent: ['Texto claro', 'Texto oscuro'] };
const choiceOf = (name, value) => SHARE[name][1].find(option => option[0] === value)?.[0] || SHARE[name][1][0][0];
function openShare(session, type = 'session') {
  if (!session) return;
  let last = {};
  try { last = JSON.parse(localStorage.getItem(SHARE_KEY)) || {}; } catch {}
  share = { session, type, style: last.style === 'photo' ? 'card' : choiceOf('style', last.style), format: choiceOf('format', last.format), theme: choiceOf('theme', last.theme), photo: null };
  $('#share-photo').value = '';
  openFolds.delete('share-look');
  const group = name => segmented(`share-${name}`, SHARE[name][0], 'share-option', SHARE[name][1], share[name]);
  $('#share-controls').innerHTML = `${group('type')}${fold('share-look', 'layers', 'Cambiar el diseño', '', `${SHARE_LOOK.map(group).join('')}
    <p class="caption" id="share-photo-note" hidden>La foto no sale de tu móvil. <button class="text-btn" data-action="share-photo">Elegir otra</button></p>
    <label class="field">Tu @usuario<input id="share-handle" type="text" maxlength="60" placeholder="@tuusuario" autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="done" value="${esc(state.profile.handle || '')}"></label>`)}`;
  $('#share-file-download').hidden = true;
  if (sheet.open) closeDialog();
  shareSheet.showModal();
  shareSheet.scrollTop = 0;
  motion.sheetIn(shareSheet);
  motion.words($('#share-title'));
  updateShare();
  segment('share-type', true);
}
function shareOption(button) {
  const name = button.parentElement.id.replace('share-', ''), { value } = button.dataset;
  if (value === 'photo' && !share.photo) { $('#share-photo').click(); return; } // The picker only opens inside the tap.
  share[name] = value;
  choose(button);
  updateShare();
  try { localStorage.setItem(SHARE_KEY, JSON.stringify({ style: share.style, format: share.format, theme: share.theme })); } catch {}
}
function updateShare() {
  if (!share) return;
  const { session, type, style, format, theme, photo } = share, { group, focus, name } = dayParts(session.title), tones = TONES[style];
  $('.share-preview').dataset.look = style === 'transparent' ? theme : '';
  $('#share-photo-note').hidden = style !== 'photo';
  $('#share-theme').hidden = !tones;
  if (tones) $$('#share-theme button > span').forEach((text, index) => { text.textContent = tones[index]; });
  segment('share-theme');
  $('#share-status').textContent = style === 'transparent' ? 'Ponla encima de una foto en tus historias.' : '';
  const options = { type, style, format, theme, photo, session, heading: group ? [group, focus] : ['', name], summary: sessionSummary(session), profile: { ...state.profile, handle: $('#share-handle').value.trim() }, sessions: state.sessions, date: new Date(), brand: 'Repite' };
  const revision = ++shareRevision, canvas = $('#share-canvas');
  for (const id of shareButtons) $(`#${id}`).disabled = true;
  shareRender = shareRender.catch(() => {}).then(() => revision === shareRevision && renderShareCard(canvas, options)).then(() => {
    if (revision !== shareRevision) return;
    for (const id of shareButtons) $(`#${id}`).disabled = false;
  }).catch(error => { $('#share-status').textContent = error.message || 'No se pudo crear la imagen.'; throw error; });
  shareRender.catch(() => {});
}
async function loadSharePhoto(file) {
  if (!file || !share) return;
  if (file.size > 25 * 1024 * 1024) { $('#share-status').textContent = 'Elige una foto de menos de 25 MB.'; return; }
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image(); photo.src = url; await photo.decode();
    share.photo = photo; share.style = 'photo';
    choose($('#share-style [data-value="photo"]'));
    updateShare();
  } catch { $('#share-status').textContent = 'No se pudo abrir esta foto. Prueba con otra.'; }
  finally { URL.revokeObjectURL(url); }
}
function exportRecovery() { if (storageRecovery?.raw) sendFile(storageRecovery.raw, `Repite-recuperacion-${localDate()}.json`); }

// ---- Events ----

const numberOf = (button, name) => Number(button.dataset[name]);
const cardIndex = element => Number(element.closest('.exercise-card').dataset.exerciseIndex);
const ACTIONS = {
  'select-day': button => {
    const { ahead } = button.dataset;
    selectDay(numberOf(button, 'day'), ahead ? Number((new Date().getDay() + 6) % 7 + Number(ahead) > 6) : weekShift);
  },
  'start-session': startSession,
  'resume-session': () => { if (!state.activeSession) return; if (route !== 'train') navigate('train'); else if (!isCurrentActive()) selectDay(state.activeSession.dayIndex, 0); else if (openExercise) motion.follow(cardAt(indexOf(openExercise)), $('.session-head').offsetHeight + 12); },
  'toggle-exercise': button => { const index = cardIndex(button); openCard(openExercise === exerciseAt(index).id ? null : index); },
  'complete-set': button => completeSet(cardIndex(button), Number(button.closest('.set-row').dataset.setIndex), true),
  'add-set': button => addSet(cardIndex(button)),
  'remove-set': button => removeSet(cardIndex(button)),
  'manual-rest': button => { const exercise = exerciseAt(cardIndex(button)); if (commitSession(session => planRest(session, exercise))) startRest(exercise); syncDock(); },
  'swap-exercise': button => swapSheet(cardIndex(button)),
  'swap-to': button => useToday(swap.index, swap.options[numberOf(button, 'at')]),
  'swap-more': () => { showSwaps(swap.options.length); $$('[data-action="swap-to"]', sheet)[SWAPS_SHOWN]?.focus({ preventScroll: true }); },
  'swap-other': swapForm,
  'dock-done': button => completeSet(numberOf(button, 'exercise'), numberOf(button, 'set'), false),
  'dock-edit': button => { const index = numberOf(button, 'exercise'); if (openExercise !== exerciseAt(index).id) openCard(index, true); askField(index, numberOf(button, 'set'), button.dataset.field); },
  'dock-open': button => openCard(numberOf(button, 'exercise'), true),
  'fill-day': button => { openFolds.add(`routine-${button.dataset.day}`); navigate('routine'); $(`[data-fold="routine-${button.dataset.day}"]`)?.scrollIntoView({ block: 'center', behavior: 'instant' }); },
  'session-menu': sessionMenu,
  'finish-session': finishSession,
  'discard-session': discardSession,
  glossary,
  'exercise-progress': button => openExerciseProgress(button.dataset.id, button),
  'progress-back': closeExercise,
  'chart-metric': button => { chartMetric = button.dataset.value; choose(button); drawChart(); },
  'session-detail': button => showSession(button.dataset.id),
  'delete-session': button => deleteSession(button.dataset.id),
  'history-more': () => { const last = $$('.history-open').length; historyShown += SHOWN; renderHistory(); $$('.history-open')[last]?.focus({ preventScroll: true }); },
  'share-session': button => { if (!reviewState) openShare(state.sessions.find(session => session.id === button.dataset.id)); },
  'share-week': () => openShare(newestFirst(state)[0], 'week'),
  'share-option': shareOption,
  'share-photo': () => $('#share-photo').click(),
  'end-review': () => { reviewState = null; selectedExercise = null; navigate(route); },
  'add-day': () => dayEditor(),
  'edit-day': button => dayEditor(numberOf(button, 'day')),
  'delete-day': button => deleteDay(numberOf(button, 'day')),
  'add-exercise': button => exerciseEditor(numberOf(button, 'day')),
  'edit-exercise': button => exerciseEditor(numberOf(button, 'day'), numberOf(button, 'index')),
  'delete-exercise': button => deleteExercise(numberOf(button, 'day'), numberOf(button, 'index')),
  'rename-routine': renameRoutine,
  'routine-templates': chooseTemplate,
  'preview-template': button => previewTemplate(button.dataset.template, numberOf(button, 'days')),
  'blank-routine': () => replaceRoutine({ name: 'Mi rutina', days: [{ title: 'Día 1', exercises: [] }] }, 'Añade tus ejercicios.'),
  'original-routine': () => replaceRoutine(defaultRoutineData),
  import: () => $('#import-file').click(),
  export: button => exportData(button.dataset.kind),
  'export-recovery': exportRecovery,
  'clear-history': confirmClearHistory,
  'open-guide': button => onboarding.open(button.dataset.guideMode),
  'first-question': askDays,
  'first-days': chooseDays,
  'first-guide': () => { usePlan(planFor(firstDays).routine); onboarding.open('simple'); },
  'own-routine': ownRoutine,
  'test-sound': testSound,
  theme: button => setTheme(button.dataset.value),
  'close-dialog': () => closeDialog(),
};
document.addEventListener('click', event => {
  const summary = event.target.closest('summary');
  if (summary) {
    const details = summary.parentElement;
    if (!details.dataset.fold) return;
    event.preventDefault();
    const open = !details.open || 'folding' in details.dataset;
    if (open && details.matches('.routine-day')) for (const other of $$('.routine-day[open]')) if (other !== details) setFold(other, false);
    setFold(details, open);
    return;
  }
  const tab = event.target.closest('button[data-route]');
  if (tab) {
    if (tab.dataset.route === route && !reviewState) goHome();
    else { selectedExercise = null; navigate(tab.dataset.route); }
    return;
  }
  const button = event.target.closest('[data-action]');
  if (button && !button.disabled) ACTIONS[button.dataset.action]?.(button);
});

/** Weight and reps are saved as they are typed. A finished set keeps its last good value until there is another. */
function editSet(input) {
  const index = cardIndex(input), row = input.closest('.set-row'), { field } = input.dataset, exercise = exerciseAt(index);
  const entry = entryOf(state.activeSession, exercise), set = entry?.sets[Number(row.dataset.setIndex)];
  if (!set) return;
  const value = typed(input.value), empty = value === null; // A number field of the browser would drop the comma, or not, depending on the phone.
  const valid = empty || (field === 'weight' ? value >= 0 && value <= LIMITS.weight : Number.isInteger(value) && value >= 1 && value <= LIMITS.reps);
  input.setAttribute('aria-invalid', String(!valid || (empty && set.done)));
  if (set.done && (empty || !valid)) return;
  commitSession(() => {
    markSetEdited(set, field);
    set[field] = valid ? value : null;
    const draft = invalidSetDrafts.get(set) || {};
    if (valid) delete draft[field]; else draft[field] = input.value;
    invalidSetDrafts.set(set, draft);
  });
  restOver = false;
  if (set.done) { $('.exercise-facts', cardAt(index)).innerHTML = facts(exercise, entry); $('.exercise-meta', cardAt(index)).textContent = cardLook(exercise, 'live', state.activeSession, '').meta; }
  syncDock();
}
function saveProfile(form) {
  const data = new FormData(form), displayName = String(data.get('displayName')).trim(), handle = String(data.get('handle')).trim().replace(/^@+/, '');
  commit(s => { s.profile = { displayName, handle: handle ? `@${handle}` : '' }; });
  $('#avatar').innerHTML = displayName ? esc(initials(displayName)) : icon('user');
  $('#profile-initial').textContent = displayName ? initials(displayName) : 'Tú';
}
document.addEventListener('input', event => {
  const input = event.target;
  if (input.matches('[data-field]') && isCurrentActive()) editSet(input);
  else if (input.id === 'session-notes') {
    if (isCurrentActive()) commitSession(session => { session.notes = input.value; });
    else commit(s => { s.notes = input.value; });
  }
  else if (input.id === 'exercise-search') searchExercises(input.value);
  else if (input.id === 'share-handle') updateShare();
  else if (input.closest('#profile-form')) saveProfile(input.form);
  if (input.hasAttribute('aria-invalid') && !input.matches('[data-field]')) input.removeAttribute('aria-invalid');
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.id === 'chart-range') { chartRange = input.value; drawChart(); }
  else if (input.id === 'share-photo') loadSharePhoto(input.files[0]);
  else if (input.id === 'import-file') { previewImport(input.files[0]); input.value = ''; }
  else if (input.dataset.setting) changeSetting(input);
  else if (input.name === 'handle') input.value = state.profile.handle;
});
document.addEventListener('submit', event => { event.preventDefault(); document.activeElement?.blur(); });
// iOS leaves fixed bars floating over the page while the keypad is open, so they step aside.
document.addEventListener('focusin', event => {
  const field = event.target;
  if (!field.matches?.('input:not([type="checkbox"], [type="file"]), textarea') || field.closest('dialog')) return;
  if (matchMedia('(pointer: coarse)').matches) document.body.dataset.typing = '';
  if (field.dataset.field) requestAnimationFrame(() => { if (document.activeElement === field) field.select(); });
});
document.addEventListener('focusout', event => {
  const field = event.target;
  delete document.body.dataset.typing;
  if (!field.dataset?.field || field.getAttribute('aria-invalid') !== 'true' || !isCurrentActive()) return;
  const set = entryOf(state.activeSession, exerciseAt(cardIndex(field)))?.sets[Number(field.closest('.set-row').dataset.setIndex)];
  if (set?.done) { field.value = inField(set[field.dataset.field]); field.setAttribute('aria-invalid', 'false'); }
});
window.addEventListener('resize', () => drawChart());
window.addEventListener('scroll', () => document.body.toggleAttribute('data-scrolled', window.scrollY > 6), { passive: true });

for (const [dialog, close] of [[sheet, closeDialog], [shareSheet, info => motion.sheetOut(shareSheet, info)]]) {
  motion.grab(dialog, close);
  dialog.addEventListener('cancel', event => { if (event.target === dialog) { event.preventDefault(); close(); } });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog || dialog === sheet && $('input:not([type="checkbox"]), textarea', dialog)) return; // A form is not lost with a stray tap.
    const box = dialog.getBoundingClientRect();
    if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right) close();
  });
}
$('#dialog-close').addEventListener('click', () => closeDialog());
$('#share-close').addEventListener('click', () => motion.sheetOut(shareSheet));
$('#dialog-footer').addEventListener('click', event => { if (event.target.closest('#dialog-confirm')) dialogAction?.(); });
sheet.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.matches('input:not([type="checkbox"])') && dialogAction) { event.preventDefault(); dialogAction(); } });
$('#theme-toggle').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
$('#timer-skip').addEventListener('click', () => { stopRest(); restOver = true; syncDock(); });
$('#timer-add').addEventListener('click', () => {
  if (!state.activeSession?.restEndsAt) return;
  restTotal += 30;
  if (commitSession(session => { session.restEndsAt = new Date(new Date(session.restEndsAt).getTime() + 30000).toISOString(); })) armRest();
  tick();
});

// On the iPhone the share sheet also saves to Photos, so one button does both.
const appleMobile = isAppleMobile();
$('#share-native').innerHTML = `${icon('share')} ${appleMobile ? 'Compartir o guardar' : 'Compartir'}`;
$('#share-download').hidden = appleMobile;
for (const [id, action] of [['share-download', saveCanvas], ['share-copy', copyCanvas], ['share-native', shareCanvas], ['share-file-download', downloadCanvas]]) {
  $(`#${id}`).addEventListener('click', async event => {
    const button = event.currentTarget, status = $('#share-status');
    button.disabled = true;
    try {
      // The image is ready before the buttons are enabled, so the browser API still runs inside this tap.
      const result = await action($('#share-canvas'), `repite-${localDate(new Date(share.session.finishedAt))}.png`);
      status.textContent = id === 'share-copy' ? 'Imagen copiada. Pégala donde quieras.'
        : result === 'downloaded' || id === 'share-file-download' ? appleMobile ? 'Imagen descargada. Ábrela y pulsa Compartir → Guardar imagen para llevarla a Fotos.' : 'Imagen guardada en tus descargas.'
        : 'Listo.';
      const handle = $('#share-handle').value.trim().replace(/^@+/, '');
      commit(s => { s.profile.handle = handle ? `@${handle}` : ''; });
    } catch (error) {
      if (error.name !== 'AbortError') $('#share-file-download').hidden = false;
      status.textContent = error.name === 'AbortError' ? '' : error.message || 'No se pudo guardar. Prueba con Descargar.';
    }
    finally { button.disabled = false; }
  });
}

// ---- The guide walks over the real screens ----

let tourSnapshot = null;
function focusHeading() {
  const heading = $(`#${route}-page h1`);
  heading?.setAttribute('tabindex', '-1');
  heading?.focus({ preventScroll: true });
}
function captureTourView(mode) {
  tourSnapshot = { route, selectedDay: state.selectedDay, openExercise, selectedExercise, reviewState, chartMetric, chartRange, weekShift, scrollY: window.scrollY, mode };
}
function restoreTourView() {
  if (!tourSnapshot) return null;
  const saved = tourSnapshot;
  tourSnapshot = null;
  ({ openExercise, selectedExercise, chartMetric, chartRange, weekShift } = saved);
  navigate(saved.route, false);
  if (saved.reviewState) { reviewState = saved.reviewState; renderPage(); syncDock(); }
  if (saved.route === 'train' && state.selectedDay !== saved.selectedDay) { state.selectedDay = saved.selectedDay; openExercise = saved.openExercise; renderPage(); syncDock(); }
  window.scrollTo({ top: saved.scrollY, behavior: 'instant' });
  const heading = $(`#${saved.route}-page h1`);
  heading?.setAttribute('tabindex', '-1');
  return saved.route === 'settings' && $(`[data-action="open-guide"][data-guide-mode="${saved.mode}"]`) || heading;
}
function navigateFromGuide(destination) {
  tourSnapshot = null;
  selectedExercise = null;
  navigate(destination);
  focusHeading();
}
function showTourStep(key) {
  const destination = { routine: 'routine', start: 'train', sets: 'train', progress: 'progress', history: 'history', profile: 'settings', backup: 'settings' }[key];
  selectedExercise = reviewState = null;
  if (route !== destination) navigate(destination); else renderPage();
  motion.cancelAll();
  const page = $(`#${destination}-page`), find = selector => $(selector, page);
  const step = (selector, title, description) => ({ target: find(selector) || find('h1'), title, description });
  const trains = state.routine.days.some(day => !isRestDay(day));
  switch (key) {
    case 'routine': return step('[data-action="routine-templates"]', 'Este es tu plan.', `Aquí eliges otro o empiezas uno vacío. Debajo están tus días: toca uno para cambiar sus ejercicios.${state.activeSession ? ' Podrás cambiarlo cuando termines tu entrenamiento.' : ''}`);
    case 'start': {
      const action = $('#dock .dock-action'), name = !$('#dock').hidden && action?.dataset.action;
      if (name === 'start-session') return { target: action, title: 'El botón dorado te guía.', description: 'Siempre está aquí y siempre dice qué toca: empezar, marcar la serie, descansar o terminar.' };
      if (state.activeSession) return { target: $('#dock'), title: 'Tu entrenamiento sigue en marcha.', description: 'Este botón siempre dice qué toca: marcar la serie, descansar o terminar. Mientras ves la guía no se marca nada.' };
      return step('.day-tabs', 'Elige qué día entrenas.', trains ? 'La app abre sola el día que toca. Aquí puedes ver los demás, y abajo un botón dorado te dice por dónde seguir.' : 'Tu plan aún no tiene ejercicios. Añádelos en Rutina y podrás empezar.');
    }
    case 'sets': {
      const first = shownExercises().find(exercise => exercise.sets);
      if (first && indexOf(openExercise) < 0) { openExercise = first.id; renderTrain(); }
      if (find('.is-open .set-row')) return step('.is-open .set-table', 'Peso, repeticiones y listo.', 'Al entrenar, aquí anotas cada serie y la marcas. El descanso empieza solo y te avisa con un sonido al acabar.');
      return step('.day-tabs', 'Cada día tiene sus ejercicios.', trains ? 'Hoy no toca entrenar. Otros días verás aquí tus ejercicios, para anotar el peso y las repeticiones de cada serie.' : 'Cuando añadas ejercicios en Rutina, aquí anotarás el peso y las repeticiones de cada serie.');
    }
    case 'progress': return find('.exercise-progress-item') ? step('.exercise-progress-item', 'Mira cómo subes.', 'Toca un ejercicio para ver su gráfica. Hacer más repeticiones con el mismo peso también es subir.') : step('.empty-state h2', 'Mira cómo subes.', 'Con tu primer entrenamiento guardado, aquí verás una gráfica de cada ejercicio.');
    case 'history': return find('.history-card') ? step('.history-card', 'Todo queda guardado.', 'Toca un entrenamiento para verlo entero, o el icono de la derecha para compartirlo en una imagen.') : step('.empty-state h2', 'Todo queda guardado.', 'Aquí estarán tus entrenamientos. Podrás verlos enteros y compartirlos en una imagen.');
    case 'profile': return step('#profile-form', 'Hazla tuya.', 'Así sales en las imágenes. Debajo tienes el sonido y el aspecto.');
    case 'backup': return step('[data-action="export"][data-kind="backup"]', 'Guarda una copia.', 'Tus datos están solo en este móvil. Con una copia puedes recuperarlos o llevarlos a otro.');
  }
}
const onboarding = createOnboarding({
  dialog: $('#guide-dialog'), icon,
  onStart: captureTourView, onStep: showTourStep, onRestore: restoreTourView,
  onComplete: () => { openExercise = null; navigateFromGuide('train'); },
});

// ---- Start ----

for (const element of $$('[data-icon]')) element.innerHTML = icon(element.dataset.icon);
for (const id of ['dialog-close', 'share-close']) $(`#${id}`).innerHTML = icon('close');
setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', false);
motion.keyboard();
document.addEventListener('touchstart', () => {}, { passive: true }); // Without a listener iOS does not show which button is being pressed.
if (state.sessions.length) keepData();
state.selectedDay = dayForNow();
if (state.activeSession?.restEndsAt) {
  restTotal = Math.max(restTotal, Math.ceil((new Date(state.activeSession.restEndsAt) - Date.now()) / 1000));
}
navigate('train', false);
if (state.activeSession?.restEndsAt) armRest();
tick();
if (shouldShowOnboarding(state)) welcome();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !catchUp()) tick(); });
window.addEventListener('storage', () => { if (document.visibilityState === 'visible') catchUp(); });
if (warnings.length) setTimeout(() => toast(warnings.join(' '), 'error'), 500);
// A new version installs itself in the background and shows up on coming back to the app, never in the middle of a workout.
if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  let installed = Boolean(workers.controller), renewed = false, checked = Date.now();
  window.addEventListener('load', () => workers.register('./sw.js').catch(() => {}));
  workers.addEventListener('controllerchange', () => { renewed ||= installed; installed = true; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (renewed && !state.activeSession && !$('dialog[open]')) { location.reload(); return; }
    if (Date.now() - checked < 36e5) return;
    checked = Date.now();
    workers.getRegistration().then(found => found?.update()).catch(() => {});
  });
}
