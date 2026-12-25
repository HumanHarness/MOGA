// The timeline operations on a track composition written in TSX (issue 1863; docs/decisions/timeline.md §5): insert,
// overwrite and ripple on the clips of its <Track>s, the tracks themselves, and a video's sound separated onto one. The
// fixture has a locked track (music) and a track a ripple leaves alone (titles, sync false): after every operation each
// clip is on a track (I4), none of a track overlap (I5), titles and music are where they were (I6, I7), and a refused
// operation leaves the file as it was.
import { test } from 'node:test';
import { errorCode } from '../core/error-code.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { lanes, overlapIn } from '../core/tsx-tracks.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';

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
    <Track id="music" locked={true} sync={false}>
      <Audio id="m" src="media/m.mp3" start={0} duration={12} />
    </Track>
    <Track id="voice">
      <Audio id="vo" src="media/vo.wav" start={6} duration={2} />
    </Track>
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const read = () => fs.readFileSync(file, 'utf8');
  const tree = () => parseTsx(read());
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx);
  /** Each clip as [track, start, end] in seconds. */
  const where = () =>
    Object.fromEntries(lanes(tree()).flatMap((l) => l.clips.map((c) => [c.id, [l.id, c.from / 30, c.to / 30]] as const))) as Record<
      string,
      [string, number, number]
    >;
  /** The clip ids of a track, in file order. */
  const order = (track: string) =>
    tree()
      .root[0]!.children.find((t) => t.id === track)!
      .children.map((c) => c.id);
  const el = (track: string, id: string): TsxEl =>
    tree()
      .root[0]!.children.find((t) => t.id === track)!
      .children.find((c) => c.id === id)!;
  /** The invariants every operation keeps: I5 and the clips of a track in time order; titles and music untouched. */
  const kept = () => {
    const t = tree();
    assert.equal(overlapIn(t), null);
    for (const l of lanes(t))
      assert.deepEqual(
        order(l.id),
        l.clips.map((c) => c.id),
        `${l.id} is in time order`,
      );
    const w = where();
    assert.deepEqual(w.m, ['music', 0, 12]);
  };
  const refused = async (name: string, i: Record<string, unknown>, why: RegExp) => {
    const before = read();
    await assert.rejects(run(name, i), why);
    assert.equal(read(), before, `${name} was refused, yet the file changed`);
  };
  return { run, where, order, el, kept, refused, read, ctx, file };
}

test('a ripple delete closes the gap on the tracks that sync, and leaves titles alone', async () => {
  const p = project();
  await p.refused('delete_elements', { elements: ['a'], cut: true }, /layer compositions/);
  const r = (await p.run('delete_elements', { elements: ['a'], ripple: true })) as { elements: string[]; moved: { element: string }[] };
  assert.deepEqual(r.elements, ['a']);
  assert.deepEqual(r.moved.map((m) => m.element).sort(), ['b', 'c', 'vo']);
  const w = p.where();
  assert.deepEqual(
    [w.b, w.c, w.vo, w.t1],
    [
      ['main', 0, 4],
      ['main', 4, 6],
      ['voice', 2, 4],
      ['titles', 5, 7],
    ],
  );
  p.kept();
});

test('a ripple that would move a clip on a locked track is refused', async () => {
  const p = project();
  await p.run('set_track', { tracks: ['voice'], locked: true });
  await p.refused('delete_elements', { elements: ['a'], ripple: true }, /`vo` is on track 4 \(`voice`\), which is locked/);
  await p.refused('trim_elements', { elements: ['a'], edge: 'tail', by: 1, ripple: true }, /locked/);
});

test('a ripple that would close its gap past a clip sitting in it on a track that syncs is refused', async () => {
  const p = project();
  // vo (6 to 8) sits in b's time on voice; a clip after it there would jump over it
  await p.run('add_elements', { items: [{ kind: 'shape' }], start: 9, end: 10, track: 'voice' });
  await p.refused('delete_elements', { elements: ['b'], ripple: true }, /would move `shape` past `vo` on track 4 \(`voice`\)/);
  // with voice out of sync, only main closes up
  await p.run('set_track', { tracks: ['voice'], sync: false });
  await p.run('delete_elements', { elements: ['b'], ripple: true });
  assert.deepEqual(
    [p.where().c, p.where().vo],
    [
      ['main', 4, 6],
      ['voice', 6, 8],
    ],
  );
  p.kept();
});

