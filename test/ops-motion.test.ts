// Taste and motion operation tests: TASTE.md, motion presets and the rules that audit motion, springs, curves,
// stagger, compare, taste from feedback. No browser, no ffmpeg. Split from ops.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject, jsonProject, tmpProject } from './helpers.ts';
import { arrival, compareSeries, type FrameStats } from '../ops/compare.ts';

const ctx = createContext(jsonProject());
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

test('label lists in components (m3e-list rows) are translated, keeping their icons', async () => {
  const s = (await registry.run('list_strings', { lang: 'en', composition: 'teaser-slash' }, createContext(tmpProject()))) as any[];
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

test('a refining note names what it refines', async () => {
  const film = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, film);
  const n = await run('add_note', { composition: 'teaser', t: 5, to: 10, text: '8 秒那里有个东西太快了' });
  const precise = await run('add_note', { composition: 'teaser', t: 7.8, to: 8.4, layer: 'cta', text: 'ctaButton 按下太快', author: 'agent', refines: n.id });
  assert.equal(precise.refines, n.id);
});

test('marks in the library count as taste cases next to review notes', async () => {
  const film = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, film);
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
