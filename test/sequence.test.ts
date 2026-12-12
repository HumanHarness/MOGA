// Sequences: parts placed end to end from their order and dur, attached elements riding on their part, so an insert,
// a trim or a removal moves what follows and two edits to different parts never touch each other's times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSequences } from '../core/sequence.ts';
import { layersOf } from '../core/core.ts';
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

test('in a project: insert by patch and trim by edit_elements, and the compiled times follow', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const rect = (id: string, dur: number) => ({ id, type: 'shape', dur, props: { x: 960, y: 540, w: 400, h: 300, fill: '#336699' } });
  await run('put_composition', {
    name: 'seq',
    composition: { meta: { fps: 30, width: 1920, height: 1080 }, sequence: true, elements: [rect('a', 2), rect('b', 3)] },
  });
  await run('patch_composition', { name: 'seq', patch: [{ op: 'add', path: '/elements/1', value: rect('mid', 1) }] });
  await run('edit_elements', { composition: 'seq', elements: [{ element: 'a', dur: 1 }] });
  const c = ctx.project.compiled({ composition: 'seq' });
  const at = Object.fromEntries(layersOf(c).map((l) => [l.id, [l.start, l.end]]));
  assert.deepEqual(at, { a: [0, 1], mid: [1, 2], b: [2, 5] });
});

test('revert takes back one change from the middle of history and keeps the ones after it', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const rect = (id: string, dur: number) => ({ id, type: 'shape', dur, props: { x: 960, y: 540, w: 400, h: 300, fill: '#336699' } });
  const last = () => history.head(ctx.project)!.id;
  const times = () => Object.fromEntries(layersOf(ctx.project.compiled({ composition: 'seq' })).map((l) => [l.id, [l.start, l.end]]));
  await run('put_composition', {
    name: 'seq',
    composition: { meta: { fps: 30, width: 1920, height: 1080 }, sequence: true, elements: [rect('a', 2), rect('b', 3)] },
  });
  await run('patch_composition', { name: 'seq', patch: [{ op: 'add', path: '/elements/1', value: rect('mid', 1) }] });
  const insert = last();
  await run('edit_elements', { composition: 'seq', elements: [{ element: 'a', dur: 1 }] });
  const trim = last();
  await run('edit_elements', { composition: 'seq', elements: [{ element: 'b', props: { fill: '#ff0000' } }] });
  assert.deepEqual(times(), { a: [0, 1], mid: [1, 2], b: [2, 5] });

  // the insert goes; the trim and the recolour made after it stay, and b closes the gap
  await run('revert', { commit: insert });
  assert.deepEqual(times(), { a: [0, 1], b: [1, 4] });
  assert.equal((ctx.project.get('compositions', 'seq') as any).elements[1].props.fill, '#ff0000');
  assert.match(history.head(ctx.project)!.message, /撤销/);

  // taking back the revert puts mid back between a and b
  await run('revert', { commit: last() });
  assert.deepEqual(times(), { a: [0, 1], mid: [1, 2], b: [2, 5] });

  // a field changed again since: nothing is written, and the conflict is named
  await run('edit_elements', { composition: 'seq', elements: [{ element: 'a', dur: 1.5 }] });
  await assert.rejects(run('revert', { commit: trim }), /elements\/a\/dur: changed again since/);
  assert.deepEqual(times(), { a: [0, 1.5], mid: [1.5, 2.5], b: [2.5, 5.5] });

  // a removed element comes back next to its neighbours, even after the one after it changed
  await run('patch_composition', { name: 'seq', patch: [{ op: 'remove', path: '/elements/mid' }] });
  const removal = last();
  await run('edit_elements', { composition: 'seq', elements: [{ element: 'b', dur: 2 }] });
  await run('revert', { commit: removal });
  assert.deepEqual(times(), { a: [0, 1.5], mid: [1.5, 2.5], b: [2.5, 4.5] });
});

