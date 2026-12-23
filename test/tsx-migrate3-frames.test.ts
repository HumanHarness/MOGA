// The 2.0 → 3.0 step draws the same pictures (core/tsx-migrate.ts migrateTree3, docs/decisions/tsx-format.md#versions):
// each case of the step's space, drawn by the engine of format 2.0 as written and by today's engine once migrated,
// gives the same pixels. The display lists are not compared: a migrated text carries the anchor 3.0 reads, so its
// items say the same place another way. Needs both engines built, so it is run by hand:
//   git worktree add /tmp/moga-2.0 <the commit before format 3.0>
//   (cd /tmp/moga-2.0/engine && cargo build --release --bin moga-gpu)
//   (cd engine && cargo build --release --bin moga-gpu)
//   MOGA_2=/tmp/moga-2.0 node --test test/tsx-migrate3-frames.test.ts
// MOGA_GPU_2 names another build of 2.0's moga-gpu, MOGA_GPU another of today's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';
import { migrateTree3 } from '../core/tsx-migrate.ts';
import { engineBinary } from '../ops/engine-render.ts';

const now = engineBinary();
const old = process.env.MOGA_2 ?? '';
const then = process.env.MOGA_GPU_2 ?? path.join(old, 'engine/target/release/moga-gpu');
const skip = !fs.existsSync(now) ? `no ${now}` : !old || !fs.existsSync(then) ? 'MOGA_2 names no checkout of format 2.0 with its engine built' : false;

const comp = (body: string) =>
  `export default (\n  <Composition id="c" width={480} height={270} fps={10} duration={1} background="#000">\n${body}\n  </Composition>\n);\n`;

