// One exercise over time: a line that answers to the finger, like the charts of the iPhone's Health app.
import { SPRINGS, spring } from './motion.js';
import { dateLabel, esc, num } from './ui.js';

const PAD = { left: 6, right: 46, top: 12, bottom: 28 };
const HEIGHT = 226;
const DOTS = 12; // beyond this a dot per workout is noise
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const day = record => new Date(`${record.date.slice(0, 10)}T12:00:00`).getTime();

/** Round limits and three or four round steps that contain every value. */
export function scale(values) {
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || Math.max(2, max * .1);
  const rough = span / 2.6, power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(unit => unit * power).find(unit => unit >= rough - 1e-9);
  const low = Math.max(0, Math.floor((min - span * .06) / step + 1e-9) * step);
  const high = Math.ceil((max + span * .06) / step - 1e-9) * step;
  const count = Math.round((high - low) / step);
  return { low, high, ticks: Array.from({ length: count + 1 }, (_, i) => +(low + i * step).toFixed(4)) };
}

/** Geometry only: where every workout, line and date goes. Time decides the distance between two workouts. */
export function layout(records, metric, width, height = HEIGHT) {
  const data = records.filter(record => Number.isFinite(record[metric]));
  if (!data.length) return null;
  const { low, high, ticks } = scale(data.map(record => record[metric]));
  const start = day(data[0]), range = day(data.at(-1)) - start;
  const right = width - PAD.right, bottom = height - PAD.bottom;
  const x = (record, i) => range ? PAD.left + 7 + (day(record) - start) / range * (right - PAD.left - 14) : data.length === 1 ? (PAD.left + right) / 2 : PAD.left + 7 + i / (data.length - 1) * (right - PAD.left - 14);
  const y = value => bottom - (value - low) / (high - low || 1) * (bottom - PAD.top);
  const points = data.map((record, i) => ({ x: x(record, i), y: y(record[metric]), value: record[metric], record }));
  const dates = data.length === 1 || !range ? [{ x: points[0].x, text: dateLabel(data[0].date), anchor: 'middle' }]
    : [{ x: PAD.left, text: dateLabel(data[0].date), anchor: 'start' }, { x: right, text: dateLabel(data.at(-1).date), anchor: 'end' }];
  return { metric, width, height, right, bottom, points, ticks: ticks.map(value => ({ y: y(value), text: num(value) })), dates };
}