test('closing a gap moves what comes after it earlier on the tracks that sync, as a ripple delete of the gap', async () => {
  const p = project();
  await p.run('delete_elements', { elements: ['b'] });
  await p.refused('close_gaps', { track: 'main', at: 9 }, /has no gap at 9/);
  const r = (await p.run('close_gaps', { track: 'main', at: 5 })) as { moved: { element: string }[] };
  assert.deepEqual(
    r.moved.map((m) => m.element),
    ['c'],
  );
  assert.deepEqual(
    [p.where().c, p.where().vo, p.where().t1],
    [
      ['main', 4, 6],
      ['voice', 6, 8],
      ['titles', 5, 7],
    ],
  );
  p.kept();
});

test('closing every gap of a track is one ripple, refused when it would run a clip on a synced track into another', async () => {
  const p = project();
  // voice's gap runs from 0 to 6; main, which syncs, has b in that stretch, so c would jump over it
  await p.refused('close_gaps', { track: 'voice' }, /would move `c` past `b` on track 1 \(`main`\)/);
  // the Studio names the real reason, not only that clips may not overlap (#2461)
  await assert.rejects(p.run('close_gaps', { track: 'voice' }), (e: unknown) => {
    const c = errorCode(e);
    return c?.code === 'timeline/ripple_blocked' && c.args.id === 'c' && c.args.blocker === 'b' && c.args.track === '1';
  });
  await p.run('set_track', { tracks: ['main'], sync: false });
  await p.run('close_gaps', { track: 'voice' });
  assert.deepEqual(
    [p.where().vo, p.where().c],
    [
      ['voice', 0, 2],
      ['main', 8, 10],
    ],
  );
  p.kept();
});

test('a gap inserted at a time cuts what it falls inside and pushes the rest later on the tracks that sync (#1890)', async () => {
  const p = project();
  await p.refused('insert_gap', { at: 2, length: 0 }, /at least one frame/);
  const r = (await p.run('insert_gap', { at: 2, length: 1 })) as { moved: { element: string }[] };
  assert.deepEqual(r.moved.map((m) => m.element).sort(), ['a', 'a-2', 'b', 'c', 'vo']);
  const w = p.where();
  assert.deepEqual(
    [w.a, w['a-2'], w.b, w.c, w.vo, w.t1, w.m],
    [
      ['main', 0, 2],
      ['main', 3, 5],
      ['main', 5, 9],
      ['main', 9, 11],
      ['voice', 7, 9],
      ['titles', 5, 7],
      ['music', 0, 12],
    ],
  );
  p.kept();
});

test('insert cuts what it lands inside and pushes the rest later on the tracks that sync', async () => {
  const p = project();
  const r = (await p.run('move_elements', { elements: ['c'], by: -180, insert: true })) as { elements: { element: string; start: number; end: number }[] };
  assert.deepEqual(r.elements, [{ element: 'c', start: 2, end: 4 }]);
  const w = p.where();
  assert.deepEqual(
    [w.a, w.c, w['a-2'], w.b, w.vo, w.t1],
    [
      ['main', 0, 2],
      ['main', 2, 4],
      ['main', 4, 6],
      ['main', 6, 10],
      ['voice', 8, 10],
      ['titles', 5, 7],
    ],
  );
  // the part after the cut shows on from where the first stopped
  assert.equal(p.el('main', 'a-2').attrs.offset, '{2}');
  assert.deepEqual(p.order('main'), ['a', 'c', 'a-2', 'b']);
  p.kept();
});

test('overwrite onto another track trims what it covers in part', async () => {
  const p = project();
  const r = (await p.run('move_elements', { elements: ['t1'], by: -60, track: 'main', overwrite: true })) as { moved: { element: string }[] };
  assert.deepEqual(r.moved.map((m) => m.element).sort(), ['a', 'b']);
  const w = p.where();
  assert.deepEqual(
    [w.a, w.t1, w.b, w.c],
    [
      ['main', 0, 3],
      ['main', 3, 5],
      ['main', 5, 8],
      ['main', 8, 10],
    ],
  );
  // a head trimmed by overwrite shows from further in, so what is left of b stays at its time
  assert.equal(p.el('main', 'b').attrs.offset, '{11}');
  assert.deepEqual(p.order('titles'), []);
  p.kept();
});

