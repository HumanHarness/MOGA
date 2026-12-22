// SEED=2306 STEPS=240 node scripts/tests.ts fast test/shape-tool-monkey.test.ts
// The NSH test drives the menu and Escape. Here run the Studio release through
// the registry and check the saved layers and their frame boxes against the completed drags.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { broken } from '../core/node-edits.ts';
import { defaultPen } from '../core/pen.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tsxBoxesAt, type TsxBox } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { operationBody } from '../studio/operation-client.ts';
import { renamedShape, shapeEdit, type ShapeDraft } from '../studio/features/shape-gesture.ts';
import { tmpProject } from './helpers.ts';
import { pick } from './monkey/catalogue.ts';
import { random } from './monkey/project.ts';

const tags = ['Rect', 'Ellipse', 'Polygon', 'Star'] as const;
type Shape = (typeof tags)[number];
type Action = Shape | 'draw' | 'cancel' | 'commit' | 'undo';
const seed = Number(process.env.SEED ?? 2306);
const steps = Number(process.env.STEPS ?? 240);

test('two releases before a write returns add distinct shapes to the same document', async (t) => {
  const dir = tmpProject();
  const file = 'compositions/quick.tsx';
  const abs = path.join(dir, file);
  fs.writeFileSync(abs, 'export default (<Composition id="quick" width={640} height={480} duration={3} fps={30} />);');
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const tree = parseTsx(fs.readFileSync(abs, 'utf8'));
  const first: ShapeDraft = { file, origin: 'quick', tag: 'Rect', start: 0, x: 110, y: 55, bounds: { x: 130, y: 80, w: 40, h: 50 } };
  const a = shapeEdit(first, file, 'quick', tree, defaultPen);
  assert.ok(a);
  const b = shapeEdit({ ...first, bounds: { x: 300, y: 160, w: 80, h: 20 } }, file, 'quick', tree, defaultPen, [a.edit.node.id]);
  assert.ok(b);
  for (const edit of [a, b]) await registry.run('write_tsx_nodes', { path: file, ...edit }, ctx);
  const saved = () => parseTsx(fs.readFileSync(abs, 'utf8')).root[0]!.children.map((layer) => layer.attrs.x);
  assert.deepEqual(saved(), ['{130}', '{300}']);
  await registry.run('undo', {}, ctx);
  assert.deepEqual(saved(), ['{130}']);
});

