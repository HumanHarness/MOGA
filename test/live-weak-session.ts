// A seeded collaboration session over a weak network (#2047): many copies of one project, several per account, edit
// layers, titles and keyframes while their links delay, reorder across copies, duplicate, cut, lose answers, go
// offline for long stretches and the room restarts (test/live-weak.ts). After each round the network calms; every copy
// must then have the room's project exactly, the room must have applied each change once, every layer a copy added and
// kept must be there and every layer it removed gone, every copy's own keyframes must be its last edit of them, and a
// copy joining cold must get the same project. A failure says how to replay it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatFile } from '../core/sync-patch.ts';
import * as history from '../ops/history.ts';
import { LiveSync } from '../ops/live-sync.ts';
import { LOG } from '../hub/room-store.ts';
import { F, memoryRoom, project, rng, snapshot, tick, ticking, write } from './live-room.ts';
import { CALM, spread, STORM, weakNet, type NetStats, type Weather } from './live-weak.ts';

type Seg = {
  prop: string;
  from?: number;
  to: number;
  at: number;
  dur?: number;
};
type Layer = { id: string; props: { x: number }; anim?: Seg[] };
type Comp = {
  meta: { title: string };
  scenes: { id: string; layers: Layer[] }[];
};
const start: Comp = {
  meta: { title: 'Weak' },
  scenes: [
    {
      id: 's1',
      layers: [
        { id: 'a', props: { x: 1 } },
        {
          id: 'card',
          props: { x: 0 },
          anim: [{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 1 }],
        },
      ],
    },
    { id: 's2', layers: [] },
  ],
};

export type Plan = {
  seed: number;
  copies: number;
  /** copies per account: copy i signs in as person p<i / perAccount> */
  perAccount: number;
  steps: number;
  /** rounds of steps, each ending calm and checked; minutes, when set, keeps adding rounds until that long */
  rounds: number;
  minutes?: number;
  /** how many applied changes the room keeps for a catch-up: a copy away for longer gets the whole state */
  keep?: number;
  /** the command that runs this plan's file, for the replay line */
  file: string;
};
export type Report = {
  copies: number;
  accounts: number;
  rounds: number;
  edits: number;
  rev: number;
  ms: number;
  /** ms from the network calming to every copy having the room's project, per round */
  recover: ReturnType<typeof spread>;
  answers: ReturnType<typeof spread>;
  /** heap bytes after the first and the last round (after a collection, with --expose-gc) */
  heap: { first: number; last: number };
  /** how the room answered hellos: the whole state, or a catch-up of the changes missed */
  joins: { state: number; catchup: number };
  said: { synced: number; waiting: number };
  net: Omit<NetStats, 'answers'>;
};

/** The replay line for a plan. */
export const replay = (p: Plan) =>
  `WEAK_SEED=${p.seed} WEAK_COPIES=${p.copies} WEAK_STEPS=${p.steps} WEAK_ROUNDS=${p.rounds}${p.keep ? ` WEAK_KEEP=${p.keep}` : ''} node --import ./test/home.ts --test ${p.file}`;

