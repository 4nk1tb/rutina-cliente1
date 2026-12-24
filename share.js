/* Local PNG exports. Photos and training data never leave the device here. */
const SANS = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
const DISPLAY = '"Playfair Display", "Iowan Old Style", Georgia, serif';
const WIDTH = 1080;
const PAD = 72;
const INNER = WIDTH - PAD * 2;
const preparedImages = new WeakMap();
const BODY_GROUPS = new Set(['pecho', 'espalda', 'hombros', 'biceps', 'triceps', 'cuadriceps', 'isquios', 'gluteos', 'gemelos', 'core']);

const positive = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
const number = (value, decimals = 0) => positive(value).toLocaleString('es-ES', {
  maximumFractionDigits: decimals,
});
const textValue = (value, fallback = '') => String(value ?? fallback).trim();

function validDate(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dayKey(date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function dateLabel(date) {
  return date ? new Intl.DateTimeFormat('es-ES', {
    day: 'numeric', month: 'long', year: 'numeric',
  }).format(date) : 'Fecha sin registrar';
}

function durationLabel(seconds) {
  const minutes = Math.floor(positive(seconds) / 60);
  if (minutes < 1) return seconds > 0 ? '< 1 min' : '0 min';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

function sessionData(session = {}, supplied = {}) {
  const exercises = Array.isArray(session.exercises) ? session.exercises : [];
  const completed = exercises.map((exercise) => ({
    ...exercise,
    name: textValue(exercise.name, 'Ejercicio'),
    sets: (Array.isArray(exercise.sets) ? exercise.sets : []).filter((set) => set.done === true),
  })).filter((exercise) => exercise.sets.length);
  const actualVolume = completed.reduce((sum, exercise) => sum + exercise.sets.reduce(
    (subtotal, set) => subtotal + positive(set.weight) * positive(set.reps) * (exercise.weightMode === 'perDumbbell' ? 2 : 1), 0,
  ), 0);
  const started = validDate(session.startedAt);
  const finished = validDate(session.finishedAt);
  const actualDuration = started && finished ? Math.max(0, (finished - started) / 1000) : 0;
  const records = (Array.isArray(supplied.records) ? supplied.records : []).filter((record) => record && (
    record.type === 'estimatedRM' ? positive(record.estimatedRM) > 0 : positive(record.weight) > 0
  ));
  return {
    completed,
    volume: supplied.volume == null ? actualVolume : positive(supplied.volume),
    sets: supplied.sets == null ? completed.reduce((sum, exercise) => sum + exercise.sets.length, 0) : positive(supplied.sets),
    duration: supplied.durationSeconds == null ? actualDuration : positive(supplied.durationSeconds),
    recordCount: supplied.recordCount == null ? records.length : positive(supplied.recordCount),
    records,
    date: finished || started,
  };
}

function weekData(sessions, reference) {
  const end = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate() + 1);
  const days = Array.from({ length: 7 }, (_, index) => new Date(
    reference.getFullYear(), reference.getMonth(), reference.getDate() - 6 + index,
  ));
  const trainedDates = new Set();
  let count = 0;
  let volume = 0;
  let duration = 0;
  const groups = new Set();
  let missingGroups = 0;
  const seenSessions = new Set();
  for (const session of Array.isArray(sessions) ? sessions : []) {
    const finished = validDate(session?.finishedAt);
    if (!finished || finished < days[0] || finished >= end) continue;
    if (session.id && seenSessions.has(session.id)) continue;
    if (session.id) seenSessions.add(session.id);
    trainedDates.add(dayKey(finished));
    const summary = sessionData(session);
    for (const exercise of summary.completed) {
      const group = textValue(exercise.muscleGroup).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (BODY_GROUPS.has(group)) groups.add(group);
      else missingGroups += 1;
    }
    volume += summary.volume;
    duration += summary.duration;
    count += 1;
  }
  const short = (date) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(date);
  const crossesYear = days[0].getFullYear() !== reference.getFullYear();
  const period = `${short(days[0])}${crossesYear ? ` ${days[0].getFullYear()}` : ''} – ${short(reference)} ${reference.getFullYear()}`;
  return { days, trainedDates, count, volume, duration, period, groups, missingGroups };
}

const DARK = {
  ink: '#f7f4ec', muted: '#c9c8bd', accent: '#f3cb81', done: '#86dfb8', doneInk: '#06251a', background: '#0b0d0b',
  line: 'rgba(255, 255, 255, 0.17)', empty: 'rgba(255, 255, 255, 0.10)', soft: 'rgba(243, 203, 129, 0.17)',
  body: '#464b43', bodyDetail: '#6d7368', bodyOutline: '#858c7e',
  glows: [['rgba(222, 154, 58, 0.52)', 0.12, 0.02], ['rgba(30, 134, 108, 0.50)', 0.98, 0.96]],
};
const LIGHT = {
  ink: '#1e1f1a', muted: '#4c4e45', accent: '#80500a', done: '#1f8a64', doneInk: '#ffffff', background: '#f1ece1',
  line: 'rgba(52, 44, 24, 0.20)', empty: 'rgba(52, 44, 24, 0.09)', soft: 'rgba(196, 134, 36, 0.17)',
  body: '#cbc8ba', bodyDetail: '#aeac9b', bodyOutline: '#98967f',
  glows: [['rgba(240, 184, 96, 0.66)', 0.12, 0.02], ['rgba(118, 196, 168, 0.52)', 0.98, 0.96]],
};
const LOGO = 'M10 7h12a6 6 0 0 1 6 6v6M22 25H10a6 6 0 0 1-6-6v-6M23 15l5 5 3-5M9 17l-5-5-3 5';
const TROPHY = 'M7.8 4h8.4v5.8a4.2 4.2 0 0 1-8.4 0V4ZM7.8 5.5H4.5v1.6a3.5 3.5 0 0 0 3.5 3.5M16.2 5.5h3.3v1.6a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8.5 20.5c0-1.7 1.5-3 3.5-3s3.5 1.3 3.5 3Z';
const FOOTER = 138;

// ---- Type ----

function font(ctx, size, weight = 600, display = false) {
  // Standard font weights also parse reliably in native Canvas PNG renderers.
  // Some engines interpret arbitrary weights such as 750 as a font size.
  const standardWeight = weight >= 700 ? 700 : weight >= 600 ? 600 : weight >= 500 ? 500 : 400;
  ctx.font = `${display ? 'italic ' : ''}${standardWeight} ${size}px ${display ? DISPLAY : SANS}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${((display ? -0.012 : size > 40 ? -0.042 : -0.012) * size).toFixed(2)}px`;
}

/** The type of the app has to be ready first, or the card would be measured with one font and painted with another. */
async function loadType() {
  const fonts = globalThis.document?.fonts;
  if (typeof fonts?.load !== 'function') return;
  const wanted = [`500 40px ${SANS}`, `700 40px ${SANS}`, `italic 500 40px ${DISPLAY}`].map((value) => fonts.load(value));
  try { await Promise.race([Promise.all(wanted), new Promise((resolve) => { setTimeout(resolve, 1500); })]); } catch {}
}

function linesFor(ctx, value, maxWidth) {
  const paragraphs = textValue(value).split('\n');
  const lines = [];
  for (const paragraph of paragraphs) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      // Even an unusually long exercise name or handle must stay inside the image.
      for (const character of Array.from(word)) {
        if (line && ctx.measureText(line + character).width > maxWidth) {
          lines.push(line);
          line = character;
        } else line += character;
      }
    }
    lines.push(line);
  }
  return lines.length ? lines : [''];
}

