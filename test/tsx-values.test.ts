// A node's value in a composition in TSX as the tab column reads and writes it (studio/features/tsx-values.ts): every
// value of the fixtures read into its kind and written back gives the same source, keyframes are worked out at a time
// and set at the playhead, and what is no kind stays its source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { canonValue, type TsxEl } from '../core/tsx-tree.ts';
import { keyAt, keyedAt, sourceOf, valueAt, valueOf } from '../studio/features/tsx-values.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const FIXTURES = ['layers.tsx', 'particles.tsx', 'filter.tsx', 'displace.tsx']
  .map((f) => path.join(REPO, 'engine/fixture/source', f))
  .filter((f) => fs.existsSync(f));

test('every value of the fixtures is read into a kind and written back as the same source', () => {
  const kinds = new Set<string>();
  const walk = (e: TsxEl) => {
    for (const [name, src] of Object.entries(e.attrs)) {
      const v = valueOf(src);
      kinds.add(v.kind);
      assert.equal(canonValue(sourceOf(v)), canonValue(src), `${e.id}.${name}`);
    }
    e.children.forEach(walk);
  };
  for (const f of FIXTURES) parseTsx(fs.readFileSync(f, 'utf8')).root.forEach(walk);
  for (const k of ['number', 'color', 'text', 'keys', 'ref', 'source']) assert.ok(kinds.has(k), k);
});

test('values are read by kind', () => {
  assert.deepEqual(valueOf('{120}'), { kind: 'number', n: 120 });
  assert.deepEqual(valueOf('{-0.5}'), { kind: 'number', n: -0.5 });
  assert.deepEqual(valueOf('{true}'), { kind: 'switch', on: true });
  assert.deepEqual(valueOf('"#f5a524"'), { kind: 'color', color: '#f5a524' });
  assert.deepEqual(valueOf('"Layers and nodes"'), { kind: 'text', text: 'Layers and nodes' });
  assert.deepEqual(valueOf("{ref('a')}"), { kind: 'ref', ids: ['a'], list: false });
  assert.deepEqual(valueOf("{[ref('a'), ref('b')]}"), { kind: 'ref', ids: ['a', 'b'], list: true });
  assert.equal(valueOf('{(t) => t * 20}').kind, 'source');
  assert.equal(valueOf('{[1, 2]}').kind, 'source', 'a list that is not keyframes is source');
  assert.equal(valueOf('{[{ at: 0, value: x }]}').kind, 'source', 'keyframes holding an expression are source');
});

test('keyframes are worked out between them and set at the playhead', () => {
  const v = valueOf("{[{ at: 0, value: 0 }, { at: 0.8, value: 1, ease: 'out' }]}");
  assert.equal(v.kind, 'keys');
  if (v.kind !== 'keys') return;
  assert.ok(v.numeric);
  assert.equal(valueAt(v.stops, -1), 0);
  assert.equal(valueAt(v.stops, 0.4), 0.5);
  assert.equal(valueAt(v.stops, 2), 1);
  const added = keyAt(v.stops, 0.4, 0.7);
  assert.deepEqual(
    added.map((s) => s.at),
    [0, 0.4, 0.8],
  );
  assert.ok(keyedAt(added, 0.4));
  const changed = keyAt(added, 0.4001, 0.9);
  assert.equal(changed.length, 3, 'a keyframe within half a frame is the same one');
  assert.equal(changed[1]!.value, 0.9);
  assert.equal(changed[2]!.ease, 'out', 'a keyframe keeps its ease');
});
