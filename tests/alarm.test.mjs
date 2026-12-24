import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlarm, describe, renderChime, renderTrack, CHIME_SECONDS, GRACE_MS } from '../alarm.js';

const T0 = Date.UTC(2026, 0, 5, 18, 0, 0);
const IOS_18 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IOS_17 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

// A phone small enough to read: one clock moves the timers, the audio engine and the track together.
function createPhone({
  userAgent = IOS_18, saved = null, gesture = true, audioSession = true, wakeLock = true, engine = true,
  trackPlays = true, frozenEngine = false,
} = {}) {
  let time = T0;
  let nextId = 1;
  const queue = new Map();
  const setTimeout = (fn, ms = 0) => { queue.set(nextId, { at: time + Math.max(0, ms), fn }); return nextId++; };
  const clearTimeout = id => queue.delete(id);
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const phone = {
    gesture, trackPlays, frozenEngine, chimes: [], sessions: [], screens: [], contexts: [], tracks: [], stored: new Map(), handlers: {},
    now: () => time,
    timers: () => queue.size,
    async pass(ms) {
      const until = time + ms;
      await settle();
      for (;;) {
        const [id, next] = [...queue].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0] ?? [];
        const trackEnd = Math.min(...phone.tracks.map(item => item.endsAt()));
        const at = Math.min(next?.at ?? Infinity, trackEnd);
        if (at > until) break;
        time = Math.max(time, at);
        if (trackEnd <= (next?.at ?? Infinity)) phone.tracks.forEach(item => item.finishIfDone());
        else { queue.delete(id); next.fn(); }
        await settle();
      }
      time = until;
      await settle();
    },
    jump(ms) { time += ms; }, // The clock moves, the timers have not run yet.
    // JavaScript stops while the app is away, and every overdue timer runs at once on the way back.
    async sleep(ms) { phone.hide(); await settle(); time += ms; },
    hide() {
      document.visibilityState = 'hidden';
      phone.contexts.forEach(context => context.interrupt());
      phone.screens.filter(lock => !lock.released).forEach(lock => lock.release());
      document.dispatchEvent(new Event('visibilitychange'));
    },
    show() { document.visibilityState = 'visible'; document.dispatchEvent(new Event('visibilitychange')); },
    async tap() { phone.gesture = true; document.dispatchEvent(new Event('click')); phone.gesture = false; await settle(); },
  };

  class Context extends EventTarget {
    state = 'suspended'; sampleRate = 48000; destination = {}; opened = false; stuck = false; base = 0; since = 0;
    constructor() { super(); phone.contexts.push(this); }
    get currentTime() { return this.state === 'running' && !this.stuck && !phone.frozenEngine ? this.base + (time - this.since) / 1000 : this.base; }
    set(state) { this.base = this.currentTime; this.since = time; this.state = state; this.dispatchEvent(new Event('statechange')); }
    interrupt() { if (this.state === 'running') this.set('interrupted'); }
    resume() {
      if (!this.opened && !phone.gesture) return new Promise(() => {}); // What iOS really does: silence, not a rejection.
      if (document.visibilityState === 'hidden') return new Promise(() => {});
      this.opened = true;
      if (this.state !== 'running') this.set('running');
      return Promise.resolve();
    }
    suspend() { if (this.state === 'running') this.set('suspended'); this.stuck = false; return Promise.resolve(); }
    close() { this.set('closed'); return Promise.resolve(); }
    createBuffer(channels, length, rate) { const data = new Float32Array(length); return { length, duration: length / rate, getChannelData: () => data }; }
    createBufferSource() {
      return { buffer: null, connect() {}, start: function () { if (this.buffer.length > 1) phone.chimes.push({ at: time, session: navigator.audioSession?.type, buffer: this.buffer }); } };
    }
  }

  class Audio extends EventTarget {
    attributes = {}; paused = true; ended = false; base = 0; since = 0; duration = NaN; seeks = [];
    constructor() { super(); phone.tracks.push(this); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    setAttribute(name, value) { this.attributes[name] = value; this.base = 0; this.ended = false; this.duration = phone.blobs.get(value).seconds; }
    removeAttribute(name) { delete this.attributes[name]; this.paused = true; }
    load() {}
    get currentTime() { return this.paused || this.ended ? this.base : this.base + (time - this.since) / 1000; }
    set currentTime(value) { this.base = value; this.since = time; this.seeks.push(value); }
    play() {
      if (!phone.trackPlays || !(phone.gesture || this.opened)) return Promise.reject(new DOMException('no tap', 'NotAllowedError'));
      this.opened = true; this.base = this.currentTime; this.since = time; this.paused = false; this.ended = false;
      this.startedIn = navigator.audioSession?.type;
      queueMicrotask(() => this.dispatchEvent(new Event('playing')));
      return Promise.resolve();
    }
    pause() { this.base = this.currentTime; this.paused = true; }
    endsAt() { return this.paused || this.ended ? Infinity : this.since + (this.duration - this.base) * 1000; }
    finishIfDone() {
      if (this.endsAt() > time) return;
      this.base = this.duration; this.ended = true; this.paused = true;
      this.dispatchEvent(new Event('ended'));
    }
  }

  const session = { value: 'auto', get type() { return this.value; }, set type(value) { this.value = value; phone.sessions.push(value); } };
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const navigator = {
    userAgent, standalone: true,
    ...(audioSession && { audioSession: session }),
    ...(wakeLock && { wakeLock: { async request() {
      if (document.visibilityState === 'hidden') throw new DOMException('hidden', 'InvalidStateError');
      const lock = Object.assign(new EventTarget(), {
        released: false,
        release: async () => { if (!lock.released) { lock.released = true; lock.dispatchEvent(new Event('release')); } },
      });
      phone.screens.push(lock);
      return lock;
    } } }),
    mediaSession: {
      metadata: null, playbackState: 'none',
      setActionHandler: (action, handler) => { phone.handlers[action] = handler; },
      setPositionState: position => { phone.position = position; },
    },
  };
  phone.blobs = new Map();
  phone.window = Object.assign(new EventTarget(), {
    document, navigator, setTimeout, clearTimeout, matchMedia: () => ({ matches: true }),
    ...(engine && { AudioContext: Context }), Audio,
    MediaMetadata: class { constructor(data) { Object.assign(this, data); } },
    Blob: class { constructor([buffer]) { this.buffer = buffer; } },
    URL: {
      createObjectURL(blob) { const url = `blob:${phone.blobs.size + 1}`; phone.blobs.set(url, { seconds: (blob.buffer.byteLength - 44) / 16000, live: true }); return url; },
      revokeObjectURL(url) { phone.blobs.get(url).live = false; },
    },
  });
  phone.storage = {
    getItem: key => phone.stored.get(key) ?? null,
    setItem: (key, value) => phone.stored.set(key, value),
  };
  if (saved) phone.stored.set('repite-alarm', typeof saved === 'string' ? saved : JSON.stringify(saved));
  phone.screenIsHeld = () => phone.screens.some(lock => !lock.released);
  phone.alarm = createAlarm({ window: phone.window, storage: phone.storage, now: phone.now });
  return phone;
}

