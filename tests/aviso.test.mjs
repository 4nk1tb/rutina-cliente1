import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The relay runs on Cloudflare. Here its only import is replaced, and storage and network are kept in memory.
const source = (await readFile(new URL('../aviso/worker.js', import.meta.url), 'utf8')).replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }');
const { default: relay, Phone, check } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const APPLE = 'https://web.push.apple.com/abc', DAY = 24 * 60 * 60 * 1000, ID = 'a'.repeat(24);
const push = (endpoint = APPLE) => ({ endpoint, headers: { Authorization: 'vapid t=x, k=y', TTL: '60' }, body: btoa('sealed') });

function world(t, answers = []) {
  const data = new Map(), sent = [], log = { data, sent, alarm: null, during: null };
  const storage = {
    async get(key) { return structuredClone(data.get(key)); }, async put(key, value) { data.set(key, structuredClone(value)); }, async delete(key) { data.delete(key); },
    async deleteAll() { data.clear(); }, async setAlarm(at) { log.alarm = at; },
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    sent.push({ url, ...options });
    await log.during?.();
    const answer = answers.length ? answers.shift() : 201;
    if (!answer) throw new TypeError('No connection');
    return new Response(null, { status: answer });
  };
  t.after(() => { globalThis.fetch = real; });
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 5, 10) });
  log.phone = new Phone({ storage }, {});
  log.ring = async () => { t.mock.timers.setTime(Math.max(Date.now(), log.alarm)); log.alarm = null; await log.phone.alarm(); };
  return log;
}

test('a rest waits for its time and leaves nothing behind', async t => {
  const log = world(t), at = Date.now() + 90000;
  assert.deepEqual(await log.phone.take({ n: 1, at, push: push() }), { ok: true });
  assert.deepEqual([log.alarm, log.sent.length], [at, 0]);
  await log.ring();
  assert.deepEqual(log.sent.map(({ url, method, body }) => [url, method, body]), [[APPLE, 'POST', btoa('sealed')]]);
  assert.equal(log.data.has('push'), false, 'the message is erased as soon as it is sent');
  assert.equal(log.alarm, at + DAY);
  await log.ring();
  assert.deepEqual([log.data.size, log.alarm, log.sent.length], [0, null, 1], 'a quiet day later nothing of this phone is left');
});

test('the newest order wins, whatever order they arrive in', async t => {
  const log = world(t), at = Date.now() + 90000;
  await log.phone.take({ n: 5, at: at + 30000, push: push() });
  assert.equal((await log.phone.take({ n: 4, at, push: push() })).old, true);
  assert.equal(log.alarm, at + 30000);
  assert.equal((await log.phone.take({ n: 3 })).old, true, 'an old cancellation does not take back a newer rest');
  assert.ok(log.data.has('push'));
  await log.phone.take({ n: 6 });
  assert.equal(log.data.has('push'), false);
  await log.ring();
  assert.equal(log.sent.length, 0);
});

test('without a time it goes out now and tells how it went', async t => {
  const log = world(t, [201, 410, 0]);
  assert.deepEqual(await log.phone.take({ n: 1, push: push() }), { ok: true, status: 201 });
  assert.deepEqual(await log.phone.take({ n: 2, push: push() }), { ok: false, status: 410 });
  assert.deepEqual(await log.phone.take({ n: 3, push: push() }), { ok: false, status: 0 });
});

test('it insists for a minute and then gives up', async t => {
  const log = world(t, Array(100).fill(503)), at = Date.now() + 5000;
  await log.phone.take({ n: 1, at, push: push() });
  while (log.data.has('push')) await log.ring();
  assert.ok(log.sent.length > 5);
  assert.ok(Date.now() - at <= 62000 + 1);
  assert.equal(log.data.get('last').gone, undefined, 'a service that fails is not a lost subscription');
});

