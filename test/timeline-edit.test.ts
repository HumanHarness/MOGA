// The timeline's operations (docs/decisions/timeline.md §5) and the invariants they keep (§3): trim_elements in a layer
// composition and a track composition, ripple, locked and syncing tracks, the base check, and what a track composition
// means when it draws (a higher track on top) and lints (track/*).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import * as history from '../ops/history.ts';
import { MG } from '../ops/project.ts';
import { trackIssues } from '../core/tracks.ts';
import { layerProps } from '../core/core.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const ten = (t: unknown) => Math.round(Number(t) * 10);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const put = (name: string, composition: Doc) => run('put_composition', { name, composition });
const read = (name: string): Doc => JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.json'), 'utf8'));
const el = (name: string, id: string): Layer => MG.findElement(read(name), id)!.el;

const shape = (id: string, start: number, end: number, track?: string): Layer => ({
  id,
  type: 'shape',
  start,
  end,
  ...(track ? { track } : {}),
  props: { x: 48, y: 32, w: 10, h: 10, fill: '#ff0000' },
});
const reel = (elements: Layer[], tracks: Doc['tracks'] = [{ id: 'v1' }, { id: 'v2' }, { id: 'a1' }]): Doc => ({
  version: 2,
  meta,
  timeline: 'tracks',
  tracks,
  elements,
});

test('a tail trim moves where it ends; a head trim moves where it starts and keeps its keyframes on the clock', async () => {
  await put('child', {
    version: 2,
    meta: { ...meta, duration: 6 },
    elements: [shape('dot', 0, 6)],
  });
  await put('layers', {
    version: 2,
    meta,
    elements: [
      {
        ...shape('a', 1, 5),
        anim: [{ prop: 'x', at: 1, from: 10, to: 80, ease: 'linear', dur: 1 }],
      },
      {
        id: 'n',
        type: 'composition',
        start: 0,
        end: 4,
        props: { composition: 'child', x: 48, y: 32, in: 1 },
      },
    ],
  });
  const tail = await run('trim_elements', {
    composition: 'layers',
    elements: ['a'],
    edge: 'tail',
    by: -1,
  });
  assert.deepEqual(tail.elements, [{ element: 'a', start: 1, end: 4 }]);
  assert.equal(el('layers', 'a').end, 4);
  await run('trim_elements', {
    composition: 'layers',
    elements: ['a'],
    edge: 'head',
    by: '5f',
  });
  const a = el('layers', 'a');
  assert.equal(a.start, 1.5);
  // the keyframe was 1 s into the element, at 2 s on the clock: it stays at 2 s, now 0.5 s in
  assert.equal(a.anim![0]!.at, 0.5);
  // a nested composition's in moves with its head, so what was on screen stays at its time
  const head = await run('trim_elements', {
    composition: 'layers',
    elements: ['n'],
    edge: 'head',
    to: 1,
  });
  assert.deepEqual(head.elements, [{ element: 'n', start: 1, end: 4, in: 2 }]);
  // it shows 2 + 3 s of a 6 s composition: 1 s more is fine, 2 s more is past its end
  await run('trim_elements', {
    composition: 'layers',
    elements: ['n'],
    edge: 'tail',
    by: 1,
  });
  await assert.rejects(
    run('trim_elements', {
      composition: 'layers',
      elements: ['n'],
      edge: 'tail',
      by: 1,
    }),
    /would show 5\.000 s of "child", which lasts 6 s|lasts 6 s/,
  );
  await assert.rejects(
    run('trim_elements', {
      composition: 'layers',
      elements: ['a'],
      edge: 'tail',
      to: 1.5,
    }),
    /at least one/,
  );
  await assert.rejects(
    run('trim_elements', {
      composition: 'layers',
      elements: ['a'],
      edge: 'tail',
      by: 1,
      ripple: true,
    }),
    /ripple is for track compositions/,
  );
  await assert.rejects(
    run('trim_elements', {
      composition: 'layers',
      elements: ['a'],
      edge: 'tail',
    }),
    /give by .* or to/,
  );
});

