// Fast operation tests: no browser, no ffmpeg. Rendering lives in render*.test.ts (local only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { geometry, OPERATIONS, registry, validator } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('info lists the example project', async () => {
  const i = await run('info', {});
  assert.equal(i.compositions[0].name, 'teaser');
  assert.ok(i.assets.includes('botCard'));
});

test('list_assets reports where each asset is used', async () => {
  const a = await run('list_assets', {});
  assert.deepEqual(a.find((x: any) => x.name === 'botCard').usedBy, ['teaser']);
});

test('inputs are validated against the schema', async () => {
  await assert.rejects(run('set_keyframe', { composition: 'teaser' }), /invalid input/);
  await assert.rejects(run('get_asset', { name: '../etc' }), /invalid input/);
  // schemas compile on first use, so a schema Ajv cannot compile is caught here rather than when it is first called
  for (const o of OPERATIONS) assert.equal(typeof validator(o), 'function', o.name);
});

test('a preset late in a scene trips motion/unsettled; moving it back clears it', async () => {
  await run('set_motion', { composition: 'teaser', layer: 'headline', motion: [{ use: 'chars-rise', at: 2.5 }] });
  let r = await run('lint', { composition: 'teaser', render: false });
  assert.ok(r.issues.some((x: any) => x.rule === 'motion/unsettled' && x.element === 'headline'));
  await run('set_motion', {
    composition: 'teaser',
    layer: 'headline',
    motion: [
      { use: 'chars-rise', at: 0.3 },
      { use: 'breathe', at: 1.1 },
    ],
  });
  r = await run('lint', { composition: 'teaser', render: false });
  assert.equal(r.errors, 0);
});

test('set_props removes a prop given null, as edit_elements does, and writes no null', async () => {
  await run('set_props', { composition: 'teaser', element: 'ask', props: { letterSpacing: 2 } });
  await run('set_props', { composition: 'teaser', element: 'ask', props: { letterSpacing: null } });
  const ask = MG.findElement(ctx.project.get('compositions', 'teaser'), 'ask')!.el;
  assert.ok(!('letterSpacing' in (ask.props ?? {})), JSON.stringify(ask.props));
});

test('set_props with a raw colour is flagged by the data rules, a token is not', async () => {
  await run('set_props', { composition: 'teaser', layer: 'ask', props: { color: '#C9822B' } });
  assert.ok((await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'token/raw-color'));
  // a { light, dark } object is not drawn by the stage, so it is an error, not a silent no-op
  await run('set_props', { composition: 'teaser', layer: 'ask', props: { color: { light: '#3b2414', dark: '#f3e6c8' } } });
  assert.ok((await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'token/theme-object'));
  await run('set_props', { composition: 'teaser', layer: 'ask', props: { color: '{md.sys.color.on-surface}' } });
  assert.equal((await run('lint', { composition: 'teaser', render: false })).issues.length, 0);
});

test('component layers are checked against the schemas of their components', async () => {
  const comps = await run('list_components', {});
  assert.ok(comps.find((c: any) => c.tag === 'm3e-button').animatable.includes('pressed'));
  assert.ok((await run('list_components', { tag: 'm3e-chip' })).properties.selected);
  const rules = async () => (await run('lint', { composition: 'teaser', render: false })).issues.map((x: any) => `${x.rule} ${x.message}`);
  await run('set_props', { composition: 'teaser', layer: 'cta', props: { attrs: { label: 'Go', variant: 'glossy', colour: 'red' } } });
  const bad = await rules();
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('glossy')));
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('no prop "colour"')));
  await run('set_props', { composition: 'teaser', layer: 'cta', props: { tag: 'm3e-buton', attrs: { label: 'Go' } } });
  assert.ok((await rules()).some((m: string) => m.startsWith('component/unknown')));
  await run('set_props', { composition: 'teaser', layer: 'cta', props: { tag: 'm3e-button', attrs: { label: 'Go', variant: 'tonal' } } });
  assert.deepEqual(await rules(), []);
});

