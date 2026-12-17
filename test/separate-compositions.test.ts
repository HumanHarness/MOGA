import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { compile, groupsAt, nestedNames } from '../core/core.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { Library } from '../ops/library.ts';
import { copyInto, exportBundle } from '../ops/exchange.ts';
import type { Doc } from '../core/types.ts';

test('upgrading, opening and editing shared composition definitions through the public operations', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-independent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'sample', lang: 'en' }));
  const ctx = createContext(dir);
  const p = ctx.project;
  const run = (op: string, input: object) => registry.run(op, input, ctx);
  const empty = { version: 2, meta: { duration: 3 }, elements: [] };
  const source: Doc = {
    version: 2,
    meta: { duration: 6, fps: 30, width: 640, height: 360 },
    elements: [
      {
        id: 'world',
        type: 'composition',
        start: '30f',
        end: '120f',
        camera: { props: { zoom: 2 } },
        background: '#abc',
        elements: [
          { id: 'card', type: 'composition', elements: [{ id: 'caption', type: 'text', props: { text: 'First' } }] },
          { id: 'voice', type: 'audio', start: '3f', end: '12f', props: { src: 'media/a.wav' } },
        ],
      },
      { id: 'end', type: 'composition', start: 4, end: 6, transition: { type: 'slide', dur: 0.5 }, elements: [] },
    ],
  };
  fs.writeFileSync(p.file('compositions', 'promo'), JSON.stringify(source));
  fs.writeFileSync(p.file('compositions', 'card'), JSON.stringify(empty));
  const notes = path.join(dir, 'library', 'examples');
  fs.mkdirSync(notes, { recursive: true });
  const note = path.join(notes, 'note1.json');
  fs.writeFileSync(note, JSON.stringify({ id: 'note1', scope: 'frame', composition: 'promo', layer: 'caption', t: 1.5, note: 'Keep this' }));
  const before = p.compiled({ composition: 'promo' });
  await run('separate_compositions', {});
  // undo stops at a migration (ops/history.ts MIGRATIONS): the history goes back over it
  await assert.rejects(run('undo', {}), /nothing to undo/);
  const made = ((await run('history', {})) as { id: string; op: string }[]).find((c) => c.op === 'separate_compositions')!;
  await run('restore', { commit: made.id, before: true });
  assert.deepEqual(p.list('compositions'), ['card', 'promo']);
  assert.deepEqual(p.get('compositions', 'promo'), source);
  assert.equal(JSON.parse(fs.readFileSync(note, 'utf8')).composition, 'promo');
  await run('separate_compositions', {});
  assert.equal(((await run('info', {})) as { openingComposition?: string }).openingComposition, 'card');
  assert.deepEqual(p.list('compositions'), ['card', 'card-2', 'end', 'promo', 'world']);
  assert.deepEqual(new Library(p).example('note1'), { id: 'note1', scope: 'frame', composition: 'card-2', layer: 'caption', t: 0.5, note: 'Keep this' });
  const promo = p.get('compositions', 'promo'),
    world = p.get('compositions', 'world');
  assert.deepEqual(nestedNames(promo), ['world', 'end']);
  assert.deepEqual(nestedNames(world), ['card-2']);
  assert.equal(world.camera?.props?.zoom, 2);
  assert.equal(world.meta?.background, '#abc');
  assert.equal(world.meta?.duration, 3);
  assert.deepEqual(
    promo.elements?.map((l) => l.elements),
    [undefined, undefined],
  );
  assert.deepEqual(JSON.parse(((await run('read_item', { kind: 'composition', name: 'world' })) as { text: string }).text), world);
  const after = p.compiled({ composition: 'promo' });
  assert.deepEqual(
    after.meta.sounds?.map(({ at, dur, src }) => ({ at, dur, src })),
    before.meta.sounds?.map(({ at, dur, src }) => ({ at, dur, src })),
  );
  const live = (c: typeof after) => groupsAt(c, 4.25).map((g) => [g.group.id, g.pin, g.pout, g.inType, g.outType]);
  assert.deepEqual(live(after.presentation!), live(before));
  await run('separate_compositions', {});
  assert.equal(p.list('compositions').length, 5);
  await run('nest_composition', { composition: 'promo', nested: 'world', id: 'again' });
  await run('set_props', { composition: 'card-2', element: 'caption', props: { text: 'Edited' } });
  assert.equal(p.get('compositions', 'card-2').elements?.[0]?.props?.text, 'Edited');
  assert.equal(p.get('compositions', 'promo').elements?.filter((l) => l.props?.composition === 'world').length, 2);
  const tree: Doc = { version: 2, meta: { fps: 24 }, elements: [{ id: 'splash', type: 'composition', end: '12f', elements: [] }] };
  for (let i = 0; i < 2; i++) await run('put_composition', { name: 'ad', composition: tree });
  assert.deepEqual(nestedNames(p.get('compositions', 'ad')), ['splash']);
  assert.equal(p.list('compositions').filter((n) => n.startsWith('splash')).length, 1);
  assert.equal(compile(p.get('compositions', 'splash'), {}).frames, 12);
  const bundle = exportBundle(p, 'compositions', 'promo', path.join(dir, 'out')).bundle;
  const imported = createContext(bundle).project;
  assert.deepEqual(imported.list('compositions'), ['card-2', 'end', 'promo', 'world']);
  const destination = path.join(dir, 'destination');
  fs.mkdirSync(destination);
  fs.writeFileSync(path.join(destination, 'moga.json'), JSON.stringify({ compositionFiles: true }));
  const other = createContext(destination).project;
  other.put('compositions', 'world', empty);
  copyInto(imported, other, 'compositions', 'promo');
  assert.deepEqual(
    other.get('compositions', 'promo').elements?.map((l) => l.props?.composition),
    ['world-2', 'end', 'world-2'],
  );
  assert.deepEqual(other.get('compositions', 'world'), empty);
});