export async function weakSession(plan: Plan): Promise<Report> {
  const began = Date.now();
  const trace: string[] = [];
  const say = (s: string) => {
    trace.push(s);
    if (trace.length > 400) trace.splice(0, 100);
  };
  const random = rng(plan.seed);
  const room = memoryRoom('owner', plan.keep ?? LOG, 'org_team');
  const net = weakNet(room, (i) => rng((plan.seed * 7919 + i * 104729) >>> 0), say);
  const copies: LiveSync[] = [];
  const recover: number[] = [];
  const heap: number[] = [];
  /** each copy's last number the room applied */
  const last = new Map<string, number>();
  let edits = 0;
  let rounds = 0;
  /** how often a copy with keyframes of its own said everything of it is in the room, and how often that it is not */
  const said = { synced: 0, waiting: 0 };
  const token = (i: number) => `person:p${Math.floor(i / plan.perAccount)}`;
  const join = (i: number, files: Record<string, unknown>) => {
    const dir = project(files);
    const c = new LiveSync(dir, 'room-weak', {
      token: () => token(i),
      connect: net.connect(i, token(i)),
      gather: i % 3 === 0 ? 0 : 30,
      answerMs: 500,
      device: { id: `d${i}`, name: `d${i}` },
      lock: (fn) => history.exclusiveAfter(dir, fn),
    });
    return c.start();
  };
  /** Oracles: layer id -> the copy that added it and keeps it; layers removed by their copy; each copy's keyframes. */
  const added = new Map<string, number>();
  const removed = new Set<string>();
  const keys = new Map<number, Seg[]>();
  let n = 0;
  const edit = (k: number, step: number) => {
    const c = copies[k]!;
    // a copy still joining has no project to edit yet
    if (c.status().joining || !fs.existsSync(path.join(c.dir, F))) return;
    return history.exclusiveDir(c.dir, () => {
      const comp = JSON.parse(fs.readFileSync(path.join(c.dir, F), 'utf8')) as Comp;
      const scene = comp.scenes[Math.floor(random() * comp.scenes.length)]!;
      const card = comp.scenes.flatMap((s) => s.layers).find((l) => l.id === 'card')!;
      const op = random();
      // a long session keeps the project's size steady: past a few layers per copy, an add removes one instead
      const crowded = added.size > 2 * copies.length + 20;
      if (op < 0.2 && !crowded) {
        const id = `n${++n}`;
        say(`copy ${k} adds ${id}`);
        scene.layers.push({ id, props: { x: n } });
        added.set(id, k);
      } else if (op < 0.3) {
        const mine = scene.layers.filter((l) => added.get(l.id) === k);
        if (!mine.length) return;
        const l = mine[Math.floor(random() * mine.length)]!;
        say(`copy ${k} removes ${l.id}`);
        scene.layers = scene.layers.filter((x) => x !== l);
        added.delete(l.id);
        removed.add(l.id);
      } else if (op < 0.38) scene.layers.reverse();
      else if (op < 0.55) {
        const l = scene.layers[Math.floor(random() * scene.layers.length)];
        if (!l) return;
        l.props.x = Math.floor(random() * 1000);
      } else if (op < 0.6) comp.meta.title = `t${step}`;
      else {
        // keyframes: this copy's own value (k<copy>) most of the time, else a value every copy keys
        const prop = op < 0.85 ? `k${k}` : 'opacity';
        const segs: Seg[] =
          random() < 0.15
            ? []
            : [
                {
                  prop,
                  from: 0,
                  to: ++n,
                  at: Math.floor(random() * 3),
                  dur: 1,
                },
              ];
        if (segs.length && random() < 0.3) segs.push({ prop, to: ++n, at: 2 });
        card.anim = [...(card.anim ?? []).filter((g) => g.prop !== prop), ...segs];
        if (!card.anim.length) delete card.anim;
        if (prop !== 'opacity') keys.set(k, segs);
      }
      edits++;
      write(c, F, comp);
    });
  };

  const roomFiles = () => Object.fromEntries(Object.entries(room.saved.files).map(([f, v]) => [f, formatFile(f, v)]));
  const differs = (c: LiveSync, want: Record<string, string>) => {
    const got = snapshot(c.dir);
    return [...new Set([...Object.keys(got), ...Object.keys(want)])].filter((f) => got[f] !== want[f]);
  };
  /** Waits until the network is quiet and every copy has the room's project, twice in a row. */
  const calm = async (all: LiveSync[]) => {
    const t0 = Date.now();
    const deadline = t0 + 60_000 + all.length * 1000;
    let agreed = 0;
    while (agreed < 2) {
      for (let i = 0; i < 8; i++) await tick();
      const want = roomFiles();
      const ok =
        net.quiet && room.saved.rev > 0 && all.every((c) => c.status().state === 'live' && c.status().rev === room.saved.rev && !differs(c, want).length);
      agreed = ok ? agreed + 1 : 0;
      if (Date.now() > deadline) {
        const bad = all
          .map((c, i) => ({ i, status: c.status(), files: differs(c, want) }))
          .filter((x) => x.status.state !== 'live' || x.status.rev !== room.saved.rev || x.files.length);
        assert.fail(`copies never reached the room's project (rev ${room.saved.rev}, quiet ${net.quiet}): ${JSON.stringify(bad.slice(0, 5))}`);
      }
      if (ok) await ticking(Promise.all(all.map((c) => c.idle())));
    }
    return Date.now() - t0;
  };

  try {
    copies.push(join(0, { 'moga.json': { name: 'Weak' }, [F]: start }));
    await calm(copies);
    net.weather = STORM;
    for (let i = 1; i < plan.copies; i++) copies.push(join(i, { 'moga.json': { name: 'empty' } }));
    const away = new Map<number, number>(); // copy -> the step its network comes back
    for (let round = 0; round < plan.rounds || (plan.minutes && Date.now() - began < plan.minutes * 60_000); round++) {
      rounds++;
      const weather: Weather = {
        ...STORM,
        jitter: STORM.jitter * (0.5 + random()),
        dupe: STORM.dupe * random() * 2,
      };
      net.weather = weather;
      say(`round ${round}`);
      // each round: the room restarts once, and one copy is away for most of it (a long offline stretch)
      const restartAt = Math.floor(random() * plan.steps);
      const long = Math.floor(random() * copies.length);
      for (let step = 0; step < plan.steps; step++) {
        for (const [k, back] of away)
          if (back <= step) {
            net.partition(k, false);
            away.delete(k);
          }
        if (step === restartAt) net.restart();
        if (step === 1) {
          away.set(long, plan.steps);
          net.partition(long, true);
        }
        const k = Math.floor(random() * copies.length);
        const x = random();
        if (x < 0.04) net.cut(k);
        else if (x < 0.1 && !away.has(k)) {
          away.set(k, step + 1 + Math.floor(random() * 8));
          net.partition(k, true);
        } else {
          say(`edit ${k}`);
          await ticking(Promise.resolve(edit(k, step)));
        }
        const wait = Math.floor(random() * 4);
        for (let i = 0; i < wait; i++) await tick();
        honest();
      }
      for (const k of away.keys()) net.partition(k, false);
      away.clear();
      net.weather = CALM;
      recover.push(await calm(copies));
      net.forget();
      check();
      // with --expose-gc: the heap after each round, to tell a leak from garbage not yet collected
      (globalThis as { gc?: () => void }).gc?.();
      heap.push(process.memoryUsage().heapUsed);
    }
    // a copy joining cold gets the room's project
    const fresh = join(plan.copies, {});
    try {
      await calm([...copies, fresh]);
    } finally {
      fresh.stop();
    }
    return {
      copies: plan.copies,
      accounts: Math.ceil(plan.copies / plan.perAccount),
      rounds,
      edits,
      rev: room.saved.rev,
      ms: Date.now() - began,
      recover: spread(recover),
      answers: spread(net.stats.answers),
      heap: { first: heap[0] ?? 0, last: heap.at(-1) ?? 0 },
      joins: {
        state: room.joins.filter((j) => j === 'state').length,
        catchup: room.joins.filter((j) => j === 'catchup').length,
      },
      said,
      net: { ...net.stats, answers: undefined } as Omit<NetStats, 'answers'>,
    };
  } catch (cause) {
    throw new Error(`replay: ${replay(plan)}\n${trace.slice(-80).join('\n')}`, {
      cause,
    });
  } finally {
    net.stop();
    for (const c of copies) c.stop();
  }

  /** The keyframes only copy k writes, as the room has them. */
  function ownKeys(k: number): Seg[] {
    const layers = (room.saved.files[F] as Comp).scenes.flatMap((s) => s.layers);
    return (layers.find((l) => l.id === 'card')!.anim ?? []).filter((g) => g.prop === `k${k}`);
  }

  /** A copy says it is synced (live, nothing pending or unconfirmed: ops/live-report.ts) only once the room has its last
   * edit, at every step of the storm (formal/sync/Status.tla Honest). */
  function honest() {
    for (const [k, segs] of keys) {
      const s = copies[k]!.status();
      const synced = s.state === 'live' && !s.pending?.length && !s.unconfirmed?.length;
      said[synced ? 'synced' : 'waiting']++;
      if (synced) assert.deepEqual(ownKeys(k), segs, `copy ${k} says it is synced, and the room lacks its last edit`);
    }
  }

  function check() {
    // each copy's numbers rise in the order the room applied them: a number again is a change applied twice. What
    // was checked is let go, so a session of hours keeps no list of every change
    const round = room.applied.splice(0);
    for (const a of round) {
      assert.ok(a.seq > (last.get(a.by) ?? 0), `the room applied ${a.by}:${a.seq} twice or out of order`);
      last.set(a.by, a.seq);
    }
    const comp = room.saved.files[F] as Comp;
    const layers = comp.scenes.flatMap((s) => s.layers);
    const ids = new Set(layers.map((l) => l.id));
    assert.deepEqual(
      [...added.keys()].filter((id) => !ids.has(id)),
      [],
      'layers added and kept are gone',
    );
    const back = [...removed].filter((id) => ids.has(id));
    const told = round.flatMap((a) =>
      a.changes
        .filter((c) => back.some((id) => JSON.stringify(c).includes(`"${id}"`) || c.path.includes(`#${id}`)))
        .map((c) => `${a.rev} ${a.by}:${a.seq} ${JSON.stringify(c)}`),
    );
    assert.deepEqual(back, [], `layers removed are back\n${told.join('\n')}`);
    for (const [k, segs] of keys) assert.deepEqual(ownKeys(k), segs, `copy ${k}'s keyframes are not its last edit`);
  }
}
