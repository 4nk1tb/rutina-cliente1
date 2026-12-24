// The dock always answers «what now?». One piece of gold is the button, the countdown and the button again.
import { esc, icon, timeLabel } from './ui.js';

const dataset = (data = {}) => Object.entries(data).map(([name, value]) => ` data-${name}="${esc(value)}"`).join('');
const spoken = seconds => [[Math.floor(seconds / 60), 'minuto', 'minutos'], [seconds % 60, 'segundo', 'segundos']]
  .filter(([count]) => count).map(([count, one, many]) => `${count} ${count === 1 ? one : many}`).join(' y ') || '0 segundos';

/**
 * show(model) with { key, state, label, value, tap, action: { name, text, icon, data } } or
 * { key: 'rest', state: 'rest', label, hint, left, total }. The same key only refreshes the text;
 * a new key transforms what was there. null hides the dock.
 */
export function createDock(bar, motion) {
  const find = selector => bar.querySelector(selector);
  const next = find('#dock-next'), rest = find('#rest-timer');
  let current = null;

  const button = ({ name, text, icon: symbol, data }) => `<button class="dock-action" data-action="${name}"${dataset(data)}>${symbol ? icon(symbol) : ''}<span>${esc(text)}</span></button>`;
  function html(model) {
    if (!model.value) return button(model.action);
    const copy = `<span class="dock-label">${esc(model.label)}</span><strong class="dock-value">${esc(model.value)}</strong>`;
    return (model.tap ? `<button class="dock-copy" data-action="${model.tap.name}"${dataset(model.tap.data)}>${copy}</button>` : `<div class="dock-copy">${copy}</div>`) + button(model.action);
  }
  const place = model => model.state === 'rest' ? model.left / model.total : model.value ? find('.dock-action') : 1;

  function refresh(model) {
    if (model.state === 'rest') {
      find('#timer-label').textContent = model.label;
      find('#timer-next').textContent = model.hint;
      const clock = find('#timer-value');
      motion.roll(clock, timeLabel(model.left));
      clock.setAttribute('aria-label', spoken(model.left));
    } else if (model.value) {
      find('.dock-label').textContent = model.label;
      find('.dock-value').textContent = model.value;
    }
  }
  function write(model) {
    bar.dataset.state = model.state;
    rest.hidden = model.state !== 'rest';
    next.hidden = !rest.hidden;
    if (model.state !== 'rest') next.innerHTML = html(model);
    refresh(model);
  }

  function show(model, { lead = 0 } = {}) {
    const was = current;
    current = model;
    bar.ownerDocument.body.classList.toggle('has-dock', Boolean(model));
    if (!model) { if (was) motion.sink(bar); return; }
    if (was?.key === model.key) {
      refresh(model);
      if (model.state === 'rest') motion.gold(bar, place(model));
      return;
    }
    if (!was) {
      bar.hidden = false;
      write(model);
      motion.dock(bar, null, place(model));
      motion.rise(bar);
      return;
    }
    const before = motion.dockBefore(bar);
    write(model);
    motion.dock(bar, before, place(model), { lead });
  }

  return { show, get state() { return current?.state ?? null; } };
}
