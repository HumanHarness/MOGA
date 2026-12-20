// The Studio's writes to a layer's nodes (core/node-edits.ts; docs/decisions/nodes.md, sections 6 to 9), by a monkey:
// from the layers of engine/fixture/source/layers.tsx, random adds, deletes, renames, wires cut and made, Draw's list
// reordered and nodes taken out of it or put back, refused ones included. After every step the layer holds N1, N2,
// N3 and N5 (`broken` is empty), a refused write changed nothing, the file printed and read again is the same tree,
// and going back to the layer before (undo) gives back the same bytes. formal/node-lint checks the same rules under
// TLC. Seeded: SEED=7 replays one; SEEDS=200 STEPS=200 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import {
  aboutOf,
  addNode,
  broken,
  chainAfter,
  deleteNodes,
  editTop,
  graphOf,
  isEffect,
  linkNodes,
  lookAt,
  lookShown,
  newLayer,
  orderDrawn,
  refsOf,
  renameNode,
  setDrawn,
  setValue,
  stateOf,
  statesOf,
  unlinkNodes,
  type Written,
} from '../core/node-edits.ts';

const NOTE_TAGS = new Set(['Note', 'Section', 'Marker']);
const REPO = path.resolve(import.meta.dirname, '..');
const FIXTURE = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const SEEDS = Number(process.env.SEEDS ?? 40);
const STEPS = Number(process.env.STEPS ?? 80);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const tree = parseTsx(FIXTURE);
const layers = tree.root[0]!.children.filter((c) => c.tag === 'Layer');
const withLayer = (t: TsxTree, l: TsxEl): TsxTree => ({
  ...t,
  root: [{ ...t.root[0]!, children: t.root[0]!.children.map((c) => (c.id === l.id ? l : c)) }],
});

test('refs are read as written, and nothing else is read as refs', () => {
  assert.deepEqual(refsOf('{[ref("a"), ref("b")]}'), ['a', 'b']);
  assert.deepEqual(refsOf('{ref("draw")}'), ['draw']);
  assert.deepEqual(refsOf('{[ref(\'a\'), ref("b")]}'), ['a', 'b']);
  assert.deepEqual(refsOf('{[]}'), []);
  assert.equal(refsOf('{[ref(a)]}'), null);
  assert.equal(refsOf('{[ref("a"), b]}'), null);
});

test('the fixture layers hold, and every node is drawn or taken', () => {
  for (const l of layers) {
    assert.deepEqual(broken(l), [], l.id);
    const g = graphOf(l);
    for (const n of g.nodes) assert.notEqual(stateOf(g, n.id), 'unused', `${l.id}/${n.id}`);
  }
});

test('statesOf says of every node what stateOf says, in one pass', () => {
  for (const l of layers) {
    const g = graphOf(l);
    assert.deepEqual(
      [...statesOf(g)],
      g.nodes.map((n) => [n.id, stateOf(g, n.id)]),
      l.id,
    );
  }
});

test('a shader file placed in a layer with `in` is its effect, as a <Shader> with `in` is', () => {
  const presets = parseTsx(fs.readFileSync(path.join(REPO, 'engine/fixture/source/shaders.tsx'), 'utf8'));
  const cards = presets.root[0]!.children.filter((c) => c.tag === 'Layer');
  assert.equal(cards.length, 12);
  for (const l of cards) {
    assert.deepEqual(broken(l), [], l.id);
    const filter = l.children.find((c) => c.id === l.id.replace(/-card$/, ''))!;
    assert.ok(isEffect(filter), filter.tag);
    assert.ok(!graphOf(l).nodes.some((n) => n.id === filter.id), l.id);
  }
});

test('a new layer is written with its Draw and Output, and a shape added to it is drawn', () => {
  const r = addNode(newLayer('card'), { id: 'bg', tag: 'Rect', attrs: { fill: '"#fff"' } });
  assert.ok(r.ok);
  assert.deepEqual(broken(r.layer), []);
  assert.deepEqual(graphOf(r.layer).drawn, ['bg']);
});

