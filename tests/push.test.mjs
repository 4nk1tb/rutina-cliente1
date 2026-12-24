import test from 'node:test';
import assert from 'node:assert/strict';
import { createPush, describePush, seal } from '../push.js';

const { subtle } = globalThis.crypto;
const bytes = text => new Uint8Array(Buffer.from(text, 'base64url'));
const text = data => Buffer.from(data).toString('base64url');
const HOME = 'https://repite.test/gym/', RELAY = 'https://aviso.test/', MINUTE = 60000;

/** What the browser of the phone does with a push message (RFC 8291). */
async function unseal(sealed, { keys, auth }) {
  const salt = sealed.slice(0, 16), size = sealed[20], from = sealed.slice(21, 21 + size), mine = new Uint8Array(await subtle.exportKey('raw', keys.publicKey));
  const derive = async (key, seasoning, info, length) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: seasoning, info }, await subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']), length * 8));
  const shared = await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', from, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, keys.privateKey, 256);
  const secret = await derive(shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), mine, from]), 32);
  const key = await subtle.importKey('raw', await derive(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const plain = Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv: await derive(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12) }, key, sealed.slice(21 + size)));
  assert.equal(plain.at(-1), 2, 'the message ends with the last-record mark');
  return plain.subarray(0, -1).toString();
}

test('a message is sealed exactly like the example of the standard', async () => {
  const [x, y] = [bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8').slice(1, 33), bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8').slice(33)];
  const jwk = { kty: 'EC', crv: 'P-256', x: text(x), y: text(y) }, curve = { name: 'ECDH', namedCurve: 'P-256' };
  const sender = { privateKey: await subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, false, ['deriveBits']), publicKey: await subtle.importKey('jwk', jwk, curve, true, []) };
  const sealed = await seal('When I grow up, I want to be a watermelon', { p256dh: bytes('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'), auth: bytes('BTBZMqHH6r4Tts7J_aSIgg') }, { subtle, salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'), sender });
  assert.equal(text(sealed), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

/** A phone, its push service and the relay, with a clock moved by hand. */
function phone({ permission = 'default', allows = 'granted', relay = RELAY, covered = () => true, answer = () => ({ ok: true }) } = {}) {
  const world = { time: Date.UTC(2026, 0, 5, 10), posts: [], subscriptions: [], shown: [], timers: new Map(), visible: 'visible', listeners: {}, stored: new Map(), online: true };
  let current = null, tick = 0;
  const Notification = { permission, async requestPermission() { return (Notification.permission = allows); } };
  const pushManager = {
    async getSubscription() { return current; },
    async subscribe({ applicationServerKey, userVisibleOnly }) {
      assert.equal(userVisibleOnly, true);
      const keys = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), auth = crypto.getRandomValues(new Uint8Array(16));
      const raw = await subtle.exportKey('raw', keys.publicKey), endpoint = `https://web.push.apple.com/${world.subscriptions.length + 1}`;
      world.subscriptions.push({ keys, auth, endpoint, sender: applicationServerKey });
      return (current = { endpoint, options: { applicationServerKey: applicationServerKey.slice().buffer }, getKey: name => (name === 'auth' ? auth.slice().buffer : raw), async unsubscribe() { current = null; } });
    },
  };
  const registration = { pushManager, async getNotifications() { return world.shown; } };
  world.window = {
    location: { href: `${HOME}?x#y` }, crypto: globalThis.crypto, Notification, PushManager: class {},
    navigator: { serviceWorker: { ready: Promise.resolve(registration), async getRegistration() { return registration; } } },
    document: { get visibilityState() { return world.visible; }, addEventListener(type, listener) { world.listeners[type] = listener; } },
    async fetch(url, { method, body, headers }) {
      assert.deepEqual([url, method, headers], [relay, 'POST', undefined], 'a plain request: the relay is not asked for permission first');
      if (!world.online) throw new TypeError('Load failed');
      const order = JSON.parse(body);
      world.posts.push(order);
      return Response.json(answer(order, world.posts.length));
    },
  };
  const storage = { getItem: key => world.stored.get(key) ?? null, setItem: (key, value) => world.stored.set(key, value) };
  const create = () => createPush({ window: world.window, relay, storage, covered, now: () => world.time, later: (fn, ms) => { world.timers.set(++tick, { fn, at: world.time + ms }); return tick; }, forget: id => world.timers.delete(id) });
  world.push = create();
  world.reopen = () => (world.push = create());
  world.pass = ms => { world.time += ms; for (const [id, { fn, at }] of world.timers) if (at <= world.time) { world.timers.delete(id); fn(); } };
  world.read = async order => JSON.parse(await unseal(new Uint8Array(Buffer.from(order.push.body, 'base64')), world.subscriptions.find(({ endpoint }) => endpoint === order.push.endpoint)));
  world.settle = () => new Promise(resolve => setTimeout(resolve, 20));
  return world;
}
const NOTICE = { title: 'Te toca', body: 'Press de banca · serie 2 de 4' };

test('without the address of a relay nothing is offered and nothing is sent', async () => {
  const world = phone({ relay: '' });
  assert.deepEqual([world.push.status().offered, world.push.status().supported], [false, false]);
  assert.equal(await world.push.arm(world.time + 2 * MINUTE, NOTICE), true);
  world.push.cancel();
  assert.equal(world.posts.length, 0);
});

test('switching it on asks for permission, sends one at once and remembers it', async () => {
  const world = phone();
  assert.equal(await world.push.enable({ title: 'Avisos activados', body: 'Así.' }), 'ready');
  const [order] = world.posts, { web_push, notification } = await world.read(order);
  assert.equal(order.at, undefined, 'it does not wait');
  assert.equal(order.sent, world.time);
  assert.equal(web_push, 8030);
  assert.deepEqual(notification, { title: 'Avisos activados', body: 'Así.', lang: 'es', dir: 'ltr', tag: 'repite-descanso', silent: false, navigate: HOME });
  assert.ok(!JSON.stringify(order).includes('Avisos'), 'the relay cannot read it');
  assert.equal(world.push.status().on, true);
  world.reopen();
  assert.equal(world.push.status().on, true);
});

test('the sender is signed the way Apple asks for', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  const { headers } = world.posts[0].push, [, token, key] = headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/), [head, claims, signature] = token.split('.');
  assert.deepEqual({ ...headers, Authorization: '' }, { Authorization: '', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '60', Urgency: 'high', Topic: 'repite-descanso' });
  assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), { aud: 'https://web.push.apple.com', exp: world.time / 1000 + 12 * 3600, sub: HOME });
  assert.deepEqual(bytes(key), world.subscriptions[0].sender, 'the same key the phone subscribed with');
  const verifier = await subtle.importKey('raw', bytes(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, bytes(signature), Buffer.from(`${head}.${claims}`)));
});

