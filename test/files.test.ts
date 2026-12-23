// The engines MOGA runs itself read, write and edit files with their own tools, and run commands, without asking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readsOnly, fileTools, globRegex, grepRegex, joinTools } from '../agent/files.ts';
import type { Tools } from '../agent/api-chat.ts';
import type { TurnInput } from '../agent/turn.ts';

const project = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-files-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "demo" }\n');
  return dir;
};
const input = (projectDir: string, more: Partial<TurnInput> = {}): TurnInput => ({
  system: '',
  prompt: '',
  conversation: 'c',
  projectDir,
  repo: process.cwd(),
  ...more,
});

test('a command that only reads in the project is told from one that may write (which waits for the lock)', () => {
  assert.equal(readsOnly('ls'), true);
  assert.equal(readsOnly("find . -type f \\( -iname '*.mp3' -o -iname '*.wav' \\) | head -50; echo ---; ls"), true);
  assert.equal(readsOnly('grep -rn "title" compositions | wc -l'), true);
  assert.equal(readsOnly("echo '--- media ---'; ls -la media 2>/dev/null"), true);
  assert.equal(readsOnly('echo hi > notes.md'), false);
  assert.equal(readsOnly('echo hi 2>/dev/null > notes.md'), false);
  assert.equal(readsOnly("sed -i 's/a/b/' TASTE.md"), false);
  assert.equal(readsOnly('find . -name "*.tmp" -delete'), false);
  assert.equal(readsOnly('find . -exec rm {} \\;'), false);
  assert.equal(readsOnly('ls && rm -rf out'), false);
  assert.equal(readsOnly('cat /etc/passwd'), false);
  assert.equal(readsOnly('cat ../other/secret'), false);
  assert.equal(readsOnly('cat ~/.ssh/id_rsa'), false);
  assert.equal(readsOnly('echo $(rm -rf .)'), false);
  assert.equal(readsOnly('ls `rm x`'), false);
  assert.equal(readsOnly('cat $HOME/.ssh/id_rsa'), false);
  assert.equal(readsOnly('ls & rm x'), false);
  assert.equal(readsOnly('rg --pre ./run.sh x'), false);
  assert.equal(readsOnly('tree -o out.txt'), false);
});

test('the tools read, edit and write project files', async () => {
  const dir = project();
  const tools = fileTools(input(dir), { shell: true });
  const names = (await tools.list()).map((t) => t.name);
  assert.deepEqual(names, ['read', 'write', 'edit', 'ls', 'find', 'grep', 'bash']);
  // where there is no shell (the web version) there is no bash
  assert.ok(!(await fileTools(input(dir)).list()).some((t) => t.name === 'bash'));
  const read = await tools.call('read', { path: 'moga.json' });
  assert.ok(read.ok && read.text.includes('"demo"'));
  const edit = await tools.call('edit', { path: 'moga.json', edits: [{ oldText: '"demo"', newText: '"renamed"' }] });
  assert.ok(edit.ok, edit.text);
  assert.match(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'), /"renamed"/);
  assert.ok((await tools.call('write', { path: 'notes/a.md', content: 'hi' })).ok);
  assert.equal(fs.readFileSync(path.join(dir, 'notes/a.md'), 'utf8'), 'hi');
  // an edit whose text is not there, or not unique, changes nothing
  const twice = await tools.call('edit', { path: 'notes/a.md', edits: [{ oldText: 'nope', newText: 'x' }] });
  assert.equal(twice.ok, false);
  assert.match(twice.text, /not found/);
  assert.equal((await tools.call('ls', {})).text, 'history/\nmoga.json\nnotes/');
  assert.equal((await tools.call('find', { pattern: '**/*.md' })).text, 'notes/a.md');
  assert.equal((await tools.call('grep', { pattern: 'RENAMED', ignoreCase: true })).text, 'moga.json:1: { "name": "renamed" }');
  const long = Array.from({ length: 3000 }, (_, n) => `L ${n + 1}`).join('\n');
  await tools.call('write', { path: 'long.txt', content: long });
  const page = await tools.call('read', { path: 'long.txt', offset: 2999 });
  assert.match(page.text, /2999\tL 2999\n\s+3000\tL 3000$/);
  assert.match((await tools.call('read', { path: 'long.txt' })).text, /read on with offset 2001\]$/);
});

