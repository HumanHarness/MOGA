// The JSON → TSX converter (engine/convert.ts) and what the engine draws of its output, and which colours only the engine
// writes (ops/encode.ts colourRefusal): a project in JSON reaches the engine only once migrated to TSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { colourRefusal } from '../ops/encode.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { engineBinary } from '../ops/engine-render.ts';

/** The elements of a converted composition with this id, in the order written (attributes as their sources). */
/** A converted composition with the files its groups went into, one after another. */
const FILE = '\n// ---- a file\n';
const converted = (out: string, name: string) =>
  [`${name}.tsx`, ...(fs.existsSync(path.join(out, name)) ? fs.readdirSync(path.join(out, name)).map((f) => `${name}/${f}`) : [])]
    .map((f) => fs.readFileSync(path.join(out, f), 'utf8'))
    .join(FILE);
const elements = (tsx: string, id: string): TsxEl[] => {
  const out: TsxEl[] = [];
  const walk = (els: TsxEl[]) => {
    for (const e of els) {
      if (e.id === id) out.push(e);
      walk(e.children);
    }
  };
  for (const file of tsx.split(FILE)) walk(parseTsx(file).root);
  return out;
};
const element = (tsx: string, id: string): TsxEl => {
  const [e] = elements(tsx, id);
  assert.ok(e, `no element ${id} in\n${tsx}`);
  return e;
};

test('the colours only the engine writes need H.265 or ProRes, and an opaque frame', () => {
  assert.equal(colourRefusal(undefined, 'vp9', true), undefined);
  assert.equal(colourRefusal('p3', 'h264', false), undefined);
  assert.equal(colourRefusal('pq', 'h265', false), undefined);
  assert.equal(colourRefusal('hlg', 'prores', false), undefined);
  assert.match(colourRefusal('pq', 'h264', false)!, /h265 or prores/);
  assert.match(colourRefusal('p3', 'vp9', false)!, /not vp9/);
  assert.match(colourRefusal('pq', 'prores', true)!, /transparent/);
});

test("a scene's own background is drawn, and a transition between scenes is drawn by the engine", async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const scene = (id: string, start: number, extra: object) => ({
    id,
    type: 'composition',
    start,
    end: start + 1,
    background: '#123456',
    elements: [{ id: `${id}-t`, type: 'text', props: { text: 'hi', x: 50, y: 50, color: '#fff' } }],
    ...extra,
  });
  const film = (second: object) => ({
    version: 2,
    meta: { width: 100, height: 100, fps: 30, background: '#000000' },
    elements: [scene('a', 0, {}), scene('b', 1, second)],
  });
  const run = (doc: object) => {
    fs.writeFileSync(path.join(dir, 'compositions', 'f.json'), JSON.stringify(doc));
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-converted-'));
    const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return {
      tsx: converted(out, 'f'),
      missing: (JSON.parse(fs.readFileSync(path.join(out, 'convert.json'), 'utf8')) as { missing: { why: string }[] }).missing,
    };
  };
  const plain = run(film({}));
  assert.deepEqual(plain.missing, []);
  const ground = element(plain.tsx, 'a-ground');
  assert.deepEqual([ground.tag, ground.attrs.fill, ground.attrs.w, ground.attrs.h], ['Rect', '"#123456"', '{100}', '{100}']);
  const faded = run(film({ transition: { type: 'fade', dur: 0.5 } }));
  assert.deepEqual(faded.missing, []);
  // printed as live sync prints it (attributes by name, a long tag over lines), its shapes a layer (engine/explicit.ts)
  assert.match(faded.tsx, /<FBFrame\s+id="b-frame"[^>]*\sopacity=\{\[/);
  assert.match(faded.tsx, /<Layer id="b-world"[ >]/);
});

test('a value tuned in the Studio is converted in place of the element’s own, its motion gone', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tune-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const text = { id: 'hi', type: 'text', props: { text: 'hi', x: 50, y: 50, color: '#fff' }, anim: [{ prop: 'x', from: 0, to: 50, dur: 1 }] };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 100, height: 100, fps: 30 },
      elements: [{ id: 'a', type: 'composition', start: 0, end: 2, elements: [text] }],
    }),
  );
  const tsx = (...more: string[]) => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tuned-'));
    const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out, ...more], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return converted(out, 'f');
  };
  assert.notEqual(element(tsx(), 'hi').attrs.x, '{20}');
  assert.equal(element(tsx('--tune', JSON.stringify({ hi: { x: 20 } })), 'hi').attrs.x, '{20}');
});

