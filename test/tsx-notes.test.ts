// Notes on a TSX composition (ops/feedback.ts, core/tsx-world.ts): anchored by an element's path and a value's
// keyframes, and placed where that element is now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tsxWorld } from '../core/tsx-world.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const card = `export default (
  <Composition id="end-card" width={1280} height={720} fps={30} duration={2}>
    <Text id="title" text="Bye" x={640} y={360} size={48} color="#ffffff" />
  </Composition>
);
`;
const film = `import EndCard from "./end-card.tsx";

export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Group id="card">
      <Rect id="plate" start={1} duration={4} w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Ellipse id="dot" w={40} h={40} x={[{ at: 0, value: 100 }, { at: 1, value: 400 }]} y={500} fill="#ffcc00" start={2} duration={3} />
    <EndCard id="end" start={6} duration={2} />
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  fs.writeFileSync(path.join(dir, 'compositions', 'end-card.tsx'), card);
  return { dir, ctx: createContext(dir) };
}

test('a TSX composition as feedback finds its elements: by path, through clock groups, into imports', () => {
  const files: Record<string, string> = { 'compositions/film.tsx': film, 'compositions/end-card.tsx': card };
  const w = tsxWorld((rel) => (files[rel] ? parseTsx(files[rel]) : undefined), 'compositions/film.tsx')!;
  assert.equal(w.duration, 8);
  const plate = w.element('card/plate')!;
  assert.deepEqual([plate.kind, plate.start, plate.end, plate.keys('x')], ['Rect', 1, 5, [0, 2]]);
  const dot = w.element('dot')!;
  assert.deepEqual([dot.kind, dot.start, dot.end, dot.keys('x')], ['Ellipse', 2, 5, [0, 1]]);
  const title = w.element('end/title')!;
  assert.deepEqual([title.kind, title.start, title.end], ['Text', 6, 8]);
  assert.equal(w.element('card/nope'), undefined);
});

test('a note on an element of a TSX composition follows it when it moves, and lapses when it goes', async () => {
  const { ctx } = project();
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const n = await run('add_note', { composition: 'film', t: 2, text: '再亮一点', element: 'card/plate' });
  assert.deepEqual(n.targets, [{ element: 'film/card/plate', kind: 'Rect' }]);
  assert.equal(n.anchor.offset, 1);
  await assert.rejects(run('add_note', { composition: 'film', t: 1, text: 'x', elements: ['nope'] }), /element "nope" is not in film/);
  await assert.rejects(run('add_note', { composition: 'film', t: 1, text: 'x', track: 'v1' }), /has no tracks/);

  await run('move_elements', { composition: 'film', elements: ['card'], by: 30 });
  let [now] = await run('list_notes', { composition: 'film' });
  assert.equal(now.placed.t, 3, 'it moved with the card');
  assert.equal(now.placed.lapsed, false);

  await run('reply_note', { composition: 'film', id: n.id, text: '好了' });
  await run('resolve_note', { composition: 'film', id: n.id });
  const t = await run('trail', { composition: 'film' });
  assert.ok(t.notes[0].thread.some((r: { text?: string }) => r.text === '好了'));

  const k = await run('add_note', { composition: 'film', t: 2.5, text: '慢一点', keys: [{ element: 'dot', value: 'x', t: 1 }] });
  assert.deepEqual(k.targets[0], { keys: 'film/dot', value: 'x', at: [1] });
  await run('delete_elements', { composition: 'film', elements: ['card'] });
  [now] = await run('list_notes', { composition: 'film' });
  assert.equal(now.placed.targets[0].gone, true);
});

test('a note on a clip of a TSX track composition finds it by the id the preview picks it by, as by its track path', async () => {
  const cut = `export default (
  <Composition id="cut" timeline="tracks" width={1280} height={720} fps={30} duration={6}>
    <Track id="v1">
      <Rect id="band" w={1280} h={120} y={600} fill="#6b4f8a" duration={6} />
    </Track>
    <Track id="v2">
      <Text id="title" text="Hi" x={640} y={360} size={48} color="#ffffff" start={1} duration={3} />
    </Track>
  </Composition>
);
`;
  const w = tsxWorld((rel) => (rel === 'compositions/cut.tsx' ? parseTsx(cut) : undefined), 'compositions/cut.tsx')!;
  // the stage names it `title`, the timeline `v2/title`: both are the same clip
  assert.deepEqual([w.element('title')!.kind, w.element('title')!.start, w.element('title')!.end], ['Text', 1, 4]);
  const at = (name: string) => {
    const e = w.element(name)!;
    return [e.kind, e.start, e.end, e.clockStart];
  };
  assert.deepEqual(at('title'), at('v2/title'));
  assert.equal(w.element('nope'), undefined);
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'cut.tsx'), cut);
  const ctx = createContext(dir);
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  // picked on the canvas, and in a region drawn over it
  const one = await run('add_note', { composition: 'cut', t: 2, text: '大一点', element: 'title' });
  assert.equal(one.targets[0].kind, 'Text');
  const region = await run('add_note', { composition: 'cut', t: 2, text: '这里', elements: ['title', 'band'], region: { x: 0, y: 0, w: 1280, h: 720 } });
  assert.ok(region.id);
});
