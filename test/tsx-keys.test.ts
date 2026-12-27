// The keyframes of a composition in TSX on the play bar's keyframe row (studio/features/tsx-keys.ts, docs/decisions/
// nodes.md TB8): the file's node values with keyframes are the row's values, and what the row does to one is written
// back as its source or refused with why. A monkey asks the row's changes at random of random keyframe lists: a
// refusal changes nothing, a change keeps every keyframe on its own frame, a value with keyframes keeps at least one
// (N6), a move or an ease changes no value, and a keyframe added where the value already is (split) changes no moment
// of the motion. Seeded: SEED=7 replays one; SEEDS=500 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { keyEdit, keyCounts, editParamKeys, paramsWithin, propertyControl, tsxParams, type KeyAsk } from '../studio/features/tsx-keys.ts';
import { sampler as nowSampler } from '../studio/features/param-now.ts';
import { sourceOf, valueOf, type Stop } from '../core/tsx-values.ts';

const FILE = `export default (
  <Composition id="keys" width={640} height={360} fps={30} duration={4}>
    <Layer id="card">
      <Rect id="bar" w={[{ at: 0, value: 40 }, { at: 1, value: 200, ease: 'out' }]} h={80} fill="#2a3a6a" />
      <Ellipse id="dot" w={[{ at: 0.5, value: 20 }]} h={20} fill={[{ at: 0, value: '#ffffff' }, { at: 2, value: '#f5a524' }]} />
      <Draw id="draw" in={[ref('bar'), ref('dot')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
`;

test("one layer's values bring only its own keyframes", () => {
  const two = FILE.replace('  </Composition>', `    <Layer id="title" opacity={[{ at: 0.25, value: 0 }, { at: 3, value: 1 }]} />\n  </Composition>`);
  const all = tsxParams('compositions/keys.tsx', parseTsx(two), true);
  const card = paramsWithin(all, new Set(['card', 'bar', 'dot', 'draw', 'out']));
  const title = paramsWithin(all, new Set(['title']));
  assert.ok(card.keys.length > 0 && title.keys.length > 0);
  assert.equal(card.keys.length + title.keys.length, all.keys.length);
  assert.ok(title.params.every((x) => !x.node || !('layer' in x.node)));
  assert.equal(paramsWithin(all, new Set(['none'])).keys.length, 0);
});

test("the file's node values with keyframes are the row's values, by node/attr", () => {
  const p = tsxParams('compositions/keys.tsx', parseTsx(FILE));
  assert.equal(p.tsx, 'compositions/keys.tsx');
  assert.equal(p.fps, 30);
  assert.equal(p.end, 4);
  assert.deepEqual(
    p.params.map((x) => [x.name, x.type, x.stops!.length]),
    [
      ['card/bar/w', 'number', 2],
      ['card/dot/w', 'number', 1],
      ['card/dot/fill', 'color', 2],
    ],
  );
  assert.deepEqual(p.params[0]!.node, {
    layer: 'card',
    node: 'bar',
    attr: 'w',
  });
  assert.deepEqual(p.params[0]!.stops![1], { t: 1, v: 200, ease: 'out' });
  // the moments any of them has a keyframe at
  assert.deepEqual(
    p.keys.map((k) => k.t),
    [0, 0.5, 1, 2],
  );
});

test("every fixture's keyed node values are read", () => {
  const dir = path.resolve(import.meta.dirname, '../engine/fixture/source');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
    const p = tsxParams(f, parseTsx(fs.readFileSync(path.join(dir, f), 'utf8')));
    for (const x of p.params) assert.ok(x.stops!.length > 0 && x.node, `${f} ${x.name}`);
  }
});

const keys = (src: string) => {
  const v = valueOf(src, 30);
  assert.equal(v.kind, 'keys', src);
  return (v as { stops: Stop[] }).stops;
};
const W = "{[{ at: 0, value: 40 }, { at: 1, value: 200, ease: 'out' }]}";

