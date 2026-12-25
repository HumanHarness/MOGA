// The operations on a TSX composition under random sequences (docs/decisions/gpu-engine.md, 1.0 item 1, step 4; issue
// 1805): the timeline's, the element edits and the composition's, notes plain and keeping their frame (#1777), files
// added to a note and filed in 反馈 (#1781), any file or folder brought in (#1782), cameras and nulls, a camera that is
// not filming edited by its id (#1766), a text's 逐字动画 group (#1779) and words typed where they are drawn (#1743),
// each kind with its precondition and values (test/tsx-ops/catalogue.ts), picked from the project as it is now.
// After every step: a step that was taken leaves a file the compiler takes with no error, in its canonical layout, and
// did what it says (its kind's check, a hit); one that was refused leaves every file of the project and its history as
// they were; undo puts back the tracked files before the step, redo the ones after. Each step's time, CPU time, RSS
// and heap are measured, the slowest printed with its seed. Seeded and replayable:
//   SEEDS=20 STEPS=80                 more and longer walks
//   SEED=7 STEPS=80                   that seed alone
//   TSX_OPS_REPLAY=<file>             the shortest sequence a failure was cut down to (written under out/tsx-ops-monkey/)
//   LEAK_SEEDS=20                     the memory and handle check's walks (it runs only when no single seed is asked)
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { clipsSettled } from '../ops/registry.ts';
import { keeping, keptJobs as keptJobsNow } from '../ops/registry/background.ts';
import { createContext, type Context } from '../ops/context.ts';
import { forgetMemos } from '../ops/memo.ts';
import { REPO } from '../ops/project.ts';
import { checkpoint, tracked } from '../ops/history.ts';
import { filed } from '../ops/organize.ts';
import { letGoOfEngine } from '../ops/engine-session.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import type { Lint } from '../core/chat-rpc.ts';
import { KINDS as OTHER_KINDS, FEEDBACK, FILE, FRAMES, SOURCE, elements, type Hit, type Kind, type Look, type Step } from './tsx-ops/catalogue.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { TEXT_KINDS } from './tsx-ops/text-kinds.ts';

const KINDS = [...OTHER_KINDS, ...TEXT_KINDS];
import { countTimers, describe, held, kept, measure, merge, noWorst, worse, type Limits, type Worst } from './tsx-ops/resources.ts';

countTimers();
const SEEDS = Number(process.env.SEEDS ?? 4);
const STEPS = Number(process.env.STEPS ?? 40);
const ONLY = process.env.SEED === undefined ? null : Number(process.env.SEED);
const REPLAY = process.env.TSX_OPS_REPLAY;
const OUT = path.join(REPO, 'out', 'tsx-ops-monkey');

/** The monkey's generator: a linear congruential one whose state can be read and set, so a step can be made again. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  return Object.assign(r, { state: () => s });
}

/** How often each kind came up and how it ended, over every walk of this file. */
type Count = { drawn: number; setup: number; taken: number; hit: number; refused: number; rewrote: number; why: Record<string, number> };
const TALLY: Record<string, Count> = Object.fromEntries(KINDS.map((k) => [k.name, { drawn: 0, setup: 0, taken: 0, hit: 0, refused: 0, rewrote: 0, why: {} }]));
const QUIET: Count = { drawn: 0, setup: 0, taken: 0, hit: 0, refused: 0, rewrote: 0, why: {} };
/** A replay while a failure is cut down counts nowhere. */
let counting = true;
const count = (kind: string) => (counting ? TALLY[kind.replace(/\/setup$/, '')]! : QUIET);

/** One step of a walk as recorded: its kind, whether it was the kind's setup, the generator's state it was made from,
 * and (for the reader) what it ran. */
type Rec = { kind: string; setup: boolean; state: number; op: string; input: Record<string, unknown> };

/** Every file of the project by its hash: what a refused step must leave as it was, its history included. Not
 * history/written: every change that took the project's lock stamps it as it lets go, refused or not, so live sync in
 * other processes looks at the files (ops/write-signal.ts); it is this copy's own signal, never synced or tracked. */
