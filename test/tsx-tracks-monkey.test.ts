// The timeline operations on a track composition written in TSX under random sequences (issue 1863; docs/decisions/
// timeline.md §4 and §8): every action of a track composition, with inputs picked from the file as it is now, as the
// Studio or an agent sends them. After every step: one that was refused left the file as it was; one that was taken left
// a file the compiler takes with no error, in its canonical layout, where every clip is on a track and only tracks are
// drawn straight in the composition (I4), no two clips of a track overlap and each track's clips are written in time
// order (I5), ids are unique in the composition (I2), a ripple or an insert kept the order of what it moved and left the
// other `sync={false}` tracks alone (I6), and nothing on a track that was locked changed (I7); undo puts back the file
// before the step and redo the one after. Seeded, so a failing seed replays (SEED=7 runs that one alone); SEEDS=20
// STEPS=80 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { forgetMemos } from '../ops/memo.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { lanes, overlapIn, type Lane } from '../core/tsx-tracks.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import type { Lint } from '../core/chat-rpc.ts';

const SEEDS = Number(process.env.SEEDS ?? 4);
const STEPS = Number(process.env.STEPS ?? 40);
const ONLY = process.env.SEED === undefined ? null : Number(process.env.SEED);

const SOURCE = `export default (
  <Composition id="film" timeline="tracks" width={1280} height={720} fps={30} duration={12}>
    <Track id="main">
      <Video id="a" src="media/a.mp4" start={0} duration={4} offset={0} />
      <Video id="b" src="media/a.mp4" start={4} duration={4} offset={10} />
      <Rect id="c" w={100} h={100} x={640} y={360} fill="#ffffff" start={8} duration={2} />
    </Track>
    <Track id="titles" sync={false}>
      <Text id="t1" text="Hi" x={640} y={360} size={48} start={5} duration={2} />
    </Track>
    <Track id="music" locked={true}>
      <Audio id="m" src="media/m.mp3" start={0} duration={3} />
    </Track>
    <Track id="voice">
      <Audio id="vo" src="media/vo.wav" start={6} duration={2} />
    </Track>
  </Composition>
);
`;

const random = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
};

type Step = { op: string; input: Record<string, unknown> };
const RIPPLES = (s: Step) => !!(s.input.ripple || s.input.insert);

