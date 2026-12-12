// A request to a model service (agent/model-request.ts): what is asked again, how long it waits, and what ends at once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { post, RETRY } from '../agent/model-request.ts';

const fast = (t: { after: (f: () => void) => void }, o: Partial<typeof RETRY>) => {
  const was = { ...RETRY };
  Object.assign(RETRY, o);
  t.after(() => Object.assign(RETRY, was));
};
const ok = () => Response.json({ ok: true });

test('a Retry-After is waited, not the growing wait', async (t) => {
  fast(t, { ms: 5_000 });
  let calls = 0;
  const t0 = Date.now();
  const r = await post(async () => (++calls === 1 ? new Response('busy', { status: 503, headers: { 'retry-after': '0.05' } }) : ok()));
  assert.equal(r.res.status, 200);
  assert.equal(calls, 2);
  assert.ok(Date.now() - t0 < 2_000, 'waited the growing 5 s instead');
});

test('a used-up quota is answered at once, not waited out', async (t) => {
  fast(t, { ms: 1 });
  let calls = 0;
  const r = await post(async () => {
    calls++;
    return Response.json({ error: { message: 'insufficient_quota', type: 'insufficient_quota', code: 'insufficient_quota' } }, { status: 429 });
  });
  assert.equal(r.res.status, 429);
  assert.equal(calls, 1);
});

test('after RETRY.tries the last busy answer is the answer', async (t) => {
  fast(t, { ms: 1, tries: 3 });
  let calls = 0;
  const r = await post(async () => (calls++, new Response('down', { status: 502 })));
  assert.equal(r.res.status, 502);
  assert.equal(calls, 3);
});

test('a refused connection ends the request at once with its own error', async (t) => {
  fast(t, { ms: 1 });
  let calls = 0;
  await assert.rejects(
    post(async () => {
      calls++;
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    }),
    /fetch failed/,
  );
  assert.equal(calls, 1);
});

test('a request that stays quiet every time fails saying so', async (t) => {
  fast(t, { wait: 30, tries: 2 });
  await assert.rejects(
    post((signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)))),
    /no answer within 0.03 s/,
  );
});

test('the stop ends a wait between tries at once', async (t) => {
  fast(t, { ms: 10_000 });
  const stop = new AbortController();
  const t0 = Date.now();
  setTimeout(() => stop.abort(), 50);
  await assert.rejects(
    post(async () => new Response('busy', { status: 503 }), stop.signal),
    /stopped/,
  );
  assert.ok(Date.now() - t0 < 2_000);
});
