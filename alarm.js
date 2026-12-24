// End-of-rest alarm: a synthesised chime, no audio files, no dependencies.
//
// What an iPhone allows (sources in specs/audio.md):
//   mode 'mix'     Web Audio in an "ambient" session. Plays over Spotify or Apple Music without touching
//                  them, but only while the app is open with the screen on. `keepAwake` holds the screen.
//   mode 'locked'  One silent track with the chime at its end. Plays with the phone locked, but iOS pauses
//                  the music of every other app for the whole rest. Never turn it on without saying so.
// No mode plays over another app's music with the phone locked, and none sends a notification:
// both need a server. An audio failure is reported in status(), it never throws into the training flow.

export const GRACE_MS = 5000; // A chime means "now". After this it would be a lie, so it stays silent.
export const CHIME_SECONDS = 1.9;
const WARM_UP_MS = 2000; // Finds a stuck audio engine before the end, while there is time to repair it.
const LINGER_MS = 3000; // Lets the chime ring out before the screen and the audio are released.
const TRACK_RATE = 8000;
const TRACK_LEAD_S = 300; // One track serves every rest up to 5 minutes: only the start point changes.
const TRACK_SPARE_S = 60; // Longer rests get their own track, with room for two "+30 s".
const TAPS = ['click', 'touchend', 'keydown'];
const DEFAULTS = { enabled: true, mode: 'mix', keepAwake: true };

// Two rising phrases (E5, B5, E6). Said twice because one hit can hide behind a drum in the music.
const NOTES = [
  [0, 659.26, .8], [.12, 987.77, .85], [.24, 1318.51, 1],
  [.72, 659.26, .8], [.84, 987.77, .85], [.96, 1318.51, 1],
];
const PARTIALS = [[1, 1, 5], [2, .3, 9], [3, .1, 16]]; // Ratio, level, decay per second: soft mallet, no hiss.

export function renderChime(rate = 44100) {
  const samples = new Float32Array(Math.round(CHIME_SECONDS * rate));
  for (const [at, frequency, level] of NOTES) {
    const start = Math.round(at * rate);
    for (const [ratio, amount, decay] of PARTIALS) {
      const step = 2 * Math.PI * frequency * ratio / rate;
      if (step > Math.PI * .95) continue;
      const end = Math.min(samples.length, start + Math.round(rate * 9 / decay)); // Below -78 dB from here on.
      for (let i = start; i < end; i++) {
        const time = (i - start) / rate;
        samples[i] += level * amount * (1 - Math.exp(-time / .004)) * Math.exp(-decay * time) * Math.sin(step * (i - start));
      }
    }
  }
  const fade = Math.round(.25 * rate);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const left = samples.length - 1 - i;
    if (left < fade) samples[i] *= left / fade;
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  for (let i = 0; i < samples.length; i++) samples[i] *= .85 / peak;
  return samples;
}

// 16-bit mono WAV: `lead` seconds of silence, then the chime. 8 kHz keeps 5 minutes under 5 MB.
export function renderTrack(lead, rate = TRACK_RATE) {
  const chime = renderChime(rate);
  const offset = Math.round(lead * rate);
  const size = (offset + chime.length) * 2;
  const view = new DataView(new ArrayBuffer(44 + size));
  const text = (at, value) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, size, true);
  chime.forEach((sample, i) => view.setInt16(44 + (offset + i) * 2, Math.round(sample * 32767), true));
  return view.buffer;
}

