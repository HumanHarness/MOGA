// A project adds Studio panels as plugins: plugins/<id>/plugin.json and a page. The example project ships none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('a project adds Studio panels as plugins', async () => {
  assert.deepEqual(await run('list_plugins', {}), []);
  const dir = path.join(ctx.project.dir, 'plugins', 'shots');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ title: '镜头', icon: 'video', order: 30 }));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  // a folder without plugin.json is not a plugin
  fs.mkdirSync(path.join(ctx.project.dir, 'plugins', 'notes'));
  assert.deepEqual(await run('list_plugins', {}), [{ id: 'shots', title: '镜头', icon: 'video', place: 'side', order: 30, url: '/plugins/shots/index.html' }]);
});