test('a box with a shadow is drawn with the stage’s two soft boxes under it', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-shadow-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const card = { id: 'card', type: 'rect', props: { x: 50, y: 50, w: 60, h: 80, radius: 10, fill: '#fff', shadow: true } };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 100, height: 100, fps: 30 },
      elements: [{ id: 'a', type: 'composition', start: 0, end: 1, elements: [card] }],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-shadowed-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tsx = converted(out, 'f');
  const tag = (id: string) => {
    const m = tsx.match(new RegExp(`<(\\w+) id="${id}"([^>]*?)/?>`));
    assert.ok(m, `no element ${id}`);
    return { kind: m[1], attrs: new Set(m[2].trim().split(/\s+(?=[a-z]+=)/)) };
  };
  const has = (id: string, ...attrs: string[]) => {
    const t = tag(id);
    for (const a of attrs) assert.ok(t.attrs.has(a), `${id} lacks ${a}: ${[...t.attrs].join(' ')}`);
    return t;
  };
  assert.notEqual(has('card', 'x={50}', 'y={50}').kind, 'Rect');
  // the stage's 35 % and 18 %, raised so that blended in linear light they are as dark as on the stage (stage-look.ts)
  has('shadow1', 'y={30}', 'h={20}', 'fill="rgba(15, 17, 21, 0.5926)"', 'blur={40}');
  has('shadow2', 'y={8}', 'w={36}', 'h={56}', 'fill="rgba(15, 17, 21, 0.3426)"', 'blur={12}');
  has('box', 'w={60}', 'h={80}', 'radius={10}', 'fill="#fff"');
  const before = (a: string, b: string) => assert.ok(tsx.indexOf(`id="${a}"`) < tsx.indexOf(`id="${b}"`), `${a} is under ${b}`);
  before('shadow1', 'shadow2');
  before('shadow', 'box');
});

test('a text that needs an escape is written in braces, since a JSX string reads none; a line break shows as a space', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-escape-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const lines = { id: 'two', type: 'text', props: { text: 'a\n"b"', x: 50, y: 50, color: '#fff' } };
  const plain = { id: 'one', type: 'text', props: { text: 'a  b', x: 50, y: 50, color: '#fff' } };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 100, height: 100, fps: 30 },
      elements: [{ id: 'a', type: 'composition', start: 0, end: 1, elements: [lines, plain] }],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-escaped-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tsx = converted(out, 'f');
  assert.ok(tsx.includes('text={"a \\"b\\""}'), tsx);
  assert.ok(tsx.includes('text="a  b"'), tsx);
});

test('an outlined M3 shape is drawn inside its box, smaller by half its stroke on every side, as the stage draws it', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-inset-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const attrs = { from: 'circle', to: 'circle', width: 220, height: 220, color: '#4e5e8c', strokeWidth: 20 };
  const ring = { id: 'ring', type: 'component', props: { tag: 'm3e-shape', x: 100, y: 100, w: 220, h: 220, attrs } };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 200, height: 200, fps: 30 },
      elements: [{ id: 'a', type: 'composition', start: 0, end: 1, elements: [ring] }],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-inset-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tsx = converted(out, 'f');
  const morph = tsx.split('\n').find((l) => l.includes('<Morph id="shape"'));
  assert.ok(morph, tsx);
  // (220 − 20) / 100, and a stroke that is 20 px once scaled
  assert.match(morph, / scale=\{2\}/);
  assert.match(morph, / strokeWidth=\{10\}/);
});

test("only a pack's own component is drawn by the engine's port of it; someone's own under the same tag stays theirs", async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-official-'));
  fs.cpSync(path.join(import.meta.dirname, '../examples/callouts'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const convert = () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-official-out-'));
    const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'showcase', '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return converted(out, 'showcase');
  };
  // the pack's example: its files, so its port
  assert.match(convert(), /engine\/library\/callouts\/arrow-note\.tsx/);
  // the same tag, changed: the project's own component, not the pack's
  const own = path.join(dir, 'components/arrow-note/component.ts');
  fs.appendFileSync(own, '\n// mine\n');
  assert.doesNotMatch(convert(), /engine\/library\/callouts\/arrow-note\.tsx/);
  // A stale bundle record cannot switch a local edit back to the stock translation.
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  config.bundles = { '@moga/callouts': { name: '@moga/callouts', version: '1.0.0', hash: 'sha256-x', items: { 'component:arrow-note': 'sha256-y' } } };
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify(config));
  const edited = convert();
  assert.doesNotMatch(edited, /engine\/library\/callouts\/arrow-note\.tsx/);
  const page = element(edited, 'arrow-el');
  assert.equal(page.tag, 'Html');
  assert.match(page.attrs.src!, /^"components\/arrow-note/);
  // Restoring the exact example source makes it eligible for the native translation again.
  fs.copyFileSync(path.join(import.meta.dirname, '../examples/callouts/components/arrow-note/component.ts'), own);
  assert.match(convert(), /engine\/library\/callouts\/arrow-note\.tsx/);
});

