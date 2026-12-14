// Load a pinned composition through the same request as the engine page. No restore or working file required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { createHandler, listen } from '../server/http.ts';
import { checkpoint, head } from '../ops/history.ts';
import { importSource, packSource } from '../ops/source-packages.ts';
import { tmpProject, REPO } from './helpers.ts';

test('the engine gets one complete version or an error, even after the files are changed or deleted', async (t) => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  const p = ctx.project;
  const server = await listen(createHandler(p, { ctx }));
  t.after(async () => {
    server.close();
    await ctx.renderer.close();
  });
  const port = (server.address() as { port: number }).port;
  const rel = 'compositions/demo.tsx';
  const demo = path.join(dir, rel);
  const nested = path.join(dir, 'compositions/inner.tsx');
  const get = async (version: string | undefined) => {
    const q = new URLSearchParams({ tsx: rel, ...(version === undefined ? {} : { version }) });
    const r = await fetch(`http://127.0.0.1:${port}/api/engine-source?${q}`);
    const data = (await r.json()) as { entry?: string; files?: Record<string, string>; version?: string; error?: string };
    return { ...data, status: r.status };
  };
  const absent = checkpoint(p);
  const body = (name: string) =>
    `export default (<Composition id="${name}" width={640} height={360} fps={30} duration={2}><Rect id="box" w={120} h={60} /></Composition>);`;
  fs.writeFileSync(demo, "import Inner from './inner.tsx';\n" + body('demo'));
  const missingImport = checkpoint(p);
  fs.writeFileSync(nested, body('inner'));
  const ready = checkpoint(p);
  fs.writeFileSync(nested, body('later'));
  fs.writeFileSync(demo, body('changed'));
  assert.equal((await get(absent)).status, 404);
  assert.equal((await get(missingImport)).status, 404);
  assert.equal((await get('')).status, 404);
  assert.equal((await get('not-a-commit')).status, 404);
  assert.equal((await get(ready.slice(0, 5))).status, 404);
  const live = await get(undefined);
  assert.equal(live.files?.[live.entry!], body('changed'));
  fs.unlinkSync(demo);
  fs.unlinkSync(nested);
  const r = await get(ready);
  assert.equal(r.status, 200, r.error);
  assert.equal(r.version, ready);
  assert.equal(r.files?.[r.entry!], "import Inner from './inner.tsx';\n" + body('demo'));
  assert.equal(r.files?.[r.entry!.replace('demo.tsx', 'inner.tsx')], body('inner'));
  assert.equal(fs.existsSync(demo), false);
  assert.equal(head(p)?.id, ready);
  const pack = packSource(path.join(REPO, 'engine/library/callouts'), {
    name: '@moga/callouts',
    version: '1.0.0',
    title: 'Callouts',
    description: 'For preview',
  });
  importSource(p, pack.bytes);
  fs.writeFileSync(demo, "import Arrow from '@moga/callouts/arrow-note.tsx';\n" + body('demo'));
  const withPackage = checkpoint(p);
  assert.equal((await get(withPackage)).status, 200);
  fs.writeFileSync(path.join(dir, 'packages/@moga/callouts/arrow-note.tsx'), body('changed'));
  assert.equal((await get(withPackage)).status, 404);
});