test('globs match the way people write them', () => {
  assert.ok(globRegex('**/*.json').test('moga.json'));
  assert.ok(globRegex('**/*.json').test('compositions/a.json'));
  assert.ok(!globRegex('*.json').test('compositions/a.json'));
  assert.ok(globRegex('assets/*.{png,jpg}').test('assets/x.jpg'));
});

test('a command runs without asking', async () => {
  const dir = project();
  const r = await fileTools(input(dir), { shell: true }).call('bash', { command: 'touch ran && echo done' });
  assert.ok(r.ok && r.text.includes('done'), r.text);
  assert.ok(fs.existsSync(path.join(dir, 'ran')));
});

test('joined tools send each call to its owner, MOGA first on a name clash', async () => {
  const fake = (names: string[], who: string): Tools => ({
    list: async () => names.map((name) => ({ name, inputSchema: {} })),
    call: async (name) => ({ ok: true, text: `${who}:${name}` }),
    close() {},
  });
  const both = joinTools(fake(['lint', 'read'], 'moga'), fake(['read', 'bash'], 'pi'));
  assert.deepEqual(
    (await both.list()).map((t) => t.name),
    ['lint', 'read', 'bash'],
  );
  assert.equal((await both.call('read', {})).text, 'moga:read');
  assert.equal((await both.call('bash', {})).text, 'pi:bash');
});

test('~ in a path is the home folder', async () => {
  const dir = project();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  fs.writeFileSync(path.join(home, 'note.txt'), 'hi\n');
  const name = process.platform === 'win32' ? 'USERPROFILE' : 'HOME'; // what os.homedir() reads
  const prev = process.env[name];
  process.env[name] = home;
  try {
    const tools = fileTools(input(dir, { dirs: [home] }));
    const r = await tools.call('read', { path: '~/note.txt' });
    assert.equal(r.ok, true);
    assert.match(r.text, /hi/);
  } finally {
    if (prev === undefined) delete process.env[name];
    else process.env[name] = prev;
  }
});

test('grep takes the PCRE spellings models write', () => {
  assert.ok(grepRegex('[\\x{4e00}-\\x{9fff}]', false, false).test('闪白'));
  assert.ok(grepRegex('(?i)TODO', false, false).test('a todo'));
  assert.ok(grepRegex('a.b', true, false).test('xa.b') && !grepRegex('a.b', true, false).test('axb'));
  assert.throws(() => grepRegex('(', false, false));
});

test("a write in the project waits for the project's lock, as MOGA's own changes do", async () => {
  const { exclusiveDir } = await import('../ops/history.ts');
  const dir = project();
  const tools = fileTools(input(dir));
  const order: string[] = [];
  const held = exclusiveDir(dir, async () => {
    await new Promise((ok) => setTimeout(ok, 200));
    order.push('change');
  });
  await new Promise((ok) => setTimeout(ok, 20));
  const r = await tools.call('write', { path: 'notes.md', content: 'hi' });
  order.push('write');
  await held;
  assert.equal(r.ok, true);
  assert.deepEqual(order, ['change', 'write']);
  assert.equal(fs.readFileSync(path.join(dir, 'notes.md'), 'utf8'), 'hi');
});

