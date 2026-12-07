// The picture a project's card on the Home shows (project_cover): a still of its main composition in light and dark,
// kept where list_projects finds it, and drawn again only once that frame changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

test("a project's cover is a still of a composition in each theme, listed with the project", async () => {
  const ctx = createContext(tmpProject('kinetic-type'));
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const p = await run('open_project', { dir: ctx.project.dir });
  // kinetic-type has no main: the first composition, 40% of the way through
  const c = await run('project_cover', {});
  assert.equal(c.composition, 'showcase');
  assert.match(c.t, /^\d+f$/);
  assert.deepEqual(c.cover, { light: 'out/cover/light.png', dark: 'out/cover/dark.png' });
  const light = fs.readFileSync(path.join(ctx.project.dir, c.cover.light));
  const dark = fs.readFileSync(path.join(ctx.project.dir, c.cover.dark));
  assert.equal(light.subarray(1, 4).toString(), 'PNG');
  assert.notDeepEqual(light, dark);
  const listed = (await run('list_projects', {})).find((x: any) => x.id === p.id);
  assert.deepEqual(listed.cover, c.cover);
  // asked again, nothing is drawn: the same frame comes from the kept library cover
  const covers = fs.readdirSync(path.join(ctx.project.dir, 'out', 'covers')).length;
  await run('project_cover', { theme: 'dark' });
  assert.equal(fs.readdirSync(path.join(ctx.project.dir, 'out', 'covers')).length, covers);
  await assert.rejects(run('project_cover', { composition: 'nope' }), /nope/);
  await ctx.renderer.close?.();
});