/** A step picked from the file as it is: a timeline action of a track composition, naming what is there. */
function pickStep(r: () => number, tree: TsxTree): Step {
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
  const ls = lanes(tree);
  const clips = ls.flatMap((l) => l.clips);
  const clip = clips.length ? pick(clips).id : 'a';
  const track = ls.length ? pick(ls).id : 'main';
  const videos = tree.root[0]!.children.flatMap((t) => t.children.filter((c) => c.tag === 'Video').map((c) => c.id));
  const plays = tree.root[0]!.children.flatMap((t) => t.children.filter((c) => c.tag === 'Video' || c.tag === 'Audio'));
  const land = () => pick<Record<string, boolean>>([{}, { overwrite: true }, { insert: true }]);
  const steps: (() => Step)[] = [
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 120 - 60), ...land() } }),
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 60 - 30), track, ...land() } }),
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 60 - 30), newTrack: Math.floor(r() * (ls.length + 1)) } }),
    () => ({ op: 'trim_elements', input: { elements: [clip], edge: pick(['head', 'tail']), by: Math.round(r() * 60 - 30) + 'f', ripple: r() < 0.6 } }),
    () => ({ op: 'split_element', input: { element: clip, at: +(r() * 12).toFixed(2) } }),
    () => ({ op: 'delete_elements', input: { elements: [clip], ripple: r() < 0.6 } }),
    () => ({ op: 'add_elements', input: { items: [{ kind: pick(['text', 'shape']) }], start: +(r() * 10).toFixed(2), end: 12, track, ...land() } }),
    () => {
      const start = +(r() * 10).toFixed(2);
      return { op: 'add_elements', input: { items: [{ kind: 'shape' }], start, end: start + 1 + Math.round(r() * 2) } };
    },
    () => ({
      op: 'paste_elements',
      input: {
        elements: [clip],
        at: +(r() * 10).toFixed(2),
        ...pick<Record<string, unknown>>([{}, { free: true }, { overwrite: true, track }, { insert: true }]),
      },
    }),
    () => ({ op: 'add_track', input: { at: Math.floor(r() * (ls.length + 1)) } }),
    () => ({ op: 'move_track', input: { track, to: Math.floor(r() * ls.length) } }),
    () => ({ op: 'delete_track', input: { track } }),
    () => ({ op: 'close_gaps', input: { track, ...(r() < 0.5 ? { at: +(r() * 12).toFixed(2) } : {}) } }),
    () => ({ op: 'set_track', input: { tracks: [track], [pick(['off', 'solo', 'muted', 'locked', 'sync'])]: r() < 0.5 } }),
    () => ({ op: 'separate_audio', input: { elements: [videos.length ? pick(videos) : clip] } }),
    () => ({ op: 'slip_elements', input: { elements: [clip], by: Math.round(r() * 20 - 10) } }),
    () => ({ op: 'set_param', input: { element: clip, name: 'opacity', value: +r().toFixed(2) } }),
    () => {
      // stretches of a clip's source from about where it plays, which may touch, overlap or run past it (issue 1865)
      const one = plays.length ? pick(plays) : null;
      const offset = Number(one?.attrs.offset?.replace(/[{}]/g, '') ?? 0) || 0;
      const ranges = Array.from({ length: 1 + Math.floor(r() * 3) }, () => {
        const from = +(offset - 0.5 + r() * 4).toFixed(2);
        return { from, to: +(from + 0.1 + r() * 1.5).toFixed(2) };
      });
      return { op: 'cut', input: { clip: one?.id ?? clip, ranges, ripple: r() < 0.7 } };
    },
  ];
  return pick(steps)();
}

const tracksOf = (t: TsxTree) => new Map(t.root[0]!.children.filter((c) => c.tag === 'Track').map((c) => [c.id, c]));
/** A track's clips as the file writes them, attributes in one order. */
const written = (el: TsxEl | undefined) =>
  JSON.stringify(el?.children.map((c) => [c.id, c.tag, Object.entries(c.attrs).sort(([x], [y]) => (x < y ? -1 : 1))]) ?? null);

/** I2, I4, I5: what every track composition keeps. */
function invariants(tree: TsxTree, what: string) {
  const root = tree.root[0]!;
  assert.equal(root.attrs.timeline, '"tracks"', `${what}: no longer a track composition`);
  for (const c of root.children)
    assert.ok(['Track', 'Note', 'Section', 'Marker'].includes(c.tag), `${what}: \`${c.id}\` is drawn straight in the composition (I4)`);
  const ids: string[] = [];
  for (const t of root.children.filter((c) => c.tag === 'Track')) for (const c of t.children) ids.push(c.id);
  assert.equal(new Set(ids).size, ids.length, `${what}: two clips share an id (I2): ${ids.join(', ')}`);
  assert.equal(overlapIn(tree), null, `${what}: clips overlap (I5)`);
  for (const l of lanes(tree)) {
    const order = tracksOf(tree)
      .get(l.id)!
      .children.map((c) => c.id);
    assert.deepEqual(
      order,
      l.clips.map((c) => c.id),
      `${what}: ${l.id}'s clips are not written in time order`,
    );
  }
}

