import { previewDocument } from '../core/preview-document.ts';
import { flattenTokens } from '../core/core.ts';
// A tuned value set in the engine's source in place (runtime/engine-tune.ts), at the spans the engine reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { previewTimeline, tsxPreview } from '../ops/engine-preview.ts';
import { onItsOwn } from '../ops/registry/part-preview.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { at, initSync } from '../engine/format/dist/full/moga_format.js';
import bytes from '../engine/format/dist/full/moga_format_bytes.js';
import { tunedSource, type Editable } from '../runtime/engine-tune.ts';

initSync({ module: Buffer.from(bytes, 'base64') });

const span = (src: string, path: string, text: string, from = 0): Editable => {
  const at = Buffer.from(src).indexOf(text, Buffer.from(src.slice(0, from)).length);
  return { path, start: at, end: at + Buffer.byteLength(text) };
};

test('a tuned place is written over the fixed value and over every key, after text that is not ASCII', () => {
  const src = '<Text id="t" text="托布" x={480} opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} />';
  const ed = [
    span(src, 't/x', '480'),
    span(src, 't/opacity/keys/0/value', '0', src.indexOf('value')),
    span(src, 't/opacity/keys/1/value', '1', src.lastIndexOf('value')),
  ];
  assert.equal(
    tunedSource(src, ed, { t: { x: 500.5, opacity: 0.4 } }),
    '<Text id="t" text="托布" x={500.5} opacity={[{ at: 0, value: 0.4 }, { at: 1, value: 0.4 }]} />',
  );
});

test('what cannot be set in place is left to a conversion', () => {
  const src = '<Rect id="r" x={(t) => t * 2} w={10} />';
  const ed: Editable[] = [{ ...span(src, 'r/x', '(t) => t * 2'), computed: true }, span(src, 'r/w', '10')];
  assert.equal(tunedSource(src, ed, { r: { x: 1 } }), null); // an expression
  assert.equal(tunedSource(src, ed, { r: { w: 20 } }), null); // a size the converter may change (a stroke inside it)
  assert.equal(tunedSource(src, ed, { r: { y: 5 } }), null); // not written in the source
  assert.equal(tunedSource(src, ed, { r: { opacity: '{x}' } }), null); // not a number
});

test('in a TSX composition as written, any number or quoted string the engine reports is set in place', () => {
  const src = '<Rect id="r" w={10} fill="#fff" x={(t) => t * 2} />';
  const ed: Editable[] = [span(src, 'r/w', '10'), span(src, 'r/fill', '"#fff"'), { ...span(src, 'r/x', '(t) => t * 2'), computed: true }];
  assert.equal(tunedSource(src, ed, { r: { w: 20, fill: '#123456' } }, true), '<Rect id="r" w={20} fill="#123456" x={(t) => t * 2} />');
  assert.equal(tunedSource(src, ed, { r: { fill: 3 } }, true), null); // a number over a string
  assert.equal(tunedSource(src, ed, { r: { x: 1 } }, true), null); // an expression
});

test('a TSX composition is served with what is locked in it: a layer, and all a locked group or track holds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsx-locked-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const locked = (inner: string) => {
    fs.writeFileSync(
      path.join(dir, 'compositions/a.tsx'),
      `export default (\n<Composition id="a" width={640} height={360} fps={30} duration={2}>${inner}</Composition>\n);\n`,
    );
    return tsxPreview(dir, 'compositions/a.tsx', parseTsx).locked?.sort();
  };
  const rect = (id: string, more = '') => `<Rect id="${id}" ${more} x={0} y={0} w={10} h={10} fill="#ffffff" />`;
  assert.deepEqual(locked(rect('free') + rect('held', 'locked={true}')), ['held']);
  assert.deepEqual(locked(`<Group id="g" locked={true}>${rect('in')}</Group>${rect('free')}`), ['g', 'in']);
  assert.deepEqual(locked(`<Track id="t1">${rect('free')}</Track><Track id="t2" locked={true}>${rect('clip')}</Track>`), ['clip', 't2']);
  assert.equal(locked(rect('free', 'locked={false}')), undefined);
});

test('a TSX composition is served as written, with what is tuned set in its tree, and nothing outside the project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsx-preview-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const src =
    '<Composition id="a" width={640} height={360} fps={30} duration={2}>\n  <Group id="g">\n    <Text id="hi" text="hi" x={10} />\n  </Group>\n</Composition>';
  fs.writeFileSync(path.join(dir, 'compositions/a.tsx'), `export default (\n${src}\n);\n`);
  const plain = tsxPreview(dir, 'compositions/a.tsx', parseTsx);
  assert.ok('entry' in plain && plain.files[plain.entry]!.includes('x={10}'));
  assert.deepEqual(plain.pickable, { g: 'a', hi: 'a' });
  const tuned = tsxPreview(dir, 'compositions/a.tsx', parseTsx, { hi: { text: 'yo', x: [{ at: 0, value: 1 }] } });
  assert.ok('entry' in tuned && tuned.files[tuned.entry]!.includes('<Text id="hi" text="yo" x={[{"at":0,"value":1}]} />'));
  assert.throws(() => tsxPreview(dir, '../a.tsx', parseTsx));
  assert.throws(() => tsxPreview(dir, 'compositions/missing.tsx', parseTsx));
});