test('a MOGA home file is replaced whole, never left half written', async () => {
  const { writeFileAtomic } = await import('../ops/write-atomic.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-atomic-'));
  const f = path.join(dir, 'settings.json');
  writeFileAtomic(f, '{"a":1}');
  writeFileAtomic(f, '{"a":2}', { mode: 0o600 });
  assert.equal(fs.readFileSync(f, 'utf8'), '{"a":2}');
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('a command that may write waits for the project lock; one that only reads does not', async () => {
  const { exclusiveDir } = await import('../ops/history.ts');
  const dir = project();
  const tools = fileTools(input(dir), { shell: true });
  const order: string[] = [];
  // the change holds the lock until the read is done (however long a shell takes to start), at most 10 s: a read that
  // waited for the lock would come after it
  let readDone = () => {};
  const readSeen = new Promise<void>((ok) => (readDone = ok));
  const held = exclusiveDir(dir, async () => {
    await Promise.race([readSeen, new Promise((ok) => setTimeout(ok, 10_000))]);
    order.push('change');
  });
  await new Promise((ok) => setTimeout(ok, 20));
  const [read, write] = await Promise.all([
    tools.call('bash', { command: 'ls' }).then((r) => (order.push('read'), readDone(), r)),
    tools.call('bash', { command: 'echo hi > note.txt' }).then((r) => (order.push('write'), r)),
  ]);
  await held;
  assert.equal(read.ok, true, read.text);
  assert.equal(write.ok, true, write.text);
  assert.deepEqual(order, ['read', 'change', 'write']);
});

test('a write or edit that would leave a TSX composition unreadable is refused with where and why, and changes nothing', async () => {
  const dir = project();
  const tools = fileTools(input(dir));
  const good = '<Composition id="a" width={100} height={100} fps={30} duration={1}>\n  <Rect id="box" w={10} h={10} fill="#fff" />\n</Composition>';
  const text = `export default (\n  ${good.replace(/\n/g, '\n  ')}\n);\n`;
  assert.ok((await tools.call('write', { path: 'compositions/a.tsx', content: text })).ok);
  const cut = await tools.call('edit', { path: 'compositions/a.tsx', edits: [{ oldText: 'fill="#fff" />', newText: 'fill="#fff"' }] });
  assert.equal(cut.ok, false);
  assert.match(cut.text, /^compositions\/a\.tsx would not read as a composition, so nothing changed:\n- line \d+, column \d+: /);
  assert.equal(fs.readFileSync(path.join(dir, 'compositions/a.tsx'), 'utf8'), text);
  assert.equal((await tools.call('write', { path: 'compositions/a.tsx', content: 'export default 1;' })).ok, false);
  for (const content of ['', '// removed', 'export const meta = {};']) {
    const empty = await tools.call('write', { path: 'compositions/a.tsx', content });
    assert.equal(empty.ok, false);
    assert.match(empty.text, /needs a default export/);
    assert.equal(fs.readFileSync(path.join(dir, 'compositions/a.tsx'), 'utf8'), text);
  }
  // a change that keeps it readable goes in; other .tsx files are not compositions
  assert.ok((await tools.call('edit', { path: 'compositions/a.tsx', edits: [{ oldText: 'w={10}', newText: 'w={20}' }] })).ok);
  assert.ok((await tools.call('write', { path: 'notes/x.tsx', content: 'not tsx at all <' })).ok);
});

test("Claude Code's Write, Edit and MultiEdit on a TSX composition are refused the same way, before they land", async () => {
  const { claudeTsxRefusal } = await import('../agent/tsx-guard.ts');
  const dir = project();
  const file = path.join(dir, 'compositions/a.tsx');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(
    file,
    'export default (\n  <Composition id="a" width={100} height={100} fps={30} duration={1}>\n    <Rect id="box" w={10} h={10} />\n  </Composition>\n);\n',
  );
  assert.equal(claudeTsxRefusal(dir, 'Edit', { file_path: file, old_string: 'w={10}', new_string: 'w={20}' }), '');
  assert.match(claudeTsxRefusal(dir, 'Edit', { file_path: file, old_string: ' />', new_string: '' }), /would not read as a composition/);
  assert.match(
    claudeTsxRefusal(dir, 'MultiEdit', {
      file_path: 'compositions/a.tsx',
      edits: [
        { old_string: 'w={10}', new_string: 'w={20}' },
        { old_string: '</Composition>', new_string: '' },
      ],
    }),
    /would not read as a composition/,
  );
  assert.match(claudeTsxRefusal(dir, 'Write', { file_path: file, content: '<' }), /would not read as a composition/);
  assert.match(claudeTsxRefusal(dir, 'Write', { file_path: file, content: '' }), /needs a default export/);
  assert.equal(claudeTsxRefusal(dir, 'Write', { file_path: path.join(dir, 'notes.md'), content: '<' }), '');
});

test('a TSX composition that reads but does not compile is written, and the answer says what the compiler refused', async () => {
  const { compileNote } = await import('../ops/open-chats.ts');
  const dir = project();
  const tools = fileTools(input(dir, { compiled: (p) => compileNote(dir, p) }));
  const text =
    'export default (\n  <Composition id="a" width={100} height={100} fps={30} duration={1}>\n    <Text id="t" text="Hi" card="x" />\n  </Composition>\n);\n';
  const r = await tools.call('write', { path: 'compositions/a.tsx', content: text });
  assert.equal(r.ok, true, r.text);
  assert.equal(JSON.parse(r.text).written, true);
  assert.match(JSON.parse(r.text).diagnostics, /compositions\/a\.tsx was written but does not compile; fix:\n- line 3, column \d+: <Text> has no `card`/);
  assert.equal(fs.readFileSync(path.join(dir, 'compositions/a.tsx'), 'utf8'), text);

  const fixed = await tools.call('edit', { path: 'compositions/a.tsx', edits: [{ oldText: ' card="x"', newText: '' }] });
  assert.equal(JSON.parse(fixed.text).check, 'compiled');
});

test('a write is one change of the turn in the history, with the feedback it answers; a made-up id fails it before it lands', async () => {
  const { Project } = await import('../ops/project.ts');
  const { openChats } = await import('../ops/open-chats.ts');
  const { checkChangeRefs } = await import('../ops/registry/change-refs.ts');
  const history = await import('../ops/history.ts');
  const { recordWrite } = await import('../agent/files.ts');
  const dir = project();
  const p = new Project(dir);
  const scope = { project: p, chats: openChats(p, process.cwd()) };
  const by = { chat: 'c', message: 'm1' };
  const check = (w: Parameters<typeof checkChangeRefs>[1]) => checkChangeRefs(scope, w);
  const tools = fileTools(input(dir, { record: (w, write) => recordWrite(p, by, check, w, write) }));
  const text =
    'export default (\n  <Composition id="a" width={100} height={100} fps={30} duration={1}>\n    <Rect id="box" w={10} h={10} />\n  </Composition>\n);\n';
  assert.ok((await tools.call('write', { path: 'compositions/a.tsx', content: text, message: '加一个方块' })).ok);
  const made = history.head(p)!;
  assert.equal(made.message, '加一个方块');
  assert.equal(made.op, 'files');
  assert.deepEqual(made.author, { kind: 'agent', surface: 'mcp', by });
  assert.deepEqual(
    made.changes.map((c) => c.path),
    ['compositions/a.tsx'],
  );
  const wrong = await tools.call('edit', { path: 'compositions/a.tsx', edits: [{ oldText: 'w={10}', newText: 'w={20}' }], feedback: ['nope'] });
  assert.equal(wrong.ok, false);
  assert.match(wrong.text, /no feedback "nope"/);
  assert.match(fs.readFileSync(path.join(dir, 'compositions/a.tsx'), 'utf8'), /w=\{10\}/);
  assert.equal(history.head(p)!.id, made.id);
  // without a message the change says which file it was
  assert.ok((await tools.call('edit', { path: 'compositions/a.tsx', edits: [{ oldText: 'w={10}', newText: 'w={20}' }] })).ok);
  assert.equal(history.head(p)!.message, '改 compositions/a.tsx');
  // what a command changed is the turn's as well: MOGA ran it, under the project's lock
  const shell = fileTools(input(dir, { record: (w, write) => recordWrite(p, by, check, w, write) }), { shell: true });
  assert.ok((await shell.call('bash', { command: 'echo later >> TASTE.md' })).ok);
  assert.deepEqual([history.head(p)!.author, history.head(p)!.changes.map((c) => c.path)], [{ kind: 'agent', surface: 'mcp', by }, ['TASTE.md']]);
});

test('read narrows a timeline by track, clip id and half-open frame range, then returns exact editable source', async () => {
  const dir = project();
  const file = 'compositions/feed.tsx';
  const keys = Array.from({ length: 110 }, (_, j) => `{at:${j / 60},value:${j}}`).join(',');
  const clip = `<Image id="now" src="old.webp" start={6} duration={4} x={[${keys}]} />`;
  const src = [
    'export default (<Composition id="feed" fps={60} duration={20} timeline="tracks">',
    '<Track id="main">',
    '<Text id="past" text="☕️" duration={6} />' + clip + '<Text id="later" start={10} />',
    '</Track>',
    '<Track id="other"><Text id="otherNow" start={5} duration={2} /></Track>',
    '<Track id="gap"><Text id="a" duration={1} /><Text id="b" start={12} /></Track>',
    '</Composition>);',
  ].join('\n');
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, file), src);
  const tools = fileTools(input(dir));
  const read = (args: Record<string, unknown> = {}) => tools.call('read', { path: file, ...args });
  const all = await read();
  assert.doesNotMatch(all.text, /x=|110 keys/);
  assert.match((await read({ elements: ['now'], detail: 'properties' })).text, /"attr":"x".*"keys":110/);
  assert.doesNotMatch(all.text, /value:/);
  const range = { from: 6, to: 10 };
  const time = await read(range);
  assert.match(time.text, /3 6–10s main\/now/);
  assert.match(time.text, /otherNow/);
  assert.deepEqual(
    [...time.text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]),
    ['feed', 'main', 'now', 'other', 'otherNow'],
  );
  assert.equal((await read({ ...range, detail: 'overview', offset: 1 })).text, time.text);
  const byTime = await read({ ...range, attrs: ['start', 'src'], offset: 125, limit: 1 });
  assert.ok(byTime.ok, byTime.text);
  assert.match(byTime.text, /"element":"main\/now","time":"6–10s".*"attr":"start".*"oldText":"start=\{6\}"/);
  assert.match(byTime.text, /old.webp/);
  assert.doesNotMatch(byTime.text, /otherNow|past|later|value:|missing/);
  assert.equal((await read({ ...range, track: 'other', attrs: ['src'] })).text, '[No matching elements]');
  assert.doesNotMatch((await read({ ...range, track: 'main' })).text, /otherNow/);
  assert.equal((await read({ ...range, track: 'other', elements: ['now'] })).text, '[No matching elements]');
  for (const args of [{ elements: ['now'] }, { elements: ['main/now'] }, { track: 'main', ...range }]) {
    const result = await read({ ...args, detail: 'full' });
    assert.equal(result.text, '     3\t' + clip);
  }
  assert.equal((await read({ offset: 3, limit: 1 })).text.split('\n')[0], '     3\t' + src.split('\n')[2]);
  for (const args of [{ elements: [] }, { elements: ['missing'] }, { track: 'now' }, { from: -1 }, { from: 6, to: 6.001 }]) {
    assert.equal((await read(args)).ok, false, JSON.stringify(args));
  }
  const edited = await tools.call('edit', { path: file, edits: [{ oldText: clip, newText: clip.replace('old.webp', 'new.webp') }] });
  assert.ok(edited.ok, edited.text);
  assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), src.replace('old.webp', 'new.webp'));
});