test('a night ground keeps its fine dot grid: a shader with a tile of a 480th of the film’s width', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-night-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const ground = { id: 'night', type: 'component', props: { tag: 'night-ground', x: 960, y: 540, w: 1920, h: 1080, attrs: {} } };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30 },
      elements: [{ id: 'a', type: 'composition', start: 0, end: 1, elements: [ground] }],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-night-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tsx = converted(out, 'f');
  assert.equal(element(tsx, 'grid').attrs.uS, '{4}');
  assert.doesNotMatch(r.stdout + r.stderr, /dot grid/);
});

test('a scene filmed in depth keeps its ground still and under what it films; a flat camera’s scene paints it fixed', async () => {
  const { spawnSync } = await import('node:child_process');
  const convert = (camera: Record<string, number>) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-deep-'));
    fs.mkdirSync(path.join(dir, 'compositions'));
    fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
    const card = { id: 'card', type: 'shape', props: { x: 100, y: 50, w: 40, h: 40, fill: '#0f0' } };
    const scene = { id: 's', type: 'composition', start: 0, end: 1, background: '#f00', camera: { props: camera }, elements: [card] };
    fs.writeFileSync(
      path.join(dir, 'compositions', 'f.json'),
      JSON.stringify({
        version: 2,
        meta: { width: 200, height: 100, fps: 30 },
        elements: [{ id: 'a', type: 'composition', start: 0, end: 1, elements: [scene] }],
      }),
    );
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-deep-out-'));
    const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return { tsx: converted(out, 'f'), report: fs.readFileSync(path.join(out, 'convert.json'), 'utf8') };
  };
  const deep = convert({ x: 100, y: 50, lens: 1000 });
  const ground = deep.tsx.indexOf('id="s-ground"');
  const shot = deep.tsx.indexOf('id="s-shot"');
  assert.ok(ground >= 0 && shot > ground, deep.tsx);
  assert.equal(element(deep.tsx, 's-ground').attrs.fixed, undefined, deep.tsx);
  assert.equal(deep.tsx.match(/-ground"/g)?.length, 1, deep.tsx);
  const flat = convert({ x: 100, y: 50, zoom: 2 });
  assert.equal(element(flat.tsx, 's-ground').attrs.fixed, '{true}');
  assert.doesNotMatch(flat.tsx, /s-shot/);
  for (const r of [deep.report, flat.report]) assert.doesNotMatch(r, /camera/);
});

test('a pill headline’s words keep the component’s own font stack and its line height of 1', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pill-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const pill = {
    id: 'line',
    type: 'component',
    props: { tag: 'pill-headline', x: 400, y: 100, w: 800, h: 200, attrs: { before: '它自己的', after: '装上 MOGA', fontSize: 96 } },
  };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 800, height: 200, fps: 30 },
      elements: [{ id: 'a', type: 'composition', start: 0, end: 1, elements: [pill] }],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pill-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tsx = converted(out, 'f');
  const word = element(tsx, 'w0');
  assert.equal(word.attrs.font, `"Inter, 'SF Pro Display', -apple-system, 'PingFang SC', 'Noto Sans CJK SC', sans-serif"`);
  assert.equal(word.attrs.lineHeight, '{1}');
  // the component keeps the space between words; a word's own leading space would be dropped
  assert.ok(tsx.includes('text="\u00a0MOGA"'), tsx);
});