test('a union takes the picked shapes, which leave Draw; deleting it gives them back to Draw', () => {
  let l = newLayer('card');
  for (const id of ['a', 'b']) {
    const w = addNode(l, { id, tag: 'Ellipse', attrs: { fill: '"#222"' } });
    assert.ok(w.ok);
    l = w.layer;
  }
  const u = addNode(l, { id: 'u', tag: 'Union', attrs: { fill: '"#222"' } }, ['a', 'b']);
  assert.ok(u.ok);
  assert.deepEqual(graphOf(u.layer).drawn, ['u']);
  const short = deleteNodes(u.layer, ['a', 'b']);
  assert.ok(!short.ok, 'a union left with nothing is refused');
  const d = deleteNodes(u.layer, ['u']);
  assert.ok(d.ok);
  assert.deepEqual(graphOf(d.layer).drawn, ['a', 'b']);
  assert.deepEqual(broken(d.layer), []);
});

test('a value is written as source and taken away with null; a wire is never a value', () => {
  const badge = layers.find((l) => l.id === 'badge')!;
  const w = setValue(badge, 'bar', 'radius', '{ 12 }');
  assert.ok(w.ok);
  assert.equal(w.layer.children.find((c) => c.id === 'bar')!.attrs.radius, '{12}');
  assert.equal(badge.children.find((c) => c.id === 'bar')!.attrs.radius, '{30}', 'the layer given is not changed');
  const keyed = setValue(w.layer, 'spark', 'radius', '{[{ at: 0, value: 40 }, { at: 1, value: 60 }]}');
  assert.ok(keyed.ok);
  const named = setValue(w.layer, 'bar', 'param:speed', '{2}');
  assert.ok(named.ok, 'a namespaced value (an Html page parameter) is a value');
  const gone = setValue(keyed.layer, 'bar', 'radius', null);
  assert.ok(gone.ok);
  assert.equal('radius' in gone.layer.children.find((c) => c.id === 'bar')!.attrs, false);
  assert.deepEqual(broken(gone.layer), []);
  for (const [id, attr, src] of [
    ['donut', 'in', '{[ref("ring")]}'],
    ['bar', 'id', '"bar2"'],
    ['nobody', 'w', '{1}'],
    ['badge-draw', 'w', '{1}'],
    ['bar', 'w h', '{1}'],
    ['bar', 'w', '12'],
  ] as const) {
    const r = setValue(badge, id, attr, src);
    assert.ok(!r.ok, `${id}.${attr} = ${src} is refused`);
  }
});

test('a note is no node: never drawn, never wired, kept where it stands, and follows what it is about', () => {
  let l = newLayer('card');
  for (const id of ['a', 'b']) {
    const w = addNode(l, { id, tag: 'Ellipse', attrs: { fill: '"#222"' } });
    assert.ok(w.ok);
    l = w.layer;
  }
  const n = addNode(l, { id: 'why', tag: 'Note', attrs: { text: '"the two dots"', about: '{[ref("a"), ref("b")]}' } });
  assert.ok(n.ok);
  const g = graphOf(n.layer);
  assert.deepEqual(g.drawn, ['a', 'b'], 'a note is not drawn');
  assert.deepEqual(
    g.nodes.map((x) => x.id),
    ['a', 'b'],
  );
  assert.deepEqual(broken(n.layer), []);
  const order = (w: Written) => (w.ok ? w.layer.children.map((x) => x.id) : w.why);
  assert.deepEqual(order(n), ['why', 'a', 'b', 'card-draw', 'card-out'], 'written just above the first it is about');
  const aside = addNode(l, { id: 'aside', tag: 'Note', attrs: { text: '"later"' } });
  assert.deepEqual(order(aside), ['a', 'b', 'aside', 'card-draw', 'card-out'], 'about nothing: after the nodes');
  const onB = addNode(n.layer, { id: 'b-why', tag: 'Note', attrs: { text: '"b"', about: '{ref("b")}' } });
  assert.deepEqual(order(onB), ['why', 'a', 'b-why', 'b', 'card-draw', 'card-out'], 'each note its own, beside its node');
  // a node added after: each note stays before what followed it
  const c = addNode(n.layer, { id: 'c', tag: 'Rect', attrs: { fill: '"#222"' } });
  assert.ok(c.ok);
  assert.deepEqual(order(c), ['why', 'a', 'b', 'c', 'card-draw', 'card-out']);
  const renamed = renameNode(c.layer, 'a', 'dot');
  assert.ok(renamed.ok);
  assert.deepEqual(aboutOf(graphOf(renamed.layer).notes[0]!), ['dot', 'b']);
  const deleted = deleteNodes(renamed.layer, ['dot', 'b']);
  assert.ok(deleted.ok);
  assert.equal(graphOf(deleted.layer).notes[0]!.attrs.about, undefined, 'about nothing left: no about');
  assert.ok(!addNode(l, { id: 'why', tag: 'Note', attrs: { about: '{ref("q")}' } }).ok, 'about what is not there: refused');
  assert.ok(!addNode(l, { id: 'm', tag: 'Marker', attrs: { at: '{1}' } }).ok, 'a marker is not written in a layer');
  assert.ok(!linkNodes(n.layer, 'why', 'a').ok, 'a note is never wired');
  const gone = deleteNodes(n.layer, ['why']);
  assert.ok(gone.ok);
  assert.deepEqual(
    gone.layer.children.map((x) => x.id),
    ['a', 'b', 'card-draw', 'card-out'],
  );
});

