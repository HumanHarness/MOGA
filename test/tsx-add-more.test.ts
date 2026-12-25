// add_sound and add_adjustment on a TSX composition (ops/registry/tsx-add-more.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';

const film = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
  </Composition>
);
`;

/** A silent WAV of a tenth of a second. */
function wav(): Buffer {
  const n = 4410;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(44100, 24);
  b.writeUInt32LE(88200, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
}

test('add_sound puts an <Audio> under a TSX composition, with its own time', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  fs.writeFileSync(path.join(dir, 'media', 'Theme Song.wav'), wav());
  const ctx = createContext(dir);
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const r = await run('add_sound', { composition: 'film', src: 'media/Theme Song.wav', at: 2, in: 1.5, volume: 0.8, fadeOut: 1 });
  assert.deepEqual([r.element.id, r.element.start, r.element.end], ['theme-song', 2, 8]);
  const text = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  assert.match(text, /<Audio id="theme-song" duration=\{6\} fadeOut=\{1\} offset=\{1.5\} src="media\/Theme Song.wav" start=\{2\} volume=\{0.8\} \/>/);
  await assert.rejects(run('add_sound', { composition: 'film', src: 'media/none.wav' }), /no file at media\/none.wav/);
  await assert.rejects(run('add_sound', { composition: 'film', src: 'media/Theme Song.wav', id: 'theme-song' }), /already an element/);
  await run('undo', {});
  assert.equal(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), film);
});

test('add_adjustment puts a <Grade> with no children where it grades what is drawn before it', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  fs.writeFileSync(path.join(dir, 'look.cube'), 'TITLE "Warm"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n');
  const ctx = createContext(dir);
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const r = await run('add_adjustment', { composition: 'film', exposure: 0.5, saturation: 1.2, lut: 'look.cube' });
  assert.deepEqual(r.lut, { title: 'Warm', size: 2 });
  const text = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  assert.match(text, /<Rect id="ground"[^\n]*\n\s*<Grade id="grade" exposure=\{0.5\} lut="media\/luts\/look.cube" saturation=\{1.2\} \/>/);
  assert.ok(fs.existsSync(path.join(dir, 'media', 'luts', 'look.cube')));
  await assert.rejects(run('add_adjustment', { composition: 'film' }), /has an element "grade" already/);
  const curve = [
    [0, 0.04],
    [0.5, 0.5],
    [1, 0.96],
  ];
  await run('add_adjustment', { composition: 'film', id: 'g2', curve });
  assert.match(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), /<Grade id="g2" curve=\{\[\[0,0\.04\],\[0\.5,0\.5\],\[1,0\.96\]\]\} \/>/);
  assert.equal((await run('lint', { composition: 'film' })).errors, 0);
  await assert.rejects(run('add_adjustment', { composition: 'film', id: 'g3', exposure: 99 }));
});

test('add_code puts an <Html> page into a TSX composition, its parameters declared in the page', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const html = '<html><head><title>knot</title></head><body><canvas></canvas></body></html>';
  const r = await run('add_code', { composition: 'film', id: 'knot', html, w: 400, h: 400, params: { speed: { type: 'number', default: 1, min: 0, max: 4 } } });
  assert.deepEqual([r.element, r.src], ['knot', 'pages/knot.html']);
  const page = fs.readFileSync(path.join(dir, 'pages', 'knot.html'), 'utf8');
  assert.match(page, /<head>\n<script type="application\/moga\+json">\n\{\n  "params": \{\n    "speed": \{\n      "type": "number",\n      "default": 1,/);
  const text = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  assert.match(text, /<Html id="knot" h=\{400\} param:speed=\{1\} src="pages\/knot.html" w=\{400\} x=\{640\} y=\{360\} \/>/);
  // the same id again: its page replaced, its box kept
  const again = await run('add_code', { composition: 'film', id: 'knot', html: '<p>v2</p>' });
  assert.equal(again.updated, true);
  assert.equal(fs.readFileSync(path.join(dir, 'pages', 'knot.html'), 'utf8'), '<p>v2</p>');
  assert.match(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), /<Html id="knot" h=\{400\}/);
  await assert.rejects(run('add_code', { composition: 'film', id: 'x', html, seed: 3 }), /takes no seed/);
  await assert.rejects(run('add_code', { composition: 'film', id: 'ground', html }), /has a <Rect> "ground" already/);
});