test("a pill headline's dots take the schema's defaults and show in a transparent pill, a white one ringed (#1323)", async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pill-dot-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.mkdirSync(path.join(dir, 'components', 'pill-headline'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  // the project's own schema says dots and open are 1, as the stage fills them in
  fs.writeFileSync(
    path.join(dir, 'components', 'pill-headline', 'schema.json'),
    JSON.stringify({ properties: { open: { type: 'number', default: 1 }, dots: { type: 'number', default: 1 } } }),
  );
  // a slot for a character: a transparent pill with no colours of its own keeps one white dot
  const slot = {
    tag: 'pill-headline',
    x: 400,
    y: 100,
    w: 800,
    h: 200,
    attrs: { before: '给你的', after: '一段', gap: 370, accent: 'transparent', colors: [], fontSize: 96 },
  };
  const closed = { ...slot, attrs: { ...slot.attrs, open: 0 } };
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 800, height: 200, fps: 30 },
      elements: [
        { id: 'a', type: 'composition', start: 0, end: 1, elements: [{ id: 'slot', type: 'component', props: slot }] },
        { id: 'b', type: 'composition', start: 0, end: 1, elements: [{ id: 'shut', type: 'component', props: closed }] },
      ],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pill-dot-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const dots = elements(converted(out, 'f'), 'd0').filter((e) => e.tag === 'Rect');
  assert.equal(dots.length, 2);
  // 0.3 × the font size across, its ring (12% black over white, as CSS paints it) a stroke inside that
  const { w, h, radius, fill, stroke, strokeWidth, opacity } = dots[0]!.attrs;
  assert.deepEqual([w, h, radius, fill, stroke, strokeWidth, opacity], ['{26.8}', '{26.8}', '{13.4}', '"#ffffff"', '"#e0e0e0"', '{2}', undefined]);
  // a closed pill hides its dot whole, as overflow: hidden does
  assert.equal(dots[1]!.attrs.opacity, '{0}');
});