const seconds = value => value * 1000;

// ---- Foreground chime ----

test('chimes once, at the end, over the music', async () => {
  const phone = createPhone();
  phone.alarm.arm(new Date(T0 + seconds(90)).toISOString(), 'Press banca');
  await phone.pass(seconds(89.9));
  assert.equal(phone.chimes.length, 0);
  await phone.pass(seconds(1));
  assert.equal(phone.chimes.length, 1);
  assert.ok(phone.chimes[0].at - T0 - seconds(90) < 300, 'within 0.3 s of the end');
  assert.equal(phone.chimes[0].session, 'ambient');
  assert.ok(!phone.sessions.includes('playback'), 'never takes the audio from the music app');
  assert.deepEqual(phone.alarm.status().last, { endsAt: T0 + seconds(90), title: 'Press banca', outcome: 'played', lateMs: phone.chimes[0].at - T0 - seconds(90) });
  await phone.pass(seconds(600));
  assert.equal(phone.chimes.length, 1);
  assert.equal(phone.timers(), 0, 'leaves nothing running');
  assert.equal(phone.contexts[0].state, 'suspended');
  assert.equal(phone.window.navigator.audioSession.type, 'auto');
});

test('accepts milliseconds and Date too, and an empty end means no rest', async () => {
  for (const end of [T0 + 5000, new Date(T0 + 5000)]) {
    const phone = createPhone();
    phone.alarm.arm(end, 'Remo');
    await phone.pass(6000);
    assert.equal(phone.chimes.length, 1);
  }
  const phone = createPhone();
  phone.alarm.arm(T0 + 5000, 'Remo');
  phone.alarm.arm(null);
  await phone.pass(9000);
  assert.equal(phone.chimes.length, 0);
  assert.equal(phone.alarm.status().armed, null);
});

