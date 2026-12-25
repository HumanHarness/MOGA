// add_code: a page the author writes, added as a layer from its file, and what lint says of how it moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject('code'));
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('add_code adds a page from a file; lint names a network load and a page on its own clock', async () => {
  const f = path.join(ctx.project.dir, 'spin.html');
  fs.writeFileSync(f, '<script type="module">import * as T from "https://cdn.example.com/three.js"; requestAnimationFrame(() => {});</script>');
  const r = await run('add_code', { composition: 'code', into: 'dots', id: 'spin', file: 'spin.html', w: 400, h: 300, x: 300, y: 900 });
  assert.deepEqual(r.box, { x: 300, y: 900, w: 400, h: 300 });
  const issues = (await run('lint', { composition: 'code', render: false })).issues.filter((x: any) => x.element === 'spin');
  assert.deepEqual(issues.map((x: any) => x.rule).sort(), ['code/clock', 'code/network']);
  await assert.rejects(run('add_code', { composition: 'code', html: '<p>x</p>', file: 'spin.html' }), /one of the two/);
  // the same id again: the file edited and added again replaces the page, and the box stays
  fs.writeFileSync(f, '<canvas></canvas><script>window.seek = () => {};</script>');
  const again = await run('add_code', { composition: 'code', id: 'spin', file: 'spin.html' });
  assert.equal(again.updated, true);
  assert.deepEqual(again.box, { x: 300, y: 900, w: 400, h: 300 });
  const lint = (await run('lint', { composition: 'code', render: false })).issues.filter((x: any) => x.element === 'spin');
  assert.deepEqual(lint, []);
  await assert.rejects(run('add_code', { composition: 'code', id: 'dots', html: '<p>x</p>' }), /already/);
});