const SIGNAL = path.join('history', 'written');
const HASHES = new Map<string, { stat: string; hash: string }>();
type Files = { hash: Record<string, string>; stat: Record<string, string> };
function files(dir: string): Files {
  const out: Files = { hash: {}, stat: {} };
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      const rel = path.relative(dir, f);
      if (e.isDirectory()) walk(f);
      else if (rel !== SIGNAL) {
        // its size and when it was last written, to the nanosecond; its bytes hashed again only when those moved
        const st = fs.statSync(f, { bigint: true });
        const stat = `${st.size}:${st.mtimeNs}`;
        let known = HASHES.get(f);
        if (known?.stat !== stat) HASHES.set(f, (known = { stat, hash: crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex') }));
        out.hash[rel] = known.hash;
        out.stat[rel] = stat;
      }
    }
  };
  walk(dir);
  return out;
}
const changed = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();
/** Files written again with the bytes they had: a refused edit that wrote, found the file broken and put it back. */
const rewritten = (a: Files, b: Files) => Object.keys(b.stat).filter((f) => a.stat[f] !== undefined && a.stat[f] !== b.stat[f] && a.hash[f] === b.hash[f]);
/** The files history keeps, with what they say. */
const trackedNow = (ctx: Context) => Object.fromEntries(tracked(ctx.project).map((f) => [f, fs.readFileSync(path.join(ctx.project.dir, f), 'utf8')]));

async function lookAt(ctx: Context): Promise<Look> {
  const dir = ctx.project.dir;
  const run = (op: string, input: Record<string, unknown>) => registry.run(op, input, ctx) as Promise<any>;
  const text = fs.readFileSync(path.join(dir, FILE), 'utf8');
  let plan = null;
  if (text.includes('<Camera'))
    try {
      plan = await run('camera_rig', { composition: 'film', cuts: true, at: 0 });
    } catch {
      plan = null;
    }
  const moga = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { codebases?: unknown[] };
  return {
    text,
    tree: parseTsx(text),
    media: await run('list_media', {}),
    feedback: Object.entries(filed(ctx.project))
      .filter(([k, f]) => f === FEEDBACK && k.startsWith('media:'))
      .map(([k]) => k.slice('media:'.length)),
    notes: ((await run('list_notes', { composition: 'film' })) as { id: string; mentions?: string[]; frames?: string[]; t?: number }[]).map((n) => ({
      id: n.id,
      mentions: n.mentions,
      frames: n.frames,
      t: n.t,
    })),
    plan,
    codebases: (moga.codebases ?? []).map(String),
  };
}

type Plan = { kind: string; setup: boolean; state: number }[];
let warm = false;
const WARMUP: string[] = [];
/** Every operation the walks ran (the steps', and the monkey's own reads, lint, undo and redo): how often, ms in all, the most. */
const OPS: Record<string, { n: number; ms: number; max: number; cpu: number }> = {};
/** Where the walks' time went, ms: the operations themselves, and the monkey's own reads and checks around them. */
const PHASES: Record<string, number> = { look: 0, snapshot: 0, operation: 0, lint: 0, check: 0, 'undo/redo': 0 };
async function phase<T>(name: string, f: () => T | Promise<T>): Promise<T> {
  const t = performance.now();
  try {
    return await f();
  } finally {
    PHASES[name]! += performance.now() - t;
  }
}
type WalkResult = { worst: Worst; ran: Rec[]; release?: () => Promise<void> };

/**
 * One walk from SOURCE: `steps` kinds dealt from a shuffled deck (a kind whose precondition does not hold runs its
 * setup and goes back in the deck), or exactly the steps of `plan` (a replay: each made again from its generator state
 * on the project as it is then). `keep` leaves the renderer open and the project's kept values in memory, as a project
 * the Studio never closed: the leak check's negative case.
 */
async function walk(seed: number, o: { steps?: number; plan?: Plan; keep?: boolean; quiet?: boolean } = {}): Promise<WalkResult> {
  let worst = noWorst();
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, FILE), printTsx(parseTsx(SOURCE)));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'monkey-outside-'));
  const ctx = createContext(dir);
  // history starts as a project opens (ops/live-sync.ts), so the first step's commit is its own, refused or not
  checkpoint(ctx.project);
  const run = async (op: string, input: Record<string, unknown>) => {
    const t = performance.now();
    const cpu = process.cpuUsage();
    try {
      return (await registry.run(op, input, ctx)) as any;
    } finally {
      const o = (OPS[op] ??= { n: 0, ms: 0, max: 0, cpu: 0 });
      const ms = performance.now() - t;
      const used = process.cpuUsage(cpu);
      o.n++;
      o.ms += ms;
      o.cpu += (used.user + used.system) / 1000;
      o.max = Math.max(o.max, ms);
    }
  };
  const r = rng(seed);
  const deck: Kind[] = [];
  const ran: Rec[] = [];
  const total = o.plan?.length ?? o.steps ?? STEPS;
  const release = async () => {
    await ctx.renderer.close();
    forgetMemos(dir);
    // a project deleted lets go of its engine now (with moga-gpu built, a process), not IDLE_MS later
    letGoOfEngine(dir);
    fs.rmSync(outside, { recursive: true, force: true });
  };
  try {
    for (let k = 0; k < total; k++) {
      const look = await phase('look', () => lookAt(ctx));
      let step: Step;
      let rec: Omit<Rec, 'op' | 'input'>;
      if (o.plan) {
        const p = o.plan[k]!;
        const kind = KINDS.find((x) => x.name === p.kind)!;
        // the generator as it was when the step was first made
        const g = rngFrom(p.state);
        if (!p.setup && kind.ready && !kind.ready(look)) continue;
        step = p.setup ? kind.setup!(g, look) : kind.make(g, look);
        rec = p;
      } else {
        if (!deck.length) deck.push(...KINDS);
        const kind = deck.splice(Math.floor(r() * deck.length), 1)[0]!;
        const setup = !!kind.ready && !kind.ready(look);
        if (setup) deck.push(kind);
        rec = { kind: kind.name, setup, state: r.state() };
        step = setup ? kind.setup!(r, look) : kind.make(r, look);
      }
      const c = count(rec.kind);
      if (rec.setup) c.setup++;
      else c.drawn++;
      // a folder dropped from outside the project is made there first
      if (step.outside) {
        const at = path.join(outside, step.outside.name);
        fs.rmSync(at, { recursive: true, force: true });
        for (const [f, body] of Object.entries(step.outside.files)) {
          fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true });
          fs.writeFileSync(path.join(at, f), body, f.endsWith('.png') ? 'base64' : 'utf8');
        }
      }
      const input = JSON.parse(JSON.stringify(step.input).replaceAll('$OUTSIDE', outside.replaceAll('\\', '\\\\'))) as Record<string, unknown>;
      if (step.op === 'revert') input.commit = ((await run('history', {}))[0]?.id as string) ?? '';
      ran.push({ ...rec, op: step.op, input });
      const what = `seed ${seed} step ${k} [${step.kind}]: ${step.op} ${JSON.stringify(input).slice(0, 300)}`;
      const where = step.where === 'none' ? {} : step.where === 'path' ? { path: FILE } : { composition: 'film' };
      const pre = step.pre ? await step.pre(run) : undefined;
      const beforeFiles = await phase('snapshot', () => files(dir));
      const beforeTracked = await phase('snapshot', () => trackedNow(ctx));
      const got = await phase('operation', () => measure(() => run(step.op, { ...where, ...input })));
      const taken = got.error === undefined;
      // the process's first operation loads the compiler and warms what every later one reuses: kept apart
      if (!warm) {
        warm = true;
        WARMUP.push(`${got.cost.ms.toFixed(0)} ms (${got.cost.cpuMs.toFixed(0)} ms CPU): ${what}`);
      } else worst = worse(worst, got.cost, what);
      const afterFiles = await phase('snapshot', () => files(dir));
      if (!taken) {
        const why = String((got.error as Error)?.message ?? got.error)
          .split('\n')[0]!
          .replace(/[\d.]+/g, 'N')
          .slice(0, 90);
        c.refused++;
        c.why[why] = (c.why[why] ?? 0) + 1;
        assert.deepEqual(changed(beforeFiles.hash, afterFiles.hash), [], `${what}: refused (${why}), yet files changed`);
        if (rewritten(beforeFiles, afterFiles).length) c.rewrote++;
        // whatever a person types is written as typed
        assert.ok(!step.typed, `${what}: words typed were refused: ${why}`);
        if (step.refuse) {
          assert.match(String((got.error as Error).message), step.refuse, `${what}: refused for another reason`);
          if (!rec.setup) c.hit++;
        }
        continue;
      }
      assert.ok(!step.refuse, `${what}: taken, and must be refused (${step.refuse})`);
      c.taken++;
      const text = fs.readFileSync(path.join(dir, FILE), 'utf8');
      assert.equal(printTsx(parseTsx(text)), text, `${what}: not in the canonical layout`);
      const lint = (await phase('lint', () => run('lint', { composition: 'film' }))) as Lint;
      const errors = lint.issues.filter((x) => x.severity === 'error');
      assert.deepEqual(errors, [], `${what}: the file does not compile\n${text}`);
      // #1844: a timeline step leaves a layer locked itself where it was: there, starting, lasting and playing from as before
      if (KINDS.find((k) => k.name === step.kind)?.group === 'timeline') {
        const now = new Map(elements(parseTsx(text)).map((e) => [e.path, e.el]));
        const place = (el: TsxEl | undefined) => el && ['start', 'duration', 'offset'].map((a) => el.attrs[a] ?? null);
        for (const e of elements(look.tree).filter((x) => x.el.attrs.locked === '{true}'))
          assert.deepEqual(place(now.get(e.path)), place(e.el), `${what}: ${e.path} was locked, yet its place changed`);
      }
      if (step.check) {
        await phase('check', async () => {
          const h: Hit = { dir, before: look, after: await lookAt(ctx), answer: got.value, run, settled: clipsSettled, jobs: keptJobsNow, pre };
          await step.check!(h);
        });
      }
      // a kind with no check of its own did what it says when it was taken and the file still compiles
      if (!rec.setup) c.hit++;
      await clipsSettled();
      const afterTracked = trackedNow(ctx);
      if (JSON.stringify(afterTracked) === JSON.stringify(beforeTracked)) continue;
      await phase('undo/redo', async () => {
        await run('undo', {});
        assert.deepEqual(trackedNow(ctx), beforeTracked, `${what}: undo did not put back the files before it`);
        await run('redo', {});
        assert.deepEqual(trackedNow(ctx), afterTracked, `${what}: redo did not bring the step back`);
      });
    }
  } catch (e) {
    if (o.keep) await release();
    throw Object.assign(e as Error, { ran });
  } finally {
    if (!o.keep) await release();
  }
  const taken = ran.length;
  if (!o.plan) assert.ok(taken >= total / 4, `seed ${seed}: only ${taken} of ${total} steps were made`);
  return { worst, ran, ...(o.keep ? { release } : {}) };
}
const rngFrom = (state: number) => {
  let s = state >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
};