test('the signature is kept for hours instead of being renewed in every rest', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  const signature = index => world.posts.at(index).push.headers.Authorization;
  for (let rest = 0; rest < 3; rest++) { world.pass(5 * MINUTE); await world.push.arm(world.time + 2 * MINUTE, NOTICE); assert.equal(signature(-1), signature(0)); }
  world.reopen();
  await world.push.arm(world.time + 2 * MINUTE, NOTICE);
  assert.equal(signature(-1), signature(0));
  world.pass(11 * 60 * MINUTE);
  await world.push.arm(world.time + 2 * MINUTE, NOTICE);
  assert.notEqual(signature(-1), signature(0), 'a new one before the old one runs out');
});

test('each rest leaves its notification waiting, a second early, and a new rest replaces it', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  const end = world.time + 2 * MINUTE;
  assert.equal(await world.push.arm(new Date(end).toISOString(), NOTICE), true);
  assert.equal(await world.push.arm(end + 30000, NOTICE), true);
  const [first, second, third] = world.posts;
  assert.deepEqual([second.at, third.at], [end - 1000, end + 29000]);
  assert.ok(first.n < second.n && second.n < third.n, 'the relay can tell which one is newer');
  assert.equal(new Set(world.posts.map(order => order.id)).size, 1);
  assert.equal((await world.read(second)).notification.body, NOTICE.body);
});

test('skipping a rest takes the notification back; a rest that has ended has nothing to take back', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  await world.push.arm(world.time + 2 * MINUTE, NOTICE);
  world.push.cancel();
  await world.settle();
  assert.deepEqual(Object.keys(world.posts.at(-1)).sort(), ['id', 'n', 'sent']);
  const sent = world.posts.length;
  world.push.cancel();
  world.visible = 'hidden';
  await world.push.arm(world.time + MINUTE, NOTICE);
  world.pass(MINUTE);
  world.push.cancel();
  await world.settle();
  assert.equal(world.posts.length, sent + 1);
});

