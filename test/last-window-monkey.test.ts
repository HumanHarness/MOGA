// What closing the last window does (studio/features/last-window.ts), walked at random: windows open and close, exports
// here and work of others in the serve come and go, the serve goes silent, the person asks to quit and answers or not,
// and every question asked of the serve is answered late, with anything happening meanwhile. After each step: the app
// quits only when it may. At the end of a walk everything that holds it is over, and it has quit. A failure prints the
// seed and the steps; SEED=7 STEPS=400 node scripts/tests.ts fast test/last-window-monkey.test.ts walks one again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastWindow, type Why, type Work } from '../studio/features/last-window.ts';
import { seeded } from './large-project.ts';

const settle = () => new Promise<void>((ok) => setImmediate(ok));

async function walk(seed: number, steps: number, ends: Map<string, number>) {
  const random = seeded(seed);
  const pick = <T>(l: readonly T[]): T => l[Math.floor(random() * l.length)]!;
  const dock = random() < 0.2;
  const s = { windows: 1, exports: 0, serve: { agents: 0, jobs: 0, unsent: 0 } as Work | null, stays: false, quit: '', said: [] as Why[] };
  const asked: ((w: Work | null) => void)[] = [];
  let sure: ((yes: boolean) => void) | undefined;
  /** the person said yes to losing the exports, or asked to quit with a window there to show them */
  let agreed = false;
  /** what the serve said last, and how many times in a row it said nothing */
  let heard: Work | null = null;
  let silent = 0;
  const idle = () => !heard || !(heard.agents || heard.jobs || heard.unsent);
  const app = lastWindow({
    dock,
    windows: () => s.windows,
    exports: () => s.exports,
    work: () => new Promise((ok) => asked.push(ok)),
    stay: (on) => (s.stays = on),
    say: (why) => {
      assert.equal(s.windows, 0, 'it says it is still there with a window open');
      assert.ok(!dock, 'a Mac app points at a tray');
      s.said.push(why);
    },
    ask: () => {
      assert.ok(!sure, 'it asks twice at once');
      return new Promise((ok) => ((sure = ok), undefined));
    },
    quit: () => {
      assert.ok(agreed || !s.exports, 'it quits with an export under way that nobody gave up');
      assert.ok(agreed || !s.windows, 'it quits by itself with a window open');
      assert.ok(agreed || !dock, 'a Mac app quits by itself');
      if (!agreed) {
        assert.ok(!sure, 'it quits under its own question');
        assert.ok(heard ? idle() : silent >= 15, 'it quits by itself while the serve is used, or not known not to be');
      }
      s.quit ||= agreed ? 'asked' : 'by itself';
    },
  });
  const answer = async () => {
    const next = asked.shift();
    if (!next) return;
    heard = s.serve && { ...s.serve };
    silent = heard ? 0 : silent + 1;
    next(heard);
    await settle();
  };
  const close = () => {
    const before = s.windows;
    let there = true;
    void app.close(
      () => there && s.windows > 0,
      () => {
        there = false;
        s.windows--;
        // the system ends an app that has no window and did not say it stays
        if (s.windows || dock) return;
        assert.equal(s.stays, !!s.exports || !idle(), 'it stays exactly while something is being done');
        silent = 0;
        if (!s.stays) s.quit = 'with its last window';
      },
    );
    assert.ok(before === 1 || s.windows === before - 1, 'one window of several waits for the serve');
  };
  const of = (k: keyof Work) => () => void (s.serve && (s.serve[k] = s.serve[k] ? 0 : 1));
  const actions: Record<string, () => unknown> = {
    'a window closes': () => s.windows && close(),
    'a window opens': () => s.windows++,
    // only a window starts one
    'an export starts': () => s.windows && s.exports++,
    'an export ends': () => s.exports && s.exports--,
    'an agent comes or goes': of('agents'),
    'a job starts or ends': of('jobs'),
    'changes wait or are sent': of('unsent'),
    'the serve goes or comes': () => (s.serve = s.serve ? null : { agents: 0, jobs: 0, unsent: 0 }),
    'the app looks': () => void app.look(),
    'the serve answers': answer,
    'half a minute passes': async () => {
      for (let i = 0; i < 14 && !s.quit; i++) {
        void app.look();
        await answer();
      }
    },
    'the person quits': () => {
      if (s.windows || !s.exports) agreed = true;
      void app.quit();
      if (!s.quit) agreed = false;
    },
    'the person says yes': () => sure && ((agreed = true), sure(true), (sure = undefined)),
    'the person says no': () => sure && (sure(false), (sure = undefined)),
  };
  const done: string[] = [];
  const names = Object.keys(actions);
  try {
    for (let i = 0; i < steps && !s.quit; i++) {
      // quitting ends the walk, so it is rarer
      const name = pick(names);
      if (name === 'the person quits' && s.windows && random() < 0.8) continue;
      done.push(name);
      await actions[name]!();
      await settle();
    }
    if (!s.quit) {
      done.push('everything ends');
      sure?.(false);
      sure = undefined;
      await settle();
      s.exports = 0;
      s.serve = random() < 0.5 ? null : { agents: 0, jobs: 0, unsent: 0 };
      while (asked.length) await answer();
      while (s.windows && !s.quit) {
        close();
        await settle();
        await answer();
      }
      for (let i = 0; i < 15 && !s.quit; i++) {
        void app.look();
        await answer();
      }
      if (dock) assert.equal(s.quit, '');
      else assert.ok(s.quit, 'nothing is being done and it is still there');
    }
    const end = dock && !s.quit ? 'a Mac app stays' : s.quit;
    ends.set(end, (ends.get(end) ?? 0) + 1);
    for (const why of s.said) ends.set(`said: ${why}`, (ends.get(`said: ${why}`) ?? 0) + 1);
  } catch (e) {
    throw new Error(`SEED=${seed} STEPS=${steps}: ${done.join(', ')}: ${(e as Error).message}`, { cause: e });
  }
}

test('the app without a window stays while there is work and quits after it, whatever comes in between', async () => {
  const ends = new Map<string, number>();
  if (process.env.SEED) return walk(Number(process.env.SEED), Number(process.env.STEPS ?? 60), ends);
  for (let i = 0; i < 600; i++) await walk(2419 + i, 60, ends);
  for (const end of ['by itself', 'with its last window', 'asked', 'a Mac app stays', 'said: export', 'said: work'])
    assert.ok(ends.get(end), `no walk came to: ${end}`);
});
