// Design lint, held/write: a value is written when the hand lets go, never while it moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkHeldWrites } from '../scripts/held-writes.ts';

const MUTATING = new Set(['set_param', 'put_token']);
const check = (files: Record<string, string>, preview = false) =>
  checkHeldWrites(
    Object.entries(files).map(([rel, text]) => ({ rel, text })),
    MUTATING,
  )
    .filter((f) => (preview ? f.rule === 'held/preview' : f.rule !== 'held/preview'))
    .map((f) => `${f.file}:${f.line} ${f.message}`);

test("a held control's onChange may not write, directly, through the file's functions or another file's", () => {
  const writer = "import { rpc } from '../api';\nexport function setParam(v: number) {\n  return rpc('set_param', { value: v });\n}\n";
  assert.deepEqual(
    check({
      'studio/features/params.ts': writer,
      'studio/features/a.tsx': [
        "import { setParam } from './params';",
        'const set = (n: number) => setParam(n);',
        'export const A = () => <Slider onChange={set} />;',
        "export const B = () => <NumberField onChange={(n) => void rpc('put_token', { n })} />;",
        'export const C = () => <Slider onChange={(n) => setTimeout(() => setParam(n), 400)} />;',
      ].join('\n'),
    }),
    [
      'studio/features/a.tsx:3 <Slider> onChange writes the project while it is held (set_param via setParam())',
      'studio/features/a.tsx:4 <NumberField> onChange writes the project while it is held (put_token)',
      'studio/features/a.tsx:5 <Slider> onChange writes the project while it is held (set_param via setParam())',
    ],
  );
});

test('writing as it ends is fine, and so is a read or a parameter that shadows a writer', () => {
  assert.deepEqual(
    check({
      'studio/features/a.tsx': [
        "const set = (n: number) => rpc('set_param', { n });",
        'const draft = (n: number) => tune(n);',
        'export const A = () => <Slider onChange={draft} onEnd={set} />;',
        "export const B = () => <Slider onChange={() => rpc('element_params', {})} />;",
        'const row = (set: (n: number) => void) => <NumberField onChange={(n) => set(n)} />;',
      ].join('\n'),
    }),
    [],
  );
});

test("a component's own props called from a held handler are held where it is used, through wrappers", () => {
  assert.deepEqual(
    check({
      'studio/ui/color.tsx':
        'export function ColorValue(props: { onChange: (v: string) => void }) {\n  return <ColorPicker onChange={(e) => props.onChange(e.formatted)} />;\n}\n',
      'studio/features/b.tsx': [
        "import { ColorValue } from '../ui/color';",
        'function Wrap(props: { onPick: (v: string) => void }) {',
        '  return <ColorValue onChange={(v) => props.onPick(v)} />;',
        '}',
        "export const A = () => <Wrap onPick={(v) => rpc('set_param', { v })} />;",
      ].join('\n'),
    }),
    ['studio/features/b.tsx:5 <Wrap> onPick writes the project while it is held (set_param)'],
  );
});

test('a held control may go through the held-value module and its adapters, which write once as the hold ends', () => {
  const writer = "import { rpc } from '../api';\nexport function setParam(v: number) {\n  return rpc('set_param', { value: v });\n}\n";
  assert.deepEqual(
    check({
      'studio/features/params.ts': writer,
      'studio/features/held-param.ts':
        "import { setParam } from './params';\nexport const holdParam = (v: number) => hold({ write: (n: number) => setParam(n) }, v);\n",
      'studio/features/a.tsx': ["import { holdParam } from './held-param';", 'export const A = () => <Slider onChange={(n) => holdParam(n)} />;'].join('\n'),
    }),
    [],
  );
});

test('only the held-value module draws a held value on the stage (held/stage)', () => {
  const stage = 'export function tune(e: string, p: string, v: unknown) {}\nexport function untune(w?: Promise<boolean>) {}\n';
  assert.deepEqual(
    check({
      'studio/features/preview-stage.ts': stage,
      'studio/features/held-param.ts':
        "import { tune, untune } from './preview-stage';\nexport const a = { draw: (v: unknown) => tune('e', 'p', v), settle: (w: Promise<boolean>) => untune(w) };\n",
      'studio/features/key-edit.ts':
        "import { tune, untune } from './preview-stage';\nexport function tuneValue(v: unknown) {\n  tune('e', 'p', v);\n  untune();\n}\n",
    }),
    [
      'studio/features/key-edit.ts:3 tune() draws a held value on the stage outside the held-value module',
      'studio/features/key-edit.ts:4 untune() draws a held value on the stage outside the held-value module',
    ],
  );
});

test('a draft-only numeric control, a colour without a move, and an adapter that merely imports tune fail preview lint', () => {
  const bad = check(
    {
      'studio/features/preview-stage.ts': 'export function tune() {}',
      'studio/features/held-fake.ts': "import {tune} from './preview-stage'; const a={frame:'tuned',draw:v=>draft.set(v),undraw:()=>{}};",
      'studio/features/fake.tsx': 'const a=<NumberField value={n} onChange={n=>draft.set(n)} onEnd={save}/>; const b=<ColorValue onChange={save}/>;',
    },
    true,
  );
  assert.equal(bad.length, 3);
  assert.match(bad.join(' '), /adapter draw.*NumberField.*ColorValue/);
});

test('a numeric control must reach its preview even when its neighbours already do', () => {
  const findings = check(
    {
      'studio/features/held-a.ts': 'export function holdWidth(n:number){}',
      'studio/features/size.tsx':
        "import {holdWidth as hold} from './held-a'; const move=(v:number)=>hold(v); const a=<Slider value={w} onChange={move} onEnd={save}/>; const b=<Slider value={h} onChange={v=>draft.set(v)} onEnd={save}/>;",
    },
    true,
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0]!, /Slider/);
});

test('an adapter must release its preview and a scoped field cannot replace the live callback by a draft', () => {
  const got = check(
    {
      'studio/features/preview-stage.ts': 'export function tuneAll(){}',
      'studio/features/held-size.ts': "import {tuneAll} from './preview-stage'; const a={frame:'tuned',draw:v=>tuneAll(v),settle:async()=>{},undraw:()=>{}};",
      'studio/features/units-header.tsx': 'const field=<NumberField value={x} onChange={v=>draft.set(v)} onEnd={write}/>;',
    },
    true,
  );
  assert.equal(got.length, 2);
  assert.match(got[0]!, /settle/);
});

test('custom responders must preview edits and cannot write from a spread move handler', () => {
  const files = {
    'studio/features/custom.tsx': `const end=()=>rpc('set_param',{}); const a=<View onResponderMove={v=>draft.set(v)} onResponderRelease={end}/>; const b={onResponderMove:v=>rpc('set_param',{}),onResponderRelease:()=>{}};`,
  };
  assert.equal(check(files, true).length, 1);
  assert.equal(check(files).length, 1);
});
