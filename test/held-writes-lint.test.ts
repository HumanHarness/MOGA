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

const size = `
  import { held as hand, picture } from './held-stage';
  import { rpc as send } from '../api';
  const adapter = () => picture({
    key: 'width', doc: () => 10, draw: v => ({ card: { width: v } }),
    write: v => send('set_param', {value:v}), drop() {}, undraw() {}
  });
  export const holdWidth = v => hand().hold(adapter(), v);
  export const finish = () => hand().commit('width');
`;

test('a picture adapter may defer its write to the shared holder, regardless of file name', () => {
  const files = {
    'studio/features/size.ts': size,
    'studio/features/a.tsx': "import {holdWidth, finish} from './size'; const a=<Slider onChange={holdWidth} onEnd={finish}/>;",
  };
  assert.deepEqual(check(files), []);
  assert.deepEqual(check(files, true), []);
});

test('the stage and holder are private even through aliases, namespaces, re-exports and held-* file names', () => {
  const files = {
    'studio/features/held-stage.ts': "import { holder } from './held-value'; import { tune, untune } from './preview-stage';",
    'studio/features/preview-stage.ts': "post({type:'tune',tune:over})",
    'studio/features/a.ts': "import { st } from './preview-stage'",
  };
  assert.deepEqual(check(files), []);
  for (const text of [
    "import {tune as show} from './preview-stage'; register(show)",
    "import * as stage from './preview-stage'; stage.tuneAll({})",
    "export {untune as done} from './preview-stage.ts'",
    "export * from './preview-stage'",
    "import {stageTune} from './stage-tune'",
    "const stage = await import('./preview-stage')",
    "import { holder as make } from './held-value'; make()",
    "import { mappingDraft as draft } from './held-mapping'; draft.set(next)",
    "export { saveMapping } from './held-mapping'",
    "import { offstage } from './held-stage'",
    "import { overlay } from './held-stage'",
    "post({type:'tune', tune:next})",
    "post({type:'load', tune:next})",
  ]) {
    const got = check({ ...files, 'studio/features/held-fake.ts': text });
    assert.equal(got.length, 1, text);
    assert.match(got[0]!, /held-fake/);
  }
});

test('a mapping can preview across seeks but its write must wait for release', () => {
  const file = 'studio/features/graph-focus.tsx';
  const edit = "import {mapping as map} from './held-stage'; const a=<Slider onChange={map.hold} onEnd={map.commit}/>;";
  assert.deepEqual(check({ [file]: edit }), []);
  assert.deepEqual(check({ [file]: edit }, true), []);
  assert.match(check({ [file]: edit.replace('map.hold', 'map.commit') }).join(' '), /held commit/);
});

test('renaming a writer to hold, using a fake hand or importing a no-op never counts as a live preview', () => {
  for (const fn of ["rpc('set_param', {v})", 'draft.set(v)', 'other().hold(adapter,v)']) {
    const files = {
      'studio/features/held-fake.ts': 'export const holdWidth = v => ' + fn,
      'studio/features/a.tsx': "import {holdWidth} from './held-fake'; const a=<NumberField onChange={holdWidth} />;",
    };
    assert.equal(check(files, true).length, 1, fn);
    assert.equal(check(files).length, fn.startsWith('rpc') ? 1 : 0, fn);
  }
});

test('move cannot commit through a helper or write through an adapter callback', () => {
  const files = {
    'studio/features/held-size.ts': size,
    'studio/features/a.tsx': "import {holdWidth, finish} from './held-size'; const a=<Slider onChange={v=>{holdWidth(v); finish()}} />;",
  };
  assert.match(check(files).join(' '), /held commit/);
  for (const prop of ['draw', 'doc', 'drop', 'undraw', 'refresh']) {
    const edit = "import {picture} from './held-stage'; import {rpc as send} from '../api'; const a=picture({" + prop + ": () => send('put_token', {})});";
    assert.match(check({ 'studio/features/held-size.ts': edit }).join(' '), /put_token/, prop);
  }
});

test('a real preview cannot be followed by a second direct write on release', () => {
  const files = {
    'studio/features/size.ts': size,
    'studio/features/a.tsx': "import {holdWidth} from './size'; const a=<Slider onChange={holdWidth} onEnd={v=>rpc('set_param',{v})}/>;",
  };
  assert.match(check(files, true).join(' '), /commit its held value/);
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
  assert.match(bad.join(' '), /picture.*NumberField.*ColorValue/);
});