test('a section names what it holds: kept empty when they all go, its `of` written as a value', () => {
  let l = newLayer('card');
  for (const id of ['a', 'b']) {
    const w = addNode(l, { id, tag: 'Ellipse', attrs: { fill: '"#222"' } });
    assert.ok(w.ok);
    l = w.layer;
  }
  const f = addNode(l, { id: 'dots', tag: 'Section', attrs: { title: '"the dots"', of: '{[ref("b")]}' } });
  assert.ok(f.ok);
  assert.deepEqual(
    f.layer.children.map((c) => c.id),
    ['a', 'dots', 'b', 'card-draw', 'card-out'],
  );
  assert.deepEqual(graphOf(f.layer).drawn, ['a', 'b'], 'a section is not drawn');
  const both = setValue(f.layer, 'dots', 'of', '{[ref("a"), ref("b")]}');
  assert.ok(both.ok, 'a section takes what it holds as a value');
  assert.ok(!setValue(f.layer, 'dots', 'of', '{[ref("q")]}').ok, 'not what is not there');
  assert.ok(!setValue(f.layer, 'a', 'of', '{[ref("b")]}').ok, "a node's `of` is still a wire");
  const empty = deleteNodes(both.ok ? both.layer : f.layer, ['a', 'b']);
  assert.ok(empty.ok);
  assert.equal(graphOf(empty.layer).notes[0]!.attrs.of, '{[]}', 'a section holding nothing is kept, empty');
  assert.deepEqual(broken(empty.layer), []);
});

test('straight in the composition only notes, markers and drawn shapes are written', () => {
  const comp = tree.root[0]!;
  const m = editTop(comp, { edit: 'add', node: { id: 'drop', tag: 'Marker', attrs: { at: '{1.5}', text: '"the beat"' } } });
  assert.ok(m.ok);
  assert.equal(m.layer.children.at(-1)!.id, 'drop');
  const n = editTop(m.layer, { edit: 'add', node: { id: 'plan', tag: 'Note', attrs: { text: '"badge first"', about: '{ref("badge")}' } } });
  assert.ok(n.ok);
  assert.ok(
    !editTop(m.layer, { edit: 'add', node: { id: 'x', tag: 'Note', attrs: { about: '{ref("bar")}' } } }).ok,
    'a node of a layer is not in the composition',
  );
  for (const tag of ['Text', 'Layer', 'Group', 'Blur', 'Union']) {
    assert.ok(!editTop(m.layer, { edit: 'add', node: { id: 'x', tag } }).ok, `<${tag}> is not written straight in the composition`);
  }
  assert.ok(!editTop(m.layer, { edit: 'delete', nodes: ['badge'] }).ok, 'nor deleted');
  const moved = editTop(n.layer, { edit: 'value', node: 'drop', attr: 'at', value: '{2}' });
  assert.ok(moved.ok);
  assert.equal(moved.layer.children.find((c) => c.id === 'drop')!.attrs.at, '{2}');
  assert.ok(!editTop(n.layer, { edit: 'value', node: 'drop', attr: 'about', value: '{ref("badge")}' }).ok);
  assert.ok(!editTop(n.layer, { edit: 'link', from: 'a', to: 'b' }).ok);
  const r = editTop(n.layer, { edit: 'rename', node: 'plan', to: 'plan-2' });
  assert.ok(r.ok);
  const d = editTop(r.layer, { edit: 'delete', nodes: ['plan-2', 'drop'] });
  assert.ok(d.ok);
  assert.equal(printTree({ ...tree, root: [d.layer] }), printTree(tree), 'added and deleted: the file as it was');
});