test('a subscription that no longer exists is reported in the next rest', async t => {
  const log = world(t, [410]), at = Date.now() + 5000;
  await log.phone.take({ n: 1, at, push: push() });
  await log.ring();
  assert.deepEqual(await log.phone.take({ n: 2, at: at + 90000, push: push() }), { ok: false, gone: true });
  assert.deepEqual(await log.phone.take({ n: 3, at: at + 90000, push: push(`${APPLE}new`) }), { ok: true });
});

test('a rest that starts while the last one is being sent is not lost', async t => {
  const log = world(t), at = Date.now() + 5000;
  await log.phone.take({ n: 1, at, push: push() });
  log.during = async () => { log.during = null; await log.phone.take({ n: 2, at: at + 90000, push: push() }); };
  await log.ring();
  assert.equal(log.alarm, at + 90000);
  assert.equal(log.data.get('push').n, 2);
});

test('it only speaks with the push services, about the near future', () => {
  const now = Date.now(), order = { id: ID, n: 1, sent: now, at: now + 90000, push: push() };
  assert.deepEqual(check({ id: ID, n: 1 }, now), { id: ID, n: 1 });
  for (const endpoint of [APPLE, 'https://api.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/x', 'https://db5p.notify.windows.com/x']) assert.equal(check({ ...order, push: push(endpoint) }, now).push.endpoint, endpoint);
  for (const endpoint of ['http://web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://web.push.apple.com.example.com/x', 'https://example.com/?web.push.apple.com', 'https://someone@web.push.apple.com/x', 'https://127.0.0.1/', 'nothing']) assert.throws(() => check({ ...order, push: push(endpoint) }, now), endpoint);
  for (const wrong of [{ id: 'short' }, { id: `${ID}/..` }, { n: '1' }, { at: now + 3600000 }, { at: 'soon' }, { push: { endpoint: APPLE } }, { push: { ...push(), body: '***' } }, { push: { ...push(), body: btoa('x'.repeat(4097)) } }]) assert.throws(() => check({ ...order, ...wrong }, now), JSON.stringify(wrong).slice(0, 60));
  assert.deepEqual(check({ ...order, push: { ...push(), headers: { TTL: '60', Cookie: 'x', Host: 'y', Urgency: 1 } } }, now).push.headers, { TTL: '60' });
});

test('on a phone with the wrong time, what counts is how long it asked to wait', () => {
  const now = Date.now();
  for (const skew of [-600000, 600000]) assert.equal(check({ id: ID, n: 1, sent: now + skew, at: now + skew + 90000, push: push() }, now).at, now + 90000);
  assert.equal(check({ id: ID, n: 1, sent: now - 8000, at: now + 82000, push: push() }, now).at, now + 82000, 'a slow connection does not delay it');
});

test('only the app can use it, and opening its address says that it works', async () => {
  const asked = [], env = { ORIGIN: 'https://repite.test', PHONES: { idFromName: name => name, get: name => ({ async take(order) { asked.push([name, order.n]); return { ok: true }; } }) } };
  const send = (origin, body) => relay.fetch(new Request('https://aviso.test/', { method: 'POST', headers: { origin }, body }), env);
  const good = await send('https://repite.test', JSON.stringify({ id: ID, n: 7 }));
  assert.deepEqual([good.status, good.headers.get('access-control-allow-origin'), await good.json(), asked], [200, 'https://repite.test', { ok: true }, [[ID, 7]]]);
  assert.equal((await send('https://another.test', JSON.stringify({ id: ID, n: 8 }))).status, 403);
  assert.equal((await send('https://repite.test', 'nonsense')).status, 400);
  assert.equal((await send('https://repite.test', JSON.stringify({ id: ID, n: 9, more: 'x'.repeat(12000) }))).status, 400);
  assert.equal(asked.length, 1);
  assert.match(await (await relay.fetch(new Request('https://aviso.test/'), env)).text(), /funciona[\s\S]*https:\/\/aviso\.test/);
});
