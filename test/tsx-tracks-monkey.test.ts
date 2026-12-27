// The timeline operations on a track composition written in TSX under random sequences (issue 1863; docs/decisions/
// timeline.md §4 and §8): every action of a track composition, with inputs picked from the file as it is now, as the
// Studio or an agent sends them. After every step: one that was refused left the file as it was; one that was taken left
// a file the compiler takes with no error, in its canonical layout, where every clip is on a track and only tracks are
// drawn straight in the composition (I4), no two clips of a track overlap and each track's clips are written in time
// order (I5), ids are unique in the composition (I2), a ripple or an insert kept the order of what it moved and left the
// other `sync={false}` tracks alone (I6), a splice on a clip's own track (its lower half) kept the rest of the track in
// order and holding as much, and nothing on a track that was locked changed (I7), nor the place of a clip locked itself
// (#1844); undo puts back the file
// before the step and redo the one after. Keyframes too (issue 2163): set at the playhead, dragged, copied, pasted,
// eased and deleted on a picked clip's keyframe rows, before its start or past its end as well (as in After Effects:
// they still shape the value it shows). A keyframe edit changes no clip's place, and keyframes travel with the clip a
// move takes. Seeded, so a failing seed replays (SEED=7 runs that one alone); SEEDS=20
// STEPS=80 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { checkpoint, head } from '../ops/history.ts';
import { forgetMemos } from '../ops/memo.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { lanes, overlapIn, type Lane } from '../core/tsx-tracks.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import type { Lint } from '../core/chat-rpc.ts';
import { tsxTimelineRows } from '../ops/registry/tsx-rows.ts';
import { laneEnd, pageFrom } from '../studio/features/timeline-zoom.ts';
import { valueOf } from '../core/tsx-values.ts';

// six: with fewer, a change to how one step lands can leave a kind of step untaken in every walk
const SEEDS = Number(process.env.SEEDS ?? 6);
const STEPS = Number(process.env.STEPS ?? 40);
const ONLY = process.env.SEED === undefined ? null : Number(process.env.SEED);