test('read respects parent clocks and ambiguous ids, with source available even during repair', async () => {
  const dir = project();
  const file = 'compositions/c.tsx';
  const src = `export default <Composition id="c" fps={30} duration={20}>
<Group id="one" start={5} duration={3}><Text id="x" start={1} duration={8} /></Group>
<Group id="two" start={9}><Text id="x" /></Group>
</Composition>;`;
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, file), src);
  const read = (args: Record<string, unknown> = {}) => fileTools(input(dir)).call('read', { path: file, ...args });
  assert.match((await read()).text, /export default/);
  assert.equal((await read({ elements: ['x'] })).ok, false);
  assert.match((await read({ elements: ['one/x'], from: 7 })).text, /6–8s one\/x/);
  assert.equal((await read({ from: 8, to: 9 })).text, '[No matching elements]');
  fs.writeFileSync(path.join(dir, file), 'export default <Composition id="c" x={[' + '{at:1},'.repeat(300));
  assert.match((await read()).text, /export default/);
  assert.equal((await read({ detail: 'overview' })).ok, false);
});

test('read can resume within a single long line after tool result compaction', async () => {
  const { compactResult } = await import('../agent/results.ts');
  const dir = project();
  const src = '😀'.repeat(32000) + ' end';
  fs.writeFileSync(path.join(dir, 'line.txt'), src);
  const hit = await fileTools(input(dir)).call('grep', { path: 'line.txt', pattern: 'end' });
  assert.match(hit.text, /^line.txt:1: ….* end$/u);
  assert.ok(hit.text.length < 330);
  let result = '',
    column = 1;
  for (let i = 0; i < 4; i++) {
    const page = compactResult('read', (await fileTools(input(dir)).call('read', { path: 'line.txt', offset: 1, column })).text);
    const [line, next] = page.split('\n');
    result += line!.split('\t')[1]!;
    if (!next) break;
    assert.match(next, /read on with offset 1, column \d+\]/);
    column = Number(/column (\d+)/.exec(next)![1]);
  }
  assert.equal(result === src, true);
});

