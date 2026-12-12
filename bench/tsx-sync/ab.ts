// A/B: four ways to sync a TSX composition file edited on two copies at once, run on the same scenarios.
//   lww    the whole file, the later write wins (how components' source syncs today, sync.md#kinds)
//   diff3  a line-based three-way merge against the last agreed version (git merge-file); a conflict falls back to lww
//   yjs    the text as a CRDT (Y.Text), each copy's edit applied as a character diff
//   struct parse, diff by element id and attribute, apply as splices, print canonically: run through the room
//          protocol live sync has today (one copy's change applied first; the other copy rebases its edit on it)
// Usage: node ab.ts [--verbose]
import * as Y from 'yjs';
import { merge as diff3merge } from 'node-diff3';
import fastDiff from 'fast-diff';
import { model, diff, apply, fmt, toJson, print } from './codec.ts';
import * as SP from '../../core/sync-patch.ts';

const verbose = process.argv.includes('--verbose');

const BASE = await fmt(`import Badge from './parts/badge.tsx';

export default (
  <Composition id="badges" width={1280} height={720} fps={30} duration={4} background="#f8f6fc">
    <Badge id="a" x={260} y={320} size={70} color="#6b4f8a" label="steady" />
    <Badge
      id="b"
      x={640}
      y={320}
      size={[
        { at: 0, value: 40 },
        { at: 1.2, value: 100 },
      ]}
      spin={60}
      color="#c94f6d"
      label="keyed"
    />
    <Badge id="c" x={1020} y={320} size={(t) => 70 + 15 * sin(t * 3)} spin={-30} color="#3f8f6b" label="computed" />
    <Group id="g" x={0} y={0}>
      <Text id="t1" text="hello" size={40} />
    </Group>
  </Composition>
);
`);

const rep = (s: string, a: string, b: string) => {
  if (!s.includes(a)) throw new Error(`not found: ${a}`);
  return s.replace(a, b);
};
const attr = (text: string, el: string, name: string) => model(text).els.get(el)?.attrs.get(name)?.src.replace(/\s+/g, '');
const has = (text: string, el: string) => model(text).els.has(el);

type Scenario = {
  name: string;
  a: (s: string) => Promise<string> | string;
  b: (s: string) => Promise<string> | string;
  check: (t: string) => string[];
};
const want = (cond: boolean, msg: string) => (cond ? [] : [msg]);

