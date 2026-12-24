// What to do instead when a machine is taken. Pure functions; nothing here is saved.
// The names are the ones of the ready-made plans, so one exercise has one history. «Con dos
// mancuernas» counts the weight of one of them; everything else, the total.
const CATALOG = {
  pecho: ['Press de banca con barra', 'Press de banca con dos mancuernas', 'Press de pecho en máquina', 'Press inclinado con barra', 'Press inclinado con dos mancuernas', 'Press inclinado en máquina', 'Fondos en paralelas', 'Aperturas en máquina', 'Aperturas en polea', 'Aperturas con dos mancuernas'],
  espalda: ['Jalón al pecho en polea', 'Jalón con agarre neutro en polea', 'Dominadas', 'Remo sentado en polea', 'Remo con pecho apoyado en máquina', 'Remo con pecho apoyado con dos mancuernas', 'Remo con una mancuerna', 'Remo con barra', 'Pullover en polea'],
  hombros: ['Elevaciones laterales con dos mancuernas', 'Elevaciones laterales en polea', 'Elevaciones laterales en máquina', 'Press de hombros con dos mancuernas', 'Press de hombros en máquina', 'Press militar con barra', 'Aperturas inversas en máquina', 'Aperturas inversas con dos mancuernas', 'Face pull en polea'],
  biceps: ['Curl de bíceps con dos mancuernas', 'Curl de bíceps con barra', 'Curl de bíceps en polea', 'Curl de bíceps en máquina', 'Curl martillo con dos mancuernas', 'Curl martillo en polea'],
  triceps: ['Extensión de tríceps en polea', 'Extensión de tríceps sobre la cabeza en polea', 'Extensión de tríceps en máquina', 'Press francés con barra', 'Press francés con dos mancuernas', 'Press de banca con agarre cerrado', 'Fondos en máquina'],
  cuadriceps: ['Prensa de piernas', 'Sentadilla con barra', 'Sentadilla en multipower', 'Sentadilla hack en máquina', 'Extensión de cuádriceps en máquina', 'Zancadas con dos mancuernas', 'Sentadilla búlgara con dos mancuernas'],
  isquios: ['Curl femoral sentado en máquina', 'Curl femoral tumbado en máquina', 'Curl femoral en polea', 'Peso muerto rumano con barra', 'Peso muerto rumano con dos mancuernas'],
  gluteos: ['Hip thrust con barra', 'Hip thrust en máquina', 'Hip thrust en multipower', 'Abductores en máquina', 'Patada de glúteo en polea', 'Patada de glúteo en máquina'],
  gemelos: ['Elevación de gemelos de pie en máquina', 'Elevación de gemelos sentado en máquina', 'Elevación de gemelos en prensa', 'Elevación de gemelos en multipower', 'Elevación de gemelos con dos mancuernas'],
  core: ['Crunch en polea', 'Crunch en máquina', 'Elevación de piernas colgado', 'Rueda abdominal'],
};
// How each movement is called in a gym: its name here, its muscle, what it is done with when the name does not say, and the words. The first that fits wins.
const MOVES = [
  ['curl femoral', 'isquios', 'máquina', /femoral|isquio|nordico/],
  ['muñeca', 'otros', '', /muneca|antebrazo/],
  ['martillo', 'biceps', 'mancuernas', /martillo/],
  ['curl', 'biceps', '', /curl|bicep/],
  ['tríceps', 'triceps', '', /tricep|frances|cerrado/],
  ['jalón', 'espalda', 'polea', /jalon|pull ?down/],
  ['jalón', 'espalda', 'barra fija', /dominada|pull ?up/],
  ['pullover', 'espalda', 'polea', /pull ?over/],
  ['remo', 'espalda', '', /remo\b/],
  ['posterior', 'hombros', 'polea', /face ?pull/],
  ['posterior', 'hombros', 'máquina', /invers|pajaro|posterior/],
  ['lateral', 'hombros', 'mancuernas', /lateral/],
  ['press de hombros', 'hombros', 'mancuernas', /hombro|militar|arnold/],
  ['gemelos sentado', 'gemelos', 'máquina', /(gemelo|soleo).*sentad/],
  ['gemelos', 'gemelos', 'máquina', /gemelo|soleo|pantorrilla|talon/],
  ['fondos', 'pecho', 'paralelas', /fondos/],
  ['aperturas', 'pecho', 'máquina', /apertura|contractor|peck|cruce/],
  ['press inclinado', 'pecho', 'barra', /press inclinado/],
  ['press', 'pecho', 'barra', /banca|press de pecho|flexiones/],
  ['bisagra', 'isquios', 'barra', /peso muerto|rumano|buenos dias/],
  ['hip thrust', 'gluteos', 'barra', /hip ?thrust|puente/],
  ['glúteo', 'gluteos', 'máquina', /gluteo|abductor/],
  ['aductores', 'otros', 'máquina', /aductor/],
  ['extensión de pierna', 'cuadriceps', 'máquina', /extension.*(cuadricep|pierna)/],
  ['pierna', 'cuadriceps', 'barra', /sentadilla|prensa|zancada|bulgara|hack|pendulo/],
  ['core', 'core', '', /crunch|abdominal|plancha|elevacion de piernas/],
];
const GEAR = [['multipower', /multipower/], ['hack', /hack|pendulo/], ['prensa', /prensa/], ['máquina', /maquina|contractor|peck/], ['polea', /polea|cable/], ['mancuernas', /mancuerna/], ['barra', /barra|disco/]];