test('overwrite in the middle of a clip cuts it in two, and over a whole one takes it out', async () => {
  const p = project();
  await p.run('move_elements', { elements: ['t1'], by: 0, track: 'main', overwrite: true });
  let w = p.where();
  assert.deepEqual(
    [w.b, w.t1, w['b-2']],
    [
      ['main', 4, 5],
      ['main', 5, 7],
      ['main', 7, 8],
    ],
  );
  const r = (await p.run('paste_elements', { elements: ['c'], at: 5, track: 'main', overwrite: true })) as { removed: string[] };
  assert.deepEqual(r.removed, ['t1']);
  w = p.where();
  assert.equal(w.t1, undefined);
  assert.deepEqual(w['b-2'], ['main', 7, 8]);
  p.kept();
});

test('a move onto a busy stretch is refused unless it overwrites or inserts', async () => {
  const p = project();
  await p.refused('move_elements', { elements: ['c'], by: -180 }, /would overlap on track 1 \(`main`\)/);
  await p.refused('move_elements', { elements: ['t1'], by: 0, track: 'music' }, /track 3 \(`music`\) is locked/);
  await p.refused('move_elements', { elements: ['m'], by: 30 }, /`m` is on track 3 \(`music`\), which is locked/);
});

test('a ripple trim keeps the clip where it starts and moves what comes after', async () => {
  const p = project();
  await p.run('trim_elements', { elements: ['a'], edge: 'tail', by: 1, ripple: true });
  let w = p.where();
  assert.deepEqual(
    [w.a, w.b, w.c, w.vo, w.t1],
    [
      ['main', 0, 5],
      ['main', 5, 9],
      ['main', 9, 11],
      ['voice', 7, 9],
      ['titles', 5, 7],
    ],
  );
  await p.run('trim_elements', { elements: ['b'], edge: 'head', by: '30f', ripple: true });
  w = p.where();
  // b keeps its start and shows from a second further in; what starts at or after it moves a second earlier
  assert.deepEqual(
    [w.b, w.c, w.vo],
    [
      ['main', 5, 8],
      ['main', 8, 10],
      ['voice', 6, 8],
    ],
  );
  assert.equal(p.el('main', 'b').attrs.offset, '{11}');
  p.kept();
});

test('a trim into the next clip is refused without ripple', async () => {
  const p = project();
  await p.refused('trim_elements', { elements: ['a'], edge: 'tail', by: 1 }, /`a` and `b` would overlap.*ripple/);
});

test('split keeps both halves on the track, with an id unique in the composition', async () => {
  const p = project();
  const r = (await p.run('split_element', { element: 'b', at: 6 })) as { added: string };
  assert.equal(r.added, 'b-2');
  assert.deepEqual(p.order('main'), ['a', 'b', 'b-2', 'c']);
  assert.deepEqual(p.where()['b-2'], ['main', 6, 8]);
  await p.refused('split_element', { element: 'm', at: 6 }, /locked/);
});

test('add_elements lands on a track: up to a free one, or inserting', async () => {
  const p = project();
  const free = (await p.run('add_elements', { items: [{ kind: 'shape' }], start: 1, end: 3 })) as { elements: { element: string }[] };
  // the top unlocked track is voice, free over 1 to 3
  assert.deepEqual(p.where()[free.elements[0]!.element], ['voice', 1, 3]);
  const up = (await p.run('add_elements', { items: [{ kind: 'shape' }], start: 1, end: 3, track: 'main' })) as { elements: { element: string }[] };
  // main is taken there: up to the nearest free track, titles
  assert.deepEqual(p.where()[up.elements[0]!.element], ['titles', 1, 3]);
  await p.run('add_elements', { items: [{ kind: 'text' }], start: 4, end: 5, track: 'main', insert: true });
  const w = p.where();
  assert.deepEqual(
    [w.b, w.c, w.t1],
    [
      ['main', 5, 9],
      ['main', 9, 11],
      ['titles', 5, 7],
    ],
  );
  await p.refused('add_elements', { items: [{ kind: 'text' }], start: 4, track: 'music' }, /locked/);
  p.kept();
});

