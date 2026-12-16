// A request to the Hub (ops/hub.ts call): it has a time, a GET or PUT is asked again when the Hub is busy or the network
// fails, a POST is asked once, and the Hub's own reason is what fails.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { schedules } from './collaboration-seeds.ts';
import { saveSession, session, hubUrl } from '../ops/hub-session.ts';
import { call, hubCall, me, setProfile, signOut } from '../ops/hub.ts';

const fast = (t: { after: (f: () => void) => void }, o: Partial<typeof hubCall>) => {
  const was = { ...hubCall };
  Object.assign(hubCall, { backoffMs: 1, ...o });
  t.after(() => Object.assign(hubCall, was));
};

test('a GET is asked again after a busy Hub or a dropped connection, and gets the answer', async (t) => {
  fast(t, {});
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    n++;
    if (n === 1) return new Response('busy', { status: 503 });
    if (n === 2) throw new TypeError('fetch failed');
    return Response.json({ ok: 1 });
  });
  assert.deepEqual(await call('/v1/x'), { ok: 1 });
  assert.equal(n, 3);
});

test('a POST is asked once: it may have been done', async (t) => {
  fast(t, {});
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => (n++, new Response('busy', { status: 503 })));
  await assert.rejects(call('/v1/x', { method: 'POST', body: '{}' }), /answered 503/);
  assert.equal(n, 1);
});

test("a refusal is not asked again, and fails with the Hub's reason", async (t) => {
  fast(t, {});
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => (n++, Response.json({ error: 'not yours' }, { status: 403 })));
  await assert.rejects(call('/v1/x'), /^Error: not yours$/);
  assert.equal(n, 1);
});

test('a Hub that does not answer is given up on in time, each try', async (t) => {
  fast(t, { ms: 30, retries: 1 });
  let n = 0;
  t.mock.method(globalThis, 'fetch', (_u: string, init: RequestInit) => {
    n++;
    return new Promise((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)));
  });
  await assert.rejects(call('/v1/x'), /did not answer within 0.03 s/);
  assert.equal(n, 2);
});

test('the caller’s signal stops a request and its waits', async (t) => {
  fast(t, { backoffMs: 10_000 });
  t.mock.method(globalThis, 'fetch', async () => new Response('busy', { status: 503 }));
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error('cancelled')), 50);
  const t0 = Date.now();
  await assert.rejects(call('/v1/x', { signal: stop.signal }), /cancelled/);
  assert.ok(Date.now() - t0 < 2_000);
});

test('a network failure says the Hub is unreachable', async (t) => {
  fast(t, { retries: 0 });
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(call('/v1/x'), /the online library is unreachable \(offline\?\): fetch failed/);
});

schedules('an earlier account’s late replies cannot change the current session', async (seed, random, t) => {
  const before = process.env.MOGA_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sign-in-'));
  process.env.MOGA_HOME = home;
  t.after(() => {
    if (before === undefined) delete process.env.MOGA_HOME;
    else process.env.MOGA_HOME = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const a = { hub: hubUrl(), token: 'old', user: { id: 'a', name: 'First' } };
  const b = { hub: hubUrl(), token: 'new', user: { id: 'b', name: 'Second' } };
  const pending: (() => void)[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    () =>
      new Promise<Response>((answer) =>
        pending.push(() => answer(seed % 2 === 0 ? Response.json({ error: 'not signed in' }, { status: 401 }) : Response.json({ ...a.user, name: 'Late' }))),
      ),
  );
  saveSession(a);
  const requests = [me(), signOut(), setProfile({ name: 'Late' })];
  const settled = Promise.allSettled(requests);
  for (let t = Date.now() + 3000; pending.length < requests.length;) {
    assert.ok(Date.now() < t);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  const next = seed % 3 === 0 ? null : seed % 3 === 1 ? b : { ...a, token: 'renewed' };
  saveSession(next);
  while (pending.length) {
    pending.splice(Math.floor(random() * pending.length), 1)[0]!();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(session(), next);
  }
  const [who] = await settled;
  assert.deepEqual(who, { status: 'fulfilled', value: next?.user ?? null });
  assert.deepEqual(session(), next);
});