/** The failure's signature: its kind and message with the numbers taken out, so a shorter sequence counts as the same
 * failure only when it fails the same way. */
const signature = (e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  return (
    (/\[([^\]]+)\]/.exec(m)?.[1] ?? '') +
    ' ' +
    m
      .replace(/^seed \d+ step \d+ /, '')
      .replace(/[\d.]+/g, 'N')
      .split('\n')[0]!
      .slice(0, 160)
  );
};

/** Cuts a failing walk down to a shortest sequence that still fails the same way (delta debugging over its steps),
 * writes it under out/tsx-ops-monkey/ and answers what to print. */
async function shrink(seed: number, error: Error & { ran?: Rec[] }): Promise<string> {
  const ran = error.ran ?? [];
  const want = signature(error);
  const fails = async (plan: Plan) => {
    counting = false;
    try {
      await walk(seed, { plan, quiet: true });
      return false;
    } catch (e) {
      return signature(e) === want;
    } finally {
      counting = true;
    }
  };
  let plan: Plan = ran.map(({ kind, setup, state }) => ({ kind, setup, state }));
  let tries = 0;
  let n = 2;
  while (plan.length >= 2 && tries < 150) {
    const size = Math.ceil(plan.length / n);
    let cut = false;
    for (let i = 0; i < plan.length && tries < 150; i += size) {
      const rest = [...plan.slice(0, i), ...plan.slice(i + size)];
      // the failing step stays last
      if (rest.at(-1) !== plan.at(-1)) continue;
      tries++;
      if (await fails(rest)) {
        plan = rest;
        n = Math.max(n - 1, 2);
        cut = true;
        break;
      }
    }
    if (!cut) {
      if (size === 1) break;
      n = Math.min(plan.length, n * 2);
    }
  }
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `seed-${seed}.json`);
  const steps = ran.length;
  const shown = plan.map((p) => ran.find((x) => x.state === p.state && x.kind === p.kind)!);
  fs.writeFileSync(file, JSON.stringify({ seed, failedAt: steps - 1, message: String(error.message).split('\n')[0], plan, steps: shown }, null, 2));
  return [
    `seed ${seed} failed at step ${steps - 1} of ${steps}`,
    `shortest sequence (${plan.length} steps, ${tries} tries):`,
    ...shown.map((s, k) => `  ${k}. [${s.kind}${s.setup ? ' setup' : ''}] ${s.op} ${JSON.stringify(s.input).slice(0, 200)}`),
    `replay it:   TSX_OPS_REPLAY=${path.relative(REPO, file)} node scripts/tests.ts fast test/tsx-ops-monkey.test.ts`,
    `replay all:  SEED=${seed} STEPS=${steps} node scripts/tests.ts fast test/tsx-ops-monkey.test.ts`,
  ].join('\n');
}