export function createAlarm({
  window: win = globalThis.window,
  storage = safely(() => win.localStorage),
  storageKey = 'repite-alarm',
  appName = 'Repite',
  now = () => Date.now(),
  setTimeout: later = (fn, ms) => win.setTimeout(fn, ms),
  clearTimeout: forget = id => win.clearTimeout(id),
} = {}) {
  const doc = win.document;
  const nav = win.navigator;
  const device = readDevice(win);
  const prefs = { ...DEFAULTS, ...readPrefs() };
  const listeners = new Set();
  const timers = {};
  let armed = null; // { endsAt, title, since, trying }
  let last = null; // { endsAt, title, outcome: 'played' | 'missed' (app away) | 'blocked' (no tap yet), lateMs }
  let context = null;
  let repair = null;
  let unlocked = false;
  let chime = null;
  let audio = null;
  let track = null; // { url, lead, state: 'starting' | 'playing' | 'failed' | 'stopped' }
  let screen = null; // WakeLockSentinel
  let screenRefused = false;
  let askingScreen = false;
  let waitingTap = false;
  let destroyed = false;

  doc.addEventListener('visibilitychange', onVisible);
  win.addEventListener('pageshow', onVisible);

  // ---- Public API ----

  // endsAt: milliseconds, Date or ISO string. Call it inside the tap that starts the rest. Calling it again
  // re-times the same rest. After a reload there is no tap: the sound gets ready on the next one.
  function arm(endsAt, title = '') {
    const end = endsAt instanceof Date ? endsAt.getTime() : typeof endsAt === 'string' ? Date.parse(endsAt) : endsAt;
    if (destroyed) return;
    if (!Number.isFinite(end)) { cancel(); return; }
    if (armed?.endsAt === end && armed.title === title) return;
    const since = armed && now() < armed.endsAt ? armed.since : now();
    armed = { endsAt: end, title, since, trying: false };
    stop('release');
    if (prefs.enabled) start();
    changed();
  }

  function extend(ms = 30000) {
    if (!armed) return null;
    arm(armed.endsAt + ms, armed.title);
    return armed.endsAt;
  }

  // For skip, save and discard. Also safe when the app's own countdown reaches zero first: a rest that has
  // ended is not a cancelled rest, so the chime that is due (or already sounding) is left alone.
  function cancel() {
    if (!armed) return;
    if (prefs.enabled && now() >= armed.endsAt) { due(); return; }
    armed = null;
    release();
    changed();
  }

  // Plays the chime now, over any music. Call it inside a tap. Resolves to true if the audio engine ran:
  // no page can know the volume or the silent switch, so ask the person whether they heard it.
  async function test() {
    unlock();
    const ran = await playChime();
    if (!armed) timer('release', release, LINGER_MS);
    changed();
    return ran;
  }

  // Call it inside a tap. arm() and test() already do.
  function unlock() {
    if (!trackIsActive()) setSession('ambient');
    return openAudio();
  }

  function openAudio() {
    const ctx = openContext();
    if (!ctx) return Promise.resolve(false);
    safely(() => { // One silent sample started inside the tap opens the audio on older iOS versions.
      const source = ctx.createBufferSource();
      source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      source.connect(ctx.destination);
      source.start();
    });
    return within(() => ctx.resume(), 600).then(() => {
      if (ctx.state === 'running') unlocked = true; // Suspended may just mean that the track took over.
      if (unlocked && trackIsActive()) quiet();
      if (unlocked) stopWaitingTap();
      else if (armed && prefs.enabled && !trackIsActive()) waitTap();
      changed();
      return unlocked;
    });
  }

  function setEnabled(enabled) { setPref('enabled', Boolean(enabled)); }
  function setMode(mode) { if (mode === 'mix' || mode === 'locked') setPref('mode', mode); }
  function setKeepAwake(keepAwake) { setPref('keepAwake', Boolean(keepAwake)); }

  // Only facts. `can` answers what this phone does in the current mode; describe() turns it into copy.
  function status() {
    const engine = Boolean(win.AudioContext || win.webkitAudioContext);
    const locked = prefs.mode === 'locked' && typeof win.Audio === 'function';
    return {
      ...prefs,
      armed: armed && { endsAt: armed.endsAt, title: armed.title },
      sound: !engine ? 'unavailable' : unlocked || track?.state === 'playing' ? 'ready' : 'needs-tap',
      screen: screen ? 'held' : screenRefused ? 'refused' : 'free',
      last: last && { ...last },
      device,
      can: {
        soundInApp: engine,
        soundLocked: locked,
        pausesMusic: locked,
        keepScreenOn: Boolean(nav.wakeLock) && !device.wakeLockBroken,
        silentModeMutes: device.ios && !locked,
        notify: false,
      },
    };
  }

  function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }

  function destroy() {
    destroyed = true;
    armed = null;
    release();
    listeners.clear();
    doc.removeEventListener('visibilitychange', onVisible);
    win.removeEventListener('pageshow', onVisible);
    if (track) safely(() => win.URL.revokeObjectURL(track.url));
    safely(() => context?.close()?.catch(() => {}));
  }

  // ---- A rest, from start to chime ----

  function start() {
    const left = armed.endsAt - now();
    timer('due', due, Math.max(0, left));
    if (left > WARM_UP_MS && prefs.mode === 'mix') timer('warm', () => engine(), left - WARM_UP_MS);
    if (prefs.mode === 'locked' && left > 0) playTrack();
    else unlock();
    holdScreen();
  }

  async function due() {
    const rest = armed;
    if (!rest || rest.trying || !prefs.enabled) return;
    const lateMs = now() - rest.endsAt;
    if (lateMs < 0) { timer('due', due, -lateMs); return; }
    if (lateMs > GRACE_MS) { finish(unlocked || trackIsActive() ? 'missed' : 'blocked', lateMs); return; }
    if (trackIsOnTime()) { finish('played', lateMs); return; }
    rest.trying = true;
    const ran = await playChime();
    rest.trying = false;
    if (armed !== rest) return;
    if (ran) finish('played', now() - rest.endsAt);
    else timer('due', due, 250); // Hidden or interrupted: keep trying until the grace window closes.
  }

  function finish(outcome, lateMs) {
    last = { endsAt: armed.endsAt, title: armed.title, outcome, lateMs };
    armed = null;
    stop('due'); stop('warm');
    timer('release', release, LINGER_MS);
    changed();
  }

  function release() {
    stop('due'); stop('warm'); stop('release');
    stopWaitingTap();
    stopTrack();
    releaseScreen();
    quiet();
    setSession('auto');
  }

  // iOS drops the wake lock and freezes the audio whenever the app leaves the screen: take both back.
  function onVisible() {
    if (doc.visibilityState === 'hidden' || !armed || !prefs.enabled) return;
    // A paused track was stopped by a call, the headphones or the person. Starting it again could cut the
    // music they put on instead, so from here on the in-app chime is in charge.
    if (trackIsActive() && audio.paused) { stopTrack(); setSession('ambient'); }
    if (trackIsActive()) syncTrack();
    else engine();
    holdScreen();
    due();
  }

  // ---- Chime over the music (mode 'mix', the test, and the fallback of mode 'locked') ----

  function openContext() {
    if (context && context.state !== 'closed') return context;
    const Context = win.AudioContext || win.webkitAudioContext;
    context = Context ? safely(() => new Context()) ?? null : null;
    chime = null;
    context?.addEventListener('statechange', () => { // Bluetooth headphones can take seconds to open.
      if (context.state !== 'running' || unlocked) return;
      unlocked = true;
      stopWaitingTap();
      changed();
    });
    return context;
  }

  function quiet() { if (context?.state === 'running') safely(() => context.suspend()?.catch(() => {})); }

  // Resolves to a context whose clock is really moving, or null. After a trip to the background iOS can say
  // "running" with the clock frozen: suspending and resuming usually wakes it up.
  function engine() {
    repair ??= checkEngine().finally(() => { repair = null; });
    return repair;
  }

  async function checkEngine() {
    const ctx = openContext();
    if (!ctx) return null;
    if (ctx.state !== 'running') await within(() => ctx.resume(), 400);
    let alive = await isMoving(ctx);
    if (!alive && unlocked) {
      await within(() => ctx.suspend(), 300);
      await within(() => ctx.resume(), 400);
      alive = await isMoving(ctx);
    }
    if (alive !== unlocked) { unlocked = alive; changed(); }
    if (alive) { stopWaitingTap(); loadChime(ctx); }
    else if (armed && prefs.enabled) waitTap();
    return alive ? ctx : null;
  }

  // WebKit can move the clock in steps of 93 ms (4096 samples), so one quick look is not enough.
  async function isMoving(ctx) {
    const from = ctx.currentTime;
    for (let look = 0; look < 6; look++) {
      await pause(40);
      if (ctx.state === 'running' && ctx.currentTime > from) return true;
    }
    return false;
  }

  function loadChime(ctx) {
    if (chime) return;
    const samples = renderChime(ctx.sampleRate);
    chime = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    chime.getChannelData(0).set(samples);
  }

  async function playChime() {
    if (!trackIsActive()) setSession('ambient');
    const ctx = await engine();
    if (!ctx) return false;
    return safely(() => {
      const source = ctx.createBufferSource();
      source.buffer = chime;
      source.connect(ctx.destination);
      source.start();
      return true;
    }) ?? false;
  }

  // Without a tap iOS keeps the audio closed, for example after a reload in the middle of a rest.
  function waitTap() {
    if (waitingTap) return;
    waitingTap = true;
    for (const type of TAPS) doc.addEventListener(type, onTap, { capture: true, passive: true });
  }
  function stopWaitingTap() {
    waitingTap = false;
    for (const type of TAPS) doc.removeEventListener(type, onTap, { capture: true });
  }
  function onTap() {
    if (!armed || !prefs.enabled) { stopWaitingTap(); return; }
    if (prefs.mode === 'locked' && armed.endsAt > now()) playTrack();
    else unlock();
    holdScreen();
  }

  // ---- Track with the chime at its end (mode 'locked') ----

  function trackIsActive() { return track?.state === 'starting' || track?.state === 'playing'; }

  function playTrack() {
    if (typeof win.Audio !== 'function') { unlock(); return; }
    const left = (armed.endsAt - now()) / 1000;
    if (left <= 0) return;
    if (track?.state === 'playing' && !audio.paused && left <= track.lead) { syncTrack(); return; }
    setSession('playback');
    const started = safely(() => {
      if (!track || left > track.lead) {
        if (track) win.URL.revokeObjectURL(track.url);
        const lead = left > TRACK_LEAD_S ? Math.ceil(left) + TRACK_SPARE_S : TRACK_LEAD_S;
        track = { lead, url: win.URL.createObjectURL(new win.Blob([renderTrack(lead)], { type: 'audio/wav' })) };
      }
      if (!audio) {
        audio = new win.Audio();
        audio.preload = 'auto';
        audio.addEventListener('playing', syncTrack);
        audio.addEventListener('ended', onTrackEnd);
      }
      track.state = 'starting';
      if (audio.getAttribute('src') !== track.url) audio.setAttribute('src', track.url);
      audio.currentTime = track.lead - left;
      return audio.play() ?? Promise.resolve();
    });
    if (!started) { trackFailed(); return; }
    if (unlocked) quiet(); // A running context would keep the audio session busy after the chime.
    else openAudio(); // The fallback, if a call or another app stops the track.
    started.then(() => {
      if (!armed || track?.state !== 'starting') return;
      track.state = 'playing';
      stopWaitingTap();
      syncTrack();
      showOnLockScreen();
      changed();
    }, trackFailed);
  }

  // The in-app chime still covers the end, so keep the app in front.
  function trackFailed() {
    if (track) track.state = 'failed';
    setSession('ambient');
    if (!armed || !prefs.enabled) return;
    waitTap();
    holdScreen();
    changed();
  }

  // The clock is the truth. The track follows it after "+30 s", a phone call or a slow start.
  function syncTrack() {
    if (!armed || !track || audio.ended) return;
    const target = track.lead - (armed.endsAt - now()) / 1000;
    if (target < 0) { playTrack(); return; }
    if (target < track.lead && Math.abs(audio.currentTime - target) > .35 && now() - (track.movedAt ?? 0) > 500) {
      track.movedAt = now(); // Never chase the player: a seek fires "playing" again.
      safely(() => { audio.currentTime = target; });
    }
    if (track.state === 'playing') showOnLockScreen();
  }

  function trackIsOnTime() {
    if (!trackIsActive() || audio.paused || audio.ended) return false;
    return Math.abs(audio.currentTime - track.lead - (now() - armed.endsAt) / 1000) < 1;
  }

  function onTrackEnd() {
    if (armed && now() < armed.endsAt) { stopTrack(); return; } // Ended early: the in-app chime takes over.
    if (armed) finish('played', 0);
    release();
  }

  // Emptying the element also takes it off the lock screen, so the play button goes back to the music app.
  function stopTrack() {
    if (!audio?.getAttribute('src')) return;
    safely(() => { audio.pause(); audio.removeAttribute('src'); audio.load(); });
    if (track) track.state = 'stopped';
    const media = nav.mediaSession;
    if (!media) return;
    safely(() => { media.metadata = null; media.playbackState = 'none'; media.setPositionState?.(); });
    for (const action of ['play', 'pause', 'seekto']) safely(() => media.setActionHandler(action, null));
  }

  function showOnLockScreen() {
    const media = nav.mediaSession;
    if (!media || !armed) return;
    safely(() => {
      const duration = (armed.endsAt - armed.since) / 1000;
      const position = Math.min(duration, Math.max(0, (now() - armed.since) / 1000));
      if (win.MediaMetadata) media.metadata = new win.MediaMetadata({ title: 'Descanso', artist: armed.title, album: appName });
      media.playbackState = 'playing'; // WebKit only moves the countdown forward in this state.
      media.setPositionState?.({ duration, position, playbackRate: 1 });
    });
    // One handler replaces all the default ones, so play and pause need theirs. A rest cannot be scrubbed.
    const handlers = {
      play: () => { if (armed) playTrack(); },
      pause: () => { audio.pause(); media.playbackState = 'paused'; },
      seekto: syncTrack,
    };
    for (const [action, handler] of Object.entries(handlers)) safely(() => media.setActionHandler(action, handler));
  }

  // ---- Screen ----

  function wantsScreen() { return Boolean(armed) && prefs.enabled && prefs.keepAwake && !trackIsActive(); }

  async function holdScreen() {
    if (!wantsScreen() || screen || askingScreen || !nav.wakeLock || doc.visibilityState === 'hidden') return;
    askingScreen = true;
    try {
      const lock = await nav.wakeLock.request('screen');
      screenRefused = false;
      if (!wantsScreen()) { lock.release()?.catch(() => {}); return; }
      screen = lock;
      lock.addEventListener('release', () => { if (screen === lock) { screen = null; changed(); } });
    } catch { screenRefused = true; } finally { askingScreen = false; changed(); }
  }

  function releaseScreen() {
    const lock = screen;
    screen = null;
    if (lock) safely(() => lock.release()?.catch(() => {}));
  }

  // ---- Helpers ----

  function setSession(type) {
    const session = nav.audioSession;
    if (session) safely(() => { if (session.type !== type) session.type = type; });
  }
  function setPref(key, value) {
    if (prefs[key] === value) return;
    prefs[key] = value;
    safely(() => storage?.setItem(storageKey, JSON.stringify(prefs)));
    if (armed) { release(); if (prefs.enabled) start(); }
    changed();
  }
  function readPrefs() {
    const saved = safely(() => JSON.parse(storage?.getItem(storageKey) || '{}')) ?? {};
    const valid = {};
    if (typeof saved.enabled === 'boolean') valid.enabled = saved.enabled;
    if (typeof saved.keepAwake === 'boolean') valid.keepAwake = saved.keepAwake;
    if (saved.mode === 'mix' || saved.mode === 'locked') valid.mode = saved.mode;
    return valid;
  }
  function changed() { for (const listener of listeners) safely(() => listener(status())); }
  function timer(name, fn, ms) { stop(name); timers[name] = later(() => { delete timers[name]; fn(); }, ms); }
  function stop(name) { if (name in timers) { forget(timers[name]); delete timers[name]; } }
  function pause(ms) { return new Promise(resolve => later(resolve, ms)); }
  // A resume() without a tap never settles on iOS, so nothing here waits for one without a limit.
  function within(action, ms) {
    return Promise.race([Promise.resolve(safely(action)).catch(() => {}), pause(ms)]);
  }

  return { arm, extend, cancel, test, unlock, setEnabled, setMode, setKeepAwake, status, subscribe, destroy };
}