function writeLines(ctx, lines, x, y, size, color, { weight = 600, leading = 1.18, display = false } = {}) {
  font(ctx, size, weight, display);
  ctx.fillStyle = color;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += size * leading;
  }
}

function fittedText(ctx, value, x, y, maxWidth, size, color, weight = 600, minimum = 20) {
  font(ctx, size, weight);
  while (size > minimum && ctx.measureText(value).width > maxWidth) {
    size -= 1;
    font(ctx, size, weight);
  }
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, maxWidth);
}

// ---- Shapes ----

function roundedPath(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.min(radius, width / 2, height / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** An icon of the app, drawn from the same path. Decoration: without Path2D the card is still complete. */
function glyph(ctx, path, x, y, size, box, color, stroke) {
  if (typeof globalThis.Path2D !== 'function') return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / box, size / box);
  ctx.strokeStyle = color;
  ctx.lineWidth = stroke;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(path));
  ctx.restore();
}

function check(ctx, x, y, size, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - size * 0.95, y + size * 0.05);
  ctx.lineTo(x - size * 0.25, y + size * 0.75);
  ctx.lineTo(x + size * 1.05, y - size * 0.7);
  ctx.stroke();
}

/** Sticker cards are rounded glass. A story or a square fills its whole frame. */
function paintBackground(ctx, width, height, { style, format }, colors, photo) {
  if (style === 'transparent') return;
  const radius = format === 'sticker' ? 68 : 0;
  ctx.save();
  roundedPath(ctx, 0, 0, width, height, radius);
  ctx.clip();
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  if (style === 'photo' && photo) {
    const photoWidth = photo.naturalWidth || photo.width;
    const photoHeight = photo.naturalHeight || photo.height;
    if (!photoWidth || !photoHeight) throw new Error('La foto todavía no está lista. Vuelve a elegirla.');
    const scale = Math.max(width / photoWidth, height / photoHeight);
    ctx.drawImage(photo, (width - photoWidth * scale) / 2, (height - photoHeight * scale) / 2, photoWidth * scale, photoHeight * scale);
    const shade = ctx.createLinearGradient(0, 0, 0, height);
    shade.addColorStop(0, 'rgba(8, 9, 8, 0.42)');
    shade.addColorStop(0.48, 'rgba(8, 9, 8, 0.58)');
    shade.addColorStop(1, 'rgba(8, 9, 8, 0.86)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
  } else if (typeof ctx.createRadialGradient === 'function') {
    for (const [color, x, y] of colors.glows) {
      const light = ctx.createRadialGradient(width * x, height * y, 0, width * x, height * y, Math.max(width, height * 0.62) * 0.86);
      light.addColorStop(0, color);
      light.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, width, height);
    }
  }
  ctx.restore();
  if (!radius) return;
  const edge = ctx.createLinearGradient(0, 0, 0, height);
  edge.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  edge.addColorStop(0.16, 'rgba(255, 255, 255, 0.14)');
  edge.addColorStop(1, 'rgba(255, 255, 255, 0.10)');
  roundedPath(ctx, 1.5, 1.5, width - 3, height - 3, radius - 1.5);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 3;
  ctx.stroke();
}

