import assert from 'node:assert/strict';
import test from 'node:test';
import { createDock } from '../dock.js';

/** Only what the dock touches: a bar with its two views. */
function setup() {
  const node = () => { const attributes = new Map(); return { hidden: false, textContent: '', innerHTML: '', attributes, setAttribute: (name, value) => attributes.set(name, value), classes: new Set() }; };
  const nodes = { '#dock-next': node(), '#rest-timer': node(), '#timer-label': node(), '#timer-next': node(), '#timer-value': node(), '.dock-label': node(), '.dock-value': node(), '.dock-action': node() };
  const body = new Set(), calls = [];
  const bar = {
    hidden: true, dataset: {}, querySelector: selector => nodes[selector] ?? null,
    ownerDocument: { body: { classList: { toggle: (name, on) => on ? body.add(name) : body.delete(name) } } },
  };
  const log = name => (...values) => { calls.push([name, ...values]); };
  const motion = {
    sink: element => { calls.push(['sink']); element.hidden = true; }, rise: log('rise'), gold: (element, place) => calls.push(['gold', place]),
    dock: (element, before, place, options) => calls.push(['dock', before, place, options]), dockBefore: () => ({ picture: bar.dataset.state }), roll: (element, text) => { element.textContent = text; },
  };
  return { dock: createDock(bar, motion), bar, nodes, body, calls, take: () => calls.splice(0) };
}
const next = (extra = {}) => ({ key: 'set-a/0', state: 'next', label: 'Press de banca', value: '75 kg × 7', action: { name: 'dock-done', text: 'Hecha', icon: 'check', data: { set: 0 } }, ...extra });
const rest = (left, extra = {}) => ({ key: 'rest', state: 'rest', label: 'Descansa', hint: 'Después, serie 2 · 75 kg × 7', left, total: 180, ...extra });

test('one dock turns from button into countdown and back without ever disappearing', () => {
  const { dock, bar, nodes, body, take } = setup();
  dock.show(next());
  assert.deepEqual([bar.hidden, bar.dataset.state, nodes['#rest-timer'].hidden, nodes['#dock-next'].hidden, body.has('has-dock')], [false, 'next', true, false, true]);
  assert.deepEqual(take().map(([name]) => name), ['dock', 'rise']);
  dock.show(rest(180), { lead: 70 });
  assert.deepEqual([bar.dataset.state, nodes['#rest-timer'].hidden, nodes['#dock-next'].hidden], ['rest', false, true]);
  assert.deepEqual(take(), [['dock', { picture: 'next' }, 1, { lead: 70 }]], 'the picture is taken before the state changes, and all the gold is left');
  dock.show(next({ key: 'set-a/1' }));
  assert.equal(take()[0][1].picture, 'rest');
  dock.show(null);
  assert.deepEqual(take(), [['sink']]);
  assert.deepEqual([bar.hidden, body.has('has-dock'), dock.state], [true, false, null]);
});

test('every second only refreshes the clock and how much gold is left', () => {
  const { dock, nodes, take } = setup();
  dock.show(rest(180));
  take();
  dock.show(rest(90, { label: 'Descansa' }));
  assert.deepEqual(take(), [['gold', .5]]);
  assert.equal(nodes['#timer-value'].textContent, '1:30');
  assert.equal(nodes['#timer-value'].attributes.get('aria-label'), '1 minuto y 30 segundos');
  assert.equal(nodes['#timer-next'].textContent, 'Después, serie 2 · 75 kg × 7');
  dock.show(rest(0, { label: 'Prepárate' }));
  assert.equal(nodes['#timer-value'].attributes.get('aria-label'), '0 segundos');
  assert.equal(nodes['#timer-label'].textContent, 'Prepárate');
});

test('correcting a weight updates the text of the same set without playing anything', () => {
  const { dock, nodes, take } = setup();
  dock.show(next());
  take();
  dock.show(next({ value: '77,5 kg × 6' }));
  assert.equal(nodes['.dock-value'].textContent, '77,5 kg × 6');
  assert.deepEqual(take(), []);
});

test('names written by the person cannot become markup', () => {
  const { dock, nodes } = setup();
  dock.show(next({ label: '<img src=x onerror=alert(1)>', value: '"><b>75', action: { name: 'dock-done', text: '<i>Hecha', data: { set: '"><script>' } }, tap: { name: 'open', data: { id: '"><script>' } } }));
  assert.doesNotMatch(nodes['#dock-next'].innerHTML, /<(img|b|i|script)\b/);
});