function safely(action) { try { return action(); } catch { return undefined; } }

function readDevice(win) {
  const { userAgent = '', platform = '', maxTouchPoints = 0, standalone } = win.navigator;
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const installed = standalone === true || Boolean(safely(() => win.matchMedia('(display-mode: standalone)').matches));
  const [, major, minor] = userAgent.match(/OS (\d+)_(\d+)/) ?? [];
  // Before iOS 18.4 a Home Screen app is told the screen is held, and it turns off anyway (WebKit bug 254545).
  const old = major !== undefined && (Number(major) < 18 || (Number(major) === 18 && Number(minor) < 4));
  return { ios, installed, wakeLockBroken: ios && installed && old };
}

// Settings copy. It promises only what status().can says this phone does.
export function describe({ can, device }) {
  if (!can.soundInApp) return { sound: 'Este navegador no puede reproducir el aviso.', awake: '', locked: '', note: '' };
  const silent = device.ios ? ' Con el iPhone en modo silencio puede no oírse.' : '';
  return {
    sound: `Suena con la app abierta y la pantalla encendida. Se mezcla con tu música, sin pausarla.${silent}`,
    awake: can.keepScreenOn
      ? 'Así el aviso suena aunque dejes el móvil boca abajo. No lo bloquees con el botón lateral.'
      : device.ios ? 'Necesita iOS 18.4 o posterior.' : 'Este navegador no puede mantener la pantalla encendida.',
    locked: 'Solo si entrenas sin música. Al empezar cada descanso se pausa Spotify o Apple Music, y tendrás que darle al play después.',
    note: device.ios
      ? 'Con el iPhone bloqueado y música puesta, una web no puede sonar encima. Para eso usa el temporizador del iPhone: «Oye Siri, temporizador de 90 segundos».'
      : '',
  };
}
