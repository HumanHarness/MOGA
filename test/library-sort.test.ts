// The library's order: by name, length, when made or last changed, either way round; what has no value goes last.
// A sound's length needs ffprobe, so it is measured in library-sort-sound.test.ts (test:render).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

const ctx = createContext(filmProject());
// a second, shorter film
fs.writeFileSync(
  path.join(ctx.project.dir, 'compositions/teaser-slash.tsx'),
  'export default <Composition id="teaser-slash" width={1920} height={1080} duration={4} fps={30} />;\n',
);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const names = (l: { items: { name: string }[] }) => l.items.map((r) => r.name);
const comp = (n: string) => path.join(ctx.project.dir, 'compositions', n + '.tsx');
// teaser changed an hour ago, teaser-slash a day ago
const at = (f: string, ago: number) => fs.utimesSync(f, new Date(Date.now() - ago), new Date(Date.now() - ago));

test('compositions list by when they last changed, newest first unless asked', async () => {
  at(comp('teaser'), 3600e3);
  at(comp('teaser-slash'), 86400e3);
  const l = await run('browse', { kind: ['composition'], sort: 'modified' });
  const owners = (listing: { items: { name: string; inline?: { composition: string } }[] }) => [
    ...new Set(listing.items.map((row) => row.inline?.composition ?? row.name)),
  ];
  assert.deepEqual(owners(l), ['teaser', 'teaser-slash']);
  assert.ok(l.items.every((r: any) => r.modified > 0 && r.created > 0 && r.created <= r.modified));
  assert.deepEqual(owners(await run('browse', { kind: ['composition'], sort: 'modified', order: 'asc' })), ['teaser-slash', 'teaser']);
});

test('by name A to Z, and Z to A', async () => {
  const titles = async (order: string) => (await run('browse', { kind: ['composition'], sort: 'name', order })).items.map((r: any) => r.title);
  const asc = await titles('asc');
  assert.deepEqual(
    asc,
    [...asc].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
  );
  assert.deepEqual(await titles('desc'), [...asc].reverse());
});

test('by duration, either way round; what has no length goes last', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'logo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  for (const order of ['asc', 'desc']) {
    const lengths = (await run('browse', { kind: ['composition', 'media'], sort: 'duration', order })).items.map((r: any) => r.duration);
    const known = lengths.filter((d: unknown) => d !== undefined);
    assert.equal(lengths.at(-1), undefined, 'the picture has no length: last');
    assert.ok(known.length >= 2);
    assert.deepEqual(
      known,
      [...known].sort((a: number, b: number) => (order === 'asc' ? a - b : b - a)),
    );
  }
});

test('the default keeps the project order', async () => {
  assert.deepEqual(names(await run('browse', {})), names(await run('browse', { sort: 'default' })));
});