test(`preview shapes and undo, seed ${seed}`, async (t) => {
  const dir = tmpProject();
  const file = 'compositions/shapes.tsx';
  const abs = path.join(dir, file);
  fs.writeFileSync(
    abs,
    `export default (<Composition id="shapes" width={640} height={480} duration={3} fps={30}>
    <Layer id="existing">
      <Ellipse id="rect1" w={50} h={40} fill="#cc4400" />
      <Draw id="d" in={[ref("rect1")]} />
      <Output id="o" in={ref("d")} />
    </Layer>
  </Composition>);`,
  );
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const read = () => parseTsx(fs.readFileSync(abs, 'utf8'));
  const r = random(seed);
  const expected: Shape[] = [];
  const trace: Action[] = [];
  const committed = new Set<Shape>();
  let repeated = false;
  let selected: Shape = 'Rect';
  let draft: ShapeDraft | null = null;

  try {
    for (let i = 0; i < steps; i++) {
      const actions = new Set<Action>();
      if (draft) {
        actions.add('commit');
        actions.add('cancel');
      } else {
        for (const tag of tags) if (tag !== selected) actions.add(tag);
        actions.add('draw');
        if (expected.length) actions.add('undo');
      }
      const action = pick(r, [...actions]);
      trace.push(action);
      const before = fs.readFileSync(abs, 'utf8');
      switch (action) {
        case 'draw':
          draft = { file, origin: 'shapes', tag: selected, start: 1, x: 110, y: 55, bounds: { x: 130, y: 80, w: 40, h: 50 } };
          break;
        case 'cancel':
        case 'commit': {
          if (action === 'cancel') draft = null;
          const write = shapeEdit(draft, file, 'shapes', read(), defaultPen);
          draft = null;
          if (write) await registry.run('write_tsx_nodes', { path: file, ...write }, ctx);
          if (action === 'commit') {
            repeated ||= expected.includes(selected);
            expected.push(selected);
            committed.add(selected);
          }
          break;
        }
        case 'undo':
          await registry.run('undo', {}, ctx);
          expected.pop();
          break;
        default:
          selected = action;
      }
      if (action !== 'commit' && action !== 'undo') assert.equal(fs.readFileSync(abs, 'utf8'), before);
      const layers = read().root[0]!.children.slice(1);
      assert.ok(layers.every((l) => l.id !== 'rect1'));
      assert.equal(layers.length, expected.length);
      assert.equal(new Set(layers.map((l) => l.id)).size, expected.length);
      for (const [j, layer] of layers.entries()) {
        assert.equal(layer.tag, 'Layer');
        assert.equal(layer.attrs.start, '{1}');
        assert.deepEqual(
          layer.children.map((c) => c.tag),
          [expected[j], 'Draw', 'Output'],
        );
        assert.deepEqual(broken(layer), []);
      }
      if (action === 'commit' || action === 'undo') {
        const boxes = await tsxBoxesAt(dir, file, [0, 1]);
        assert.ok('frames' in boxes, JSON.stringify(boxes));
        const ids = layers.flatMap((l) => [l.id, l.children[0]!.id]);
        assert.equal(new Set(ids).size, 2 * expected.length);
        const visible = boxes.frames.map((frame) => frame.filter((b) => b.visible && ids.includes(b.id)).map((b) => b.id));
        assert.deepEqual(visible, [[], ids]);
        for (const layer of layers) {
          const box: TsxBox = boxes.frames[1]!.find((b) => b.id === layer.id)!;
          const [a, b, c, d, x, y] = box.matrix;
          assert.deepEqual(
            [a! * box.anchorX + c! * box.anchorY + x!, b! * box.anchorX + d! * box.anchorY + y!],
            [130, 80],
            `anchor of ${layer.id} at the centre of the drag`,
          );
        }
      }
    }
    if (steps >= 240 && seed === 2306) {
      assert.deepEqual(committed, new Set(tags));
      assert.ok(repeated && trace.includes('cancel') && trace.includes('undo'));
    }
    t.diagnostic(`Committed ${[...committed].join(', ')}. Repeated ${repeated}. Actions ${[...new Set(trace)].join(', ')}`);
  } catch (cause) {
    throw new Error(`SEED=${seed} STEPS=${steps} after ${trace.join(' ')}`, { cause });
  }
});

test('a drag follows the renamed composition and never writes to the file reusing its path', async (t) => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const http = { ...ctx, surface: 'http' as const };
  const file = 'compositions/shapes.tsx';
  const moved = 'compositions/intro.tsx';
  const source = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
  const identity = async (path: string) => {
    const read = await registry.run('read_tsx', { path }, http);
    assert.ok(read && typeof read === 'object' && 'origin' in read && typeof read.origin === 'string');
    return read.origin;
  };
  await registry.run('new_composition', { name: 'shapes', tsx: true }, ctx);
  const origin = await identity(file);
  const pressed: ShapeDraft = { file, origin, tag: 'Ellipse', start: 0, x: 10, y: 10, bounds: { x: 30, y: 30, w: 40, h: 40 } };
  await registry.run('rename', { kind: 'composition', from: 'shapes', to: 'intro' }, ctx);
  await registry.run('new_composition', { name: 'shapes', tsx: true }, ctx);
  const replacement = source(file);
  const tree = parseTsx(source(moved));
  assert.equal(shapeEdit(pressed, file, await identity(file), parseTsx(replacement), defaultPen), null);
  assert.equal(shapeEdit(renamedShape(null, file, moved), moved, origin, tree, defaultPen), null);
  const edit = shapeEdit(renamedShape(pressed, file, moved), moved, await identity(moved), tree, defaultPen);
  assert.ok(edit);
  await registry.run('write_tsx_nodes', operationBody('write_tsx_nodes', { path: moved, ifOrigin: origin, ...edit }), http);
  assert.match(source(moved), /<Ellipse\b/);
  assert.equal(source(file), replacement);
});
