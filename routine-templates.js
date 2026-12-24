// Editable starting plans. Every option owns its days and exercise objects.
// Per-dumbbell entries always name two dumbbells; all other loads are total.
const fullBodyA = [
  ['Sentadilla con barra', 'cuadriceps', 120],
  ['Press de banca con barra', 'pecho', 120],
  ['Remo sentado en polea', 'espalda', 120],
  ['Peso muerto rumano con barra', 'isquios', 120],
  ['Elevaciones laterales con dos mancuernas', 'hombros', 90, 'perDumbbell'],
  ['Crunch en polea', 'core', 90],
];
const fullBodyB = [
  ['Prensa de piernas', 'cuadriceps', 120],
  ['Jalón al pecho en polea', 'espalda', 120],
  ['Press inclinado con dos mancuernas', 'pecho', 120, 'perDumbbell'],
  ['Curl femoral tumbado en máquina', 'isquios', 90],
  ['Curl de bíceps con dos mancuernas', 'biceps', 90, 'perDumbbell'],
  ['Elevación de gemelos de pie en máquina', 'gemelos', 90],
];
const fullBodyC = [
  ['Sentadilla en multipower', 'cuadriceps', 120],
  ['Press de hombros con dos mancuernas', 'hombros', 120, 'perDumbbell'],
  ['Remo con pecho apoyado con dos mancuernas', 'espalda', 120, 'perDumbbell'],
  ['Hip thrust con barra', 'gluteos', 120],
  ['Extensión de tríceps en polea', 'triceps', 90],
  ['Crunch en máquina', 'core', 90],
];
const upperA = [
  ['Press de banca con barra', 'pecho', 120],
  ['Remo sentado en polea', 'espalda', 120],
  ['Jalón al pecho en polea', 'espalda', 120],
  ['Elevaciones laterales con dos mancuernas', 'hombros', 90, 'perDumbbell'],
  ['Curl de bíceps con dos mancuernas', 'biceps', 90, 'perDumbbell'],
  ['Extensión de tríceps en polea', 'triceps', 90],
];
const upperB = [
  ['Press inclinado con dos mancuernas', 'pecho', 120, 'perDumbbell'],
  ['Remo con pecho apoyado con dos mancuernas', 'espalda', 120, 'perDumbbell'],
  ['Press de hombros con dos mancuernas', 'hombros', 120, 'perDumbbell'],
  ['Aperturas en máquina', 'pecho', 90],
  ['Curl de bíceps en polea', 'biceps', 90],
  ['Extensión de tríceps sobre la cabeza en polea', 'triceps', 90],
];
const lowerA = [
  ['Sentadilla con barra', 'cuadriceps', 120],
  ['Peso muerto rumano con barra', 'isquios', 120],
  ['Hip thrust con barra', 'gluteos', 120],
  ['Extensión de cuádriceps en máquina', 'cuadriceps', 90],
  ['Elevación de gemelos de pie en máquina', 'gemelos', 90],
  ['Crunch en polea', 'core', 90],
];
const lowerB = [
  ['Prensa de piernas', 'cuadriceps', 120],
  ['Curl femoral sentado en máquina', 'isquios', 90],
  ['Hip thrust en máquina', 'gluteos', 120],
  ['Extensión de cuádriceps en máquina', 'cuadriceps', 90],
  ['Elevación de gemelos sentado en máquina', 'gemelos', 90],
  ['Crunch en máquina', 'core', 90],
];
const pushA = [
  ['Press de banca con barra', 'pecho', 120],
  ['Press inclinado con dos mancuernas', 'pecho', 120, 'perDumbbell'],
  ['Press de hombros en máquina', 'hombros', 120],
  ['Elevaciones laterales con dos mancuernas', 'hombros', 90, 'perDumbbell'],
  ['Aperturas en máquina', 'pecho', 90],
  ['Extensión de tríceps en polea', 'triceps', 90],
];
const pushB = [
  ['Press de pecho en máquina', 'pecho', 120],
  ['Press inclinado con barra', 'pecho', 120],
  ['Press de hombros con dos mancuernas', 'hombros', 120, 'perDumbbell'],
  ['Elevaciones laterales en máquina', 'hombros', 90],
  ['Extensión de tríceps sobre la cabeza en polea', 'triceps', 90],
  ['Extensión de tríceps en polea', 'triceps', 90],
];
const pullA = [
  ['Jalón al pecho en polea', 'espalda', 120],
  ['Remo sentado en polea', 'espalda', 120],
  ['Remo con pecho apoyado en máquina', 'espalda', 120],
  ['Aperturas inversas en máquina', 'hombros', 90],
  ['Curl de bíceps con dos mancuernas', 'biceps', 90, 'perDumbbell'],
  ['Curl de bíceps en polea', 'biceps', 90],
];
const pullB = [
  ['Jalón con agarre neutro en polea', 'espalda', 120],
  ['Remo con pecho apoyado con dos mancuernas', 'espalda', 120, 'perDumbbell'],
  ['Pullover en polea', 'espalda', 90],
  ['Aperturas inversas en máquina', 'hombros', 90],
  ['Curl de bíceps en máquina', 'biceps', 90],
  ['Curl martillo con dos mancuernas', 'biceps', 90, 'perDumbbell'],
];