test('in a track composition a trim may not run into the next element on its track; ripple moves what comes after', async () => {
  await put('reel', reel([shape('s1', 0, 3, 'v1'), shape('s2', 3, 6, 'v1'), shape('t1', 4, 5, 'v2')]));
  await assert.rejects(
    run('trim_elements', {
      composition: 'reel',
      elements: ['s1'],
      edge: 'tail',
      by: 1,
    }),
    /"s2" overlaps "s1" on track 1/,
  );
  const r = await run('trim_elements', {
    composition: 'reel',
    elements: ['s1'],
    edge: 'tail',
    by: 1,
    ripple: true,
  });
  assert.deepEqual(r.moved, [
    { element: 's2', start: 4, end: 7 },
    { element: 't1', start: 5, end: 6 },
  ]);
  assert.deepEqual([el('reel', 's1').end, el('reel', 's2').start, el('reel', 't1').start], [4, 4, 5]);
  // a ripple head trim keeps where the element starts, shortens it, and pulls what is after it in
  await run('trim_elements', {
    composition: 'reel',
    elements: ['s2'],
    edge: 'head',
    by: 1,
    ripple: true,
  });
  assert.deepEqual([el('reel', 's2').start, el('reel', 's2').end, el('reel', 't1').start], [4, 6, 4]);
  assert.deepEqual(trackIssues(read('reel'), ten), []);
});

test('a ripple leaves a track that does not sync, and refuses to move a locked one', async () => {
  const tracks: Doc['tracks'] = [{ id: 'v1' }, { id: 'v2', sync: false }, { id: 'v3' }];
  await put('sync', reel([shape('s1', 0, 3, 'v1'), shape('s2', 3, 6, 'v1'), shape('t1', 4, 5, 'v2')], tracks));
  await run('trim_elements', {
    composition: 'sync',
    elements: ['s1'],
    edge: 'tail',
    by: 1,
    ripple: true,
  });
  assert.deepEqual([el('sync', 's2').start, el('sync', 't1').start], [4, 4]);
  await put('locked', reel([shape('s1', 0, 3, 'v1'), shape('t1', 4, 5, 'v2')], [{ id: 'v1' }, { id: 'v2', locked: true }]));
  await assert.rejects(
    run('trim_elements', {
      composition: 'locked',
      elements: ['t1'],
      edge: 'tail',
      by: 1,
    }),
    /track 2, which is locked/,
  );
  await assert.rejects(
    run('trim_elements', {
      composition: 'locked',
      elements: ['s1'],
      edge: 'tail',
      by: 1,
      ripple: true,
    }),
    /would move "t1" on track 2, which is locked/,
  );
});

test('base: a trim worked out on an older version is refused when what it reads changed since, not when something else did', async () => {
  await put('based', reel([shape('s1', 0, 3, 'v1'), shape('s2', 4, 6, 'v1')]));
  const base = history.head(ctx.project)!.id;
  await run('edit_elements', {
    composition: 'based',
    elements: [{ element: 's2', props: { x: 20 } }],
  });
  await run('trim_elements', {
    composition: 'based',
    elements: ['s1'],
    edge: 'tail',
    by: '-5f',
    base,
  });
  const again = history.head(ctx.project)!.id;
  await run('edit_elements', {
    composition: 'based',
    elements: [{ element: 's1', end: 2 }],
  });
  await assert.rejects(
    run('trim_elements', {
      composition: 'based',
      elements: ['s1'],
      edge: 'tail',
      by: 1,
      base: again,
    }),
    // the Studio says it in the person's language by its code (studio/features/error-words.ts)
    (e: Error & { code?: string; args?: unknown }) => /was changed since/.test(e.message) && e.code === 'timeline/changed',
  );
  assert.equal(el('based', 's1').end, 2);
});

test('a track composition draws a higher track on top, whatever the element order', async () => {
  await put('stack', reel([shape('top', 0, 2, 'v2'), shape('bottom', 0, 2, 'v1')]));
  const c = ctx.project.compiled({ composition: 'stack' });
  assert.deepEqual(
    c.groups[0]!.children.map((x) => x.layer),
    ['bottom', 'top'],
  );
  // the file keeps the order it was written in
  assert.deepEqual(
    read('stack').elements!.map((x) => x.id),
    ['top', 'bottom'],
  );
});

test('lint: an element on no track, two at once on a track (a sound and a picture alike), tracks in a layer composition', () => {
  const issues = (d: Doc) => trackIssues(d, ten).map((x) => `${x.rule} ${x.element ?? ''}`.trim());
  assert.deepEqual(
    issues(
      reel([
        shape('a', 0, 2),
        shape('b', 0, 2, 'v9'),
        { id: 's', type: 'audio', start: 0, end: 1.5, track: 'v1', props: {} },
        shape('c', 1, 3, 'v1'),
        shape('d', 2, 4, 'v1'),
      ]),
    ),
    ['track/unknown a', 'track/unknown b', 'track/overlap c', 'track/overlap d'],
  );
  assert.deepEqual(
    issues({
      version: 2,
      meta,
      tracks: [{ id: 'v1' }],
      elements: [shape('a', 0, 1, 'v1')],
    }),
    ['track/layer', 'track/layer a'],
  );
  assert.deepEqual(issues({ version: 2, meta, elements: [shape('a', 0, 1)] }), []);
});