/** The first frame of `file` drawn by `bin`, as RGBA. */
function drawn(bin: string, file: string, out: string): Buffer {
  fs.mkdirSync(out, { recursive: true });
  const r = spawnSync(bin, ['--source', file, '--from', '0', '--to', '0', '--out', out, '--device-fonts'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${file}: ${r.stderr.slice(0, 600)}`);
  return PNG.sync.read(fs.readFileSync(path.join(out, '00000.png'))).data;
}

const word = `font="DejaVu Sans" size={28} color="#fff"`;
/** The step's space: a text with each align, on one line and on several, with and without a width or an anchor of
 * its own, along a path, turned and scaled, in a row, outlined, and where one id is several texts of different sizes: a
 * text's units, a repeat's copies, two groups holding the same id. */
const CASES: Record<string, string> = {
  left: `<Text id="t" text="Left words" x={240} y={60} align="left" ${word} />`,
  right: `<Text id="t" text="Right words" x={240} y={60} align="right" ${word} />`,
  center: `<Text id="t" text="Centre" x={240} y={60} align="center" ${word} />`,
  'two-lines-left': `<Text id="t" text={"Two\\nlines here"} x={240} y={120} align="left" ${word} />`,
  'two-lines-right': `<Text id="t" text={"Two\\nlines here"} x={240} y={120} align="right" ${word} />`,
  boxed: `<Text id="t" text="Boxed" x={240} y={60} w={300} align="left" ${word} />`,
  anchored: `<Text id="t" text="Anchored" x={240} y={60} anchorX={0} align="right" ${word} />`,
  turned: `<Text id="t" text="Turned" x={240} y={120} rotate={30} scale={1.5} align="left" ${word} />`,
  keyed: `<Text id="t" text="Moving" x={[{ at: 0, value: 100 }, { at: 1, value: 300 }]} y={60} align="right" ${word} />`,
  'on-a-path': `<Layer id="l"><Path id="line" d="M40 200 L440 120" /><Text id="t" text="Along" path={ref("line")} align="left" ${word} /><Draw id="draw" in={[ref("t")]} /><Output id="out" in={ref("draw")} /></Layer>`,
  row: `<Row id="r" x={240} y={120} gap={8}><Rect id="a" w={40} h={20} fill="#f80" /><Text id="t" text="In a row" align="left" ${word} /></Row>`,
  outline: `<Outline id="o" fill="#fff"><Text id="t" text="Outlined" x={240} y={120} align="right" ${word} /></Outline>`,
  'group-scaled': `<Group id="g" x={20} scale={0.8}><Text id="t" text={"Several\\nlines"} x={240} y={120} align="right" ${word} /></Group>`,
  'units-source': `<Units id="u" split="words"><Text id="src" text={"Hi longerword\\nx"} align="left" x={240} y={120} ${word} /><Text id="t" /></Units>`,
  'units-each': `<Units id="u" split="words"><Text id="src" text="Hi longerword x" x={240} y={120} ${word} /><Text id="t" align="left" /></Units>`,
  'units-both': `<Units id="u" split="chars"><Text id="src" text={"Hi longerword\\nx"} align="right" x={240} y={120} ${word} /><Text id="t" align="right" /></Units>`,
  'units-word': `<Units id="u" split="words"><Text id="src" text="Hi longerword x" x={240} y={120} ${word} /><Text id="t" text={"a\\nbcd"} align="left" ${word} /></Units>`,
  'same-id': `<Group id="a"><Text id="t" text={"Two\\nlines"} x={120} y={120} align="left" ${word} /></Group><Group id="b"><Text id="t" text={"Two much wider\\nlines"} x={300} y={120} align="left" ${word} /></Group>`,
  repeat: `<Repeat id="r" count={3} gapY={60} x={240} y={135}><Text id="t" text={"Two\\nlines"} size={(t, p) => 14 + 10 * p.i} align="left" font="DejaVu Sans" color="#fff" /></Repeat>`,
};

/** Random texts: each attribute the step reads or leaves, over each other and in a group, a turned group, a row, a column,
 * an outline, a repeat whose copies differ in size, the source or the unit of a `<Units>`, or two groups of one id. SEED and COUNT pick others and more. */
function random(count: number, seed: number): Record<string, string> {
  let s = seed >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T>(from: readonly T[]) => from[Math.floor(r() * from.length)]!;
  const out: Record<string, string> = {};
  for (let k = 0; k < count; k++) {
    const t = [
      pick([`text="One line"`, `text={"Two\\nlines here"}`, `text={"Three\\nlines\\nof words"}`, `text={"Braced"}`]),
      pick(['', `align="left"`, `align="right"`, `align="center"`, `align={"left"}`]),
      pick(['', '', '', `w={260}`]),
      pick(['', '', '', `anchorX={0}`, `anchorX={(t) => 30 * t}`]),
      pick(['', '', `rotate={${pick([-35, 20, 90])}}`]),
      pick(['', '', `scale={${pick([0.6, 1.4])}}`]),
      pick(['', '', `split="chars" unitY={[{ at: 0, value: 12 }, { at: 1, value: 0 }]}`]),
      pick(['', `lineHeight={1.6}`]),
    ].join(' ');
    const at = pick([`x={240} y={130}`, `x={[{ at: 0, value: 180 }, { at: 1, value: 300 }]} y={130}`]);
    const text = `<Text id="t" ${t} ${at} ${word} />`;
    const placed = `<Text id="t" ${t} ${word} />`;
    const align = pick(['', `align="left"`, `align="right"`, `align="center"`]);
    const other = `<Text id="t" text=${pick([`"A single longer line"`, `{"i\\nmmmm"}`, `{"wide first line\\nx"}`])} ${align} x={240} y={210} ${word} />`;
    const split = pick(['chars', 'words', 'lines']);
    out[`random-${seed}-${k}`] = pick([
      text,
      text,
      `<Group id="g" x={${pick([-30, 25])}} scale={${pick([0.7, 1.2])}}>${text}</Group>`,
      `<Group id="g" x={90} y={-20} rotate={15}>${text}</Group>`,
      `<Row id="r" x={240} y={130} gap={8}><Rect id="a" w={40} h={20} fill="#f80" />${placed}</Row>`,
      `<Column id="r" x={240} y={130} gap={8}><Rect id="a" w={40} h={20} fill="#f80" />${placed}</Column>`,
      `<Outline id="o" fill="#fff">${text}</Outline>`,
      `<Units id="u" split="${split}">${text.replace('id="t"', 'id="src"')}<Text id="t" ${align} /></Units>`,
      `<Units id="u" split="${split}"><Text id="src" text={"Hi longerword\\nx"} ${align} x={240} y={130} ${word} />${placed}</Units>`,
      `<Repeat id="r" count={3} gapY={70} x={240} y={135}>${placed.replace('size={28}', 'size={(t, p) => 14 + 8 * p.i}')}</Repeat>`,
      `<Group id="a">${text}</Group><Group id="b">${other}</Group>`,
    ]);
  }
  return out;
}

test('every case of the 2.0 → 3.0 step draws the same picture in both formats', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-migrate3-'));
  const differ: string[] = [];
  try {
    for (const [name, body] of Object.entries({ ...CASES, ...random(Number(process.env.COUNT ?? 60), Number(process.env.SEED ?? 1)) })) {
      const src = comp(`    ${body}`);
      const a = path.join(dir, `${name}.tsx`);
      const b = path.join(dir, `${name}-3.tsx`);
      fs.writeFileSync(a, src);
      // the same text whoever moves it, and nothing left to move: two devices that open one project agree
      const moved = printTree(migrateTree3(parseTsx(src)).tree);
      assert.equal(printTree(migrateTree3(parseTsx(moved)).tree), moved, name);
      fs.writeFileSync(b, moved);
      const x = drawn(then, a, path.join(dir, name));
      const y = drawn(now, b, path.join(dir, `${name}-3`));
      let worst = 0;
      for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(x[i]! - y[i]!));
      if (worst > 1) differ.push(`${name}: off by ${worst}: ${body}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(differ, []);
});