const SOURCE = `export default (
  <Composition id="film" timeline="tracks" width={1280} height={720} fps={30} duration={12}>
    <Track id="main">
      <Video id="a" src="media/a.mp4" start={0} duration={4} offset={0} />
      <Video id="b" src="media/a.mp4" start={4} duration={4} offset={10} />
      <Rect id="c" w={100} h={100} x={640} y={360} fill="#ffffff" opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} start={8} duration={2} />
    </Track>
    <Track id="titles" sync={false}>
      <Text id="t1" text="Hi" x={640} y={360} size={48} scale={[{ at: 0.5, value: 1 }, { at: 1.5, value: 1.2 }]} start={5} duration={2} />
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
const KEYS = new Set(['move_keyframes', 'paste_keyframes', 'delete_keyframes', 'ease_keyframes']);
/** The values a clip has keyframes on, each with its stops (seconds from the clip's start). */
function keysOf(el: TsxEl): { attr: string; at: number[] }[] {
  return Object.entries(el.attrs).flatMap(([attr, src]) => {
    const v = valueOf(src, 30);
    return v.kind === 'keys' ? [{ attr, at: v.stops.map((s) => s.at) }] : [];
  });
}
const secs = (src: string | undefined) => Number(src?.replace(/[{}]/g, '') ?? 0) || 0;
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
  // what a clip's halves send: the upper half overwrites, the lower half extracts and splices in, on its own track too
  const halves = () =>
    pick<Record<string, boolean>>([
      { overwrite: true, ripple: true },
      { insert: true, ripple: true },
    ]);
  const own = ls.find((l) => l.clips.some((c) => c.id === clip))?.id ?? track;
  const steps: (() => Step)[] = [
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 120 - 60), ...land() } }),
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 60 - 30), track, ...land() } }),
    // twice: the walks are short, and a splice on its own track is the move that most needs walking
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 240 - 120), ...pick([{}, { track: own }]), ...halves() } }),
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 240 - 120), ...pick([{}, { track: own }]), ...halves() } }),
    () => ({ op: 'move_elements', input: { elements: [clip], by: Math.round(r() * 240 - 120), track, ...halves() } }),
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
    () => ({ op: 'insert_gap', input: { at: +(r() * 12).toFixed(2), length: pick([1, '1f', 0.5]), ...(r() < 0.5 ? { track } : {}) } }),
    () => ({ op: 'set_track', input: { tracks: [track], [pick(['off', 'solo', 'muted', 'locked', 'sync'])]: r() < 0.5 } }),
    () => ({ op: 'set_layers', input: { elements: [clip], locked: r() < 0.5 } }),
    () => ({ op: 'separate_audio', input: { elements: [videos.length ? pick(videos) : clip] } }),
    () => ({ op: 'slip_elements', input: { elements: [clip], by: Math.round(r() * 20 - 10) } }),
    () => ({ op: 'set_param', input: { element: clip, name: 'opacity', value: +r().toFixed(2) } }),
    // keyframes on a clip's keyframe rows: set at the playhead (anywhere from a second before it starts to a second
    // after it ends), dragged or copied by frames, pasted, eased and deleted
    () => {
      const one = clips.length ? pick(clips) : null;
      const el = one ? tree.root[0]!.children.flatMap((t) => t.children).find((c) => c.id === one.id) : null;
      const dur = secs(el?.attrs.duration) || 2;
      const t = +(r() * (dur + 2) - 1).toFixed(2);
      return { op: 'set_param', input: { element: one?.id ?? clip, name: pick(['opacity', 'scale', 'x']), t, value: +(r() * 2).toFixed(2) } };
    },
    ...[0, 1, 2, 3, 4].map(() => () => keyStep(r, tree, pick)),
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

/** A keyframe edit on a keyed clip's keyframe, as the Studio sends it. */
function keyStep(r: () => number, tree: TsxTree, pick: <T>(xs: T[]) => T): Step {
  const keyed = tree.root[0]!.children.flatMap((t) => t.children).flatMap((el) => keysOf(el).map((k) => ({ el, ...k })));
  if (!keyed.length) return { op: 'delete_keyframes', input: { keys: [{ element: 'c', value: 'opacity', t: 0 }] } };
  const k = pick(keyed);
  const at = pick(k.at);
  const key = { element: k.el.id, value: k.attr, t: at };
  const start = secs(k.el.attrs.start);
  switch (pick(['move', 'move', 'copy', 'paste', 'ease', 'delete'])) {
    case 'move':
      // far enough, now and then, to go before the clip's start or past its end
      return { op: 'move_keyframes', input: { keys: [key], by: Math.round(r() * 160 - 80) } };
    case 'copy':
      return { op: 'move_keyframes', input: { keys: [key], by: pick([-45, -12, 9, 40]), copy: true } };
    case 'paste': {
      const v = valueOf(k.el.attrs[k.attr]!, 30);
      const stop = v.kind === 'keys' ? v.stops.find((s) => s.at === at) : undefined;
      return {
        op: 'paste_keyframes',
        input: { at: +(start + at + r() * 4 - 2).toFixed(2), keys: [{ element: k.el.id, value: k.attr, t: start + at, v: stop?.value ?? 1 }] },
      };
    }
    case 'ease':
      return { op: 'ease_keyframes', input: { keys: [key], ease: pick<string | number[]>(['linear', 'hold', [0.2, 0, 0, 1]]) } };
    default:
      return { op: 'delete_keyframes', input: { keys: [key] } };
  }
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

/** How many keyframes sit before their clip's start or past its end. */
const outside = (clips: Map<string, TsxEl>) =>
  [...clips.values()].reduce((n, c) => {
    const dur = secs(c.attrs.duration);
    return n + keysOf(c).reduce((m, k) => m + k.at.filter((t) => t < -1e-6 || (dur > 0 && t > dur + 1e-6)).length, 0);
  }, 0);
const clipsOf = (t: TsxTree) => new Map(t.root[0]!.children.flatMap((x) => x.children).map((c) => [c.id, c]));
/** What keyframe edits keep: they change no clip's place; a keyframe moved lands as many frames over, before its clip's
 * start or past its end too; and keyframes travel with the clips a move takes. Whether a keyframe now sits outside its
 * clip that did not before, for the walks to show they reach it. */
function keysAcross(before: TsxTree, after: TsxTree, step: Step, what: string): boolean {
  const was = clipsOf(before);
  const now = clipsOf(after);
  if (KEYS.has(step.op) || (step.op === 'set_param' && step.input.t !== undefined))
    for (const [id, c] of now) {
      const b = was.get(id);
      assert.ok(b, `${what}: a keyframe edit made clip ${id}`);
      for (const a of ['start', 'duration', 'offset']) assert.equal(c.attrs[a], b.attrs[a], `${what}: a keyframe edit moved clip ${id}'s ${a}`);
    }
  if (step.op === 'move_keyframes') {
    const [k] = step.input.keys as { element: string; value: string; t: number }[];
    const ats = keysOf(now.get(k!.element)!).find((x) => x.attr === k!.value)?.at ?? [];
    const to = k!.t + (step.input.by as number) / 30;
    assert.ok(
      ats.some((t) => Math.abs(t - to) < 1e-3),
      `${what}: the keyframe did not land at ${to.toFixed(3)} s (${ats.join(', ')})`,
    );
  }
  if (step.op === 'move_elements' && !step.input.overwrite && !step.input.insert)
    for (const id of step.input.elements as string[]) {
      const b = was.get(id);
      const c = now.get(id);
      if (b && c) assert.deepEqual(keysOf(c), keysOf(b), `${what}: ${id}'s keyframes did not travel with it`);
    }
  return outside(now) > outside(was);
}

