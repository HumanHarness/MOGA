// Fast operation tests: no browser, no ffmpeg. Rendering lives in render.test.ts (local only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { geometry, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { arrival, compareSeries, type FrameStats } from '../ops/compare.ts';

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

// ---- taste and motion presets
const fsT = await import('node:fs');
const pathT = await import('node:path');
const taste = (text: string) => fsT.writeFileSync(pathT.join(ctx.project.dir, 'TASTE.md'), text);

test('TASTE.md extends a style; bad fields are dropped with a diagnostic and the speed limit only tightens', async () => {
  const keep = fsT.readFileSync(pathT.join(ctx.project.dir, 'TASTE.md'), 'utf8');
  try {
    let t = await run('taste', {});
    assert.equal(t.style.name, 'm3-expressive');
    assert.match(t.prose.project, /own computer/);
    assert.deepEqual(t.diagnostics, []);
    taste(
      '---\nextends: m3-expressive@0000\nmaxHold: soon\nmotion:\n  limits: { maxSpeed: 99999, overshoot: { enter: 0.3 } }\n  presets:\n    Bad: { role: enter, steps: [] }\n---\nQuiet.\n',
    );
    t = await run('taste', {});
    assert.equal(t.maxHold, 3);
    assert.equal(t.limits.maxSpeed, 1800);
    assert.equal(t.limits.overshoot.enter, 0.3);
    assert.equal(t.diagnostics.length, 4, t.diagnostics.join('\n'));
    assert.ok(t.diagnostics.some((d: string) => /pinned m3-expressive@0000/.test(d)));
    taste('---\nextends: nowhere\n---\n');
    t = await run('taste', {});
    assert.equal(t.style.name, 'm3-expressive');
    assert.match(t.diagnostics[0], /"nowhere" not found/);
    // a project's own style package
    const dir = pathT.join(ctx.project.dir, 'styles', 'still-life');
    fsT.mkdirSync(dir, { recursive: true });
    fsT.writeFileSync(pathT.join(dir, 'STYLE.md'), '---\nname: still-life\nversion: 2\ndescription: Long, quiet holds.\nmaxHold: 8\n---\nLet frames rest.\n');
    taste('---\nextends: still-life\n---\n');
    t = await run('taste', {});
    assert.equal(t.style.name, 'still-life');
    assert.equal(t.maxHold, 8);
    assert.ok((await run('list_styles', {})).some((s: any) => s.name === 'still-life' && !s.builtin));
  } finally {
    taste(keep);
  }
});

test('motion presets expand into keyframes that remember their preset; the motion table measures them', async () => {
  const rows = await run('motion', { composition: 'teaser', element: 'intro' });
  // the headline enters letter by letter: each letter rises 24 px
  const y = rows.find((r: any) => r.element === 'headline' && r.prop === 'char:y');
  assert.deepEqual([y.preset, y.role, y.from, y.to], ['chars-rise', 'enter', 24, 0]);
  assert.equal(y.peakSpeed, Math.round(24 * 7.5)); // out(3) over 0.4 s starts at 3 / 0.4 moves a second
  const presets = await run('list_motion', { role: 'emphasis' });
  assert.deepEqual(presets.map((p: any) => p.name).sort(), ['breathe', 'focus', 'glide', 'halo', 'press', 'shift', 'squish', 'tap']); // focus comes from examples/tobs/TASTE.md
  assert.equal(presets.find((p: any) => p.name === 'press').steps[0].overshoot, 0);
});

