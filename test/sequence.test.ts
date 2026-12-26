// Sequences: parts placed end to end from their order and dur, attached elements riding on their part, so an insert,
// a trim or a removal moves what follows and two edits to different parts never touch each other's times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSequences } from '../core/sequence.ts';
import * as history from '../ops/history.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import type { Doc, Layer } from '../core/types.ts';

const shot = (id: string, dur: number): Layer => ({ id, type: 'shape', dur, props: {} }) as Layer;
const doc = (elements: Layer[]): Doc => ({ meta: { fps: 30 }, sequence: true, elements }) as Doc;
const times = (d: Doc) => Object.fromEntries((d.elements ?? []).map((l) => [l.id, [l.start, l.end]]));

test('parts play end to end; an insert moves only what follows', () => {
  const base = [shot('a', 2), shot('b', 3), { id: 'sub', type: 'text', attach: { to: 'b', at: 0.5 }, dur: 1, props: {} } as Layer];
  assert.deepEqual(times(resolveSequences(doc(base))), { a: ['0f', '60f'], b: ['60f', '150f'], sub: ['75f', '105f'] });
  const inserted = resolveSequences(doc([shot('a', 2), shot('new', 1), ...base.slice(1)]));
  assert.deepEqual(times(inserted), { a: ['0f', '60f'], new: ['60f', '90f'], b: ['90f', '180f'], sub: ['105f', '135f'] });
});

test('trimming a part ripples; an attached element without dur lasts its part', () => {
  const d = resolveSequences(doc([shot('a', 1), shot('b', 2), { id: 'strap', type: 'text', attach: { to: 'b' }, props: {} } as Layer]));
  assert.deepEqual(times(d), { a: ['0f', '30f'], b: ['30f', '90f'], strap: ['30f', '90f'] });
});

test('a nested sequence lasts as long as its parts, and a document without one is untouched', () => {
  const part = { id: 'intro', type: 'composition', sequence: true, elements: [shot('x', 1), shot('y', 1.5)] } as Layer;
  const d = resolveSequences(doc([part, shot('z', 1)]));
  assert.deepEqual(times(d), { intro: ['0f', '75f'], z: ['75f', '105f'] });
  assert.deepEqual(times({ elements: d.elements![0].elements } as Doc), { x: ['0f', '30f'], y: ['30f', '75f'] });
  const plain = { elements: [{ id: 'a', type: 'shape', start: 0, end: 1 }] } as Doc;
  assert.equal(resolveSequences(plain), plain);
});

test('a part with no length, or attached to no part, says what to do', () => {
  assert.throws(() => resolveSequences(doc([{ id: 'a', type: 'shape', props: {} } as Layer])), /give it dur/);
  assert.throws(() => resolveSequences(doc([shot('a', 1), { id: 's', type: 'text', attach: { to: 'nope' }, props: {} } as Layer])), /not a part/);
});

test('changes from two processes at once both land: each waits for the project lock', async () => {
  const { spawn } = await import('node:child_process');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = tmpProject();
  const ctx = createContext(dir);
  await registry.run(
    'put_composition',
    {
      name: 'seq',
      tsx: 'export default (<Composition id="seq" width={1920} height={1080} fps={30} duration={4}><Rect id="a" w={400} h={300} fill="#336699" /></Composition>);',
    },
    ctx,
  );
  const add = () =>
    new Promise<number>((ok) => {
      const code = `import { registry } from './ops/registry.ts'; import { createContext } from './ops/context.ts';
        const ctx = createContext(${JSON.stringify(dir)});
        for (let k = 0; k < 5; k++) await registry.run('add_elements', { composition: 'seq', items: [{ kind: 'shape' }], start: 0 }, ctx);`;
      spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: process.cwd(), stdio: 'inherit' }).on('exit', (c) => ok(c ?? 1));
    });
  assert.deepEqual(await Promise.all([add(), add()]), [0, 0]);
  const ids = [...fs.readFileSync(path.join(dir, 'compositions/seq.tsx'), 'utf8').matchAll(/<Rect id="([^"]+)"/g)].map((m) => m[1]).sort();
  assert.equal(ids.length, 11, ids.join(','));
});