test('a clip moved onto a new track: the track added at that place and the move, one change and one undo (issue 2166)', async () => {
  const p = project();
  const before = p.read();
  const out = (await p.run('move_elements', { elements: ['t1'], by: 0, new_track: 1 })) as { tracks: string[] };
  assert.equal(out.tracks.length, 1);
  const id = out.tracks[0]!;
  // between main and titles, counted from the bottom
  assert.deepEqual(
    lanes(parseTsx(p.read())).map((l) => l.id),
    ['main', id, 'titles', 'music', 'voice'],
  );
  assert.deepEqual(p.where().t1, [id, 5, 7]);
  // titles is left empty and kept
  assert.deepEqual(p.order('titles'), []);
  p.kept();
  await p.run('undo', {});
  assert.equal(p.read(), before);
  // on top of every track
  await p.run('move_elements', { elements: ['vo'], by: 30, new_track: 4 });
  assert.equal(lanes(parseTsx(p.read())).at(-1)!.clips[0]!.id, 'vo');
  assert.deepEqual(p.where().vo.slice(1), [7, 9]);
  await p.refused('move_elements', { elements: ['a'], by: 0, new_track: 1, track: 'titles' }, /one of them/);
  await p.refused('move_elements', { elements: ['a'], by: 0, new_track: 9 }, /not a place/);
});

test('a clip moved off the main track with ripple closes the gap it leaves there and on the tracks that sync (issue 2166)', async () => {
  const p = project();
  await p.run('move_elements', { elements: ['b'], by: 0, new_track: 1, ripple: true });
  const w = p.where();
  // b (4 to 8) left main: c comes back 4 s; vo starts inside b's stretch and stays, and titles (sync off) does not move
  assert.deepEqual(
    [w.a, w.c, w.vo, w.t1],
    [
      ['main', 0, 4],
      ['main', 4, 6],
      ['voice', 6, 8],
      ['titles', 5, 7],
    ],
  );
  assert.deepEqual(w.b.slice(1), [4, 8]);
  p.kept();
  // a ripple on a move within its own track changes nothing more
  await p.run('move_elements', { elements: ['c'], by: 30, ripple: true });
  assert.deepEqual(p.where().c, ['main', 5, 7]);
});

test("a clip taken out and spliced back in on its own track: ripple with insert (Avid extract/splice-in, a clip's lower half)", async () => {
  const p = project();
  // a (0 to 4) dropped at b's end (8, as the track was): the gap it leaves closes, so b and c come back 4 s, and it lands
  // 4 s earlier, between b and c, which it pushes back; vo (on b, a track that syncs) moves with b, titles (sync off) stays
  await p.run('move_elements', { elements: ['a'], by: 240, insert: true, ripple: true });
  let w = p.where();
  assert.deepEqual(
    [w.b, w.a, w.c, w.vo, w.t1],
    [
      ['main', 0, 4],
      ['main', 4, 8],
      ['main', 8, 10],
      ['voice', 2, 4],
      ['titles', 5, 7],
    ],
  );
  p.kept();
  // back to the start (0, before b): the order is as it was, and so is everything that syncs
  await p.run('move_elements', { elements: ['a'], by: -120, insert: true, ripple: true });
  w = p.where();
  assert.deepEqual(
    [w.a, w.b, w.c, w.vo],
    [
      ['main', 0, 4],
      ['main', 4, 8],
      ['main', 8, 10],
      ['voice', 6, 8],
    ],
  );
  // dropped inside its own stretch: it stays
  await p.run('move_elements', { elements: ['b'], by: 30, insert: true, ripple: true });
  assert.deepEqual(p.where().b, ['main', 4, 8]);
  p.kept();
});

test("a clip's lower half dropped on a track that syncs lands where it was aimed, after that track closed the gap too", async () => {
  const p = project();
  // a (0 to 4) dropped on voice at vo's start (6, as it was): closing a's gap brings vo 4 s earlier, so a lands at vo's
  // new start (2) and pushes it back, rather than 2 s into it
  await p.run('move_elements', { elements: ['a'], by: 180, track: 'voice', insert: true, ripple: true });
  const w = p.where();
  assert.deepEqual(
    [w.a, w.vo, w.t1],
    [
      ['voice', 2, 6],
      ['voice', 6, 8],
      ['titles', 5, 7],
    ],
  );
  p.kept();
});

test("a cut in a clip that runs past the composition's end keeps all of it: the second part runs to its end", async () => {
  const p = project();
  await p.run('move_elements', { elements: ['c'], by: 90 });
  // c is 11 to 13 s, past film's 12 s; cut at 11.5 s, nothing of it is lost
  await p.run('split_element', { element: 'c', at: 11.5 });
  const w = p.where();
  const parts = Object.entries(w).filter(([id]) => id.startsWith('c'));
  assert.deepEqual(
    parts.map(([, v]) => v),
    [
      ['main', 11, 11.5],
      ['main', 11.5, 13],
    ],
  );
});

