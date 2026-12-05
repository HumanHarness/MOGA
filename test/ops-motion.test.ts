// Taste and motion operation tests: TASTE.md, motion presets and the rules that audit motion, springs, curves,
// stagger, compare, taste from feedback. No browser, no ffmpeg. Split from ops.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { arrival, compareSeries, type FrameStats } from '../ops/compare.ts';

const ctx = createContext(tmpProject());
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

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

test('a project adds Studio panels as plugins; the example ships none', async () => {
  assert.deepEqual(await run('list_plugins', {}), []);
  const dir = path.join(ctx.project.dir, 'plugins', 'shots');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ title: '镜头', icon: 'video', order: 30 }));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  // a folder without plugin.json is not a plugin
  fs.mkdirSync(path.join(ctx.project.dir, 'plugins', 'notes'));
  try {
    assert.deepEqual(await run('list_plugins', {}), [
      { id: 'shots', title: '镜头', icon: 'video', place: 'side', order: 30, url: '/plugins/shots/index.html' },
    ]);
  } finally {
    fs.rmSync(path.join(ctx.project.dir, 'plugins'), { recursive: true, force: true });
  }
});

test('a refining note names what it refines', async () => {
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

test('a hand-keyed "+N" / "-N" is relative to where the layer rests, as in a preset', async () => {
  const { compile, layerProps } = await import('../core/core.ts');
  const c = compile(
    {
      version: 2,
      meta: { width: 400, height: 400, fps: 10, duration: 2, theme: 'light' },
      elements: [
        {
          id: 'dot',
          type: 'component',
          props: { tag: 'm3e-shape', x: 200, y: 120, w: 40, h: 40, attrs: { rotation: 30 } },
          anim: [
            { prop: 'x', from: '-150', to: '+0', at: 0, dur: 1, ease: 'linear' },
            { prop: 'y', to: '+40', at: 1, dur: 1, ease: 'linear' },
            { prop: 'attr:rotation', to: '+90', at: 0, dur: 1, ease: 'linear' },
            { prop: 'opacity', from: 0, to: 1, at: 0, dur: 1, ease: 'linear' },
          ],
        },
      ],
    },
    ctx.project.tokens(),
  );
  const dot = c.groups[0]!.layers[0]!;
  assert.deepEqual(
    dot.anim.map((s) => [s.prop, s.from, s.to]),
    [
      ['x', 50, 200],
      ['y', undefined, 160],
      ['attr:rotation', undefined, 120],
      ['opacity', 0, 1],
    ],
  );
  assert.equal(layerProps(dot, 0, c).x, 50);
  assert.equal(layerProps(dot, 2, c).y, 160);
});

test("an attr:<prop> keyed with no resting value rests at the component's attrs, else its schema default, before its first keyframe", async () => {
  const { compile, layerProps } = await import('../core/core.ts');
  const shape = (id: string, attrs: Record<string, number>) => ({
    id,
    type: 'component' as const,
    props: { tag: 'm3e-shape', x: 100, y: 100, w: 40, h: 40, attrs },
    anim: [{ prop: 'attr:rotation', to: -80, at: 2, dur: 1, ease: 'linear' }],
  });
  const c = compile(
    {
      version: 2,
      meta: { width: 400, height: 400, fps: 10, duration: 4, theme: 'light' },
      elements: [shape('bare', {}), shape('turned', { rotation: 30 })],
      components: { 'm3e-shape': { code: '', v: '1', props: { rotation: { type: 'number', default: 0 } } } },
    },
    ctx.project.tokens(),
  );
  const [bare, turned] = c.groups[0]!.layers;
  assert.equal(layerProps(bare!, 1, c)['attr:rotation'], 0);
  assert.equal(layerProps(bare!, 2.5, c)['attr:rotation'], -40);
  assert.equal(layerProps(turned!, 1, c)['attr:rotation'], 30);
  assert.equal(layerProps(turned!, 2.5, c)['attr:rotation'], -25);
});