test('a keyframe set, made, moved, eased and taken away', () => {
  const ok = (r: ReturnType<typeof keyEdit>) => {
    assert.ok('src' in r, JSON.stringify(r));
    return r.src;
  };
  assert.deepEqual(keys(ok(keyEdit(W, { t: 1, value: 120 }, 30)))[1], {
    at: 1,
    value: 120,
    ease: 'out',
  });
  assert.deepEqual(
    keys(ok(keyEdit(W, { t: 0.5, value: 90 }, 30))).map((s) => s.at),
    [0, 0.5, 1],
  );
  assert.deepEqual(keys(ok(keyEdit(W, { t: 1, to: 2 }, 30)))[1], {
    at: 2,
    value: 200,
    ease: 'out',
  });
  assert.deepEqual(keys(ok(keyEdit(W, { t: 1, ease: [0.2, 0, 0, 1] }, 30)))[1]!.ease, [0.2, 0, 0, 1]);
  assert.deepEqual(
    keys(ok(keyEdit(W, { ts: [0, 1], ease: 'linear' }, 30))).map((s) => s.ease),
    ['linear', 'linear'],
  );
  assert.equal(keys(ok(keyEdit(W, { t: 0, remove: true }, 30))).length, 1);
  // the last keyframe going leaves the value resting at it
  assert.equal(ok(keyEdit('{[{ at: 0.5, value: 20 }]}', { t: 0.5, remove: true }, 30)), '{20}');
  assert.equal(ok(keyEdit("{[{ at: 0, value: '#ffffff' }]}", { t: 0, remove: true }, 30)), '"#ffffff"');
  // on a whole frame: 0.51 s at 30 fps is frame 15
  assert.equal(keys(ok(keyEdit(W, { t: 0.51, value: 1 }, 30)))[1]!.at, 0.5);
});

test('what the list cannot take is refused with why', () => {
  assert.deepEqual(keyEdit('{120}', { t: 0, value: 1 }, 30), {
    refused: 'not_keyed',
  });
  assert.deepEqual(keyEdit(W, { t: 0.5, remove: true }, 30), {
    refused: 'no_key',
  });
  assert.deepEqual(keyEdit(W, { t: 0, to: 1 }, 30), { refused: 'taken' });
  assert.deepEqual(keyEdit(W.replace("'out'", "'outBack'"), { t: 0.5, split: true }, 30), {
    refused: 'eased_split',
  });
  assert.deepEqual(keyEdit(W, { t: 0, value: 'red' }, 30), {
    refused: 'bad_value',
  });
  assert.deepEqual(keyEdit(W, { t: 0, ease: { bounce: 1 } }, 30), {
    refused: 'bad_ease',
  });
  assert.deepEqual(keyEdit(W, { fit: { from: 0, to: 1, count: 2 } }, 30), {
    refused: 'no_fit',
  });
});

const SEEDS = Number(process.env.SEEDS ?? 60);
const ONLY = process.env.SEED === undefined ? undefined : Number(process.env.SEED);

const EASES = ['out', 'in', 'linear', 'hold', 'outBack', 'inOut', [0.2, 0, 0, 1], [0.3, -0.4, 0.6, 1.5]] as Stop['ease'][];
/** The value a keyframe list draws at a moment, a hold kept until the next keyframe. */
const drawn = (stops: Stop[]) => {
  const list = stops.map((s, i) => ({ t: s.at, v: s.value, ...(i ? { ease: s.ease ?? 'linear' } : {}) }));
  return nowSampler(list, {}, 'light') as (t: number) => number;
};

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}

test('monkey: refusals change nothing, keyframes stay one per frame, at least one, and split keeps the motion', () => {
  const fps = 30;
  let splits = 0,
    fits = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    if (ONLY !== undefined && seed !== ONLY) continue;
    const r = rng(seed);
    const frameT = () => Math.floor(r() * 90) / fps;
    let stops: Stop[] = [{ at: frameT(), value: Math.round(r() * 100) }];
    for (let step = 0; step < 80; step++) {
      const src = sourceOf({ kind: 'keys', stops, numeric: true });
      const pick = stops[Math.floor(r() * stops.length)]!.at;
      const asks: KeyAsk[] = [
        { t: frameT(), value: Math.round(r() * 100) },
        { t: pick, value: Math.round(r() * 100) },
        { t: pick, to: frameT() },
        { t: pick, ease: EASES[Math.floor(r() * EASES.length)] },
        { t: r() < 0.7 ? pick : frameT(), remove: true },
        { t: frameT(), split: true },
        { fit: { count: 2 + Math.floor(r() * 3) } },
        { ts: [pick], ease: 'linear' },
        { t: pick, ease: 7 },
      ];
      const ask = asks[Math.floor(r() * asks.length)]!;
      const out = keyEdit(src, ask, fps);
      const at = `seed ${seed} step ${step} ${JSON.stringify(ask)} on ${src}`;
      if ('refused' in out) continue; // nothing written: stops stay as they were
      const v = valueOf(out.src, 30);
      if (v.kind === 'number') {
        assert.ok(ask.remove && stops.length === 1, at);
        stops = [{ at: frameT(), value: v.n }];
        continue;
      }
      assert.equal(v.kind, 'keys', at);
      const next = (v as { stops: Stop[] }).stops;
      assert.ok(next.length >= 1, at);
      const frames = next.map((s) => Math.round(s.at * fps));
      assert.equal(new Set(frames).size, frames.length, `two keyframes on one frame: ${at}`);
      assert.deepEqual(
        frames,
        [...frames].sort((a, b) => a - b),
        at,
      );
      if (ask.to !== undefined || ask.ease !== undefined) assert.deepEqual(next.map((s) => s.value).sort(), stops.map((s) => s.value).sort(), at);
      if (ask.split) {
        const [was, is] = [drawn(stops), drawn(next)];
        for (let f = 0; f <= 90; f++) assert.ok(Math.abs(is(f / fps) - was(f / fps)) < 2e-3, `split moved frame ${f}: ${was(f / fps)} → ${is(f / fps)}: ${at}`);
        splits++;
      }
      if (ask.fit) {
        assert.ok(next.length <= stops.length && next.every((s) => stops.some((o) => o.at === s.at && o.value === s.value)), at);
        fits++;
      }
      stops = next;
    }
  }
  if (ONLY === undefined) assert.ok(splits > SEEDS && fits > SEEDS / 4, `${splits} splits, ${fits} fits`);
});