const scenarios: Scenario[] = [
  {
    name: '1 同一行、同一元素的不同参数（A 改颜色，B 改大小）',
    a: (s) => rep(s, 'color="#6b4f8a"', 'color="#ff0000"'),
    b: (s) => rep(s, 'size={70} color="#6b4f8a"', 'size={90} color="#6b4f8a"'),
    check: (t) => [...want(attr(t, 'badges/a', 'color') === '"#ff0000"', 'A 的颜色丢了'), ...want(attr(t, 'badges/a', 'size') === '{90}', 'B 的大小丢了')],
  },
  {
    name: '2 加关键帧 vs 改同一元素另一参数',
    a: (s) => rep(s, '{ at: 1.2, value: 100 },', '{ at: 1.2, value: 100 },\n        { at: 2, value: 60 },'),
    b: (s) => rep(s, 'spin={60}', 'spin={120}'),
    check: (t) => [
      ...want(!!attr(t, 'badges/b', 'size')?.includes('at:2,value:60'), 'A 的关键帧丢了'),
      ...want(attr(t, 'badges/b', 'spin') === '{120}', 'B 的 spin 丢了'),
    ],
  },
  {
    name: '3 AI 重排一个元素的写法并改文字，人同时拖它的 x',
    a: (s) =>
      rep(
        s,
        `<Badge id="c" x={1020} y={320} size={(t) => 70 + 15 * sin(t * 3)} spin={-30} color="#3f8f6b" label="computed" />`,
        `<Badge\n      id="c"\n      label="wave"\n      color="#3f8f6b"\n      x={1020}\n      y={320}\n      spin={-30}\n      size={(t) => 70 + 15 * sin(t * 3)}\n    />`,
      ),
    b: (s) => rep(s, 'x={1020}', 'x={1000}'),
    check: (t) => [...want(attr(t, 'badges/c', 'label') === '"wave"', 'AI 改的文字丢了'), ...want(attr(t, 'badges/c', 'x') === '{1000}', '人拖的 x 丢了')],
  },
  {
    name: '4 两边各在同一位置加一个元素',
    a: (s) => rep(s, '    <Group id="g"', '    <Text id="d" text="from A" size={30} />\n    <Group id="g"'),
    b: (s) => rep(s, '    <Group id="g"', '    <Text id="e" text="from B" size={30} />\n    <Group id="g"'),
    check: (t) => [...want(has(t, 'badges/d'), 'A 加的元素丢了'), ...want(has(t, 'badges/e'), 'B 加的元素丢了')],
  },
  {
    name: '5 A 删元素，B 改它的参数',
    a: (s) => rep(s, /\n    <Badge id="c"[^\n]*/.exec(s)![0], ''),
    b: (s) => rep(s, 'spin={-30}', 'spin={-90}'),
    // either outcome is acceptable when said; what is not is a half element or a broken file
    check: (t) => want(!has(t, 'badges/c') || attr(t, 'badges/c', 'spin') === '{-90}', '残缺元素'),
  },
  {
    name: '6 同一个值两边都改（真冲突，后到的赢）',
    a: (s) => rep(s, 'x={260}', 'x={300}'),
    b: (s) => rep(s, 'x={260}', 'x={320}'),
    check: (t) => want(['{300}', '{320}'].includes(attr(t, 'badges/a', 'x') ?? ''), `值变成了 ${attr(t, 'badges/a', 'x')}，两边都没写过`),
  },
  {
    name: '7 同一表达式里两处数字各改一处',
    a: (s) => rep(s, '70 + 15 *', '70 + 20 *'),
    b: (s) => rep(s, 'sin(t * 3)', 'sin(t * 4)'),
    check: (t) => {
      const v = attr(t, 'badges/c', 'size') ?? '';
      return want(['{(t)=>70+20*sin(t*3)}', '{(t)=>70+15*sin(t*4)}', '{(t)=>70+20*sin(t*4)}'].includes(v), `表达式成了 ${v}`);
    },
  },
  {
    name: '8 A 在元素上方加注释，B 改它的颜色',
    a: (s) => rep(s, '    <Badge\n      id="b"', '    // the keyed one: keep it centred\n    <Badge\n      id="b"'),
    b: (s) => rep(s, 'color="#c94f6d"', 'color="#000000"'),
    check: (t) => [...want(t.includes('// the keyed one'), 'A 的注释丢了'), ...want(attr(t, 'badges/b', 'color') === '"#000000"', 'B 的颜色丢了')],
  },
  {
    name: '9 AI 用另一种排版重写整份文件并改 b 的文字，人改 a 的 x',
    a: async (s) => (await import('prettier')).format(rep(s, 'label="keyed"', 'label="hero"'), { parser: 'typescript', printWidth: 60 }),
    b: (s) => rep(s, 'x={260}', 'x={200}'),
    check: (t) => [...want(attr(t, 'badges/b', 'label') === '"hero"', 'AI 的改动丢了'), ...want(attr(t, 'badges/a', 'x') === '{200}', '人的改动丢了')],
  },
  {
    name: '10 离线各改五处（不同元素，其中一处同元素不同参数）',
    a: (s) =>
      rep(
        rep(rep(rep(rep(s, 'x={260}', 'x={210}'), 'spin={60}', 'spin={10}'), 'label="computed"', 'label="c2"'), 'text="hello"', 'text="hi"'),
        'fps={30}',
        'fps={60}',
      ),
    b: (s) =>
      rep(
        rep(
          rep(rep(rep(s, 'y={320} size={70}', 'y={300} size={70}'), 'label="keyed"', 'label="k2"'), 'spin={-30}', 'spin={-31}'),
          'size={40} />',
          'size={44} />',
        ),
        'width={1280}',
        'width={1920}',
      ),
    check: (t) => {
      const exp: [string, string, string][] = [
        ['badges/a', 'x', '{210}'],
        ['badges/b', 'spin', '{10}'],
        ['badges/c', 'label', '"c2"'],
        ['badges/g/t1', 'text', '"hi"'],
        ['badges', 'fps', '{60}'],
        ['badges/a', 'y', '{300}'],
        ['badges/b', 'label', '"k2"'],
        ['badges/c', 'spin', '{-31}'],
        ['badges/g/t1', 'size', '{44}'],
        ['badges', 'width', '{1920}'],
      ];
      const lost = exp.filter(([e, n, v]) => attr(t, e, n) !== v).length;
      return lost ? [`10 处里丢了 ${lost} 处`] : [];
    },
  },
  {
    name: '11 A 把 a 挪到 c 后面（改顺序），B 改 a 的颜色',
    a: (s) => {
      const line = /\n    <Badge id="a"[^\n]*/.exec(s)![0];
      const c = /\n    <Badge id="c"[^\n]*/.exec(s)![0];
      return rep(rep(s, line, ''), c, c + line);
    },
    b: (s) => rep(s, 'color="#6b4f8a"', 'color="#00ff00"'),
    check: (t) => {
      const kids = model(t).order.filter((q) => model(t).els.get(q)!.parent === 'badges');
      return [
        ...want(kids.indexOf('badges/a') > kids.indexOf('badges/c'), 'A 的挪动丢了'),
        ...want(attr(t, 'badges/a', 'color') === '"#00ff00"', 'B 的颜色丢了'),
      ];
    },
  },
  {
    name: '12 两边同时把同一个元素挪到不同位置',
    a: (s) => {
      const line = /\n    <Badge id="a"[^\n]*/.exec(s)![0];
      const c = /\n    <Badge id="c"[^\n]*/.exec(s)![0];
      return rep(rep(s, line, ''), c, c + line);
    },
    b: (s) => {
      const line = /\n    <Badge id="a"[^\n]*/.exec(s)![0];
      return rep(rep(s, line, ''), '\n    </Group>', '\n    </Group>' + line);
    },
    check: (t) => want(model(t).order.filter((q) => q === 'badges/a').length === 1, 'a 出现了不止一次或消失'),
  },
];