async function walkOrShrink(seed: number, steps = STEPS): Promise<Worst> {
  try {
    return (await walk(seed, { steps })).worst;
  } catch (e) {
    const how = await shrink(seed, e as Error & { ran?: Rec[] });
    delete (e as { ran?: Rec[] }).ran;
    console.error(how);
    throw new Error(`${(e as Error).message}\n${how}`, { cause: e });
  }
}

let all = noWorst();
const seeds = ONLY !== null ? [ONLY] : Array.from({ length: SEEDS }, (_, k) => k + 1);
if (REPLAY) {
  test(`replay ${REPLAY}`, async () => {
    const r = JSON.parse(fs.readFileSync(path.resolve(REPO, REPLAY), 'utf8')) as { seed: number; plan: Plan };
    await walk(r.seed, { plan: r.plan });
  });
} else
  for (const seed of seeds)
    test(`seed ${seed}: each operation on a TSX composition leaves a file that compiles and did what it says, or nothing changed; undo and redo step through`, async () => {
      const w = await walkOrShrink(seed);
      all = merge(all, w);
      console.log(`seed ${seed}: ${describe(w)}`);
    });

/** The coverage table: each kind's issue, how often it came up, ran, did what it says (a hit), was refused and why. */
function table(): string {
  const rows = KINDS.map((k) => {
    const c = TALLY[k.name]!;
    const why = Object.entries(c.why)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([w, n]) => `${n}× ${w}`)
      .join('; ');
    return `${k.group.padEnd(8)} ${k.name.padEnd(24)} drawn ${String(c.drawn).padStart(3)} setup ${String(c.setup).padStart(3)} taken ${String(c.taken).padStart(3)} hit ${String(c.hit).padStart(3)} refused ${String(c.refused).padStart(3)}${c.rewrote ? ` (${c.rewrote} wrote the file and put it back)` : ''}${why ? '  ' + why : ''}`;
  });
  return rows.join('\n') + `\nnote:frame frames kept ${FRAMES.kept}, none (no engine) ${FRAMES.none}`;
}
after(() => {
  if (process.env.TSX_OPS_TABLE !== '0')
    console.log(
      'TSX operation monkey, by kind:\n' +
        table() +
        '\nfirst operation of the process (warm-up, not counted): ' +
        (WARMUP[0] ?? 'none') +
        '\nall walks: ' +
        describe(all) +
        '\ntime by phase (ms): ' +
        JSON.stringify(Object.fromEntries(Object.entries(PHASES).map(([k, v]) => [k, Math.round(v)]))) +
        '\noperations by time: ' +
        Object.entries(OPS)
          .sort((a, b) => b[1].ms - a[1].ms)
          .slice(0, 14)
          .map(([k, o]) => `${k} ${o.n}× ${Math.round(o.ms)} ms, ${Math.round(o.cpu)} ms CPU (max ${Math.round(o.max)})`)
          .join(', '),
    );
});