test("timeline_rows: a track composition's tracks top first with their clips, a layer composition's elements in draw order, and the version to send as base", async () => {
  await put(
    'rows',
    reel(
      [
        shape('b', 3, 5, 'v1'),
        shape('a', 0, 3, 'v1'),
        { id: 'm', type: 'audio', start: 0, end: 6, track: 'a1', props: {} },
        { ...shape('t', 1, 2, 'v2'), label: 'red' },
        { id: 'n', type: 'composition', start: 3, end: 4, track: 'v2', props: { composition: 'other' } },
      ],
      [
        { id: 'v1', name: '主轨' },
        { id: 'v2', locked: true },
        { id: 'a1', sync: false },
      ],
    ),
  );
  await run('set_param', { composition: 'rows', element: 'b', name: 'x', t: 1, value: 24 });
  const r = await run('timeline_rows', { composition: 'rows' });
  assert.deepEqual(r.rows[2].clips[1].keys, { values: 1, frames: 1 });
  assert.equal(r.layout, 'tracks');
  assert.equal(r.version, history.head(ctx.project)!.id);
  assert.deepEqual(
    r.rows.map((x: any) => [x.label, x.name ?? '', !!x.locked, x.sync !== false, x.clips.map((c: any) => `${c.element}@${c.start}-${c.end}`).join(' ')]),
    [
      ['3', '', false, false, 'm@0-6'],
      ['2', '', true, true, 't@1-2 n@3-4'],
      ['1', '主轨', false, true, 'a@0-3 b@3-5'],
    ],
  );
  // a clip says its kind, its own label and the composition it shows: a track draws each clip by them, whatever it holds
  assert.deepEqual(
    r.rows[1].clips.map((c: any) => [c.type, c.label ?? null, c.composition ?? null]),
    [
      ['shape', 'red', null],
      ['composition', null, 'other'],
    ],
  );
  const l = await run('timeline_rows', { composition: 'layers' });
  assert.equal(l.layout, 'layers');
  assert.deepEqual(
    l.rows.map((x: any) => x.label),
    ['n', 'a'],
  );
});

test('set_layers: the layer row switches are in the composition and renders keep them; a locked layer refuses a trim', async () => {
  await put('switches', {
    version: 2,
    meta,
    elements: [shape('a', 0, 5), shape('b', 0, 5), { id: 's', type: 'audio', start: 0, end: 5, props: { src: 'media/x.wav' } }],
  });
  const drawn = () => {
    const c = MG.compile(read('switches'), {});
    return c.groups.flatMap((g) => g.layers.filter((l) => MG.layerLive(l, g, 1)).map((l) => l.id));
  };
  assert.deepEqual(drawn(), ['a', 'b']);

  await run('set_layers', { composition: 'switches', elements: ['a'], off: true });
  assert.equal(el('switches', 'a').off, true);
  assert.deepEqual(drawn(), ['b'], 'off: not drawn');

  await run('set_layers', { composition: 'switches', elements: ['a'], off: false });
  assert.equal('off' in el('switches', 'a'), false, 'a switch set to false is taken out');
  await run('set_layers', { composition: 'switches', elements: ['b'], solo: true });
  assert.deepEqual(drawn(), ['b'], 'solo: only the solo ones are drawn');
  await run('set_layers', { composition: 'switches', elements: ['b'], solo: false });

  assert.equal(MG.compile(read('switches'), {}).meta.sounds?.length, 1);
  await run('set_layers', { composition: 'switches', elements: ['s'], muted: true });
  assert.equal(MG.compile(read('switches'), {}).meta.sounds, undefined, 'muted: not heard');

  await run('set_layers', { composition: 'switches', elements: ['a'], label: 'teal' });
  assert.equal(el('switches', 'a').label, 'teal');
  await run('set_layers', { composition: 'switches', elements: ['a'], label: null });
  assert.equal('label' in el('switches', 'a'), false);

  await run('set_layers', { composition: 'switches', elements: ['a'], locked: true });
  await assert.rejects(run('trim_elements', { composition: 'switches', elements: ['a'], edge: 'tail', by: -1 }), /locked/);
  await run('set_layers', { composition: 'switches', elements: ['a'], locked: false });
  await run('trim_elements', { composition: 'switches', elements: ['a'], edge: 'tail', by: -1 });
  assert.equal(el('switches', 'a').end, 4);

  const rows = await run('timeline_rows', { composition: 'switches' });
  assert.deepEqual(
    rows.rows.map((r: any) => [r.id, r.layer]),
    [
      ['s', { type: 'audio', muted: true, sound: true }],
      ['b', { type: 'shape' }],
      ['a', { type: 'shape' }],
    ],
  );
  await assert.rejects(run('set_layers', { composition: 'switches', elements: ['a'] }), /give a switch/);
});