test('+30 s moves the chime, by extend() or by arming the new end', async () => {
  const phone = createPhone();
  phone.alarm.arm(T0 + seconds(60), 'Sentadilla');
  await phone.pass(seconds(20));
  assert.equal(phone.alarm.extend(), T0 + seconds(90));
  phone.alarm.arm(T0 + seconds(120), 'Sentadilla');
  await phone.pass(seconds(99));
  assert.equal(phone.chimes.length, 0);
  await phone.pass(seconds(2));
  assert.equal(phone.chimes.length, 1);
  assert.equal(phone.alarm.extend(), null, 'nothing to extend after the end');
});

test('a skipped rest stays silent and lets the screen go', async () => {
  const phone = createPhone();
  phone.alarm.arm(T0 + seconds(60), 'Dominadas');
  await phone.pass(seconds(10));
  assert.ok(phone.screenIsHeld());
  phone.alarm.cancel();
  assert.ok(!phone.screenIsHeld());
  await phone.pass(seconds(120));
  assert.equal(phone.chimes.length, 0);
  assert.equal(phone.alarm.status().last, null);
});

test('the app countdown may reach zero first without swallowing the chime', async () => {
  const phone = createPhone();
  phone.alarm.arm(T0 + seconds(60), 'Curl');
  await phone.pass(seconds(60) - 1);
  phone.jump(3);
  phone.alarm.cancel(); // tick() found the end before the alarm did.
  await phone.pass(seconds(5));
  assert.equal(phone.chimes.length, 1);
  phone.alarm.cancel();
  await phone.pass(seconds(5));
  assert.equal(phone.chimes.length, 1);
});

test('a new rest replaces the previous one', async () => {
  const phone = createPhone();
  phone.alarm.arm(T0 + seconds(60), 'Curl');
  await phone.pass(seconds(30));
  phone.alarm.arm(T0 + seconds(120), 'Curl');
  await phone.pass(seconds(200));
  assert.equal(phone.chimes.length, 1);
  assert.equal(phone.alarm.status().last.endsAt, T0 + seconds(120));
});

// ---- Leaving and coming back ----

test('coming back late stays silent, coming back within the grace window still chimes', async () => {
  for (const [away, expected, outcome] of [[seconds(240), 0, 'missed'], [seconds(60) + GRACE_MS + 1, 0, 'missed'], [seconds(60) + 2000, 1, 'played']]) {
    const phone = createPhone();
    phone.alarm.arm(T0 + seconds(60), 'Press');
    await phone.pass(1);
    await phone.sleep(away - 1);
    phone.show();
    await phone.pass(seconds(30));
    assert.equal(phone.chimes.length, expected, `away ${away} ms`);
    assert.equal(phone.alarm.status().last.outcome, outcome);
  }
});

test('coming back before the end takes the audio and the screen back', async () => {
  const phone = createPhone();
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(5));
  await phone.sleep(seconds(20));
  assert.equal(phone.contexts[0].state, 'interrupted');
  assert.ok(!phone.screenIsHeld());
  phone.gesture = false; // Coming back is not a tap.
  phone.show();
  await phone.pass(seconds(1));
  assert.equal(phone.contexts[0].state, 'running');
  assert.ok(phone.screenIsHeld());
  await phone.pass(seconds(40));
  assert.equal(phone.chimes.length, 1);
});

test('after a reload it asks for a tap instead of pretending, and one tap is enough', async () => {
  const phone = createPhone({ gesture: false });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(2));
  assert.equal(phone.alarm.status().sound, 'needs-tap');
  await phone.tap();
  assert.equal(phone.alarm.status().sound, 'ready');
  await phone.pass(seconds(60));
  assert.equal(phone.chimes.length, 1);

  for (const mode of ['mix', 'locked']) {
    const untouched = createPhone({ gesture: false, saved: { mode } });
    untouched.alarm.arm(T0 + seconds(60), 'Press');
    await untouched.pass(seconds(90));
    assert.equal(untouched.chimes.length, 0);
    assert.equal(untouched.alarm.status().last.outcome, 'blocked');
    assert.equal(untouched.timers(), 0);
  }
});