test('an attr on a text element is refused, saying which prop to set', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 't',
    composition: { meta: { fps: 30, width: 1920, height: 1080 }, elements: [{ id: 'title', type: 'text', start: 0, end: 2, props: { text: 'Hi' } }] },
  });
  await assert.rejects(run('edit_elements', { composition: 't', elements: [{ element: 'title', props: { 'attr:color': '#f00' } }] }), /set "color" itself/);
});

test('changes from two processes at once both land: each waits for the project lock', async () => {
  const { spawn } = await import('node:child_process');
  const dir = tmpProject();
  const ctx = createContext(dir);
  const rect = (id: string) => ({ id, type: 'shape', dur: 1, props: { x: 960, y: 540, w: 400, h: 300, fill: '#336699' } });
  await registry.run(
    'put_composition',
    { name: 'seq', composition: { meta: { fps: 30, width: 1920, height: 1080 }, sequence: true, elements: [rect('a')] } },
    ctx,
  );
  const add = (id: string) =>
    new Promise<number>((ok) => {
      const code = `import { registry } from './ops/registry.ts'; import { createContext } from './ops/context.ts';
        const ctx = createContext(${JSON.stringify(dir)});
        for (let k = 0; k < 5; k++) await registry.run('patch_composition', { name: 'seq', patch: [{ op: 'add', path: '/elements/-', value: { id: '${id}' + k, type: 'shape', dur: 1, props: { x: 960, y: 540, w: 10, h: 10, fill: '#000000' } } }] }, ctx);`;
      spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: process.cwd(), stdio: 'inherit' }).on('exit', (c) => ok(c ?? 1));
    });
  assert.deepEqual(await Promise.all([add('x'), add('y')]), [0, 0]);
  const ids = (ctx.project.get('compositions', 'seq').elements ?? []).map((l) => l.id).sort();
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
  const path = await import('node:path');
  const ctx = createContext(tmpProject());
  const lock = path.join(ctx.project.dir, 'history', 'lock');
  let other = '';
  // a website that takes a while to open; meanwhile a person's change lands
  ctx.renderer.site = async (url: string, dir: string) => {
    assert.equal(fs.existsSync(lock), false, 'the lock is not held while the page opens');
    await registry.run('put_composition', { name: 'meanwhile', composition: { meta: { fps: 30, width: 1920, height: 1080 }, elements: [] } }, ctx);
    other = 'landed';
    fs.mkdirSync(dir, { recursive: true });
    const shot = path.join(dir, 'light.png');
    fs.writeFileSync(shot, 'png');
    return { url, title: 'Example', shots: { light: shot }, style: { description: '', colors: [], vars: {}, fonts: [], radii: [], headings: [], buttons: [] } };
  };
  const { createHandler, listen } = await import('../server/http.ts');
  const { requestOperation } = await import('../studio/operation-client.ts');
  const server = await listen(createHandler(ctx.project, { registry, ctx }));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const site = await (await requestOperation(base, 'add_site', { url: 'http://fixture.invalid', name: 'ex' })).json();
  assert.ok(site.ok, JSON.stringify(site));
  assert.equal(other, 'landed');
  assert.equal(site.result.shots.light, 'sites/ex/light.png');
  assert.deepEqual(await (await requestOperation(base, 'list_sites', {})).json(), { ok: true, result: [site.result] });
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'sites', 'ex', 'light.png')));
  assert.deepEqual(fs.readdirSync(path.join(ctx.project.dir, 'sites')), ['ex']);
});

test('dur outside a sequence is refused: start and end say when a shot plays there', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 't',
    composition: { meta: { fps: 30, width: 1920, height: 1080 }, elements: [{ id: 'a', type: 'shape', start: 0, end: 2, props: { fill: '#000000' } }] },
  });
  await assert.rejects(run('edit_elements', { composition: 't', elements: [{ element: 'a', dur: 1 }] }), /not in a sequence/);
});