test('a composition shows in another language from locales/<lang>.json, and gaps are flagged', async () => {
  assert.deepEqual((await run('info', {})).langs, ['zh', 'en']);
  const strings = await run('list_strings', { lang: 'en' });
  assert.ok(strings.some((x: any) => x.source === '建一个技术小队' && x.translation === 'Build a tech squad'));
  const en = ctx.project.compiled({ composition: 'teaser', lang: 'en' });
  const layer = (_in: string, l: string) => MG.layerOf(en, l)!;
  assert.equal(layer('action', 'ask').props.text, 'One sentence, one squad');
  const cta = MG.layersOf(ctx.project.compiled({ asset: 'ctaButton', lang: 'en' }))[0];
  assert.equal((cta.props.attrs as any).label, 'Build a tech squad');
  await run('put_strings', { lang: 'en', strings: { Go: 'Go' } }); // an earlier test relabelled the CTA
  assert.equal((await run('lint', { composition: 'teaser', lang: 'en', render: false })).issues.length, 0);
  await run('put_strings', { lang: 'en', strings: { '一句话，组一支小队': null } });
  const issues = (await run('lint', { composition: 'teaser', lang: 'en', render: false })).issues;
  assert.ok(issues.some((x: any) => x.rule === 'i18n/missing' && x.element === 'ask'));
  assert.equal(MG.layerOf(ctx.project.compiled({ composition: 'teaser', lang: 'en' }), 'ask')!.props.text, '一句话，组一支小队');
  await assert.rejects(run('still', { composition: 'teaser', t: [1], lang: 'fr' }), /no translations for "fr"/);
});

test('patch_composition applies JSON Patch and refuses a broken result', async () => {
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/elements/2/transition/type', value: 'push' }] });
  assert.equal((await run('get_composition', { name: 'teaser' })).elements[2].transition.type, 'push');
  await assert.rejects(run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/nope/x', value: 1 }] }), /does not exist/);
  // an element's id finds it inside the composition nested around it, as every other tool finds it
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/elements/headline/props/y', value: 470 }] });
  const intro = (await run('get_composition', { name: 'teaser' })).elements.find((e: any) => e.elements?.some((x: any) => x.id === 'headline'));
  assert.equal(intro.elements.find((x: any) => x.id === 'headline').props.y, 470);
  await assert.rejects(run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/elements/nobody/props/y', value: 1 }] }), /does not exist/);
  // a single object where a list goes says which list, not "e.some is not a function" from deep in compile
  await assert.rejects(
    run('patch_composition', { name: 'teaser', patch: [{ op: 'add', path: '/elements/-', value: { id: 'x1', type: 'text', motion: { use: 'pop' } } }] }),
    /^Error: \/elements\/4\/motion \(x1\) is a list, not object: e\.g\. "motion": \[\{ "use": "pop", "at": 0\.5 \}\]/,
  );
  await assert.rejects(
    run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/elements', value: { a: {} } }] }),
    /\/elements is a list of elements/,
  );
  // what is drawn written beside id and start (it would draw nothing) says to put it under props
  await assert.rejects(
    run('patch_composition', {
      name: 'teaser',
      patch: [{ op: 'add', path: '/elements/0', value: { id: 'tag', type: 'text', start: 3, text: '上海', x: 175 } }],
    }),
    /\/elements\/0 \(tag\): text, x are props: put them under "props"/,
  );
});

test('notes round-trip: add, list open, resolve', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 6.4, element: 'cta', text: '按钮按下太快，晚半拍' });
  assert.equal(n.layer, 'cta');
  assert.equal((await run('list_notes', { composition: 'teaser', status: 'open' })).length, 1);
  await run('resolve_note', { composition: 'teaser', id: n.id, resolution: 'pressed at 1.65s' });
  assert.equal((await run('list_notes', { composition: 'teaser', status: 'open' })).length, 0);
  // a note on a stretch keeps its end, and the timeline shows notes where they sit
  const r = await run('add_note', { composition: 'teaser', t: 2, to: 3.2, text: '标题停太久' });
  assert.equal(r.to, 3.2);
  assert.deepEqual(
    (await run('timeline', { composition: 'teaser' })).notes.map((x: { id: string; status: string }) => [x.id, x.status]),
    [
      [n.id, 'resolved'],
      [r.id, 'open'],
    ],
  );
});