test('editTop wraps Rect, Ellipse, Polygon and Star in wired layers and refuses track compositions or duplicate ids', () => {
  const comp = tree.root[0]!;
  const specs: Array<{ tag: string; id: string; attrs: Record<string, string> }> = [
    { tag: 'Rect', id: 'rect1', attrs: { x: '{280}', y: '{135}', start: '{1}', w: '{40}', h: '{50}', fill: '"#123456"' } },
    { tag: 'Ellipse', id: 'ellipse1', attrs: { x: '{130}', y: '{80}', start: '{0}', w: '{80}', h: '{80}', stroke: '"#654321"', strokeWidth: '{4}' } },
    { tag: 'Polygon', id: 'polygon1', attrs: { x: '{200}', y: '{150}', start: '{0.5}', radius: '{25}', sides: '{6}', fill: '"#123456"' } },
    { tag: 'Star', id: 'star1', attrs: { x: '{320}', y: '{240}', start: '{2}', radius: '{30}', points: '{5}', inner: '{0.5}', fill: '"#123456"' } },
  ];
  let current = comp;
  for (const spec of specs) {
    const res = editTop(current, { edit: 'add', node: spec });
    assert.ok(res.ok, res.ok ? '' : res.why);
    const layer = res.layer.children.at(-1)!;
    assert.equal(layer.tag, 'Layer');
    assert.equal(layer.id, spec.id);
    assert.equal(layer.attrs.start, spec.attrs.start);
    assert.equal(layer.attrs.x, spec.attrs.x);
    assert.equal(layer.attrs.y, spec.attrs.y);
    assert.deepEqual(broken(layer), []);
    assert.deepEqual(graphOf(layer).drawn, ['shape']);
    const shape = layer.children.find((c) => c.id === 'shape')!;
    assert.equal(shape.tag, spec.tag);
    assert.equal(shape.attrs.start, undefined);
    assert.equal(shape.attrs.x, undefined);
    assert.equal(shape.attrs.y, undefined);
    // round-trip through TSX printer and parser
    const text = printTree({ ...tree, root: [res.layer] });
    assert.equal(printTree(parseTsx(text)), text);
    // duplicate layer id is refused
    const dup = editTop(res.layer, { edit: 'add', node: spec });
    assert.ok(!dup.ok);
    // inputs are refused for primitive shapes
    const withInputs = editTop(res.layer, { edit: 'add', node: { ...spec, id: spec.id + '_in' }, inputs: ['badge'] });
    assert.ok(!withInputs.ok);
    current = res.layer;
  }
  // Track compositions refuse top-level shapes
  const tracked = parseTsx(`export default (<Composition id="t" width={640} height={360} duration={3} fps={30}><Track id="t1" /></Composition>);`).root[0]!;
  for (const tag of ['Rect', 'Ellipse', 'Polygon', 'Star', 'Path']) {
    const refused = editTop(tracked, { edit: 'add', node: { id: 's1', tag } });
    assert.ok(!refused.ok, `<${tag}> should be refused in a track composition`);
  }
});