function rule(ctx, y, colors) {
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(WIDTH - PAD, y);
  ctx.stroke();
  ctx.restore();
}

// ---- Blocks: a card is a stack of them, and each one knows its height before anything is painted ----

const gap = (height) => ({ height, draw() {} });
const divider = (ctx, colors) => ({ height: 2, draw: (y) => rule(ctx, y, colors) });
const heightOf = (blocks) => blocks.reduce((sum, block) => sum + block.height, 0);

function paragraph(ctx, value, size, color, { weight = 500, leading = 1.35 } = {}) {
  font(ctx, size, weight);
  const lines = linesFor(ctx, value, INNER);
  return { height: lines.length * size * leading, draw: (y) => writeLines(ctx, lines, PAD, y, size, color, { weight, leading }) };
}

/** The first words in the type of the interface, the ones that matter in Playfair. */
function heading(ctx, lead, accent, size, colors, maxLines = 4) {
  let plain, display;
  for (; ; size -= 2) {
    font(ctx, size, 700);
    plain = lead ? linesFor(ctx, lead, INNER) : [];
    font(ctx, Math.round(size * 1.08), 500, true);
    display = accent ? linesFor(ctx, accent, INNER) : [];
    if (plain.length + display.length <= maxLines || size <= 44) break;
  }
  const big = Math.round(size * 1.08), top = plain.length * size * 1.1;
  return {
    height: top + display.length * big * 1.14,
    draw(y) {
      writeLines(ctx, plain, PAD, y, size, colors.ink, { weight: 700, leading: 1.1 });
      writeLines(ctx, display, PAD, y + top, big, colors.accent, { weight: 500, leading: 1.14, display: true });
    },
  };
}

const metrics = (ctx, values, colors) => ({
  height: 100,
  draw(y) {
    const space = 34, column = (INNER - space * (values.length - 1)) / values.length;
    values.forEach(([label, value], index) => {
      const x = PAD + index * (column + space);
      fittedText(ctx, label, x, y, column, 27, colors.muted, 500);
      fittedText(ctx, value, x, y + 40, column, 50, colors.ink, 700, 28);
    });
  },
});