test('a numeric control must reach its preview even when its neighbours already do', () => {
  const findings = check(
    {
      'studio/features/held-a.ts': size,
      'studio/features/size.tsx':
        "import {holdWidth as hold} from './held-a'; const move=(v:number)=>hold(v); const a=<Slider value={w} onChange={move} onEnd={save}/>; const b=<Slider value={h} onChange={v=>draft.set(v)} onEnd={save}/>;",
    },
    true,
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0]!, /Slider/);
});

test('a handwritten adapter and a scoped field cannot replace the live callback by a draft', () => {
  const got = check(
    {
      'studio/features/preview-stage.ts': 'export function tuneAll(){}',
      'studio/features/held-size.ts': "import {tuneAll} from './preview-stage'; const a={frame:'tuned',draw:v=>tuneAll(v),settle:async()=>{},undraw:()=>{}};",
      'studio/features/units-header.tsx': 'const field=<NumberField value={x} onChange={v=>draft.set(v)} onEnd={write}/>;',
    },
    true,
  );
  assert.equal(got.length, 2);
  assert.match(got[0]!, /picture/);
});

test('custom responders must preview edits and cannot write from a spread move handler', () => {
  const files = {
    'studio/features/custom.tsx': `const end=()=>rpc('set_param',{}); const a=<View onResponderMove={v=>draft.set(v)} onResponderRelease={end}/>; const b={onResponderMove:v=>rpc('set_param',{}),onResponderRelease:()=>{}};`,
  };
  assert.equal(check(files, true).length, 1);
  assert.equal(check(files).length, 1);
});

test('spread responders also reject a standalone move write and a draft followed by commit', () => {
  const files = {
    'studio/features/size.ts': size,
    'studio/features/a.tsx': `import {finish} from './size'; import {op as save} from '../api';
      const a={onPointerMove:v=>save('set_param',{v})};
      const b={onResponderMove:v=>draft.set(v),onResponderRelease:finish};`,
  };
  assert.equal(check(files, true).length, 1);
  assert.match(check(files).join(' '), /set_param/);
});

test('a mouse drag cannot write directly on mouse up', () => {
  const file = "const a=<View onMouseMove={v=>draft.set(v)} onMouseUp={v=>rpc('set_param',{v})}/>;";
  assert.match(check({ 'studio/features/custom.tsx': file }, true).join(' '), /commit its held value/);
});

test('a picker release and the blur of a held text field cannot bypass the shared write', () => {
  const files = {
    'studio/features/size.ts': size,
    'studio/features/edit.tsx': `import {holdWidth} from './size';
      const save = v => rpc('set_param',{v});
      const a = <ColorPicker onChange={v=>draft.set(v)} onChangeEnd={save}/>;
      const b = <TextField onChange={holdWidth} onBlur={save}/>;
      const c = <TextField onChange={v=>search.set(v)} onSubmit={searchLibrary}/>;`,
  };
  assert.equal(check(files, true).length, 2);
});

test('a field factory defers only the save callback and a move cannot invoke its end method', () => {
  const field = "import {heldField} from './held-stage'; const f=heldField('k',read,show,v=>({card:{x:v}}),v=>rpc('set_param',{v}));";
  const files = { 'studio/features/c.tsx': field + 'const a=<NumberField onChange={f.move} onEnd={f.end}/>;' };
  assert.deepEqual(check(files), []);
  assert.deepEqual(check(files, true), []);
  assert.match(check({ 'studio/features/c.tsx': field + 'const a=<View onMouseMove={v=>f.end(v)}/>;' }).join(' '), /held commit/);
  assert.match(check({ 'studio/features/c.tsx': field.replace('read,show', "read,v=>rpc('put_token',{v})") }).join(' '), /put_token/);
  assert.match(check({ 'studio/features/c.tsx': field.replace('({card:{x:v}})', '({})') }, true).join(' '), /stage change/);
});

test('a picture must return a change even when a block updates its row', () => {
  for (const draw of ['v=>null', 'v=>draft.set(v)', 'v=>({})', 'v=>{draft.set(v);}', 'v=>{draft.set(v);return null;}']) {
    const file = "import {picture} from './held-stage'; picture({draw:" + draw + '});';
    assert.match(check({ 'studio/features/held-x.ts': file }, true).join(' '), /stage change/);
  }
});