// Every kind came up and did what it says at least once over the seeds (not only when the dice happened to land on it:
// the deck deals each kind once per round, and a kind not ready yet goes back after its setup).
if (!REPLAY && ONLY === null)
  test('every kind of the catalogue was taken and did what it says', () => {
    const missed = KINDS.filter((k) => !TALLY[k.name]!.hit).map((k) => `${k.name} (${JSON.stringify(TALLY[k.name])})`);
    assert.deepEqual(missed, [], 'kinds that never hit');
  });

// ------------------------------------------------------------------ memory, handles, timers, listeners, held entries
// What is watched is this test process (the one node:test runs the file in): every operation runs in it, as in the
// Studio's server. Its own stores are counted by their owners' counters: kept values (ops/memo.ts memoEntries),
// renderers' proxy queues (ops/proxy.ts proxyQueues), frames being kept (ops/registry/background.ts keptJobs), engines
// kept per project (ops/engine-session.ts keptEngines) and the GPU pool (poolState); timers by wrapping the globals
// (unref'd ones too), handles by getActiveResourcesInfo, listeners on process by name. Each must be back where it was.
// Limits, measured on an M-series Mac (Node 26.15, this file alone under the shared heavy-test lock, other machines'
// work still running): 4 warm walks, then 20 (seeds 1001–1020), after two full collections, three runs: the heap moved
// by −2.3, +2.6 and −2.1 MB, external by under 0.02 MB. A project kept in memory is about 0.4 MB of heap a walk (#1829),
// so 20 walks keeping theirs grow it by 8 MB: the heap cap of 4 MB sits above the noise and below that (and a kept walk
// is caught by its held entries first). Memory in use (inUse in test/tsx-ops/resources.ts) moved by −6 to 37 MB in seven runs,
// and no further over the next 40 walks; with 8 MB kept a walk outside the heap, 163 to 193 MB. On a 4-core Linux
// container it moved by −27 to 29 MB in five runs, and over 80 walks went down. Its cap is there to catch a native leak
// of a large buffer a walk, not drift.
const LIMITS: Limits = { heapMB: 4, nativeMB: 96, externalMB: 8 };

