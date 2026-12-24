// A notification when the rest ends, even with the phone locked and music playing. A web page cannot schedule
// one by itself: the relay in /aviso keeps a sealed message until its time and hands it to Apple or Google.
// Everything is prepared here. The relay has no keys, cannot read the text and erases it once it is sent.

export const RELAY = ''; // The address of the relay, https://repite-aviso.….workers.dev. Empty: the app does not offer notifications.

const KEY = 'repite-push';
const TAG = 'repite-descanso';
const EARLY_MS = 1000; // What a push usually takes to reach the phone.
const DECIDE_MS = 4000; // How long before the end it decides whether the notification is needed.
const LOOKING_MS = 30000; // Touched a moment ago: the person is looking at the app.
const HOUR = 3600000;

const utf8 = text => new TextEncoder().encode(text);
const join = (...parts) => { const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0; for (const part of parts) { all.set(part, at); at += part.length; } return all; };
const base64 = data => btoa(String.fromCharCode(...new Uint8Array(data)));
const encode = data => base64(data).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const decode = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0));
const safely = action => { try { return action(); } catch { return undefined; } };

/** Encrypts for one subscription (RFC 8291). Only the phone that made it can open the result. */
export async function seal(text, { p256dh, auth }, { subtle, salt, sender }) {
  const receiver = await subtle.importKey('raw', p256dh, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const from = new Uint8Array(await subtle.exportKey('raw', sender.publicKey));
  const derive = async (key, seasoning, info, size) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: seasoning, info }, await subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']), size * 8));
  const shared = await subtle.deriveBits({ name: 'ECDH', public: receiver }, sender.privateKey, 256);
  const secret = await derive(shared, auth, join(utf8('WebPush: info\0'), p256dh, from), 32);
  const key = await subtle.importKey('raw', await derive(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await derive(secret, salt, utf8('Content-Encoding: nonce\0'), 12);
  const sealed = await subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), [2]));
  return join(salt, [0, 0, 16, 0, from.length], from, new Uint8Array(sealed));
}

