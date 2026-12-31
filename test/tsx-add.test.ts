// add_elements on a TSX composition (ops/registry/tsx-add.ts): a text and a shape one after another, a TSX composition
// imported and drawn for its own length, all in a file the compiler takes; what it cannot add is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { Lint } from '../core/chat-rpc.ts';

const comp = (id: string, duration: number) => `export default (
  <Composition id="${id}" width={1280} height={720} fps={30} duration={${duration}}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
  </Composition>
);
`;

test('add_elements writes new elements one after another, and imports a composition it nests', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, comp('film', 10));
  fs.writeFileSync(path.join(dir, 'compositions', 'end-card.tsx'), comp('end-card', 2));
  const ctx = createContext(dir);
  const r = (await registry.run(
    'add_elements',
    { composition: 'film', start: 1, end: 2.5, text: 'Hello', items: [{ kind: 'text' }, { kind: 'shape' }, { composition: 'end-card' }] },
    ctx,
  )) as { elements: { element: string; start: number; end: number }[] };
  assert.deepEqual(r.elements, [
    { element: 'text', start: 1, end: 2.5 },
    { element: 'shape', start: 2.5, end: 4 },
    { element: 'end-card', start: 4, end: 6 },
  ]);
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    tree.tops.map((t) => t.src),
    ['import EndCard from "./end-card.tsx";'],
  );
  // each has a time of its own
  assert.deepEqual(
    tree.root[0]!.children.map((c) => [c.tag, c.id, c.attrs.start ?? '']),
    [
      ['Rect', 'ground', ''],
      ['Text', 'text', '{1}'],
      ['Rect', 'shape', '{2.5}'],
      ['EndCard', 'end-card', '{4}'],
    ],
  );
  assert.equal(tree.root[0]!.children[1]!.attrs.text, '"Hello"');
  const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as Lint;
  assert.equal(lint.errors, 0, JSON.stringify(lint.issues));
  // stacked, just above a row
  await registry.run('add_elements', { composition: 'film', start: 0, layout: 'stack', row: 'ground', items: [{ kind: 'text' }, { kind: 'text' }] }, ctx);
  assert.deepEqual(
    parseTsx(fs.readFileSync(file, 'utf8'))
      .root[0]!.children.map((c) => c.id)
      .slice(0, 3),
    ['ground', 'text-2', 'text-3'],
  );
  await assert.rejects(registry.run('add_elements', { composition: 'film', start: 0, items: [{ kind: 'adjustment' }] }, ctx), /not yet/);
  await assert.rejects(registry.run('add_elements', { composition: 'film', start: 0, items: [{ composition: 'film' }] }, ctx), /cannot show itself/);
});

test('a text added on a track takes the look of the text before it there, never its words, clock or switches (#2438)', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'subs.tsx');
  fs.writeFileSync(
    file,
    `export default (
  <Composition id="subs" timeline="tracks" width={1280} height={720} fps={30} duration={10}>
    <Track id="captions">
      <Text id="c1" text="One" x={640} y={660} size={40} color="#ffd400" stroke="#000000" strokeWidth={4} start={1} duration={2} />
      <Text id="c2" text="Two" x={640} y={120} size={72} color="#ffffff" off={true} locked={true} label="red" start={3} duration={2} />
    </Track>
  </Composition>
);
`,
  );
  const ctx = createContext(dir);
  const added = async (start: number) => {
    const r = (await registry.run(
      'add_elements',
      { composition: 'subs', start, end: start + 1, text: 'New', track: 'captions', items: [{ kind: 'text' }] },
      ctx,
    )) as {
      elements: { element: string }[];
    };
    const id = r.elements[0]!.element;
    return parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children[0]!.children.find((e) => e.id === id)!.attrs;
  };
  // after the second line: its place, size and colour; its own words and time
  const late = await added(6);
  assert.deepEqual([late.text, late.start, late.y, late.size, late.color, late.stroke], ['"New"', '{6}', '{120}', '{72}', '"#ffffff"', undefined]);
  // its switches and its label are the line's own, not its look: a hidden or locked line before it does not
  // hide or lock the new one
  assert.deepEqual([late.off, late.locked, late.label], [undefined, undefined, undefined]);
  // before the first line there is none to follow: the look of a new text
  const early = await added(0);
  assert.notEqual(early.size, '{40}');
  assert.equal(early.stroke, undefined);
});

test('add_elements takes a file as the library lists it: its path in the project, or where a linked video is', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), comp('film', 10));
  const ctx = createContext(dir);
  const shoot = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-shoot-'));
  const clip = path.join(shoot, 'latte.mp4');
  const pic = path.join(shoot, 'logo.png');
  for (const f of [clip, pic]) {
    const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=64x36:r=10:d=1', ...(f === pic ? ['-frames:v', '1'] : []), f]);
    assert.equal(made.status, 0, String(made.stderr));
    await registry.run('import_file', { path: f }, ctx);
  }
  const { items } = (await registry.run('browse', { kind: ['reference', 'media'] }, ctx)) as { items: { name: string; kind: string }[] };
  const { elements } = (await registry.run('add_elements', { composition: 'film', start: 0, items: items.map((x) => ({ media: x.name })) }, ctx)) as {
    elements: { element: string }[];
  };
  assert.equal(elements.length, 2);
  assert.deepEqual(
    parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'))
      .root[0]!.children.map((c) => c.tag)
      .filter((t) => t !== 'Rect')
      .sort(),
    ['Image', 'Video'],
  );
  // a file on the computer the project does not have is not let in by its path
  const other = path.join(shoot, 'other.mp4');
  fs.copyFileSync(clip, other);
  await assert.rejects(registry.run('add_elements', { composition: 'film', start: 0, items: [{ media: other }] }, ctx), /no media/);
});