test('filtered full pages resume on the same source line without repeating a sibling or leaking other clips', async () => {
  const dir = project();
  const tools = fileTools(input(dir));
  const file = 'compositions/m.tsx';
  fs.mkdirSync(path.join(dir, 'compositions'));
  const a = '<Text id="a" text="🚲" />';
  const b = '<Text id="b" text="乙" />';
  const src = 'export default <Composition id="m" duration={3}>' + a + b + '<Text id="c" /></Composition>;';
  fs.writeFileSync(path.join(dir, file), src);
  const q = { path: file, elements: ['a', 'b'], detail: 'full', limit: 1 };
  const first = await tools.call('read', q);
  const column = src.indexOf(b) + 1;
  assert.equal(first.text, '     1\t' + a + '\n[read on with offset 1, column ' + column + ']');
  const last = await tools.call('read', { ...q, offset: 1, column });
  assert.equal(last.text, '     1\t' + b);
});

test('read opens one graph, then one property at a time without changing the timeline clock', async () => {
  const dir = project();
  const file = 'compositions/deep.tsx';
  const keys = Array.from({ length: 91 }, (_, i) => `{at:${i / 10},value:${i}}`).join(',');
  const layer = (id: string, start: number) =>
    `<Layer id="${id}" start={${start}} duration={9} x={[${keys}]}><Rect id="dot" w={88} x={[${keys}]} /><Draw id="paint" in={[ref("dot")]} /><Output id="out" in={ref("paint")} /></Layer>`;
  const src = `export default <Composition id="deep" duration={24} fps={30}><Text id="intro" text="你好 🌟" />${layer('badge', 5)}${layer('other', 14)}</Composition>`;
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, file), src);
  const tools = fileTools(input(dir));
  const read = (args: Record<string, unknown> = {}) => tools.call('read', { path: file, ...args });
  const time = await read();
  assert.match(time.text, /5–14s badge/);
  assert.doesNotMatch(time.text, /\bdot\b|value:|\bx=|paint/);
  const graph = await read({ elements: ['badge'], detail: 'graph' });
  assert.match(graph.text, /5–14s badge\/dot/);
  assert.match(graph.text, /badge\/paint .*ref\("dot"\)/);
  assert.doesNotMatch(graph.text, /other|value:|w=\{88/);
  const q = { elements: ['badge/dot'], from: 5, to: 7 };
  const props = await read({ ...q, detail: 'properties' });
  assert.match(props.text, /"attr":"x".*"keys":91/);
  assert.doesNotMatch(props.text, /value:/);
  const keysOnly = await read({ ...q, detail: 'keyframes' });
  assert.match(keysOnly.text, /value:0/);
  assert.doesNotMatch(keysOnly.text, /value:90|"attr":"w"/);
  const exact = await read({ ...q, attrs: ['x'], localAt: 0.5 });
  for (const detail of ['full', 'overview', 'graph', 'properties', 'keyframes']) {
    const result = await read({ ...q, attrs: ['x'], localAt: 0.5, detail, limit: 3, offset: 900, column: 1 });
    assert.equal(result.text, exact.text);
  }
  assert.equal((await read({ elements: ['badge'], detail: 'graph', offset: 1 })).text, graph.text);
  const byTime = await read({ from: 6, to: 7, attrs: ['w', 'x'], localAt: 0.5 });
  assert.match(byTime.text, /"element":"badge\/dot","time":"5–14s"/);
  assert.doesNotMatch(byTime.text, /other|paint|intro/);
  assert.match(exact.text, /value:5\}/);
  assert.match(exact.text, /"repeated":true/);
  assert.doesNotMatch(exact.text, /"oldText"|value:89\}|other/);
  assert.equal((await read({ ...q, attrs: ['x'], localAt: 0.5, from: 14, to: 16 })).text, '[No matching elements]');
  for (const args of [{ attrs: ['x'] }, { elements: ['dot'], attrs: ['x'] }, { ...q, attrs: [] }, { ...q, localAt: '1' }]) {
    assert.equal((await read(args)).ok, false, JSON.stringify(args));
  }
});