/** Seated and lying are two machines, not one. */
const POSTURE = /sentad[oa]|tumbad[oa]/;

const plain = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** The words that make it that exercise: without accents, plurals, brackets, degrees or the small ones in between. */
const wordsOf = name => plain(name).replace(/\(.*?\)/g, ' ').match(/[a-z]+/g)?.filter(word => !/^(de|del|con|en|al|la|el|a|y|dos|elevacion|elevaciones)$/.test(word)).map(word => word.replace(/([lnr])es$|s$/, '$1')).sort().join(' ') ?? '';
const kinds = new Map();
function kindOf(name) {
  if (!kinds.has(name)) {
    const text = plain(name), [move = '', muscle = null, usual = ''] = MOVES.find(([, , , words]) => words.test(text)) || [];
    kinds.set(name, { move, muscle, gear: `${GEAR.find(([, words]) => words.test(text))?.[0] || usual} ${text.match(POSTURE)?.[0] || ''}`, words: wordsOf(name) });
  }
  return kinds.get(name);
}
export const muscleOf = ({ name, muscleGroup }) => muscleGroup || kindOf(name).muscle;
const modeOf = exercise => exercise.weightMode || 'total';

/**
 * Other exercises for the same muscle, the best first: the same movement with other equipment, then another
 * movement, and last whatever needs the machine that is taken. In each group, first what the person already
 * does, with the sets of its last time. `today` is what this workout already has.
 */
export function substitutes(exercise, { today = [], sessions = [], days = [] } = {}) {
  const muscle = muscleOf(exercise), busy = kindOf(exercise.name), options = [];
  if (!muscle) return [];
  const same = (a, b) => a.words === b.words, machine = kind => `${kind.move}/${kind.gear}`;
  const seen = [exercise, ...today].map(item => ({ mode: modeOf(item), ...kindOf(item.name) }));
  const machines = new Set(seen.filter(kind => !same(kind, busy)).map(machine)); // The list to choose from does not repeat what is already there under another name.
  const offer = ({ name, weightMode = 'total' }, last, own) => {
    const kind = kindOf(name);
    if (seen.some(item => same(item, kind) && (!own || item.mode === weightMode)) || (!own && machines.has(machine(kind)))) return;
    if (muscle === 'otros' && (!busy.move || kind.move !== busy.move)) return; // «Otros» is not a muscle: only the same movement helps.
    seen.push({ mode: weightMode, ...kind });
    if (own) machines.add(machine(kind));
    options.push({ name, weightMode, muscleGroup: muscle, last, rank: kind.move !== busy.move ? 1 : kind.gear === busy.gear ? 2 : 0 });
  };
  for (const session of [...sessions].sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt))) {
    for (const entry of session.exercises) {
      const sets = entry.sets.filter(set => set.done);
      if (sets.length && muscleOf(entry) === muscle) offer(entry, sets, true);
    }
  }
  for (const planned of days.flatMap(day => day.exercises)) if (planned.sets && muscleOf(planned) === muscle) offer(planned, null, true);
  for (const name of CATALOG[muscle] || []) offer({ name, weightMode: /dos mancuernas/.test(name) ? 'perDumbbell' : 'total' }, null, false);
  return options.sort((a, b) => a.rank - b.rank).map(({ rank, ...option }) => option);
}