test('layer transforms and numeric node values share one keyframe row', () => {
  const tree = parseTsx(FILE.replace('<Layer id="card">', '<Layer id="card" scale={[{ at: 0.5, value: 1.25 }]}>'));
  const p = tsxParams('compositions/keys.tsx', tree);
  const scale = p.params.filter((x) => x.name === 'card/scale');
  assert.equal(scale.length, 1);
  assert.deepEqual(scale[0]!.node, { element: 'card', node: 'card', attr: 'scale', offset: 0 });
  assert.deepEqual(scale[0]!.stops, [{ t: 0.5, v: 1.25 }]);
  assert.ok(p.params.some((x) => x.name === 'card/bar/w'));
});

test("a value's label names its attribute as the Studio's words do, by its node's tag", () => {
  const tree = parseTsx(FILE.replace('<Layer id="card">', '<Layer id="card" scale={[{ at: 0.5, value: 1.25 }]}>'));
  const p = tsxParams('compositions/keys.tsx', tree, true, (tag, attr) => `${tag}:${attr}`);
  assert.equal(p.params.find((x) => x.name === 'card/scale')?.label, 'card · Layer:scale');
  assert.equal(p.params.find((x) => x.name === 'card/bar/w')?.label, 'card · bar · Rect:w');
  // unnamed, an attribute reads as written
  assert.equal(tsxParams('compositions/keys.tsx', tree, true).params.find((x) => x.name === 'card/bar/w')?.label, 'card · bar · w');
});

test('focus addresses the layer clock and keeps identically named nodes apart', () => {
  const tree = parseTsx(
    FILE.replace('<Layer id="card">', '<Layer id="card" start={1}>').replace(
      '</Composition>',
      '<Layer id="second"><Rect id="bar" w={[{at: 0, value: 1}]} /></Layer></Composition>',
    ),
  );
  const row = tsxParams('a', tree, true);
  const first = row.params.find((x) => x.name === 'card/bar/w')!;
  assert.equal(first.stops![0]!.t, 1);
  assert.equal(row.params.find((x) => x.name === 'second/bar/w')!.stops![0]!.t, 0);
  assert.equal(row.params.find((x) => x.name === 'card/scale')!.value, 1);
  assert.deepEqual(
    [...keyCounts(row)],
    [
      ['card', 5],
      ['card/bar', 2],
      ['card/dot', 3],
      ['second', 1],
      ['second/bar', 1],
    ],
  );
});

import { sampler } from '../studio/features/param-now.ts';

test('typed holds keep the preceding value through the last frame, including a backwards seek', () => {
  for (const [a, b] of [
    [true, false],
    ['left', 'center'],
    ["don't, go: now", 'line\n"two"'],
    ['#ff0000', '#0000ff'],
  ] as const) {
    const stops = [
      { at: 0, value: a },
      { at: 1, value: b, ease: 'hold' },
    ];
    const v = valueOf(sourceOf({ kind: 'keys', numeric: false, stops }), 30);
    assert.ok(v.kind === 'keys');
    assert.deepEqual(v.stops, stops);
    const read = sampler(
      stops.map((s) => ({ t: s.at, v: s.value, ease: s.ease })),
      {},
      'light',
    );
    assert.deepEqual([1, 0, 0.5, 29 / 30, 1].map(read), [b, a, a, a, b]);
  }
});

test('the Studio samples plain TSX keys linearly without a document spring', () => {
  const tree = parseTsx(FILE.replace("ease: 'out'", "ease: 'linear'"));
  const row = tsxParams('keys.tsx', tree);
  const sample = (prop: string, t: number) => sampler(row.params.find((p) => p.name === prop)!.stops!, {}, 'light')(t);
  assert.equal(sample('card/bar/w', 0.5), 120);
  assert.equal(sample('card/dot/fill', 1), '#fad292');
});

