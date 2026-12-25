// Taking back one element's part of a change (compare mode's 撤回此改动, review_change rollback): a new version that
// puts back only the fields the change touched on that element, each to its value before it; a field a later edit
// changed again is left as it is and named as a conflict, unless forced; an element the change added goes, one it
// deleted comes back with its props (docs/decisions/studio.md#compare-mode).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { attrIn, readFilm } from './film.ts';
import { filmProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(filmProject());
const agent = { ...createContext(ctx.project.dir), surface: 'mcp' as const };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
after(() => {
  ctx.renderer.close();
  agent.renderer.close();
});
const LOGO = 'c:teaser/endcard/logo';
const Y = '/root/teaser/children/endcard/children/logo/attrs/y';
const logo = (attr: string) => attrIn(ctx.project.dir, 'logo', attr);
/** The ids of the elements in the end card, or at the top of the film, as they are written. */
const ids = (group?: string) => {
  const root = parseTsx(readFilm(ctx.project.dir)).root[0]!;
  return (group ? root.children.find((e) => e.id === group)! : root).children.map((e) => e.id);
};
const head = async () => (await run('history', { limit: 1 }))[0].id as string;

test('only the fields the change touched go back, as a new version; a field edited again since is a conflict, kept unless forced', async () => {
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 150, y: 600, opacity: 0.9 } });
  const from = await head();
  // the change: two fields of the logo
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 260, y: 640 } }, agent);
  const to = await head();
  // later: the person moves the logo again, and touches a field the change did not
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { y: 700, opacity: 0.5 } });
  const kept = (await run('history', { limit: 50 })).length;

  // the compare view knows before anything is written
  const unit = (await run('changes', { from, to })).units.find((u: { id: string }) => u.id === LOGO);
  assert.deepEqual(unit.conflicts, [{ path: Y, before: '{600}', after: '{640}', now: '{700}' }]);

  const r = await run('review_change', { from, to, units: [LOGO], decision: 'rollback' });
  assert.equal(logo('size'), 150, 'a touched field goes back');
  assert.equal(logo('y'), 700, 'the field edited again since is left as it is');
  assert.equal(logo('opacity'), 0.5, 'a field the change did not touch stays');
  assert.deepEqual(r.conflicts, [{ unit: LOGO, path: Y, before: '{600}', after: '{640}', now: '{700}' }]);
  assert.deepEqual(r.units, [LOGO]);
  // a new version on top; the versions before it are as they were
  const list = await run('history', { limit: 50 });
  assert.equal(list.length, kept + 1);
  assert.match(list[0].message, /撤回/);
  assert.ok(list.some((c: { id: string }) => c.id === to));

  // forced: the conflicting field goes back too
  await run('review_change', { from, to, units: [LOGO], decision: 'rollback', force: true });
  assert.equal(logo('y'), 600);
  assert.equal(logo('opacity'), 0.5);
  const back = (await run('changes', { from, to })).units.find((u: { id: string }) => u.id === LOGO);
  assert.equal(back.now, 'before');
  assert.equal(back.decision, 'rolled_back');
  assert.equal(back.conflicts, undefined);

  // undo takes the revert back, as any edit
  await run('undo', {});
  assert.equal(logo('y'), 700);
});

test('every touched field edited again since: nothing is written and the element is not marked taken back', async () => {
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 100 } });
  const from = await head();
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 120 } }, agent);
  const to = await head();
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 140 } });
  const r = await run('review_change', { from, to, units: [LOGO], decision: 'rollback' });
  assert.equal(logo('size'), 140);
  assert.deepEqual(r.units, []);
  assert.equal(r.conflicts.length, 1);
  const u = (await run('changes', { from, to })).units.find((x: { id: string }) => x.id === LOGO);
  assert.notEqual(u.decision, 'rolled_back');
});

test('an element the change created goes; one it deleted comes back with its props, where it was', async () => {
  const from = await head();
  const was = readFilm(ctx.project.dir);
  await run('delete_elements', { composition: 'teaser', elements: ['logo'] }, agent);
  await run('add_elements', { composition: 'teaser', start: 0, items: [{ kind: 'text' }] }, agent);
  const to = await head();
  const units = (await run('changes', { from, to })).units as { id: string; status: string }[];
  const added = units.find((u) => u.status === 'added')!;
  const removed = units.find((u) => u.status === 'removed')!;
  assert.equal(removed.id, LOGO);

  await run('review_change', { from, to, units: [added.id], decision: 'rollback' });
  assert.ok(!ids().includes('text'), 'the created element goes');
  await run('review_change', { from, to, units: [LOGO], decision: 'rollback' });
  assert.equal(readFilm(ctx.project.dir), was, 'the deleted element comes back where it was, as it was');
});

test('an element the change created and a later edit changed is a conflict: it stays unless forced', async () => {
  const from = await head();
  await run('add_elements', { composition: 'teaser', start: 0, items: [{ kind: 'text' }] }, agent);
  const to = await head();
  await run('set_props', { composition: 'teaser', layer: 'text', props: { y: 300 } });
  const id = (await run('changes', { from, to })).units.find((u: { status: string }) => u.status === 'added').id;
  const r = await run('review_change', { from, to, units: [id], decision: 'rollback' });
  assert.equal(r.conflicts.length, 1);
  assert.ok(ids().includes('text'), 'kept: it was edited since');
  await run('review_change', { from, to, units: [id], decision: 'rollback', force: true });
  assert.ok(!ids().includes('text'));
});

test("over MCP the take-back's answer keeps its conflicts, a whole element's value shortened", async () => {
  const { compactEdit } = await import('../mcp/compact.ts');
  const r = {
    decision: 'rolled_back',
    units: [],
    conflicts: [
      { unit: LOGO, path: '/elements/endcard/elements/logo/props/y', before: 600, after: 640, now: 700 },
      { unit: 'c:teaser/sticker', path: '/elements/sticker', before: undefined, after: { id: 'sticker' }, now: { id: 'sticker', y: 300 } },
    ],
  };
  assert.deepEqual((compactEdit(r, 'teaser', undefined) as { conflicts: unknown }).conflicts, [
    r.conflicts[0],
    { unit: 'c:teaser/sticker', path: '/elements/sticker', before: undefined, after: 'changes { from, to } shows it', now: 'changes { from, to } shows it' },
  ]);
});