test('a step looked at shows its layer up to it and leaves every other layer out, in the preview only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'look-preview-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const rel = 'compositions/layers.tsx';
  const original = fs.readFileSync(path.join(import.meta.dirname, '../engine/fixture/source/layers.tsx'), 'utf8');
  fs.writeFileSync(path.join(dir, rel), original);
  const made = tsxPreview(dir, rel, parseTsx, { $look: { layer: 'title', node: 'title-shadow' } });
  assert.ok('entry' in made);
  const layers = parseTsx(made.files[made.entry]!).root[0]!.children.filter((c) => c.tag === 'Layer');
  const title = layers.find((l) => l.id === 'title')!;
  assert.equal(title.children.find((c) => c.tag === 'Output')!.attrs.in, '{ref("title-shadow")}');
  assert.ok(!title.children.some((c) => c.id === 'title-glow'));
  assert.notEqual(title.attrs.opacity, '{0}');
  assert.deepEqual(
    layers.filter((l) => l !== title).map((l) => l.attrs.opacity),
    ['{0}', '{0}'],
  );
  assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), original);
  // a step that is not one leaves the file as written
  const none = tsxPreview(dir, rel, parseTsx, { $look: { layer: 'title', node: 'nope' } });
  assert.ok('entry' in none && none.files[none.entry]!.includes('title-glow'));
});

test("a token held or saved is in the preview's files as the project's, and nothing of the project changes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-preview-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const rel = 'compositions/film.tsx';
  const original =
    'export default (<Composition id="film" width={640} height={360} duration={1}><Rect id="r" fill="{brand.red}" w={100} h={50} /></Composition>);';
  fs.writeFileSync(path.join(dir, rel), original);
  const key = (f: string) => path.join(dir, f).split(path.sep).join('/');
  const preview = (token?: Record<string, unknown>) => {
    const made = tsxPreview(dir, rel, parseTsx, token ? { $token: token } : null);
    assert.ok('entry' in made);
    const config = made.files[key('moga.json')];
    const tokens = config && (JSON.parse(config) as { tokens?: string }).tokens;
    const own = tokens && made.files[key(tokens)];
    return own ? flattenTokens(JSON.parse(own))['brand.red'] : undefined;
  };
  // held before the project has a token of its own
  assert.equal(preview(), undefined);
  assert.equal(preview({ ref: '{brand.red}', value: '#000000' })!.value, '#000000');
  assert.ok(!fs.existsSync(path.join(dir, 'moga.json')));
  // saved, in the file moga.json names, then held at another value
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'x', tokens: 'brand.json' }));
  const saved = JSON.stringify({ brand: { red: { $type: 'color', $value: '#123456', $extensions: { dark: '#abcdef' } } } });
  fs.writeFileSync(path.join(dir, 'brand.json'), saved);
  assert.deepEqual([preview()!.value, preview()!.dark], ['#123456', '#abcdef']);
  const held = preview({ ref: '{brand.red}', value: '#000000', dark: '#aa00ff' })!;
  assert.deepEqual([held.value, held.dark], ['#000000', '#aa00ff']);
  assert.deepEqual([fs.readFileSync(path.join(dir, rel), 'utf8'), fs.readFileSync(path.join(dir, 'brand.json'), 'utf8')], [original, saved]);
});

test('legacy previews derive from the original document and leave its source times and tokens intact', () => {
  const doc = {
    meta: { fps: 30, duration: 4 },
    elements: [
      { id: 'a', type: 'video' as const, start: 1, end: 2, props: { in: 1, rate: 2 } },
      { id: 'b', start: 2, end: 3 },
    ],
  };
  const tokens = { brand: { red: { $type: 'color', $value: '#123456' } } };
  const preview = (action: Record<string, unknown>) => previewDocument(doc, tokens, { $timeline: { elements: ['a'], by: 15, ...action } }).doc.elements!;
  assert.equal(preview({ edit: 'move' })[0]!.start, '45f');
  assert.equal(preview({ edit: 'slip' })[0]!.props?.in, 2);
  const trim = preview({ edit: 'trim', edge: 'head', ripple: true });
  assert.equal(trim[0]!.start, 1);
  assert.equal(trim[0]!.end, '45f');
  assert.equal(trim[1]!.start, '45f');
  assert.equal(trim[0]!.props?.in, 2);
  assert.equal(preview({ edit: 'window', element: 'a', field: 'position', start: 10, end: 40 })[0]!.end, '40f');
  const media = preview({ edit: 'media', element: 'a', start: 1.5, end: 1.9, props: { in: 2, crop: { x: 3 } } })[0]!;
  assert.deepEqual([media.start, media.end, media.props], [1.5, 1.9, { in: 2, rate: 2, crop: { x: 3 } }]);
  const made = previewDocument(doc, tokens, { $token: { ref: '{brand.red}', value: '#fedcba' } });
  assert.equal(flattenTokens(made.tokens)['brand.red']!.value, '#fedcba');
  assert.equal(tokens.brand.red.$value, '#123456');
  assert.equal(doc.elements[0]!.props!.in, 1);
  assert.equal(doc.elements[1]!.start, 2);
});

