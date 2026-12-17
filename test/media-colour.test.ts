// What a file was recorded in (interpret_media): kept with its id in library/media.json, listed and found with the
// file, carried by a package, and told to a web engine only when it changes (runtime/engine-colours.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { colourAt, colourTable, mediaTable } from '../ops/media-ids.ts';
import { checkMediaInfo } from '../ops/media-meta.ts';
import { colourChanges } from '../runtime/engine-colours.ts';
import { tmpProject } from './helpers.ts';

const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

function project() {
  const ctx = createContext(tmpProject());
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media', 'a7s-beach.mov'), 'not really a film');
  fs.writeFileSync(path.join(ctx.project.dir, 'media', 'voice.wav'), 'not really a sound');
  return ctx;
}

test('interpret_media keeps a file’s colour with its id, and null takes it away', async () => {
  const ctx = project();
  const dir = ctx.project.dir;
  const r = await run(ctx, 'interpret_media', { media: 'media/a7s-beach.mov', colour: 'slog3-sgamut3cine' });
  assert.equal(r.path, 'media/a7s-beach.mov');
  assert.equal(r.colour, 'slog3-sgamut3cine');
  assert.match(r.name, /^Sony /);
  assert.match(r.media, /^media:/);
  assert.equal(colourAt(dir, 'media/a7s-beach.mov'), 'slog3-sgamut3cine');
  assert.equal(colourAt(dir, '/media/a7s-beach.mov'), 'slog3-sgamut3cine');
  assert.deepEqual(colourTable(dir), { 'media/a7s-beach.mov': 'slog3-sgamut3cine' });
  // the same file by its id
  assert.equal((await run(ctx, 'interpret_media', { media: r.media, colour: null })).colour, null);
  assert.equal(colourAt(dir, 'media/a7s-beach.mov'), undefined);
  assert.ok(!('colour' in Object.values(mediaTable(dir))[0]!));
});

test('interpret_media takes only videos and pictures, and only interpretations it knows', async () => {
  const ctx = project();
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/voice.wav', colour: 'slog3-sgamut3cine' }), /not a video or a picture/);
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/a7s-beach.mov', colour: 'slog9' }));
  await assert.rejects(run(ctx, 'interpret_media', { media: 'media/missing.mov', colour: 'slog3-sgamut3cine' }), /not a file of this project/);
});

test('a media file’s info carries its colour, and only a known one', () => {
  assert.equal(checkMediaInfo('beach.mov', { type: 'video', colour: 'slog3-sgamut3cine' }).colour, 'slog3-sgamut3cine');
  assert.throws(() => checkMediaInfo('beach.mov', { type: 'video', colour: 'slog9' }), /colour is a colour interpretation/);
  assert.throws(() => checkMediaInfo('voice.wav', { type: 'audio', colour: 'slog3-sgamut3cine' }), /colour is a colour interpretation/);
});

test('an engine hears each change once, and null for a file the project no longer names', () => {
  const engine = {};
  assert.deepEqual(colourChanges(engine, { 'media/a.mov': 'slog3-sgamut3cine' }), [{ op: 'interpret', src: 'media/a.mov', colour: 'slog3-sgamut3cine' }]);
  assert.deepEqual(colourChanges(engine, { 'media/a.mov': 'slog3-sgamut3cine' }), []);
  assert.deepEqual(colourChanges(engine, { 'media/a.mov': 'vlog-vgamut', 'media/b.mov': 'clog3-cgamut' }), [
    { op: 'interpret', src: 'media/a.mov', colour: 'vlog-vgamut' },
    { op: 'interpret', src: 'media/b.mov', colour: 'clog3-cgamut' },
  ]);
  assert.deepEqual(colourChanges(engine, { 'media/b.mov': 'clog3-cgamut' }), [{ op: 'interpret', src: 'media/a.mov', colour: null }]);
  // another engine has heard nothing yet
  assert.equal(colourChanges({}, { 'media/b.mov': 'clog3-cgamut' }).length, 1);
});

test('a picture recorded in Log is listed with its colour and found by its camera', async () => {
  // a real picture: search probes the project's videos and pictures
  const ctx = createContext(tmpProject());
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', '.agents', 'docs', 'guide', 'images', 'design.jpg'), path.join(ctx.project.dir, 'media', 'still.jpg'));
  await run(ctx, 'interpret_media', { media: 'media/still.jpg', colour: 'slog3-sgamut3cine' });
  const listed = (await run(ctx, 'list_media')) as { path: string; colour?: string }[];
  assert.equal(listed.find((m) => m.path === 'media/still.jpg')?.colour, 'slog3-sgamut3cine');
  const found = (await run(ctx, 'search', { query: 'sony', kind: 'media' })) as { title: string; detail: string }[];
  assert.deepEqual(
    found.map((h) => h.title),
    ['still.jpg'],
  );
  assert.match(found[0]!.detail, /Sony S-Log3/);
});