test('an asset has a timeline of its own, for a tab that shows it alone', async () => {
  const tl = await run('timeline', { asset: 'ctaButton' });
  assert.equal(tl.asset, 'ctaButton');
  assert.equal(tl.composition, null);
  assert.ok(tl.duration > 0 && tl.tracks.length > 0);
  await assert.rejects(() => run('timeline', {}), /exactly one/);
});

test('times snap to whole frames; seconds, frames and beats agree', async () => {
  const { MG } = await import('../ops/project.ts');
  const c = ctx.project.compiled({ composition: 'teaser' });
  assert.equal(c.frames, 320);
  assert.equal(MG.duration(c), 320 / 30);
  for (const s of c.groups) assert.equal(s.start, s.startFrame / 30);
  assert.deepEqual(MG.frameRange(c, { element: 'team' }), MG.frameRange(c, { from: '4b', to: '160f' }));
  assert.equal(MG.frameRange(c, { from: 2.667, to: 5.333 }).frames, 80);
});

test('a keyframe between frames is reported as timeline/off-frame with the frame to use', async () => {
  await run('set_motion', { composition: 'teaser', layer: 'kicker', motion: [{ use: 'draw', at: 0.15 }] });
  const r = await run('lint', { composition: 'teaser', render: false });
  const x = r.issues.find((i: any) => i.rule === 'timeline/off-frame');
  assert.match(x.fix, /"5f"/);
  await run('set_motion', { composition: 'teaser', layer: 'kicker', motion: [{ use: 'draw', at: '5f' }] });
  assert.equal((await run('lint', { composition: 'teaser', render: false })).issues.length, 0);
});

test('a sound under a composition whose parts play one after another sits over a part, and moves no part', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media/hit.mp3'), '');
  const part = (id: string, fill: string) => ({ id, type: 'shape', dur: 1, props: { x: 32, y: 24, w: 20, h: 20, fill } });
  await run('put_composition', {
    name: 'cuts',
    composition: {
      version: 2,
      meta: { width: 64, height: 48, fps: 10, duration: 2 },
      sequence: true,
      elements: [part('one', '#ff0000'), part('two', '#0000ff')],
    },
  });
  const { compile } = await import('../core/core.ts');
  const before = compile(ctx.project.stageDoc('cuts'), ctx.project.tokens());
  const first = await run('add_sound', { composition: 'cuts', src: '/media/hit.mp3', dur: 0.5, id: 'hit' });
  assert.deepEqual(first.element, { id: 'hit', type: 'audio', attach: { to: 'one' }, dur: 0.5, props: { src: 'media:hit' } });
  const second = await run('add_sound', { composition: 'cuts', src: '/media/hit.mp3', at: 1.2, id: 'tail' });
  assert.deepEqual(second.element, { id: 'tail', type: 'audio', attach: { to: 'two', at: 0.2 }, props: { src: 'media:hit' } });
  const c = compile(ctx.project.stageDoc('cuts'), ctx.project.tokens());
  assert.equal(c.frames, before.frames, 'no part took a turn');
  assert.deepEqual(
    c.meta.sounds?.map((x: any) => [x.id, x.at, x.dur]),
    [
      ['hit', 0, 0.5],
      ['tail', 1.2, 0.8],
    ],
  );
});

