// A tree read again keeps the parts nobody changed (core/tree-share.ts), at random: a film of layers with nodes, changed
// one edit at a time (a value set, taken away or put in another order; an element added, deleted, moved, renamed) and
// parsed whole again. The tree taken always says exactly what was read, in its order; an element that says the same as
// before is the same object, however others moved round it; the tree held is never changed. Seeded: SEED=7 replays one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareTree } from '../core/tree-share.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { random } from './monkey/project.ts';

const read = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const freeze = (v: unknown): void => {
  if (typeof v !== 'object' || v === null || Object.isFrozen(v)) return;
  Object.freeze(v);
  Object.values(v).forEach(freeze);
};
const el = (id: string, children: TsxEl[] = []): TsxEl => ({ id, tag: 'Rect', attrs: { x: '{1}', y: '{2}' }, children });
const film = (layers: TsxEl[]): TsxTree => ({ $tsx: 1, tops: [], form: 'value', root: [{ id: 'main', tag: 'Composition', attrs: {}, children: layers }] });

const only = process.env.SEED ? Number(process.env.SEED) : null;
for (let seed = 1; seed <= 40; seed++) {
  if (only !== null && only !== seed) continue;
  test(`monkey ${seed}: what is taken says what was read, and what nobody changed is the object held`, () => {
    const r = random(seed);
    const at = (n: number) => Math.floor(r() * n);
    let made = 0;
    let held = film(Array.from({ length: 6 }, () => el(`l${made++}`, [el('fill'), el('stroke')])));
    for (let i = 0; i < 60; i++) {
      freeze(held);
      const next = read(held);
      const layers = next.root[0]!.children;
      const one = layers[at(layers.length)];
      const kind = at(8);
      if (kind === 0 || !one) layers.splice(at(layers.length + 1), 0, el(`l${made++}`, [el('fill')]));
      else if (kind === 1) one.attrs.x = `{${at(3)}}`;
      else if (kind === 2) delete one.attrs.y;
      else if (kind === 3) one.attrs = Object.fromEntries(Object.entries(one.attrs).reverse());
      else if (kind === 4) layers.splice(layers.indexOf(one), 1);
      else if (kind === 5) layers.splice(at(layers.length), 0, ...layers.splice(layers.indexOf(one), 1));
      else if (kind === 6) one.id = `l${made++}`;
      else if (one.children[0]) one.children[0].attrs.y = `{${at(3)}}`;
      const said = JSON.stringify(next);
      const was = new Map(held.root[0]!.children.map((l) => [l.id, l]));
      const got = shareTree(held, next);
      assert.equal(JSON.stringify(got), said, `edit ${i} (${kind})`);
      if (said === JSON.stringify(held)) assert.equal(got, held, 'nothing changed: the tree held');
      for (const l of got.root[0]!.children) {
        const before = was.get(l.id);
        if (before && JSON.stringify(before) === JSON.stringify(l)) assert.equal(l, before, `edit ${i} (${kind}): ${l.id} was not changed`);
      }
      held = got;
    }
  });
}

test('two elements of one id are each taken as read', () => {
  const held = [el('a'), { ...el('a'), tag: 'Text' }];
  const next = read([held[1]!, held[0]!]);
  assert.deepEqual(shareTree(held, next), [held[1], held[0]]);
});