function pill(ctx, value, colors) {
  return {
    height: 60,
    draw(y) {
      font(ctx, 29, 600);
      const width = ctx.measureText(value).width + 96;
      ctx.save();
      ctx.shadowColor = 'transparent';
      roundedPath(ctx, PAD, y, width, 60, 30);
      ctx.fillStyle = colors.soft;
      ctx.fill();
      ctx.restore();
      glyph(ctx, TROPHY, PAD + 22, y + 13, 34, 24, colors.accent, 1.9);
      writeLines(ctx, [value], PAD + 68, y + 13, 29, colors.accent);
    },
  };
}

function footer(ctx, height, profile, brand, colors) {
  const y = height - 88;
  rule(ctx, height - FOOTER + 18, colors);
  glyph(ctx, LOGO, PAD - 2, y - 2, 46, 32, colors.accent, 2.7);
  font(ctx, 39, 700);
  const name = textValue(brand, 'Repite').toLowerCase(), width = ctx.measureText(name).width;
  writeLines(ctx, [name], PAD + 60, y - 3, 39, colors.ink, { weight: 700 });
  writeLines(ctx, ['.'], PAD + 60 + width, y - 3, 39, colors.accent, { weight: 700 });
  const handle = textValue(profile.handle).replace(/^@+/, '');
  const credit = handle ? `@${handle}` : textValue(profile.displayName);
  if (!credit) return;
  ctx.save();
  ctx.textAlign = 'right';
  fittedText(ctx, credit, WIDTH - PAD, y + 5, INNER - 330, 31, colors.ink, 500, 19);
  ctx.restore();
}

// ---- The three cards ----

const plural = (count, one, many) => `${number(count)} ${count === 1 ? one : many}`;
const setLabel = (set) => positive(set.weight) > 0 ? `${number(set.weight, 2)} kg × ${number(set.reps)}` : `${plural(positive(set.reps), 'repetición', 'repeticiones')}`;
const bestSet = (sets) => sets.reduce((best, set) => !best || positive(set.weight) > positive(best.weight) || (positive(set.weight) === positive(best.weight) && positive(set.reps) > positive(best.reps)) ? set : best, null);
const totals = (summary) => [['Duración', durationLabel(summary.duration)], ['Series', number(summary.sets)], ['Peso movido', `${number(summary.volume)} kg`]];

function sessionBlocks(ctx, summary, [lead, accent], colors, room) {
  const blocks = [
    paragraph(ctx, dateLabel(summary.date), 30, colors.muted),
    gap(12),
    heading(ctx, lead, accent, 86, colors),
    ...(summary.recordCount ? [gap(24), pill(ctx, plural(summary.recordCount, 'récord', 'récords'), colors)] : []),
    gap(36),
    metrics(ctx, totals(summary), colors),
    gap(22),
  ];
  if (!summary.completed.length) return [...blocks, divider(ctx, colors), gap(26), paragraph(ctx, 'No hay series marcadas en este entrenamiento.', 30, colors.muted)];
  let left = room - heightOf(blocks), shown = 0;
  for (const { name, sets } of summary.completed) {
    const best = setLabel(bestSet(sets));
    font(ctx, 30, 500);
    const side = Math.min(300, ctx.measureText(best).width);
    font(ctx, 33, 600);
    const lines = linesFor(ctx, name, INNER - 88 - side - 28), height = lines.length * 33 * 1.24 + 38;
    if (height + (shown < summary.completed.length - 1 ? 62 : 0) > left) break;
    left -= height;
    shown += 1;
    blocks.push({ height, draw(y) {
      rule(ctx, y, colors);
      fittedText(ctx, `${number(sets.length)}×`, PAD, y + 19, 80, 33, colors.accent, 700);
      writeLines(ctx, lines, PAD + 88, y + 19, 33, colors.ink, { leading: 1.24 });
      ctx.save();
      ctx.textAlign = 'right';
      fittedText(ctx, best, WIDTH - PAD, y + 21, 300, 30, colors.muted, 500);
      ctx.restore();
    } });
  }
  const more = summary.completed.length - shown;
  if (more) blocks.push(divider(ctx, colors), gap(18), paragraph(ctx, `Y ${plural(more, 'ejercicio más', 'ejercicios más')}`, 30, colors.muted));
  return blocks;
}

