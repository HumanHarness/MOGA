// One element's history: the versions that changed it (a component layer's code too), and putting that element alone
// back to how it was in one of them while every other change since stays (ops/element-history.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { inElement } from '../ops/element-history.ts';
import { jsonProject } from './helpers.ts';
import { patchJson } from './patch-json.ts';

const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const set = (pointer: string, value: unknown, message: string) => patchJson(run, { name: 'teaser', patch: [{ op: 'replace', path: pointer, value }], message });
const element = async (id: string) => {
  const find = (ls: any[]): any => ls.reduce((f: any, l: any) => f ?? (l.id === id ? l : l.elements ? find(l.elements) : null), null);
  return find((await run('get_composition', { name: 'teaser' })).elements);
};

test('a field path is inside an element, or one of its groups', () => {
  assert.ok(inElement('/elements/intro/elements/headline/props/y', 'headline'));
  assert.ok(inElement('/elements/intro/elements/headline/props/y', 'intro'));
  assert.ok(!inElement('/elements/intro/elements/headline/props/y', 'sub'));
  assert.ok(!inElement('/meta/title', 'headline'));
});

test("an element's history lists only the versions that changed it, and it alone goes back to one", async () => {
  const was = (await element('headline')).props.text;
  await set('/elements/0/elements/1/props/text', 'one', 'headline one');
  await set('/elements/3/elements/0/props/text', 'logo', 'logo');
  await set('/elements/0/elements/1/props/text', 'two', 'headline two');
  assert.equal((await element('headline')).props.text, 'two');

  const mine = await run('history', { composition: 'teaser', element: 'headline' });
  assert.deepEqual(
    mine.map((c: any) => c.message),
    ['headline two', 'headline one', '开始记录'],
  );
  // the composition's own history has every change to it
  assert.equal((await run('history', { composition: 'teaser' })).filter((c: any) => c.op === 'put_composition').length, 3);

  const page = { composition: 'teaser', before: mine[0].id, limit: 1 };
  assert.equal((await run('history', page))[0].message, 'logo');
  assert.deepEqual(await run('history', { ...page, element: 'headline' }), [mine[1]]);
  assert.deepEqual(await run('history', { ...page, query: 'HEADLINE' }), [mine[1]]);
  assert.deepEqual(await run('history', { ...page, before: mine[2].id }), []);

  // back to the first version of it: the logo changed in between stays
  await run('restore', { commit: mine[1].id, composition: 'teaser', element: 'headline' });
  assert.equal((await element('headline')).props.text, 'one');
  assert.equal((await element('logo')).props.text, 'logo');
  // and to just before it, as it was at the start
  await run('restore', { commit: mine[1].id, before: true, composition: 'teaser', element: 'headline' });
  assert.equal((await element('headline')).props.text, was);
  assert.equal((await element('logo')).props.text, 'logo');
  // each is a version of its own, in the element's history
  assert.equal((await run('history', { composition: 'teaser', element: 'headline' }))[0].op, 'restore');
});

test("a component layer's history holds its component's code, which goes back with it", async () => {
  await patchJson(run, {
    name: 'teaser',
    patch: [{ op: 'add', path: '/elements/0/elements/-', value: { id: 'btn', type: 'component', props: { tag: 'm3e-button' } } }],
    message: 'add button',
  });
  const dir = path.join(ctx.project.dir, 'components', 'm3e-button');
  const file = fs.readdirSync(dir).find((f) => /^component\.(t|j)sx?$/.test(f))!;
  const src = fs.readFileSync(path.join(dir, file), 'utf8');
  fs.writeFileSync(path.join(dir, file), src + '\n// changed by hand\n');
  // an edit outside MOGA is recorded before the next operation
  await set('/elements/3/elements/0/props/text', 'logo 2', 'logo 2');

  const mine = await run('history', { composition: 'teaser', element: 'btn' });
  assert.deepEqual(
    mine.map((c: any) => c.op),
    ['outside', 'put_composition'],
  );
  // back to just after it was added: its code as it was then
  await run('restore', { commit: mine[1].id, composition: 'teaser', element: 'btn' });
  assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), src);
  assert.equal((await element('logo')).props.text, 'logo 2');
  // to before it was added: it is taken out
  await run('restore', { commit: mine[1].id, before: true, composition: 'teaser', element: 'btn' });
  assert.equal(await element('btn'), null);
});