test('add_sound puts an imported file under the video and refuses one that is not there', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media/bgm.mp3'), '');
  try {
    const r = await run('add_sound', { composition: 'teaser', src: '/media/bgm.mp3', at: 0.5, fadeOut: 1 });
    // the file is named by its id, which holds wherever it is moved
    assert.deepEqual(r.element, { id: 'bgm', type: 'audio', start: 0.5, props: { src: 'media:bgm', fadeOut: 1 } });
    // a second one of the same file gets its own id, and plays for dur
    const again = await run('add_sound', { composition: 'teaser', src: 'media:bgm', dur: 2 });
    assert.deepEqual(again.element, { id: 'bgm-2', type: 'audio', end: 2, props: { src: 'media:bgm' } });
    // both heard: on the composition's clock, each to its end
    const { compile } = await import('../core/core.ts');
    const c = compile(ctx.project.stageDoc('teaser'), ctx.project.tokens());
    assert.deepEqual(c.meta.sounds, [
      { src: '/media/bgm.mp3', id: 'bgm', at: 0.5, dur: c.frames / c.meta.fps - 0.5, fadeOut: 1 },
      { src: '/media/bgm.mp3', id: 'bgm-2', at: 0, dur: 2 },
    ]);
    // and each is a track of its own on the timeline, under the picture
    const tl = await run('timeline', { composition: 'teaser' });
    assert.deepEqual(
      tl.tracks.filter((t: any) => t.type === 'audio').map((t: any) => [t.track, t.parts[0].start, t.parts[0].end]),
      [
        ['bgm', 0.5, +(c.frames / c.meta.fps).toFixed(3)],
        ['bgm-2', 0, 2],
      ],
    );
    assert.equal(tl.tracks.at(-1).type, 'audio');
    await assert.rejects(run('add_sound', { composition: 'teaser', src: 'media/none.mp3' }), /import_file/);
    await assert.rejects(run('add_sound', { composition: 'teaser', src: 'media:none' }), /not a file of this project/);
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('pin freezes a composition: edits after it do not reach the pin, and release drops it', async () => {
  const { pin } = await run('pin', { composition: 'teaser' });
  assert.match(pin, /^teaser@\d+$/);
  const text = (d: any) => d.elements[0].elements.find((l: any) => l.props?.text !== undefined)?.props.text;
  const before = text(ctx.project.stageDoc(pin));
  const path = `/elements/0/elements/${(ctx.project.stageDoc('teaser') as any).elements[0].elements.findIndex((l: any) => l.props?.text !== undefined)}/props/text`;
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path, value: 'edited after the pin' }] });
  assert.equal(text(ctx.project.stageDoc('teaser')), 'edited after the pin');
  assert.equal(text(ctx.project.stageDoc(pin)), before);
  assert.deepEqual(await run('pin', { composition: pin, release: true }), { released: true });
  assert.equal(ctx.project.isPinned(pin), false);
});

test('set_props sets several elements in one change, finding an element by its id alone', async () => {
  const r = await run('set_props', {
    composition: 'teaser',
    elements: [
      { element: 'card1', props: { fill: '{md.sys.color.primary-container}' } },
      { element: 'card2', props: { fill: '{md.sys.color.tertiary-container}' } },
    ],
  });
  const team = r.elements.find((s: any) => s.id === 'team');
  assert.deepEqual(
    ['card1', 'card2'].map((id) => team.elements.find((l: any) => l.id === id).props.fill),
    ['{md.sys.color.primary-container}', '{md.sys.color.tertiary-container}'],
  );
  // the names it took before still work
  await assert.rejects(run('set_props', { composition: 'teaser', layers: [{ layer: 'nope', props: {} }] }), /element "nope" not found/);
  await assert.rejects(run('set_props', { composition: 'teaser' }), /takes element and props, or elements/);
  // a JSON Patch replace stays RFC 6902: the value must be there
  await assert.rejects(
    run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/elements/0/elements/1/props/fontSize', value: 150 }] }),
    /"replace" needs a value already there; "add" sets one/,
  );
});