test('a change that runs past the stale time keeps its lock; a lock left behind is taken', async () => {
  const ctx = createContext(tmpProject());
  const was = { ...history.lockTiming };
  Object.assign(history.lockTiming, { beatMs: 20, staleMs: 150 });
  try {
    const order: string[] = [];
    const slow = history.exclusive(ctx.project, async () => {
      order.push('slow start');
      await new Promise((ok) => setTimeout(ok, 600));
      order.push('slow end');
    });
    await new Promise((ok) => setTimeout(ok, 30));
    await history.exclusive(ctx.project, () => void order.push('second'));
    await slow;
    assert.deepEqual(order, ['slow start', 'slow end', 'second']);

    // a process that died holding it: its lock stops beating and is broken
    const fs = await import('node:fs');
    const path = await import('node:path');
    const lock = path.join(ctx.project.dir, 'history', 'lock');
    fs.mkdirSync(lock, { recursive: true });
    const old = new Date(Date.now() - 1000);
    fs.utimesSync(lock, old, old);
    assert.equal(await history.exclusive(ctx.project, () => 'taken'), 'taken');
  } finally {
    Object.assign(history.lockTiming, was);
  }
});

test('a document changed on disk outside MOGA while a change runs is not written over', async () => {
  const fs = await import('node:fs');
  const ctx = createContext(tmpProject());
  const p = ctx.project;
  const doc = { meta: { fps: 30, width: 1920, height: 1080 }, elements: [{ id: 'a', type: 'text', start: 0, end: 1, props: { text: 'A' } }] };
  await history.exclusive(p, () => p.put('compositions', 't', doc));

  // the change writes what it read, twice: its own writes are what it expects
  await history.exclusive(p, () => {
    const d = p.get('compositions', 't');
    p.put('compositions', 't', { ...d, elements: [...(d.elements ?? [])] });
    p.put('compositions', 't', d);
  });

  // an editor or a sync replaces the file between the read and the write: refused, theirs kept
  const theirs = JSON.stringify({ ...doc, elements: [{ ...doc.elements[0], props: { text: 'theirs' } }] }, null, 2) + '\n';
  await assert.rejects(
    history.exclusive(p, () => {
      const d = p.get('compositions', 't');
      fs.writeFileSync(p.file('compositions', 't'), theirs);
      p.put('compositions', 't', d);
    }),
    /changed on disk outside MOGA/,
  );
  assert.equal(fs.readFileSync(p.file('compositions', 't'), 'utf8'), theirs);
});

test('moga.json written by another process is what this one reads next', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const ctx = createContext(tmpProject());
  const f = path.join(ctx.project.dir, 'moga.json');
  const before = ctx.project.config.clipHeight;
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), clipHeight: 1080 }, null, 2) + '\n');
  assert.notEqual(before, 1080);
  assert.equal(ctx.project.config.clipHeight, 1080);
});

test("a slow change's slow part runs before it takes the lock; other changes go on meanwhile", async (t) => {
  const fs = await import('node:fs');
  const http = await import('node:http');
  const path = await import('node:path');
  const ctx = createContext(tmpProject());
  const lock = path.join(ctx.project.dir, 'history', 'lock');
  // a component package that takes a while to download; meanwhile a person's change lands
  const from = createContext(tmpProject());
  const source = path.join(from.project.dir, 'components', 'ex-tile');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'component.js'), 'export default class extends HTMLElement { renderAt() {} }\n');
  fs.writeFileSync(path.join(source, 'schema.json'), JSON.stringify({ title: 'Tile', properties: {} }));
  const { file } = (await registry.run('pack_component', { tag: 'ex-tile', version: '1.0.0', preview: false }, from)) as { file: string };
  let other = '';
  const web = http.createServer((_req, res) => {
    void (async () => {
      const held = fs.existsSync(lock);
      await registry.run(
        'put_composition',
        { name: 'meanwhile', tsx: 'export default (<Composition id="meanwhile" width={1920} height={1080} fps={30} duration={4} />);' },
        ctx,
      );
      other = held ? 'the lock was held while the package downloaded' : 'landed';
      res.end(fs.readFileSync(file));
    })();
  });
  await new Promise<void>((ok) => web.listen(0, '127.0.0.1', ok));
  t.after(() => web.close());
  const url = `http://127.0.0.1:${(web.address() as { port: number }).port}/ex-tile.mogapkg`;
  await registry.run('import_package', { url }, ctx);
  assert.equal(other, 'landed');
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'components', 'ex-tile', 'component.js')));
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'compositions/meanwhile.tsx')));
});