test("a clip that runs past the composition's end is cut past it too, by a split or by what lands in it", async () => {
  const p = project();
  await p.run('move_elements', { elements: ['c'], by: 90 });
  await p.run('split_element', { element: 'c', at: 12.5 });
  let w = p.where();
  assert.deepEqual(
    Object.entries(w)
      .filter(([id]) => id.startsWith('c'))
      .map(([, v]) => v),
    [
      ['main', 11, 12.5],
      ['main', 12.5, 13],
    ],
  );
  // vo lands over c from 12.5 s, past film's 12 s end: it trims what it covers, the rest of c is kept
  const q = project();
  await q.run('move_elements', { elements: ['c'], by: 90 });
  await q.run('move_elements', { elements: ['vo'], by: 195, overwrite: true, track: 'main' });
  w = q.where();
  assert.deepEqual(
    [w.vo, w.c],
    [
      ['main', 12.5, 14.5],
      ['main', 11, 12.5],
    ],
  );
});

test("a clip's lower half dropped on a track that does not sync lands where it was aimed", async () => {
  const p = project();
  // titles kept its place while main closed a's gap, so a lands at 3 as aimed, and the insert pushes t1 back
  await p.run('move_elements', { elements: ['a'], by: 90, track: 'titles', insert: true, ripple: true });
  const w = p.where();
  assert.deepEqual(
    [w.a, w.t1],
    [
      ['titles', 3, 7],
      ['titles', 9, 11],
    ],
  );
  p.kept();
});

test("a clip dropped over what it lands on: overwrite takes out what it covers and leaves its own gap (a clip's upper half)", async () => {
  const p = project();
  await p.run('move_elements', { elements: ['a'], by: 150, overwrite: true });
  const w = p.where();
  // a (0 to 4) onto 5 to 9: b (4 to 8) keeps 4 to 5, c (8 to 10) keeps 9 to 10, and 0 to 4 is left empty
  assert.deepEqual(
    [w.b, w.a, w.c],
    [
      ['main', 4, 5],
      ['main', 5, 9],
      ['main', 9, 10],
    ],
  );
  p.kept();
});

test('add_elements onto a new track, and with stack one new track each (issue 2166)', async () => {
  const p = project();
  const one = (await p.run('add_elements', { items: [{ kind: 'shape' }, { kind: 'text' }], start: 1, end: 2, new_track: 0 })) as {
    elements: { element: string }[];
    tracks: string[];
  };
  assert.equal(one.tracks.length, 1);
  assert.equal(lanes(parseTsx(p.read()))[0]!.id, one.tracks[0]);
  assert.deepEqual(
    one.elements.map((e) => p.where()[e.element]),
    [
      [one.tracks[0], 1, 2],
      [one.tracks[0], 2, 3],
    ],
  );
  const many = (await p.run('add_elements', { items: [{ kind: 'shape' }, { kind: 'text' }], start: 1, end: 2, layout: 'stack', new_track: 2 })) as {
    elements: { element: string }[];
    tracks: string[];
  };
  assert.equal(many.tracks.length, 2);
  const ids = lanes(parseTsx(p.read())).map((l) => l.id);
  assert.deepEqual(ids.slice(2, 4), many.tracks);
  assert.deepEqual(
    many.elements.map((e) => p.where()[e.element]),
    [
      [many.tracks[0], 1, 2],
      [many.tracks[1], 1, 2],
    ],
  );
  p.kept();
});

test('paste_elements onto a track: refused over another, up to a free track, or inserting', async () => {
  const p = project();
  await p.refused('paste_elements', { elements: ['c'], at: 0 }, /would overlap/);
  const free = (await p.run('paste_elements', { elements: ['c'], at: 0, free: true })) as { elements: { element: string }[] };
  assert.deepEqual(p.where()[free.elements[0]!.element], ['titles', 0, 2]);
  const ins = (await p.run('paste_elements', { elements: ['c'], at: 0, insert: true })) as { elements: { element: string }[] };
  const w = p.where();
  assert.deepEqual(
    [w[ins.elements[0]!.element], w.a, w.vo],
    [
      ['main', 0, 2],
      ['main', 2, 6],
      ['voice', 8, 10],
    ],
  );
  p.kept();
});

