// The library's order: by name, length, when made or last changed, either way round; what has no value goes last.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const names = (l: { items: { name: string }[] }) => l.items.map((r) => r.name);
const comp = (n: string) => path.join(ctx.project.dir, 'compositions', n + '.json');
// teaser changed an hour ago, teaser-slash a day ago
const at = (f: string, ago: number) => fs.utimesSync(f, new Date(Date.now() - ago), new Date(Date.now() - ago));

test('compositions list by when they last changed, newest first unless asked', async () => {
  at(comp('teaser'), 3600e3);
  at(comp('teaser-slash'), 86400e3);
  const l = await run('browse', { kind: ['composition'], sort: 'modified' });
  assert.deepEqual(names(l), ['teaser', 'teaser-slash']);
  assert.ok(l.items.every((r: any) => r.modified > 0 && r.created > 0 && r.created <= r.modified));
  assert.deepEqual(names(await run('browse', { kind: ['composition'], sort: 'modified', order: 'asc' })), ['teaser-slash', 'teaser']);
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

test('by duration, and a sound is measured; what has no length goes last either way', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  const tone = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=0.5', '-y', path.join(media, 'beep.wav')]);
  assert.equal(tone.status, 0);
  fs.writeFileSync(path.join(media, 'logo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  for (const order of ['asc', 'desc']) {
    const l = await run('browse', { kind: ['composition', 'media'], sort: 'duration', order });
    const lengths = l.items.map((r: any) => r.duration);
    const known = lengths.filter((d: unknown) => d !== undefined);
    assert.equal(lengths.at(-1), undefined, 'the picture has no length: last');
    assert.deepEqual(
      known,
      [...known].sort((a: number, b: number) => (order === 'asc' ? a - b : b - a)),
    );
    assert.ok(Math.abs(l.items.find((r: any) => r.name === 'media/beep.wav').duration - 0.5) < 0.05);
  }
});

test('the default keeps the project order', async () => {
  assert.deepEqual(names(await run('browse', {})), names(await run('browse', { sort: 'default' })));
});