test('a held move drawn over a document that has an earlier move of it already moves it only the rest of the way (#2457)', () => {
  // held 80 frames from where it started at 30; the stage then loads the first move, which put it at 60
  const at = (start: number) => ({ meta: { fps: 30, duration: 10 }, elements: [{ id: 'a', start: start + 'f', end: start + 30 + 'f' }] });
  const held = { $timeline: { edit: 'move', elements: ['a'], by: 80, from: 30 } };
  assert.equal(previewDocument(at(30), {}, held).doc.elements![0]!.start, '110f');
  assert.equal(previewDocument(at(60), {}, held).doc.elements![0]!.start, '110f');
  const tree = (start: number) =>
    parseTsx(`export default (
  <Composition id="film" timeline="tracks" width={640} height={360} fps={30} duration={10}>
    <Track id="v1">
      <Rect id="a" w={10} h={10} start={${start / 30}} duration={1} />
    </Track>
  </Composition>
);
`);
  const startOf = (t: ReturnType<typeof parseTsx>) => t.root[0]!.children[0]!.children[0]!.attrs.start;
  assert.equal(startOf(previewTimeline(tree(30), held.$timeline)), startOf(previewTimeline(tree(60), held.$timeline)));
  assert.equal(startOf(previewTimeline(tree(60), held.$timeline)), startOf(previewTimeline(tree(30), { ...held.$timeline, from: undefined })));
});

test('WebGPU edits only the named keys locally and sends copies and crossings to the tree editor', () => {
  const src = '<Rect id="r" x={[{at:0,value:10},{at:1,value:20}]} />';
  const spans = [
    span(src, 'r/x/keys/0/at', '0'),
    span(src, 'r/x/keys/0/value', '10'),
    span(src, 'r/x/keys/1/at', '1', src.lastIndexOf('at:')),
    span(src, 'r/x/keys/1/value', '20'),
  ];
  const retune = (key: unknown) => tunedSource(src, spans, { r: { x: { key, still: 999 } } }, true);
  assert.equal(
    retune([
      { at: 0, to: 0.5 },
      { at: 1, value: 40 },
    ]),
    '<Rect id="r" x={[{at:0.5,value:10},{at:1,value:40}]} />',
  );
  assert.equal(retune({ at: 0, to: 0.5, copy: true }), null);
  assert.equal(retune({ at: 0, to: 2 }), null);
  assert.equal(retune({ at: 0.4, value: 3, insert: true }), null);
});

test('a part of a composition opened on its own is drawn where its composition shows it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'part-preview-'));
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  write(
    'compositions/film.tsx',
    `import Shot from './film/shot.tsx';
export default (
  <Composition id="film" width={640} height={360} fps={30} duration={6}>
    <Group id="folder">
      <Shot id="shot" start={1} duration={4} x={[{ at: 0, value: -400 }, { at: 1, value: 200 }]} y={100} />
    </Group>
  </Composition>
);
`,
  );
  write('compositions/film/shot.tsx', `import Card from './card.tsx';\nexport default () => (<Card id="card" start={1} x={40} y={20} />);\n`);
  write('compositions/film/card.tsx', `export default () => (<Rect id="plate" w={50} h={30} x={5} y={6} fill="#ffffff" />);\n`);
  const boxes = (rel: string, t: number) => {
    const made = onItsOwn(dir, rel, tsxPreview(dir, rel, parseTsx));
    assert.ok('entry' in made);
    const answer = JSON.parse(at(made.entry, JSON.stringify(made.files), `[${t}]`)) as { frames: { id: string; matrix: number[] }[][] };
    return answer.frames[0]!.filter((b) => b.id.split('/').at(-1) === 'plate').map((b) => b.matrix);
  };
  const film = boxes('compositions/film.tsx', 3.5);
  assert.equal(film.length, 1);
  assert.deepEqual(boxes('compositions/film/shot.tsx', 2.5), film);
  assert.deepEqual(boxes('compositions/film/card.tsx', 1.5), film);
});