test('tracks are added, moved, set and deleted, and a locked or last one is kept; a name is any text beside the id', async () => {
  const p = project();
  const added = (await p.run('add_track', { at: 1, name: 'B 卷 镜头' })) as { track: string; tracks: string[] };
  const b = added.track;
  assert.deepEqual(added.tracks, ['main', b, 'titles', 'music', 'voice']);
  const track = (id: string) => parseTsx(p.read()).root[0]!.children.find((t) => t.id === id)!;
  assert.equal(track(b).attrs.displayName, '"B 卷 镜头"');
  assert.deepEqual(await p.run('move_track', { track: 'voice', to: 0 }), { tracks: ['voice', 'main', b, 'titles', 'music'] });
  await p.run('set_track', { tracks: [b], sync: false, label: 'teal', muted: true });
  assert.deepEqual(track(b).attrs, { displayName: '"B 卷 镜头"', label: '"teal"', muted: '{true}', sync: '{false}' });
  // a new name keeps the id, and the row shows it
  assert.deepEqual(await p.run('set_track', { tracks: [b], sync: true, muted: false, label: null, name: '空镜 "外景"' }), { tracks: [b] });
  assert.deepEqual(track(b).attrs, { displayName: '{"空镜 \\"外景\\""}' });
  const rows = (await p.run('timeline_rows', {})) as TimelineRows;
  assert.equal(rows.rows.find((r) => r.id === b)!.name, '空镜 "外景"');
  await p.run('set_track', { tracks: [b], name: '' });
  assert.deepEqual(track(b).attrs, {});
  await p.refused('delete_track', { track: 'music' }, /locked/);
  assert.deepEqual(await p.run('delete_track', { track: 'voice' }), { tracks: ['main', b, 'titles', 'music'], removed: ['vo'] });
});

test("a track's fader is written as its volume, read back on its row, and 1 takes it out", async () => {
  const p = project();
  await p.run('set_track', { tracks: ['music'], volume: 0.5 });
  const music = () => parseTsx(p.read()).root[0]!.children.find((t) => t.id === 'music')!;
  assert.equal(music().attrs.volume, '{0.5}');
  const rows = (await p.run('timeline_rows', {})) as TimelineRows;
  assert.equal(rows.rows.find((r) => r.id === 'music')!.volume, 0.5);
  await p.refused('set_track', { tracks: ['music'], volume: 3 }, /volume must be <= 2/);
  await p.run('set_track', { tracks: ['music'], volume: 1 });
  assert.equal(music().attrs.volume, undefined);
});

test('a camera, a null or an adjustment is refused in a track composition: it is fixed 2D, for cutting', async () => {
  const p = project();
  await p.refused('add_camera', {}, /a camera is for a layer composition/);
  await p.refused('add_null', {}, /a null is for a layer composition/);
  await p.refused('add_adjustment', {}, /an adjustment \(grade\) is for a layer composition/);
});

test("separate_audio puts a video's sound on a new track under it and mutes the video", async () => {
  const p = project();
  const r = (await p.run('separate_audio', { elements: ['b'] })) as { added: string[]; tracks: string[] };
  assert.deepEqual(r.added, ['b-audio']);
  assert.equal(r.tracks.length, 1);
  const [track, start, end] = p.where()['b-audio']!;
  assert.deepEqual([start, end], [4, 8]);
  assert.equal(lanes(parseTsx(p.read()))[0]!.id, track, 'the new track is right under main');
  assert.equal(p.el(track, 'b-audio').attrs.offset, '{10}');
  assert.equal(p.el('main', 'b').attrs.muted, '{true}');
  await p.refused('separate_audio', { elements: ['b'] }, /already muted/);
  // the next one goes on that track, free over its time
  const again = (await p.run('separate_audio', { elements: ['a'] })) as { tracks?: string[] };
  assert.equal(again.tracks, undefined);
  assert.equal(p.where()['a-audio']![0], track);
  p.kept();
});

test('no operation changes what is on a locked track (I7)', async () => {
  const p = project();
  await p.refused('set_param', { element: 'm', name: 'volume', value: 0.5 }, /track 3 \(`music`\) is locked/);
  await p.refused('slip_elements', { elements: ['m'], by: 30 }, /locked/);
  // switching the track itself is not a change to what is on it
  await p.run('set_track', { tracks: ['music'], muted: true });
  await p.run('set_track', { tracks: ['music'], locked: false });
  await p.run('set_param', { element: 'm', name: 'volume', value: 0.5 });
});