/** A move with insert and ripple that keeps its clip on its own track: an extract and a splice-in on one track. */
function splicesHome(step: Step, ls: Lane[]): boolean {
  if (step.op !== 'move_elements' || !step.input.insert || !step.input.ripple) return false;
  const id = (step.input.elements as string[])[0];
  const own = ls.find((l) => l.clips.some((c) => c.id === id))?.id;
  return step.input.track === undefined || step.input.track === own;
}

/** I6 and I7 across one step taken. */
function across(before: TsxTree, after: TsxTree, step: Step, what: string) {
  const was = tracksOf(before);
  const now = tracksOf(after);
  const ls = lanes(before);
  // I7: nothing on a locked track changes (set_track may unlock it, which changes nothing on it)
  for (const l of ls.filter((x) => x.locked))
    assert.equal(written(now.get(l.id)), written(was.get(l.id)), `${what}: ${l.id} was locked, yet what is on it changed (I7)`);
  // #1844: a clip locked itself keeps its place: its track, start, end and where its source plays from
  const placeOf = (t: TsxTree, id: string) => {
    const l = lanes(t).find((x) => x.clips.some((c) => c.id === id));
    const c = l?.clips.find((x) => x.id === id);
    const el = t.root[0]!.children.flatMap((x) => x.children).find((x) => x.id === id);
    return c && [l!.id, c.from, c.to, el?.attrs.offset ?? null];
  };
  for (const c of ls.flatMap((l) => l.clips).filter((x) => x.locked))
    assert.deepEqual(placeOf(after, c.id), placeOf(before, c.id), `${what}: ${c.id} was locked, yet its place changed`);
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
    // a splice on the clip's own track (its lower half): the rest of the track keeps its order and what it fills
    if (splicesHome(step, ls) && named.has(l.id) && then) {
      const moved = new Set(step.input.elements as string[]);
      assert.deepEqual(
        order.filter((id) => !moved.has(id)),
        stayed.filter((id) => !moved.has(id)),
        `${what}: ${l.id}'s other clips changed order in a splice`,
      );
      const filled = (cs: Lane['clips']) => cs.reduce((n, c) => n + c.to - c.from, 0);
      assert.equal(filled(then.clips), filled(l.clips), `${what}: a splice on ${l.id} changed how much it holds`);
    }
  }
}

/** A step's input with the clip called `id` named by its path on its track. */
function byPath(input: Step['input'], id: string, tree: TsxTree): Step['input'] {
  const track = lanes(tree).find((l) => l.clips.some((c) => c.id === id))?.id;
  const named = (v: unknown): unknown =>
    v === id && track
      ? `${track}/${id}`
      : Array.isArray(v)
        ? v.map(named)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'track' || k === 'tracks' ? x : named(x)]))
          : v;
  return named(input) as Step['input'];
}