test('a namespaced helper and a renamed control do not hide writes', () => {
  const files = {
    'studio/features/held-other.ts': "import * as api from '../api'; export function save(v) { return api.op('put_token',{v}) }",
    'studio/features/c.tsx':
      "import {Slider as Range} from '../ui/scrub'; import * as other from './held-other'; const a=<Range onChange={v=>other.save(v)}/>;",
  };
  assert.match(check(files).join(' '), /put_token/);
  assert.match(check(files, true).join(' '), /Slider/);
});

test('an edit sent through writeOnRows is known by the operation it names', () => {
  const files = {
    'studio/features/own-writes.ts': "import { rpc } from '../api'; export function writeOnRows(name, input) { return rpc(name, input) }",
    'studio/features/c.tsx':
      "import { writeOnRows } from './own-writes'; const a=<View onPointerMove={v=>writeOnRows('set_param',{v})} onPointerUp={()=>writeOnRows('read_rows',{})}/>;",
  };
  assert.deepEqual(check(files), ['studio/features/c.tsx:1 <View> onPointerMove writes the project while it is held (set_param)']);
  assert.deepEqual(check(files, true), []);
});

test('the move handler cannot choose a write dynamically or pass a handwritten writer to the holder', () => {
  const file = 'studio/features/size.tsx';
  assert.match(check({ [file]: 'const a=<View onPointerMove={v=>rpc(action,v)}/>;' }).join(' '), /dynamic operation/);
  assert.match(check({ [file]: "import {held} from './held-stage';const h=held(); h.hold({doc,draw,write},v);" }, true).join(' '), /picture/);
});

/** Rules on the order the overlay and the stage show an edit. */
const order = (files: Record<string, string>) =>
  checkHeldWrites(
    Object.entries(files).map(([rel, text]) => ({ rel, text })),
    MUTATING,
  )
    .filter((f) => f.rule === 'held/late' || f.rule === 'held/handoff')
    .map((f) => `${f.rule} ${f.file}:${f.line}`);

test('a gesture may not wait for a timer before it holds its value', () => {
  const late = [
    '<View onMouseMove={v => requestAnimationFrame(() => holdWidth(v))}/>',
    '<View onResponderMove={v => window.setTimeout(() => later(v), 0)}/>',
    '<View onWheel={deferred}/>',
    '<Slider onChange={v => setTimeout(() => holdWidth(v), 16)} onEnd={finish}/>',
  ];
  for (const control of late) {
    const c = `import {holdWidth, finish} from './size';\nconst later = v => holdWidth(v);\nconst deferred = v => requestAnimationFrame(() => later(v));\nconst a = ${control};`;
    assert.deepEqual(order({ 'studio/features/size.ts': size, 'studio/features/c.tsx': c }), ['held/late studio/features/c.tsx:4'], control);
  }
  const fine =
    "import {holdWidth, finish} from './size'; const a = <View onMouseMove={v => { holdWidth(v); setTimeout(() => tip.set(true), 400); }} onMouseUp={finish}/>;";
  assert.deepEqual(order({ 'studio/features/size.ts': size, 'studio/features/c.tsx': fine }), []);
  const wheel =
    "import {holdWidth, finish} from './size'; const rest = () => { holdWidth(2); finish(); }; const a = <View onWheel={v => { holdWidth(v); setTimeout(rest, 300); }}/>;";
  assert.deepEqual(order({ 'studio/features/size.ts': size, 'studio/features/c.tsx': wheel }), [], 'a wheel at rest ends its gesture');
});

test('an adapter may not put off its own drawing', () => {
  const file = "import {picture} from './held-stage';\npicture({draw: v => { requestAnimationFrame(() => row.set(v)); return {a:{x:v}}; }});";
  assert.deepEqual(order({ 'studio/features/held-x.ts': file }), ['held/late studio/features/held-x.ts:2']);
});

test('a finished drawing must stay until the stage takes over', () => {
  const file = "import {overlay} from './held-stage'; const path = overlay('pen', save); const view = () => path.draft();";
  assert.deepEqual(order({ 'studio/features/pen-tool.tsx': file }), ['held/handoff studio/features/pen-tool.tsx:1']);
  assert.deepEqual(order({ 'studio/features/pen-tool.tsx': file + 'const rest = () => path.released();' }), []);
});