test('a value shared with a clip on a locked track is not changed through a clip on another (I7)', async () => {
  const p = project();
  const fade = 'const fade = [{ at: 0, value: 0 }, { at: 2, value: 1 }];\n';
  fs.writeFileSync(
    p.file,
    fade +
      SOURCE.replace('<Video id="a" src="media/a.mp4"', '<Video id="a" opacity={fade} src="media/a.mp4"').replace(
        '<Audio id="m"',
        '<Audio id="m" volume={fade}',
      ),
  );
  const before = p.read();
  await p.refused('set_param', { element: 'a', name: 'opacity', value: 0.5, t: 1 }, /track 3 \(`music`\) is locked/);
  assert.equal(p.read(), before);
  await p.run('set_track', { tracks: ['music'], locked: false });
  await p.run('set_param', { element: 'a', name: 'opacity', value: 0.5, t: 1 });
});

test('a locked clip is not moved, trimmed, slipped, split, deleted, nested, overwritten or rippled, on a track that is not (#1844)', async () => {
  const p = project();
  fs.writeFileSync(p.file, SOURCE.replace('<Video id="b"', '<Video id="b" locked={true}'));
  const before = p.read();
  const locked = { code: 'element/locked', args: { id: 'b' } };
  await assert.rejects(p.run('move_elements', { elements: ['main/b'], by: 15 }), locked);
  await assert.rejects(p.run('trim_elements', { elements: ['main/b'], edge: 'tail', by: '-5f' }), locked);
  await assert.rejects(p.run('slip_elements', { elements: ['main/b'], by: 5 }), locked);
  await assert.rejects(p.run('split_element', { element: 'main/b', at: 6 }), locked);
  await assert.rejects(p.run('delete_elements', { elements: ['main/b'] }), locked);
  await assert.rejects(p.run('nest_elements', { elements: ['main/b'], name: 'inner' }), locked);
  // another clip's edit that would change it
  await assert.rejects(p.run('move_elements', { elements: ['t1'], by: 0, track: 'main', overwrite: true }), locked);
  await assert.rejects(p.run('trim_elements', { elements: ['main/a'], edge: 'tail', by: '-15f', ripple: true }), locked);
  await assert.rejects(p.run('delete_track', { track: 'main' }), locked);
  assert.equal(p.read(), before);
  // what does not touch it goes on
  await p.run('trim_elements', { elements: ['main/c'], edge: 'tail', by: '-15f' });
});

test("the timeline's rows are the tracks, top first, each with its clips by the path the operations take", async () => {
  const p = project();
  const r = (await p.run('timeline_rows', {})) as TimelineRows;
  assert.equal(r.layout, 'tracks');
  assert.deepEqual(
    r.rows.map((row) => [row.id, row.label, !!row.locked, row.sync !== false]),
    [
      ['voice', '4', false, true],
      ['music', '3', true, false],
      ['titles', '2', false, false],
      ['main', '1', false, true],
    ],
  );
  const main = r.rows.find((row) => row.id === 'main')!;
  assert.deepEqual(
    main.clips.map((c) => [c.element, c.start, c.end]),
    [
      ['main/a', 0, 4],
      ['main/b', 4, 8],
      ['main/c', 8, 10],
    ],
  );
  // a clip named as its row gives it is one the operations find
  await p.run('delete_elements', { elements: [main.clips[1]!.element], ripple: true });
  assert.deepEqual(p.where().c, ['main', 4, 6]);
});

// A nested composition put on a track is written as a wrapping, its time on the clock group inside (engine/convert-core.ts
// `composition`), as convert_project writes the seed's `cut` (scripts/studio-seed-cut.ts): the clip's time is the clock's.
const NESTED = `import Teaser from "./teaser.tsx";

export default (
  <Composition id="cut" timeline="tracks" width={1920} height={1080} fps={30} duration={6}>
    <Track id="v1">
      <Rect id="shot-a" duration={3} fill="#336699" h={1080} w={1920} x={960} y={540} />
      <Rect id="shot-b" start={3} duration={3} fill="#996633" h={1080} w={1920} x={960} y={540} />
    </Track>
    <Track id="v3">
      <Group id="nest" x={960} y={540}>
        <Group id="fit" x={-960} y={-540}>
          <Group id="clock" duration={2} start={3.5} time={[{at: 0, value: 1}, {at: 1.966667, value: 2.966667}]}>
            <Teaser id="c" />
          </Group>
        </Group>
      </Group>
    </Track>
  </Composition>
);
`;
const TEASER = `export default (
  <Composition id="teaser" width={1920} height={1080} fps={30} duration={4}>
    <Rect id="ground" w={1920} h={1080} x={960} y={540} fill="#ffffff" />
  </Composition>
);
`;