async function walk(seed: number) {
  const dir = tmpProject();
  // the files the film names, and those a step of the walk gives it
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  for (const f of ['a.mp4', 'm.mp3', 'vo.wav', `other-${seed}.mp4`]) fs.writeFileSync(path.join(dir, 'media', f), f);
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  // half the walks have a clip named as the composition is, whose bare id names both: it is called by its path, as the
  // Studio calls every clip, and what goes into the composition itself still finds it
  const root = seed % 2 ? 'film' : 'b';
  fs.writeFileSync(file, printTsx(parseTsx(SOURCE.replace('id="film"', `id="${root}"`))));
  const ctx = createContext(dir);
  const r = random(seed);
  // View gestures have their own stream so adding one keeps old edit seeds replayable.
  const gesture = random(seed + 1000);
  let from = 0;
  const read = () => fs.readFileSync(file, 'utf8');
  const ran: string[] = [];
  try {
    // Change only the video source between press and release, preserving every clock.
    // The same overwrite with a fresh base must work, so a blanket refusal cannot pass.
    const target = seed % 2 ? 'a' : 'b';
    const original = read();
    const old = checkpoint(ctx.project);
    const changed = parseTsx(original);
    const video = changed.root[0]!.children[0]!.children.find((e) => e.id === target)!;
    video.attrs.src = JSON.stringify(`media/other-${seed}.mp4`);
    fs.writeFileSync(file, printTsx(changed));
    const fresh = checkpoint(ctx.project);
    const current = read();
    const input = { composition: 'film', elements: ['main/b'], by: -1 - Math.floor(random(seed * 2354)() * 120), overwrite: true };
    await assert.rejects(registry.run('move_elements', { ...input, base: old }, ctx), { code: 'timeline/changed' });
    assert.equal(head(ctx.project)?.id, fresh);
    assert.equal(read(), current);
    await registry.run('move_elements', { ...input, base: fresh }, ctx);
    assert.notEqual(read(), current);
    ran.push(target === 'a' ? 'target-source' : 'moving-source');
    await registry.run('undo', {}, ctx);
    assert.equal(read(), current);
    fs.writeFileSync(file, original);
    checkpoint(ctx.project);
    for (let k = 0; k < STEPS; k++) {
      const before = read();
      const step = pickStep(r, parseTsx(before));
      const what = `seed ${seed} step ${k}: ${step.op} ${JSON.stringify(step.input)}`;
      const base = step.op === 'move_elements' ? checkpoint(ctx.project) : undefined;
      let taken = true;
      try {
        await registry.run(step.op, { composition: 'film', ...byPath(step.input, root, parseTsx(before)) }, ctx);
      } catch (e) {
        assert.doesNotMatch(String(e), /is the id of \d+ elements/, `${what}: refused for a name that was given in full`);
        taken = false;
      }
      const after = read();
      if (!taken) {
        assert.equal(after, before, `${what}: refused, yet the file changed`);
        continue;
      }
      ran.push(step.op, ...['overwrite', 'insert', 'ripple', 'free'].filter((k) => step.input[k] === true && after !== before));
      if (after !== before && splicesHome(step, lanes(parseTsx(before)))) ran.push('splice');
      assert.equal(printTsx(parseTsx(after)), after, `${what}: not in the canonical layout`);
      const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as Lint;
      assert.deepEqual(
        lint.issues.filter((x) => x.severity === 'error'),
        [],
        `${what}: the file does not compile\n${after}`,
      );
      invariants(parseTsx(after), what);
      // Scroll to the last clip at minimum zoom, then play from zero. Compare the Studio's
      // extent from timeline_rows with the end times in the edited TSX.
      const { rows, duration, fps } = await tsxTimelineRows(ctx, 'compositions/film.tsx');
      const end = laneEnd(duration, rows);
      const clips = lanes(parseTsx(after)).flatMap((lane) => lane.clips);
      assert.equal(Math.round(end * fps), Math.max(Math.round(duration * fps), ...clips.map((c) => c.to)), what);
      const last = pageFrom(end, duration, end, duration, null);
      assert.equal(last + duration, end, what);
      assert.equal(pageFrom(last, duration, end, duration, 0), 0, what);
      if (clips.some((c) => c.from >= duration * fps)) ran.push('past-end');
      const shown = duration / 2 ** Math.floor(gesture() * 4);
      const playhead = Math.floor(gesture() * duration * fps) / fps;
      const action = Math.floor(gesture() * 3);
      const scroll = action === 0 ? (gesture() - 0.5) * end : 0;
      const follow = action === 1 ? playhead : null;
      from = action === 2 ? pageFrom(0, duration, end, duration, null) : pageFrom(from + scroll, shown, end, duration, follow);
      assert.ok(from >= 0 && from + shown <= end + 1e-9, what);
      if (follow !== null) assert.ok(from <= playhead && playhead < from + shown, what);
      if (action === 2) assert.equal(from, 0, what);
      across(parseTsx(before), parseTsx(after), step, what);
      if (keysAcross(parseTsx(before), parseTsx(after), step, what) && KEYS.has(step.op)) ran.push('key-outside');
      if (after === before) continue;
      // Duplicate delivery of a move whose source changed must leave the first write as the only undo step.
      if (base) {
        const id = (step.input.elements as string[])[0];
        const clip = (s: string) =>
          lanes(parseTsx(s))
            .flatMap((l) => l.clips)
            .find((c) => c.id === id);
        const was = clip(before),
          now = clip(after);
        if (was && now && (was.from !== now.from || was.track !== now.track)) {
          const version = head(ctx.project)?.id;
          await assert.rejects(registry.run('move_elements', { composition: 'film', ...step.input, base }, ctx), { code: 'timeline/changed' }, what);
          assert.equal(head(ctx.project)?.id, version, what);
          assert.equal(read(), after, what);
          ran.push('duplicate');
        }
      }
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
      'splice',
      'move_keyframes',
      'paste_keyframes',
      'ease_keyframes',
      'delete_keyframes',
      'key-outside',
      'past-end',
      'duplicate',
      'target-source',
      'moving-source',
    ])
      assert.ok(seen.has(op), `no walk took a ${op}`);
  });
