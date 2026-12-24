// When the home's serve leaves (server/shared-serve.ts), walked at random from a seed: SEED=7 STEPS=400 node
// scripts/tests.ts fast test/serve-leave-monkey.test.ts
//
// Apps and pages connect and go, calls start and end, sessions, jobs and unsent changes come and go, MOGAs of other
// versions ask for its place, and time passes. The rule runs as it is, on requests made here and a clock set by hand, so
// a seed gives the same walk each time. formal/shared-serve/Leave.tla leaves out time, versions and the handover: they
// are walked here. After every step:
// - it has not left while somebody used it, nor before its time, nor at all when a person started it;
// - it has left once its time came: at once when the app was the last to use it, else after the idle time;
// - it hands over to a newer MOGA only, and not before the calls and jobs it has are done, so no call is cut off;
// - once it has left, every request is answered 503, and before that every one is taken.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test, type TestContext } from 'node:test';
import type { ServeInfo } from '../core/serve-info.ts';
import { sharedServe } from '../server/shared-serve.ts';
import { seeded } from './large-project.ts';

const SEED = Number(process.env.SEED ?? 2501);
const STEPS = Number(process.env.STEPS ?? 60);
const WALKS = process.env.SEED ? 1 : 400;
const PACE = { idle: 1000, look: 10, gone: 50, beat: 200 };
const OLDER = ['0.9.0', '1.1.9', '1.2.0'];
const NEWER = ['1.2.1', '1.10.0', '2.0.0'];

