// The picture a project's card on the Home shows (project_cover): a still of its main composition in light and dark,
// kept where list_projects finds it, and drawn again only once that frame changes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

test("a project's cover is a still of a composition for each theme, listed with the project", async () => {
  const ctx = createContext(tmpProject('kinetic-type'));
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const p = await run('open_project', { dir: ctx.project.dir });
  // kinetic-type has no main: the first composition, 40% of the way through
  const c = await run('project_cover', {});
  assert.equal(c.composition, 'showcase');
  assert.match(c.t, /^\d+f$/);
  // the Home's card shows a 640-pixel WebP; the whole PNG is kept beside it for the cloud project
  assert.deepEqual(c.cover, { light: 'out/cover/light.webp', dark: 'out/cover/dark.webp' });
  const light = fs.readFileSync(path.join(ctx.project.dir, c.cover.light));
  const dark = fs.readFileSync(path.join(ctx.project.dir, c.cover.dark));
  assert.equal(light.subarray(8, 12).toString(), 'WEBP');
  // a film in TSX draws in its own theme, so both cards show the same picture
  assert.deepEqual(light, dark);
  assert.equal(fs.readFileSync(path.join(ctx.project.dir, 'out/cover/light.png')).subarray(1, 4).toString(), 'PNG');
  assert.ok(light.length < fs.statSync(path.join(ctx.project.dir, 'out/cover/light.png')).size);
  const listed = (await run('list_projects', {})).find((x: any) => x.id === p.id);
  assert.deepEqual(listed.cover, c.cover);
  // asked again, nothing is drawn: the same frame comes from the kept library cover
  const covers = fs.readdirSync(path.join(ctx.project.dir, 'out', 'covers')).length;
  await run('project_cover', { theme: 'dark' });
  assert.equal(fs.readdirSync(path.join(ctx.project.dir, 'out', 'covers')).length, covers);
  await assert.rejects(run('project_cover', { composition: 'nope' }), /nope/);
  await ctx.renderer.close?.();
});

test('a cover picked by hand (set_cover): a composition at a time, a picture or a video frame, and back to the default', async () => {
  const ctx = createContext(tmpProject('kinetic-type'));
  const dir = ctx.project.dir;
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const config = () => JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  // a composition at a frame: kept in moga.json, and the cover made again later shows the same
  const comps = fs
    .readdirSync(path.join(dir, 'compositions'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.slice(0, -4))
    .sort();
  const other = comps.find((n) => n !== 'showcase') ?? 'showcase';
  const c = await run('set_cover', { composition: other, t: '10f' });
  assert.equal(c.composition, other);
  assert.equal(c.t, '10f');
  assert.deepEqual(config().cover, { composition: other, t: '10f' });
  const again = await run('project_cover', {});
  assert.deepEqual([again.composition, again.t], [other, '10f']);

  // a picture kept with the project: the same in both themes
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const ff = (args: string[]) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]).status, 0);
  ff(['-f', 'lavfi', '-i', 'color=c=red:s=320x180', '-frames:v', '1', path.join(dir, 'media', 'red.png')]);
  const m = await run('set_cover', { media: 'media/red.png' });
  assert.equal(m.media, 'media/red.png');
  const light = fs.readFileSync(path.join(dir, m.cover.light));
  assert.equal(light.subarray(8, 12).toString(), 'WEBP');
  assert.deepEqual(light, fs.readFileSync(path.join(dir, m.cover.dark)));
  assert.deepEqual(config().cover, { media: 'media/red.png' });

  // a video's frame at a second
  ff(['-f', 'lavfi', '-i', 'testsrc=d=2:s=320x180:r=10', '-pix_fmt', 'yuv420p', path.join(dir, 'media', 'clip.mp4')]);
  const v = await run('set_cover', { media: 'media/clip.mp4', t: 1 });
  assert.deepEqual([v.media, v.t], ['media/clip.mp4', 1]);
  assert.notDeepEqual(fs.readFileSync(path.join(dir, v.cover.light)), light);

  // what it names gone: the default again, nothing thrown
  fs.rmSync(path.join(dir, 'media', 'clip.mp4'));
  assert.equal((await run('project_cover', {})).composition, 'showcase');

  // back to the default by hand; what is not there is refused
  const d = await run('set_cover', { clear: true });
  assert.equal(d.composition, 'showcase');
  assert.equal(config().cover, undefined);
  await assert.rejects(run('set_cover', { composition: 'nope' }), /nope/);
  await assert.rejects(run('set_cover', { media: '../outside.png' }), /outside/);
  await assert.rejects(run('set_cover', {}), /composition or a media file/);
  await ctx.renderer.close?.();
});
