// Presentation only: training state and timers update before any animation.
//
// Springs are solved here and handed to the browser as dense keyframes with straight
// segments. Safari runs those in the compositor on every iOS version; a linear() easing
// only exists from 17.2 and always runs on the main thread (WebKit bug 312407).
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)'; // colour, opacity, progress: never overshoots
const FRAME = 8; // one keyframe per 120 Hz frame
const PUSH = .35; // an exit is already moving when it starts, then accelerates to 1.65

export const SPRINGS = {
  snap: { zeta: .7, ms: 200 }, // 4.6 % overshoot: pills, dock, quick gestures
  pop: { zeta: .63, ms: 220 }, // 7.8 %: checks, small round things
  thrown: { zeta: .74, v0: 5, ms: 200 }, // 5.0 %: arrives with the speed of what just left
  sheet: { zeta: .745, ms: 360 }, // 3 %: large surfaces, the smallest rebound of the family
};
export const TRAVEL = {
  page: { out: 88, in: 52, exit: 110, lead: 50 },
  content: { out: 44, in: 26, exit: 90, lead: 40 },
  dock: { out: 22, in: 26, exit: 90, lead: 40 },
};

// Cards that trail behind the title when a page arrives: the farther down, the later they catch up.
const LAYERS = '.exercise-card, .metric-card, .panel, .plan-card, .history-card, .exercise-progress-item, .routine-day, .settings-panel, .fold, .rest-card, .empty-state';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const solved = new Map();
/** Damped spring from 0 to 1 over t = 0…1, cut where it lands back on 1 after its overshoot.
    v0 is the initial speed in distances per duration. */
export function spring(zeta, v0 = 0) {
  const key = `${zeta.toFixed(3)}/${v0.toFixed(2)}`;
  if (solved.has(key)) return solved.get(key);
  const k = Math.sqrt(1 - zeta * zeta);
  let low = Math.PI, high = 2 * Math.PI;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (Math.atan2(1, v0 / middle - zeta / k) + Math.PI > middle) low = middle; else high = middle;
  }
  const w = (low + high) / 2, decay = w * zeta / k, b = (v0 - decay) / w;
  const curve = {
    at: t => t <= 0 ? 0 : t >= 1 ? 1 : 1 + Math.exp(-decay * t) * (b * Math.sin(w * t) - Math.cos(w * t)),
    speed: t => t >= 1 ? 0 : Math.exp(-decay * t) * (v0 * Math.cos(w * t) + (w - decay * b) * Math.sin(w * t)),
  };
  if (solved.size > 60) solved.clear();
  solved.set(key, curve);
  return curve;
}
const damping = v0 => clamp(.7 + Math.max(0, v0 - 4) * .04, .7, .94); // keeps overshoot under 8 % at any speed
const push = (t, v0 = PUSH) => v0 * t + (1 - v0) * t * t;
const track = (ms, sample) => {
  const last = Math.max(8, Math.ceil(ms / FRAME));
  return Array.from({ length: last + 1 }, (_, i) => sample(i / last));
};
const px = value => `${+value.toFixed(2)}px`;
const LOOK = ['display', 'boxSizing', 'width', 'height', 'minWidth', 'minHeight', 'padding', 'gap', 'flex', 'alignItems', 'justifyContent', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'color'];
// Safari makes one compositor animation per transform function: scale only appears when something scales.
const place = (x, y, scale) => `translate(${px(x)}, ${px(y)})${scale === undefined ? '' : ` scale(${+scale.toFixed(4)})`}`;