test('an engine that says "running" with a frozen clock is not reported as played', async () => {
  const phone = createPhone({ frozenEngine: true });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(90));
  assert.equal(phone.chimes.length, 0);
  assert.notEqual(phone.alarm.status().last.outcome, 'played');

  const stuck = createPhone();
  stuck.alarm.arm(T0 + seconds(60), 'Press');
  await stuck.pass(seconds(10));
  stuck.contexts[0].stuck = true; // Only suspend plus resume wakes it up: the warm-up has to do it.
  stuck.gesture = false;
  await stuck.pass(seconds(49.5));
  assert.equal(stuck.contexts[0].stuck, false);
  await stuck.pass(seconds(1));
  assert.equal(stuck.chimes.length, 1);
});

// ---- Track for the locked phone ----

const LOCKED = { enabled: true, mode: 'locked', keepAwake: true };

test('the locked mode plays one track that ends with the chime', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(90), 'Press banca');
  await phone.pass(100);
  const [track] = phone.tracks;
  assert.equal(track.startedIn, 'playback');
  assert.equal(track.duration, 300 + CHIME_SECONDS);
  assert.ok(Math.abs(track.endsAt() - T0 - seconds(90 + CHIME_SECONDS)) < 5, 'the chime starts at the end of the rest');
  assert.equal(phone.contexts[0].state, 'suspended', 'Web Audio must not hold the session');
  assert.ok(!phone.screenIsHeld(), 'no reason to keep the screen on');
  assert.deepEqual({ ...phone.window.navigator.mediaSession.metadata }, { title: 'Descanso', artist: 'Press banca', album: 'Repite' });
  assert.equal(phone.position.duration, 90);
  await phone.pass(seconds(100));
  assert.equal(phone.chimes.length, 0, 'no second chime from Web Audio');
  assert.equal(phone.alarm.status().last.outcome, 'played');
  assert.equal(track.getAttribute('src'), null, 'the lock screen goes back to the music app');
  assert.equal(phone.window.navigator.audioSession.type, 'auto');
  assert.equal(phone.window.navigator.mediaSession.playbackState, 'none');
  assert.equal(phone.handlers.pause, null);
  assert.equal(phone.timers(), 0);
});

test('+30 s rewinds the same track, and only a long rest needs a new one', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(90), 'Press');
  await phone.pass(seconds(5));
  phone.alarm.extend();
  await phone.pass(100);
  const [track] = phone.tracks;
  assert.ok(Math.abs(track.endsAt() - T0 - seconds(120 + CHIME_SECONDS)) < 20);
  assert.equal(phone.blobs.size, 1);
  phone.alarm.arm(T0 + seconds(5 + 400), 'Press');
  await phone.pass(100);
  assert.equal(phone.blobs.size, 2);
  assert.equal(phone.blobs.get('blob:1').live, false, 'the old track is freed');
  assert.ok(Math.abs(track.endsAt() - T0 - seconds(405 + CHIME_SECONDS)) < 200);
  await phone.pass(seconds(420));
  assert.equal(phone.alarm.status().last.outcome, 'played');
  assert.equal(phone.tracks.length, 1);
});

test('arming twice in one tap still counts as unlocked', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  phone.alarm.extend();
  phone.gesture = false;
  await phone.pass(seconds(100));
  assert.equal(phone.alarm.status().last.outcome, 'played');
  assert.equal(phone.alarm.status().sound, 'ready');
});

test('cancel() at zero does not cut the chime inside the track', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(60) - 1);
  phone.jump(3);
  phone.alarm.cancel();
  assert.equal(phone.tracks[0].paused, false);
  await phone.pass(seconds(1.5));
  assert.equal(phone.tracks[0].paused, false);
  await phone.pass(seconds(5));
  assert.equal(phone.tracks[0].getAttribute('src'), null);
});

test('skip stops the track at once', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(20));
  phone.alarm.cancel();
  assert.equal(phone.tracks[0].paused, true);
  assert.equal(phone.window.navigator.audioSession.type, 'auto');
});

