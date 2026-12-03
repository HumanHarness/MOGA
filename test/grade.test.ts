// The grade an adjustment element applies (core/grade.ts): neutral changes nothing, each control moves the way a
// colourist expects, .cube files are read or refused, and the element's props are checked like any type's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRAL, curveTable, gradeOf, gradePixel, parseCube } from '../core/grade.ts';
import { unknownProp } from '../core/props.ts';
import { compile } from '../core/core.ts';
import type { Doc } from '../core/types.ts';
import type { Browser } from 'playwright';
import { checkGrading } from '../ops/chromium.ts';

const identityCube = (n: number) => {
  const rows = [`LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) rows.push(`${r / (n - 1)} ${g / (n - 1)} ${b / (n - 1)}`);
  return rows.join('\n');
};
const near = (a: number[], b: number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const colours: [number, number, number][] = [
  [0, 0, 0],
  [1, 1, 1],
  [0.5, 0.5, 0.5],
  [0.9, 0.2, 0.1],
  [0.1, 0.6, 0.3],
  [0.2, 0.3, 0.95],
];

test('a neutral grade, and a grade mixed in at 0, leave every colour as it was', () => {
  for (const c of colours) {
    assert.ok(near(gradePixel(c, NEUTRAL), c), `${c}`);
    assert.ok(near(gradePixel(c, gradeOf({ exposure: 2, saturation: 0 }), 0), c));
  }
});

test('exposure is stops of light, saturation 0 is grey, warm pushes red over blue', () => {
  const mid = [0.5, 0.5, 0.5] as [number, number, number];
  const lin = (v: number) => Math.pow((v + 0.055) / 1.055, 2.4);
  const up = gradePixel(mid, gradeOf({ exposure: 1 }));
  assert.ok(Math.abs(lin(up[0]) / lin(0.5) - 2) < 0.01, 'one stop doubles the light');
  const grey = gradePixel([0.9, 0.2, 0.1], gradeOf({ saturation: 0 }));
  assert.ok(Math.abs(grey[0] - grey[1]) < 1e-9 && Math.abs(grey[1] - grey[2]) < 1e-9);
  const warm = gradePixel(mid, gradeOf({ temperature: 0.5 }));
  assert.ok(warm[0] > 0.5 && warm[2] < 0.5);
  const punchy = gradeOf({ contrast: 0.5 });
  assert.ok(gradePixel([0.2, 0.2, 0.2], punchy)[0] < 0.2 && gradePixel([0.8, 0.8, 0.8], punchy)[0] > 0.8);
});

test('the curve is monotone through its points and identity without them', () => {
  const id = curveTable(undefined);
  assert.ok(id.every((v, i) => Math.abs(v - i / 255) < 1e-6));
  const s = curveTable([
    [0, 0.05],
    [0.25, 0.18],
    [0.75, 0.85],
    [1, 0.95],
  ]);
  assert.ok(Math.abs(s[0] - 0.05) < 1e-6 && Math.abs(s[255] - 0.95) < 1e-6);
  for (let i = 1; i < 256; i++) assert.ok(s[i] >= s[i - 1] - 1e-7, `monotone at ${i}`);
});

test('a .cube LUT is read and an identity LUT changes nothing; 1D or short files are refused', () => {
  const cube = parseCube(`TITLE "id"\n# comment\n${identityCube(5)}`);
  assert.equal(cube.size, 5);
  assert.equal(cube.title, 'id');
  for (const c of colours) assert.ok(near(gradePixel(c, NEUTRAL, 1, cube), c, 1e-5), `${c}`);
  const inverted = parseCube(
    identityCube(2)
      .split('\n')
      .map((l) =>
        l.startsWith('LUT')
          ? l
          : l
              .split(' ')
              .map((v) => String(1 - Number(v)))
              .join(' '),
      )
      .join('\n'),
  );
  assert.ok(near(gradePixel([0.25, 0.5, 1], NEUTRAL, 1, inverted), [0.75, 0.5, 0], 1e-5));
  assert.ok(near(gradePixel([0.25, 0.5, 1], gradeOf({ lutMix: 0.5 }), 1, inverted), [0.5, 0.5, 0.5], 1e-5));
  assert.throws(() => parseCube('LUT_1D_SIZE 4\n0 0 0'), /1D LUT/);
  assert.throws(() => parseCube('LUT_3D_SIZE 3\n0 0 0'), /27 rows/);
});

test('an adjustment element has the grade props and opacity, nothing that needs a box', () => {
  for (const p of ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'curve', 'lut', 'lutMix', 'opacity'])
    assert.equal(unknownProp('adjustment', p), undefined, p);
  assert.match(unknownProp('adjustment', 'x')!, /adjustment has no x/);
  assert.match(unknownProp('adjustment', 'fill')!, /adjustment has no fill/);
});

test('a composition with an adjustment element is not painted in a Chromium too old to grade it', () => {
  const doc = { version: 2, meta: { title: 't', width: 64, height: 36, fps: 30 }, elements: [{ id: 'grade', type: 'adjustment', props: {} }] };
  const browser = (v: string) => ({ version: () => v }) as unknown as Browser;
  const c = compile(doc as unknown as Doc, {});
  assert.throws(() => checkGrading(browser('153.0.8010.12'), c), /Chromium 157 or newer.*153\.0\.8010\.12/);
  assert.ok(checkGrading(browser('158.0.8127.18'), c));
  assert.ok(checkGrading(browser('153.0.8010.12'), compile({ ...doc, elements: [] } as unknown as Doc, {})));
});
