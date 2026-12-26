// One element's history: the versions that changed it, and none that only changed what is beside it
// (ops/element-history.ts); putting it alone back is ops/registry/tsx-restore.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

test('an element lists the changes to it and to what it holds, not those beside it', async () => {
  const ctx = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const set = (element: string, value: number) => run('set_param', { composition: 'teaser', element, name: 'rotate', value });
  await set('headline', 0.5);
  await set('kicker', 0.5);
  await set('headline', 0.7);
  await run('delete_elements', { composition: 'teaser', elements: ['kicker'] });
  const ops = async (element: string, more = {}) => (await run('history', { composition: 'teaser', element, ...more })).map((c: any) => c.op);
  assert.deepEqual((await ops('headline')).slice(0, 2), ['set_param', 'set_param']);
  assert.deepEqual((await ops('kicker')).slice(0, 2), ['delete_elements', 'set_param']);
  assert.equal((await ops('headline', { limit: 1 })).length, 1);
});
