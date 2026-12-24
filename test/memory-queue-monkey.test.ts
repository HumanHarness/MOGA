// Who gets memory that comes free when several wait for it: a walk of formal/device-memory/Waiting.tla over the real
// account (ops/memory-ledger.ts, ops/memory-pool.ts), with callers here and in processes that wait and are killed.
// Again with one seed: SEED=7 node scripts/tests.ts fast test/memory-queue-monkey.test.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { Effect } from 'effect';
import { home } from '../ops/home.ts';
import { holdMemory, leasePages } from '../ops/memory-lease.ts';
import { reservePlace, tryFor, wantMemory, type Need } from '../ops/memory-ledger.ts';
import { CLASSES, needOf, type MemoryClass } from '../ops/memory-pool.ts';
import { setMemoryCap, UI_GIB } from '../ops/memory.ts';
import { seeded } from './monkey/frame-supply.ts';

const POOL = 1024;
setMemoryCap(UI_GIB + POOL / 1024);
const wants = (pid: number) => path.join(home(), 'memory', `${pid}.want`);
const others: ChildProcess[] = [];
after(() => others.forEach((p) => p.kill('SIGKILL')));
/** Another MOGA process as the account sees one: a live number, and the file it wrote. */
async function other(): Promise<ChildProcess> {
  const p = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  await once(p, 'spawn');
  others.push(p);
  return p;
}

type Caller = { mib: number; cls: MemoryClass; need?: Need; enough?: () => void; release?: () => void };
const before = (n: Need, rank: number, since: number) => n.mib <= POOL && (n.rank < rank || (n.rank === rank && n.since < since));

const seeds = process.env.SEED ? [Number(process.env.SEED)] : [1, 2, 3, 4, 5, 6];
for (const seed of seeds)
  test(`seed ${seed}: memory that comes free goes to who waits longest for it`, async () => {
    const random = seeded(seed);
    const pick = (n: number) => Math.floor(random() * n);
    // a clock of its own, so no two are refused in one moment
    let clock = Date.now();
    const callers: Caller[] = Array.from({ length: 7 }, () => ({ mib: 0, cls: 'asked' }));
    const fresh = (c: Caller) => Object.assign(c, { mib: 64 * (1 + pick(c === callers[0] ? 18 : 6)), cls: pick(4) ? 'asked' : 'later' });
    callers.forEach(fresh);
    let far: { p: ChildProcess; need: Need } | undefined;
    const waiting = () => [...callers.flatMap((c) => c.need ?? []), ...(far ? [far.need] : [])];
    const held = () => callers.reduce((n, c) => n + (c.release ? c.mib : 0), 0);

    const attempt = (c: Caller) => {
      const take = () => holdMemory(c.mib / 1024, { class: c.cls, ask: false });
      const rank = CLASSES.indexOf(c.cls);
      const ahead = waiting().filter((n) => n !== c.need && before(n, rank, c.need?.since ?? Infinity));
      const fits = held() + c.mib + ahead.reduce((n, x) => n + x.mib, 0) <= POOL;
      c.release = c.need ? tryFor(c.need, take) : take();
      assert.equal(!!c.release, fits, `${c.mib} MiB ${c.cls} beside ${held()} held, after ${JSON.stringify(ahead)}`);
      if (c.release) {
        c.enough?.();
        c.need = c.enough = undefined;
      } else if (!c.need) {
        c.need = { ...needOf(c.mib / 1024, c.cls), since: ++clock };
        c.enough = wantMemory(c.need);
      }
    };
    const end = (c: Caller) => {
      c.release!();
      c.release = undefined;
      fresh(c);
    };

    for (let step = 0; step < 400; step++) {
      const c = callers[pick(callers.length)]!;
      const what = pick(40);
      if (what === 0 && !far) {
        far = { p: await other(), need: { rank: pick(4) ? 2 : 3, mib: 64 * (1 + pick(18)), since: ++clock } };
        fs.writeFileSync(wants(far.p.pid!), JSON.stringify([far.need]));
      } else if (what === 1 && far) {
        // killed while it waits: its file is still there, and holds nobody up
        const gone = once(far.p, 'close');
        far.p.kill('SIGKILL');
        await gone;
        far = undefined;
      } else if (what === 2 && c.need) {
        c.enough!();
        c.need = c.enough = undefined;
        fresh(c);
      } else if (c.release) end(c);
      else attempt(c);
    }

    // whoever waits now is served though the rest come again and again, once those before it have had theirs
    far?.p.kill('SIGKILL');
    if (far) await once(far.p, 'close');
    far = undefined;
    const last = new Set(callers.filter((c) => c.need && c.need.mib <= POOL && c.cls === 'asked'));
    for (let turn = 0; last.size; turn++) {
      assert.ok(turn < 100, `never served: ${JSON.stringify([...last].map((c) => c.need))}`);
      for (const c of callers) {
        if (c.release) {
          end(c);
          if (!last.has(c)) attempt(c);
        } else attempt(c);
        if (c.release) last.delete(c);
      }
    }
    for (const c of callers) {
      c.enough?.();
      c.release?.();
    }
    assert.equal(fs.existsSync(wants(process.pid)), false, 'nobody waits here any more');
  });

test('a page is had while short work comes and goes', async (t) => {
  // the one page past the pool is somebody else's
  t.after(reservePlace('page', 1)!);
  let stop = false;
  const short = Array.from({ length: 12 }, async (_, i) => {
    while (!stop) {
      const release = holdMemory(150 / 1024, { ask: false });
      await new Promise((r) => setTimeout(r, release ? 60 + i * 5 : 10));
      release?.();
    }
  });
  await new Promise((r) => setTimeout(r, 100));
  const had = await Effect.runPromise(Effect.scoped(leasePages('page', 1))).finally(() => (stop = true));
  await Promise.all(short);
  assert.equal(had, 1);
});