test('read returns unique, editable UTF-8 source for a repeated attribute and a nested key', async () => {
  const dir = project(),
    file = 'compositions/b.tsx';
  fs.mkdirSync(path.join(dir, 'compositions'));
  const stop = '{ "at": 1.5, /* } ☕ */ value: 0.7, spring: {bounce: 0.3, duration: 0.2} }';
  const src = `export default <Composition id="b" duration={20}>
  <Text id="other" text="🌟" start={2} w={42}/><Html id="target" start={2} w={98}
    param:look={[{at:-0.2,value:0},\r\n${stop}, {at:2,value:1}]} />
 </Composition>`;
  const p = path.join(dir, file);
  fs.writeFileSync(p, src);
  const tools = fileTools(input(dir));
  const read = async (localAt: number) => {
    const r = await tools.call('read', { path: file, elements: ['target'], attrs: ['start', 'param:look'], localAt });
    assert.ok(r.ok, r.text);
    return r.text
      .split('\n')
      .slice(1)
      .map((s) => JSON.parse(s));
  };
  const [time, key] = await read(1.5);
  assert.equal(key.oldText, stop);
  assert.match(time.oldText, /start=\{2\}/);
  assert.ok(time.oldText.length > 'start={2}'.length);
  assert.equal(src.split(time.oldText).length, 2);
  const [, between] = await read(1.6);
  assert.equal(between.noKeyAt, 1.6);
  assert.equal(between.oldText, undefined);
  assert.ok(between.nearby.includes(stop));
  assert.equal((await read(-0.2))[1].oldText, '{at:-0.2,value:0}');
  const edits = [
    { oldText: key.oldText, newText: stop.replace('0.7', '0.55') },
    { oldText: time.oldText, newText: time.oldText.replace('start={2}', 'start={3}') },
  ];
  const changed = await tools.call('edit', { path: file, edits });
  assert.ok(changed.ok, changed.text);
  assert.equal(fs.readFileSync(p, 'utf8'), src.replace('0.7', '0.55').replace('start={2} w={98}', 'start={3} w={98}'));
  assert.equal((await tools.call('edit', { path: file, edits })).ok, false);
});