test('get_composition reads one element or nested composition with its patch path', async () => {
  const l = await run('get_composition', { name: 'teaser', element: 'cta' });
  assert.equal(l.path, '/elements/2/elements/1');
  assert.equal(l.element.id, 'cta');
  assert.equal((await run('get_composition', { name: 'teaser', element: 'team' })).path, '/elements/1');
  await assert.rejects(run('get_composition', { name: 'teaser', element: 'nope' }), /no element "nope" in teaser \(elements: intro/);
});

test('set_motion sets several elements in one change, each by its id', async () => {
  const r = await run('set_motion', {
    composition: 'teaser',
    elements: [
      { element: 'card1', motion: [{ use: 'grow', at: 0.2 }] },
      { element: 'card2', motion: null },
    ],
  });
  const team = r.elements.find((s: any) => s.id === 'team');
  assert.deepEqual(team.elements.find((l: any) => l.id === 'card1').motion, [{ use: 'grow', at: 0.2 }]);
  assert.equal(team.elements.find((l: any) => l.id === 'card2').motion, undefined);
  await assert.rejects(run('set_motion', { composition: 'teaser' }), /takes element and motion, or elements/);
});

test('remove deletes any kind through the operation that owns it', async () => {
  await run('put_asset', { name: 'scrap', asset: { type: 'rect', props: { w: 10, h: 10 } } });
  assert.ok(ctx.project.list('assets').includes('scrap'));
  await run('remove', { kind: 'asset', id: 'scrap' });
  assert.ok(!ctx.project.list('assets').includes('scrap'));
  await assert.rejects(run('remove', { kind: 'asset', id: 'scrap' }), /scrap/);
});

test('a nested composition named as a composition goes to the composition that holds it', async () => {
  const r = await run('set_props', { composition: 'team', element: 'card1', props: { fill: '{md.sys.color.secondary}' } });
  assert.equal(r.elements.find((e: any) => e.id === 'team').elements.find((e: any) => e.id === 'card1').props.fill, '{md.sys.color.secondary}');
  assert.equal((await run('get_composition', { name: 'team' })).path, '/elements/1');
  await assert.rejects(run('get_composition', { name: 'nope' }), /composition "nope" not found/);
});

test('geometry: a box in the frame as center, corners, the ninth it sits in and its margins', () => {
  const g = geometry({ x: 1500, y: 800, w: 300, h: 200 }, 1920, 1080);
  assert.deepEqual(g.center, [1650, 900]);
  assert.deepEqual(g.corners, { tl: [1500, 800], tr: [1800, 800], bl: [1500, 1000], br: [1800, 1000] });
  assert.equal(g.place, 'bottom-right');
  assert.deepEqual(g.margin, { left: 1500, right: 120, top: 800, bottom: 80 });
  assert.equal(geometry({ x: 860, y: 490, w: 200, h: 100 }, 1920, 1080).place, 'center');
  assert.equal(geometry({ x: 860, y: 10, w: 200, h: 100 }, 1920, 1080).place, 'top');
});

test('edit_elements: props, times, presets, keyframes and order of several elements in one change', async () => {
  const c = createContext(tmpProject());
  const r = (await registry.run(
    'edit_elements',
    {
      composition: 'teaser',
      elements: [
        {
          element: 'card1',
          props: { x: 500, fill: null },
          start: 0.2,
          keyframes: {
            opacity: [
              { t: 0, v: 0 },
              { t: 0.4, v: 1, ease: 'outCubic' },
            ],
          },
        },
        { element: 'card2', motion: [{ use: 'fade', at: 0.3 }], order: 'front' },
      ],
      message: 'cards',
    },
    c,
  )) as any;
  const [one, two] = r.elements;
  assert.equal(one.props.x, 500);
  assert.equal(one.props.fill, undefined);
  assert.equal(one.start, 0.2);
  assert.deepEqual(one.anim, [{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 0.4, ease: 'outCubic' }]);
  assert.deepEqual(two.motion, [{ use: 'fade', at: 0.3 }]);
  const team = MG.findElement(c.project.get('compositions', 'teaser'), 'card2')!;
  assert.equal(team.index, team.list.length - 1);
  // null clears a prop's keyframes; one change is one commit
  const cleared = (await registry.run('edit_elements', { composition: 'teaser', elements: [{ element: 'card1', keyframes: { opacity: null } }] }, c)) as any;
  assert.equal(cleared.elements[0].anim, undefined);
  await assert.rejects(registry.run('edit_elements', { composition: 'teaser' }, c), /give elements/);
});

test('every keyframe segment takes its own curve: a bezier [x1, y1, x2, y2] spans the time to its stop, linear too', async () => {
  const c = createContext(tmpProject());
  const out = [0.42, 0, 1, 1] as [number, number, number, number];
  const r = (await registry.run(
    'edit_elements',
    {
      composition: 'teaser',
      elements: [
        {
          element: 'card1',
          keyframes: {
            x: [
              { t: 0, v: 0 },
              { t: 1, v: 100, ease: out },
              { t: 3, v: 300, ease: 'linear' },
              { t: 4, v: 0, ease: [0, 0, 0.58, 1] },
            ],
          },
        },
      ],
    },
    c,
  )) as any;
  assert.deepEqual(
    r.elements[0].anim.map((g: any) => g.ease),
    [{ bezier: out }, 'linear', { bezier: [0, 0, 0.58, 1] }],
  );
  const comp = c.project.compiled({ composition: 'teaser' });
  const l = MG.layerOf(comp, 'card1')!;
  const x = (t: number) => Number(MG.layerProps(l, t, comp).x);
  // ease-in over the first second: slow out of the start, exactly where the curve says at each point
  for (const u of [0.25, 0.5, 0.75]) assert.ok(Math.abs(x(u) - 100 * MG.bezier(u, out)) < 0.5, `x(${u}) = ${x(u)}`);
  assert.ok(x(0.5) < 40);
  assert.ok(Math.abs(x(2) - 200) < 0.5, 'linear between 1 s and 3 s');
  assert.ok(x(3.5) < 150 && x(3.5) > 0, 'ease-out on the last');
  assert.ok(Math.abs(x(4) - 0) < 0.5);
  // a code element's numbers for its page are param:<name>, keyframed like any prop
  await registry.run('add_code', { composition: 'teaser', id: 'orbit', html: '<canvas></canvas>' }, c);
  await registry.run(
    'edit_elements',
    {
      composition: 'teaser',
      elements: [
        {
          element: 'orbit',
          keyframes: {
            'param:angle': [
              { t: 0, v: 0 },
              { t: 2, v: 360, ease: out },
            ],
          },
        },
      ],
    },
    c,
  );
  const c2 = c.project.compiled({ composition: 'teaser' });
  const o = MG.layerOf(c2, 'orbit')!;
  assert.ok(Math.abs(Number(MG.layerProps(o, 1, c2)['param:angle']) - 360 * MG.bezier(0.5, out)) < 0.5);
  await assert.rejects(registry.run('edit_elements', { composition: 'teaser', elements: [{ element: 'orbit', props: { angle: 1 } }] }, c), /code has no angle/);
});

test('edit_elements script computes and assigns many elements in one edit', async () => {
  const cards = Array.from({ length: 4 }, (_, k) => ({
    id: 'c' + k,
    type: 'rect',
    props: {
      x: 200 + k * 97,
      y: 300 + k * 13,
      w: 200,
      h: 100,
      fill: '{md.sys.color.primary}',
    },
    motion: [{ use: 'rise', at: 0.5 }],
  }));
  const comp = {
    version: 2,
    meta: { width: 1920, height: 1080, fps: 30, duration: 4 },
    elements: [{ id: 'g', type: 'composition', start: 1, end: 3, elements: cards }],
  };
  await run('put_composition', { name: 'script-grid', composition: comp });
  try {
    const { script: out } = await run('edit_elements', {
      composition: 'script-grid',
      script: '$("c*").forEach((e, k) => { e.left = 100 + k * 240; e.top = 200; e.motion[0].at = 0.1 * k }); el("c3").shift(0.5); return el("c0").start',
    });
    assert.equal(out.result, 1, 'start reads on the top clock');
    assert.deepEqual(out.changed.c1, { motion: [{ use: 'rise', at: 0.1 }], x: 440, y: 250 }, 'edges set the centre');
    assert.equal(out.changed.c3.start, 0.5, 'shift moves it on its own clock (its composition starts at 1)');
    assert.ok(!('g' in out.changed), 'a nested composition whose children changed is not itself changed');
    const doc = await run('get_composition', { name: 'script-grid' });
    assert.equal(doc.elements[0].elements[2].props.x, 680);
    await assert.rejects(
      run('edit_elements', {
        composition: 'script-grid',
        script: 'el("nope").x = 1',
      }),
      /not found/,
    );
    await assert.rejects(
      run('edit_elements', {
        composition: 'script-grid',
        script: 'while (true) {}',
      }),
      /timed out/,
    );
  } finally {
    await run('delete_composition', { name: 'script-grid' });
  }
});

test('edit_elements scripts place local anchors in the parent and read the resting box edges', async () => {
  const c = createContext(tmpProject());
  const composition = 'pivot-script';
  const elements = [
    { id: 'part', type: 'composition', elements: [{ id: 'box', type: 'shape', props: { x: 100, y: 60, w: 40, h: 20 } }] },
    { id: 'space', type: 'composition', space: 'shared', elements: [] },
  ];
  await registry.run(
    'put_composition',
    { name: composition, composition: { version: 2, meta: { width: 400, height: 200, fps: 30, duration: 2 }, elements } },
    c,
  );
  const script = async (script: string) => ((await registry.run('edit_elements', { composition, script }, c)) as any).script;
  const placed = await script(`
    const part = el('part'), box = el('box');
    const defaults = [part.anchorX, part.anchorY, part.x, part.y, part.left, part.top, part.right, part.bottom];
    part.anchorX = 0; part.anchorY = 30; part.left = 10; part.top = 20;
    box.w = 80; box.anchorY = 0; box.right = 150; box.bottom = 75;
    return [defaults, [part.x, part.y, part.left, part.top], [box.anchorX, box.anchorY, box.x, box.y, box.right, box.bottom]];
  `);
  assert.deepEqual(placed.result, [
    [200, 100, 200, 100, 0, 0, 400, 200],
    [10, 50, 10, 20],
    [40, 0, 110, 55, 150, 75],
  ]);
  assert.deepEqual(placed.changed.part, { anchorX: 0, anchorY: 30, x: 10, y: 50 });
  await assert.rejects(script("el('space').anchorX = 10"), /shared/i);
});

test('patching a name that is no composition fails instead of making an empty one', async () => {
  const before = (await run('info', {})).compositions.map((c: any) => c.name);
  await assert.rejects(
    run('patch_composition', { name: 'headline', patch: [{ op: 'replace', path: '/meta/title', value: 'x' }] }),
    /element of composition "teaser"/,
  );
  await assert.rejects(run('patch_composition', { name: 'nope', patch: [] }), /no composition "nope"/);
  assert.deepEqual(
    (await run('info', {})).compositions.map((c: any) => c.name),
    before,
  );
});

test('an edit that sets a prop the element type lacks fails and names the one it has', async () => {
  await assert.rejects(
    run('edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { fill: '#f00' } }] }),
    /headline: text has no fill; use color/,
  );
  await assert.rejects(
    run('edit_elements', { composition: 'teaser', elements: [{ element: 'card1', props: { color: '#f00' } }] }),
    /card1: shape has no color; use fill/,
  );
  await assert.rejects(
    run('edit_elements', {
      composition: 'teaser',
      elements: [
        {
          element: 'card1',
          keyframes: {
            width: [
              { t: 0, v: 10 },
              { t: 1, v: 20 },
            ],
          },
        },
      ],
    }),
    /card1: shape has no width; use w/,
  );
  await assert.rejects(run('edit_elements', { composition: 'teaser', elements: [{ element: 'team', props: { fill: '#f00' } }] }), /a group has no fill/);
  // the type's own props, and char: keyframes on a split text, go through
  await run('edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { color: '#111', letterSpacing: -0.02 } }] });
  await run('edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { color: null, letterSpacing: null } }] });
});

test('an element has a name, unique in its composition, that stands for its id', async () => {
  const keep = await run('get_composition', { name: 'teaser' });
  try {
    await run('patch_composition', { name: 'teaser', patch: [{ op: 'add', path: '/elements/headline/name', value: '标题' }] });
    // the name goes where the id goes: edit_elements, a patch path, timeline
    await run('edit_elements', { composition: 'teaser', elements: [{ element: '标题', props: { fontSize: 120 } }] });
    await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/elements/标题/props/fontSize', value: 130 }] });
    assert.ok(JSON.stringify(await run('get_composition', { name: 'teaser', element: '标题' })).includes('"fontSize":130'));
    const tl = await run('timeline', { composition: 'teaser' });
    assert.equal(tl.tracks.flatMap((t: any) => t.parts).find((p: any) => p.element === 'headline').name, '标题');
    assert.ok((await run('search', { q: '标题', kind: 'composition' })).some((h: any) => h.id === 'teaser'));
    // a second element may not take it, nor another's id
    await assert.rejects(
      run('edit_elements', { composition: 'teaser', elements: [{ element: 'sub', name: '标题' }] }),
      /sub: the name "标题" is taken by headline: names are unique in a composition, e.g. "标题 2"/,
    );
    await assert.rejects(run('edit_elements', { composition: 'teaser', elements: [{ element: 'sub', name: 'kicker' }] }), /taken by kicker/);
    // renamed, the old name is free again
    await run('edit_elements', { composition: 'teaser', elements: [{ element: '标题', name: '主标题' }] });
    await run('edit_elements', { composition: 'teaser', elements: [{ element: 'sub', name: '标题' }] });
    assert.equal((await run('edit_elements', { composition: 'teaser', elements: [{ element: '主标题', name: null }] })).elements[0].name, undefined);
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test("a sound's volume is keyframed into a curve, its other props are not; allow is a field of the element, not a prop", async () => {
  const keep = await run('get_composition', { name: 'teaser' });
  try {
    await run('patch_composition', {
      name: 'teaser',
      patch: [{ op: 'add', path: '/elements/-', value: { id: 'bed', type: 'audio', props: { src: 'media/x.mp3', volume: 1 } } }],
    });
    // a duck: down to 0.2 from 1 s to 2 s on a bezier, back up from 4 s
    const ease = [0.4, 0, 0.2, 1];
    await run('edit_elements', {
      composition: 'teaser',
      elements: [
        {
          element: 'bed',
          keyframes: {
            volume: [
              { t: 1, v: 1 },
              { t: 2, v: 0.2, ease },
              { t: 4, v: 0.2 },
              { t: 5, v: 1, ease },
            ],
          },
        },
      ],
    });
    const c = ctx.project.compiled({ composition: 'teaser' });
    const bed = c.meta.sounds!.find((x: any) => x.src.includes('x.mp3'))!;
    assert.equal(bed.volume, undefined);
    const at = (t: number) => MG.gainAt(bed, t);
    assert.equal(at(0.5), 1);
    assert.ok(Math.abs(at(3) - 0.2) < 1e-3);
    assert.ok(at(1.5) < 0.6 && at(1.5) > 0.2, `eased, not linear: ${at(1.5)}`);
    assert.ok(Math.abs(at(6) - 1) < 1e-3);
    await assert.rejects(
      run('edit_elements', {
        composition: 'teaser',
        elements: [
          {
            element: 'bed',
            keyframes: {
              fadeOut: [
                { t: 0, v: 0 },
                { t: 1, v: 2 },
              ],
            },
          },
        ],
      }),
      /bed: of a sound's props only volume is keyframed \(not fadeOut\)/,
    );
    await run('edit_elements', { composition: 'teaser', elements: [{ element: 'bed', props: { fadeOut: 2 } }] });
    await assert.rejects(
      run('edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { allow: { overlap: 'on purpose' } } }] }),
      /allow is not a prop but the element's own field: patch_composition/,
    );
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('groups over the same frames are layers, not shots: no gap and no hard cut between them; shots with a gap still have both', async () => {
  const dot = (id: string) => ({ id, type: 'shape', props: { x: 200, y: 200, w: 40, h: 40 }, allow: { overlap: 'layers' } });
  const lint = async (elements: unknown[]) => {
    await run('put_composition', {
      name: 'levels',
      composition: { version: 2, meta: { width: 400, height: 400, fps: 10, duration: 6, theme: 'light' }, elements },
    });
    return ((await run('lint', { composition: 'levels', render: false })).issues as { rule: string; element?: string }[])
      .filter((x) => x.rule === 'timeline/gap' || x.rule === 'continuity/hard-cut')
      .map((x) => [x.rule, x.element]);
  };
  // a picture's levels, drawn coarse to fine, all for the whole of it
  const levels = ['blocks', 'forms', 'details'].map((id) => ({ id, type: 'composition', elements: [dot(`${id}-1`)] }));
  assert.deepEqual(await lint(levels), []);
  // two shots, a second's gap between them
  const shots = [
    { id: 'one', type: 'composition', start: 0, end: 2, elements: [dot('a')] },
    { id: 'two', type: 'composition', start: 3, end: 6, elements: [dot('b')] },
  ];
  assert.deepEqual(await lint(shots), [
    ['timeline/gap', 'two'],
    ['continuity/hard-cut', 'two'],
  ]);
});
