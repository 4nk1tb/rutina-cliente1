import assert from 'node:assert/strict';
import test from 'node:test';
import { SPRINGS, TRAVEL, createMotion, spring } from '../motion.js';

function event(type, values = {}) {
  return Object.assign(new Event(type), values);
}

class Root extends EventTarget {
  dataset = {};
}

class Media extends EventTarget {
  constructor(matches = false) { super(); this.matches = matches; }
  change(matches) {
    this.matches = matches;
    this.dispatchEvent(event('change', { matches }));
  }
}

function element() {
  const animations = [];
  const attributes = new Map();
  const node = {
    isConnected: true,
    animations,
    attributes,
    style: { transform: 'scaleX(0.5)' },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: name => attributes.get(name),
    animate(frames, options) {
      let resolve, reject;
      const finished = new Promise((done, fail) => { resolve = done; reject = fail; });
      const animation = {
        frames, options, finished, cancellations: 0,
        cancel() { this.cancellations++; reject(new Error('animation cancelled')); },
        finish() { resolve(); }
      };
      animations.push(animation);
      return animation;
    }
  };
  return node;
}

test('keyboard and zero-detail clicks suppress animation until a pointer interaction', () => {
  const root = new Root();
  const motion = createMotion(root, new Media());
  const page = element();
  motion.page(page);
  assert.equal(page.animations.length, 1);
  root.dispatchEvent(event('keydown', { key: 'Tab' }));
  assert.equal(page.animations[0].cancellations, 1);
  motion.page(page);
  motion.content(page);
  assert.equal(page.animations.length, 1);
  assert.equal(root.dataset.input, 'keyboard');
  root.dispatchEvent(event('pointerdown'));
  motion.content(page);
  assert.equal(page.animations.length, 2);
  root.dispatchEvent(event('click', { detail: 0 }));
  assert.equal(page.animations[1].cancellations, 1);
  motion.page(page);
  assert.equal(page.animations.length, 2, 'assistive activation needs no physical keydown to suppress motion');
  root.dispatchEvent(event('pointerdown'));
  motion.page(page);
  assert.equal(page.animations.length, 3);
});

test('reduced motion permits opacity feedback and omits every spatial set effect', () => {
  const motion = createMotion(new Root(), new Media(true));
  const page = element(), content = element(), path = element(), progress = element();
  const button = { querySelector: () => path };
  motion.page(page, -1);
  motion.content(content);
  motion.setCompleted(button, progress, 0.2, 0.4, true);
  assert.equal(page.animations.length, 1);
  assert.equal(content.animations.length, 1);
  for (const animation of [...page.animations, ...content.animations]) {
    assert.ok(animation.frames.every(frame => Object.keys(frame).every(property => property === 'opacity')));
    assert.ok(animation.options.duration <= 100);
  }
  assert.equal(path.animations.length, 0);
  assert.equal(progress.animations.length, 0);
  assert.equal(path.attributes.size, 0);
});

test('set completion feedback animates presentation without changing semantic state or final progress', () => {
  const motion = createMotion(new Root(), new Media());
  const path = element(), progress = element();
  const button = element();
  button.attributes.set('aria-pressed', 'true');
  button.attributes.set('data-set-index', '2');
  button.querySelector = selector => selector === 'path' ? path : null;
  const before = [...button.attributes];
  const finalTransform = progress.style.transform;
  motion.setCompleted(button, progress, 0.25, 0.5, true);
  assert.deepEqual([...button.attributes], before);
  assert.equal(progress.style.transform, finalTransform);
  assert.equal(path.getAttribute('pathLength'), '1');
  assert.equal(path.animations[0].frames[1].strokeDashoffset, 0);
  assert.deepEqual(progress.animations[0].frames, [{ transform: 'scaleX(0.25)' }, { transform: 'scaleX(0.5)' }]);
  motion.setCompleted(button, progress, 0.5, 0.25, false);
  assert.equal(path.animations.length, 1, 'unchecking does not replay completion feedback');
  assert.deepEqual([...button.attributes], before);
});

test('missing or throwing animation support never blocks a subsequent interaction', () => {
  const motion = createMotion(new Root(), new Media());
  const unsupported = { isConnected: true };
  const throwing = { isConnected: true, animate() { throw new Error('unsupported browser effect'); } };
  assert.doesNotThrow(() => motion.page(unsupported));
  assert.doesNotThrow(() => motion.content(throwing));
  assert.doesNotThrow(() => motion.setCompleted({ querySelector: () => null }, throwing, 0, 1, true));
  assert.doesNotThrow(() => motion.record(null));
  assert.doesNotThrow(() => motion.record(unsupported));
  assert.doesNotThrow(() => motion.record(throwing));
  const healthy = element();
  motion.page(healthy);
  assert.equal(healthy.animations.length, 1);
});

