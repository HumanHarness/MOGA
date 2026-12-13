// A layer's graph saved as a preset and applied to another layer (core/presets.ts; docs/decisions/tsx-format.md,
// presets): `takes` read and refused, where a preset fits, what applying writes (ports bound, ids kept free, notes
// and sections brought along), what it refuses (and then changes nothing), whether a preset is sound; and a monkey:
// every preset that is sound applies to every layer it fits, and the layer holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { aboutOf, broken, graphOf, isPath, refsOf, takersOf } from '../core/node-edits.ts';
import { applyPreset, presetBroken, presetFits, presetFromLayer, takesOf } from '../core/presets.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { applyPresetTo, listPresets, readPreset, savePreset } from '../ops/tsx-presets.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const layers = parseTsx(fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8')).root[0]!.children.filter((c) => c.tag === 'Layer');
const layerOf = (id: string) => layers.find((l) => l.id === id)!;
const preset = (body: string) => parseTsx(`export default (\n${body}\n);`).root[0]!;

const GLOW = preset(`  <Layer id="soft-glow" takes={{in: 'Pixel'}}>
    <Note id="why" text="a warm glow over whatever the layer draws" about={ref("haze")} />
    <Blur id="haze" in={ref("in")} radius={4} />
    <Glow id="glow" in={ref("haze")} color="#f5a524" radius={8} />
    <Output id="out" in={ref("glow")} />
  </Layer>`);
const CUT = preset(`  <Layer id="cut" takes={{shape: 'Path'}}>
    <Ellipse id="ring" w={40} h={40} />
    <Subtract id="cut" fill="#222" in={[ref("shape"), ref("ring")]} />
    <Draw id="draw" in={[ref("cut")]} />
    <Output id="out" in={ref("draw")} />
  </Layer>`);
const SPARK = preset(`  <Layer id="spark" >
    <Section id="bits" title="sparks" of={[ref("star")]} />
    <Star id="star" fill="#f5a524" points={5} radius={20} inner={0.5} />
    <Draw id="draw" in={[ref("star")]} />
    <Output id="out" in={ref("draw")} />
  </Layer>`);

test('takes is read as ports with their types, and any other way is refused with why', () => {
  assert.deepEqual(takesOf(GLOW), { ports: { in: 'Pixel' } });
  assert.deepEqual(takesOf(SPARK), { ports: {} });
  for (const bad of ["{{in: 'Picture'}}", '{{in: Pixel}}', "{{a: 'Pixel', b: 'Pixel'}}", "{{a: 'Path', a: 'Path'}}", '{2}'])
    assert.ok('why' in takesOf({ ...GLOW, attrs: { ...GLOW.attrs, takes: bad } }), bad);
});

test('a preset fits a layer that has a node of each port type; a picture port fits any layer', () => {
  const badge = layerOf('badge');
  const fit = presetFits(CUT, badge);
  assert.ok(!('why' in fit) && fit.fits);
  assert.ok(!('why' in fit) && fit.ports.shape!.candidates.includes('bar'));
  const glow = presetFits(GLOW, badge);
  assert.ok(!('why' in glow) && glow.fits && glow.ports.in!.candidates.length === 1);
  const points = presetFits(
    preset(`  <Layer id="p" takes={{dots: 'Points'}}>\n    <Instances id="i" in={ref("dots")} of={ref("s")} />\n    <Star id="s" radius={4} />\n  </Layer>`),
    badge,
  );
  assert.ok(!('why' in points) && !points.fits, 'no particles in the badge');
});

test("a picture preset continues the layer: its effects after the layer's, the layer showing what it shows", () => {
  const title = layerOf('title');
  const a = applyPreset(title, GLOW);
  assert.ok(a.ok, a.ok ? '' : a.why);
  const ids = a.layer.children.map((c) => c.id);
  assert.deepEqual(ids.slice(-4), ['why', 'haze', 'glow', 'title-out'], 'its note beside what it is about');
  assert.equal(a.renamed, undefined, 'no id of its was taken');
  assert.equal(a.layer.children.find((c) => c.id === 'haze')!.attrs.in, '{ref("title-glow")}', 'it takes the picture the layer showed');
  assert.equal(a.layer.children.find((c) => c.tag === 'Output')!.attrs.in, '{ref("glow")}');
  const twice = applyPreset(a.layer, GLOW);
  assert.ok(twice.ok);
  assert.deepEqual(twice.renamed, { why: 'why-2', haze: 'haze-2', glow: 'glow-2' }, 'applied again: written free of the first');
  assert.equal(twice.layer.children.find((c) => c.id === 'haze-2')!.attrs.in, '{ref("glow")}');
  assert.deepEqual(aboutOf(a.layer.children.find((c) => c.id === 'why')!), ['haze'], 'its note comes along');
  assert.deepEqual(broken(a.layer), []);
});

test('a shape preset takes the node bound to its port, which leaves Draw; a self-drawn one stacks on top', () => {
  const badge = layerOf('badge');
  assert.ok(!applyPreset(badge, CUT).ok, 'an unbound port is refused');
  assert.ok(!applyPreset(badge, CUT, { shape: 'nope' }).ok);
  assert.ok(!applyPreset(badge, CUT, { shape: 'badge-draw' }).ok);
  const a = applyPreset(badge, CUT, { shape: 'bar' });
  assert.ok(a.ok, a.ok ? '' : a.why);
  const g = graphOf(a.layer);
  assert.ok(!g.drawn.includes('bar'), 'the bar is taken by the cut');
  assert.equal(a.layer.children.find((c) => c.id === 'cut')!.attrs.in, '{[ref("bar"), ref("ring-2")]}', "its ring written free of the badge's");
  assert.equal(g.drawn.at(-1), 'cut');
  const s = applyPreset(badge, SPARK);
  assert.ok(s.ok);
  assert.equal(graphOf(s.layer).drawn.at(-1), 'star');
  assert.deepEqual(aboutOf(s.layer.children.find((c) => c.id === 'bits')!), ['star']);
});

test('a preset is sound when it applies to a layer standing in for its ports', () => {
  for (const p of [GLOW, CUT, SPARK]) assert.deepEqual(presetBroken(p), [], p.id);
  assert.match(
    presetBroken(
      preset(
        `  <Layer id="x" takes={{shape: 'Path'}}>\n    <Rect id="r" w={1} h={1} />\n    <Draw id="d" in={[ref("r")]} />\n    <Output id="o" in={ref("d")} />\n  </Layer>`,
      ),
    )[0]!,
    /nothing takes port `shape`/,
  );
  assert.match(
    presetBroken(
      preset(
        `  <Layer id="x" takes={{r: 'Path'}}>\n    <Rect id="r" w={1} h={1} />\n    <Draw id="d" in={[ref("r")]} />\n    <Output id="o" in={ref("d")} />\n  </Layer>`,
      ),
    )[0]!,
    /both a port and an element/,
  );
  assert.match(
    presetBroken(
      preset(
        `  <Layer id="x" takes={{shape: 'Path'}}>\n    <Union id="u" in={[ref("shape"), ref("ghost")]} />\n    <Draw id="d" in={[ref("u")]} />\n    <Output id="o" in={ref("d")} />\n  </Layer>`,
      ),
    )[0]!,
    /preset-apply: .*node-missing/,
  );
  assert.match(presetBroken(parseTsx(`export default (\n  <Composition id="c" />\n);`).root[0]!)[0]!, /preset-root/);
});

test('monkey: every layer of the fixture takes every sound preset it fits, and holds; a refusal changes nothing', () => {
  for (const l of layers)
    for (const p of [GLOW, CUT, SPARK]) {
      const fit = presetFits(p, l);
      if ('why' in fit || !fit.fits) continue;
      const bind = Object.fromEntries(Object.entries(fit.ports).map(([k, v]) => [k, v.candidates.at(-1)!]));
      const before = JSON.stringify(l);
      const a = applyPreset(l, p, bind);
      assert.equal(JSON.stringify(l), before, 'the layer given is never changed');
      if (!a.ok) {
        assert.ok(a.why.length > 0);
        continue;
      }
      assert.deepEqual(
        broken(a.layer).filter((b) => !broken(l).includes(b)),
        [],
        `${p.id} on ${l.id}`,
      );
      const ids = a.layer.children.map((c: TsxEl) => c.id);
      assert.equal(new Set(ids).size, ids.length, 'ids stay unique');
    }
});

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

for (let seed = 1; seed <= Number(process.env.SEEDS ?? 30); seed++)
  test(`monkey ${seed}: a fixture layer made a preset (a shape it takes cut out as a port) is sound and applies where it fits`, () => {
    const r = rng(seed * 104729);
    const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    const src = pick(layers);
    const g = graphOf(src);
    // a Path some node takes and Draw does not list: the port it becomes
    const cut = g.nodes.filter((n) => isPath(n.tag) && takersOf(g, n.id).length && !g.drawn.includes(n.id));
    let p: TsxEl = { ...src, id: `preset-${seed}` };
    if (cut.length && r() < 0.8) {
      const n = pick(cut);
      p = { ...p, attrs: { ...p.attrs, takes: `{{${n.id}: 'Path'}}` }, children: p.children.filter((c) => c.id !== n.id) };
    }
    assert.deepEqual(presetBroken(p), [], `${p.id} from ${src.id}: ${p.attrs.takes ?? 'no takes'}`);
    for (const l of layers) {
      const fit = presetFits(p, l);
      assert.ok(!('why' in fit));
      if (!fit.fits) continue;
      const bind = Object.fromEntries(Object.entries(fit.ports).map(([k, v]) => [k, pick(v.candidates)]));
      const a = applyPreset(l, p, bind);
      if (!a.ok) {
        assert.ok(a.why.length > 0);
        continue;
      }
      assert.deepEqual(
        broken(a.layer).filter((b) => !broken(l).includes(b)),
        [],
        `${p.id} on ${l.id} with ${JSON.stringify(bind)}`,
      );
      const ids = a.layer.children.map((c) => c.id);
      assert.equal(new Set(ids).size, ids.length, 'ids stay unique');
      assert.equal(graphOf(a.layer).nodes.length, graphOf(l).nodes.length + graphOf(p).nodes.length, 'every node of the preset is written');
    }
  });

test('a layer saved as a preset: its graph, a node cut out made a port, or its effects alone taking the picture', () => {
  const whole = presetFromLayer(layerOf('badge'), 'badge-graph');
  assert.ok(whole.ok);
  assert.equal(whole.preset.attrs.takes, undefined);
  assert.equal(whole.preset.attrs.rotate, undefined, 'its placement stays with the layer');
  const cut = presetFromLayer(layerOf('badge'), 'hollow', { cut: ['ring'] });
  assert.ok(cut.ok, cut.ok ? '' : cut.why);
  assert.equal(cut.preset.attrs.takes, "{{ring: 'Path'}}");
  assert.ok(!cut.preset.children.some((c) => c.id === 'ring'));
  assert.ok(!presetFromLayer(layerOf('badge'), 'x', { cut: ['bar'] }).ok, 'a node the layer draws is no port');
  const fx = presetFromLayer(layerOf('title'), 'title-look', { effects: true });
  assert.ok(fx.ok, fx.ok ? '' : fx.why);
  assert.equal(fx.preset.attrs.takes, "{{in: 'Pixel'}}");
  assert.deepEqual(
    fx.preset.children.map((c) => c.id),
    ['title-shadow', 'title-glow', 'title-out'],
  );
  assert.deepEqual(refsOf(fx.preset.children[0]!.attrs.in), ['in']);
  // applied back where it came from: the badge takes its own hollow on another shape
  const a = applyPreset(layerOf('badge'), cut.preset, { ring: 'hole' });
  assert.ok(a.ok, a.ok ? '' : a.why);
  assert.ok(!presetFromLayer(layerOf('badge'), 'x', { effects: true }).ok, 'no effects: nothing to save');
});

test('presets on disk: saved from a layer, listed with their ports and where they fit, applied in one write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-presets-'));
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/layers.tsx'));
  const rel = 'compositions/layers.tsx';
  assert.deepEqual(listPresets(dir), []);
  const saved = savePreset(dir, rel, 'title', 'title-look', { effects: true });
  assert.equal(saved.path, 'presets/title-look.layer.tsx');
  assert.equal(readPreset(dir, saved.path).preset.attrs.takes, "{{in: 'Pixel'}}");
  assert.throws(() => savePreset(dir, rel, 'title', 'title-look', { effects: true }), /there already/);
  assert.throws(() => savePreset(dir, rel, 'title', '../x'), /not a preset's name/);
  savePreset(dir, rel, 'badge', 'hollow', { cut: ['ring'] });
  const listed = listPresets(dir, { path: rel, layer: 'dots' });
  assert.deepEqual(
    listed.map((p) => [p.path, p.ports, p.problems]),
    [
      ['presets/hollow.layer.tsx', { ring: 'Path' }, []],
      ['presets/title-look.layer.tsx', { in: 'Pixel' }, []],
    ],
  );
  const before = fs.readFileSync(path.join(dir, rel), 'utf8');
  assert.throws(() => applyPresetTo(dir, rel, 'badge', 'presets/hollow.layer.tsx'), /port `ring`/);
  assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), before, 'refused: the file as it was');
  const a = applyPresetTo(dir, rel, 'dots', 'presets/title-look.layer.tsx');
  assert.match(a.text, /<Shadow id="title-shadow-2"|<Shadow id="title-shadow"/);
  assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), a.text);
});