function chooseRecord(summary) {
  if (summary.records.length) {
    const value = (record) => record.type === 'estimatedRM' ? positive(record.estimatedRM) : positive(record.weight);
    const record = [...summary.records].sort((a, b) => value(b) - value(a))[0];
    const estimated = record.type === 'estimatedRM';
    return { name: textValue(record.name, 'Mi ejercicio'), value: value(record), caption: estimated ? 'Nueva fuerza máxima' : 'Nuevo récord', estimated, isRecord: true, weightMode: record.weightMode };
  }
  let best = null;
  for (const exercise of summary.completed) {
    for (const set of exercise.sets) {
      if (positive(set.reps) > 0 && positive(set.weight) > 0 && (!best || positive(set.weight) > best.value)) {
        best = { name: exercise.name, value: positive(set.weight), reps: positive(set.reps), weightMode: exercise.weightMode };
      }
    }
  }
  return best ? { ...best, caption: 'Mi mejor peso del día', isRecord: false, estimated: false }
    : { name: 'Todavía sin peso', value: 0, caption: 'Marca una serie con peso para compartir tu marca.', isRecord: false, estimated: false };
}

function recordBlocks(ctx, summary, colors, room) {
  const record = chooseRecord(summary);
  const amount = record.value ? `${record.estimated ? '≈ ' : ''}${number(record.value, record.estimated ? 1 : 2)}` : '—';
  const unit = !record.value ? '' : record.weightMode === 'perDumbbell' ? 'kg por mancuerna' : 'kg';
  const blocks = [
    paragraph(ctx, dateLabel(summary.date), 30, colors.muted),
    gap(26),
    record.isRecord ? pill(ctx, record.caption, colors) : paragraph(ctx, record.caption, 34, colors.ink, { weight: 600 }),
    gap(record.isRecord ? 34 : 18),
    { height: 214, draw(y) {
      font(ctx, 206, 700);
      const width = ctx.measureText(amount).width, stacked = unit.length > 3;
      writeLines(ctx, [amount], PAD - 8, y, 206, colors.ink, { weight: 700 });
      if (!unit) return;
      if (stacked && width + 330 > INNER) { fittedText(ctx, unit, PAD, y + 206, INNER, 40, colors.muted, 600); return; }
      fittedText(ctx, unit, PAD + width + 12, y + 132, INNER - width - 12, 58, colors.muted, 600);
    } },
    gap(unit.length > 3 ? 62 : 22),
    heading(ctx, '', record.name, 68, colors, 3),
    gap(14),
    ...(record.reps ? [paragraph(ctx, plural(record.reps, 'repetición', 'repeticiones'), 33, colors.muted)] : []),
    ...(record.estimated ? [paragraph(ctx, 'Calculada con mis series, sin probar el máximo.', 30, colors.muted)] : []),
  ];
  const end = [gap(40), divider(ctx, colors), gap(30), metrics(ctx, totals(summary), colors), gap(14)];
  return heightOf(blocks) + heightOf(end) <= room ? [...blocks, ...end] : blocks;
}