/** `covered()` says whether the app itself will be heard when the rest ends. Everything else can be injected in tests. */
export function createPush({ window: win = globalThis, relay = RELAY, storage = safely(() => win.localStorage), now = Date.now, covered = () => false, later = (fn, ms) => setTimeout(fn, ms), forget = id => clearTimeout(id) } = {}) {
  const doc = win.document, nav = win.navigator, { crypto } = win, home = new URL('./', win.location.href).href;
  let saved = safely(() => JSON.parse(storage.getItem(KEY))) || {};
  let armed = null;
  let deciding = 0;
  let touched = 0;
  let count = 0;

  const supported = () => Boolean(relay && nav.serviceWorker && win.PushManager && win.Notification && crypto?.subtle);
  const save = change => { saved = { ...saved, ...change }; safely(() => storage.setItem(KEY, JSON.stringify(saved))); };
  const order = () => (count = Math.max(now(), count + 1)); // The relay ignores what arrives out of order.
  const isOn = () => Boolean(saved.on) && supported() && win.Notification.permission === 'granted';

  function status() {
    return { offered: Boolean(relay), supported: supported(), permission: win.Notification?.permission ?? 'default', on: isOn(), asked: Boolean(saved.asked) };
  }

  // ---- Who sends it: a key pair made on this phone, which can only write to this phone ----

  async function identity() {
    if (!saved.key) {
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
      save({ id: encode(crypto.getRandomValues(new Uint8Array(18))), key: { kty, crv, x, y, d } });
    }
    return join([4], decode(saved.key.x), decode(saved.key.y));
  }
  async function subscription(renew = false) {
    const mine = await identity();
    const registration = await Promise.race([nav.serviceWorker.ready, new Promise((_, fail) => { later(() => fail(new Error('The service worker is not ready')), 8000); })]);
    const current = await registration.pushManager.getSubscription();
    const theirs = current?.options?.applicationServerKey;
    if (current && !renew && (!theirs || encode(theirs) === encode(mine))) return current;
    if (current) await current.unsubscribe();
    return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: mine });
  }
  /** The signature of the sender. Apple does not want a new one more often than every hour, so it is kept for half a day. */
  async function pass(endpoint) {
    const aud = new URL(endpoint).origin, left = (saved.pass?.aud === aud && saved.pass.until - now()) || 0;
    if (left > HOUR && left <= 12 * HOUR) return saved.pass.text;
    const until = now() + 12 * HOUR, part = value => encode(utf8(JSON.stringify(value)));
    const claims = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp: Math.floor(until / 1000), sub: home })}`;
    const key = await crypto.subtle.importKey('jwk', saved.key, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(claims));
    const text = `vapid t=${claims}.${encode(signature)}, k=${encode(await identity())}`;
    save({ pass: { aud, until, text } });
    return text;
  }
  /** iOS 18.4 and later show this by themselves (Declarative Web Push); the rest go through sw.js. */
  async function letter(target, { title, body }) {
    const text = JSON.stringify({ web_push: 8030, notification: { title, body, lang: 'es', dir: 'ltr', tag: TAG, silent: false, navigate: home } });
    const keys = { p256dh: new Uint8Array(target.getKey('p256dh')), auth: new Uint8Array(target.getKey('auth')) };
    const sender = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const sealed = await seal(text, keys, { subtle: crypto.subtle, salt: crypto.getRandomValues(new Uint8Array(16)), sender });
    return {
      endpoint: target.endpoint, body: base64(sealed),
      headers: { Authorization: await pass(target.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '60', Urgency: 'high', Topic: TAG },
    };
  }

  // ---- The relay ----

  /** Plain text on purpose: the browser sends it without asking the relay for permission first. */
  async function post(message) {
    const answer = await win.fetch(relay, { method: 'POST', body: JSON.stringify({ id: saved.id, sent: now(), ...message }), keepalive: true });
    return answer.json();
  }
  async function send(n, notice, at) {
    let answer = await post({ n, at, push: await letter(await subscription(), notice) });
    // The phone may drop a subscription (a reinstall, months without use): make another one and try once more.
    if (answer.gone || [403, 404, 410].includes(answer.status)) answer = await post({ n: n + 1, at, push: await letter(await subscription(true), notice) });
    return Boolean(answer.ok);
  }

  /** Call it inside a tap: that is the only place where the phone asks. Resolves to 'ready', 'denied' or 'failed'. */
  async function enable(notice) {
    try {
      save({ asked: true });
      if (await win.Notification.requestPermission() !== 'granted') return 'denied';
      if (!await send(order(), notice)) return 'failed';
      save({ on: true });
      return 'ready';
    } catch { return 'failed'; }
  }
  function disable() { cancel(); save({ on: false }); }

  /** One rest at a time: a new one replaces the last. Resolves to false if the notification could not be left ready. */
  async function arm(endsAt, notice) {
    if (!isOn()) return true;
    const end = new Date(endsAt).getTime(), n = order();
    armed = { end, notice };
    forget(deciding);
    if (end - now() > DECIDE_MS) deciding = later(decide, end - now() - DECIDE_MS);
    if (end - now() < EARLY_MS) return true;
    try { return await send(n, notice, end - EARLY_MS); } catch { return false; }
  }
  function cancel() {
    forget(deciding);
    const wasArmed = armed && now() < armed.end;
    armed = null;
    if (wasArmed && isOn()) post({ n: order() }).catch(() => {});
  }
  /** Whoever is looking at the app already hears and sees the end: a banner on top would only be in the way. */
  function decide() {
    if (!armed || now() >= armed.end || doc.visibilityState !== 'visible' || now() - touched > LOOKING_MS || !covered()) return;
    armed.quiet = true;
    post({ n: order() }).catch(() => {});
  }
  function onVisibility() {
    if (doc.visibilityState === 'visible') tidy();
    else if (armed?.quiet && now() < armed.end) arm(armed.end, armed.notice); // Locked at the last second.
  }
  /** Back in the app: the notification has done its work. */
  async function tidy() {
    if (!saved.on || !supported()) return;
    try { for (const shown of await (await nav.serviceWorker.getRegistration())?.getNotifications?.({ tag: TAG }) || []) shown.close(); } catch {}
  }

  tidy();
  doc.addEventListener('visibilitychange', onVisibility);
  doc.addEventListener('pointerdown', () => { touched = now(); }, { capture: true, passive: true });
  return { status, enable, disable, arm, cancel, later: () => save({ asked: true }) };
}

/** What the switch says about itself, from what this phone can do. */
export function describePush({ supported, permission }, { ios, installed }) {
  if (supported) return permission !== 'denied' ? 'Llega con el móvil bloqueado y con tu música puesta. Necesita internet.' : ios ? 'Las tienes desactivadas. Actívalas en Ajustes › Notificaciones › Repite.' : 'Las tienes bloqueadas en los ajustes del navegador.';
  return ios ? installed ? 'Necesita iOS 16.4 o posterior.' : 'Primero pon Repite en tu pantalla de inicio y ábrela desde ahí.' : 'Este navegador no puede recibirlas.';
}