test('read groups overlapping quotes and disambiguates a short shared curve for one batch edit', async () => {
  const dir = project();
  const file = 'compositions/zoom.tsx';
  const layer = (id: string, fill: string, y: number) =>
    `<Layer id="${id}" y={${y}} scale={[{at:0,value:1},{at:1,value:16,ease:"inCubic"}]}>
      <Rect id="dot" fill="${fill}" x={-140} y={-140} />
      <Draw id="draw" in={[ref("dot")]} /><Output id="out" in={ref("draw")} />
    </Layer>`;
  const mark = layer('mark', '#123456', 10);
  const src = `export default <Composition id="zoom" duration={3}>${layer('tile', '#ff0000', 20)}${mark}</Composition>`;
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, file), src);
  const tools = fileTools(input(dir));
  const read = async (args: object) => {
    const result = await tools.call('read', { path: file, ...args });
    assert.ok(result.ok, result.text);
    const lines = result.text.split('\n').slice(1);
    assert.equal(lines.length, 1, result.text);
    return JSON.parse(lines[0]!);
  };
  const xy = await read({ elements: ['mark/dot'], attrs: ['y', 'x'] });
  assert.deepEqual(xy.properties.map((p: { attr: string }) => p.attr).sort(), ['x', 'y']);
  assert.equal(xy.oldText, 'fill="#123456" x={-140} y={-140}');
  const scale = await read({ elements: ['mark'], attrs: ['scale'], localAt: 1 });
  assert.match(scale.oldText, /y=\{10\} scale=/);
  const adjust = (text: string) => text.replace('x={-140} y={-140}', 'x={-132} y={-144}').replace('value:16', 'value:14');
  const edits = [xy, scale].map(({ oldText }) => ({ oldText, newText: adjust(oldText) }));
  const result = await tools.call('edit', { path: file, edits });
  assert.ok(result.ok, result.text);
  assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), src.replace(mark, adjust(mark)));
});