// ---- the four strategies; each answers the text every copy ends with (several when they disagree)
async function lww(base: string, a: string, b: string) {
  return { finals: [b], conflicts: 0 };
}
async function line3(base: string, a: string, b: string) {
  const r = diff3merge(a.split('\n'), base.split('\n'), b.split('\n'));
  return r.conflict ? { finals: [b], conflicts: 1 } : { finals: [r.result.join('\n')], conflicts: 0 };
}
function ytext(base: string) {
  const d = new Y.Doc();
  d.getText('t').insert(0, base);
  return d;
}
function yedit(doc: Y.Doc, to: string) {
  const t = doc.getText('t');
  let i = 0;
  for (const [op, s] of fastDiff(t.toString(), to)) {
    if (op === 0) i += s.length;
    else if (op === -1) t.delete(i, s.length);
    else {
      t.insert(i, s);
      i += s.length;
    }
  }
}
async function yjs(base: string, a: string, b: string) {
  const d0 = ytext(base);
  const st = Y.encodeStateAsUpdate(d0);
  const da = new Y.Doc(),
    db = new Y.Doc();
  Y.applyUpdate(da, st);
  Y.applyUpdate(db, st);
  yedit(da, a);
  yedit(db, b);
  const ua = Y.encodeStateAsUpdate(da),
    ub = Y.encodeStateAsUpdate(db);
  Y.applyUpdate(da, ub);
  Y.applyUpdate(db, ua);
  return {
    finals: [da.getText('t').toString(), db.getText('t').toString()],
    conflicts: 0,
  };
}
// The room protocol of today (sync.md#room, #offline) with the TSX codec in place of JSON's: A's change lands first;
// copy B, still holding its edit, takes the room's file and puts what it changed since the shadow on top (as
// applyRemote does), then sends what differs from the new shadow; every write is printed canonically.
async function struct(base: string, a0: string, b0: string) {
  const a = await fmt(a0),
    b = await fmt(b0);
  const dA = diff(model(base), model(a));
  const room1 = await fmt(apply(base, dA).text);
  const mineB = diff(model(base), model(b)); // what B changed since it last agreed with the room
  const r = apply(room1, mineB); // B's own changes on top of the room's
  const diskB = await fmt(r.text);
  const dB = diff(model(room1), model(diskB));
  const room2 = await fmt(apply(room1, dB).text);
  const copyA2 = await fmt(apply(a, dB).text);
  return {
    finals: [room2, copyA2, diskB],
    conflicts: 0,
    dropped: r.dropped.length,
  };
}