for (let seed = 1; seed <= SEEDS; seed++) {
  if (process.env.SEED && Number(process.env.SEED) !== seed) continue;
  test(`monkey ${seed}: every write keeps N1 N2 N3 N5; a refusal changes nothing; undo gives back the bytes`, () => {
    const r = rng(seed * 7919);
    const pick = <T>(xs: T[]): T | undefined => xs[Math.floor(r() * xs.length)];
    let layer = layers[seed % layers.length]!;
    const chosen = new Set<string>();
    let made = 0;
    const kinds = ['Rect', 'Ellipse', 'Star', 'Text', 'Union', 'Subtract', 'Intersect', 'Morph'];
    const tried: Record<string, number> = {};
    for (let i = 0; i < STEPS; i++) {
      const g = graphOf(layer);
      const ids = g.nodes.map((n) => n.id);
      const notes = g.notes.map((n) => n.id);
      const any = () => pick(ids) ?? 'none';
      // a node, or now and then a note: deleted and renamed as nodes are
      const anyOrNote = () => (r() < 0.25 && notes.length ? pick(notes)! : any());
      const op = pick(['add', 'add', 'note', 'section', 'delete', 'rename', 'link', 'link', 'unlink', 'order', 'chain', 'undraw', 'redraw'])!;
      let w: Written;
      let gone: string[] = [];
      let swap: [string, string] | null = null;
      switch (op) {
        case 'section':
          w = addNode(layer, {
            id: `n${++made}`,
            tag: 'Section',
            attrs: {
              title: '"part"',
              of: `{[${ids
                .filter(() => r() < 0.3)
                .map((i) => `ref("${i}")`)
                .join(', ')}]}`,
            },
          });
          break;
        case 'note':
          w = addNode(layer, {
            id: `n${++made}`,
            tag: 'Note',
            attrs: {
              text: '"why"',
              about: `{[${ids
                .filter(() => r() < 0.3)
                .map((i) => `ref("${i}")`)
                .join(', ')}]}`,
            },
          });
          break;
        case 'add': {
          const tag = pick(kinds)!;
          const inputs = ['Union', 'Subtract', 'Intersect', 'Morph'].includes(tag) ? ids.filter(() => r() < 0.4) : [];
          w = addNode(layer, { id: `n${++made}`, tag, attrs: tag === 'Text' ? { text: '"hi"' } : { fill: '"#222"' } }, inputs);
          break;
        }
        case 'delete':
          gone = [...new Set([anyOrNote(), ...(r() < 0.3 ? [any()] : [])])];
          w = deleteNodes(layer, gone);
          break;
        case 'rename':
          swap = [anyOrNote(), r() < 0.2 ? any() : `r${++made}`];
          w = renameNode(layer, ...swap);
          break;
        case 'link':
          w = linkNodes(layer, any(), pick([...g.takes.keys()]) ?? any());
          break;
        case 'unlink': {
          const [d, ins] = pick([...g.takes]) ?? ['none', []];
          w = unlinkNodes(layer, pick(ins) ?? any(), d);
          break;
        }
        case 'order':
          w = orderDrawn(layer, pick(g.drawn) ?? any(), Math.floor(r() * (g.drawn.length + 1)));
          break;
        case 'chain':
          // an effect moved along the chain from Draw to Output, after Draw or another effect (or a node, refused)
          w = chainAfter(layer, pick(g.effects.map((e) => e.id)) ?? any(), pick([...(g.draw ? [g.draw.id] : []), ...g.effects.map((e) => e.id), any()])!);
          break;
        case 'undraw':
          w = setDrawn(layer, pick(g.drawn) ?? any(), false);
          break;
        default:
          w = setDrawn(layer, any(), true);
      }
      tried[`${op} ${w.ok ? 'ok' : 'refused'}`] = (tried[`${op} ${w.ok ? 'ok' : 'refused'}`] ?? 0) + 1;
      if (!w.ok) {
        assert.ok(w.why.length > 0, 'a refusal says why');
        continue;
      }
      const before = printTree(withLayer(tree, layer));
      // who chose to leave a node out of Draw's list: the person, by taking it out; any other write puts it back or
      // takes it into a node
      if (op === 'undraw') chosen.add(graphOf(layer).drawn.find((d) => !graphOf(w.layer).drawn.includes(d))!);
      const after = graphOf(w.layer);
      // the notes stay in the order written, each about nodes there are, following a rename or a delete
      const named = (id: string) => (swap && id === swap[0] ? swap[1] : id);
      const kept = g.notes.filter((n) => !gone.includes(n.id)).map((n) => named(n.id));
      // each note kept stays just above what followed it, when that is still there
      const nextOf = (children: TsxEl[], id: string) => children.slice(children.findIndex((c) => c.id === id) + 1).find((c) => !NOTE_TAGS.has(c.tag))?.id;
      for (const id of kept) {
        const was = g.notes.find((n) => named(n.id) === id)!.id;
        const follows = nextOf(layer.children, was);
        if (follows === undefined || gone.includes(follows)) continue;
        assert.equal(nextOf(w.layer.children, id), named(follows), `seed ${seed} step ${i}: ${op} keeps ${id} above ${follows}`);
      }
      assert.equal(after.notes.length, kept.length + (op === 'note' || op === 'section' ? 1 : 0));
      const keptIds = new Set(after.nodes.map((n) => n.id));
      for (const n of after.notes) for (const a of aboutOf(n)) assert.ok(keptIds.has(a), `seed ${seed} step ${i}: ${n.id} is about ${a}, a node`);
      for (const c of chosen) if (!after.nodes.some((n) => n.id === c) || stateOf(after, c) !== 'unused') chosen.delete(c);
      if (op === 'rename') chosen.clear();
      layer = w.layer;
      const bad = broken(layer, op === 'rename' ? new Set(after.nodes.filter((n) => stateOf(after, n.id) === 'unused').map((n) => n.id)) : chosen);
      assert.deepEqual(bad, [], `seed ${seed} step ${i}: ${op}\n${printTree(withLayer(tree, layer))}`);
      if (op === 'rename') for (const n of after.nodes) if (stateOf(after, n.id) === 'unused') chosen.add(n.id);
      const text = printTree(withLayer(tree, layer));
      assert.equal(printTree(parseTsx(text)), text, 'printed and read again, the same file');
      assert.equal(printTree(parseTsx(before)), before, 'the layer before, as undo gives it back');
    }
    if (process.env.TRIED) console.log(seed, JSON.stringify(tried));
    assert.ok(
      Object.keys(tried).some((k) => k.endsWith('ok')),
      JSON.stringify(tried),
    );
  });
}