function drawBody(ctx, centerX, top, height, view, groups, colors) {
  const scale = height / 360;
  const origin = centerX - 72 * scale;
  const point = ([x, y]) => [origin + x * scale, top + y * scale];
  const mirror = (points) => points.map(([x, y]) => [144 - x, y]);
  const shape = (points, fill, outline = false) => {
    ctx.beginPath();
    const last = point(points[points.length - 1]);
    const first = point(points[0]);
    ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
    points.forEach((value, index) => {
      const current = point(value);
      const next = point(points[(index + 1) % points.length]);
      ctx.quadraticCurveTo(current[0], current[1], (current[0] + next[0]) / 2, (current[1] + next[1]) / 2);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (outline) {
      ctx.lineWidth = 1.1 * scale;
      ctx.strokeStyle = colors.bodyOutline;
      ctx.stroke();
    }
  };
  const pair = (points, fill, outline = false) => {
    shape(points, fill, outline);
    shape(mirror(points), fill, outline);
  };
  const muscle = (group) => groups.has(group) ? colors.accent : colors.bodyDetail;
  ctx.save();
  ctx.shadowColor = 'transparent';
  // A deliberately schematic figure, built from original rounded paths.
  ctx.beginPath();
  ctx.arc(centerX, top + 23 * scale, 19 * scale, 0, Math.PI * 2);
  ctx.fillStyle = colors.body;
  ctx.fill();
  shape([[64, 40], [80, 40], [83, 66], [61, 66]], colors.body);
  pair([[43, 62], [31, 66], [25, 93], [20, 123], [14, 142], [11, 173], [14, 187], [21, 176], [27, 144], [36, 118], [43, 91]], colors.body, true);
  pair([[45, 174], [71, 176], [69, 215], [65, 250], [60, 282], [57, 323], [62, 344], [40, 349], [37, 341], [42, 322], [42, 285], [36, 253], [34, 220]], colors.body, true);
  shape([[42, 60], [59, 57], [85, 57], [102, 60], [100, 109], [93, 152], [100, 180], [93, 199], [75, 193], [69, 193], [51, 199], [44, 180], [51, 152], [44, 109]], colors.body, true);
  const shoulder = [[40, 62], [49, 67], [48, 81], [39, 94], [29, 93], [31, 75]];
  pair(shoulder, muscle('hombros'));
  if (view === 'front') {
    pair([[49, 76], [69, 79], [69, 99], [56, 105], [44, 99]], muscle('pecho'));
    pair([[28, 100], [38, 98], [34, 119], [26, 135], [21, 134], [23, 116]], muscle('biceps'));
    for (let row = 0; row < 3; row += 1) {
      pair([[58, 112 + row * 15], [70, 111 + row * 15], [70, 124 + row * 15], [58, 125 + row * 15]], muscle('core'));
    }
    pair([[47, 113], [54, 111], [55, 154], [49, 162], [45, 139]], muscle('core'));
    pair([[44, 198], [62, 196], [64, 223], [59, 263], [47, 261], [40, 227]], muscle('cuadriceps'));
    pair([[47, 282], [58, 282], [56, 314], [48, 326], [45, 308]], muscle('gemelos'));
  } else {
    pair([[48, 77], [69, 75], [69, 117], [56, 154], [45, 126]], muscle('espalda'));
    pair([[27, 100], [38, 97], [34, 122], [25, 137], [21, 130]], muscle('triceps'));
    pair([[50, 163], [70, 165], [70, 195], [58, 207], [43, 196]], muscle('gluteos'));
    pair([[44, 210], [61, 207], [63, 231], [58, 264], [46, 261], [40, 233]], muscle('isquios'));
    pair([[47, 278], [59, 277], [57, 311], [49, 326], [43, 311]], muscle('gemelos'));
  }
  ctx.restore();
}

function weekBlocks(ctx, data, colors, compact) {
  const count = data.trainedDates.size, size = compact ? 306 : 360;
  const about = !data.groups.size
    ? 'Añade el músculo principal a tus ejercicios para verlo aquí.'
    : data.missingGroups ? 'Los ejercicios sin músculo indicado no se colorean.' : '';
  return [
    paragraph(ctx, data.period, 30, colors.muted),
    gap(10),
    { height: 104, draw(y) {
      writeLines(ctx, ['Mi'], PAD, y, 86, colors.ink, { weight: 700 });
      const width = ctx.measureText('Mi').width;
      writeLines(ctx, ['semana.'], PAD + width + 22, y - 5, 93, colors.accent, { weight: 500, display: true });
    } },
    gap(compact ? 18 : 40),
    { height: size + 40, draw(y) {
      const middle = y + size / 2 - (compact ? 118 : 128);
      writeLines(ctx, [number(count)], PAD - 6, middle, compact ? 170 : 188, colors.ink, { weight: 700 });
      writeLines(ctx, [count === 1 ? 'día entrenado' : 'días entrenados'], PAD, middle + (compact ? 190 : 210), 36, colors.muted, { weight: 600 });
      const back = WIDTH - PAD - size * 0.22, front = back - size * 0.56;
      drawBody(ctx, front, y, size, 'front', data.groups, colors);
      drawBody(ctx, back, y, size, 'back', data.groups, colors);
      ctx.save();
      ctx.textAlign = 'center';
      writeLines(ctx, ['Por delante'], front, y + size + 8, 23, colors.muted, { weight: 500 });
      writeLines(ctx, ['Por detrás'], back, y + size + 8, 23, colors.muted, { weight: 500 });
      ctx.restore();
    } },
    ...(about ? [gap(10), paragraph(ctx, about, 24, colors.muted)] : []),
    gap(compact ? 22 : 38),
    { height: 134, draw(y) {
      const step = INNER / 7, radius = 42, names = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
      data.days.forEach((date, index) => {
        const x = PAD + step * (index + 0.5), trained = data.trainedDates.has(dayKey(date)), center = y + 44 + radius;
        ctx.save();
        ctx.textAlign = 'center';
        writeLines(ctx, [names[date.getDay()]], x, y, 26, colors.muted, { weight: 500 });
        ctx.shadowColor = 'transparent';
        ctx.beginPath();
        ctx.arc(x, center, radius, 0, Math.PI * 2);
        ctx.fillStyle = trained ? colors.done : colors.empty;
        ctx.fill();
        if (trained) check(ctx, x, center, 17, colors.doneInk);
        else writeLines(ctx, [number(date.getDate())], x, center - 18, 32, colors.muted);
        ctx.restore();
      });
    } },
    gap(compact ? 24 : 38),
    divider(ctx, colors),
    gap(compact ? 22 : 30),
    metrics(ctx, [['Entrenamientos', number(data.count)], ['Duración', durationLabel(data.duration)], ['Peso movido', `${number(data.volume)} kg`]], colors),
    gap(compact ? 0 : 14),
  ];
}

/**
 * Paint a share-ready PNG with the type of the app and no uploads or dependencies.
 * Dark transparent exports use light text; light transparent exports use dark text.
 * Story: 1080×1920. Square: 1080×1080. Sticker: 1080×content height.
 * `heading` is [first words, words in Playfair]; without it the title of the session is used.
 * Resolves after preparing the PNG, keeping the subsequent iPhone share gesture fast.
 */
export async function renderShareCard(canvas, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') throw new Error('No se pudo preparar la imagen.');
  preparedImages.delete(canvas);
  await loadType();
  const type = ['session', 'record', 'week'].includes(options.type) ? options.type : 'session';
  const format = ['story', 'square', 'sticker'].includes(options.format) ? options.format : 'sticker';
  const requestedStyle = ['transparent', 'card', 'photo'].includes(options.style) ? options.style : 'transparent';
  const style = requestedStyle === 'photo' && !options.photo ? 'card' : requestedStyle;
  const light = options.theme === 'light' && style !== 'photo';
  const colors = light ? LIGHT : DARK;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Tu navegador no permite crear esta imagen. Prueba a actualizarlo.');
  const session = options.session || {};
  const summary = sessionData(session, options.summary || {});
  const title = Array.isArray(options.heading) ? options.heading.map((part) => textValue(part)) : ['', textValue(session.title, 'Mi entrenamiento')];
  const frame = { story: 1920, square: 1080 }[format], top = format === 'story' ? 150 : 72;
  const room = frame ? frame - top - FOOTER - (format === 'story' ? 110 : 16) : 1540;
  const blocks = type === 'record' ? recordBlocks(ctx, summary, colors, room)
    : type === 'week' ? weekBlocks(ctx, weekData(options.sessions, validDate(options.date) || new Date()), colors, format === 'square')
    : sessionBlocks(ctx, summary, title, colors, room);
  const content = heightOf(blocks), height = frame || Math.ceil((top + content + 30 + FOOTER) / 10) * 10;
  canvas.width = WIDTH;
  canvas.height = height;
  // Setting dimensions resets the context, including its alpha and transforms.
  ctx.clearRect(0, 0, WIDTH, height);
  ctx.textBaseline = 'top';
  paintBackground(ctx, WIDTH, height, { style, format }, colors, options.photo);
  if (style !== 'card') {
    ctx.shadowColor = light ? 'rgba(255, 255, 255, 0.45)' : 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 1;
  }
  let y = frame ? top + Math.max(0, Math.floor((room - content) / 2)) : top;
  for (const block of blocks) { block.draw(y); y += block.height; }
  footer(ctx, format === 'story' ? height - 90 : height, options.profile || {}, options.brand, colors);
  const promise = encodeCanvas(canvas);
  const prepared = { promise, width: canvas.width, height: canvas.height, blob: null, file: null };
  preparedImages.set(canvas, prepared);
  const blob = await promise;
  if (preparedImages.get(canvas) === prepared) {
    prepared.blob = blob;
    if (typeof globalThis.File === 'function') {
      prepared.file = new File([blob], 'repite-entrenamiento.png', { type: 'image/png' });
    }
  }
}

function encodeCanvas(canvas) {
  const failure = () => new Error('No se pudo crear la imagen. Elige otra vez la foto y prueba de nuevo.');
  if (typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type: 'image/png' }).catch(() => { throw failure(); });
  }
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('Tu navegador no permite guardar imágenes. Prueba a actualizarlo.'));
      return;
    }
    try {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(failure()), 'image/png');
    } catch {
      reject(failure());
    }
  });
}