test('motion rules audit curves by role: overshoot, speed, stagger, exits, linear, hand-keyed, unknown presets', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const team = doc.elements.find((s: any) => s.id === 'team');
  const keep = structuredClone(doc);
  const card = (id: string) => team.elements.find((l: any) => l.id === id);
  card('label2').motion = [{ use: 'fade', at: 0.5 }]; // enters with card2
  card('label1').motion = [
    { use: 'fade', at: 0.567 },
    { use: 'missing', at: 1 },
  ];
  card('card3').motion.push({ use: 'fade-out', at: 2 });
  card('card3').anim = [{ prop: 'opacity', from: 1, to: 0.5, at: 1.5, ease: '{md.sys.motion.spring.expressive.spatial.fast}' }];
  card('label3').anim = [{ prop: 'x', from: 1200, to: 1440, at: 1, ease: 'linear', dur: 0.1 }];
  doc.motion = { 'slow-out': { role: 'exit', steps: [{ prop: 'y', to: '+20', ease: '{video.motion.spring.soft}' }] } };
  card('card2').motion.push({ use: 'slow-out', at: 2 });
  await run('put_composition', { name: 'teaser', composition: doc });
  try {
    const r = await run('lint', { composition: 'teaser', render: false });
    const has = (rule: string, layer: string) => r.issues.some((x: any) => x.rule === rule && x.element === layer);
    assert.ok(has('motion/stagger', 'label2'));
    assert.ok(has('motion/unknown-preset', 'label1'));
    assert.ok(has('motion/overshoot', 'card3')); // opacity on a spatial spring
    assert.ok(has('motion/hand-keyed', 'card3'));
    assert.ok(has('motion/linear', 'label3'));
    assert.ok(has('motion/too-fast', 'label3')); // 240 px in 0.1 s
    assert.ok(has('motion/exit-slower', 'card2'));
    assert.ok(has('motion/slow-settle', 'card2'));
    assert.equal(r.issues.find((x: any) => x.rule === 'motion/hand-keyed').severity, 'review');
    assert.ok(r.reviews >= 2);
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('label lists in components (m3e-list rows) are translated, keeping their icons', async () => {
  const s = await run('list_strings', { lang: 'en', composition: 'teaser-slash' });
  assert.equal(s.find((x: any) => x.source === '周报').translation, 'Weekly report');
  const c = await run('motion', { composition: 'teaser-slash' });
  assert.ok(c.some((m: any) => m.element === 'field' && m.preset === 'type-on' && m.role === 'progress'));
});

test('a spring by feel: bounce and perceived duration map to stiffness and damping and back', async () => {
  const MG = await import('../core/core.ts');
  // bounce 0 is critically damped, bounce 0.3 a damping ratio of 0.7, below 0 overdamped
  assert.deepEqual(MG.feltSpring(0, 0.5), { stiffness: (4 * Math.PI) ** 2, damping: 1 });
  assert.equal(MG.feltSpring(0.3, 0.5)!.damping, 0.7);
  assert.equal(MG.feltSpring(-0.5, 0.5)!.damping, 2);
  assert.equal(MG.feltSpring(1, 0.5), null);
  assert.equal(MG.feltSpring(0.2, 0), null);
  for (const [b, d] of [
    [0.25, 0.4],
    [-0.4, 0.8],
    [0, 0.3],
  ] as const) {
    const s = MG.feltSpring(b, d)!;
    assert.deepEqual(MG.springFeel(s.stiffness, s.damping), { bounce: b, dur: d });
  }
  // inline and as a token, it is the same spring as its stiffness and damping, and more bounce overshoots more
  const tokens = MG.flattenTokens({ pop: { $type: 'spring', $value: { bounce: 0.3, dur: 0.5 } } } as any);
  const inline = MG.easeSpec({ ease: { bounce: 0.3, dur: 0.5 } }, tokens)!;
  const token = MG.easeSpec({ ease: '{pop}' }, tokens)!;
  const raw = MG.easeSpec({ ease: MG.feltSpring(0.3, 0.5)! }, tokens)!;
  assert.deepEqual(inline, raw);
  assert.deepEqual(token, raw);
  const calm = MG.curveStats(MG.easeSpec({ ease: { bounce: 0.1, dur: 0.5 } }, tokens)!);
  assert.ok(MG.curveStats(inline).overshoot > calm.overshoot && calm.overshoot > 0);
  assert.equal(MG.easeSpec({ ease: { bounce: 2, dur: 0.5 } }, tokens), null);
});

test('named curves from Anime.js: power, back, elastic, steps, irregular and linear stops, audited like any ease', async () => {
  const MG = await import('../core/core.ts');
  const E = await import('../core/eases.ts');
  const at = (n: string, u: number) => +MG.namedEase(n)!(u).toFixed(3);
  assert.equal(at('out(3)', 0.5), 0.875);
  assert.equal(at('inOutQuad', 0.25), 0.125);
  assert.ok(at('outBack(1.4)', 0.6) > 1, 'back swings past');
  assert.deepEqual(
    [0.1, 0.3, 0.6, 0.99].map((u) => at('steps(4)', u)),
    [0, 0.25, 0.5, 0.75],
  );
  assert.equal(at('linear(0, 0.6 30%, 1)', 0.3), 0.6);
  assert.deepEqual(
    [0.2, 0.5, 0.8].map((u) => E.irregular(12, 1, 7)(u)),
    [0.2, 0.5, 0.8].map((u) => E.irregular(12, 1, 7)(u)),
    'a seeded irregular ease is the same every render',
  );
  for (const bad of ['bogus', 'outQuad(2)', 'linear(1)']) assert.equal(MG.namedEase(bad), null, bad);
  // inline as { curve, dur }, as a bare string over the step's dur, and as a token; the motion audit measures it
  const tokens = MG.flattenTokens({ snap: { $type: 'curve', $value: { curve: 'outBack(1.4)', dur: 0.6 } } } as any);
  const inline = MG.easeSpec({ ease: { curve: 'outBack(1.4)', dur: 0.6 } }, tokens)!;
  assert.deepEqual(inline, { kind: 'curve', name: 'outBack(1.4)', d: 0.6, settle: 0.6 });
  assert.deepEqual(MG.easeSpec({ ease: 'outBack(1.4)', dur: 0.6 }, tokens), inline);
  assert.deepEqual(MG.easeSpec({ ease: '{snap}' }, tokens), inline);
  assert.ok(Math.abs(MG.curveStats(inline).overshoot - 0.07) < 0.01);
  assert.equal(MG.curveStats(MG.easeSpec({ ease: 'inOutSine', dur: 0.5 }, tokens)!).overshoot, 0);
  assert.equal(MG.easeSpec({ ease: { curve: 'nope', dur: 1 } }, tokens), null);
});

test('compare hands back the reference move as an ease the copy can use', async () => {
  const { easeOf } = await import('../ops/compare.ts');
  // a dot slides from x 0.2 to 0.8 on an ease-out over 10 frames, then rests
  const xs = [0.2, 0.2, ...Array.from({ length: 10 }, (_, i) => 0.2 + 0.6 * (1 - (1 - (i + 1) / 10) ** 3)), 0.8, 0.8, 0.8];
  const e = easeOf(
    xs.map((cx) => ({ ink: 0.05, cx, cy: 0.5, edge: 1 })),
    30,
  )!;
  assert.match(e.curve, /^linear\(0, /);
  assert.ok(e.dur > 0.15 && e.dur < 0.45, String(e.dur));
  const MG = await import('../core/core.ts');
  const f = MG.namedEase(e.curve)!;
  assert.ok(f(0.3) > 0.5, 'keeps the ease-out: most of the way there by a third of the time');
  assert.equal(
    easeOf(
      xs.map(() => ({ ink: 0.05, cx: 0.5, cy: 0.5, edge: 1 })),
      30,
    ),
    undefined,
  );
});

test('stagger like Anime.js: from the centre, the edges or at random, on a split headline and on a grid of layers', async () => {
  const MG = await import('../core/core.ts');
  const line = (n: number) => Array.from({ length: n }, (_, i) => [i, 0] as [number, number]);
  assert.deepEqual(MG.staggerDelays(line(5), { each: 0.1, from: 'center' }), [0.2, 0.1, 0, 0.1, 0.2]);
  assert.deepEqual(MG.staggerDelays(line(5), { each: 0.1, from: 'edges' }), [0, 0.1, 0.2, 0.1, 0]);
  assert.deepEqual(MG.staggerDelays(line(3), { each: 0.1, from: 'last' }), [0.2, 0.1, 0]);
  const r = MG.staggerDelays(line(6), { each: 0.1, from: 'random', seed: 5 });
  assert.deepEqual(r, MG.staggerDelays(line(6), { each: 0.1, from: 'random', seed: 5 }), 'seeded');
  assert.deepEqual([...r].sort(), [0, 0.1, 0.2, 0.3, 0.4, 0.5]);
  const eased = MG.staggerDelays(line(5), { each: 0.1, ease: 'in(2)' });
  assert.ok(eased[1] < 0.1 && eased[4] === 0.4, 'in(2) bunches the first units, the spread stays the same');
  // a split text with staggerFrom: the tail is the largest delay, not n − 1 steps
  assert.deepEqual(MG.unitDelays({ stagger: 0.05, staggerFrom: 'center' }, 5, {}), [0.1, 0.05, 0, 0.05, 0.1]);
  assert.deepEqual(MG.unitDelays({}, 3, {}), [0, 1 / 30, 2 / 30]);

  // a 3 × 3 grid of cards waves out from the middle one
  const cards = Array.from({ length: 9 }, (_, k) => ({
    id: 'c' + k,
    type: 'rect',
    props: { x: 300 + (k % 3) * 400, y: 200 + Math.floor(k / 3) * 250, w: 300, h: 200, fill: '{md.sys.color.primary}' },
    motion: [{ use: 'rise', at: 0.5 }],
  }));
  await run('put_composition', {
    name: 'stagger-grid',
    composition: { meta: { width: 1920, height: 1080, fps: 30 }, scenes: [{ id: 'grid', start: 0, end: 3, layers: cards }] },
  });
  try {
    const out = await run('stagger_layers', { composition: 'stagger-grid', elements: cards.map((c) => c.id), each: 0.06, from: 'center' });
    const at = Object.fromEntries(out.map((o: any) => [o.element, o.at]));
    assert.equal(at.c4, 0.5);
    assert.ok(at.c1 > at.c4 && at.c0 > at.c1 && at.c0 === at.c8, JSON.stringify(at));
    const doc = await run('get_composition', { name: 'stagger-grid' });
    assert.equal(doc.elements[0].motion[0].at, Math.round(at.c0 * 30) + 'f', 'starts land on whole frames');
    await assert.rejects(run('stagger_layers', { composition: 'stagger-grid', layers: ['c0', 'nope'], each: 0.1 }));
  } finally {
    await run('delete_composition', { name: 'stagger-grid' });
  }
});

test('a shape layer draws its stroke on with draw-on, measured like any entrance', async () => {
  const doc = {
    meta: { width: 1920, height: 1080, fps: 30 },
    scenes: [
      {
        id: 'ink',
        start: 0,
        end: 2,
        layers: [
          {
            id: 'tick',
            type: 'shape',
            props: { x: 960, y: 540, w: 300, h: 200, d: 'M20 110 L110 180 L280 20', stroke: '{md.sys.color.primary}', strokeWidth: 24 },
            motion: [{ use: 'draw-on', at: 0.2 }],
          },
        ],
      },
    ],
  };
  await run('put_composition', { name: 'draw-tick', composition: doc });
  try {
    const MG = await import('../core/core.ts');
    const c = ctx.project.compiled({ composition: 'draw-tick' } as any);
    const l = MG.layersOf(c)[0];
    const at = (t: number) => Number(MG.layerProps(l, t, c).draw);
    assert.equal(at(0.1), 0);
    assert.ok(at(0.65) > 0.3 && at(0.65) < 0.7, String(at(0.65)));
    assert.equal(at(1.2), 1);
    const m = await run('motion', { composition: 'draw-tick' });
    assert.deepEqual(
      m.map((x: any) => [x.prop, x.preset, x.role, x.curve, x.overshoot]),
      [['draw', 'draw-on', 'enter', 'inOutQuad', 0]],
    );
    const r = await run('lint', { composition: 'draw-tick', render: false });
    assert.deepEqual(
      r.issues.filter((x: any) => x.severity === 'error'),
      [],
    );
  } finally {
    await run('delete_composition', { name: 'draw-tick' });
  }
});

test('picking one variant marks it good and the others bad, as cases distill reads', async () => {
  const card = (ease: unknown) => ({
    meta: { width: 1920, height: 1080, fps: 30 },
    scenes: [
      {
        id: 'one',
        start: 0,
        end: 2,
        layers: [
          {
            id: 'card',
            type: 'rect',
            props: { x: 960, y: 540, w: 400, h: 260, fill: '{md.sys.color.primary}' },
            anim: [{ prop: 'y', from: 700, to: 540, at: 0.2, ease }],
          },
        ],
      },
    ],
  });
  await run('put_composition', { name: 'pick-calm', composition: card({ bounce: 0.1, dur: 0.5 }) });
  await run('put_composition', { name: 'pick-bouncy', composition: card({ bounce: 0.5, dur: 0.5 }) });
  try {
    await assert.rejects(run('pick_variant', { variants: ['pick-calm', 'pick-bouncy'], pick: 'nope' }));
    const marks = await run('pick_variant', { variants: ['pick-calm', 'pick-bouncy'], pick: 'pick-calm', layer: 'card', note: '更稳' });
    assert.equal(marks.length, 2);
    const cases = (await run('cases', {})).filter((c: any) => /pick-(calm|bouncy)/.test(c.id + c.text));
    const by = (v: string) => cases.find((c: any) => c.verdict === v);
    assert.match(by('good').text, /更稳 \(picked over pick-bouncy\)/);
    assert.match(by('bad').text, /pick-calm was picked over this/);
    assert.ok(
      by('bad').features['enter.bounce'] > by('good').features['enter.bounce'] ||
        by('bad').features['enter.overshoot'] > by('good').features['enter.overshoot'],
    );
  } finally {
    await run('delete_composition', { name: 'pick-calm', examples: 'delete' });
    await run('delete_composition', { name: 'pick-bouncy', examples: 'delete' });
  }
});

test('measured curves: a bezier ease token, letter-by-letter entrances, and the lint that asks for them', async () => {
  const MG = await import('../core/core.ts');
  // the reference's layout shift: slow start, quick dash, long landing; monotonic, no overshoot
  const p = [0.85, 0.1, 0.05, 0.9] as [number, number, number, number];
  assert.ok(MG.bezier(0.25, p) < 0.08 && MG.bezier(0.75, p) > 0.9);
  const spec = MG.easeSpec({ ease: '{video.motion.ease.shift}' }, MG.flattenTokens(ctx.project.tokens()));
  assert.deepEqual(spec?.kind === 'bezier' && { kind: spec.kind, d: spec.d }, { kind: 'bezier', d: 0.93 });
  assert.equal(MG.curveStats(spec!).overshoot, 0);

  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const action = doc.elements.find((s: any) => s.id === 'action');
  const ask = action.elements.find((l: any) => l.id === 'ask');
  ask.props.split = undefined;
  ask.motion = [{ use: 'rise', at: 0 }]; // one block, and in the first half of the fade in
  await run('put_composition', { name: 'teaser', composition: doc });
  try {
    let r = await run('lint', { composition: 'teaser', render: false });
    const has = (rule: string) => r.issues.some((x: any) => x.rule === rule && x.element === 'ask');
    assert.ok(has('motion/block-text'));
    assert.ok(has('motion/early'));
    // split and late enough: clean; a split headline's last letter must still land before the cut
    ask.props.split = 'char';
    ask.motion = [{ use: 'chars-rise', at: '6f' }];
    await run('put_composition', { name: 'teaser', composition: doc });
    r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(!has('motion/block-text') && !has('motion/early') && !has('motion/unsettled'));
    ask.props.stagger = 0.4;
    await run('put_composition', { name: 'teaser', composition: doc });
    r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(has('motion/unsettled'));
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('a camera compiles like an element: defaults, keyframes, and the motion rules audit its moves', async () => {
  const keep = await run('get_composition', { name: 'teaser' });
  const doc = structuredClone(keep);
  doc.elements[0].camera = { anim: [{ prop: 'zoom', at: 0.5, to: 3, ease: '{md.sys.motion.spring.expressive.spatial.fast}' }] };
  await run('put_composition', { name: 'teaser', composition: doc });
  try {
    const moves = await run('motion', { composition: 'teaser', element: doc.elements[0].id });
    const zoom = moves.find((m: any) => m.element === '@camera' && m.prop === 'zoom');
    assert.equal(zoom.from, 1, 'the camera rests at zoom 1');
    assert.ok(zoom.peakSpeed > 0, 'a zoom moves the frame edge');
    const r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(r.issues.some((i: any) => i.element === doc.elements[0].id + '/@camera' && i.rule === 'motion/too-fast'));
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('benchmark lessons as rules: product name, typing cadence, early transitions, scheme backgrounds, pointer targets', async () => {
  const MG = await import('../core/core.ts');
  // typing lands each character within a frame of its beat, never before the one ahead of it
  const at = MG.typeTimes('hello world', { at: 0.5, cps: 10 }, 30);
  at.forEach((t, i) => {
    assert.ok(Math.abs(t - (0.5 + i / 10)) <= 1 / 30 + 1e-9);
    if (i) assert.ok(t >= at[i - 1]);
  });
  assert.deepEqual(MG.typeTimes('hello world', { at: 0.5, cps: 10 }, 30), at);

  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  ctx.project.config.forbiddenNames = ['Poke'];
  const action = doc.elements.find((s: any) => s.id === 'action');
  const ask = action.elements.find((l: any) => l.id === 'ask');
  const lint = async () => {
    await run('put_composition', { name: 'teaser', composition: doc });
    return (await run('lint', { composition: 'teaser', render: false })).issues as any[];
  };
  const has = (issues: any[], rule: string, layer?: string) => issues.some((x) => x.rule === rule && (!layer || x.element === layer));
  try {
    // someone else's name, even run into Chinese
    ask.props.text = '认识Poke，你的小队';
    assert.ok(has(await lint(), 'copy/product-name', 'ask'));
    ask.props.text = '认识 Tobs，你的小队';
    // a 30-character sweep keyed over 0.3 s reads as a paste; cadenced typing at a person's pace does not
    ask.props.split = undefined;
    ask.motion = [];
    ask.anim = [{ prop: 'typed', from: 0, to: 1, at: 0.4, ease: { linear: 0.3 } }];
    assert.ok(has(await lint(), 'text/typing-speed', 'ask'));
    delete ask.anim;
    ask.typing = { at: '12f', cps: 40 };
    assert.ok(has(await lint(), 'text/typing-speed', 'ask'));
    ask.typing.cps = 14;
    let r = await lint();
    assert.ok(!has(r, 'text/typing-speed') && !has(r, 'motion/unsettled', 'ask'));
    // still typing when the scene ends
    ask.typing.at = 2.2;
    assert.ok(has(await lint(), 'motion/unsettled', 'ask'));
    delete ask.typing;
    // the zoom out of the scene starts while its headline is still landing
    ask.props.split = 'char';
    ask.motion = [{ use: 'chars-rise', at: 1.9 }];
    assert.ok(has(await lint(), 'continuity/early-transition', 'ask'));
    ask.motion = [{ use: 'chars-rise', at: 0.2 }];
    // a raw near miss of a surface, and a text colour as a ground
    action.background = '#fdf8fd';
    r = await lint();
    assert.ok(r.some((x) => x.rule === 'token/surface' && /near miss/.test(x.message)));
    action.background = '{md.sys.color.on-surface}';
    assert.ok(has(await lint(), 'token/surface'));
    action.background = '{md.sys.color.surface-container}';
    assert.ok(!has(await lint(), 'token/surface'));
    // a pointer must click something in its scene that presses
    action.elements.push({ id: 'pointer', type: 'rect', props: { x: 972, y: 632, w: 24, h: 24, fill: '{md.sys.color.on-surface}' }, clicks: 'ask' });
    assert.ok((await lint()).some((x) => x.rule === 'interaction/cursor-target' && /never presses/.test(x.message)));
    action.elements.at(-1).clicks = 'cta';
    assert.ok(!has(await lint(), 'interaction/cursor-target'));
    // a hand-pressed control (squish) counts as a press too
    action.elements.at(-1).clicks = 'ask';
    ask.motion = [
      { use: 'chars-rise', at: 0.2 },
      { use: 'squish', at: 1.4 },
    ];
    assert.ok(!has(await lint(), 'interaction/cursor-target'));
  } finally {
    delete ctx.project.config.forbiddenNames;
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('a blur too faint to see is flagged for review', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const ask = doc.elements.find((s: any) => s.id === 'action').elements.find((l: any) => l.id === 'ask');
  ask.anim = [{ prop: 'blur', from: 2, to: 0, at: 0.6, ease: '{md.sys.motion.spring.standard.effects.default}' }];
  try {
    await run('put_composition', { name: 'teaser', composition: doc });
    let r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(r.issues.some((x: any) => x.rule === 'motion/weak-blur' && x.element === 'ask'));
    ask.anim[0].from = 12;
    await run('put_composition', { name: 'teaser', composition: doc });
    r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(!r.issues.some((x: any) => x.rule === 'motion/weak-blur'));
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('a press that morphs the shape back and forth is flagged (L-5)', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const card = doc.elements.find((s: any) => s.id === 'team').elements.find((l: any) => l.id === 'card1');
  const ease = '{md.sys.motion.spring.standard.spatial.fast}';
  card.anim = [
    { prop: 'radius', from: 28, to: 12, at: 0.6, ease },
    { prop: 'radius', to: 28, at: 0.9, ease },
  ];
  try {
    await run('put_composition', { name: 'teaser', composition: doc });
    let r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(r.issues.some((x: any) => x.rule === 'motion/shape-morph' && x.element === 'card1'));
    card.anim[1].at = 2;
    await run('put_composition', { name: 'teaser', composition: doc });
    r = await run('lint', { composition: 'teaser', render: false });
    assert.ok(!r.issues.some((x: any) => x.rule === 'motion/shape-morph'));
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('taste from feedback: good and bad notes become a proposed rule, accepted into TASTE.md, linted and kept honest', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const tasteFile = path.join(ctx.project.dir, 'TASTE.md');
  const tasteKeep = fs.readFileSync(tasteFile, 'utf8');
  try {
    // the person keeps the calm letter-by-letter headlines and rejects the bouncy cards and button
    for (const [layer, t, verdict, text] of [
      ['card1', 3.2, 'bad', 'card bounces too much'],
      ['cta', 6, 'bad', 'button pops like a toy'],
      ['headline', 0.8, 'good', 'calm, letter by letter'],
      ['ask', 5.8, 'good', 'nice'],
      ['logo', 8.6, 'good', 'clean'],
    ] as const)
      await run('add_note', { composition: 'teaser', t, layer, text, verdict });
    const measured = await run('features', { composition: 'teaser', element: 'cta' });
    assert.equal(measured[0].features['enter.preset'], 'pop');
    const cases = await run('cases', {});
    assert.equal(cases.filter((x: any) => x.verdict === 'bad').length, 2);

    const { proposals } = await run('distill', {});
    assert.ok(proposals.length > 0);
    // every proposal separates the cases it came from
    const MG = await import('../core/taste-rules.ts');
    for (const p of proposals) assert.deepEqual(MG.regressions(p.rule), []);
    const pick = proposals.find((p: any) => p.rule.feature === 'enter.overshoot') || proposals[0];
    await run('accept_rule', { rule: { ...pick.rule, id: 'calm-entrances' } });
    const taste = await run('taste', {});
    assert.ok(taste.rules.some((r: any) => r.id === 'calm-entrances'));
    assert.match(fs.readFileSync(tasteFile, 'utf8'), /# Tobs/); // the prose is kept

    // the rule now fires on the rejected layers in the composition, not on the kept ones
    const r = await run('lint', { composition: 'teaser', render: false });
    const hits = r.issues.filter((x: any) => x.rule === 'taste/calm-entrances').map((x: any) => x.element);
    assert.ok(hits.includes('cta') && !hits.includes('headline'));

    // a rule that contradicts its cases is refused; one edited by hand past them is a regression
    const loose = {
      ...pick.rule,
      id: 'too-loose',
      ...(pick.rule.max !== undefined ? { max: 1e9 } : pick.rule.min !== undefined ? { min: -1e9 } : { not: ['nothing'] }),
    };
    await assert.rejects(run('accept_rule', { rule: loose }), /contradicts its own cases/);
    assert.ok(MG.regressions(loose).some((m) => /no longer breaks it/.test(m)));
    // a rule can be scoped by another feature: learned on headlines, it leaves small labels alone
    const scoped = {
      id: 'x',
      feature: 'text.split',
      not: ['none'],
      where: { type: 'text' as const, feature: 'text.size', min: 48 },
      severity: 'warn' as const,
    };
    assert.equal(MG.inScope(scoped, { 'text.size': 120 }), true);
    assert.equal(MG.inScope(scoped, { 'text.size': 28 }), false);
  } finally {
    fs.writeFileSync(tasteFile, tasteKeep);
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('compare: frame curves give lag, arrival and softness in plain words', () => {
  const ramp = (start: number, frames: number, sharpFrom: number): FrameStats[] =>
    Array.from({ length: 30 }, (_, f) => {
      const u = Math.min(1, Math.max(0, (f - start) / frames));
      return { ink: 0.1 * u, cx: 0.5, cy: 0.5, edge: 0.1 * u * (f >= sharpFrom ? 20 : 4) };
    });
  assert.deepEqual(arrival(ramp(5, 4, 0).map((s) => s.ink)), { start: 6, land: 9 });
  // the reference blurs in from frame 5 over 4 frames; the candidate does the same 3 frames later and sharp
  const ref = ramp(5, 4, 9);
  const r = compareSeries(ref, ramp(8, 4, 0), 30);
  assert.equal(r.lag, 3);
  assert.ok(r.findings.some((f) => /3 frames \(100 ms\) late/.test(f)));
  assert.ok(r.findings.some((f) => /arrives sharp where the reference arrives blurred/.test(f)));
  // slow: the candidate takes 12 frames
  assert.ok(compareSeries(ref, ramp(5, 12, 9), 30).findings.some((f) => /too slow/.test(f)));
  assert.deepEqual(compareSeries(ref, ref, 30).findings, []);
});

test('a project adds Studio panels as plugins, and a refining note names what it refines', async () => {
  const ps = await run('list_plugins', {});
  assert.deepEqual(ps, [{ id: 'marks', title: '参考', icon: 'video', place: 'side', order: 30, url: '/plugins/marks/index.html' }]);
  const n = await run('add_note', { composition: 'teaser', t: 5, to: 10, text: '8 秒那里有个东西太快了' });
  const precise = await run('add_note', { composition: 'teaser', t: 7.8, to: 8.4, layer: 'cta', text: 'ctaButton 按下太快', author: 'agent', refines: n.id });
  assert.equal(precise.refines, n.id);
});

test('fast-forwarding footage (its in keyed linearly) is not linear motion', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const s = doc.elements[0];
  s.elements.unshift({
    id: 'clip',
    type: 'video',
    props: { src: '/media/clip.mp4', in: 0, x: 960, y: 540, w: 1920, h: 1080 },
    anim: [{ prop: 'in', to: 14, at: 0.5, ease: 'linear', dur: 2 }],
    bleed: true,
  });
  await run('put_composition', { name: 'teaser', composition: doc });
  try {
    const issues = (await run('lint', { composition: 'teaser', render: false })).issues;
    assert.ok(!issues.some((x: any) => x.rule === 'motion/linear' && String(x.element ?? x.where ?? x.message).includes('clip')));
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('a composition held on footage is not a dead hold: the clip keeps playing', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  const s = doc.elements[0];
  s.end = s.start + 9; // long enough that the still elements leave a dead hold
  doc.elements = [s];
  doc.meta.duration = s.end;
  await run('put_composition', { name: 'teaser', composition: doc });
  try {
    const dead = async () => (await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'motion/dead-hold');
    assert.ok(await dead());
    s.elements.unshift({ id: 'clip', type: 'video', props: { src: '/media/clip.mp4', x: 960, y: 540, w: 1920, h: 1080 }, bleed: true });
    await run('put_composition', { name: 'teaser', composition: doc });
    assert.ok(!(await dead()));
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('marks in the library count as taste cases next to review notes', async () => {
  const e = await run('mark_example', {
    verdict: 'bad',
    scope: 'layer',
    composition: 'teaser',
    layer: 'headline',
    note: 'bounces too much',
    still: false,
  });
  try {
    // a mark is the same feedback record as a review note, so its case carries the record's own id
    const c = (await run('cases', {})).find((x: any) => x.id === 'teaser#' + e.id);
    assert.ok(c, 'the mark is a case');
    assert.equal(c.verdict, 'bad');
    assert.ok(c.layerType);
    assert.match(c.text, /bounces/);
  } finally {
    await run('remove_example', { id: e.id }).catch(() => {});
  }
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
      { src: '/media/bgm.mp3', at: 0.5, dur: c.frames / c.meta.fps - 0.5, fadeOut: 1 },
      { src: '/media/bgm.mp3', at: 0, dur: 2 },
    ]);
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
  // declared params: what the Studio's knobs are made from, and their defaults set as param: props
  await registry.run(
    'add_code',
    {
      composition: 'teaser',
      id: 'dial',
      html: '<canvas></canvas>',
      params: {
        speed: { type: 'number', label: 'Speed', min: 0, max: 4, step: 0.1, unit: 'x', default: 1.5 },
        mood: { type: 'choice', options: ['calm', 'wild'], default: 'calm' },
      },
    },
    c,
  );
  const c3 = c.project.compiled({ composition: 'teaser' });
  const d = MG.layerOf(c3, 'dial')!;
  assert.equal(MG.layerProps(d, 0, c3)['param:speed'], 1.5);
  assert.equal(MG.layerProps(d, 0, c3)['param:mood'], 'calm');
  assert.equal((MG.layerProps(d, 0, c3).params as Record<string, { label?: string }>).speed!.label, 'Speed');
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
  await assert.rejects(run('edit_elements', { composition: 'teaser', elements: [{ element: 'team', props: { opacity: 0.5 } }] }), /a group has no props/);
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