async function json(base: string, a0: string, b0: string) {
  const B = toJson(base),
    A = toJson(await fmt(a0)),
    Bb = toJson(await fmt(b0));
  const dA = SP.diff('f', B, A);
  const room1 = structuredClone(B);
  const files = { f: room1 };
  SP.applyAll(files, dA);
  const mineB = SP.diff('f', B, Bb);
  const diskB = { f: structuredClone(files.f) };
  SP.applyAll(diskB, mineB);
  const dB = SP.diff('f', files.f, diskB.f);
  SP.applyAll(files, dB);
  const copyA = { f: structuredClone(A) };
  SP.applyAll(copyA, dB);
  return {
    finals: [await print(files.f as any), await print(copyA.f as any), await print(diskB.f as any)],
    conflicts: 0,
  };
}

const strategies = { lww, diff3: line3, yjs, struct, json } as const;
const rows: string[] = [];
const score: Record<string, number> = {};
for (const sc of scenarios) {
  const a = await sc.a(BASE),
    b = await sc.b(BASE);
  const cells: string[] = [];
  for (const [name, f] of Object.entries(strategies)) {
    const r = await f(BASE, a, b);
    const same = r.finals.every((x) => x === r.finals[0]);
    const t = r.finals[0];
    const parses = model(t).errors === 0;
    const problems = [...(same ? [] : ['副本不一致']), ...(parses ? sc.check(t) : ['文件解析失败'])];
    if (!problems.length) score[name] = (score[name] ?? 0) + 1;
    cells.push(problems.length ? `✗ ${problems.join('；')}${r.conflicts ? '（行冲突）' : ''}` : `✓${r.conflicts ? '（行冲突）' : ''}`);
    if (verbose && name !== 'lww') console.log(`--- ${sc.name} / ${name}\n${t}`);
  }
  rows.push(`| ${sc.name} | ${cells.join(' | ')} |`);
}
console.log(
  `| 场景 | ${Object.keys(strategies).join(' | ')} |\n|---|${Object.keys(strategies)
    .map(() => '---')
    .join('|')}|`,
);
console.log(rows.join('\n'));
console.log(
  `| 通过 | ${Object.keys(strategies)
    .map((k) => `${score[k] ?? 0}/${scenarios.length}`)
    .join(' | ')} |`,
);

// cost: parse and a full diff + apply on the largest converted composition
import { readFileSync } from 'node:fs';
const big = process.env.BIG ? readFileSync(process.env.BIG, 'utf8') : null;
if (big) {
  let t0 = performance.now();
  for (let i = 0; i < 20; i++) model(big);
  const parse = (performance.now() - t0) / 20;
  const edited = big.replace(/x=\{(\d+)\}/, (_, n) => `x={${+n + 1}}`);
  t0 = performance.now();
  const d = diff(model(big), model(edited));
  const out = apply(big, d).text;
  const da = performance.now() - t0;
  console.log(
    `\n大文件 ${(big.length / 1024).toFixed(0)} KB, ${model(big).order.length} 个元素：解析 ${parse.toFixed(1)} ms，一次 diff+apply ${da.toFixed(1)} ms，改动 ${d.length} 条，结果一致 ${out === edited}`,
  );
}
