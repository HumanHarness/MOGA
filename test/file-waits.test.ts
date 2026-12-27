// SEED=3110 STEPS=400 node scripts/tests.ts fast test/file-waits.test.ts
// Captions wait for their file to be transcribed (studio/features/file-waits.ts). Asked for, failed, retried, stopped,
// put away and asked for again in random orders, with what is heard of the jobs late and more than once: every request
// is answered once at most, and only with what happened to its file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileWaits } from '../studio/features/file-waits.ts';
import { seeded } from './monkey/broker.ts';

type Said = { id: string; started: string; status: 'running' | 'done' | 'failed' | 'cancelled' };
const FILE = 'media/talk.mp4';
const seed = Number(process.env.SEED ?? 3110);
const count = Number(process.env.STEPS ?? 400);

async function walk(seed: number, count: number) {
  const random = seeded(seed);
  const waits = fileWaits();
  /** what the server did, not heard of yet; what was; and the file's job as the library shows it */
  const coming: Said[] = [];
  const heard: Said[] = [];
  let shown: Said | null = null;
  let running = 0;
  let jobs = 0;
  const answers: boolean[][] = [];
  const expected: (boolean | null)[] = [];
  /** the newest job heard of: what is heard late of one before it says nothing of the request */
  let newest = 0;
  const job = (n: number, status: Said['status']): Said => ({ id: `transcribe-${n}`, started: new Date(n * 1000).toISOString(), status });
  const of = (s: Said) => Number(s.id.split('-')[1]);
  const answer = (done: boolean) => {
    if (expected.length && expected.at(-1) === null) expected[expected.length - 1] = done;
  };
  const start = () => {
    running ||= ++jobs;
    coming.push(job(running, 'running'));
    return job(running, 'running');
  };
  const hear = (s: Said) => {
    heard.push(s);
    newest = Math.max(newest, of(s));
    // a job that ended stays ended in the library
    if (shown?.id !== s.id || shown.status === 'running') shown = s;
    waits.hear(FILE, s);
  };
  const done = new Set<string>();
  const steps: Record<string, () => void> = {
    ask() {
      const s = start();
      answer(false);
      const got: boolean[] = [];
      answers.push(got);
      expected.push(null);
      void waits.ask(FILE, s).then((v) => got.push(v));
      hear(s);
      done.add('ask');
    },
    end() {
      if (!running) return;
      const status = (['done', 'failed', 'failed', 'cancelled'] as const)[Math.floor(random() * 4)]!;
      coming.push(job(running, status));
      running = 0;
    },
    deliver() {
      const s = coming.shift();
      if (!s) return;
      hear(s);
      if (of(s) === newest && s.status === 'done') answer(true);
      if (of(s) === newest && s.status === 'cancelled') answer(false);
      done.add(s.status);
    },
    again() {
      const s = heard[Math.floor(random() * heard.length)];
      if (s) waits.hear(FILE, s);
    },
    retry() {
      if (shown?.status !== 'failed') return;
      hear(start());
      done.add('retry');
    },
    putAway() {
      if (shown?.status !== 'failed') return;
      const s = shown;
      shown = null;
      waits.letGo(FILE, s);
      if (of(s) === newest) answer(false);
      done.add('putAway');
    },
  };
  const names = Object.keys(steps);
  const told: string[] = [];
  for (let i = 0; i < count; i++) {
    const name = names[Math.floor(random() * names.length)]!;
    told.push(name);
    steps[name]!();
    await Promise.resolve();
    assert.deepEqual(
      answers,
      expected.map((e) => (e === null ? [] : [e])),
      `SEED=${seed} STEPS=${count} after ${told.slice(-12).join(' ')}`,
    );
  }
  return done;
}

test(`each request for a file is answered once, with what became of the file, seed ${seed}`, async () => {
  const covered = await walk(seed, count);
  if (!process.env.SEED && !process.env.STEPS) assert.deepEqual([...covered].sort(), ['ask', 'cancelled', 'done', 'failed', 'putAway', 'retry', 'running']);
  for (let i = 1; i <= 200; i++) await walk(seed + i, 100);
});