test('an effect deleted leaves the chain from Draw to Output whole: what took it takes what it took', () => {
  const title = layers.find((l) => l.id === 'title')!;
  const inOf = (l: TsxEl, id: string) => refsOf(l.children.find((c) => c.id === id)!.attrs.in);
  const one = deleteNodes(title, ['title-shadow']);
  assert.ok(one.ok);
  assert.ok(!one.layer.children.some((c) => c.id === 'title-shadow'));
  assert.deepEqual(inOf(one.layer, 'title-glow'), ['title-draw']);
  const both = deleteNodes(title, ['title-shadow', 'title-glow', 'plate']);
  assert.ok(both.ok);
  assert.deepEqual(inOf(both.layer, 'title-out'), ['title-draw']);
  assert.deepEqual(inOf(both.layer, 'title-draw'), ['words']);
  assert.deepEqual(broken(both.layer), []);
  assert.equal(parseTsx(printTree(withLayer(tree, both.layer))).root.length, 1);
});

test('an effect added goes after the last picture and Output shows it; one given a picture goes right after it', () => {
  let l = addNode(newLayer('card'), { id: 'bg', tag: 'Rect', attrs: { fill: '"#fff"' } });
  assert.ok(l.ok);
  const blur = addNode(l.layer, { id: 'soft', tag: 'Blur', attrs: { radius: '{4}' } });
  assert.ok(blur.ok);
  const glow = addNode(blur.layer, { id: 'shine', tag: 'Glow', attrs: { radius: '{20}' } });
  assert.ok(glow.ok);
  assert.deepEqual(
    glow.layer.children.map((c) => `${c.id}<${refsOf(c.attrs.in)?.join(',') ?? ''}`),
    ['bg<', 'card-draw<bg', 'soft<card-draw', 'shine<soft', 'card-out<shine'],
  );
  assert.deepEqual(graphOf(glow.layer).drawn, ['bg'], 'an effect is never in Draw');
  assert.deepEqual(broken(glow.layer), []);
  const first = addNode(glow.layer, { id: 'shade', tag: 'Shadow' }, ['card-draw']);
  assert.ok(first.ok);
  assert.deepEqual(
    first.layer.children.filter(isEffect).map((c) => `${c.id}<${refsOf(c.attrs.in)?.join(',')}`),
    ['shade<card-draw', 'soft<shade', 'shine<soft'],
  );
  assert.ok(!addNode(glow.layer, { id: 'x', tag: 'Glow' }, ['bg']).ok, 'a shape is no picture an effect takes');
  assert.ok(!addNode(glow.layer, { id: 'x', tag: 'Glow' }, ['soft', 'shine']).ok, 'an effect takes one picture');
});