test('a track that cannot start falls back to the in-app chime, in a session that mixes', async () => {
  const phone = createPhone({ saved: LOCKED, trackPlays: false });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(1));
  assert.equal(phone.window.navigator.audioSession.type, 'ambient');
  assert.ok(phone.screenIsHeld());
  await phone.pass(seconds(70));
  assert.equal(phone.chimes.length, 1);
  assert.equal(phone.chimes[0].session, 'ambient');
});

test('a track paused from the lock screen is not started again over the music', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(10));
  phone.handlers.pause();
  phone.hide();
  await phone.pass(seconds(5));
  phone.show();
  await phone.pass(seconds(1));
  assert.equal(phone.tracks[0].paused, true);
  assert.equal(phone.window.navigator.audioSession.type, 'ambient');
  await phone.pass(seconds(60));
  assert.equal(phone.chimes.length, 1);
});

test('the lock-screen play button and the scrubber follow the clock', async () => {
  const phone = createPhone({ saved: LOCKED });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(10));
  const [track] = phone.tracks;
  phone.handlers.pause();
  await phone.pass(seconds(20));
  phone.handlers.play();
  await phone.pass(100);
  assert.ok(Math.abs(track.endsAt() - T0 - seconds(60 + CHIME_SECONDS)) < 20);
  track.currentTime = 10;
  await phone.pass(seconds(1));
  phone.handlers.seekto({ action: 'seekto', seekTime: 10 });
  assert.ok(Math.abs(track.endsAt() - T0 - seconds(60 + CHIME_SECONDS)) < 20);
});

// ---- Preferences, preview and honesty ----

test('switched off it touches no audio, no screen and no session', async () => {
  const phone = createPhone({ saved: { enabled: false } });
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(90));
  phone.alarm.cancel();
  assert.deepEqual([phone.contexts.length, phone.tracks.length, phone.screens.length, phone.sessions.length, phone.timers()], [0, 0, 0, 0, 0]);
  assert.equal(phone.alarm.status().armed, null);
});

test('preferences are saved, and take effect in the middle of a rest', async () => {
  const phone = createPhone();
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(10));
  phone.alarm.setEnabled(false);
  assert.ok(!phone.screenIsHeld());
  phone.alarm.setEnabled(true);
  await phone.pass(100);
  assert.ok(phone.screenIsHeld());
  phone.alarm.setKeepAwake(false);
  await phone.pass(100);
  assert.ok(!phone.screenIsHeld());
  phone.alarm.setMode('locked');
  await phone.pass(100);
  assert.equal(phone.tracks[0].paused, false);
  phone.alarm.setMode('nonsense');
  assert.deepEqual(JSON.parse(phone.stored.get('repite-alarm')), { enabled: true, mode: 'locked', keepAwake: false });
  const { enabled, mode, keepAwake } = createAlarm({ window: phone.window, storage: phone.storage, now: phone.now }).status();
  assert.deepEqual({ enabled, mode, keepAwake }, { enabled: true, mode: 'locked', keepAwake: false });
});

test('broken storage or broken data means defaults, never an error', () => {
  for (const saved of ['{oops', '{"mode":"loud","enabled":1}', 'null']) {
    const { enabled, mode, keepAwake } = createPhone({ saved }).alarm.status();
    assert.deepEqual({ enabled, mode, keepAwake }, { enabled: true, mode: 'mix', keepAwake: true });
  }
  const phone = createPhone();
  const alarm = createAlarm({ window: phone.window, now: phone.now, storage: { getItem() { throw new Error('private'); }, setItem() { throw new Error('full'); } } });
  assert.doesNotThrow(() => alarm.setMode('locked'));
});

test('the preview chimes over the music and says whether the engine ran', async () => {
  const phone = createPhone();
  const ran = phone.alarm.test();
  await phone.pass(seconds(1));
  assert.equal(await ran, true);
  assert.equal(phone.chimes[0].session, 'ambient');
  await phone.pass(seconds(5));
  assert.equal(phone.contexts[0].state, 'suspended');

  const silent = createPhone({ engine: false });
  const result = silent.alarm.test();
  await silent.pass(seconds(2));
  assert.equal(await result, false);
});