test('whoever is looking at the app is not told twice', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  await world.push.arm(world.time + MINUTE, NOTICE);
  world.pass(40000);
  world.listeners.pointerdown();
  world.pass(16000);
  await world.settle();
  assert.equal(world.posts.at(-1).push, undefined, 'taken back four seconds before the end');
  world.visible = 'hidden';
  world.listeners.visibilitychange();
  await world.settle();
  assert.ok(world.posts.at(-1).push, 'locked at the last second: it is sent again');
});

test('face down on the bench, locked or with the sound off, the notification still comes', async () => {
  for (const [name, change] of Object.entries({
    'nobody has touched it for a while': () => {},
    'the phone is locked': world => { world.listeners.pointerdown(); world.visible = 'hidden'; },
  })) {
    const world = phone();
    await world.push.enable(NOTICE);
    await world.push.arm(world.time + MINUTE, NOTICE);
    world.pass(50000); change(world); world.pass(6000);
    await world.settle();
    assert.ok(world.posts.at(-1).push, name);
  }
  const world = phone({ covered: () => false });
  await world.push.enable(NOTICE);
  await world.push.arm(world.time + MINUTE, NOTICE);
  world.listeners.pointerdown(); world.pass(56000);
  await world.settle();
  assert.ok(world.posts.at(-1).push, 'the sound of the app is off');
});

test('a subscription the phone has dropped is replaced and the message is sent again', async () => {
  for (const reply of [{ ok: false, gone: true }, { ok: false, status: 410 }, { ok: false, status: 403 }]) {
    const world = phone({ answer: order => (order.push?.endpoint.endsWith('/1') ? reply : { ok: true }) });
    assert.equal(await world.push.enable(NOTICE), 'ready');
    assert.deepEqual(world.posts.map(order => order.push.endpoint.at(-1)), ['1', '2']);
    assert.ok(world.posts[1].n > world.posts[0].n);
    assert.equal((await world.read(world.posts[1])).notification.title, NOTICE.title);
  }
});

test('a refusal, no connection and a relay that fails are told apart', async () => {
  assert.equal(await phone({ allows: 'denied' }).push.enable(NOTICE), 'denied');
  const broken = phone({ answer: () => ({ ok: false, status: 400 }) });
  assert.equal(await broken.push.enable(NOTICE), 'failed');
  assert.equal(broken.push.status().on, false);
  const world = phone();
  world.online = false;
  assert.equal(await world.push.enable(NOTICE), 'failed');
  world.online = true;
  await world.push.enable(NOTICE);
  world.online = false;
  assert.equal(await world.push.arm(world.time + MINUTE, NOTICE), false, 'the app can say that this one will not come');
  assert.doesNotThrow(() => world.push.cancel());
});

test('switched off, or with the permission taken away in the settings, nothing leaves the phone', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  await world.push.arm(world.time + MINUTE, NOTICE);
  world.push.disable();
  await world.settle();
  const sent = world.posts.length;
  assert.equal(world.posts.at(-1).push, undefined, 'the one that was waiting is taken back');
  await world.push.arm(world.time + MINUTE, NOTICE);
  await world.push.enable(NOTICE);
  world.window.Notification.permission = 'denied';
  assert.equal(world.push.status().on, false);
  await world.push.arm(world.time + MINUTE, NOTICE);
  assert.equal(world.posts.length, sent + 1);
});

test('coming back to the app clears the notifications that have done their work', async () => {
  const world = phone();
  await world.push.enable(NOTICE);
  let closed = 0;
  world.shown.push({ close() { closed++; } });
  world.listeners.visibilitychange();
  await world.settle();
  assert.equal(closed, 1);
});

test('the question is asked only once', async () => {
  const world = phone();
  assert.equal(world.push.status().asked, false);
  world.push.later();
  world.reopen();
  assert.equal(world.push.status().asked, true);
});

test('the switch explains what this phone can do', () => {
  const inSafari = { ios: true, installed: false }, onHome = { ios: true, installed: true }, android = { ios: false, installed: true };
  assert.match(describePush({ supported: true, permission: 'default' }, onHome), /bloqueado y con tu música/);
  assert.match(describePush({ supported: true, permission: 'denied' }, onHome), /Ajustes › Notificaciones › Repite/);
  assert.match(describePush({ supported: true, permission: 'denied' }, android), /ajustes del navegador/);
  assert.match(describePush({ supported: false, permission: 'default' }, inSafari), /pantalla de inicio/);
  assert.match(describePush({ supported: false, permission: 'default' }, onHome), /iOS 16\.4/);
  assert.match(describePush({ supported: false, permission: 'default' }, android), /navegador/);
});
