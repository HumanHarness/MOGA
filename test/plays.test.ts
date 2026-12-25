// Where a change plays differently (ops/plays.ts): the compare tab's play bar lights the stretches where the two
// versions' frames differ, in the colour of what happened there (added, removed, changed), not every element's whole
// span; a change that plays the same lights nothing. The Studio's copy joins them per status (change-ranges.ts).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { changeRanges, changeStart, type RangeUnit } from '../studio/features/change-ranges.ts';
import { jsonProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
// a first version to start from
before(() => run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 150 } }));
const head = async () => (await run('history', { limit: 1 }))[0].id as string;
type Play = { from: number; to: number; status: string };
const playsFor = async (from: string, to: string, id: string): Promise<Play[]> => {
  const c = await run('changes', { from, to, plays: true });
  const u = c.units.find((x: { layer?: string }) => x.layer === id);
  assert.ok(u, `a unit for ${id}`);
  return u.plays;
};

test('a restyled element plays differently wherever it is on screen, and only there', async () => {
  const from = await head();
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 333 } });
  const plays = await playsFor(from, await head(), 'logo');
  assert.ok(plays.length >= 1);
  assert.ok(plays.every((p) => p.status === 'changed'));
  // the logo is in the end card (8 s on): nothing earlier is lit
  assert.ok(plays[0]!.from >= 7.9, JSON.stringify(plays));
  // without plays the answer stays as it was
  const plain = await run('changes', { from, to: await head() });
  assert.equal(plain.units[0].plays, undefined);
});

test('a motion moved later lights the stretch where the two differ, not the whole element', async () => {
  const from = await head();
  await run('edit_elements', { composition: 'teaser', elements: [{ element: 'sub', motion: [{ use: 'rise-soft', at: 1.4 }] }] });
  const plays = await playsFor(from, await head(), 'sub');
  assert.ok(plays.length >= 1, 'it plays differently somewhere');
  assert.ok(plays.every((p) => p.status === 'changed'));
  const lit = plays.reduce((s, p) => s + (p.to - p.from), 0);
  // the intro is 2.667 s long; the two entrances differ from 0.6 s until the later one has landed
  assert.ok(plays[0]!.from >= 0.5, JSON.stringify(plays));
  assert.ok(lit < 2.6, `less than the whole element: ${JSON.stringify(plays)}`);
});

test('an element cut short lights red where only the old version still shows it', async () => {
  const from = await head();
  await run('edit_elements', { composition: 'teaser', elements: [{ element: 'url', end: 1.5 }] });
  const plays = await playsFor(from, await head(), 'url');
  // it now leaves 1.5 s into the end card (9.5 s): from there to the end only the old version shows it
  assert.ok(
    plays.some((p) => p.status === 'removed' && Math.abs(p.from - 9.5) < 0.05),
    JSON.stringify(plays),
  );
});

test('a renamed element plays the same: nothing to light', async () => {
  const from = await head();
  await run('edit_elements', { composition: 'teaser', elements: [{ element: 'kicker', name: '小标' }] });
  assert.deepEqual(await playsFor(from, await head(), 'kicker'), []);
});

test('moving a nested composition plays differently from the first changed frame', async () => {
  const from = await head();
  await run('edit_elements', {
    composition: 'teaser',
    elements: [
      {
        element: 'intro',
        keyframes: {
          rotate: [
            { t: 1, v: 0 },
            { t: 2, v: 90, ease: 'linear' },
          ],
        },
      },
    ],
  });
  const plays = await playsFor(from, await head(), 'intro');
  assert.equal(plays[0]?.status, 'changed');
  assert.ok(plays[0]!.from > 1 && plays[0]!.from < 1.1, JSON.stringify(plays));
});

test("the Studio joins each status's stretches, and falls back to the spans when the sides are shifted", () => {
  const place = (start: number, end: number) => ({ start, end, enter: start, at: start });
  const units = [
    { status: 'changed', after: place(0, 4), plays: [{ from: 1, to: 2, status: 'changed' }] },
    {
      status: 'changed',
      after: place(0, 4),
      plays: [
        { from: 1.5, to: 3, status: 'changed' },
        { from: 3, to: 4, status: 'added' },
      ],
    },
    { status: 'removed', before: place(5, 6), plays: [{ from: 5, to: 6, status: 'removed' }] },
  ] as RangeUnit[];
  assert.deepEqual(changeRanges(units), [
    { from: 1, to: 3, status: 'changed' },
    { from: 3, to: 4, status: 'added' },
    { from: 5, to: 6, status: 'removed' },
  ]);
  // the before side played a second later: no shared clock, each unit where it is
  assert.deepEqual(changeRanges(units, 1), [
    { from: 0, to: 4, status: 'changed' },
    { from: 4, to: 5, status: 'removed' },
  ]);
});

test('a changed row takes the playhead where its change starts playing, else where it is', () => {
  const place = (start: number, end: number) => ({ start, end, enter: start, at: start });
  const u = (x: Partial<RangeUnit>) => ({ status: 'changed', ...x }) as RangeUnit;
  assert.equal(
    changeStart(
      u({
        after: place(0, 4),
        plays: [
          { from: 2.5, to: 3, status: 'changed' },
          { from: 1.2, to: 1.5, status: 'added' },
        ],
      }),
    ),
    1.2,
  );
  assert.equal(changeStart(u({ after: place(3, 4) })), 3);
  assert.equal(changeStart(u({ status: 'removed', before: place(5, 6) })), 5);
  assert.equal(changeStart(u({})), null);
});