test('TSX fields keep numeric entry alongside declared and inferred sliders', () => {
  const override = { min: 0.2, max: 0.9, step: 0.05 };
  const tree = parseTsx(
    'export const meta = ' + JSON.stringify({ controls: [{ type: 'slider', element: 'card/bar', attr: 'opacity', ...override }] }) + ';\n' + FILE,
  );
  const custom = propertyControl(tree, 'card/bar', 'Rect', 'opacity', valueOf('{0.4}', 30));
  assert.deepEqual(custom.slider, override);
  assert.deepEqual(custom.declared, override);
  const editor = (attr: string, source: string, tag = 'Layer') => propertyControl(tree, 'card', tag, attr, valueOf(source, 30));
  const opacity = editor('opacity', '{[{ at: 0, value: 0 }, { at: 1, value: 1 }]}');
  assert.deepEqual(opacity.slider, { min: 0, max: 1, step: 0.01 });
  assert.equal(opacity.field, 'wide');
  assert.equal(editor('rotate', '{720}').declared, null);
  assert.equal(editor('rotate', '{720}').slider?.max, 360);
  assert.equal(editor('volume', '{1}', 'Audio').slider?.max, 2);
  assert.equal(editor('volume', '{1}', 'Null').slider, null);
  assert.equal(editor('scale', '{1}').slider?.max, 4);
  assert.equal(editor('opacity', '{(t) => t}').slider, null);
  assert.equal(editor('x', '{20}').field, 'number');
  assert.equal(editor('fill', '"#222222"').field, 'color');
  assert.equal(editor('muted', '{true}').field, 'boolean');
});

test('unwritten layer values can take a first key, while fixed values and expressions stay out', () => {
  const tree = parseTsx(`export default (
    <Composition id="film" width={720} height={480} fps={30} duration={4}>
      <Text id="title" text="Hi" weight={500} rotate={t => t * 90} />
      <Layer id="card"><Rect id="plate" w={20} h={30} /><Draw id="draw" in={[ref("plate")]} /><Output id="out" in={ref("draw")} /></Layer>
      <Video id="movie" src="movie.mp4" fadeIn={0.2} pitch="shift" />
      <Image id="photo" src="photo.jpg" />
      <Audio id="song" src="song.wav" />
      <Group id="group" />
      <Grade id="grade" />
      <Adjustment id="adjust" />
      <Camera id="cam" lens="50mm" shutter={90} />
      <Null id="rig" />
    </Composition>
  );`);
  const all = tsxParams('film', tree, true);
  const byName = new Map(all.params.map((p) => [p.name, p]));
  for (const [name, value] of Object.entries({
    'title/opacity': 1,
    'title/scale': 1,
    'title/scaleX': 1,
    'title/size': 48,
    'title/z': 0,
    'card/opacity': 1,
    'card/plate/opacity': 1,
    'movie/opacity': 1,
    'movie/volume': 1,
    'photo/opacity': 1,
    'song/volume': 1,
    'song/speed': 1,
    'group/opacity': 1,
    'grade/opacity': 1,
    'adjust/opacity': 1,
    'cam/zoom': 1,
    'cam/lens': 1000,
    'cam/focusDistance': 1000,
    'rig/rotateY': 0,
  })) {
    const p = byName.get(name);
    assert.ok(p?.keyable, name);
    assert.equal(p.value, value, name);
    assert.deepEqual(p.stops, []);
  }
  for (const name of ['title/weight', 'title/rotate', 'movie/fadeIn', 'movie/pitch', 'song/opacity', 'cam/shutter', 'rig/opacity', 'card/draw/opacity'])
    assert.ok(!byName.get(name)?.keyable, name);
  assert.deepEqual(tsxParams('film', tree).params, []);
});

test('an effect default starts its curve on the sound clock and fixed choices have no toggle', async () => {
  const { soundEffectKinds } = await import('../ops/tsx-compile.ts');
  const tree = parseTsx(`export default (
    <Composition id="film" width={640} height={360} fps={30} duration={4}>
      <Audio id="voice" src="a.wav" start={1}><Eq id="eq" /></Audio>
    </Composition>
  );`);
  const out = tsxParams('film', tree, true, undefined, await soundEffectKinds());
  const eq = out.params.find((p) => p.name === 'voice/eq/frequency');
  assert.ok(eq?.keyable);
  assert.equal(eq.value, 1000);
  assert.equal(out.params.find((p) => p.name === 'voice/eq/shape')?.keyable, false);
  const add = editParamKeys(eq, undefined, { t: 1.5, value: eq.value }, out.fps);
  assert.ok('src' in add);
  assert.deepEqual(keys(add.src), [{ at: 0.5, value: 1000 }]);
  assert.deepEqual(editParamKeys(eq, add.src, { t: 1.5, remove: true }, out.fps), { src: '{1000}' });
});
