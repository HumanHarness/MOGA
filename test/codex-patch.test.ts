// What Codex's patch leaves in a composition (agent/codex-patch.ts): an unreadable one is put back as it was, whatever
// the patch did, and what reads stays. The walks patch at random and ask for exactly the text before. A failure prints
// its seed; SEED=7 node scripts/tests.ts fast test/codex-patch.test.ts walks one again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { heldBefore, landed, unpatched, type PatchChange } from '../agent/codex-patch.ts';
import { seeded } from './large-project.ts';

const film = (words: string) => `import { Composition, Text } from 'moga';

export default function Film() {
  return (
    <Composition width={1920} height={1080} fps={30} duration="5s">
      <Text id="title" text="${words}" />
    </Composition>
  );
}
`;
const BROKEN = film('hi').replace(' />', '>');

/** The hunks of git diff, which are what Codex gives. */
function diffOf(before: string, after: string, context: number): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-diff-'));
  const [a, b] = [path.join(dir, 'a'), path.join(dir, 'b')];
  fs.writeFileSync(a, before);
  fs.writeFileSync(b, after);
  let out = '';
  try {
    execFileSync('git', ['diff', '--no-index', `-U${context}`, a, b], { encoding: 'utf8' });
  } catch (e) {
    out = (e as { stdout: string }).stdout;
  }
  fs.rmSync(dir, { recursive: true });
  return out.slice(Math.max(0, out.indexOf('@@')));
}

function project(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-patch-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const at = (name: string) => path.join(dir, 'compositions', name);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(at(name)), { recursive: true });
    fs.writeFileSync(at(name), text);
  }
  const now = () => {
    const names = fs.readdirSync(path.join(dir, 'compositions'), { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.tsx'));
    return Object.fromEntries(names.map((n) => [n.split(path.sep).join('/'), fs.readFileSync(at(n), 'utf8')]));
  };
  return { dir, at, now };
}

test('a diff undone gives the text before it, over random texts and edits', () => {
  const walk = (seed: number) => {
    const random = seeded(seed);
    const upTo = (n: number) => Math.floor(random() * n);
    // few different lines, so a wrong place still looks right
    const line = () => ['', '  <Text />', '-a', '+b', '@@ -1 +1 @@', '\\ x', 'c'][upTo(7)]!;
    const text = Array.from({ length: upTo(14) }, line);
    const next = [...text];
    for (let i = 0; i <= upTo(4); i++) next.splice(upTo(next.length + 1), upTo(3), ...Array.from({ length: upTo(3) }, line));
    // one in three ends without a line's end
    const [before, after] = [text, next].map((l) =>
      l
        .map((x) => `${x}\n`)
        .join('')
        .slice(0, upTo(3) ? undefined : -1),
    );
    if (before === after) return;
    const diff = diffOf(before!, after!, upTo(4));
    assert.equal(unpatched(after!, diff), before, `SEED=${seed}`);
    // written over since: not undone into something nobody wrote
    assert.notEqual(unpatched(`x\n${after}`, diff), before, `SEED=${seed}`);
  };
  if (process.env.SEED) return walk(Number(process.env.SEED));
  for (let seed = 1789; seed < 1909; seed++) walk(seed);
});

test('a composition a patch leaves unreadable is as it was before, and Codex is told where', () => {
  const cases: { name: string; before: Record<string, string>; change: (p: ReturnType<typeof project>) => PatchChange; left: Record<string, string> }[] = [
    {
      name: 'updated',
      before: { 'a.tsx': film('hi') },
      left: { 'a.tsx': BROKEN },
      change: (p) => ({ path: p.at('a.tsx'), kind: { type: 'update', move_path: null }, diff: diffOf(film('hi'), BROKEN, 3) }),
    },
    {
      name: 'a part of one updated',
      before: { 'a/part.tsx': film('hi') },
      left: { 'a/part.tsx': BROKEN },
      change: (p) => ({ path: p.at('a/part.tsx'), kind: { type: 'update', move_path: null }, diff: diffOf(film('hi'), BROKEN, 3) }),
    },
    { name: 'added', before: {}, left: { 'new.tsx': BROKEN }, change: (p) => ({ path: p.at('new.tsx'), kind: { type: 'add' }, diff: BROKEN }) },
    {
      name: 'added over one that is there',
      before: { 'a.tsx': film('hi') },
      left: { 'a.tsx': BROKEN },
      change: (p) => ({ path: p.at('a.tsx'), kind: { type: 'add' }, diff: BROKEN }),
    },
    {
      name: 'moved',
      before: { 'a.tsx': film('hi') },
      left: { 'b.tsx': BROKEN },
      change: (p) => ({ path: p.at('a.tsx'), kind: { type: 'update', move_path: p.at('b.tsx') }, diff: diffOf(film('hi'), BROKEN, 3) }),
    },
    {
      name: 'moved over one that is there',
      before: { 'a.tsx': film('hi'), 'b.tsx': film('mine') },
      left: { 'b.tsx': BROKEN },
      change: (p) => ({ path: p.at('a.tsx'), kind: { type: 'update', move_path: p.at('b.tsx') }, diff: diffOf(film('hi'), BROKEN, 3) }),
    },
  ];
  for (const c of cases) {
    const p = project(c.before);
    const change = c.change(p);
    const held = heldBefore(p.dir, [change]);
    for (const n of Object.keys(c.before)) fs.rmSync(p.at(n));
    for (const [n, text] of Object.entries(c.left)) fs.writeFileSync(p.at(n), text);
    const { wrote, refused } = landed(p.dir, [change], held);
    assert.deepEqual(p.now(), c.before, c.name);
    assert.deepEqual(wrote, [], c.name);
    assert.match(refused.join(), /would not read as a (composition|component), so nothing changed:\n- line \d+, column \d+/, c.name);
  }
});

test('what reads stays, and a broken one that cannot be put back is left and said so', () => {
  const p = project({ 'a.tsx': film('new'), 'b.tsx': BROKEN });
  fs.writeFileSync(path.join(p.dir, 'notes.md'), '<');
  const good: PatchChange = { path: 'compositions/a.tsx', kind: { type: 'update' }, diff: diffOf(film('hi'), film('new'), 3) };
  const other: PatchChange = { path: 'notes.md', kind: { type: 'add' }, diff: '<' };
  // somebody wrote b.tsx again after the patch: its diff does not fit
  const stale: PatchChange = { path: 'compositions/b.tsx', kind: { type: 'update' }, diff: diffOf(film('x'), film('y'), 3) };
  const was = p.now();
  const { wrote, refused } = landed(p.dir, [good, other, stale], new Map());
  assert.deepEqual(p.now(), was);
  assert.deepEqual(wrote, ['compositions/a.tsx', 'notes.md', 'compositions/b.tsx']);
  assert.match(refused.join(), /could not be put back; fix it now/);
});