test('timeline_rows: a layer with keyframes says how many of its values have them and how many there are', async () => {
  await put('keyed', {
    version: 2,
    meta,
    elements: [
      shape('a', 0, 5),
      {
        ...shape('k', 0, 5),
        anim: [
          { prop: 'opacity', from: 0, to: 1, at: 0, dur: 0.5 },
          { prop: 'opacity', from: 1, to: 0, at: 0.5, dur: 1 },
          { prop: 'x', to: 200, at: 1 },
        ],
      },
    ],
  });
  await run('set_param', { composition: 'keyed', element: 'k', name: 'scale', t: 2, value: 1.2 });
  const rows = await run('timeline_rows', { composition: 'keyed' });
  const of = (id: string) => rows.rows.find((r: any) => r.id === id).layer.keys;
  assert.deepEqual(of('k'), { values: 3, frames: 5 });
  assert.equal(of('a'), undefined);
});

test('timeline_rows: a nested composition gives its whole length where it would play (source), unless it loops', async () => {
  await put('inner', { version: 2, meta, elements: [shape('i', 0, 10)] });
  const nest = (id: string, props: Record<string, unknown>): Layer => ({
    id,
    type: 'composition',
    start: 3,
    end: 5,
    props: { composition: 'inner', ...props },
  });
  await put('outer', { version: 2, meta, elements: [nest('n', { in: 4 }), nest('fast', { in: 4, rate: 2 }), nest('loops', { loop: true })] });
  const rows = await run('timeline_rows', { composition: 'outer' });
  const of = (id: string) => rows.rows.find((r: any) => r.id === id).clips[0].source;
  // 10 s shown from 4 s, placed at 3 s: its own 0 s falls at -1 s and its end at 9 s
  assert.deepEqual(of('n'), { start: -1, end: 9 });
  assert.deepEqual(of('fast'), { start: 1, end: 6 });
  assert.equal(of('loops'), undefined);
});

