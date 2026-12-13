// A stage project's dark translucent layers raised as it is converted for the engine (engine/stage-look.ts,
// docs/decisions/colour.md#stage-look): blended in linear light they land where the stage's sRGB blend put them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { darkness, parseColour, stageAlpha, stageLook } from '../engine/stage-look.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** A layer of colour c (one sRGB value) at opacity a over ground g: the stage's result and the engine's, in sRGB values. */
const stage = (c: number, a: number, g: number) => a * c + (1 - a) * g;
const engine = (c: number, a: number, g: number) => enc(a * lin(c) + (1 - a) * lin(g));

test('a black scrim over white lands where the stage put it, and close to it over any light ground', () => {
  for (const a of [0.1, 0.22, 0.5, 0.74]) {
    const k = stageAlpha(a, [0, 0, 0]);
    assert.ok(Math.abs(engine(0, k, 1) - stage(0, a, 1)) < 1e-9, `over white at ${a}`);
    // the ground decides it a little: 2 levels of 255 at most over 80 % grey, 4 over 60 %, where without it it is tens
    for (const [g, most] of [
      [0.6, 4],
      [0.8, 2.1],
      [0.95, 0.6],
    ] as const)
      assert.ok(Math.abs(engine(0, k, g) - stage(0, a, g)) * 255 < most, `over ${g} at ${a}`);
    // without it the engine is far lighter: a 22 % scrim leaves white at 229, the stage at 199
    if (a === 0.22) assert.deepEqual([Math.round(engine(0, a, 1) * 255), Math.round(stage(0, a, 1) * 255)], [229, 199]);
  }
});

test('a dark colour lands on the stage over white; a light one keeps its opacity; opaque and clear stay', () => {
  const c: [number, number, number] = [0.31, 0.25, 0.42];
  const k = stageAlpha(0.4, c);
  const y = (f: (ch: number) => number) => 0.2126 * lin(f(c[0])) + 0.7152 * lin(f(c[1])) + 0.0722 * lin(f(c[2]));
  const want = y((ch) => stage(ch, 0.4, 1));
  const got = 0.2126 * (k * lin(c[0]) + 1 - k) + 0.7152 * (k * lin(c[1]) + 1 - k) + 0.0722 * (k * lin(c[2]) + 1 - k);
  // matched by luminance, so within a few thousandths of light (under a level of 255 in sRGB values here)
  assert.ok(Math.abs(enc(got) - enc(want)) * 255 < 1, `${enc(got) * 255} against ${enc(want) * 255}`);
  assert.ok(darkness(c) > 0.99);
  assert.equal(stageAlpha(0.4, [1, 1, 1]), 0.4);
  assert.equal(stageAlpha(1, [0, 0, 0]), 1);
  assert.equal(stageAlpha(0, [0, 0, 0]), 0);
});

test('colours are read as hex and rgb(a)', () => {
  assert.deepEqual(parseColour('#000'), { rgb: [0, 0, 0], a: 1 });
  assert.deepEqual(parseColour('#00000080')?.a, 128 / 255);
  assert.deepEqual(parseColour('rgba(255, 0, 0, 0.5)'), { rgb: [1, 0, 0], a: 0.5 });
  assert.equal(parseColour('{md.sys.color.scrim}'), undefined);
});

test('a dark shape and text are raised, keyframes value by value; a group and a light shape are not', () => {
  const src = `export default (
  <Composition id="f" width={100} height={100} fps={30} duration={1}>
    <Rect id="scrim" fill="{md.sys.color.scrim}" w={100} h={100} opacity={[{at: 0, value: 0}, {at: 1, value: 0.22, ease: "inOutSine"}]} />
    <Rect id="plate" fill="rgba(0, 0, 0, 0.5)" w={10} h={10} />
    <Text id="t" text="hi" color="#1a1a1a" opacity={0.3} />
    <Rect id="light" fill="#ffffff" w={10} h={10} opacity={0.3} />
    <Group id="g" opacity={0.3}><Rect id="in" fill="#000" w={1} h={1} /></Group>
  </Composition>
);
`;
  const out = printTree(stageLook(parseTsx(src), (v) => (v === '{md.sys.color.scrim}' ? '#000000' : undefined)));
  const line = (id: string) => out.split('\n').find((l) => l.includes(`id="${id}"`)) ?? '';
  assert.match(out, /value: 0\.4295, ease: "inOutSine"/);
  assert.match(out, /value: 0\}/);
  assert.match(out, /fill="rgba\(0, 0, 0, 0\.786\)"/);
  assert.match(out, /opacity=\{0\.5125\}/);
  assert.match(line('light'), /opacity=\{0\.3\}/);
  assert.match(line('g'), /opacity=\{0\.3\}/);
});
