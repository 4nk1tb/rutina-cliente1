// Repite · aviso. Keeps one sealed push message per phone and hands it over when the rest ends.
// The phone encrypts and signs everything, so there is nothing to read here, no key to steal and no list of
// people: a message lives a few minutes under a random number and is erased when it is sent or cancelled.
import { DurableObject } from 'cloudflare:workers';

const SERVICES = /^([\w-]+\.push\.apple\.com|fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)$/;
const HEADERS = ['authorization', 'content-encoding', 'content-type', 'topic', 'ttl', 'urgency'];
const MAX_WAIT = 30 * 60 * 1000; // The longest rest is 15 minutes, plus whatever is added by hand.
const MAX_LATE = 60 * 1000; // After a minute «your turn» is no longer true.
const RETRY = 2000;
const WRONG_CLOCK = 30 * 1000;
const MAX_SIZE = 12000;
const DAY = 24 * 60 * 60 * 1000;

/** Returns the order, or throws if it is not something this relay is meant for. */
export function check({ id, n, at, sent, push }, now = Date.now()) {
  if (typeof id !== 'string' || !/^[\w-]{20,64}$/.test(id) || !Number.isSafeInteger(n)) throw new Error('Unknown phone');
  if (!push) return { id, n };
  const url = new URL(push.endpoint);
  if (url.protocol !== 'https:' || url.port || url.username || !SERVICES.test(url.hostname)) throw new Error('Unknown push service');
  // On a phone with the wrong time, what counts is how long it asked to wait.
  const drift = now - sent, due = at === undefined ? undefined : Math.abs(drift) > WRONG_CLOCK ? at + drift : at;
  if (due !== undefined && !(due < now + MAX_WAIT)) throw new Error('Too far away');
  const headers = Object.fromEntries(Object.entries(push.headers).filter(([name, value]) => HEADERS.includes(name.toLowerCase()) && typeof value === 'string'));
  const body = Uint8Array.from(atob(push.body), letter => letter.charCodeAt(0));
  if (body.length > 4096) throw new Error('Too long');
  return { id, n, at: due, push: { endpoint: url.href, headers, body } };
}

/** The answer of Apple, Google, Mozilla or Microsoft. 0: there was none. */
async function deliver({ endpoint, headers, body }) {
  try {
    const answer = await fetch(endpoint, { method: 'POST', headers, body });
    await answer.body?.cancel();
    return answer.status;
  } catch { return 0; }
}

export class Phone extends DurableObject {
  /** With `at` it waits; without it goes out now and says how it went; without a message it cancels. */
  async take({ n, at, push }) {
    const { storage } = this.ctx, last = await storage.get('last') ?? { n: 0 };
    if (n <= last.n) return { ok: true, old: true };
    if (push && last.gone === push.endpoint) return { ok: false, gone: true };
    await storage.put('last', { n });
    if (push && at !== undefined) {
      await storage.put('push', { ...push, at, n });
      await storage.setAlarm(at);
      return { ok: true };
    }
    await storage.delete('push');
    await storage.setAlarm(Date.now() + DAY);
    if (!push) return { ok: true };
    const status = await deliver(push);
    return { ok: status >= 200 && status < 300, status };
  }

  async alarm() {
    const { storage } = this.ctx, push = await storage.get('push');
    if (!push) { await storage.deleteAll(); return; } // A quiet day: nothing of this phone stays.
    const late = Date.now() - push.at > MAX_LATE, status = late ? 410 : await deliver(push);
    if ((await storage.get('push'))?.n !== push.n) return; // Another rest started meanwhile.
    if (!status || status === 429 || status >= 500) { await storage.setAlarm(Date.now() + RETRY); return; }
    await storage.delete('push');
    if (!late && [403, 404, 410].includes(status)) await storage.put('last', { n: push.n, gone: push.endpoint });
    await storage.setAlarm(Date.now() + DAY);
  }
}

export default {
  async fetch(request, env) {
    const reply = (data, status = 200) => Response.json(data, { status, headers: { 'access-control-allow-origin': env.ORIGIN, 'cache-control': 'no-store' } });
    if (request.method === 'GET') return new Response(`El servidor de avisos de Repite funciona.\n\nSu dirección es ${new URL(request.url).origin}\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    if (request.method !== 'POST' || request.headers.get('origin') !== env.ORIGIN) return reply({ ok: false }, 403);
    let order;
    try {
      const text = await request.text();
      if (text.length > MAX_SIZE) throw new Error('Too long');
      order = check(JSON.parse(text));
    } catch { return reply({ ok: false }, 400); }
    return reply(await env.PHONES.get(env.PHONES.idFromName(order.id)).take(order));
  },
};