test('a step looked at alone: a node drawn by itself, or the chain cut after an effect, with nothing else changed', () => {
  const title = layers.find((l) => l.id === 'title')!;
  const before = JSON.stringify(title);
  const ids = (l: TsxEl) => l.children.map((c) => c.id);
  const inOf = (l: TsxEl, id: string) => refsOf(l.children.find((c) => c.id === id)!.attrs.in);
  const plate = lookAt(title, 'plate');
  assert.ok(plate.ok);
  assert.deepEqual(ids(plate.layer), ['plate', 'words', 'title-draw', 'title-out']);
  assert.deepEqual(inOf(plate.layer, 'title-draw'), ['plate']);
  assert.deepEqual(inOf(plate.layer, 'title-out'), ['title-draw']);
  const shadow = lookAt(title, 'title-shadow');
  assert.ok(shadow.ok);
  assert.deepEqual(ids(shadow.layer), ['plate', 'words', 'title-draw', 'title-shadow', 'title-out']);
  assert.deepEqual(inOf(shadow.layer, 'title-out'), ['title-shadow']);
  const draw = lookAt(title, 'title-draw');
  assert.ok(draw.ok);
  assert.deepEqual(inOf(draw.layer, 'title-out'), ['title-draw']);
  assert.ok(!draw.layer.children.some((c) => c.id === 'title-glow'));
  // what is not drawn is left out as by choice (N5): the rest holds
  const all = new Set(ids(title));
  for (const l of [plate.layer, shadow.layer, draw.layer]) assert.deepEqual(broken(l, all), []);
  assert.equal(lookAt(title, 'nope').ok, false);
  assert.equal(lookAt(title, 'title-out').ok, false);
  assert.equal(JSON.stringify(title), before); // the layer given is not changed
});

test('an effect moved after Draw comes first in the chain, and what took it takes what it took', () => {
  const title = layers.find((l) => l.id === 'title')!;
  const w = chainAfter(title, 'title-glow', 'title-draw');
  assert.ok(w.ok);
  if (!w.ok) return;
  const inOf = (id: string) => refsOf(w.layer.children.find((c) => c.id === id)!.attrs.in)?.[0];
  assert.equal(inOf('title-glow'), 'title-draw');
  assert.equal(inOf('title-shadow'), 'title-glow');
  assert.equal(inOf('title-out'), 'title-shadow');
  assert.deepEqual(broken(w.layer), []);
  // its values stay
  assert.equal(w.layer.children.find((c) => c.id === 'title-glow')!.attrs.color, title.children.find((c) => c.id === 'title-glow')!.attrs.color);
  assert.equal(chainAfter(title, 'title-shadow', 'title-draw').ok, false, 'already there');
  assert.equal(chainAfter(title, 'plate', 'title-draw').ok, false, 'not an effect');
});

test('what a step looked at shows: the node and what it takes, or the chain up to the effect', () => {
  const badge = layers.find((l) => l.id === 'badge')!;
  assert.deepEqual([...lookShown(badge, 'donut')!].sort(), ['badge-draw', 'badge-out', 'donut', 'hole', 'ring']);
  const title = layers.find((l) => l.id === 'title')!;
  assert.deepEqual([...lookShown(title, 'title-shadow')!].sort(), ['plate', 'title-draw', 'title-out', 'title-shadow', 'words']);
  assert.equal(lookShown(title, 'nope'), null);
});