test('a phone without any of these APIs, or with all of them failing, never throws', async () => {
  const bare = createPhone({ engine: false, audioSession: false, wakeLock: false });
  delete bare.window.Audio;
  delete bare.window.navigator.mediaSession;
  for (const mode of ['mix', 'locked']) {
    bare.alarm.setMode(mode);
    bare.alarm.arm(T0 + seconds(10), 'Press');
    bare.alarm.extend();
  }
  await bare.pass(seconds(60));
  assert.equal(bare.alarm.status().sound, 'unavailable');

  const hostile = createPhone();
  const fail = () => { throw new Error('broken'); };
  hostile.window.AudioContext = fail;
  hostile.window.Audio = fail;
  hostile.window.navigator.wakeLock.request = fail;
  Object.defineProperty(hostile.window.navigator.audioSession, 'type', { get: fail, set: fail });
  hostile.alarm.subscribe(fail);
  for (const mode of ['mix', 'locked']) { hostile.alarm.setMode(mode); hostile.alarm.arm(hostile.now() + 5000, mode); await hostile.pass(seconds(20)); }
  hostile.alarm.destroy();
});

test('status() and the settings copy promise only what the phone does', () => {
  const mix = createPhone().alarm.status();
  assert.deepEqual(mix.can, { soundInApp: true, soundLocked: false, pausesMusic: false, keepScreenOn: true, silentModeMutes: true, notify: false });
  const locked = createPhone({ saved: LOCKED }).alarm.status();
  assert.deepEqual([locked.can.soundLocked, locked.can.pausesMusic, locked.can.silentModeMutes], [true, true, false]);
  const old = createPhone({ userAgent: IOS_17 }).alarm.status();
  assert.equal(old.can.keepScreenOn, false, 'before iOS 18.4 the lock is granted and does nothing');

  const copy = describe(mix);
  assert.match(copy.sound, /pantalla encendida/);
  assert.match(copy.sound, /modo silencio/);
  assert.match(copy.locked, /se pausa Spotify o Apple Music/);
  assert.match(describe(old).awake, /iOS 18\.4/);
  assert.match(describe(createPhone({ engine: false }).alarm.status()).sound, /no puede/);
});

test('destroy() leaves nothing behind', async () => {
  const phone = createPhone({ saved: LOCKED });
  let calls = 0;
  phone.alarm.subscribe(() => calls++);
  phone.alarm.arm(T0 + seconds(60), 'Press');
  await phone.pass(seconds(5));
  phone.alarm.destroy();
  const before = calls;
  await phone.pass(seconds(90));
  phone.show();
  phone.alarm.arm(phone.now() + 5000, 'Otra');
  await phone.pass(seconds(9));
  assert.equal(calls, before);
  assert.equal(phone.blobs.get('blob:1').live, false);
  assert.equal(phone.timers(), 0);
});

// ---- The sound itself ----

test('the chime is short, loud enough, does not clip and does not click', () => {
  for (const rate of [8000, 44100, 48000]) {
    const samples = renderChime(rate);
    assert.equal(samples.length, Math.round(CHIME_SECONDS * rate));
    assert.ok(CHIME_SECONDS < 2);
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    assert.ok(peak > .84 && peak < .86, `peak ${peak}`);
    assert.equal(samples[0], 0);
    assert.equal(Math.abs(samples.at(-1)), 0);
    const loudest = Math.max(...Array.from({ length: 18 }, (_, i) => rms(samples.subarray(i * rate / 10, (i + 1) * rate / 10))));
    assert.ok(20 * Math.log10(loudest) > -14, 'the loudest tenth of a second stands out over music');
  }
});

test('the track is a valid WAV: silence for the lead, then the same chime', () => {
  const buffer = renderTrack(3);
  const view = new DataView(buffer);
  const text = (at, length) => String.fromCharCode(...new Uint8Array(buffer, at, length));
  assert.deepEqual([text(0, 4), text(8, 8), text(36, 4)], ['RIFF', 'WAVEfmt ', 'data']);
  assert.equal(view.getUint32(4, true), buffer.byteLength - 8);
  assert.deepEqual([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true)], [1, 1, 8000, 16000, 2, 16]);
  assert.equal(view.getUint32(40, true), buffer.byteLength - 44);
  const samples = new Int16Array(buffer.slice(44));
  assert.ok(samples.subarray(0, 24000).every(value => value === 0));
  const chime = renderChime(8000);
  assert.ok(samples.subarray(24000).every((value, i) => Math.abs(value / 32767 - chime[i]) < 1e-4));
  assert.ok(renderTrack(300).byteLength < 5e6);
});

function rms(samples) { return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length); }