/** I6 and I7 across one step taken. */
function across(before: TsxTree, after: TsxTree, step: Step, what: string) {
  const was = tracksOf(before);
  const now = tracksOf(after);
  const ls = lanes(before);
  // I7: nothing on a locked track changes (set_track may unlock it, which changes nothing on it)
  for (const l of ls.filter((x) => x.locked))
    assert.equal(written(now.get(l.id)), written(was.get(l.id)), `${what}: ${l.id} was locked, yet what is on it changed (I7)`);
  if (!RIPPLES(step)) return;
  // the tracks the step names: the clips' own and the one it goes to
  const named = new Set<string>();
  for (const id of [...((step.input.elements as string[]) ?? []), step.input.element as string, step.input.clip as string]) {
    const l = ls.find((x: Lane) => x.clips.some((c) => c.id === id));
    if (l) named.add(l.id);
  }
  if (typeof step.input.track === 'string') named.add(step.input.track);
  const add = step.op === 'add_elements' && step.input.track === undefined;
  for (const l of ls) {
    // I6: a track that does not sync is left alone, unless it is the one edited
    if (!l.sync && !named.has(l.id) && !add) assert.equal(written(now.get(l.id)), written(was.get(l.id)), `${what}: ${l.id} does not sync, yet it moved (I6)`);
    // I6: what a ripple or an insert moves keeps its order in time
    const then = lanes(after).find((x) => x.id === l.id);
    if (!then) continue;
    const stayed = l.clips.filter((c) => then.clips.some((d) => d.id === c.id)).map((c) => c.id);
    const order = then.clips.filter((c) => stayed.includes(c.id)).map((c) => c.id);
    if (step.op !== 'move_elements') assert.deepEqual(order, stayed, `${what}: ${l.id}'s clips changed order (I6)`);
  }
}

async function walk(seed: number) {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, printTsx(parseTsx(SOURCE)));
  const ctx = createContext(dir);
  const r = random(seed);
  const read = () => fs.readFileSync(file, 'utf8');
  const ran: string[] = [];
  try {
    for (let k = 0; k < STEPS; k++) {
      const before = read();
      const step = pickStep(r, parseTsx(before));
      const what = `seed ${seed} step ${k}: ${step.op} ${JSON.stringify(step.input)}`;
      let taken = true;
      try {
        await registry.run(step.op, { composition: 'film', ...step.input }, ctx);
      } catch {
        taken = false;
      }
      const after = read();
      if (!taken) {
        assert.equal(after, before, `${what}: refused, yet the file changed`);
        continue;
      }
      ran.push(step.op, ...['overwrite', 'insert', 'ripple', 'free'].filter((k) => step.input[k] === true && after !== before));
      assert.equal(printTsx(parseTsx(after)), after, `${what}: not in the canonical layout`);
      const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as Lint;
      assert.deepEqual(
        lint.issues.filter((x) => x.severity === 'error'),
        [],
        `${what}: the file does not compile\n${after}`,
      );
      invariants(parseTsx(after), what);
      across(parseTsx(before), parseTsx(after), step, what);
      if (after === before) continue;
      await registry.run('undo', {}, ctx);
      assert.equal(read(), before, `${what}: undo did not put back the file before it`);
      await registry.run('redo', {}, ctx);
      assert.equal(read(), after, `${what}: redo did not bring the step back`);
    }
  } finally {
    await ctx.renderer.close();
    forgetMemos(dir);
  }
  assert.ok(
    new Set(ran).size >= 4 && ran.length >= STEPS / 4,
    `seed ${seed}: only ${ran.length} of ${STEPS} steps were taken (${[...new Set(ran)].join(', ')})`,
  );
  return new Set(ran);
}

const seen = new Set<string>();
for (let seed = 1; seed <= SEEDS; seed++) {
  if (ONLY !== null && seed !== ONLY) continue;
  test(`seed ${seed}: each timeline action on a track composition keeps I2 and I4 to I7, or changes nothing`, async () => {
    for (const op of await walk(seed)) seen.add(op);
  });
}

// the walks reach the operations they are for: a catalogue entry that is always refused tests nothing
if (ONLY === null)
  test('the walks take every kind of step', () => {
    for (const op of [
      'move_elements',
      'trim_elements',
      'delete_elements',
      'add_elements',
      'paste_elements',
      'add_track',
      'set_track',
      'overwrite',
      'insert',
      'ripple',
    ])
      assert.ok(seen.has(op), `no walk took a ${op}`);
  });