function nested() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'cut.tsx');
  fs.writeFileSync(file, NESTED);
  fs.writeFileSync(path.join(dir, 'compositions', 'teaser.tsx'), TEASER);
  const ctx = createContext(dir);
  const tree = () => parseTsx(fs.readFileSync(file, 'utf8'));
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'cut', ...i }, ctx);
  const where = () =>
    Object.fromEntries(lanes(tree()).flatMap((l) => l.clips.map((c) => [c.id, [l.id, c.from / 30, c.to / 30]] as const))) as Record<
      string,
      [string, number, number]
    >;
  /** The clip's element on its track, and its clock group inside its wrapping. */
  const clip = (id: string) =>
    tree()
      .root[0]!.children.find((t) => t.id === 'v3')!
      .children.find((c) => c.id === id)!;
  const clock = (id: string) => clip(id).children[0]!.children[0]!;
  return { run, where, clip, clock, tree };
}

test("a nested composition's clip on a track has its clock's time, and ripples and inserts move it there", async () => {
  const p = nested();
  assert.deepEqual(p.where().nest, ['v3', 3.5, 5.5]);
  // a ripple delete before it moves it a whole shot earlier, its wrapping untouched
  await p.run('delete_elements', { elements: ['shot-a'], ripple: true });
  assert.deepEqual(p.where().nest, ['v3', 0.5, 2.5]);
  assert.equal(p.clip('nest').attrs.start, undefined);
  assert.equal(p.clock('nest').attrs.start, '{0.5}');
  assert.equal(overlapIn(p.tree()), null);
});

test("an insert at a frame inside a nested composition's clip cuts it into two wrapped clips, each playing on", async () => {
  const p = nested();
  // shot-b moved to 4 s with insert: everything from there on the tracks that sync goes its length, 3 s, later
  await p.run('move_elements', { elements: ['shot-b'], by: 30, insert: true });
  const w = p.where();
  assert.deepEqual(
    [w['shot-b'], w.nest, w['nest-2']],
    [
      ['v1', 4, 7],
      ['v3', 3.5, 4],
      ['v3', 7, 8.5],
    ],
  );
  // each part keeps the wrapping; the second's clock plays its source from where the first stopped
  assert.deepEqual([p.clip('nest-2').children[0]!.id, p.clock('nest-2').id, p.clock('nest-2').children[0]!.id], ['fit', 'clock', 'c']);
  assert.equal(p.clock('nest').attrs.duration, '{0.5}');
  assert.equal(p.clock('nest-2').attrs.start, '{7}');
  // its remapped time keeps its keys, which move with it: at its start it plays 1.5 s in
  assert.match(p.clock('nest-2').attrs.time!, /at: -0\.5, value: 1\b/);
  assert.equal(p.clock('nest-2').children[0]!.attrs.offset, undefined);
  assert.equal(overlapIn(p.tree()), null);
});

test("a nested composition's clip is trimmed, split and moved at its clock, and a refusal names the clip", async () => {
  const p = nested();
  await p.run('trim_elements', { elements: ['nest'], edge: 'head', by: '15f' });
  assert.deepEqual(p.where().nest, ['v3', 4, 5.5]);
  assert.match(p.clock('nest').attrs.time!, /at: -0\.5, value: 1\b/);
  assert.equal(p.clock('nest').children[0]!.attrs.offset, undefined);
  await p.run('split_element', { element: 'nest', at: 5 });
  assert.deepEqual(
    [p.where().nest, p.where()['nest-2']],
    [
      ['v3', 4, 5],
      ['v3', 5, 5.5],
    ],
  );
  await p.run('move_elements', { elements: ['nest-2'], by: 15 });
  assert.deepEqual(p.where()['nest-2'], ['v3', 5.5, 6]);
  await assert.rejects(p.run('split_element', { element: 'nest-2', at: 5.5 }), /a cut is inside `nest-2`/);
});

test("the timeline draws a nested composition's clip over its clock's time, and moves it with a nudge", async () => {
  const p = nested();
  const span = async () => {
    const r = (await p.run('timeline_rows', {})) as TimelineRows;
    return r.rows.find((row) => row.id === 'v3')!.clips.map((c) => [c.element, +c.start.toFixed(6), +c.end.toFixed(6)]);
  };
  assert.deepEqual(await span(), [['v3/nest', 3.5, 5.5]]);
  await p.run('move_elements', { elements: ['v3/nest'], by: 10 });
  assert.deepEqual(await span(), [['v3/nest', 3.833333, 5.833333]]);
});
