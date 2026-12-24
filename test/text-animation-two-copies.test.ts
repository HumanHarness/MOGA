// A text's per-character animation taken off on one device while the other still has it under the hand (#1812): its
// stagger dragged, its keys moved, its words changed. The two copies and the room end with one text, the animation
// that was taken off does not come back from a setting alone, and the words are kept.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { addUnitValue, isUnitValue, removeAnimator } from '../core/text-animator.ts';
import { file, member, ready, until, type Member } from './collaboration-member.ts';
import { memoryRoom, settle, ticking, virtualClock } from './live-room.ts';

virtualClock();
type Put = { attr: string; value: string | null };
const set = (m: Member, sets: Put[]) =>
  ticking(m.run('set_tsx_attrs', { path: file, sets: sets.map((s) => ({ element: 'title', ...s })) }) as Promise<unknown>);
const source = (m: Member) => fs.readFileSync(path.join(m.dir, file), 'utf8');
/** The attributes written on the title. */
const written = (m: Member) => new Set([.../<Text\b([^]*?)>/.exec(source(m))![1]!.matchAll(/\b([A-Za-z]+)=/g)].map((x) => x[1]!));

const hands: { name: string; sets: Put[]; back?: string }[] = [
  { name: 'its stagger dragged', sets: [{ attr: 'stagger', value: '{0.12}' }] },
  {
    name: 'its split and order changed',
    sets: [
      { attr: 'split', value: '"words"' },
      { attr: 'staggerFrom', value: '"center"' },
    ],
  },
  { name: 'its mask changed', sets: [{ attr: 'unitMask', value: '{true}' }] },
  // the keys of one value moved are that value written again: it is there for both, or for neither
  { name: 'its keys moved', sets: [{ attr: 'unitOpacity', value: '{keys([[0.5, 0], [1.5, 1]])}' }], back: 'unitOpacity' },
];

for (const { name, sets, back } of hands)
  for (const first of ['the removal', 'the hand'] as const)
    test(`a text's animation taken off while it has ${name} on the other device, ${first} heard first`, async (t) => {
      const room = memoryRoom('owner', undefined, 'org_team');
      const a = member(t, room, 'A', true);
      await ready(room, [a], 1);
      fs.writeFileSync(path.join(a.dir, file), source(a).replace('<Rect id="bar"', '<Text id="title" text="发布" />\n      <Rect id="bar"'));
      a.sync.noteWrite(path.join(a.dir, file));
      await set(
        a,
        [...addUnitValue(new Set(), 'unitOpacity', 0), ...addUnitValue(new Set(), 'unitY', 0)].filter(
          (s, i, all) => all.findIndex((x) => x.attr === s.attr) === i,
        ),
      );
      const b = member(t, room, 'B');
      const quiet = async () => {
        await until([a, b], () => [a, b].every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending));
        await settle();
        assert.equal(source(a), source(b));
      };
      await settle();
      await quiet();
      a.hold(true);
      b.hold(true);
      await set(a, removeAnimator(written(a)));
      await set(b, sets);
      const [x, y] = first === 'the removal' ? [a, b] : [b, a];
      x.hold(false);
      await settle();
      y.hold(false);
      await quiet();
      const values = [...written(a)].filter(isUnitValue);
      assert.deepEqual(values, back && first === 'the removal' ? [back] : [], 'no value of the animation but one written again after it was taken off');
      assert.ok(source(a).includes('发布'));
      // and it can be taken off again whole, from either copy
      const rest = removeAnimator(written(b));
      if (rest.length) await set(b, rest);
      await quiet();
      assert.deepEqual(
        [...written(a)].filter((x) => /^(unit|stagger|split|glyphs)/.test(x)),
        [],
      );
    });