test('move_keyframes and delete_keyframes: picked keyframes across values move (or are copied) by frames or go, one change each; before the start too; refused onto another, on a locked element, or on a stale base', async () => {
  await put('keys', {
    version: 2,
    meta,
    elements: [shape('a', 0, 5), shape('b', 0, 5)],
  });
  await run('set_param', { composition: 'keys', element: 'a', name: 'opacity', t: 1, value: 0.5 });
  await run('set_param', { composition: 'keys', element: 'a', name: 'opacity', t: 2, value: 1 });
  await run('set_param', { composition: 'keys', element: 'b', name: 'scale', t: 1, value: 2 });
  const stopsOf = async (el: string, name: string) =>
    ((await run('element_params', { composition: 'keys', element: el })).params.find((p: any) => p.name === name).stops ?? []).map((s: any) => [s.t, s.v]);
  const base = history.head(ctx.project)!.id;
  await run('move_keyframes', {
    composition: 'keys',
    base,
    by: 5,
    keys: [
      { element: 'a', value: 'opacity', t: 2 },
      { element: 'b', value: 'scale', t: 1 },
    ],
  });
  assert.deepEqual(await stopsOf('a', 'opacity'), [
    [1, 0.5],
    [2.5, 1],
  ]);
  assert.deepEqual(await stopsOf('b', 'scale'), [[1.5, 2]]);
  // copied (Alt+drag): the ones moved from stay; refused onto any keyframe of the value
  await run('move_keyframes', { composition: 'keys', by: 5, copy: true, keys: [{ element: 'b', value: 'scale', t: 1.5 }] });
  assert.deepEqual(await stopsOf('b', 'scale'), [
    [1.5, 2],
    [2, 2],
  ]);
  await assert.rejects(run('move_keyframes', { composition: 'keys', by: 15, copy: true, keys: [{ element: 'a', value: 'opacity', t: 1 }] }), /land on another/);
  await run('delete_keyframes', { composition: 'keys', keys: [{ element: 'b', value: 'scale', t: 2 }] });
  // the base it was worked out on is stale now: refused, nothing written
  await assert.rejects(run('delete_keyframes', { composition: 'keys', base, keys: [{ element: 'a', value: 'opacity', t: 1 }] }), /changed since/);
  await assert.rejects(run('move_keyframes', { composition: 'keys', by: 15, keys: [{ element: 'a', value: 'opacity', t: 1 }] }), /land on another/);
  // before the element's start, as in After Effects: it is kept there, and moves back as it went
  await run('move_keyframes', { composition: 'keys', by: -20, keys: [{ element: 'b', value: 'scale', t: 1.5 }] });
  assert.deepEqual(await stopsOf('b', 'scale'), [[-0.5, 2]]);
  await run('move_keyframes', { composition: 'keys', by: 20, keys: [{ element: 'b', value: 'scale', t: -0.5 }] });
  await assert.rejects(run('delete_keyframes', { composition: 'keys', keys: [{ element: 'a', value: 'opacity', t: 3 }] }), /no keyframe at 3/);
  await run('delete_keyframes', {
    composition: 'keys',
    keys: [
      { element: 'a', value: 'opacity', t: 1 },
      { element: 'b', value: 'scale', t: 1.5 },
    ],
  });
  assert.deepEqual(await stopsOf('a', 'opacity'), [[2.5, 1]]);
  assert.deepEqual(await stopsOf('b', 'scale'), []);
  await run('set_layers', { composition: 'keys', elements: ['a'], locked: true });
  await assert.rejects(run('delete_keyframes', { composition: 'keys', keys: [{ element: 'a', value: 'opacity', t: 2.5 }] }), /locked/);
});

test('paste_keyframes: copied keyframes go in at the playhead as far apart as copied, with their values and eases, onto their elements or others, over any there; one change; refused before the start, onto a value an element has not, with a value it cannot take, or on a locked element', async () => {
  await put('pastes', { version: 2, meta, elements: [shape('a', 0, 5), shape('b', 0, 5)] });
  await run('set_param', { composition: 'pastes', element: 'a', name: 'opacity', t: 1, value: 0.5 });
  await run('set_param', { composition: 'pastes', element: 'a', name: 'opacity', t: 2, value: 1 });
  const stopsOf = async (el: string, name: string) =>
    ((await run('element_params', { composition: 'pastes', element: el })).params.find((p: any) => p.name === name).stops ?? []).map((s: any) => [
      s.t,
      s.v,
      s.ease,
    ]);
  const before = history.stacks(ctx.project).done.length;
  // copied at 5, 6 and 3.5 on the composition's clock: the earliest (b's) goes at the playhead, 0.5, the rest as far after
  await run('paste_keyframes', {
    composition: 'pastes',
    at: 0.5,
    keys: [
      { element: 'a', value: 'opacity', t: 5, v: 0.25, ease: 'linear' },
      { element: 'a', value: 'opacity', t: 6, v: 0.75 },
      { element: 'b', value: 'scale', t: 3.5, v: 2 },
    ],
  });
  assert.equal(history.stacks(ctx.project).done.length, before + 1);
  const a = await stopsOf('a', 'opacity');
  assert.deepEqual(
    a.map((x: unknown[]) => x.slice(0, 2)),
    [
      [1, 0.5],
      [2, 0.25],
      [3, 0.75],
    ],
  );
  assert.equal(a[1][2], 'linear');
  assert.deepEqual(
    (await stopsOf('b', 'scale')).map((x: unknown[]) => x.slice(0, 2)),
    [[0.5, 2]],
  );
  // onto another element: b takes a's opacity keyframe, at 1
  await run('paste_keyframes', { composition: 'pastes', at: 1, elements: ['b'], keys: [{ element: 'a', value: 'opacity', t: 5, v: 0.3 }] });
  assert.deepEqual(
    (await stopsOf('b', 'opacity')).map((x: unknown[]) => x.slice(0, 2)),
    [[1, 0.3]],
  );
  // before the element's start: kept there, as in After Effects
  await run('paste_keyframes', { composition: 'pastes', at: -1, keys: [{ element: 'a', value: 'opacity', t: 0, v: 1 }] });
  assert.deepEqual((await stopsOf('a', 'opacity'))[0]!.slice(0, 2), [-1, 1]);
  await run('delete_keyframes', { composition: 'pastes', keys: [{ element: 'a', value: 'opacity', t: -1 }] });
  await assert.rejects(run('paste_keyframes', { composition: 'pastes', at: 4, keys: [{ element: 'a', value: 'opacity', t: 0, v: 'red' }] }), /finite number/);
  await assert.rejects(run('paste_keyframes', { composition: 'pastes', at: 4, keys: [{ element: 'a', value: 'nothing', t: 0, v: 1 }] }), /no keyframed value/);
  await run('set_layers', { composition: 'pastes', elements: ['a'], locked: true });
  await assert.rejects(run('paste_keyframes', { composition: 'pastes', at: 4, keys: [{ element: 'a', value: 'opacity', t: 0, v: 1 }] }), /locked/);
});