test('rapid page changes cancel obsolete animations while allowing the same page to animate again', async () => {
  const motion = createMotion(new Root(), new Media());
  const first = element(), second = element();
  motion.page(first);
  motion.page(second);
  assert.equal(first.animations[0].cancellations, 1);
  motion.page(second, -1);
  assert.equal(second.animations[0].cancellations, 1);
  assert.equal(second.animations.length, 2);
  await Promise.resolve();
  await Promise.resolve();
  motion.page(first);
  assert.equal(second.animations[1].cancellations, 1, 'settling a cancelled animation cannot unregister its newer replacement');
  assert.equal(first.animations.length, 2);
  assert.equal(first.animations[1].cancellations, 0);
});

test('enabling reduced motion during playback cancels outstanding effects immediately', () => {
  const media = new Media();
  const motion = createMotion(new Root(), media);
  const page = element(), content = element(), badge = element();
  motion.page(page);
  motion.content(content);
  motion.record(badge);
  media.change(true);
  assert.equal(page.animations[0].cancellations, 1);
  assert.equal(content.animations[0].cancellations, 1);
  assert.equal(badge.animations[0].cancellations, 1);
  motion.record(badge);
  assert.ok(badge.animations[1].frames.every(frame => !Object.hasOwn(frame, 'transform')));
  motion.page(page);
  assert.ok(page.animations[1].frames.every(frame => !Object.hasOwn(frame, 'transform')));
  media.change(false);
  motion.page(page);
  assert.equal(page.animations[1].cancellations, 1);
  assert.ok(Object.hasOwn(page.animations[2].frames[0], 'transform'));
});

test('record celebration stays brief and subtle without changing badge state or layout', () => {
  const motion = createMotion(new Root(), new Media());
  const badge = element();
  badge.attributes.set('aria-label', 'Nuevo récord de carga');
  badge.attributes.set('data-record-count', '1');
  const before = { attributes: [...badge.attributes], style: { ...badge.style } };
  motion.record(badge);
  assert.equal(badge.animations.length, 1);
  const animation = badge.animations[0];
  assert.equal(animation.options.duration, 240);
  assert.equal(animation.options.easing, 'cubic-bezier(0.23, 1, 0.32, 1)');
  assert.equal(animation.options.fill, undefined, 'presentation must not persist an inline transform');
  assert.ok(animation.frames.every(frame => Object.keys(frame).every(key => ['opacity', 'transform', 'offset'].includes(key))));
  const scales = animation.frames.map(frame => Number(frame.transform.match(/scale\(([^)]+)\)/)[1]));
  assert.ok(Math.min(...scales) >= .96 && Math.max(...scales) <= 1.025);
  assert.equal(scales.at(-1), 1);
  assert.equal(animation.frames.at(-1).opacity, 1);
  assert.deepEqual([...badge.attributes], before.attributes);
  assert.deepEqual(badge.style, before.style);
});

test('record celebration uses only a short fade with reduced motion', () => {
  const motion = createMotion(new Root(), new Media(true));
  const badge = element();
  motion.record(badge);
  assert.equal(badge.animations.length, 1);
  const animation = badge.animations[0];
  assert.ok(animation.options.duration <= 100);
  assert.ok(animation.frames.every(frame => Object.keys(frame).every(key => key === 'opacity')));
  assert.equal(animation.frames.at(-1).opacity, 1);
});

test('keyboard and assistive activation leave record badges immediately visible without animation', () => {
  const root = new Root();
  const motion = createMotion(root, new Media());
  const badge = element();
  root.dispatchEvent(event('keydown', { key: 'Enter' }));
  motion.record(badge);
  assert.equal(badge.animations.length, 0);
  root.dispatchEvent(event('pointerdown'));
  motion.record(badge);
  assert.equal(badge.animations.length, 1);
  root.dispatchEvent(event('click', { detail: 0 }));
  assert.equal(badge.animations[0].cancellations, 1);
  motion.record(badge);
  assert.equal(badge.animations.length, 1);
});

test('a repeated record celebration cancels its predecessor even after cancellation cleanup settles', async () => {
  const motion = createMotion(new Root(), new Media());
  const badge = element();
  motion.record(badge);
  motion.record(badge);
  assert.equal(badge.animations[0].cancellations, 1);
  assert.equal(badge.animations[1].cancellations, 0);
  await Promise.resolve();
  await Promise.resolve();
  motion.record(badge);
  assert.equal(badge.animations[1].cancellations, 1);
  assert.equal(badge.animations[2].cancellations, 0);
});

const samples = curve => Array.from({ length: 401 }, (_, i) => curve.at(i / 400));