test('a crowded opening timeline keeps later groups discoverable and opens a time slice on demand', async () => {
  const dir = project();
  const file = 'compositions/long.tsx';
  const clips = Array.from({ length: 620 }, (_, n) => `<Text id="caption-${n}" start={${n}} duration={1} text="word" />`);
  const src = `export default <Composition id="long" fps={30} duration={630}><Group id="titles">${clips.join('\n')}</Group><Group id="end"><Text id="last" start={620} duration={10} text="done" /></Group></Composition>`;
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, file), src);
  const tools = fileTools(input(dir));
  const read = async (args: object = {}) => {
    const r = await tools.call('read', { path: file, ...args });
    assert.ok(r.ok, r.text);
    return r.text;
  };
  const initial = await read();
  assert.match(initial, /620 children/);
  assert.match(initial, /620–630s end/);
  assert.match(initial, /"from":\d+,"to":\d+/);
  assert.doesNotMatch(initial, /caption-|end\/last/);
  const slice = await read({ from: 618, to: 620 });
  assert.match(slice, /titles\/caption-618/);
  assert.match(slice, /titles\/caption-619/);
  assert.doesNotMatch(slice, /caption-617|end\/last|Children folded/);
  assert.match(await read({ elements: ['end'] }), /end\/last/);
  assert.match(await read({ from: 620, to: 621, attrs: ['text'] }), /"element":"end\/last".*oldText/);
  assert.match(await read({ elements: ['last'], detail: 'full' }), /text="done"/);
});