test("with --live-components a page whose box grows is laid out at each frame's size, its w and h keyed (#1322)", async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-live-size-'));
  fs.cpSync(path.join(import.meta.dirname, '../examples/callouts'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  fs.appendFileSync(path.join(dir, 'components/arrow-note/component.ts'), '\n// mine\n');
  // the box grows to twice its size over its first second, as a shape that carries a cut grows into what it becomes
  const file = path.join(dir, 'compositions/showcase.json');
  const film = JSON.parse(fs.readFileSync(file, 'utf8'));
  const grow = (els: Record<string, any>[]) => {
    for (const e of els) {
      if (e.id === 'arrow-el') {
        e.props = { ...e.props, w: 960, h: 540 };
        e.anim = [...(e.anim ?? []), { prop: 'w', to: 1920, dur: 1, ease: 'linear', at: '0f' }, { prop: 'h', to: 1080, dur: 1, ease: 'linear', at: '0f' }];
      }
      grow(e.elements ?? []);
    }
  };
  grow(film.elements);
  fs.writeFileSync(file, JSON.stringify(film));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-live-size-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'showcase', '--out', out, '--live-components'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const page = element(converted(out, 'showcase'), 'arrow-el');
  assert.equal(page.attrs.src, '"components/arrow-note/index.html"', 'an <Html> of the component page');
  // keyed from the size it starts at to the size it grows to, not held at the first
  assert.match(page.attrs.w!, /^\{\[\{at: 0, value: 960\}.*value: 1920\}/);
  assert.match(page.attrs.h!, /^\{\[\{at: 0, value: 540\}.*value: 1080\}/);
});

test("with --live-components a project's own component is a page the engine draws live, its props as param: attributes", async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-live-'));
  fs.cpSync(path.join(import.meta.dirname, '../examples/callouts'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  // the project's own, not the pack's port
  fs.appendFileSync(path.join(dir, 'components/arrow-note/component.ts'), '\n// mine\n');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-live-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'showcase', '--out', out, '--live-components'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tsx = converted(out, 'showcase');
  const page = element(tsx, 'arrow-el');
  assert.equal(page.attrs.src, '"components/arrow-note/index.html"', 'an <Html> of the component page');
  assert.equal(page.attrs.frames, undefined);
  const params = Object.keys(page.attrs).filter((k) => /^param:[A-Za-z_]+$/.test(k));
  assert.ok(params.length);
  // nothing baked into the project
  assert.ok(!fs.existsSync(path.join(dir, 'out/baked')));
  const host = path.join(out, 'components/arrow-note');
  for (const f of ['index.html', 'component.js', 'host.js']) assert.ok(fs.existsSync(path.join(host, f)), f);
  const config = JSON.parse(/<script type="application\/json" id="moga-host">(.*)<\/script>/.exec(fs.readFileSync(path.join(host, 'index.html'), 'utf8'))![1]!);
  assert.equal(config.tag, 'arrow-note');
  // the page declares every parameter an element passes it (html/param-unknown otherwise), and sizes itself by the
  // element (--moga-height), not by the viewport
  const html = fs.readFileSync(path.join(host, 'index.html'), 'utf8');
  const declared = JSON.parse(/<script type="application\/moga\+json">(.*?)<\/script>/.exec(html)![1]!).params;
  for (const p of params) assert.ok(declared[p.slice('param:'.length)], `${p} is declared`);
  assert.match(html, /height: var\(--moga-height/);
  assert.match(fs.readFileSync(path.join(host, 'host.js'), 'utf8'), /renderAt/);
});

test('a composition with <Html> layers, at any depth, is drawn with its pages; one without never starts CEF', async () => {
  const { hasPages, engineCommand, pageCacheArgs } = await import('../ops/engine-render.ts');
  assert.equal(hasPages([{ kind: 'Group', children: [{ kind: 'Text' }] }]), false);
  assert.equal(hasPages([{ kind: 'Group', children: [{ kind: 'Group', children: [{ kind: 'Html' }] }] }]), true);
  assert.equal(hasPages(undefined), false);
  assert.deepEqual(engineCommand(false).outside, []);
  // the frames its pages give are kept beside the project's other bakes, within their own budget
  assert.deepEqual(pageCacheArgs('/p'), ['--page-cache', path.join('/p', 'out', 'baked', 'pages'), '--page-cache-budget', String(2 ** 30)]);
});

// The stand-in warns as moga-gpu --check does of a text no face draws, unless the folder --media names has fonts.
test(
  "a converted composition is checked with the project's own fonts",
  { skip: process.platform === 'win32' && 'the stand-in engine is a script with a #! line' },
  async (t) => {
    const { enginePreview } = await import('../ops/engine-preview.ts');
    const { createContext } = await import('../ops/context.ts');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-check-fonts-'));
    const old = process.env.MOGA_GPU;
    t.after(() => {
      if (old === undefined) delete process.env.MOGA_GPU;
      else process.env.MOGA_GPU = old;
      fs.rmSync(dir, { recursive: true, force: true });
    });
    fs.mkdirSync(path.join(dir, 'compositions'));
    fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
    fs.writeFileSync(
      path.join(dir, 'compositions', 'f.json'),
      JSON.stringify({
        version: 2,
        meta: { width: 100, height: 100, fps: 30, background: '#000000' },
        elements: [{ id: 'word', type: 'text', start: 0, end: 1, props: { text: 'hi', x: 50, y: 50, color: '#fff' } }],
      }),
    );
    const bin = path.join(dir, 'moga-gpu');
    fs.writeFileSync(
      bin,
      `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path'), a = process.argv.slice(2);
const media = a.includes('--media') ? a[a.indexOf('--media') + 1] : path.dirname(a[a.indexOf('--source') + 1]);
const diagnostics = fs.existsSync(path.join(media, 'fonts', 'fonts.css')) ? [] : [{ message: 'No font draws "hi"' }];
console.log(JSON.stringify({ diagnostics }));
`,
    );
    fs.chmodSync(bin, 0o755);
    process.env.MOGA_GPU = bin;
    const preview = () => enginePreview(dir, 'f', createContext(dir).project.compiled({ composition: 'f' }));
    assert.deepEqual(await preview(), { skipped: 'moga-gpu --check: No font draws "hi"' });
    fs.mkdirSync(path.join(dir, 'fonts'));
    fs.writeFileSync(path.join(dir, 'fonts', 'fonts.css'), '');
    const made = await preview();
    assert.ok(!('skipped' in made), JSON.stringify(made));
  },
);

const gpu = engineBinary();
/** One pixel of a picture or a video's first frame, as RGB. */
const pixel = async (file: string, x: number, y: number) => {
  const { spawnSync } = await import('node:child_process');
  const { ffmpeg } = await import('../ops/ffmpeg.ts');
  const r = spawnSync(
    ffmpeg(),
    ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    {
      encoding: 'buffer',
    },
  );
  return [...(r.stdout as Buffer)];
};

test('a placed composition element is drawn by the engine where the stage places it, turned and scaled about its anchor (#1498)', async () => {
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-placed-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
  const dot = (id: string, x: number, y: number, fill: string) => ({ id, type: 'rect', props: { x, y, w: 20, h: 20, fill } });
  fs.writeFileSync(
    path.join(dir, 'compositions', 'f.json'),
    JSON.stringify({
      version: 1,
      meta: { width: 400, height: 200, fps: 30, background: '#000000' },
      scenes: [
        {
          id: 's',
          start: 0,
          end: 2,
          layers: [
            // its frame's centre (200, 100) at x, moving from 100 to 300 over the 2 s; a red dot 40 px right of that centre
            {
              id: 'moved',
              type: 'composition',
              props: { x: 100, y: 100 },
              anim: [{ prop: 'x', from: 100, to: 300, at: 0, dur: 2, ease: 'linear' }],
              elements: [dot('red', 240, 100, '#ff0000')],
            },
            // anchored at its own (0, 0), put at (200, 150), turned 90° and doubled: a green dot at (10, 0) of it lands at
            // (200, 150 + 20)
            {
              id: 'turned',
              type: 'composition',
              props: { x: 200, y: 150, anchorX: 0, anchorY: 0, rotate: 90, scale: 2 },
              elements: [dot('green', 10, 0, '#00ff00')],
            },
          ],
        },
      ],
    }),
  );
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-placed-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'f', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'convert.json'), 'utf8')).missing, []);
  const tsx = converted(out, 'f');
  // the groups that place it have handed their place to its layer (core/tsx-join.ts)
  assert.match(element(tsx, 'moved').attrs.x!, /^\{\[\{ ?at: 0, value: -100 ?\}/);
  const turned = element(tsx, 'turned').attrs;
  assert.deepEqual([turned.rotate, turned.scale], ['{90}', '{2}']);
  if (!fs.existsSync(gpu)) return;
  // frame 30 (1 s): the moved frame's centre at 200, its red dot at 240
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-placed-frames-'));
  const g = spawnSync(gpu, ['--source', path.join(out, 'f.tsx'), '--from', '30', '--to', '30', '--out', frames], { encoding: 'utf8' });
  assert.equal(g.status, 0, g.stderr);
  const png = path.join(frames, '00030.png');
  const red = await pixel(png, 240, 100);
  assert.ok(red[0]! > 200 && red[1]! < 60, `red dot at (240, 100): ${red}`);
  const green = await pixel(png, 200, 170);
  assert.ok(green[1]! > 200 && green[0]! < 60, `green dot at (200, 170): ${green}`);
  assert.ok((await pixel(png, 220, 150))[1]! < 60, 'nothing where the dot would be unturned');
});

test(
  'a JSON project with a clip, migrated to TSX, exports through the engine with the clip’s frames; its JSON is never drawn by the engine (#1497)',
  { skip: !fs.existsSync(gpu) && 'moga-gpu is not built' },
  async () => {
    const { spawnSync } = await import('node:child_process');
    const { ffmpeg } = await import('../ops/ffmpeg.ts');
    const { createContext } = await import('../ops/context.ts');
    const { registry } = await import('../ops/registry.ts');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-clip-'));
    fs.mkdirSync(path.join(dir, 'compositions'));
    fs.mkdirSync(path.join(dir, 'media'));
    fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "t" }');
    const made = spawnSync(ffmpeg(), [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=0xe02020:s=160x90:r=30:d=1',
      '-pix_fmt',
      'yuv420p',
      path.join(dir, 'media', 'red.mp4'),
    ]);
    assert.equal(made.status, 0);
    fs.writeFileSync(
      path.join(dir, 'compositions', 'f.json'),
      JSON.stringify({
        version: 1,
        meta: { width: 160, height: 90, fps: 30, background: '#000000' },
        scenes: [
          { id: 's', start: 0, end: 1, layers: [{ id: 'clip', type: 'video', props: { src: '/media/red.mp4', x: 80, y: 45, w: 160, h: 90, muted: true } }] },
        ],
      }),
    );
    const old = process.env.MOGA_GPU;
    process.env.MOGA_GPU = gpu;
    try {
      const ctx = createContext(dir);
      // a colour only the engine writes is refused while the composition is JSON: the engine draws TSX only
      await assert.rejects(registry.run('render', { composition: 'f', encode: { codec: 'h265', colour: 'pq' } }, ctx), /convert the project first/);
      await registry.run('convert_project', {}, ctx);
      const r = (await registry.run('render', { composition: 'f' }, ctx)) as { out: string };
      // drawn by the engine from the TSX: nothing converted at export
      assert.ok(!fs.existsSync(path.join(dir, 'out', 'engine')));
      const px = await pixel(path.resolve(dir, r.out), 80, 45);
      assert.ok(px[0]! > 180 && px[1]! < 80, `the clip's red, not black: ${px}`);
    } finally {
      if (old === undefined) delete process.env.MOGA_GPU;
      else process.env.MOGA_GPU = old;
    }
  },
);