test('every spring lands exactly on its place after a rebound of 3 to 8 %, and quick gestures take 0.17 to 0.22 s', () => {
  for (const [name, { zeta, v0, ms }] of Object.entries(SPRINGS)) {
    const values = samples(spring(zeta, v0)), rebound = Math.max(...values) - 1;
    assert.ok(rebound >= .0295 && rebound <= .08, `${name} rebounds ${(rebound * 100).toFixed(1)} %`);
    assert.deepEqual([values[0], values.at(-1)], [0, 1]);
    assert.ok(Math.abs(values.at(-2) - 1) < .012, `${name} does not jump at the end`);
    if (name !== 'sheet') assert.ok(ms >= 170 && ms <= 220, `${name} lasts ${ms} ms`);
    const steps = values.slice(1).map((value, i) => value - values[i]);
    assert.ok(Math.max(...steps) > 2.5 * Math.abs(steps[200]), `${name} is not a straight line`);
  }
});

test('what arrives is already moving; a spring at rest starts from zero speed', () => {
  assert.equal(spring(SPRINGS.snap.zeta).speed(0), 0);
  assert.equal(spring(SPRINGS.thrown.zeta, SPRINGS.thrown.v0).speed(0), 5);
  const thrown = samples(spring(SPRINGS.thrown.zeta, SPRINGS.thrown.v0)), quiet = samples(spring(SPRINGS.snap.zeta));
  assert.ok(thrown[20] > 3 * quiet[20]);
});

test('changing page is one movement: the old one speeds up and the new one lands in the same direction', () => {
  globalThis.getComputedStyle ??= () => ({ transform: 'none', opacity: '1' });
  const x = frame => Number(frame.transform.match(/translate\((-?[\d.]+)px/)[1]);
  const screen = () => {
    const node = element();
    return Object.assign(node, { dataset: {}, style: { cssText: 'color: red', transform: '' }, querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 800, bottom: 800, right: 390 }) });
  };
  for (const direction of [1, -1]) {
    const motion = createMotion(new Root(), new Media()), old = screen(), fresh = screen();
    const picture = motion.leave(old);
    motion.page(fresh, direction, picture);
    const out = old.animations[0].frames.map(x), arriving = fresh.animations[0].frames.map(x);
    assert.equal(Math.sign(out.at(-1)), -direction, 'it leaves by the side the new one pushes from');
    assert.equal(Math.sign(arriving[0]), direction);
    assert.equal(Math.abs(out.at(-1)), TRAVEL.page.out);
    assert.equal(arriving.at(-1), 0);
    const half = Math.floor(out.length / 2);
    assert.ok(Math.abs(out.at(-1) - out[half]) > 1.3 * Math.abs(out[half]), 'it accelerates outwards');
    const middle = Math.floor(arriving.length / 2);
    assert.ok(Math.abs(arriving[0] - arriving[middle]) > 3 * Math.abs(arriving[middle] - arriving.at(-1)), 'the new one brakes as it lands');
    assert.ok(fresh.animations[0].options.delay < old.animations[0].options.duration, 'both are on screen at once');
    assert.equal(old.inert, true, 'what leaves cannot be touched');
  }
});

test('what leaves gives everything back when it ends, even if the animation is cut short', async () => {
  const motion = createMotion(new Root(), new Media());
  const old = Object.assign(element(), { dataset: {}, style: { cssText: 'color: red' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 800 }) });
  motion.depart(motion.leave(old), { x: -80, exit: 110 });
  assert.equal(old.dataset.leaving, '');
  motion.cancelAll();
  assert.equal('leaving' in old.dataset, false);
  assert.equal(old.inert, false);
  assert.equal(old.style.cssText, 'color: red');
});

test('with reduced motion or a keyboard nothing is photographed, thrown or rolled', () => {
  const keyboard = new Root(), motions = [createMotion(new Root(), new Media(true)), createMotion(keyboard, new Media())];
  keyboard.dispatchEvent(event('keydown', { key: 'Tab' }));
  for (const motion of motions) {
    const page = Object.assign(element(), { dataset: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 800 }) });
    assert.equal(motion.leave(page), null);
    motion.pop(page);
    motion.words(Object.assign(element(), { ownerDocument: {} }));
    motion.spark(page, page);
    assert.equal(page.animations.length, 0);
    let folded = 0;
    motion.accordion(Object.assign(element(), { firstElementChild: element() }), false, () => { folded++; });
    assert.equal(folded, 1, 'the content is folded at once');
  }
});

