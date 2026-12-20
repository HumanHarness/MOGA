// SEED=2309 STEPS=100 node --import ./test/home.ts --test test/layer-edits-monkey.test.ts
// Each layer remembers the stretch of the original motion it should draw, independent of how the file divides the keys.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { bezier } from '../core/core.ts';
import { stopsOf } from '../core/tsx-values.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tmpProject } from './helpers.ts';
import { pick } from './monkey/catalogue.ts';
import { random } from './monkey/project.ts';

type Layer = { id: string; start: number; length: number; offset: number };
const fps = 10;
const source = `export default (
  <Composition id="film" width={640} height={480} fps={10} duration={8}>
    <Layer id="dot" start={1} duration={4} x={[{at:0,value:0},{at:4,value:160,ease:[0.4,0,0.2,1]}]}>
      <Rect id="box" w={[{at:0,value:20},{at:2,value:60},{at:4,value:40}]} h={20} />
      <Draw id="draw" in={[ref("box")]} /><Output id="out" in={ref("draw")} />
    </Layer>
  </Composition>
);`;

function sample(src: string, t: number) {
  const stops = stopsOf(src);
  assert.ok(stops);
  let a = stops[0]!;
  if (t <= a.at) return Number(a.value);
  for (const b of stops.slice(1)) {
    if (t <= b.at) {
      const u = (t - a.at) / (b.at - a.at);
      const p = Array.isArray(b.ease) ? bezier(u, [b.ease[0]!, b.ease[1]!, b.ease[2]!, b.ease[3]!]) : u;
      return Number(a.value) + (Number(b.value) - Number(a.value)) * p;
    }
    a = b;
  }
  return Number(a.value);
}
function check(file: string, layers: Layer[]) {
  const written = parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children;
  assert.deepEqual(
    written.map((e) => e.id),
    layers.map((l) => l.id),
  );
  assert.equal(new Set(layers.map((l) => l.id)).size, layers.length);
  for (const [i, l] of layers.entries()) {
    const e = written[i]!;
    const frames = (name: string) => Math.round(Number(e.attrs[name]!.slice(1, -1)) * fps);
    assert.deepEqual([frames('start'), frames('duration')], [l.start, l.length]);
    const x = e.attrs.x!,
      w = e.children[0]!.attrs.w!;
    for (const src of [x, w]) assert.ok(stopsOf(src)?.every((k) => k.at >= 0 && k.at * fps <= l.length + 1e-6));
    for (let f = 0; f <= l.length; f++) {
      const orig = l.offset + f;
      assert.ok(Math.abs(sample(x, f / fps) - 160 * bezier(orig / 40, [0.4, 0, 0.2, 1])) < 0.002, `${l.id} x at frame ${f}`);
      assert.ok(Math.abs(sample(w, f / fps) - (orig < 20 ? 20 + 2 * orig : 80 - orig)) < 0.001, `${l.id} width at frame ${f}`);
    }
  }
}

test('layer shortcuts walk the enabled operations and preserve every frame and the stack', async () => {
  const seed = Number(process.env.SEED ?? 2309),
    steps = Number(process.env.STEPS ?? 100);
  assert.ok(Number.isSafeInteger(steps) && steps > 0);
  const r = random(seed);
  const dir = tmpProject(),
    file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  const ctx = createContext(dir);
  const run = (name: string, input: Record<string, unknown> = {}) => registry.run(name, { composition: 'film', ...input }, ctx);
  let layers: Layer[] = [{ id: 'dot', start: 10, length: 40, offset: 0 }];
  let clipboard: { layer: Layer; version: string; source: 'cut' | 'copy' } | undefined;
  const past: Layer[][] = [],
    future: Layer[][] = [];
  let at = 30;
  const trace: string[] = [];
  const seen = new Set<string>();
  const edit = (next: Layer[]) => {
    past.push(layers);
    layers = next;
    future.length = 0;
  };
  try {
    for (let step = 0; step < steps; step++) {
      const inside = layers.filter((l) => l.start < at && at < l.start + l.length);
      const enabled = new Set(['seek']);
      if (layers.length) for (const a of ['copy', 'cut', 'delete', 'edge']) enabled.add(a);
      if (inside.length) enabled.add('split');
      if (clipboard && at + clipboard.layer.length <= 80) enabled.add('paste');
      if (past.length) enabled.add('undo');
      if (future.length) enabled.add('redo');
      const missing = [...enabled].filter((a) => !seen.has(a));
      const action = pick(r, missing.length ? missing : [...enabled]);
      const l = pick(r, action === 'split' ? inside : layers);
      trace.push(`${action} ${l?.id ?? ''} @${at}`);
      switch (action) {
        case 'seek': {
          const frames = l ? [l.start, l.start + l.length, l.start + Math.floor(l.length / 2), Math.floor(r() * 40)] : [0, 10, 20, 30];
          at = pick(
            r,
            frames.filter((f) => f !== at),
          );
          break;
        }
        case 'edge': {
          const edge = pick(r, [l.start, l.start + l.length]);
          await assert.rejects(run('split_element', { element: l.id, at: `${edge}f` }), /inside/);
          break;
        }
        case 'split': {
          const out = await run('split_element', { element: l.id, at: `${at}f` });
          assert.ok(out && typeof out === 'object' && 'added' in out && typeof out.added === 'string');
          const length = at - l.start;
          const tail = { id: out.added, start: at, length: l.length - length, offset: l.offset + length };
          edit(layers.toSpliced(layers.indexOf(l), 1, { ...l, length }, tail));
          break;
        }
        case 'copy': {
          const out = await run('timeline_rows');
          assert.ok(out && typeof out === 'object' && 'version' in out && (typeof out.version === 'string' || out.version === null));
          clipboard = { source: action, layer: l, version: out.version ?? 'start' };
          break;
        }
        case 'cut':
        case 'delete': {
          const out = await run('delete_elements', { elements: [l.id], cut: action === 'cut' });
          if (action === 'cut') {
            assert.ok(out && typeof out === 'object' && 'fromVersion' in out && typeof out.fromVersion === 'string');
            clipboard = { source: action, layer: l, version: out.fromVersion };
          }
          edit(layers.filter((x) => x !== l));
          break;
        }
        case 'paste': {
          assert.ok(clipboard);
          const { layer, version } = clipboard;
          if (!layers.some((l) => l.id === layer.id)) seen.add(clipboard.source + '-removed-paste');
          const out = await run('paste_elements', { elements: [layer.id], fromVersion: version, at: at / fps });
          assert.ok(out && typeof out === 'object' && 'elements' in out && Array.isArray(out.elements));
          edit([...layers, { ...layer, id: out.elements[0].element, start: at }]);
          break;
        }
        case 'undo':
        case 'redo': {
          await registry.run(action, {}, ctx);
          (action === 'undo' ? future : past).push(layers);
          layers = (action === 'undo' ? past : future).pop()!;
          break;
        }
      }
      seen.add(action);
      check(file, layers);
    }
    if (seed === 2309 && steps >= 100)
      for (const op of ['seek', 'copy', 'cut', 'delete', 'edge', 'split', 'paste', 'undo', 'redo', 'cut-removed-paste', 'copy-removed-paste'])
        assert.ok(seen.has(op), `did not exercise ${op}`);
  } catch (cause) {
    throw new Error(`SEED=${seed} STEPS=${steps}\n${trace.join('\n')}`, { cause });
  }
});