export async function canvasBlob(canvas) {
  const prepared = preparedImages.get(canvas);
  if (prepared && prepared.width === canvas.width && prepared.height === canvas.height) return prepared.promise;
  return encodeCanvas(canvas);
}

function pngFilename(value) {
  const filename = textValue(value, 'repite-entrenamiento.png').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-');
  return /\.png$/i.test(filename) ? filename : `${filename}.png`;
}

export async function downloadCanvas(canvas, filename = 'repite-entrenamiento.png') {
  const blob = await canvasBlob(canvas);
  if (!globalThis.document || !globalThis.URL?.createObjectURL) {
    throw new Error('La descarga no está disponible en este navegador.');
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = pngFilename(filename);
  link.hidden = true;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Safari needs time to finish opening the local PNG before its URL is revoked.
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export async function copyCanvas(canvas) {
  if (!globalThis.navigator?.clipboard?.write || !globalThis.ClipboardItem) {
    throw new Error('Este navegador no permite copiar imágenes. Usa Compartir o Guardar.');
  }
  if (typeof ClipboardItem.supports === 'function' && !ClipboardItem.supports('image/png')) {
    throw new Error('Este navegador no permite copiar imágenes. Usa Compartir o Guardar.');
  }
  try {
    // Passing the promise immediately preserves Safari's user activation.
    const item = new ClipboardItem({ 'image/png': canvasBlob(canvas) });
    await navigator.clipboard.write([item]);
  } catch (error) {
    if (error?.message?.startsWith('No se pudo crear')) throw error;
    throw new Error('No se pudo copiar la imagen. Prueba otra vez, o usa Compartir.');
  }
}

export async function shareCanvas(canvas, filename = 'repite-entrenamiento.png') {
  const prepared = preparedImages.get(canvas);
  const ready = prepared?.width === canvas.width && prepared?.height === canvas.height ? prepared : null;
  // With a rendered preview, execute navigator.share in the original click task.
  // Even awaiting an already resolved PNG promise can lose activation in Safari.
  const blob = ready?.blob || await canvasBlob(canvas);
  const name = pngFilename(filename);
  const canCreateFile = typeof globalThis.File === 'function';
  const file = canCreateFile ? (ready?.file?.name === name ? ready.file : new File([blob], name, { type: 'image/png' })) : null;
  const data = file ? { files: [file] } : null;
  let supported = false;
  if (data && typeof globalThis.navigator?.share === 'function' && typeof navigator.canShare === 'function') {
    try { supported = navigator.canShare(data); } catch { supported = false; }
  }
  if (supported) {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (error) {
      // Cancellation must never unexpectedly trigger a download.
      if (error?.name === 'AbortError') throw error;
      throw new Error('No se pudo abrir Compartir. Prueba otra vez o usa Descargar.');
    }
  }
  await downloadCanvas(canvas, filename);
  return 'downloaded';
}

/** Includes iPadOS Safari's desktop-style identity without treating a Mac as iPad. */
export function isAppleMobile() {
  const device = globalThis.navigator;
  if (!device) return false;
  const userAgent = textValue(device.userAgent);
  if (/\b(iPhone|iPad|iPod)\b/i.test(userAgent)) return true;
  const macIdentity = device.platform === 'MacIntel' || /\bMacintosh\b/i.test(userAgent);
  return macIdentity && Number(device.maxTouchPoints) > 1;
}

/**
 * On iPhone/iPad, let the person choose Save Image in the native share sheet.
 * A website cannot select Photos or confirm which share target they chose.
 * Return the existing share promise directly to preserve the original tap.
 */
export function saveCanvas(canvas, filename = 'repite-entrenamiento.png') {
  if (isAppleMobile()) return shareCanvas(canvas, filename);
  return downloadCanvas(canvas, filename).then(() => 'downloaded');
}