test('an element moved into a sequence takes its dur in the same edit', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 't',
    composition: {
      meta: { fps: 30, width: 1920, height: 1080, duration: 4 },
      elements: [
        { id: 'a', type: 'shape', props: { fill: '#000000' } },
        { id: 'seq', type: 'composition', sequence: true, elements: [{ id: 'p1', type: 'shape', dur: 1, props: { fill: '#ffffff' } }] },
      ],
    },
  });
  // dur is checked where the element goes, not where it was: into a sequence it is its turn's length
  await run('edit_elements', { composition: 't', elements: [{ element: 'a', into: 'seq', dur: 2 }] });
  const seq = (await run('get_composition', { name: 't' })).elements.find((e: { id: string }) => e.id === 'seq');
  assert.deepEqual(
    seq.elements.map((e: { id: string; dur: number }) => [e.id, e.dur]),
    [
      ['p1', 1],
      ['a', 2],
    ],
  );
  // out of the sequence again, dur would change nothing
  await assert.rejects(run('edit_elements', { composition: 't', elements: [{ element: 'a', into: '', dur: 1 }] }), /not in a sequence/);
});

test('restoring an element, or taking back a change, that would leave a part without dur is refused, and writes nothing', async () => {
  // A history step writes the files as they are now: what it would write must still compile, as an edit must (found
  // by the monkey: an element brought back as it was before its group became a sequence).
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const last = () => history.head(ctx.project)!.id;
  const group = (sequence: boolean, x: Layer): Layer =>
    ({ id: 'g', type: 'composition', ...(sequence ? { sequence } : {}), elements: [x, shot('y', 1)] }) as Layer;
  const film = (sequence: boolean, x: Layer) => ({ version: 2, meta: { width: 64, height: 48, fps: 30, duration: 3 }, elements: [group(sequence, x)] });
  await run('put_composition', { name: 's', composition: film(false, { id: 'x', type: 'shape', props: {} } as Layer) });
  // x gets its dur, then the group becomes a sequence
  await run('patch_composition', { name: 's', patch: [{ op: 'add', path: '/elements/x/dur', value: 1 }] });
  const timed = last();
  await run('patch_composition', { name: 's', patch: [{ op: 'add', path: '/elements/g/sequence', value: true }] });
  const file = () => JSON.stringify(ctx.project.get('compositions', 's'));
  const now = file();
  await assert.rejects(run('restore', { commit: timed, composition: 's', element: 'x', before: true }), /give it dur/);
  assert.equal(file(), now);
  await assert.rejects(run('revert', { commit: timed }), /give it dur/);
  assert.equal(file(), now);
});

test('putting an element back where it was, while one of its id stands elsewhere now, is refused and writes nothing', async () => {
  // edit_change and review_change's rollback write a removed element back into the group it was in; its id taken since
  // by an element outside that group would be two elements with one id (found by the monkey).
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const last = () => history.head(ctx.project)!.id;
  const x = { id: 'x', type: 'shape', props: { fill: '#ff0000' } };
  await run('put_composition', {
    name: 's',
    composition: { version: 2, meta: { width: 64, height: 48, fps: 30, duration: 3 }, elements: [{ id: 'g', type: 'composition', elements: [x] }] },
  });
  await run('patch_composition', { name: 's', patch: [{ op: 'remove', path: '/elements/g/elements/x' }] });
  const removed = last();
  await run('patch_composition', { name: 's', patch: [{ op: 'add', path: '/elements/-', value: { ...x, props: { fill: '#00ff00' } } }] });
  const file = () => JSON.stringify(ctx.project.get('compositions', 's'));
  const now = file();
  const unit = (await run('changes', { commit: removed })).units[0];
  await assert.rejects(
    run('edit_change', { commit: removed, values: [{ unit: unit.id, path: unit.fields[0].path, value: x }] }),
    /two elements have the id "x"/,
  );
  assert.equal(file(), now);
  await assert.rejects(run('review_change', { commit: removed, units: [unit.id], decision: 'rollback', force: true }), /two elements have the id "x"/);
  assert.equal(file(), now);
});