test('ease_keyframes: picked keyframes across values and elements take one ease, one change; refused on a locked element', async () => {
  await put('eases', { version: 2, meta, elements: [shape('a', 0, 5), shape('b', 0, 5)] });
  await run('set_param', { composition: 'eases', element: 'a', name: 'opacity', t: 1, value: 0.5 });
  await run('set_param', { composition: 'eases', element: 'a', name: 'opacity', t: 2, value: 1 });
  await run('set_param', { composition: 'eases', element: 'b', name: 'scale', t: 1, value: 2 });
  await run('set_param', { composition: 'eases', element: 'b', name: 'scale', t: 3, value: 1 });
  const easesOf = async (el: string, name: string) =>
    ((await run('element_params', { composition: 'eases', element: el })).params.find((p: any) => p.name === name).stops ?? []).map((s: any) => [s.t, s.ease]);
  const before = history.head(ctx.project)!.id;
  await run('ease_keyframes', {
    composition: 'eases',
    ease: 'linear',
    keys: [
      { element: 'a', value: 'opacity', t: 2 },
      { element: 'b', value: 'scale', t: 3 },
    ],
  });
  assert.equal((await easesOf('a', 'opacity'))[1][1], 'linear');
  assert.equal((await easesOf('b', 'scale'))[1][1], 'linear');
  assert.notEqual((await easesOf('a', 'opacity'))[0][1], 'linear');
  // one change, right after the last
  const head = history.head(ctx.project)!;
  assert.equal(head.op, 'ease_keyframes');
  assert.equal(head.parent, before);
  await run('ease_keyframes', { composition: 'eases', ease: [0.2, 0, 0, 1], keys: [{ element: 'a', value: 'opacity', t: 2 }] });
  assert.deepEqual((await easesOf('a', 'opacity'))[1][1], [0.2, 0, 0, 1]);
  await run('set_layers', { composition: 'eases', elements: ['b'], locked: true });
  await assert.rejects(run('ease_keyframes', { composition: 'eases', ease: 'linear', keys: [{ element: 'b', value: 'scale', t: 1 }] }), /locked/);
});

test('a keyframe moved outside its element, as in After Effects, still shapes the value it shows inside', async () => {
  await put('outside', { version: 2, meta, elements: [shape('a', 2, 6)] });
  await run('set_param', { composition: 'outside', element: 'a', name: 'opacity', t: 0, value: 0 });
  await run('set_param', { composition: 'outside', element: 'a', name: 'opacity', t: 2, value: 1 });
  await run('ease_keyframes', {
    composition: 'outside',
    ease: 'linear',
    keys: [
      { element: 'a', value: 'opacity', t: 0 },
      { element: 'a', value: 'opacity', t: 2 },
    ],
  });
  // the first one dragged 1 s before the element starts, the last 1 s past where it ends
  await run('move_keyframes', { composition: 'outside', by: -10, keys: [{ element: 'a', value: 'opacity', t: 0 }] });
  await run('move_keyframes', { composition: 'outside', by: 30, keys: [{ element: 'a', value: 'opacity', t: 2 }] });
  const c = ctx.project.compiled({ composition: 'outside' });
  const a = c.groups[0]!.layers.find((l) => l.id === 'a')!;
  // from 0 at -1 s to 1 at 5 s (element time): a sixth of the way at its start, five sixths at its end
  assert.ok(Math.abs(layerProps(a, 0, c).opacity - 1 / 6) < 1e-6);
  assert.ok(Math.abs(layerProps(a, 4, c).opacity - 5 / 6) < 1e-6);
});