if (!REPLAY && ONLY === null)
  test('walking more seeds holds no more memory, handles, timers, listeners or entries than walking a few', async () => {
    const extra = Number(process.env.LEAK_SEEDS ?? 20);
    // the first walks compile and warm what every later one reuses; measured only after them
    for (let k = 0; k < 4; k++) await walkOrShrink(900 + k);
    const before = await held();
    let worst = noWorst();
    for (let k = 1; k <= extra; k++) worst = merge(worst, await walkOrShrink(1000 + k));
    const now = await held();
    console.log(`leak walks (${extra} seeds, 1001–${1000 + extra}): ${describe(worst)}`);
    console.log(`held before: ${JSON.stringify(before)}\nheld after:  ${JSON.stringify(now)}`);
    console.log(
      `heap ${(now.heapMB - before.heapMB).toFixed(2)} MB, in use ${(now.nativeMB - before.nativeMB).toFixed(1)} MB, external ${(now.externalMB - before.externalMB).toFixed(2)} MB`,
    );
    assert.deepEqual(kept(before, now, LIMITS), [], `after ${extra} walks`);
  });

// The check fails when a walk keeps what it made: a project never closed (its renderer's queue and its kept values), a
// timer left running (unref'd, so only the timer count sees it), a listener left on process, a frame still being kept,
// and memory held past the cap. Then everything is let go and the check passes again.
if (!REPLAY && ONLY === null)
  test('the leak check fails on walks that keep what they made', async () => {
    const before = await held();
    const open = await walk(4242, { keep: true, steps: 12 });
    const timer = setInterval(() => {}, 60_000).unref();
    const listener = () => {};
    process.on('warning', listener);
    let finish = () => {};
    keeping('a frame never finished', () => new Promise<void>((done) => (finish = done)));
    // about 4 × the heap cap of small objects, each its own
    const hoard = Array.from({ length: LIMITS.heapMB * 4 * 2 ** 14 }, (_, k) => ({ k, at: [k, k + 1] }));
    // and one and a half times the cap outside the heap, written to so it is really there
    let native: Buffer | null = Buffer.alloc(LIMITS.nativeMB * 1.5 * 2 ** 20, 1);
    const now = await held();
    assert.equal(native[0], 1);
    const found = kept(before, now, LIMITS);
    console.log('the leak check on walks that keep what they made:\n  ' + found.join('\n  '));
    for (const want of [
      /^heap grew/,
      /^memory in use grew/,
      /^external/,
      /^timers:/,
      /^process listeners warning/,
      /^held memo/,
      /^held proxyQueues/,
      /^held keptJobs/,
    ])
      assert.ok(
        found.some((x) => want.test(x)),
        `the check did not see ${want}: ${found.join('; ')}`,
      );
    clearInterval(timer);
    process.off('warning', listener);
    finish();
    await clipsSettled();
    hoard.length = 0;
    native = null;
    await open.release!();
    const back = await held();
    assert.deepEqual(
      kept(before, back, LIMITS).filter((x) => !x.startsWith('memory in use')),
      [],
      'what was kept, let go, still shows',
    );
  });
