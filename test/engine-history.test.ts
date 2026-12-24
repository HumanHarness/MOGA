// Load a pinned composition through the same request as the engine page. No restore or working file required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createHandler, listen } from '../server/http.ts';
import { checkpoint, head } from '../ops/history.ts';
import { importSource, packSource } from '../ops/source-packages.ts';
import { jsonProject, tmpProject, REPO } from './helpers.ts';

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

test('four branch pictures stay pinned through later edits and a mixed history comparison', async (t) => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  const p = ctx.project;
  const server = await listen(createHandler(p, { ctx, registry }));
  t.after(async () => {
    server.close();
    await ctx.renderer.close();
  });
  const port = (server.address() as { port: number }).port;
  const request = async (params: Record<string, string>) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/engine-source?${new URLSearchParams(params)}`);
    const data = (await r.json()) as { entry: string; files: Record<string, string>; version?: string; branch?: string; error?: string };
    return { ...data, status: r.status };
  };
  const tsx = 'compositions/main.tsx';
  const child = 'compositions/nested/layers.tsx';
  const source = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
  fs.mkdirSync(path.dirname(path.join(dir, child)), { recursive: true });
  fs.writeFileSync(path.join(dir, child), source);
  fs.writeFileSync(
    path.join(dir, tsx),
    `import Layers from './nested/layers.tsx';
export default (<Composition id="main" width={1280} height={720} fps={30} duration={3}><Layers id="card" /></Composition>);`,
  );
  const base = checkpoint(p);
  const log = () => fs.readFileSync(path.join(dir, 'history/commits.jsonl'), 'utf8');
  const original = log();
  const edit = async (branch: string, expected: string, radius: number) => {
    const result = (await registry.run('set_branch_attr', { branch, expected, path: child, element: 'bar', attr: 'radius', value: `{${radius}}` }, ctx)) as {
      head: string;
    };
    return result.head;
  };
  const show = (compare: unknown) => registry.run('show_in_studio', { compare, t: 1.5 }, ctx);
  const notice = () => JSON.parse(fs.readFileSync(path.join(dir, 'out/show.json'), 'utf8'));
  const composition = 'main';
  const sources = [];
  const radii = [11, 22, 33, 33];
  for (const [i, branch] of ['A', 'B', 'C', 'D + 蓝'].entries()) {
    await registry.run('fork_branch', { branch, base }, ctx);
    sources.push({ composition, branch, version: await edit(branch, base, radii[i]!) });
  }
  const [a, b, c, d] = sources;
  assert.equal(c!.version, d!.version);
  await show([{ composition, branch: 'A' }, b, c, d]);
  assert.deepEqual(notice().compare, sources);
  const links = (await registry.run('link', { compare: [{ composition, branch: 'A' }, b, c, d], t: 1.5 }, ctx)) as { desktop: string };
  await edit('A', a!.version, 55);
  assert.deepEqual(JSON.parse(new URL(links.desktop).searchParams.get('compare')!), sources);
  await show(sources);
  assert.deepEqual(notice().compare, sources);
  for (const [i, { branch, version }] of sources.entries()) {
    const doc = await request({ tsx, branch, version });
    assert.equal(doc.status, 200, doc.error);
    assert.equal(doc.version, version);
    assert.equal(doc.branch, branch);
    const nested = doc.files[doc.entry.replace(tsx, child)]!;
    assert.ok(nested.includes(`radius={${radii[i]}}`));
  }
  const mixed = [{ composition, version: base }, a, b];
  await show(mixed);
  const saved = notice();
  assert.deepEqual(saved.compare, mixed);
  await assert.rejects(show([a, a]), /duplicate/);
  await assert.rejects(show([a, { ...b, version: 'now' }]), /saved version/);
  await assert.rejects(show([a, { ...b, version: a!.version }]), /does not retain/);
  assert.equal((await request({ tsx, branch: 'A' })).status, 404);
  assert.equal((await request({ tsx, branch: 'A', version: '' })).status, 404);
  assert.equal((await request({ tsx, branch: 'A', version: b!.version })).status, 404);
  assert.equal((await request({ tsx, version: a!.version })).status, 404);
  assert.equal((await request({ composition, branch: 'A', version: a!.version })).status, 404);
  assert.equal((await request({ tsx, branch: 'unknown', version: base })).status, 404);
  assert.equal(fs.readFileSync(path.join(dir, child), 'utf8'), source);
  assert.equal(log(), original);
  // A working import may still exist when the recorded branch object is lost.
  const objects = path.join(dir, '.branches/objects');
  const missing = fs.readdirSync(objects).find((name) => fs.readFileSync(path.join(objects, name), 'utf8').includes('radius={11}'))!;
  fs.unlinkSync(path.join(objects, missing));
  await assert.rejects(show(mixed), /Missing branch object/);
  assert.equal((await request({ tsx, branch: 'A', version: a!.version })).status, 404);
  assert.deepEqual(notice(), saved);
});

test('a composition still in JSON at an older version is converted from that version, not from the files now', async (t) => {
  const dir = jsonProject('depth');
  const ctx = createContext(dir);
  const server = await listen(createHandler(ctx.project, { ctx }));
  t.after(async () => {
    server.close();
    await ctx.renderer.close();
  });
  const port = (server.address() as { port: number }).port;
  const file = path.join(dir, 'compositions/depth.json');
  // a picture from the project's media/, which history does not keep
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'studio/art/app-icon.png'), path.join(dir, 'media/logo.png'));
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.elements.push({ id: 'logo', type: 'image', start: 0, end: 2, props: { src: '/media/logo.png', x: 960, y: 540, w: 200, h: 200 } });
  fs.writeFileSync(file, JSON.stringify(json, null, 2));
  const before = fs.readFileSync(file, 'utf8');
  const old = checkpoint(ctx.project);
  // the composition changes after the version: its title says something else now
  fs.writeFileSync(file, before.replace('Depth, not layers', 'Depth, changed since'));
  checkpoint(ctx.project);
  const get = async (q: Record<string, string>) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/engine-source?${new URLSearchParams(q)}`);
    return { status: r.status, ...((await r.json()) as { entry?: string; files?: Record<string, string>; version?: string; dir?: string; error?: string }) };
  };
  const then = await get({ composition: 'depth', version: old });
  assert.equal(then.status, 200, then.error);
  assert.equal(then.version, old);
  assert.match(then.files![then.entry!]!, /text="Depth, not layers"/);
  // clips and pictures open from the project itself, at the paths a conversion of it now names: not through the
  // version's folder under out/, where the engine takes no preview copy of a clip
  assert.equal(then.dir, path.resolve(dir));
  const picture = /src="([^"]*logo\.png)"/.exec(then.files![then.entry!]!)?.[1];
  assert.ok(picture, 'the picture is in the source');
  // as the engine opens it (engine/src/media/mod.rs Media::path): a path that is absolute and there, else from `dir`
  const at = path.isAbsolute(picture) && fs.existsSync(picture) ? picture : path.join(then.dir!, picture.replace(/^\//, ''));
  assert.equal(path.resolve(at), path.join(path.resolve(dir), 'media', 'logo.png'));
  const now = await get({ composition: 'depth' });
  assert.match(now.files![now.entry!]!, /text="Depth, changed since"/);
  assert.equal((await get({ composition: 'depth', version: 'not-a-commit' })).status, 404);
});