export function createMotion(root, media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')) {
  const running = new Map();
  const pills = new Map();
  const golds = new WeakMap();
  let lastPage = null;
  root.dataset.motion = 'ready';
  root.dataset.input = 'pointer';

  const reduced = () => Boolean(media?.matches);
  const still = () => reduced() || root.dataset.input === 'keyboard';
  const safely = action => { try { return action(); } catch { return undefined; } };

  function finish(entry, cancelled) {
    if (entry.done) safely(entry.done);
    if (cancelled || entry.fill) safely(() => entry.animation.cancel());
  }
  function cancel(element) {
    const entry = running.get(element);
    if (!entry) return;
    running.delete(element);
    finish(entry, true);
  }
  function cancelAll() { for (const element of [...running.keys()]) cancel(element); }
  root.addEventListener('keydown', () => { root.dataset.input = 'keyboard'; cancelAll(); }, { capture: true });
  root.addEventListener('pointerdown', () => { root.dataset.input = 'pointer'; }, { capture: true, passive: true });
  root.addEventListener('click', event => {
    if (event.detail === 0) { root.dataset.input = 'keyboard'; cancelAll(); }
  }, { capture: true });
  media?.addEventListener?.('change', event => { if (event.matches) cancelAll(); });
  globalThis.addEventListener?.('resize', () => { for (const [key, state] of pills) if (state.element.isConnected) pill(state.element, state.target, key, true); });

  /** Every effect goes through here. `done` always runs once: at the end, on cancel or if animating fails. */
  function play(element, frames, options, done) {
    if (!element) return null;
    cancel(element);
    for (const pending of [...running.keys()]) if (!pending.isConnected) cancel(pending);
    if (root.dataset.input === 'keyboard' || typeof element.animate !== 'function') { if (done) safely(done); return null; }
    try {
      const animation = element.animate(frames, { easing: 'linear', ...options });
      const entry = { animation, done, fill: options.fill === 'forwards' || options.fill === 'both' };
      running.set(element, entry);
      const settle = () => { if (running.get(element) === entry) { running.delete(element); finish(entry, false); } };
      animation.finished.then(settle, settle);
      if (done) setTimeout(settle, (options.delay || 0) + options.duration + 400); // a frozen timeline cannot strand an element
      return animation;
    } catch { if (done) safely(done); return null; }
  }

  // ---- What leaves and what arrives -------------------------------------------------
  function shift(element) {
    const matrix = safely(() => new DOMMatrixReadOnly(getComputedStyle(element).transform));
    return { x: matrix?.m41 || 0, y: matrix?.m42 || 0 };
  }
  /** `frozen` writes the current look into the copy: a parent that changes state must not restyle what is leaving. */
  function copyOf(element, frozen) {
    const copy = element.cloneNode(true);
    if (frozen) {
      const kin = [copy, ...copy.querySelectorAll('*')];
      [element, ...element.querySelectorAll('*')].forEach((node, i) => { const look = getComputedStyle(node); for (const name of LOOK) kin[i].style[name] = look[name]; });
    }
    for (const node of [copy, ...copy.querySelectorAll('[id], [name], [for]')]) for (const name of ['id', 'name', 'for']) node.removeAttribute(name);
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    return copy;
  }
  /** Call it before touching the DOM. `copy` keeps a picture of an element that is about to be rendered again;
      `origin` (the tapped element) turns the page change into a step into depth. */
  function leave(element, { copy = false, frozen = false, origin = null } = {}) {
    if (still() || !element?.getBoundingClientRect) return null;
    return safely(() => {
      const box = element.getBoundingClientRect(), moved = shift(element);
      if (!box.width) return null;
      const from = origin?.getBoundingClientRect?.();
      const scrolls = copy ? [...element.querySelectorAll('*')].flatMap((node, i) => node.scrollLeft || node.scrollTop ? [[i, node.scrollLeft, node.scrollTop]] : []) : [];
      return {
        element, scrolls, moved, copy: copy ? copyOf(element, frozen) : null,
        top: box.top - moved.y, left: box.left - moved.x, width: box.width, height: box.height,
        opacity: Number(getComputedStyle(element).opacity),
        origin: from ? { x: from.left + from.width / 2, y: from.top + from.height / 2 } : null,
      };
    }) || null;
  }
  /** Throws the old picture out. It lies above the page, cannot be touched and is always removed.
      `host` is the new element: the old one may no longer be in the document to hold the copy. */
  function depart(token, { x = 0, y = 0, scale = 1, exit, lead = 0, host = null, inPlace = false, fade = true }) {
    if (!token || still()) return false;
    return Boolean(safely(() => {
      const node = token.copy || token.element, style = node.style, before = style.cssText;
      if (token.copy) (token.element.isConnected ? token.element : host).after(node);
      node.dataset.leaving = '';
      node.inert = true;
      if (!inPlace) Object.assign(style, { top: px(token.top), left: px(token.left), width: px(token.width), height: px(token.height) });
      if (token.origin) style.transformOrigin = `${px(token.origin.x - token.left)} ${px(token.origin.y - token.top)}`;
      if (token.copy && token.scrolls.length) { const all = node.querySelectorAll('*'); for (const [i, left, top] of token.scrolls) { all[i].scrollLeft = left; all[i].scrollTop = top; } }
      const frames = track(exit, t => ({
        transform: place(token.moved.x + (x - token.moved.x) * push(t), token.moved.y + (y - token.moved.y) * push(t), scale === 1 ? undefined : 1 + (scale - 1) * push(t)),
        opacity: fade ? token.opacity * (1 - clamp((t - .25) / .75, 0, 1)) : token.opacity,
      }));
      return play(node, frames, { duration: exit, delay: lead, fill: 'both' }, () => {
        if (token.copy) { node.remove(); return; }
        delete node.dataset.leaving;
        node.inert = false;
        style.cssText = before;
      });
    }));
  }
  /** The new element is already at full speed when it shows up and lands with one small bounce. */
  function arrive(element, { x = 0, y = 0, scale = 1, lead = 0, origin = null, ms = SPRINGS.thrown.ms, fade = 90, opacity = 0 }) {
    const curve = spring(SPRINGS.thrown.zeta, SPRINGS.thrown.v0);
    let clean;
    if (origin && element?.style) {
      const box = safely(() => element.getBoundingClientRect());
      if (box) { element.style.transformOrigin = `${px(origin.x - box.left)} ${px(origin.y - box.top)}`; clean = () => { element.style.transformOrigin = ''; }; }
    }
    const frames = track(ms, t => {
      const rest = 1 - curve.at(t);
      return { transform: place(x * rest, y * rest, scale === 1 ? undefined : 1 + (scale - 1) * rest), opacity: opacity + (1 - opacity) * clamp(t * ms / fade, 0, 1) };
    });
    return play(element, frames, { duration: ms, delay: lead, ...(lead ? { fill: 'backwards' } : {}) }, clean);
  }

  function page(element, direction = 1, from = null) {
    cancel(lastPage);
    lastPage = element;
    if (reduced()) { play(element, [{ opacity: .85 }, { opacity: 1 }], { duration: 100, easing: EASE }); return; }
    const { out, in: far, exit, lead } = TRAVEL.page, side = direction < 0 ? -1 : 1, depth = from?.origin;
    const thrown = depart(from, depth ? { scale: side > 0 ? 1.07 : .94, exit, host: element } : { x: -side * out, exit, host: element });
    arrive(element, depth
      ? { scale: side > 0 ? .93 : 1.06, origin: depth, lead: thrown ? lead : 0 }
      : { x: side * far, lead: thrown ? lead : 0 });
    if (!depth) layers(element, side, thrown ? lead : 0);
    words(element?.querySelector?.('h1'), depth ? { y: 10 } : { x: side * 16, y: 0, wait: thrown ? lead : 0 });
  }
  /** Depth inside the same gesture: every card in sight starts a little farther and lands a little later. */
  function layers(element, side, lead) {
    if (still() || !element?.querySelectorAll) return;
    safely(() => {
      const curve = spring(SPRINGS.thrown.zeta, SPRINGS.thrown.v0);
      let order = 0;
      for (const card of element.querySelectorAll(LAYERS)) {
        if (order === 7 || card.getBoundingClientRect().top > globalThis.innerHeight) break;
        if (card.parentElement.closest(LAYERS)) continue;
        const far = side * (8 + order * 8), ms = SPRINGS.thrown.ms + order * 14;
        play(card, track(ms, t => ({ transform: place(far * (1 - curve.at(t)), 0) })), { duration: ms, delay: lead, ...(lead ? { fill: 'backwards' } : {}) });
        order++;
      }
    });
  }
  /** A region that changes inside a page. With a direction it follows the pill; without one it settles upwards. */
  function content(element, direction = 0, from = null) {
    if (reduced()) { play(element, [{ opacity: .8 }, { opacity: 1 }], { duration: 80, easing: EASE }); return; }
    const { out, in: far, exit, lead } = TRAVEL.content, side = Math.sign(direction);
    const thrown = depart(from, side ? { x: -side * out, exit, host: element } : { y: -out / 2, exit, host: element });
    arrive(element, { x: side * far, y: side ? 0 : 10, lead: thrown ? lead : 0, opacity: thrown ? 0 : .35, ms: 190 });
  }

  // ---- Travelling pills --------------------------------------------------------------
  /** Leading edge first, tail behind: the pill stretches up to 30 % and lands on `target`.
      Same key, new element: it continues from where the old one was, with its speed. */
  function pill(element, target, key = element, still_ = false) {
    if (!element || !target) return;
    safely(() => {
      const was = pills.get(key), x = target.offsetLeft - element.offsetLeft, w = target.offsetWidth;
      element.style.width = px(w);
      element.style.transform = `translateX(${px(x)})`;
      const state = { element, target, x, w };
      pills.set(key, state);
      if (!was || still_ || still()) { cancel(element); return; }
      let from = was, speed = 0;
      const time = was.animation?.currentTime;
      if (was.run && time != null && time < was.run.ms) { from = was.run.now(time / was.run.ms); speed = from.speed; }
      cancel(was.element);
      const distance = x - from.x;
      if (Math.abs(distance) < 1) return;
      const ms = SPRINGS.snap.ms, v0 = clamp(speed * ms / distance, -4, 8), curve = spring(damping(v0), v0);
      const lag = Math.min(.1, .3 * w / (3.5 * Math.abs(distance)));
      const now = t => {
        const head = curve.at(t / (1 - lag)), tail = curve.at((t - lag) / (1 - lag));
        return { x: from.x + distance * (distance > 0 ? tail : head), w: from.w + (w - from.w) * tail + Math.abs(distance) * (head - tail), speed: distance * curve.speed(clamp((t - lag / 2) / (1 - lag), 0, 1)) / ms };
      };
      state.run = { ms, now };
      state.animation = play(element, track(ms, t => {
        const at = now(t), stretch = at.w / w;
        return { transform: `translateX(${px(at.x)}) scale(${+stretch.toFixed(4)}, ${+(1 - Math.max(0, stretch - 1) * .25).toFixed(4)})` };
      }), { duration: ms });
    });
  }

  // ---- The dock: one piece of gold that is a button, a countdown and a button again ----
  const shapeOf = values => `inset(${values.slice(0, 4).map(px).join(' ')} round ${px(values[4])})`;
  /** Moves the gold. `where` is the button to surround, or the fraction of the dock it covers (1 = all). */
  function gold(dock, where, { ms = SPRINGS.snap.ms, lead = 0 } = {}) {
    const fill = dock?.querySelector?.('.dock-fill');
    if (!fill) return;
    safely(() => {
      const box = fill.getBoundingClientRect(), was = golds.get(fill);
      let to;
      if (typeof where === 'number') to = [0, box.width * (1 - clamp(where, 0, 1)), 0, 0, 33];
      else { const b = where.getBoundingClientRect(); to = [b.top - box.top, box.right - b.right, box.bottom - b.bottom, b.left - box.left, Math.min(33, b.height / 2)]; }
      fill.style.clipPath = shapeOf(to);
      const state = { to };
      golds.set(fill, state);
      if (!was || still()) { cancel(fill); return; }
      const time = was.animation?.currentTime - (was.lead || 0), from = was.run && time < was.ms ? was.run(Math.max(0, time / was.ms)) : was.to;
      if (from.every((value, i) => Math.abs(value - to[i]) < .5)) { cancel(fill); return; }
      const curve = spring(SPRINGS.snap.zeta);
      state.ms = ms;
      state.lead = lead;
      state.run = t => from.map((value, i) => value + (to[i] - value) * curve.at(t));
      state.animation = play(fill, track(ms, t => ({ clipPath: shapeOf(state.run(t)) })), { duration: ms, delay: lead, fill: 'backwards' });
    });
  }
  /** Picture of the dock before its state changes. */
  function dockBefore(dock) {
    if (still() || !dock || dock.hidden) return null;
    return safely(() => {
      const glass = dock.querySelector('.dock-glass'), view = [...dock.querySelectorAll('.dock-view:not([data-leaving])')].find(node => !node.hidden);
      return { height: glass.getBoundingClientRect().height, view: view ? leave(view, { copy: true, frozen: true }) : null };
    }) || null;
  }
  /** Call it once the new state is in the DOM. The glass grows or shrinks from its bottom edge, the old
      text is thrown out and the new one follows in the same direction: up when resting, down on return.
      `lead` waits for a drop of gold that is still on its way. */
  function dock(element, before, where, { lead = 0 } = {}) {
    const glass = element?.querySelector?.('.dock-glass');
    if (!glass) return;
    cancel(glass);
    gold(element, where, { ms: SPRINGS.pop.ms, lead: before ? lead : 0 });
    if (!before || still()) return;
    safely(() => {
      const height = glass.getBoundingClientRect().height, grow = height - before.height;
      const side = grow < -1 ? -1 : 1, ms = SPRINGS.pop.ms, curve = spring(SPRINGS.snap.zeta);
      if (Math.abs(grow) > 1) play(glass, track(ms, t => ({ top: px(grow * (1 - curve.at(t))) })), { duration: ms, delay: lead, fill: 'backwards' });
      const view = [...element.querySelectorAll('.dock-view:not([data-leaving])')].find(node => !node.hidden);
      const { out, in: far, exit, lead: gap } = TRAVEL.dock, box = element.getBoundingClientRect();
      if (before.view) { before.view.top -= box.top; before.view.left -= box.left; }
      const thrown = depart(before.view, { y: -side * out, exit, lead, host: view });
      arrive(view, { y: side * far, lead: lead + (thrown ? gap : 0) });
    });
  }
  /** The same thing in another place with another size, such as the light of the guide: it travels there from
      `was`. With `text`, only the place is morphed and the new content rises inside. */
  function morph(element, was, text = false) {
    if (!element || still()) return;
    if (!was) { content(element); return; }
    safely(() => {
      const box = element.getBoundingClientRect(), curve = spring(SPRINGS.sheet.zeta), ms = 300;
      if (!box.width) return;
      play(element, track(ms, t => {
        const rest = 1 - curve.at(t), x = (was.left - box.left) * rest, y = (was.top - box.top) * rest;
        return text ? { transform: place(x, y) } : { transform: place(x, y), width: px(box.width + (was.width - box.width) * rest), height: px(box.height + (was.height - box.height) * rest) };
      }), { duration: ms });
      if (text) for (const child of element.children) arrive(child, { y: 10, ms: 190, opacity: .2 });
    });
  }
  /** How far a floating piece has to go to be out of the screen. */
  const below = top => globalThis.innerHeight - top + 8;
  /** Hides a floating piece at once for the app and lets it drop out of the screen, whole: iOS 26 can flash
      white when glass, or what holds it, changes its opacity. */
  function sink(element) {
    if (!element || element.hidden) return;
    const token = leave(element);
    element.hidden = true;
    if (token) depart(token, { y: below(token.top), exit: TRAVEL.page.exit, inPlace: true, fade: false });
  }
  /** Brings it back from there, or from `distance` away. */
  function rise(element, distance = null) {
    cancel(element);
    if (reduced()) { play(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 100, easing: EASE }); return; }
    arrive(element, { y: distance ?? safely(() => below(element.getBoundingClientRect().top)) ?? 96, opacity: 1, ms: 220 });
  }

  // ---- Sets --------------------------------------------------------------------------
  function record(element) {
    const frames = reduced()
      ? [{ opacity: .65 }, { opacity: 1 }]
      : [
        { opacity: .65, transform: 'scale(.96)' },
        { opacity: 1, transform: 'scale(1.025)', offset: .6 },
        { opacity: 1, transform: 'scale(1)' },
      ];
    play(element, frames, { duration: reduced() ? 90 : 240, easing: EASE });
  }
  function pop(element, scale = .82) {
    if (still()) return;
    const curve = spring(SPRINGS.pop.zeta), ms = SPRINGS.pop.ms;
    play(element, track(ms, t => ({ transform: `scale(${+(scale + (1 - scale) * curve.at(t)).toFixed(4)})` })), { duration: ms });
  }
  function setCompleted(button, progress, from, to, completed) {
    if (still()) return;
    if (completed) {
      const check = button?.querySelector?.('path');
      if (check) {
        check.setAttribute('pathLength', '1');
        play(check, [{ strokeDasharray: '1', strokeDashoffset: 1 }, { strokeDasharray: '1', strokeDashoffset: 0 }], { duration: 160, easing: EASE });
      }
      pop(button);
    }
    if (progress && from !== to) play(progress, [{ transform: `scaleX(${from})` }, { transform: `scaleX(${to})` }], { duration: 200, easing: EASE });
  }
  /** A drop of gold that jumps from the check to the dock in 120 ms. Give the dock a lead of 70 ms so the
      rest visibly starts where the drop lands. */
  function spark(from, to) {
    if (still() || !from || !to) return;
    safely(() => {
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), doc = from.ownerDocument;
      const drop = doc.createElement('i');
      drop.className = 'motion-spark';
      drop.setAttribute('aria-hidden', 'true');
      doc.body.append(drop);
      const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, dx = b.left + b.width / 2 - x0, dy = b.top + b.height / 2 - y0;
      play(drop, track(120, t => {
        const p = push(t, .6);
        return { transform: `${place(x0 + dx * p, y0 + dy * p - Math.sin(Math.PI * t) * 18, 1 - .35 * p)}`, opacity: t < .85 ? 1 : (1 - t) / .15 };
      }), { duration: 120, fill: 'forwards' }, () => drop.remove());
    });
  }
  /** Rare moments only (a record, a finished workout): light from below and a few drops of gold. */
  function celebrate(origin, flareElement, count = 10) {
    flare(flareElement, 1);
    if (still() || !origin) return;
    safely(() => {
      const box = origin.getBoundingClientRect(), doc = origin.ownerDocument;
      for (let i = 0; i < count; i++) {
        const drop = doc.createElement('i'), angle = -Math.PI * (.08 + .84 * (i + .5) / count), far = 54 + (i * 37 % 46), ms = 520 + (i * 53 % 160);
        drop.className = 'motion-spark';
        drop.setAttribute('aria-hidden', 'true');
        doc.body.append(drop);
        const x0 = box.left + Math.min(box.width, 220) * (.15 + .7 * i / count), y0 = box.top + box.height / 2;
        play(drop, track(ms, t => {
          const out = 1 - (1 - t) ** 3;
          return { transform: place(x0 + Math.cos(angle) * far * out, y0 + Math.sin(angle) * far * out + 70 * t * t, .85 - .5 * t), opacity: t < .55 ? 1 : (1 - t) / .45 };
        }), { duration: ms, fill: 'forwards' }, () => drop.remove());
      }
    });
  }
  /** One pulse of light: rises in 180 ms and dies slowly. Reduced motion keeps a dimmer fade without growth. */
  function flare(element, strength = .8) {
    if (!element || root.dataset.input === 'keyboard') return;
    const calm = reduced(), ms = calm ? 700 : 900, top = calm ? strength * .5 : strength;
    const base = Number(safely(() => getComputedStyle(element).getPropertyValue('--glow-scale'))) || 1;
    play(element, track(ms, t => {
      const level = t < .2 ? 1 - (1 - t / .2) ** 3 : (1 - (t - .2) / .8) ** 2;
      return calm ? { opacity: top * level } : { opacity: top * level, transform: `scale(${+(base * (.82 + .3 * (1 - (1 - t) ** 3))).toFixed(4)})` };
    }), { duration: ms });
  }
  /** Rewrites a clock: only the digits that change roll, in the direction the number moves. */
  function roll(element, text, side = 1) {
    if (!element || element.dataset.text === text) return;
    const before = [...element.children], old = element.dataset.text || '', doc = element.ownerDocument;
    element.dataset.text = text;
    if (before.length !== text.length) {
      element.replaceChildren(...[...text].map(char => { const slot = doc.createElement('span'); slot.className = 'digit'; slot.textContent = char; return slot; }));
      return;
    }
    [...text].forEach((char, i) => {
      if (char === old[i]) return;
      before[i].textContent = char;
      if (!still()) arrive(before[i], { y: side * 13, ms: 190, fade: 120, opacity: .2 });
    });
  }
  /** Last three seconds of the rest: one beat per second. */
  function beat(element) { if (!still()) pop(element, 1.07); }

  // ---- Accordion ---------------------------------------------------------------------
  /** Call it after toggling `.is-open` on the card. Rows never overshoot; the content does, by one pixel.
      `done` closes a native <details> once its content has finished folding. */
  function accordion(body, open, done) {
    if (!body) return;
    if (still()) { cancel(body); if (done) safely(done); return; }
    const inner = body.firstElementChild, curve = spring(.82), ms = open ? 220 : 180;
    const start = clamp(running.has(body) ? body.getBoundingClientRect().height / Math.max(1, inner?.scrollHeight || 1) : open ? 0 : 1, 0, 1);
    play(body, track(ms, t => ({ gridTemplateRows: `${+clamp(start + ((open ? 1 : 0) - start) * curve.at(t), 0, 1).toFixed(4)}fr`, visibility: 'visible' })), { duration: ms, ...(done ? { fill: 'forwards' } : {}) }, done);
    if (open) arrive(inner, { y: -10, ms: 220, fade: 140 });
    else play(inner, track(ms, t => ({ opacity: 1 - clamp(t / .6, 0, 1) })), { duration: ms });
  }

  let following = 0;
  /** Takes an element to `top` on screen while the cards around it are still opening and closing.
      A finger on the page always wins. `scroller` is the sheet it lives in, if any. */
  function follow(element, top, scroller = null) {
    const view = element?.ownerDocument?.defaultView;
    if (!view) return;
    const here = () => element.getBoundingClientRect().top;
    const move = wanted => (scroller || view).scrollBy({ top: here() - wanted, behavior: 'instant' });
    const from = here(), start = view.performance.now(), curve = spring(.82), ms = 260;
    view.cancelAnimationFrame(following);
    if (still() || Math.abs(from - top) < 2) { move(top); return; }
    const stop = () => { view.cancelAnimationFrame(following); view.removeEventListener('touchstart', stop); };
    const step = now => {
      const t = clamp((now - start) / ms, 0, 1);
      if (element.isConnected) move(from + (top - from) * curve.at(t));
      if (t < 1 && element.isConnected) following = view.requestAnimationFrame(step); else stop();
    };
    view.addEventListener('touchstart', stop, { passive: true, once: true });
    following = view.requestAnimationFrame(step);
  }

  // ---- Bottom sheets -----------------------------------------------------------------
  /** How far up the keyboard has pushed it: keyboard() writes it in `translate`. */
  const lifted = dialog => -parseFloat((dialog.style.translate || '').split(' ')[1]) || 0;
  const isSheet = dialog => { const box = dialog.getBoundingClientRect(); return Math.abs(globalThis.innerHeight - box.bottom + shift(dialog).y - lifted(dialog)) < 60; };
  const settle = dialog => { dialog.style.translate = dialog.style.maxHeight = ''; dialog.removeAttribute('data-cramped'); };
  let refit = () => {};
  function scrim(dialog) {
    const doc = dialog.ownerDocument;
    let veil = doc.querySelector('.motion-scrim');
    if (!veil) { veil = doc.createElement('div'); veil.className = 'motion-scrim'; veil.setAttribute('aria-hidden', 'true'); doc.body.append(veil); }
    return veil;
  }
  const depthOf = dialog => shift(dialog).y;
  /** After showModal(). A sheet that was still falling comes back from where it is. */
  function sheetIn(dialog) {
    if (!dialog) return;
    safely(() => {
      const veil = scrim(dialog), falling = 'closing' in dialog.dataset, start = falling ? depthOf(dialog) - lifted(dialog) : null, dim = Number(getComputedStyle(veil).opacity);
      cancel(dialog); cancel(veil);
      delete dialog.dataset.closing;
      dialog.inert = false;
      dialog.style.transform = '';
      settle(dialog); refit(); // The last one may have closed with the keyboard open.
      veil.style.opacity = '1';
      if (reduced()) { play(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 100, easing: EASE }); play(veil, [{ opacity: dim }, { opacity: 1 }], { duration: 100, easing: EASE }); return; }
      if (still()) return;
      const height = dialog.getBoundingClientRect().height;
      if (isSheet(dialog)) {
        const from = start === null ? height + 12 : start + lifted(dialog), curve = spring(SPRINGS.sheet.zeta), ms = clamp(200 + from * .3, 240, SPRINGS.sheet.ms);
        play(dialog, track(ms, t => ({ transform: `translateY(${px(from * (1 - curve.at(t)))})` })), { duration: ms });
      } else arrive(dialog, { y: 28, scale: .97, ms: 240 });
      play(veil, [{ opacity: dim }, { opacity: 1 }], { duration: 220, easing: EASE });
    });
  }
  /** Closes the dialog now (focus and logic do not wait) and lets the same glass fall out of the screen. */
  function sheetOut(dialog, { speed = 0 } = {}) {
    if (!dialog) return;
    const drop = safely(() => still() || !dialog.open ? null : { from: depthOf(dialog), height: dialog.getBoundingClientRect().height, sheet: isSheet(dialog), lift: lifted(dialog), veil: scrim(dialog) });
    if (drop) dialog.dataset.closing = '';
    if (dialog.open) dialog.close();
    const veil = safely(() => dialog.ownerDocument.querySelector('.motion-scrim'));
    if (!drop) { cancel(dialog); if (veil) { cancel(veil); veil.style.opacity = '0'; } dialog.style.transform = ''; settle(dialog); return; }
    safely(() => {
      const dim = Number(getComputedStyle(veil).opacity), end = drop.sheet ? drop.height + drop.lift + 24 : drop.from + 40, left = Math.max(1, end - drop.from);
      const ms = Math.round(clamp(left / Math.max(speed, left / 190), 90, 190)), v0 = clamp(speed * ms / left, PUSH, 1.8);
      dialog.inert = true;
      dialog.style.transform = '';
      veil.style.opacity = '0';
      play(dialog, track(ms, t => ({ transform: `translateY(${px(drop.from + left * push(t, v0))})`, ...(drop.sheet ? {} : { opacity: 1 - t }) })), { duration: ms, fill: 'forwards' }, () => {
        delete dialog.dataset.closing;
        dialog.inert = false;
        settle(dialog);
      });
      play(veil, [{ opacity: dim }, { opacity: 0 }], { duration: ms + 30, easing: EASE });
    });
    if (!running.has(dialog)) { delete dialog.dataset.closing; dialog.inert = false; settle(dialog); }
  }
  /** Drag to dismiss from the grabber and the header. `dismiss` must end up calling sheetOut(dialog, { speed }). */
  function grab(dialog, dismiss) {
    if (!dialog || dialog.dataset.grab) return;
    dialog.dataset.grab = '';
    let drag = null;
    const down = event => {
      if (drag || !event.isPrimary || event.button > 0 || !event.target.closest?.('.sheet-grabber, .dialog-header') || !isSheet(dialog)) return;
      drag = { id: event.pointerId, y: event.clientY, base: depthOf(dialog), moved: false, trail: [[event.timeStamp, event.clientY]], height: dialog.getBoundingClientRect().height };
    };
    const move = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const raw = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(raw) < 6) return;
        drag.moved = true;
        drag.y += Math.sign(raw) * 6;
        safely(() => dialog.setPointerCapture(drag.id));
        const base = drag.base;
        cancel(dialog);
        cancel(scrim(dialog));
        dialog.style.transform = `translateY(${px(base)})`;
      }
      drag.trail.push([event.timeStamp, event.clientY]);
      while (drag.trail.length > 2 && event.timeStamp - drag.trail[0][0] > 80) drag.trail.shift();
      const pull = drag.base + event.clientY - drag.y;
      drag.at = pull < 0 ? -20 * (1 - Math.exp(pull / 60)) : pull; // upwards it resists and never leaves a gap
      dialog.style.transform = `translateY(${px(drag.at)})`;
      scrim(dialog).style.opacity = String(+(1 - clamp(drag.at / drag.height, 0, 1) * .8).toFixed(3));
    };
    const up = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const { moved, trail, at = 0, height } = drag;
      drag = null;
      if (!moved) return;
      const [t0, y0] = trail[0], [t1, y1] = trail.at(-1), speed = event.timeStamp - t1 > 60 || t1 === t0 ? 0 : (y1 - y0) / (t1 - t0);
      if (event.type === 'pointerup' && (speed > .4 || (at > height * .25 && speed > -.1))) { dismiss({ speed: Math.max(0, speed) }); return; }
      const veil = scrim(dialog), dim = Number(veil.style.opacity || 1), ms = 260;
      dialog.style.transform = '';
      veil.style.opacity = '1';
      const v0 = at ? clamp(-speed * ms / at, -3, 6) : 0, curve = spring(Math.max(.82, damping(v0)), v0);
      play(dialog, track(ms, t => ({ transform: `translateY(${px(at * (1 - curve.at(t)))})` })), { duration: ms });
      play(veil, [{ opacity: dim }, { opacity: 1 }], { duration: 160, easing: EASE });
    };
    dialog.addEventListener('pointerdown', down);
    dialog.addEventListener('pointermove', move);
    dialog.addEventListener('pointerup', up);
    dialog.addEventListener('pointercancel', up);
  }

  /** Keeps an open sheet above the on-screen keyboard. iOS does not resize the page for it: only visualViewport
      tells. `translate` is independent from the `transform` that opens, drags and closes the sheet. */
  function keyboard(view = globalThis, selector = 'dialog[open]') {
    const port = view.visualViewport;
    if (!port?.addEventListener) return;
    const fit = () => safely(() => {
      const hidden = Math.round(view.innerHeight - port.height - port.offsetTop);
      const lift = hidden > 80 && port.scale < 1.05 ? hidden : 0; // iOS 26 can leave 24 px behind; a pinch is not a keyboard
      for (const sheet of view.document.querySelectorAll(selector)) {
        sheet.style.translate = lift && isSheet(sheet) ? `0 ${-lift}px` : '';
        sheet.style.maxHeight = lift ? `calc(${Math.round(port.height - 22)}px - env(safe-area-inset-top, 0px))` : '';
        sheet.toggleAttribute('data-cramped', lift > 0 && port.height < 420); // the buttons stop floating over the field
      }
    });
    refit = fit;
    port.addEventListener('resize', fit);
    port.addEventListener('scroll', fit);
    view.document.addEventListener('focusin', fit);
  }

  // ---- Words -------------------------------------------------------------------------
  /** Word by word, 75 ms apart. The heading is split only while it moves: a hidden copy keeps the whole
      sentence for VoiceOver and the original nodes come back untouched at the end. */
  function words(heading, { x = 0, y = 12, wait = 0, limit = 8, step = 75 } = {}) {
    if (!heading || still() || !heading.ownerDocument) return;
    safely(() => {
      cancel(heading);
      const doc = heading.ownerDocument, original = [...heading.childNodes], text = heading.textContent.replace(/\s+/g, ' ').trim();
      if (!text || typeof heading.animate !== 'function') return;
      const shown = doc.createElement('span'), spoken = doc.createElement('span'), pieces = [];
      const split = (source, target) => {
        for (const node of source.childNodes) {
          if (node.nodeType !== 3) { const copy = node.cloneNode(false); target.append(copy); if (node.nodeType === 1 && !node.matches('svg')) split(node, copy); else if (node.nodeType === 1) copy.append(...[...node.childNodes].map(child => child.cloneNode(true))); continue; }
          for (const part of node.data.split(/(\s+)/)) {
            if (!part.trim()) { target.append(part); continue; }
            const word = doc.createElement('span');
            word.className = 'word';
            word.textContent = part;
            target.append(word);
            pieces.push(word);
          }
        }
      };
      split(heading, shown);
      if (pieces.length < 2) return;
      shown.setAttribute('aria-hidden', 'true');
      spoken.className = 'sr-only';
      spoken.textContent = text;
      heading.replaceChildren(spoken, shown);
      const curve = spring(SPRINGS.snap.zeta), ms = SPRINGS.pop.ms, last = Math.min(pieces.length, limit) - 1;
      pieces.forEach((word, i) => play(word, track(ms, t => {
        const rest = 1 - curve.at(t);
        return { transform: place(x * rest, y * rest), opacity: clamp(t / .45, 0, 1) };
      }), { duration: ms, delay: wait + Math.min(i, last) * step, fill: 'backwards' }));
      // The heading itself only keeps time, so any cancel or failure restores the sentence.
      play(heading, [{ outlineOffset: '0px' }, { outlineOffset: '0px' }], { duration: wait + last * step + ms }, () => { if (shown.parentNode === heading) heading.replaceChildren(...original); });
    });
  }

  return { page, content, record, setCompleted, leave, depart, arrive, rise, sink, follow, still, pill, gold, dockBefore, dock, morph, pop, spark, celebrate, flare, roll, beat, accordion, sheetIn, sheetOut, grab, keyboard, words, cancelAll };
}