/** An answer as the rule sees one: `close` comes when it is ended or its reader goes. */
class Answer extends EventEmitter {
  status = 0;
  headersSent = false;
  text = '';
  closed = false;
  writeHead(status: number) {
    this.status = status;
    this.headersSent = true;
    return this;
  }
  write(text: string) {
    assert.ok(!this.closed, 'it writes to an answer that is closed');
    this.text += text;
    return true;
  }
  end(text = '') {
    this.text += text;
    this.close();
    return this;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}

async function walk(t: TestContext, seed: number, seen: Set<string>) {
  const random = seeded(seed);
  const pick = <T>(of: readonly T[]) => of[Math.floor(random() * of.length)]!;
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1_000_000 });
  const at = { sessions: 0, jobs: 0, unsent: 0 };
  const open = { app: [] as Answer[], page: [] as Answer[], call: [] as Answer[] };
  const leaves = random() < 0.8;
  let taken = 0;
  let handing = false;
  let closedToJobs = false;
  /** When it left and why, with what was in use then. */
  let left: { at: number; why: string; use: string[] } | null = null;
  /** The last moment anything was in use. */
  let usedAt = Date.now();
  /** When the last app went, while nobody else has used it since. */
  let appWent: number | null = null;

  const listening = () => open.page.length + open.call.length + at.sessions;
  const inUse = () => Object.entries({ ...at, app: open.app.length, page: open.page.length, call: open.call.length }).flatMap(([k, n]) => (n ? [k] : []));

  const info: ServeInfo = { pid: 1, started: '', url: 'http://127.0.0.1:1', channel: '', version: '1.2.0', protocols: [1], from: '/' };
  const shared = sharedServe({
    info: () => info,
    leaves,
    uses: { sessions: () => at.sessions, borrowers: () => 0, calls: () => 0, jobs: () => at.jobs, unsent: () => at.unsent },
    handingOver: () => (closedToJobs = true),
    pace: PACE,
  });
  const handler = shared.handler((_req, res) => (taken++, res.writeHead(200)));
  shared.start((why) => {
    assert.equal(left, null, 'it leaves twice');
    left = { at: Date.now(), why, use: inUse() };
  });

  const ask = async (method: string, url: string, body?: object) => {
    const res = new Answer();
    const req = {
      method,
      url,
      async *[Symbol.asyncIterator]() {
        if (body) yield JSON.stringify(body);
      },
    };
    const before = taken;
    handler(req as unknown as IncomingMessage, res as unknown as ServerResponse);
    await new Promise((r) => setImmediate(r));
    if (left) {
      assert.equal(res.status, 503, `${method} ${url} once it has left`);
      assert.ok(res.closed && taken === before);
    } else {
      usedAt = Date.now();
      appWent = null;
      assert.ok(res.status === 200 || res.status === 409, `${method} ${url} is taken: ${res.status}`);
    }
    return res;
  };
  const connect = async (kind: keyof typeof open, url: string) => {
    const res = await ask('GET', url);
    if (!left) open[kind].push(res);
  };
  /** Somebody goes: an answer that is done, or a reader that is gone. */
  const go = (kind: keyof typeof open) => {
    const res = open[kind].splice(Math.floor(random() * open[kind].length), 1)[0];
    if (!res) return;
    if (kind === 'call' && random() < 0.5) res.end();
    else res.close();
    if (left) return;
    usedAt = Date.now();
    if (kind === 'app' && !open.app.length) appWent = Date.now();
  };
  const pass = (ms: number) => {
    const used = inUse().length > 0;
    const heard = open.app.map((a) => a.text.length);
    t.mock.timers.tick(ms);
    if (left) return;
    if (used) usedAt = Date.now();
    // whoever is there when the app has been gone for a moment is somebody else
    if (appWent !== null && listening() && Date.now() >= appWent + PACE.gone) appWent = null;
    if (ms > PACE.beat) open.app.forEach((a, i) => assert.ok(a.text.length > heard[i]!, 'an app that listens hears nothing'));
  };
  /** What no request tells it of is seen when it next looks. */
  const change = (what: keyof typeof at, by: number) => {
    at[what] = Math.max(0, at[what] + by);
    pass(PACE.look);
  };

  const OPS: Record<string, () => unknown> = {
    'app comes': () => connect('app', '/api/serve/app'),
    'app goes': () => go('app'),
    'page comes': () => connect('page', pick(['/api/events', '/p/p0123456789/api/events'])),
    'page goes': () => go('page'),
    'call starts': () => connect('call', '/p/p0123456789/api/ops/info'),
    'call ends': () => go('call'),
    'who is it': () => ask('GET', '/api/serve'),
    'session opens': () => change('sessions', 1),
    'session ends': () => change('sessions', -1),
    'job starts': () => closedToJobs || change('jobs', 1),
    'job ends': () => change('jobs', -1),
    'edit waits': () => change('unsent', 1),
    'edit is sent': () => change('unsent', -1),
    'older asks': async () => {
      const res = await ask('POST', '/api/serve/handover', { version: pick(OLDER) });
      if (!left) assert.equal(res.status, 409);
    },
    'newer asks': async () => {
      const res = await ask('POST', '/api/serve/handover', { version: pick(NEWER) });
      if (left) return;
      assert.equal(res.status, 200);
      assert.deepEqual(JSON.parse(res.text), { jobs: at.jobs });
      handing = true;
    },
    'a moment': () => pass(pick([1, PACE.look, PACE.gone, PACE.gone + 2 * PACE.look])),
    'a while': () => pass(pick([PACE.beat + PACE.look, PACE.idle / 2, PACE.idle + 3 * PACE.look])),
    // everything that came goes, the app last or not
    'all go': () => {
      for (const kind of random() < 0.5 ? (['page', 'call', 'app'] as const) : (['app', 'page', 'call'] as const)) while (open[kind].length) go(kind);
      Object.assign(at, { sessions: 0, jobs: 0, unsent: 0 });
      pass(PACE.look);
    },
  };
  // a newer MOGA comes seldom, or few walks would see anything else
  const names = Object.keys(OPS).filter((n) => n !== 'newer asks');

  const check = () => {
    assert.equal(closedToJobs, handing, 'it takes new jobs until it hands over, and none after');
    const now = Date.now();
    if (left) {
      if (left.why.includes('newer')) {
        assert.ok(handing, 'it hands over though no newer MOGA asked');
        assert.deepEqual(
          left.use.filter((u) => u === 'call' || u === 'jobs'),
          [],
          'it hands over with work in hand',
        );
        return;
      }
      assert.ok(leaves, 'it leaves though a person started it');
      assert.deepEqual(left.use, [], 'it leaves while it is used');
      const due = appWent !== null ? appWent + PACE.gone : usedAt + PACE.idle - PACE.look;
      assert.ok(left.at >= due, `it leaves ${due - left.at} ms too early`);
      return;
    }
    if (handing) return assert.ok(open.call.length || at.jobs || now < usedAt + 2 * PACE.look, 'it has nothing in hand and does not hand over');
    if (!leaves || inUse().length) return;
    const due = appWent !== null ? Math.max(usedAt, appWent + PACE.gone) : usedAt + PACE.idle;
    assert.ok(now < due + 2 * PACE.look, `it is still there ${now - due} ms after its time`);
  };

  const told: string[] = [];
  try {
    let after = 0;
    for (let i = 0; i < STEPS && after < 5; i++) {
      const name = random() < 0.015 ? 'newer asks' : pick(names);
      told.push(name);
      const was = left;
      await OPS[name]!();
      if (!was) check();
      // it is asked a few times more once it has left
      if (left) after++;
      seen.add(name);
    }
    const end = left as { why: string } | null;
    seen.add(end ? end.why : leaves ? 'stays, used' : 'stays, a person started it');
  } catch (e) {
    throw new Error(`SEED=${seed} STEPS=${STEPS}: ${told.join(', ')}: ${(e as Error).message}`, { cause: e });
  } finally {
    t.mock.timers.reset();
  }
}

test(`the serve leaves when it should and only then, from seed ${SEED}`, async (t) => {
  const seen = new Set<string>();
  for (let i = 0; i < WALKS; i++) await walk(t, SEED + i, seen);
  if (process.env.SEED) return;
  for (const end of ['the app was closed', 'nobody uses it', 'a newer MOGA takes over', 'stays, a person started it', 'older asks', 'newer asks'])
    assert.ok(seen.has(end), `no walk came to: ${end}`);
});