function option(id, days, name, planDays) {
  return {
    days,
    label: `${days} días`,
    routine: {
      name: `${name} · ${days} días`,
      days: planDays.map(([title, exercises], dayIndex) => ({
        title,
        exercises: exercises.map(([exerciseName, muscleGroup, seconds, weightMode = 'total'], index) => ({
          id: `template-${id}-${days}-d${dayIndex + 1}-e${index + 1}`,
          name: exerciseName,
          muscleGroup,
          sets: 3,
          reps: '8-12',
          rir: 'RIR 2',
          rest: `${seconds} s`,
          timer: seconds / 60,
          weightMode,
        })),
      })),
    },
  };
}

const PUSH = 'Pecho, hombros y tríceps', PULL = 'Espalda y bíceps', LEGS = 'Cuádriceps, glúteos y gemelos';

export const ROUTINE_TEMPLATES = [
  {
    id: 'full-body',
    name: 'Cuerpo entero',
    description: 'Todo el cuerpo en cada entrenamiento.',
    options: [
      option('full-body', 2, 'Cuerpo entero', [['Cuerpo entero A', fullBodyA], ['Cuerpo entero B', fullBodyB]]),
      option('full-body', 3, 'Cuerpo entero', [['Cuerpo entero A', fullBodyA], ['Cuerpo entero B', fullBodyB], ['Cuerpo entero C', fullBodyC]]),
    ],
  },
  {
    id: 'upper-lower',
    name: 'Torso y pierna',
    description: 'Un día la parte de arriba, otro la de abajo.',
    options: [
      option('upper-lower', 4, 'Torso y pierna', [['Torso A · Pecho y espalda', upperA], [`Pierna A · ${LEGS}`, lowerA], ['Torso B · Pecho y espalda', upperB], [`Pierna B · ${LEGS}`, lowerB]]),
    ],
  },
  {
    id: 'push-pull-legs',
    name: 'Empuje, tirón y pierna',
    description: 'Un día pecho y hombros, otro espalda y otro pierna.',
    options: [
      option('push-pull-legs', 3, 'Empuje, tirón y pierna', [[`Empuje · ${PUSH}`, pushA], [`Tirón · ${PULL}`, pullA], [`Pierna · ${LEGS}`, lowerA]]),
      option('push-pull-legs', 6, 'Empuje, tirón y pierna', [[`Empuje A · ${PUSH}`, pushA], [`Tirón A · ${PULL}`, pullA], [`Pierna A · ${LEGS}`, lowerA], [`Empuje B · ${PUSH}`, pushB], [`Tirón B · ${PULL}`, pullB], [`Pierna B · ${LEGS}`, lowerB]]),
    ],
  },
];

/** The plan for someone who can go so many days a week. No day is tied to a weekday, so with five the six take turns. */
export function planFor(days) {
  const id = days < 4 ? 'full-body' : days < 5 ? 'upper-lower' : 'push-pull-legs', template = ROUTINE_TEMPLATES.find(item => item.id === id);
  return { ...template, routine: template.options.find(option => option.days >= days).routine };
}