const path = points => points.map((point, i) => `${i ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join('');
const area = (points, bottom) => points.length > 1 ? `${path(points)}L${points.at(-1).x.toFixed(1)} ${bottom}L${points[0].x.toFixed(1)} ${bottom}Z` : '';

/**
 * Draws into `host` and returns update(records, metric, unit), so changing the metric bends the same line.
 * `readout` receives { value, unit, date, last } for the workout under the finger, or the latest one.
 */
export function createChart(host, { still = () => false, readout = () => {} } = {}) {
  let model = null, unit = '', picked = null, frame = 0;
  const find = selector => host.querySelector(selector);
  const report = () => { const point = model.points[picked ?? model.points.length - 1]; readout({ value: point.value, unit, date: point.record.date, last: picked === null }); };

  function draw(points) {
    find('.chart-line').setAttribute('d', path(points));
    find('.chart-area').setAttribute('d', area(points, model.bottom));
    host.querySelectorAll('.chart-point').forEach((dot, i) => { dot.setAttribute('cx', points[i].x); dot.setAttribute('cy', points[i].y); });
    const end = points.at(-1), last = find('.chart-last');
    last.setAttribute('cx', end.x); last.setAttribute('cy', end.y);
  }
  function mark() {
    const cross = find('.chart-cross');
    cross.style.display = picked === null ? 'none' : '';
    if (picked === null) return;
    const point = model.points[picked];
    find('.chart-cross line').setAttribute('x1', point.x); find('.chart-cross line').setAttribute('x2', point.x);
    find('.chart-cross circle').setAttribute('cx', point.x); find('.chart-cross circle').setAttribute('cy', point.y);
  }
  function pick(index) {
    if (index === picked) return;
    picked = index;
    mark();
    report();
  }
  function build(label) {
    const { width, height, ticks, dates, points, right } = model;
    host.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" tabindex="0" role="img" aria-label="${esc(label)}">
      <defs><linearGradient id="chart-glow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="chart-glow-top"/><stop offset="1" class="chart-glow-low"/></linearGradient></defs>
      <g class="chart-axis">${ticks.map(tick => `<line class="chart-grid" x1="${PAD.left}" x2="${right}" y1="${tick.y}" y2="${tick.y}"/><text class="chart-label" x="${right + 8}" y="${tick.y + 4}">${tick.text}</text>`).join('')}${dates.map(date => `<text class="chart-label" x="${date.x}" y="${height - 6}" text-anchor="${date.anchor}">${esc(date.text)}</text>`).join('')}</g>
      <path class="chart-area"/><path class="chart-line"/>${points.length <= DOTS ? points.slice(0, -1).map(() => '<circle class="chart-point" r="3.2"/>').join('') : ''}
      <g class="chart-cross" style="display:none"><line y1="${PAD.top - 6}" y2="${model.bottom}"/><circle r="6"/></g><circle class="chart-last" r="5.5"/></svg>`;
    draw(points);
  }
  function update(records, metric, nextUnit, label) {
    const width = Math.round(host.clientWidth) || 320, next = layout(records, metric, width);
    cancelAnimationFrame(frame);
    if (!next) { model = null; host.replaceChildren(); return false; }
    const from = model?.width === width && model.points.length === next.points.length && !still() ? model.points : null;
    model = next; unit = nextUnit; picked = null;
    build(label);
    report();
    if (!from) return true;
    const curve = spring(SPRINGS.snap.zeta), start = performance.now(), ms = 260;
    const step = now => {
      const t = clamp((now - start) / ms, 0, 1), at = curve.at(t);
      if (!host.isConnected || model !== next) return;
      draw(next.points.map((point, i) => ({ x: from[i].x + (point.x - from[i].x) * at, y: from[i].y + (point.y - from[i].y) * at })));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step(start);
    return true;
  }

  function nearest(event) {
    const box = find('.chart-svg').getBoundingClientRect(), x = (event.clientX - box.left) / box.width * model.width;
    return model.points.reduce((best, point, i) => Math.abs(point.x - x) < Math.abs(model.points[best].x - x) ? i : best, 0);
  }
  const inspect = event => { if (model && (event.pointerType === 'mouse' || event.type === 'pointerdown' || event.pressure > 0)) pick(nearest(event)); };
  const release = () => { if (model) pick(null); };
  host.addEventListener('pointerdown', inspect);
  host.addEventListener('pointermove', inspect);
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) host.addEventListener(type, release);
  host.addEventListener('focusout', release);
  host.addEventListener('keydown', event => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move || !model) return;
    event.preventDefault();
    pick(clamp((picked ?? model.points.length - 1) + move, 0, model.points.length - 1));
  });
  return { update };
}

/** The last twelve workouts at a glance; the dot is the latest one. */
export function sparkline(values, width = 84, height = 30) {
  const data = values.filter(Number.isFinite).slice(-12);
  if (!data.length) return '';
  const min = Math.min(...data), range = Math.max(...data) - min;
  const point = (value, i) => ({ x: data.length === 1 ? width - 5 : 3 + i * (width - 8) / (data.length - 1), y: range ? height - 5 - (value - min) / range * (height - 10) : height / 2 });
  const points = data.map(point), end = points.at(-1);
  return `<svg class="sparkline" viewBox="0 0 ${width} ${height}" aria-hidden="true">${points.length > 1 ? `<path d="${path(points)}"/>` : ''}<circle cx="${end.x}" cy="${end.y.toFixed(1)}" r="3.4"/></svg>`;
}