test('the clock only touches the digits that change', () => {
  const motion = createMotion(new Root(), new Media());
  const digit = text => Object.assign(element(), { textContent: text });
  const clock = { dataset: { text: '1:30' }, children: ['1', ':', '3', '0'].map(digit), ownerDocument: {} };
  motion.roll(clock, '1:29');
  assert.deepEqual(clock.children.map(slot => slot.textContent), ['1', ':', '2', '9']);
  assert.deepEqual(clock.children.map(slot => slot.animations.length), [0, 0, 1, 1]);
  motion.roll(clock, '1:29');
  assert.deepEqual(clock.children.map(slot => slot.animations.length), [0, 0, 1, 1], 'the same second is not played twice');
});

test('an accordion never opens past its content and tells when it has finished folding', async () => {
  const motion = createMotion(new Root(), new Media()), inner = element(), body = Object.assign(element(), { firstElementChild: inner });
  let folded = 0;
  motion.accordion(body, true);
  const rows = body.animations[0].frames.map(frame => parseFloat(frame.gridTemplateRows));
  assert.deepEqual([rows[0], rows.at(-1)], [0, 1]);
  assert.ok(Math.max(...rows) <= 1);
  body.animations[0].finish();
  await Promise.resolve(); await Promise.resolve();
  motion.accordion(body, false, () => { folded++; });
  assert.equal(folded, 0);
  body.animations[1].finish();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(folded, 1);
});

test('the keyboard lifts a sheet once: more events leave it there, it falls from that height and nothing stays behind', async () => {
  globalThis.getComputedStyle ??= () => ({ transform: 'none', opacity: '1' });
  const before = globalThis.innerHeight;
  globalThis.innerHeight = 800;
  try {
    const flags = new Set(), veil = Object.assign(element(), { style: {} });
    const port = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
    const lift = () => -parseFloat((sheet.style.translate || '').split(' ')[1]) || 0;
    const sheet = Object.assign(element(), {
      dataset: {}, style: {}, open: true, close() { this.open = false; }, ownerDocument: { querySelector: () => veil },
      toggleAttribute: (name, on) => on ? flags.add(name) : flags.delete(name), removeAttribute: name => flags.delete(name),
      getBoundingClientRect: () => ({ left: 0, top: 300 - lift(), bottom: 800 - lift(), width: 390, height: 500 }),
    });
    const motion = createMotion(new Root(), new Media());
    motion.keyboard({ visualViewport: port, innerHeight: 800, document: Object.assign(new EventTarget(), { querySelectorAll: () => sheet.open ? [sheet] : [] }) });
    port.height = 400;
    for (const type of ['resize', 'scroll', 'resize', 'scroll', 'scroll']) {
      port.dispatchEvent(new Event(type));
      assert.equal(sheet.style.translate, '0 -400px', type);
    }
    assert.match(sheet.style.maxHeight, /378px/);
    assert.ok(flags.has('data-cramped'));

    motion.sheetOut(sheet);
    const fall = sheet.animations.at(-1);
    assert.equal(sheet.open, false, 'the dialog closes at once');
    assert.equal(fall.frames.at(-1).transform, `translateY(${500 + 400 + 24}px)`, 'far enough to leave the screen from where the keyboard had it');
    fall.finish();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    assert.deepEqual([sheet.style.translate, sheet.style.maxHeight, flags.size], ['', '', 0]);

    // The keyboard went away without a word to the closed sheet: the next one opens at the bottom.
    Object.assign(sheet, { open: true });
    Object.assign(sheet.style, { translate: '0 -400px', maxHeight: '378px' });
    port.height = 800;
    motion.sheetIn(sheet);
    assert.deepEqual([sheet.style.translate, sheet.style.maxHeight], ['', '']);
  } finally { globalThis.innerHeight = before; }
});

test('the bar leaves the screen whole and comes back from outside: glass that fades can flash on iOS', () => {
  globalThis.getComputedStyle ??= () => ({ transform: 'none', opacity: '1' });
  const before = globalThis.innerHeight;
  globalThis.innerHeight = 800;
  try {
    const bar = Object.assign(element(), { dataset: {}, style: { cssText: '' }, hidden: false, getBoundingClientRect: () => ({ left: 12, top: 640, bottom: 710, width: 366, height: 70 }) });
    const motion = createMotion(new Root(), new Media());
    motion.sink(bar);
    const { frames } = bar.animations[0];
    assert.equal(bar.hidden, true);
    assert.ok(frames.every(frame => Number(frame.opacity) === 1));
    assert.ok(Number(frames.at(-1).transform.match(/translate\([^,]+, ?(-?[\d.]+)px/)[1]) > 800 - 640, frames.at(-1).transform);
    bar.hidden = false;
    motion.rise(bar);
    const back = bar.animations.at(-1).frames;
    assert.ok(back.every(frame => Number(frame.opacity) === 1));
    assert.ok(Number(back[0].transform.match(/translate\([^,]+, ?(-?[\d.]+)px/)[1]) > 800 - 640, back[0].transform);
  } finally { globalThis.innerHeight = before; }
});
